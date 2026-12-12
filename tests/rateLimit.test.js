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

  it("남은 횟수를 알려 주고, 실패한 요청은 되돌린다", () => {
    let t = Date.UTC(2026, 0, 1, 3);
    const rl = createRateLimiter({ perKey: 2, windowMs: 1000, now: () => t });
    expect(rl.perKey).toBe(2);
    expect(rl.remaining("a")).toBe(2);
    rl.take("a");
    expect(rl.remaining("a")).toBe(1);
    rl.release("a");
    expect(rl.remaining("a")).toBe(2);
    rl.release("a"); // 기록이 없어도 문제없다
    rl.release("없는 키");
    rl.take("a");
    rl.take("a");
    expect(rl.remaining("a")).toBe(0);
    t += 1001;
    expect(rl.remaining("a")).toBe(2);
  });

  it("하루 한도는 자리를 먼저 잡고, 쓰지 않았으면 돌려준다", () => {
    const rl = createRateLimiter({ daily: 2, now: () => Date.UTC(2026, 0, 1, 3) });
    expect(rl.reserveDaily()).toBe(true);
    expect(rl.reserveDaily()).toBe(true);
    expect(rl.reserveDaily()).toBe(false);
    expect(rl.dailyLeft()).toBe(0);
    rl.releaseDaily();
    expect(rl.dailyLeft()).toBe(1);
    rl.releaseDaily();
    rl.releaseDaily(); // 잡은 것보다 많이 돌려줘도 한도를 넘겨 늘어나지 않는다
    expect(rl.dailyLeft()).toBe(2);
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
