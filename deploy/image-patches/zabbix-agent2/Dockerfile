# Patched zabbix-agent2 7.0.33 (alpine):
#  - apk upgrade
#  - zabbix_agent2 rebuilt from the official 7.0.33 source (sha256-verified) with Go 1.27.5
#    and patched golang.org/x/{net,text,crypto}
#  - loadable plugins mongodb/mssql/postgresql/ember-plus removed (no monitored host uses them;
#    only host prototypes reference the MongoDB template) -> removes their vulnerable Go deps
FROM mirror.gcr.io/library/golang:1.27-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS build
RUN apk add --no-cache build-base autoconf automake pcre2-dev openssl-dev zlib-dev linux-headers
ENV GOTOOLCHAIN=local
RUN wget -q https://cdn.zabbix.com/zabbix/sources/stable/7.0/zabbix-7.0.33.tar.gz \
 && echo "55b863e243f5ee73515b1616e6862b5a18b0b0420ab064715971bd425503d3d7  zabbix-7.0.33.tar.gz" | sha256sum -c - \
 && tar xzf zabbix-7.0.33.tar.gz
WORKDIR /go/zabbix-7.0.33
RUN cd src/go && go get golang.org/x/net@latest golang.org/x/text@latest golang.org/x/crypto@latest \
 && go mod tidy && if [ -d vendor ]; then go mod vendor; fi
RUN ./configure --silent --prefix=/usr --sysconfdir=/etc/zabbix --datadir=/usr/lib --libdir=/usr/lib/zabbix \
      --enable-agent2 --enable-ipv6 --with-libpcre2 --with-openssl \
 && make -j"$(nproc)" -s && src/go/bin/zabbix_agent2 -V | head -2

FROM mirror.gcr.io/zabbix/zabbix-agent2:alpine-7.0.33@sha256:fcb0b661d1285f520ac0a53219edbba47ecadbf862bd19155a35b680ccf6b8ba
USER root
RUN apk upgrade --no-cache \
 && rm -f /usr/sbin/zabbix-agent2-plugin/mongodb /usr/sbin/zabbix-agent2-plugin/mssql \
          /usr/sbin/zabbix-agent2-plugin/postgresql /usr/sbin/zabbix-agent2-plugin/ember-plus \
          /etc/zabbix/zabbix_agent2.d/plugins.d/mongodb.conf /etc/zabbix/zabbix_agent2.d/plugins.d/mssql.conf \
          /etc/zabbix/zabbix_agent2.d/plugins.d/postgresql.conf /etc/zabbix/zabbix_agent2.d/plugins.d/ember.conf \
 # the entrypoint would otherwise fail on the removed plugins' configuration files
 && test "$(grep -cE 'plugin_config_dir/(mongodb|postgresql|mssql|ember)\.conf' /usr/bin/docker-entrypoint.sh)" = 4 \
 && sed -i -E '/plugin_config_dir\/(mongodb|postgresql|mssql|ember)\.conf/d' /usr/bin/docker-entrypoint.sh \
 && ! grep -qE '(mongodb|postgresql|mssql|ember)\.conf' /usr/bin/docker-entrypoint.sh
COPY --from=build /go/zabbix-7.0.33/src/go/bin/zabbix_agent2 /usr/sbin/zabbix_agent2
USER 1997
RUN zabbix_agent2 -V | head -2 && zabbix_agent2 -T -c /etc/zabbix/zabbix_agent2.conf >/dev/null
