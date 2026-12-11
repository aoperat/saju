import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// 개발 서버에서도 /api/reading 이 배포 환경(Vercel 함수)과 같은 코드로 돌게 한다.
// API 키는 서버 쪽 환경 변수(.env.local 의 ANTHROPIC_API_KEY)로만 읽고 브라우저 번들에 넣지 않는다.
function readingApiDev(mode) {
  return {
    name: "saju-reading-api-dev",
    apply: "serve",
    configureServer(server) {
      const fileEnv = loadEnv(mode, process.cwd(), ["ANTHROPIC_", "READING_"]);
      const getEnv = () => ({ ...fileEnv, ...process.env });
      server.middlewares.use("/api/reading", async (req, res) => {
        const send = (status, body) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify(body));
        };
        const bad = () =>
          send(400, { ok: false, error: { code: "invalid_request", message: "요청 형식이 올바르지 않습니다." } });
        if (req.method !== "POST")
          return send(405, { ok: false, error: { code: "method", message: "POST 만 지원합니다." } });
        try {
          const { createReadingService, MAX_BODY_BYTES } = await server.ssrLoadModule("/server/reading/core.js");
          let raw = "";
          for await (const chunk of req) {
            raw += chunk;
            if (raw.length > MAX_BODY_BYTES) return bad();
          }
          let body;
          try {
            body = JSON.parse(raw);
          } catch {
            return bad();
          }
          const out = await createReadingService({ getEnv })(body);
          send(out.status, out.body);
        } catch {
          send(500, { ok: false, error: { code: "server", message: "풀이 서버 오류입니다." } });
        }
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), readingApiDev(mode)],
  define: {
    // 풀이 서버가 받은 풀이를 저장하도록 설정돼 있는지(화면 안내 문구와 자동 불러오기에 쓴다). 폴더 경로는 넣지 않는다.
    __READING_STORE__: JSON.stringify(
      !!(loadEnv(mode, process.cwd(), "READING_").READING_STORE_DIR || process.env.READING_STORE_DIR)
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
