// 이용권 주문(신청) 저장소. 손님이 이름을 넣고 신청하면 주문이 생기고,
// 입금이 확인되면(운영자 명령 또는 입금 통지) 이용권을 발급해 주문에 붙인다.
// - 주문 하나가 파일 하나다. 입금을 기다리는 주문은 PASS_STORE_DIR/orders/, 끝난 주문은 orders/done/ 에 둔다
//   (입금 통지가 올 때마다 기다리는 주문만 훑으면 되게).
// - 주문에는 입금자 이름과 금액만 담는다. 연락처는 받지 않는다(코드는 손님 화면에 바로 보여 준다).
// - 입금자 이름은 손님이 적은 이름 뒤에 서버가 숫자 두 자리를 붙여 정한다(예: 홍길동 → 홍길동37).
//   입금 통지는 이 이름과 글자 하나까지 같을 때만 자동으로 맞춘다. 남의 이름으로 미리 신청해 두고
//   그 사람의 입금을 가로채는 일을 막기 위해서다. 숫자를 빼고 보낸 입금은 운영자가 보고 확인한다.
// - key 는 주문을 만든 기기만 아는 값이다. 주문 상태와 발급된 코드는 이 값을 가진 요청에만 알려 준다.
import { cleanSource } from "../track.js";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { PASS_PLANS, DEFAULT_PASS_PLAN, PASS_CODE_ALPHABET } from "../../src/data/passPlans.js";
import { writeJsonAtomic, moveFile, pause } from "./store.js";
import { readDepositNotice } from "./notice.js";

const HOUR_MS = 60 * 60 * 1000;
/** 신청하고 이 시간 안에 입금해야 자동으로 맞춰진다 */
export const ORDER_WAIT_HOURS = 24;
/** 입금을 기다리는 주문을 이만큼까지만 받는다(폴더가 끝없이 차지 않게 하는 안전장치. 장난 신청은 접속 주소당 제한으로 막는다) */
export const ORDER_MAX_WAITING = 3000;
/** 기한이 지난 주문을 기다리는 폴더에 더 두는 시간(늦게 들어온 입금을 운영자가 이름으로 찾을 수 있게) */
const KEEP_EXPIRED_HOURS = 7 * 24;
export const ORDER_ID_PATTERN = /^[A-HJKMNP-Z2-9]{6}$/;
/** 맞추지 못한 입금 기록의 이름(적은 때 + 임의 글자) */
const MISS_ID_PATTERN = /^\d{10,16}-[0-9a-f]{6}$/;
/** 손님이 적는 이름의 길이. 은행의 입금자명 칸이 짧아서(대개 7자 안팎) 붙이는 숫자까지 들어가게 짧게 받는다. */
export const DEPOSITOR_MAX = 5;

const clean = (input, max) => {
  if (typeof input !== "string" || input.length > 40) return null;
  // NFKC: 은행이 전각 숫자·글자(３７)로 보내도 같은 이름으로 본다
  const s = input.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  return new RegExp(`^[\\p{L}\\p{N}]{2,${max}}$`, "u").test(s) ? s : null;
};
/** 은행 알림 글에 흔히 나오는 말. 이름에 들어 있으면 알림의 다른 자리와 헷갈릴 수 있어 받지 않는다. */
const NOTICE_WORDS = /잔액|입금|출금|통장|토스|뱅크/;
/**
 * 손님이 적은 이름을 다듬는다(빈칸 제거, 영문은 소문자). 글자·숫자 2~5자가 아니면 null.
 * 숫자만으로 된 이름도 받지 않는다(붙인 숫자까지 숫자뿐이면 알림 글의 날짜·계좌 끝자리와 겹칠 수 있다).
 */
export const normalizeDepositor = (input) => {
  const s = clean(input, DEPOSITOR_MAX);
  return s && /\p{L}/u.test(s) && !NOTICE_WORDS.test(s) ? s : null;
};
/** 입금 통지에 실려 온 입금자 이름을 다듬는다(붙인 숫자까지 들어 있으므로 조금 더 길다). */
export const normalizeDepositName = (input) => clean(input, DEPOSITOR_MAX + 2);

/** 입금 통지의 금액: 숫자, 또는 "5,000"·"5000원" 같은 글자도 받는다. 읽지 못하면 null. */
export function parseAmount(v) {
  const n = typeof v === "number" ? v : typeof v === "string" && /^[\d,\s]+원?$/.test(v.trim()) ? Number(v.replace(/[^\d]/g, "")) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

const sameKey = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
/** 다른 쪽이 같은 주문을 다루는 중이라 이번에는 손대지 못했다는 표시 */
const BUSY = Symbol("busy");
const short = (v) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, 40) : null);

/**
 * @param {string} dir 이용권 저장 폴더(PASS_STORE_DIR)
 * @param {object} deps
 * @param {ReturnType<import("./store.js").createPassStore>} deps.passes 이용권 저장소(입금이 확인되면 여기서 발급한다)
 * @param {() => number} [deps.now]
 * @param {number} [deps.lockWaitMs] 다른 쪽이 같은 주문을 다루는 중일 때 기다려 보는 시간
 * @param {number} [deps.staleLockMs] 이보다 오래된 잠금은 멈춘 채 남은 것으로 보고 치운다. 시계가 어긋날 수 있는 곳
 *   (Docker 컨테이너 안 등)에서는 길게 잡는다. 남의 잠금을 잘못 치우면 한 주문에 이용권이 두 장 나갈 수 있다.
 */
export function createOrderStore(dir, { passes, now = () => Date.now(), lockWaitMs = 1000, staleLockMs = 60_000 }) {
  const base = path.resolve(dir);
  const openRoot = path.join(base, "orders");
  const doneRoot = path.join(openRoot, "done");
  const missRoot = path.join(base, "unmatched");
  const seenRoot = path.join(base, "deposits");
  const readFile = (file) => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return null;
    }
  };
  const validId = (id) => typeof id === "string" && ORDER_ID_PATTERN.test(id);
  // 끝난 주문(done/)을 먼저 본다. 옮기다 멈춰 기다리는 폴더에 옛 사본이 남아도 끝난 기록이 이긴다.
  const read = (id) => (validId(id) ? readFile(path.join(doneRoot, `${id}.json`)) ?? readFile(path.join(openRoot, `${id}.json`)) : null);
  const names = (folder) => {
    try {
      return fs.readdirSync(folder).filter((n) => n.endsWith(".json"));
    } catch {
      return [];
    }
  };
  const scan = (folder) => names(folder).map((n) => readFile(path.join(folder, n))).filter(Boolean);

  /** waiting(입금 대기) | paid(발급됨) | expired(기한 지남) | canceled(취소) */
  const stateOf = (o) => (o.status === "waiting" && now() >= Date.parse(o.expiresAt) ? "expired" : o.status);
  /** 저장한다. 끝난 주문과 오래전에 기한이 지난 주문은 done/ 으로 옮긴다. */
  const save = (o) => {
    const stale = o.status === "waiting" && now() >= Date.parse(o.expiresAt) + KEEP_EXPIRED_HOURS * HOUR_MS;
    const [to, from] = o.status === "waiting" && !stale ? [openRoot, doneRoot] : [doneRoot, openRoot];
    writeJsonAtomic(path.join(to, `${o.id}.json`), o);
    fs.rmSync(path.join(from, `${o.id}.json`), { force: true });
  };
  /** 기다리는 폴더의 주문(기한이 막 지난 것 포함). 오래된 것은 이때 치운다. */
  const open = () =>
    scan(openRoot).filter((o) => {
      if (o.status === "waiting" && now() < Date.parse(o.expiresAt) + KEEP_EXPIRED_HOURS * HOUR_MS) return true;
      // 끝난 기록이 이미 done/ 에 있으면(옮기다 멈춰 남은 옛 사본) 덮어쓰지 않고 사본만 지운다
      if (validId(o.id) && fs.existsSync(path.join(doneRoot, `${o.id}.json`))) fs.rmSync(path.join(openRoot, `${o.id}.json`), { force: true });
      else save(o);
      return false;
    });
  const waiting = () => open().filter((o) => stateOf(o) === "waiting");
  const newId = () => Array.from({ length: 6 }, () => PASS_CODE_ALPHABET[randomInt(PASS_CODE_ALPHABET.length)]).join("");

  /** 손님에게 보여 줄 만큼만. 코드는 발급된 뒤에만 들어간다. */
  const view = (o) => ({
    id: o.id,
    status: stateOf(o),
    plan: o.plan,
    amount: o.amount,
    depositor: o.depositor,
    ...(o.createdAt ? { createdAt: o.createdAt } : {}),
    expiresAt: o.expiresAt,
    ...(o.status === "paid" ? { code: o.passCode } : {}),
  });

  // 서버와 운영자 명령이 같은 주문을 같은 순간에 다뤄도 엇갈리지 않게, 주문마다 잠금 파일을 잡고 고친다.
  // 다른 쪽이 잡고 있으면 잠깐 기다려 보고, 그래도 못 잡으면 BUSY 를 돌려준다. 멈춘 채 남은 잠금(1분 넘음)은 치우고 바로 잡는다.
  const withLock = (id, fn) => {
    const lock = path.join(openRoot, `${id}.lock`);
    fs.mkdirSync(openRoot, { recursive: true });
    let fd;
    let cleared = false;
    for (let waited = 0; ; ) {
      try {
        fd = fs.openSync(lock, "wx");
        break;
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
        const age = now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? now());
        if (age > staleLockMs && !cleared) {
          cleared = true;
          fs.rmSync(lock, { force: true });
          continue;
        }
        if (waited >= lockWaitMs) return BUSY;
        pause(50);
        waited += 50;
      }
    }
    try {
      return fn();
    } finally {
      fs.closeSync(fd);
      fs.rmSync(lock, { force: true });
    }
  };

  /**
   * 이용권을 발급해 주문에 붙인다.
   * @returns {{order: object, fresh: boolean} | null | typeof BUSY}
   *   fresh 는 이번 호출이 발급했는지(이미 발급돼 있던 주문이면 false). 발급할 수 없는 주문이면 null.
   */
  const pay = (id, by, tx) =>
    withLock(id, () => {
      const o = read(id); // 잠금을 잡은 뒤에 다시 읽는다
      if (!o) return null;
      if (o.status === "paid") {
        fs.rmSync(path.join(openRoot, `${id}.json`), { force: true }); // 옮기다 멈춰 남은 옛 사본이 있으면 치운다
        return { order: o, fresh: false };
      }
      if (o.status !== "waiting") return null; // 취소한 주문은 다시 살리지 않는다
      // 코드를 먼저 정해 주문에 적어 둔 뒤 발급한다. 발급 직후에 멈췄다가 다시 해도 같은 이용권을 붙인다(두 장 내지 않는다).
      if (!o.passCode) {
        o.passCode = passes.reserveCode();
        save(o);
      }
      if (!passes.get(o.passCode)) passes.issue({ plan: o.plan, price: o.amount, questions: o.questions, days: o.days, note: `주문 ${o.id} ${o.depositor}`, code: o.passCode });
      o.status = "paid";
      o.paidAt = new Date(now()).toISOString();
      o.paidBy = by;
      if (tx) o.paidTx = tx;
      save(o);
      return { order: o, fresh: true };
    });

  /** 입금 전인 주문을 취소로 바꾼다(발급과 엇갈리지 않게 같은 잠금 안에서). 지금 주문 기록을, 다른 쪽이 다루는 중이면 BUSY 를 돌려준다. */
  const stop = (id) =>
    withLock(id, () => {
      const o = read(id);
      if (o?.status === "waiting") {
        o.status = "canceled";
        save(o);
      }
      return o;
    });

  const remember = (record) => {
    const t = now();
    writeJsonAtomic(path.join(missRoot, `${t}-${randomBytes(3).toString("hex")}.json`), { ...record, at: new Date(t).toISOString() });
  };

  return {
    /**
     * 주문을 만든다.
     * @returns {{order: object} | {error: "bad_name"|"bad_plan"|"busy"|"name_busy"}}
     *   order.depositor 가 입금할 때 써야 하는 이름이다(적은 이름 + 숫자 두 자리). key 는 만든 기기에 한 번만 돌려준다.
     */
    create({ depositor, plan = DEFAULT_PASS_PLAN, src = null } = {}) {
      const p = Object.hasOwn(PASS_PLANS, plan) ? PASS_PLANS[plan] : null;
      if (!p) return { error: "bad_plan" };
      const name = normalizeDepositor(depositor);
      if (!name) return { error: "bad_name" };
      const kept = open();
      if (kept.filter((o) => stateOf(o) === "waiting").length >= ORDER_MAX_WAITING) return { error: "busy" };
      // 기한이 막 지난 주문의 이름도 비워 두지 않는다. 늦게 들어온 그 손님의 입금이 다른 손님 주문에 붙지 않게.
      const taken = new Set(kept.map((o) => o.depositor));
      const free = Array.from({ length: 100 }, (_, i) => `${name}${String(i).padStart(2, "0")}`).filter((l) => !taken.has(l));
      if (!free.length) return { error: "name_busy" };
      let id = newId();
      while (read(id)) id = newId();
      const t = now();
      const order = {
        id,
        key: randomBytes(16).toString("hex"),
        plan,
        amount: p.price,
        // 신청한 때의 횟수·기간을 적어 둔다(그 뒤에 상품을 바꿔도 이 손님은 안내받은 대로 받는다)
        questions: p.questions,
        days: p.days,
        name,
        depositor: free[randomInt(free.length)],
        createdAt: new Date(t).toISOString(),
        expiresAt: new Date(t + ORDER_WAIT_HOURS * HOUR_MS).toISOString(),
        status: "waiting",
        paidAt: null,
        paidBy: null,
        passCode: null,
        // 어느 광고로 들어온 손님인지(유입 측정용 표시값. 없으면 적지 않는다)
        ...(cleanSource(src) ? { src: cleanSource(src) } : {}),
      };
      save(order);
      return { order: { ...view(order), key: order.key } };
    },

    /** 손님용: 주문번호와 key 가 맞을 때만 상태(발급됐으면 코드까지)를 알려 준다 */
    look(id, key) {
      const o = read(id);
      return o && typeof key === "string" && sameKey(o.key, key) ? view(o) : null;
    },

    /** 주문이 아직 입금을 기다리는지(접속 주소당 대기 주문 수를 셀 때 쓴다) */
    isWaiting(id) {
      const o = read(id);
      return !!o && stateOf(o) === "waiting";
    },

    /**
     * 손님용: 입금 전인 주문을 취소한다. 이미 발급됐으면 그 주문(코드 포함)을 그대로 돌려준다.
     * 다른 쪽이 그 주문을 다루는 중이면 {busy: true}(잠시 뒤에 다시 하면 된다).
     */
    cancel(id, key) {
      const o = read(id);
      if (!o || typeof key !== "string" || !sameKey(o.key, key)) return null;
      if (o.status !== "waiting") return view(o);
      const out = stop(id);
      return out === BUSY ? { busy: true } : view(out ?? o);
    },

    /**
     * 운영자용: 원본(코드 포함). 주문번호로 찾고, 아니면 입금자 이름(홍길동37)이나
     * 손님이 적은 이름(홍길동)으로 기다리는 주문을 찾는다. 이름으로는 꼭 하나일 때만 찾는다.
     */
    find(idOrName) {
      const byId = read(typeof idOrName === "string" ? idOrName.toUpperCase() : idOrName);
      if (byId) return byId;
      const n = normalizeDepositName(idOrName);
      if (!n) return null;
      const live = open();
      const exact = live.filter((o) => o.depositor === n);
      const hits = exact.length ? exact : live.filter((o) => o.name === n);
      return hits.length === 1 ? hits[0] : null;
    },

    /** 운영자용: 입금을 확인했다. 이용권을 발급해 주문에 붙인다(기한이 지난 대기 주문도 된다). 이미 발급했으면 그대로. */
    confirm(idOrName, by = "manual") {
      const o = this.find(idOrName);
      const out = o ? pay(o.id, by) : null;
      return out && out !== BUSY ? out.order : null;
    },

    /** 운영자용: 주문을 취소한다 */
    drop(idOrName) {
      const o = this.find(idOrName);
      if (!o || o.status !== "waiting") return null;
      const out = stop(o.id);
      return out !== BUSY && out?.status === "canceled" ? out : null;
    },

    /**
     * 운영자용: 끝난 주문(발급·취소)을 붙은 이용권과 함께 목록에서 뺀다(시험 자료 치우기). 파일은 deleted/ 로 옮겨 둔다.
     * 기다리는 주문은 지우지 않는다(먼저 취소한다).
     * @returns {object|null|"busy"} 지운 주문. 없거나 기다리는 주문이면 null, 다른 쪽이 다루는 중이면 busy.
     */
    remove(id) {
      if (!read(id)) return null;
      const out = withLock(id, () => {
        const o = read(id);
        if (!o || o.status === "waiting") return null;
        const to = path.join(base, "deleted", "orders", `${id}.json`);
        const moveOrder = () => {
          moveFile(path.join(openRoot, `${id}.json`), to); // 옮기다 멈춰 남은 옛 사본이 있으면 먼저. 끝난 기록이 그 위에 남는다
          moveFile(path.join(doneRoot, `${id}.json`), to);
        };
        if (!o.passCode) moveOrder();
        else if (passes.remove(o.passCode, moveOrder) === "busy") return BUSY;
        return o;
      });
      return out === BUSY ? "busy" : out;
    },

    /**
     * 입금 통지를 받았다. 입금자 이름과 금액이 기다리는 주문 하나와 꼭 같으면 이용권을 발급한다.
     * 맞는 주문이 없거나 읽지 못한 통지는 운영자가 볼 수 있게 따로 적어 둔다(돈은 들어왔으므로 흔적을 남긴다).
     * txId(은행 거래 번호 등)를 함께 주면 같은 통지가 두 번 와도 한 번만 다룬다. 다만 "다뤘다"는 표시는 결과를
     * 남긴 뒤에만 한다. 다루다 멈춘 통지는 다시 왔을 때 이어서 다룬다(입금이 흔적 없이 사라지지 않게).
     * @returns {{matched: true, id: string} | {matched: false, reason: "duplicate"|"bad_input"|"none"|"busy"}}
     *   busy 는 다른 쪽이 그 주문을 다루는 중이라 이번에는 끝내지 못했다는 뜻이다(통지를 다시 보내면 된다).
     */
    deposit({ name, amount, txId } = {}) {
      const stamp = () => new Date(now()).toISOString();
      const tx = typeof txId === "string" && txId ? createHash("sha256").update(txId).digest("hex").slice(0, 32) : null;
      const mark = tx ? path.join(seenRoot, `${tx}.json`) : null;
      // 읽지 못하는 표시는 '다루는 중'으로 본다(이미 다뤘다고 잘못 버리느니 한 번 더 다룬다)
      const prev = mark && fs.existsSync(mark) ? readFile(mark) ?? { state: "pending" } : null;
      if (prev && prev.state !== "pending") return { matched: false, reason: "duplicate" };
      const finish = (result) => {
        if (mark) writeJsonAtomic(mark, { state: "done", at: stamp() });
        return result;
      };
      const n = normalizeDepositName(name);
      const won = parseAmount(amount);
      if (!n || !won) {
        remember({ name: short(name), amount: short(amount), reason: "bad_input" });
        return finish({ matched: false, reason: "bad_input" });
      }
      // 앞선 시도가 고른 주문이 그사이 발급됐으면: 이 통지로 발급한 것이면 그 결과를 돌려주고,
      // 다른 쪽(운영자 확인 등)이 발급한 것이면 그 주문 번호와 함께 적어 둔다(남는 돈인지 운영자가 본다).
      const before = prev?.orderId ? read(prev.orderId) : null;
      if (before?.status === "paid") {
        if (before.paidTx === tx) return finish({ matched: true, id: before.id });
        remember({ name: n, amount: won, reason: "already_paid", orderId: before.id });
        return finish({ matched: false, reason: "none" });
      }
      const hit = waiting().find((o) => o.depositor === n && o.amount === won);
      if (hit) {
        if (mark) writeJsonAtomic(mark, { state: "pending", orderId: hit.id, at: stamp() });
        const out = pay(hit.id, "deposit", tx);
        if (out === BUSY) {
          remember({ name: n, amount: won, reason: "busy", orderId: hit.id });
          return { matched: false, reason: "busy" };
        }
        // 이번 호출이 발급했을 때만 맞은 것으로 친다. 그 사이 다른 입금으로 이미 발급된 주문이면 이 돈은 남는 돈이다.
        if (out?.fresh) return finish({ matched: true, id: out.order.id });
      }
      remember({ name: n, amount: won, reason: "none" });
      return finish({ matched: false, reason: "none" });
    },

    /**
     * 폰이 전달한 은행 앱 입금 알림 글을 받았다. 글에서 이름과 금액을 분명하게 읽었을 때만 deposit 으로 넘긴다.
     * 읽지 못했지만 손님 입금일 수 있는 글은 운영자가 보게 적어 두고(unread), 그 밖의 알림은 남기지 않는다(ignored).
     * 알림에는 거래 번호가 없다. 같은 알림이 두 번 오면 발급은 한 번만 되고, 두 번째는 주문이 이미 끝나 이름을 알아보지 못하므로
     * "이름 없이 들어온 입금"으로 글과 함께 적힌다(같은 손님이 두 번 보낸 돈일 수도 있어 운영자가 본다).
     * @returns {{matched: true, id: string} | {matched: false, reason: "none"|"busy"|"unread"|"ignored"}}
     */
    notice(text) {
      const kept = open();
      // 이름 없이 들어온 입금을 알아보는 금액: 지금 상품 값과, 기다리는 주문의 금액(상품 값을 바꾸기 전에 신청한 주문)
      const prices = new Set([...Object.values(PASS_PLANS).map((p) => p.price), ...kept.map((o) => o.amount)]);
      const seen = readDepositNotice(text, kept.map((o) => o.depositor), prices);
      if (seen.kind === "deposit") return this.deposit({ name: seen.name, amount: seen.amount });
      if (seen.kind === "ignore") return { matched: false, reason: "ignored" };
      remember({ text: seen.text, ...(seen.amount ? { amount: seen.amount } : {}), reason: seen.kind === "unclear" ? "notice_unclear" : "notice_no_label" });
      return { matched: false, reason: "unread" };
    },

    /** 운영자용: 전체 주문(최근 순) */
    list: () => [...scan(openRoot), ...scan(doneRoot)].map((o) => ({ ...o, state: stateOf(o) })).sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""))),

    /** 운영자용: 주문과 맞추지 못한 입금(최근 순). id 는 처리했다고 표시할 때 쓴다. */
    unmatched: () =>
      names(missRoot)
        .map((n) => {
          const r = readFile(path.join(missRoot, n));
          return r && typeof r === "object" && !Array.isArray(r) ? { ...r, id: n.slice(0, -5) } : null;
        })
        .filter(Boolean)
        .sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? ""))),

    /** 운영자용: 맞추지 못한 입금을 처리했다고 표시한다. 목록에서 빠지고 unmatched/done/ 에 남는다. 없는 기록이면 false. */
    settle(id) {
      if (typeof id !== "string" || !MISS_ID_PATTERN.test(id)) return false;
      const from = path.join(missRoot, `${id}.json`);
      const r = readFile(from);
      if (!r) return false;
      writeJsonAtomic(path.join(missRoot, "done", `${id}.json`), { ...r, settledAt: new Date(now()).toISOString() });
      fs.rmSync(from, { force: true });
      return true;
    },
  };
}
