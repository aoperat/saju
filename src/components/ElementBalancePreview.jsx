import { ELEMENT_INFO } from "../data/elementInfo.js";
import ElementFlow from "./motion/ElementFlow.jsx";

/**
 * 오행 밸런스 변화 미리보기 컴포넌트
 * 선택한 상품의 오행이 적용되면 어떻게 밸런스가 변하는지 시각화
 */
const ElementBalancePreview = ({
  currentElements,
  selectedElement = null,
  showAnimation = true,
}) => {
  const previewElement = showAnimation ? selectedElement : null;

  return (
    <div className="p-4 bg-stone-800/50 rounded-xl border border-stone-700/50">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-sm font-medium text-stone-300">
          오행 밸런스 {selectedElement && "미리보기"}
        </h4>
        {selectedElement && (
          <span className={`text-xs px-2 py-1 rounded ${ELEMENT_INFO[selectedElement]?.bgColor} ${ELEMENT_INFO[selectedElement]?.textColor}`}>
            {ELEMENT_INFO[selectedElement]?.hanja} +5%
          </span>
        )}
      </div>

      {/* 선택한 오행의 자리가 차오르는 다이어그램 */}
      <ElementFlow
        percentages={currentElements}
        previewElement={previewElement}
      />

      {/* 균형 상태 표시 */}
      {selectedElement && (
        <div className="mt-3 pt-3 border-t border-stone-700">
          <p className="text-xs text-stone-400 text-center">
            <span className={ELEMENT_INFO[selectedElement]?.textColor}>
              {ELEMENT_INFO[selectedElement]?.hanja}({selectedElement})
            </span>
            {" "}기운이 보완되면 더 균형 잡힌 오행이 됩니다
          </p>
        </div>
      )}
    </div>
  );
};

export default ElementBalancePreview;
