# UniFi Network Application 10.6.109 (linuxserver ls158 payload) on Wolfi instead of Ubuntu 26.04:
#  - Ubuntu keeps CVEs it has not fixed yet (curl, gnutls, openssl, glibc, gcc libs, gnupg...); Wolfi (glibc,
#    so UniFi's native JNI libs still load) ships them patched. s6/pebble are dropped: unifi-entrypoint.sh
#    does what linuxserver's init + service scripts did (same /config layout, env vars and java flags).
#  - vulnerable bundled Java libraries upgraded to the latest patch release of the SAME branch (jars.txt);
#    every jar is fetched from Maven Central and checked against its published SHA-1; ace.jar's Class-Path
#    is relinked to them.
#  - Spring 6.2.19 is the last OSS 6.2.x release. CVE-2026-47884 (XsltView), CVE-2026-47890 (SSE view
#    fragments) and CVE-2026-59281 (EscapedErrors) are fixed upstream only in 7.0.9, which needs Jakarta
#    EE 11; the upstream fix commits are backported onto the 6.2.19 sources and only the affected classes
#    are recompiled. A version-based scan still lists them: scan with --vex unifi.openvex.json.

FROM lscr.io/linuxserver/unifi-network-application:latest@sha256:a353d997851307c29c86e2b9758c66f53711e18b6c1e8da7a3c2d4f6a1a1ac7d AS orig

FROM mirror.gcr.io/library/alpine:3.25@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc AS jars
RUN apk add --no-cache curl python3
COPY jars.txt relink-classpath.py /work/
COPY --from=orig /usr/lib/unifi/lib/ace.jar /work/ace.orig.jar
RUN set -e; mkdir -p /out/local; cd /out/local; \
    grep -v '^#' /work/jars.txt | while read old g a v; do \
      [ -n "$old" ] || continue; \
      u="https://repo1.maven.org/maven2/$(echo $g | tr . /)/$a/$v/$a-$v.jar"; \
      ok=; \
      for try in 1 2 3 4 5; do \
        want=$(curl -fsSL --retry 3 "$u.sha1" | cut -c1-40); \
        [ ${#want} -eq 40 ] && curl -fsSL --retry 3 -o "$a-$v.jar" "$u" && echo "$want  $a-$v.jar" | sha1sum -c - && { ok=1; break; }; \
        sleep 3; \
      done; [ -n "$ok" ] || { echo "checksum failed: $a-$v.jar"; exit 1; }; \
    done; \
    python3 /work/relink-classpath.py /work/ace.orig.jar /out/ace.jar /work/jars.txt

FROM mirror.gcr.io/library/eclipse-temurin:17-jdk-alpine@sha256:c4ca466f9ff25bdb4d28ff87199655c027d37b00226469e61d53f5fa11aae873 AS spring
RUN apk add --no-cache curl patch
COPY --from=jars /out/local/ /cp/
COPY --from=orig /usr/lib/unifi/lib/local/ /cp-orig/
COPY spring-backport.sh spring-webmvc-6.2.19-CVE-2026-47884-47890.patch spring-web-6.2.19-CVE-2026-59281.patch /work/
RUN sh /work/spring-backport.sh spring-webmvc 6.2.19 spring-webmvc-6.2.19-CVE-2026-47884-47890.patch \
      'CVE-2026-47884 (spring-framework 692dbc9160), CVE-2026-47890 (spring-framework 1994e0ebd0)' \
      org/springframework/web/servlet/view/xslt/XsltView \
      org/springframework/web/servlet/mvc/method/annotation/ResponseBodyEmitterReturnValueHandler \
 && sh /work/spring-backport.sh spring-web 6.2.19 spring-web-6.2.19-CVE-2026-59281.patch \
      'CVE-2026-59281 (spring-framework ac0f8be0d8)' \
      org/springframework/web/bind/EscapedErrors

FROM cgr.dev/chainguard/wolfi-base@sha256:bfabb3bc945076de490603cd5bd0592c5cc1ae32b5f98450816754a08bd0ab3b
RUN apk add --no-cache bash openjdk-25-jre openjdk-25-default-jvm su-exec tini tzdata libstdc++ libsystemd \
 && addgroup -g 1000 abc && adduser -D -H -u 1000 -G abc -h /config -s /bin/false abc
COPY --from=orig /usr/lib/unifi /usr/lib/unifi
COPY --from=orig /defaults/system.properties /defaults/system.properties
COPY jars.txt /tmp/jars.txt
RUN cd /usr/lib/unifi/lib/local && grep -v '^#' /tmp/jars.txt | awk 'NF{print $1}' | xargs rm -- && rm /tmp/jars.txt \
 && rm -f /usr/lib/unifi/bin/mongod \
 && for d in data logs; do rm -rf /usr/lib/unifi/$d; ln -s /config/$d /usr/lib/unifi/$d; done \
 && rm -rf /usr/lib/unifi/run && ln -s /run/unifi /usr/lib/unifi/run
COPY --from=jars /out/local/ /usr/lib/unifi/lib/local/
COPY --from=spring /out/ /usr/lib/unifi/lib/local/
COPY --from=jars /out/ace.jar /usr/lib/unifi/lib/ace.jar
COPY --chmod=0755 unifi-entrypoint.sh /usr/local/bin/unifi-entrypoint.sh
ENV LANG=C.UTF-8
WORKDIR /usr/lib/unifi
VOLUME /config
EXPOSE 8080 8443 8843 8880 3478/udp 10001/udp 1900/udp 6789 5514/udp
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/unifi-entrypoint.sh"]
