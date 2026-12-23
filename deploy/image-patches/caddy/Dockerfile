# Patched caddy 2.11.9 (alpine) + Coraza WAF (OWASP CRS v4) — replaces SafeLine WAF.
#  - caddy rebuilt (xcaddy-equivalent stub module) with Go 1.27.5 and patched golang.org/x/*,
#    klauspost/compress, go-jose/v4, OpenTelemetry
#  - go-jose/v3 (pulled in by caddytls -> caddypki -> smallstep) has no upstream fix for
#    CVE-2026-116587; the official v4.1.6 fix (commit a0111f8: RSA modulus/prime bounds, reject
#    private key material in jwk/epk headers) is backported in go-jose-v3.0.5-CVE-2026-116587.patch
#    (go-jose v3 test suite + the v4.1.6 RSA bound tests pass)
#  - modules: coraza-caddy v2 (WAF) + coraza-coreruleset v4 (embedded OWASP CRS)
#  - apk upgrade
FROM mirror.gcr.io/library/golang:1.27-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS build
RUN apk add --no-cache git patch
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
COPY go-jose-v3.0.5-CVE-2026-116587.patch /tmp/
RUN git clone -q --depth 1 --branch v3.0.5 https://github.com/go-jose/go-jose /third_party/go-jose-v3 \
 && cd /third_party/go-jose-v3 && patch -p1 < /tmp/go-jose-v3.0.5-CVE-2026-116587.patch && rm -rf .git
WORKDIR /b
RUN printf 'package main\n\nimport (\n\tcaddycmd "github.com/caddyserver/caddy/v2/cmd"\n\t_ "github.com/caddyserver/caddy/v2/modules/standard"\n\t_ "github.com/corazawaf/coraza-caddy/v2"\n)\n\nfunc main() { caddycmd.Main() }\n' > main.go \
 && go mod init caddy \
 && go get github.com/caddyserver/caddy/v2@v2.11.9 github.com/corazawaf/coraza-caddy/v2@v2.7.0 \
           github.com/corazawaf/coraza-coreruleset/v4@v4.25.0 github.com/corazawaf/coraza-coreruleset/crs/v4@v4.31.0 \
 && go get golang.org/x/net@latest golang.org/x/crypto@latest golang.org/x/text@latest \
       github.com/klauspost/compress@latest github.com/go-jose/go-jose/v4@latest \
       go.opentelemetry.io/otel@latest go.opentelemetry.io/otel/sdk@latest go.opentelemetry.io/otel/sdk/log@latest \
       go.opentelemetry.io/otel/trace@latest \
 && go mod edit -replace github.com/go-jose/go-jose/v3=/third_party/go-jose-v3 \
 && go mod tidy \
 && go build -trimpath -ldflags '-s -w' -o /out/caddy . \
 && /out/caddy version && /out/caddy list-modules | grep -E 'coraza|^tls$' \
 && go version -m /out/caddy | grep -E 'go-jose|coraza'

FROM mirror.gcr.io/library/caddy:2.11-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
RUN apk upgrade --no-cache
COPY --from=build /out/caddy /usr/bin/caddy
RUN setcap cap_net_bind_service=+ep /usr/bin/caddy && caddy version
