// 이사(택일 관습·역마)와 궁합(두 명식 비교) 테스트 — 모델 호출 없이 계산값과 서버 입력만 본다.
import { describe, it, expect } from "vitest";
import { computeChart } from "../src/saju/chart.js";
import { toPartnerRequest, toReadingRequest } from "../src/saju/readingRequest.js";
import { ipchunDate, moveCalendar, sonDirection, yearDirections, yimaFacts, yimaOf } from "../src/saju/almanac.js";
import { branchRelations, compareCharts, compatItems, completesSamhap, elementRelation, stemRelations } from "../src/saju/compat.js";
import { solarToLunar } from "manseryeok";
import {
  buildConsultInput,
  createConsultService,
  mergeMemory,
  resolveTopic,
  sanitizeReply,
  selectConsultPassages,
} from "../server/reading/consult.js";
import { buildChartSummary } from "../server/reading/core.js";
import { sajuYearOf, sajuYearSpan } from "../src/saju/almanac.js";

const TODAY = { year: 2026, month: 12, day: 12 };
const NOW = new Date("2026-12-12T03:00:00Z");
const me = toReadingRequest(computeChart({ calendar: "solar", year: 1990, month: 5, day: 15, hour: 12, minute: 30, gender: "male" }).chart, TODAY);
const partnerChart = computeChart({ calendar: "solar", year: 1992, month: 11, day: 3, hour: null, gender: "female" }).chart;
const partner = toPartnerRequest(partnerChart);
const ask = (text, extra = {}) => ({ chart: me, topic: null, messages: [{ role: "user", text }], memory: [], ...extra });

describe("이사 택일 관습(민간)", () => {
  it("손은 음력 날짜 끝자리로 정하고, 9·0 일이 손 없는 날이다", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(sonDirection)).toEqual(["동", "동", "남", "남", "서", "서", "북", "북", "없음", "없음"]);
    expect(sonDirection(21)).toBe("동");
    expect(sonDirection(30)).toBe("없음");
  });

  it("삼살은 그해 삼합의 맞은편, 대장군은 방합으로 정한다", () => {
    expect(yearDirections("오")).toEqual({ samsal: "북", daejanggun: "동" });
    expect(yearDirections("미")).toEqual({ samsal: "서", daejanggun: "동" });
    expect(yearDirections("자")).toEqual({ samsal: "남", daejanggun: "서" });
    expect(yearDirections("유")).toEqual({ samsal: "동", daejanggun: "남" });
    expect(yearDirections("인")).toEqual({ samsal: "북", daejanggun: "북" });
  });

  it("역마: 申子辰 → 寅, 寅午戌 → 申, 巳酉丑 → 亥, 亥卯未 → 巳", () => {
    expect(["자", "오", "유", "묘"].map(yimaOf)).toEqual(["인", "신", "해", "사"]);
    expect(["진", "술", "축", "미"].map(yimaOf)).toEqual(["인", "신", "해", "사"]);
  });

  it("두 달치 손 없는 날과, 입춘으로 가른 해마다의 방향을 낸다", () => {
    expect(ipchunDate(2026)).toBe("2026-02-04");
    expect(ipchunDate(2027)).toBe("2027-02-04");
    const cal = moveCalendar(NOW);
    expect(cal.from).toBe("2026-12-12");
    expect(cal.until).toBe("2027-02-09");
    expect(cal.sonless.length).toBe(12);
    expect(cal.sonless[0]).toEqual({ date: "2026-12-17", weekday: "목", lunar: "11월 9일" });
    for (const d of cal.sonless) {
      const [y, m, day] = d.date.split("-").map(Number);
      expect(solarToLunar(y, m, day).day % 10 === 9 || solarToLunar(y, m, day).day % 10 === 0).toBe(true);
    }
    expect(cal.years).toEqual([
      { year: 2026, ganji: "병오", from: "2026-02-04", until: "2027-02-03", samsal: "북", daejanggun: "동" },
      { year: 2027, ganji: "정미", from: "2027-02-04", until: "2028-02-03", samsal: "서", daejanggun: "동" },
    ]);
  });

  it("날짜는 한국 시간으로 센다", () => {
    // 한국 시간 2026-12-12 01:00
    expect(moveCalendar(new Date("2026-12-11T16:00:00Z")).from).toBe("2026-12-12");
    // 입춘 전이면 앞해부터 보인다
    const jan = moveCalendar(new Date("2027-01-20T03:00:00Z"), { days: 30 });
    expect(jan.years.map((y) => y.ganji)).toEqual(["병오", "정미"]);
  });

  it("역마가 명식 안에 있는지, 지금 대운·올해·내년에 오는지 센다", () => {
    const facts = yimaFacts(me.pillars, me.luckNow, 2026);
    expect(facts.map((f) => [f.from, f.yima])).toEqual([
      ["연지 오", "신"],
      ["일지 진", "인"],
    ]);
    const withYima = yimaFacts({ ...me.pillars, hour: { stem: "임", branch: "신" } }, { stem: "갑", branch: "인" }, 2027);
    expect(withYima[0].inChart).toEqual(["시주"]);
    expect(withYima[1].comes).toEqual(["지금 대운"]);
    // 2028 무신년: 연지 오의 역마 신이 들어온다
    expect(yimaFacts(me.pillars, null, 2027)[0].comes).toEqual(["내년(무신년)"]);
    expect(yimaFacts(me.pillars, null, 2028)[0].comes).toEqual(["올해(무신년)"]);
  });
});

describe("궁합 계산", () => {
  it("지지끼리의 합·충·형·원진·삼합", () => {
    expect(branchRelations("자", "축")).toEqual(["육합"]);
    expect(branchRelations("자", "오")).toEqual(["충"]);
    // 子未는 연해자평 相穿(육해)이면서 민간의 원진이다
    expect(branchRelations("자", "미")).toEqual(["육해", "원진"]);
    expect(branchRelations("인", "유")).toEqual(["원진"]);
    expect(branchRelations("인", "사")).toEqual(["형", "육해"]);
    expect(branchRelations("묘", "진")).toEqual(["육해"]);
    // 두 글자 삼합은 가운데 글자(子午卯酉)가 낄 때만 반합이다
    expect(branchRelations("신", "자")).toEqual(["반합"]);
    expect(branchRelations("자", "진")).toEqual(["반합"]);
    expect(branchRelations("신", "진")).toEqual([]);
    expect(branchRelations("오", "오")).toEqual(["같은 글자(자형)"]);
    expect(branchRelations("사", "신")).toEqual(["육합", "형"]);
    expect(branchRelations("축", "미")).toEqual(["충", "형"]);
    expect(branchRelations("진", "미")).toEqual([]);
  });

  it("들어오는 글자가 명식의 두 글자와 세 글자 삼합을 이루는지", () => {
    expect(completesSamhap("자", ["신", "진", "오"])).toEqual(["수국(신자진)"]);
    expect(completesSamhap("자", ["신", "오"])).toEqual([]);
    // 들어오는 글자가 무리에 없으면 명식 안에 국이 있어도 세지 않는다
    expect(completesSamhap("오", ["신", "자", "진"])).toEqual([]);
  });

  it("천간끼리의 합·충과 오행 관계", () => {
    expect(stemRelations("갑", "기")).toEqual(["천간합"]);
    expect(stemRelations("경", "갑")).toEqual(["천간충"]);
    expect(stemRelations("경", "계")).toEqual([]);
    expect(elementRelation("목", "화")).toBe("내가 상대를 살림");
    expect(elementRelation("화", "목")).toBe("상대가 나를 살림");
    expect(elementRelation("목", "토")).toBe("내가 상대를 누름");
    expect(elementRelation("목", "금")).toBe("상대가 나를 누름");
    expect(elementRelation("수", "수")).toBe("같은 기운");
  });

  it("두 명식을 비교하고 화면용 문장을 만든다", () => {
    const c = compareCharts(me.pillars, partner.pillars);
    expect(c.dayStem).toMatchObject({ me: "경", partner: "계", element: "내가 상대를 살림", relations: [] });
    expect(c.dayStem.partnerToMe).toBe("상관");
    expect(c.dayStem.meToPartner).toBe("정인");
    expect(c.dayBranch).toEqual({ me: "진", partner: "미", relations: [] });
    expect(c.hourKnown).toEqual({ me: true, partner: false });
    expect(c.elements.meFills).toEqual(["화"]);
    expect(c.elements.bothLack).toEqual(["목"]);
    // 화면에는 간지 글자 대신 쉬운 말로, 맞물리는 점(fit)과 살필 점(care)을 갈라 낸다
    expect(compatItems(c)).toEqual([
      { label: "나 ↔ 상대", text: "쇠 · 물 — 내가 상대를 살려 주는 사이", tone: "fit" },
      { label: "배우자 자리", text: "부딪히거나 맞물리는 관계 없음", tone: "none" },
      { label: "띠", text: "부딪히거나 맞물리는 관계 없음", tone: "none" },
      { label: "채워 주는 것", text: "상대에게 없는 불 기운을 내가 가졌음", tone: "fit" },
      { label: "둘 다 없음", text: "나무 기운", tone: "care" },
    ]);
    // 합·충·원진이 있으면 줄마다 따로 적는다
    const clash = compatItems(
      compareCharts(
        { ...me.pillars, year: { stem: "갑", branch: "자" }, day: { stem: "갑", branch: "자" } },
        { ...partner.pillars, year: { stem: "을", branch: "미" }, day: { stem: "기", branch: "오" } }
      )
    );
    expect(clash).toContainEqual({ label: "나 ↔ 상대", text: "서로 끌리는 짝(합)", tone: "fit" });
    expect(clash).toContainEqual({ label: "배우자 자리", text: "맞부딪히는 짝(충)", tone: "care" });
    expect(clash).toContainEqual({ label: "띠", text: "어긋나기 쉬운 짝(원진 · 민간 속설)", tone: "care" });
    for (const it of clash) expect(it.text).not.toMatch(/[갑을병정무기경신임계][자축인묘진사오미신유술해]/);
  });
});

describe("상담 서버의 이사·궁합 입력", () => {
  it("궁합은 상대 명식이 있을 때만 보고, 없으면 관계로 답한다", () => {
    expect(resolveTopic("우리 둘 궁합은 어때요?", null, false)).toBe("relation");
    expect(resolveTopic("우리 둘 궁합은 어때요?", null, true)).toBe("match");
    // 궁합을 이어 묻는 동안 '관계'·'흐름' 말이 나와도 상대와 함께 본다
    expect(resolveTopic("그럼 언제 만나는 게 좋아요?", "match", true)).toBe("match");
    expect(resolveTopic("서로 어떻게 맞춰 가면 좋을까요?", "match", true)).toBe("match");
    // 궁합이라는 말 앞에 다른 주제의 낱말이 있어도, 상대가 있으면 궁합이다
    expect(resolveTopic("남자친구랑 궁합 봐 주세요", null, true)).toBe("match");
    expect(resolveTopic("올해 우리 둘 궁합은요?", "flow", true)).toBe("match");
    expect(resolveTopic("남자친구랑 궁합 봐 주세요", null, false)).toBe("relation");
    // 상대를 묻는 말이면 성향·돈 낱말이 있어도 상대와 함께 본다
    expect(resolveTopic("그 사람 성격은 어때요?", "match", true)).toBe("match");
    expect(resolveTopic("상대는 어떤 사람이에요?", "match", true)).toBe("match");
    expect(resolveTopic("상대 돈 관리는 어때요?", "match", true)).toBe("match");
    expect(resolveTopic("둘이 같이 사업하면 어떨까요?", "match", true)).toBe("match");
    // 내 일·돈 이야기나 이사로 넘어가면 따른다
    expect(resolveTopic("이직은 어때요?", "match", true)).toBe("work");
    expect(resolveTopic("제 월급은 오를까요?", "match", true)).toBe("money");
    expect(resolveTopic("우리 같이 이사 가면 어디가 좋아요?", "match", true)).toBe("move");
    expect(resolveTopic("그럼 언제 만나는 게 좋아요?", "match", false)).toBe("flow");
  });

  it("이사를 이어 묻는 동안에는 다른 주제의 낱말이 섞여도 이사로 둔다", () => {
    // 때만 묻는 말은 이사할 때를 묻는 것이다
    expect(resolveTopic("그럼 언제가 좋을까요?", "move")).toBe("move");
    expect(resolveTopic("올해 가는 게 나을까요 내년이 나을까요?", "move")).toBe("move");
    // 가고 옮기는 일을 가리키면 돈·일·관계 낱말이 있어도 이사 이야기다
    expect(resolveTopic("돈이 좀 부족한데 무리해서 가도 될까요?", "move")).toBe("move");
    expect(resolveTopic("직장 때문에 옮기는 건데 괜찮을까요?", "move")).toBe("move");
    expect(resolveTopic("남편이랑 같이 가는데 괜찮을까요?", "move")).toBe("move");
    expect(resolveTopic("서쪽으로 가도 되나요?", "move")).toBe("move");
    expect(resolveTopic("네 맞아요", "move")).toBe("move");
    // 다른 이야기로 넘어가면 따른다
    expect(resolveTopic("그럼 이직은요?", "move")).toBe("work");
    expect(resolveTopic("올해 이직해도 될까요?", "move")).toBe("flow");
    expect(resolveTopic("올해 운세는 어때요?", "move")).toBe("flow");
    expect(resolveTopic("돈은 언제 들어와요?", "move")).toBe("money");
    expect(resolveTopic("제 성격은 어떤가요?", "move")).toBe("nature");
    expect(resolveTopic("남편이랑 궁합은 어때요?", "move", true)).toBe("match");
    expect(resolveTopic("앞으로 어떻게 살아야 할까요?", "move")).toBe("flow");
    // 다른 말 속에 든 '가는'·'쪽으로', 회사에 다니는 이야기는 이사가 아니다
    expect(resolveTopic("돈이 들어가는 시기는 언제예요?", "move")).toBe("money");
    expect(resolveTopic("돈 쪽으로는 어떨까요?", "move")).toBe("money");
    expect(resolveTopic("회사 가는 게 너무 힘든데 이직해도 될까요?", "move")).toBe("work");
    // 집·동네·가까운 곳을 말하면 앞에 다른 주제의 낱말이 있어도 이사다
    expect(resolveTopic("부모님 집 근처는 어때요?", "move")).toBe("move");
    expect(resolveTopic("결혼하면 어디서 살까요?", "move")).toBe("move");
    expect(resolveTopic("직장이랑 가까운 곳이 좋을까요?", "move")).toBe("move");
    // 이사 이야기를 하던 중이 아니면 때를 묻는 말은 그대로 흐름이다
    expect(resolveTopic("그럼 언제가 좋을까요?", "work")).toBe("flow");
    expect(resolveTopic("그럼 언제가 좋을까요?", null)).toBe("flow");
  });

  it("이사를 이어 묻는 질문에도 택일 달력과 역마를 보낸다", () => {
    const built = buildConsultInput(
      {
        chart: me,
        topic: "move",
        messages: [
          { role: "user", text: "내년에 이사해도 될까요?" },
          { role: "assistant", text: "옮기는 기운이 들어오는 해입니다." },
          { role: "user", text: "그럼 언제가 좋을까요?" },
        ],
        memory: [{ label: "사는 곳", value: "부산 해운대구" }],
      },
      NOW
    );
    expect(built.topic).toBe("move");
    expect(built.content[0].text).toContain("<move_calendar>");
    expect(built.content[0].text).toContain('<source id="yuanhai-up:yima"');
    expect(built.extras.almanac.calendar.sonless.length).toBeGreaterThan(0);
  });

  it("궁합이면 상대 명식·관계 계산값과 상대 일간 구절을 보내고, 이사 계산값은 보내지 않는다", () => {
    const built = buildConsultInput(ask("이 사람과 궁합 어때요?", { topic: "match", partner }), NOW);
    expect(built.topic).toBe("match");
    const stable = built.content[0].text;
    expect(stable).toContain("<partner>");
    expect(stable).toContain("<compat>");
    expect(stable).toContain('"미상"');
    expect(stable).not.toContain("<move_calendar>");
    expect(stable).toContain('<source id="ditiansui:tiangan:癸"');
    expect(stable).toContain('<source id="shenfeng-up:hehun"');
    expect(built.extras.compat).toEqual(compatItems(compareCharts(me.pillars, partner.pillars)));
    // 사이를 고르지 않으면 보내지 않고, 고르면 그 말만 보낸다
    expect(stable).not.toContain("두 사람의 사이");
    const withRel = buildConsultInput(ask("이 사람과 궁합 어때요?", { topic: "match", partner: { ...partner, relation: "spouse" } }), NOW);
    expect(withRel.content[0].text).toContain('"두 사람의 사이": "부부"');
    // 모델에 보내는 계산값은 손님을 '본인'으로 적는다(답에 '손님'이 따라 나오지 않게)
    expect(stable).toContain('"본인": "경"');
    expect(stable.slice(stable.indexOf("<compat>"), stable.indexOf("</compat>"))).not.toContain("손님");
    expect(built.extras.almanac).toBeUndefined();
  });

  it("상대가 있어도 다른 주제면 상대 명식을 보내지 않는다", () => {
    const built = buildConsultInput(ask("이직은 어때요?", { partner }), NOW);
    expect(built.topic).toBe("work");
    expect(built.content[0].text).not.toContain("<partner>");
    expect(built.extras).toEqual({});
  });

  it("이사면 택일 관습과 역마 계산값을 보내고 화면에도 돌려준다", () => {
    const built = buildConsultInput(ask("이사 언제 가면 좋을까요?"), NOW);
    expect(built.topic).toBe("move");
    const stable = built.content[0].text;
    expect(stable).toContain("<move_calendar>");
    expect(stable).toContain("병오년(2026-02-04 입춘 ~ 2027-02-03): 삼살방 북쪽, 대장군방 동쪽");
    expect(stable).toContain("2026-12-17(목, 음력 11월 9일)");
    expect(stable).toContain("연지 오 기준 역마 신");
    expect(stable).toContain('<source id="yuanhai-up:yima"');
    expect(stable).not.toContain("<partner>");
    expect(built.extras.almanac.calendar.sonless[0].date).toBe("2026-12-17");
  });

  it("궁합 구절도 20개, 9천 자를 넘지 않는다", () => {
    const STEMS = ["갑", "을", "병", "정", "무", "기", "경", "신", "임", "계"];
    for (const mine of STEMS) {
      for (const theirs of STEMS) {
        const pillars = { ...me.pillars, day: { ...me.pillars.day, stem: mine } };
        const other = { ...partner.pillars, day: { ...partner.pillars.day, stem: theirs } };
        const ps = selectConsultPassages(pillars, "match", other);
        expect(ps.length).toBeLessThanOrEqual(20);
        expect(ps.reduce((n, p) => n + p.text.length, 0)).toBeLessThanOrEqual(9000);
        expect(new Set(ps.map((p) => p.sourceId)).size).toBe(ps.length);
      }
    }
  });

  it("상대의 생년월일은 보내지 않고, 형식이 틀린 상대 정보는 400", async () => {
    const calls = [];
    const svc = createConsultService({
      createClient: () => ({
        messages: {
          parse: async (params) => {
            calls.push(params);
            return {
              model: "claude-opus-5-5",
              stop_reason: "end_turn",
              parsed_output: { headline: "가", text: "나", basis: "", symbolicNote: "", sourceIds: [], ask: "", followUps: [], memory: [] },
            };
          },
        },
      }),
      getEnv: () => ({ ANTHROPIC_API_KEY: "test-key-not-real" }),
      logError: () => {},
      now: () => NOW,
    });
    const out = await svc.handle(ask("궁합 봐 주세요", { topic: "match", partner }));
    expect(out.status).toBe(200);
    expect(out.body.compat.length).toBeGreaterThanOrEqual(3);
    expect(out.body.almanac).toBeUndefined();
    const sent = JSON.stringify(calls[0]);
    expect(sent).not.toContain("1992");
    expect(sent).not.toContain("female");

    const move = await svc.handle(ask("이사 날짜 알려 주세요"));
    expect(move.body.almanac.calendar.years[0].ganji).toBe("병오");

    const bad = [
      { ...partner, birth: "1992-11-03" },
      { ...partner, gender: "female" },
      { ...partner, relation: "enemy" },
      { ...partner, label: "1992년 11월 3일" },
      { ...partner, pillars: { ...partner.pillars, day: { stem: "X", branch: "미" } } },
      { pillars: { year: partner.pillars.year, month: partner.pillars.month, day: partner.pillars.day } },
    ];
    for (const p of bad) {
      const r = await svc.handle(ask("궁합", { topic: "match", partner: p }));
      expect(r.status).toBe(400);
    }
    expect(calls.length).toBe(2);
  });
});

describe("해는 입춘에 바뀐다(모델에 보내는 세운)", () => {
  const at = (iso, opts = { byIpchun: true }) => buildChartSummary(me, new Date(`${iso}T03:00:00Z`), opts).chart.세운;

  it("입춘으로 가른 해와 그 기간", () => {
    expect(sajuYearOf("2026-12-12")).toBe(2026);
    expect(sajuYearOf("2027-01-10")).toBe(2026);
    expect(sajuYearOf("2027-02-03")).toBe(2026);
    expect(sajuYearOf("2027-02-04")).toBe(2027);
    expect(sajuYearSpan(2026)).toEqual({ from: "2026-02-04", until: "2027-02-03" });
  });

  it("해마다 이어지는 기간을 적고, 오늘이 속한 해를 밝힌다", () => {
    const now = at("2026-12-12");
    expect(now).toHaveLength(2);
    expect(now[0]).toMatch(/^2026년 병오 \(2026-02-04 입춘 ~ 2027-02-03, 지금 지나는 해, /);
    expect(now[1]).toMatch(/^2027년 정미 \(2027-02-04 입춘 ~ 2028-02-0\d, 천간 십신/);
  });

  it("새해 첫날부터 입춘 전까지는 앞해가 아직 이어지는 해로 맨 앞에 온다", () => {
    const jan = at("2027-01-10");
    expect(jan).toHaveLength(3);
    expect(jan[0]).toMatch(/^2026년 병오 .*지금 지나는 해/);
    expect(jan[1]).toMatch(/^2027년 정미 \(2027-02-04 입춘/);
    expect(jan[1]).not.toContain("지금 지나는 해");
    expect(jan[2]).toMatch(/^2028년 무신/);
    // 이사 계산값의 해와 같은 해를 가리킨다
    expect(buildConsultInput(ask("이사 언제 가면 좋을까요?"), new Date("2027-01-10T03:00:00Z")).extras.almanac.calendar.years[0].ganji).toBe("병오");

    const feb = at("2027-02-04");
    expect(feb).toHaveLength(2);
    expect(feb[0]).toMatch(/^2027년 정미 .*지금 지나는 해/);
  });

  it("한 번에 보는 풀이는 달력의 해마다 항목을 쓰므로 예전 모양 그대로 보낸다", () => {
    expect(at("2027-01-10", {})).toEqual([
      expect.stringMatching(/^2027년 정미 \(천간 십신: /),
      expect.stringMatching(/^2028년 무신 \(천간 십신: /),
    ]);
    expect(buildConsultInput(ask("올해는 어떤가요?"), new Date("2027-01-10T03:00:00Z")).content[0].text).toContain("지금 지나는 해");
  });
});

describe("기억 목록은 모델이 빠뜨려도 줄어들지 않는다", () => {
  const prev = [
    { label: "사는 곳", value: "부산 해운대구" },
    { label: "후보", value: "수영구" },
  ];

  it("모델이 돌려주지 않은 항목을 되살리고, 같은 이름은 새 값으로 바꾼다", () => {
    expect(mergeMemory(prev, [])).toEqual(prev);
    expect(mergeMemory(prev, [{ label: "기준", value: "출퇴근" }])).toEqual([...prev, { label: "기준", value: "출퇴근" }]);
    expect(mergeMemory(prev, [{ label: "후보", value: "수영구는 제외, 남구" }])).toEqual([
      { label: "사는 곳", value: "부산 해운대구" },
      { label: "후보", value: "수영구는 제외, 남구" },
    ]);
    // 값이 같은 서로 다른 항목은 둘 다 남는다
    const same = [{ label: "후보", value: "남구" }, { label: "사는 곳", value: "남구" }];
    expect(mergeMemory(same, [])).toEqual(same);
  });

  it("이름만 바꿔 다시 적은 항목은 되살리지 않는다", () => {
    expect(mergeMemory(prev, [{ label: "지금 사는 곳", value: "부산 해운대구" }, { label: "후보", value: "수영구" }])).toEqual([
      { label: "후보", value: "수영구" },
      { label: "지금 사는 곳", value: "부산 해운대구" },
    ]);
    // 적지 말아야 할 항목은 모델이 빼면 되살리지 않는다
    expect(mergeMemory([...prev, { label: "이번 질문", value: "언제가 좋을까요" }], [])).toEqual(prev);
  });

  it("자리가 모자라면 모델이 이번에 돌려준 항목이 남는다", () => {
    const fresh = Array.from({ length: 8 }, (_, i) => ({ label: `새${i}`, value: `값${i}` }));
    expect(mergeMemory(prev, fresh)).toEqual(fresh);
    expect(mergeMemory(prev, fresh.slice(0, 7))).toEqual([prev[0], ...fresh.slice(0, 7)]);
  });

  it("답을 정리할 때 요청에 실려 온 기억과 합친다", async () => {
    const reply = { headline: "가", text: "나", basis: "", symbolicNote: "", sourceIds: [], ask: "", followUps: [], memory: [] };
    expect(sanitizeReply(reply, [], prev).memory).toEqual(prev);
    expect(sanitizeReply(reply, []).memory).toEqual([]);

    const svc = createConsultService({
      createClient: () => ({ messages: { parse: async () => ({ model: "m", stop_reason: "end_turn", parsed_output: reply }) } }),
      getEnv: () => ({ ANTHROPIC_API_KEY: "test-key-not-real" }),
      logError: () => {},
      now: () => NOW,
    });
    const out = await svc.handle(ask("그럼 언제가 좋을까요?", { topic: "move", memory: prev }));
    expect(out.status).toBe(200);
    expect(out.body.topic).toBe("move");
    expect(out.body.memory).toEqual(prev);
  });
});
