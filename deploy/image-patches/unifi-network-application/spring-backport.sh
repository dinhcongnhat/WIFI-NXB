#!/bin/sh
# spring-backport.sh <artifact> <version> <patch> <manifest note> <class>...
# Applies <patch> to the official <artifact>-<version> sources (SHA-1 checked), recompiles only <class>es
# against the UniFi classpath and replaces exactly the same class files in /cp/<artifact>-<version>.jar.
set -eu
a=$1 v=$2 patch=$3 note=$4; shift 4
w=/work/$a; mkdir -p $w/s $w/c /out; cd $w
u=https://repo1.maven.org/maven2/org/springframework/$a/$v/$a-$v-sources.jar
ok=
for try in 1 2 3 4 5; do
  want=$(curl -fsSL --retry 3 --retry-all-errors "$u.sha1" | cut -c1-40) || want=
  [ ${#want} -eq 40 ] && curl -fsSL --retry 3 --retry-all-errors -o src.jar "$u" && echo "$want  src.jar" | sha1sum -c - && { ok=1; break; }
  sleep 5
done
[ -n "$ok" ] || { echo "download/checksum failed: $u"; exit 1; }
(cd s && jar xf ../src.jar && patch -p1 < /work/$patch)
srcs=""; re=""
for c in "$@"; do srcs="$srcs s/$c.java"; re="$re|$c(\\\$.*)?\\.class\$"; done
javac --release 17 -proc:none -parameters -g -encoding UTF-8 -nowarn -cp '/cp/*:/cp-orig/*' -d c $srcs
(cd c && find . -name '*.class' | sed 's#^\./##' | sort) > compiled.txt
jar tf /cp/$a-$v.jar | grep -E "^(${re#|})" | sort | diff - compiled.txt
printf 'X-NXB-Backport: %s\n' "$note" > mf.txt
cp /cp/$a-$v.jar /out/; jar ufm /out/$a-$v.jar mf.txt -C c .
