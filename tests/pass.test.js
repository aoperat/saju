import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createPassStore } from "../server/pass/store.js";
import { createPassDesk, passTryLimits } from "../server/pass/desk.js";
import { createRateLimiter } from "../server/rateLimit.js";
import { createConsultGate } from "../server/reading/consult.js";
import { normalizePassCode, PASS_CODE_PATTERN, PASS_PLANS } from "../src/data/passPlans.js";

const DAY = 24 * 60 * 60 * 1000;
let dir;
let clock;
const now = () => clock;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "saju-pass-"));
  clock = Date.parse("2026-12-13T00:00:00Z");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const makeStore = () => createPassStore(dir, { now });
const makeDesk = (store, perKey = 3) => createPassDesk({ store, tries: createRateLimiter({ perKey, windowMs: 3600_000, daily: Infinity, now }) });

describe("이용권 코드", () => {
  it("발급한 코드는 정해진 모양이고 서로 다르다", () => {
    const store = makeStore();
    const codes = Array.from({ length: 50 }, () => store.issue().code);
    expect(codes.every((c) => PASS_CODE_PATTERN.test(c))).toBe(true);
    expect(new Set(codes).size).toBe(50);
  });

  it("손님이 적은 모양을 다듬는다", () => {
    expect(normalizePassCode("saju-abcde-fgh23")).toBe("SAJU-ABCDE-FGH23");
    expect(normalizePassCode(" SAJU ABCDE FGH23 ")).toBe("SAJU-ABCDE-FGH23");
    expect(normalizePassCode("abcdefgh23")).toBe("SAJU-ABCDE-FGH23");
    // 뒤 열 글자가 SAJU 로 시작하는 코드를 SAJU- 없이 적어도 받는다
    expect(normalizePassCode("sajua bcdef")).toBe("SAJU-SAJUA-BCDEF");
    expect(normalizePassCode("SAJU-SAJUA-BCDEF")).toBe("SAJU-SAJUA-BCDEF");
  });

  it.each([["SAJU-ABCDE-FGH2"], ["SAJU-ABCDE-FGH2O"], ["SAJU-ABCDE-FGH21"], [""], [null], [123], ["../../etc/passwd"], ["A".repeat(60)]])(
    "모양이 틀린 코드 %j 는 받지 않는다",
    (input) => {
      expect(normalizePassCode(input)).toBeNull();
      expect(makeStore().look(input)).toBeNull();
    }
  );
});

describe("이용권 저장소", () => {
  it("발급하면 상품의 횟수·기간을 갖고, 메모는 손님용 조회에 나오지 않는다", () => {
    const store = makeStore();
    const p = store.issue({ note: "홍길동 12/13 입금" });
    expect(p).toMatchObject({ questions: PASS_PLANS.basic.questions, days: PASS_PLANS.basic.days, price: PASS_PLANS.basic.price, used: 0 });
    const seen = store.look(p.code);
    expect(seen).toMatchObject({ state: "ok", left: PASS_PLANS.basic.questions, expiresAt: null });
    expect(JSON.stringify(seen)).not.toContain("홍길동");
    expect(store.get(p.code).note).toBe("홍길동 12/13 입금");
  });

  it("쓸 때마다 한 번씩 줄고, 다 쓰면 더 깎이지 않는다", () => {
    const store = makeStore();
    const { code } = store.issue({ questions: 2 });
    expect(store.take(code)).toBe(true);
    expect(store.look(code).left).toBe(1);
    expect(store.take(code)).toBe(true);
    expect(store.look(code)).toMatchObject({ state: "used_up", left: 0 });
    expect(store.take(code)).toBe(false);
    expect(store.get(code).used).toBe(2);
  });

  it("기간은 처음 쓴 날부터 세고, 마지막 날은 한국 시각으로 그날 밤까지다", () => {
    const store = makeStore();
    const { code } = store.issue({ days: 7 });
    clock += 30 * DAY; // 사 두고 한 달 뒤(한국 시각 1월 12일 오전 9시)에 처음 씀
    expect(store.look(code).state).toBe("ok");
    expect(store.take(code)).toBe(true);
    const end = Date.parse("2027-01-19T23:59:59.999+09:00");
    expect(Date.parse(store.look(code).expiresAt)).toBe(end);
    clock = end - 1;
    expect(store.take(code)).toBe(true);
    clock = end;
    expect(store.look(code).state).toBe("expired");
    expect(store.take(code)).toBe(false);
  });

  it("자정 직후에 처음 써도 7일째 되는 날 밤까지 쓴다", () => {
    const store = makeStore();
    const { code } = store.issue({ days: 7 });
    clock = Date.parse("2026-12-13T00:30:00+09:00");
    store.take(code);
    expect(store.look(code).expiresAt).toBe(new Date(Date.parse("2026-12-20T23:59:59.999+09:00")).toISOString());
  });

  it("한 번도 안 쓴 이용권은 발급 1년 뒤에 끝난다", () => {
    const store = makeStore();
    const { code } = store.issue();
    clock += 365 * DAY - 1;
    expect(store.look(code).state).toBe("ok");
    clock += 1;
    expect(store.look(code).state).toBe("expired");
  });

  it("되돌리면 횟수가 돌아오고, 0 아래로는 내려가지 않는다", () => {
    const store = makeStore();
    const { code } = store.issue({ questions: 3 });
    store.giveBack(code);
    expect(store.get(code).used).toBe(0);
    store.take(code);
    store.giveBack(code);
    expect(store.look(code).left).toBe(3);
  });

  it("처음 쓴 한 번을 되돌리면 기간도 시작 전으로 돌아간다", () => {
    const store = makeStore();
    const { code } = store.issue({ questions: 3 });
    store.take(code);
    expect(store.look(code).expiresAt).not.toBeNull();
    expect(store.giveBack(code)).toBe(true);
    expect(store.get(code)).toMatchObject({ used: 0, firstUsedAt: null, expiresAt: null });
    // 답을 받은 질문이 하나라도 남아 있으면 기간은 그대로다
    store.take(code);
    const started = store.look(code).expiresAt;
    store.take(code);
    store.giveBack(code);
    expect(store.get(code)).toMatchObject({ used: 1, expiresAt: started });
  });

  it("답 없이 돌려주는 것은 이용권마다 발급 횟수만큼까지다", () => {
    const store = makeStore();
    const { code } = store.issue({ questions: 2 });
    for (let i = 0; i < 2; i++) {
      store.take(code);
      expect(store.giveBack(code, { waive: true })).toBe(true);
    }
    store.take(code);
    expect(store.giveBack(code, { waive: true })).toBe(false);
    expect(store.get(code)).toMatchObject({ used: 1, waived: 2 });
    // 비용이 들지 않은 실패는 한도와 상관없이 돌려준다
    expect(store.giveBack(code)).toBe(true);
  });

  it("기한을 늘린다: 쓰던 이용권은 끝나는 날이, 안 쓴 이용권은 쓸 수 있는 기한이 밀린다", () => {
    const store = makeStore();
    const used = store.issue({ days: 7 }).code;
    const unused = store.issue().code;
    store.take(used);
    const before = Date.parse(store.look(used).expiresAt);
    expect(Date.parse(store.extend(used, 3).expiresAt)).toBe(before + 3 * DAY);
    expect(Date.parse(store.extend(unused, 3).unusedUntil)).toBe(clock + 368 * DAY);
    expect(store.look(unused).expiresAt).toBeNull();
    // 이미 끝난 이용권은 지금부터 센다
    clock = before + 10 * DAY;
    expect(store.look(used).state).toBe("expired");
    store.extend(used, 2);
    expect(store.look(used).state).toBe("ok");
    expect(Date.parse(store.look(used).expiresAt)).toBeGreaterThan(clock + DAY);
    expect(store.extend("SAJU-AAAAA-AAAAA", 3)).toBeNull();
    expect(() => store.extend(used, 0)).toThrow();
  });

  it("받은 돈을 따로 적을 수 있다(그냥 준 이용권은 0)", () => {
    const store = makeStore();
    expect(store.issue({ price: 0 }).price).toBe(0);
    expect(store.issue({ questions: 30, price: 9000 }).price).toBe(9000);
    expect(() => store.issue({ price: -1 })).toThrow();
  });

  it("깨진 파일은 없는 코드로 보이고, 운영자 목록에는 따로 알려 준다", () => {
    const store = makeStore();
    const { code } = store.issue();
    fs.writeFileSync(path.join(dir, "SAJU-BBBBB-BBBBB.json"), "");
    expect(store.look("SAJU-BBBBB-BBBBB")).toBeNull();
    expect(store.take("SAJU-BBBBB-BBBBB")).toBe(false);
    expect(store.list().map((p) => p.code)).toEqual([code]);
    expect(store.broken()).toEqual(["SAJU-BBBBB-BBBBB.json"]);
  });

  it("중지한 이용권은 쓸 수 없다", () => {
    const store = makeStore();
    const { code } = store.issue();
    store.take(code);
    expect(store.revoke(code).revokedAt).toBeTruthy();
    expect(store.look(code).state).toBe("revoked");
    expect(store.take(code)).toBe(false);
    expect(store.revoke("SAJU-AAAAA-AAAAA")).toBeNull();
  });

  it("파일로 남아 서버를 다시 켜도 이어진다", () => {
    const { code } = makeStore().issue({ questions: 5 });
    makeStore().take(code);
    expect(makeStore().look(code).left).toBe(4);
    expect(makeStore().list().map((p) => p.code)).toEqual([code]);
  });

  it("잘못된 발급 값은 거절한다", () => {
    const store = makeStore();
    expect(() => store.issue({ plan: "none" })).toThrow();
    expect(() => store.issue({ questions: 0 })).toThrow();
    expect(() => store.issue({ days: 1.5 })).toThrow();
  });
});

describe("이용권 창구", () => {
  it("저장소가 없으면 코드를 모두 무시한다", () => {
    const desk = makeDesk(null);
    expect(desk.enabled).toBe(false);
    expect(desk.check("ip", "SAJU-ABCDE-FGH23")).toBeNull();
    expect(desk.take("SAJU-ABCDE-FGH23")).toBe(false);
  });

  it("코드를 보내지 않으면 아무것도 세지 않는다", () => {
    const desk = makeDesk(makeStore(), 1);
    expect(desk.check("ip", undefined)).toBeNull();
    expect(desk.check("ip", "")).toBeNull();
    expect(desk.check("ip", "SAJU-AAAAA-AAAAA")).toEqual({ state: "unknown" });
  });

  it("틀린 코드를 되풀이하면 그 주소의 없는 코드는 잠시 확인해 주지 않지만, 있는 코드는 계속 받는다", () => {
    const store = makeStore();
    const { code } = store.issue();
    const desk = makeDesk(store, 3);
    for (let i = 0; i < 3; i++) expect(desk.check("shared", "SAJU-AAAAA-AAAA" + "ABC"[i])).toEqual({ state: "unknown" });
    expect(desk.check("shared", "SAJU-AAAAA-AAAAD")).toEqual({ state: "locked" });
    expect(desk.check("shared", "엉뚱한 값")).toEqual({ state: "locked" });
    // 같은 주소를 쓰는 다른 손님의 맞는 코드는 막히지 않고, 맞는 코드는 횟수에 세지 않는다
    for (let i = 0; i < 10; i++) expect(desk.check("shared", code)).toMatchObject({ state: "ok", code });
    clock += 3600_000;
    expect(desk.check("shared", "SAJU-AAAAA-AAAAD")).toEqual({ state: "unknown" });
  });

  it("기본 제한은 한 시간에 10번", () => {
    expect(passTryLimits({})).toMatchObject({ perKey: 10, windowMs: 3600_000 });
    expect(passTryLimits({ PASS_TRIES_PER_HOUR: "3" }).perKey).toBe(3);
  });
});

describe("상담 창구와 이용권", () => {
  const ok = { status: 200, body: { ok: true, reply: { headline: "h", text: "t" } }, billed: true };
  const setup = ({ answers = [ok], perKey = 2, daily = 100, questions = 3 } = {}) => {
    const store = makeStore();
    const { code } = store.issue({ questions });
    const calls = [];
    const service = {
      validate: (b) => (b?.valid ? b : null),
      answer: async (req) => {
        calls.push(req);
        const next = answers[Math.min(calls.length - 1, answers.length - 1)];
        if (next instanceof Error) throw next;
        return next;
      },
    };
    const limiter = createRateLimiter({ perKey, windowMs: DAY, daily, now });
    const gate = createConsultGate({ service, limiter, passes: makeDesk(store) });
    return { gate, store, code, calls, limiter };
  };
  const body = { valid: true };

  it("이용권이 있으면 이용권에서 깎고 무료 횟수는 그대로 둔다", async () => {
    const { gate, store, code, limiter } = setup();
    const out = await gate.ask("ip", body, code);
    expect(out.status).toBe(200);
    expect(out.paid).toBe(true);
    expect(out.body.quota).toMatchObject({ remaining: 2, limit: 3, pass: { state: "ok", left: 2 } });
    expect(store.look(code).left).toBe(2);
    expect(limiter.remaining("ip")).toBe(2);
    expect(limiter.stats().used).toBe(0);
  });

  it("응답에 코드나 메모를 싣지 않는다", async () => {
    const { gate, code } = setup();
    const out = await gate.ask("ip", body, code);
    expect(JSON.stringify(out.body)).not.toContain(code);
    expect(JSON.stringify(gate.quota("ip", code).body)).not.toContain(code);
  });

  it("무료 횟수와 하루 전체 상한이 다 차도 이용권은 쓸 수 있다", async () => {
    const { gate, code } = setup({ perKey: 1, daily: 1 });
    expect((await gate.ask("ip", body)).status).toBe(200);
    expect((await gate.ask("ip", body)).status).toBe(429);
    const paid = await gate.ask("ip", body, code);
    expect(paid.status).toBe(200);
    expect(paid.body.quota.pass.left).toBe(2);
  });

  it("이용권을 다 쓰면 무료 횟수로 넘어가고 상태를 알려 준다", async () => {
    const { gate, code, limiter } = setup({ questions: 1, perKey: 1 });
    const last = await gate.ask("ip", body, code);
    expect(last.body.quota).toMatchObject({ remaining: 1, limit: 1, pass: { state: "used_up", left: 0 } });
    const free = await gate.ask("ip", body, code);
    expect(free.status).toBe(200);
    expect(free.paid).toBeUndefined();
    expect(limiter.remaining("ip")).toBe(0);
    const none = await gate.ask("ip", body, code);
    expect(none.status).toBe(429);
    expect(none.body.error.code).toBe("consult_limit");
    expect(none.body.quota.pass.state).toBe("used_up");
  });

  it("비용이 들지 않고 끝난 질문은 이용권에서 깎지 않는다", async () => {
    const unbilled = { status: 503, body: { ok: false, error: { code: "no_api_key" } } };
    const { gate, store, code } = setup({ answers: [unbilled] });
    const out = await gate.ask("ip", body, code);
    expect(out.status).toBe(503);
    expect(out.paid).toBe(false);
    expect(store.look(code).left).toBe(3);
    expect(out.body.quota.pass.left).toBe(3);
    // 첫 질문이 답 없이 끝났으면 기간도 시작하지 않는다
    expect(out.body.quota.pass.expiresAt).toBeNull();
    expect(store.get(code).firstUsedAt).toBeNull();
  });

  it("모델이 거절했거나 틀린 답을 내도 답을 못 받았으므로 깎지 않는다(안내 화면의 약속)", async () => {
    const refused = { status: 502, body: { ok: false, error: { code: "refused" } }, billed: true };
    const { gate, store, code } = setup({ answers: [refused] });
    const out = await gate.ask("ip", body, code);
    expect(out.status).toBe(502);
    expect(out.paid).toBe(false);
    expect(out.body.quota.pass).toMatchObject({ state: "ok", left: 3 });
    expect(store.look(code).left).toBe(3);
  });

  it("답 없는 요청이 이용권 횟수만큼 되풀이되면 그 뒤로는 깎는다", async () => {
    const refused = { status: 502, body: { ok: false, error: { code: "refused" } }, billed: true };
    const { gate, store, code, limiter } = setup({ answers: [refused], questions: 2 });
    await gate.ask("ip", body, code);
    await gate.ask("ip", body, code);
    expect(store.look(code).left).toBe(2);
    const third = await gate.ask("ip", body, code);
    expect(third.paid).toBe(true);
    expect(store.look(code).left).toBe(1);
    // 무료 횟수는 건드리지 않는다
    expect(limiter.remaining("ip")).toBe(2);
  });

  it("횟수를 되돌리다 저장에 실패해도 응답은 그대로 보낸다", async () => {
    const unbilled = { status: 503, body: { ok: false, error: { code: "no_api_key" } } };
    const store = makeStore();
    const { code } = store.issue();
    const desk = makeDesk(store);
    const gate = createConsultGate({
      service: { validate: (b) => b, answer: async () => unbilled },
      limiter: createRateLimiter({ perKey: 2, windowMs: DAY, daily: 10, now }),
      passes: { ...desk, giveBack: () => { throw new Error("disk"); } },
    });
    const out = await gate.ask("ip", body, code);
    expect(out.status).toBe(503);
    expect(out.paid).toBe(true);
  });

  it("틀린 코드로 잠긴 주소에서도 맞는 이용권으로는 물어볼 수 있다", async () => {
    const { gate, store, code } = setup({ perKey: 0 });
    for (let i = 0; i < 5; i++) gate.quota("ip", "SAJU-AAAAA-AAAA" + "ABCDE"[i]);
    expect(gate.quota("ip", "SAJU-AAAAA-AAAAF").body.quota.pass).toEqual({ state: "locked" });
    const out = await gate.ask("ip", body, code);
    expect(out.status).toBe(200);
    expect(store.look(code).left).toBe(2);
  });

  it("답을 만들다 오류가 나면 횟수를 돌려준다", async () => {
    const { gate, store, code } = setup({ answers: [new Error("boom")] });
    await expect(gate.ask("ip", body, code)).rejects.toThrow("boom");
    expect(store.look(code).left).toBe(3);
  });

  it("형식이 틀린 요청은 모델을 부르지도, 이용권을 깎지도 않는다", async () => {
    const { gate, store, code, calls } = setup();
    const out = await gate.ask("ip", { valid: false }, code);
    expect(out.status).toBe(400);
    expect(calls.length).toBe(0);
    expect(store.look(code).left).toBe(3);
  });

  it("없는 코드는 무료 횟수로 답하고 모르는 코드라고 알려 준다", async () => {
    const { gate, limiter } = setup();
    const out = await gate.ask("ip", body, "SAJU-AAAAA-AAAAA");
    expect(out.status).toBe(200);
    expect(out.body.quota).toMatchObject({ remaining: 1, pass: { state: "unknown" } });
    expect(limiter.remaining("ip")).toBe(1);
  });

  it("동시에 여러 번 보내도 남은 횟수보다 많이 답하지 않는다", async () => {
    const { gate, store, code, calls } = setup({ questions: 2, perKey: 0 });
    const outs = await Promise.all(Array.from({ length: 5 }, () => gate.ask("ip", body, code)));
    expect(outs.filter((o) => o.status === 200).length).toBe(2);
    expect(outs.filter((o) => o.status === 429).length).toBe(3);
    expect(calls.length).toBe(2);
    expect(store.get(code).used).toBe(2);
  });

  it("남은 횟수 조회: 이용권이 있으면 이용권 기준, 없으면 무료 기준", () => {
    const { gate, code } = setup();
    expect(gate.quota("ip").body.quota).toEqual({ remaining: 2, limit: 2, passes: true });
    expect(gate.quota("ip", code).body.quota).toMatchObject({ remaining: 3, limit: 3, pass: { state: "ok", left: 3, expiresAt: null } });
  });

  it("이용권 창구 없이 만든 상담 창구는 전과 똑같이 동작한다", async () => {
    const limiter = createRateLimiter({ perKey: 1, windowMs: DAY, daily: 10, now });
    const gate = createConsultGate({ service: { validate: (b) => b, answer: async () => ok }, limiter });
    const out = await gate.ask("ip", body, "SAJU-AAAAA-AAAAA");
    expect(out.body.quota).toEqual({ remaining: 0, limit: 1 });
    expect(gate.quota("ip", "SAJU-AAAAA-AAAAA").body.quota).toEqual({ remaining: 0, limit: 1 });
  });
});

describe("이용권 발급 도구", () => {
  const run = (...args) => spawnSync(process.execPath, ["scripts/pass.mjs", ...args], { encoding: "utf8", env: { ...process.env, PASS_STORE_DIR: dir } });
  const files = () => fs.readdirSync(dir).filter((n) => n.endsWith(".json"));
  const only = () => JSON.parse(fs.readFileSync(path.join(dir, files()[0]), "utf8"));

  it("발급하고, 값을 따로 주면 그 값으로 만든다", () => {
    expect(run("issue", "--note", "홍길동").status).toBe(0);
    expect(only()).toMatchObject({ questions: PASS_PLANS.basic.questions, days: PASS_PLANS.basic.days, price: PASS_PLANS.basic.price, note: "홍길동" });
    fs.rmSync(path.join(dir, files()[0]));
    expect(run("issue", "--questions", "30", "--days", "30", "--price", "0").status).toBe(0);
    expect(only()).toMatchObject({ questions: 30, days: 30, price: 0 });
  });

  it.each([
    [["issue", "--questions", "--days", "30"]],
    [["issue", "--days"]],
    [["issue", "--note"]],
    [["issue", "--qustions", "30"]],
    [["issue", "--questions", "0"]],
    [["issue", "--questions", "3.5"]],
    [["issue", "--count", "true"]],
    [["issue", "--plan", "none"]],
    [["extend", "SAJU-AAAAA-AAAAA"]],
    [["revoke", "SAJU-AAAAA-AAAAA"]],
    [["nothing"]],
  ])("잘못된 명령 %j 은 아무것도 만들지 않고 멈춘다", (args) => {
    expect(run(...args).status).toBe(1);
    expect(files()).toEqual([]);
  });

  it("기한을 늘리고 중지한다", () => {
    run("issue");
    const { code, unusedUntil } = only();
    expect(run("extend", code, "--days", "3").status).toBe(0);
    expect(Date.parse(only().unusedUntil)).toBeGreaterThanOrEqual(Date.parse(unusedUntil) + 3 * DAY);
    const out = run("revoke", code);
    expect(out.status).toBe(0);
    expect(out.stdout).toContain("중지됨");
    expect(only().revokedAt).toBeTruthy();
  });
});

describe("오픈 특가", () => {
  it("끝나는 날(한국 날짜)까지는 특가, 그 뒤에는 제값", async () => {
    const { passSale } = await import("../src/data/passPlans.js");
    const sale = { price: 8900, until: "2026-12-20" };
    expect(passSale(18900, Date.parse("2026-12-20T14:59:59Z"), sale)).toEqual({ price: 8900, regular: 18900, until: "2026-12-20" }); // 한국 20일 23:59
    expect(passSale(18900, Date.parse("2026-12-20T15:00:00Z"), sale)).toBeNull(); // 한국 21일 00:00
    expect(passSale(18900, Date.parse("2030-01-01T00:00:00Z"), { price: 8900, until: null })).toMatchObject({ price: 8900 });
    expect(passSale(18900, 0, null)).toBeNull();
    expect(passSale(8900, 0, { price: 8900, until: null })).toBeNull(); // 제값보다 싸지 않으면 특가가 아니다
  });

  it("신년운세 리포트는 2027년 입춘날까지 5,900원, 다음 날부터 14,900원", async () => {
    const { planSale, saleText } = await import("../src/data/passPlans.js");
    const sale = planSale(PASS_PLANS.report, Date.parse("2027-02-04T14:59:59Z"));
    expect(sale).toEqual({ price: 5900, regular: 14900, until: "2027-02-04" });
    expect(saleText(sale)).toBe("오픈 특가 · 2027년 2월 4일까지 · 이후 14,900원");
    expect(planSale(PASS_PLANS.report, Date.parse("2027-02-04T15:00:00Z"))).toBeNull();
    // 상담 이용권도 같은 날까지
    expect(planSale(PASS_PLANS.basic, Date.parse("2027-02-04T14:59:59Z"))).toEqual({ price: 8900, regular: 18900, until: "2027-02-04" });
    expect(planSale(PASS_PLANS.basic, Date.parse("2027-02-04T15:00:00Z"))).toBeNull();
  });

  it("이용권 값은 지금 특가 여부를 따른다", async () => {
    const { PASS_SALE, passSale } = await import("../src/data/passPlans.js");
    const p = PASS_PLANS.basic;
    expect(p.regularPrice).toBe(18900);
    expect(p.price).toBe(passSale(p.regularPrice) ? PASS_SALE.price : p.regularPrice);
  });
});
