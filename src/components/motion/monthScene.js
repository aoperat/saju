import { ELEMENT_HEX } from "./shared.js";

/**
 * 달마다의 얼굴과, 입자 무대(Cosmos)가 그 달에 보이는 장면.
 * 별의 일부는 그 달의 간지와 열두 달 고리로 모이고, 나머지(바람 별)는 계절의 움직임으로 화면 전체를 흐른다.
 * 계절·절기는 달력의 사실이고 풀이가 아니다. 움직임은 꾸밈일 뿐 좋고 나쁨을 뜻하지 않는다.
 */

export const STEM_HANJA = { 갑: "甲", 을: "乙", 병: "丙", 정: "丁", 무: "戊", 기: "己", 경: "庚", 신: "辛", 임: "壬", 계: "癸" };
export const BRANCH_HANJA = { 자: "子", 축: "丑", 인: "寅", 묘: "卯", 진: "辰", 사: "巳", 오: "午", 미: "未", 신: "申", 유: "酉", 술: "戌", 해: "亥" };
export const STEM_EL = { 갑: "목", 을: "목", 병: "화", 정: "화", 무: "토", 기: "토", 경: "금", 신: "금", 임: "수", 계: "수" };
export const BRANCH_EL = { 자: "수", 축: "토", 인: "목", 묘: "목", 진: "토", 사: "화", 오: "화", 미: "토", 신: "금", 유: "금", 술: "토", 해: "수" };

// 지지가 정하는 계절과 그 달을 여는 절기, 카드에 흐르는 무늬(fx)와 그 조각 수(n). 寅月이 첫 달이다.
export const MONTH_FACE = {
  인: { season: "초봄", term: "立春", fx: "sprout", n: 9 },
  묘: { season: "봄 한가운데", term: "驚蟄", fx: "petal", n: 9 },
  진: { season: "늦봄", term: "淸明", fx: "mist", n: 4 },
  사: { season: "초여름", term: "立夏", fx: "heat", n: 10 },
  오: { season: "한여름", term: "芒種", fx: "sun", n: 9 },
  미: { season: "늦여름", term: "小暑", fx: "firefly", n: 9 },
  신: { season: "초가을", term: "立秋", fx: "glint", n: 5 },
  유: { season: "가을 한가운데", term: "白露", fx: "leaf", n: 8 },
  술: { season: "늦가을", term: "寒露", fx: "ember", n: 10 },
  해: { season: "초겨울", term: "立冬", fx: "rain", n: 12 },
  자: { season: "한겨울", term: "大雪", fx: "snow", n: 12 },
  축: { season: "늦겨울", term: "小寒", fx: "frost", n: 9 },
};
const MONTH_BRANCHES = Object.keys(MONTH_FACE);

/** "month:병오" → 무대의 장면 정의. 달 이름이 아니면 null */
export function monthSpec(name) {
  const [, stem, branch] = /^month:(.)(.)$/.exec(name ?? "") ?? [];
  if (!STEM_EL[stem] || !BRANCH_EL[branch]) return null;
  return {
    kind: "month",
    pair: [
      { ch: STEM_HANJA[stem], color: ELEMENT_HEX[STEM_EL[stem]] },
      { ch: BRANCH_HANJA[branch], color: ELEMENT_HEX[BRANCH_EL[branch]] },
    ],
    at: MONTH_BRANCHES.indexOf(branch),
    dial: MONTH_BRANCHES.map((b) => ({ ch: BRANCH_HANJA[b], color: ELEMENT_HEX[BRANCH_EL[b]] })),
    fx: MONTH_FACE[branch].fx,
  };
}

const TAU = Math.PI * 2;
const fract = (v) => v - Math.floor(v);
const hash = (n, k) => fract(Math.sin(n * 12.9898 + k * 78.233) * 43758.5453);
const wrap = (v, half) => fract((v + half) / (2 * half)) * 2 * half - half;
const smooth = (v) => {
  const c = Math.max(0, Math.min(1, v));
  return c * c * (3 - 2 * c);
};

// 움직임마다 별의 빛깔과, 함께 움직여 한 조각(꽃잎·빗줄기)을 이루는 별의 수
export const FLOW_LOOK = {
  sprout: { rgb: [0.35, 0.95, 0.6], group: 60 },
  petal: { rgb: [1.0, 0.68, 0.8], group: 12 },
  mist: { rgb: [0.72, 0.82, 0.76], group: 1 },
  heat: { rgb: [1.0, 0.52, 0.32], group: 24 },
  sun: { rgb: [1.0, 0.68, 0.32], group: 1 },
  firefly: { rgb: [1.0, 0.9, 0.5], group: 12 },
  glint: { rgb: [0.85, 0.9, 1.0], group: 1 },
  leaf: { rgb: [0.95, 0.55, 0.2], group: 20 },
  ember: { rgb: [1.0, 0.5, 0.2], group: 5 },
  rain: { rgb: [0.42, 0.62, 0.95], group: 9 },
  snow: { rgb: [0.85, 0.92, 1.0], group: 1 },
  frost: { rgb: [0.85, 0.93, 1.0], group: 190 },
};

const MARGIN = 0.4; // 화면 밖으로 이만큼 나간 뒤에 반대쪽에서 다시 들어온다

/**
 * i 번째 바람 별이 지금 있을 자리와 밝기.
 * @param {string} fx MONTH_FACE 의 무늬 이름
 * @param {number} i 바람 별의 번호(0부터)
 * @param {number} t 흐른 시간(초)
 * @param {number} age 이 달이 화면에 온 뒤 흐른 시간(초). 싹과 서리는 이때부터 자란다
 * @param {{W:number,H:number,cx:number,cy:number,R:number}} view 화면 절반 크기와 무대 중심·반지름(three 단위, y 는 위쪽이 +)
 * @param {number} lift 스크롤로 밀린 높이. 내리거나 오르는 것들이 스크롤을 따라 움직인다
 * @param {number[]|Float32Array} out [x, y, 밝기]
 */
export function flowAt(fx, i, t, age, view, lift, out) {
  const size = FLOW_LOOK[fx].group;
  const g = Math.floor(i / size); // 몇째 조각인지
  const m = i % size; // 조각 안에서 몇째 별인지
  const a = hash(g, 1);
  const b = hash(g, 2);
  const c = hash(g, 3);
  const W = view.W + MARGIN;
  const H = view.H + MARGIN;
  const x0 = (a * 2 - 1) * W;
  const y0 = (b * 2 - 1) * H;
  const ph = c * TAU;
  let x = x0;
  let y = y0;
  let k = 0.7;

  if (fx === "snow") {
    y = wrap(y0 + lift - t * (0.28 + c * 0.5), H);
    x = wrap(x0 + t * 0.06 + Math.sin(t * 0.7 + ph) * 0.22, W);
    k = 0.3 + c * 0.7;
  } else if (fx === "rain") {
    // 별 아홉이 한 줄로 이어져 빗줄기가 된다
    y = wrap(y0 + lift - t * (4.2 + c * 2.2) - m * 0.045, H);
    x = wrap(x0 + y * 0.2, W);
    k = (0.25 + c * 0.5) * (1 - m / (size + 2));
  } else if (fx === "petal" || fx === "leaf") {
    // 갸름한 타원을 채운 별 무리가 돌고 뒤집히며 내린다
    const leaf = fx === "leaf";
    const len = (leaf ? 0.13 : 0.075) * (0.7 + a * 0.6);
    const u = Math.sqrt((m + 0.5) / size);
    const pa = m * 2.39996;
    const flip = Math.cos(t * (leaf ? 1.1 : 1.6) + ph);
    const ex = Math.cos(pa) * u * len;
    const ey = Math.sin(pa) * u * len * 0.45 * flip;
    const rot = t * (leaf ? 0.7 : 0.5) * (b > 0.5 ? 1 : -1) + ph;
    const sway = leaf ? 0.55 : 0.35;
    y = wrap(y0 + lift - t * (leaf ? 0.4 + c * 0.35 : 0.3 + c * 0.3), H) + Math.sin(rot) * ex + Math.cos(rot) * ey;
    x = wrap(x0 - t * (leaf ? 0.12 : 0.22) + Math.sin(t * 0.9 + ph) * sway, W) + Math.cos(rot) * ex - Math.sin(rot) * ey;
    k = 0.3 + 0.35 * Math.abs(flip);
  } else if (fx === "ember") {
    // 불씨 하나에 별 다섯: 머리가 밝고 꼬리가 따라 오른다
    y = wrap(y0 + lift + t * (0.45 + c * 0.9) - m * 0.028, H);
    x = x0 + Math.sin(t * 1.3 + ph - m * 0.05) * 0.16 + Math.sin(y * 2 + ph) * 0.1;
    // 오를수록 식고, 깜빡인다
    k = (1.1 - smooth((y + H) / (2 * H)) * 0.8) * (0.75 + 0.25 * Math.sin(t * 7 * (0.6 + c) + ph)) * (1 - m * 0.17);
  } else if (fx === "heat") {
    // 별 스물넷이 한 가닥 아지랑이가 되어 일렁이며 오른다
    const yy = wrap(y0 + lift + t * (0.3 + c * 0.3), H);
    const up = (yy + H) / (2 * H);
    x = x0 + (m / size - 0.5) * (0.5 + b * 0.5) * (1 - up * 0.4);
    y = yy + Math.sin(x * 7 + t * 2.4 + ph) * 0.05 * (1 + up);
    k = 0.85 * (1 - up * 0.9) * Math.sin(((m + 0.5) / size) * Math.PI);
  } else if (fx === "sun") {
    // 간지를 둘러싼 고리에서 햇살이 뻗는다
    const ray = Math.floor(a * 28);
    const u = fract(b + t * (0.05 + c * 0.06));
    const ang = (ray / 28) * TAU + t * 0.03 + (hash(g, 4) - 0.5) * 0.035;
    const long = ray % 2 ? 1 : 0.6;
    const r = view.R * (1.14 + u * 1.9 * long);
    x = view.cx + Math.cos(ang) * r;
    y = view.cy + Math.sin(ang) * r;
    k = smooth(u * 8) * (1 - u * 0.8) * (0.75 + 0.25 * Math.sin(t * 1.2 + ray));
  } else if (fx === "firefly") {
    const r = 0.035 * Math.sqrt(m / size);
    x = x0 + Math.sin(t * (0.25 + c * 0.3) + ph) * 0.5 + Math.sin(t * 0.8 + ph * 3) * 0.12 + Math.cos(m * 2.4) * r;
    y = y0 + Math.cos(t * (0.2 + a * 0.3) + ph) * 0.35 + Math.sin(m * 2.4) * r;
    k = 0.04 + Math.pow(Math.max(0, Math.sin(t * (0.7 + b * 0.6) + ph)), 3);
  } else if (fx === "mist") {
    // 여러 겹의 안개 띠가 서로 다른 빠르기로 흐른다. 절반은 띠의 결을, 절반은 그 둘레의 번짐을 이룬다
    const band = g % 7;
    const yb = ((band + 0.5) / 7) * 2 * view.H - view.H;
    const spread = (b + hash(g, 5) + hash(g, 6) - 1.5) * (c < 0.5 ? 0.07 : 0.6);
    x = wrap(x0 + t * (0.12 + band * 0.03) * (band % 2 ? 1 : -1), W);
    y = yb + spread + Math.sin(x * 0.9 + band * 2 + t * 0.25) * 0.3 + Math.sin(x * 2.1 - t * 0.2 + band) * 0.07;
    k = (c < 0.5 ? 0.75 : 0.5) * (0.6 + 0.4 * Math.sin(x * 0.7 + band + t * 0.3));
  } else if (fx === "glint") {
    // 쇳가루가 떠 있고, 빛줄기가 비스듬히 훑고 지나간다
    x = x0 + Math.sin(t * 0.2 + ph) * 0.06;
    y = wrap(y0 + lift * 0.5, H);
    k = 0.2 + Math.pow(0.5 + 0.5 * Math.sin(x * 1.5 + y * 0.8 - t * 1.5), 9);
  } else if (fx === "sprout") {
    // 화면 아래에서 줄기가 휘며 자라고, 끝에서 떡잎 두 장이 벌어진다
    const stem = size * 0.45;
    const grow = smooth((age - c * 1.4) / 2.6);
    const tall = (0.45 + b * 1.35) * grow;
    const bend = (a - 0.5) * 0.5 + Math.sin(t * 0.8 + ph) * 0.1;
    const u = m < stem ? (m + 0.5) / stem : 1;
    x = x0 + bend * u * u * tall;
    y = -view.H - 0.05 + u * tall;
    k = 0.3 + u * 0.45;
    if (m >= stem) {
      const side = m % 2 ? 1 : -1;
      const q = ((m - stem) / (size - stem)) * TAU;
      const len = (0.2 + b * 0.16) * smooth((age - c * 1.4 - 1.2) / 2);
      const along = ((1 - Math.cos(q)) / 2) * len;
      const wide = Math.sin(q) * len * 0.24;
      const tilt = 0.62 + Math.sin(t * 0.9 + ph) * 0.1;
      x += side * (Math.cos(tilt) * along - Math.sin(tilt) * wide);
      y += Math.sin(tilt) * along + Math.cos(tilt) * wide;
      k = 0.8;
    }
  } else if (fx === "frost") {
    // 여섯 모의 서리꽃이 가운데서부터 자란다
    const arm = m % 6;
    const u = hash(m, 7);
    const branch = hash(m, 8);
    const grow = smooth((age - c * 1.2) / 2.4) * (0.25 + b * 0.4);
    const spot = fract(0.5 + g * 0.61803);
    let px = u;
    let py = 0;
    if (branch > 0.45) {
      // 곁가지: 팔의 세 마디에서 60도로 갈라진다
      const knot = 0.35 + Math.floor(hash(m, 9) * 3) * 0.22;
      const len = u * (1 - knot) * 0.6;
      px = knot + len * 0.5;
      py = len * 0.866 * (branch > 0.725 ? 1 : -1);
    }
    const ang = (arm * TAU) / 6 + ph + t * 0.05 * (c > 0.5 ? 1 : -1);
    x = (spot * 2 - 1) * view.W + (Math.cos(ang) * px - Math.sin(ang) * py) * grow;
    y = y0 * 0.95 + (Math.sin(ang) * px + Math.cos(ang) * py) * grow;
    k = 0.3 + 0.45 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.6 + m * 1.7), 3);
  }

  out[0] = x;
  out[1] = y;
  out[2] = Math.max(0, Math.min(1, k));
  return out;
}
