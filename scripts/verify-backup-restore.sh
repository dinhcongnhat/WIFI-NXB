#!/usr/bin/env bash
# Automated backup integrity & restore drill verification (TCVN 14423:2026 4.11.2.1a & 4.11.2.3).
set -euo pipefail

BACKUP_ROOT="${BACKUP_ROOT:-/home/nxb/wifimarketing-backups/automated}"
LATEST_DIR="$(find "$BACKUP_ROOT" -mindepth 2 -maxdepth 2 -type d 2>/dev/null | sort | tail -n 1)"
if [ -z "$LATEST_DIR" ]; then
  echo "[verify-backup] No automated backup directory found under $BACKUP_ROOT" >&2
  exit 1
fi

echo "[verify-backup] Verifying snapshot: $LATEST_DIR"
(cd "$LATEST_DIR" && sha256sum -c SHA256SUMS)

DUMP_FILE="$LATEST_DIR/wifimarketing-db.dump"
TEMP_DUMP=""
if [ -f "${DUMP_FILE}.gpg" ]; then
  if [ -z "${BACKUP_PASSPHRASE_FILE:-}" ] || [ ! -r "$BACKUP_PASSPHRASE_FILE" ]; then
    echo "[verify-backup] Encrypted dump found; set BACKUP_PASSPHRASE_FILE to verify restore." >&2
    exit 1
  fi
  TEMP_DUMP="$(mktemp)"
  trap 'rm -f -- "$TEMP_DUMP"' EXIT
  gpg --batch --yes --decrypt --passphrase-file "$BACKUP_PASSPHRASE_FILE" -o "$TEMP_DUMP" "${DUMP_FILE}.gpg"
  DUMP_FILE="$TEMP_DUMP"
fi

# Verify archive table-of-contents and run isolated restore drill into temporary database
TABLE_COUNT="$(docker exec -i wifi-marketing-db pg_restore --list < "$DUMP_FILE" | grep -c 'TABLE DATA' || true)"
if [ "$TABLE_COUNT" -lt 1 ]; then
  echo "[verify-backup] Invalid pg_dump archive (no TABLE DATA entries)" >&2
  exit 1
fi

DRILL_DB="wifimarketing_restore_drill_$(date +%s)"
docker exec wifi-marketing-db psql -U "${POSTGRES_USER:-postgres}" -d postgres -c "CREATE DATABASE \"$DRILL_DB\";" >/dev/null
trap 'docker exec wifi-marketing-db psql -U "${POSTGRES_USER:-postgres}" -d postgres -c "DROP DATABASE IF EXISTS \"$DRILL_DB\";" >/dev/null 2>&1 || true; [ -n "$TEMP_DUMP" ] && rm -f -- "$TEMP_DUMP"' EXIT
docker exec -i wifi-marketing-db pg_restore -U "${POSTGRES_USER:-postgres}" -d "$DRILL_DB" --no-owner --no-privileges < "$DUMP_FILE" >/dev/null
ADMIN_ROWS="$(docker exec wifi-marketing-db psql -U "${POSTGRES_USER:-postgres}" -d "$DRILL_DB" -tAc "SELECT count(*) FROM admins;")"
echo "[verify-backup] Restore drill PASSED: $TABLE_COUNT tables restored, admins=$ADMIN_ROWS"

