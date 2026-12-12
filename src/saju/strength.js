// 일간의 힘을 읽는 계산값 — 브라우저·서버·테스트가 같은 코드를 쓴다. 신강·신약을 판정하지 않고 사실만 낸다.
//
// 근거(모두 reference/text 의 원문):
// - 월령의 왕상휴수사: 삼명통회 권2 論五行旺相休囚死. 寅卯辰 봄은 목, 巳午 여름은 화, 未(六月)는 토,
//   申酉戌 가을은 금, 亥子丑 겨울은 수가 왕(旺)하고, 왕이 낳는 것이 상(相), 왕을 낳은 것이 휴(休),
//   왕을 누르는 것이 수(囚), 왕이 누르는 것이 사(死)다. 원전에 따라 未月만 토가 왕하다.
// - 십이운성: 연해자평 卷一 論天干生旺死絕(戊는 丙과, 己는 丁과 같은 자리).
// - 지장간: 연해자평 卷一 又地支藏遁歌.
// - 뿌리의 무게: 자평진전 論十干有得時不旺失時不弱. "長生祿刃 根之重者也 墓庫餘氣 根之輕者也",
//   "陰長生不作此論 然乙逢午丁逢酉之類 亦爲有根", "得三比肩 不如得一長生祿刃".
//   그래서 무거운 뿌리는 양간의 장생·건록·제왕(양인), 음간의 건록, 그리고 본기가 일간과 같은 오행인 지지다.
//   가벼운 뿌리는 지장간 가운데 본기가 아닌 자리에 같은 오행이 숨은 지지(묘고·여기)와 음간의 장생이다.
import { CHART_CONSTANTS } from "./chart.js";

const { STEMS, BRANCHES, STEM_ELEMENT } = CHART_CONSTANTS;
const PILLAR_NAMES = { year: "연주", month: "월주", day: "일주", hour: "시주" };
const SEAT = { year: "연지", month: "월지", day: "일지", hour: "시지" };
const STEM_SEAT = { year: "연간", month: "월간", hour: "시간" };

const GENERATES = { 목: "화", 화: "토", 토: "금", 금: "수", 수: "목" };
const CONTROLS = { 목: "토", 토: "수", 수: "화", 화: "금", 금: "목" };
const generatedBy = (e) => Object.keys(GENERATES).find((k) => GENERATES[k] === e);

// 지장간: [본기, 중기, 여기] 순서(연해자평 藏遁歌의 글자를 본기부터 놓았다)
export const HIDDEN_STEMS = {
  자: ["계"],
  축: ["기", "계", "신"],
  인: ["갑", "병", "무"],
  묘: ["을"],
  진: ["무", "을", "계"],
  사: ["병", "경", "무"],
  오: ["정", "기"],
  미: ["기", "정", "을"],
  신: ["경", "임", "무"],
  유: ["신"],
  술: ["무", "신", "정"],
  해: ["임", "갑"],
};

// 십이운성. 장생 자리(지지 번호)에서 양간은 순행, 음간은 역행한다.
export const TWELVE_STAGES = ["장생", "목욕", "관대", "건록", "제왕", "쇠", "병", "사", "묘", "절", "태", "양"];
const BIRTH_SEAT = { 갑: 11, 을: 6, 병: 2, 정: 9, 무: 2, 기: 9, 경: 5, 신: 0, 임: 8, 계: 3 };

/** 일간(천간)이 그 지지에서 십이운성의 어느 자리인지 */
export function stageOf(stem, branch) {
  const yang = STEMS.indexOf(stem) % 2 === 0;
  const b = BRANCHES.indexOf(branch);
  const step = yang ? b - BIRTH_SEAT[stem] : BIRTH_SEAT[stem] - b;
  return TWELVE_STAGES[((step % 12) + 12) % 12];
}

// 월지 → 그 달에 왕한 오행 (삼명통회 論五行旺相休囚死)
const MONTH_RULER = { 인: "목", 묘: "목", 진: "목", 사: "화", 오: "화", 미: "토", 신: "금", 유: "금", 술: "금", 해: "수", 자: "수", 축: "수" };

/** 태어난 달에 그 오행이 왕·상·휴·수·사 가운데 무엇인지 */
export function seasonalState(element, monthBranch) {
  const ruler = MONTH_RULER[monthBranch];
  if (element === ruler) return "왕";
  if (element === GENERATES[ruler]) return "상";
  if (element === generatedBy(ruler)) return "휴";
  if (element === generatedBy(generatedBy(ruler)) || CONTROLS[element] === ruler) return "수";
  return "사";
}

/**
 * 일간이 그 지지에 뿌리를 두는지.
 * @returns {{weight:"무거움"|"가벼움", why:string}|null}
 */
export function rootIn(dayStem, branch) {
  const element = STEM_ELEMENT[STEMS.indexOf(dayStem)];
  const yang = STEMS.indexOf(dayStem) % 2 === 0;
  const stage = stageOf(dayStem, branch);
  const hidden = HIDDEN_STEMS[branch];
  const elementOf = (s) => STEM_ELEMENT[STEMS.indexOf(s)];
  if (stage === "건록" || (yang && (stage === "장생" || stage === "제왕")))
    return { weight: "무거움", why: stage === "제왕" ? "양인" : stage };
  if (elementOf(hidden[0]) === element) return { weight: "무거움", why: "본기가 같은 오행" };
  if (hidden.slice(1).some((s) => elementOf(s) === element)) return { weight: "가벼움", why: stage === "묘" ? "묘고" : "여기" };
  if (!yang && stage === "장생") return { weight: "가벼움", why: "음간의 장생" };
  return null;
}

/**
 * 일간의 힘을 읽는 사실들.
 * @param {object} pillars 네 기둥(한글 간지, 시주는 null 일 수 있다)
 */
export function dayMasterFacts(pillars) {
  const dayStem = pillars.day.stem;
  const element = STEM_ELEMENT[STEMS.indexOf(dayStem)];
  const monthBranch = pillars.month.branch;
  const state = seasonalState(element, monthBranch);

  const roots = [];
  for (const key of ["year", "month", "day", "hour"]) {
    const p = pillars[key];
    if (!p) continue;
    const r = rootIn(dayStem, p.branch);
    if (r) roots.push({ seat: SEAT[key], branch: p.branch, ...r });
  }

  // 일간 밖의 천간 가운데 같은 오행(비겁)과 일간을 낳는 오행(인성)
  const helpers = { 비겁: [], 인성: [] };
  for (const key of ["year", "month", "hour"]) {
    const p = pillars[key];
    if (!p) continue;
    const e = STEM_ELEMENT[STEMS.indexOf(p.stem)];
    if (e === element) helpers.비겁.push(STEM_SEAT[key]);
    else if (GENERATES[e] === element) helpers.인성.push(STEM_SEAT[key]);
  }

  // 태어난 달 지지에 숨은 글자 가운데 천간에 드러난 것(투간). 일간 자신은 세지 않는다.
  const roles = ["본기", "중기", "여기"];
  const revealed = HIDDEN_STEMS[monthBranch]
    .map((stem, i) => ({
      stem,
      role: roles[i],
      at: ["year", "month", "hour"].filter((k) => pillars[k]?.stem === stem).map((k) => STEM_SEAT[k]),
    }))
    .filter((x) => x.at.length);

  return {
    element,
    monthBranch,
    monthRuler: MONTH_RULER[monthBranch],
    state,
    // 득령: 월령에서 왕하거나 상한 것
    inSeason: state === "왕" || state === "상",
    roots,
    helpers,
    revealed,
  };
}

const ELEMENT_WORD = { 목: "나무", 화: "불", 토: "흙", 금: "쇠", 수: "물" };

/** 모델에 보내는 말로 옮긴다 */
export function describeDayMaster(f) {
  return {
    월령: `태어난 달(${f.monthBranch}월)에 왕한 기운: ${f.monthRuler}(${ELEMENT_WORD[f.monthRuler]}) — 일간 오행 ${f.element}의 자리: ${f.state}(${{ 왕: "旺", 상: "相", 휴: "休", 수: "囚", 사: "死" }[f.state]}), ${f.inSeason ? "득령" : "실령"}`,
    뿌리: f.roots.length
      ? f.roots.map((r) => `${r.seat} ${r.branch}: ${r.weight === "무거움" ? "무거운" : "가벼운"} 뿌리(${r.why})`)
      : "지지에 뿌리 없음",
    천간의도움: `비겁 ${f.helpers.비겁.length ? f.helpers.비겁.join("·") : "없음"}, 인성 ${f.helpers.인성.length ? f.helpers.인성.join("·") : "없음"}`,
  };
}
