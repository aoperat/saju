import { useEffect, useRef, useState } from "react";
import { toReadingRequest } from "../saju/readingRequest.js";
import { todayKst } from "../saju/report.js";
import { sajuYearOf } from "../saju/almanac.js";
import { yearGanji } from "../saju/chart.js";
import { PASS_PLANS, REPORT_PASS_PLAN, normalizePassCode, formatWon } from "../data/passPlans.js";
import { loadReportCode, saveReportCode, passHeaders, REPORT_PASS_EVENT } from "../saju/passClient.js";
import { goTo } from "../pages/route.js";
import { Cited, SourceList } from "./Reading.jsx";
import BuyBox from "./BuyBox.jsx";
import "./motion/cosmos.css";
import "./pass.css";

// 한 해 리포트(신년운세 리포트, 유료): 그해 총평과 달마다의 흐름.
// 달의 기간과 간지는 서버가 계산해 돌려준 값(flow)을 그대로 보여 주고, 글만 모델이 쓴 것을 쓴다.
// 리포트 코드(이 기기에 따로 저장)가 있어야 펼친다. 개발용 미리보기(REPORT_PREVIEW=1)는 코드 없이 펼친다.
const plan = PASS_PLANS[REPORT_PASS_PLAN];

const STEM_HANJA = { 갑: "甲", 을: "乙", 병: "丙", 정: "丁", 무: "戊", 기: "己", 경: "庚", 신: "辛", 임: "壬", 계: "癸" };
const BRANCH_HANJA = { 자: "子", 축: "丑", 인: "寅", 묘: "卯", 진: "辰", 사: "巳", 오: "午", 미: "未", 신: "申", 유: "酉", 술: "戌", 해: "亥" };
const hanja = (g) => STEM_HANJA[g.stem] + BRANCH_HANJA[g.branch];
const TONE_CLASS = { 순조: "is-good", 보통: "is-even", 주의: "is-care" };

const RULES = [
  ["一", "달의 글자와 기간은 계산값입니다", "절기가 바뀌는 날을 기준으로 달을 나누고, 그 달의 글자가 내 사주와 맺는 관계를 계산합니다."],
  ["二", "달마다 그 달에만 있는 관계에서 출발합니다", "뚜렷한 관계가 없는 달은 평이한 달이라고 적습니다."],
  ["三", "옛 책이 말하지 않는 것은 그렇다고 밝힙니다", "옛 책은 달마다의 운을 따로 풀지 않습니다. 달의 풀이는 그해의 운을 보는 원리를 달에 넓혀 읽은 것입니다."],
];
const STEPS = [
  [0, "그해와 달의 글자를 세웁니다"],
  [6, "달마다 내 사주와 맺는 관계를 살핍니다"],
  [16, "달마다의 흐름을 씁니다"],
  [32, "근거 구절을 확인합니다"],
];

const md = (iso) => `${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}`;
const pad = (n) => String(n).padStart(2, "0");

/** 지금 권하는 해: 새해 입춘이 가까우면(11월부터) 새해, 아니면 지금 지나는 해 */
export function defaultReportYear(today = todayKst()) {
  const y = sajuYearOf(`${today.year}-${pad(today.month)}-${pad(today.day)}`);
  return today.month >= 11 || today.year > y ? y + 1 : y;
}

const Wait = () => {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const id = setInterval(() => setSec(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(id);
  }, []);
  const active = STEPS.reduce((acc, [t], i) => (sec >= t ? i : acc), 0);
  return (
    <div className="rz-wait" role="status" aria-live="polite">
      <ol className="rz-steps">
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

const Month = ({ month, item, sources, isNow }) => (
  <article id={`yr-month-${month.index}`} className={`yr-month scroll-mt-20${isNow ? " is-now" : ""}`}>
    <header>
      <p className="yr-period">
        {md(month.from)}
        <span aria-hidden="true">—</span>
        <span className="sr-only">부터</span>
        {md(month.until)}
      </p>
      <p className="yr-ganji" lang="zh" title={`${month.stem}${month.branch}월`}>
        {hanja(month)}月
      </p>
      <p className="yr-tags">
        <span className={`yr-tone ${TONE_CLASS[item.tone]}`}>{item.tone === "주의" ? "살필 달" : item.tone}</span>
        {isNow && <span className="rz-now">NOW</span>}
        {month.lead && <span className="yr-lead">입춘 전</span>}
      </p>
    </header>
    <Cited item={item} sources={sources} className="rz-body" anchor="yr-source" />
  </article>
);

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
  const seq = useRef(0);
  const today = todayKst();
  const year = defaultReportYear(today);
  const yg = yearGanji(year);
  const free = __REPORT_PREVIEW__;

  // 화면을 떠난 뒤 도착한 응답은 버린다
  useEffect(() => () => void seq.current++, []);

  // 신청 칸(이 화면이나 이용권 안내 화면)에서 방금 발급된 코드가 들어오면 바로 쓴다. 다른 탭에서 바꾼 것도 따라간다.
  useEffect(() => {
    const sync = () => setCode(loadReportCode());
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
      if (mine === seq.current) setCode(null);
    }
    return { status: "error", message: error?.message || "리포트를 가져오지 못했습니다.", final: FINAL_ERRORS.includes(error?.code) };
  };

  const request = async (sent) => {
    const mine = ++seq.current;
    setState({ status: "loading" });
    let next;
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...passHeaders(sent) },
        body: JSON.stringify({ chart: toReadingRequest(chart, today), year }),
      });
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
      } else next = { status: "confirm" };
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
    open(typed);
  };
  const forget = () => {
    saveReportCode(null);
    setCode(null);
    setState({ status: "idle" });
  };

  if (state.status !== "done") {
    const loading = state.status === "loading";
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
            <Wait />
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
              {state.status === "error" && (
                <p role="alert" className="text-sm text-red-300 bg-red-950/40 border border-red-900/50 rounded-lg p-3">
                  {state.message}
                </p>
              )}
              {free || code ? (
                <>
                  {!free && (
                    <p className="pz-line">
                      <b>리포트 코드</b>
                      <span>{code}</span>
                    </p>
                  )}
                  {state.status === "checking" ? (
                    <p className="pz-fine" role="status">
                      코드를 확인하고 있습니다…
                    </p>
                  ) : state.status === "confirm" ? (
                    <div className="pz-order" role="group" aria-label="리포트를 만들 사주 확인">
                      <p>
                        <b className="pz-order-name">{describeBirth(chart)}</b> 사주로 만듭니다. 한 번 만들면 이 코드로 다른 사람의 리포트는 만들 수
                        없습니다.
                      </p>
                      <div className="pz-order-actions">
                        <button type="button" className="pz-cta" onClick={() => request(code)}>
                          만들기
                        </button>
                        <button type="button" className="pz-link" onClick={() => setState({ status: "idle" })}>
                          취소
                        </button>
                      </div>
                    </div>
                  ) : state.final ? (
                    // 다시 해도 소용없는 오류: 코드를 지우거나 새로 산다
                    <div className="pz-order-actions">
                      <button type="button" className="pz-apply" onClick={forget}>
                        이 기기에서 코드 지우기
                      </button>
                      <button type="button" className="pz-apply" onClick={() => setBuying(true)}>
                        다른 리포트 신청하기
                      </button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => (free ? request(null) : state.lost ? request(code) : open(code))} className="cz-cta">
                      {state.lost ? "다시 열기" : state.status === "error" ? "다시 시도" : "리포트 펼치기"}
                    </button>
                  )}
                  {!free && !state.final && (
                    <button type="button" className="pz-link" onClick={forget}>
                      이 기기에서 코드 지우기
                    </button>
                  )}
                </>
              ) : (
                <>
                  <form className="pz-form" onSubmit={submitCode}>
                    <label htmlFor="yr-code">리포트 코드가 있으신가요?</label>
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
                </>
              )}
              {/* 신청 칸은 코드가 발급된 뒤에도 닫을 때까지 둔다(발급된 코드를 적어 두게) */}
              {!free &&
                (buying ? (
                  <BuyBox
                    plan={REPORT_PASS_PLAN}
                    onClose={() => setBuying(false)}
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
                ) : code ? (
                  !state.final && (
                    <button type="button" className="pz-link" onClick={() => setBuying(true)}>
                      다른 사람의 리포트 신청하기
                    </button>
                  )
                ) : (
                  <button type="button" className="cz-cta" onClick={() => setBuying(true)}>
                    신청하기 · {formatWon(plan.price)}
                  </button>
                ))}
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

      <div className="rz-card yr-months">
        {flow.months.map((m) => (
          <Month key={m.index} month={m} item={items[m.index]} sources={report.sources} isNow={m.index === nowIndex} />
        ))}
      </div>

      <SourceList reading={report} model={model} savedAt={savedAt} anchor="yr-source" />
    </>
  );
}
