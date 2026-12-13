import { describe, it, expect } from "vitest";
import { calculateFourPillars } from "manseryeok";
import { sajuMonths, ganjiFacts, monthForce, yearFlow } from "../src/saju/monthly.js";
import { ipchunDate } from "../src/saju/almanac.js";

const pillarsAt = (iso, hour = 12) => {
  const [year, month, day] = iso.split("-").map(Number);
  return calculateFourPillars({ year, month, day, hour, minute: 0, dayBoundary: "midnight", gender: "male" });
};
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

describe("열두 달의 간지와 기간", () => {
  it("2027년(정미년)은 임인월로 시작해 계축월로 끝난다", () => {
    const ms = sajuMonths(2027);
    expect(ms.map((m) => m.stem + m.branch)).toEqual([
      "임인", "계묘", "갑진", "을사", "병오", "정미", "무신", "기유", "경술", "신해", "임자", "계축",
    ]);
    expect(ms.map((m) => m.term)).toEqual([
      "입춘", "경칩", "청명", "입하", "망종", "소서", "입추", "백로", "한로", "입동", "대설", "소한",
    ]);
    expect(ms[0].from).toBe("2027-02-04");
    expect(ms[11].from.slice(0, 7)).toBe("2028-01");
  });

  it("달의 간지는 만세력 엔진이 그 달 한가운데에서 낸 월주와 같다(2020~2035)", () => {
    for (let y = 2020; y <= 2035; y++) {
      for (const m of sajuMonths(y)) {
        const fp = pillarsAt(addDays(m.from, 10));
        expect(`${y} ${m.index} ${fp.month.heavenlyStem}${fp.month.earthlyBranch}`).toBe(`${y} ${m.index} ${m.stem}${m.branch}`);
      }
    }
  });

  it("기간은 빈틈없이 이어지고, 입춘에 시작해 다음 입춘 전날에 끝난다", () => {
    for (let y = 2024; y <= 2030; y++) {
      const ms = sajuMonths(y);
      expect(ms).toHaveLength(12);
      expect(ms[0].from).toBe(ipchunDate(y));
      expect(ms[11].until).toBe(addDays(ipchunDate(y + 1), -1));
      for (let i = 1; i < 12; i++) expect(ms[i].from).toBe(addDays(ms[i - 1].until, 1));
    }
  });

  it("기간의 첫날 밤과 마지막 날 낮의 월주가 그 달의 간지다", () => {
    for (const m of sajuMonths(2027)) {
      const first = pillarsAt(m.from, 23);
      const last = pillarsAt(m.until, 12);
      expect(first.month.heavenlyStem + first.month.earthlyBranch).toBe(m.stem + m.branch);
      expect(last.month.heavenlyStem + last.month.earthlyBranch).toBe(m.stem + m.branch);
    }
  });
});

describe("달이 명식과 맺는 관계", () => {
  // 갑자년 병인월 무오일 (시 모름): 목2 화2 토1 수1, 금 없음
  const pillars = {
    year: { stem: "갑", branch: "자" },
    month: { stem: "병", branch: "인" },
    day: { stem: "무", branch: "오" },
    hour: null,
  };

  it("십신은 일간 기준이다", () => {
    expect(ganjiFacts(pillars, "경", "신").tenGod).toEqual({ stem: "식신", branch: "식신" });
    expect(ganjiFacts(pillars, "계", "해").tenGod).toEqual({ stem: "정재", branch: "편재" });
  });

  it("합·충은 기둥별로 적고, 관계가 없는 기둥과 모르는 시주는 뺀다", () => {
    const f = ganjiFacts(pillars, "경", "신");
    expect(f.relations).toEqual([
      { pillar: "연주", stem: ["천간충"], branch: ["반합"] },
      { pillar: "월주", stem: [], branch: ["충", "형"] },
    ]);
    expect(ganjiFacts(pillars, "계", "미").relations).toEqual([
      { pillar: "연주", stem: [], branch: ["육해", "원진"] },
      { pillar: "일주", stem: ["천간합"], branch: ["육합"] },
    ]);
  });

  it("들어오는 글자가 세 글자 삼합을 이루면 국을 알린다", () => {
    // 명식에 인(월지)·오(일지)가 있으니 술이 들어오면 인오술 화국
    expect(ganjiFacts(pillars, "갑", "술").samhap).toEqual(["화국(인오술)"]);
    expect(ganjiFacts(pillars, "경", "신").samhap).toEqual([]);
  });

  it("명식에 없는 기운이 들어오면 알린다", () => {
    expect(ganjiFacts(pillars, "경", "신").brings).toEqual(["금"]);
    expect(ganjiFacts(pillars, "병", "오").brings).toEqual([]);
  });

  it("그 달의 계절에 일간과 그해의 기운이 얻는 힘을 낸다(명리약언 流年賦의 두 보기)", () => {
    // 木若司年 至金月而蔭淺: 갑인년의 나무는 쇠의 달(유)에 가장 약하다
    expect(monthForce("무", { stem: "갑", branch: "인" }, "유").year).toEqual({ stem: "사", branch: "사" });
    // 水如秉歲 涉冬令而波洪: 임자년의 물은 겨울(해)에 가장 세다
    expect(monthForce("무", { stem: "임", branch: "자" }, "해").year).toEqual({ stem: "왕", branch: "왕" });
    // 무토는 봄(묘)에 사이고 뿌리가 없으며, 여름(사)에 상이고 건록의 무거운 뿌리를 얻는다
    expect(monthForce("무", { stem: "정", branch: "미" }, "묘").day).toEqual({ state: "사", root: null });
    expect(monthForce("무", { stem: "정", branch: "미" }, "사").day).toEqual({ state: "상", root: { weight: "무거움", why: "건록" } });
  });

  it("한 해 흐름은 그해 간지와 열두 달을 함께 낸다", () => {
    const flow = yearFlow(pillars, 2027);
    expect(flow.stem + flow.branch).toBe("정미");
    expect(flow.tenGod).toEqual({ stem: "정인", branch: "겁재" });
    expect(flow.from).toBe("2027-02-04");
    expect(flow.months).toHaveLength(12);
    expect(flow.months[6]).toMatchObject({ index: 7, stem: "무", branch: "신", tenGod: { stem: "비견", branch: "식신" }, brings: ["금"] });
    // 정미년(화·토): 신월에 화는 수, 토는 휴
    expect(flow.months[6].force.year).toEqual({ stem: "수", branch: "휴" });
  });
});
