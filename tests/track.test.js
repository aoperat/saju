import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createTracker, createTrackApi, cleanSource, summarize, trackLimits } from "../server/track.js";
import { createRateLimiter } from "../server/rateLimit.js";
import { createPassStore } from "../server/pass/store.js";
import { createOrderStore } from "../server/pass/orders.js";
import { createOrderApi, orderLimits } from "../server/pass/orderApi.js";
import { sourceFromSearch } from "../src/saju/trackClient.js";
import { PASS_PLANS } from "../src/data/passPlans.js";

let dir;
let clock;
const now = () => clock;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "saju-track-"));
  clock = Date.parse("2026-12-13T03:00:00Z");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const AD = { source: "instagram", medium: "reels", campaign: "open", content: "v1" };

describe("광고 표시값", () => {
  it("정해진 모양의 값만 받는다", () => {
    expect(cleanSource(AD)).toEqual(AD);
    expect(cleanSource({ source: "insta gram", campaign: "open" })).toEqual({ campaign: "open" });
    expect(cleanSource({ source: "a".repeat(41) })).toBeNull();
    expect(cleanSource({ medium: "reels" })).toBeNull(); // source 도 campaign 도 없으면 직접 방문
    expect(cleanSource({ source: "x", extra: "<script>", ip: "1.2.3.4" })).toEqual({ source: "x" });
    for (const v of [null, undefined, "instagram", ["a"], 3]) expect(cleanSource(v)).toBeNull();
  });

  it("주소에서 utm 값을 읽는다", () => {
    expect(sourceFromSearch("?utm_source=instagram&utm_medium=reels&utm_campaign=open&utm_content=v1&x=1")).toEqual(AD);
    expect(sourceFromSearch("?utm_campaign=오픈특가")).toEqual({ campaign: "오픈특가" });
    expect(sourceFromSearch("?utm_source=a%20b")).toBeNull();
    expect(sourceFromSearch("")).toBeNull();
  });

  it("짧은 주소 ?r=이름 은 정해 둔 표시값으로 읽는다", () => {
    expect(sourceFromSearch("?r=da")).toEqual({ source: "daangn", medium: "paid", campaign: "open-special", content: "img-a" });
    expect(sourceFromSearch("?r=dv").content).toBe("video");
    expect(sourceFromSearch("?r=없는이름")).toBeNull();
    expect(sourceFromSearch("?r=constructor")).toBeNull();
  });
});

describe("기록", () => {
  it("한국 날짜별 파일에 일의 종류와 표시값만 적는다", () => {
    const tracker = createTracker(dir, { now });
    tracker.record("visit", AD);
    tracker.record("visit", null);
    clock = Date.parse("2026-12-13T15:30:00Z"); // 한국 14일 00:30
    tracker.record("chart", { ...AD, ip: "1.2.3.4" });
    expect(tracker.record("hack", AD)).toBe(false);
    expect(fs.readdirSync(dir).sort()).toEqual(["2026-12-13.jsonl", "2026-12-14.jsonl"]);
    const lines = fs.readFileSync(path.join(dir, "2026-12-14.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines).toEqual([{ t: "2026-12-13T15:30:00.000Z", event: "chart", src: AD }]);
    expect(tracker.read(1).map((r) => r.event)).toEqual(["chart"]);
    expect(tracker.read(2).map((r) => r.event)).toEqual(["visit", "visit", "chart"]);
  });

  it("깨진 줄은 건너뛴다", () => {
    const tracker = createTracker(dir, { now });
    tracker.record("visit", AD);
    fs.appendFileSync(path.join(dir, "2026-12-13.jsonl"), '{"t":"x","eve\n{"event":"other"}\n');
    expect(tracker.read(1)).toHaveLength(1);
  });
});

describe("/api/track", () => {
  const api = (limits = {}) => createTrackApi({ tracker: createTracker(dir, { now }), limiter: createRateLimiter({ ...trackLimits({}), ...limits, now }) });

  it("아는 일만 받고, 접속 주소당 횟수와 하루 전체 줄 수를 제한한다", () => {
    const a = api({ perKey: 2 });
    expect(a.handle({ method: "POST", body: { event: "visit", src: AD }, key: "1.1.1.1" }).status).toBe(200);
    expect(a.handle({ method: "POST", body: { event: "nope" }, key: "1.1.1.1" }).status).toBe(400);
    expect(a.handle({ method: "POST", body: null, key: "1.1.1.1" }).status).toBe(400);
    expect(a.handle({ method: "GET", body: null, key: "1.1.1.1" }).status).toBe(405);
    expect(a.handle({ method: "POST", body: { event: "chart" }, key: "1.1.1.1" }).status).toBe(200);
    expect(a.handle({ method: "POST", body: { event: "chart" }, key: "1.1.1.1" }).status).toBe(429);
    const b = api({ daily: 1 });
    expect(b.handle({ method: "POST", body: { event: "visit" }, key: "2.2.2.2" }).status).toBe(200);
    expect(b.handle({ method: "POST", body: { event: "visit" }, key: "3.3.3.3" }).status).toBe(429);
    expect(createTracker(dir, { now }).read(1)).toHaveLength(3);
  });

  it("기록 폴더를 정하지 않았으면 닫혀 있다", () => {
    const a = createTrackApi({ tracker: null, limiter: createRateLimiter(trackLimits({})) });
    expect(a.enabled).toBe(false);
    expect(a.handle({ method: "POST", body: { event: "visit" }, key: "k" }).status).toBe(404);
  });
});

describe("집계", () => {
  it("주문에 광고 표시값이 남고, 표시값별로 방문부터 입금까지 센다", () => {
    const passes = createPassStore(dir, { now });
    const orders = createOrderStore(dir, { passes, now, lockWaitMs: 0 });
    const orderApi = createOrderApi({ orders, limiter: createRateLimiter(orderLimits({})), tries: createRateLimiter({}) });
    const post = (body, key) => orderApi.handle({ method: "POST", pathname: "/api/pass/order", body, key });
    const paid = post({ depositor: "홍길동", src: { ...AD, junk: "x" } }, "1.1.1.1").body.order;
    post({ depositor: "김철수", src: AD }, "2.2.2.2");
    post({ depositor: "이영희" }, "3.3.3.3");
    post({ depositor: "박민수", src: { source: "bad value" } }, "4.4.4.4");
    orders.confirm(paid.id);
    expect(paid.src).toBeUndefined(); // 손님 화면에는 돌려주지 않는다
    expect(orders.find(paid.id).src).toEqual(AD);

    const tracker = createTracker(dir, { now });
    for (const e of ["visit", "visit", "chart", "reading", "consult", "buy"]) tracker.record(e, AD);
    tracker.record("visit", null);
    const rows = summarize(tracker.read(1), orders.list());
    expect(rows).toEqual([
      { label: "instagram / reels / open / v1", visit: 2, chart: 1, reading: 1, consult: 1, buy: 1, order: 2, paid: 1, revenue: PASS_PLANS.basic.price },
      { label: "(표시 없음)", visit: 1, chart: 0, reading: 0, consult: 0, buy: 0, order: 2, paid: 0, revenue: 0 },
    ]);
  });
});
