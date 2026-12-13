// 달마다 바뀌는 입자 장면 — 장면 정의와 계절 움직임의 자리 계산
import { describe, it, expect } from "vitest";
import { FLOW_LOOK, MONTH_FACE, flowAt, monthSpec } from "../src/components/motion/monthScene.js";
import { sajuMonths } from "../src/saju/monthly.js";

const view = { W: 5.6, H: 3.15, cx: 2.7, cy: -0.1, R: 1.26 };

describe("달 장면", () => {
  it("열두 달의 간지마다 그 달의 자리와 움직임이 정해진다(寅月이 첫 자리)", () => {
    const specs = sajuMonths(2027).map((m) => monthSpec(`month:${m.stem}${m.branch}`));
    expect(specs.map((s) => s.at)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(specs[0].pair.map((g) => g.ch).join("")).toBe("壬寅");
    expect(new Set(specs.map((s) => s.fx)).size).toBe(12);
  });

  it("달 이름이 아니면 장면이 없다", () => {
    for (const name of ["hero", "month:", "month:오병", "month:병오월", undefined]) expect(monthSpec(name)).toBeNull();
  });

  it("모든 움직임의 별은 화면 언저리에 있고 밝기는 0~1 이다", () => {
    for (const { fx } of Object.values(MONTH_FACE)) {
      expect(FLOW_LOOK[fx], fx).toBeTruthy();
      const out = [0, 0, 0];
      let bright = 0;
      let stray = 0;
      for (const t of [0, 3.3, 4000]) {
        for (let i = 0; i < 3000; i++) {
          flowAt(fx, i, t, t, view, 11, out);
          // 햇살은 화면 오른쪽 무대에서 뻗어 나가므로 조금 더 멀리 간다
          const ok = Math.abs(out[0]) < view.W + 2 && Math.abs(out[1]) < view.H + 2 && out[2] >= 0 && out[2] <= 1;
          if (!ok) stray++; // NaN 도 여기서 걸린다
          if (out[2] > 0.3) bright++;
        }
      }
      expect(stray, fx).toBe(0);
      expect(bright, fx).toBeGreaterThan(300);
    }
  });
});
