// 이용권 관리 페이지의 요청 처리(화면은 admin/public). 운영 서버와 같은 이용권 폴더(PASS_STORE_DIR)를 쓴다.
//   POST /api/login                {password}     로그인(쿠키를 받는다)
//   POST /api/logout
//   GET  /api/state                               주문·맞추지 못한 입금·이용권·매출·유입(광고 표시값별 방문~입금)
//   POST /api/orders/confirm       {id}           입금을 확인했다 → 이용권 발급
//   POST /api/orders/cancel        {id}           입금 전 주문 취소
//   POST /api/orders/delete        {id}           끝난 주문(발급·취소)을 붙은 이용권과 함께 삭제(시험 자료 치우기. 파일은 deleted/ 로 옮긴다)
//   POST /api/unmatched/settle     {id}           맞추지 못한 입금을 처리했다고 표시
//   POST /api/passes/issue         {plan?, questions, days, price, note}  직접 발급(plan 은 basic(기본) 또는 report)
//   POST /api/passes/extend        {code, days}
//   POST /api/passes/revoke        {code}
//   POST /api/passes/delete        {code}         이용권을 리포트·주문과 함께 삭제
// 지키는 것
// - 비밀번호(ADMIN_PASSWORD)가 맞아야 쿠키를 준다. 틀린 비밀번호는 15분에 10번까지만 받는다.
// - 정해 둔 주소(ADMIN_HOSTS)로 들어온 요청만 받는다(남의 도메인을 이 PC 로 돌려 붙이는 공격을 막는다).
// - 바꾸는 요청은 JSON 으로만 받고, Origin 이 있으면 정해 둔 주소여야 한다(다른 사이트가 몰래 누르게 하지 못하게).
// - 주문의 key(손님 기기만 아는 값)는 화면에 보내지 않는다.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { ORDER_ID_PATTERN } from "../server/pass/orders.js";
import { summarize } from "../server/track.js";
import { PASS_CODE_PATTERN, PASS_PLANS, DEFAULT_PASS_PLAN, normalizePassCode } from "../src/data/passPlans.js";

export const ADMIN_PASSWORD_MIN = 12;
export const SESSION_HOURS = 12;
export const ADMIN_MAX_BODY_BYTES = 4096;
/** 직접 발급할 때 받는 범위 */
export const ISSUE_LIMITS = { questions: [1, 999], days: [1, 365], price: [0, 1_000_000] };
/** 유입 표에 보여 주는 기간(오늘까지 며칠) */
export const TRACK_DAYS = 7;
export const DEFAULT_ADMIN_HOSTS = ["localhost:8788", "127.0.0.1:8788"];
const LOGIN_FAIL_LIMIT = 10;
const LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;
const COOKIE = "saju_admin";
const KST_MS = 9 * 60 * 60 * 1000;

const ok = (body = {}, headers) => ({ status: 200, body: { ok: true, ...body }, ...(headers ? { headers } : {}) });
const err = (status, code, message) => ({ status, body: { ok: false, error: { code, message } } });
const digest = (s) => createHash("sha256").update(String(s)).digest();

/** 한국 시각으로 그날 0시, 그달 1일 0시(밀리초) */
const kstDayStart = (t) => t - ((t + KST_MS) % 86_400_000);
const kstMonthStart = (t) => {
  const d = new Date(t + KST_MS);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - KST_MS;
};

/** 쿠키 머리글에서 값 하나 */
export function readCookie(header, name) {
  if (typeof header !== "string") return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/**
 * @param {object} deps
 * @param {ReturnType<import("../server/pass/orders.js").createOrderStore>} deps.orders
 * @param {ReturnType<import("../server/pass/store.js").createPassStore>} deps.passes
 * @param {ReturnType<import("../server/track.js").createTracker>|null} [deps.tracker] 유입 기록(TRACK_STORE_DIR). 없으면 유입 표를 보여 주지 않는다.
 * @param {string} deps.password ADMIN_PASSWORD(12자 이상)
 * @param {string[]} [deps.hosts] 받는 주소(Host 머리글 값). 다른 Host 로 온 요청은 거절한다.
 * @param {() => number} [deps.now]
 * @param {(ms: number) => void} [deps.wait] 중지·연장이 운영 서버의 쓰기와 엇갈렸는지 다시 볼 때 잠깐 기다린다
 */
export function createAdminApp({ orders, passes, tracker = null, password, hosts = DEFAULT_ADMIN_HOSTS, now = () => Date.now(), wait = () => {} }) {
  const allowed = new Set(hosts.map((x) => x.toLowerCase()));
  if (typeof password !== "string" || password.length < ADMIN_PASSWORD_MIN) throw new Error(`ADMIN_PASSWORD 는 ${ADMIN_PASSWORD_MIN}자 이상이어야 합니다.`);
  const want = digest(password);
  const sessions = new Map(); // 쿠키 값 → 끝나는 때
  let fails = []; // 틀린 비밀번호를 받은 때

  const signedIn = (cookieHeader) => {
    const token = readCookie(cookieHeader, COOKIE);
    const until = token ? sessions.get(token) : undefined;
    if (!until) return null;
    if (now() >= until) {
      sessions.delete(token);
      return null;
    }
    return token;
  };
  const cookie = (value, maxAge, secure) =>
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;

  const strip = ({ key, ...o }) => o; // 손님 기기만 아는 값은 내보내지 않는다

  // 매출은 상품을 가리지 않고 받은 돈을 모두 더한다. 상품마다 몇 장인지는 따로 센다.
  const sold = (list, from) => list.filter((p) => p.price > 0 && !p.revokedAt && Date.parse(p.issuedAt) >= from);
  const sales = (list, from) => {
    const hit = sold(list, from);
    return { count: hit.length, sum: hit.reduce((s, p) => s + p.price, 0) };
  };
  const soldByPlan = (list, from) => {
    const out = {};
    // 상품이 적혀 있지 않은 예전 이용권은 상담 이용권으로 센다
    for (const p of sold(list, from)) {
      const plan = p.plan ?? DEFAULT_PASS_PLAN;
      out[plan] = (out[plan] ?? 0) + 1;
    }
    return out;
  };

  const state = () => {
    const t = now();
    const listed = orders.list();
    const all = listed.map(strip);
    // 유입: 기록과 같은 기간(한국 날짜)에 신청한 주문을 표시값별로 함께 센다
    const trackFrom = kstDayStart(t) - (TRACK_DAYS - 1) * 86_400_000;
    const track = tracker ? { days: TRACK_DAYS, rows: summarize(tracker.read(TRACK_DAYS), listed.filter((o) => Date.parse(o.createdAt ?? "") >= trackFrom)) } : null;
    const plist = passes.list();
    return {
      now: new Date(t).toISOString(),
      plan: PASS_PLANS[DEFAULT_PASS_PLAN], // 직접 발급 칸의 기본값
      plans: PASS_PLANS, // 직접 발급 칸에서 고르는 상품과 상품 이름
      waiting: all.filter((o) => o.state === "waiting"),
      expired: all.filter((o) => o.state === "expired").slice(0, 20),
      paid: all
        .filter((o) => o.state === "paid")
        .sort((a, b) => String(b.paidAt ?? "").localeCompare(String(a.paidAt ?? "")))
        .slice(0, 30),
      canceled: all.filter((o) => o.state === "canceled").slice(0, 30),
      unmatched: orders.unmatched().slice(0, 100),
      passes: plist.slice(0, 300),
      passCount: plist.length,
      broken: passes.broken(),
      sales: { today: sales(plist, kstDayStart(t)), month: sales(plist, kstMonthStart(t)) },
      salesByPlan: { today: soldByPlan(plist, kstDayStart(t)), month: soldByPlan(plist, kstMonthStart(t)) },
      track,
    };
  };

  const codeOf = (v) => {
    const c = normalizePassCode(v);
    return c && PASS_CODE_PATTERN.test(c) ? c : null;
  };
  const int = (v) => (typeof v === "number" ? v : typeof v === "string" && /^\d{1,9}$/.test(v.trim()) ? Number(v) : NaN);
  const within = (n, [lo, hi]) => Number.isSafeInteger(n) && n >= lo && n <= hi;
  /**
   * 운영 서버가 같은 순간에 그 이용권을 고쳐 쓰면(질문 하나 차감) 방금 쓴 값이 덮일 수 있다.
   * 다시 읽어 남았는지 보고, 덮였으면 몇 번 더 한다(중지가 사라져 환불한 이용권이 계속 쓰이면 안 된다).
   */
  const settled = (apply, held) => {
    let p = null;
    for (let i = 0; i < 4; i++) {
      p = apply(i);
      if (!p) return null;
      wait(150);
      const now2 = passes.get(p.code);
      if (now2 && held(now2)) return now2;
    }
    return null;
  };

  const DELETE_BUSY = "지금 다른 쪽에서 쓰는 중입니다(리포트를 만드는 중일 수 있습니다). 잠시 뒤에 다시 눌러 주세요.";
  /** 지운 이용권을 운영 서버가 같은 순간에 다시 써 놓았으면 한 번 더 지운다. 끝내 남아 있으면 false. */
  const gone = (code) => {
    for (let i = 0; i < 4; i++) {
      wait(150);
      if (!passes.get(code)) return true;
      passes.remove(code);
    }
    return !passes.get(code);
  };
  const removeOrder = (id) => {
    const o = orders.remove(id);
    if (!o) return err(409, "not_deleted", "삭제하지 못했습니다. 이미 지웠거나 입금을 기다리는 주문입니다(기다리는 주문은 먼저 취소해 주세요).");
    return o === "busy" || (o.passCode && !gone(o.passCode)) ? err(409, "busy", DELETE_BUSY) : {};
  };

  /** 바꾸는 요청들. 돌려주는 값이 err(...)면 그대로, 아니면 ok 로 감싼다. */
  const actions = {
    "/api/orders/confirm": (b) => {
      if (typeof b.id !== "string" || !ORDER_ID_PATTERN.test(b.id)) return err(400, "bad_id", "주문번호가 올바르지 않습니다.");
      const o = orders.confirm(b.id, "admin");
      return o ? { order: strip(o) } : err(409, "not_issued", "발급하지 못했습니다. 취소된 주문이거나 다른 쪽에서 처리하는 중입니다. 새로 고친 뒤 다시 확인해 주세요.");
    },
    "/api/orders/cancel": (b) => {
      if (typeof b.id !== "string" || !ORDER_ID_PATTERN.test(b.id)) return err(400, "bad_id", "주문번호가 올바르지 않습니다.");
      const o = orders.drop(b.id);
      return o ? { order: strip(o) } : err(409, "not_canceled", "취소하지 못했습니다. 이미 발급됐거나 취소된 주문입니다.");
    },
    "/api/orders/delete": (b) => {
      if (typeof b.id !== "string" || !ORDER_ID_PATTERN.test(b.id)) return err(400, "bad_id", "주문번호가 올바르지 않습니다.");
      return removeOrder(b.id);
    },
    "/api/unmatched/settle": (b) => (orders.settle(b.id) ? {} : err(404, "no_record", "기록을 찾지 못했습니다.")),
    "/api/passes/issue": (b) => {
      const plan = b.plan === undefined ? DEFAULT_PASS_PLAN : b.plan;
      if (typeof plan !== "string" || !Object.hasOwn(PASS_PLANS, plan)) return err(400, "bad_pass", "없는 상품입니다.");
      // 리포트는 코드 하나에 리포트 하나다(질문 수 칸은 보지 않는다)
      const questions = PASS_PLANS[plan].kind === "report" ? 1 : int(b.questions);
      const days = int(b.days);
      const price = int(b.price);
      const note = typeof b.note === "string" ? b.note.trim().slice(0, 200) : "";
      if (!within(questions, ISSUE_LIMITS.questions)) return err(400, "bad_pass", "질문 수는 1~999 사이로 적어 주세요.");
      if (!within(days, ISSUE_LIMITS.days)) return err(400, "bad_pass", "기간은 1~365일 사이로 적어 주세요.");
      if (!within(price, ISSUE_LIMITS.price)) return err(400, "bad_pass", "받은 금액은 0~1,000,000원 사이로 적어 주세요.");
      try {
        return { pass: passes.issue({ plan, questions, days, price, note: note || "관리 페이지에서 발급" }) };
      } catch (e) {
        return err(400, "bad_pass", e.message);
      }
    },
    "/api/passes/extend": (b) => {
      const code = codeOf(b.code);
      const days = int(b.days);
      if (!code) return err(400, "bad_code", "코드가 올바르지 않습니다.");
      if (!within(days, ISSUE_LIMITS.days)) return err(400, "bad_days", "늘릴 날 수는 1~365 사이로 적어 주세요.");
      const before = passes.get(code);
      if (!before) return err(404, "no_pass", "없는 코드입니다.");
      // 처음 한 번만 늘리고, 덮였을 때만 다시 늘린다(두 번 늘어나지 않게: 기대한 기한 이상인지로 본다)
      const target = Date.parse(passes.extend(code, days).unusedUntil);
      const p = settled(
        (i) => (i === 0 ? passes.get(code) : Date.parse(passes.get(code)?.unusedUntil) < target ? passes.extend(code, days) : passes.get(code)),
        (x) => Date.parse(x.unusedUntil) >= target,
      );
      return p ? { pass: p } : err(409, "not_saved", "운영 서버가 같은 이용권을 쓰는 중이라 저장을 확인하지 못했습니다. 새로 고친 뒤 기한을 확인해 주세요.");
    },
    "/api/passes/revoke": (b) => {
      const code = codeOf(b.code);
      if (!code) return err(400, "bad_code", "코드가 올바르지 않습니다.");
      if (!passes.get(code)) return err(404, "no_pass", "없는 코드입니다.");
      const p = settled(() => passes.revoke(code), (x) => !!x.revokedAt);
      return p ? { pass: p } : err(409, "not_saved", "운영 서버가 같은 이용권을 쓰는 중이라 중지를 확인하지 못했습니다. 다시 눌러 주세요.");
    },
    "/api/passes/delete": (b) => {
      const code = codeOf(b.code);
      if (!code) return err(400, "bad_code", "코드가 올바르지 않습니다.");
      if (!passes.get(code)) return err(404, "no_pass", "없는 코드입니다.");
      // 주문이 남으면 유입 표의 신청·입금에 계속 잡히므로 함께 지운다
      const order = orders.list().find((o) => o.passCode === code && o.status === "paid");
      if (order) return removeOrder(order.id);
      return passes.remove(code) === "busy" || !gone(code) ? err(409, "busy", DELETE_BUSY) : {};
    },
  };

  return {
    /**
     * @param {object} req
     * @param {string} req.method
     * @param {string} req.pathname
     * @param {object|null} req.body JSON 본문(읽지 못했으면 null)
     * @param {string} [req.cookie] Cookie 머리글
     * @param {string} [req.origin] Origin 머리글
     * @param {string} [req.host] Host 머리글
     * @param {boolean} [req.json] Content-Type 이 application/json 인지
     * @param {boolean} [req.https] 앞단이 https 인지(쿠키에 Secure 를 붙인다)
     * @returns {{status: number, body: object, headers?: object, event?: string}}
     */
    handle({ method, pathname, body, cookie: cookieHeader, origin, host, json, https }) {
      if (typeof host !== "string" || !allowed.has(host.toLowerCase())) return { ...err(421, "host", "이 주소로는 받지 않습니다."), event: "host blocked" };
      if (method === "POST") {
        // 다른 사이트에서 몰래 보낸 요청을 막는다: JSON 으로만 받고, Origin 이 있으면 받는 주소여야 한다
        if (!json) return err(415, "json_only", "JSON 으로 보내 주세요.");
        const from = typeof origin === "string" ? origin.toLowerCase().replace(/^https?:\/\//, "") : null;
        if (origin && (!/^https?:\/\//i.test(origin) || !allowed.has(from))) return { ...err(403, "origin", "다른 곳에서 온 요청은 받지 않습니다."), event: "origin blocked" };
        if (!body) return err(400, "invalid_request", "요청 형식이 올바르지 않습니다.");
      }

      if (pathname === "/api/login" && method === "POST") {
        const t = now();
        fails = fails.filter((f) => t - f < LOGIN_FAIL_WINDOW_MS);
        if (fails.length >= LOGIN_FAIL_LIMIT) return { ...err(429, "locked", "비밀번호를 너무 여러 번 틀렸습니다. 15분 뒤에 다시 해 주세요."), event: "login locked" };
        const given = typeof body.password === "string" ? body.password : "";
        if (!timingSafeEqual(digest(given), want)) {
          fails.push(t);
          return { ...err(401, "wrong_password", "비밀번호가 맞지 않습니다."), event: "login fail" };
        }
        for (const [k, until] of sessions) if (t >= until) sessions.delete(k);
        const token = randomBytes(32).toString("hex");
        sessions.set(token, t + SESSION_HOURS * 3600_000);
        return { ...ok({}, { "Set-Cookie": cookie(token, SESSION_HOURS * 3600, https) }), event: "login ok" };
      }

      const token = signedIn(cookieHeader);
      if (pathname === "/api/logout" && method === "POST") {
        if (token) sessions.delete(token);
        return ok({}, { "Set-Cookie": cookie("", 0, https) });
      }
      if (!pathname.startsWith("/api/")) return err(404, "not_found", "없는 주소입니다.");
      if (!token) return err(401, "login", "로그인해 주세요.");

      if (pathname === "/api/state" && method === "GET") return ok(state());
      const act = method === "POST" ? actions[pathname] : undefined;
      if (!act) return err(404, "not_found", "없는 주소입니다.");
      const out = act(body);
      const failed = out && out.status && out.body;
      return failed ? { ...out, event: `${pathname.slice(5)} ${out.body.error.code}` } : { ...ok(out), event: pathname.slice(5) };
    },
  };
}
