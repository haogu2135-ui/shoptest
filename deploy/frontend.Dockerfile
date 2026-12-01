FROM node:20-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY public ./public
COPY src ./src
COPY tsconfig.json ./
COPY scripts/disable-fork-ts-checker.cjs ./scripts/disable-fork-ts-checker.cjs
# Type checking is a separate CI gate; the bounded webpack build skips its fork.
ENV GENERATE_SOURCEMAP=false DISABLE_ESLINT_PLUGIN=true
ENV NODE_OPTIONS="--require /app/scripts/disable-fork-ts-checker.cjs --max-old-space-size=768"
RUN npm run build:raw

FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY --from=build /app/build /usr/share/nginx/html
COPY nginx.container.conf /etc/nginx/conf.d/default.conf
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
