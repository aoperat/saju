import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion, ELEMENT_HEX } from "./shared.js";
import "./cosmos.css";

/**
 * 화면 전체를 쓰는 입자 무대. 스크롤로 지금 보고 있는 구역([data-cosmos="이름"])에 맞춰
 * 수천 개의 별이 태극 → 일간 글자 → 네 기둥 → 오행 성단 → 대운의 강으로 다시 모인다.
 *
 *   scenes   = { 이름: 장면 정의 }
 *   fallback = [data-cosmos] 구역이 없을 때 쓸 장면 이름
 *
 * 장면 정의
 *   { kind: "taegeuk" }
 *   { kind: "glyph", ch, color }
 *   { kind: "pillars", cols: [[{ch,color},{ch,color}] ×4] }
 *   { kind: "elements", items: [{ name, hanja, pct }] }
 *   { kind: "river", nodes: [{ label, sub, element, current }] }
 *   { kind: "stars" }
 */

const FONT = '700 {size}px "Noto Serif KR", "Nanum Myeongjo", "Batang", serif';
const GOLD = [0.99, 0.83, 0.42];
const GOLD_DIM = [0.62, 0.38, 0.12];
const PALE = [0.86, 0.9, 1.0];

const hexToRgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

// --- 캔버스에 그린 그림에서 점을 뽑는다 ---
function sampleCanvas(w, h, draw, sparseDark = false) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  draw(ctx, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const cand = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (data[p + 3] <= 140) continue;
      if (sparseDark) {
        const lum = (data[p] + data[p + 1] + data[p + 2]) / 765;
        if (lum < 0.45 && Math.random() > 0.3) continue;
      }
      cand.push(y * w + x);
    }
  }
  const m = Math.max(w, h);
  return (out) => {
    if (cand.length === 0) return false;
    const idx = cand[(Math.random() * cand.length) | 0];
    const px = (idx % w) + Math.random();
    const py = Math.floor(idx / w) + Math.random();
    out[0] = ((px - w / 2) / m) * 2;
    out[1] = ((py - h / 2) / m) * 2;
    out[2] = (Math.random() - 0.5) * 0.12;
    out[3] = data[idx * 4] / 255;
    out[4] = data[idx * 4 + 1] / 255;
    out[5] = data[idx * 4 + 2] / 255;
    return true;
  };
}

const drawTaegeuk = (ctx, s) => {
  const c = s / 2;
  const R = s * 0.4;
  ctx.fillStyle = "#92400e";
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fcd34d";
  ctx.beginPath();
  ctx.arc(c, c, R, -Math.PI / 2, Math.PI / 2);
  ctx.arc(c, c + R / 2, R / 2, Math.PI / 2, -Math.PI / 2, false);
  ctx.arc(c, c - R / 2, R / 2, Math.PI / 2, -Math.PI / 2, true);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(c, c - R / 2, R * 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#92400e";
  ctx.beginPath();
  ctx.arc(c, c + R / 2, R * 0.15, 0, Math.PI * 2);
  ctx.fill();
};

// --- 장면별 점 만들기: fill(i, out) 이 i 번째 입자의 [x,y,z,r,g,b] 를 채운다 ---
function buildScene(spec, count) {
  const n = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const out = new Float32Array(6);
  let labels = [];
  let spin = 0; // 회전 속도(rad/s). 0 이면 정면으로 돌아와 멈춘다
  let ringSpin = 0; // 뒤쪽 입자(고리·먼지)만 도는 속도
  let ringFrom = 1; // 전체 중 이 비율부터가 고리·먼지
  let fill;

  const ring = (radius, rgb, jitter = 0.012) => {
    const a = Math.random() * Math.PI * 2;
    const r = radius + gauss() * jitter;
    out[0] = Math.cos(a) * r;
    out[1] = Math.sin(a) * r;
    out[2] = gauss() * 0.03;
    out[3] = rgb[0];
    out[4] = rgb[1];
    out[5] = rgb[2];
  };
  const dust = (radius = 1.9) => {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * radius;
    out[0] = Math.cos(a) * r * 1.25;
    out[1] = Math.sin(a) * r;
    out[2] = gauss() * 0.5;
    const c = Math.random() < 0.3 ? PALE : GOLD_DIM;
    const k = 0.35 + Math.random() * 0.4;
    out[3] = c[0] * k;
    out[4] = c[1] * k;
    out[5] = c[2] * k;
  };

  if (spec.kind === "taegeuk") {
    const pick = sampleCanvas(220, 220, (ctx, s) => drawTaegeuk(ctx, s), true);
    spin = 0.32;
    fill = (i) => {
      const u = i / count;
      if (u < 0.7) pick(out);
      else if (u < 0.8) ring(0.93, GOLD);
      else if (u < 0.86) ring(1.08, GOLD_DIM, 0.02);
      else dust();
    };
  } else if (spec.kind === "glyph") {
    const rgb = hexToRgb(spec.color || "#fcd34d");
    const pick = sampleCanvas(220, 220, (ctx, s) => {
      ctx.font = FONT.replace("{size}", Math.round(s * 0.74));
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = spec.color || "#fcd34d";
      ctx.fillText(spec.ch, s / 2, s / 2 + s * 0.03);
    });
    fill = (i) => {
      const u = i / count;
      if (u < 0.72) {
        if (!pick(out)) dust();
      } else if (u < 0.8) ring(1.0, rgb);
      else if (u < 0.84) ring(1.14, GOLD_DIM, 0.03);
      else dust();
    };
    // spin 이 있으면 글자는 서 있고 바깥 고리만 돈다
    ringSpin = spec.spin || 0;
    ringFrom = 0.72;
  } else if (spec.kind === "pillars") {
    const W = 380;
    const H = 220;
    const pick = sampleCanvas(W, H, (ctx) => {
      const size = Math.round(H * 0.4);
      ctx.font = FONT.replace("{size}", size);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      spec.cols.forEach((pair, c) => {
        pair.forEach((g, r) => {
          ctx.fillStyle = g.color;
          ctx.fillText(g.ch, (W * (c + 0.5)) / spec.cols.length, H * (r === 0 ? 0.27 : 0.75));
        });
      });
    });
    fill = (i) => {
      if (i / count < 0.84) {
        if (!pick(out)) dust();
      } else dust();
    };
  } else if (spec.kind === "elements") {
    const items = spec.items;
    const weights = items.map((e) => 0.05 + e.pct / 100);
    const total = weights.reduce((a, b) => a + b, 0);
    const nodes = items.map((e, k) => {
      const a = -Math.PI / 2 + (k * Math.PI * 2) / items.length;
      return {
        x: Math.cos(a) * 0.62,
        y: Math.sin(a) * 0.62,
        r: 0.1 + 0.3 * Math.sqrt(e.pct / 100),
        rgb: hexToRgb(ELEMENT_HEX[e.name]),
        share: weights[k] / total,
        e,
      };
    });
    labels = nodes.map((nd) => ({
      x: nd.x * 1.02,
      y: nd.y + (nd.y > 0.2 ? nd.r + 0.1 : -nd.r - 0.1),
      title: nd.e.hanja,
      sub: `${nd.e.name} ${nd.e.pct}%`,
      color: ELEMENT_HEX[nd.e.name],
    }));
    spin = 0;
    fill = (i) => {
      const u = i / count;
      if (u > 0.86) return dust();
      // 상생의 길: 이웃한 기운을 잇는 가는 별길
      if (u > 0.78) {
        const k = (Math.random() * nodes.length) | 0;
        const a = nodes[k];
        const b = nodes[(k + 1) % nodes.length];
        const t = Math.random();
        out[0] = a.x + (b.x - a.x) * t + gauss() * 0.012;
        out[1] = a.y + (b.y - a.y) * t + gauss() * 0.012;
        out[2] = 0;
        out[3] = GOLD_DIM[0];
        out[4] = GOLD_DIM[1];
        out[5] = GOLD_DIM[2];
        return;
      }
      let acc = 0;
      const v = (u / 0.78) % 1;
      let nd = nodes[nodes.length - 1];
      for (const cand of nodes) {
        acc += cand.share;
        if (v < acc) {
          nd = cand;
          break;
        }
      }
      const a = Math.random() * Math.PI * 2;
      const onRing = Math.random() < 0.22;
      const r = onRing ? nd.r + gauss() * 0.006 : nd.r * Math.pow(Math.random(), 0.75) * 0.92;
      out[0] = nd.x + Math.cos(a) * r;
      out[1] = nd.y + Math.sin(a) * r;
      out[2] = gauss() * 0.05;
      const k = onRing ? 1 : 0.55 + Math.random() * 0.45;
      const c = onRing ? [0.85 + nd.rgb[0] * 0.15, 0.85 + nd.rgb[1] * 0.15, 0.85 + nd.rgb[2] * 0.15] : nd.rgb;
      out[3] = c[0] * k;
      out[4] = c[1] * k;
      out[5] = c[2] * k;
    };
  } else if (spec.kind === "river") {
    const nodes = spec.nodes.map((nd, k) => {
      const y = spec.nodes.length > 1 ? -0.86 + (1.72 * k) / (spec.nodes.length - 1) : 0;
      return { ...nd, y, x: Math.sin(y * 3.0) * 0.34, rgb: hexToRgb(ELEMENT_HEX[nd.element] || "#fcd34d") };
    });
    labels = nodes.map((nd) => ({
      x: nd.x + (nd.x > 0 ? -0.24 : 0.24),
      y: nd.y,
      title: nd.label,
      sub: nd.sub,
      color: ELEMENT_HEX[nd.element],
      side: nd.x > 0 ? "left" : "right",
      strong: nd.current,
    }));
    fill = (i) => {
      const u = i / count;
      if (u > 0.86) return dust();
      if (u < 0.42 || nodes.length === 0) {
        const y = -1 + Math.random() * 2;
        out[0] = Math.sin(y * 3.0) * 0.34 + gauss() * 0.035;
        out[1] = y;
        out[2] = gauss() * 0.04;
        const k = 0.4 + Math.random() * 0.4;
        out[3] = GOLD[0] * k;
        out[4] = GOLD[1] * k;
        out[5] = GOLD[2] * k;
        return;
      }
      const nd = nodes[(Math.random() * nodes.length) | 0];
      const radius = nd.current ? 0.13 : 0.075;
      const a = Math.random() * Math.PI * 2;
      const onRing = Math.random() < (nd.current ? 0.35 : 0.2);
      const r = onRing ? radius + gauss() * 0.005 : radius * Math.sqrt(Math.random()) * 0.9;
      out[0] = nd.x + Math.cos(a) * r;
      out[1] = nd.y + Math.sin(a) * r;
      out[2] = gauss() * 0.03;
      const k = nd.current ? 1 : 0.6;
      out[3] = (onRing ? 0.9 : nd.rgb[0]) * k;
      out[4] = (onRing ? 0.9 : nd.rgb[1]) * k;
      out[5] = (onRing ? 0.9 : nd.rgb[2]) * k;
    };
  } else {
    spin = 0.05;
    fill = () => dust(2.1);
  }

  for (let i = 0; i < count; i++) {
    fill(i);
    n[i * 3] = out[0];
    n[i * 3 + 1] = out[1];
    n[i * 3 + 2] = out[2];
    col[i * 3] = out[3];
    col[i * 3 + 1] = out[4];
    col[i * 3 + 2] = out[5];
  }
  return { n, col, labels, spin, ringSpin, ringFrom };
}

const makeSprite = (THREE) => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.3, "rgba(255,255,255,0.6)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
};

// 무대가 놓일 자리(px). 넓은 화면에서는 오른쪽 절반, 좁은 화면에서는 위쪽.
const stageBox = () => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (vw >= 1024) {
    const left = vw * 0.5;
    const w = vw - left;
    return { cx: left + w * 0.48, cy: vh * 0.52, r: Math.min(w, vh) * 0.4, wide: true };
  }
  return { cx: vw / 2, cy: vh * 0.4, r: Math.min(vw * 0.46, vh * 0.3), wide: false };
};

const activeSceneName = (fallback) => {
  const els = document.querySelectorAll("[data-cosmos]");
  if (els.length === 0) return fallback;
  const line = window.innerHeight * 0.48;
  let best = null;
  let bestDist = Infinity;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.height === 0) continue;
    const d = line < r.top ? r.top - line : line > r.bottom ? line - r.bottom : 0;
    if (d < bestDist) {
      bestDist = d;
      best = el;
    }
  }
  return best ? best.getAttribute("data-cosmos") : fallback;
};

const Cosmos = ({ scenes, fallback }) => {
  const hostRef = useRef(null);
  const apiRef = useRef(null);
  const propsRef = useRef({ scenes, fallback });
  const [overlay, setOverlay] = useState({ key: "", labels: [], box: null });
  const scenesKey = JSON.stringify(scenes) + fallback;

  propsRef.current = { scenes, fallback };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let cleanup = () => {};

    import("three")
      .then((THREE) => {
        if (disposed) return;
        const reduce = prefersReducedMotion();
        const small = window.innerWidth < 1024;
        const COUNT = small ? 5200 : 9000;
        const STARS = small ? 500 : 1300;

        const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: "high-performance" });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setClearColor(0x000000, 0);
        renderer.domElement.style.cssText = "width:100%;height:100%;display:block";
        host.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const FOV = 35;
        const CAM_Z = 10;
        const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
        camera.position.z = CAM_Z;
        const halfH = Math.tan((FOV * Math.PI) / 360) * CAM_Z;
        let wpp = 1; // world unit per px
        let vw = 1;
        let vh = 1;

        const cur = new Float32Array(COUNT * 3);
        const vel = new Float32Array(COUNT * 3);
        const colors = new Float32Array(COUNT * 3);
        const stiff = new Float32Array(COUNT);
        const phase = new Float32Array(COUNT);
        for (let i = 0; i < COUNT; i++) {
          stiff[i] = 0.012 + Math.random() * 0.03;
          phase[i] = Math.random() * Math.PI * 2;
          cur[i * 3] = (Math.random() - 0.5) * 16;
          cur[i * 3 + 1] = (Math.random() - 0.5) * 9;
          cur[i * 3 + 2] = (Math.random() - 0.5) * 3;
        }

        const geometry = new THREE.BufferGeometry();
        const drawn = new Float32Array(COUNT * 3);
        geometry.setAttribute("position", new THREE.BufferAttribute(drawn, 3));
        geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        const sprite = makeSprite(THREE);
        const material = new THREE.PointsMaterial({
          size: 0.088,
          map: sprite,
          vertexColors: true,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const points = new THREE.Points(geometry, material);
        points.frustumCulled = false;
        scene.add(points);

        // 먼 배경의 별
        const starPos = new Float32Array(STARS * 3);
        const starCol = new Float32Array(STARS * 3);
        for (let i = 0; i < STARS; i++) {
          starPos[i * 3] = (Math.random() - 0.5) * 30;
          starPos[i * 3 + 1] = (Math.random() - 0.5) * 18;
          starPos[i * 3 + 2] = -2 - Math.random() * 10;
          const c = Math.random() < 0.25 ? PALE : Math.random() < 0.15 ? [1, 0.6, 0.35] : GOLD;
          const k = 0.25 + Math.random() * 0.6;
          starCol[i * 3] = c[0] * k;
          starCol[i * 3 + 1] = c[1] * k;
          starCol[i * 3 + 2] = c[2] * k;
        }
        const starGeo = new THREE.BufferGeometry();
        starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
        starGeo.setAttribute("color", new THREE.BufferAttribute(starCol, 3));
        const starMat = new THREE.PointsMaterial({
          size: 0.09,
          map: sprite,
          vertexColors: true,
          transparent: true,
          opacity: 0.8,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const stars = new THREE.Points(starGeo, starMat);
        stars.frustumCulled = false;
        scene.add(stars);

        let target = null;
        let currentKey = "";
        let box = stageBox();
        const eased = { cx: 0, cy: 0, r: 1, ready: false };
        let angle = 0;

        const resize = () => {
          vw = window.innerWidth;
          vh = window.innerHeight;
          renderer.setSize(vw, vh, false);
          camera.aspect = vw / vh;
          camera.updateProjectionMatrix();
          wpp = (2 * halfH) / vh;
          box = stageBox();
          if (target) setOverlay((o) => ({ ...o, box }));
        };

        const setScene = (name, spec, instant) => {
          target = buildScene(spec, COUNT);
          setOverlay({ key: name + Date.now(), labels: target.labels, box });
          if (!instant) {
            for (let j = 0; j < COUNT * 3; j++) vel[j] += (Math.random() - 0.5) * 0.22;
          }
        };

        const sync = () => {
          const { scenes: sc, fallback: fb } = propsRef.current;
          let name = activeSceneName(fb);
          if (!sc[name]) name = fb;
          const spec = sc[name] || { kind: "stars" };
          const key = name + JSON.stringify(spec);
          if (key === currentKey) return;
          const first = currentKey === "";
          currentKey = key;
          setScene(name, spec, first);
          if (reduce) renderStatic();
        };

        let mx = 0;
        let my = 0;
        let px = -9999;
        let py = -9999;
        const onPointer = (e) => {
          mx = e.clientX / vw - 0.5;
          my = e.clientY / vh - 0.5;
          px = e.clientX;
          py = e.clientY;
        };
        let scrollY = window.scrollY;
        let scrollKick = 0;
        const onScroll = () => {
          const y = window.scrollY;
          scrollKick = Math.max(-60, Math.min(60, scrollKick + (y - scrollY)));
          scrollY = y;
          sync();
        };

        const place = (step) => {
          const k = eased.ready ? Math.min(1, 0.08 * step) : 1;
          eased.cx += (box.cx - eased.cx) * k;
          eased.cy += (box.cy - eased.cy) * k;
          eased.r += (box.r - eased.r) * k;
          eased.ready = true;
        };

        const renderStatic = () => {
          if (!target) return;
          place(1);
          const bx = (eased.cx - vw / 2) * wpp;
          const by = -(eased.cy - vh / 2) * wpp;
          const R = eased.r * wpp;
          for (let i = 0; i < COUNT; i++) {
            const j = i * 3;
            cur[j] = drawn[j] = bx + target.n[j] * R;
            cur[j + 1] = drawn[j + 1] = by - target.n[j + 1] * R;
            cur[j + 2] = drawn[j + 2] = target.n[j + 2] * R;
            colors[j] = target.col[j];
            colors[j + 1] = target.col[j + 1];
            colors[j + 2] = target.col[j + 2];
          }
          geometry.attributes.position.needsUpdate = true;
          geometry.attributes.color.needsUpdate = true;
          material.opacity = box.wide ? 0.95 : 0.85;
          renderer.render(scene, camera);
        };

        let last = performance.now();
        let raf = 0;
        const frame = (now) => {
          raf = requestAnimationFrame(frame);
          if (document.hidden || !target) {
            last = now;
            return;
          }
          const dt = Math.min(0.05, (now - last) / 1000);
          last = now;
          const step = dt * 60;
          const t = now / 1000;

          place(step);
          if (target.spin) angle += dt * target.spin;
          else {
            const nearest = Math.round(angle / (Math.PI * 2)) * Math.PI * 2;
            angle += (nearest - angle) * Math.min(1, 0.06 * step);
          }
          let cos = Math.cos(angle);
          let sin = Math.sin(angle);
          const ringStart = target.ringSpin ? Math.floor(COUNT * target.ringFrom) : COUNT;
          const rc = Math.cos(t * target.ringSpin);
          const rs = Math.sin(t * target.ringSpin);
          const bx = (eased.cx - vw / 2) * wpp;
          const by = -(eased.cy - vh / 2) * wpp;
          const R = eased.r * wpp;
          // 커서 근처의 별은 밀려난다
          const cxw = (px - vw / 2) * wpp;
          const cyw = -(py - vh / 2) * wpp;
          const repel = 0.55;
          const kick = scrollKick * 0.00035;
          scrollKick *= Math.pow(0.86, step);

          const tn = target.n;
          const tc = target.col;
          for (let i = 0; i < COUNT; i++) {
            const j = i * 3;
            if (i === ringStart) {
              cos = rc;
              sin = rs;
            }
            const nx = tn[j];
            const ny = tn[j + 1];
            const tx = bx + (cos * nx - sin * ny) * R;
            const ty = by - (sin * nx + cos * ny) * R;
            const tz = tn[j + 2] * R;
            const s = stiff[i] * step;
            let vx = (vel[j] + (tx - cur[j]) * s) * 0.87;
            let vy = (vel[j + 1] + (ty - cur[j + 1]) * s) * 0.87;
            const vz = (vel[j + 2] + (tz - cur[j + 2]) * s) * 0.87;
            const dx = cur[j] - cxw;
            const dy = cur[j + 1] - cyw;
            const d2 = dx * dx + dy * dy;
            if (d2 < repel * repel && d2 > 0.00001) {
              const d = Math.sqrt(d2);
              const f = ((repel - d) / repel) * 0.012 * step;
              vx += (dx / d) * f;
              vy += (dy / d) * f;
            }
            vy += kick * (0.4 + stiff[i] * 20);
            vel[j] = vx;
            vel[j + 1] = vy;
            vel[j + 2] = vz;
            cur[j] += vx * step;
            cur[j + 1] += vy * step;
            cur[j + 2] += vz * step;
            const cl = 0.06 * step;
            colors[j] += (tc[j] - colors[j]) * cl;
            colors[j + 1] += (tc[j + 1] - colors[j + 1]) * cl;
            colors[j + 2] += (tc[j + 2] - colors[j + 2]) * cl;
            const ph = phase[i];
            drawn[j] = cur[j] + Math.sin(t * 1.2 + ph) * 0.012;
            drawn[j + 1] = cur[j + 1] + Math.cos(t * 1.0 + ph * 1.7) * 0.012;
            drawn[j + 2] = cur[j + 2];
          }
          geometry.attributes.position.needsUpdate = true;
          geometry.attributes.color.needsUpdate = true;

                    const wantOpacity = box.wide ? 0.95 : 0.85;
          material.opacity += (wantOpacity - material.opacity) * Math.min(1, 0.08 * step);

          stars.rotation.z = t * 0.004;
          stars.position.y = scrollY * 0.0006;
          camera.position.x += (mx * 0.5 - camera.position.x) * 0.04 * step;
          camera.position.y += (-my * 0.35 - camera.position.y) * 0.04 * step;
          camera.lookAt(camera.position.x * 0.6, camera.position.y * 0.6, 0);
          renderer.render(scene, camera);
        };

        resize();
        sync();
        window.addEventListener("resize", resize);
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("pointermove", onPointer, { passive: true });
        // 글자 모양은 서체가 준비된 뒤 한 번 더 뽑는다
        document.fonts
          ?.load('700 80px "Noto Serif KR"', "甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥")
          .then(() => {
            if (disposed) return;
            currentKey = currentKey ? " " : "";
            sync();
          })
          .catch(() => {});
        // 화면 전환 직후에는 구역이 아직 그려지지 않았을 수 있어 잠깐 뒤에 다시 본다
        const poll = setInterval(sync, 400);

        if (reduce) renderStatic();
        else raf = requestAnimationFrame(frame);

        apiRef.current = { sync };
        cleanup = () => {
          cancelAnimationFrame(raf);
          clearInterval(poll);
          window.removeEventListener("resize", resize);
          window.removeEventListener("scroll", onScroll);
          window.removeEventListener("pointermove", onPointer);
          apiRef.current = null;
          geometry.dispose();
          starGeo.dispose();
          material.dispose();
          starMat.dispose();
          sprite.dispose();
          renderer.dispose();
          renderer.forceContextLoss();
          renderer.domElement.remove();
        };
      })
      .catch((err) => {
        console.warn("입자 무대를 시작하지 못했습니다:", err);
      });

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  useEffect(() => {
    apiRef.current?.sync();
  }, [scenesKey]);

  const { box, labels, key } = overlay;
  return (
    <div className="cz-stage" aria-hidden="true">
      <svg className="cz-contour" width="100%" height="100%" preserveAspectRatio="none">
        <filter id="cz-contour-f" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.0028 0.0042" numOctaves="2" seed="11" />
          <feColorMatrix values="0 0 0 0 0.96  0 0 0 0 0.78  0 0 0 0 0.42  1.6 0 0 0 -0.3" />
          <feComponentTransfer>
            <feFuncA
              type="discrete"
              tableValues="0 0 0 0 1 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 1 0 0 0 0"
            />
          </feComponentTransfer>
        </filter>
        <rect width="100%" height="100%" filter="url(#cz-contour-f)" />
      </svg>
      <div className="cz-glow" />
      <div ref={hostRef} className="cz-canvas" />
      {box?.wide && (
        <div className="cz-labels" key={key}>
          {labels.map((l, i) => (
            <div
              key={i}
              className={`cz-label ${l.side === "left" ? "is-left" : l.side === "right" ? "is-right" : ""} ${l.strong ? "is-strong" : ""}`}
              style={{
                left: box.cx + l.x * box.r,
                top: box.cy + l.y * box.r,
                "--cz-c": l.color,
                animationDelay: `${0.5 + i * 0.07}s`,
              }}
            >
              <b>{l.title}</b>
              <span>{l.sub}</span>
            </div>
          ))}
        </div>
      )}
      <div className="cz-vignette" />
    </div>
  );
};

export default Cosmos;
