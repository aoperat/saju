// 요청 본문(JSON)을 읽는다. 운영 서버와 Vite 개발 서버가 같이 쓴다.
// 크기는 바이트로 재고, 조각을 모두 모은 뒤 한 번에 해석한다(한글이 조각 경계에서 깨지지 않게).

/** 본문이 maxBytes 를 넘거나, JSON 이 아니거나, 객체가 아니면 null. */
export async function readJsonBody(req, maxBytes) {
  if (Number(req.headers["content-length"] || 0) > maxBytes) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}
