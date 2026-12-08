#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
export PATH="${JAN_ACDEV_BIN_DIR:-$HOME/.acdev/bin}:$PATH:/opt/dopame-lab/bin"
export TZ=UTC LC_ALL=C.UTF-8
out=$(realpath -m "${1:-$root/dist}")
mkdir -p "$out"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$root/rust-core/target}"
cargo build --locked --release --manifest-path "$root/rust-core/Cargo.toml"
# The front-end builder consumes the pinned sources and local npm dependencies.
cd "$root"
sdk=$(acdev --version)
printf '%s\n' "$sdk"
if [[ ! $sdk =~ (^|[[:space:]])1\.2\.3(-ces\.[0-9]+(-[0-9A-Za-z.]+)?)?([[:space:]]|$) ]]; then echo "acdev 1.2.3 or a 1.2.3-ces build is required" >&2; exit 1; fi
if [[ ${JAN_USE_BUILT_WEB:-0} != 1 ]]; then
  python3 scripts/prepare_assets.py
  (
    cd frontend
    if [[ -n ${JAN_FRONTEND_DEPOT:-} ]]; then
      depot=$(realpath -e "$JAN_FRONTEND_DEPOT")
      cmp bun.lock "$depot/bun.lock"
      cmp package.json "$depot/package.json"
      test -d "$depot/node_modules"
      if [[ ! -e node_modules ]]; then ln -s "$depot/node_modules" node_modules; fi
      test "$(realpath node_modules)" = "$(realpath "$depot/node_modules")"
    else
      bun install --frozen-lockfile --ignore-scripts
    fi
    bun run build.mjs
    bun run notices.mjs
  )
fi
test -s frontend/dist/index.html
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
cp -a app "$stage/app"
cp backend/*.ts "$stage/app/"
cp backend/process-session.mjs "$stage/app/"
# The release client is already bundled. acdev constructs its native application manifest and backend.
echo '<!doctype html><title>Jan</title><main id="root"></main>' > "$stage/app/index.html"
(cd "$stage/app" && acdev check . && acdev build . --out "$stage/compiled")
bash scripts/stage-native-runtime.sh "$stage/runtime" "${JAN_NATIVE_PACKAGE_CACHE:-$stage/native-cache}"
python3 scripts/pack.py "$stage/compiled" "$out" "$stage/runtime"
