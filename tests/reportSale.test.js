// 신년운세 리포트 판매: 주문 → 입금 → 리포트 코드 발급, 리포트 창구의 코드 규칙, 상담에서 리포트 코드 거절,
// 관리 페이지 직접 발급, 새 신청 알림 글. 모델은 모의(mock) 클라이언트로 돌린다. 실제 Anthropic 호출은 없다.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { computeChart } from "../src/saju/chart.js";
import { toReadingRequest } from "../src/saju/readingRequest.js";
import { PASS_PLANS, formatWon, planKind } from "../src/data/passPlans.js";
import { createPassStore, REPORT_LOCK_STALE_MS } from "../server/pass/store.js";
import { createPassDesk, passTryLimits } from "../server/pass/desk.js";
import { createOrderStore } from "../server/pass/orders.js";
import { createOrderApi, orderLimits, DEPOSIT_SECRET_MIN } from "../server/pass/orderApi.js";
import { createRateLimiter } from "../server/rateLimit.js";
import {
  createYearReportService,
  createReportGate,
  reportChartKey,
  reportPreviewOpen,
  REPORT_FAIL_LIMIT,
} from "../server/reading/yearReport.js";
import { previewInBundle } from "../vite.config.js";
import { describeBirth } from "../src/components/YearReport.jsx";
import { createConsultGate, consultLimits } from "../server/reading/consult.js";
import { createAdminApp, readCookie } from "../admin/app.mjs";
import { passNotice } from "../server/notify.mjs";

const NOW = new Date("2026-12-12T03:00:00Z");
const SECRET = "s".repeat(DEPOSIT_SECRET_MIN);
const REPORT_PRICE = PASS_PLANS.report.price;
const chartOf = (birth) => toReadingRequest(computeChart(birth).chart, { year: 2026, month: 12, day: 12 });
const ME = chartOf({ calendar: "solar", year: 1990, month: 5, day: 15, hour: 12, minute: 30, gender: "male" });
const OTHER = chartOf({ calendar: "solar", year: 1985, month: 3, day: 2, hour: 8, minute: 0, gender: "female" });
const request = (chart = ME, year = 2027) => ({ chart, year });

const item = (n) => ({ headline: `결론 ${n}`, text: `설명 ${n}`, basis: `근거 ${n}`, sourceIds: [] });
const goodOutput = (count = 14) => ({
  overview: item("총평"),
  months: Array.from({ length: count }, (_, i) => ({ index: i + 1, tone: "보통", ...item(i + 1) })),
  uncertainty: [],
});
const fakeMessage = (parsed_output, extra = {}) => ({
  model: "claude-opus-5-5",
  stop_reason: "end_turn",
  parsed_output,
  usage: { input_tokens: 9000, output_tokens: 5000 },
  ...extra,
});

let dir;
let clock;
const now = () => clock;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "saju-report-sale-"));
  clock = NOW.getTime();
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** 리포트 창구. parse 는 모델 호출 대신 부르는 함수(부른 횟수를 센다). */
function makeGate({ parse = () => fakeMessage(goodOutput()), preview = false, tries = 10, sold = true } = {}) {
  const store = sold ? createPassStore(dir, { now }) : null;
  const passes = createPassDesk({ store, tries: createRateLimiter({ perKey: tries, windowMs: 3600_000, daily: Infinity, now }) });
  const calls = [];
  const logs = [];
  const service = createYearReportService({
    createClient: () => ({ messages: { parse: async (p) => (calls.push(p), parse(p)) } }),
    getEnv: () => ({ ANTHROPIC_API_KEY: "test-key-not-real" }),
    logError: (k) => logs.push(k),
    getStore: () => null,
    now: () => new Date(clock),
  });
  const gate = createReportGate({ service, passes, preview, now: () => new Date(clock), logError: (k) => logs.push(k) });
  return { gate, store, passes, calls, logs };
}

describe("상품", () => {
  it("리포트 상품은 상담 이용권과 종류가 다르고, 상담 이용권은 그대로다", () => {
    expect(PASS_PLANS.report).toMatchObject({ kind: "report", name: "신년운세 리포트", regularPrice: 14900, questions: 1 });
    expect(PASS_PLANS.basic).toMatchObject({ kind: "consult", price: 8900, questions: 10, days: 7 });
    expect(planKind("report")).toBe("report");
    expect(planKind("basic")).toBe("consult");
    expect(planKind("constructor")).toBe("consult");
  });

  it("리포트 이용권은 리포트 하나로만 발급하고, 안 쓰면 발급일부터 365일 쓸 수 있다", () => {
    const store = createPassStore(dir, { now });
    const p = store.issue({ plan: "report" });
    expect(p).toMatchObject({ plan: "report", questions: 1, price: REPORT_PRICE });
    expect(Date.parse(p.unusedUntil) - clock).toBe(365 * 86_400_000);
    expect(store.look(p.code)).toMatchObject({ state: "ok", kind: "report" });
    expect(() => store.issue({ plan: "report", questions: 3 })).toThrow();
  });
});

describe("리포트 주문", () => {
  it("plan report 로 신청하고 입금되면 리포트 이용권이 발급된다", () => {
    const passes = createPassStore(dir, { now });
    const orders = createOrderStore(dir, { passes, now, lockWaitMs: 0 });
    const api = createOrderApi({
      orders,
      limiter: createRateLimiter({ ...orderLimits({}), now }),
      tries: createRateLimiter({ ...passTryLimits({}), now }),
      secret: SECRET,
    });
    const made = api.handle({ method: "POST", pathname: "/api/pass/order", body: { depositor: "홍길동", plan: "report" }, key: "1.1.1.1" });
    expect(made.status).toBe(200);
    expect(made.event).toBe("order new");
    const { order } = made.body;
    expect(order).toMatchObject({ plan: "report", amount: REPORT_PRICE, status: "waiting" });
    // 새 신청 알림에 상품 이름이 들어간다
    expect(passNotice(made.event, made.body).body).toContain("신년운세 리포트");

    const paid = api.handle({
      method: "POST",
      pathname: "/api/pass/deposit",
      body: { name: order.depositor, amount: REPORT_PRICE, txId: "tx-1" },
      key: "bank",
      depositKey: SECRET,
    });
    expect(paid.body).toMatchObject({ ok: true, matched: true });
    const status = api.handle({ method: "POST", pathname: "/api/pass/order/status", body: { id: order.id, key: order.key }, key: "1.1.1.1" });
    expect(status.body.order).toMatchObject({ status: "paid", plan: "report" });
    expect(passes.get(status.body.order.code)).toMatchObject({ plan: "report", questions: 1, days: 365, price: REPORT_PRICE });
    expect(passes.look(status.body.order.code).kind).toBe("report");
  });

  it("plan 을 빼면 상담 이용권, 모르는 상품은 거절한다", () => {
    const passes = createPassStore(dir, { now });
    const orders = createOrderStore(dir, { passes, now, lockWaitMs: 0 });
    const api = createOrderApi({ orders, limiter: createRateLimiter({ perKey: 50, windowMs: 3600_000, daily: Infinity, now }), tries: createRateLimiter({ ...passTryLimits({}), now }), maxWaiting: 50 });
    const post = (body) => api.handle({ method: "POST", pathname: "/api/pass/order", body, key: "2.2.2.2" });
    expect(post({ depositor: "김철수" }).body.order).toMatchObject({ plan: "basic", amount: PASS_PLANS.basic.price });
    for (const plan of ["premium", "constructor", "__proto__", null, 3, ""]) {
      const out = post({ depositor: "이영희", plan });
      expect(out.status, JSON.stringify(plan)).toBe(400);
      expect(out.body.error.code).toBe("bad_plan");
    }
  });
});

describe("리포트 창구", () => {
  it("미리보기는 이용권을 받지 않는 서버에서만 코드 없이 만든다", async () => {
    const { gate, calls } = makeGate({ preview: true, sold: false });
    expect(gate.free).toBe(true);
    const out = await gate.handle("k", request(), undefined);
    expect(out.status).toBe(200);
    expect(out.body.report.months).toHaveLength(14);
    expect(calls).toHaveLength(1);
  });

  it("이용권을 받는 서버에서는 REPORT_PREVIEW=1 이어도 공짜로 만들지 않는다", async () => {
    expect(reportPreviewOpen(true, false)).toBe(true);
    expect(reportPreviewOpen(true, true)).toBe(false);
    expect(reportPreviewOpen(false, false)).toBe(false);
    const { gate, store, calls } = makeGate({ preview: true });
    expect(gate.free).toBe(false);
    const none = await gate.handle("k", request(), undefined);
    expect(none.status).toBe(402);
    expect(none.body.error.code).toBe("pass_required");
    expect(calls).toHaveLength(0);
    // 코드를 보내면 코드 규칙대로
    const code = store.issue({ plan: "report" }).code;
    expect((await gate.handle("k", request(), code)).status).toBe(200);
    expect(store.get(code).used).toBe(1);
    expect((await gate.handle("k", request(OTHER), code)).status).toBe(409);
  });

  it("빌드한 화면에는 미리보기를 넣지 않고, 개발 서버에서도 이용권 폴더가 있으면 넣지 않는다", () => {
    const env = { REPORT_PREVIEW: "1" };
    expect(previewInBundle({ command: "build", mode: "production", env })).toBe(false);
    expect(previewInBundle({ command: "build", mode: "development", env })).toBe(false);
    expect(previewInBundle({ command: "serve", mode: "production", env })).toBe(false);
    expect(previewInBundle({ command: "serve", mode: "development", env })).toBe(true);
    expect(previewInBundle({ command: "serve", mode: "development", env: { ...env, PASS_STORE_DIR: ".data/passes" } })).toBe(false);
    expect(previewInBundle({ command: "serve", mode: "development", env: {} })).toBe(false);
  });

  it("이용권 저장소가 없고 미리보기도 아니면 열지 않는다", async () => {
    const gate = createReportGate({ service: async () => ({ status: 200, body: {} }), passes: createPassDesk({ store: null, tries: null }) });
    expect(gate.enabled).toBe(false);
    expect((await gate.handle("k", request(), "SAJU-AAAAA-AAAAA")).status).toBe(404);
  });

  it("코드가 없으면 402, 모르는 코드·모양이 틀린 코드도 402 이고 모델을 부르지 않는다", async () => {
    const { gate, calls } = makeGate();
    const none = await gate.handle("k", request(), undefined);
    expect(none.status).toBe(402);
    expect(none.body.error.code).toBe("pass_required");
    expect(none.body.error.message).toMatch(/코드/);
    for (const code of ["SAJU-AAAAA-AAAAA", "엉터리"]) {
      const out = await gate.handle("k", request(), code);
      expect(out.status).toBe(402);
      expect(out.body.error.code).toBe("unknown");
    }
    // 형식이 틀린 요청은 400
    expect((await gate.handle("k", { year: 2027 }, "SAJU-AAAAA-AAAAA")).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("틀린 코드를 거듭 넣으면 상담과 같이 잠시 막는다", async () => {
    const { gate } = makeGate({ tries: 2 });
    await gate.handle("k", request(), "SAJU-AAAAA-AAAAA");
    await gate.handle("k", request(), "SAJU-AAAAA-AAAAB");
    const out = await gate.handle("k", request(), "SAJU-AAAAA-AAAAC");
    expect(out.status).toBe(429);
    expect(out.body.error.code).toBe("locked");
  });

  it("상담 이용권 코드는 받지 않는다", async () => {
    const { gate, store, calls } = makeGate();
    const basic = store.issue({ plan: "basic" }).code;
    const out = await gate.handle("k", request(), basic);
    expect(out.status).toBe(400);
    expect(out.body.error.code).toBe("wrong_kind");
    expect(out.body.error.message).toContain("상담 이용권");
    expect(calls).toHaveLength(0);
    expect(store.get(basic).used).toBe(0);
  });

  it("처음 만들면 그 명식에 묶이고 코드를 쓴 것으로 센다. 같은 명식은 저장본, 다른 명식은 409", async () => {
    const { gate, store, calls } = makeGate();
    const code = store.issue({ plan: "report" }).code;
    const first = await gate.handle("k", request(), code.toLowerCase());
    expect(first.status).toBe(200);
    expect(first.body.cached).toBe(false);
    expect(calls).toHaveLength(1);

    const pass = store.get(code);
    expect(pass).toMatchObject({ used: 1, reportFor: reportChartKey(ME), reportYear: 2027 });
    // 다시 열 수 있는 기간은 만든 날부터 1년
    expect(Date.parse(pass.expiresAt) - clock).toBeGreaterThanOrEqual(365 * 86_400_000);
    expect(fs.existsSync(path.join(dir, "reports", `${code}.json`))).toBe(true);
    expect(store.list().map((p) => p.code)).toEqual([code]); // 리포트 폴더는 이용권 목록에 섞이지 않는다

    // 같은 명식: 나이대·지금의 대운이 달라져도(해가 바뀌어) 모델을 다시 부르지 않고 저장본을 돌려준다
    const later = { ...ME, ageGroup: ME.ageGroup === "senior" ? "teen" : "senior", luckNow: null };
    for (const chart of [ME, later]) {
      const again = await gate.handle("k", request(chart), code);
      expect(again.status).toBe(200);
      expect(again.body).toMatchObject({ ok: true, cached: true, year: 2027 });
      expect(again.body.report).toEqual(first.body.report);
      expect(again.body.flow).toEqual(first.body.flow);
    }
    // 다른 해를 물어도 산 해의 리포트를 보여 준다
    expect((await gate.handle("k", request(ME, 2026), code)).body).toMatchObject({ cached: true, year: 2027 });
    expect(calls).toHaveLength(1);

    const other = await gate.handle("k", request(OTHER), code);
    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe("other_chart");
    expect(other.body.error.message).toMatch(/다른 사주/);
    expect(calls).toHaveLength(1);
    expect(store.get(code).used).toBe(1);

    // 1년 뒤에는 다시 열 수 없다. 중지한 코드도 열지 않는다.
    clock = Date.parse(pass.expiresAt) + 1;
    expect((await gate.handle("k", request(), code)).body.error.code).toBe("expired");
    clock = NOW.getTime();
    store.revoke(code);
    expect((await gate.handle("k", request(), code)).body.error.code).toBe("revoked");
  });

  it("만들지 못하면(API 오류·거절·형식 오류) 코드를 쓰지 않는다", async () => {
    const outputs = [
      () => {
        throw Object.assign(new Error("down"), { status: 529 });
      },
      () => fakeMessage(null, { stop_reason: "refusal" }),
      () => fakeMessage({ ...goodOutput(3) }),
    ];
    let i = 0;
    const { gate, store, calls } = makeGate({ parse: () => outputs[i]() });
    const code = store.issue({ plan: "report" }).code;
    for (; i < outputs.length; i++) {
      const out = await gate.handle("k", request(), code);
      expect(out.status).toBeGreaterThanOrEqual(500);
      expect(store.get(code)).toMatchObject({ used: 0, firstUsedAt: null });
      expect(store.get(code).reportFor).toBeUndefined();
      expect(store.savedReport(code)).toBeNull();
    }
    expect(calls).toHaveLength(3);
    // 그 뒤 성공하면 그때 쓴다. 만들지 못했던 명식과 다른 명식으로도 처음 만들 수 있다.
    const { gate: ok } = makeGate();
    expect((await ok.handle("k", request(OTHER), code)).status).toBe(200);
    expect(store.get(code)).toMatchObject({ used: 1, reportFor: reportChartKey(OTHER) });
  });

  it("살 수 없는 해는 거절하고 코드를 쓰지 않는다", async () => {
    const { gate, store, calls } = makeGate();
    const code = store.issue({ plan: "report" }).code;
    expect((await gate.handle("k", request(ME, 2030), code)).status).toBe(400);
    expect(store.get(code).used).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it("같은 코드로 동시에 보내면 한 번만 만든다", async () => {
    let release;
    const hold = new Promise((r) => (release = r));
    const { gate, store, calls } = makeGate({ parse: async () => (await hold, fakeMessage(goodOutput())) });
    const code = store.issue({ plan: "report" }).code;
    const a = gate.handle("k", request(), code);
    const b = gate.handle("k2", request(OTHER), code);
    const c = gate.handle("k3", request(), code);
    const early = await Promise.all([b, c]);
    for (const out of early) {
      expect(out.status).toBe(409);
      expect(out.body.error.code).toBe("busy");
      expect(out.body.error.message).toContain("잠시 뒤");
    }
    release();
    expect((await a).status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(store.get(code)).toMatchObject({ used: 1, reportFor: reportChartKey(ME) });
    // 끝난 뒤에는 저장본
    expect((await gate.handle("k3", request(), code)).body.cached).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("저장본을 잃었으면 같은 명식·같은 해로 다시 만들고 코드를 다시 세지 않는다", async () => {
    const { gate, store, calls, logs } = makeGate();
    const code = store.issue({ plan: "report" }).code;
    await gate.handle("k", request(), code);
    fs.rmSync(path.join(dir, "reports", `${code}.json`));
    const out = await gate.handle("k", request(ME, 2026), code);
    expect(out.status).toBe(200);
    expect(out.body.year).toBe(2027);
    expect(calls).toHaveLength(2);
    expect(logs).toContain("saved_missing");
    expect(store.get(code).used).toBe(1);
    expect(store.savedReport(code).year).toBe(2027);
  });

  it("저장본을 잃은 뒤 입춘이 지나 해가 바뀌어도 묶인 해로 다시 만든다", async () => {
    const { gate, store, calls } = makeGate();
    // 2027년 1월(입춘 전)에 2026년 리포트를 만든다. 다시 열 수 있는 기간은 2028년 1월까지다.
    clock = Date.parse("2027-01-20T03:00:00Z");
    const code = store.issue({ plan: "report" }).code;
    expect((await gate.handle("k", request(ME, 2026), code)).status).toBe(200);
    fs.rmSync(path.join(dir, "reports", `${code}.json`));
    clock = Date.parse("2027-02-10T03:00:00Z"); // 2027년 입춘(2월 4일) 뒤: 지금 살 수 있는 해는 2027·2028
    const out = await gate.handle("k", request(ME, 2027), code);
    expect(out.status).toBe(200);
    expect(out.body.year).toBe(2026);
    expect(out.body.flow.year).toBe(2026);
    expect(calls).toHaveLength(2);
    expect(store.get(code)).toMatchObject({ used: 1, reportYear: 2026 });
    expect(store.savedReport(code).year).toBe(2026);
    // 묶이지 않은 코드로는 지난해를 여전히 살 수 없다
    const fresh = store.issue({ plan: "report" }).code;
    expect((await gate.handle("k", request(ME, 2026), fresh)).status).toBe(400);
  });

  it("코드에 묶다가 실패하면 리포트를 내보내지 않고 코드도 쓰지 않는다", async () => {
    const { gate, store, passes, logs } = makeGate();
    const code = store.issue({ plan: "report" }).code;
    passes.bindReport = () => {
      throw new Error("디스크 오류");
    };
    const out = await gate.handle("k", request(), code);
    expect(out.status).toBe(500);
    expect(out.body.ok).toBe(false);
    expect(out.body.report).toBeUndefined();
    expect(out.body.error).toMatchObject({ code: "bind_failed" });
    expect(out.body.error.message).toContain("잠시 뒤");
    expect(logs).toContain("bind_failed");
    expect(store.get(code)).toMatchObject({ used: 0 });
    expect(store.savedReport(code)).toBeNull();
    // 묶기 실패도 실패 횟수에 들어가, 고장이 이어지면 모델을 끝없이 부르지 않는다
    for (let i = 0; i < 10; i++) await gate.handle("k", request(), code);
    expect((await gate.handle("k", request(), code)).status).toBe(429);
  });

  it("묶은 뒤 리포트 파일을 쓰다 실패하면 리포트는 주고, 같은 명식으로만 다시 만든다", async () => {
    const { gate, store, passes, calls, logs } = makeGate();
    const code = store.issue({ plan: "report" }).code;
    const save = passes.saveReport;
    passes.saveReport = () => {
      throw new Error("디스크 오류");
    };
    const out = await gate.handle("k", request(), code);
    expect(out.status).toBe(200);
    expect(logs).toContain("save_failed");
    expect(store.get(code)).toMatchObject({ used: 1, reportFor: reportChartKey(ME) });
    passes.saveReport = save;
    // 다른 사주로는 만들 수 없다
    expect((await gate.handle("k", request(OTHER), code)).body.error.code).toBe("other_chart");
    // 같은 사주로 다시 열면 다시 만들어 저장한다(코드는 다시 세지 않는다)
    expect((await gate.handle("k", request(), code)).status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(store.get(code).used).toBe(1);
    expect(store.savedReport(code)?.report).toBeTruthy();
  });

  it("만드는 사이 다른 쪽이 코드를 다른 사주에 묶었으면 새로 만든 리포트를 내보내지 않는다", async () => {
    let release;
    const hold = new Promise((r) => (release = r));
    const { gate, store } = makeGate({ parse: async () => (await hold, fakeMessage(goodOutput())) });
    const code = store.issue({ plan: "report" }).code;
    const a = gate.handle("k", request(), code);
    // 다른 프로세스가 같은 코드를 다른 사주에 묶은 상황
    expect(createPassStore(dir, { now }).bindReport(code, { chartKey: reportChartKey(OTHER), year: 2027 })).toBe("bound");
    release();
    const out = await a;
    expect(out.status).toBe(409);
    expect(out.body.error.code).toBe("other_chart");
    expect(out.body.report).toBeUndefined();
    expect(store.get(code).reportFor).toBe(reportChartKey(OTHER));
    expect(store.savedReport(code)).toBeNull();
  });

  it("같은 이용권 폴더를 쓰는 다른 프로세스(다른 창구)가 만드는 중이면 만들지 않는다. 멈춘 잠금은 치운다", async () => {
    let release;
    const hold = new Promise((r) => (release = r));
    const one = makeGate({ parse: async () => (await hold, fakeMessage(goodOutput())) });
    const two = makeGate();
    const code = one.store.issue({ plan: "report" }).code;
    const a = one.gate.handle("k", request(), code);
    const b = await two.gate.handle("k", request(), code);
    expect(b.body.error.code).toBe("busy");
    expect(two.calls).toHaveLength(0);
    release();
    expect((await a).status).toBe(200);
    expect(fs.existsSync(path.join(dir, "reports", `${code}.lock`))).toBe(false);

    // 멈춘 채 남은 잠금: 오래되면 치우고 잡는다
    const fresh = one.store.issue({ plan: "report" }).code;
    const lock = path.join(dir, "reports", `${fresh}.lock`);
    fs.writeFileSync(lock, "");
    expect(one.store.lockReport(fresh)).toBeNull();
    const old = (Date.now() - REPORT_LOCK_STALE_MS - 1000) / 1000;
    fs.utimesSync(lock, old, old);
    const free = one.store.lockReport(fresh);
    expect(typeof free).toBe("function");
    free();
    expect(fs.existsSync(lock)).toBe(false);
  });

  it("한 코드로 하루에 다섯 번 실패하면 그날은 더 만들지 않는다", async () => {
    const { gate, store, calls } = makeGate({ parse: () => fakeMessage(null, { stop_reason: "refusal" }) });
    const code = store.issue({ plan: "report" }).code;
    for (let i = 0; i < REPORT_FAIL_LIMIT; i++) expect((await gate.handle("k", request(), code)).status).toBe(502);
    const out = await gate.handle("k", request(), code);
    expect(out.status).toBe(429);
    expect(out.body.error.code).toBe("too_many_failures");
    expect(out.body.error.message).toContain("내일");
    expect(calls).toHaveLength(REPORT_FAIL_LIMIT);
    expect(store.get(code).used).toBe(0);
    // 다른 코드는 따로 센다
    expect((await gate.handle("k", request(), store.issue({ plan: "report" }).code)).status).toBe(502);
    // 다음 날(한국 날짜)에는 다시 해 볼 수 있다
    clock += 86_400_000;
    expect((await gate.handle("k", request(), code)).status).toBe(502);
  });

  it("코드 확인은 쓸 수 있는지와 이미 만들었는지만 알려 준다", async () => {
    const { gate, store } = makeGate();
    const code = store.issue({ plan: "report" }).code;
    expect(gate.look("k", code).body).toEqual({ ok: true, pass: { state: "ok", bound: false } });
    await gate.handle("k", request(), code);
    expect(gate.look("k", code).body).toEqual({ ok: true, pass: { state: "used_up", bound: true } });
    expect(gate.look("k", undefined).status).toBe(402);
    expect(gate.look("k", "SAJU-AAAAA-AAAAA").body.error.code).toBe("unknown");
    expect(gate.look("k", store.issue({ plan: "basic" }).code).body.error.code).toBe("wrong_kind");
    store.revoke(code);
    expect(gate.look("k", code).body.pass).toEqual({ state: "revoked", bound: true });
    expect(JSON.stringify(gate.look("k", code).body)).not.toContain(reportChartKey(ME));
  });

  it("명식 지문은 유의점의 순서와 겹침에 흔들리지 않는다", () => {
    const a = { ...ME, uncertaintyCodes: ["late_rat_hour", "hour_unknown"] };
    const b = { ...ME, uncertaintyCodes: ["hour_unknown", "late_rat_hour", "hour_unknown"] };
    expect(reportChartKey(a)).toBe(reportChartKey(b));
    expect(reportChartKey(a)).not.toBe(reportChartKey({ ...ME, uncertaintyCodes: ["hour_unknown"] }));
  });

  it("확인 문구에 양력·음력 생년월일, 시각(모르면 모름), 성별이 들어간다", () => {
    const known = computeChart({ calendar: "solar", year: 1990, month: 5, day: 15, hour: 12, minute: 30, gender: "male" }).chart;
    expect(describeBirth(known)).toMatch(/^양력 1990년 5월 15일\(음력 \d+월 \d+일\) · 12시 30분 · 남자$/);
    const unknown = computeChart({ calendar: "lunar", year: 1985, month: 1, day: 12, hour: null, gender: "female" }).chart;
    expect(describeBirth(unknown)).toContain("(음력 1월 12일)");
    expect(describeBirth(unknown)).toContain("태어난 시각 모름 · 여자");
  });
});

describe("상담에서 리포트 코드", () => {
  it("리포트 코드로는 묻지 못하고, 무료 횟수로도 세지 않는다", async () => {
    const store = createPassStore(dir, { now });
    const passes = createPassDesk({ store, tries: createRateLimiter({ ...passTryLimits({}), now }) });
    const limiter = createRateLimiter({ ...consultLimits({}), perKey: 2, daily: 3, now });
    let called = 0;
    const gate = createConsultGate({
      service: { validate: (b) => b, answer: async () => (called++, { status: 200, body: { ok: true }, billed: true }) },
      limiter,
      passes,
    });
    const code = store.issue({ plan: "report" }).code;
    const out = await gate.ask("a", {}, code);
    expect(out.status).toBe(400);
    expect(out.body.error.code).toBe("report_pass");
    expect(out.body.error.message).toContain("신년운세 리포트 코드입니다");
    expect(out.body.quota.pass).toEqual({ state: "wrong_kind" });
    expect(called).toBe(0);
    expect(limiter.remaining("a")).toBe(2);
    expect(store.get(code).used).toBe(0);
    // 남은 횟수 확인에서도 알려 준다
    expect(gate.quota("a", code).body.quota.pass).toEqual({ state: "wrong_kind" });
    // 상담 이용권은 그대로 쓴다
    const basic = store.issue({ plan: "basic" }).code;
    expect((await gate.ask("a", {}, basic)).status).toBe(200);
    expect(store.get(basic).used).toBe(1);
  });
});

describe("관리 페이지와 알림", () => {
  const PASSWORD = "correct-horse-battery";
  const HOST = "localhost:8788";

  it("직접 발급에서 상품을 고르고, 리포트는 질문 수를 보지 않는다. 매출은 두 상품을 함께 센다", () => {
    const passes = createPassStore(dir, { now });
    const orders = createOrderStore(dir, { passes, now, lockWaitMs: 0 });
    const app = createAdminApp({ orders, passes, password: PASSWORD, now });
    const call = (method, pathname, body = null, extra = {}) => app.handle({ method, pathname, body, host: HOST, json: method === "POST", ...extra });
    const cookie = `saju_admin=${readCookie(call("POST", "/api/login", { password: PASSWORD }).headers["Set-Cookie"], "saju_admin")}`;
    const post = (p, body) => call("POST", p, body, { cookie });

    const report = post("/api/passes/issue", { plan: "report", questions: 7, days: 365, price: REPORT_PRICE, note: "메일 문의" });
    expect(report.status).toBe(200);
    expect(passes.get(report.body.pass.code)).toMatchObject({ plan: "report", questions: 1, days: 365, price: REPORT_PRICE });
    const basic = post("/api/passes/issue", { questions: 10, days: 7, price: PASS_PLANS.basic.price });
    expect(passes.get(basic.body.pass.code).plan).toBe("basic");
    for (const plan of ["none", "__proto__", 1, null]) expect(post("/api/passes/issue", { plan, questions: 1, days: 1, price: 0 }).status, String(plan)).toBe(400);

    const s = call("GET", "/api/state", null, { cookie }).body;
    expect(s.plans.report.name).toBe("신년운세 리포트");
    expect(s.sales.today).toEqual({ count: 2, sum: REPORT_PRICE + PASS_PLANS.basic.price });
    expect(s.salesByPlan.today).toEqual({ report: 1, basic: 1 });
    expect(s.passes.find((p) => p.plan === "report")).toMatchObject({ state: "ok" });
  });

  it("상품이 적혀 있지 않은 예전 이용권은 상품별 판매에서 상담 이용권으로 센다", () => {
    const passes = createPassStore(dir, { now });
    const orders = createOrderStore(dir, { passes, now, lockWaitMs: 0 });
    const app = createAdminApp({ orders, passes, password: PASSWORD, now });
    const { code } = passes.issue({ plan: "basic" });
    const file = path.join(dir, `${code}.json`);
    const { plan: _plan, ...old } = JSON.parse(fs.readFileSync(file, "utf8"));
    fs.writeFileSync(file, JSON.stringify(old));
    const call = (method, pathname, body = null, extra = {}) => app.handle({ method, pathname, body, host: HOST, json: method === "POST", ...extra });
    const cookie = `saju_admin=${readCookie(call("POST", "/api/login", { password: PASSWORD }).headers["Set-Cookie"], "saju_admin")}`;
    expect(call("GET", "/api/state", null, { cookie }).body.salesByPlan.today).toEqual({ basic: 1 });
  });

  it("새 신청 알림 글에 상품 이름이 들어간다", () => {
    expect(passNotice("order new", { order: { depositor: "홍길동37", amount: REPORT_PRICE, plan: "report" } }).body).toContain("신년운세 리포트 · 보내는 사람 홍길동37 · " + formatWon(REPORT_PRICE));
    expect(passNotice("order new", { order: { depositor: "홍길동37", amount: 8900, plan: "basic" } }).body).toContain("상담 이용권 · 보내는 사람 홍길동37 · 8,900원");
    // 모르는 상품 이름은 넣지 않는다
    expect(passNotice("order new", { order: { depositor: "홍길동37", amount: 8900, plan: "__proto__" } }).body).toMatch(/^보내는 사람/);
  });
});

describe("발급 도구", () => {
  it("issue --plan report 로 리포트 코드를 만들고, list·show 에 상품이 보인다", () => {
    const run = (...args) => spawnSync(process.execPath, ["scripts/pass.mjs", ...args], { encoding: "utf8", env: { ...process.env, PASS_STORE_DIR: dir } });
    const issued = run("issue", "--plan", "report", "--note", "시험");
    expect(issued.status).toBe(0);
    expect(issued.stdout).toContain("신년운세 리포트");
    expect(issued.stdout).toContain("리포트 하나");
    const code = issued.stdout.match(/SAJU-[A-Z0-9]{5}-[A-Z0-9]{5}/)[0];
    expect(createPassStore(dir).get(code)).toMatchObject({ plan: "report", questions: 1 });
    const list = run("list");
    expect(list.stdout).toContain("신년운세 리포트");
    expect(list.stdout).toContain("리포트 안 만듦");
    expect(run("show", code).stdout).toContain("상품      신년운세 리포트");
    expect(run("issue", "--plan", "report", "--questions", "2").status).toBe(1);
  });

  it("orders 에 상품 이름이 보인다", () => {
    const passes = createPassStore(dir);
    createOrderStore(dir, { passes }).create({ depositor: "홍길동", plan: "report" });
    const out = spawnSync(process.execPath, ["scripts/pass.mjs", "orders"], { encoding: "utf8", env: { ...process.env, PASS_STORE_DIR: dir } });
    expect(out.status).toBe(0);
    expect(out.stdout).toContain("신년운세 리포트");
  });
});

describe("리포트를 다시 열 수 있는 기한", () => {
  it("12월에 만든 다음 해 리포트는 그 해가 끝나는 날(다음 입춘 전날)까지 다시 열 수 있다", async () => {
    clock = Date.parse("2026-12-13T03:00:00Z");
    const { gate, store } = makeGate();
    const code = store.issue({ plan: "report" }).code;
    expect((await gate.handle("k", request(ME, 2027), code)).status).toBe(200);
    // 2028-02-03 한국 시각 24:00 직전 — 만든 날부터 365일(2027-12-13)보다 늦다
    expect(store.get(code).expiresAt).toBe("2028-02-03T14:59:59.999Z");
    clock = Date.parse("2028-01-20T03:00:00Z");
    const again = await gate.handle("k", request(ME, 2027), code);
    expect(again.status).toBe(200);
    expect(again.body.year).toBe(2027);
  });

  it("해가 한창일 때 만들면 만든 날부터 365일이 더 늦어 그날까지다", async () => {
    clock = Date.parse("2027-06-01T03:00:00Z");
    const { gate, store } = makeGate();
    const code = store.issue({ plan: "report" }).code;
    expect((await gate.handle("k", request(ME, 2027), code)).status).toBe(200);
    expect(store.get(code).expiresAt).toBe("2028-05-31T14:59:59.999Z");
  });
});
