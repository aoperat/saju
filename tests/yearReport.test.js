// 한 해 리포트 서버 테스트 — 전부 모의(mock) 클라이언트로 돌린다. 실제 Anthropic 호출은 없다.
import { describe, it, expect } from "vitest";
import { computeChart } from "../src/saju/chart.js";
import { toReadingRequest } from "../src/saju/readingRequest.js";
import {
  createYearReportService,
  buildReportInput,
  sanitizeReport,
  reportFlow,
  selectReportPassages,
  reportYears,
} from "../server/reading/yearReport.js";

const BIRTH = { calendar: "solar", year: 1990, month: 5, day: 15, hour: 12, minute: 30, gender: "male" };
const chart = computeChart(BIRTH).chart;
const request = (year = 2027) => ({ chart: toReadingRequest(chart, { year: 2026, month: 12, day: 12 }), year });
const NOW = new Date("2026-12-12T03:00:00Z");

const item = (n, extra = {}) => ({ headline: `결론 ${n}`, text: `설명 ${n}`, basis: `근거 ${n}`, sourceIds: [], ...extra });
const goodOutput = (over = {}, count = 14) => ({
  overview: item("총평"),
  months: Array.from({ length: count }, (_, i) => ({ index: i + 1, tone: "보통", ...item(i + 1) })),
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

  it("입춘 전에 사면 아직 끝나지 않은 앞해의 달(子·丑월)이 앞에 붙는다", () => {
    const pillars = request().chart.pillars;
    const dec = reportFlow(pillars, 2027, "2026-12-12");
    expect(dec.months.map((m) => m.stem + m.branch).slice(0, 3)).toEqual(["경자", "신축", "임인"]);
    expect(dec.months.map((m) => m.index)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(dec.months[1]).toMatchObject({ lead: true, yearIndex: 12, from: "2027-01-05", until: "2027-02-03" });
    expect(dec.months[2]).toMatchObject({ lead: false, yearIndex: 1, from: "2027-02-04" });
    expect(dec.leadYear).toMatchObject({ year: 2026, stem: "병", branch: "오" });
    // 1월 중순에 사면 丑월만, 입춘 뒤에 그해 것을 사면 붙지 않는다
    expect(reportFlow(pillars, 2027, "2027-01-20").months).toHaveLength(13);
    const after = reportFlow(pillars, 2027, "2027-02-10");
    expect(after.months).toHaveLength(12);
    expect(after.leadYear).toBeNull();
  });

  it("달의 기간·간지·십신·관계가 계산값 그대로 들어간다", () => {
    const { user, flow } = buildReportInput(request(), NOW);
    expect(flow.months).toHaveLength(14);
    expect(user).toContain("앞해의 남은 달(입춘 전)");
    expect(user).toContain("2026년 병오");
    expect(user).toContain("2027년 정미 (2027-02-04 입춘 ~ 2028-02-03)");
    for (const m of flow.months) {
      expect(user).toContain(`"간지": "${m.stem}${m.branch}월"`);
      expect(user).toContain(`"기간": "${m.from} ~ ${m.until}"`);
    }
    expect(user).toContain("<principles>");
  });

  it("달마다 일간과 그해 기운의 힘이 들어가고, 앞해의 남은 달은 앞해의 기운으로 본다", () => {
    const { user } = buildReportInput(request(), NOW);
    const sent = JSON.parse(user.match(/<year_flow>\n([\s\S]*?)\n<\/year_flow>/)[1]).달;
    // 경자월(2026 병오년에 속함): 겨울의 불은 사, 일간 경금은 휴
    expect(sent[0].그해기운의힘).toBe("천간 병(화): 사(힘이 가장 빠짐) · 지지 오(화): 사(힘이 가장 빠짐)");
    expect(sent[0].일간의힘).toBe("경(금): 휴(힘이 빠짐) · 이 달 지지에 뿌리 없음");
    // 임인월부터는 2027 정미년
    expect(sent[2].그해기운의힘).toBe("천간 정(화): 상(힘이 실림) · 지지 미(토): 사(힘이 가장 빠짐)");
    // 무신월: 경금의 건록
    expect(sent[8].일간의힘).toBe("경(금): 왕(가장 힘이 실림) · 이 달 지지에 무거운 뿌리(건록)");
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
    // 달을 간지로 읽는 근거(명리약언 세 장). 위천리의 주 자리 표시는 남지 않는다
    const yueyan = principles.filter((p) => p.sourceId.startsWith("yueyan:"));
    expect(yueyan.map((p) => p.section)).toEqual(["月煞論", "流年賦", "看流年法"]);
    for (const p of yueyan) expect(p.text).not.toMatch(/[〈〉〔□#]/);
    expect(yueyan[0].text).toContain("每年各月干支。亦能扶抑柱運。且各有時令。");
    expect(matched.length).toBeGreaterThanOrEqual(2);
    const ids = [...matched, ...principles].map((p) => p.sourceId);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("응답 정리", () => {
  const passages = [{ sourceId: "a", work: "책", section: "대목", text: "글" }, { sourceId: "b", work: "책", section: "대목2", text: "글" }];

  it("보내지 않은 출처는 버리고, 인용한 출처만 목록에 남긴다", () => {
    const out = sanitizeReport(goodOutput({ overview: item("총평", { sourceIds: ["a", "지어낸것"] }) }, 12), passages);
    expect(out.overview.sourceIds).toEqual(["a"]);
    expect(out.sources.map((s) => s.sourceId)).toEqual(["a"]);
  });

  it("달이 빠지거나 겹치면 받지 않는다", () => {
    const eleven = goodOutput({}, 12);
    eleven.months.pop();
    expect(sanitizeReport(eleven, passages)).toBeNull();
    const dup = goodOutput({}, 12);
    dup.months[11].index = 1;
    expect(sanitizeReport(dup, passages)).toBeNull();
    // 앞해의 달이 붙어 열네 달을 기다리는데 열두 달만 오면 받지 않는다
    expect(sanitizeReport(goodOutput({}, 12), passages, 14)).toBeNull();
    expect(sanitizeReport(goodOutput({}, 14), passages, 14).months).toHaveLength(14);
  });

  it("순서가 뒤섞여 와도 번호 순으로 돌려준다", () => {
    const shuffled = goodOutput({}, 12);
    shuffled.months.reverse();
    expect(sanitizeReport(shuffled, passages).months.map((m) => m.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
});

describe("리포트 서비스", () => {
  it("리포트와 함께 계산된 한 해 흐름, 토큰 수를 돌려준다", async () => {
    const { handle, calls } = service({ parse: () => fakeMessage(goodOutput()) });
    const out = await handle(request());
    expect(out.status).toBe(200);
    expect(out.body.report.months).toHaveLength(14);
    expect(out.body.flow.months[2]).toMatchObject({ index: 3, stem: "임", branch: "인", from: "2027-02-04" });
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
    expect(again.body.flow.months).toHaveLength(14);
    expect(calls).toHaveLength(1);
    // 다른 해는 따로 만든다(2026년 것은 앞에 붙는 달이 없어 열두 달이고, 번호를 벗어난 달은 버린다)
    const other = await handle(request(2026));
    expect(other.body.cached).toBe(false);
    expect(other.body.report.months).toHaveLength(12);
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
