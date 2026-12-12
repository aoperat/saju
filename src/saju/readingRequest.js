// 풀이 요청에 실어 보낼 내용을 만든다.
// 명식(간지)·계산 기준·나이대만 담는다. 생년월일·출생 시각은 담지 않는다.
import { fullAge } from "./chart.js";
import { getAgeGroup } from "../utils/sajuCalculations.js";

const SENT_CODES = ["hour_unknown", "term_day_hour_unknown", "late_rat_hour"];

const gz = (p) => (p ? { stem: p.stem, branch: p.branch } : null);

export function currentLuck(chart, age) {
  const list = chart.derived.luck?.pillars ?? [];
  let now = null;
  for (const p of list) if (p.age <= age) now = p;
  return now;
}

export function toReadingRequest(chart, today) {
  const age = fullAge(chart.solar, today);
  const luck = currentLuck(chart, age);
  return {
    engineVersion: chart.engineVersion,
    policyId: chart.policyId,
    gender: chart.gender,
    pillars: {
      year: gz(chart.pillars.year),
      month: gz(chart.pillars.month),
      day: gz(chart.pillars.day),
      hour: gz(chart.pillars.hour),
    },
    luckNow: luck ? { stem: luck.stem, branch: luck.branch, fromAge: luck.age } : null,
    ageGroup: getAgeGroup(age).key,
    // 풀이에 영향을 주는 유의점만 보낸다. 절입 시각과의 분 단위 거리처럼 출생 시각을 좁히는 것은 보내지 않는다.
    uncertaintyCodes: chart.uncertainty.map((u) => u.code).filter((c) => SENT_CODES.includes(c)),
  };
}

/** 궁합 상대: 네 기둥(간지)과 유의점만 보낸다. 생년월일·성별·나이는 담지 않는다. */
export function toPartnerRequest(chart) {
  return {
    pillars: {
      year: gz(chart.pillars.year),
      month: gz(chart.pillars.month),
      day: gz(chart.pillars.day),
      hour: gz(chart.pillars.hour),
    },
    uncertaintyCodes: chart.uncertainty.map((u) => u.code).filter((c) => SENT_CODES.includes(c)),
  };
}
