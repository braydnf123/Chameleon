FROM node:22-bookworm-slim

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/game/package.json packages/game/package.json

RUN npm ci

COPY . .
RUN npm run build -w @chameleon/server && npm run build -w @chameleon/web \
  && chmod +x deploy/start.sh deploy/backup.sh

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["sh", "deploy/start.sh"]
