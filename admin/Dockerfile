# 이용권 관리 페이지 이미지. 외부 패키지 없이 node 기본 모듈만 쓴다(npm install 없음).
# 빌드는 저장소 맨 위에서: docker compose up -d --build  (docker-compose.yml 참고)
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src/data/passPlans.js src/data/passPlans.js
COPY server/pass server/pass
# 주문 저장소가 유입 측정의 표시값 검사(cleanSource)를 쓴다
COPY server/track.js server/track.js
COPY admin admin
ENV NODE_ENV=production PASS_STORE_DIR=/data/passes HOST=0.0.0.0 PORT=8788
USER node
EXPOSE 8788
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD wget -qO- http://127.0.0.1:8788/healthz >/dev/null || exit 1
CMD ["node", "admin/server.mjs"]
