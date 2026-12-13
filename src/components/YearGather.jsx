import { useEffect, useMemo, useState } from "react";
import { yearFlow } from "../saju/monthly.js";
import { ELEMENT_HEX } from "./motion/shared.js";

// 한 해 리포트를 기다리는 장면: 열두 달을 둥글게 세우고, 달마다 내 사주와 맺는 관계를 하나씩 모아 가운데로 보낸다.
// 화면에 흐르는 글자·기간·관계는 꾸민 것이 아니라 이 기기에서 계산한 값이다(서버가 리포트에 쓰는 것과 같은 계산, src/saju/monthly.js).
// 글을 쓰는 단계의 진행은 알 수 없어 어림한 시간으로만 넘긴다.

const STEM_HANJA = { 갑: "甲", 을: "乙", 병: "丙", 정: "丁", 무: "戊", 기: "己", 경: "庚", 신: "辛", 임: "壬", 계: "癸" };
const BRANCH_HANJA = { 자: "子", 축: "丑", 인: "寅", 묘: "卯", 진: "辰", 사: "巳", 오: "午", 미: "未", 신: "申", 유: "酉", 술: "戌", 해: "亥" };

// 단계가 바뀌는 때(초). YearReport 의 단계 글과 같은 순서다.
export const GATHER_STEPS = [
  [0, "그해와 달의 글자를 세웁니다"],
  [6, "달마다 내 사주와 맺는 관계를 살핍니다"],
  [16, "달마다의 흐름을 씁니다"],
  [32, "근거 구절을 확인합니다"],
];
const SET_GAP = 0.45; // 달 하나를 세우는 간격
const SCAN_AT = 6;
const SCAN_GAP = 0.8; // 달 하나를 살피는 간격
const WRITE_AT = 16;
const CHECK_AT = 32;

const md = (iso) => `${Number(iso.slice(5, 7))}.${Number(iso.slice(8, 10))}`;
const C = 160; // 판의 중심
const R = 118; // 달이 놓이는 원의 반지름

/** 그 달이 명식과 맺는 관계를 한 줄로: "일주와 충 · 월주와 천간합" */
function relationText(month) {
  const parts = month.relations.flatMap((r) => [...r.stem, ...r.branch].map((name) => `${r.pillar}와 ${name}`));
  if (parts.length === 0) return "뚜렷한 관계 없음";
  return parts.length > 2 ? `${parts.slice(0, 2).join(" · ")} 외 ${parts.length - 2}` : parts.join(" · ");
}
const relationCount = (month) => month.relations.reduce((n, r) => n + r.stem.length + r.branch.length, 0);

export default function YearGather({ pillars, year }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const id = setInterval(() => setT((Date.now() - started) / 1000), 200);
    return () => clearInterval(id);
  }, []);

  const flow = useMemo(() => yearFlow(pillars, year), [pillars, year]);
  const months = flow.months;
  const total = months.reduce((n, m) => n + relationCount(m), 0);

  // 시간 순서대로 쌓이는 기록
  const events = useMemo(() => {
    const list = [];
    months.forEach((m, i) => {
      const gz = `${STEM_HANJA[m.stem]}${BRANCH_HANJA[m.branch]}月`;
      list.push({ at: i * SET_GAP, tag: "세움", gz, text: `${md(m.from)}—${md(m.until)} · ${m.term}부터` });
      list.push({ at: SCAN_AT + i * SCAN_GAP, tag: "관계", gz, text: relationText(m), hit: relationCount(m) > 0 });
    });
    list.push({ at: WRITE_AT, tag: "보냄", gz: "", text: `열두 달과 관계 ${total}가지를 넘겨 달마다의 글을 씁니다` });
    list.push({ at: CHECK_AT, tag: "확인", gz: "", text: "쓴 글이 가리키는 옛 책 대목을 하나씩 맞대어 봅니다" });
    return list.sort((a, b) => a.at - b.at);
  }, [months, total]);

  const set = Math.min(months.length, Math.floor(t / SET_GAP) + 1);
  const scanned = t < SCAN_AT ? 0 : Math.min(months.length, Math.floor((t - SCAN_AT) / SCAN_GAP) + 1);
  const scanning = t >= SCAN_AT && t < WRITE_AT ? scanned - 1 : -1;
  const found = months.slice(0, scanned).reduce((n, m) => n + relationCount(m), 0);
  const writing = t >= WRITE_AT;
  const log = events.filter((e) => e.at <= t).slice(-4);

  return (
    <div className={`yg${writing ? " is-writing" : ""}`} aria-hidden="true">
      <div className="yg-stage">
        <span className="yg-sweep" />
        <svg viewBox="0 0 320 320" className="yg-dial">
          <circle cx={C} cy={C} r={R} className="yg-orbit" />
          <circle cx={C} cy={C} r={R - 34} className="yg-orbit is-in" />
          {months.map((m, i) => {
            const a = ((i * 30 - 90) * Math.PI) / 180;
            const x = C + R * Math.cos(a);
            const y = C + R * Math.sin(a);
            const state = i >= set ? "is-off" : i === scanning ? "is-scan" : i < scanned ? "is-got" : "is-set";
            return (
              <g key={m.index} className={`yg-node ${state}`} style={{ "--yg-el": ELEMENT_HEX[m.elements[1]], "--yg-i": i }}>
                {/* 달에서 가운데로 가는 길: 살핀 달부터 값이 흘러 들어간다 */}
                <line x1={C + (R - 20) * Math.cos(a)} y1={C + (R - 20) * Math.sin(a)} x2={C + 50 * Math.cos(a)} y2={C + 50 * Math.sin(a)} className="yg-spoke" />
                <circle cx={x} cy={y} r="17" className="yg-ring" />
                <text x={x} y={y} className="yg-glyph" textAnchor="middle" dominantBaseline="central">
                  {BRANCH_HANJA[m.branch]}
                </text>
                {relationCount(m) > 0 && <circle cx={C + (R + 25) * Math.cos(a)} cy={C + (R + 25) * Math.sin(a)} r="2.2" className="yg-hit" />}
              </g>
            );
          })}
        </svg>
        <div className="yg-core">
          <i className="rz-ring" />
          <i className="rz-ring is-2" />
          <b lang="zh">
            {STEM_HANJA[flow.stem]}
            {BRANCH_HANJA[flow.branch]}
          </b>
        </div>
      </div>

      <dl className="yg-counts">
        <div>
          <dt>세운 달</dt>
          <dd>
            {set}
            <small>/{months.length}</small>
          </dd>
        </div>
        <div>
          <dt>살핀 달</dt>
          <dd>
            {scanned}
            <small>/{months.length}</small>
          </dd>
        </div>
        <div>
          <dt>찾은 관계</dt>
          <dd>
            {found}
            <small>가지</small>
          </dd>
        </div>
      </dl>

      <ol className="yg-log">
        {log.map((e, i) => (
          <li key={`${e.at}-${e.tag}-${e.gz}`} className={`${i === log.length - 1 ? "is-new" : ""}${e.hit ? " is-hit" : ""}`}>
            <span>{e.tag}</span>
            {e.gz && <b lang="zh">{e.gz}</b>}
            <em>{e.text}</em>
          </li>
        ))}
      </ol>
    </div>
  );
}
