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

// 신년운세 리포트 코드는 상담 이용권과 따로 둔다(서로 바꿔 쓸 수 없는 코드다)
const REPORT_KEY = "saju_report_pass_v1";
/** 이용권 신청 칸이 이 기기에 리포트 코드를 넣었을 때 알리는 이벤트 */
export const REPORT_PASS_EVENT = "saju:report-pass";

export function loadReportCode() {
  try {
    return normalizePassCode(localStorage.getItem(REPORT_KEY) ?? "");
  } catch {
    return null;
  }
}

// 이 기기에서 써 온 리포트 코드들(지금 쓰는 것 포함). 리포트는 코드 하나에 사주 하나라,
// 여러 사람 것을 사면 코드가 여럿이 된다. 사주를 바꿔 열 때 그 사주로 만든 코드를 다시 찾는 데 쓴다.
const REPORT_LIST_KEY = "saju_report_passes_v1";
const REPORT_LIST_MAX = 12;

export function loadReportCodes() {
  try {
    const list = JSON.parse(localStorage.getItem(REPORT_LIST_KEY) ?? "[]");
    const codes = (Array.isArray(list) ? list : []).map((c) => normalizePassCode(String(c))).filter(Boolean);
    const now = loadReportCode();
    return [...new Set(now ? [now, ...codes] : codes)];
  } catch {
    return [];
  }
}

/** 지금 쓸 리포트 코드를 바꾼다. 앞에 쓰던 코드는 목록에 남는다. null 이면 지금 코드를 이 기기에서 지운다(목록에서도). */
export function saveReportCode(code) {
  try {
    const now = loadReportCode();
    const rest = loadReportCodes().filter((c) => c !== (code ?? now));
    const list = code ? [code, ...rest] : rest;
    localStorage.setItem(REPORT_LIST_KEY, JSON.stringify(list.slice(0, REPORT_LIST_MAX)));
    if (code) localStorage.setItem(REPORT_KEY, code);
    else localStorage.removeItem(REPORT_KEY);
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
  wrong_kind: "신년운세 리포트 코드입니다. 리포트 화면에서 넣어 주세요.",
};
