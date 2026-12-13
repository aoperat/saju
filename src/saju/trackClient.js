// 유입 측정(화면 쪽). 광고 주소에 붙은 표시값(utm_source 등)을 이 기기에 적어 두고,
// 방문·명식·풀이·상담이 있었다는 사실만 서버에 알린다. 명식·질문·이름은 보내지 않는다.
import { AD_LINKS } from "../data/adLinks.js";

const KEY = "saju_src_v1";
const SENT = "saju_track_sent";
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const FIELDS = ["source", "medium", "campaign", "content"];
const VALUE = /^[A-Za-z0-9가-힣_.\-]{1,40}$/;

/**
 * 주소의 ?utm_source=..&utm_medium=..&utm_campaign=..&utm_content=.. 를 읽는다. 표시값이 없으면 null.
 * 짧은 주소 ?r=이름(src/data/adLinks.js)이면 그 이름에 정해 둔 표시값을 쓴다.
 */
export function sourceFromSearch(search) {
  const q = new URLSearchParams(search ?? "");
  const short = q.get("r");
  if (short && Object.hasOwn(AD_LINKS, short)) return { ...AD_LINKS[short] };
  const out = {};
  for (const f of FIELDS) {
    const v = q.get(`utm_${f}`);
    if (v && VALUE.test(v)) out[f] = v;
  }
  return out.source || out.campaign ? out : null;
}

/** 이 기기에 적어 둔 광고 표시값(30일 안에 들어온 것). 없으면 null. */
export function loadSource(now = Date.now()) {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!s || typeof s.at !== "number" || now - s.at > KEEP_MS) return null;
    const { at, ...src } = s;
    return src.source || src.campaign ? src : null;
  } catch {
    return null;
  }
}

/** 처음 열 때 한 번 부른다. 주소에 표시값이 있으면 적어 둔다(나중에 온 광고가 앞의 것을 덮는다). */
export function initSource() {
  try {
    const src = sourceFromSearch(window.location.search);
    if (src) localStorage.setItem(KEY, JSON.stringify({ ...src, at: Date.now() }));
  } catch {
    // 저장소를 쓸 수 없으면 이번 방문만 표시 없이 센다
  }
}

/** 일어난 일을 서버에 알린다. 같은 일은 탭 하나에서 한 번만 보낸다(사람 수에 가깝게 세려고). 실패해도 화면에는 영향이 없다. */
export function track(event) {
  try {
    const sent = JSON.parse(sessionStorage.getItem(SENT) ?? "[]");
    if (sent.includes(event)) return;
    sessionStorage.setItem(SENT, JSON.stringify([...sent, event]));
    fetch("/api/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, src: loadSource() }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // 측정은 못 해도 그만이다
  }
}
