# syntax=docker/dockerfile:1
# Detrás de un proxy corporativo con CA propia: --secret id=extra_ca,src=/ruta/ca.crt
# Construir desde la raíz del repositorio:  docker build -f apps/web/Dockerfile .
FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=secret,id=extra_ca,required=false \
    NODE_EXTRA_CA_CERTS=$( [ -f /run/secrets/extra_ca ] && echo /run/secrets/extra_ca ) \
    pnpm install --frozen-lockfile --filter @ik/web...
COPY packages/contracts packages/contracts
COPY apps/web apps/web
RUN pnpm --filter @ik/contracts build && pnpm --filter @ik/web build

FROM nginx:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist/web/browser /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1
