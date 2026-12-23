#!/usr/bin/env bash
# Rotate Coraza WAF audit log daily or when > 50 MiB, retaining 31 days (>= 1 month, TCVN 14423:2026 4.8.2.1a).
# Usage: rotate-waf-log.sh daily|size
set -euo pipefail
mode=${1:-size}
/usr/bin/docker exec wifi-marketing-domain-proxy sh -c '
  set -e
  f=/data/waf-audit.log keep=31 max=$((50*1024*1024))
  [ -s "$f" ] || exit 0
  size=$(wc -c < "$f")
  if [ "$1" = size ] && [ "$size" -lt "$max" ]; then exit 0; fi
  rm -f "$f.$keep.gz" "$f.$keep"
  i=$((keep-1))
  while [ "$i" -ge 1 ]; do
    if [ -f "$f.$i.gz" ]; then mv "$f.$i.gz" "$f.$((i+1)).gz"; fi
    if [ -f "$f.$i" ]; then mv "$f.$i" "$f.$((i+1))"; fi
    i=$((i-1))
  done
  cp "$f" "$f.1"
  : > "$f"
  gzip -f "$f.1" 2>/dev/null || true
' sh "$mode"

