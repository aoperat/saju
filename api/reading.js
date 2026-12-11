// Vercel 서버리스 함수: POST /api/reading
// 명식(계산 결과)만 받아 Claude 로 풀이를 만든다. 요청·응답은 저장하지 않는다.
import { createReadingService, MAX_BODY_BYTES } from "../server/reading/core.js";

export const config = { maxDuration: 60 };

const handle = createReadingService();

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: { code: "method", message: "POST 만 지원합니다." } });
  }
  const bad = () =>
    res.status(400).json({ ok: false, error: { code: "invalid_request", message: "요청 형식이 올바르지 않습니다." } });
  if (Number(req.headers["content-length"] || 0) > MAX_BODY_BYTES) return bad();
  try {
    let body = req.body; // 본문이 깨져 있으면 여기서 예외가 날 수 있다
    if (typeof body === "string") body = JSON.parse(body);
    if (!body || typeof body !== "object") return bad();
    const out = await handle(body);
    return res.status(out.status).json(out.body);
  } catch (e) {
    if (e instanceof SyntaxError) return bad();
    console.error("[reading] handler");
    return res.status(500).json({ ok: false, error: { code: "server", message: "풀이 서버 오류입니다." } });
  }
}
