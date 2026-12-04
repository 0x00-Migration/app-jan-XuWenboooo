#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 ]]; then
    printf 'Usage: %s OUTPUT_FILE\n' "$0" >&2
    exit 2
fi

engine_dir=$(cd -- "$(dirname -- "$0")" && pwd)
archive="$engine_dir/sources/llama-python-0.3.16.tar.gz"
output=$(realpath -m -- "$1")
commit=4227c9be4268ac844921b90f31595f81236bd317
export PATH=/usr/sbin:/usr/bin:/bin
export LC_ALL=C

[[ $(uname -m) == x86_64 ]] || { printf 'Build on Linux x86_64.\n' >&2; exit 2; }
[[ ! -e "$output" ]] || { printf 'Output exists: %s\n' "$output" >&2; exit 2; }

work=$(mktemp -d "${TMPDIR:-/tmp}/jan-engine.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
(
    cd -- "$engine_dir/sources"
    printf '%s  %s\n' 34ed0f9bd9431af045bb63d9324ae620ad0536653740e9bb163a2e1fcb973be6 "$(basename -- "$archive")" |
        sha256sum -c -
)
mkdir -- "$work/source"
tar --strip-components=1 -xzf "$archive" -C "$work/source"
source_dir="$work/source/vendor/llama.cpp"
[[ $(git -C "$source_dir" rev-parse HEAD) == "$commit" ]]
gcc --version
cmake --version
ninja --version

# The reference ELF carries this prefix in assertions generated from __FILE__.
reference_dir=/dev/shm/jan-engine-1839201
file_prefix="-ffile-prefix-map=$work=$reference_dir"
cmake -S "$source_dir" -B "$work/build" -G Ninja -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_C_FLAGS="$file_prefix" -DCMAKE_CXX_FLAGS="$file_prefix" \
    -DBUILD_SHARED_LIBS=OFF -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF \
    -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_TOOLS=ON -DLLAMA_BUILD_SERVER=ON \
    -DGGML_NATIVE=OFF -DGGML_AVX512=OFF -DGGML_CPU_REPACK=OFF -DGGML_OPENMP=OFF
cmake --build "$work/build" --target llama-server --parallel "${JAN_BUILD_JOBS:-8}"
install -D -m 755 -- "$work/build/bin/llama-server" "$output"
file -- "$output"
ldd -- "$output"
"$output" --version
sha256sum -- "$output"
