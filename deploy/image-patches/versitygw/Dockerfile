# Versity S3 Gateway v1.12.0 (Apache-2.0, actively maintained) — S3-compatible replacement for MinIO
# (MinIO community edition is abandoned: its own code carries unfixed CRITICAL/HIGH CVEs).
# Built from source with Go 1.27.5 and current dependencies, on Alpine 3.25.
# Serves the posix backend: bucket = directory, object = file under /data.
FROM mirror.gcr.io/library/golang:1.27-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS build
RUN apk add --no-cache git
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
RUN git clone -q --depth 1 --branch v1.12.0 https://github.com/versity/versitygw /src
WORKDIR /src
RUN go get -u ./... && go mod tidy -e \
 && go build -trimpath -ldflags "-s -w -X main.Version=v1.12.0 -X main.Build=$(git rev-parse --short HEAD)" -o /out/versitygw ./cmd/versitygw \
 && /out/versitygw --version

FROM mirror.gcr.io/library/alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
RUN apk upgrade --no-cache && apk add --no-cache ca-certificates curl \
 && addgroup -S -g 1000 s3 && adduser -S -D -H -u 1000 -G s3 s3 && mkdir -p /data && chown s3:s3 /data
COPY --from=build /out/versitygw /usr/bin/versitygw
USER s3
EXPOSE 9000
VOLUME ["/data"]
ENTRYPOINT ["/usr/bin/versitygw"]
CMD ["--port", ":9000", "posix", "/data"]
