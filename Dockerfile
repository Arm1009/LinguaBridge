# ── Build the web client ────────────────────────────────────────────────
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
COPY server/prisma server/prisma
RUN npm ci --no-audit --no-fund
COPY shared shared
COPY client client
# Sign Bridge: self-host MediaPipe WASM + models (~28 MB; needs network during the build, skipped with a warning
# if offline). Build with --build-arg SIGN_BRIDGE_ASSETS=false to leave them out of the image.
ARG SIGN_BRIDGE_ASSETS=true
RUN if [ "$SIGN_BRIDGE_ASSETS" = "true" ]; then npm run signbridge:assets -w client; fi
RUN npm run build -w client

# ── Runtime ─────────────────────────────────────────────────────────────
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
COPY server/prisma server/prisma
RUN npm ci --omit=dev --no-audit --no-fund -w server
COPY shared shared
COPY server server
COPY --from=build /app/client/dist client/dist
WORKDIR /app/server
EXPOSE 4000
# Apply pending migrations, then start.
CMD ["sh", "-c", "npx prisma migrate deploy && npx tsx src/index.ts"]
