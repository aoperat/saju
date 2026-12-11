import { describe, it, expect } from "vitest";
import { createRateLimiter } from "../server/rateLimit.js";

describe("요청 제한", () => {
  it("같은 주소는 시간당 정해진 횟수까지만 통과한다", () => {
    let t = Date.UTC(2026, 0, 1, 3);
    const rl = createRateLimiter({ perKey: 2, windowMs: 1000, now: () => t });
    expect(rl.take("a")).toBe(true);
    expect(rl.take("a")).toBe(true);
    expect(rl.take("a")).toBe(false);
    expect(rl.take("b")).toBe(true);
    t += 1001;
    expect(rl.take("a")).toBe(true);
  });

  it("하루 한도는 KST 자정에 초기화된다", () => {
    let t = Date.UTC(2026, 0, 1, 14, 50); // KST 23:50
    const rl = createRateLimiter({ daily: 2, now: () => t });
    rl.spend();
    rl.spend();
    expect(rl.dailyLeft()).toBe(0);
    t += 20 * 60 * 1000; // KST 다음 날 00:10
    expect(rl.dailyLeft()).toBe(2);
  });
});
