import React, { useState, useEffect, useRef, useMemo } from "react";
import { computeChart, bornInSummerTime, SUPPORTED_YEARS } from "./saju/chart.js";
import { buildReport, formToInput, todayKst } from "./saju/report.js";
import { toReadingRequest } from "./saju/readingRequest.js";
import { track } from "./saju/trackClient.js";
import { SALES_OPEN } from "./data/business.js";
import ProductRecommendation from "./components/ProductRecommendation.jsx";
import ChartDetails from "./components/ChartDetails.jsx";
import Consult from "./components/Consult.jsx";
import YearReport from "./components/YearReport.jsx";
import { ReadingGate, Cited, SourceList } from "./components/Reading.jsx";
import LoadingRitual from "./components/motion/LoadingRitual.jsx";
import SajuPillars from "./components/motion/SajuPillars.jsx";
import ElementFlow from "./components/motion/ElementFlow.jsx";
import DaeunTimeline from "./components/motion/DaeunTimeline.jsx";
import HomeHero, { IntroFade, IntroScrim } from "./components/motion/HomeHero.jsx";
import DayMasterHero from "./components/motion/DayMasterHero.jsx";
import ScrollProgress from "./components/motion/ScrollProgress.jsx";
import CountUp from "./components/motion/CountUp.jsx";
import Cosmos from "./components/motion/Cosmos.jsx";
import { useRevealChildren, ELEMENT_HEX } from "./components/motion/shared.js";

// 물건 추천(쿠팡 파트너스) 영역 표시 여부. 다시 보이게 하려면 true 로 바꾼다.
const SHOW_SHOP = false;

// 네 기둥이 모두 자리에 꽂히는 연출을 보여주기 위한 계산 장면 길이
const MIN_LOADING_MS = 4400;

// 기록은 사용자가 켰을 때만, 이 기기(localStorage)에만 남긴다.
// 예전 키(saju_analysis_history)의 기록은 부정확한 옛 계산식 결과라 읽지 않는다.
const STORAGE_KEY = "saju_history_v2";

const EMPTY_FORM = {
  year: "",
  month: "",
  day: "",
  time: "",
  timeUnknown: false,
  gender: "남",
  calendarType: "양력",
  isLeapMonth: false,
};

const formKey = (f) =>
  [f.calendarType, f.isLeapMonth ? "윤" : "", f.year, f.month, f.day, f.timeUnknown ? "모름" : f.time, f.gender].join("_");

const loadHistory = () => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
};

const writeHistory = (list) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // 저장소를 쓸 수 없으면 기록 없이 계속한다
  }
  return list;
};

// 입력값(과 받아 둔 풀이)을 최대 10개까지 저장
const saveToHistory = (formData, reading = null) => {
  const key = formKey(formData);
  const rest = loadHistory().filter((item) => item.key !== key);
  return writeHistory(
    [{ key, formData, reading, savedAt: new Date().toISOString() }, ...rest].slice(0, 10)
  );
};

const YEARS = Array.from(
  { length: SUPPORTED_YEARS.max - SUPPORTED_YEARS.min + 1 },
  (_, i) => SUPPORTED_YEARS.max - i
);

// --- 메인 앱 컴포넌트 ---
const App = () => {
  const [view, setView] = useState("home");
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState(null);
  const [keepHistory, setKeepHistory] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [pendingSaju, setPendingSaju] = useState(null);
  // 풀이 상태: idle | loading | done | error
  const [reading, setReading] = useState({ status: "idle" });
  const [history, setHistory] = useState([]);
  const reportRef = useRef(null);
  const readingSeq = useRef(0);
  // 풀이를 기다리는 사이에 바뀐 설정을 반영하려고 최신 값을 따로 들고 있는다
  const keepHistoryRef = useRef(false);
  keepHistoryRef.current = keepHistory;

  // 결과 화면의 카드들이 스크롤에 맞춰 하나씩 떠오른다
  useRevealChildren(reportRef, view === "report" && !!analysisResult);

  // 컴포넌트 마운트 시 히스토리 로드
  useEffect(() => {
    setHistory(loadHistory());
  }, []);

  const loadingSteps = [
    "절기와 음양력을 맞추고 있습니다",
    "사주팔자를 세우고 있습니다",
    "오행의 기운을 살피고 있습니다",
    "대운의 흐름을 짚고 있습니다",
  ];

  useEffect(() => {
    if (loading) {
      const interval = setInterval(() => {
        setLoadingStep((prev) =>
          prev < loadingSteps.length - 1 ? prev + 1 : prev
        );
      }, 1100);
      return () => clearInterval(interval);
    }
  }, [loading]);

  // 만세력 계산. 이 기기 안에서만 돌고, 외부로 아무것도 보내지 않는다.
  const computeReport = (form) => {
    const parsed = formToInput(form);
    if (parsed.error) return { error: parsed.error };
    const result = computeChart(parsed.input);
    if (!result.ok) return { error: result.error.message };
    return { report: buildReport(result.chart) };
  };

  const showReport = (report, savedReading = null) => {
    readingSeq.current++;
    setAnalysisResult(report);
    setReading(savedReading ? { status: "done", ...savedReading } : { status: "idle" });
    setView("report");
    window.scrollTo(0, 0);
    // 풀이 서버가 저장을 켜 두었으면, 전에 받아 둔 풀이가 있는지 먼저 찾아본다(모델 호출 없음)
    if (!savedReading && __READING_STORE__) {
      const seq = readingSeq.current;
      fetch("/api/reading", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...toReadingRequest(report.chart, todayKst()), lookup: true }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.ok && seq === readingSeq.current)
            setReading({ status: "done", data: data.reading, model: data.model, savedAt: data.savedAt });
        })
        .catch(() => {});
    }
  };

  const handleAnalyze = async () => {
    const { report, error } = computeReport(formData);
    if (error) {
      setFormError(error);
      return;
    }
    setFormError(null);
    track("chart"); // 명식을 계산했다는 사실만 센다(명식은 보내지 않는다)
    setPendingSaju(report.saju);
    setLoading(true);
    setLoadingStep(0);
    await new Promise((resolve) => setTimeout(resolve, MIN_LOADING_MS));
    if (keepHistory) setHistory(saveToHistory(formData));
    setLoading(false);
    showReport(report);
  };

  // ‘풀이 보기’를 눌렀을 때만 서버(→ Claude)로 명식을 보낸다.
  const requestReading = async () => {
    if (!analysisResult) return;
    const seq = ++readingSeq.current;
    setReading({ status: "loading" });
    let next;
    try {
      const res = await fetch("/api/reading", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toReadingRequest(analysisResult.chart, todayKst())),
      });
      const data = await res.json().catch(() => null);
      next =
        res.ok && data?.ok
          ? { status: "done", data: data.reading, model: data.model, savedAt: data.savedAt }
          : { status: "error", message: data?.error?.message || "풀이를 가져오지 못했습니다." };
    } catch {
      next = { status: "error", message: "풀이 서버에 연결하지 못했습니다." };
    }
    if (next.status === "done") track("reading");
    if (seq !== readingSeq.current) return; // 그 사이 다른 명식으로 넘어갔다
    setReading(next);
    // 기록은 지금도 켜져 있고, 그 항목이 지워지지 않았을 때만 덧붙인다
    if (next.status === "done" && keepHistoryRef.current && loadHistory().some((h) => h.key === formKey(formData))) {
      setHistory(saveToHistory(formData, { data: next.data, model: next.model }));
    }
  };

  // 히스토리에서 불러오기: 저장된 입력값으로 다시 계산한다
  const loadFromHistory = (entry) => {
    const { report, error } = computeReport(entry.formData);
    if (error) {
      setFormError(error);
      return;
    }
    setFormError(null);
    setFormData(entry.formData);
    const saved = entry.reading;
    showReport(report, Array.isArray(saved?.data?.observations) && Array.isArray(saved?.data?.sources) ? saved : null);
  };

  // 히스토리 항목 삭제
  const deleteFromHistory = (key) => {
    setHistory(writeHistory(history.filter((item) => item.key !== key)));
  };

  // 입자 무대의 장면: 구역마다 별이 다른 모양으로 모인다
  const cosmosScenes = useMemo(() => {
    const base = {
      home: { kind: "taegeuk" },
      stars: { kind: "stars" },
      // 풀이를 기다리는 동안: 별이 ‘解’ 자로 모여 돈다
      reading: { kind: "glyph", ch: "解", color: "#f5c66a", spin: 0.5 },
    };
    if (!analysisResult) return base;
    const { chart, elements, daeun, age } = analysisResult;
    const unknown = [
      { ch: "？", color: "#57534e" },
      { ch: "？", color: "#57534e" },
    ];
    const cols = [chart.pillars.hour, chart.pillars.day, chart.pillars.month, chart.pillars.year].map((p) =>
      p
        ? [
            { ch: p.stemHanja, color: ELEMENT_HEX[p.stemElement] },
            { ch: p.branchHanja, color: ELEMENT_HEX[p.branchElement] },
          ]
        : unknown
    );
    return {
      ...base,
      hero: { kind: "glyph", ch: chart.derived.dayStemHanja, color: ELEMENT_HEX[chart.derived.dayElement] },
      pillars: { kind: "pillars", cols },
      elements: {
        kind: "elements",
        items: elements.map((e) => ({ name: e.name, hanja: e.hanja, pct: e.percentage })),
      },
      river: {
        kind: "river",
        nodes: daeun.map((d) => {
          const from = parseInt(d.age, 10);
          return { label: `${d.gan}${d.ji}`, sub: d.age, element: d.element, current: age >= from && age <= from + 9 };
        }),
      },
    };
  }, [analysisResult]);

  const isLunar = formData.calendarType === "음력";
  const summerTime = bornInSummerTime({
    calendar: isLunar ? "lunar" : "solar",
    isLeapMonth: formData.isLeapMonth,
    year: Number(formData.year),
    month: Number(formData.month),
    day: Number(formData.day),
  });
  const selectClass = "fz-input fz-select";

  // 풀이 항목(topic) → {headline, text, basis, sourceIds} (옛 풀이는 text, sourceIds 만 있다)
  const ai =
    reading.status === "done"
      ? Object.fromEntries(reading.data.observations.map((o) => [o.topic, o]))
      : {};
  const sources = reading.status === "done" ? reading.data.sources : [];

  return (
    <div className="cz-root">
      <ScrollProgress />
      <Cosmos scenes={cosmosScenes} fallback={view === "home" && !loading ? "home" : "stars"} />

      <nav className="cz-nav">
        <button
          type="button"
          className="cz-brand"
          onClick={() => {
            if (loading) return;
            readingSeq.current++;
            setReading({ status: "idle" });
            setView("home");
          }}
        >
          四柱命理<i>.</i>
        </button>
        <div className="cz-nav-meta">
          <span>KST · 절입 시각 기준</span>
          <span>manseryeok 2.0.0</span>
          <span>
            <em>{view === "report" ? "命式" : "入力"}</em>
          </span>
        </div>
      </nav>
      {view === "report" && !loading && <div className="cz-scrollhint">SCROLL</div>}
      {/* 좁은 화면의 홈: 글 뒤 별빛을 가라앉히는 막(변형이 걸린 본문 밖에 둔다) */}
      {view === "home" && !loading && <IntroScrim />}
      {/* 화면이 넘어오는 순간의 빛. 변형(transform)이 걸린 본문 밖에 두어야 화면 전체를 덮는다 */}
      {view === "report" && analysisResult && !loading && (
        <div className="mg-flash-overlay" aria-hidden="true"></div>
      )}

      <div className={loading ? "cz-center" : "cz-shell"}>
        <div className={loading ? "" : "cz-col"}>
        {/* VIEW: HOME */}
        {view === "home" && !loading && (
          <div className="cz-home animate-fade-in">
            {/* 헤더 */}
            <HomeHero />

            {/* 입력 폼 */}
            <IntroFade after={0.9} className="cz-glass">
              <div className="relative p-6 sm:p-8 space-y-7">
                <p className="cz-eyebrow"><b>01</b> 태어난 때를 알려 주세요</p>

                <div className="fz-field">
                  <div className="fz-head">
                    <p className="fz-label"><b>生年月日</b><span>생년월일</span></p>
                    <div className="fz-seg is-small" role="group" aria-label="달력 종류">
                      {["양력", "음력"].map((type) => (
                        <button
                          key={type}
                          type="button"
                          aria-pressed={formData.calendarType === type}
                          onClick={() => setFormData({ ...formData, calendarType: type })}
                          className={formData.calendarType === type ? "is-on mg-select-pop" : ""}
                        >
                          {type}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-[1.35fr_1fr_1fr] gap-2">
                    <select
                      aria-label="태어난 해"
                      value={formData.year}
                      className={selectClass}
                      onChange={(e) => setFormData({ ...formData, year: e.target.value })}
                    >
                      <option value="">년</option>
                      {YEARS.map((y) => (
                        <option key={y} value={y}>{y}년</option>
                      ))}
                    </select>
                    <select
                      aria-label="태어난 달"
                      value={formData.month}
                      className={selectClass}
                      onChange={(e) => setFormData({ ...formData, month: e.target.value })}
                    >
                      <option value="">월</option>
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                        <option key={m} value={m}>{m}월</option>
                      ))}
                    </select>
                    <select
                      aria-label="태어난 날"
                      value={formData.day}
                      className={selectClass}
                      onChange={(e) => setFormData({ ...formData, day: e.target.value })}
                    >
                      <option value="">일</option>
                      {Array.from({ length: isLunar ? 30 : 31 }, (_, i) => i + 1).map((d) => (
                        <option key={d} value={d}>{d}일</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <p className="fz-hint">
                      {SUPPORTED_YEARS.min}–{SUPPORTED_YEARS.max}년 출생 · 한국 표준시 기준
                    </p>
                    {isLunar && (
                      <label className="fz-chip">
                        <input
                          type="checkbox"
                          checked={formData.isLeapMonth}
                          onChange={(e) => setFormData({ ...formData, isLeapMonth: e.target.checked })}
                        />
                        <span>윤달</span>
                      </label>
                    )}
                  </div>
                </div>

                <div className="fz-pair">
                  <div className="fz-field">
                    <div className="fz-head">
                      <label htmlFor="birth-time" className="fz-label"><b>生時</b><span>태어난 시각</span></label>
                      <label className="fz-chip">
                        <input
                          type="checkbox"
                          checked={formData.timeUnknown}
                          onChange={(e) => setFormData({ ...formData, timeUnknown: e.target.checked })}
                        />
                        <span>모름</span>
                      </label>
                    </div>
                    <input
                      id="birth-time"
                      type="time"
                      value={formData.timeUnknown ? "" : formData.time}
                      disabled={formData.timeUnknown}
                      className="fz-input"
                      onChange={(e) => setFormData({ ...formData, time: e.target.value })}
                    />
                    {summerTime && !formData.timeUnknown && <p className="fz-hint">서머타임을 쓰던 때입니다. 당시 시계에 적힌 시각 그대로 넣어 주세요. 계산할 때 지금의 표준시로 바로잡습니다.</p>}
                  </div>
                  <div className="fz-field">
                    <div className="fz-head">
                      <p className="fz-label"><b>性別</b><span>성별</span></p>
                    </div>
                    <div className="fz-seg" role="group" aria-label="성별">
                      {["남", "여"].map((g) => (
                        <button
                          key={g}
                          type="button"
                          aria-pressed={formData.gender === g}
                          onClick={() => setFormData({ ...formData, gender: g })}
                          className={formData.gender === g ? "is-on mg-select-pop" : ""}
                        >
                          <b>{g === "남" ? "乾" : "坤"}</b>
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <label className="fz-switch">
                  <input
                    type="checkbox"
                    checked={keepHistory}
                    onChange={(e) => setKeepHistory(e.target.checked)}
                  />
                  <i aria-hidden="true" />
                  <span>
                    <strong>이 기기에 기록 남기기</strong>
                    <small>켜지 않으면 입력값과 결과를 어디에도 저장하지 않습니다</small>
                  </span>
                </label>

                {formError && (
                  <p role="alert" className="fz-error">
                    {formError}
                  </p>
                )}

                <button onClick={handleAnalyze} disabled={loading} className="cz-cta">
                  만세력 펼치기
                </button>

              </div>
            </IntroFade>

            <IntroFade after={1.2}>
              <p className="cz-monoline">※ 본 사주풀이는 참고용이며 재미로 봐주시기 바랍니다</p>
            </IntroFade>

            {/* 저장된 분석 히스토리 */}
            {history.length > 0 && (
              <div className="mt-8">
                <div className="rz-card">
                  <p className="rz-kicker"><b>歷</b> 이 기기에 남긴 기록</p>
                  <div className="space-y-2">
                    {history.map((entry) => {
                      const f = entry.formData;
                      return (
                        <div
                          key={entry.key}
                          className="rz-luck rz-hist mg-lift"
                        >
                          <button
                            onClick={() => loadFromHistory(entry)}
                            className="flex-1 text-left flex items-center gap-3"
                          >
                            <div className="rz-hist-seal">
                              {f.gender === "남" ? "乾" : "坤"}
                            </div>
                            <div>
                              <p className="text-stone-200 text-sm font-medium">
                                {f.year}년 {f.isLeapMonth ? "윤" : ""}{f.month}월 {f.day}일 ({f.calendarType})
                              </p>
                              <p className="text-stone-500 text-xs">
                                {f.timeUnknown ? "시간 모름" : f.time} · {f.gender}성{entry.reading ? " · 풀이 저장됨" : ""}
                              </p>
                            </div>
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteFromHistory(entry.key);
                            }}
                            className="p-2 text-stone-600 hover:text-stone-200 transition-colors"
                            title="삭제"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* VIEW: LOADING */}
        {loading && (
          <LoadingRitual
            saju={pendingSaju}
            steps={loadingSteps}
            step={loadingStep}
          />
        )}

        {/* VIEW: REPORT */}
        {view === "report" && analysisResult && (
          <div ref={reportRef} className="pb-10 animate-fade-in">
            {/* 첫 장면: 입자가 일간 글자로 모인다 */}
            <div data-cosmos="hero" data-no-reveal>
              <DayMasterHero dayPillar={analysisResult.saju.day} />
            </div>

            <section className="cz-scene" data-cosmos="pillars" data-reveal-group>
              <p className="cz-mark"><b>01</b><strong>四柱</strong><span>태어난 순간의 네 기둥</span></p>
              <div className="cz-window" data-no-reveal aria-hidden="true" />
            {/* 사주팔자 표시 */}
            <SajuPillars saju={analysisResult.saju} />

            {/* 나이 및 구간 정보 */}
            <div className="rz-card rz-age">
              <p className="rz-age-num">
                <small>만</small>
                <CountUp value={analysisResult.age} />
                <small>세</small>
              </p>
              <div>
                <p className="rz-age-label">{analysisResult.ageGroup.label}</p>
                <p className="rz-age-sub">{analysisResult.ageGroup.description}</p>
              </div>
              <p className="cz-monoline ml-auto">{analysisResult.chart.solar.year}년생</p>
            </div>

            {/* 만세력 상세: 날짜·십신·공망·계산 기준·유의점 */}
            <ChartDetails chart={analysisResult.chart} />

            </section>

            <section className="cz-scene" data-cosmos="elements" data-reveal-group>
              <p className="cz-mark"><b>02</b><strong>五行</strong><span>다섯 기운의 균형</span></p>
              <div className="cz-window" data-no-reveal aria-hidden="true" />
            {/* 오행의 흐름 */}
            <div className="rz-card">
              <p className="rz-kicker"><b>相生</b> 내 사주에 담긴 다섯 기운</p>
              <ElementFlow
                  percentages={analysisResult.elements.reduce((acc, el) => {
                    acc[el.name] = el.percentage;
                    return acc;
                  }, {})}
                />
            </div>
            </section>

            <section className="cz-scene" data-cosmos="river" data-reveal-group>
              <p className="cz-mark"><b>03</b><strong>大運</strong><span>열 해마다 바뀌는 물길</span></p>
              <div className="cz-window" data-no-reveal aria-hidden="true" />
            {/* 대운 흐름 */}
            <DaeunTimeline
              daeun={analysisResult.daeun}
              age={analysisResult.age}
            />

            </section>

            <section className="cz-scene" data-cosmos={reading.status === "loading" ? "reading" : "hero"} data-reveal-group>
              <p className="cz-mark"><b>04</b><strong>解</strong><span>원전에 비추어 읽기</span></p>
              <div className="cz-window" data-no-reveal aria-hidden="true" />
            {/* 풀이는 버튼을 눌러야 불러온다 */}
            <ReadingGate
              status={reading.status}
              message={reading.message}
              onRequest={requestReading}
              glyphs={Object.values(analysisResult.chart.pillars)
                .filter(Boolean)
                .map((p) => p.stemHanja + p.branchHanja)
                .join("")}
            />

            {/* 종합운 */}
            {reading.status === "done" && (
              <article className="rz-card rz-lead">
                <p className="rz-kicker"><b>總</b> 종합</p>
                {reading.data.summaryHeadline ? (
                  <>
                    {/* 새 풀이: 한 줄 결론 + 쉬운 설명, 그 아래 종합운 */}
                    <p className="rz-lead-text">{reading.data.summaryHeadline}</p>
                    <p className="rz-body">{reading.data.summary}</p>
                    {ai["종합운"] && (
                      <div className="rz-sub">
                        <Cited item={ai["종합운"]} sources={sources} className="rz-body" />
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {/* 옛 풀이(전에 저장한 것): 예전 모양 그대로 */}
                    <p className="rz-lead-text">{reading.data.summary}</p>
                    <Cited item={ai["종합운"]} sources={sources} className="rz-body" />
                  </>
                )}
              </article>
            )}

            {/* 년운 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {analysisResult.yearlyFortune.map((yf, idx) => (
                <article key={idx} className="rz-card rz-year">
                  <p className="rz-kicker">
                    <b>{idx === 0 ? "今" : "來"}</b> {yf.year}
                    <span className="rz-el" style={{ "--rz-el": ELEMENT_HEX[yf.element] }}>
                      {yf.element}
                    </span>
                  </p>
                  <p className="rz-ganji">
                    {yf.gan}
                    {yf.ji}
                    <small>년</small>
                  </p>
                  <Cited item={ai[`${yf.year}년 운세`]} sources={sources} className="rz-body" />
                </article>
              ))}
            </div>

            {/* 나이대별 맞춤 운세 */}
            {reading.status === "done" && (
              <article className="rz-card rz-list">
                <p className="rz-kicker"><b>命</b> {analysisResult.ageGroup.label} 맞춤 운세</p>
                {analysisResult.ageGroup.fortunes.map(
                  (item) =>
                    ai[item.key] && (
                      <section key={item.key} className="rz-row">
                        <span className="rz-seal" aria-hidden="true">{item.icon}</span>
                        <div>
                          <h4>{item.key}</h4>
                          <Cited item={ai[item.key]} sources={sources} className="rz-body" />
                        </div>
                      </section>
                    )
                )}
              </article>
            )}

            {/* 맞춤 조언 · 행운의 요소 · 보완 처방 */}
            {reading.status === "done" && (
              <article className="rz-card rz-list">
                {[
                  ["訓", analysisResult.ageGroup.advice],
                  ["福", "행운의 요소"],
                  ["方", "보완 처방"],
                ].map(
                  ([seal, key]) =>
                    ai[key] && (
                      <section key={key} className="rz-row">
                        <span className="rz-seal" aria-hidden="true">{seal}</span>
                        <div>
                          <h4>{key}</h4>
                          <Cited item={ai[key]} sources={sources} className="rz-body" />
                        </div>
                      </section>
                    )
                )}
              </article>
            )}

            {/* 인용한 원전 구절 */}
            {reading.status === "done" && <SourceList reading={reading.data} model={reading.model} savedAt={reading.savedAt} />}

            </section>

            {/* 철학관식 상담: 명식(성별 포함)이 바뀌면 key 가 달라져 대화가 초기화된다 */}
            <section className="cz-scene" data-cosmos="hero" data-reveal-group>
              <p className="cz-mark"><b>05</b><strong>問</strong><span>더 물어보기</span></p>
              <div className="cz-window" data-no-reveal aria-hidden="true" />
              <Consult
                key={Object.values(analysisResult.chart.pillars)
                  .filter(Boolean)
                  .map((p) => p.stemHanja + p.branchHanja)
                  .join("") + analysisResult.chart.solar.year + analysisResult.chart.gender}
                chart={analysisResult.chart}
              />
            </section>

            {/* 신년운세 리포트(유료): 판매를 열었으면 모두에게 보인다. REPORT_PREVIEW=1 이면 코드 없이 펼치는 미리보기. 명식이 바뀌면 처음 상태로 돌아간다 */}
            {(SALES_OPEN || __REPORT_PREVIEW__) && (
            <section className="cz-scene" data-cosmos="river" data-reveal-group>
              <p className="cz-mark"><b>06</b><strong>年</strong><span>한 해, 달마다의 흐름</span></p>
              <div className="cz-window" data-no-reveal aria-hidden="true" />
              <YearReport
                key={Object.values(analysisResult.chart.pillars)
                  .filter(Boolean)
                  .map((p) => p.stemHanja + p.branchHanja)
                  .join("") + analysisResult.chart.solar.year + analysisResult.chart.gender}
                chart={analysisResult.chart}
              />
            </section>
            )}

            {/* 부족한 오행 제품 추천 — SHOW_SHOP 이 꺼져 있으면 통째로 숨긴다 */}
            {SHOW_SHOP && (
            <section className="cz-scene" data-cosmos="elements" data-reveal-group>
              <p className="cz-mark"><b>07</b><strong>補</strong><span>모자란 기운 채우기</span></p>
              <div className="cz-window" data-no-reveal aria-hidden="true" />
            <ProductRecommendation
              weakElements={analysisResult.weakElements}
              elementPercentages={
                analysisResult.elements.reduce((acc, el) => {
                  acc[el.name] = el.percentage;
                  return acc;
                }, {})
              }
            />
            </section>
            )}

            <section className="cz-scene" data-cosmos="elements" data-reveal-group>
            {/* 하단 버튼 영역 */}
            <div className="space-y-3 pt-4">
              <button
                onClick={() => {
                  setView("home");
                  readingSeq.current++;
                  setFormData(EMPTY_FORM);
                  setAnalysisResult(null);
                  setReading({ status: "idle" });
                }}
                className="rz-ghost mg-btn"
              >
                다른 사람 분석하기
              </button>
              {history.length > 0 && (
                <button
                  onClick={() => {
                    readingSeq.current++;
                    setReading({ status: "idle" });
                    setView("home");
                  }}
                  className="w-full py-3 text-sm text-stone-500 hover:text-amber-400 transition-colors tracking-widest"
                >
                  ← 분석 기록 보기
                </button>
              )}
            </div>
            </section>

          </div>
        )}
        </div>
      </div>

      <style>{`
        @keyframes fade-in {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes spin-slow {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes spin-reverse {
          from { transform: rotate(360deg); }
          to { transform: rotate(0deg); }
        }
        .animate-fade-in {
          animation: fade-in 0.8s ease-out;
        }
        .animate-spin-slow {
          animation: spin-slow 20s linear infinite;
        }
        .animate-spin-reverse {
          animation: spin-reverse 15s linear infinite;
        }
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
        .scrollbar-hide {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
        input[type="time"]::-webkit-calendar-picker-indicator {
          filter: invert(0.7);
        }
      `}</style>
    </div>
  );
};

export default App;

