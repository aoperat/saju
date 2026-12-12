import { useEffect, useState } from "react";
import "./motion/cosmos.css";

// 풀이(해석) 관련 화면 조각: 풀이 보기 버튼, 인용 표시, 근거 원전 목록

const RULES = [
  ["一", "여덟 글자는 만세력 계산값 그대로 씁니다", "풀이 과정에서 다시 계산하거나 고치지 않습니다."],
  ["二", "일간과 태어난 달에 맞는 원전 구절만 근거로 삼습니다", "적천수 천간론 · 궁통보감 조후론에서 해당 대목을 골라 옵니다."],
  ["三", "항목마다 근거 구절을 표시하고 검증합니다", "근거가 없는 해석은 ‘근거 없음’으로 구분해 보여 줍니다."],
];

// 기다리는 동안 보여 줄 진행 단계(대략의 시간 기준)
const STEPS = [
  [0, "일간과 계절에 맞는 원전 구절을 찾습니다"],
  [5, "명식과 원전을 맞대어 봅니다"],
  [13, "항목별 풀이를 짓습니다"],
  [24, "근거 구절을 하나씩 확인합니다"],
];
const BOOKS = ["滴天髓天干論", "窮通寶鑑調候", "甲乙丙丁戊己庚辛壬癸", "子丑寅卯辰巳午未申酉戌亥", "木火土金水相生相剋"];

/** 풀이를 기다리는 장면: 원전의 글자가 세로로 흐르고, 가운데 ‘解’ 가 맥동한다 */
const ReadingWait = ({ glyphs }) => {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const id = setInterval(() => setSec(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(id);
  }, []);
  const active = STEPS.reduce((acc, [t], i) => (sec >= t ? i : acc), 0);
  const progress = Math.min(0.96, 1 - Math.exp(-sec / 13));
  const columns = [glyphs || BOOKS[2], BOOKS[0], BOOKS[3], BOOKS[1], glyphs || BOOKS[4], BOOKS[4]];

  return (
    <div className="rz-wait" role="status" aria-live="polite">
      <div className="rz-scroll" aria-hidden="true">
        {columns.map((text, c) => (
          <div key={c} className="rz-colwrap" style={{ "--rz-dur": `${15 + c * 3.5}s`, "--rz-delay": `${-c * 2.3}s` }}>
            <div className={`rz-col ${c % 2 ? "is-down" : ""}`}>
              {[0, 1].map((copy) => (
                <span key={copy}>
                  {[...(text + text)].map((ch, k) => (
                    <i key={k}>{ch}</i>
                  ))}
                </span>
              ))}
            </div>
          </div>
        ))}
        <div className="rz-core">
          <span className="rz-ring" />
          <span className="rz-ring is-2" />
          <b>解</b>
        </div>
      </div>

      <ol className="rz-steps">
        {STEPS.map(([, label], i) => (
          <li key={label} className={i < active ? "is-done" : i === active ? "is-active" : ""}>
            <span className="rz-dot" />
            {label}
          </li>
        ))}
      </ol>

      <div className="rz-bar" aria-hidden="true">
        <span style={{ transform: `scaleX(${progress})` }} />
      </div>
      <p className="cz-monoline text-center">
        {sec}초 · 보통 30초 안팎 걸립니다. 화면을 그대로 두세요.
      </p>
    </div>
  );
};

/** ‘풀이 보기’를 누르기 전·불러오는 중·실패 상태 */
export const ReadingGate = ({ status, message, onRequest, glyphs }) => {
  if (status === "done") return null;
  const loading = status === "loading";
  return (
    <div className="cz-glass rz-gate">
      <div className="rz-gate-in">
        <p className="cz-eyebrow">
          <b>原典</b> / 滴天髓 · 窮通寶鑑
        </p>
        <h3 className="rz-title">
          옛 책의 그 대목을 펼쳐,
          <br />
          <em>정해진 규칙</em>대로 풀어 드립니다.
        </h3>

        {loading ? (
          <ReadingWait glyphs={glyphs} />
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

            {status === "error" && (
              <p role="alert" className="text-sm text-red-300 bg-red-950/40 border border-red-900/50 rounded-lg p-3">
                {message} 만세력 결과는 그대로 유지됩니다.
              </p>
            )}

            <button type="button" onClick={onRequest} className="cz-cta">
              {status === "error" ? "다시 시도" : "풀이 펼치기"}
            </button>

            <p className="rz-fine">
              풀이 문장은 위 규칙 안에서 생성형 AI(Claude)가 작성합니다. 누르면 사주 여덟 글자·성별·현재 대운·나이대가
              풀이 서버를 거쳐 Anthropic으로 전송됩니다. 이름과 생년월일·출생 시각 자체는 보내지 않지만, 여덟 글자로
              태어난 날과 시간대를 짐작할 수 있습니다.{" "}
              {__READING_STORE__
                ? "받은 풀이는 여덟 글자와 함께 풀이 서버에 저장되며, 같은 명식은 다시 만들지 않고 저장본을 보여 줍니다."
                : "풀이 서버는 요청과 결과를 저장하지 않습니다."}
            </p>
          </>
        )}
      </div>
    </div>
  );
};

/** 근거 배지: 인용한 원전 구절로 가는 링크, 없으면 ‘근거 없음’ */
const CiteBadges = ({ item, sources, anchor = "source" }) => {
  const cited = (item.sourceIds ?? [])
    .map((id) => sources.findIndex((s) => s.sourceId === id))
    .filter((i) => i >= 0);
  return (
    <p className="mt-2 flex flex-wrap gap-1.5">
      {cited.length > 0 ? (
        cited.map((i) => (
          <a
            key={i}
            href={`#${anchor}-${i + 1}`}
            className="rz-cite"
          >
            근거 {i + 1} · {sources[i].work} {sources[i].section}
          </a>
        ))
      ) : (
        <span className="rz-cite is-none">
          원전 근거 없음 · 일반적인 해석
        </span>
      )}
    </p>
  );
};

/**
 * 풀이 한 항목.
 * - 새 풀이(headline 있음): 한 줄 결론을 굵게, 쉬운 설명을 본문으로, 용어·원전 근거는 ‘왜 이렇게 보나요?’로 접어 둔다.
 * - 옛 풀이(headline 없음: 전에 저장한 풀이, 브라우저 기록): 단락과 근거 배지를 예전처럼 그대로 보여 준다.
 */
// anchor: 근거 배지가 가리키는 원전 목록의 이름(풀이와 리포트가 한 화면에 함께 있어 구분한다)
export const Cited = ({ item, sources, className = "text-sm text-stone-300 leading-relaxed", anchor = "source" }) => {
  if (!item) return null;
  if (!item.headline) {
    return (
      <div>
        <p className={className}>{item.text}</p>
        <CiteBadges item={item} sources={sources} anchor={anchor} />
      </div>
    );
  }
  return (
    <div>
      <p className="rz-headline">{item.headline}</p>
      <p className={className}>{item.text}</p>
      <details className="rz-why">
        <summary>왜 이렇게 보나요?</summary>
        {item.basis && <p className="rz-why-text">{item.basis}</p>}
        <CiteBadges item={item} sources={sources} anchor={anchor} />
      </details>
    </div>
  );
};

/** 인용한 원전 구절 목록 */
export const SourceList = ({ reading, model, savedAt, anchor = "source" }) => (
  <div className="rz-card space-y-3">
    <p className="rz-kicker"><b>典</b> 근거 원전</p>
    {reading.sources.length === 0 && (
      <p className="text-sm text-stone-400">이번 풀이는 원전 구절을 직접 인용하지 않았습니다.</p>
    )}
    {reading.sources.map((s, i) => (
      <details
        key={s.sourceId}
        id={`${anchor}-${i + 1}`}
        className="rz-source scroll-mt-20"
      >
        <summary className="cursor-pointer text-sm text-stone-200">
          <span className="text-amber-400">근거 {i + 1}</span> · {s.work} · {s.section}
        </summary>
        <p className="mt-2 text-sm text-stone-300 leading-relaxed whitespace-pre-line" lang="zh">
          {s.text}
        </p>
        <p className="mt-2 text-[11px] text-stone-500">
          출처:{" "}
          <a className="underline hover:text-stone-300" href={s.revision || s.url} target="_blank" rel="noreferrer">
            {s.attribution}
          </a>{" "}
          ·{" "}
          <a className="underline hover:text-stone-300" href={s.license} target="_blank" rel="noreferrer">
            CC BY-SA 4.0
          </a>{" "}
          · 긴 구절은 앞부분만 실었습니다
        </p>
      </details>
    ))}
    {reading.uncertainty.length > 0 && (
      <div className="pt-1">
        <p className="text-xs text-amber-400 tracking-wide mb-1.5">풀이에서 확실하지 않은 점</p>
        <ul className="space-y-1 list-disc pl-4">
          {reading.uncertainty.map((u, i) => (
            <li key={i} className="text-sm text-stone-400 leading-relaxed">
              {u}
            </li>
          ))}
        </ul>
      </div>
    )}
    <p className="text-[11px] text-stone-600">
      풀이는 AI{model ? `(${model})` : ""}가 위 구절을 참고해 쓴 것이며, 사주 여덟 글자는 계산 엔진의 값입니다.
      {savedAt ? ` ${new Date(savedAt).toLocaleDateString("ko-KR")}에 받아 저장해 둔 풀이입니다.` : ""}
    </p>
  </div>
);
