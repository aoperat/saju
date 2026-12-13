import React from "react";
import ReactDOM from "react-dom/client";
import App from "./src/App.jsx";
import { InfoOverlay, SiteFooter } from "./src/pages/InfoPages.jsx";
import { initSource, track } from "./src/saju/trackClient.js";

// 유입 측정: 광고 주소의 표시값을 적어 두고 방문 한 번을 센다
initSource();
track("visit");

// 안내 화면(이용권·환불·약관·개인정보)은 앱 위에 덮어 보여 준다. 앱은 그대로 살아 있어 보던 풀이와 대화가 남는다.
ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
    <SiteFooter />
    <InfoOverlay />
  </React.StrictMode>
);
