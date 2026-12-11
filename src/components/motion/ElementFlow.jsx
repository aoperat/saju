import { ELEMENT_INFO } from "../../data/elementInfo.js";
import { previewBalanceChange } from "../../utils/recommendationEngine.js";
import { ELEMENT_HEX, ELEMENT_ORDER, useCountUp, useInView } from "./shared.js";
import "./motion.css";

const CENTER = { x: 170, y: 172 };
const RADIUS = 98;
const BASE_R = 30;
const WEAK_THRESHOLD = 15;

const NODES = ELEMENT_ORDER.map((name, i) => {
  const angle = ((-90 + i * 72) * Math.PI) / 180;
  return {
    name,
    x: CENTER.x + RADIUS * Math.cos(angle),
    y: CENTER.y + RADIUS * Math.sin(angle),
  };
});

// 상생: 바깥으로 살짝 휜 곡선으로 이웃 오행을 잇는다
const generatingPath = (from, to) => {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  const cx = CENTER.x + (mx - CENTER.x) * 1.3;
  const cy = CENTER.y + (my - CENTER.y) * 1.3;
  return `M${from.x} ${from.y} Q${cx} ${cy} ${to.x} ${to.y}`;
};

const nodeRadius = (pct) => 15 + Math.min(pct, 50) * 0.38;

const PercentLabel = ({ x, y, value, active, color, weak }) => {
  const shown = useCountUp(value, active);
  return (
    <text
      x={x}
      y={y}
      textAnchor="middle"
      fontSize="12"
      fontWeight="600"
      fill={color}
      stroke="#0c0a09"
      strokeWidth="3"
      paintOrder="stroke"
    >
      {shown}%
      {weak && (
        <tspan fill="#a8a29e" fontWeight="400">
          {" "}
          부족
        </tspan>
      )}
    </text>
  );
};

/**
 * 오행 흐름 다이어그램.
 * - 바깥 곡선: 상생(木→火→土→金→水→木), 빛이 흐르는 방향이 돕는 방향
 * - 안쪽 별: 상극
 * - 부족한 오행은 점선 테두리가 깜빡이고, previewElement가 주어지면 그 자리가 차오른다
 */
const ElementFlow = ({ percentages, previewElement = null }) => {
  const [ref, inView] = useInView(0.35);

  const shown = previewElement
    ? previewBalanceChange(percentages, previewElement, 5)
    : percentages;

  const strongest = ELEMENT_ORDER.reduce((best, el) =>
    (percentages[el] || 0) > (percentages[best] || 0) ? el : best
  );

  return (
    <div ref={ref}>
      <svg
        viewBox="0 0 340 330"
        className={`mg-flow w-full max-w-sm mx-auto ${inView ? "is-in" : ""}`}
        role="img"
        aria-label={`오행 분포: ${ELEMENT_ORDER.map(
          (el) => `${el} ${Math.round(percentages[el] || 0)}%`
        ).join(", ")}`}
      >
        {/* 상극 (별 모양) */}
        {NODES.map((node, i) => {
          const target = NODES[(i + 2) % 5];
          return (
            <line
              key={`ke-${node.name}`}
              className="mg-ke"
              x1={node.x}
              y1={node.y}
              x2={target.x}
              y2={target.y}
              stroke="#a8a29e"
              strokeWidth="1"
            />
          );
        })}

        {/* 상생 (바깥 고리) */}
        {NODES.map((node, i) => {
          const target = NODES[(i + 1) % 5];
          const d = generatingPath(node, target);
          const color = ELEMENT_HEX[node.name];
          return (
            <g key={`sheng-${node.name}`}>
              <path
                className="mg-edge"
                d={d}
                pathLength="1"
                fill="none"
                stroke={color}
                strokeOpacity="0.35"
                strokeWidth="1.5"
                style={{ "--d": `${0.5 + i * 0.14}s` }}
              />
              <path
                className="mg-spark"
                d={d}
                pathLength="1"
                fill="none"
                stroke={color}
                strokeWidth="3"
                strokeLinecap="round"
                style={{ "--d": `${i * 0.48}s` }}
              />
            </g>
          );
        })}

        {/* 오행 노드 */}
        {NODES.map((node, i) => {
          const color = ELEMENT_HEX[node.name];
          const basePct = percentages[node.name] || 0;
          const pct = shown[node.name] || 0;
          const r = nodeRadius(pct);
          const isPreview = previewElement === node.name;
          const isWeak = basePct < WEAK_THRESHOLD && !isPreview;
          const isStrong = strongest === node.name && !previewElement;

          return (
            <g
              key={node.name}
              className="mg-node"
              style={{ "--d": `${i * 0.12}s` }}
            >
              {isStrong && (
                <circle
                  className="mg-strong-halo"
                  cx={node.x}
                  cy={node.y}
                  r={r + 8}
                  fill={color}
                />
              )}
              {isWeak && (
                <circle
                  className="mg-weak-ring"
                  cx={node.x}
                  cy={node.y}
                  r={r + 5}
                  fill="none"
                  stroke={color}
                  strokeWidth="1.5"
                  strokeDasharray="3 4"
                />
              )}
              {isPreview && (
                <>
                  <circle
                    key={`fill-${previewElement}`}
                    className="mg-fill-ring"
                    cx={node.x}
                    cy={node.y}
                    r={r + 6}
                    pathLength="1"
                    fill="none"
                    stroke={color}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    transform={`rotate(-90 ${node.x} ${node.y})`}
                  />
                  <text
                    x={node.x}
                    y={node.y - r - 14}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="700"
                    fill="#6ee7b7"
                  >
                    +5%
                  </text>
                </>
              )}
              <g
                className="mg-node-body"
                style={{ transform: `scale(${r / BASE_R})` }}
              >
                <circle cx={node.x} cy={node.y} r={BASE_R} fill="#1c1917" />
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={BASE_R}
                  fill={color}
                  fillOpacity={isPreview ? 0.4 : 0.2}
                  stroke={color}
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
              <text
                x={node.x}
                y={node.y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="16"
                fontWeight="700"
                fill={color}
              >
                {ELEMENT_INFO[node.name].hanja}
              </text>
              <PercentLabel
                x={node.x}
                y={node.y + r + 16}
                value={Math.round(pct)}
                active={inView}
                color={color}
                weak={isWeak}
              />
            </g>
          );
        })}
      </svg>

      <div className="flex justify-center gap-5 text-[11px] text-stone-500 mt-1">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-5 h-[2px] bg-amber-500/70 rounded"></span>
          相生 · 돕는 흐름
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-5 border-t border-dashed border-stone-500"></span>
          相剋 · 누르는 흐름
        </span>
      </div>
    </div>
  );
};

export default ElementFlow;
