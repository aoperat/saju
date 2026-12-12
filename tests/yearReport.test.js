// 한 해 리포트 서버 테스트 — 전부 모의(mock) 클라이언트로 돌린다. 실제 Anthropic 호출은 없다.
import { describe, it, expect } from "vitest";
import { computeChart } from "../src/saju/chart.js";
import { toReadingRequest } from "../src/saju/readingRequest.js";
import {
  createYearReportService,
  buildReportInput,
  sanitizeReport,
  selectReportPassages,
  reportYears,
} from "../server/reading/yearReport.js";

const BIRTH = { calendar: "solar", year: 1990, month: 5, day: 15, hour: 12, minute: 30, gender: "male" };
const chart = computeChart(BIRTH).chart;
const request = (year = 2027) => ({ chart: toReadingRequest(chart, { year: 2026, month: 12, day: 12 }), year });
const NOW = new Date("2026-12-12T03:00:00Z");

const item = (n, extra = {}) => ({ headline: `결론 ${n}`, text: `설명 ${n}`, basis: `근거 ${n}`, sourceIds: [], ...extra });
const goodOutput = (over = {}) => ({
  overview: item("총평"),
  months: Array.from({ length: 12 }, (_, i) => ({ index: i + 1, tone: "보통", ...item(i + 1) })),
  uncertainty: [],
  ...over,
});
const fakeMessage = (parsed_output, extra = {}) => ({
  model: "claude-opus-5-5",
  stop_reason: "end_turn",
  parsed_output,
  usage: { input_tokens: 9000, output_tokens: 5000 },
  ...extra,
});

function service({ parse, env = { ANTHROPIC_API_KEY: "test-key-not-real" }, store = null }) {
  const calls = [];
  const logs = [];
  const handle = createYearReportService({
    createClient: () => ({ messages: { parse: async (p) => (calls.push(p), parse(p)) } }),
    getEnv: () => env,
    logError: (kind) => logs.push(kind),
    getStore: () => store,
    now: () => NOW,
  });
  return { handle, calls, logs };
}
const memoryStore = () => {
  const m = new Map();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v), size: () => m.size };
};

describe("모델에 보내는 내용", () => {
  it("살 수 있는 해는 지금 지나는 해와 그다음 해다(입춘 기준)", () => {
    expect(reportYears(NOW)).toEqual([2026, 2027]);
    expect(reportYears(new Date("2027-01-20T03:00:00Z"))).toEqual([2026, 2027]);
    expect(reportYears(new Date("2027-02-04T03:00:00Z"))).toEqual([2027, 2028]);
  });

  it("열두 달의 기간·간지·십신·관계가 계산값 그대로 들어간다", () => {
    const { user, flow } = buildReportInput(request(), NOW);
    expect(flow.months).toHaveLength(12);
    expect(user).toContain("2027년 정미 (2027-02-04 입춘 ~ 2028-02-03)");
    for (const m of flow.months) {
      expect(user).toContain(`"간지": "${m.stem}${m.branch}월"`);
      expect(user).toContain(`"기간": "${m.from} ~ ${m.until}"`);
    }
    expect(user).toContain("<principles>");
  });

  it("생년월일·출생 시각은 들어가지 않는다", () => {
    const { user, system } = buildReportInput(request(), NOW);
    for (const s of ["1990", "12:30", "05-15"]) expect(system + user).not.toContain(s);
  });

  it("그해 운과 합·충의 원리 대목을 늘 함께 보낸다", () => {
    const { principles, matched } = selectReportPassages(request().chart.pillars);
    expect(principles.map((p) => p.sourceId)).toEqual(
      expect.arrayContaining(["ditiansui:suiyun", "zhenquan:xingchong", "sanming-02:liuhe"])
    );
    expect(matched.length).toBeGreaterThanOrEqual(2);
    const ids = [...matched, ...principles].map((p) => p.sourceId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("응답 정리", () => {
  const passages = [{ sourceId: "a", work: "책", section: "대목", text: "글" }, { sourceId: "b", work: "책", section: "대목2", text: "글" }];

  it("보내지 않은 출처는 버리고, 인용한 출처만 목록에 남긴다", () => {
    const out = sanitizeReport(goodOutput({ overview: item("총평", { sourceIds: ["a", "지어낸것"] }) }), passages);
    expect(out.overview.sourceIds).toEqual(["a"]);
    expect(out.sources.map((s) => s.sourceId)).toEqual(["a"]);
  });

  it("달이 빠지거나 겹치면 받지 않는다", () => {
    const eleven = goodOutput();
    eleven.months.pop();
    expect(sanitizeReport(eleven, passages)).toBeNull();
    const dup = goodOutput();
    dup.months[11].index = 1;
    expect(sanitizeReport(dup, passages)).toBeNull();
  });

  it("순서가 뒤섞여 와도 번호 순으로 돌려준다", () => {
    const shuffled = goodOutput();
    shuffled.months.reverse();
    expect(sanitizeReport(shuffled, passages).months.map((m) => m.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
});

describe("리포트 서비스", () => {
  it("리포트와 함께 계산된 한 해 흐름, 토큰 수를 돌려준다", async () => {
    const { handle, calls } = service({ parse: () => fakeMessage(goodOutput()) });
    const out = await handle(request());
    expect(out.status).toBe(200);
    expect(out.body.report.months).toHaveLength(12);
    expect(out.body.flow.months[0]).toMatchObject({ index: 1, stem: "임", branch: "인", from: "2027-02-04" });
    expect(out.usage).toEqual({ input: 9000, output: 5000 });
    expect(calls).toHaveLength(1);
  });

  it("살 수 없는 해나 형식이 틀린 요청은 모델을 부르지 않고 거절한다", async () => {
    const { handle, calls } = service({ parse: () => fakeMessage(goodOutput()) });
    expect((await handle(request(2030))).status).toBe(400);
    expect((await handle({ ...request(), name: "홍길동" })).status).toBe(400);
    expect((await handle(null)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("같은 명식·같은 해는 저장본을 돌려주고 모델을 다시 부르지 않는다", async () => {
    const store = memoryStore();
    const { handle, calls } = service({ parse: () => fakeMessage(goodOutput()), store });
    expect((await handle(request())).body.cached).toBe(false);
    const again = await handle(request());
    expect(again.body.cached).toBe(true);
    expect(again.body.flow.months).toHaveLength(12);
    expect(calls).toHaveLength(1);
    expect((await handle(request(2026))).body.cached).toBe(false);
    expect(store.size()).toBe(2);
  });

  it("열두 달이 다 오지 않으면 오류로 돌려주고 저장하지 않는다", async () => {
    const store = memoryStore();
    const bad = goodOutput();
    bad.months.length = 5;
    const { handle, logs } = service({ parse: () => fakeMessage(bad, { stop_reason: "max_tokens" }), store });
    const out = await handle(request());
    expect(out.status).toBe(502);
    expect(out.body.error.code).toBe("bad_output");
    expect(out.usage.output).toBe(5000);
    expect(logs).toEqual(["bad_output_max_tokens"]);
    expect(store.size()).toBe(0);
  });

  it("API 키가 없으면 503", async () => {
    const { handle } = service({ parse: () => fakeMessage(goodOutput()), env: {} });
    expect((await handle(request())).status).toBe(503);
  });
});
