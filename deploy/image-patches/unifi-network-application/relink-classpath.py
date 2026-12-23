"""Rewrite ace.jar's Class-Path so it references the upgraded jars (ace.jar is not signed)."""
import sys, zipfile

src, dst, listfile = sys.argv[1:4]
mapping = {}
for line in open(listfile):
    if line.strip() and not line.startswith('#'):
        old, _group, artifact, version = line.split()
        mapping[old] = f'{artifact}-{version}.jar'

zin = zipfile.ZipFile(src)
raw = zin.read('META-INF/MANIFEST.MF').decode('utf-8')
logical = []
for ln in raw.replace('\r\n', '\n').split('\n'):
    if ln.startswith(' ') and logical:
        logical[-1] += ln[1:]
    elif ln:
        logical.append(ln)
out, seen = [], set()
for ln in logical:
    if ln.startswith('Class-Path:'):
        entries = []
        for e in ln[len('Class-Path:'):].split():
            base = e.rsplit('/', 1)[-1]
            if base in mapping:
                seen.add(base)
                e = e[: len(e) - len(base)] + mapping[base]
            entries.append(e)
        ln = 'Class-Path: ' + ' '.join(entries)
    out.append(ln)
missing = set(mapping) - seen
if missing:
    sys.exit(f'not on ace.jar Class-Path: {sorted(missing)}')

def wrap(line):  # manifest lines are at most 72 bytes; continuations start with one space
    b = line.encode('utf-8'); parts = [b[:72]]; b = b[72:]
    while b:
        parts.append(b' ' + b[:71]); b = b[71:]
    return b'\r\n'.join(parts)

manifest = b'\r\n'.join(wrap(l) for l in out) + b'\r\n\r\n'
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zout:
    for info in zin.infolist():
        data = manifest if info.filename == 'META-INF/MANIFEST.MF' else zin.read(info.filename)
        zout.writestr(info, data)
print(f'Class-Path relinked: {len(seen)} jars')
