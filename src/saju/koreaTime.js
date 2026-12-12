// 한국의 옛 표준시와 서머타임. 출처: IANA tz database (Asia/Seoul, Rule ROK).
// 1912년 이후만 다룬다. 날짜만 보는 간단한 표이고, 맞는지는 tests/koreaTime.test.js 가
// 실행 환경의 시간대 자료(Intl, Asia/Seoul)와 하루 단위로 맞춰 본다.

const NOW_OFFSET_MIN = 540; // 지금의 한국 표준시: UTC+9

// [그 날 0시부터, UTC 보다 앞선 분]
const STANDARD = [
  [[1912, 1, 1], 540],
  [[1954, 3, 21], 510], // 동경 127.5도 기준
  [[1961, 8, 10], 540],
];

// 서머타임: 시계 시각으로 [시작, 끝). 이 사이에는 시계가 1시간 빨랐다.
const SUMMER = [
  [[1948, 6, 1, 0], [1948, 9, 13, 0]],
  [[1949, 4, 3, 0], [1949, 9, 11, 0]],
  [[1950, 4, 1, 0], [1950, 9, 10, 0]],
  [[1951, 5, 6, 0], [1951, 9, 9, 0]],
  [[1955, 5, 5, 0], [1955, 9, 9, 0]],
  [[1956, 5, 20, 0], [1956, 9, 30, 0]],
  [[1957, 5, 5, 0], [1957, 9, 22, 0]],
  [[1958, 5, 4, 0], [1958, 9, 21, 0]],
  [[1959, 5, 3, 0], [1959, 9, 20, 0]],
  [[1960, 5, 1, 0], [1960, 9, 18, 0]],
  [[1987, 5, 10, 2], [1987, 10, 11, 3]],
  [[1988, 5, 8, 2], [1988, 10, 9, 3]],
];

const key = ([y, mo, d, h = 0]) => ((y * 12 + (mo - 1)) * 31 + (d - 1)) * 24 + h;

/** 그 시계 시각에 쓰이던 시간: 표준시가 UTC 보다 앞선 분, 서머타임 여부 */
export function koreaClock(year, month, day, hour = 12) {
  const at = key([year, month, day, hour]);
  let standardMin = NOW_OFFSET_MIN;
  for (const [from, min] of STANDARD) if (at >= key(from)) standardMin = min;
  const summer = SUMMER.some(([from, until]) => at >= key(from) && at < key(until));
  return { standardMin, summer, offsetMin: standardMin + (summer ? 60 : 0) };
}

// 시계를 앞당기거나 되돌린 때. 앞당기면 그만큼의 시계 시각이 아예 없고("gap"),
// 되돌리면 그만큼이 두 번 지나간다("twice"). 서머타임 말고는 표준시를 바꾼 두 번이 있다.
// (구간이 모두 한 달 안에 있어 key 에 60분을 더하고 빼도 된다.)
const minuteKey = (at, minute = 0) => key(at) * 60 + minute;
const JUMPS = [
  ...SUMMER.flatMap(([from, until]) => [
    { kind: "gap", from: minuteKey(from), min: 60 },
    { kind: "twice", from: minuteKey(until) - 60, min: 60 },
  ]),
  { kind: "twice", from: minuteKey([1954, 3, 21, 0]) - 30, min: 30 },
  { kind: "gap", from: minuteKey([1961, 8, 10, 0]), min: 30 },
];

/**
 * 그 시계 시각이 없던 시각인지("gap"), 두 번 있던 시각인지("twice"). 아니면 null.
 * min 은 시계를 옮긴 분. 두 번 있던 시각은 koreaClock 이 먼저 지나간 쪽으로 읽는다.
 */
export function clockJump(year, month, day, hour, minute) {
  const at = minuteKey([year, month, day, hour], minute);
  const hit = JUMPS.find((j) => at >= j.from && at < j.from + j.min);
  return hit ? { kind: hit.kind, min: hit.min } : null;
}

/** 지금의 표준시 시각 t 에서 분을 더한 시각 */
export function plusMinutes(t, minutes) {
  const d = new Date(Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute + minutes));
  return { ...t, year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}

/**
 * 당시 시계 시각을 지금의 한국 표준시(UTC+9) 시각으로 바꾼다.
 * shiftMin 은 당시 시계가 지금 기준보다 앞선 분(서머타임 +60, 옛 표준시 -30).
 */
export function toPresentKst(year, month, day, hour, minute) {
  const clock = koreaClock(year, month, day, hour);
  const shiftMin = clock.offsetMin - NOW_OFFSET_MIN;
  const t = new Date(Date.UTC(year, month - 1, day, hour, minute - shiftMin));
  return {
    year: t.getUTCFullYear(),
    month: t.getUTCMonth() + 1,
    day: t.getUTCDate(),
    hour: t.getUTCHours(),
    minute: t.getUTCMinutes(),
    shiftMin,
    summer: clock.summer,
    standardMin: clock.standardMin,
  };
}
