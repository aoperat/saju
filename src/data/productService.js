// 추천 상품 칸의 문구(오행별 추천 이유·메시지·색). 상품 목록은 sampleProducts.js 에 직접 넣어 둔다.
import { ELEMENT_INFO } from "./elementInfo.js";

/**
 * 상세 추천 이유 생성
 * @param {string} element - 오행
 * @param {number} percentage - 현재 비율
 * @param {Object} scoreBreakdown - 점수 분석 객체
 * @returns {Object} 상세 추천 이유
 */
export const getDetailedReason = (element, percentage, scoreBreakdown = {}) => {
  const deficiency = Math.round(15 - percentage);
  const colorText = ELEMENT_COLORS[element]?.text || "";
  const elementDesc = ELEMENT_INFO[element]?.desc || "";

  const reasons = [];

  // 주요 이유
  if (deficiency > 0) {
    reasons.push(`${element} 기운이 부족합니다`);
  }

  // 계절 이유
  if (scoreBreakdown.seasonBonus > 0) {
    reasons.push(`현재 계절에 특히 필요한 기운입니다`);
  }

  // 대운 이유
  if (scoreBreakdown.daeunBonus > 0) {
    reasons.push(`현재 대운에서 보완이 필요한 오행입니다`);
  }

  return {
    primary: reasons[0] || `${element} 기운 보완 추천`,
    secondary: reasons.slice(1),
    recommendation: `${colorText} 계열 아이템으로 보완하세요`,
    effect: elementDesc,
    deficiency,
  };
};

// 오행별 추천 메시지
export const ELEMENT_RECOMMENDATION_MESSAGE = {
  목: "성장과 창의력을 높여주는",
  화: "열정과 활력을 불어넣는",
  토: "안정과 균형을 가져다주는",
  금: "결단력과 실행력을 높여주는",
  수: "지혜와 유연성을 높여주는",
};

// 오행별 색상 정보
export const ELEMENT_COLORS = {
  목: { text: "녹색/청색", gradient: "from-emerald-600 to-green-700" },
  화: { text: "빨강/주황", gradient: "from-red-500 to-rose-600" },
  토: { text: "노랑/갈색", gradient: "from-yellow-600 to-amber-700" },
  금: { text: "흰색/은색", gradient: "from-slate-300 to-gray-400" },
  수: { text: "파랑/검정", gradient: "from-blue-600 to-indigo-700" },
};
