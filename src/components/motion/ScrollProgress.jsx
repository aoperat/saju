import { useEffect, useRef } from "react";
import "./motion.css";

/**
 * 화면 맨 위의 금빛 진행선. 스크롤한 만큼 채워진다.
 * 같은 스크롤 값을 --mg-scroll 변수로 내보내 배경 문양의 패럴랙스에 쓴다.
 */
const ScrollProgress = () => {
  const barRef = useRef(null);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, window.scrollY / max) : 0;
      if (barRef.current) barRef.current.style.transform = `scaleX(${ratio})`;
      document.documentElement.style.setProperty("--mg-scroll", String(window.scrollY));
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
      document.documentElement.style.removeProperty("--mg-scroll");
    };
  }, []);

  return (
    <div className="fixed top-0 left-0 right-0 h-[3px] z-50 pointer-events-none" aria-hidden="true">
      <div ref={barRef} className="mg-scroll-bar h-full" style={{ transform: "scaleX(0)" }} />
    </div>
  );
};

export default ScrollProgress;
