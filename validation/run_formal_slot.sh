#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
build=${1:?Linux build directory required}
sdk=${JAN_ACDEV_BIN_DIR:?acdev 1.2.3 bin required}
id=${2:?unused run ID required}
cd "$root"
sha=$(git -c "safe.directory=$root" rev-parse HEAD)
archive=jan-offline-0.8.8-dopame.2-linux-x86_64.tar.gz
mkdir -p dist
if [[ ! -s dist/$archive ]] || ! cmp -s "$build/dist/$archive.sha256" "dist/$archive.sha256"; then
  cp "$build/dist/$archive" "$build/dist/$archive.sha256" dist/
fi
export JAN_INSTALL_ARCHIVE="$build/dist/$archive"
export JAN_GUEST_BUILD_INPUTS="$build/guest-source"
mkdir -p "$JAN_GUEST_BUILD_INPUTS"
bundle="$JAN_GUEST_BUILD_INPUTS/source.tar"
git -c "safe.directory=$root" archive --prefix=source/ --format=tar "$sha" > "$bundle"
tar -rf "$bundle" --transform 's,^payload/,source/payload/,' -C "$build" payload/models/qwen2.5-0.5b-instruct-q4_k_m.gguf
sdk_root=$(realpath "$sdk/..")
tar -cf "$JAN_GUEST_BUILD_INPUTS/acdev-sdk.tar" --transform 's,^\./,sdk/,' -C "$sdk_root" ./bin ./lib ./libexec LICENSE
bash validation/stage_rebuild_tools.sh "$JAN_GUEST_BUILD_INPUTS/build-tools.tar"
depot=${JAN_FORMAL_FRONTEND_DEPOT:-/frontend}
cmp frontend/bun.lock "$depot/bun.lock"
cmp frontend/package.json "$depot/package.json"
tar -czf "$JAN_GUEST_BUILD_INPUTS/frontend-depot.tar.gz" --transform 's,^\./,frontend-depot/,' \
  -C "$depot" ./bun.lock ./package.json ./node_modules
python3 validation/formal.py "$id" --commit "$sha"
python3 review/formal_readback.py "evidence/$id" > "evidence/$id/independent-readback.json"
