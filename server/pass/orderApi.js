// 이용권 주문 창구(/api/pass/...). 운영 서버와 Vite 개발 서버가 같이 쓴다.
//   GET  /api/pass/order               주문을 받는 서버인지
//   POST /api/pass/order               {depositor, plan?, src?} 주문 만들기(plan 은 basic(기본) 또는 report, src 는 유입 측정용 광고 표시값)
//   POST /api/pass/order/status        {id, key} 주문 상태(발급됐으면 코드). key 가 주소에 남지 않게 본문으로 받는다.
//   POST /api/pass/order/cancel        {id, key} 입금 전 주문 취소
//   POST /api/pass/deposit             {name, amount, txId?} 입금 통지(헤더 X-Saju-Deposit-Key 가 PASS_DEPOSIT_SECRET 과 같아야 한다)
//   POST /api/pass/deposit/notice      {text} 또는 {title, subtitle, body} 폰이 전달한 은행 앱 입금 알림 글(같은 헤더)
import { timingSafeEqual } from "node:crypto";
import { DEPOSITOR_MAX } from "./orders.js";
import { NOTICE_MAX_CHARS } from "./notice.js";
import { DEFAULT_PASS_PLAN } from "../../src/data/passPlans.js";

export const ORDER_MAX_BODY_BYTES = 2048;
/** 입금 통지 키는 이 길이보다 짧으면 받지 않는다(짧은 키는 찍어 맞힐 수 있다) */
export const DEPOSIT_SECRET_MIN = 32;

const ok = (body) => ({ status: 200, body: { ok: true, ...body } });
const err = (status, code, message) => ({ status, body: { ok: false, error: { code, message } } });
const NOT_FOUND = () => err(404, "not_found", "없는 주소입니다.");
const NO_ORDER = () => err(404, "no_order", "신청 내역을 찾지 못했습니다.");
const CREATE_ERROR = {
  bad_name: [400, `이름은 빈칸 없이 글자와 숫자 2~${DEPOSITOR_MAX}자로 적어 주세요. 숫자만으로는 받지 않습니다.`],
  bad_plan: [400, "없는 상품입니다."],
  busy: [503, "지금은 신청을 받을 수 없습니다. 잠시 뒤에 다시 해 주세요."],
  name_busy: [409, "같은 이름으로 들어온 신청이 많습니다. 이름을 조금 바꿔 적어 주세요."],
};

/**
 * 주문 횟수를 셀 때 쓰는 접속 주소 묶음. IPv6 는 한 사람이 앞 64비트가 같은 주소를 얼마든지 쓸 수 있어 그 범위로 묶는다.
 * IPv4(와 IPv4 를 감싼 ::ffff: 주소)는 주소 그대로 센다.
 */
export function addressGroup(key) {
  const s = String(key).toLowerCase();
  if (!s.includes(":")) return s;
  const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];
  const [head, tail] = s.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const all = s.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return `${all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

const sameSecret = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * @param {object} deps
 * @param {ReturnType<import("./orders.js").createOrderStore>|null} deps.orders 없으면 모든 주소가 404
 * @param {ReturnType<import("../rateLimit.js").createRateLimiter>} deps.limiter 접속 주소당 주문 만들기 횟수(시간당)
 * @param {ReturnType<import("../rateLimit.js").createRateLimiter>} deps.tries 접속 주소당 틀린 통지 키 횟수
 * @param {string} [deps.secret] 입금 통지 키. 없거나 너무 짧으면 통지 주소를 닫는다.
 * @param {number} [deps.maxWaiting] 접속 주소 하나가 동시에 걸어 둘 수 있는 대기 주문 수
 */
export function createOrderApi({ orders, limiter, tries, secret = "", maxWaiting = 2 }) {
  const depositOpen = !!orders && secret.length >= DEPOSIT_SECRET_MIN;
  // 접속 주소별로 만든 주문번호(메모리에만 둔다). 한 주소가 대기 주문을 쌓아 다른 손님의 신청을 막지 못하게 한다.
  const made = new Map();
  const stillWaiting = (key) => {
    const ids = (made.get(key) ?? []).filter((id) => orders.isWaiting(id));
    if (ids.length) made.set(key, ids);
    else made.delete(key);
    return ids;
  };
  // 다시 오지 않는 주소의 기록이 쌓이지 않게, 많아지면 한 번씩 끝난 주문을 털어 낸다
  const SWEEP_AT = 500;
  let sweptAt = 0;
  const sweep = () => {
    if (made.size < SWEEP_AT || Date.now() - sweptAt < 60_000) return; // 붐빌 때 주문마다 다 훑지 않게 1분에 한 번만
    sweptAt = Date.now();
    for (const k of [...made.keys()]) stillWaiting(k);
  };

  return {
    enabled: !!orders,
    depositOpen,
    /** 통지 키를 정했지만 너무 짧아서 닫아 둔 상태인지(서버가 시작할 때 알려 준다) */
    secretTooShort: !!orders && !!secret && !depositOpen,
    /**
     * @param {object} req
     * @param {string} req.method
     * @param {string} req.pathname
     * @param {object|null} req.body POST 본문(JSON). 읽지 못했으면 null.
     * @param {string} req.key 접속 주소
     * @param {string|undefined} req.depositKey 헤더 X-Saju-Deposit-Key
     * @returns {{status: number, body: object, event?: string}} event 는 서버 기록용(이름·주문번호·코드는 넣지 않는다)
     */
    handle({ method, pathname, body, key, depositKey }) {
      if (!orders) return NOT_FOUND();

      if (pathname === "/api/pass/order" && method === "GET") return ok({ open: true });

      if (pathname === "/api/pass/order/status" && method === "POST") {
        const order = body ? orders.look(body.id, body.key) : null;
        return order ? ok({ order }) : NO_ORDER();
      }

      if (pathname === "/api/pass/order" && method === "POST") {
        if (!body) return err(400, "invalid_request", "요청 형식이 올바르지 않습니다.");
        const who = addressGroup(key);
        if (limiter.remaining(who) <= 0) return err(429, "order_limit", "신청을 너무 여러 번 했습니다. 한 시간쯤 뒤에 다시 해 주세요.");
        const mine = stillWaiting(who);
        if (mine.length >= maxWaiting)
          return err(429, "order_waiting", "입금을 기다리는 신청이 이미 있습니다. 그 신청으로 입금하거나, 취소한 뒤 다시 신청해 주세요.");
        // plan 을 보내지 않으면 상담 이용권. 모르는 상품은 orders.create 가 bad_plan 으로 거절한다.
        const out = orders.create({ depositor: body.depositor, plan: body.plan === undefined ? DEFAULT_PASS_PLAN : body.plan, src: body.src });
        if (out.error) return err(CREATE_ERROR[out.error][0], out.error, CREATE_ERROR[out.error][1]);
        limiter.take(who);
        sweep();
        made.set(who, [...mine, out.order.id]);
        return { ...ok({ order: out.order }), event: "order new" };
      }

      if (pathname === "/api/pass/order/cancel" && method === "POST") {
        const order = body ? orders.cancel(body.id, body.key) : null;
        if (order?.busy) return err(503, "busy", "지금은 취소하지 못했습니다. 잠시 뒤에 다시 해 주세요.");
        return order ? ok({ order }) : NO_ORDER();
      }

      const viaNotice = pathname === "/api/pass/deposit/notice";
      if ((pathname === "/api/pass/deposit" || viaNotice) && method === "POST") {
        if (!depositOpen) return NOT_FOUND();
        if (tries.remaining(key) <= 0) return err(429, "locked", "잠시 뒤에 다시 해 주세요.");
        if (typeof depositKey !== "string" || !sameSecret(depositKey, secret)) {
          tries.take(key);
          return { ...err(401, "unauthorized", "통지 키가 맞지 않습니다."), event: "deposit bad_key" };
        }
        let out;
        if (viaNotice) {
          // 단축어가 알림을 통째로 보내든 제목·부제·내용으로 나눠 보내든 받는다
          if (!body) return { ...err(400, "invalid_request", "요청 형식이 올바르지 않습니다(JSON 으로 보내 주세요)."), event: "notice bad_body" };
          // 같은 글을 두 칸에 넣어 보내도 한 번만 본다(금액이 둘로 세어지지 않게)
          const parts = [...new Set([body.title, body.subtitle, body.body, body.message, body.text].filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim()))];
          if (!parts.length) return { ...err(400, "invalid_request", "알림 글이 없습니다."), event: "notice empty" };
          // 한 글자 더 넘겨서, 잘린 글인지 읽는 쪽이 알게 한다
          out = orders.notice(parts.join("\n").slice(0, NOTICE_MAX_CHARS + 1));
        } else {
          out = orders.deposit({ name: body?.name, amount: body?.amount, txId: body?.txId });
        }
        const via = viaNotice ? "notice" : "deposit";
        // 다른 쪽이 그 주문을 다루는 중이면 끝내지 못했다. 통지를 보낸 쪽이 다시 보내도록 실패로 답한다.
        if (out.reason === "busy") return { ...err(503, "busy", "잠시 뒤에 다시 보내 주세요."), event: `${via} busy` };
        // 응답에는 맞았는지만 싣는다(코드는 주문한 기기에만 보여 준다)
        return { ...ok({ matched: out.matched, ...(out.matched ? {} : { reason: out.reason }) }), event: `${via} ${out.matched ? "matched" : out.reason}` };
      }

      return pathname.startsWith("/api/pass/") && ["GET", "POST"].includes(method) ? NOT_FOUND() : err(405, "method", "지원하지 않는 방식입니다.");
    },
  };
}

const num = (v, d) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : d);

/** 주문 만들기 제한: 접속 주소당 한 시간에 몇 번 */
export const orderLimits = (env) => ({ perKey: num(env.PASS_ORDERS_PER_HOUR, 5), windowMs: 60 * 60 * 1000, daily: Infinity });
