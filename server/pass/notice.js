// 폰이 전달한 은행 입금 알림 글(아이폰 단축어의 "메시지" 자동화가 보낸 국민은행 문자, "알림" 자동화가 보낸 은행 앱 알림)에서
// 입금자 이름과 금액을 읽는다. 알림 글은 은행이 언제든 바꿀 수 있고, 입금자 이름 자리는 보내는 사람이
// 마음대로 적는 칸이다. 그래서 글의 생김새를 믿지 않고 아래가 모두 분명할 때만 "입금"으로 읽는다.
//   - 들어온 돈을 알리는 글이다(나간 돈·결제·송금 요청이 아니다)
//   - 기다리는 주문의 입금자 이름(이름+숫자 두 자리)이 글에 따로 떨어져 꼭 하나 들어 있다
//   - 잔액을 뺀 금액 표시(숫자+원)가 글에 꼭 하나다(이름 칸에 "5000원"을 적어 넣어 금액을 속이지 못하게).
//     금액은 앞뒤 글자를 가리지 않고 모두 센다. 가려서 세면 이름 칸의 글자로 진짜 금액을 안 보이게 만들 수 있다.
//   - 잔액은 한 줄이 통째로 "잔액 …원"일 때만 잔액으로 보고, 많아야 하나이며 그 금액보다 작지 않아야 한다
//     (이름 칸에 "잔액"을 적어 진짜 금액을 잔액처럼 숨기지 못하게). 줄은 \n 으로만 나눈다. 이름 칸에 넣을 수 있는
//     다른 줄바꿈 글자(\r, U+2028 등)와 보이지 않는 글자는 읽기 전에 빈칸으로 바꾼다.
//   - 읽을 수 없는 숫자(터무니없이 큰 금액 등)가 하나도 없다
// 국민은행 문자는 금액에 "원"이 없어 위의 방법으로 읽으면 이름 칸에 적은 "8900원"이 유일한 금액으로 보인다.
// 그래서 [KB] 가 들어 있는 글은 자리가 정해진 모양(readKbSms)으로만 읽고, 그 모양이 아니면 발급하지 않는다.
// 그 밖의 글은 발급하지 않는다. 우리 주문의 이름이 보이는 글과 이름 없이 상품 값만큼 들어온 글은
// 운영자가 보게 남기고(손님 입금일 수 있다), 나머지 알림은 남기지 않고 버린다.
// 주의: 이 서버는 받은 글이 정말 은행이 보낸 것인지 알 수 없다. 폰의 자동화가 은행 번호로 온 문자(또는 은행 앱 알림)만 보내게 해 두어야 한다.
// 주의: 토스 앱 알림은 보낸 사람 이름을 ****로 가려 보낸다(2026-12 확인). 상품 값이면 no_label 로 남을 뿐 자동 발급은 되지 않는다.
import { PASS_PLANS } from "../../src/data/passPlans.js";

/** 알림 글은 이 길이까지만 본다 */
export const NOTICE_MAX_CHARS = 500;
const KEEP_CHARS = 200;

const IN_WORDS = /입금|보냈|받았|들어왔/;
const OTHER_WORDS = /요청|출금|결제|환불|취소|실패|예정|님에게/;
const OUT_WORDS = /출금|결제/;
const TO_SOMEONE = /님에게/;
const BALANCE = /^ *잔액 *:? *([\d,]+) *원? *$/gm;
const AMOUNT = /(\d[\d,]*)\s*원/g;
/** 이보다 큰 금액은 읽지 못한 숫자로 본다 */
const AMOUNT_LIMIT = 100_000_000;
// 특가와 제값을 모두 본다(서버가 켜져 있는 동안 특가가 끝나도 빠지는 값이 없게)
const PRICES = new Set(Object.values(PASS_PLANS).flatMap((p) => [p.price, p.regularPrice]));
const isWord = (ch) => !!ch && /[\p{L}\p{N}]/u.test(ch);
const isNumberPart = (ch) => !!ch && /[\p{N},.]/u.test(ch);

const KB = /\[kb/;
const WON = String.raw`(\d{1,3}(?:,\d{3})+|\d+)\s*원?`;
// [Web발신] [KB]12/13 22:00 123456**789 홍길동37 입금 8,900 (잔액 1,045,000)
// 보내는 사람이 마음대로 적는 것은 이름 자리뿐이고 금액은 은행이 그 뒤에 적는다. 글의 끝까지 맞춰 보므로
// 이름 자리에 "홍길동37 입금 8900"을 적어도 그 전체가 이름으로 읽힌다. 줄바꿈은 폰이 빈칸으로 바꿔 보내도 된다.
const KB_SMS = new RegExp(
  String.raw`^\s*(?:\[web발신\]\s*)?\[kb\]\s*\d{1,2}/\d{1,2}\s+\d{1,2}:\d{2}\s+[\d*-]+\s+(.+?)\s+([^\s\d]*입금)\s+${WON}(?:\s+잔액\s*:?\s*${WON})?\s*$`,
  "s"
);

const toWon = (digits) => Number(digits.replace(/,/g, ""));
const readable = (n) => Number.isSafeInteger(n) && n > 0 && n <= AMOUNT_LIMIT;

/** 국민은행 입금 문자에서 이름 자리와 금액 자리를 읽는다. 정한 모양이 아니면 null. */
function readKbSms(text) {
  const m = text.replace(/\s+/g, " ").match(KB_SMS); // 빈칸을 줄여 두어야 빈칸이 길게 이어진 글에서 느려지지 않는다
  if (!m || OTHER_WORDS.test(m[2]) || /정정/.test(m[2])) return null;
  const amount = toWon(m[3]);
  const balance = m[4] === undefined ? null : toWon(m[4]);
  if (!readable(amount) || (balance !== null && !(balance >= amount))) return null;
  return { name: m[1], amount };
}

/** 운영자가 볼 기록에 남길 글: 잔액과 긴 번호(계좌 등)는 가린다 */
const forRecord = (text) =>
  text
    .replace(/잔액\s*:?\s*[\d,]+\s*원?/g, "잔액 ***")
    .replace(/\d[\d-]{8,}\d/g, "[번호]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, KEEP_CHARS);

/** 이름이 글 안에 따로 떨어져 있는지(앞이 글자·숫자가 아니고, 뒤에 숫자나 쉼표·점이 붙어 있지 않다) */
function standsAlone(text, label) {
  for (let i = text.indexOf(label); i !== -1; i = text.indexOf(label, i + 1)) {
    if (!isWord(text[i - 1]) && !isNumberPart(text[i + label.length])) return true;
  }
  return false;
}

/**
 * @param {string} input 알림 글(제목·부제·내용을 이어 붙인 것)
 * @param {string[]} labels 기다리는 주문의 입금자 이름들(홍길동37)
 * @param {Set<number>} [prices] 이름 없이 들어온 입금으로 알아볼 금액(기본: 상품 값)
 * @returns {{kind: "deposit", name: string, amount: number}
 *   | {kind: "unclear"|"no_label", text: string, amount?: number}
 *   | {kind: "ignore"}}
 *   deposit 은 이름과 금액을 읽었다는 뜻일 뿐이다(주문과 맞는지는 저장소가 본다).
 *   unclear 는 우리 주문의 이름이 보이지만 믿고 읽을 수 없는 글, no_label 은 이름 없이 상품 값만큼 들어온 글이다.
 */
export function readDepositNotice(input, labels, prices = PRICES) {
  if (typeof input !== "string") return { kind: "ignore" };
  const text = input
    .slice(0, NOTICE_MAX_CHARS)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\r\n/g, "\n")
    // \n 말고는 줄을 나누는 글자도, 보이지 않는 글자도 남기지 않는다(정규식의 ^ 는 \r, U+2028, U+2029 뒤에서도 줄 시작으로 본다)
    .replace(/[^\S\n]|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (ch) => (ch === "\n" ? ch : " "));
  const known = [...new Set(labels)];
  const alone = known.filter((l) => standsAlone(text, l));
  const kb = KB.test(text);
  // 잘린 글은 은행이 뒤에 적은 진짜 금액이 빠졌을 수 있어 입금으로 읽지 않는다
  const cut = input.length > NOTICE_MAX_CHARS;
  const sms = kb && !cut ? readKbSms(text) : null;
  if (sms && known.includes(sms.name)) return { kind: "deposit", name: sms.name, amount: sms.amount };

  const incoming = IN_WORDS.test(text) && !OTHER_WORDS.test(text);
  const toNumber = (m) => toWon(m[1]);
  const balances = [...text.matchAll(BALANCE)].map(toNumber);
  const amounts = [...text.replace(BALANCE, " ").matchAll(AMOUNT)].map(toNumber);
  // 읽지 못한 숫자를 빼고 세지 않는다(빼고 세면 진짜 금액을 긴 숫자로 만들어 숨길 수 있다)
  const clear = amounts.length === 1 && amounts.every(readable) && balances.length <= 1 && balances.every((b) => b >= amounts[0]);

  if (!kb && !cut && incoming && alone.length === 1 && clear) return { kind: "deposit", name: alone[0], amount: amounts[0] };
  // 우리 주문의 이름이 보이면 어떤 글이든 흔적을 남긴다(은행이 알림 글을 바꿔 읽지 못한 입금일 수 있다)
  if (alone.length || known.some((l) => text.includes(l))) return { kind: "unclear", text: forRecord(text) };
  if (kb) {
    // 자리를 못 읽은 국민은행 글(문자 모양이 바뀐 때)은 '출금'만 적힌 글이 아니면 상품 값과 같은 숫자가 있는지 본다
    const seen = sms ? [sms.amount] : /출금/.test(text) && !/입금/.test(text) ? [] : [...text.matchAll(/\d[\d,]*/g)].map((m) => toWon(m[0]));
    const paid = seen.find((n) => prices.has(n));
    return paid ? { kind: "no_label", text: forRecord(text), amount: paid } : { kind: "ignore" };
  }
  // 이름 없이 상품 값이 보이는 글: 나간 돈이 분명한 글만 버린다. 이름 칸에 "결제"나 금액을 적어 보낸 손님의 입금이
  // 흔적 없이 사라지지 않게, 여기서는 금액이 하나인지도 들어온 돈이라는 말이 있는지도 따지지 않는다.
  const price = amounts.find((n) => prices.has(n));
  const outgoing = TO_SOMEONE.test(text) || (!IN_WORDS.test(text) && OUT_WORDS.test(text));
  if (price && !outgoing) return { kind: "no_label", text: forRecord(text), amount: price };
  return { kind: "ignore" };
}
