import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "./shared.js";

const COUNT = 3200;
const SAMPLE = 160; // 모양을 그려 픽셀을 뽑는 캔버스 크기
const FONT = '700 {size}px "Noto Serif KR", "Nanum Myeongjo", "Batang", serif';

// 태극: 밝은 쪽과 어두운 쪽을 다른 색으로 칠해 두 톤의 입자가 되게 한다
const drawTaegeuk = (ctx, s) => {
  const c = s / 2;
  const R = s * 0.44;
  const bright = "#fcd34d";
  const dim = "#92400e";

  ctx.fillStyle = dim;
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = bright;
  ctx.beginPath();
  ctx.arc(c, c, R, -Math.PI / 2, Math.PI / 2);
  ctx.arc(c, c + R / 2, R / 2, Math.PI / 2, -Math.PI / 2, false);
  ctx.arc(c, c - R / 2, R / 2, Math.PI / 2, -Math.PI / 2, true);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(c, c - R / 2, R * 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = dim;
  ctx.beginPath();
  ctx.arc(c, c + R / 2, R * 0.15, 0, Math.PI * 2);
  ctx.fill();
};

// 글자: 위아래로 쌓아 그린다 (천간 위, 지지 아래)
const drawText = (ctx, s, chars) => {
  const n = chars.length;
  const size = n === 1 ? s * 0.8 : s * 0.47;
  ctx.font = FONT.replace("{size}", Math.round(size));
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  chars.forEach((item, i) => {
    ctx.fillStyle = item.color || "#fcd34d";
    ctx.fillText(item.ch, s / 2, (s * (i + 0.5)) / n + size * 0.04);
  });
};

// 모양을 그린 뒤 불투명한 픽셀을 뽑아 입자의 목표 좌표와 색으로 쓴다
const buildTargets = (shape) => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SAMPLE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (shape.kind === "text") drawText(ctx, SAMPLE, shape.chars);
  else drawTaegeuk(ctx, SAMPLE);

  const { data } = ctx.getImageData(0, 0, SAMPLE, SAMPLE);
  const candidates = [];
  for (let y = 0; y < SAMPLE; y++) {
    for (let x = 0; x < SAMPLE; x++) {
      const p = (y * SAMPLE + x) * 4;
      if (data[p + 3] <= 140) continue;
      // 어두운 영역은 입자를 성기게 뿌려 밝은 영역과 뚜렷이 구분되게 한다
      const lum = (data[p] + data[p + 1] + data[p + 2]) / 765;
      if (lum < 0.45 && Math.random() > 0.22) continue;
      candidates.push(y * SAMPLE + x);
    }
  }

  const pos = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 3);
  if (candidates.length === 0) return { pos, col };

  for (let i = 0; i < COUNT; i++) {
    const idx = candidates[(Math.random() * candidates.length) | 0];
    const px = (idx % SAMPLE) + Math.random();
    const py = Math.floor(idx / SAMPLE) + Math.random();
    pos[i * 3] = (px / SAMPLE - 0.5) * 2;
    pos[i * 3 + 1] = -(py / SAMPLE - 0.5) * 2;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 0.16;
    col[i * 3] = data[idx * 4] / 255;
    col[i * 3 + 1] = data[idx * 4 + 1] / 255;
    col[i * 3 + 2] = data[idx * 4 + 2] / 255;
  }
  return { pos, col };
};

const makeSprite = (THREE) => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.55)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
};

/**
 * Three.js 입자 모핑. shape가 바뀌면 입자 3,200개가 흩어졌다가 새 모양으로 모인다.
 *   shape = { kind: "taegeuk" } | { kind: "text", chars: [{ ch, color }] }
 * 마우스를 움직이면 시점이 따라 기운다. WebGL을 못 쓰면 fallback을 보여준다.
 */
const ParticleMorph = ({ shape, className = "", fallback = null }) => {
  const hostRef = useRef(null);
  const apiRef = useRef(null);
  const shapeRef = useRef(shape);
  const [failed, setFailed] = useState(false);
  const shapeKey = JSON.stringify(shape);

  shapeRef.current = shape;

  // 장면 만들기 (한 번)
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let cleanup = () => {};

    import("three")
      .then((THREE) => {
        if (disposed) return;
        const reduce = prefersReducedMotion();

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setClearColor(0x000000, 0);
        renderer.domElement.style.cssText = "width:100%;height:100%;display:block";
        host.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
        camera.position.z = 4.1;

        const cur = new Float32Array(COUNT * 3);
        const vel = new Float32Array(COUNT * 3);
        const colors = new Float32Array(COUNT * 3);
        const drawn = new Float32Array(COUNT * 3);
        const stiff = new Float32Array(COUNT);
        const phase = new Float32Array(COUNT);
        let target = buildTargets(shapeRef.current);
        let spinning = shapeRef.current.kind !== "text";

        for (let i = 0; i < COUNT; i++) {
          stiff[i] = 0.018 + Math.random() * 0.03;
          phase[i] = Math.random() * Math.PI * 2;
          for (let k = 0; k < 3; k++) {
            const j = i * 3 + k;
            // 처음엔 넓게 흩어져 있다가 모여든다
            cur[j] = reduce ? target.pos[j] : (Math.random() - 0.5) * 4;
            colors[j] = target.col[j];
          }
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(drawn, 3));
        geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        const sprite = makeSprite(THREE);
        const material = new THREE.PointsMaterial({
          size: 0.05,
          map: sprite,
          vertexColors: true,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const points = new THREE.Points(geometry, material);
        scene.add(points);

        const resize = () => {
          const size = Math.max(1, host.clientWidth);
          renderer.setSize(size, host.clientHeight || size, false);
          camera.aspect = size / (host.clientHeight || size);
          camera.updateProjectionMatrix();
        };
        resize();
        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(host);

        let mx = 0;
        let my = 0;
        const onPointer = (e) => {
          mx = e.clientX / window.innerWidth - 0.5;
          my = e.clientY / window.innerHeight - 0.5;
        };
        window.addEventListener("pointermove", onPointer, { passive: true });

        let visible = true;
        const visObserver = new IntersectionObserver(([entry]) => {
          visible = entry.isIntersecting;
        });
        visObserver.observe(host);

        let spin = 0;
        let last = performance.now();
        let raf = 0;

        const frame = (now) => {
          raf = requestAnimationFrame(frame);
          if (!visible || document.hidden) {
            last = now;
            return;
          }
          const dt = Math.min(0.05, (now - last) / 1000);
          last = now;
          const step = dt * 60;
          const t = now / 1000;

          for (let i = 0; i < COUNT; i++) {
            const s = stiff[i] * step;
            const wob = 0.014;
            for (let k = 0; k < 3; k++) {
              const j = i * 3 + k;
              vel[j] = (vel[j] + (target.pos[j] - cur[j]) * s) * 0.86;
              cur[j] += vel[j] * step;
              colors[j] += (target.col[j] - colors[j]) * 0.07 * step;
            }
            const j = i * 3;
            drawn[j] = cur[j] + Math.sin(t * 1.3 + phase[i]) * wob;
            drawn[j + 1] = cur[j + 1] + Math.cos(t * 1.1 + phase[i] * 1.7) * wob;
            drawn[j + 2] = cur[j + 2] + Math.sin(t * 0.9 + phase[i] * 2.3) * wob * 2;
          }
          geometry.attributes.position.needsUpdate = true;
          geometry.attributes.color.needsUpdate = true;

          // 태극은 돌고, 글자는 정면으로 돌아와 멈춘다
          if (spinning) {
            spin += dt * 0.45;
          } else {
            const nearest = Math.round(spin / (Math.PI * 2)) * Math.PI * 2;
            spin += (nearest - spin) * Math.min(1, 0.1 * step);
          }
          points.rotation.z = -spin;
          points.rotation.y = Math.sin(t * 0.6) * 0.3;

          camera.position.x += (mx * 1.6 - camera.position.x) * 0.05 * step;
          camera.position.y += (-my * 1.6 - camera.position.y) * 0.05 * step;
          camera.lookAt(0, 0, 0);
          renderer.render(scene, camera);
        };

        if (reduce) {
          drawn.set(cur);
          renderer.render(scene, camera);
        } else {
          raf = requestAnimationFrame(frame);
        }

        apiRef.current = {
          setShape(next) {
            target = buildTargets(next);
            spinning = next.kind !== "text";
            if (reduce) {
              cur.set(target.pos);
              drawn.set(target.pos);
              colors.set(target.col);
              geometry.attributes.position.needsUpdate = true;
              geometry.attributes.color.needsUpdate = true;
              points.rotation.set(0, 0, 0);
              renderer.render(scene, camera);
              return;
            }
            // 흩어지는 힘을 한 번 준 뒤 새 모양으로 끌려간다
            for (let j = 0; j < COUNT * 3; j++) {
              vel[j] += (Math.random() - 0.5) * 0.09;
            }
          },
        };

        cleanup = () => {
          cancelAnimationFrame(raf);
          window.removeEventListener("pointermove", onPointer);
          resizeObserver.disconnect();
          visObserver.disconnect();
          apiRef.current = null;
          geometry.dispose();
          material.dispose();
          sprite.dispose();
          renderer.dispose();
          renderer.forceContextLoss();
          renderer.domElement.remove();
        };
      })
      .catch((err) => {
        console.warn("입자 효과를 시작하지 못했습니다:", err);
        if (!disposed) setFailed(true);
      });

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  // 모양이 바뀌면 입자를 새 목표로 보낸다
  useEffect(() => {
    apiRef.current?.setShape(shapeRef.current);
  }, [shapeKey]);

  if (failed) return fallback;
  return <div ref={hostRef} className={className} aria-hidden="true" />;
};

export default ParticleMorph;
