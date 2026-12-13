import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CONSULT_LIMITS, PARTNER_RELATIONS, mentionsMatch, topicsFor } from "../data/consultTopics.js";
import { toPartnerRequest, toReadingRequest } from "../saju/readingRequest.js";
import { formToInput, todayKst } from "../saju/report.js";
import { computeChart, bornInSummerTime, SUPPORTED_YEARS } from "../saju/chart.js";
import PassBox from "./PassBox.jsx";
import { loadPassCode, savePassCode, passHeaders, passDay, PASS_EVENT } from "../saju/passClient.js";
import { track } from "../saju/trackClient.js";
import "./motion/cosmos.css";

// 철학관식 상담: 추천 질문 또는 직접 쓴 질문을 보내면 /api/consult 가 풀이로 답한다.
// 대화는 이 컴포넌트의 상태에만 둔다(저장하지 않음). 명식이 바뀌면 key 가 달라져 처음부터 다시 시작한다.

const ENDPOINT = "/api/consult";
const LIMIT_CODES = ["consult_limit", "daily_limit"];

// passes: 서버가 이용권을 받는지, pass: 보낸 이용권 코드의 상태(없으면 null)
const toQuota = (q) =>
  q && typeof q === "object"
    ? {
        remaining: Number.isFinite(q.remaining) ? q.remaining : null,
        limit: Number.isFinite(q.limit) ? q.limit : null,
        passes: q.passes === true,
        pass: q.pass && typeof q.pass === "object" && typeof q.pass.state === "string" ? q.pass : null,
      }
    : null;

/** 앞선 답변을 서버에 되돌려 보낼 때의 글: 한 줄 답 + 풀이 + 되묻기 */
const replyToText = (r) =>
  `${r.headline ?? ""} ${r.text ?? ""}${r.ask ? ` ${r.ask}` : ""}`.trim().slice(0, CONSULT_LIMITS.answerChars);

/** 위키문헌 전사본은 CC BY-SA, 고서 스캔 판독본은 퍼블릭 도메인이다 */
const licenseLabel = (url) => (String(url).includes("publicdomain") ? "퍼블릭 도메인" : "CC BY-SA 4.0");

/** 답변이 인용한 원전 구절: 책 이름·대목 배지를 눌러 원문과 출처를 편다 */
const AskSources = ({ reply, sources }) => {
  const ids = reply.sourceIds ?? [];
  const cited = (sources ?? []).filter((s) => ids.includes(s.sourceId));
  if (cited.length === 0) return null;
  return (
    <div className="rz-ask-sources">
      {cited.map((s) => (
        <details key={s.sourceId} className="rz-ask-src">
          <summary className="rz-cite">
            {s.work} · {s.section}
          </summary>
          <p className="rz-ask-src-text" lang="zh">
            {s.text}
          </p>
          <p className="rz-ask-src-fine">
            출처:{" "}
            <a href={s.revision || s.url} target="_blank" rel="noreferrer">
              {s.attribution}
            </a>{" "}
            ·{" "}
            <a href={s.license} target="_blank" rel="noreferrer">
              {licenseLabel(s.license)}
            </a>
          </p>
        </details>
      ))}
    </div>
  );
};

const shortDate = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

const WEEKEND = ["토", "일"];

// 서버가 준 계산값이 화면이 기대하는 모양일 때만 쓴다(아니면 표를 그리지 않는다)
const toAlmanac = (a) =>
  a && Array.isArray(a.calendar?.sonless) && Array.isArray(a.calendar?.years) && Array.isArray(a.yima) ? a : null;
const toCompat = (c) => {
  const items = Array.isArray(c) ? c.filter((it) => typeof it?.label === "string" && typeof it?.text === "string") : [];
  return items.length ? items : null;
};
const TONE_WORD = { fit: "맞물리는 점", care: "살필 점" };

/** 역마 계산값을 한 줄 결론으로: 사주 안에 있는지, 지금 10년·올해·내년에 들어오는지 */
const yimaSummary = (yima) => {
  const inChart = [...new Set(yima.flatMap((f) => f.inChart))];
  const comes = [...new Set(yima.flatMap((f) => f.comes))].map((c) => c.replace("지금 대운", "지금 지나는 10년"));
  if (comes.length) return `${comes.join("·")}에 들어와 있습니다${inChart.length ? " (타고난 사주에도 있음)" : ""}`;
  if (inChart.length) return "타고난 사주에 있습니다 (지금 10년·올해·내년에 새로 들어오지는 않음)";
  return "지금 10년·올해·내년에는 들어오지 않습니다";
};

/** 이사 질문에 서버가 계산해 준 값: 손 없는 날·삼살·대장군(민간 관습)과 역마 */
const MoveFacts = ({ almanac }) => {
  const { calendar, yima } = almanac;
  return (
    <details className="rz-why rz-ask-extra">
      <summary>날짜·방향 참고표</summary>
      <p className="rz-ask-extra-title">
        손 없는 날 ({shortDate(calendar.from)}~{shortDate(calendar.until)}) <small>테두리가 밝은 날이 주말</small>
      </p>
      <ul className="rz-ask-days">
        {calendar.sonless.map((d) => (
          <li key={d.date} className={WEEKEND.includes(d.weekday) ? "is-weekend" : ""} title={`음력 ${d.lunar}`}>
            {shortDate(d.date)}
            <small>{d.weekday}</small>
          </li>
        ))}
      </ul>
      <p className="rz-ask-extra-title">피한다는 방향</p>
      <ul className="rz-ask-lines">
        {calendar.years.map((y) => (
          <li key={y.year}>
            <b>{y.from <= calendar.from ? `${y.until}까지` : `${y.from}부터`}</b> 삼살 {y.samsal}쪽 · 대장군 {y.daejanggun}쪽{" "}
            <small>({y.ganji}년)</small>
          </li>
        ))}
      </ul>
      <p className="rz-ask-extra-fine">
        손 없는 날·삼살·대장군은 옛 명리 책이 아니라 민간에서 이어 온 이사 풍습입니다. 해는 입춘에 바뀝니다.
      </p>
      <p className="rz-ask-extra-title">옮겨 다니는 기운(역마)</p>
      <p className="rz-ask-lines">{yimaSummary(yima)}</p>
      <details className="rz-ask-basis">
        <summary>계산 근거</summary>
        <ul className="rz-ask-lines">
          {yima.map((f) => (
            <li key={f.from}>
              {f.from} 기준 역마 <b>{f.yima}</b> — 사주 안: {f.inChart.length ? f.inChart.join("·") : "없음"} · 들어오는 때:{" "}
              {f.comes.length ? f.comes.join("·") : "없음"}
            </li>
          ))}
        </ul>
      </details>
    </details>
  );
};

/** 궁합 질문에 서버가 계산해 준 두 사람 관계(쉬운 말, 맞물리는 점·살필 점 표시) */
const CompatFacts = ({ items }) => (
  <details className="rz-why rz-ask-extra" open>
    <summary>계산된 두 사람 관계</summary>
    <ul className="rz-ask-compat">
      {items.map((it, i) => (
        <li key={i} className={`is-${it.tone}`}>
          <span className="rz-ask-compat-label">{it.label}</span>
          <span>
            {TONE_WORD[it.tone] && <span className="rz-sr">{TONE_WORD[it.tone]}: </span>}
            {it.text}
          </span>
        </li>
      ))}
    </ul>
    <p className="rz-ask-extra-fine">
      <i className="rz-ask-key is-fit" /> 맞물리는 점 <i className="rz-ask-key is-care" /> 살필 점 · 좋고 나쁨의 점수가 아니라 두 사주
      사이의 관계를 센 것입니다.
    </p>
  </details>
);

const AnswerCard = ({ reply, sources, almanac, compat, cardRef }) => (
  <article className="rz-card rz-ask-answer" ref={cardRef} tabIndex={-1}>
    <p className="rz-kicker">
      <b>答</b> 풀이
    </p>
    <p className="rz-headline">{reply.headline}</p>
    <p className="rz-body">{reply.text}</p>
    {(reply.basis || reply.symbolicNote) && (
      <details className="rz-why">
        <summary>왜 이렇게 보나요?</summary>
        {reply.basis && <p className="rz-why-text">{reply.basis}</p>}
        {reply.symbolicNote && (
          <p className="rz-why-text rz-ask-symbol">
            <span className="rz-cite">전통 상징 해석</span>
            {reply.symbolicNote}
          </p>
        )}
      </details>
    )}
    {compat?.length > 0 && <CompatFacts items={compat} />}
    {almanac?.calendar && <MoveFacts almanac={almanac} />}
    <AskSources reply={reply} sources={sources} />
    {reply.ask && (
      <p className="rz-ask-ask">
        <b aria-hidden="true">問</b>
        <span>{reply.ask}</span>
      </p>
    )}
  </article>
);

// 기다리는 동안 보여 줄 단계(초, 글). 실제 서버 진행과 맞춘 것이 아니라 걸리는 시간에 맞춘 안내다.
const WAIT_STEPS = [
  [0, "사주 여덟 글자를 다시 펼치는 중"],
  [4, "옛 책에서 맞는 대목을 찾는 중"],
  [9, "풀이를 쓰는 중"],
  [22, "글을 다듬는 중"],
];

/** 답을 기다리는 동안: 답 카드 자리에 붓이 도는 표시와 단계 글, 글줄 자리 표시를 둔다 */
const WaitCard = ({ cardRef }) => {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const from = Date.now();
    const id = setInterval(() => setSec(Math.floor((Date.now() - from) / 1000)), 500);
    return () => clearInterval(id);
  }, []);
  const step = WAIT_STEPS.reduce((acc, [t, label]) => (sec >= t ? label : acc), WAIT_STEPS[0][1]);
  return (
    <div className="rz-card rz-ask-wait" role="status" ref={cardRef}>
      <div className="rz-ask-wait-head">
        <span className="rz-ask-wait-seal" aria-hidden="true">
          <i className="rz-ring" />
          <i className="rz-ring is-2" />
          <b>筆</b>
        </span>
        <p className="rz-ask-wait-text">
          <span key={step} className="rz-ask-wait-step">
            {step}
          </span>
          <small>
            <span className="rz-ask-wait-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            보통 10–30초 걸립니다
          </small>
        </p>
      </div>
      <div className="rz-ask-wait-lines" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
    </div>
  );
};

const topicOf = (key) => topicsFor(todayKst()).find((t) => t.key === key);

const YEARS = Array.from({ length: SUPPORTED_YEARS.max - SUPPORTED_YEARS.min + 1 }, (_, i) => SUPPORTED_YEARS.max - i);
const EMPTY_PARTNER = { calendarType: "양력", year: "", month: "", day: "", time: "", timeUnknown: false, isLeapMonth: false };

/**
 * 궁합 상대의 생년월일. 이 기기 안에서 여덟 글자로 바꾸고, 서버에는 그 글자만 보낸다.
 * 상대의 성별은 묻지 않는다(여덟 글자에는 영향이 없고, 대운은 쓰지 않는다).
 */
const PartnerForm = ({ onDone, onCancel, disabled, note }) => {
  const [form, setForm] = useState(EMPTY_PARTNER);
  const [error, setError] = useState("");
  const rootRef = useRef(null);
  // 칸이 열리면 화면 안으로 데려온다(휴대폰에서는 주제 목록 아래 화면 밖에 생긴다)
  useEffect(() => {
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    rootRef.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" });
    rootRef.current?.querySelector("select")?.focus({ preventScroll: true });
  }, []);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const lunar = form.calendarType === "음력";
  const summerTime = bornInSummerTime({
    calendar: lunar ? "lunar" : "solar",
    isLeapMonth: form.isLeapMonth,
    year: Number(form.year),
    month: Number(form.month),
    day: Number(form.day),
  });
  const sel = "fz-input fz-select rz-ask-pf-input";

  const submit = () => {
    // 성별은 계산 엔진이 요구할 뿐 여덟 글자에는 영향이 없다
    const parsed = formToInput({ ...form, gender: "남" });
    if (parsed.error) return setError(parsed.error);
    const result = computeChart(parsed.input);
    if (!result.ok) return setError(result.error.message);
    setError("");
    const date = `${form.year}년 ${form.month}월 ${form.day}일 (${lunar ? `음력${form.isLeapMonth ? " 윤달" : ""}` : "양력"})`;
    onDone({
      request: toPartnerRequest(result.chart),
      // 화면에만 쓰는 글. 서버로 보내지 않는다.
      label: `${date} · ${form.timeUnknown ? "시각 모름" : form.time}`,
    });
  };

  return (
    <div className="rz-ask-pf" role="group" aria-label="궁합 상대의 생년월일" ref={rootRef}>
      <div className="rz-ask-pf-head">
        <b>상대의 생년월일</b>
        <div className="fz-seg is-small" role="group" aria-label="상대 생일의 달력 종류">
          {["양력", "음력"].map((t) => (
            <button key={t} type="button" aria-pressed={form.calendarType === t} className={form.calendarType === t ? "is-on" : ""} onClick={() => set({ calendarType: t })}>
              {t}
            </button>
          ))}
        </div>
      </div>
      <div className="rz-ask-pf-row">
        <select aria-label="상대가 태어난 해" value={form.year} className={sel} onChange={(e) => set({ year: e.target.value })}>
          <option value="">년</option>
          {YEARS.map((y) => (
            <option key={y} value={y}>{y}년</option>
          ))}
        </select>
        <select aria-label="상대가 태어난 달" value={form.month} className={sel} onChange={(e) => set({ month: e.target.value })}>
          <option value="">월</option>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
            <option key={m} value={m}>{m}월</option>
          ))}
        </select>
        <select aria-label="상대가 태어난 날" value={form.day} className={sel} onChange={(e) => set({ day: e.target.value })}>
          <option value="">일</option>
          {Array.from({ length: lunar ? 30 : 31 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>{d}일</option>
          ))}
        </select>
      </div>
      <div className="rz-ask-pf-row is-time">
        <input
          type="time"
          aria-label="상대가 태어난 시각"
          className="fz-input rz-ask-pf-input"
          value={form.timeUnknown ? "" : form.time}
          disabled={form.timeUnknown}
          onChange={(e) => set({ time: e.target.value })}
        />
        <label className="fz-chip">
          <input type="checkbox" checked={form.timeUnknown} onChange={(e) => set({ timeUnknown: e.target.checked })} />
          <span>시각 모름</span>
        </label>
        {lunar && (
          <label className="fz-chip">
            <input type="checkbox" checked={form.isLeapMonth} onChange={(e) => set({ isLeapMonth: e.target.checked })} />
            <span>윤달</span>
          </label>
        )}
      </div>
      {summerTime && !form.timeUnknown && <p className="fz-hint">서머타임을 쓰던 때입니다. 당시 시계에 적힌 시각 그대로 넣어 주세요. 계산할 때 지금의 표준시로 바로잡습니다.</p>}
      {error && (
        <p className="rz-ask-error" role="alert">
          {error}
        </p>
      )}
      <div className="rz-ask-pf-actions">
        <button type="button" className="rz-ask-send" onClick={submit} disabled={disabled}>
          상대 사주 넣기
        </button>
        {onCancel && (
          <button type="button" className="rz-ask-mini" onClick={onCancel}>
            취소
          </button>
        )}
      </div>
      {note && <p className="rz-fine rz-ask-pf-note">{note}</p>}
      <p className="rz-fine">
        {SUPPORTED_YEARS.min}–{SUPPORTED_YEARS.max}년 출생만 볼 수 있습니다. 생년월일은 이 기기에서 여덟 글자로 바꾼 뒤 그 글자만
        보내고, 어디에도 저장하지 않습니다. 상대에게 알리고 보세요.
      </p>
    </div>
  );
};

const Consult = ({ chart }) => {
  const [topic, setTopic] = useState(null);
  const [messages, setMessages] = useState([]); // {id, role, text, reply?, sources?}
  const [memory, setMemory] = useState([]);
  const [followUps, setFollowUps] = useState([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [locked, setLocked] = useState(false); // 오늘 한도 초과
  const [quota, setQuota] = useState(null);
  const [threads, setThreads] = useState([]); // 잠시 덮어 둔 다른 주제의 대화. 지금 보는 대화는 여기에 없다.
  // 이 기기에 둔 이용권 코드. 요청을 보낼 때와 응답을 받을 때의 값을 견주어야 해서 ref 로 둔다.
  const passRef = useRef(undefined);
  if (passRef.current === undefined) passRef.current = loadPassCode();
  const [partner, setPartner] = useState(null); // {request: {pillars, uncertaintyCodes}, label}
  const [relation, setRelation] = useState(null); // 두 사람의 사이(고르지 않아도 된다)
  const [editPartner, setEditPartner] = useState(false);

  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const lastAnswerRef = useRef(null);
  const waitRef = useRef(null);
  const threadSeq = useRef(0);
  const abortRef = useRef(null);
  const seq = useRef(0);
  const scrollTo = useRef(false);
  const nudged = useRef(false); // 상대 생년월일을 넣으라는 안내를 이미 한 번 했는지

  const remaining = quota?.remaining;
  const noLeft = locked || remaining === 0;
  const started = messages.length > 0;

  const applyQuota = useCallback((q) => {
    const next = toQuota(q);
    if (next) setQuota(next);
    return next;
  }, []);

  const setPass = useCallback((code) => {
    passRef.current = code;
    savePassCode(code);
  }, []);

  // 서버 응답의 남은 횟수는 그 요청을 보낼 때의 코드가 지금도 같을 때만 반영한다.
  // (답을 기다리는 사이 코드를 넣거나 지웠으면, 늦게 온 옛 응답이 새 상태를 덮어쓰지 않게)
  const takeQuota = useCallback(
    (q, sentCode) => {
      if (sentCode !== passRef.current) return false;
      const next = applyQuota(q);
      // 서버가 모르는 코드는 더 보내지 않는다(틀린 코드 횟수를 계속 쓰지 않게). 안내 문구는 화면에 남는다.
      if (sentCode && (next?.pass?.state === "unknown" || next?.pass?.state === "wrong_kind")) setPass(null);
      return true;
    },
    [applyQuota, setPass]
  );

  // 이용권 코드 확인: 쓸 수 있는 코드면 이 기기에 두고, 막혀 있던 입력을 다시 연다
  const applyPass = useCallback(
    async (code) => {
      try {
        const res = await fetch(ENDPOINT, { headers: passHeaders(code) });
        const json = await res.json();
        const next = json?.ok ? toQuota(json.quota) : null;
        if (next?.pass?.state !== "ok") return { ok: false, state: next?.pass?.state };
        setPass(code);
        setQuota(next);
        setLocked(false);
        setError("");
        return { ok: true };
      } catch {
        return { ok: false };
      }
    },
    [setPass]
  );
  const forgetPass = useCallback(() => {
    setPass(null);
    // 무료 횟수 기준으로 다시 불러온다
    fetch(ENDPOINT)
      .then((r) => r.json())
      .then((j) => j?.ok && takeQuota(j.quota, null))
      .catch(() => {});
  }, [setPass, takeQuota]);

  // 신청 칸(이 화면이나 이용권 안내 화면)에서 방금 발급받은 코드가 이 기기에 들어왔으면 바로 적용한다
  useEffect(() => {
    const onPass = () => {
      const code = loadPassCode();
      if (code && code !== passRef.current) applyPass(code);
    };
    // 다른 탭에서 넣거나 지운 코드도 따라간다(storage 이벤트는 다른 탭에서 바꿨을 때만 온다)
    const onStorage = (e) => {
      if (e.key !== "saju_pass_v1") return;
      if (loadPassCode()) onPass();
      else if (passRef.current) forgetPass();
    };
    window.addEventListener(PASS_EVENT, onPass);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(PASS_EVENT, onPass);
      window.removeEventListener("storage", onStorage);
    };
  }, [applyPass, forgetPass]);

  // 구역이 처음 보일 때 남은 횟수를 한 번 불러온다. 실패하면 횟수 표시는 숨긴다.
  useEffect(() => {
    const root = rootRef.current;
    const ctrl = new AbortController();
    let done = false;
    const load = () => {
      if (done) return;
      done = true;
      const sentCode = passRef.current;
      fetch(ENDPOINT, { signal: ctrl.signal, headers: passHeaders(sentCode) })
        .then((r) => r.json())
        .then((j) => j?.ok && takeQuota(j.quota, sentCode))
        .catch(() => {});
    };
    if (!root || typeof IntersectionObserver === "undefined") {
      load();
      return () => ctrl.abort();
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          load();
        }
      },
      { threshold: 0.05 }
    );
    io.observe(root);
    return () => {
      io.disconnect();
      ctrl.abort();
    };
  }, [takeQuota]);

  // 화면을 떠나거나 명식이 바뀌면(key 가 달라져 다시 만들어진다) 진행 중인 요청을 버린다
  useEffect(() => () => abortRef.current?.abort(), []);

  // 입력창 높이: 1~3줄 (기다리는 동안에는 입력칸이 없다가 다시 생긴다)
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text, busy]);

  // 보내면 입력칸이 사라지므로, 기다리는 표시가 화면 안에 오게 한다
  useEffect(() => {
    if (!busy) return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    waitRef.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
  }, [busy]);

  // 새 답이 오면 그 카드가 보이게
  useEffect(() => {
    if (!scrollTo.current) return;
    scrollTo.current = false;
    const el = lastAnswerRef.current;
    if (!el) return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
    el.focus({ preventScroll: true });
  }, [messages]);

  const pickTopic = (t) => {
    setTopic(t.key);
    setText(t.starter);
    setError("");
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      // 궁합인데 상대가 없으면 상대 입력칸이 열리면서 스스로 화면 안으로 온다
      if (t.key === "match" && !partner) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(el.value.length, el.value.length);
      const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el.closest(".rz-ask-form")?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" });
    });
  };

  const send = async () => {
    const question = text.trim().slice(0, CONSULT_LIMITS.questionChars);
    if (!question || busy || noLeft) return;
    // 궁합을 묻는데(주제를 골랐거나 질문에 그런 말이 있거나) 상대가 없으면, 질문 횟수를 쓰기 전에 한 번 안내한다.
    // 그대로 다시 보내면 상대 없이(서버가 '관계' 주제로) 답한다.
    const wantsMatch = topic === "match" || mentionsMatch(question);
    if (wantsMatch && !partner && !nudged.current) {
      nudged.current = true;
      setEditPartner(true);
      setError("상대의 생년월일을 넣으면 두 사람을 함께 봅니다. 모르면 그대로 한 번 더 보내세요. 내 쪽 이야기로 답합니다.");
      return;
    }
    const sentTopic = topic;

    const mine = { id: ++seq.current, role: "user", text: question };
    const history = [...messages, mine]
      .map((m) => ({
        role: m.role,
        text: m.role === "user" ? m.text.slice(0, CONSULT_LIMITS.questionChars) : replyToText(m.reply),
      }))
      .slice(-CONSULT_LIMITS.turns);
    while (history.length > 1 && history[0].role !== "user") history.shift();

    setMessages((prev) => [...prev, mine]);
    setText("");
    setFollowUps([]);
    setError("");
    setBusy(true);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    // 실패하면 질문을 입력창에 되돌려 놓고 다시 보낼 수 있게 한다
    const fail = (message) => {
      setMessages((prev) => prev.filter((m) => m.id !== mine.id));
      setText(question);
      setError(message);
    };

    const sentCode = passRef.current;
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...passHeaders(sentCode) },
        signal: ctrl.signal,
        body: JSON.stringify({
          chart: toReadingRequest(chart, todayKst()),
          ...(partner ? { partner: { ...partner.request, ...(relation ? { relation } : {}) } } : {}),
          topic,
          messages: history,
          memory,
        }),
      });
      const json = await res.json().catch(() => null);
      // 기다리는 사이 이용권 코드를 넣거나 지웠으면 이 응답의 횟수·잠금은 옛 상태라 반영하지 않는다
      const fresh = json?.quota ? takeQuota(json.quota, sentCode) : sentCode === passRef.current;

      if (!res.ok || !json?.ok || !json.reply) {
        const code = json?.error?.code;
        if (fresh && res.status === 429 && LIMIT_CODES.includes(code)) setLocked(true);
        fail(json?.error?.message || "답을 받지 못했습니다. 잠시 뒤에 다시 보내 주세요.");
        return;
      }

      track("consult");
      scrollTo.current = true;
      setMessages((prev) => [
        ...prev,
        {
          id: ++seq.current,
          role: "assistant",
          reply: json.reply,
          sources: json.sources ?? [],
          almanac: toAlmanac(json.almanac),
          compat: toCompat(json.compat),
        },
      ]);
      // 기다리는 사이 다른 주제를 골랐으면 그 선택을 덮어쓰지 않는다
      setTopic((now) => (now === sentTopic ? json.topic ?? now : now));
      if (!partner) setEditPartner(false);
      setMemory(Array.isArray(json.memory) ? json.memory : []);
      setFollowUps(Array.isArray(json.reply.followUps) ? json.reply.followUps.slice(0, 3) : []);
    } catch (e) {
      if (e?.name === "AbortError") return;
      fail("서버에 연결하지 못했습니다. 네트워크를 확인하고 다시 보내 주세요.");
    } finally {
      setBusy(false);
    }
  };

  /** 지금 대화를 덮어 둘 묶음으로. 나눈 말이 없으면 남길 것이 없다. */
  const stashCurrent = () =>
    messages.length
      ? {
          id: ++threadSeq.current,
          topic,
          title: messages.find((m) => m.role === "user")?.text ?? "",
          count: messages.filter((m) => m.role === "user").length,
          messages,
          memory,
          followUps,
          partner,
          relation,
        }
      : null;

  const toHead = () =>
    requestAnimationFrame(() => {
      const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      rootRef.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
    });

  // 다른 주제로: 지금 대화는 지우지 않고 덮어 두고, 주제 고르기부터 새로 시작한다.
  // 답을 기다리는 동안에는 누를 수 없다(입력칸과 함께 숨는다).
  const switchTopic = () => {
    const kept = stashCurrent();
    if (kept) setThreads((prev) => [kept, ...prev]);
    setMessages([]);
    setMemory([]);
    setFollowUps([]);
    setTopic(null);
    setText("");
    setError("");
    setEditPartner(false);
    nudged.current = false;
    toHead();
  };

  // 덮어 둔 대화로 돌아가기: 지금 대화와 자리를 바꾼다
  const resume = (thread) => {
    if (busy) return;
    const kept = stashCurrent();
    setThreads((prev) => [...(kept ? [kept] : []), ...prev.filter((t) => t.id !== thread.id)]);
    setMessages(thread.messages);
    setMemory(thread.memory);
    setFollowUps(thread.followUps);
    setTopic(thread.topic);
    if (thread.partner) {
      setPartner(thread.partner);
      setRelation(thread.relation);
    }
    setText("");
    setError("");
    setEditPartner(false);
    scrollTo.current = true;
  };

  const onKeyDown = (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    send();
  };

  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;
  // 방금 답이 되물었으면(問) 입력칸은 그 물음에 답하는 자리다. 답하기 전에 다른 질문부터 권하지 않는다.
  const lastMessage = messages[messages.length - 1];
  const pendingAsk = !busy && lastMessage?.role === "assistant" ? lastMessage.reply?.ask || "" : "";

  const followList = followUps.length > 0 && !busy && !noLeft && (
    <div className="rz-ask-follow-wrap">
      <p className="rz-ask-follow-title">{pendingAsk ? "다른 것을 물어보려면" : "이어서 물어볼 만한 것"}</p>
      <ul className="rz-ask-follow" aria-label={pendingAsk ? "대신 물어볼 만한 질문" : "이어서 물어볼 만한 질문"}>
        {followUps.map((f) => (
          <li key={f}>
            <button
              type="button"
              className="rz-ask-chip"
              onClick={() => {
                setText(f.slice(0, CONSULT_LIMITS.questionChars));
                inputRef.current?.focus();
              }}
            >
              {f}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className="rz-ask" ref={rootRef}>
      <article className="rz-card rz-ask-head">
        <p className="rz-kicker">
          <b>問</b> 더 물어보기
        </p>
        <h3 className="rz-ask-title">
          궁금한 점을 <em>직접 물어보세요.</em>
        </h3>
        <p className="rz-ask-lede">내 사주 여덟 글자와 옛 책의 대목을 바탕으로, 철학관에서 묻듯 이야기 나눕니다.</p>

        {started && (
          <p className="rz-ask-now">
            <span className="rz-ask-glyph" aria-hidden="true">{topicOf(topic)?.glyph ?? "問"}</span>
            <span>
              지금 주제 <b>{topicOf(topic)?.label ?? "자유 질문"}</b>
            </span>
          </p>
        )}

        {!started && (
          <ul className="rz-ask-topics" id="rz-ask-topics">
            {topicsFor(todayKst()).map((t) => (
              <li key={t.key}>
                <button
                  type="button"
                  className={`rz-ask-topic ${topic === t.key && !started ? "is-on" : ""}`}
                  disabled={busy}
                  onClick={() => pickTopic(t)}
                  aria-label={`${t.label} 질문 채우기: ${t.starter}`}
                >
                  <span className="rz-ask-glyph" aria-hidden="true">{t.glyph}</span>
                  <span className="rz-ask-topic-body">
                    <b>{t.label}</b>
                    <span>{t.starter}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {threads.length > 0 && (
          <div className="rz-ask-threads">
            <p className="rz-ask-follow-title">앞서 나눈 이야기</p>
            <ul aria-label="앞서 나눈 이야기로 돌아가기">
              {threads.map((t) => (
                <li key={t.id}>
                  <button type="button" className="rz-ask-thread" disabled={busy} onClick={() => resume(t)}>
                    <span className="rz-ask-glyph" aria-hidden="true">{topicOf(t.topic)?.glyph ?? "問"}</span>
                    <span className="rz-ask-topic-body">
                      <b>
                        {topicOf(t.topic)?.label ?? "자유 질문"} <small>질문 {t.count}개</small>
                      </b>
                      <span>{t.title}</span>
                    </span>
                    <span className="rz-ask-thread-go" aria-hidden="true">이어 보기</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </article>

      {started && (
        <div className="rz-ask-log" aria-live="polite" aria-label="상담 대화">
          {messages.map((m, i) =>
            m.role === "user" ? (
              <p key={m.id} className="rz-ask-me">
                {/* 앞의 답이 되물은 데 대한 말이면 질문이 아니라 답이다 */}
                <span className="rz-ask-me-label">{messages[i - 1]?.reply?.ask ? "내 답" : "내 질문"}</span>
                {m.text}
              </p>
            ) : (
              <AnswerCard
                key={m.id}
                reply={m.reply}
                sources={m.sources}
                almanac={m.almanac}
                compat={m.compat}
                cardRef={m.id === lastAssistantId ? lastAnswerRef : undefined}
              />
            )
          )}
          {busy && <WaitCard cardRef={waitRef} />}
        </div>
      )}

      {!pendingAsk && followList}

      {/* 답을 기다리는 동안에는 입력칸을 치운다. 실패하면 질문을 되돌려 놓고 다시 보여 준다. */}
      {!busy && (
      <div className="rz-card rz-ask-form">
        {partner && !editPartner && (
          <div className="rz-ask-partner">
            <div className="rz-ask-partner-row">
              <span className="rz-ask-partner-label">궁합 상대</span>
              <span className="rz-ask-partner-gz">{partner.label}</span>
            </div>
            <div className="rz-ask-partner-row" role="group" aria-label="두 사람의 사이">
              <span className="rz-ask-partner-label">어떤 사이</span>
              {PARTNER_RELATIONS.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  className={`rz-ask-rel ${relation === r.key ? "is-on" : ""}`}
                  aria-pressed={relation === r.key}
                  disabled={busy}
                  onClick={() => setRelation(relation === r.key ? null : r.key)}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <div className="rz-ask-partner-row">
              <button type="button" className="rz-ask-mini" onClick={() => setEditPartner(true)} disabled={busy}>
                바꾸기
              </button>
              <button
                type="button"
                className="rz-ask-mini"
                disabled={busy}
                onClick={() => {
                  setPartner(null);
                  setRelation(null);
                  if (topic === "match") setTopic(null);
                }}
              >
                빼기
              </button>
            </div>
          </div>
        )}
        {(editPartner || (topic === "match" && !partner)) && (
          <PartnerForm
            disabled={busy}
            note={partner && started ? "상대를 바꾸면 지금까지의 대화를 지우고 새 상대와 처음부터 봅니다." : ""}
            onDone={(p) => {
              if (partner) {
                setRelation(null);
                if (started) {
                  setMessages([]);
                  setMemory([]);
                  setFollowUps([]);
                  setTopic("match");
                }
              }
              // 상대를 넣었다는 것은 궁합을 보겠다는 뜻이다
              if (!partner) setTopic("match");
              setPartner(p);
              setEditPartner(false);
              setError("");
            }}
            onCancel={partner || topic !== "match" ? () => setEditPartner(false) : null}
          />
        )}
        {error && (
          <p className="rz-ask-error" role="alert">
            {error}
          </p>
        )}
        <label className="rz-ask-label" htmlFor="rz-ask-input">
          {pendingAsk ? "답하기" : "질문"}
        </label>
        <div className="rz-ask-box">
          <textarea
            id="rz-ask-input"
            ref={inputRef}
            className="rz-ask-input"
            rows={1}
            value={text}
            maxLength={CONSULT_LIMITS.questionChars}
            disabled={noLeft}
            placeholder={
              noLeft
                ? "오늘은 더 질문할 수 없습니다"
                : pendingAsk
                  ? "위 물음에 답해 주세요"
                  : started
                    ? "이어서 물어보세요"
                    : "위 주제를 고르거나 직접 적어 보세요"
            }
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            aria-label={pendingAsk ? `물음에 답하기: ${pendingAsk}` : "상담 질문 입력"}
          />
          <button
            type="button"
            className="rz-ask-send"
            onClick={send}
            disabled={busy || noLeft || !text.trim()}
            aria-label={pendingAsk ? "답 보내기" : "질문 보내기"}
          >
            {busy ? "쓰는 중" : "보내기"}
          </button>
        </div>
        <div className="rz-ask-meta">
          <span className="rz-ask-count">{text.length}/{CONSULT_LIMITS.questionChars}</span>
          {quota && quota.remaining != null && (
            <span className="rz-ask-quota">
              {quota.pass?.state === "ok"
                ? `이용권 남은 질문 ${quota.remaining}번${quota.pass.expiresAt ? ` · ${passDay(quota.pass.expiresAt)}까지` : ""}`
                : `오늘 남은 질문 ${quota.remaining}번`}
            </span>
          )}
          {started && (
            <button type="button" className="rz-ask-mini" onClick={switchTopic}>
              다른 주제로
            </button>
          )}
        </div>
        {quota?.passes && <PassBox pass={quota.pass} code={passRef.current} noLeft={noLeft} onApply={applyPass} onForget={forgetPass} />}
        <p className="rz-fine">
          질문은 풀이를 만드는 데만 쓰고 저장하지 않습니다. 이름·연락처 같은 개인정보는 적지 마세요.
        </p>
      </div>
      )}

      {pendingAsk && followList}

      {memory.length > 0 && !busy && (
        <div className="rz-ask-memory" aria-label="앱이 기억한 것">
          <span className="rz-ask-memory-title">앱이 기억한 것</span>
          <ul>
            {memory.map((m, i) => (
              <li key={`${m.label}-${i}`}>
                <b>{m.label}</b> {m.value}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default Consult;
