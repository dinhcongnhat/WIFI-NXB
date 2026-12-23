# syslog-ng on Alpine 3.25 (replacement for balabit/syslog-ng:4.8.0, whose Debian "sid" snapshot
# cannot be checked for OS CVEs and gets no security updates). Same paths, entrypoint and healthcheck.
FROM mirror.gcr.io/library/alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
RUN apk upgrade --no-cache && apk add --no-cache syslog-ng syslog-ng-json syslog-ng-scl tzdata \
 && mkdir -p /var/log/network && syslog-ng --version | head -3
HEALTHCHECK --interval=30s --timeout=10s CMD /usr/sbin/syslog-ng-ctl healthcheck --timeout 5
EXPOSE 514/udp 601/tcp 6514/tcp
ENTRYPOINT ["/usr/sbin/syslog-ng", "-F"]
