import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createPassStore } from "../server/pass/store.js";
import { createOrderStore, normalizeDepositor, normalizeDepositName, parseAmount, ORDER_ID_PATTERN, ORDER_WAIT_HOURS } from "../server/pass/orders.js";
import { createOrderApi, orderLimits, addressGroup, DEPOSIT_SECRET_MIN } from "../server/pass/orderApi.js";
import { createRateLimiter } from "../server/rateLimit.js";
import { PASS_PLANS, PASS_CODE_PATTERN } from "../src/data/passPlans.js";

const HOUR = 60 * 60 * 1000;
const PRICE = PASS_PLANS.basic.price;
const SECRET = "s".repeat(DEPOSIT_SECRET_MIN);
let dir;
let clock;
const now = () => clock;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "saju-order-"));
  clock = Date.parse("2026-12-13T03:00:00Z");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const make = (wrap = (p) => p) => {
  const passes = createPassStore(dir, { now });
  return { passes, orders: createOrderStore(dir, { passes: wrap(passes), now, lockWaitMs: 0 }) };
};
const files = (sub) => {
  try {
    return fs.readdirSync(path.join(dir, sub)).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
};

describe("이름과 금액 다듬기", () => {
  it("빈칸을 없애고 영문은 소문자로 맞춘다", () => {
    expect(normalizeDepositor(" 홍 길동 ")).toBe("홍길동");
    expect(normalizeDepositor("Kim M")).toBe("kimm");
    expect(normalizeDepositName("홍길동 37")).toBe("홍길동37");
    // 은행이 전각 글자로 보내도 같은 이름으로 본다
    expect(normalizeDepositName("홍길동３７")).toBe("홍길동37");
  });
  it.each([[""], ["홍"], ["12"], ["12345"], ["잔액"], ["내통장"], ["토스a"], ["가나다라마바"], ["홍길동!"], ["../x"], ["홍\u200b길동"], [null], [123], ["a".repeat(50)]])("받지 않는 이름 %j", (v) => {
    expect(normalizeDepositor(v)).toBeNull();
  });
  it("금액은 숫자와 흔한 글자 모양을 받는다", () => {
    expect(parseAmount(5000)).toBe(5000);
    expect(parseAmount("5000")).toBe(5000);
    expect(parseAmount("5,000원")).toBe(5000);
    expect(parseAmount(" 5,000 ")).toBe(5000);
    for (const v of [0, -5000, 5000.5, "오천원", "5000won", "", null, undefined, {}, "1e3"]) expect(parseAmount(v)).toBeNull();
  });
});

describe("주문 저장소", () => {
  it("신청하면 입금할 때 쓸 이름(적은 이름 + 숫자 두 자리)과 금액, 기한이 정해진다", () => {
    const { orders } = make();
    const { order } = orders.create({ depositor: "홍길동" });
    expect(order).toMatchObject({ status: "waiting", amount: PRICE, plan: "basic" });
    expect(order.depositor).toMatch(/^홍길동\d\d$/);
    expect(ORDER_ID_PATTERN.test(order.id)).toBe(true);
    expect(order.key).toMatch(/^[0-9a-f]{32}$/);
    expect(Date.parse(order.expiresAt)).toBe(clock + ORDER_WAIT_HOURS * HOUR);
    expect(order.code).toBeUndefined();
  });

  it("상태는 주문번호와 key 가 모두 맞아야 알려 준다", () => {
    const { orders } = make();
    const { order } = orders.create({ depositor: "홍길동" });
    expect(orders.look(order.id, order.key)).toMatchObject({ status: "waiting" });
    expect(orders.look(order.id, order.key).key).toBeUndefined();
    expect(orders.look(order.id, "0".repeat(32))).toBeNull();
    expect(orders.look(order.id, undefined)).toBeNull();
    expect(orders.look("../../x", order.key)).toBeNull();
    expect(orders.look("AAAAAA", order.key)).toBeNull();
  });

  it("입금 통지가 알려 준 이름·금액과 꼭 같으면 이용권을 발급해 주문에 붙인다", () => {
    const { orders, passes } = make();
    const { order } = orders.create({ depositor: "홍길동" });
    expect(orders.deposit({ name: ` ${order.depositor} `, amount: `${PRICE.toLocaleString("ko-KR")}원` })).toEqual({ matched: true, id: order.id });
    const seen = orders.look(order.id, order.key);
    expect(seen.status).toBe("paid");
    expect(PASS_CODE_PATTERN.test(seen.code)).toBe(true);
    expect(passes.look(seen.code)).toMatchObject({ state: "ok", left: PASS_PLANS.basic.questions });
    expect(passes.get(seen.code)).toMatchObject({ price: PRICE, note: `주문 ${order.id} ${order.depositor}` });
    // 같은 통지가 또 와도 하나만 발급한다(맞는 대기 주문이 더는 없다)
    expect(orders.deposit({ name: order.depositor, amount: PRICE })).toEqual({ matched: false, reason: "none" });
    expect(passes.list().length).toBe(1);
  });

  it("숫자를 빼고 보낸 입금은 자동으로 맞추지 않는다(남의 이름으로 먼저 신청해 가로채지 못하게)", () => {
    const { orders, passes } = make();
    const thief = orders.create({ depositor: "홍길동" }).order; // 남의 이름으로 미리 신청해 둔 주문
    expect(orders.deposit({ name: "홍길동", amount: PRICE })).toEqual({ matched: false, reason: "none" });
    expect(orders.look(thief.id, thief.key).status).toBe("waiting");
    expect(passes.list().length).toBe(0);
    expect(orders.unmatched()).toMatchObject([{ name: "홍길동", amount: PRICE, reason: "none" }]);
  });

  it("같은 이름으로 여럿이 신청해도 서로 다른 입금자 이름을 받는다", () => {
    const { orders } = make();
    const labels = Array.from({ length: 100 }, () => orders.create({ depositor: "홍길동" }).order.depositor);
    expect(new Set(labels).size).toBe(100);
    expect(orders.create({ depositor: "홍길동" })).toEqual({ error: "name_busy" });
    expect(orders.create({ depositor: "김철수" }).order).toBeTruthy();
    expect(orders.create({ depositor: "!" })).toEqual({ error: "bad_name" });
    expect(orders.create({ depositor: "이영희", plan: "constructor" })).toEqual({ error: "bad_plan" });
  });

  it("금액이 다르거나 읽지 못한 통지는 발급하지 않고, 운영자가 볼 수 있게 모두 적어 둔다", () => {
    const { orders, passes } = make();
    const { order } = orders.create({ depositor: "홍길동" });
    expect(orders.deposit({ name: order.depositor, amount: PRICE - 1000 })).toEqual({ matched: false, reason: "none" });
    expect(orders.deposit({ name: order.depositor, amount: "오천원" })).toEqual({ matched: false, reason: "bad_input" });
    expect(orders.deposit({ name: "홍길동(모바일뱅킹)", amount: PRICE })).toEqual({ matched: false, reason: "bad_input" });
    expect(orders.deposit({})).toEqual({ matched: false, reason: "bad_input" });
    expect(passes.list().length).toBe(0);
    const seen = orders.unmatched();
    expect(seen.length).toBe(4);
    expect(seen.map((m) => m.reason).sort()).toEqual(["bad_input", "bad_input", "bad_input", "none"]);
    expect(seen.some((m) => m.name === "홍길동(모바일뱅킹)" && m.amount === String(PRICE))).toBe(true);
  });

  it("거래 번호가 같은 통지는 한 번만 다룬다", () => {
    const { orders } = make();
    const a = orders.create({ depositor: "홍길동" }).order;
    expect(orders.deposit({ name: a.depositor, amount: PRICE, txId: "tx-1" }).matched).toBe(true);
    expect(orders.deposit({ name: a.depositor, amount: PRICE, txId: "tx-1" })).toEqual({ matched: false, reason: "duplicate" });
    expect(orders.unmatched()).toEqual([]);
  });

  it("기한이 지난 주문은 입금 통지로는 맞추지 않지만 운영자가 확인하면 발급한다", () => {
    const { orders } = make();
    const { order } = orders.create({ depositor: "홍길동" });
    clock += ORDER_WAIT_HOURS * HOUR;
    expect(orders.look(order.id, order.key).status).toBe("expired");
    expect(orders.deposit({ name: order.depositor, amount: PRICE }).matched).toBe(false);
    expect(orders.confirm(order.depositor).passCode).toMatch(PASS_CODE_PATTERN);
    expect(orders.look(order.id, order.key).status).toBe("paid");
  });

  it("운영자는 주문번호, 입금자 이름, 손님이 적은 이름으로 확인한다. 두 번 확인해도 한 번만 발급한다", () => {
    const { orders, passes } = make();
    const a = orders.create({ depositor: "홍길동" }).order;
    const first = orders.confirm("홍길동");
    expect(first).toMatchObject({ id: a.id, status: "paid", paidBy: "manual" });
    expect(orders.confirm(a.id.toLowerCase()).passCode).toBe(first.passCode);
    expect(passes.list().length).toBe(1);
    // 같은 이름의 대기 주문이 둘이면 이름만으로는 고르지 않는다
    const b = orders.create({ depositor: "김철수" }).order;
    orders.create({ depositor: "김철수" });
    expect(orders.confirm("김철수")).toBeNull();
    expect(orders.confirm(b.depositor)).toMatchObject({ id: b.id, status: "paid" });
    expect(orders.confirm("없는분")).toBeNull();
    expect(orders.confirm("ZZZZZZ")).toBeNull();
  });

  it("취소한 주문은 발급하지 않는다. 발급된 주문은 취소되지 않고 코드를 그대로 돌려준다", () => {
    const { orders, passes } = make();
    const a = orders.create({ depositor: "홍길동" }).order;
    expect(orders.cancel(a.id, "wrong")).toBeNull();
    expect(orders.cancel(a.id, a.key).status).toBe("canceled");
    expect(orders.deposit({ name: a.depositor, amount: PRICE }).matched).toBe(false);
    expect(orders.confirm(a.id)).toBeNull();
    const b = orders.create({ depositor: "홍길동" }).order;
    orders.confirm(b.id);
    expect(orders.cancel(b.id, b.key)).toMatchObject({ status: "paid", code: expect.stringMatching(PASS_CODE_PATTERN) });
    expect(orders.drop(b.id)).toBeNull();
    expect(passes.list().length).toBe(1);
  });

  it("끝난 주문은 done 폴더로 옮기고, 그래도 손님은 상태를 볼 수 있다", () => {
    const { orders } = make();
    const a = orders.create({ depositor: "홍길동" }).order;
    const b = orders.create({ depositor: "김철수" }).order;
    const c = orders.create({ depositor: "이영희" }).order;
    orders.confirm(a.id);
    orders.cancel(b.id, b.key);
    expect(files("orders")).toEqual([`${c.id}.json`]);
    expect(files("orders/done").sort()).toEqual([`${a.id}.json`, `${b.id}.json`].sort());
    expect(orders.look(a.id, a.key).status).toBe("paid");
    expect(orders.isWaiting(c.id)).toBe(true);
    expect(orders.isWaiting(a.id)).toBe(false);
    // 기한이 지나고 일주일이 더 지난 주문은 다음에 훑을 때 치운다. 그래도 운영자가 주문번호로 발급할 수 있다.
    clock += (ORDER_WAIT_HOURS + 7 * 24) * HOUR;
    orders.create({ depositor: "박민수" });
    expect(files("orders").includes(`${c.id}.json`)).toBe(false);
    expect(orders.look(c.id, c.key).status).toBe("expired");
    expect(orders.confirm(c.id).status).toBe("paid");
    expect(orders.list().length).toBe(4);
  });

  it("다른 쪽이 같은 주문을 다루는 중이면 손대지 않고, 그 입금은 '다루던 중'으로 적어 둔다", () => {
    clock = Date.now();
    const { orders, passes } = make();
    const a = orders.create({ depositor: "홍길동" }).order;
    const lock = path.join(dir, "orders", `${a.id}.lock`);
    fs.writeFileSync(lock, "");
    expect(orders.confirm(a.id)).toBeNull();
    expect(orders.deposit({ name: a.depositor, amount: PRICE, txId: "tx-busy" })).toEqual({ matched: false, reason: "busy" });
    expect(orders.cancel(a.id, a.key)).toEqual({ busy: true }); // 발급과 엇갈릴 수 있어 취소도 하지 않는다
    expect(orders.drop(a.id)).toBeNull();
    expect(passes.list().length).toBe(0);
    expect(fs.existsSync(lock)).toBe(true);
    expect(orders.unmatched()).toMatchObject([{ reason: "busy", orderId: a.id }]);
    // 끝내지 못한 통지는 '다뤘다'고 적지 않는다. 같은 통지가 다시 오면 그때 발급한다.
    fs.rmSync(lock);
    expect(orders.deposit({ name: a.depositor, amount: PRICE, txId: "tx-busy" })).toEqual({ matched: true, id: a.id });
    expect(passes.list().length).toBe(1);
  });

  it("멈춘 채 남은 잠금(1분 넘음)은 치우고 바로 발급한다", () => {
    clock = Date.now();
    const { orders, passes } = make();
    const a = orders.create({ depositor: "홍길동" }).order;
    const lock = path.join(dir, "orders", `${a.id}.lock`);
    fs.writeFileSync(lock, "");
    clock += 61_000;
    expect(orders.confirm(a.id).status).toBe("paid");
    expect(passes.list().length).toBe(1);
    expect(fs.existsSync(lock)).toBe(false);
  });

  it("발급하다 멈춘 통지가 다시 오면 이어서 다루고, 이용권은 한 장만 낸다", () => {
    // 1) 발급 전에 멈춤  2) 발급은 됐는데 주문에 적기 전에 멈춤
    for (const when of ["before", "after"]) {
      fs.rmSync(dir, { recursive: true, force: true });
      let fail = true;
      const { orders, passes } = make((p) => ({
        ...p,
        issue(opts) {
          const made = when === "after" ? p.issue(opts) : null;
          if (fail) throw new Error("disk full");
          return made ?? p.issue(opts);
        },
      }));
      const a = orders.create({ depositor: "홍길동" }).order;
      expect(() => orders.deposit({ name: a.depositor, amount: PRICE, txId: "tx-9" })).toThrow("disk full");
      expect(orders.look(a.id, a.key).status).toBe("waiting");
      expect(fs.existsSync(path.join(dir, "orders", `${a.id}.lock`))).toBe(false);
      fail = false;
      // 같은 통지가 다시 온다: '이미 다룬 통지'로 버리지 않고 발급한다
      expect(orders.deposit({ name: a.depositor, amount: PRICE, txId: "tx-9" })).toEqual({ matched: true, id: a.id });
      expect(passes.list().length).toBe(1);
      expect(orders.look(a.id, a.key).code).toBe(passes.list()[0].code);
      expect(orders.deposit({ name: a.depositor, amount: PRICE, txId: "tx-9" })).toEqual({ matched: false, reason: "duplicate" });
      expect(orders.unmatched()).toEqual([]);
    }
  });

  it("발급하고 주문까지 적은 뒤 '다뤘다' 표시만 못 남긴 통지가 다시 오면 같은 결과를 돌려준다", () => {
    const { orders, passes } = make();
    const a = orders.create({ depositor: "홍길동" }).order;
    expect(orders.deposit({ name: a.depositor, amount: PRICE, txId: "tx-7" }).matched).toBe(true);
    // 표시가 '다루는 중'으로 남은 상태를 만든다
    const [mark] = fs.readdirSync(path.join(dir, "deposits"));
    fs.writeFileSync(path.join(dir, "deposits", mark), JSON.stringify({ state: "pending", orderId: a.id }));
    expect(orders.deposit({ name: a.depositor, amount: PRICE, txId: "tx-7" })).toEqual({ matched: true, id: a.id });
    expect(passes.list().length).toBe(1);
    expect(orders.unmatched()).toEqual([]);
  });

  it("기한이 지난 주문의 입금자 이름은 한동안 다른 손님에게 주지 않는다(늦은 입금이 남의 주문에 붙지 않게)", () => {
    const { orders } = make();
    const first = Array.from({ length: 100 }, () => orders.create({ depositor: "홍길동" }).order.depositor);
    clock += ORDER_WAIT_HOURS * HOUR; // 모두 기한이 지났다
    expect(orders.create({ depositor: "홍길동" })).toEqual({ error: "name_busy" });
    // 늦게 들어온 입금은 누구의 주문에도 붙지 않고 운영자 목록에 남는다
    expect(orders.deposit({ name: first[0], amount: PRICE })).toEqual({ matched: false, reason: "none" });
    clock += 7 * 24 * HOUR;
    expect(orders.create({ depositor: "홍길동" }).order).toBeTruthy();
  });

  it("옮기다 멈춰 옛 사본이 남아도 끝난 기록이 이기고, 뒤에 온 같은 이름의 입금은 남는 돈으로 적는다", () => {
    const { orders, passes } = make();
    const a = orders.create({ depositor: "홍길동" }).order;
    const openCopy = path.join(dir, "orders", `${a.id}.json`);
    const old = fs.readFileSync(openCopy);
    orders.confirm(a.id);
    fs.writeFileSync(openCopy, old); // 지워졌어야 할 '대기' 사본이 남았다
    expect(orders.look(a.id, a.key).status).toBe("paid");
    expect(orders.deposit({ name: a.depositor, amount: PRICE })).toEqual({ matched: false, reason: "none" });
    expect(passes.list().length).toBe(1);
    expect(fs.existsSync(openCopy)).toBe(false);
    expect(orders.unmatched().length).toBe(1);
    // 입금이 오지 않아 옛 사본이 그대로 남은 채 여드레가 지나도, 치울 때 끝난 기록을 덮어쓰지 않는다
    fs.writeFileSync(openCopy, old);
    clock += (ORDER_WAIT_HOURS + 8 * 24) * HOUR;
    orders.create({ depositor: "김철수" });
    expect(fs.existsSync(openCopy)).toBe(false);
    expect(orders.look(a.id, a.key)).toMatchObject({ status: "paid", code: passes.list()[0].code });
  });

  it("통지가 '다루던 중'으로 밀린 사이 운영자가 손으로 발급했으면, 다시 온 통지는 그 주문 번호와 함께 적어 둔다", () => {
    clock = Date.now();
    const { orders, passes } = make();
    const a = orders.create({ depositor: "홍길동" }).order;
    const lock = path.join(dir, "orders", `${a.id}.lock`);
    fs.writeFileSync(lock, "");
    expect(orders.deposit({ name: a.depositor, amount: PRICE, txId: "tx-3" }).reason).toBe("busy");
    fs.rmSync(lock);
    orders.confirm(a.id);
    expect(orders.deposit({ name: a.depositor, amount: PRICE, txId: "tx-3" })).toEqual({ matched: false, reason: "none" });
    expect(passes.list().length).toBe(1);
    expect(orders.unmatched().map((m) => m.reason).sort()).toEqual(["already_paid", "busy"]);
    expect(orders.unmatched().every((m) => m.orderId === a.id)).toBe(true);
  });

  it("읽지 못하는 통지 표시는 '다루는 중'으로 보고 다시 다룬다", () => {
    const { orders } = make();
    const a = orders.create({ depositor: "홍길동" }).order;
    fs.mkdirSync(path.join(dir, "deposits"), { recursive: true });
    orders.deposit({ name: "모르는분", amount: PRICE, txId: "tx-x" });
    const [mark] = fs.readdirSync(path.join(dir, "deposits"));
    fs.writeFileSync(path.join(dir, "deposits", mark), "{깨진 파일");
    expect(orders.deposit({ name: a.depositor, amount: PRICE, txId: "tx-x" })).toEqual({ matched: true, id: a.id });
  });

  it("이용권은 주문에 먼저 적어 둔 코드로 발급한다", () => {
    const { orders, passes } = make();
    const code = passes.reserveCode();
    expect(code).toMatch(PASS_CODE_PATTERN);
    expect(passes.issue({ code }).code).toBe(code);
    expect(() => passes.issue({ code })).toThrow();
    expect(() => passes.issue({ code: "../x" })).toThrow();
    const a = orders.create({ depositor: "홍길동" }).order;
    expect(orders.look(a.id, a.key).code).toBeUndefined();
    expect(orders.confirm(a.id).passCode).toMatch(PASS_CODE_PATTERN);
  });

  it("주문 파일은 이용권 목록에 섞이지 않는다", () => {
    const { orders, passes } = make();
    orders.create({ depositor: "홍길동" });
    orders.deposit({ name: "모르는분", amount: PRICE, txId: "t" });
    expect(passes.list()).toEqual([]);
    expect(passes.broken()).toEqual([]);
    expect(orders.list().length).toBe(1);
  });
});

describe("주문 창구", () => {
  const api = ({ secret = SECRET, perKey = 5, maxWaiting = 2 } = {}) => {
    const { orders, passes } = make();
    const limiter = createRateLimiter({ perKey, windowMs: HOUR, daily: Infinity, now });
    const tries = createRateLimiter({ perKey: 3, windowMs: HOUR, daily: Infinity, now });
    return { a: createOrderApi({ orders, limiter, tries, secret, maxWaiting }), orders, passes };
  };
  const call = (a, method, pathname, body, extra = {}) => a.handle({ method, pathname, body: body ?? null, key: "ip", ...extra });
  const order = (a, depositor, key = "ip") => a.handle({ method: "POST", pathname: "/api/pass/order", body: { depositor }, key });

  it("저장소가 없으면 모든 주소가 404", () => {
    const a = createOrderApi({ orders: null, limiter: createRateLimiter(), tries: createRateLimiter(), secret: SECRET });
    expect(a.enabled).toBe(false);
    expect(call(a, "GET", "/api/pass/order").status).toBe(404);
    expect(call(a, "POST", "/api/pass/deposit", { name: "홍길동37", amount: PRICE }, { depositKey: SECRET }).status).toBe(404);
  });

  it("신청 → 상태 조회 → 입금 통지 → 코드 받기", () => {
    const { a } = api();
    expect(call(a, "GET", "/api/pass/order").body).toEqual({ ok: true, open: true });
    const made = order(a, "홍길동");
    expect(made.status).toBe(200);
    const { id, key, depositor } = made.body.order;
    expect(call(a, "POST", "/api/pass/order/status", { id, key }).body.order).toMatchObject({ status: "waiting", amount: PRICE });
    const paid = call(a, "POST", "/api/pass/deposit", { name: depositor, amount: PRICE }, { depositKey: SECRET });
    expect(paid.body).toEqual({ ok: true, matched: true });
    const done = call(a, "POST", "/api/pass/order/status", { id, key }).body.order;
    expect(done.status).toBe("paid");
    expect(done.code).toMatch(PASS_CODE_PATTERN);
    // 통지 응답과 기록에는 코드도 이름도 주문번호도 싣지 않는다
    for (const s of [done.code, "홍길동", id]) expect(JSON.stringify(paid)).not.toContain(s);
    expect(made.event).toBe("order new");
    expect(paid.event).toBe("deposit matched");
  });

  it("key 가 틀리면 상태도 코드도 알려 주지 않는다", () => {
    const { a, orders } = api();
    const { id } = order(a, "홍길동").body.order;
    orders.confirm(id);
    const out = call(a, "POST", "/api/pass/order/status", { id, key: "f".repeat(32) });
    expect(out.status).toBe(404);
    expect(out.body.error.code).toBe("no_order");
    expect(JSON.stringify(out)).not.toMatch(/SAJU-/);
    expect(call(a, "POST", "/api/pass/order/status", null).status).toBe(404);
  });

  it("한 접속 주소가 걸어 둘 수 있는 대기 주문은 둘까지다. 입금되거나 취소하면 다시 신청할 수 있다", () => {
    const { a, orders } = api({ perKey: 50 });
    const first = order(a, "홍길동").body.order;
    const second = order(a, "김철수").body.order;
    const third = order(a, "이영희");
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe("order_waiting");
    // 다른 주소의 손님은 그대로 신청할 수 있다
    expect(order(a, "이영희", "other").status).toBe(200);
    orders.confirm(first.id);
    expect(order(a, "이영희").status).toBe(200);
    expect(order(a, "박민수").status).toBe(429);
    call(a, "POST", "/api/pass/order/cancel", { id: second.id, key: second.key });
    expect(order(a, "박민수").status).toBe(200);
    // 기한이 지난 주문도 더는 세지 않는다
    clock += ORDER_WAIT_HOURS * HOUR;
    expect(order(a, "최지우").status).toBe(200);
  });

  it("IPv6 는 앞 64비트가 같은 주소를 한 사람으로 센다", () => {
    expect(addressGroup("203.0.113.7")).toBe("203.0.113.7");
    expect(addressGroup("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(addressGroup("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:1:2::/64");
    expect(addressGroup("2001:0DB8:0001:0002::1")).toBe("2001:db8:1:2::/64");
    expect(addressGroup("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(addressGroup("::1")).toBe("0:0:0:0::/64");
    expect(addressGroup("2001:db8:1:3::1")).not.toBe(addressGroup("2001:db8:1:2::1"));
    const { a } = api({ perKey: 50 });
    expect(order(a, "홍길동", "2001:db8:1:2::1").status).toBe(200);
    expect(order(a, "김철수", "2001:db8:1:2::2").status).toBe(200);
    expect(order(a, "이영희", "2001:db8:1:2:ffff:ffff:ffff:ffff").body.error.code).toBe("order_waiting");
    expect(order(a, "이영희", "2001:db8:1:3::1").status).toBe(200);
  });

  it("다른 쪽이 그 주문을 다루는 중이면 통지를 다시 보내라고 답한다", () => {
    clock = Date.now();
    const { a } = api();
    const { id, depositor } = order(a, "홍길동").body.order;
    fs.writeFileSync(path.join(dir, "orders", `${id}.lock`), "");
    const out = call(a, "POST", "/api/pass/deposit", { name: depositor, amount: PRICE, txId: "t1" }, { depositKey: SECRET });
    expect(out.status).toBe(503);
    expect(out.event).toBe("deposit busy");
    fs.rmSync(path.join(dir, "orders", `${id}.lock`));
    expect(call(a, "POST", "/api/pass/deposit", { name: depositor, amount: PRICE, txId: "t1" }, { depositKey: SECRET }).body).toEqual({ ok: true, matched: true });
  });

  it("같은 이름으로 신청이 몰리면 이름을 바꿔 달라고 알린다", () => {
    const { a, orders } = api({ perKey: 500, maxWaiting: 500 });
    for (let i = 0; i < 100; i++) orders.create({ depositor: "홍길동" });
    const out = order(a, "홍길동");
    expect(out.status).toBe(409);
    expect(out.body.error.code).toBe("name_busy");
  });

  it("신청은 접속 주소당 시간당 횟수도 제한하고, 실패한 신청은 세지 않는다", () => {
    const { a } = api({ perKey: 2, maxWaiting: 10 });
    expect(order(a, "!").status).toBe(400);
    expect(call(a, "POST", "/api/pass/order", null).status).toBe(400);
    expect(order(a, "홍길동").status).toBe(200);
    expect(order(a, "홍길동").status).toBe(200);
    const third = order(a, "홍길동");
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe("order_limit");
  });

  it("통지 키가 없거나 틀리면 받지 않고, 되풀이하면 맞는 키도 잠시 받지 않는다", () => {
    const { a, passes } = api();
    const { depositor } = order(a, "홍길동").body.order;
    const body = { name: depositor, amount: PRICE };
    expect(call(a, "POST", "/api/pass/deposit", body).status).toBe(401);
    expect(call(a, "POST", "/api/pass/deposit", body, { depositKey: "wrong" }).status).toBe(401);
    expect(call(a, "POST", "/api/pass/deposit", body, { depositKey: SECRET.slice(1) + "x" }).status).toBe(401);
    expect(call(a, "POST", "/api/pass/deposit", body, { depositKey: SECRET }).status).toBe(429);
    expect(passes.list().length).toBe(0);
    // 다른 주소(진짜 통지 서버)는 그대로 받는다
    expect(a.handle({ method: "POST", pathname: "/api/pass/deposit", body, key: "bank", depositKey: SECRET }).body.matched).toBe(true);
  });

  it("통지 키를 정하지 않았거나 너무 짧으면 통지 주소를 닫는다", () => {
    for (const secret of ["", "short-secret"]) {
      fs.rmSync(dir, { recursive: true, force: true });
      const { a } = api({ secret });
      expect(a.depositOpen).toBe(false);
      expect(a.secretTooShort).toBe(secret !== "");
      expect(call(a, "POST", "/api/pass/deposit", { name: "홍길동37", amount: PRICE }, { depositKey: secret }).status).toBe(404);
    }
    expect(api().a.depositOpen).toBe(true);
  });

  it("손님이 입금 전에 취소할 수 있고, 이미 발급됐으면 코드를 돌려받는다", () => {
    const { a, orders } = api();
    const one = order(a, "홍길동").body.order;
    expect(call(a, "POST", "/api/pass/order/cancel", { id: one.id, key: one.key }).body.order.status).toBe("canceled");
    expect(call(a, "POST", "/api/pass/order/cancel", { id: one.id, key: "x" }).status).toBe(404);
    const two = order(a, "홍길동").body.order;
    orders.confirm(two.id);
    const late = call(a, "POST", "/api/pass/order/cancel", { id: two.id, key: two.key }).body.order;
    expect(late).toMatchObject({ status: "paid", code: expect.stringMatching(PASS_CODE_PATTERN) });
  });

  it("다른 쪽이 그 주문을 다루는 중이면 취소도 잠시 뒤에 하라고 알린다", () => {
    clock = Date.now();
    const { a } = api();
    const one = order(a, "홍길동").body.order;
    fs.writeFileSync(path.join(dir, "orders", `${one.id}.lock`), "");
    const out = call(a, "POST", "/api/pass/order/cancel", { id: one.id, key: one.key });
    expect(out.status).toBe(503);
    expect(out.body.error.code).toBe("busy");
  });

  it("없는 주소와 지원하지 않는 방식", () => {
    const { a } = api();
    expect(call(a, "GET", "/api/pass/nothing").status).toBe(404);
    expect(call(a, "DELETE", "/api/pass/order").status).toBe(405);
    expect(orderLimits({})).toMatchObject({ perKey: 5, windowMs: HOUR });
  });
});

describe("발급 도구의 주문 명령", () => {
  const run = (...args) => spawnSync(process.execPath, ["scripts/pass.mjs", ...args], { encoding: "utf8", env: { ...process.env, PASS_STORE_DIR: dir } });

  it("주문을 보고, 이름으로 확인해 발급하고, 금액이 다르면 멈추고, 취소한다", () => {
    const real = createOrderStore(dir, { passes: createPassStore(dir) });
    const a = real.create({ depositor: "홍길동" }).order;
    const b = real.create({ depositor: "김철수" }).order;
    real.deposit({ name: "모르는분", amount: "3,000원" });
    const list = run("orders");
    expect(list.status).toBe(0);
    expect(list.stdout).toContain("입금을 기다리는 주문 2개");
    expect(list.stdout).toContain(a.id);
    expect(list.stdout).toContain("주문과 맞추지 못한 입금 1건");

    const short = run("paid", "홍길동", "--amount", "3000");
    expect(short.status).toBe(1);
    expect(short.stderr).toContain("다릅니다");
    expect(real.look(a.id, a.key).status).toBe("waiting");

    const paid = run("paid", "홍길동", "--amount", String(PRICE));
    expect(paid.status).toBe(0);
    const code = real.look(a.id, a.key).code;
    expect(code).toMatch(PASS_CODE_PATTERN);
    expect(paid.stdout).toContain(code);

    expect(run("cancel", b.id).status).toBe(0);
    expect(real.look(b.id, b.key).status).toBe("canceled");
    expect(run("paid", b.id).status).toBe(1);
    expect(run("paid").status).toBe(1);
    expect(run("paid", "없는분").status).toBe(1);
  });
});

describe("상품 값·횟수를 바꾼 뒤", () => {
  it("주문은 신청한 때의 횟수·기간으로 발급된다", () => {
    const { orders, passes } = make();
    const { order } = orders.create({ depositor: "홍길동" });
    const saved = JSON.parse(fs.readFileSync(path.join(dir, "orders", `${order.id}.json`), "utf8"));
    expect(saved).toMatchObject({ amount: PRICE, questions: PASS_PLANS.basic.questions, days: PASS_PLANS.basic.days });
    // 신청 뒤에 상품이 바뀐 것처럼 주문에 적힌 값을 고쳐 둔다
    fs.writeFileSync(path.join(dir, "orders", `${order.id}.json`), JSON.stringify({ ...saved, amount: 5000, questions: 15, days: 7 }));
    expect(orders.deposit({ name: order.depositor, amount: 5000 })).toEqual({ matched: true, id: order.id });
    const code = orders.list().find((o) => o.id === order.id).passCode;
    expect(passes.get(code)).toMatchObject({ questions: 15, price: 5000 });
  });

  it("횟수가 적히지 않은 예전 주문은 지금 상품 값으로 발급된다", () => {
    const { orders, passes } = make();
    const { order } = orders.create({ depositor: "홍길동" });
    const file = path.join(dir, "orders", `${order.id}.json`);
    const { questions, days, ...old } = JSON.parse(fs.readFileSync(file, "utf8"));
    fs.writeFileSync(file, JSON.stringify(old));
    expect(orders.deposit({ name: order.depositor, amount: PRICE }).matched).toBe(true);
    expect(passes.get(orders.list()[0].passCode).questions).toBe(PASS_PLANS.basic.questions);
  });

  it("예전 값으로 기다리는 주문이 있으면 그 금액만큼 이름 없이 들어온 입금도 사람이 보도록 남긴다", () => {
    const { orders } = make();
    const { order } = orders.create({ depositor: "홍길동" });
    const file = path.join(dir, "orders", `${order.id}.json`);
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), amount: 1234 }));
    expect(orders.notice("모르는분님이 1,234원을 보냈어요")).toEqual({ matched: false, reason: "unread" });
    expect(orders.unmatched()).toMatchObject([{ amount: 1234, reason: "notice_no_label" }]);
    expect(orders.notice("모르는분님이 4,321원을 보냈어요")).toEqual({ matched: false, reason: "ignored" });
  });
});
