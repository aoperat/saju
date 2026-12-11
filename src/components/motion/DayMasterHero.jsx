import { CHEONGAN, CHEONGAN_ELEMENT } from "../../data/constants.js";
import { ELEMENT_INFO } from "../../data/elementInfo.js";
import KineticText from "./KineticText.jsx";
import { ELEMENT_HEX, GAN_HANJA } from "./shared.js";
import "./motion.css";
import "./cosmos.css";

// 일간(태어난 날의 천간)을 자연물에 빗댄 전통적인 표현
const DAY_MASTER = {
  갑: { image: "곧게 뻗는 큰 나무", trait: "굽히지 않고 위로 자라는 사람" },
  을: { image: "바람에 눕는 풀과 덩굴", trait: "부드럽게 휘어 끝내 살아남는 사람" },
  병: { image: "하늘의 태양", trait: "숨김없이 세상을 비추는 사람" },
  정: { image: "어둠 속의 촛불", trait: "가까운 곳을 따뜻하게 밝히는 사람" },
  무: { image: "묵직한 큰 산", trait: "흔들리지 않고 품어 주는 사람" },
  기: { image: "기름진 논밭", trait: "조용히 길러 내는 사람" },
  경: { image: "단단한 무쇠", trait: "벼려질수록 날이 서는 사람" },
  신: { image: "빛나는 보석", trait: "섬세하게 다듬어진 사람" },
  임: { image: "깊고 넓은 바다", trait: "모든 것을 받아들이며 흐르는 사람" },
  계: { image: "스며드는 이슬비", trait: "소리 없이 적시는 사람" },
};

/**
 * 결과 화면의 첫 장면. 입자가 일간 한자로 모이고, 한 줄 요약이 크게 등장한다.
 */
const DayMasterHero = ({ dayPillar }) => {
  const gan = dayPillar?.gan;
  const info = DAY_MASTER[gan];
  if (!info) return null;

  const element = CHEONGAN_ELEMENT[gan];
  const hanja = GAN_HANJA[CHEONGAN.indexOf(gan)];
  const color = ELEMENT_HEX[element];

  return (
    <div className="cz-daymaster">
      <div className="cz-lead-space" aria-hidden="true" />
      <p className="cz-eyebrow mg-fade-late" style={{ animationDelay: "0.5s" }}>
        <b>日干</b> / 나를 나타내는 글자
      </p>
      <h2 className="cz-display">
        <KineticText by="word" text={info.image} punch delay={0.7} stagger={0.14} className="block" />
      </h2>
      <KineticText
        as="p"
        by="word"
        text={info.trait}
        delay={1.3}
        stagger={0.08}
        className="block text-xl text-stone-300"
      />
      <p className="mg-fade-late flex items-center gap-3" style={{ animationDelay: "1.9s" }}>
        <span className="text-5xl font-bold leading-none" style={{ color, textShadow: `0 0 40px ${color}` }}>
          {hanja}
        </span>
        <span
          className={`text-xs px-2.5 py-1 rounded font-medium ${ELEMENT_INFO[element]?.bgColor} ${ELEMENT_INFO[element]?.textColor}`}
        >
          {gan}{element} 일간
        </span>
      </p>
    </div>
  );
};

export default DayMasterHero;
