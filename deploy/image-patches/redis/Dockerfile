# Patched redis:7.4-alpine (7.4.12) — apk upgrade + gosu rebuilt with Go 1.27.5
FROM mirror.gcr.io/library/golang:1.27-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS gosu
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
# gosu rebuilt with the current Go toolchain and current golang.org/x/sys + moby/sys/user
RUN mkdir /b && cd /b && go mod init gosubuild \
 && go get github.com/tianon/gosu@v0.0.0-20261201073459-ac5dd1d74ca5 \
 && go get -u golang.org/x/sys github.com/moby/sys/user \
 && go build -trimpath -ldflags '-s -w' -o /out/gosu github.com/tianon/gosu \
 && /out/gosu --version

FROM mirror.gcr.io/library/redis:7.4-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe
RUN apk upgrade --no-cache
COPY --from=gosu /out/gosu /usr/local/bin/gosu
RUN gosu nobody true && redis-server --version
