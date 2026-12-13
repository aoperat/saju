# AGENTS.md

이 저장소에서 일하는 코딩 에이전트(Claude Code, Codex 등)를 위한 안내. `CLAUDE.md` 는 이 파일을 불러오기만 한다.

## 무엇인가

사주(四柱) 풀이 웹앱. 브라우저에서 만세력으로 명식을 계산해 보여 주고, 서버가 고전 원전 구절을 근거로 Claude 에게 풀이·상담·한 해 리포트를 쓰게 한다. 상담은 무료 횟수 뒤 이용권(계좌이체 구매)으로 이어진다. 오행이 모자란 쪽에 맞춰 상품도 추천한다.

운영: 이 PC 에서 `server/index.mjs` 가 돌고 Cloudflare 터널로 `saju.dolparo.com` 에 열린다(작업 스케줄러 `saju-public` → `scripts/start-public.ps1`).

## 명령

```bash
npm install
npm run dev      # Vite 개발 서버 http://localhost:9111 — /api/* 도 운영 서버와 같은 코드로 돈다(vite.config.js)
npm test         # vitest (tests/**/*.test.js)
npm run serve    # 운영 서버(dist/ 를 내보내고 /api/* 처리). 기본 127.0.0.1:8787
npm run pass -- issue --note "메모"   # 이용권 발급(--plan report 는 신년운세 리포트 코드). orders / paid <주문번호|입금자> 등은 scripts/pass.mjs
npm run track -- --days 7            # 유입 측정 결과(광고 표시값별 방문~입금). 관리 페이지에도 같은 표가 있다
node scripts/build-topic-index.mjs   # reference/text → server/reading/topicPassages.js
docker compose up -d --build         # 이용권 관리 페이지 saju-admin (http://localhost:8788, 이 PC 에서만)
```

## 주의

- **`npm run build` 는 운영 사이트를 바로 바꾼다.** 운영 서버가 이 폴더의 `dist/` 를 그대로 내보낸다. 확인용 빌드는 `npx vite build --outDir <임시 폴더> --emptyOutDir` 로.
- **`main` 에 push 하면 GitHub Pages 배포가 돈다**(`.github/workflows/deploy.yml`). Pages 에는 서버가 없어 풀이·상담·이용권이 동작하지 않는다.
- API 키는 서버 쪽 `.env.local` 의 `ANTHROPIC_API_KEY` 로만 읽는다. `VITE_` 를 붙이면 브라우저 번들에 들어간다. 계좌번호(`VITE_BANK_ACCOUNT`)도 저장소에 올리지 않는다. 설정 항목은 `.env.example` 에 설명돼 있다.
- 자동 생성 파일은 직접 고치지 않는다: `server/reading/passages.js`, `server/reading/topicPassages.js`.
- 프롬프트를 바꾸면 `PROMPT_VERSION`(core.js)·`REPORT_PROMPT_VERSION`(yearReport.js)을 올린다. 저장된 풀이·리포트가 버전으로 구분된다.

## 구조

```
입력(생년월일시·성별)
  → src/saju/chart.js     만세력 계산(manseryeok@2.0.0). 브라우저·서버·테스트가 같은 코드
  → src/saju/report.js    화면용 모양으로 옮김 → App.jsx 와 components/ 가 그림
  → POST /api/reading     server/reading/core.js: 명식 요약 + 원전 구절 → Claude(zod 구조화 출력)
  → POST /api/consult     server/reading/consult.js: 주제별 이어 묻기. 무료 횟수·이용권 확인(createConsultGate)
  → POST /api/report      server/reading/yearReport.js: 신년운세 리포트(유료). 리포트 코드로 만들고 그 명식에 묶어 다시 열게 함(createReportGate). REPORT_PREVIEW=1 이면 코드 없이도
  → /api/pass/*           server/pass/: 이용권 신청·입금 통지·발급
```

- **`src/saju/`** — 계산만 하고 해석하지 않는다.
  - `chart.js` 명식, `koreaTime.js` 옛 표준시·서머타임
  - `strength.js` 일간의 힘: 월령 왕상휴수사, 12운성, 뿌리 경중. 신강·신약은 판정하지 않음
  - `compat.js` 두 명식 관계: 합·충·형·육해·반합·원진
  - `monthly.js` 열두 달 간지와 명식의 관계
  - `almanac.js` 이사 상담용 값
  - `passClient.js` / `orderClient.js` 이용권·주문을 이 기기(localStorage)에 보관
- **`server/reading/`**
  - `core.js` 풀이. `buildChartSummary`, `monthKeys`(격 고르기: 록·刃, 雜氣는 투간·會支)
  - `consult.js` / `yearReport.js` 상담·리포트
  - `fileStore.js` 받은 풀이를 `READING_STORE_DIR` 에 저장
  - `ATTRIBUTION.md` 각 판정 규칙의 원전 출처. 규칙을 바꾸면 같이 고친다
- **`server/pass/`**
  - `store.js` 이용권 파일 저장소(`PASS_STORE_DIR`). 상품은 `src/data/passPlans.js`(상담 이용권 basic, 신년운세 리포트 report — 서로 바꿔 쓰지 못함). 리포트 코드로 만든 리포트는 `reports/<코드>.json`
  - `orders.js` 주문
  - `orderApi.js` `/api/pass/*` 창구
  - `notice.js` 은행 앱 입금 알림 글 해석
  - `desk.js` 코드 확인·시도 제한
- **`server/track.js`** 유입 측정(`TRACK_STORE_DIR` 을 정했을 때만). 화면(`src/saju/trackClient.js`)이 광고 주소의 utm 값과 일의 종류만 `POST /api/track` 으로 알리고, 신청·입금은 주문에 적힌 표시값으로 센다. 접속 주소·명식·질문은 남기지 않는다.
- **`server/index.mjs`** 운영 서버. **`vite.config.js`** 개발 서버에 같은 /api 를 붙임. **`api/reading.js`** Vercel 함수(풀이만).
- **`admin/`** 이용권 관리 페이지(Docker `saju-admin`). 운영 서버와 같은 `.data/passes` 를 쓴다. 삭제는 이용권·리포트·주문을 함께 `.data/passes/deleted/` 로 옮긴다(되돌리려면 파일을 제자리로).
- **`reference/`** 원전 텍스트(위키문헌 전사본, 1926 활자본 판독본)와 OCR. 내용은 `reference/README.md`.
- **상품 추천** — `components/ProductRecommendation.jsx`. 상품은 `data/sampleProducts.js` 에 직접 넣은 쿠팡 파트너스 목록, 오행 순서는 `utils/recommendationEngine.js`, 문구는 `data/productService.js`.
- **입자 무대** — `components/motion/Cosmos.jsx`. 화면 가운데쯤에 온 `[data-cosmos]` 구역의 장면으로 별이 모인다. 리포트의 달 카드(`data-cosmos-item="month:병오"`)에서는 `motion/monthScene.js` 의 달 장면(간지 + 열두 달 고리 + 계절의 움직임)으로 바뀐다.

### 예전 코드(지금 흐름에서 쓰지 않음)

- `src/utils/sajuCalculations.js` — 명식 계산은 `src/saju/chart.js` 로 옮겼다. `getAgeGroup`, `analyzeElements` 만 아직 쓰인다.

## 사주 판정 원칙

- 판정은 원전에 근거가 있는 것만 코드로 계산한다. 근거와 판본은 `server/reading/ATTRIBUTION.md` 에 적는다. 통설은 통설이라고 표시한다(예: 반합은 子午卯酉 포함일 때만, 원진은 민간 설).
- 오행 개수만으로 강약을 말하지 않는다. 월령·뿌리·천간의 도움(`strength.js`)을 함께 넘긴다.
- 모델에는 계산된 사실과 원전 구절을 넘기고, 모델이 계산하게 하지 않는다.

## 관례

- 함수 이름은 영어, 도메인 용어·주석·화면 문구는 한국어.
- 시간 입력은 12시진(자시, 축시 …)과 "모름".
- 스타일은 Tailwind CDN(index.html) + 컴포넌트별 CSS(`components/motion/*.css`, `pass.css`).
