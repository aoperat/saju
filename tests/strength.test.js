import { describe, it, expect } from "vitest";
import { dayMasterFacts, describeDayMaster, rootIn, seasonalState, stageOf } from "../src/saju/strength.js";
import { computeChart } from "../src/saju/chart.js";

describe("십이운성 (연해자평 論天干生旺死絕)", () => {
  it("양간은 순행, 음간은 역행한다", () => {
    expect(["해", "자", "축", "인", "묘", "진", "사", "오", "미", "신", "유", "술"].map((b) => stageOf("갑", b))).toEqual([
      "장생", "목욕", "관대", "건록", "제왕", "쇠", "병", "사", "묘", "절", "태", "양",
    ]);
    expect(["오", "사", "진", "묘", "인", "축", "자", "해", "술", "유", "신", "미"].map((b) => stageOf("을", b))).toEqual([
      "장생", "목욕", "관대", "건록", "제왕", "쇠", "병", "사", "묘", "절", "태", "양",
    ]);
  });
  it("무는 병과, 기는 정과 같은 자리다", () => {
    expect(stageOf("무", "사")).toBe("건록");
    expect(stageOf("기", "오")).toBe("건록");
    expect(stageOf("계", "자")).toBe("건록");
    expect(stageOf("신", "진")).toBe("묘");
  });
});

describe("월령의 왕상휴수사 (삼명통회 論五行旺相休囚死)", () => {
  it("봄은 목 왕·화 상·수 휴·금 수·토 사", () => {
    expect(["목", "화", "수", "금", "토"].map((e) => seasonalState(e, "묘"))).toEqual(["왕", "상", "휴", "수", "사"]);
  });
  it("여름 화, 六月(未) 토, 가을 금, 겨울 수가 왕하다", () => {
    expect(seasonalState("화", "오")).toBe("왕");
    expect(seasonalState("토", "미")).toBe("왕");
    expect(seasonalState("금", "미")).toBe("상");
    expect(seasonalState("목", "미")).toBe("수");
    expect(seasonalState("수", "미")).toBe("사");
    expect(seasonalState("금", "술")).toBe("왕");
    expect(seasonalState("목", "유")).toBe("사");
    expect(seasonalState("목", "해")).toBe("상");
    expect(seasonalState("화", "자")).toBe("사");
  });
});

describe("뿌리의 무게 (자평진전 論十干有得時不旺失時不弱)", () => {
  it("장생·건록·양인은 무거운 뿌리: 甲逢亥寅卯", () => {
    expect(rootIn("갑", "해")).toEqual({ weight: "무거움", why: "장생" });
    expect(rootIn("갑", "인")).toEqual({ weight: "무거움", why: "건록" });
    expect(rootIn("갑", "묘")).toEqual({ weight: "무거움", why: "양인" });
  });
  it("묘고는 가벼운 뿌리: 甲逢未 丙逢戌, 壬逢辰 丙坐戌", () => {
    expect(rootIn("갑", "미")).toEqual({ weight: "가벼움", why: "묘고" });
    expect(rootIn("병", "술")).toEqual({ weight: "가벼움", why: "묘고" });
    expect(rootIn("임", "진")).toEqual({ weight: "가벼움", why: "묘고" });
  });
  it("여기는 가벼운 뿌리: 乙逢辰 丁逢未", () => {
    expect(rootIn("을", "진")).toEqual({ weight: "가벼움", why: "여기" });
    expect(rootIn("정", "미")).toEqual({ weight: "가벼움", why: "여기" });
  });
  it("乙逢戌 丁逢丑은 뿌리가 아니다(戌中無藏木 丑中無藏火)", () => {
    expect(rootIn("을", "술")).toBeNull();
    expect(rootIn("정", "축")).toBeNull();
  });
  it("음간의 장생은 가벼운 뿌리다: 乙逢午 丁逢酉", () => {
    expect(rootIn("을", "오")).toEqual({ weight: "가벼움", why: "음간의 장생" });
    expect(rootIn("정", "유")).toEqual({ weight: "가벼움", why: "음간의 장생" });
  });
  it("본기가 같은 오행인 지지는 무거운 뿌리다", () => {
    expect(rootIn("을", "인")).toEqual({ weight: "무거움", why: "본기가 같은 오행" });
    expect(rootIn("무", "술")).toEqual({ weight: "무거움", why: "본기가 같은 오행" });
    expect(rootIn("기", "진")).toEqual({ weight: "무거움", why: "본기가 같은 오행" });
  });
  it("같은 오행이 없으면 뿌리가 아니다", () => {
    expect(rootIn("경", "인")).toBeNull();
    expect(rootIn("병", "자")).toBeNull();
  });
});

describe("일간의 힘", () => {
  // 자평진전의 예: 秋木雖弱 木根深而木亦强 干甲乙而支寅卯 — 가을 목은 실령해도 뿌리가 깊다
  const autumnWood = {
    year: { stem: "을", branch: "묘" },
    month: { stem: "을", branch: "유" },
    day: { stem: "갑", branch: "인" },
    hour: null,
  };

  it("실령이어도 뿌리와 돕는 천간을 함께 낸다", () => {
    const f = dayMasterFacts(autumnWood);
    expect(f.state).toBe("사");
    expect(f.inSeason).toBe(false);
    expect(f.roots).toEqual([
      { seat: "연지", branch: "묘", weight: "무거움", why: "양인" },
      { seat: "일지", branch: "인", weight: "무거움", why: "건록" },
    ]);
    expect(f.helpers).toEqual({ 비겁: ["연간", "월간"], 인성: [] });
  });

  it("월지에 숨은 글자 가운데 천간에 뜬 것을 낸다(일간은 세지 않는다)", () => {
    // 갑일 진월에 무가 뜨면 편재, 계가 뜨면 정인 (자평진전 論雜氣如何取用의 예)
    const f = dayMasterFacts({
      year: { stem: "계", branch: "해" },
      month: { stem: "병", branch: "진" },
      day: { stem: "갑", branch: "자" },
      hour: { stem: "무", branch: "진" },
    });
    expect(f.revealed).toEqual([
      { stem: "무", role: "본기", at: ["시간"] },
      { stem: "계", role: "여기", at: ["연간"] },
    ]);
  });

  it("모델에 보낼 말로 옮긴다", () => {
    expect(describeDayMaster(dayMasterFacts(autumnWood))).toEqual({
      월령: "태어난 달(유월)에 왕한 기운: 금(쇠) — 일간 오행 목의 자리: 사(死), 실령",
      뿌리: ["연지 묘: 무거운 뿌리(양인)", "일지 인: 무거운 뿌리(건록)"],
      천간의도움: "비겁 연간·월간, 인성 없음",
    });
  });

  it("시를 모르면 시지는 뿌리로 세지 않는다", () => {
    const r = computeChart({ calendar: "solar", year: 1990, month: 5, day: 15, hour: null, gender: "male" });
    const f = dayMasterFacts(r.chart.pillars);
    expect(f.roots.every((x) => x.seat !== "시지")).toBe(true);
  });
});
