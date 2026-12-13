// 이용권 창구: 손님이 보낸 코드를 확인하고, 틀린 코드를 되풀이해 넣는 것을 막는다.
// 서버에 이용권 저장소가 없으면(PASS_STORE_DIR 을 정하지 않았으면) 코드는 모두 무시한다.
import { normalizePassCode } from "../../src/data/passPlans.js";

/**
 * @param {object} deps
 * @param {ReturnType<import("./store.js").createPassStore>|null} deps.store
 * @param {ReturnType<import("../rateLimit.js").createRateLimiter>} deps.tries 접속 주소당 틀린 코드 횟수 제한
 */
export function createPassDesk({ store, tries }) {
  return {
    enabled: !!store,
    /**
     * 코드를 확인한다.
     * @param {"consult"|"report"} [kind] 받는 코드의 종류. 다른 종류의 코드면 {state: "wrong_kind", kind}(코드는 돌려주지 않는다).
     * @returns {null | {state: "unknown"|"locked"} | {state: "wrong_kind", kind: string} | {state: "ok"|"used_up"|"expired"|"revoked", code: string, left: number, ...}}
     *   코드를 보내지 않았거나 이용권을 받지 않는 서버면 null.
     */
    check(key, input, kind = "consult") {
      if (!store || input === undefined || input === null || input === "") return null;
      const code = normalizePassCode(input);
      const pass = code ? store.look(code) : null;
      // 있는 코드는 잠금과 상관없이 받는다. 같은 주소를 여럿이 쓰는 곳(통신사 망 등)에서
      // 누군가 틀린 코드를 되풀이해도 돈을 낸 손님이 막히지 않게 한다.
      if (pass) return pass.kind === kind ? { ...pass, code } : { state: "wrong_kind", kind: pass.kind };
      // 없는 코드만 센다. 너무 많이 틀린 주소에는 잠시 확인해 주지 않는다.
      // (코드를 찍어 맞히지 못하게 하는 것은 이 제한이 아니라 코드의 길이다. 이 제한은 헛된 조회를 줄일 뿐이다.)
      if (tries.remaining(key) <= 0) return { state: "locked" };
      tries.take(key);
      return { state: "unknown" };
    },
    take: (code) => !!store && store.take(code),
    giveBack: (code, opts) => !!store?.giveBack(code, opts),
    look: (code) => store?.look(code) ?? null,
    // 리포트 이용권(createReportGate 가 쓴다)
    get: (code) => store?.get(code) ?? null,
    bindReport: (code, r) => store?.bindReport(code, r) ?? "unknown",
    saveReport: (code, saved) => store?.saveReport(code, saved),
    savedReport: (code) => store?.savedReport(code) ?? null,
    lockReport: (code) => store?.lockReport(code) ?? null,
  };
}

const num = (v, d) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : d);

/** 틀린 코드 제한: 접속 주소당 한 시간에 몇 번 */
export const passTryLimits = (env) => ({ perKey: num(env.PASS_TRIES_PER_HOUR, 10), windowMs: 60 * 60 * 1000, daily: Infinity });
