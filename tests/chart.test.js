import { describe, it, expect } from "vitest";
import { computeChart, ENGINE_VERSION, POLICY_ID } from "../src/saju/chart.js";

const base = { calendar: "solar", gender: "male" };
const gj = (p) => (p ? `${p.stem}${p.branch}` : null);
const four = (c) => [gj(c.pillars.year), gj(c.pillars.month), gj(c.pillars.day), gj(c.pillars.hour)];
const chartOf = (input) => {
  const r = computeChart({ ...base, ...input });
  expect(r.ok).toBe(true);
  return r.chart;
};

describe("입춘 경계 (2026-02-04 05:02 KST, KASI)", () => {
  it("입춘 5분 전은 전년도 연주·축월", () => {
    const c = chartOf({ year: 2026, month: 2, day: 4, hour: 4, minute: 57 });
    expect(four(c)).toEqual(["을사", "기축", "기유", "병인"]);
  });
  it("입춘 5분 후는 새 연주·인월", () => {
    const c = chartOf({ year: 2026, month: 2, day: 4, hour: 5, minute: 7 });
    expect(four(c)).toEqual(["병오", "경인", "기유", "정묘"]);
  });
  it("경계 근처라는 사실을 불확실성으로 알린다", () => {
    const c = chartOf({ year: 2026, month: 2, day: 4, hour: 4, minute: 57 });
    expect(c.uncertainty.map((u) => u.code)).toContain("near_term_boundary");
  });
});

describe("다른 절 경계 (2026 경칩 03-05 22:59 KST)", () => {
  it("월주만 바뀌고 연주·일주는 그대로", () => {
    const before = chartOf({ year: 2026, month: 3, day: 5, hour: 22, minute: 49 });
    const after = chartOf({ year: 2026, month: 3, day: 5, hour: 23, minute: 9 });
    expect(gj(before.pillars.month)).toBe("경인");
    expect(gj(after.pillars.month)).toBe("신묘");
    expect(gj(before.pillars.year)).toBe(gj(after.pillars.year));
    expect(gj(before.pillars.day)).toBe(gj(after.pillars.day));
  });
});

describe("음력·윤달", () => {
  it("양력 2023-03-22 는 음력 윤2월 1일", () => {
    const c = chartOf({ year: 2023, month: 3, day: 22, hour: 12, minute: 0 });
    expect(c.lunar).toEqual({ year: 2023, month: 2, day: 1, isLeapMonth: true });
  });
  it("음력 윤2월 1일로 넣어도 같은 사주", () => {
    const solar = chartOf({ year: 2023, month: 3, day: 22, hour: 12, minute: 0 });
    const lunar = chartOf({ calendar: "lunar", isLeapMonth: true, year: 2023, month: 2, day: 1, hour: 12, minute: 0 });
    expect(lunar.solar).toEqual({ year: 2023, month: 3, day: 22 });
    expect(four(lunar)).toEqual(four(solar));
  });
  it("평달 2월 1일은 다른 날이다", () => {
    const c = chartOf({ calendar: "lunar", year: 2023, month: 2, day: 1, hour: 12, minute: 0 });
    expect(c.solar).toEqual({ year: 2023, month: 2, day: 20 });
  });
  it("없는 윤달은 오류", () => {
    const r = computeChart({ ...base, calendar: "lunar", isLeapMonth: true, year: 2024, month: 5, day: 1, hour: 1, minute: 0 });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("invalid_date");
  });
});

describe("자시 경계 (야자시 기준)", () => {
  const at = (day, hour, minute) => chartOf({ year: 2000, month: 6, day, hour, minute });
  it("22:59 는 해시, 23:00 은 같은 날의 자시", () => {
    const a = at(15, 22, 59);
    const b = at(15, 23, 0);
    expect(a.pillars.hour.branch).toBe("해");
    expect(b.pillars.hour.branch).toBe("자");
    expect(gj(a.pillars.day)).toBe(gj(b.pillars.day));
  });
  it("23:59 → 00:00 에 일주가 바뀐다", () => {
    const a = at(15, 23, 59);
    const b = at(16, 0, 0);
    expect(gj(a.pillars.day)).toBe("갑진");
    expect(gj(b.pillars.day)).toBe("을사");
    expect(b.pillars.hour.branch).toBe("자");
  });
  it("23시대는 유파 차이를 알린다", () => {
    expect(at(15, 23, 30).uncertainty.map((u) => u.code)).toContain("late_rat_hour");
  });
});

describe("시간 미상", () => {
  it("시주를 비우고 여섯 글자만 센다", () => {
    const c = chartOf({ year: 1995, month: 8, day: 20, hour: null });
    expect(c.pillars.hour).toBeNull();
    expect(c.time).toBeNull();
    expect(c.derived.elements.reduce((s, e) => s + e.count, 0)).toBe(6);
    expect(c.uncertainty.map((u) => u.code)).toContain("hour_unknown");
  });
  it("연·월·일주는 시간을 알 때와 같다(절입일이 아닌 날)", () => {
    const unknown = chartOf({ year: 1995, month: 8, day: 20, hour: null });
    const known = chartOf({ year: 1995, month: 8, day: 20, hour: 3, minute: 10 });
    expect(four(unknown).slice(0, 3)).toEqual(four(known).slice(0, 3));
  });
  it("절입일에 시간을 모르면 다른 후보를 알린다", () => {
    const c = chartOf({ year: 2026, month: 2, day: 4, hour: null });
    const u = c.uncertainty.find((x) => x.code === "term_day_hour_unknown");
    expect(u).toBeTruthy();
    expect(u.text).toContain("을사");
    expect(u.text).toContain("병오");
  });
});

describe("결정성·범위", () => {
  it("같은 입력은 같은 결과", () => {
    const input = { ...base, year: 1990, month: 5, day: 15, hour: 12, minute: 30 };
    expect(JSON.stringify(computeChart(input))).toBe(JSON.stringify(computeChart(input)));
  });
  it("엔진 버전과 정책 ID 를 싣는다", () => {
    const c = chartOf({ year: 1990, month: 5, day: 15, hour: 12, minute: 30 });
    expect(c.engineVersion).toBe(ENGINE_VERSION);
    expect(c.policyId).toBe(POLICY_ID);
  });
  it.each([
    [{ year: 1929, month: 12, day: 31 }, "unsupported_range"],
    [{ year: 2027, month: 1, day: 1 }, "unsupported_range"],
    [{ year: 2026, month: 2, day: 30 }, "invalid_date"],
    [{ year: 2000, month: 1, day: 1, hour: 24, minute: 0 }, "invalid_input"],
  ])("지원하지 않는 입력 %j → %s", (input, code) => {
    const r = computeChart({ ...base, hour: 1, minute: 0, ...input });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe(code);
  });
  it("대운은 성별에 따라 순행·역행이 갈린다", () => {
    const m = chartOf({ year: 1990, month: 5, day: 15, hour: 12, minute: 30, gender: "male" });
    const f = chartOf({ year: 1990, month: 5, day: 15, hour: 12, minute: 30, gender: "female" });
    expect(m.derived.luck.forward).not.toBe(f.derived.luck.forward);
    expect(m.derived.luck.pillars.length).toBeGreaterThan(5);
  });
});
