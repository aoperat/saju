// 이 PC 에서 돌리는 운영 서버.  npm run build 후 npm run serve
// - dist/ 의 화면 파일을 내보내고, POST /api/reading 으로 풀이를, POST /api/consult 로 상담 답을 만든다.
// - API 키는 .env.local(또는 환경 변수)에서만 읽는다. 로그에는 요청·응답 내용과 접속 주소를 남기지 않는다.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createReadingService, MAX_BODY_BYTES } from "./reading/core.js";
import {
  createConsultService,
  createConsultGate,
  consultLimits,
  CONSULT_MAX_BODY_BYTES,
} from "./reading/consult.js";
import { createYearReportService, createReportGate, REPORT_MAX_BODY_BYTES } from "./reading/yearReport.js";
import { createRateLimiter } from "./rateLimit.js";
import { createPassStore } from "./pass/store.js";
import { createPassDesk, passTryLimits } from "./pass/desk.js";
import { createOrderStore } from "./pass/orders.js";
import { createOrderApi, orderLimits, ORDER_MAX_BODY_BYTES } from "./pass/orderApi.js";
import { readJsonBody } from "./readJsonBody.js";
import { createPcNotifier, passNotice } from "./notify.mjs";
import { createTracker, createTrackApi, trackLimits, TRACK_MAX_BODY_BYTES } from "./track.js";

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
if (env.PASS_STORE_DIR) env.PASS_STORE_DIR = path.resolve(ROOT, env.PASS_STORE_DIR);
if (env.TRACK_STORE_DIR) env.TRACK_STORE_DIR = path.resolve(ROOT, env.TRACK_STORE_DIR);

const PORT = Number(env.PORT || 8787);
const HOST = env.HOST || "127.0.0.1";
const TRUST_PROXY = env.TRUST_PROXY === "1";
const num = (v, d) => (Number.isFinite(Number(v)) && v !== undefined && v !== "" ? Number(v) : d);
const limiter = createRateLimiter({
  perKey: num(env.READING_LIMIT_PER_HOUR, 6),
  daily: num(env.READING_DAILY_LIMIT, 100),
});
const handleReading = createReadingService({ getEnv: () => env });
// 한 해 리포트(신년운세 리포트)는 유료 상품이다. 리포트 코드가 있어야 만든다.
// REPORT_PREVIEW=1 이면 코드 없이도 만든다(개발용 미리보기. 풀이와 같은 한도를 쓴다).
// 다만 이용권을 받는 서버(PASS_STORE_DIR 을 정함)에서는 켜지 않는다(reportPreviewOpen). 시작할 때 크게 알린다.
const REPORT_PREVIEW = env.REPORT_PREVIEW === "1";
const consultLimiter = createRateLimiter(consultLimits(env));
// 이용권: PASS_STORE_DIR 을 정했을 때만 받는다. 코드는 요청 헤더 X-Saju-Pass 로 온다.
const passStore = env.PASS_STORE_DIR ? createPassStore(env.PASS_STORE_DIR) : null;
const passes = createPassDesk({ store: passStore, tries: createRateLimiter(passTryLimits(env)) });
const reportGate = createReportGate({ service: createYearReportService({ getEnv: () => env }), passes, preview: REPORT_PREVIEW });
// 이용권 주문: 손님이 신청하고, 입금이 확인되면 발급해 신청한 화면에 코드를 보여 준다.
// 입금 통지 주소(/api/pass/deposit, /api/pass/deposit/notice)는 PASS_DEPOSIT_SECRET 을 정했을 때만 연다.
const orderApi = createOrderApi({
  orders: passStore ? createOrderStore(env.PASS_STORE_DIR, { passes: passStore }) : null,
  limiter: createRateLimiter(orderLimits(env)),
  tries: createRateLimiter(passTryLimits(env)),
  secret: env.PASS_DEPOSIT_SECRET || "",
});
const consult = createConsultGate({ service: createConsultService({ getEnv: () => env }), limiter: consultLimiter, passes });
// 유입 측정: TRACK_STORE_DIR 을 정했을 때만 받는다. 기록에는 일의 종류와 광고 표시값만 남긴다.
const trackApi = createTrackApi({
  tracker: env.TRACK_STORE_DIR ? createTracker(env.TRACK_STORE_DIR) : null,
  limiter: createRateLimiter(trackLimits(env)),
});
const passCodeOf = (req) => (typeof req.headers["x-saju-pass"] === "string" ? req.headers["x-saju-pass"] : undefined);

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
// 새 신청·자동 발급·확인이 필요한 입금을 이 PC 에 Windows 알림으로 띄운다(PC_NOTIFY=1 일 때)
const notifyPc = createPcNotifier({ enabled: env.PC_NOTIFY === "1", log });

function clientKey(req) {
  if (TRUST_PROXY) {
    // X-Forwarded-For 는 맨 뒤 값이 바로 앞 프록시가 붙인 주소다(앞쪽 값은 접속자가 지어낼 수 있다)
    const h = req.headers["cf-connecting-ip"] || String(req.headers["x-forwarded-for"] || "").split(",").at(-1).trim();
    if (h) return String(h);
  }
  return req.socket.remoteAddress || "unknown";
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}
const fail = (res, status, code, message) => sendJson(res, status, { ok: false, error: { code, message } });

const badRequest = (res) => fail(res, 400, "invalid_request", "요청 형식이 올바르지 않습니다.");

async function readingRoute(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return fail(res, 405, "method", "POST 만 지원합니다.");
  }
  const started = Date.now();
  let body = await readJsonBody(req, MAX_BODY_BYTES);
  if (!body) return badRequest(res);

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

// 리포트 코드로 만드는 요청은 돈을 낸 것이라 풀이 한도를 따지지 않는다(틀린 코드는 상담과 같은 제한을 쓴다).
// 코드 없는 미리보기만 풀이와 같은 한도(접속 주소당 시간당, 하루 전체)를 함께 쓴다.
// GET 은 리포트 코드 확인(쓸 수 있는지, 이미 리포트를 만들었는지), POST 는 리포트.
async function reportRoute(req, res) {
  if (!reportGate.enabled) return fail(res, 404, "not_found", "없는 주소입니다.");
  if (req.method === "GET") {
    const out = reportGate.look(clientKey(req), passCodeOf(req));
    return sendJson(res, out.status, out.body);
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return fail(res, 405, "method", "GET, POST 만 지원합니다.");
  }
  const started = Date.now();
  const body = await readJsonBody(req, REPORT_MAX_BODY_BYTES);
  if (!body) return badRequest(res);
  const code = passCodeOf(req);
  const free = reportGate.free;
  if (free) {
    if (!limiter.take(clientKey(req))) {
      res.setHeader("Retry-After", "3600");
      return fail(res, 429, "rate_limit", "요청이 너무 잦습니다. 한 시간쯤 뒤에 다시 시도해 주세요.");
    }
    if (limiter.dailyLeft() <= 0) return fail(res, 429, "daily_limit", "오늘 한도가 모두 찼습니다. 내일 다시 시도해 주세요.");
  }
  const out = await reportGate.handle(clientKey(req), body, code);
  if (free && out.usage) limiter.spend();
  log(`report ${out.status}${out.status === 200 ? "" : ` ${out.body?.error?.code}`}${out.body?.cached ? " saved" : ""}${free ? " preview" : ""} ${Date.now() - started}ms${out.usage ? ` in=${out.usage.input} out=${out.usage.output}` : ""}`);
  sendJson(res, out.status, out.body);
}

// GET 은 남은 횟수, POST 는 질문 하나에 대한 답. 접속 주소마다 하루 횟수를 제한한다.
async function consultRoute(req, res) {
  const key = clientKey(req);
  if (req.method === "GET") {
    const out = consult.quota(key, passCodeOf(req));
    return sendJson(res, out.status, out.body);
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return fail(res, 405, "method", "GET, POST 만 지원합니다.");
  }
  const started = Date.now();
  const body = await readJsonBody(req, CONSULT_MAX_BODY_BYTES);
  if (!body) return badRequest(res);
  const out = await consult.ask(key, body, passCodeOf(req));
  const s = consultLimiter.stats();
  log(`consult ${out.status}${out.status === 200 ? "" : ` ${out.body?.error?.code}`}${out.paid ? " pass" : ""} ${Date.now() - started}ms today=${s.used}/${s.daily}`);
  sendJson(res, out.status, out.body);
}

// 이용권 주문과 입금 통지. 기록에는 일어난 일의 종류만 남긴다(이름·주문번호·코드는 남기지 않는다).
async function passRoute(req, res, url) {
  const body = req.method === "POST" ? await readJsonBody(req, ORDER_MAX_BODY_BYTES) : null;
  const header = req.headers["x-saju-deposit-key"];
  const out = orderApi.handle({
    method: req.method,
    pathname: url.pathname,
    body,
    key: clientKey(req),
    depositKey: typeof header === "string" ? header : undefined,
  });
  if (out.event) log(`pass ${out.event} ${out.status}`);
  if (out.event) notifyPc(passNotice(out.event, out.body));
  sendJson(res, out.status, out.body);
}

async function trackRoute(req, res) {
  const body = req.method === "POST" ? await readJsonBody(req, TRACK_MAX_BODY_BYTES) : null;
  const out = trackApi.handle({ method: req.method, body, key: clientKey(req) });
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
    const url = new URL(req.url, "http://localhost");
    const { pathname } = url;
    if (pathname === "/healthz") {
      const s = limiter.stats();
      return sendJson(res, 200, { ok: true, uptime: Math.round(process.uptime()), readingsToday: s.used, dailyLimit: s.daily });
    }
    if (pathname === "/api/reading") return await readingRoute(req, res);
    if (pathname === "/api/consult") return await consultRoute(req, res);
    if (pathname === "/api/report") return await reportRoute(req, res);
    if (pathname.startsWith("/api/pass/")) return await passRoute(req, res, url);
    if (pathname === "/api/track") return await trackRoute(req, res);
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
  log(`  신년운세 리포트 ${passes.enabled ? "코드로 받음" : "코드 안 받음"} · 미리보기(코드 없이) ${reportGate.free ? "켬" : "끔"}`);
  if (REPORT_PREVIEW && passes.enabled)
    log("  !!! 경고: REPORT_PREVIEW=1 이지만 이용권을 받는 서버라 무료 미리보기를 열지 않았습니다. 운영 서버에서는 REPORT_PREVIEW 를 지워 주세요. !!!");
  log(`  상담 제한(무료): 접속 주소당 하루 ${consultLimiter.perKey}회, 하루 전체 ${consultLimiter.stats().daily}회 · 이용권 ${passes.enabled ? "받음" : "안 받음"}`);
  if (passes.enabled) log(`  이용권 신청 받음 · 입금 통지 주소 ${orderApi.depositOpen ? "켬" : "끔(운영자 명령으로 확인)"} · PC 알림 ${env.PC_NOTIFY === "1" ? "켬" : "끔"}`);
  log(`  유입 측정 ${trackApi.enabled ? "켬" : "끔(TRACK_STORE_DIR 없음)"}`);
  if (orderApi.secretTooShort) log("  PASS_DEPOSIT_SECRET 이 너무 짧아(32자 미만) 입금 통지 주소를 닫아 두었습니다.");
});
for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, () => {
    log("서버를 끕니다");
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
