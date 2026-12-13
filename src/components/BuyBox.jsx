import { useCallback, useEffect, useRef, useState } from "react";
import { BUSINESS } from "../data/business.js";
import { PASS_PLANS, DEFAULT_PASS_PLAN, formatWon, planName } from "../data/passPlans.js";
import { track } from "../saju/trackClient.js";
import { loadOrder, saveOrder, ordersOpen, createOrder, fetchOrder, cancelOrder, orderDeadline, passUsable } from "../saju/orderClient.js";
import { loadPassCode, savePassCode, PASS_EVENT, saveReportCode, loadReportCodes, REPORT_PASS_EVENT } from "../saju/passClient.js";
import { closeInfo } from "../pages/route.js";
import "./pass.css";

const POLL_MS = 5000;
// 이체를 마친 뒤 확인까지 보통 걸리는 시간(안내 문구). 신청부터 이만큼 지나면 이름을 다시 확인해 보라고 알린다.
const USUAL_MINUTES = "1~5분";
const LATE_MS = 10 * 60 * 1000;
// "홍길동37로", "홍길동23으로": 끝 글자를 읽었을 때 받침이 있으면(ㄹ 받침은 빼고) "으로"
const eulo = (word) => {
  const last = String(word).slice(-1);
  if (/\d/.test(last)) return "036".includes(last) ? "으로" : "로";
  const n = last.charCodeAt(0) - 0xac00;
  if (n < 0 || n > 11171) return "(으)로";
  return n % 28 === 0 || n % 28 === 8 ? "로" : "으로";
};
const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return m ? `${m}분 ${String(s % 60).padStart(2, "0")}초` : `${s}초`;
};

/** 입금을 기다리는 동안 보여 주는 진행 상태. 1초마다 다시 그린다. */
const WaitStatus = ({ order, lastCheck }) => {
  const [now, setNow] = useState(() => Date.now());
  const [shownAt] = useState(() => Date.now()); // 서버가 신청 시각을 주지 않을 때 대신 쓴다
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const since = Date.parse(order.createdAt ?? "") || shownAt;
  const late = now - since >= LATE_MS;
  const ago = lastCheck ? Math.max(0, Math.round((now - lastCheck) / 1000)) : null;
  return (
    <div className={`pz-wait${late ? " is-late" : ""}`}>
      <ol className="pz-wait-steps" aria-label="진행 단계">
        <li className="is-done">신청</li>
        <li className="is-now" aria-current="step">입금 확인</li>
        <li>코드 발급</li>
      </ol>
      <div className="pz-wait-bar" aria-hidden="true">
        <span />
      </div>
      <p className="pz-wait-main" role="status">
        {late ? (
          <>
            확인이 늦어지고 있습니다. 보내는 사람 이름을 <b>{order.depositor}</b>
            {eulo(order.depositor)} 바꿔 보내셨는지 확인해 주세요. 확인되는 대로 이 자리에 코드가 나타납니다.
          </>
        ) : (
          <>
            이체를 마치면 보통 <b>{USUAL_MINUTES}</b> 안에 확인되어, 이 자리에 코드가 바로 나타납니다.
          </>
        )}
      </p>
      <p className="pz-wait-meta">
        <span className="pz-wait-dot" aria-hidden="true" />
        신청한 지 {clock(now - since)}
        {ago !== null && <> · {ago < 2 ? "방금" : `${ago}초 전`} 확인함</>}
      </p>
    </div>
  );
};

/** 리포트 코드를 이 기기에 넣고 리포트 칸에 알린다 */
const keepReportCode = (code) => {
  saveReportCode(code);
  window.dispatchEvent(new Event(REPORT_PASS_EVENT));
};

const bankLine = BUSINESS.bank.account
  ? `${BUSINESS.bank.name} ${BUSINESS.bank.account} · 예금주 ${BUSINESS.bank.holder}`
  : "(입금 계좌를 아직 넣지 않았습니다)";

/**
 * 이용권 신청 칸. 입금자 이름을 넣고 신청하면 계좌와 금액을 보여 주고,
 * 입금이 확인되면 이 자리에 코드가 나타난다(이 기기에는 바로 넣어 둔다).
 * @param {object} p
 * @param {import("react").ReactNode} p.manual 서버가 화면 신청을 받지 않을 때 보여 줄 안내
 * @param {string} [p.plan] 상품(basic: 상담 이용권, report: 신년운세 리포트). 주문과 코드를 상품마다 따로 둔다.
 * @param {(code: string) => void} [p.onClose] 발급된 뒤 "돌아가기"를 눌렀을 때. 발급된 코드를 넘긴다.
 * @param {string} [p.closeLabel] 그 단추의 글
 * @param {boolean} [p.fresh] 하나 더 사려고 연 것인지. 그러면 이미 발급까지 끝난 앞 주문은 접고 신청 칸부터 보여 준다(입금을 기다리는 주문은 그대로 잇는다).
 */
const BuyBox = ({ manual, plan: planKey = DEFAULT_PASS_PLAN, onClose = closeInfo, closeLabel, fresh = false }) => {
  const plan = PASS_PLANS[planKey];
  const report = plan.kind === "report";
  // checking: 확인 중 · manual: 화면 신청을 받지 않는 서버 · form: 신청 전 · order: 주문이 있음 · retry: 주문은 있는데 상태를 못 불러옴
  const [mode, setMode] = useState("checking");
  const [order, setOrder] = useState(null); // 서버가 알려 준 주문 상태
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // 발급된 코드와 이 기기의 관계. this: 이 코드를 쓰는 중 · other: 다른 이용권을 쓰는 중 · none: 넣은 코드가 없음
  const [device, setDevice] = useState("none");
  const [copied, setCopied] = useState(false);
  const [lastCheck, setLastCheck] = useState(null); // 서버에서 주문 상태를 마지막으로 받아 온 때
  const alive = useRef(true);
  const startFresh = useRef(fresh); // 처음 열 때 한 번만 본다
  const missing = useRef(0); // 서버가 "그런 주문 없음"이라고 연달아 답한 횟수
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const putOnDevice = useCallback((code) => {
    savePassCode(code);
    window.dispatchEvent(new Event(PASS_EVENT));
    setDevice("this");
  }, []);

  // 발급된 코드는 처음 확인한 그때 한 번만 이 기기에 넣는다.
  // (손님이 나중에 코드를 지웠는데 이 화면을 다시 열었다고 도로 넣지 않는다.)
  // 이미 쓰고 있는 다른 이용권이 있으면 덮어쓰지 않는다. 다 썼거나 기한이 지난 이용권이면 새 코드로 바꾼다.
  // 리포트 코드는 따로 두고, 방금 산 리포트를 바로 펼치게 새 코드로 바꾼다(앞의 코드도 화면에 적어 둔 코드로 다시 열 수 있다).
  const settle = useCallback(async (next) => {
    setOrder(next);
    setMode("order");
    if (next.status !== "paid" || !next.code) return;
    const isFirst = () => {
      const saved = loadOrder(planKey);
      return !!saved && saved.id === next.id && !saved.seen;
    };
    if (report) {
      if (isFirst()) {
        saveOrder({ ...loadOrder(planKey), seen: true }, planKey);
        keepReportCode(next.code);
      }
      return;
    }
    const held = loadPassCode();
    const dead = isFirst() && !!held && held !== next.code && !(await passUsable(held));
    // 기다리는 사이 이 화면을 닫았어도 "한 번 넣어 두기"는 끝낸다(화면 상태만 건드리지 않는다)
    let mine = loadPassCode();
    if (dead && mine === held) mine = null;
    if (isFirst()) {
      saveOrder({ ...loadOrder(planKey), seen: true }, planKey);
      if (!mine) {
        savePassCode(next.code);
        window.dispatchEvent(new Event(PASS_EVENT));
        mine = next.code;
      }
    }
    if (!alive.current) return;
    setDevice(mine === next.code ? "this" : mine ? "other" : "none");
  }, [planKey, report]);

  const refresh = useCallback(async () => {
    const saved = loadOrder(planKey);
    if (!saved) return;
    const out = await fetchOrder(saved).catch(() => null);
    // 기다리는 사이 취소했거나 새로 신청했으면 늦게 온 응답은 버린다
    if (!alive.current || loadOrder(planKey)?.id !== saved.id) return;
    if (out?.order) {
      missing.current = 0;
      setLastCheck(Date.now());
      return settle(out.order);
    }
    if (out?.error?.code === "no_order" && ++missing.current >= 2) {
      // 서버가 두 번 연달아 모르는 주문이라고 하면 처음부터 다시 신청하게 한다
      missing.current = 0;
      saveOrder(null, planKey);
      setOrder(null);
      return setMode("form");
    }
    // 상태를 불러오지 못했다. 주문은 그대로 두고 계속 다시 확인한다.
    setMode((m) => (m === "checking" ? "retry" : m));
  }, [settle, planKey]);

  // 처음: 진행 중인 주문이 있으면 그 상태를, 없으면 이 서버가 신청을 받는지 확인한다
  useEffect(() => {
    let stop = false;
    track("buy"); // 이용권 안내를 열어 봤다
    (async () => {
      const open = await ordersOpen().catch(() => false);
      if (stop) return;
      if (!open) return setMode("manual");
      // 발급된 코드를 이미 한 번 보여 준(seen) 앞 주문: 그 코드가 이 기기에 들어 있으면 접고 신청 칸부터 보여 준다.
      // (다시 신청하려고 열 때마다 앞의 코드가 또 나오지 않게.) 이 기기에 넣지 못한 코드면 적어 둘 수 있게 그대로 보여 준다.
      // 하나 더 사려고 연 것(fresh)이면 그것도 접는다.
      const done = loadOrder(planKey);
      if (done?.seen) {
        const code = startFresh.current ? null : (await fetchOrder(done).catch(() => null))?.order?.code;
        if (stop) return;
        const held = !!code && (report ? loadReportCodes().includes(code) : loadPassCode() === code);
        if ((startFresh.current || held) && loadOrder(planKey)?.id === done.id) saveOrder(null, planKey);
      }
      startFresh.current = false;
      if (loadOrder(planKey)) await refresh();
      if (!stop && !loadOrder(planKey)) setMode("form");
    })();
    return () => {
      stop = true;
    };
  }, [refresh, planKey, report]);

  // 입금을 기다리는 동안 몇 초마다 확인한다(화면을 보고 있을 때만)
  const waiting = mode === "retry" || (mode === "order" && order?.status === "waiting");
  useEffect(() => {
    if (!waiting) return;
    const tick = () => !document.hidden && refresh();
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [waiting, refresh]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const out = await createOrder(name, planKey);
      if (out.order?.key) {
        saveOrder(out.order, planKey);
        setName("");
        settle(out.order);
      } else setMessage(out.error?.message ?? "신청하지 못했습니다. 잠시 뒤에 다시 해 주세요.");
    } catch {
      setMessage("신청하지 못했습니다. 잠시 뒤에 다시 해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    saveOrder(null, planKey);
    setOrder(null);
    setMessage("");
    setCopied(false);
    setMode("form");
  };
  const cancel = async () => {
    const saved = loadOrder(planKey);
    if (!saved) return reset();
    setBusy(true);
    const out = await cancelOrder(saved).catch(() => null);
    setBusy(false);
    if (!alive.current) return;
    // 취소를 누르는 사이 입금이 확인됐으면 취소되지 않는다. 발급된 코드를 그대로 보여 준다.
    if (out?.order && out.order.status !== "canceled") return settle(out.order);
    if (out?.order || out?.error?.code === "no_order") return reset();
    setMessage("취소하지 못했습니다. 잠시 뒤에 다시 해 주세요.");
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(order.code);
      setCopied(true);
      setMessage("");
    } catch {
      setCopied(false);
      setMessage("복사하지 못했습니다. 코드를 직접 적어 두세요.");
    }
  };

  if (mode === "checking") return <p className="pz-fine" role="status">구매 방법을 확인하고 있습니다…</p>;
  if (mode === "manual") return manual;
  if (mode === "retry")
    return (
      <div className="pz-order">
        <p className="pz-order-wait" role="status">
          신청 내역을 불러오지 못했습니다. 다시 확인하고 있습니다. 신청은 그대로 남아 있습니다.
        </p>
      </div>
    );

  if (mode === "form")
    return (
      <form className="pz-order" onSubmit={submit}>
        <ol className="pz-steps">
          <li>이름을 적고 신청하면 입금할 때 쓸 이름(적은 이름 뒤에 숫자 두 자리)을 알려 드립니다.</li>
          <li>안내하는 계좌로, 보내는 사람 이름을 그 이름으로 바꿔 {plan.name} 값 {formatWon(plan.price)}을 보냅니다.</li>
          <li>
            {report
              ? "입금이 확인되면 이 화면에 리포트 코드가 나타나고, 이 기기에서는 바로 리포트를 펼칠 수 있습니다."
              : "입금이 확인되면 이 화면에 이용권 코드가 나타나고, 이 기기에서는 바로 쓸 수 있습니다."}
          </li>
        </ol>
        <div className="pz-form">
          <label htmlFor={`pz-depositor-${planKey}`}>이름</label>
          <div className="pz-row">
            <input
              id={`pz-depositor-${planKey}`}
              className="pz-input is-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 홍길동"
              autoComplete="off"
              maxLength={5}
              aria-invalid={message ? true : undefined}
              aria-describedby={message ? "pz-order-error" : undefined}
            />
            <button type="submit" className="pz-apply" disabled={busy || name.trim().length < 2}>
              {busy ? "신청 중" : "신청하기"}
            </button>
          </div>
          {message && (
            <p className="pz-error" id="pz-order-error" role="alert">
              {message}
            </p>
          )}
          <p className="pz-fine">이름은 입금을 확인하는 데만 씁니다. 연락처는 받지 않습니다.</p>
        </div>
      </form>
    );

  if (order.status === "paid")
    return (
      <div className="pz-order is-paid" role="status">
        <p className="pz-order-head">
          <b>{report ? "리포트 코드가 발급되었습니다" : "이용권이 발급되었습니다"}</b>
          <span>주문번호 {order.id}</span>
        </p>
        <p className="pz-code">{order.code}</p>
        <div className="pz-order-actions">
          <button type="button" className="pz-apply" onClick={copy}>
            {copied ? "복사했습니다" : "코드 복사"}
          </button>
          <button type="button" className="pz-cta" 
            onClick={() => {
              if (report) keepReportCode(order.code);
              onClose(order.code);
            }}
          >
            {closeLabel ?? (report ? "리포트 펼치러 가기" : "상담으로 돌아가기")}
          </button>
        </div>
        {message && (
          <p className="pz-error" role="alert">
            {message}
          </p>
        )}
        <p>
          {report
            ? "이 코드로 리포트를 펼칩니다. 다른 기기에서 열거나 나중에 다시 보려면 이 코드를 적어 두세요. 코드는 처음 리포트를 만든 사주 하나에 쓰입니다."
            : device === "this"
            ? "이 기기에는 이미 넣어 두었습니다. 다른 기기에서도 쓰려면 이 코드를 적어 두세요."
            : device === "other"
              ? "이 기기에는 쓰고 있는 다른 이용권이 있어 그대로 두었습니다. 이 코드를 적어 두었다가, 상담 칸에서 지금 이용권을 지운 뒤 넣어 주세요."
              : "이 기기에는 넣어 둔 이용권이 없습니다. 아래를 누르면 이 코드를 이 기기에서 씁니다."}
        </p>
        {!report && device === "none" && (
          <button type="button" className="pz-apply" onClick={() => putOnDevice(order.code)}>
            이 기기에서 쓰기
          </button>
        )}
        <div className="pz-order-actions">
          <button type="button" className="pz-apply" onClick={reset}>
            {report ? "다른 사람 것 하나 더 신청하기" : "하나 더 신청하기"}
          </button>
        </div>
        <p className="pz-fine">하나 더 신청하면 이 안내는 닫힙니다. 위 코드를 먼저 적어 두세요.</p>
      </div>
    );

  if (order.status === "waiting")
    return (
      <div className="pz-order">
        <p className="pz-order-head">
          <b>입금을 기다리고 있습니다</b>
          <span>주문번호 {order.id}</span>
        </p>
        <dl className="pz-dl">
          <dt>상품</dt>
          <dd>{planName(order.plan ?? planKey)}</dd>
          <dt>보낼 곳</dt>
          <dd>{bankLine}</dd>
          <dt>금액</dt>
          <dd>{formatWon(order.amount)}</dd>
          <dt>보내는 사람 이름</dt>
          <dd>
            <b className="pz-order-name">{order.depositor}</b>
          </dd>
          <dt>입금 기한</dt>
          <dd>{orderDeadline(order.expiresAt)}까지</dd>
        </dl>
        <WaitStatus order={order} lastCheck={lastCheck} />
        <p className="pz-fine">
          이체할 때 "받는 분에게 표시"(보내는 사람 이름)를 꼭 <b>{order.depositor}</b>
          {eulo(order.depositor)} 바꿔 주세요. 숫자까지 같아야 자동으로 확인됩니다.
          이름을 바꾸지 못하고 보냈다면 확인이 늦어질 수 있습니다. 이 화면을 닫아도 같은 기기로 다시 들어오면 이어서 볼 수 있습니다.
        </p>
        {message && (
          <p className="pz-error" role="alert">
            {message}
          </p>
        )}
        <button type="button" className="pz-link" onClick={cancel} disabled={busy}>
          신청 취소
        </button>
      </div>
    );

  // 기한이 지났거나 취소된 주문
  return (
    <div className="pz-order">
      <p className="pz-order-head">
        <b>{order.status === "expired" ? "입금 기한이 지났습니다" : "취소된 신청입니다"}</b>
        <span>주문번호 {order.id}</span>
      </p>
      {order.status === "expired" && <p>이미 입금하셨다면 주문번호를 알려 주세요. 확인한 뒤 발급해 드립니다.</p>}
      <button type="button" className="pz-apply" onClick={reset}>
        다시 신청하기
      </button>
    </div>
  );
};

export default BuyBox;
