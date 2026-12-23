#!/usr/bin/env bash
# Automated full-system backup (TCVN 14423:2026 4.11.2):
# - Backs up PostgreSQL (wifimarketing), Zabbix PostgreSQL, UniFi MongoDB, S3 media & configs.
# - Generates SHA-256 integrity manifest; optionally encrypts with GPG AES-256 (BACKUP_PASSPHRASE_FILE).
# - Supports off-host sync via BACKUP_REMOTE_TARGET (rsync/scp) and tiered retention (14d/8w/12m).
set -euo pipefail

REPO_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_ROOT="${BACKUP_ROOT:-/home/nxb/wifimarketing-backups/automated}"
KEEP_DAILY="${BACKUP_KEEP_DAILY:-14}"
KEEP_WEEKLY="${BACKUP_KEEP_WEEKLY:-8}"
KEEP_MONTHLY="${BACKUP_KEEP_MONTHLY:-12}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
DOW="$(date -u +%u)"
DOM="$(date -u +%d)"

TIER="daily"
if [ "$DOM" = "01" ]; then
  TIER="monthly"
elif [ "$DOW" = "7" ]; then
  TIER="weekly"
fi

TARGET_DIR="$BACKUP_ROOT/$TIER/$STAMP"
umask 077
mkdir -p "$TARGET_DIR"

echo "[backup] Starting $TIER backup at $STAMP -> $TARGET_DIR"

# 1. PostgreSQL main database (wifimarketing)
docker exec wifi-marketing-db pg_dump -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-wifimarketing}" -Fc \
  > "$TARGET_DIR/wifimarketing-db.dump"

# 2. Zabbix database (if running)
if docker ps --format '{{.Names}}' | grep -qx 'wifimarketing-zabbix-db-1'; then
  docker exec wifimarketing-zabbix-db-1 pg_dump -U zabbix -d zabbix -Fc \
    > "$TARGET_DIR/zabbix-db.dump"
fi

# 3. UniFi MongoDB (if running)
if docker ps --format '{{.Names}}' | grep -qx 'unifi-db'; then
  docker exec unifi-db sh -c 'mongodump --archive --gzip --quiet' \
    > "$TARGET_DIR/unifi-db.archive.gz" 2>/dev/null || true
fi

# 4. Deployment configs & scripts (excluding secrets unless encrypted)
tar -czf "$TARGET_DIR/configs.tar.gz" -C "$REPO_DIR" \
  docker-compose.yml compose.wifi-domain.yml compose.hotspot.yml compose.monitoring.yml \
  deploy/Caddyfile.wifi-domain deploy/hotspot-entry.mjs deploy/mikrotik-hotspot \
  monitoring/syslog-ng.conf monitoring/logrotate.conf monitoring/images.lock.env \
  prisma/schema.prisma

# 5. S3 media volume (versitygw / s3gwdata)
if docker volume inspect wifimarketing_s3gwdata >/dev/null 2>&1; then
  docker run --rm -v wifimarketing_s3gwdata:/data:ro \
    nxb-patched/node:22.24.0-alpine-20261212 \
    tar -czf - -C /data . > "$TARGET_DIR/s3gwdata.tar.gz"
fi

# 6. Optional GPG AES-256 encryption when passphrase file is configured
if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ] && [ -r "$BACKUP_PASSPHRASE_FILE" ]; then
  for f in "$TARGET_DIR"/*; do
    gpg --batch --yes --symmetric --cipher-algo AES256 --passphrase-file "$BACKUP_PASSPHRASE_FILE" -o "${f}.gpg" "$f"
    rm -f "$f"
  done
fi

# 7. Integrity checksums
(cd "$TARGET_DIR" && sha256sum * > SHA256SUMS)
chmod 600 "$TARGET_DIR"/*

# 8. Optional off-host / separate storage sync (NAS / Off-site server)
SYNCED_REMOTE="false"
if [ -n "${BACKUP_REMOTE_TARGET:-}" ]; then
  rsync -az --mkpath "$TARGET_DIR/" "${BACKUP_REMOTE_TARGET}/${TIER}/${STAMP}/"
  SYNCED_REMOTE="true"
fi

# 9. Tiered retention pruning
prune_tier() {
  local dir="$BACKUP_ROOT/$1" keep="$2"
  [ -d "$dir" ] || return 0
  ls -1dt "$dir"/* 2>/dev/null | tail -n +"$((keep + 1))" | xargs -r rm -rf --
}
prune_tier daily "$KEEP_DAILY"
prune_tier weekly "$KEEP_WEEKLY"
prune_tier monthly "$KEEP_MONTHLY"

# 10. Record machine-readable backup status for monitoring
STATUS_FILE="$BACKUP_ROOT/last-status.json"
cat > "$STATUS_FILE" <<EOF
{"ok":true,"tier":"$TIER","timestamp":"$(date -u +%Y-%m-%dT%H:%M:%SZ)","path":"$TARGET_DIR","encrypted":$( [ -n "${BACKUP_PASSPHRASE_FILE:-}" ] && echo true || echo false ),"remoteSynced":$SYNCED_REMOTE}
EOF
chmod 600 "$STATUS_FILE"
echo "[backup] Completed successfully: $TARGET_DIR"
