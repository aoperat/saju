// 유입 측정. 광고 주소에 붙인 표시값(utm_source 등)별로 방문·명식·풀이·상담이 몇 번 있었는지 센다.
// - 기록에는 일어난 일의 종류와 광고 표시값만 남긴다(접속 주소·명식·질문·기기 식별값은 남기지 않는다).
// - 신청과 입금은 주문 기록에 적힌 표시값으로 센다(summarize).
import fs from "node:fs";
import path from "node:path";

/** 화면이 알려 올 수 있는 일. visit 방문, chart 명식 계산, reading 풀이 받음, consult 상담 답 받음, buy 이용권 안내 열어 봄 */
export const TRACK_EVENTS = ["visit", "chart", "reading", "consult", "buy"];
export const TRACK_MAX_BODY_BYTES = 512;
export const SOURCE_FIELDS = ["source", "medium", "campaign", "content"];
const VALUE = /^[A-Za-z0-9가-힣_.\-]{1,40}$/;

/** 광고 표시값을 정해진 모양으로만 받는다. source 도 campaign 도 없으면 null(직접 방문). */
export function cleanSource(src) {
  if (!src || typeof src !== "object" || Array.isArray(src)) return null;
  const out = {};
  for (const f of SOURCE_FIELDS) if (typeof src[f] === "string" && VALUE.test(src[f])) out[f] = src[f];
  return out.source || out.campaign ? out : null;
}

const kstDay = (t) => new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);

/**
 * 날짜(KST)마다 파일 하나(YYYY-MM-DD.jsonl)에 한 줄씩 덧붙인다.
 * @param {string} dir 기록 폴더(TRACK_STORE_DIR)
 */
export function createTracker(dir, { now = () => Date.now() } = {}) {
  const base = path.resolve(dir);
  return {
    record(event, src) {
      if (!TRACK_EVENTS.includes(event)) return false;
      const t = now();
      fs.mkdirSync(base, { recursive: true });
      fs.appendFileSync(path.join(base, `${kstDay(t)}.jsonl`), `${JSON.stringify({ t: new Date(t).toISOString(), event, src: cleanSource(src) })}\n`);
      return true;
    },
    /** 오늘까지 최근 days 일의 기록 */
    read(days = 7) {
      const out = [];
      for (let i = days - 1; i >= 0; i--) {
        let text;
        try {
          text = fs.readFileSync(path.join(base, `${kstDay(now() - i * 86_400_000)}.jsonl`), "utf8");
        } catch {
          continue;
        }
        for (const line of text.split("\n")) {
          if (!line) continue;
          try {
            const r = JSON.parse(line);
            if (r && TRACK_EVENTS.includes(r.event)) out.push({ t: r.t, event: r.event, src: cleanSource(r.src) });
          } catch {
            // 쓰다 끊긴 줄은 건너뛴다
          }
        }
      }
      return out;
    },
  };
}

export const sourceLabel = (src) => (src ? SOURCE_FIELDS.map((f) => src[f] ?? "-").join(" / ") : "(표시 없음)");

/**
 * 광고 표시값별 집계.
 * @param {Array<{event: string, src: object|null}>} records createTracker().read() 의 결과
 * @param {Array<object>} orders 주문 목록(createOrderStore().list()). 기간은 부르는 쪽이 거른다.
 * @returns {Array<{label: string, visit: number, chart: number, reading: number, consult: number, buy: number, order: number, paid: number, revenue: number}>} 방문이 많은 순
 */
export function summarize(records, orders = []) {
  const rows = new Map();
  const row = (src) => {
    const label = sourceLabel(cleanSource(src));
    if (!rows.has(label)) rows.set(label, { label, visit: 0, chart: 0, reading: 0, consult: 0, buy: 0, order: 0, paid: 0, revenue: 0 });
    return rows.get(label);
  };
  for (const r of records) row(r.src)[r.event] += 1;
  for (const o of orders) {
    const r = row(o.src);
    r.order += 1;
    if (o.status === "paid") {
      r.paid += 1;
      r.revenue += Number(o.amount) || 0;
    }
  }
  return [...rows.values()].sort((a, b) => b.visit - a.visit || b.order - a.order || a.label.localeCompare(b.label));
}

/**
 * POST /api/track {event, src?}. 답에는 아무것도 싣지 않는다.
 * @param {object} deps
 * @param {ReturnType<typeof createTracker>|null} deps.tracker 없으면 404
 * @param {ReturnType<import("./rateLimit.js").createRateLimiter>} deps.limiter 접속 주소당 시간당 횟수 + 하루 전체 줄 수(기록 파일이 끝없이 커지지 않게)
 */
export function createTrackApi({ tracker, limiter }) {
  const err = (status, code, message) => ({ status, body: { ok: false, error: { code, message } } });
  return {
    enabled: !!tracker,
    handle({ method, body, key }) {
      if (!tracker) return err(404, "not_found", "없는 주소입니다.");
      if (method !== "POST") return err(405, "method", "POST 만 지원합니다.");
      if (!body || !TRACK_EVENTS.includes(body.event)) return err(400, "invalid_request", "요청 형식이 올바르지 않습니다.");
      if (!limiter.take(key) || !limiter.reserveDaily()) return err(429, "rate_limit", "요청이 너무 잦습니다.");
      tracker.record(body.event, body.src);
      return { status: 200, body: { ok: true } };
    },
  };
}

const num = (v, d) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : d);
export const trackLimits = (env) => ({ perKey: num(env.TRACK_LIMIT_PER_HOUR, 60), windowMs: 60 * 60 * 1000, daily: num(env.TRACK_DAILY_LIMIT, 50_000) });
