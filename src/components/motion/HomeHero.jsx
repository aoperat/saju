import { useEffect, useState } from "react";
import KineticText from "./KineticText.jsx";
import { GAN_HANJA, JI_HANJA } from "./shared.js";
import "./motion.css";
import "./cosmos.css";

// 육십갑자: 하늘의 글자가 띠처럼 흐른다
const SIXTY = Array.from({ length: 60 }, (_, i) => GAN_HANJA[i % 10] + JI_HANJA[i % 12]);

// 첫 등장만 길게 보여주고, 그 뒤로는 바로 나타난다
let introPlayed = false;

// 글이 나타나기 시작하는 시각(초). 좁은 화면에서는 별이 태극으로 모이는 것을 먼저 보여 준 뒤,
// 그 위로 제목과 입력 칸이 올라온다.
const introBase = () => {
  if (introPlayed) return 0;
  const small = typeof window !== "undefined" && window.innerWidth < 1024;
  const calm = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  return small && !calm ? 2.3 : 0.9;
};

/** 홈 첫 화면에서 제목 뒤를 이어 나타나는 덩어리(입력 폼 등) */
export const IntroFade = ({ after = 0, className = "", children }) => {
  const [base] = useState(introBase);
  return (
    <div className={`mg-fade-late ${className}`} style={{ animationDelay: `${base + after}s` }}>
      {children}
    </div>
  );
};

/** 좁은 화면에서 글이 올라올 때 뒤의 별빛을 한 톤 가라앉히는 막 */
export const IntroScrim = () => {
  const [base] = useState(introBase);
  return <div className="cz-home-scrim" style={{ animationDelay: `${Math.max(0, base - 0.3)}s` }} aria-hidden="true" />;
};

/**
 * 홈 첫 화면의 글. 무대(Cosmos)에서 별이 태극으로 모이는 동안
 * 큰 제목이 단어 단위로 올라온다.
 */
const HomeHero = () => {
  const [base] = useState(introBase);

  useEffect(() => {
    introPlayed = true;
  }, []);

  return (
    <header className="cz-home-head">
      <p className="cz-eyebrow mg-fade-late" style={{ animationDelay: `${base}s` }}>
        <b>四柱命理</b> / 만세력 · 원전 풀이
      </p>
      <h1 className="cz-display">
        <KineticText by="word" text="별이 글자가 되는 밤," highlight={["글자"]} delay={base + 0.1} stagger={0.11} className="block" />
        <KineticText by="word" text="당신의 여덟 글자를 읽습니다." highlight={["여덟"]} delay={base + 0.5} stagger={0.11} className="block" />
      </h1>
      <p className="cz-monoline cz-wide-only mg-fade-late" style={{ animationDelay: `${base + 1.0}s` }}>
        Every birth has a chart. Every chart can be read.
      </p>
      <p className="cz-lede mg-fade-late" style={{ animationDelay: `${base + 1.15}s` }}>
        태어난 순간의 절기와 음양력을 맞춰 네 기둥을 세우고, 적천수·궁통보감의 해당 구절을 근거로 풀어 드립니다.
        만세력은 이 기기 안에서 계산됩니다.
      </p>

      <div
        className="mg-marquee cz-wide-only mg-fade-late text-amber-500/30 text-xs"
        style={{ animationDelay: `${base + 1.3}s` }}
        aria-hidden="true"
      >
        <div className="mg-marquee-track">
          {[0, 1].map((copy) => (
            <span key={copy} className="mg-marquee-group">
              {SIXTY.map((pair) => (
                <span key={pair}>{pair}</span>
              ))}
            </span>
          ))}
        </div>
      </div>
    </header>
  );
};

export default HomeHero;
