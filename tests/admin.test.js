import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createPassStore } from "../server/pass/store.js";
import { createOrderStore } from "../server/pass/orders.js";
import net from "node:net";
import { spawn } from "node:child_process";
import { createAdminApp, readCookie, ADMIN_PASSWORD_MIN, SESSION_HOURS } from "../admin/app.mjs";
import { PASS_PLANS } from "../src/data/passPlans.js";
import { createTracker } from "../server/track.js";

const PASSWORD = "correct-horse-battery";
const PRICE = PASS_PLANS.basic.price;
let dir;
let clock;
let passes;
let orders;
let app;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "saju-admin-"));
  clock = Date.parse("2026-12-13T03:00:00Z"); // 한국 시각 12:00
  const now = () => clock;
  passes = createPassStore(dir, { now });
  orders = createOrderStore(dir, { passes, now, lockWaitMs: 0 });
  app = createAdminApp({ orders, passes, password: PASSWORD, now });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const HOST = "localhost:8788";
const call = (method, pathname, body = null, extra = {}) => app.handle({ method, pathname, body, host: HOST, json: method === "POST", ...extra });
const login = (password = PASSWORD, extra) => call("POST", "/api/login", { password }, extra);
const signIn = () => {
  const out = login();
  const token = readCookie(out.headers["Set-Cookie"], "saju_admin");
  return `saju_admin=${token}`;
};

describe("관리 페이지 로그인", () => {
  it("짧은 비밀번호로는 시작하지 않는다", () => {
    expect(() => createAdminApp({ orders, passes, password: "a".repeat(ADMIN_PASSWORD_MIN - 1) })).toThrow();
    expect(() => createAdminApp({ orders, passes })).toThrow();
  });

  it("비밀번호가 맞으면 HttpOnly·SameSite=Strict 쿠키를 주고, 틀리면 401", () => {
    expect(login("wrong-password-123").status).toBe(401);
    const out = login();
    expect(out.status).toBe(200);
    const set = out.headers["Set-Cookie"];
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/SameSite=Strict/);
    expect(set).toMatch(new RegExp(`Max-Age=${SESSION_HOURS * 3600}`));
    expect(set).not.toMatch(/Secure/);
    expect(login(PASSWORD, { https: true }).headers["Set-Cookie"]).toMatch(/; Secure$/);
  });

  it("로그인하지 않으면 아무것도 보거나 바꾸지 못한다", () => {
    expect(call("GET", "/api/state").status).toBe(401);
    expect(call("GET", "/api/state", null, { cookie: "saju_admin=forged" }).status).toBe(401);
    expect(call("POST", "/api/passes/issue", { questions: 1, days: 1, price: 0 }).status).toBe(401);
    expect(passes.list()).toHaveLength(0);
  });

  it("틀린 비밀번호는 15분에 10번까지만 받는다(그 뒤에는 맞아도 잠김)", () => {
    for (let i = 0; i < 10; i++) expect(login(`wrong-${i}-xxxxxxxx`).status).toBe(401);
    expect(login().status).toBe(429);
    clock += 15 * 60 * 1000 + 1;
    expect(login().status).toBe(200);
  });

  it("쿠키는 12시간 뒤에 끝나고, 나가기를 누르면 바로 끝난다", () => {
    const cookie = signIn();
    expect(call("GET", "/api/state", null, { cookie }).status).toBe(200);
    clock += SESSION_HOURS * 3600_000;
    expect(call("GET", "/api/state", null, { cookie }).status).toBe(401);
    const again = signIn();
    expect(call("POST", "/api/logout", {}, { cookie: again }).status).toBe(200);
    expect(call("GET", "/api/state", null, { cookie: again }).status).toBe(401);
  });

  it("정해 둔 주소가 아닌 Host 로 온 요청은 로그인도 받지 않는다(남의 도메인을 이 PC 로 돌려 붙이는 공격)", () => {
    expect(login(PASSWORD, { host: "evil.example:8788", origin: "http://evil.example:8788" }).status).toBe(421);
    expect(call("GET", "/api/state", null, { host: undefined }).status).toBe(421);
    const cookie = signIn();
    expect(call("GET", "/api/state", null, { cookie, host: "evil.example:8788" }).status).toBe(421);
    // 정해 둔 다른 주소에서 연 화면은 된다
    expect(call("POST", "/api/passes/issue", { questions: 1, days: 1, price: 0 }, { cookie, host: "127.0.0.1:8788", origin: "http://localhost:8788" }).status).toBe(200);
    expect(call("POST", "/api/passes/issue", { questions: 1, days: 1, price: 0 }, { cookie, origin: "null" }).status).toBe(403);
  });

  it("다른 사이트에서 온 요청과 JSON 이 아닌 요청은 받지 않는다", () => {
    const cookie = signIn();
    const body = { questions: 1, days: 1, price: 0 };
    expect(call("POST", "/api/passes/issue", body, { cookie, origin: "https://evil.example" }).status).toBe(403);
    expect(call("POST", "/api/passes/issue", body, { cookie, json: false }).status).toBe(415);
    expect(login(PASSWORD, { origin: "https://evil.example" }).status).toBe(403);
    expect(passes.list()).toHaveLength(0);
    expect(call("POST", "/api/passes/issue", body, { cookie, origin: `http://${HOST}` }).status).toBe(200);
    expect(call("POST", "/api/passes/issue", body, { cookie, origin: `https://${HOST}` }).status).toBe(200);
  });
});

describe("관리 페이지 일", () => {
  let cookie;
  beforeEach(() => {
    cookie = signIn();
  });
  const post = (pathname, body) => call("POST", pathname, body, { cookie });
  const state = () => call("GET", "/api/state", null, { cookie }).body;

  it("상태에는 주문의 key 를 싣지 않는다", () => {
    const { order } = orders.create({ depositor: "홍길동" });
    const s = state();
    expect(s.waiting).toHaveLength(1);
    expect(s.waiting[0].depositor).toBe(order.depositor);
    expect(JSON.stringify(s)).not.toContain(order.key);
    expect(s.plan).toMatchObject({ price: PRICE });
  });

  it("입금 확인을 누르면 발급되고 손님 화면에 코드가 간다", () => {
    const { order } = orders.create({ depositor: "홍길동" });
    const out = post("/api/orders/confirm", { id: order.id });
    expect(out.status).toBe(200);
    expect(out.body.order.paidBy).toBe("admin");
    expect(out.body.order.key).toBeUndefined();
    const mine = orders.look(order.id, order.key);
    expect(mine.status).toBe("paid");
    expect(mine.code).toBe(out.body.order.passCode);
    // 두 번 눌러도 이용권은 한 장
    expect(post("/api/orders/confirm", { id: order.id }).status).toBe(200);
    expect(passes.list()).toHaveLength(1);
    const s = state();
    expect(s.waiting).toHaveLength(0);
    expect(s.paid[0].id).toBe(order.id);
  });

  it("이름으로는 발급하지 않고 주문번호만 받는다", () => {
    const { order } = orders.create({ depositor: "홍길동" });
    expect(post("/api/orders/confirm", { id: order.depositor }).status).toBe(400);
    expect(post("/api/orders/confirm", { id: "ZZZZZZ" }).status).toBe(409);
    expect(orders.look(order.id, order.key).status).toBe("waiting");
  });

  it("취소한 주문은 발급하지 않고, 발급한 주문은 취소하지 않는다", () => {
    const a = orders.create({ depositor: "홍길동" }).order;
    const b = orders.create({ depositor: "김철수" }).order;
    expect(post("/api/orders/cancel", { id: a.id }).status).toBe(200);
    expect(post("/api/orders/confirm", { id: a.id }).status).toBe(409);
    expect(post("/api/orders/confirm", { id: b.id }).status).toBe(200);
    expect(post("/api/orders/cancel", { id: b.id }).status).toBe(409);
    expect(orders.look(b.id, b.key).status).toBe("paid");
  });

  it("기한이 지난 주문도 늦은 입금으로 발급할 수 있다", () => {
    const { order } = orders.create({ depositor: "홍길동" });
    clock += 25 * 3600_000;
    cookie = signIn(); // 12시간이 지나 다시 로그인
    expect(state().expired.map((o) => o.id)).toEqual([order.id]);
    expect(post("/api/orders/confirm", { id: order.id }).status).toBe(200);
  });

  it("맞추지 못한 입금을 처리함으로 치우면 목록에서 빠지고 기록은 남는다", () => {
    orders.deposit({ name: "모르는사람", amount: PRICE });
    const [m] = state().unmatched;
    expect(m).toMatchObject({ name: "모르는사람", amount: PRICE, reason: "none" });
    expect(post("/api/unmatched/settle", { id: m.id }).status).toBe(200);
    expect(state().unmatched).toHaveLength(0);
    expect(fs.readdirSync(path.join(dir, "unmatched", "done"))).toEqual([`${m.id}.json`]);
    expect(post("/api/unmatched/settle", { id: m.id }).status).toBe(404);
    for (const id of ["../orders/x", "", null, "123"]) expect(post("/api/unmatched/settle", { id }).status).toBe(404);
  });

  it("직접 발급·연장·중지", () => {
    const out = post("/api/passes/issue", { questions: "3", days: 2, price: 0, note: " 보상 " });
    expect(out.status).toBe(200);
    const { code } = out.body.pass;
    expect(passes.get(code)).toMatchObject({ questions: 3, days: 2, price: 0, note: "보상" });
    expect(post("/api/passes/issue", { questions: 0, days: 1, price: 0 }).status).toBe(400);
    expect(post("/api/passes/issue", { questions: 1, days: 1, price: -1 }).status).toBe(400);
    expect(post("/api/passes/issue", { questions: 1.5, days: 1, price: 0 }).status).toBe(400);
    // 서버에서도 범위를 지킨다(아주 큰 기간은 처음 쓸 때 날짜 계산이 깨진다)
    for (const bad of [{ days: 1e15 }, { days: 366 }, { questions: 1000 }, { questions: "99999999999999999999" }, { price: 1_000_001 }, { price: 1e300 }])
      expect(post("/api/passes/issue", { questions: 1, days: 1, price: 0, ...bad }).status, JSON.stringify(bad)).toBe(400);
    const big = post("/api/passes/issue", { questions: 999, days: 365, price: 1_000_000 }).body.pass.code;
    expect(passes.take(big)).toBe(true);

    const before = passes.get(code).unusedUntil;
    expect(post("/api/passes/extend", { code: code.toLowerCase(), days: 3 }).status).toBe(200);
    expect(Date.parse(passes.get(code).unusedUntil) - Date.parse(before)).toBe(3 * 86_400_000);
    expect(post("/api/passes/extend", { code, days: 0 }).status).toBe(400);
    expect(post("/api/passes/extend", { code, days: 366 }).status).toBe(400);
    expect(post("/api/passes/extend", { code: "SAJU-AAAAA-AAAAA", days: 1 }).status).toBe(404);

    expect(post("/api/passes/revoke", { code }).status).toBe(200);
    expect(passes.look(code).state).toBe("revoked");
    expect(post("/api/passes/revoke", { code: "nope" }).status).toBe(400);
  });

  it("매출은 받은 돈이 있는 이용권만 오늘(한국 시각)과 이번 달로 센다", () => {
    const { order } = orders.create({ depositor: "홍길동" });
    post("/api/orders/confirm", { id: order.id });
    post("/api/passes/issue", { questions: 1, days: 1, price: 0 }); // 무료는 빼고
    const refund = post("/api/passes/issue", { questions: 1, days: 1, price: 3000 }).body.pass.code;
    post("/api/passes/revoke", { code: refund }); // 중지한 것(환불)도 빼고
    expect(state().sales).toEqual({ today: { count: 1, sum: PRICE }, month: { count: 1, sum: PRICE } });
    clock = Date.parse("2026-12-13T15:00:00Z"); // 한국 시각 다음 날 0시
    cookie = signIn();
    expect(state().sales).toEqual({ today: { count: 0, sum: 0 }, month: { count: 1, sum: PRICE } });
    clock = Date.parse("2026-12-31T15:00:00Z"); // 한국 시각 1월 1일
    cookie = signIn();
    expect(state().sales.month).toEqual({ count: 0, sum: 0 });
  });

  it("없는 주소와 읽지 못한 본문", () => {
    expect(call("GET", "/api/nope", null, { cookie }).status).toBe(404);
    expect(call("POST", "/api/state", {}, { cookie }).status).toBe(404);
    expect(call("POST", "/api/orders/confirm", null, { cookie }).status).toBe(400);
  });
});

describe("기록 삭제(시험 자료 치우기)", () => {
  let cookie;
  beforeEach(() => {
    cookie = signIn();
  });
  const post = (pathname, body) => call("POST", pathname, body, { cookie });
  const state = () => call("GET", "/api/state", null, { cookie }).body;
  const has = (...p) => fs.existsSync(path.join(dir, ...p));
  const paidOrder = (plan = "basic") => {
    const { order } = orders.create({ depositor: "시험", plan });
    return { ...orders.confirm(order.id), key: order.key };
  };

  it("이용권을 지우면 주문·리포트까지 함께 빠지고, 매출에서도 빠지고, deleted 폴더에 남는다", () => {
    const o = paidOrder("report");
    passes.saveReport(o.passCode, { year: 2027 });
    expect(state().sales.today.count).toBe(1);
    expect(post("/api/passes/delete", { code: o.passCode }).status).toBe(200);
    expect(passes.get(o.passCode)).toBeNull();
    expect(passes.savedReport(o.passCode)).toBeNull();
    expect(orders.look(o.id, o.key)).toBeNull();
    const s = state();
    expect([s.passCount, s.paid.length, s.sales.today.count, s.broken.length]).toEqual([0, 0, 0, 0]);
    expect(has("deleted", `${o.passCode}.json`)).toBe(true);
    expect(has("deleted", "reports", `${o.passCode}.json`)).toBe(true);
    expect(has("deleted", "orders", `${o.id}.json`)).toBe(true);
  });

  it("발급한 주문을 지워도 그 이용권이 함께 빠지고, 다른 손님 것은 그대로다", () => {
    const o = paidOrder();
    const other = paidOrder();
    expect(post("/api/orders/delete", { id: o.id }).status).toBe(200);
    expect(passes.get(o.passCode)).toBeNull();
    expect(passes.get(other.passCode)).not.toBeNull();
    expect(state().paid.map((x) => x.id)).toEqual([other.id]);
  });

  it("주문 없이 직접 발급한 이용권도 지운다", () => {
    const p = passes.issue({ price: 0 });
    expect(post("/api/passes/delete", { code: p.code }).status).toBe(200);
    expect(passes.list()).toHaveLength(0);
  });

  it("입금을 기다리는 주문은 지우지 않고, 취소한 뒤에는 지운다", () => {
    const { order } = orders.create({ depositor: "시험" });
    expect(post("/api/orders/delete", { id: order.id }).status).toBe(409);
    expect(state().waiting).toHaveLength(1);
    post("/api/orders/cancel", { id: order.id });
    expect(state().canceled.map((x) => x.id)).toEqual([order.id]);
    expect(state().canceled[0].key).toBeUndefined();
    expect(post("/api/orders/delete", { id: order.id }).status).toBe(200);
    expect(state().canceled).toHaveLength(0);
  });

  it("리포트를 만드는 중이면 이용권도 주문도 지우지 않는다", () => {
    const o = paidOrder("report");
    const release = passes.lockReport(o.passCode);
    expect(post("/api/passes/delete", { code: o.passCode }).status).toBe(409);
    expect(passes.get(o.passCode)).not.toBeNull();
    expect(orders.look(o.id, o.key)?.status).toBe("paid");
    release();
    expect(post("/api/passes/delete", { code: o.passCode }).status).toBe(200);
  });

  it("없는 것·모양이 틀린 것은 거절하고, 로그인하지 않으면 지우지 못한다", () => {
    const p = passes.issue({ price: 0 });
    expect(call("POST", "/api/passes/delete", { code: p.code }).status).toBe(401);
    expect(passes.get(p.code)).not.toBeNull();
    expect(post("/api/passes/delete", { code: "../x" }).status).toBe(400);
    expect(post("/api/passes/delete", { code: "SAJU-AAAAA-AAAAA" }).status).toBe(404);
    expect(post("/api/orders/delete", { id: "../x" }).status).toBe(400);
    expect(post("/api/orders/delete", { id: "AAAAAA" }).status).toBe(409);
  });

  it("중간에 실패하면 이용권이 목록에 남아, 다시 눌러 마저 지울 수 있다", () => {
    const o = paidOrder("report");
    passes.saveReport(o.passCode, { year: 2027 });
    // 리포트를 옮길 자리에 폴더가 있으면 옮기지 못한다
    const block = path.join(dir, "deleted", "reports", `${o.passCode}.json`);
    fs.mkdirSync(path.join(block, "x"), { recursive: true });
    expect(() => post("/api/passes/delete", { code: o.passCode })).toThrow();
    expect(state().passes.map((p) => p.code)).toEqual([o.passCode]);
    fs.rmSync(block, { recursive: true });
    expect(post("/api/passes/delete", { code: o.passCode }).status).toBe(200);
    expect([passes.get(o.passCode), passes.savedReport(o.passCode), orders.look(o.id, o.key)]).toEqual([null, null, null]);
  });

  it("이용권 파일이 깨졌어도 주문을 지우면 함께 치운다", () => {
    const o = paidOrder();
    fs.writeFileSync(path.join(dir, `${o.passCode}.json`), "");
    expect(state().broken).toHaveLength(1);
    expect(post("/api/orders/delete", { id: o.id }).status).toBe(200);
    expect(state().broken).toHaveLength(0);
  });

  it("지운 직후 운영 서버가 옛 값을 다시 쓰면 한 번 더 지운다", () => {
    const p = passes.issue({ price: 0 });
    const file = path.join(dir, `${p.code}.json`);
    const old = fs.readFileSync(file, "utf8");
    let waits = 0;
    app = createAdminApp({ orders, passes, password: PASSWORD, now: () => clock, wait: () => waits++ === 0 && fs.writeFileSync(file, old) });
    cookie = signIn();
    expect(post("/api/passes/delete", { code: p.code }).status).toBe(200);
    expect(passes.get(p.code)).toBeNull();
  });
});

describe("운영 서버와 엇갈린 쓰기", () => {
  it("중지가 운영 서버의 쓰기에 덮이면 다시 중지한다(환불한 이용권이 계속 쓰이지 않게)", () => {
    const code = passes.issue({}).code;
    const file = path.join(dir, `${code}.json`);
    let raced = 0;
    // 첫 확인 직전에 운영 서버가 옛 내용(중지 전)을 덮어썼다고 꾸민다
    const stale = fs.readFileSync(file, "utf8");
    const racy = createAdminApp({ orders, passes, password: PASSWORD, now: () => clock, wait: () => raced++ === 0 && fs.writeFileSync(file, stale) });
    const token = readCookie(racy.handle({ method: "POST", pathname: "/api/login", body: { password: PASSWORD }, host: HOST, json: true }).headers["Set-Cookie"], "saju_admin");
    const out = racy.handle({ method: "POST", pathname: "/api/passes/revoke", body: { code }, host: HOST, json: true, cookie: `saju_admin=${token}` });
    expect(out.status).toBe(200);
    expect(raced).toBe(2);
    expect(passes.look(code).state).toBe("revoked");
  });

  it("연장이 덮이면 한 번만 다시 늘린다(두 번 늘어나지 않게)", () => {
    const code = passes.issue({}).code;
    const file = path.join(dir, `${code}.json`);
    const stale = fs.readFileSync(file, "utf8");
    const want = Date.parse(JSON.parse(stale).unusedUntil) + 3 * 86_400_000;
    let raced = 0;
    const racy = createAdminApp({ orders, passes, password: PASSWORD, now: () => clock, wait: () => raced++ === 0 && fs.writeFileSync(file, stale) });
    const token = readCookie(racy.handle({ method: "POST", pathname: "/api/login", body: { password: PASSWORD }, host: HOST, json: true }).headers["Set-Cookie"], "saju_admin");
    expect(racy.handle({ method: "POST", pathname: "/api/passes/extend", body: { code, days: 3 }, host: HOST, json: true, cookie: `saju_admin=${token}` }).status).toBe(200);
    expect(Date.parse(passes.get(code).unusedUntil)).toBe(want);
  });
});

describe("깨진 기록", () => {
  it("모양이 틀린 기록이 있어도 목록과 처리함이 멈추지 않는다", () => {
    fs.mkdirSync(path.join(dir, "unmatched"), { recursive: true });
    fs.writeFileSync(path.join(dir, "unmatched", "1797138207053-aaaaaa.json"), JSON.stringify({ name: "x", reason: "none" }));
    fs.writeFileSync(path.join(dir, "unmatched", "1797138207054-bbbbbb.json"), "[1,2]");
    fs.writeFileSync(path.join(dir, "unmatched", "1797138207055-cccccc.json"), "{broken");
    orders.deposit({ name: "모르는사람", amount: PRICE });
    const cookie = signIn();
    const s = call("GET", "/api/state", null, { cookie });
    expect(s.status).toBe(200);
    expect(s.body.unmatched.map((m) => m.name)).toEqual(["모르는사람", "x"]);
    expect(call("POST", "/api/unmatched/settle", { id: "1797138207053-aaaaaa" }, { cookie }).status).toBe(200);
  });
});

describe("관리 서버 프로세스", () => {
  const start = (env) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, ["admin/server.mjs"], { env: { ...process.env, PORT: "0", ...env }, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      const done = (v) => resolve({ child, out, ...v });
      child.stdout.on("data", (d) => {
        out += d;
        const m = out.match(/관리 페이지 시작 http:\/\/[^:]+:(\d+)/);
        if (m) done({ up: true, port: Number(m[1]) });
      });
      child.stderr.on("data", (d) => (out += d));
      child.on("exit", (code) => done({ up: false, code }));
    });
  const raw = (port, text) =>
    new Promise((resolve) => {
      const s = net.connect(port, "127.0.0.1", () => s.end(text));
      let got = "";
      s.on("data", (d) => (got += d));
      s.on("close", () => resolve(got));
      s.on("error", () => resolve(got));
    });

  it("운영 이용권 폴더가 아니면(orders 폴더 없음) 켜지지 않는다", async () => {
    const r = await start({ PASS_STORE_DIR: dir, ADMIN_PASSWORD: PASSWORD });
    expect(r.up).toBe(false);
    expect(r.out).toContain("orders 폴더가 없습니다");
  });

  it("이상한 요청 주소에도 죽지 않고, 너무 긴 본문은 413, 보안 머리글을 붙인다", async () => {
    fs.mkdirSync(path.join(dir, "orders"), { recursive: true });
    const r = await start({ PASS_STORE_DIR: dir, ADMIN_PASSWORD: PASSWORD });
    const port = r.port;
    expect(r.up).toBe(true);
    try {
      for (const target of ["//[::", "http://[", "//a:99999"]) expect(await raw(port, `GET ${target} HTTP/1.1\r\nHost: localhost:8788\r\nConnection: close\r\n\r\n`)).toMatch(/^HTTP\/1\.1 400/);
      const base = `http://127.0.0.1:${port}`;
      const health = await fetch(`${base}/healthz`);
      expect(health.status).toBe(200);
      const big = await fetch(`${base}/api/login`, { method: "POST", headers: { "Content-Type": "application/json", Host: "localhost:8788" }, body: JSON.stringify({ password: "x".repeat(5000) }) });
      expect(big.status).toBe(413);
      const page = await fetch(`${base}/`);
      expect(page.headers.get("content-security-policy")).toContain("default-src 'self'");
      expect(page.headers.get("x-content-type-options")).toBe("nosniff");
      expect((await fetch(`${base}/../.env`)).status).toBe(404);
      // 127.0.0.1:포트 로 들어온 요청은 정해 둔 주소가 아니다
      expect((await fetch(`${base}/api/state`)).status).toBe(421);
      expect(r.child.exitCode).toBeNull();
      fs.rmSync(path.join(dir, "orders"), { recursive: true, force: true });
      expect((await fetch(`${base}/healthz`)).status).toBe(503);
    } finally {
      r.child.kill();
    }
  });
});

describe("쿠키 읽기", () => {
  it("여러 쿠키 중 이름이 같은 것 하나", () => {
    expect(readCookie("a=1; saju_admin=xyz; b=2", "saju_admin")).toBe("xyz");
    expect(readCookie("xsaju_admin=1", "saju_admin")).toBeNull();
    expect(readCookie(undefined, "saju_admin")).toBeNull();
  });
});

describe("관리 페이지 유입 표", () => {
  it("유입 기록을 붙이지 않았으면 track 은 null", () => {
    expect(call("GET", "/api/state", null, { cookie: signIn() }).body.track).toBeNull();
  });

  it("최근 7일의 방문~입금을 광고 표시값별로 보여 준다", () => {
    const now = () => clock;
    const tracker = createTracker(path.join(dir, "track"), { now });
    app = createAdminApp({ orders, passes, tracker, password: PASSWORD, now });
    const AD = { source: "instagram", medium: "reels", campaign: "open", content: "v1" };
    const old = orders.create({ depositor: "옛손님", src: AD }).order; // 8일 전 주문은 세지 않는다
    clock += 8 * 86_400_000;
    tracker.record("visit", AD);
    tracker.record("visit", AD);
    tracker.record("chart", AD);
    tracker.record("visit", null);
    const paid = orders.create({ depositor: "홍길동", src: AD }).order;
    orders.create({ depositor: "김철수" });
    orders.confirm(paid.id);
    const { track } = call("GET", "/api/state", null, { cookie: signIn() }).body;
    expect(track.days).toBe(7);
    expect(track.rows).toEqual([
      { label: "instagram / reels / open / v1", visit: 2, chart: 1, reading: 0, consult: 0, buy: 0, order: 1, paid: 1, revenue: PRICE },
      { label: "(표시 없음)", visit: 1, chart: 0, reading: 0, consult: 0, buy: 0, order: 1, paid: 0, revenue: 0 },
    ]);
    expect(old.id).not.toBe(paid.id);
  });
});
