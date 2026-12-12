// 만세력 계산 엔진 — 브라우저·서버·테스트가 같은 코드를 쓴다.
// 같은 입력에는 항상 같은 결과를 낸다(현재 시각·난수·LLM 을 쓰지 않는다).
import {
  calculateFourPillars,
  solarToLunar,
  lunarToSolar,
  getSolarTermsOfYear,
} from "manseryeok";
import { clockJump, koreaClock, plusMinutes, toPresentKst } from "./koreaTime.js";

export const ENGINE_VERSION = "manseryeok@2.0.0";

// 계산 기준. 기준이 바뀌면 ID 도 바꾼다.
// 옛 표준시·서머타임 환산은 그 전에는 받지 않던 1990년 이전 출생에만 걸리고,
// 이 ID 로 이미 계산한 명식은 하나도 달라지지 않으므로 ID 를 그대로 둔다(저장한 풀이의 키에 들어간다).
export const POLICY_ID = "kst-midnight-v1";
export const POLICY = {
  id: POLICY_ID,
  summary: "지금의 한국 표준시(KST) 기준 · 자정에 날짜 바뀜 · 절입 시각 기준",
  rules: [
    "입력한 시각을 지금의 한국 표준시(KST, UTC+9)로 봅니다. 진태양시(지역 경도) 보정은 하지 않습니다.",
    "서머타임을 쓰던 때(1948~51, 1955~60, 1987~88년)와 표준시가 30분 늦던 때(1954~61년)에 태어났으면, 입력한 시각을 당시 시계 시각으로 보고 지금의 표준시로 바꿔 계산합니다.",
    "일주는 자정(00:00)에 바뀝니다. 23시대는 그날의 자시(야자시)로 봅니다.",
    "연주는 입춘 절입 시각, 월주는 각 절(節)의 절입 시각을 경계로 바뀝니다.",
    "오행 분포는 천간·지지 여덟 글자의 본기만 셉니다(지장간 제외).",
  ],
};

export const SUPPORTED_YEARS = { min: 1930, max: 2026 };

const STEMS = ["갑", "을", "병", "정", "무", "기", "경", "신", "임", "계"];
const BRANCHES = ["자", "축", "인", "묘", "진", "사", "오", "미", "신", "유", "술", "해"];
const STEMS_HANJA = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
const BRANCHES_HANJA = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
const STEM_ELEMENT = ["목", "목", "화", "화", "토", "토", "금", "금", "수", "수"];
const BRANCH_ELEMENT = ["수", "토", "목", "목", "토", "화", "화", "토", "금", "금", "토", "수"];
const ELEMENT_HANJA = { 목: "木", 화: "火", 토: "土", 금: "金", 수: "水" };
// 월지 → 계절 (寅卯辰 봄, 巳午未 여름, 申酉戌 가을, 亥子丑 겨울)
const BRANCH_SEASON = ["冬", "冬", "春", "春", "春", "夏", "夏", "夏", "秋", "秋", "秋", "冬"];

export const TEN_GODS = [
  "비견", "겁재", "식신", "상관", "편재", "정재", "편관", "정관", "편인", "정인",
];

// 절입 시각 앞뒤로 이 시간 안에 태어났으면 "경계 근처"로 알린다.
const TERM_NEAR_MINUTES = 30;

const fail = (code, message) => ({ ok: false, error: { code, message } });

const isInt = (v) => Number.isInteger(v);

function pillarOf(p, tenGod) {
  if (!p) return null;
  const s = STEMS.indexOf(p.heavenlyStem);
  const b = BRANCHES.indexOf(p.earthlyBranch);
  return {
    stem: STEMS[s],
    branch: BRANCHES[b],
    stemHanja: STEMS_HANJA[s],
    branchHanja: BRANCHES_HANJA[b],
    stemElement: STEM_ELEMENT[s],
    branchElement: BRANCH_ELEMENT[b],
    tenGod: tenGod ? { stem: tenGod.stem, branch: tenGod.branch } : null,
  };
}

const sameGanji = (a, b) =>
  a.heavenlyStem === b.heavenlyStem && a.earthlyBranch === b.earthlyBranch;
const ganji = (p) => `${p.heavenlyStem}${p.earthlyBranch}`;

function countElements(pillars) {
  const counts = { 목: 0, 화: 0, 토: 0, 금: 0, 수: 0 };
  for (const p of Object.values(pillars)) {
    if (!p) continue;
    counts[p.stemElement]++;
    counts[p.branchElement]++;
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return Object.entries(counts).map(([name, count]) => ({
    name,
    count,
    percentage: total ? Math.round((count / total) * 100) : 0,
  }));
}

// 태어난 시각(지금의 KST)에서 가장 가까운 절(節)까지 몇 분인지
function nearestJeol(year, month, day, hour, minute) {
  const birth = Date.UTC(year, month - 1, day, hour - 9, minute);
  let best = null;
  for (const y of [year - 1, year, year + 1]) {
    let terms;
    try {
      terms = getSolarTermsOfYear(y);
    } catch {
      continue;
    }
    for (const t of terms) {
      if (t.index % 2 !== 0) continue; // 짝수 번호가 절(節), 홀수가 중기(中氣)
      const diffMin = (birth - new Date(t.date).getTime()) / 60000;
      if (!best || Math.abs(diffMin) < Math.abs(best.diffMin)) {
        best = { name: t.name, diffMin, at: new Date(t.date).getTime() };
      }
    }
  }
  return best;
}

const pad2 = (n) => String(n).padStart(2, "0");

function formatKst(ms) {
  const d = new Date(ms + 9 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

// 당시 시계가 지금의 표준시와 달랐던 까닭
function oldClockReason(t) {
  if (t.summer && t.standardMin !== 540)
    return "태어난 때는 표준시가 지금보다 30분 늦었고, 서머타임으로 시계를 1시간 앞당겨 쓰던 기간입니다.";
  if (t.summer) return "태어난 때는 서머타임 기간이라 시계가 지금 기준보다 1시간 빨랐습니다.";
  return "태어난 때의 한국 표준시는 지금보다 30분 늦었습니다.";
}

/**
 * 폼 안내용: 그 생일이 서머타임 기간인지. 날짜가 덜 채워졌거나 잘못됐으면 false.
 * 낮 12시 기준이라 시작·끝 날의 새벽은 가리지 않는다.
 */
export function bornInSummerTime({ calendar, isLeapMonth = false, year, month, day }) {
  if (![year, month, day].every(isInt)) return false;
  try {
    const s = calendar === "lunar" ? lunarToSolar(year, month, day, !!isLeapMonth) : { year, month, day };
    return koreaClock(s.year, s.month, s.day, 12).summer;
  } catch {
    return false;
  }
}

/**
 * @param {object} input
 * @param {'solar'|'lunar'} input.calendar
 * @param {boolean} [input.isLeapMonth] 음력 윤달 여부
 * @param {number} input.year
 * @param {number} input.month
 * @param {number} input.day
 * @param {number|null} [input.hour]   모르면 null
 * @param {number|null} [input.minute]
 * @param {'male'|'female'} input.gender
 * @returns {{ok:true, chart:object} | {ok:false, error:{code:string, message:string}}}
 */
export function computeChart(input) {
  const { calendar, isLeapMonth = false, year, month, day, gender } = input ?? {};
  const hourKnown = input?.hour !== null && input?.hour !== undefined;
  const hour = hourKnown ? input.hour : null;
  const minute = hourKnown ? input.minute ?? 0 : null;

  if (calendar !== "solar" && calendar !== "lunar")
    return fail("invalid_input", "양력/음력 구분이 올바르지 않습니다.");
  if (gender !== "male" && gender !== "female")
    return fail("invalid_input", "성별이 올바르지 않습니다.");
  if (![year, month, day].every(isInt))
    return fail("invalid_input", "생년월일을 입력해 주세요.");
  if (hourKnown && !(isInt(hour) && isInt(minute) && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59))
    return fail("invalid_input", "태어난 시각이 올바르지 않습니다.");

  // 1) 양력 날짜 확정
  let solar;
  try {
    solar =
      calendar === "lunar"
        ? lunarToSolar(year, month, day, !!isLeapMonth)
        : { year, month, day };
  } catch {
    return fail(
      "invalid_date",
      isLeapMonth
        ? "해당 연도에 그 윤달이 없거나 날짜가 올바르지 않습니다."
        : "존재하지 않는 음력 날짜입니다."
    );
  }
  if (solar.year < SUPPORTED_YEARS.min || solar.year > SUPPORTED_YEARS.max)
    return fail(
      "unsupported_range",
      `현재는 양력 ${SUPPORTED_YEARS.min}~${SUPPORTED_YEARS.max}년 출생만 지원합니다.`
    );

  // 2) 사주 계산. 시간을 모르면 정오 값으로 연·월·일주만 구하고 시주는 비운다.
  // 입력한 시각은 당시 시계 시각이다. 서머타임·옛 표준시 기간이면 지금의 표준시로 바꿔서 넘긴다.
  const present = (h, m) => toPresentKst(solar.year, solar.month, solar.day, h, m);
  const jump = (h, m) => clockJump(solar.year, solar.month, solar.day, h, m);
  const calcAt = (t) =>
    calculateFourPillars({
      year: t.year,
      month: t.month,
      day: t.day,
      hour: t.hour,
      minute: t.minute,
      dayBoundary: "midnight", // 진태양시 보정(trueSolarTime)은 넘기지 않는다
      gender,
    });
  const calc = (h, m) => calcAt(present(h, m));
  const span = (min) => (min === 60 ? "1시간" : `${min}분`);

  let fp;
  let lunar;
  try {
    fp = hourKnown ? calc(hour, minute) : calc(12, 0);
    lunar = solarToLunar(solar.year, solar.month, solar.day);
  } catch {
    return fail("invalid_date", "존재하지 않는 날짜입니다.");
  }

  const uncertainty = [];

  if (!hourKnown) {
    uncertainty.push({
      code: "hour_unknown",
      text: "태어난 시간을 몰라 시주(時柱)를 비워 두었습니다. 시주에 기대는 해석은 하지 않으며, 오행 분포도 여섯 글자만으로 계산했습니다.",
    });
    const first = calc(0, 0);
    const last = calc(23, 59);
    if (!sameGanji(first.year, last.year) || !sameGanji(first.month, last.month)) {
      const other = sameGanji(first.month, fp.month) && sameGanji(first.year, fp.year) ? last : first;
      uncertainty.push({
        code: "term_day_hour_unknown",
        text: `이 날은 절기가 바뀌는 날이라 태어난 시각에 따라 연주·월주가 달라집니다. 지금은 ${ganji(fp.year)}년 ${ganji(fp.month)}월로 표시했지만 ${ganji(other.year)}년 ${ganji(other.month)}월일 수도 있습니다.`,
      });
    }
    // 당시 시계가 지금과 달랐으면 하루의 맨 앞이나 맨 뒤에 태어난 사람은 일주가 이웃 날의 것이다.
    // 시계를 앞당긴 날의 0시대는 시계에 없던 시각이라 따지지 않는다.
    const edge = [
      jump(0, 0)?.kind === "gap" ? null : { calc: first, t: present(0, 0) },
      { calc: last, t: present(23, 59) },
    ].find((x) => x && !sameGanji(x.calc.day, fp.day));
    // 밤에 시계를 되돌려 하루의 끝이 두 번 지나간 날(1954-03-20): 나중 쪽은 지금 시계로 다음 날이다
    const again = jump(23, 59)?.kind === "twice" ? jump(23, 59) : null;
    const later = again && calcAt(plusMinutes(present(23, 59), again.min));
    if (edge) {
      const { shiftMin } = edge.t; // 서머타임 +60, 옛 표준시 -30, 둘 다면 +30
      const hours = shiftMin > 0 ? `00:00~00:${pad2(shiftMin - 1)}` : `23:${pad2(60 + shiftMin)}~23:59`;
      uncertainty.push({
        code: "day_pillar_hour_unknown",
        text: `${oldClockReason(edge.t)} 그래서 당시 시계로 ${hours}에 태어났다면 일주는 ${ganji(fp.day)} 대신 ${ganji(edge.calc.day)}입니다.`,
      });
    } else if (later && !sameGanji(later.day, fp.day)) {
      uncertainty.push({
        code: "day_pillar_hour_unknown",
        text: `이 날 밤에는 시계를 ${span(again.min)} 되돌려서 23:${pad2(60 - again.min)}~23:59가 두 번 있었습니다. 그중 나중 쪽에 태어났다면 일주는 ${ganji(fp.day)} 대신 ${ganji(later.day)}입니다.`,
      });
    }
    uncertainty.push({
      code: "luck_start_approx",
      text: "대운이 시작되는 나이는 태어난 시각에 따라 1살가량 달라질 수 있습니다.",
    });
  } else {
    const t = present(hour, minute);
    if (t.shiftMin !== 0) {
      const moved = t.day !== solar.day ? (t.shiftMin > 0 ? "전날 " : "다음 날 ") : "";
      uncertainty.push({
        code: "old_clock_adjusted",
        text: `${oldClockReason(t)} 입력한 시각(${pad2(hour)}:${pad2(minute)})을 당시 시계 시각으로 보고, 지금의 한국 표준시로 ${moved}${pad2(t.hour)}:${pad2(t.minute)}에 태어난 것으로 계산했습니다.${
          t.summer ? " 출생 기록이 서머타임을 빼고 적은 시각이라면 1시간을 더해 입력해 주세요." : ""
        }`,
      });
    }
    const quirk = jump(hour, minute);
    if (quirk?.kind === "gap") {
      uncertainty.push({
        code: "clock_time_missing",
        text: `이 날은 시계를 ${span(quirk.min)} 앞당긴 날이라, 입력한 시각(${pad2(hour)}:${pad2(minute)})은 당시 시계에 없던 시각입니다. 출생 시각을 다시 확인해 주세요.`,
      });
    } else if (quirk?.kind === "twice") {
      const later = calcAt(plusMinutes(t, quirk.min));
      const changed = [["연주", "year"], ["월주", "month"], ["일주", "day"], ["시주", "hour"]]
        .filter(([, k]) => !sameGanji(later[k], fp[k]))
        .map(([label, k]) => `${label} ${ganji(later[k])}`);
      uncertainty.push({
        code: "clock_time_twice",
        text: `이 날은 시계를 ${span(quirk.min)} 되돌려서, 입력한 시각(${pad2(hour)}:${pad2(minute)})이 두 번 있었습니다. 먼저 지나간 쪽으로 계산했습니다. ${
          changed.length ? `나중 쪽에 태어났다면 이렇게 달라집니다: ${changed.join(", ")}.` : "나중 쪽에 태어났어도 여덟 글자는 같습니다."
        }`,
      });
    }
    const near = nearestJeol(t.year, t.month, t.day, t.hour, t.minute);
    if (near && Math.abs(near.diffMin) <= TERM_NEAR_MINUTES) {
      // 절입 시각은 손님이 입력한 것과 같은 시계(당시 시계)로 보여 준다
      const termAt = t.shiftMin !== 0 ? `당시 시계로 ${formatKst(near.at + t.shiftMin * 60000)}` : `${formatKst(near.at)} KST`;
      uncertainty.push({
        code: "near_term_boundary",
        text: `${near.name} 절입 시각(${termAt})에서 ${Math.round(Math.abs(near.diffMin))}분 ${near.diffMin < 0 ? "전" : "후"}에 태어났습니다. 출생 시각 기록이 몇 분만 달라도 월주(입춘이면 연주까지)가 바뀔 수 있습니다.`,
      });
    }
    if (t.hour === 23) {
      uncertainty.push({
        code: "late_rat_hour",
        text: `${t.shiftMin !== 0 ? "지금의 표준시로 " : ""}23시대 출생입니다. 이 사이트는 자정에 날짜가 바뀌는 기준(야자시)을 쓰지만, 23시부터 다음 날로 보는 유파에서는 일주와 시주가 달라집니다.`,
      });
    }
  }

  const tg = fp.tenGods;
  const pillars = {
    year: pillarOf(fp.year, tg?.year),
    month: pillarOf(fp.month, tg?.month),
    day: pillarOf(fp.day, tg?.day),
    hour: hourKnown ? pillarOf(fp.hour, tg?.hour) : null,
  };

  const lp = fp.luckPillars;
  const luck = lp
    ? {
        forward: lp.forward,
        startAge: lp.startAge,
        pillars: lp.pillars.map((x) => {
          const p = pillarOf(x.pillar);
          return { age: x.age, stem: p.stem, branch: p.branch, element: p.stemElement };
        }),
      }
    : null;

  const dayIdx = STEMS.indexOf(pillars.day.stem);
  const monthBranchIdx = BRANCHES.indexOf(pillars.month.branch);

  return {
    ok: true,
    chart: {
      engineVersion: ENGINE_VERSION,
      policyId: POLICY_ID,
      solar: { year: solar.year, month: solar.month, day: solar.day },
      lunar: {
        year: lunar.year,
        month: lunar.month,
        day: lunar.day,
        isLeapMonth: !!lunar.isLeapMonth,
      },
      time: hourKnown ? { hour, minute } : null,
      gender,
      pillars,
      derived: {
        dayStem: pillars.day.stem,
        dayStemHanja: STEMS_HANJA[dayIdx],
        dayElement: STEM_ELEMENT[dayIdx],
        dayElementHanja: ELEMENT_HANJA[STEM_ELEMENT[dayIdx]],
        season: BRANCH_SEASON[monthBranchIdx],
        elements: countElements(pillars),
        voidBranches: [...(fp.voidBranches ?? [])],
        luck,
      },
      uncertainty,
    },
  };
}

// 세운(해의 간지). 입춘 이후 기준의 그 해 간지.
export function yearGanji(year) {
  const s = (((year - 4) % 10) + 10) % 10;
  const b = (((year - 4) % 12) + 12) % 12;
  return { year, stem: STEMS[s], branch: BRANCHES[b], element: STEM_ELEMENT[s] };
}

// 만 나이. today 는 {year, month, day}.
export function fullAge(solar, today) {
  let age = today.year - solar.year;
  if (today.month < solar.month || (today.month === solar.month && today.day < solar.day)) age--;
  return Math.max(0, age);
}

export const CHART_CONSTANTS = { STEMS, BRANCHES, STEM_ELEMENT, BRANCH_ELEMENT };
