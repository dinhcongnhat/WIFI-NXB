#!/bin/bash
# Same start-up as linuxserver's init-unifi-network-application-config + svc-unifi-network-application
# (s6 removed): same /config layout, same MONGO_* / MEM_* / PUID / PGID variables, same java flags.
set -euo pipefail
# bash >= 5.2 expands "&" in ${var//pattern/replacement} to the match; values (passwords, "&authSource=") are literal
shopt -u patsub_replacement 2>/dev/null || true

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

mkdir -p /run/unifi/work/ROOT /config/data /config/logs

if [[ ! -e /config/data/system.properties ]]; then
    if [[ -z "${MONGO_HOST:-}" ]]; then
        echo "*** No MONGO_HOST set, cannot configure database settings. ***"
        exec sleep infinity
    fi
    echo "*** Waiting for MONGO_HOST ${MONGO_HOST} to be reachable. ***"
    for try in $(seq 1 8); do
        if timeout 1 bash -c ">/dev/tcp/${MONGO_HOST}/${MONGO_PORT}" 2>/dev/null; then break; fi
        if [[ ${try} -eq 8 ]]; then
            echo "*** Defined MONGO_HOST ${MONGO_HOST} is not reachable, cannot proceed. ***"
            exec sleep infinity
        fi
        sleep 5
    done
    tls=false
    [[ "${MONGO_TLS:-}" == [Tt][Rr][Uu][Ee] ]] && tls=true
    auth=""
    [[ -n "${MONGO_AUTHSOURCE:-}" ]] && auth="&authSource=${MONGO_AUTHSOURCE}"
    props="$(cat /defaults/system.properties)"
    props="${props//\~MONGO_USER\~/${MONGO_USER:-}}"
    props="${props//\~MONGO_PASS\~/${MONGO_PASS:-}}"
    props="${props//\~MONGO_HOST\~/${MONGO_HOST}}"
    props="${props//\~MONGO_PORT\~/${MONGO_PORT:-27017}}"
    props="${props//\~MONGO_DBNAME\~/${MONGO_DBNAME:-unifi}}"
    props="${props//\~MONGO_TLS\~/${tls}}"
    props="${props//\~MONGO_AUTHSOURCE\~/${auth}}"
    printf '%s\n' "${props}" > /config/data/system.properties
fi

if [[ ! -f /config/data/keystore ]]; then
    keytool -genkey -keyalg RSA -alias unifi -keystore /config/data/keystore \
        -storepass aircontrolenterprise -keypass aircontrolenterprise -validity 3650 \
        -keysize 4096 -dname "cn=unifi" -ext san=dns:unifi
fi

chown -R "${PUID}:${PGID}" /config /run/unifi

MEM_LIMIT="${MEM_LIMIT:-default}"
[[ "${MEM_LIMIT}" == "default" ]] && MEM_LIMIT=1024
heap=(-Xmx"${MEM_LIMIT}M")
if [[ -n "${MEM_STARTUP:-}" && "${MEM_STARTUP}" != "default" ]]; then
    heap=(-Xms"${MEM_STARTUP}M" "${heap[@]}")
fi

cd /config
export HOME=/config
exec su-exec "${PUID}:${PGID}" java \
    "${heap[@]}" \
    -Dlog4j2.formatMsgNoLookups=true \
    -Dfile.encoding=UTF-8 \
    -Djava.awt.headless=true \
    -Dapple.awt.UIElement=true \
    -XX:+UseParallelGC \
    -XX:+ExitOnOutOfMemoryError \
    -XX:+CrashOnOutOfMemoryError \
    --add-opens java.base/java.lang=ALL-UNNAMED \
    --add-opens java.base/java.time=ALL-UNNAMED \
    --add-opens java.base/sun.security.util=ALL-UNNAMED \
    --add-opens java.base/java.io=ALL-UNNAMED \
    --add-opens java.rmi/sun.rmi.transport=ALL-UNNAMED \
    -jar /usr/lib/unifi/lib/ace.jar start
