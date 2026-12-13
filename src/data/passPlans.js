// 이용권 상품. 화면(가격 안내)과 서버·발급 스크립트가 같은 값을 쓴다.
// 가격이나 횟수를 바꾸려면 여기만 고친다. 이미 발급한 이용권은 발급 때의 횟수·기간을 그대로 가진다.
export const PASS_PLANS = {
  basic: {
    key: "basic",
    name: "상담 이용권",
    price: 5000, // 원, 부가세 포함
    questions: 15, // 물어볼 수 있는 횟수
    days: 7, // 처음 쓴 날부터 쓸 수 있는 날 수
  },
};

export const DEFAULT_PASS_PLAN = "basic";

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
