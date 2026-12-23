# Patched node:22 (22.24.0, Alpine 3.25) for the hotspot-entry container (runs `node /app/hotspot-entry.mjs` only):
#  - Alpine instead of Debian 12 (Debian keeps CRITICAL/HIGH CVEs it will not fix)
#  - apk upgrade
#  - npm/npx removed: npm (even the latest release) bundles vulnerable tar/glob/minimatch/... and is not used here
FROM mirror.gcr.io/library/node:22.24.0-alpine3.25@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /root/.npm \
 && node --version
