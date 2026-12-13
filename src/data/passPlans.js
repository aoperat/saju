// 이용권 상품. 화면(가격 안내)과 서버·발급 스크립트가 같은 값을 쓴다.
// 가격이나 횟수를 바꾸려면 여기만 고친다. 이미 발급한 이용권은 발급 때의 횟수·기간을 그대로 가진다.
// kind: consult 는 상담 질문에, report 는 신년운세 리포트에 쓰는 코드다. 서로 바꿔 쓸 수 없다.
// 오픈 특가: until 날(한국 날짜)이 끝날 때까지 price 로 팔고, 그 뒤에는 제값(regularPrice)으로 돌아간다.
// until 을 null 로 두면 끝나는 날 없이 특가가 이어진다. 광고하는 날이 정해지면 "2026-12-20" 처럼 적는다.
// 이미 신청한 주문은 신청 때의 금액을 그대로 가진다.
export const PASS_SALE = { price: 8900, until: null };
// 신년운세 리포트는 2027년 입춘(2월 4일)까지
export const REPORT_SALE = { price: 5900, until: "2027-02-04" };

/** 지금 특가 중이면 {price, regular, until}, 아니면 null */
export function passSale(regular, now = Date.now(), sale = PASS_SALE) {
  if (!sale || !(sale.price < regular)) return null;
  // until 날의 한국 시각 24:00 = 그날 UTC 15:00
  if (sale.until && !(now < Date.parse(`${sale.until}T15:00:00Z`))) return null;
  return { price: sale.price, regular, until: sale.until ?? null };
}

/** 상품이 지금 특가 중이면 {price, regular, until}, 아니면 null */
export const planSale = (plan, now = Date.now()) => passSale(plan.regularPrice, now, plan.sale);

/** 값 아래에 적는 특가 안내: "오픈 특가 · 2027년 2월 4일까지 · 이후 14,900원" */
export function saleText(sale) {
  if (!sale) return "";
  const [y, m, d] = (sale.until ?? "").split("-").map(Number);
  return ["오픈 특가", sale.until && `${y}년 ${m}월 ${d}일까지`, `이후 ${formatWon(sale.regular)}`].filter(Boolean).join(" · ");
}

export const PASS_PLANS = {
  basic: {
    key: "basic",
    kind: "consult",
    name: "상담 이용권",
    regularPrice: 18900, // 원, 부가세 포함(제값)
    sale: PASS_SALE,
    // 지금 파는 값. 특가 중이면 특가, 아니면 제값. 읽을 때마다 지금 시각으로 정한다.
    get price() {
      return planSale(this)?.price ?? this.regularPrice;
    },
    questions: 10, // 물어볼 수 있는 횟수
    days: 7, // 처음 쓴 날부터 쓸 수 있는 날 수
  },
  report: {
    key: "report",
    kind: "report",
    name: "신년운세 리포트",
    regularPrice: 14900,
    sale: REPORT_SALE,
    get price() {
      return planSale(this)?.price ?? this.regularPrice;
    },
    questions: 1, // 리포트 하나(한 사람의 명식 하나)
    days: 365, // 리포트를 만든 날부터 다시 열어 볼 수 있는 날 수(그 해가 끝나는 날이 더 늦으면 그날까지)
  },
};

export const DEFAULT_PASS_PLAN = "basic";
export const REPORT_PASS_PLAN = "report";

/** 상품의 종류(consult | report). 예전에 발급한 이용권처럼 모르는 상품이면 상담으로 본다. */
export const planKind = (plan) => (Object.hasOwn(PASS_PLANS, plan) ? PASS_PLANS[plan].kind : "consult");
/** 화면·기록에 보여 줄 상품 이름 */
export const planName = (plan) => (Object.hasOwn(PASS_PLANS, plan) ? PASS_PLANS[plan].name : String(plan ?? ""));

// 한 번도 쓰지 않은 이용권을 쓸 수 있는 기한(발급일부터)
export const PASS_UNUSED_VALID_DAYS = 365;

// 코드 모양: SAJU-XXXXX-XXXXX. 헷갈리는 글자(0·O, 1·I·L)는 쓰지 않는다.
export const PASS_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const PASS_CODE_PATTERN = /^SAJU-[A-HJKMNP-Z2-9]{5}-[A-HJKMNP-Z2-9]{5}$/;

/** 손님이 적은 코드를 정해진 모양으로 다듬는다(소문자·빈칸·빠진 줄표 허용). 모양이 틀리면 null. */
export function normalizePassCode(input) {
  if (typeof input !== "string" || input.length > 40) return null;
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  // 앞의 SAJU 는 빼고 적어도 된다. 길이로 가린다(뒤 열 글자가 SAJU 로 시작하는 코드도 있을 수 있다).
  const body = raw.length === 14 && raw.startsWith("SAJU") ? raw.slice(4) : raw;
  if (body.length !== 10) return null;
  const code = `SAJU-${body.slice(0, 5)}-${body.slice(5)}`;
  return PASS_CODE_PATTERN.test(code) ? code : null;
}

export const formatWon = (n) => `${n.toLocaleString("ko-KR")}원`;
