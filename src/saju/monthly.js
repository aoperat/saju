// 한 해 열두 달의 간지와 그 달이 명식과 맺는 관계 — 브라우저·서버·테스트가 같은 코드를 쓴다.
// 해석은 하지 않고 값만 낸다.
//
// - 사주의 해는 입춘에, 달은 절(節)에 바뀐다. 첫 달은 입춘에 시작하는 寅月이고 마지막 달은 다음 해 소한에 시작하는 丑月이다.
// - 달의 지지는 절기로 정해지고, 천간은 그해 천간에서 정해진다(甲己년 丙寅, 乙庚년 戊寅, 丙辛년 庚寅, 丁壬년 壬寅, 戊癸년 甲寅).
// - 기간은 날짜로만 가른다(절입 당일은 절입 시각 전이어도 새 달로 센다). 운세 글에만 쓰고 기둥 계산에는 쓰지 않는다.
import { getSolarTermsOfYear, getTenGod, getBranchTenGod } from "manseryeok";
import { CHART_CONSTANTS, yearGanji } from "./chart.js";
import { branchRelations, completesSamhap, stemRelations } from "./compat.js";
import { rootIn, seasonalState } from "./strength.js";

const { STEMS, BRANCHES, STEM_ELEMENT, BRANCH_ELEMENT } = CHART_CONSTANTS;
const PILLAR_NAMES = { year: "연주", month: "월주", day: "일주", hour: "시주" };

const pad = (n) => String(n).padStart(2, "0");
const isoOf = (ms) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
// 절입 시각이 드는 한국 날짜
const kstDate = (t) => isoOf(new Date(t.date).getTime() + 9 * 3600 * 1000);
const dayBefore = (iso) => isoOf(Date.parse(`${iso}T00:00:00Z`) - 86400000);

/**
 * 그해(입춘 기준)의 열두 달.
 * @returns {{index:number, stem:string, branch:string, term:string, from:string, until:string}[]}
 *   index 는 1(寅月)~12(丑月), term 은 그 달을 여는 절기 이름, from~until 은 한국 날짜(YYYY-MM-DD)
 */
export function sajuMonths(year) {
  const jeol = (y) => getSolarTermsOfYear(y).filter((t) => t.index % 2 === 0);
  const [, ...thisYear] = jeol(year); // 소한은 앞해의 마지막 달을 연다
  const [sohan, ipchun] = jeol(year + 1);
  const starts = [...thisYear, sohan];
  const first = ((STEMS.indexOf(yearGanji(year).stem) % 5) * 2 + 2) % 10;
  return starts.map((t, i) => ({
    index: i + 1,
    stem: STEMS[(first + i) % 10],
    branch: BRANCHES[(2 + i) % 12],
    term: t.name,
    from: kstDate(t),
    until: dayBefore(kstDate(starts[i + 1] ?? ipchun)),
  }));
}

/** 들어오는 간지(해나 달)가 이 명식과 맺는 관계 */
export function ganjiFacts(pillars, stem, branch) {
  const dayStem = pillars.day.stem;
  const counts = { 목: 0, 화: 0, 토: 0, 금: 0, 수: 0 };
  const relations = [];
  for (const [key, p] of Object.entries(pillars)) {
    if (!p) continue;
    counts[STEM_ELEMENT[STEMS.indexOf(p.stem)]]++;
    counts[BRANCH_ELEMENT[BRANCHES.indexOf(p.branch)]]++;
    const s = stemRelations(stem, p.stem);
    const b = branchRelations(branch, p.branch);
    if (s.length || b.length) relations.push({ pillar: PILLAR_NAMES[key], stem: s, branch: b });
  }
  const elements = [STEM_ELEMENT[STEMS.indexOf(stem)], BRANCH_ELEMENT[BRANCHES.indexOf(branch)]];
  return {
    tenGod: { stem: getTenGod(dayStem, stem), branch: getBranchTenGod(dayStem, branch) },
    elements,
    // 명식 여덟 글자에 없는 기운이 들어오는지
    brings: [...new Set(elements)].filter((e) => counts[e] === 0),
    relations,
    // 들어오는 지지가 명식의 두 글자와 세 글자 삼합(국)을 이루면 그 국
    samhap: completesSamhap(branch, Object.values(pillars).filter(Boolean).map((p) => p.branch)),
  };
}

/**
 * 그 달의 계절이 일간과 그해의 기운에 주는 힘. 좋고 나쁨이 아니라 힘의 세기만 낸다.
 * 근거: 명리약언 月煞論 "每年各月干支 亦能扶抑柱運 且各有時令", 流年賦 "木若司年 至金月而蔭淺 水如秉歲 涉冬令而波洪".
 * 힘의 자리는 태어난 달을 볼 때와 같은 표(strength.js: 왕상휴수사, 뿌리의 경중)를 그 달 지지에 쓴다.
 * @param {string} dayStem 일간
 * @param {{stem:string, branch:string}} year 그 달이 놓인 해의 간지
 * @param {string} monthBranch 그 달의 지지
 * @returns {{day:{state:string, root:{weight:string, why:string}|null}, year:{stem:string, branch:string}}}
 *   state·stem·branch 는 왕·상·휴·수·사 가운데 하나
 */
export function monthForce(dayStem, year, monthBranch) {
  return {
    day: { state: seasonalState(STEM_ELEMENT[STEMS.indexOf(dayStem)], monthBranch), root: rootIn(dayStem, monthBranch) },
    year: {
      stem: seasonalState(STEM_ELEMENT[STEMS.indexOf(year.stem)], monthBranch),
      branch: seasonalState(BRANCH_ELEMENT[BRANCHES.indexOf(year.branch)], monthBranch),
    },
  };
}

/**
 * 한 해의 흐름을 읽는 데 쓰는 계산값: 그해 간지와 열두 달 각각이 명식과 맺는 관계, 그 달의 힘(force).
 * @param {object} pillars 네 기둥(한글 간지, 시주는 null 일 수 있다)
 * @param {number} year 입춘으로 가른 해
 */
export function yearFlow(pillars, year) {
  const g = yearGanji(year);
  const months = sajuMonths(year).map((m) => ({
    ...m,
    ...ganjiFacts(pillars, m.stem, m.branch),
    force: monthForce(pillars.day.stem, g, m.branch),
  }));
  return {
    year,
    stem: g.stem,
    branch: g.branch,
    from: months[0].from,
    until: months[11].until,
    ...ganjiFacts(pillars, g.stem, g.branch),
    months,
  };
}
