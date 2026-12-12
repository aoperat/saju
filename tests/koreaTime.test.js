import { describe, it, expect } from "vitest";
import { calculateFourPillars } from "manseryeok";
import { clockJump, koreaClock, toPresentKst } from "../src/saju/koreaTime.js";
import { computeChart, bornInSummerTime, SUPPORTED_YEARS } from "../src/saju/chart.js";
import { toReadingRequest } from "../src/saju/readingRequest.js";
import { RequestSchema } from "../server/reading/core.js";

const pad = (n) => String(n).padStart(2, "0");
const gj = (p) => (p ? `${p.stem}${p.branch}` : null);
const four = (c) => [gj(c.pillars.year), gj(c.pillars.month), gj(c.pillars.day), gj(c.pillars.hour)];
const chartOf = (input) => {
  const r = computeChart({ calendar: "solar", gender: "male", ...input });
  expect(r.ok).toBe(true);
  return r.chart;
};
const codes = (c) => c.uncertainty.map((u) => u.code);
const note = (c, code) => c.uncertainty.find((u) => u.code === code)?.text;
const raw = (p) => `${p.heavenlyStem}${p.earthlyBranch}`;

// 표와는 따로, 실행 환경이 가진 시간대 자료로 같은 시계 시각을 되짚어 본다
const seoul = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});
const seoulWall = (ms) => {
  const p = Object.fromEntries(seoul.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};
const eachDay = (fromYear, untilYear, fn) => {
  for (let t = Date.UTC(fromYear, 0, 1); t < Date.UTC(untilYear + 1, 0, 1); t += 86400000) {
    const d = new Date(t);
    fn(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
};

describe("옛 표준시·서머타임 표", () => {
  it("1930~2026년 모든 날, 시간대 자료(Asia/Seoul)와 같은 시각을 가리킨다", () => {
    const bad = [];
    // 서머타임이 시작·끝나는 시각(0시대, 2시대, 23시대)은 시계 시각이 없거나 두 번 있어 피한다
    eachDay(SUPPORTED_YEARS.min, SUPPORTED_YEARS.max, (y, mo, d) => {
      for (const [h, mi] of [[1, 30], [3, 30], [12, 0], [22, 30]]) {
        const { offsetMin } = koreaClock(y, mo, d, h);
        const want = `${y}-${pad(mo)}-${pad(d)} ${pad(h)}:${pad(mi)}`;
        if (seoulWall(Date.UTC(y, mo - 1, d, h, mi - offsetMin)) !== want) bad.push(want);
      }
    });
    expect(bad).toEqual([]);
  });

  it.each([
    [[1948, 5, 31, 23], 540, false],
    [[1948, 6, 1, 1], 540, true],
    [[1954, 3, 20, 12], 540, false],
    [[1954, 3, 21, 12], 510, false],
    [[1955, 5, 5, 1], 510, true],
    [[1961, 8, 9, 23], 510, false],
    [[1961, 8, 10, 1], 540, false],
    [[1987, 5, 10, 1], 540, false],
    [[1987, 5, 10, 3], 540, true],
    [[1988, 10, 9, 1], 540, true],
    [[1988, 10, 9, 3], 540, false],
    [[1975, 7, 1, 12], 540, false],
    [[1990, 7, 1, 12], 540, false],
  ])("%j → 표준시 %i분, 서머타임 %s", (at, standardMin, summer) => {
    expect(koreaClock(...at)).toMatchObject({ standardMin, summer });
  });

  it("지금의 표준시로 바꾼다: 서머타임은 1시간 늦추고, 옛 표준시는 30분 당긴다", () => {
    expect(toPresentKst(1988, 7, 1, 9, 30)).toMatchObject({ year: 1988, month: 7, day: 1, hour: 8, minute: 30, shiftMin: 60 });
    expect(toPresentKst(1988, 7, 1, 0, 30)).toMatchObject({ month: 6, day: 30, hour: 23, minute: 30 });
    expect(toPresentKst(1958, 1, 10, 23, 45)).toMatchObject({ month: 1, day: 11, hour: 0, minute: 15, shiftMin: -30 });
    expect(toPresentKst(1958, 7, 1, 9, 0)).toMatchObject({ hour: 8, minute: 30, shiftMin: 30 });
    expect(toPresentKst(2000, 6, 15, 9, 0)).toMatchObject({ year: 2000, month: 6, day: 15, hour: 9, minute: 0, shiftMin: 0 });
  });
});

describe("1990년 이전 출생", () => {
  it("지원 범위는 1930년부터", () => {
    expect(SUPPORTED_YEARS.min).toBe(1930);
    expect(computeChart({ calendar: "solar", gender: "male", year: 1929, month: 12, day: 31, hour: 1, minute: 0 }).error.code).toBe("unsupported_range");
    expect(four(chartOf({ year: 1930, month: 1, day: 1, hour: 1, minute: 0 })).every(Boolean)).toBe(true);
  });

  it("서머타임도 옛 표준시도 아닌 날은 엔진에 입력값 그대로 넣은 것과 같다(1962~86, 1989~2026)", () => {
    const diff = [];
    eachDay(1962, 2026, (y, mo, d) => {
      if (y === 1987 || y === 1988 || d % 5 !== 0) return;
      for (const [h, mi] of [[0, 10], [9, 30], [23, 40]]) {
        const lib = calculateFourPillars({ year: y, month: mo, day: d, hour: h, minute: mi, dayBoundary: "midnight", gender: "male" });
        const mine = chartOf({ year: y, month: mo, day: d, hour: h, minute: mi });
        const a = four(mine).join(" ");
        const b = [lib.year, lib.month, lib.day, lib.hour].map(raw).join(" ");
        if (a !== b || mine.uncertainty.some((u) => u.code === "old_clock_adjusted")) diff.push(`${y}-${mo}-${d} ${h}:${mi} ${a} / ${b}`);
      }
    });
    expect(diff).toEqual([]);
  });

  it("일주는 율리우스일로 센 60갑자와 같다(1930~2026, 낮 12시)", () => {
    // 2000-01-01(율리우스일 2451545)이 무오일, 1949-10-01(2433191)이 갑자일
    const STEMS = "갑을병정무기경신임계", BRANCHES = "자축인묘진사오미신유술해";
    const bad = [];
    eachDay(SUPPORTED_YEARS.min, SUPPORTED_YEARS.max, (y, mo, d) => {
      const jdn = Math.round(Date.UTC(y, mo - 1, d) / 86400000) + 2440588;
      const i = (((jdn - 11) % 60) + 60) % 60;
      const want = STEMS[i % 10] + BRANCHES[i % 12];
      const got = gj(chartOf({ year: y, month: mo, day: d, hour: 12, minute: 0 }).pillars.day);
      if (got !== want) bad.push(`${y}-${mo}-${d} ${got} ${want}`);
    });
    expect(bad).toEqual([]);
  });

  it("서머타임·옛 표준시 기간은 엔진의 표준시 보정과 같은 결과를 낸다", () => {
    const diff = [];
    const opt = { longitude: 135, applyEquationOfTime: false, applyHistoricalDst: true };
    for (const [from, until] of [[1948, 1961], [1987, 1988]]) {
      eachDay(from, until, (y, mo, d) => {
        if (d % 3 !== 0) return;
        for (const [h, mi] of [[1, 20], [3, 40], [11, 10], [22, 50]]) {
          const lib = calculateFourPillars({ year: y, month: mo, day: d, hour: h, minute: mi, dayBoundary: "midnight", gender: "male", trueSolarTime: opt });
          const a = four(chartOf({ year: y, month: mo, day: d, hour: h, minute: mi })).join(" ");
          const b = [lib.year, lib.month, lib.day, lib.hour].map(raw).join(" ");
          if (a !== b) diff.push(`${y}-${mo}-${d} ${h}:${mi} ${a} / ${b}`);
        }
      });
    }
    expect(diff).toEqual([]);
  });

  it("서머타임 출생: 시계 시각을 1시간 늦춰 본다", () => {
    const morning = chartOf({ year: 1988, month: 7, day: 1, hour: 9, minute: 30 });
    expect(gj(morning.pillars.hour)).toBe("갑진");
    expect(note(morning, "old_clock_adjusted")).toContain("09:30");
    expect(note(morning, "old_clock_adjusted")).toContain("08:30");
    expect(note(morning, "old_clock_adjusted")).toContain("1시간을 더해");

    const midnight = chartOf({ year: 1988, month: 7, day: 1, hour: 0, minute: 30 });
    expect(gj(midnight.pillars.day)).toBe("병진");
    expect(midnight.solar).toEqual({ year: 1988, month: 7, day: 1 });
    expect(note(midnight, "old_clock_adjusted")).toContain("전날 23:30");
    expect(codes(midnight)).toContain("late_rat_hour");

    // 소서 절입 직후로 적힌 시각이지만 실제로는 절입 전이다
    expect(gj(chartOf({ year: 1988, month: 7, day: 7, hour: 7, minute: 3 }).pillars.month)).toBe("무오");
  });

  it("표준시가 30분 늦던 때 출생: 30분 당겨 본다", () => {
    const c = chartOf({ year: 1958, month: 1, day: 10, hour: 10, minute: 40 });
    expect(c.pillars.hour.branch).toBe("오"); // 지금 시계로 11:10
    expect(note(c, "old_clock_adjusted")).toContain("11:10");
    expect(note(c, "old_clock_adjusted")).not.toContain("1시간을 더해");
    const late = chartOf({ year: 1958, month: 1, day: 10, hour: 23, minute: 45 });
    expect(note(late, "old_clock_adjusted")).toContain("다음 날 00:15");
    expect(gj(late.pillars.day)).toBe(gj(chartOf({ year: 1958, month: 1, day: 11, hour: 12, minute: 0 }).pillars.day));
  });

  it("보정이 없는 날에는 안내를 달지 않는다", () => {
    for (const input of [{ year: 1975, month: 3, day: 10 }, { year: 1940, month: 7, day: 1 }, { year: 1990, month: 5, day: 15 }]) {
      expect(codes(chartOf({ ...input, hour: 9, minute: 15 }))).not.toContain("old_clock_adjusted");
      expect(codes(chartOf({ ...input, hour: null }))).not.toContain("day_pillar_hour_unknown");
    }
  });

  it("시각을 모르면 일주가 달라질 수 있는 시간대를 알린다", () => {
    const summer = chartOf({ year: 1988, month: 7, day: 1, hour: null });
    expect(gj(summer.pillars.day)).toBe("정사");
    expect(note(summer, "day_pillar_hour_unknown")).toContain("00:00~00:59");
    expect(note(summer, "day_pillar_hour_unknown")).toContain("병진");

    const old = chartOf({ year: 1958, month: 1, day: 10, hour: null });
    expect(note(old, "day_pillar_hour_unknown")).toContain("23:30~23:59");

    const both = chartOf({ year: 1958, month: 7, day: 1, hour: null });
    expect(note(both, "day_pillar_hour_unknown")).toContain("00:00~00:29");

    // 서머타임이 끝나는 날: 낮에는 표준시지만 새벽 0시대는 아직 서머타임이다
    const lastDay = chartOf({ year: 1988, month: 10, day: 9, hour: null });
    expect(note(lastDay, "day_pillar_hour_unknown")).toContain("00:00~00:59");
  });

  it("시계를 앞당긴 날의 0시대는 없던 시각이라 일주 안내에 넣지 않는다", () => {
    for (const input of [{ year: 1948, month: 6, day: 1 }, { year: 1955, month: 5, day: 5 }, { year: 1960, month: 5, day: 1 }]) {
      expect(codes(chartOf({ ...input, hour: null }))).not.toContain("day_pillar_hour_unknown");
    }
  });

  it("시계에 없던 시각을 넣으면 알린다", () => {
    expect(note(chartOf({ year: 1987, month: 5, day: 10, hour: 2, minute: 30 }), "clock_time_missing")).toContain("1시간 앞당긴");
    expect(note(chartOf({ year: 1948, month: 6, day: 1, hour: 0, minute: 20 }), "clock_time_missing")).toContain("00:20");
    expect(note(chartOf({ year: 1961, month: 8, day: 10, hour: 0, minute: 10 }), "clock_time_missing")).toContain("30분 앞당긴");
    expect(codes(chartOf({ year: 1961, month: 8, day: 10, hour: 0, minute: 30 }))).not.toContain("clock_time_missing");
    expect(codes(chartOf({ year: 1987, month: 5, day: 10, hour: 3, minute: 0 }))).not.toContain("clock_time_missing");
  });

  it("두 번 있던 시각은 먼저 쪽으로 계산하고, 나중 쪽이면 달라지는 기둥을 알린다", () => {
    // 1954-03-20 밤: 자정에 시계를 23:30 으로 되돌렸다. 나중 23:45 는 지금 시계로 3월 21일 00:15
    const c = chartOf({ year: 1954, month: 3, day: 20, hour: 23, minute: 45 });
    const next = chartOf({ year: 1954, month: 3, day: 21, hour: 12, minute: 0 });
    expect(note(c, "clock_time_twice")).toContain("30분 되돌려서");
    expect(note(c, "clock_time_twice")).toContain(`일주 ${gj(next.pillars.day)}`);
    expect(codes(chartOf({ year: 1954, month: 3, day: 20, hour: 23, minute: 29 }))).not.toContain("clock_time_twice");

    // 1948-09-12 밤: 자정에 시계를 23:00 으로 되돌렸다. 먼저 23:30 은 해시(22:30), 나중 23:30 은 자시
    const s = chartOf({ year: 1948, month: 9, day: 12, hour: 23, minute: 30 });
    expect(s.pillars.hour.branch).toBe("해");
    expect(note(s, "clock_time_twice")).toMatch(/시주 .자/);
    expect(note(s, "clock_time_twice")).not.toContain("일주");

    // 1988-10-09 새벽: 03:00 에 02:00 으로 되돌렸다. 두 쪽 모두 축시라 여덟 글자가 같다
    expect(note(chartOf({ year: 1988, month: 10, day: 9, hour: 2, minute: 30 }), "clock_time_twice")).toContain("여덟 글자는 같습니다");
    expect(codes(chartOf({ year: 1988, month: 10, day: 9, hour: 3, minute: 0 }))).not.toContain("clock_time_twice");
  });

  it("시각을 모르는데 하루의 끝이 두 번 지나간 날이면 일주가 달라질 수 있다고 알린다", () => {
    const c = chartOf({ year: 1954, month: 3, day: 20, hour: null });
    const next = chartOf({ year: 1954, month: 3, day: 21, hour: 12, minute: 0 });
    expect(note(c, "day_pillar_hour_unknown")).toContain("23:30~23:59가 두 번");
    expect(note(c, "day_pillar_hour_unknown")).toContain(`${gj(c.pillars.day)} 대신 ${gj(next.pillars.day)}`);
    // 서머타임이 끝난 밤은 나중 쪽도 같은 날이라 밤 쪽은 일주가 같다. 서머타임이던 새벽 0시대만 알린다
    const summerEnd = note(chartOf({ year: 1948, month: 9, day: 12, hour: null }), "day_pillar_hour_unknown");
    expect(summerEnd).toContain("00:00~00:59");
    expect(summerEnd).not.toContain("두 번");
  });

  it("없던 시각·두 번 있던 시각의 구간은 시간대 자료(Asia/Seoul)와 맞는다", () => {
    // 그 시계 시각을 두 가지로 읽어 되짚는다: 표가 고른 쪽, 그리고 시계를 옮긴 만큼 늦은 쪽
    const check = (y, mo, d, h, mi) => {
      const want = `${y}-${pad(mo)}-${pad(d)} ${pad(h)}:${pad(mi)}`;
      const jump = clockJump(y, mo, d, h, mi);
      const first = Date.UTC(y, mo - 1, d, h, mi - koreaClock(y, mo, d, h).offsetMin);
      const hits = [first, first + (jump?.min ?? 60) * 60000, first - (jump?.min ?? 60) * 60000].filter((ms) => seoulWall(ms) === want).length;
      return { kind: jump?.kind ?? null, hits };
    };
    const bad = [];
    const days = [
      ...[[1948, 6, 1], [1948, 9, 12], [1948, 9, 13], [1951, 5, 6], [1951, 9, 8], [1954, 3, 20], [1954, 3, 21], [1955, 5, 5], [1955, 9, 8]],
      ...[[1960, 5, 1], [1960, 9, 17], [1961, 8, 9], [1961, 8, 10], [1987, 5, 10], [1987, 10, 11], [1988, 5, 8], [1988, 10, 9], [1975, 6, 1]],
    ];
    for (const [y, mo, d] of days) {
      for (let h = 0; h < 24; h++) {
        for (const mi of [0, 15, 29, 30, 45, 59]) {
          const { kind, hits } = check(y, mo, d, h, mi);
          const want = kind === "gap" ? 0 : kind === "twice" ? 2 : 1;
          if (hits !== want) bad.push(`${y}-${mo}-${d} ${h}:${mi} ${kind} ${hits}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("폼 안내: 서머타임 기간인지(양력·음력)", () => {
    expect(bornInSummerTime({ calendar: "solar", year: 1988, month: 7, day: 1 })).toBe(true);
    expect(bornInSummerTime({ calendar: "solar", year: 1988, month: 12, day: 1 })).toBe(false);
    expect(bornInSummerTime({ calendar: "lunar", year: 1988, month: 5, day: 18 })).toBe(true); // 양력 1988-07-01
    expect(bornInSummerTime({ calendar: "solar", year: 0, month: 0, day: 0 })).toBe(false);
    expect(bornInSummerTime({ calendar: "lunar", year: 0, month: 0, day: 0 })).toBe(false);
  });

  it("나이 많은 손님의 풀이 요청도 서버 검증을 통과하고, 새 유의점 코드는 보내지 않는다", () => {
    const today = { year: 2026, month: 12, day: 12 };
    for (const input of [{ year: 1930, month: 3, day: 3, hour: 5, minute: 0 }, { year: 1958, month: 7, day: 1, hour: null }, { year: 1988, month: 7, day: 1, hour: 0, minute: 30 }]) {
      const req = toReadingRequest(chartOf(input), today);
      expect(RequestSchema.safeParse(req).success).toBe(true);
      expect(req.uncertaintyCodes).not.toContain("old_clock_adjusted");
      expect(req.uncertaintyCodes).not.toContain("day_pillar_hour_unknown");
    }
  });
});
