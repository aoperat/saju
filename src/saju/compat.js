// 두 사람 명식 비교(궁합) — 브라우저·서버·테스트가 같은 코드를 쓴다. 해석은 하지 않고 관계만 센다.
//
// 철학관의 궁합은 띠(연지) 하나가 아니라 두 명식 전체를 본다(신봉통고 男女合婚說).
// 여기서는 일간끼리, 배우자 자리(일지)끼리, 띠(연지)끼리의 관계와 오행이 서로 채워 주는지를 계산한다.
// 지지 관계의 근거는 연해자평 卷一 論十二支六合·三合·相冲·相穿·相刑이다.
// - 육해(六害): 論十二支相穿의 여섯 쌍(子未 丑午 寅巳 卯辰 申亥 酉戌).
// - 삼합: 원전은 세 글자가 모인 국(局)만 적는다. 두 글자만 있으면 가운데 글자(子午卯酉)가 낄 때만
//   반합으로 센다(원전에 없는 통설). 申辰처럼 가운데 글자가 없는 두 글자는 관계로 세지 않는다.
// - 원진(元嗔)은 원전의 표가 아니라 민간 궁합의 관계라 따로 표시한다. 子未·丑午는 육해와 겹친다.
import { getTenGod } from "manseryeok";

const ELEMENT_OF_STEM = { 갑: "목", 을: "목", 병: "화", 정: "화", 무: "토", 기: "토", 경: "금", 신: "금", 임: "수", 계: "수" };
const ELEMENT_OF_BRANCH = { 자: "수", 축: "토", 인: "목", 묘: "목", 진: "토", 사: "화", 오: "화", 미: "토", 신: "금", 유: "금", 술: "토", 해: "수" };
const ELEMENT_WORD = { 목: "나무", 화: "불", 토: "흙", 금: "쇠", 수: "물" };
const GENERATES = { 목: "화", 화: "토", 토: "금", 금: "수", 수: "목" };
const CONTROLS = { 목: "토", 토: "수", 수: "화", 화: "금", 금: "목" };

const STEM_HAP = [["갑", "기"], ["을", "경"], ["병", "신"], ["정", "임"], ["무", "계"]];
const STEM_CHUNG = [["갑", "경"], ["을", "신"], ["병", "임"], ["정", "계"]];
const YUKHAP = [["자", "축"], ["인", "해"], ["묘", "술"], ["진", "유"], ["사", "신"], ["오", "미"]];
const CHUNG = [["자", "오"], ["축", "미"], ["인", "신"], ["묘", "유"], ["진", "술"], ["사", "해"]];
const WONJIN = [["자", "미"], ["축", "오"], ["인", "유"], ["묘", "신"], ["진", "해"], ["사", "술"]];
const HYEONG = [["인", "사"], ["사", "신"], ["인", "신"], ["축", "술"], ["술", "미"], ["축", "미"], ["자", "묘"]];
const HAE = [["자", "미"], ["축", "오"], ["인", "사"], ["묘", "진"], ["신", "해"], ["유", "술"]];
const SELF_HYEONG = ["진", "오", "유", "해"];
// 삼합 무리: [첫 글자, 가운데 글자, 끝 글자, 국의 오행]
const SAMHAP = [["신", "자", "진", "수"], ["인", "오", "술", "화"], ["사", "유", "축", "금"], ["해", "묘", "미", "목"]];

const isPair = (a, b, list) => list.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/** 두 지지 사이의 관계 이름들 */
export function branchRelations(a, b) {
  const out = [];
  if (a === b) out.push(SELF_HYEONG.includes(a) ? "같은 글자(자형)" : "같은 글자");
  if (isPair(a, b, YUKHAP)) out.push("육합");
  if (a !== b && SAMHAP.some((g) => g.slice(0, 3).includes(a) && g.slice(0, 3).includes(b) && (a === g[1] || b === g[1])))
    out.push("반합");
  if (isPair(a, b, CHUNG)) out.push("충");
  if (isPair(a, b, HYEONG)) out.push("형");
  if (isPair(a, b, HAE)) out.push("육해");
  if (isPair(a, b, WONJIN)) out.push("원진");
  return out;
}

/**
 * 들어오는 지지가 명식의 다른 두 글자와 세 글자 삼합(국)을 이루는지.
 * @param {string} incoming 들어오는 지지(해·달·대운)
 * @param {string[]} branches 명식의 지지들
 * @returns {string[]} 이루는 국 이름(예: "수국(신자진)")
 */
export function completesSamhap(incoming, branches) {
  return SAMHAP.filter((g) => {
    const trio = g.slice(0, 3);
    if (!trio.includes(incoming)) return false;
    return trio.filter((x) => x !== incoming).every((x) => branches.includes(x));
  }).map((g) => `${g[3]}국(${g.slice(0, 3).join("")})`);
}

/** 두 천간 사이의 관계 이름들 */
export function stemRelations(a, b) {
  const out = [];
  if (a === b) out.push("같은 글자");
  if (isPair(a, b, STEM_HAP)) out.push("천간합");
  if (isPair(a, b, STEM_CHUNG)) out.push("천간충");
  return out;
}

/** a 오행에서 본 b 오행 */
export function elementRelation(a, b) {
  if (a === b) return "같은 기운";
  if (GENERATES[a] === b) return "내가 상대를 살림";
  if (GENERATES[b] === a) return "상대가 나를 살림";
  if (CONTROLS[a] === b) return "내가 상대를 누름";
  return "상대가 나를 누름";
}

function countElements(pillars) {
  const c = { 목: 0, 화: 0, 토: 0, 금: 0, 수: 0 };
  for (const p of Object.values(pillars)) {
    if (!p) continue;
    c[ELEMENT_OF_STEM[p.stem]]++;
    c[ELEMENT_OF_BRANCH[p.branch]]++;
  }
  return c;
}

/**
 * @param {object} me 손님의 네 기둥(한글 간지, 시주는 null 일 수 있다)
 * @param {object} partner 상대의 네 기둥
 */
export function compareCharts(me, partner) {
  const a = me.day.stem;
  const b = partner.day.stem;
  const mine = countElements(me);
  const theirs = countElements(partner);
  const lacking = (c) => Object.keys(c).filter((e) => c[e] === 0);
  const plenty = (c) => Object.keys(c).filter((e) => c[e] >= 2);
  return {
    dayStem: {
      me: a,
      partner: b,
      relations: stemRelations(a, b),
      element: elementRelation(ELEMENT_OF_STEM[a], ELEMENT_OF_STEM[b]),
      // 상대의 일간이 나에게 무엇인지, 내 일간이 상대에게 무엇인지(십신)
      partnerToMe: getTenGod(a, b),
      meToPartner: getTenGod(b, a),
    },
    dayBranch: { me: me.day.branch, partner: partner.day.branch, relations: branchRelations(me.day.branch, partner.day.branch) },
    yearBranch: { me: me.year.branch, partner: partner.year.branch, relations: branchRelations(me.year.branch, partner.year.branch) },
    elements: {
      me: mine,
      partner: theirs,
      // 내게 없는 기운을 상대가 두 개 이상 가졌는지(그 반대도)
      partnerFills: lacking(mine).filter((e) => plenty(theirs).includes(e)),
      meFills: lacking(theirs).filter((e) => plenty(mine).includes(e)),
      bothLack: lacking(mine).filter((e) => theirs[e] === 0),
    },
    hourKnown: { me: Boolean(me.hour), partner: Boolean(partner.hour) },
  };
}

const words = (es) => es.map((e) => ELEMENT_WORD[e]).join("·");

// 화면에 쓰는 쉬운 말. tone: "fit" 맞물리는 점, "care" 살필 점, "plain" 그 밖
const ELEMENT_PHRASE = {
  "같은 기운": ["같은 기운끼리 만난 사이", "plain"],
  "내가 상대를 살림": ["내가 상대를 살려 주는 사이", "fit"],
  "상대가 나를 살림": ["상대가 나를 살려 주는 사이", "fit"],
  "내가 상대를 누름": ["내가 상대를 누르는 사이", "care"],
  "상대가 나를 누름": ["상대가 나를 누르는 사이", "care"],
};
const RELATION_PHRASE = {
  천간합: ["서로 끌리는 짝(합)", "fit"],
  천간충: ["맞부딪히는 짝(충)", "care"],
  육합: ["잘 맞물리는 짝(합)", "fit"],
  반합: ["한편이 되는 짝(반합)", "fit"],
  충: ["맞부딪히는 짝(충)", "care"],
  형: ["서로 긁히는 짝(형)", "care"],
  육해: ["서로 깎아 먹는 짝(육해)", "care"],
  원진: ["어긋나기 쉬운 짝(원진 · 민간 속설)", "care"],
  "같은 글자": ["같은 글자", "plain"],
  "같은 글자(자형)": ["같은 글자(스스로 부딪히는 글자)", "care"],
};

/**
 * 화면의 "계산된 두 사람 관계": 간지 글자 대신 쉬운 말로 적은 줄들.
 * @returns {{label:string, text:string, tone:"fit"|"care"|"plain"|"none"}[]}
 */
export function compatItems(c) {
  const items = [];
  const [phrase, tone] = ELEMENT_PHRASE[c.dayStem.element];
  const mine = ELEMENT_WORD[ELEMENT_OF_STEM[c.dayStem.me]];
  const theirs = ELEMENT_WORD[ELEMENT_OF_STEM[c.dayStem.partner]];
  items.push({ label: "나 ↔ 상대", text: `${mine} · ${theirs} — ${phrase}`, tone });
  for (const r of c.dayStem.relations.filter((r) => r !== "같은 글자")) {
    items.push({ label: "나 ↔ 상대", text: RELATION_PHRASE[r][0], tone: RELATION_PHRASE[r][1] });
  }
  const seat = (label, relations) => {
    if (relations.length === 0) return items.push({ label, text: "부딪히거나 맞물리는 관계 없음", tone: "none" });
    for (const r of relations) items.push({ label, text: RELATION_PHRASE[r][0], tone: RELATION_PHRASE[r][1] });
  };
  seat("배우자 자리", c.dayBranch.relations);
  seat("띠", c.yearBranch.relations);
  if (c.elements.partnerFills.length)
    items.push({ label: "채워 주는 것", text: `내게 없는 ${words(c.elements.partnerFills)} 기운을 상대가 가졌음`, tone: "fit" });
  if (c.elements.meFills.length)
    items.push({ label: "채워 주는 것", text: `상대에게 없는 ${words(c.elements.meFills)} 기운을 내가 가졌음`, tone: "fit" });
  if (c.elements.bothLack.length)
    items.push({ label: "둘 다 없음", text: `${words(c.elements.bothLack)} 기운`, tone: "care" });
  return items;
}
