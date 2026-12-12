import { POLICY } from "../saju/chart.js";
import { dayMasterFacts } from "../saju/strength.js";

const pad = (n) => String(n).padStart(2, "0");

/**
 * 명식 상세: 날짜(양력·음력), 기둥별 십신, 공망, 대운 방향, 일간의 힘(월령·뿌리), 계산 기준, 유의점.
 * 여기 나오는 값은 모두 계산 엔진에서 온 것이다.
 */
const ChartDetails = ({ chart }) => {
  const { solar, lunar, time, pillars, derived, uncertainty } = chart;
  const cols = [
    { label: "시주", p: pillars.hour },
    { label: "일주", p: pillars.day },
    { label: "월주", p: pillars.month },
    { label: "연주", p: pillars.year },
  ];
  const luck = derived.luck;
  const dm = dayMasterFacts(pillars);

  return (
    <div className="rz-card space-y-5">
      <p className="rz-kicker" style={{ marginBottom: 0 }}><b>曆</b> 만세력 상세</p>

      <dl className="rz-dl">
        <dt >양력</dt>
        <dd>
          {solar.year}년 {solar.month}월 {solar.day}일
          {time ? ` ${pad(time.hour)}:${pad(time.minute)}` : " · 시간 모름"}
        </dd>
        <dt >음력</dt>
        <dd>
          {lunar.year}년 {lunar.isLeapMonth ? "윤" : ""}
          {lunar.month}월 {lunar.day}일
        </dd>
        <dt >공망</dt>
        <dd>{derived.voidBranches.join(" · ") || "—"}</dd>
        {luck && (
          <>
            <dt >대운</dt>
            <dd>
              {luck.forward ? "순행" : "역행"} · {luck.startAge}세부터 10년 단위
            </dd>
          </>
        )}
        <dt >월령</dt>
        <dd>
          일간 {dm.element} · {dm.state}({{ 왕: "旺", 상: "相", 휴: "休", 수: "囚", 사: "死" }[dm.state]}) · {dm.inSeason ? "득령" : "실령"}
        </dd>
        <dt >뿌리</dt>
        <dd>
          {dm.roots.length
            ? dm.roots.map((r) => `${r.seat} ${r.branch}(${r.weight === "무거움" ? "무거움" : "가벼움"}·${r.why})`).join(" · ")
            : "지지에 없음"}
        </dd>
      </dl>

      <div className="grid grid-cols-4 gap-2 text-center">
        {cols.map(({ label, p }) => (
          <div key={label} className="rz-mini">
            <p className="text-[11px] text-stone-500 mb-1">{label}</p>
            {p ? (
              <>
                <p className="rz-mini-god">{p.tenGod?.stem ?? "—"}</p>
                <p className="text-base text-stone-100 my-0.5">
                  {p.stem}
                  {p.branch}
                </p>
                <p className="rz-mini-god">{p.tenGod?.branch ?? "—"}</p>
              </>
            ) : (
              <p className="text-sm text-stone-500 py-3">미상</p>
            )}
          </div>
        ))}
      </div>
      <p className="text-[11px] text-stone-500 -mt-2">위·아래 작은 글씨는 일간 기준 십신(十神)입니다.</p>

      {uncertainty.length > 0 && (
        <div className="rz-caution">
          <p className="text-xs text-amber-400 tracking-wide">계산상 유의점</p>
          <ul className="space-y-1.5">
            {uncertainty.map((u) => (
              <li key={u.code} className="text-sm text-stone-300 leading-relaxed">
                {u.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      <details className="text-xs text-stone-500">
        <summary className="cursor-pointer hover:text-stone-300">
          계산 기준: {POLICY.summary}
        </summary>
        <ul className="mt-2 space-y-1 list-disc pl-4 leading-relaxed">
          {POLICY.rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
          <li>
            엔진 {chart.engineVersion} · 기준 ID {chart.policyId}
          </li>
        </ul>
      </details>
    </div>
  );
};

export default ChartDetails;
