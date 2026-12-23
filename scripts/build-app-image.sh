#!/usr/bin/env bash
set -euo pipefail

# Send application inputs only. Local TLS directories may be root-owned, and
# credentials, agent workspaces, backups and generated reports must stay local.
repo_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
staging_dir="$(mktemp -d "${TMPDIR:-/tmp}/wifi-app-build.XXXXXXXX")"
trap 'rm -rf -- "$staging_dir"' EXIT
cd -- "$repo_dir"
tar --exclude='**/.env' --exclude='**/.env.*' --exclude='*.key' \
  --exclude='*.pem' --exclude='*.backup' --exclude='*.tsbuildinfo' \
  -cf - Dockerfile .dockerignore package.json package-lock.json \
  next.config.js next-env.d.ts tsconfig.json tailwind.config.ts postcss.config.js \
  prisma.config.ts vitest.config.mts playwright.config.ts deploy/hotspot-entry.mjs src public prisma scripts tests \
  | tar -xf - -C "$staging_dir"
docker build -t "${1:-wifimarketing:local}" "$staging_dir"
