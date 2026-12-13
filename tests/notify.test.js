import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { passNotice, createPcNotifier, showToast, toastEnv, NOTIFY_MAX, NOTIFY_WINDOW_MS, NOTIFIED_EVENTS } from "../server/notify.mjs";
import { createPassStore } from "../server/pass/store.js";
import { createOrderStore } from "../server/pass/orders.js";
import { createOrderApi, DEPOSIT_SECRET_MIN } from "../server/pass/orderApi.js";
import { createRateLimiter } from "../server/rateLimit.js";
import { PASS_PLANS } from "../src/data/passPlans.js";

describe("PC 알림 글", () => {
  it("새 신청은 보내는 사람 이름과 금액을 알린다", () => {
    const m = passNotice("order new", { order: { depositor: "홍길동37", amount: 8900 } });
    expect(m.title).toBe("새 이용권 신청");
    expect(m.body).toContain("보내는 사람 홍길동37 · 8,900원");
  });

  it("응답 모양이 이상해도 깨지지 않는다", () => {
    expect(passNotice("order new", {}).title).toBe("새 이용권 신청");
    expect(passNotice("order new", { order: { depositor: 3, amount: "x" } }).body).not.toContain("undefined");
  });

  it("자동 발급과 사람이 봐야 하는 입금을 알린다", () => {
    expect(passNotice("notice matched").title).toContain("자동 발급");
    expect(passNotice("deposit matched").title).toContain("자동 발급");
    for (const e of ["notice unread", "notice none", "deposit none", "deposit bad_input"]) expect(passNotice(e).title).toBe("확인이 필요한 입금");
    for (const e of ["notice busy", "deposit busy"]) expect(passNotice(e).title).toContain("밀렸습니다");
    for (const e of NOTIFIED_EVENTS.filter((e) => e !== "order new")) expect(passNotice(e).kind).toBe("deposit");
    expect(passNotice("order new").kind).toBe("order");
  });

  it("새 신청과 사람이 봐야 하는 입금은 알람, 자동 발급은 보통 알림", () => {
    expect(passNotice("order new").alarm).toBe(true);
    for (const e of ["notice unread", "notice none", "deposit none", "deposit bad_input", "notice busy", "deposit busy"]) expect(passNotice(e).alarm).toBe(true);
    for (const e of ["notice matched", "deposit matched"]) expect(passNotice(e).alarm).toBeFalsy();
  });

  it("알릴 일이 아니면 null", () => {
    for (const e of ["notice ignored", "deposit duplicate", "deposit bad_key", "notice bad_body", "notice empty", "toString", "__proto__"]) expect(passNotice(e)).toBeNull();
  });
});

describe("PC 알림 보내기", () => {
  const msg = { title: "t", body: "b" };

  it("꺼져 있거나 Windows 가 아니면 띄우지 않는다", () => {
    const shown = [];
    const show = (m) => shown.push(m);
    expect(createPcNotifier({ enabled: false, platform: "win32", show })(msg)).toBe(false);
    expect(createPcNotifier({ enabled: true, platform: "linux", show })(msg)).toBe(false);
    expect(shown).toEqual([]);
  });

  it("켜져 있으면 띄우고, null 은 무시한다", () => {
    const shown = [];
    const notify = createPcNotifier({ enabled: true, platform: "win32", show: (m) => shown.push(m) });
    expect(notify(null)).toBe(false);
    expect(notify(msg)).toBe(true);
    expect(shown).toEqual([msg]);
  });

  it("신청 알림이 많아도 입금 알림은 막히지 않는다", () => {
    let count = 0;
    const notify = createPcNotifier({ enabled: true, platform: "win32", show: () => count++, now: () => 0 });
    for (let i = 0; i < NOTIFY_MAX + 3; i++) notify({ kind: "order", title: "t", body: "b" });
    expect(notify({ kind: "order", title: "t", body: "b" })).toBe(false);
    expect(notify({ kind: "deposit", title: "t", body: "b" })).toBe(true);
    expect(count).toBe(NOTIFY_MAX + 1);
  });

  it("10분에 정해진 수까지만 띄우고, 시간이 지나면 다시 띄운다", () => {
    let t = 0;
    const logs = [];
    let count = 0;
    const notify = createPcNotifier({ enabled: true, platform: "win32", show: () => count++, now: () => t, log: (s) => logs.push(s) });
    for (let i = 0; i < NOTIFY_MAX + 5; i++) notify(msg);
    expect(count).toBe(NOTIFY_MAX);
    expect(logs).toHaveLength(1);
    t += NOTIFY_WINDOW_MS;
    expect(notify(msg)).toBe(true);
    expect(count).toBe(NOTIFY_MAX + 1);
  });

  it("띄우다 실패해도 던지지 않고 기록만 남긴다", () => {
    const logs = [];
    const notify = createPcNotifier({ enabled: true, platform: "win32", show: () => { throw new Error("boom"); }, log: (s) => logs.push(s) });
    expect(notify(msg)).toBe(false);
    expect(logs[0]).toContain("boom");
    const late = createPcNotifier({ enabled: true, platform: "win32", show: (_m, onError) => onError("no shell"), log: (s) => logs.push(s) });
    expect(late(msg)).toBe(true);
    expect(logs[1]).toContain("no shell");
  });
});

describe("주문 창구가 실제로 내는 사건과 맞는다", () => {
  let dir;
  afterEach(() => dir && fs.rmSync(dir, { recursive: true, force: true }));
  it("신청·자동 발급·이름은 맞는데 금액이 다른 입금·읽지 못한 알림이 모두 알림이 된다", () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "saju-notify-"));
    const passes = createPassStore(dir);
    const orders = createOrderStore(dir, { passes, lockWaitMs: 0 });
    const secret = "s".repeat(DEPOSIT_SECRET_MIN);
    const a = createOrderApi({ orders, limiter: createRateLimiter({ perKey: 9, windowMs: 1e6, daily: Infinity }), tries: createRateLimiter(), secret });
    const call = (pathname, body, key = "ip") => a.handle({ method: "POST", pathname, body, key, depositKey: secret });
    const events = [];
    const o1 = call("/api/pass/order", { depositor: "홍길동" });
    events.push(o1.event);
    const label = o1.body.order.depositor;
    const won = PASS_PLANS.basic.price.toLocaleString("ko-KR");
    const o2 = call("/api/pass/order", { depositor: "김철수" }, "ip2");
    events.push(call("/api/pass/deposit/notice", { text: `${o2.body.order.depositor}님이 1,000원을 보냈어요` }).event); // 금액이 다름
    events.push(call("/api/pass/deposit/notice", { text: `${label}님이 ${won}원을 보냈어요` }).event);
    events.push(call("/api/pass/deposit/notice", { text: `입금 ${won}원 알수없음` }).event);
    expect(events).toEqual(["order new", "notice none", "notice matched", "notice unread"]);
    for (const e of events) expect(passNotice(e, {})).not.toBeNull();
  });
});

describe("토스트 띄우기", () => {
  const fakeChild = () => {
    const c = new EventEmitter();
    c.stderr = new EventEmitter();
    c.killed = false;
    c.kill = () => (c.killed = true);
    return c;
  };

  it("PowerShell 에는 꼭 필요한 환경 변수와 알림 글만 넘긴다", () => {
    const env = toastEnv({ title: "t".repeat(500), body: "b" }, { ANTHROPIC_API_KEY: "secret", PASS_DEPOSIT_SECRET: "x", SystemRoot: "C:\\Windows", PATH: "p" });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.PASS_DEPOSIT_SECRET).toBeUndefined();
    expect(env.SystemRoot).toBe("C:\\Windows");
    expect(env.SAJU_TOAST_TITLE).toHaveLength(120);
    expect(env.SAJU_TOAST_URL).toBe("http://localhost:8788/");
    expect(env.SAJU_TOAST_ALARM).toBe("0");
    expect(toastEnv({ title: "t", body: "b", alarm: true }, {}).SAJU_TOAST_ALARM).toBe("1");
  });

  it("실패와 멈춤을 알려 주고, 멈춘 것은 끈다", async () => {
    const errors = [];
    let child;
    showToast({ title: "t", body: "b" }, (e) => errors.push(e), { run: () => (child = fakeChild()), timeoutMs: 10 });
    child.stderr.emit("data", "boom line");
    child.emit("exit", 1, null);
    expect(errors).toEqual(["boom line"]);

    showToast({ title: "t", body: "b" }, (e) => errors.push(e), { run: () => (child = fakeChild()), timeoutMs: 10 });
    child.emit("error", new Error("ENOENT"));
    expect(errors.at(-1)).toBe("ENOENT");

    showToast({ title: "t", body: "b" }, (e) => errors.push(e), { run: () => (child = fakeChild()), timeoutMs: 10 });
    await new Promise((r) => setTimeout(r, 30));
    expect(child.killed).toBe(true);
    expect(errors.at(-1)).toBe("시간 초과");
    child.emit("exit", null, "SIGTERM");
    expect(errors.at(-1)).toBe("시간 초과");

    const before = errors.length;
    showToast({ title: "t", body: "b" }, (e) => errors.push(e), { run: () => (child = fakeChild()), timeoutMs: 10 });
    child.emit("exit", 0, null);
    await new Promise((r) => setTimeout(r, 30));
    expect(errors.length).toBe(before);
  });
});
