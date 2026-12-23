# Patched zabbix-web-nginx-pgsql 7.0.33 (alpine):
#  - apk upgrade (php85 8.5.14, nginx 1.30.9, busybox 1.38.0-r13)
#  - symfony/yaml -> latest 5.4.x (fixes CVE-2026-109413/45133/45304/45305/123792)
FROM mirror.gcr.io/zabbix/zabbix-web-nginx-pgsql:alpine-7.0.33@sha256:fd4428c4012d87113f6412859e39a3425473b7f0d6a09c85d5a21c84c19462c5 AS orig

FROM mirror.gcr.io/library/composer:2@sha256:e9b7acaf51666397cca0df2e570b7e1bf01a3bb8154737244025b6e215baaa0e AS vendor
WORKDIR /app
COPY --from=orig /usr/share/zabbix/composer.json /usr/share/zabbix/composer.lock ./
COPY --from=orig /usr/share/doc/zabbix/sbom/zabbix-frontend.cdx.json /sbom/
RUN composer require --no-interaction --update-no-dev --no-scripts --ignore-platform-reqs --update-with-dependencies 'symfony/yaml:~5.4.56' \
 && v=$(composer show symfony/yaml --format=json | php -r '$j=json_decode(stream_get_contents(STDIN),true);echo $j["versions"][0];') \
 && echo "symfony/yaml -> $v" \
 && sed -i -E "s#symfony/yaml@v[0-9.]+#symfony/yaml@$v#g" /sbom/zabbix-frontend.cdx.json \
 && php -r '$f="/sbom/zabbix-frontend.cdx.json";$j=json_decode(file_get_contents($f),true);foreach($j["components"] as &$c){if(($c["group"]??"")==="symfony"&&$c["name"]==="yaml"){$c["version"]=$argv[1];}}file_put_contents($f,json_encode($j,JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES));' "$v"

FROM orig
USER root
RUN apk upgrade --no-cache && rm -rf /usr/share/zabbix/vendor
COPY --from=vendor /app/vendor /usr/share/zabbix/vendor
COPY --from=vendor /app/composer.json /app/composer.lock /usr/share/zabbix/
COPY --from=vendor /sbom/zabbix-frontend.cdx.json /usr/share/doc/zabbix/sbom/zabbix-frontend.cdx.json
USER 1997
