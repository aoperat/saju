import { useEffect, useState } from "react";
import {
  CHEONGAN,
  JIJI,
  CHEONGAN_ELEMENT,
  JIJI_ELEMENT,
} from "../../data/constants.js";
import { ELEMENT_INFO } from "../../data/elementInfo.js";
import { ELEMENT_HEX, ELEMENT_ORDER, GAN_HANJA, JI_HANJA } from "./shared.js";
import { TaegeukSymbol } from "../Symbols.jsx";
import ParticleMorph from "./ParticleMorph.jsx";
import "./motion.css";

// 기둥이 자리에 꽂히는 순서(年 → 月 → 日 → 時)와 화면 배치 순서
const LAND_ORDER = ["year", "month", "day", "time"];
const SLOTS = [
  { key: "time", label: "時柱" },
  { key: "day", label: "日柱" },
  { key: "month", label: "月柱" },
  { key: "year", label: "年柱" },
];

/**
 * 로딩 화면: 나침반 한가운데의 입자가 기둥의 글자로 뭉쳤다가, 그 기둥이 자리에 꽂힌다.
 * step(로딩 문구 단계)에 따라 오행 색, 혜성 궤도, 중심 빛이 차례로 켜진다.
 */
const TAEGEUK = { kind: "taegeuk" };
const MORPH_INTERVAL = 850;
const LAND_DELAY = 600;

// 기둥(한글 간지)을 입자가 그릴 한자 두 글자로 바꾼다. 시간을 모르면 null
const pillarToShape = (pillar) => {
  const ganIndex = CHEONGAN.indexOf(pillar?.gan);
  const jiIndex = JIJI.indexOf(pillar?.ji);
  if (ganIndex < 0 || jiIndex < 0) return null;
  return {
    kind: "text",
    chars: [
      { ch: GAN_HANJA[ganIndex], color: ELEMENT_HEX[CHEONGAN_ELEMENT[pillar.gan]] },
      { ch: JI_HANJA[jiIndex], color: ELEMENT_HEX[JIJI_ELEMENT[pillar.ji]] },
    ],
  };
};

const LoadingRitual = ({ saju, steps, step }) => {
  const [landed, setLanded] = useState(0);
  const [shape, setShape] = useState(TAEGEUK);

  useEffect(() => {
    const timers = [];
    LAND_ORDER.forEach((key, i) => {
      const at = 300 + i * MORPH_INTERVAL;
      const pillarShape = pillarToShape(saju?.[key]);
      // 입자가 먼저 글자로 뭉치고, 잠시 뒤 기둥이 자리에 꽂힌다
      if (pillarShape) timers.push(setTimeout(() => setShape(pillarShape), at));
      timers.push(setTimeout(() => setLanded(i + 1), at + LAND_DELAY));
    });
    timers.push(
      setTimeout(
        () => setShape(TAEGEUK),
        300 + LAND_ORDER.length * MORPH_INTERVAL + 200
      )
    );
    return () => timers.forEach(clearTimeout);
  }, [saju]);

  const landedKeys = LAND_ORDER.slice(0, landed);
  const onGan = new Set(landedKeys.map((k) => saju?.[k]?.gan));
  const onJi = new Set(landedKeys.map((k) => saju?.[k]?.ji));

  const counts = { 목: 0, 화: 0, 토: 0, 금: 0, 수: 0 };
  if (saju) {
    LAND_ORDER.forEach((k) => {
      const ganEl = CHEONGAN_ELEMENT[saju[k].gan];
      const jiEl = JIJI_ELEMENT[saju[k].ji];
      if (ganEl) counts[ganEl]++;
      if (jiEl) counts[jiEl]++;
    });
  }

  const showElements = step >= 1;

  return (
    <div className="flex flex-col items-center justify-center min-h-screen space-y-7 animate-fade-in">
      {/* 나침반 */}
      <div className="relative w-72 h-72">
      <svg viewBox="-160 -160 320 320" className="absolute inset-0 w-full h-full" aria-hidden="true">
        <circle r="152" fill="none" stroke="rgba(245,158,11,0.18)" strokeWidth="1" />
        <circle
          r="121"
          fill="none"
          stroke="rgba(245,158,11,0.22)"
          strokeWidth="3"
          strokeDasharray="1 5.33"
        />
        <circle r="84" fill="none" stroke="rgba(245,158,11,0.18)" strokeWidth="1" />

        {/* 혜성 궤도: 대운을 읽는 단계부터 */}
        <circle
          r="152"
          fill="none"
          stroke="#fbbf24"
          strokeWidth="2.5"
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray="14 86"
          className={`mg-comet ${step >= 2 ? "is-on" : ""}`}
        />

        {/* 지지 12자 */}
        <g className="mg-ritual-ring-a">
          {JI_HANJA.map((ch, i) => {
            const on = onJi.has(JIJI[i]);
            return (
              <text
                key={ch}
                transform={`rotate(${i * 30}) translate(0 -137)`}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="17"
                className={`mg-glyph ${on ? "is-on" : ""}`}
                style={{ "--c": ELEMENT_HEX[JIJI_ELEMENT[JIJI[i]]] }}
              >
                {ch}
              </text>
            );
          })}
        </g>

        {/* 천간 10자 */}
        <g className="mg-ritual-ring-b">
          {GAN_HANJA.map((ch, i) => {
            const on = onGan.has(CHEONGAN[i]);
            return (
              <text
                key={ch}
                transform={`rotate(${i * 36}) translate(0 -102)`}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="17"
                className={`mg-glyph ${on ? "is-on" : ""}`}
                style={{ "--c": ELEMENT_HEX[CHEONGAN_ELEMENT[CHEONGAN[i]]] }}
              >
                {ch}
              </text>
            );
          })}
        </g>

        {/* 중심 태극 */}
        <circle
          r="62"
          fill="#f59e0b"
          className={`mg-core-glow ${step >= 3 ? "is-on" : ""}`}
          style={{ filter: "blur(22px)" }}
        />
      </svg>
        {/* 중심의 입자: 태극 → 각 기둥의 글자 → 태극 */}
        <ParticleMorph
          shape={shape}
          className="absolute inset-[19%]"
          fallback={
            <div className="absolute inset-[30%] text-amber-400/70 animate-spin-slow">
              <TaegeukSymbol className="w-full h-full" />
            </div>
          }
        />
      </div>

      {/* 네 기둥 자리 */}
      <div className="grid grid-cols-4 gap-2 w-full max-w-xs">
        {SLOTS.map((slot) => {
          const isLanded = landedKeys.includes(slot.key);
          const pillar = saju?.[slot.key];
          const ganColor = ELEMENT_HEX[CHEONGAN_ELEMENT[pillar?.gan]];
          const jiColor = ELEMENT_HEX[JIJI_ELEMENT[pillar?.ji]];
          return (
            <div key={slot.key} className="text-center">
              <p className="text-xs text-amber-500/80 mb-1">{slot.label}</p>
              <div
                className={`mg-slot h-[84px] rounded-xl border flex flex-col items-center justify-center text-2xl font-bold ${
                  isLanded
                    ? "is-landed border-amber-600/50 bg-stone-800/70"
                    : "border-dashed border-stone-700 bg-stone-900/40"
                }`}
              >
                {isLanded && pillar && (
                  <>
                    <span
                      className="mg-land"
                      style={{ color: showElements && ganColor ? ganColor : "#fcd34d" }}
                    >
                      {pillar.gan}
                    </span>
                    <span
                      className="mg-land"
                      style={{
                        "--d": "0.12s",
                        color: showElements && jiColor ? jiColor : "#f87171",
                      }}
                    >
                      {pillar.ji}
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 오행 기운: 오행을 살피는 단계부터 */}
      <div className="flex justify-center gap-3 h-12">
        {ELEMENT_ORDER.map((el, i) => (
          <div
            key={el}
            className={`mg-chip flex flex-col items-center ${showElements ? "is-on" : ""}`}
            style={{ "--d": `${i * 0.12}s` }}
          >
            <span
              className="w-8 h-8 rounded-full border flex items-center justify-center text-sm"
              style={{
                color: ELEMENT_HEX[el],
                borderColor: ELEMENT_HEX[el],
                backgroundColor: `${ELEMENT_HEX[el]}22`,
                opacity: counts[el] > 0 ? 1 : 0.35,
              }}
            >
              {ELEMENT_INFO[el].hanja}
            </span>
            <span className="text-[10px] text-stone-400 mt-1">{counts[el]}</span>
          </div>
        ))}
      </div>

      {/* 단계 문구 */}
      <div className="text-center space-y-4">
        <p key={step} className="mg-step-text text-xl text-amber-300 tracking-widest">
          {steps[step]}
        </p>
        <div className="flex justify-center gap-2">
          {steps.map((_, i) => (
            <div
              key={i}
              className={`w-2 h-2 rounded-full transition-all duration-500 ${
                i <= step ? "bg-amber-500" : "bg-stone-700"
              }`}
            />
          ))}
        </div>
        <p className="text-stone-500 text-sm">잠시만 기다려 주십시오...</p>
      </div>
    </div>
  );
};

export default LoadingRitual;
