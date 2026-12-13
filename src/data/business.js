// 판매자 정보와 이용권 구매 안내에 쓰는 값. 사업자등록이 나오면 여기를 채운다.
// 비어 있는 동안에는 화면에 "준비 중"으로 나오고, 이용권 구매 안내(계좌)는 열리지 않는다.
export const BUSINESS = {
  serviceName: "四柱命理",
  company: "", // 상호
  owner: "", // 대표자
  regNo: "", // 사업자등록번호
  mailOrderNo: "", // 통신판매업 신고번호(신고 뒤에)
  address: "", // 사업장 주소
  phone: "", // 연락처
  email: "aoperat@gmail.com", // 문의 메일
  privacyOfficer: "", // 개인정보 보호책임자(비우면 대표자)
  // 계좌이체로 살 때 입금할 곳. 계좌번호는 공개 저장소에 올리지 않으려고 .env.local 의
  // VITE_BANK_ACCOUNT 에서 읽는다(빌드할 때 화면에 들어간다). 비어 있으면 구매 안내가 닫힌다.
  bank: { name: "토스뱅크", account: String(import.meta.env?.VITE_BANK_ACCOUNT ?? "").trim(), holder: "이종환" },
  // 손님이 문의하고 환불을 요청할 곳(카카오톡 채널, 메일 등). url 은 눌러서 열 주소.
  // 서버가 화면 신청을 받지 않을 때는 입금 사실을 알리고 코드를 받는 곳으로도 쓴다.
  orderContact: { label: "메일 aoperat@gmail.com", url: "mailto:aoperat@gmail.com" },
  // 약관·방침 시행일
  effectiveDate: "2026-12-13",
};

// 개발 서버에서 구매 화면을 미리 볼 때만 쓴다(VITE_SALES_PREVIEW=1). 운영 빌드에서는 값이 있어도 무시한다.
const SALES_PREVIEW = import.meta.env?.DEV === true && import.meta.env?.VITE_SALES_PREVIEW === "1";

/** 계좌와 연락할 곳이 채워져야 구매 안내를 연다 */
export const SALES_OPEN = SALES_PREVIEW || !!(BUSINESS.bank.account && BUSINESS.bank.name && BUSINESS.orderContact.label);

export const INFO_PAGES = [
  { path: "/pass", label: "이용권 안내" },
  { path: "/refund", label: "환불 규정" },
  { path: "/terms", label: "이용약관" },
  { path: "/privacy", label: "개인정보처리방침" },
];
