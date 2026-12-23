# Alpine: Debian 12 keeps CRITICAL/HIGH CVEs it will not fix (zlib, ncurses, systemd, perl, gzip, acl).
FROM node:22.24.0-alpine3.25@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS base
RUN apk upgrade --no-cache && apk add --no-cache openssl

FROM base AS deps
WORKDIR /app
COPY package*.json ./
COPY prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN NEXT_TELEMETRY_DISABLED=1 APP_SERVER_MODE=build MONITOR_PROCESS_ENABLED=false npm run build && rm -rf .next/cache

FROM base AS runner
# npm (even the latest release) bundles vulnerable tar/glob/minimatch/brace-expansion/cross-spawn.
# The shipped image only uses npm to start package.json scripts, so npm/npx are removed and replaced
# by a minimal `npm run` shim; deps/builder keep the bundled npm so `npm ci` and the build are unchanged.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /root/.npm
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app .
RUN install -m 0755 /app/scripts/docker-npm-run.mjs /usr/local/bin/npm
EXPOSE 3000 3001
CMD ["npm", "run", "start:frontend"]
