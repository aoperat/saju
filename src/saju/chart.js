// 만세력 계산 엔진 — 브라우저·서버·테스트가 같은 코드를 쓴다.
// 같은 입력에는 항상 같은 결과를 낸다(현재 시각·난수·LLM 을 쓰지 않는다).
import {
  calculateFourPillars,
  solarToLunar,
  lunarToSolar,
  getSolarTermsOfYear,
} from "manseryeok";

export const ENGINE_VERSION = "manseryeok@2.0.0";

// 계산 기준. 기준이 바뀌면 ID 도 바꾼다.
export const POLICY_ID = "kst-midnight-v1";
export const POLICY = {
  id: POLICY_ID,
  summary: "한국 표준시(KST) 입력값 그대로 · 자정에 날짜 바뀜 · 절입 시각 기준",
  rules: [
    "입력한 시각을 한국 표준시(KST) 그대로 씁니다. 진태양시(지역 경도) 보정은 하지 않습니다.",
    "일주는 자정(00:00)에 바뀝니다. 23시대는 그날의 자시(야자시)로 봅니다.",
    "연주는 입춘 절입 시각, 월주는 각 절(節)의 절입 시각을 경계로 바뀝니다.",
    "오행 분포는 천간·지지 여덟 글자의 본기만 셉니다(지장간 제외).",
  ],
};

export const SUPPORTED_YEARS = { min: 1990, max: 2026 };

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

// 태어난 시각(KST)에서 가장 가까운 절(節)까지 몇 분인지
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

function formatKst(ms) {
  const d = new Date(ms + 9 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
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
  const calc = (h, m) =>
    calculateFourPillars({
      year: solar.year,
      month: solar.month,
      day: solar.day,
      hour: h,
      minute: m,
      dayBoundary: "midnight", // 진태양시 보정(trueSolarTime)은 넘기지 않는다
      gender,
    });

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
    uncertainty.push({
      code: "luck_start_approx",
      text: "대운이 시작되는 나이는 태어난 시각에 따라 1살가량 달라질 수 있습니다.",
    });
  } else {
    const near = nearestJeol(solar.year, solar.month, solar.day, hour, minute);
    if (near && Math.abs(near.diffMin) <= TERM_NEAR_MINUTES) {
      uncertainty.push({
        code: "near_term_boundary",
        text: `${near.name} 절입 시각(${formatKst(near.at)} KST)에서 ${Math.round(Math.abs(near.diffMin))}분 ${near.diffMin < 0 ? "전" : "후"}에 태어났습니다. 출생 시각 기록이 몇 분만 달라도 월주(입춘이면 연주까지)가 바뀔 수 있습니다.`,
      });
    }
    if (hour === 23) {
      uncertainty.push({
        code: "late_rat_hour",
        text: "23시대 출생입니다. 이 사이트는 자정에 날짜가 바뀌는 기준(야자시)을 쓰지만, 23시부터 다음 날로 보는 유파에서는 일주와 시주가 달라집니다.",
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
