import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// 개발 서버에서도 /api/reading, /api/consult, /api/report 가 운영 서버(server/index.mjs)와 같은 코드로 돌게 한다.
// API 키는 서버 쪽 환경 변수(.env.local 의 ANTHROPIC_API_KEY)로만 읽고 브라우저 번들에 넣지 않는다.
function readingApiDev(mode) {
  return {
    name: "saju-reading-api-dev",
    apply: "serve",
    configureServer(server) {
      const fileEnv = loadEnv(mode, process.cwd(), ["ANTHROPIC_", "READING_", "CONSULT_", "REPORT_", "PASS_", "TRACK_"]);
      const getEnv = () => ({ ...fileEnv, ...process.env });
      const send = (res, status, body) => {
        res.statusCode = status;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        res.end(JSON.stringify(body));
      };
      const fail = (res, status, code, message) => send(res, status, { ok: false, error: { code, message } });
      const bad = (res) => fail(res, 400, "invalid_request", "요청 형식이 올바르지 않습니다.");
      const readBody = async (req, maxBytes) =>
        (await server.ssrLoadModule("/server/readJsonBody.js")).readJsonBody(req, maxBytes);

      server.middlewares.use("/api/reading", async (req, res) => {
        if (req.method !== "POST") return fail(res, 405, "method", "POST 만 지원합니다.");
        try {
          const { createReadingService, MAX_BODY_BYTES } = await server.ssrLoadModule("/server/reading/core.js");
          const body = await readBody(req, MAX_BODY_BYTES);
          if (!body) return bad(res);
          const out = await createReadingService({ getEnv })(body);
          send(res, out.status, out.body);
        } catch {
          fail(res, 500, "server", "풀이 서버 오류입니다.");
        }
      });

      // 횟수 제한은 개발 서버가 켜져 있는 동안 유지한다(코드를 고쳐 모듈을 다시 읽어도 초기화되지 않게 여기서 한 번만 만든다)
      // 첫 요청이 겹쳐도 한 번만 만든다
      let consultSetup;
      const setupConsult = () =>
        (consultSetup ??= (async () => {
          const { createOrderStore } = await server.ssrLoadModule("/server/pass/orders.js");
          const { createOrderApi, orderLimits } = await server.ssrLoadModule("/server/pass/orderApi.js");
          const { consultLimits } = await server.ssrLoadModule("/server/reading/consult.js");
          const { createRateLimiter } = await server.ssrLoadModule("/server/rateLimit.js");
          // 이용권도 운영 서버와 같은 코드로 받는다(PASS_STORE_DIR 을 정했을 때만)
          const { createPassStore } = await server.ssrLoadModule("/server/pass/store.js");
          const { createPassDesk, passTryLimits } = await server.ssrLoadModule("/server/pass/desk.js");
          const dir = getEnv().PASS_STORE_DIR;
          const store = dir ? createPassStore(dir) : null;
          const passes = createPassDesk({ store, tries: createRateLimiter(passTryLimits(getEnv())) });
          // 리포트를 만드는 중인 코드를 기억해야 하므로 리포트 창구도 한 번만 만든다
          const { createYearReportService, createReportGate } = await server.ssrLoadModule("/server/reading/yearReport.js");
          return {
            consultLimiter: createRateLimiter(consultLimits(getEnv())),
            passes,
            reportGate: createReportGate({ service: createYearReportService({ getEnv }), passes, preview: getEnv().REPORT_PREVIEW === "1" }),
            orderApi: createOrderApi({
              orders: store ? createOrderStore(dir, { passes: store }) : null,
              limiter: createRateLimiter(orderLimits(getEnv())),
              tries: createRateLimiter(passTryLimits(getEnv())),
              secret: getEnv().PASS_DEPOSIT_SECRET || "",
            }),
          };
        })().catch((e) => {
          consultSetup = undefined; // 만들다 실패했으면 다음 요청에서 다시 해 본다
          throw e;
        }));

      // 신년운세 리포트: 리포트 코드(X-Saju-Pass)가 있어야 만든다. REPORT_PREVIEW=1 이면 코드 없이도.
      server.middlewares.use("/api/report", async (req, res) => {
        try {
          const { reportGate } = await setupConsult();
          if (!reportGate.enabled) return fail(res, 404, "not_found", "없는 주소입니다.");
          const passCode = typeof req.headers["x-saju-pass"] === "string" ? req.headers["x-saju-pass"] : undefined;
          const key = req.socket.remoteAddress || "unknown";
          if (req.method === "GET") {
            const out = reportGate.look(key, passCode);
            return send(res, out.status, out.body);
          }
          if (req.method !== "POST") return fail(res, 405, "method", "GET, POST 만 지원합니다.");
          const { REPORT_MAX_BODY_BYTES } = await server.ssrLoadModule("/server/reading/yearReport.js");
          const body = await readBody(req, REPORT_MAX_BODY_BYTES);
          if (!body) return bad(res);
          const out = await reportGate.handle(key, body, passCode);
          send(res, out.status, out.body);
        } catch {
          fail(res, 500, "server", "리포트 서버 오류입니다.");
        }
      });

      // 이용권 주문과 입금 통지(운영 서버와 같은 코드)
      server.middlewares.use("/api/pass", async (req, res) => {
        try {
          const { orderApi } = await setupConsult();
          const { ORDER_MAX_BODY_BYTES } = await server.ssrLoadModule("/server/pass/orderApi.js");
          const url = new URL(req.originalUrl || req.url, "http://localhost");
          const header = req.headers["x-saju-deposit-key"];
          const out = orderApi.handle({
            method: req.method,
            pathname: url.pathname,
            body: req.method === "POST" ? await readBody(req, ORDER_MAX_BODY_BYTES) : null,
            key: req.socket.remoteAddress || "unknown",
            depositKey: typeof header === "string" ? header : undefined,
          });
          send(res, out.status, out.body);
        } catch {
          fail(res, 500, "server", "이용권 서버 오류입니다.");
        }
      });
      // 유입 측정(운영 서버와 같은 코드. TRACK_STORE_DIR 을 정했을 때만)
      let trackApi;
      server.middlewares.use("/api/track", async (req, res) => {
        try {
          const { createTracker, createTrackApi, trackLimits, TRACK_MAX_BODY_BYTES } = await server.ssrLoadModule("/server/track.js");
          const { createRateLimiter } = await server.ssrLoadModule("/server/rateLimit.js");
          const dir = getEnv().TRACK_STORE_DIR;
          trackApi ??= createTrackApi({ tracker: dir ? createTracker(dir) : null, limiter: createRateLimiter(trackLimits(getEnv())) });
          const out = trackApi.handle({
            method: req.method,
            body: req.method === "POST" ? await readBody(req, TRACK_MAX_BODY_BYTES) : null,
            key: req.socket.remoteAddress || "unknown",
          });
          send(res, out.status, out.body);
        } catch {
          fail(res, 500, "server", "서버 오류입니다.");
        }
      });
      server.middlewares.use("/api/consult", async (req, res) => {
        if (req.method !== "GET" && req.method !== "POST") return fail(res, 405, "method", "GET, POST 만 지원합니다.");
        try {
          const { createConsultService, createConsultGate, CONSULT_MAX_BODY_BYTES } =
            await server.ssrLoadModule("/server/reading/consult.js");
          const { consultLimiter, passes } = await setupConsult();
          const gate = createConsultGate({ service: createConsultService({ getEnv }), limiter: consultLimiter, passes });
          const passCode = typeof req.headers["x-saju-pass"] === "string" ? req.headers["x-saju-pass"] : undefined;
          const key = req.socket.remoteAddress || "unknown";
          let out;
          if (req.method === "GET") out = gate.quota(key, passCode);
          else {
            const body = await readBody(req, CONSULT_MAX_BODY_BYTES);
            if (!body) return bad(res);
            out = await gate.ask(key, body, passCode);
          }
          send(res, out.status, out.body);
        } catch {
          fail(res, 500, "server", "상담 서버 오류입니다.");
        }
      });
    },
  };
}

/**
 * 화면에 "코드 없이 펼치는 미리보기"를 넣을지. 개발 서버에서만, 그 개발 서버가 실제로 무료 미리보기를 열 때만 켠다
 * (REPORT_PREVIEW=1 이고 이용권 폴더가 없을 때. server/reading/yearReport.js 의 reportPreviewOpen 과 같은 규칙).
 * 빌드한 화면(운영)에는 .env.local 에 무엇이 있든 넣지 않는다.
 */
export function previewInBundle({ command, mode, env }) {
  if (command === "build" || mode === "production") return false;
  return env.REPORT_PREVIEW === "1" && !env.PASS_STORE_DIR;
}

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => ({
  plugins: [react(), readingApiDev(mode)],
  define: {
    // 풀이 서버가 받은 풀이를 저장하도록 설정돼 있는지(화면 안내 문구와 자동 불러오기에 쓴다). 폴더 경로는 넣지 않는다.
    __READING_STORE__: JSON.stringify(
      !!(loadEnv(mode, process.cwd(), "READING_").READING_STORE_DIR || process.env.READING_STORE_DIR)
    ),
    // 신년운세 리포트를 코드 없이 펼치는 미리보기인지(개발 서버에서만). 판매를 열면 구역은 늘 보인다.
    __REPORT_PREVIEW__: JSON.stringify(
      previewInBundle({ command, mode, env: { ...loadEnv(mode, process.cwd(), ["REPORT_", "PASS_"]), ...process.env } })
    ),
  },
  base: "/",
  server: {
    port: 9111,
  },
  test: {
    include: ["tests/**/*.test.js"],
  },
}));
