// 이용권 관리 페이지 서버. Docker 컨테이너(saju-admin)로 돌린다(docker-compose.yml).
// 환경 변수: ADMIN_PASSWORD(12자 이상, 필수), PASS_STORE_DIR(이용권 폴더), PORT(기본 8788), HOST(기본 127.0.0.1),
//   ADMIN_HOSTS(받는 주소, 쉼표로. 기본 localhost:8788,127.0.0.1:8788), TRACK_STORE_DIR(유입 기록 폴더. 없으면 유입 표를 보여 주지 않는다)
// 기록에는 일어난 일의 종류만 남긴다(이름·코드·비밀번호는 남기지 않는다).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPassStore, pause } from "../server/pass/store.js";
import { createOrderStore } from "../server/pass/orders.js";
import { createTracker } from "../server/track.js";
import { createAdminApp, ADMIN_MAX_BODY_BYTES, DEFAULT_ADMIN_HOSTS } from "./app.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, "public");
const env = process.env;
const log = (msg) => console.log(`${new Date().toISOString()} ${msg}`);

if (!env.PASS_STORE_DIR) {
  console.error("PASS_STORE_DIR 이 없습니다. 운영 서버와 같은 이용권 폴더를 정해 주세요.");
  process.exit(1);
}
const dir = path.resolve(env.PASS_STORE_DIR);
// 운영 서버가 쓰는 폴더인지 본다. 다른 폴더가 붙으면(빈 폴더를 Docker 가 새로 만든 경우 등) 화면은 비어 보이고
// 여기서 발급한 코드는 운영 서버가 모르는 코드가 된다. 그래서 주문 폴더가 없으면 아예 켜지지 않는다.
const storeReady = () => fs.existsSync(path.join(dir, "orders"));
if (!storeReady()) {
  console.error(`이용권 폴더(${dir})에 orders 폴더가 없습니다. 운영 서버의 PASS_STORE_DIR 을 붙였는지 확인해 주세요.`);
  process.exit(1);
}
// 컨테이너의 시계는 Windows 와 어긋날 수 있다. 운영 서버가 잡은 잠금을 멈춘 것으로 잘못 보고 치우지 않게 길게 잡는다.
const passes = createPassStore(dir, { reportLockStaleMs: 10 * 60_000 });
const orders = createOrderStore(dir, { passes, staleLockMs: 10 * 60_000 });
const hosts = (env.ADMIN_HOSTS ? env.ADMIN_HOSTS.split(",") : DEFAULT_ADMIN_HOSTS).map((s) => s.trim()).filter(Boolean);
let app;
try {
  // 유입 기록은 읽기만 한다(운영 서버가 쓴다). 폴더가 아직 없어도 된다 — 기록이 생기면 보인다.
  const tracker = env.TRACK_STORE_DIR ? createTracker(path.resolve(env.TRACK_STORE_DIR)) : null;
  app = createAdminApp({ orders, passes, tracker, password: env.ADMIN_PASSWORD, hosts, wait: pause });
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/admin.css": ["admin.css", "text/css; charset=utf-8"],
};
const SECURITY = {
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

const TOO_BIG = Symbol("too big");
/** JSON 본문. 너무 크면 TOO_BIG, 읽지 못하면 null. */
function readBody(req) {
  return new Promise((resolve) => {
    if (Number(req.headers["content-length"]) > ADMIN_MAX_BODY_BYTES) return resolve(TOO_BIG);
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (v) => {
      if (!done) (done = true), resolve(v);
    };
    req.on("data", (c) => {
      size += c.length;
      if (size > ADMIN_MAX_BODY_BYTES) {
        finish(TOO_BIG);
        req.pause();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        finish(v && typeof v === "object" && !Array.isArray(v) ? v : null);
      } catch {
        finish(null);
      }
    });
    req.on("error", () => finish(null));
  });
}

const sendJson = (res, status, body, headers = {}) => {
  res.writeHead(status, { ...SECURITY, ...headers, "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
};

async function route(req, res) {
  // 이상한 요청 주소(예: "//[::")로 서버가 죽지 않게 URL.parse 로 읽는다(실패하면 null)
  const url = URL.parse(req.url ?? "", "http://x");
  if (!url) return sendJson(res, 400, { ok: false, error: { code: "bad_url", message: "요청 주소가 올바르지 않습니다." } });
  if (url.pathname === "/healthz") {
    // 이용권 폴더를 읽을 수 없으면 건강하지 않다고 답한다
    const ok = storeReady();
    res.writeHead(ok ? 200 : 503, { "Content-Type": "text/plain" });
    return res.end(ok ? "ok" : "store missing");
  }
  const file = req.method === "GET" ? FILES[url.pathname] : undefined;
  if (file) {
    res.writeHead(200, { ...SECURITY, "Content-Type": file[1] });
    return res.end(fs.readFileSync(path.join(PUBLIC, file[0])));
  }
  if (!url.pathname.startsWith("/api/")) {
    res.writeHead(404, { ...SECURITY, "Content-Type": "text/plain; charset=utf-8" });
    return res.end("없는 주소입니다.");
  }
  const body = req.method === "POST" ? await readBody(req) : null;
  if (body === TOO_BIG) return sendJson(res, 413, { ok: false, error: { code: "too_big", message: "요청이 너무 깁니다." } }, { Connection: "close" });
  {
    const out = app.handle({
      method: req.method,
      pathname: url.pathname,
      body,
      cookie: req.headers.cookie,
      origin: req.headers.origin,
      host: req.headers.host,
      json: /^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? ""),
      https: req.headers["x-forwarded-proto"] === "https",
    });
    if (out.event) log(`admin ${out.event} ${out.status}`);
    sendJson(res, out.status, out.body, out.headers);
  }
}

const server = http.createServer((req, res) => {
  route(req, res).catch((e) => {
    log(`admin error ${e?.code ?? e?.name ?? "unknown"}`);
    if (res.headersSent) return res.destroy();
    sendJson(res, 500, { ok: false, error: { code: "server", message: "처리하지 못했습니다. 잠시 뒤에 다시 해 주세요." } });
  });
});
// 어디서 놓친 오류가 있어도 서버는 계속 돈다(다시 켜질 때마다 로그인과 틀린 비밀번호 횟수가 지워지지 않게)
process.on("unhandledRejection", (e) => log(`admin unhandled ${e?.code ?? e?.name ?? "unknown"}`));

const port = env.PORT === "0" ? 0 : Number(env.PORT) || 8788;
const host = env.HOST || "127.0.0.1";
server.listen(port, host, () => log(`관리 페이지 시작 http://${host}:${server.address().port} · 이용권 폴더 ${dir} · 받는 주소 ${hosts.join(", ")}`));
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => server.close(() => process.exit(0)));
