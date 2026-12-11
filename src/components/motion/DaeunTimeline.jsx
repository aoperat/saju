import { useEffect, useRef, useState } from "react";
import { getAgeGroup } from "../../utils/sajuCalculations.js";
import { ELEMENT_HEX, prefersReducedMotion } from "./shared.js";
import "./motion.css";
import "./cosmos.css";

/**
 * 대운 타임라인. 스크롤을 내리는 만큼 세로선이 그려지고,
 * 선이 지나간 시기가 차례로 떠오른다. 현재 나이가 속한 대운은 강조한다.
 */
const DaeunTimeline = ({ daeun, age }) => {
  const ref = useRef(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setProgress(1);
      return;
    }
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const raw = (window.innerHeight * 0.72 - rect.top) / rect.height;
      const clamped = Math.min(1, Math.max(0, raw));
      // 한 번 그려진 선은 위로 스크롤해도 지워지지 않는다
      setProgress((prev) => Math.max(prev, clamped));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div>
      <div className="rz-card">
        <p className="rz-kicker"><b>流年</b> 10년 주기의 흐름</p>

        <div ref={ref} className="relative pl-10">
          {/* 레일과 진행선 */}
          <div className="absolute left-[11px] top-0 bottom-0 w-[1px] bg-white/10 rounded"></div>
          <div
            className="mg-tl-progress absolute left-[11px] top-0 w-[2px] rounded bg-gradient-to-b from-amber-700 via-amber-500 to-amber-300"
            style={{ height: `${progress * 100}%` }}
          >
            <span className="absolute -bottom-1 -left-[3px] w-2 h-2 rounded-full bg-amber-200 shadow-[0_0_10px_3px_rgba(251,191,36,0.7)]"></span>
          </div>

          <div className="space-y-3">
            {daeun.map((d, i) => {
              const start = parseInt(d.age, 10);
              const isNow = age >= start && age <= start + 9;
              const isOn = progress >= (i + 0.4) / daeun.length;
              const color = ELEMENT_HEX[d.element];
              const keyword = getAgeGroup(start + 5).description;

              return (
                <div
                  key={i}
                  className={`mg-tl-item relative ${isOn ? "is-on" : ""}`}
                >
                  {/* 레일 위의 점 */}
                  <span
                    className="mg-tl-dot absolute -left-[35px] top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2"
                    style={{
                      borderColor: isOn ? color : "#44403c",
                      backgroundColor: isOn ? color : "#1c1917",
                      boxShadow: isOn && isNow ? `0 0 12px 2px ${color}` : "none",
                    }}
                  >
                    {isOn && isNow && (
                      <span
                        className="mg-tl-ping absolute inset-0 rounded-full"
                        style={{ backgroundColor: color }}
                      ></span>
                    )}
                  </span>

                  <div
                    className={`rz-luck ${isNow ? "is-now" : ""}`}
                  >
                    <p className="rz-luck-gz">
                      {d.gan}
                      {d.ji}
                    </p>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-stone-200 flex items-center gap-2">
                        {d.age}
                        {isNow && (
                          <span className="rz-now">NOW</span>
                        )}
                      </p>
                      <p className="text-xs text-stone-500 truncate">{keyword}</p>
                    </div>
                    <span className="rz-el" style={{ "--rz-el": color }}>
                      {d.element}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export default DaeunTimeline;
