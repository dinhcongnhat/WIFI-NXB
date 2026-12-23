#!/usr/bin/env bash
# Rotate the network syslog file without host root (no /etc/logrotate.d on this host).
# Same policy as monitoring/logrotate.conf: daily or >200M, keep 30, uncompressed, rename (keeps the
# inode the collector checkpoints), then ask syslog-ng to reopen its file.
# Usage: rotate-syslog.sh daily|size   (cron: daily at 00:05, size check every 30 min)
set -euo pipefail
mode=${1:-size}
/usr/bin/docker exec wifimarketing-syslog-ng-1 sh -c '
  set -e
  f=/var/log/network/devices.ndjson keep=30 max=$((200*1024*1024))
  [ -s "$f" ] || exit 0
  if [ "$1" = size ] && [ "$(stat -c %s "$f")" -lt "$max" ]; then exit 0; fi
  rm -f "$f.$keep"
  i=$((keep-1))
  while [ "$i" -ge 1 ]; do
    if [ -f "$f.$i" ]; then mv "$f.$i" "$f.$((i+1))"; fi
    i=$((i-1))
  done
  mv "$f" "$f.1"
  syslog-ng-ctl reopen >/dev/null
' sh "$mode"
