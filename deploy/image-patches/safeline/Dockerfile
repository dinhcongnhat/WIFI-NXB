# Generic OS-layer patch for SafeLine 9.4.7 images (closed-source Go binaries are left untouched).
# build-arg BASE = chaitin/safeline-<x>-g:9.4.7
# The vendor images point apk/apt at Chaitin's internal mirrors (unresolvable outside Chaitin),
# so the upgrade uses the official distro repositories for this build step only; the image's own
# repository files are left unchanged.
ARG BASE=chaitin/safeline-mgt-g:9.4.7
FROM ${BASE}
RUN set -e; \
    if command -v apk >/dev/null; then \
      v=$(cut -d. -f1,2 /etc/alpine-release); \
      apk upgrade --no-cache --repositories-file /dev/null \
        -X https://dl-cdn.alpinelinux.org/alpine/v$v/main -X https://dl-cdn.alpinelinux.org/alpine/v$v/community; \
    else \
      . /etc/os-release; c=$VERSION_CODENAME; \
      if [ "$ID" = ubuntu ]; then \
        printf 'deb http://archive.ubuntu.com/ubuntu %s main restricted universe\ndeb http://archive.ubuntu.com/ubuntu %s-updates main restricted universe\ndeb http://security.ubuntu.com/ubuntu %s-security main restricted universe\n' $c $c $c > /tmp/patch.list; \
      else \
        printf 'deb http://deb.debian.org/debian %s main\ndeb http://deb.debian.org/debian %s-updates main\ndeb http://deb.debian.org/debian-security %s-security main\n' $c $c $c > /tmp/patch.list; \
      fi; \
      O="-o Dir::Etc::SourceList=/tmp/patch.list -o Dir::Etc::SourceParts=/dev/null"; \
      apt-get $O -o APT::Update::Error-Mode=any update; \
      DEBIAN_FRONTEND=noninteractive apt-get $O -y -o Dpkg::Options::=--force-confold upgrade; \
      apt-get clean; rm -rf /var/lib/apt/lists/* /tmp/patch.list; \
    fi
