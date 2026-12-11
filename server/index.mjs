// 이 PC 에서 돌리는 운영 서버.  npm run build 후 npm run serve
// - dist/ 의 화면 파일을 내보내고, POST /api/reading 으로 풀이를 만든다.
// - API 키는 .env.local(또는 환경 변수)에서만 읽는다. 로그에는 요청·응답 내용과 접속 주소를 남기지 않는다.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createReadingService, MAX_BODY_BYTES } from "./reading/core.js";
import { createRateLimiter } from "./rateLimit.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");

// .env, .env.local 을 읽는다(뒤 파일이 앞 파일을, 실제 환경 변수가 파일을 덮어쓴다)
function loadEnvFiles() {
  const out = {};
  for (const name of [".env", ".env.local"]) {
    let text;
    try {
      text = fs.readFileSync(path.join(ROOT, name), "utf8");
    } catch {
      continue;
    }
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (!m || line.trimStart().startsWith("#")) continue;
      out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
  return out;
}
const env = { ...loadEnvFiles(), ...process.env };
// 저장 폴더는 서버를 어디서 실행하든 프로젝트 폴더 기준으로 잡는다
if (env.READING_STORE_DIR) env.READING_STORE_DIR = path.resolve(ROOT, env.READING_STORE_DIR);

const PORT = Number(env.PORT || 8787);
const HOST = env.HOST || "127.0.0.1";
const TRUST_PROXY = env.TRUST_PROXY === "1";
const num = (v, d) => (Number.isFinite(Number(v)) && v !== undefined && v !== "" ? Number(v) : d);
const limiter = createRateLimiter({
  perKey: num(env.READING_LIMIT_PER_HOUR, 6),
  daily: num(env.READING_DAILY_LIMIT, 100),
});
const handleReading = createReadingService({ getEnv: () => env });

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

const log = (msg) => console.log(`${new Date().toISOString()} ${msg}`);

function clientKey(req) {
  if (TRUST_PROXY) {
    const h = req.headers["cf-connecting-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    if (h) return String(h);
  }
  return req.socket.remoteAddress || "unknown";
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}
const fail = (res, status, code, message) => sendJson(res, status, { ok: false, error: { code, message } });

async function readingRoute(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return fail(res, 405, "method", "POST 만 지원합니다.");
  }
  const started = Date.now();
  const bad = () => fail(res, 400, "invalid_request", "요청 형식이 올바르지 않습니다.");
  if (Number(req.headers["content-length"] || 0) > MAX_BODY_BYTES) return bad();
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY_BYTES) return bad();
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return bad();
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return bad();

  const lookup = body.lookup === true;
  let capped = false;
  if (!lookup) {
    // 풀이 요청은 접속 주소마다 시간당 횟수를 제한한다(저장된 풀이 조회는 세지 않는다)
    if (!limiter.take(clientKey(req))) {
      log("reading 429 per_client");
      res.setHeader("Retry-After", "3600");
      return fail(res, 429, "rate_limit", "풀이 요청이 너무 잦습니다. 한 시간쯤 뒤에 다시 시도해 주세요.");
    }
    // 오늘 한도를 다 썼으면 저장된 풀이만 돌려준다
    if (limiter.dailyLeft() <= 0) {
      capped = true;
      body = { ...body, lookup: true };
    }
  }
  const out = await handleReading(body);
  if (capped && out.status === 404) {
    log("reading 429 daily_limit");
    return fail(res, 429, "daily_limit", "오늘 풀이 한도가 모두 찼습니다. 내일 다시 시도해 주세요. 만세력은 그대로 볼 수 있습니다.");
  }
  if (out.status === 200 && out.body?.cached === false) limiter.spend();
  if (!lookup) {
    const s = limiter.stats();
    log(`reading ${out.status}${out.body?.cached ? " saved" : ""} ${Date.now() - started}ms today=${s.used}/${s.daily}`);
  }
  sendJson(res, out.status, out.body);
}

function staticRoute(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    return res.end();
  }
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400);
    return res.end();
  }
  let file = path.join(DIST, rel);
  if (file !== DIST && !file.startsWith(DIST + path.sep)) {
    res.writeHead(403);
    return res.end();
  }
  let stat = fs.statSync(file, { throwIfNoEntry: false });
  if (stat?.isDirectory()) {
    file = path.join(file, "index.html");
    stat = fs.statSync(file, { throwIfNoEntry: false });
  }
  if (!stat?.isFile()) {
    // 파일 요청(확장자 있음)은 404, 그 밖의 주소는 화면(index.html)을 돌려준다
    if (path.extname(rel)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }
    file = path.join(DIST, "index.html");
    stat = fs.statSync(file, { throwIfNoEntry: false });
    if (!stat) {
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("dist 폴더가 없습니다. 먼저 npm run build 를 실행하세요.");
    }
  }
  const ext = path.extname(file).toLowerCase();
  const hashed = rel.startsWith("/assets/");
  res.writeHead(200, {
    "Content-Type": TYPES[ext] || "application/octet-stream",
    "Content-Length": stat.size,
    "Cache-Control": hashed ? "public, max-age=31536000, immutable" : "no-cache",
  });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  try {
    const { pathname } = new URL(req.url, "http://localhost");
    if (pathname === "/healthz") {
      const s = limiter.stats();
      return sendJson(res, 200, { ok: true, uptime: Math.round(process.uptime()), readingsToday: s.used, dailyLimit: s.daily });
    }
    if (pathname === "/api/reading") return await readingRoute(req, res);
    if (pathname.startsWith("/api/")) return fail(res, 404, "not_found", "없는 주소입니다.");
    return staticRoute(req, res, pathname);
  } catch {
    console.error(`${new Date().toISOString()} server error`);
    if (!res.headersSent) fail(res, 500, "server", "서버 오류입니다.");
    else res.end();
  }
});
server.requestTimeout = 70_000;
server.headersTimeout = 15_000;

server.on("error", (e) => {
  console.error(e.code === "EADDRINUSE" ? `포트 ${PORT} 를 이미 다른 프로그램이 쓰고 있습니다.` : `서버를 시작하지 못했습니다: ${e.code}`);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  log(`사주 서버 시작 http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
  log(`  API 키 ${env.ANTHROPIC_API_KEY ? "있음" : "없음(풀이 불가)"} · 풀이 저장 ${env.READING_STORE_DIR ? "켬" : "끔"} · 접속 범위 ${HOST === "127.0.0.1" ? "이 PC 만" : HOST}`);
  log(`  풀이 제한: 접속 주소당 시간당 ${num(env.READING_LIMIT_PER_HOUR, 6)}회, 하루 전체 ${num(env.READING_DAILY_LIMIT, 100)}회`);
});
for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, () => {
    log("서버를 끕니다");
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
