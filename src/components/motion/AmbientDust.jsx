import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "./shared.js";

const COUNT = 90;
const LINK_RADIUS = 170;

/**
 * 화면 전체에 천천히 떠오르는 금빛 별먼지. 마우스를 움직이면 깊이에 따라 살짝 밀리고,
 * 커서 가까이의 별들은 밀려나면서 커서와 선으로 이어져 별자리처럼 보인다.
 */
const AmbientDust = () => {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!ctx) return;

    const reduce = prefersReducedMotion();
    let width = 0;
    let height = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const motes = Array.from({ length: COUNT }, () => ({
      x: Math.random(),
      y: Math.random(),
      depth: 0.3 + Math.random() * 0.7,
      radius: 0.6 + Math.random() * 1.5,
      speed: 0.004 + Math.random() * 0.012,
      phase: Math.random() * Math.PI * 2,
    }));

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    let mx = 0;
    let my = 0;
    let px = 0;
    let py = 0;
    let cx = -9999;
    let cy = -9999;
    const onPointer = (e) => {
      mx = e.clientX / window.innerWidth - 0.5;
      my = e.clientY / window.innerHeight - 0.5;
      cx = e.clientX;
      cy = e.clientY;
    };
    const onLeave = () => {
      cx = cy = -9999;
    };

    let raf = 0;
    let last = performance.now();
    const draw = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = now / 1000;
      px += (mx - px) * 0.04;
      py += (my - py) * 0.04;

      ctx.clearRect(0, 0, width, height);
      for (const m of motes) {
        m.y -= m.speed * m.depth * dt;
        if (m.y < -0.03) {
          m.y = 1.03;
          m.x = Math.random();
        }
        let x = (m.x + Math.sin(t * 0.25 + m.phase) * 0.012) * width - px * 46 * m.depth;
        let y = m.y * height - py * 46 * m.depth;

        // 커서 근처: 밀려나고, 커서와 선으로 이어진다
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy);
        if (dist < LINK_RADIUS && dist > 0.001) {
          const near = 1 - dist / LINK_RADIUS;
          x += (dx / dist) * near * 22;
          y += (dy / dist) * near * 22;
          ctx.strokeStyle = `rgba(252, 211, 77, ${0.32 * near})`;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(x, y);
          ctx.stroke();
        }
        const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.8 + m.phase));
        const r = m.radius * m.depth;
        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
        glow.addColorStop(0, `rgba(252, 211, 77, ${0.55 * twinkle * m.depth})`);
        glow.addColorStop(1, "rgba(252, 211, 77, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, r * 4, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!reduce) raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    return () => {
      document.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointer);
    };
  }, []);

  return <canvas ref={ref} className="absolute inset-0 w-full h-full" aria-hidden="true" />;
};

export default AmbientDust;
