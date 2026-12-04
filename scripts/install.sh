#!/bin/sh
set -eu
test "$(id -u)" != 0 || { echo "Install from a regular Dopame desktop account." >&2; exit 1; }
src=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
cd "$src"
sha256sum --quiet -c CONTENTS.sha256
store="${XDG_DATA_HOME:-$HOME/.local/share}/jan-offline-releases"
key=$(sha256sum CONTENTS.sha256 | cut -d' ' -f1)
mkdir -p "$store"
dest="$store/$key"
if [ ! -d "$dest" ]; then
    staging=$(mktemp -d "$store/.install.XXXXXXXX")
    trap 'rm -rf -- "$staging"' EXIT
    cp -a "$src/." "$staging/"
    (cd "$staging" && sha256sum --quiet -c CONTENTS.sha256)
    mv -T -n -- "$staging" "$dest"
fi
(cd "$dest" && sha256sum --quiet -c CONTENTS.sha256)
if diagnostic=$(acdev install "$dest" 2>&1); then
    printf '%s\n' "$diagnostic"
else
    case "$diagnostic" in
        *'not implemented in the native CLI'*)
            # The native 26.11 CLI can launch packages but lacks the SDK's install command.
            # Register an already built manifest in the documented user package directory.
            packages="${XDG_DATA_HOME:-$HOME/.local/share}/acde/packages"
            mkdir -p "$packages"
            installed="$packages/jan-offline"
            if [ -e "$installed" ] && [ ! -L "$installed" ]; then
                printf 'Existing installation directory: %s\n' "$installed" >&2
                exit 1
            fi
            tmp=$(mktemp -d "$packages/.jan-link.XXXXXXXX")
            trap 'rm -rf -- "$tmp"' EXIT
            ln -s "$dest" "$tmp/jan-offline"
            mv -T "$tmp/jan-offline" "$installed"
            printf 'Registered Jan package at %s\n' "$installed"
            ;;
        *) printf '%s\n' "$diagnostic" >&2; exit 1 ;;
    esac
fi
