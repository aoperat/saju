import { CHEONGAN, JIJI, CHEONGAN_ELEMENT, JIJI_ELEMENT } from "../../data/constants.js";
import { ELEMENT_HEX, GAN_HANJA, JI_HANJA } from "./shared.js";
import "./motion.css";
import "./cosmos.css";

const Glyph = ({ char, hanja, element, offset }) => {
  const color = element ? ELEMENT_HEX[element] : "#57534e";
  return (
    <div className="relative" style={{ "--o": offset }}>
      {element && <span className="mg-bleed" style={{ "--c": color }} />}
      <p className="mg-ink rz-hanja" style={{ color, textShadow: element ? `0 0 26px ${color}66` : "none" }}>
        {hanja || "？"}
      </p>
      <p className="mg-fade rz-reading">
        {element ? (
          <>
            {char} <i style={{ color }}>{element}</i>
          </>
        ) : (
          "미상"
        )}
      </p>
    </div>
  );
};

/**
 * 사주팔자 네 기둥. 年 → 月 → 日 → 時 순서(오른쪽에서 왼쪽)로 한 기둥씩 나타나고,
 * 글자는 먹이 스미듯 드러난 뒤 오행 색이 번진다. 색은 오행에만 쓴다.
 */
const SajuPillars = ({ saju }) => {
  const pillars = [
    { label: "時", sub: "시주", ...saju.time },
    { label: "日", sub: "일주 · 나", me: true, ...saju.day },
    { label: "月", sub: "월주", ...saju.month },
    { label: "年", sub: "연주", ...saju.year },
  ];

  return (
    <div className="rz-card" data-no-reveal>
      <p className="rz-kicker"><b>八字</b> 여덟 글자</p>
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        {pillars.map((pillar, i) => (
          <div
            key={i}
            className={`mg-pillar rz-pillar ${pillar.me ? "is-me" : ""}`}
            style={{ "--d": `${1.4 + (pillars.length - 1 - i) * 0.55}s` }}
          >
            <p className="rz-pillar-head">
              <b>{pillar.label}</b>
              <span>{pillar.sub}</span>
            </p>
            <Glyph
              char={pillar.gan}
              hanja={GAN_HANJA[CHEONGAN.indexOf(pillar.gan)]}
              element={CHEONGAN_ELEMENT[pillar.gan]}
              offset="0.2s"
            />
            <span className="rz-pillar-rule" />
            <Glyph
              char={pillar.ji}
              hanja={JI_HANJA[JIJI.indexOf(pillar.ji)]}
              element={JIJI_ELEMENT[pillar.ji]}
              offset="0.45s"
            />
          </div>
        ))}
      </div>
    </div>
  );
};

export default SajuPillars;
