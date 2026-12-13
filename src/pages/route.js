// 안내 화면(이용권·환불·약관·개인정보)의 주소. 앱은 그대로 둔 채 그 위에 덮어 보여 준다.
import { useEffect, useState } from "react";
import { INFO_PAGES } from "../data/business.js";

const EVENT = "saju:route";
const known = (path) => INFO_PAGES.some((p) => p.path === path);
const current = () => (typeof window !== "undefined" && known(window.location.pathname) ? window.location.pathname : null);

/**
 * 링크의 onClick: 화면을 새로 받지 않고 주소만 바꾼다(새 창으로 여는 클릭은 그대로 둔다).
 * 안내 화면끼리 옮겨 갈 때는 기록을 쌓지 않는다. 그래야 "돌아가기" 한 번에 보던 화면으로 돌아간다.
 */
export const goTo = (path) => (e) => {
  if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1)) return;
  e?.preventDefault();
  const from = window.location.pathname;
  if (from !== path) {
    if (known(from)) window.history.replaceState(window.history.state, "", path);
    else window.history.pushState({ sajuInfo: true }, "", path);
  }
  window.dispatchEvent(new Event(EVENT));
};

/** 안내 화면을 닫는다. 앱 안에서 열었으면 뒤로, 주소로 바로 들어왔으면 첫 화면으로. */
export function closeInfo() {
  if (window.history.state?.sajuInfo) window.history.back();
  else {
    window.history.replaceState(null, "", "/");
    window.dispatchEvent(new Event(EVENT));
  }
}

/** 지금 열린 안내 화면의 주소(없으면 null) */
export function useInfoPath() {
  const [path, setPath] = useState(current);
  useEffect(() => {
    const sync = () => setPath(current());
    window.addEventListener("popstate", sync);
    window.addEventListener(EVENT, sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener(EVENT, sync);
    };
  }, []);
  return path;
}
