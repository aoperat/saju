import { useEffect, useRef, useState } from "react";

// 오행 순서(상생 방향)와 SVG에서 쓰는 색상
export const ELEMENT_ORDER = ["목", "화", "토", "금", "수"];

export const ELEMENT_HEX = {
  목: "#34d399",
  화: "#f87171",
  토: "#fbbf24",
  금: "#cbd5e1",
  수: "#60a5fa",
};

export const GAN_HANJA = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
export const JI_HANJA = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// 요소가 화면에 처음 들어올 때 true가 되는 훅
export const useInView = (threshold = 0.3) => {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || inView) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [inView, threshold]);

  return [ref, inView];
};

// 숫자가 목표값까지 부드럽게 올라가는 훅
export const useCountUp = (target, active, duration = 800) => {
  const [value, setValue] = useState(0);
  const fromRef = useRef(0);

  useEffect(() => {
    if (!active) return;
    if (prefersReducedMotion()) {
      fromRef.current = target;
      setValue(target);
      return;
    }
    const from = fromRef.current;
    const start = performance.now();
    let raf = 0;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = from + (target - from) * eased;
      fromRef.current = next;
      setValue(next);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, active, duration]);

  return Math.round(value);
};

// 컨테이너의 자식 카드들이 화면에 들어올 때 하나씩 떠오르게 한다.
// data-reveal-group이 붙은 자식은 그 안의 항목들을 각각 대상으로 삼고,
// data-no-reveal이 붙은 자식은 건너뛴다(자체 등장 연출이 있는 경우).
export const useRevealChildren = (ref, active) => {
  useEffect(() => {
    const root = ref.current;
    if (!root || !active || typeof IntersectionObserver === "undefined") return;

    const targets = [...root.children]
      .flatMap((child) =>
        child.hasAttribute("data-reveal-group") ? [...child.children] : [child]
      )
      .filter((el) => !el.hasAttribute("data-no-reveal"));

    const observer = new IntersectionObserver(
      (entries) => {
        entries
          .filter((entry) => entry.isIntersecting)
          .forEach((entry, i) => {
            entry.target.style.transitionDelay = `${i * 90}ms`;
            entry.target.classList.add("is-in");
            observer.unobserve(entry.target);
          });
      },
      { threshold: 0.12, rootMargin: "0px 0px -6% 0px" }
    );

    targets.forEach((el) => {
      el.classList.add("mg-reveal");
      observer.observe(el);
    });

    return () => {
      observer.disconnect();
      targets.forEach((el) => {
        el.classList.remove("mg-reveal", "is-in");
        el.style.transitionDelay = "";
      });
    };
  }, [ref, active]);
};
