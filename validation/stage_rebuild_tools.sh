#!/usr/bin/env bash
# Stage the same userspace build tools for a guest that has no system Python.
set -euo pipefail
archive=$(realpath -m "${1:?output archive}")
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
tools="$stage/build-tools"
mkdir -p "$tools/bin" "$tools/lib" "$tools/programs"
bun=$(command -v bun || true)
bun=${bun:-/opt/dopame-lab/bin/bun}
test "$("$bun" --version)" = 1.4.5
cp -L -- "$bun" "$tools/programs/bun"
cp -L -- /usr/bin/python3.12 "$tools/programs/python3"
cp -a -- /usr/lib/python3.12 "$tools/lib/"
for library in ld-linux-x86-64.so.2 libc.so.6 libm.so.6 libpthread.so.0 libdl.so.2 librt.so.1 libz.so.1 libexpat.so.1 libbz2.so.1.0 liblzma.so.5 libcrypto.so.3 libssl.so.3 libstdc++.so.6 libgcc_s.so.1; do
  cp -L -- "/lib/x86_64-linux-gnu/$library" "$tools/lib/"
done
for program in bun python3; do
  cat > "$tools/bin/$program" <<'EOF'
#!/bin/sh
set -eu
tools=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
export PYTHONHOME="$tools"
exec "$tools/lib/ld-linux-x86-64.so.2" --library-path "$tools/lib" "$tools/programs/$(basename "$0")" "$@"
EOF
  chmod 755 "$tools/bin/$program"
done
"$tools/bin/python3" -c 'import gzip, hashlib, tarfile, zlib; print(zlib.ZLIB_RUNTIME_VERSION)'
test "$("$tools/bin/bun" --version)" = 1.4.5
tar -cf "$archive" -C "$stage" build-tools
