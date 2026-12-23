# Replacement for chaitin/safeline-postgres:15.18 (official postgres:15 on Debian 11, EOSL).
# Same PostgreSQL major (15), same PGDATA, same LANG/glibc family -> existing data dir is reused as-is.
FROM mirror.gcr.io/library/golang:1.27-alpine@sha256:116c17d8c68fa18fe4d06e6701246279c4640780f2b45d91282fa33b3bc8e3b1 AS gosu
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
# gosu rebuilt with the current Go toolchain and current golang.org/x/sys + moby/sys/user
RUN mkdir /b && cd /b && go mod init gosubuild \
 && go get github.com/tianon/gosu@v0.0.0-20261201073459-ac5dd1d74ca5 \
 && go get -u golang.org/x/sys github.com/moby/sys/user \
 && go build -trimpath -ldflags '-s -w' -o /out/gosu github.com/tianon/gosu \
 && /out/gosu --version

FROM mirror.gcr.io/library/postgres:15-bookworm@sha256:0cb925629e7eb35c77276f3165440d1670c35c2ddbe92b346c579299b75a520f
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade && rm -rf /var/lib/apt/lists/*
COPY --from=gosu /out/gosu /usr/local/bin/gosu
RUN gosu nobody true
