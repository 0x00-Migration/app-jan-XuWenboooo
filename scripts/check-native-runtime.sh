#!/usr/bin/env bash
set -euo pipefail
payload=$(realpath -- "${1:?Jan payload directory}")
lib="$payload/lib"
run=(env -u LD_LIBRARY_PATH -u LD_PRELOAD "$lib/ld-linux-x86-64.so.2" --inhibit-cache --library-path "$lib")
for executable in jan-core llama-server; do
    resolution=$("${run[@]}" --list "$payload/bin/$executable")
    printf '%s\n%s\n' "$executable" "$resolution"
    awk -v prefix="$lib/" '$2 == "=>" && index($3, prefix) != 1 { bad = 1 } END { exit bad }' <<< "$resolution"
done
"${run[@]}" "$payload/bin/jan-core" model-info "$payload/models/qwen2.5-0.5b-instruct-q4_k_m.gguf"
"${run[@]}" "$payload/bin/llama-server" --version
