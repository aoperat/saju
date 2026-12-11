// 계산된 명식(chart)을 화면 컴포넌트가 쓰는 모양으로 옮긴다.
import { fullAge, yearGanji } from "./chart.js";
import { analyzeElements, getAgeGroup } from "../utils/sajuCalculations.js";

const UNKNOWN = { gan: "?", ji: "?" };
const gj = (p) => (p ? { gan: p.stem, ji: p.branch } : UNKNOWN);

export const todayKst = () => {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};

export function buildReport(chart, today = todayKst()) {
  const saju = {
    year: gj(chart.pillars.year),
    month: gj(chart.pillars.month),
    day: gj(chart.pillars.day),
    time: gj(chart.pillars.hour),
  };
  const elements = analyzeElements(saju);
  const sorted = [...elements].sort((a, b) => b.count - a.count);
  const age = fullAge(chart.solar, today);

  const daeun = (chart.derived.luck?.pillars ?? []).slice(0, 8).map((p) => ({
    age: `${p.age}-${p.age + 9}세`,
    gan: p.stem,
    ji: p.branch,
    element: p.element,
  }));

  const yearlyFortune = [today.year, today.year + 1].map((y) => {
    const g = yearGanji(y);
    return { year: y, gan: g.stem, ji: g.branch, element: g.element };
  });

  return {
    chart,
    saju,
    elements,
    daeun,
    yearlyFortune,
    currentYear: today.year,
    strongElement: sorted[0],
    weakElements: sorted.filter((e) => e.count === 0 || e.percentage < 15),
    age,
    ageGroup: getAgeGroup(age),
    today,
  };
}

/** 입력 폼 값 → 계산 엔진 입력. 형식이 틀리면 { error } */
export function formToInput(form) {
  const year = Number(form.year);
  const month = Number(form.month);
  const day = Number(form.day);
  if (!form.year || !form.month || !form.day) return { error: "생년월일을 선택해 주세요." };
  let hour = null;
  let minute = null;
  if (!form.timeUnknown) {
    if (!/^\d{2}:\d{2}$/.test(form.time || ""))
      return { error: "태어난 시각을 입력하거나 ‘모름’을 선택해 주세요." };
    [hour, minute] = form.time.split(":").map(Number);
  }
  const lunar = form.calendarType === "음력";
  return {
    input: {
      calendar: lunar ? "lunar" : "solar",
      isLeapMonth: lunar && !!form.isLeapMonth,
      year,
      month,
      day,
      hour,
      minute,
      gender: form.gender === "남" ? "male" : "female",
    },
  };
}
