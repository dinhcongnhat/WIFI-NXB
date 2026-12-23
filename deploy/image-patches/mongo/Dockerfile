# MongoDB 7.0.50 for the UniFi DB on Wolfi instead of Ubuntu 22.04:
#  - Ubuntu 22.04 keeps MEDIUM/LOW CVEs it has not fixed (gnutls, tirpc, curl, openssl, glibc, systemd...);
#    Wolfi (glibc) ships them patched.
#  - mongod/mongos/mongosh are the official MongoDB 7.0.50 binaries, copied unchanged from the digest-pinned
#    official mongo:7.0 image, together with its docker-entrypoint.sh, so start-up, MONGO_INITDB_* handling,
#    /docker-entrypoint-initdb.d and the mongodb user (uid/gid 999, owner of the existing /data/db) are the same.
#  - gosu, jq, numactl and MongoDB Database Tools (mongodump...) come from Wolfi packages; js-yaml 4.3.3.
FROM mirror.gcr.io/library/mongo:7.0@sha256:3210401160ca092340cc794e2c26a428032b9b7b17cefc96a7e347d894bb1e02 AS orig

FROM mirror.gcr.io/library/alpine:3.25@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc AS jsyaml
# js-yaml tarball verified against the npm registry sha512 integrity
RUN apk add --no-cache curl openssl && mkdir -p /jsyaml \
 && curl -fsSL https://registry.npmjs.org/js-yaml/-/js-yaml-4.3.3.tgz -o /tmp/j.tgz \
 && test "$(openssl dgst -sha512 -binary /tmp/j.tgz | base64 -w0)" = "Ba8qCsNXxvfnGJyExbqwstn5IFwq8XC2HkzWmJasttDy0B+wDPhZ6CfwcSpSUcgjChic8VBPQG0yumFhofT0rQ==" \
 && tar xzf /tmp/j.tgz -C /jsyaml --strip-components=1

FROM cgr.dev/chainguard/wolfi-base@sha256:bfabb3bc945076de490603cd5bd0592c5cc1ae32b5f98450816754a08bd0ab3b
RUN apk add --no-cache bash coreutils findutils gosu jq numactl tzdata libcurl-openssl4 libcrypto3 libssl3 libgcc libstdc++ mongo-tools \
 && addgroup -g 999 mongodb && adduser -D -H -u 999 -G mongodb -h /data/db -s /bin/bash mongodb \
 && mkdir -p /data/db /data/configdb /docker-entrypoint-initdb.d && chown mongodb:mongodb /data/db /data/configdb
COPY --from=orig /usr/bin/mongod /usr/bin/mongos /usr/bin/mongosh /usr/bin/
COPY --from=orig /usr/lib/mongosh_crypt_v1.so /usr/lib/
COPY --from=orig /usr/local/bin/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
COPY --from=jsyaml /jsyaml/package.json /opt/js-yaml/package.json
COPY --from=jsyaml /jsyaml/dist /opt/js-yaml/dist
# the entrypoint only uses dpkg to name the CPU architecture (for the AVX warning); Wolfi has no dpkg
RUN grep -c 'dpkgArch="$(dpkg --print-architecture)"' /usr/local/bin/docker-entrypoint.sh | grep -qx 1 \
 && sed -i 's/dpkgArch="$(dpkg --print-architecture)"/dpkgArch="$(uname -m | sed "s\/x86_64\/amd64\/;s\/aarch64\/arm64\/")"/' /usr/local/bin/docker-entrypoint.sh \
 && ! grep -q '(dpkg ' /usr/local/bin/docker-entrypoint.sh \
 && ln -s /opt/js-yaml/dist/js-yaml.js /js-yaml.js \
 && for b in /usr/bin/mongod /usr/bin/mongos /usr/bin/mongosh; do /lib64/ld-linux-x86-64.so.2 --list $b > /tmp/l && ! grep 'not found' /tmp/l; done \
 && mongod --version > /tmp/v && head -1 /tmp/v && mongodump --version > /tmp/v && head -1 /tmp/v && rm /tmp/v && gosu nobody true \
 && mongosh --norc --nodb --quiet --eval "load('/js-yaml.js'); print(JSON.stringify(jsyaml.load('a: 1')))"
ENV MONGO_MAJOR=7.0 MONGO_VERSION=7.0.50 JSYAML_VERSION=4.3.3 HOME=/data/db
VOLUME /data/db /data/configdb
EXPOSE 27017
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["mongod"]
