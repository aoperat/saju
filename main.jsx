import React from "react";
import ReactDOM from "react-dom/client";
import App from "./src/App.jsx";
import { InfoOverlay, SiteFooter } from "./src/pages/InfoPages.jsx";

// 안내 화면(이용권·환불·약관·개인정보)은 앱 위에 덮어 보여 준다. 앱은 그대로 살아 있어 보던 풀이와 대화가 남는다.
ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
    <SiteFooter />
    <InfoOverlay />
  </React.StrictMode>
);
