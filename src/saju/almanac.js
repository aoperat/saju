// 이사 상담에 쓰는 계산값 — 브라우저·서버·테스트가 같은 코드를 쓴다. 해석은 하지 않고 값만 낸다.
//
// - 손 없는 날·삼살방·대장군방은 명리 원전이 아니라 민간 택일 관습의 규칙이다.
//   손: 음력 날짜 끝자리 1·2 동, 3·4 남, 5·6 서, 7·8 북, 9·0 없음(손 없는 날).
//   삼살: 그해 지지가 속한 삼합의 맞은편. 申子辰년 남, 寅午戌년 북, 巳酉丑년 동, 亥卯未년 서.
//   대장군: 寅卯辰년 북, 巳午未년 동, 申酉戌년 남, 亥子丑년 서.
//   해는 입춘(立春) 날짜로 가른다.
// - 역마(驛馬)는 명리의 신살이다(연해자평·삼명통회 論驛馬): 申子辰 → 寅, 寅午戌 → 申, 巳酉丑 → 亥, 亥卯未 → 巳.
import { solarToLunar, getSolarTermsOfYear } from "manseryeok";
import { yearGanji } from "./chart.js";

const BRANCHES = ["자", "축", "인", "묘", "진", "사", "오", "미", "신", "유", "술", "해"];
const BRANCHES_HANJA = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
// 삼합 무리: 0 申子辰, 1 寅午戌, 2 巳酉丑, 3 亥卯未
const GROUP = { 신: 0, 자: 0, 진: 0, 인: 1, 오: 1, 술: 1, 사: 2, 유: 2, 축: 2, 해: 3, 묘: 3, 미: 3 };
const SAMSAL = ["남", "북", "동", "서"];
const YIMA = ["인", "신", "해", "사"];
const DAEJANGGUN = { 인: "북", 묘: "북", 진: "북", 사: "동", 오: "동", 미: "동", 신: "남", 유: "남", 술: "남", 해: "서", 자: "서", 축: "서" };
const SON = ["없음", "동", "동", "남", "남", "서", "서", "북", "북", "없음"]; // 음력 날짜 끝자리 0~9
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

const pad = (n) => String(n).padStart(2, "0");
const iso = ({ year, month, day }) => `${year}-${pad(month)}-${pad(day)}`;
const fromUtc = (t) => {
  const d = new Date(t);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};
const utcOf = ({ year, month, day }) => Date.UTC(year, month - 1, day);
const addDays = (ymd, n) => fromUtc(utcOf(ymd) + n * 86400000);
/** 한국 시간으로 오늘 */
const kstToday = (now) => fromUtc(now.getTime() + 9 * 3600 * 1000);

/** 그해 입춘 날짜(한국 시간, YYYY-MM-DD) */
export function ipchunDate(year) {
  const t = getSolarTermsOfYear(year).find((x) => x.name === "입춘");
  return iso(kstToday(new Date(t.date)));
}

/**
 * 그 날짜(YYYY-MM-DD)가 속한 해. 해는 입춘에 바뀌므로 입춘 전이면 앞해다.
 * 날짜로만 가른다(입춘 당일은 절입 시각 전이어도 새해로 센다). 상담 글과 택일 달력에만 쓰고, 기둥 계산에는 쓰지 않는다.
 */
export function sajuYearOf(isoDate) {
  const y = Number(isoDate.slice(0, 4));
  return isoDate < ipchunDate(y) ? y - 1 : y;
}

/** 그해가 이어지는 기간: 입춘부터 다음 입춘 전날까지 */
export function sajuYearSpan(year) {
  return {
    from: ipchunDate(year),
    until: iso(addDays(fromUtc(Date.parse(`${ipchunDate(year + 1)}T00:00:00Z`)), -1)),
  };
}

/** 음력 날짜의 손 방향("동"·"남"·"서"·"북" 또는 "없음") */
export const sonDirection = (lunarDay) => SON[lunarDay % 10];

/** 그해(입춘 기준) 지지로 정하는 삼살·대장군 방향 */
export function yearDirections(branch) {
  return { samsal: SAMSAL[GROUP[branch]], daejanggun: DAEJANGGUN[branch] };
}

/** 지지(연지·일지)에 대한 역마 글자 */
export const yimaOf = (branch) => YIMA[GROUP[branch]];
export const branchHanja = (b) => BRANCHES_HANJA[BRANCHES.indexOf(b)];

/**
 * 오늘부터 days 일 동안의 이사 택일 참고값.
 * @returns {{from:string, until:string, sonless:{date:string, weekday:string, lunar:string}[], years:object[]}}
 */
export function moveCalendar(now = new Date(), { days = 60, limit = 14 } = {}) {
  const start = kstToday(now);
  const end = addDays(start, days - 1);
  const sonless = [];
  for (let i = 0; i < days && sonless.length < limit; i++) {
    const d = addDays(start, i);
    const l = solarToLunar(d.year, d.month, d.day);
    if (sonDirection(l.day) !== "없음") continue;
    sonless.push({
      date: iso(d),
      weekday: WEEKDAYS[new Date(utcOf(d)).getUTCDay()],
      lunar: `${l.isLeapMonth ? "윤" : ""}${l.month}월 ${l.day}일`,
    });
  }

  const years = [];
  for (let y = sajuYearOf(iso(start)); ipchunDate(y) <= iso(end); y++) {
    const g = yearGanji(y);
    years.push({ year: y, ganji: `${g.stem}${g.branch}`, ...sajuYearSpan(y), ...yearDirections(g.branch) });
  }
  return { from: iso(start), until: iso(end), sonless, years };
}

/**
 * 역마가 이 명식의 어디에 있고, 지금 대운·올해·내년에 들어오는지.
 * @param {object} pillars 네 기둥(한글 간지, 시주는 null 일 수 있다)
 * @param {{stem:string, branch:string}|null} luckNow 지금 대운
 * @param {number} year 올해. 입춘으로 가른 해(입춘 전이면 앞해)를 넘긴다
 */
export function yimaFacts(pillars, luckNow, year) {
  const NAMES = { year: "연주", month: "월주", day: "일주", hour: "시주" };
  const bases = [
    ["연지", pillars.year.branch],
    ["일지", pillars.day.branch],
  ];
  return bases.map(([label, from]) => {
    const yima = yimaOf(from);
    const inChart = Object.entries(pillars)
      .filter(([, p]) => p && p.branch === yima)
      .map(([k]) => NAMES[k]);
    const comes = [];
    if (luckNow?.branch === yima) comes.push("지금 대운");
    [year, year + 1].forEach((y, i) => {
      const g = yearGanji(y);
      if (g.branch === yima) comes.push(`${i === 0 ? "올해" : "내년"}(${g.stem}${g.branch}년)`);
    });
    return { from: `${label} ${from}`, yima, inChart, comes };
  });
}
