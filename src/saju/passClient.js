// 이용권 코드는 이 기기(localStorage)에만 둔다. 질문을 보낼 때 요청 헤더로 함께 보낸다.
import { normalizePassCode } from "../data/passPlans.js";

const KEY = "saju_pass_v1";
/** 다른 화면(이용권 신청 칸)이 이 기기에 코드를 넣었을 때 알리는 이벤트 */
export const PASS_EVENT = "saju:pass";

export function loadPassCode() {
  try {
    return normalizePassCode(localStorage.getItem(KEY) ?? "");
  } catch {
    return null;
  }
}

export function savePassCode(code) {
  try {
    if (code) localStorage.setItem(KEY, code);
    else localStorage.removeItem(KEY);
  } catch {
    // 저장소를 쓸 수 없으면 이번 화면에서만 쓴다
  }
}

/** 코드가 있으면 요청에 실을 헤더 */
export const passHeaders = (code) => (code ? { "X-Saju-Pass": code } : {});

/** 서버가 알려 준 끝나는 때를 "12월 20일" 꼴로(한국 날짜) */
export function passDay(iso) {
  const t = Date.parse(iso ?? "");
  if (!Number.isFinite(t)) return "";
  const d = new Date(t + 9 * 3600 * 1000);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}

export const PASS_STATE_TEXT = {
  used_up: "이 이용권의 질문을 모두 썼습니다.",
  expired: "이 이용권은 이용 기간이 지났습니다.",
  revoked: "이 이용권은 사용이 중지되었습니다.",
  unknown: "확인할 수 없는 코드입니다. 받은 코드를 다시 확인해 주세요.",
  locked: "틀린 코드를 여러 번 넣어 잠시 확인할 수 없습니다. 한 시간쯤 뒤에 다시 해 주세요.",
};
