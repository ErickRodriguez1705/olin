# syntax=docker/dockerfile:1
# Detrás de un proxy corporativo con CA propia: --secret id=extra_ca,src=/ruta/ca.crt
# Construir desde la raíz del repositorio:  docker build -f apps/api/Dockerfile .
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM base AS build
RUN --mount=type=secret,id=extra_ca,required=false \
    NODE_EXTRA_CA_CERTS=$( [ -f /run/secrets/extra_ca ] && echo /run/secrets/extra_ca ) \
    pnpm install --frozen-lockfile --filter @ik/api...
COPY packages/contracts packages/contracts
COPY apps/api apps/api
RUN pnpm --filter @ik/contracts build && pnpm --filter @ik/api build

FROM base AS runtime
ENV NODE_ENV=production
RUN --mount=type=secret,id=extra_ca,required=false \
    NODE_EXTRA_CA_CERTS=$( [ -f /run/secrets/extra_ca ] && echo /run/secrets/extra_ca ) \
    pnpm install --frozen-lockfile --prod --filter @ik/api... && rm -rf /pnpm/store
COPY --from=build /app/packages/contracts/dist packages/contracts/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY db/migrations db/migrations
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/dist/main.js"]
