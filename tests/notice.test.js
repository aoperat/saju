import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readDepositNotice, NOTICE_MAX_CHARS } from "../server/pass/notice.js";
import { createPassStore } from "../server/pass/store.js";
import { createOrderStore } from "../server/pass/orders.js";
import { createOrderApi, orderLimits } from "../server/pass/orderApi.js";
import { createRateLimiter } from "../server/rateLimit.js";
import { PASS_PLANS } from "../src/data/passPlans.js";

const PRICE = PASS_PLANS.basic.price;
const WON = PRICE.toLocaleString("ko-KR");
const labels = ["홍길동37", "길동37", "가나12"];
const read = (text, l = labels) => readDepositNotice(text, l);

describe("입금 알림 글 읽기", () => {
  it("이름과 금액이 분명한 입금 알림을 읽는다(글의 순서는 가리지 않는다)", () => {
    for (const text of [
      `홍길동37님이 ${WON}원을 보냈어요`,
      `입금 ${WON}원\n홍길동37 → 내 토스뱅크 통장`,
      `토스뱅크\n${WON}원 입금\n홍길동37\n잔액 105,000원`,
      `[입금] 홍길동37 ${WON} 원\n잔액: 1,234,567원`,
    ])
      expect(read(text)).toEqual({ kind: "deposit", name: "홍길동37", amount: PRICE });
  });

  it("전각 글자와 대문자로 와도 같은 이름으로 읽는다", () => {
    expect(read(`ＡＢ１２님이 ${WON}원을 보냈어요`, ["ab12"])).toEqual({ kind: "deposit", name: "ab12", amount: PRICE });
  });

  it("다른 이름에 묻힌 이름은 고르지 않는다(홍길동37 속의 길동37)", () => {
    expect(read(`홍길동37님이 ${WON}원을 보냈어요`).name).toBe("홍길동37");
    expect(read(`길동37님이 ${WON}원을 보냈어요`).name).toBe("길동37");
  });

  it("이름 칸에 금액을 적어 넣은 글은 읽지 않고 남긴다", () => {
    for (const text of [`가나12 5000원님이 1원을 보냈어요`, `입금 1원\n${WON}원 가나12`, `5000원 가나12 1원 입금`])
      expect(read(text).kind).toBe("unclear");
  });

  it("이름 칸에 '잔액'을 적어 진짜 금액을 숨긴 글은 읽지 않는다", () => {
    expect(read(`5000원 가나12잔액 1원 입금`).kind).toBe("unclear");
    expect(read(`5000원 가나12 잔액 1원 입금\n잔액 9,000원`).kind).toBe("unclear");
  });

  it("이름 칸의 '잔액'과 숫자를 진짜 금액에 붙여 잔액처럼 보이게 한 글은 읽지 않는다", () => {
    for (const text of [`토스뱅크\n가나12 5000원잔액5001원 입금`, `입금 가나12 5,000원잔액5001원`, `가나12 5000원 잔액 5001원을 받았어요`, `가나12 5000원 (잔액 9,000원) 입금`])
      expect(read(text).kind).toBe("unclear");
  });

  it("이름 칸에 \\n 아닌 줄바꿈 글자를 넣어 '잔액' 줄을 꾸민 글은 읽지 않는다", () => {
    for (const br of ["\u2028", "\u2029", "\r", "\u0085", "\v", "\f"])
      for (const text of [`가나12 5000원${br}잔액5001원 입금`, `토스뱅크\n가나12 5000원${br}잔액5001원 입금`, `가나12 5000원${br}잔액5001원`])
        expect(read(text).kind, JSON.stringify(text)).toBe("unclear");
  });

  it("\\r\\n 으로 줄을 나눈 알림도 읽는다", () => {
    expect(read(`토스뱅크\r\n가나12님이 ${WON}원을 보냈어요\r\n잔액 1,045,000원`)).toEqual({ kind: "deposit", name: "가나12", amount: PRICE });
  });

  it("한 줄이 통째로 잔액일 때만 잔액으로 본다", () => {
    expect(read(`가나12님이 ${WON}원을 보냈어요\n잔액 9,000원 입금`).kind).toBe("unclear");
    expect(read(`가나12님이 ${WON}원을 보냈어요\n  잔액: 12,000원`)).toEqual({ kind: "deposit", name: "가나12", amount: PRICE });
    // 잔액이 들어온 돈보다 작을 수는 없다
    expect(read(`가나12님이 ${WON}원을 보냈어요\n잔액 1원`).kind).toBe("unclear");
    expect(read(`가나12님이 ${WON}원을 보냈어요\n잔액 9,000원\n잔액 9,000원`).kind).toBe("unclear");
  });

  it("읽을 수 없이 큰 숫자가 섞인 글은 읽지 않는다", () => {
    expect(read(`가나12 5000원 9999999999999991원 입금`).kind).toBe("unclear");
    expect(read(`가나12x5000원9999999999994,999원 입금`).kind).toBe("unclear");
    expect(read(`가나12님이 100,000,001원을 보냈어요`).kind).toBe("unclear");
  });

  it("이름 뒤에 숫자나 쉼표가 붙어 있으면 읽지 않고 남긴다", () => {
    expect(read(`가나125,000원 입금`).kind).toBe("unclear");
    expect(read(`가나12,000원 입금 ${WON}원`).kind).toBe("unclear");
    expect(read(`가나123님이 ${WON}원을 보냈어요`).kind).toBe("unclear");
  });

  it("이름이 둘 보이면 읽지 않고 남긴다", () => {
    expect(read(`홍길동37 가나12 ${WON}원 입금`).kind).toBe("unclear");
  });

  it("들어온 돈이 아닌 알림은 이름이 보여도 발급하지 않고 남긴다", () => {
    for (const text of [`홍길동37님이 ${WON}원을 요청했어요`, `홍길동37님에게 ${WON}원을 보냈어요`, `홍길동37 ${WON}원 출금`, `홍길동37 ${WON}원`])
      expect(read(text).kind).toBe("unclear");
  });

  it("이름 칸에 '결제'나 금액을 적어 보낸 이름 없는 입금도 버리지 않고 남긴다", () => {
    for (const text of [`토스뱅크\n홍길동결제님이 ${WON}원을 보냈어요\n잔액 1,045,000원`, `토스뱅크\n홍길동5000원님이 ${WON}원을 보냈어요`, `${WON}원\n홍길동 → 내 토스뱅크 통장`, `토스뱅크\n입금취소 ${WON}원`])
      expect(read(text)).toMatchObject({ kind: "no_label", amount: PRICE });
  });

  it("이름 없이 상품 값만큼 들어온 입금은 남기고, 그 밖의 알림은 버린다", () => {
    expect(read(`김철수님이 ${WON}원을 보냈어요`)).toMatchObject({ kind: "no_label", amount: PRICE });
    expect(read(`${WON}원 출금`)).toEqual({ kind: "ignore" });
    expect(read(`김철수님이 30,000원을 보냈어요`)).toEqual({ kind: "ignore" });
    expect(read(`스타벅스 ${WON}원 결제`)).toEqual({ kind: "ignore" });
    expect(read(`김철수님에게 ${WON}원을 보냈어요`)).toEqual({ kind: "ignore" });
    expect(read(undefined)).toEqual({ kind: "ignore" });
  });

  it("남기는 글에서는 잔액과 긴 번호를 가리고 길이를 줄인다", () => {
    const out = read(`홍길동37 ${WON}원 출금 1000-1234-5678 잔액 987,654원 ${"가".repeat(400)}`);
    expect(out.kind).toBe("unclear");
    expect(out.text).not.toContain("987,654");
    expect(out.text).not.toContain("1000-1234-5678");
    expect(out.text.length).toBeLessThanOrEqual(200);
    expect(read(`홍길동37\u001b[2J\u202e ${WON}원 출금`).text).toBe(`홍길동37 [2j ${WON}원 출금`);
  });

  it("흔한 토스 알림 모양을 그대로 읽는다", () => {
    expect(read(`토스뱅크\n홍길동37님이 ${WON}원을 보냈어요\n잔액 1,045,000원`)).toEqual({ kind: "deposit", name: "홍길동37", amount: PRICE });
    expect(read(`입금 ${WON}원\n홍길동37 → 내 토스뱅크 통장`)).toEqual({ kind: "deposit", name: "홍길동37", amount: PRICE });
    expect(read(`입금 ${WON}원\n홍길동37\n100-1234-5678-90 토스뱅크`)).toEqual({ kind: "deposit", name: "홍길동37", amount: PRICE });
    expect(read(`토스뱅크\n홍길동37님에게 ${WON}원을 보냈어요`).kind).toBe("unclear");
    expect(read(`토스뱅크\n입금취소 ${WON}원\n홍길동37`).kind).toBe("unclear");
    expect(read(`토스뱅크\n새 소식이 있어요`)).toEqual({ kind: "ignore" });
    expect(read(`토스뱅크 체크카드 결제 12,000원`)).toEqual({ kind: "ignore" });
  });
});

describe("국민은행 입금 문자 읽기", () => {
  // 실제로 받은 모양: [Web발신] [KB]12/13 22:00 123456**789 이종환77 입금 1
  const kb = (tail, br = "\n") => ["[Web발신]", "[KB]12/13 22:00", "123456**789", ...tail].join(br);

  it("이름·입금·금액 자리를 읽는다(금액에 '원'이 없고, 줄바꿈이든 빈칸이든 같다)", () => {
    for (const br of ["\n", "\r\n", " "]) {
      expect(read(kb(["홍길동37", "입금", WON], br))).toEqual({ kind: "deposit", name: "홍길동37", amount: PRICE });
      expect(read(kb(["홍길동37", "입금", "1"], br))).toEqual({ kind: "deposit", name: "홍길동37", amount: 1 });
      expect(read(kb(["홍길동37", "전자금융입금", WON, "잔액1,045,000"], br))).toEqual({ kind: "deposit", name: "홍길동37", amount: PRICE });
    }
    expect(read(kb(["홍길동37", "입금", `${WON}원`, "잔액 1,045,000원"]))).toEqual({ kind: "deposit", name: "홍길동37", amount: PRICE });
    expect(read(kb(["홍길동37", "입금", WON]).replace("[Web발신]\n", ""))).toEqual({ kind: "deposit", name: "홍길동37", amount: PRICE });
  });

  it("이름 칸에 금액을 적어 넣고 조금만 보낸 문자는 발급으로 읽지 않는다", () => {
    for (const name of [`가나12 ${PRICE}원`, `가나12 ${WON}`, `가나12 입금 ${PRICE}`, `가나12 입금 ${PRICE} 잔액9999`, `가나12\n입금\n${PRICE}\n잔액9999`, `${PRICE}원 가나12`, `가나12 ${PRICE}원 받았`, `가나12 ${PRICE}원 [KB]`])
      for (const tail of [["입금", "1"], ["입금", "1", "잔액20,000"]]) expect(read(kb([name, ...tail])).kind, name).toBe("unclear");
  });

  it("국민은행 글은 정한 모양이 아니면 다른 은행 글처럼 읽지 않는다", () => {
    expect(read(kb(["가나12", `${WON}원을 받았어요`])).kind).toBe("unclear");
    expect(read(kb(["가나12", "입금", WON, "1"])).kind).toBe("unclear");
    expect(read(kb(["가나12", "입금", "9999999999999991"])).kind).toBe("unclear");
    expect(read(kb(["가나12", "입금", WON, "잔액1"])).kind).toBe("unclear");
    expect(read(`가나12 ${WON}원 입금 [KB]`).kind).toBe("unclear");
  });

  it("길어서 잘린 글은 진짜 금액이 빠졌을 수 있어 발급으로 읽지 않는다", () => {
    const name = `가나12 입금 ${PRICE}` + " ".repeat(NOTICE_MAX_CHARS);
    expect(read(kb([name, "입금", "1"])).kind).toBe("unclear");
    expect(read(`가나12님이 ${WON}원을 보냈어요${" ".repeat(NOTICE_MAX_CHARS)}1원`).kind).toBe("unclear");
  });

  it("빈칸이 길게 이어진 글도 금방 읽는다", () => {
    const sp = (n) => " ".repeat(n);
    const t = performance.now();
    read(`[KB]12/13 22:00 1${sp(60)}입금 1${sp(30)}잔액${sp(30)}1${sp(60)}x`);
    expect(performance.now() - t).toBeLessThan(200);
  });

  it("나간 돈과 취소된 입금은 발급으로 읽지 않는다", () => {
    for (const kind of ["출금", "입금취소", "취소입금", "입금정정"]) expect(read(kb(["가나12", kind, WON])).kind, kind).toBe("unclear");
    expect(read(kb(["김철수", "출금", WON]))).toEqual({ kind: "ignore" });
  });

  it("이름이 다른 입금은 상품 값일 때만 남긴다", () => {
    expect(read(kb(["김철수", "입금", WON]))).toMatchObject({ kind: "no_label", amount: PRICE });
    expect(read(kb(["홍길동", "전자금융입금", WON, "잔액1,045,000"]))).toMatchObject({ kind: "no_label", amount: PRICE });
    expect(read(kb(["김철수", "입금", "30,000"]))).toEqual({ kind: "ignore" });
    // 모양이 바뀌어 자리를 못 읽어도 상품 값이 보이는 입금은 남긴다
    expect(read(kb(["입금", WON, "홍길동"]))).toMatchObject({ kind: "no_label", amount: PRICE });
    // 이름이 '출금'인 손님의 입금도 남긴다
    expect(read(kb(["홍출금", "입금", WON]))).toMatchObject({ kind: "no_label", amount: PRICE });
  });

  it("인증번호 같은 다른 문자는 버린다", () => {
    expect(read("[Web발신]\n[KB국민은행] 인증번호 [123456]를 입력해 주세요")).toEqual({ kind: "ignore" });
    expect(read("[Web발신]\n[KB] 인증번호 123456")).toEqual({ kind: "ignore" });
  });
});

describe("입금 알림으로 발급하기", () => {
  let dir;
  let passes;
  let orders;
  let api;
  const SECRET = "k".repeat(40);
  const post = (pathname, body, depositKey = SECRET) => api.handle({ method: "POST", pathname, body, key: "1.2.3.4", depositKey });
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "saju-notice-"));
    passes = createPassStore(dir);
    orders = createOrderStore(dir, { passes, lockWaitMs: 0 });
    const limiter = () => createRateLimiter({ perKey: 5, windowMs: 3600_000, daily: Infinity });
    api = createOrderApi({ orders, limiter: createRateLimiter(orderLimits({})), tries: limiter(), secret: SECRET });
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const unmatched = () => orders.unmatched();

  it("알림 글의 이름과 금액이 주문과 같으면 이용권을 발급한다", () => {
    const { order } = orders.create({ depositor: "홍길동" });
    const out = post("/api/pass/deposit/notice", { title: "토스뱅크", body: `${order.depositor}님이 ${WON}원을 보냈어요` });
    expect(out.status).toBe(200);
    expect(out.body).toEqual({ ok: true, matched: true });
    expect(out.event).toBe("notice matched");
    const mine = orders.look(order.id, order.key);
    expect(mine.status).toBe("paid");
    expect(passes.get(mine.code)).toBeTruthy();
  });

  it("국민은행 문자로 발급하고, 이름 칸에 금액을 적은 1원 입금으로는 발급하지 않는다", () => {
    const { order } = orders.create({ depositor: "홍길동" });
    const sms = (name, won) => ({ text: `[Web발신]\n[KB]12/13 22:00\n123456**789\n${name}\n입금\n${won}` });
    expect(post("/api/pass/deposit/notice", sms(`${order.depositor} ${PRICE}원`, "1")).body.reason).toBe("unread");
    expect(post("/api/pass/deposit/notice", sms(order.depositor, "1")).body.reason).toBe("none");
    expect(orders.look(order.id, order.key).status).toBe("waiting");
    expect(post("/api/pass/deposit/notice", sms(order.depositor, WON)).body).toEqual({ ok: true, matched: true });
    expect(orders.look(order.id, order.key).status).toBe("paid");
  });

  it("같은 알림이 두 번 와도 이용권은 한 장만 나가고, 두 번째는 운영자가 보게 남는다", () => {
    const { order } = orders.create({ depositor: "홍길동" });
    const body = { text: `${order.depositor}님이 ${WON}원을 보냈어요` };
    expect(post("/api/pass/deposit/notice", body).body.matched).toBe(true);
    expect(post("/api/pass/deposit/notice", body).body).toEqual({ ok: true, matched: false, reason: "unread" });
    expect(passes.list().length).toBe(1);
    expect(unmatched()).toHaveLength(1);
    expect(unmatched()[0]).toMatchObject({ reason: "notice_no_label", amount: PRICE });
    expect(unmatched()[0].text).toContain(order.depositor);
  });

  it("금액이 다르면 발급하지 않고 이름과 금액을 남긴다", () => {
    const { order } = orders.create({ depositor: "홍길동" });
    expect(post("/api/pass/deposit/notice", { text: `${order.depositor}님이 1원을 보냈어요` }).body).toEqual({ ok: true, matched: false, reason: "none" });
    expect(orders.look(order.id, order.key).status).toBe("waiting");
    expect(unmatched()[0]).toMatchObject({ name: order.depositor, amount: 1, reason: "none" });
  });

  it("이름 칸에 금액을 적어 넣은 1원 입금으로는 발급되지 않는다", () => {
    const { order } = orders.create({ depositor: "가나" });
    const out = post("/api/pass/deposit/notice", { text: `${order.depositor} ${PRICE}원님이 1원을 보냈어요` });
    expect(out.body).toEqual({ ok: true, matched: false, reason: "unread" });
    expect(orders.look(order.id, order.key).status).toBe("waiting");
    expect(unmatched()[0]).toMatchObject({ reason: "notice_unclear" });
    expect(passes.list().length).toBe(0);
  });

  it("숫자를 빼고 보낸 입금은 발급하지 않고 운영자가 보게 남긴다", () => {
    const { order } = orders.create({ depositor: "홍길동" });
    expect(post("/api/pass/deposit/notice", { text: `홍길동님이 ${WON}원을 보냈어요` }).body.reason).toBe("unread");
    expect(orders.look(order.id, order.key).status).toBe("waiting");
    expect(unmatched()[0]).toMatchObject({ reason: "notice_no_label", amount: PRICE });
  });

  it("우리 일과 상관없는 알림은 남기지 않는다", () => {
    orders.create({ depositor: "홍길동" });
    expect(post("/api/pass/deposit/notice", { text: "김철수님이 30,000원을 보냈어요" }).body).toEqual({ ok: true, matched: false, reason: "ignored" });
    expect(post("/api/pass/deposit/notice", { text: "스타벅스 6,100원 결제" }).body.reason).toBe("ignored");
    expect(unmatched()).toHaveLength(0);
  });

  it("기한이 지난 주문의 이름으로 들어온 입금은 발급하지 않고 이름과 함께 남긴다", () => {
    let t = Date.now();
    orders = createOrderStore(dir, { passes, now: () => t, lockWaitMs: 0 });
    const { order } = orders.create({ depositor: "홍길동" });
    t += 25 * 3600_000;
    expect(orders.notice(`${order.depositor}님이 ${WON}원을 보냈어요`)).toEqual({ matched: false, reason: "none" });
    expect(orders.unmatched()[0]).toMatchObject({ name: order.depositor, amount: PRICE });
  });

  it("같은 글을 두 칸에 넣어 보내도 한 번만 본다", () => {
    const { order } = orders.create({ depositor: "홍길동" });
    const text = `${order.depositor}님이 ${WON}원을 보냈어요`;
    expect(post("/api/pass/deposit/notice", { title: "토스뱅크", body: text, text: ` ${text} ` }).body.matched).toBe(true);
  });

  it("숫자만으로 된 이름이나 알림에 나오는 말로는 신청하지 못한다(알림의 다른 자리와 겹치지 않게)", () => {
    for (const depositor of ["56", "2026", "잔액", "입금a"]) expect(orders.create({ depositor })).toEqual({ error: "bad_name" });
    expect(api.handle({ method: "POST", pathname: "/api/pass/order", body: { depositor: "5678" }, key: "9.9.9.9" }).status).toBe(400);
  });

  it("읽지 못한 본문은 400 으로 답하고 기록에 남긴다", () => {
    const out = post("/api/pass/deposit/notice", null);
    expect(out.status).toBe(400);
    expect(out.event).toBe("notice bad_body");
  });

  it("키가 없거나 틀리면 받지 않고, 글이 없으면 400, 너무 긴 글은 앞부분만 본다", () => {
    const { order } = orders.create({ depositor: "홍길동" });
    const text = `${order.depositor}님이 ${WON}원을 보냈어요`;
    expect(post("/api/pass/deposit/notice", { text }, "wrong").status).toBe(401);
    expect(post("/api/pass/deposit/notice", { text }, null).status).toBe(401);
    expect(post("/api/pass/deposit/notice", {}).status).toBe(400);
    expect(post("/api/pass/deposit/notice", { text: 5000 }).status).toBe(400);
    expect(post("/api/pass/deposit/notice", { text: "가".repeat(NOTICE_MAX_CHARS) + text }).body.reason).toBe("ignored");
    expect(orders.look(order.id, order.key).status).toBe("waiting");
  });

  it("통지 키를 정하지 않은 서버에서는 없는 주소다", () => {
    const closed = createOrderApi({ orders, limiter: createRateLimiter(orderLimits({})), tries: createRateLimiter({ perKey: 5, windowMs: 1000, daily: Infinity }) });
    expect(closed.handle({ method: "POST", pathname: "/api/pass/deposit/notice", body: { text: "x" }, key: "k", depositKey: SECRET }).status).toBe(404);
  });
});
