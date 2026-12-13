import { useEffect, useRef, useState } from "react";
import { toReadingRequest } from "../saju/readingRequest.js";
import { todayKst } from "../saju/report.js";
import { sajuYearOf } from "../saju/almanac.js";
import { yearGanji } from "../saju/chart.js";
import { PASS_PLANS, REPORT_PASS_PLAN, normalizePassCode, formatWon, planSale, saleText } from "../data/passPlans.js";
import { loadReportCode, loadReportCodes, saveReportCode, passHeaders, REPORT_PASS_EVENT } from "../saju/passClient.js";
import { goTo } from "../pages/route.js";
import { Cited, SourceList } from "./Reading.jsx";
import BuyBox from "./BuyBox.jsx";
import YearGather, { GATHER_STEPS as STEPS } from "./YearGather.jsx";
import { ELEMENT_HEX } from "./motion/shared.js";
import { BRANCH_EL, BRANCH_HANJA, MONTH_FACE, STEM_EL, STEM_HANJA } from "./motion/monthScene.js";
import "./motion/cosmos.css";
import "./pass.css";

// 한 해 리포트(신년운세 리포트, 유료): 그해 총평과 달마다의 흐름.
// 달의 기간과 간지는 서버가 계산해 돌려준 값(flow)을 그대로 보여 주고, 글만 모델이 쓴 것을 쓴다.
// 리포트 코드(이 기기에 따로 저장)가 있어야 펼친다. 개발용 미리보기(REPORT_PREVIEW=1)는 코드 없이 펼친다.
const plan = PASS_PLANS[REPORT_PASS_PLAN];

const hanja = (g) => STEM_HANJA[g.stem] + BRANCH_HANJA[g.branch];
const TONE_CLASS = { 순조: "is-good", 보통: "is-even", 주의: "is-care" };

const RULES = [
  ["一", "달의 글자와 기간은 계산값입니다", "절기가 바뀌는 날을 기준으로 달을 나누고, 그 달의 글자가 내 사주와 맺는 관계를 계산합니다."],
  ["二", "달마다 그 달에만 있는 관계에서 출발합니다", "뚜렷한 관계가 없는 달은 평이한 달이라고 적습니다."],
  ["三", "달의 풀이가 어디에 기대는지 밝힙니다", "달을 그 달의 글자와 계절로 읽는 것은 청나라 초 책 《명리약언》의 원리입니다. 옛 책이 달마다의 풀이를 적어 둔 것은 아니어서, 그 원리로 새로 읽습니다."],
];

// 무늬 조각의 자리·빠르기: 달과 조각 번호로 정해 다시 그려도 같은 자리에 놓인다
const scatter = (seed, k) => {
  const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

const md = (iso) => `${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}`;
const pad = (n) => String(n).padStart(2, "0");

/** 지금 권하는 해: 새해 입춘이 가까우면(11월부터) 새해, 아니면 지금 지나는 해 */
export function defaultReportYear(today = todayKst()) {
  const y = sajuYearOf(`${today.year}-${pad(today.month)}-${pad(today.day)}`);
  return today.month >= 11 || today.year > y ? y + 1 : y;
}

const Wait = ({ pillars, year }) => {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const id = setInterval(() => setSec(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(id);
  }, []);
  const active = STEPS.reduce((acc, [t], i) => (sec >= t ? i : acc), 0);
  return (
    <div className="rz-wait">
      <YearGather pillars={pillars} year={year} />
      <ol className="rz-steps" role="status" aria-live="polite">
        {STEPS.map(([, label], i) => (
          <li key={label} className={i < active ? "is-done" : i === active ? "is-active" : ""}>
            <span className="rz-dot" />
            {label}
          </li>
        ))}
      </ol>
      <div className="rz-bar" aria-hidden="true">
        <span style={{ transform: `scaleX(${Math.min(0.96, 1 - Math.exp(-sec / 18))})` }} />
      </div>
      <p className="cz-monoline text-center">{sec}초 · 보통 40초 안팎 걸립니다. 화면을 그대로 두세요.</p>
    </div>
  );
};

/** 한눈에 보는 흐름: 달마다 한 칸, 누르면 그 달로 간다 */
const Strip = ({ months, tones, nowIndex }) => (
  <nav className="yr-strip" aria-label="달별 흐름 한눈에 보기">
    <ol style={{ "--yr-n": months.length }}>
      {months.map((m) => (
        <li key={m.index}>
          <a
            href={`#yr-month-${m.index}`}
            className={`${TONE_CLASS[tones[m.index]]}${m.index === nowIndex ? " is-now" : ""}`}
            aria-label={`${md(m.from)}부터 ${md(m.until)}까지, ${tones[m.index]}`}
          >
            <i aria-hidden="true" />
            <span>{Number(m.from.slice(5, 7))}월</span>
          </a>
        </li>
      ))}
    </ol>
    <p className="yr-legend">
      <span className="is-good"><i />순조</span>
      <span className="is-even"><i />보통</span>
      <span className="is-care"><i />살필 달</span>
      <em>달은 절기가 바뀌는 날에 시작합니다</em>
    </p>
  </nav>
);

/** 화면에 들어온 동안만 무늬를 움직이고, 처음 들어올 때 한 번 떠오르게 한다 */
function useInView() {
  const ref = useRef(null);
  const [view, setView] = useState({ live: false, seen: false });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return setView({ live: true, seen: true });
    const io = new IntersectionObserver(([e]) => setView((v) => ({ live: e.isIntersecting, seen: v.seen || e.isIntersecting })), { rootMargin: "60px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, view];
}

/** 그 달의 글자가 내 사주와 맺는 관계(계산값)를 짧은 표로 */
const Facts = ({ month }) => {
  // 기둥마다 한 칸: "월주와 천간합·육해". 부딪히는 관계가 하나라도 있으면 살필 색, 합만 있으면 순한 색
  const rel = (month.relations ?? []).map((r) => {
    const names = [...r.stem.map((n) => (n === "같은 글자" ? "천간이 같은 글자" : n)), ...r.branch.map((n) => (n.startsWith("같은 글자") ? `지지가 ${n}` : n))];
    const care = names.some((n) => /충|형|해|원진/.test(n));
    return { text: `${r.pillar}와 ${names.join("·")}`, tone: care ? "is-care" : names.some((n) => n.includes("합")) ? "is-good" : "" };
  });
  return (
    <ul className="yr-facts" aria-label="이 달의 글자가 내 사주와 맺는 관계(계산값)">
      {month.tenGod && (
        <li className="is-god">
          {month.tenGod.stem} · {month.tenGod.branch}
        </li>
      )}
      {(month.brings ?? []).map((e) => (
        <li key={e} className="is-new">
          사주에 없던 {e} 기운
        </li>
      ))}
      {rel.map((r) => (
        <li key={r.text} className={r.tone}>
          {r.text}
        </li>
      ))}
      {rel.length === 0 && <li>뚜렷한 관계 없음</li>}
    </ul>
  );
};

const Month = ({ month, item, sources, isNow, count }) => {
  const [ref, view] = useInView();
  const face = MONTH_FACE[month.branch];
  const style = { "--m-a": ELEMENT_HEX[BRANCH_EL[month.branch]], "--m-b": ELEMENT_HEX[STEM_EL[month.stem]] };
  return (
    <article
      ref={ref}
      id={`yr-month-${month.index}`}
      data-cosmos-item={`month:${month.stem}${month.branch}`}
      className={`yr-m scroll-mt-20 ${TONE_CLASS[item.tone]}${isNow ? " is-now" : ""}${view.live ? " is-live" : ""}${view.seen ? " is-seen" : ""}`}
      style={style}
    >
      <div className={`yr-fx fx-${face.fx}`} aria-hidden="true">
        {Array.from({ length: face.n }, (_, k) => (
          <i
            key={k}
            style={{
              "--x": `${(scatter(month.index, k) * 100).toFixed(1)}%`,
              "--y": `${(scatter(month.index + 31, k) * 100).toFixed(1)}%`,
              "--d": `${(-scatter(month.index + 7, k) * 9).toFixed(2)}s`,
              "--t": `${(5 + scatter(month.index + 13, k) * 6).toFixed(2)}s`,
              "--s": (0.6 + scatter(month.index + 19, k) * 0.9).toFixed(2),
              "--k": k,
            }}
          />
        ))}
      </div>
      <span className="yr-wm" lang="zh" aria-hidden="true">
        {BRANCH_HANJA[month.branch]}
      </span>
      <header className="yr-m-head">
        <p className="yr-ganji" lang="zh" title={`${month.stem}${month.branch}월`}>
          <b>{STEM_HANJA[month.stem]}</b>
          <i>{BRANCH_HANJA[month.branch]}</i>
          <small>月</small>
        </p>
        <div className="yr-m-meta">
          <p className="yr-period">
            {md(month.from)}
            <span aria-hidden="true">—</span>
            <span className="sr-only">부터</span>
            {md(month.until)}
          </p>
          <p className="yr-season">
            <span lang="zh">{face.term}</span> {month.term}부터 · {face.season}
          </p>
        </div>
        <p className="yr-tags">
          {isNow && <span className="rz-now">NOW</span>}
          {month.lead && <span className="yr-lead">입춘 전</span>}
          <span className={`yr-tone ${TONE_CLASS[item.tone]}`}>{item.tone === "주의" ? "살필 달" : item.tone}</span>
          <span className="yr-no" aria-hidden="true">
            {pad(month.index)}
            <small>/{pad(count)}</small>
          </span>
        </p>
      </header>
      <Facts month={month} />
      <Cited item={item} sources={sources} className="rz-body" anchor="yr-source" />
    </article>
  );
};

// 다시 해도 소용없는 오류(코드를 지우거나 새로 사야 한다)
const FINAL_ERRORS = ["other_chart", "expired", "revoked", "used_up"];
// 코드 확인(GET)에서 쓸 수 없다고 나온 코드
const LOOK_TEXT = {
  expired: "이 코드는 쓸 수 있는 기간이 지났습니다.",
  revoked: "이 코드는 사용이 중지되었습니다.",
  used_up: "이 코드로는 리포트를 더 만들 수 없습니다.",
};

/** 확인 문구에 쓰는 태어난 때: "양력 1990년 5월 15일(음력 4월 21일) · 12시 30분 · 남자" */
export function describeBirth(chart) {
  const { solar, lunar, time, gender } = chart;
  const lunarText = lunar ? `(음력 ${lunar.isLeapMonth ? "윤" : ""}${lunar.month}월 ${lunar.day}일)` : "";
  const timeText = time ? `${time.hour}시 ${time.minute}분` : "태어난 시각 모름";
  return `양력 ${solar.year}년 ${solar.month}월 ${solar.day}일${lunarText} · ${timeText} · ${gender === "male" ? "남자" : "여자"}`;
}

/** 무엇을 받는지와 가격, 환불 안내(사기 전에 보여 준다) */
const Offer = ({ year }) => (
  <div className="pz-plan">
    <p className="pz-plan-name">{plan.name}</p>
    <p className="pz-plan-price">{formatWon(plan.price)}</p>
    {planSale(plan) && <p className="pz-plan-sale">{saleText(planSale(plan))}</p>}
    <ul>
      <li>{year}년 한 해의 총평과 달마다의 흐름(입춘 전이면 남은 달부터)</li>
      <li>한 사람의 사주 하나에 대한 리포트입니다. 코드는 처음 리포트를 만든 사주에 쓰입니다.</li>
      <li>만든 리포트는 같은 코드로 만든 날부터 {plan.days}일, 또는 그 해가 끝나는 날(다음 입춘 전날) 중 늦은 날까지 언제든 다시 열어 볼 수 있습니다.</li>
    </ul>
    <p className="pz-fine">
      부가세 포함. 리포트를 만들기 전에는 전액 환불하고, 만든 뒤에는 디지털 콘텐츠를 이미 받으신 것이라 환불하지 않습니다.{" "}
      <a href="/refund" onClick={goTo("/refund")}>
        환불 규정
      </a>
    </p>
  </div>
);

export default function YearReport({ chart }) {
  const [state, setState] = useState({ status: "idle" });
  const [code, setCode] = useState(loadReportCode); // 이 기기에 둔 리포트 코드
  const [value, setValue] = useState(""); // 코드 입력칸
  const [buying, setBuying] = useState(false);
  const [typing, setTyping] = useState(false); // 코드가 있는데 다른 코드를 넣으려는 중
  const seq = useRef(0);
  const today = todayKst();
  const year = defaultReportYear(today);
  const yg = yearGanji(year);
  const free = __REPORT_PREVIEW__;

  // 화면을 떠난 뒤 도착한 응답은 버린다
  useEffect(() => () => void seq.current++, []);

  // 신청 칸(이 화면이나 이용권 안내 화면)에서 방금 발급된 코드가 들어오면 바로 쓴다. 다른 탭에서 바꾼 것도 따라간다.
  useEffect(() => {
    // 코드가 바뀌었으면 앞 코드로 받은 안내(오류·확인)는 지운다. 새로 산 코드에 앞 코드의 오류가 붙어 보이지 않게.
    const sync = () => {
      setCode(loadReportCode());
      setState((s) => (s.status === "error" || s.status === "confirm" ? { status: "idle" } : s));
    };
    const onStorage = (e) => e.key === "saju_report_pass_v1" && sync();
    window.addEventListener(REPORT_PASS_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(REPORT_PASS_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  /** 서버의 오류 응답을 화면 상태로. 다시 해도 소용없는 오류(final)는 "다시 시도"를 보이지 않는다. */
  const failed = (mine, sent, error) => {
    // 서버가 모르는 코드·상담 코드는 이 기기에서 지운다(다시 넣게)
    if (sent && (error?.code === "unknown" || error?.code === "wrong_kind")) {
      saveReportCode(null);
      // 앞에 쓰던 코드가 있으면 그것으로 돌아간다(잘못 넣은 코드 때문에 산 리포트를 못 찾지 않게)
      const prev = loadReportCodes()[0] ?? null;
      if (prev) saveReportCode(prev);
      if (mine === seq.current) {
        setCode(prev);
        setTyping(!!prev);
      }
    }
    return { status: "error", code: error?.code, message: error?.message || "리포트를 가져오지 못했습니다.", final: FINAL_ERRORS.includes(error?.code) };
  };

  const post = (sent) =>
    fetch("/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...passHeaders(sent) },
      body: JSON.stringify({ chart: toReadingRequest(chart, today), year }),
    });

  /**
   * 이 기기에 둔 다른 리포트 코드 가운데 이 사주로 리포트를 만든 코드가 있으면 그 리포트를 가져온다.
   * (여러 사람 것을 샀을 때 사주를 바꿔 열어도 제 코드를 찾게.) 아직 리포트를 만들지 않은 코드는 쓰지 않고 spare 로만 알려 준다.
   * @returns {Promise<{hit: {code: string, data: object}|null, spare: string|null}>}
   */
  const fromOtherCode = async (except) => {
    let spare = null;
    for (const c of loadReportCodes()) {
      if (c === except) continue;
      try {
        const look = await (await fetch("/api/report", { headers: passHeaders(c) })).json();
        if (look?.ok && !look.pass?.bound && look.pass?.state === "ok") spare ??= c;
        if (!look?.ok || !look.pass?.bound) continue;
        const res = await post(c);
        const data = await res.json().catch(() => null);
        if (res.ok && data?.ok) return { hit: { code: c, data }, spare };
      } catch {
        // 다음 코드로
      }
    }
    return { hit: null, spare };
  };
  /** 찾았으면 그 코드를 지금 쓰는 코드로 바꾸고 리포트를 펼친다 */
  const switchTo = (mine, hit) => {
    if (mine !== seq.current) return;
    saveReportCode(hit.code);
    setCode(hit.code);
    setState({ status: "done", ...hit.data });
  };

  const request = async (sent) => {
    const mine = ++seq.current;
    setState({ status: "loading" });
    let next;
    try {
      const res = await post(sent);
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) next = { status: "done", ...data };
      else if (data) next = failed(mine, sent, data.error);
      else throw new Error("not_json"); // 중간 연결(Cloudflare 등)이 끊겨 서버의 답이 아닌 것이 왔다
    } catch {
      // 연결이 끊겨도 서버는 리포트를 마저 만들고 있을 수 있다. 만들어졌으면 다시 열 때 코드를 또 쓰지 않고 저장본이 나온다.
      next = sent
        ? { status: "error", lost: true, message: "연결이 끊겼습니다. 리포트가 아직 만들어지는 중일 수 있습니다. 1분쯤 뒤에 \"다시 열기\"를 누르면 코드를 다시 쓰지 않고 볼 수 있습니다." }
        : { status: "error", message: "리포트 서버에 연결하지 못했습니다." };
    }
    // 이 코드가 다른 사주의 것이면, 이 기기에 둔 다른 코드 가운데 이 사주의 것을 찾아 본다.
    // 없으면 아직 쓰지 않은 코드로 만들지 묻는다(새로 사게 하지 않는다).
    if (sent && next.code === "other_chart") {
      const { hit, spare } = await fromOtherCode(sent);
      if (hit) return switchTo(mine, hit);
      if (spare && mine === seq.current) {
        saveReportCode(spare);
        setCode(spare);
        next = { status: "confirm" };
      }
    }
    if (mine === seq.current) setState(next);
  };

  // 코드로 펼치기: 먼저 코드를 확인하고, 아직 리포트를 만들지 않은 코드면 어느 사주로 만드는지 확인을 받는다
  const open = async (sent) => {
    if (free) return request(null);
    const mine = ++seq.current;
    setState({ status: "checking" });
    let next;
    try {
      const res = await fetch("/api/report", { headers: passHeaders(sent) });
      const data = await res.json().catch(() => null);
      const p = data?.ok ? data.pass : null;
      if (!p) next = data ? failed(mine, sent, data.error) : { status: "error", message: "코드를 확인하지 못했습니다. 잠시 뒤에 다시 해 주세요." };
      else if (p.state === "expired" || p.state === "revoked" || (!p.bound && p.state !== "ok"))
        next = { status: "error", message: LOOK_TEXT[p.state] ?? LOOK_TEXT.used_up, final: true };
      else if (p.bound) {
        // 이미 만든 코드: 같은 사주면 저장본이, 다른 사주면 안내가 온다
        if (mine === seq.current) request(sent);
        return;
      } else {
        // 아직 쓰지 않은 코드: 이 사주의 리포트를 만든 다른 코드가 이 기기에 있으면 새 코드를 쓰지 않고 그것을 연다
        const { hit } = await fromOtherCode(sent);
        if (hit) return switchTo(mine, hit);
        next = { status: "confirm" };
      }
    } catch {
      next = { status: "error", message: "리포트 서버에 연결하지 못했습니다." };
    }
    if (mine === seq.current) setState(next);
  };

  const submitCode = (e) => {
    e.preventDefault();
    const typed = normalizePassCode(value);
    if (!typed) return setState({ status: "error", message: "코드 모양이 맞지 않습니다. SAJU-XXXXX-XXXXX 꼴인지 확인해 주세요." });
    saveReportCode(typed);
    setCode(typed);
    setValue("");
    setTyping(false);
    open(typed);
  };
  const forget = () => {
    saveReportCode(null);
    setCode(null);
    setTyping(false);
    setState({ status: "idle" });
  };
  // 신청 칸에서 "리포트 만들기"를 눌렀을 때: 칸을 닫고 바로 사주 확인으로 넘어간다
  const openIssued = (issued) => {
    setBuying(false);
    setTyping(false);
    setCode(issued);
    open(issued);
  };

  if (state.status !== "done") {
    const loading = state.status === "loading";
    const otherChart = state.status === "error" && state.code === "other_chart";
    return (
      <div className="cz-glass rz-gate">
        <div className="rz-gate-in">
          <p className="cz-eyebrow">
            <b>年運</b> / {year} {hanja(yg)}
          </p>
          <h3 className="rz-title">
            {year}년 한 해를,
            <br />
            <em>달마다</em> 짚어 드립니다.
          </h3>
          {loading ? (
            <Wait pillars={chart.pillars} year={year} />
          ) : (
            <>
              <ol className="rz-rules">
                {RULES.map(([n, title, sub]) => (
                  <li key={n}>
                    <b>{n}</b>
                    <div>
                      <p>{title}</p>
                      <span>{sub}</span>
                    </div>
                  </li>
                ))}
              </ol>
              {!free && <Offer year={year} />}
              {state.status === "error" && !otherChart && !buying && (
                <p role="alert" className="text-sm text-red-300 bg-red-950/40 border border-red-900/50 rounded-lg p-3">
                  {state.message}
                </p>
              )}
              {free ? (
                <button type="button" className="cz-cta" onClick={() => request(null)}>
                  {state.status === "error" ? "다시 시도" : "리포트 펼치기"}
                </button>
              ) : buying ? (
                // 신청하는 동안에는 신청 칸만 둔다. 발급된 뒤에도 닫을 때까지 둔다(발급된 코드를 적어 두게)
                <>
                  <BuyBox
                    plan={REPORT_PASS_PLAN}
                    fresh={buying === "more"}
                    onClose={openIssued}
                    closeLabel="이 사주로 리포트 만들기"
                    manual={
                      <p className="pz-note">
                        지금은 이 화면에서 신청을 받지 않습니다.{" "}
                        <a href="/pass" onClick={goTo("/pass")}>
                          이용권 안내
                        </a>
                        에서 구매 방법을 확인해 주세요.
                      </p>
                    }
                  />
                  <button type="button" className="pz-link" onClick={() => setBuying(false)}>
                    신청 칸 닫기
                  </button>
                </>
              ) : state.status === "checking" ? (
                <p className="pz-fine" role="status">
                  코드를 확인하고 있습니다…
                </p>
              ) : state.status === "confirm" ? (
                <div className="pz-order" role="group" aria-label="리포트를 만들 사주 확인">
                  <p>
                    <b className="pz-order-name">{describeBirth(chart)}</b> 사주로 만듭니다. 한 번 만들면 이 코드로 다른 사람의 리포트는 만들 수
                    없습니다.
                  </p>
                  <p className="pz-fine">쓸 코드 {code}</p>
                  <div className="pz-order-actions">
                    <button type="button" className="pz-cta" onClick={() => request(code)}>
                      만들기
                    </button>
                    <button type="button" className="pz-link" onClick={() => setState({ status: "idle" })}>
                      취소
                    </button>
                  </div>
                </div>
              ) : !code || typing ? (
                <>
                  <form className="pz-form" onSubmit={submitCode}>
                    <label htmlFor="yr-code">{code ? "이 사주의 리포트 코드를 넣어 주세요" : "리포트 코드가 있으신가요?"}</label>
                    <div className="pz-row">
                      <input
                        id="yr-code"
                        className="pz-input"
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                        placeholder="SAJU-XXXXX-XXXXX"
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        maxLength={24}
                      />
                      <button type="submit" className="pz-apply" disabled={!value.trim()}>
                        리포트 펼치기
                      </button>
                    </div>
                  </form>
                  {code ? (
                    <button
                      type="button"
                      className="pz-link"
                      onClick={() => {
                        setTyping(false);
                        setState({ status: "idle" });
                      }}
                    >
                      취소
                    </button>
                  ) : (
                    <button type="button" className="cz-cta" onClick={() => setBuying(true)}>
                      신청하기 · {formatWon(plan.price)}
                    </button>
                  )}
                </>
              ) : otherChart ? (
                // 이 기기의 코드가 다른 사주의 것: 잘못이 아니라 이 사주 것을 아직 안 산 것이다. 코드를 지우게 하지 않는다(그 리포트를 다시 열 코드다)
                <div className="pz-order" role="status">
                  <p>
                    <b className="pz-order-name">이 사주의 리포트는 아직 없습니다.</b>
                  </p>
                  <p>
                    넣어 둔 코드 {code}는 다른 사주의 리포트를 여는 코드입니다. 그 리포트는 그 사주를 다시 넣으면 그대로 열립니다.
                  </p>
                  <div className="pz-order-actions">
                    <button type="button" className="pz-cta" onClick={() => setBuying("more")}>
                      이 사주 리포트 신청하기 · {formatWon(plan.price)}
                    </button>
                    <button type="button" className="pz-apply" onClick={() => setTyping(true)}>
                      다른 코드 넣기
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="pz-line">
                    <b>리포트 코드</b>
                    <span>{code}</span>
                  </p>
                  {/* 다시 해도 소용없는 오류(final)면 펼치기 대신 새로 신청하게 한다 */}
                  {state.final ? (
                    <button type="button" className="cz-cta" onClick={() => setBuying("more")}>
                      새로 신청하기 · {formatWon(plan.price)}
                    </button>
                  ) : (
                    <button type="button" className="cz-cta" onClick={() => (state.lost ? request(code) : open(code))}>
                      {state.lost ? "다시 열기" : state.status === "error" ? "다시 시도" : "리포트 펼치기"}
                    </button>
                  )}
                  <div className="pz-order-actions">
                    <button type="button" className="pz-link" onClick={() => setTyping(true)}>
                      다른 코드 넣기
                    </button>
                    {!state.final && (
                      <button type="button" className="pz-link" onClick={() => setBuying("more")}>
                        다른 사람의 리포트 신청하기
                      </button>
                    )}
                    <button type="button" className="pz-link" onClick={forget}>
                      이 기기에서 코드 지우기
                    </button>
                  </div>
                </>
              )}
              <p className="rz-fine">
                리포트의 글은 위 규칙 안에서 생성형 AI(Claude)가 씁니다. 펼치면 사주 여덟 글자·성별·현재 대운·나이대가 서버를 거쳐
                Anthropic으로 전송됩니다. 이름과 생년월일·출생 시각 자체는 보내지 않습니다.
                {free && " 코드 없이 보는 미리보기입니다."}
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  const { flow, report, model, savedAt } = state;
  const iso = `${today.year}-${pad(today.month)}-${pad(today.day)}`;
  const nowIndex = flow.months.find((m) => m.from <= iso && iso <= m.until)?.index ?? null;
  const items = Object.fromEntries(report.months.map((m) => [m.index, m]));
  const tones = Object.fromEntries(report.months.map((m) => [m.index, m.tone]));

  return (
    <>
      <article className="rz-card rz-lead">
        <p className="rz-kicker">
          <b lang="zh">{hanja(flow)}</b> {flow.year}년 · {md(flow.from)} 입춘부터 이듬해 {md(flow.until)}까지
        </p>
        <Cited item={report.overview} sources={report.sources} className="rz-body" anchor="yr-source" />
      </article>

      <div className="rz-card">
        <p className="rz-kicker"><b>月</b> 한눈에 보는 흐름</p>
        <Strip months={flow.months} tones={tones} nowIndex={nowIndex} />
      </div>

      {/* 달 카드를 넘기는 동안 뒤의 입자 무대(Cosmos)가 보고 있는 달의 장면으로 바뀐다 */}
      <div className="yr-months" data-cosmos-group>
        {flow.months.map((m) => (
          <Month key={m.index} month={m} item={items[m.index]} sources={report.sources} isNow={m.index === nowIndex} count={flow.months.length} />
        ))}
      </div>

      <SourceList reading={report} model={model} savedAt={savedAt} anchor="yr-source" />
    </>
  );
}
