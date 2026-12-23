# MinIO RELEASE.2025-10-15T17-29-55Z (last community release; minio/minio on Docker Hub is no longer updated)
# built from source with Go 1.27.5 and patched dependencies, on Alpine 3.25.
FROM mirror.gcr.io/library/golang:1.27-alpine@sha256:116c17d8c68fa18fe4d06e6701246279c4640780f2b45d91282fa33b3bc8e3b1 AS build
RUN apk add --no-cache git
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
RUN git clone -q --depth 1 --branch RELEASE.2025-10-15T17-29-55Z https://github.com/minio/minio /src
WORKDIR /src
RUN go get golang.org/x/net@latest golang.org/x/crypto@latest golang.org/x/oauth2@latest golang.org/x/text@latest \
      github.com/rabbitmq/amqp091-go@latest github.com/apache/thrift@latest github.com/go-jose/go-jose/v4@latest \
      github.com/prometheus/prometheus@v0.311.3 google.golang.org/grpc@latest filippo.io/edwards25519@latest \
      github.com/Azure/go-ntlmssp@latest github.com/buger/jsonparser@latest github.com/eclipse/paho.mqtt.golang@latest \
      github.com/klauspost/compress@latest go.mongodb.org/mongo-driver@v1.17.7 github.com/go-openapi/swag@latest github.com/go-openapi/swag/yamlutils@latest \
      go.opentelemetry.io/otel/sdk@latest go.opentelemetry.io/otel/trace@latest go.opentelemetry.io/otel@latest \
 && go mod tidy -e \
 && go build -trimpath -ldflags "-s -w -X github.com/minio/minio/cmd.Version=2025-10-15T17:29:55Z -X github.com/minio/minio/cmd.ReleaseTag=RELEASE.2025-10-15T17-29-55Z -X github.com/minio/minio/cmd.CommitID=$(git rev-parse HEAD)" -o /out/minio . \
 && /out/minio --version

FROM mirror.gcr.io/library/alpine:3.25@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc
RUN apk upgrade --no-cache && apk add --no-cache ca-certificates curl
COPY --from=build /out/minio /usr/bin/minio
ENV MINIO_CONFIG_ENV_FILE=config.env
EXPOSE 9000
VOLUME ["/data"]
ENTRYPOINT ["/usr/bin/minio"]
