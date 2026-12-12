import { useEffect, useRef, useState } from "react";
import { toReadingRequest } from "../saju/readingRequest.js";
import { todayKst } from "../saju/report.js";
import { sajuYearOf } from "../saju/almanac.js";
import { yearGanji } from "../saju/chart.js";
import { Cited, SourceList } from "./Reading.jsx";
import "./motion/cosmos.css";

// 한 해 리포트: 그해 총평과 달마다의 흐름.
// 달의 기간과 간지는 서버가 계산해 돌려준 값(flow)을 그대로 보여 주고, 글만 모델이 쓴 것을 쓴다.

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

export default function YearReport({ chart }) {
  const [state, setState] = useState({ status: "idle" });
  const seq = useRef(0);
  const today = todayKst();
  const year = defaultReportYear(today);
  const yg = yearGanji(year);

  // 화면을 떠난 뒤 도착한 응답은 버린다
  useEffect(() => () => void seq.current++, []);

  const request = async () => {
    const mine = ++seq.current;
    setState({ status: "loading" });
    let next;
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chart: toReadingRequest(chart, today), year }),
      });
      const data = await res.json().catch(() => null);
      next =
        res.ok && data?.ok
          ? { status: "done", ...data }
          : { status: "error", message: data?.error?.message || "리포트를 가져오지 못했습니다." };
    } catch {
      next = { status: "error", message: "리포트 서버에 연결하지 못했습니다." };
    }
    if (mine === seq.current) setState(next);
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
              {state.status === "error" && (
                <p role="alert" className="text-sm text-red-300 bg-red-950/40 border border-red-900/50 rounded-lg p-3">
                  {state.message}
                </p>
              )}
              <button type="button" onClick={request} className="cz-cta">
                {state.status === "error" ? "다시 시도" : `${year}년 리포트 펼치기`}
              </button>
              <p className="rz-fine">
                리포트의 글은 위 규칙 안에서 생성형 AI(Claude)가 씁니다. 누르면 사주 여덟 글자·성별·현재 대운·나이대가 서버를 거쳐
                Anthropic으로 전송됩니다. 이름과 생년월일·출생 시각 자체는 보내지 않습니다. 준비 중인 기능의 미리보기입니다.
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
