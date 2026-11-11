#!/bin/sh
set -eu
cd "$(dirname "$0")"
version=2.22.0
archive="libretv-$version-standalone.tar.gz"
release="https://github.com/LibreSpark/LibreTV/releases/download/v$version"
if [ -e runtime ]; then
    echo "The runtime directory already exists." >&2
    exit 1
fi
umask 077
staging=$(mktemp -d .libretv-install.XXXXXXXX)
trap 'rm -rf "$staging"' EXIT
curl -fsSL "$release/$archive" -o "$staging/$archive"
curl -fsSL "$release/SHA256SUMS" -o "$staging/SHA256SUMS"
(
    cd "$staging"
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum -c SHA256SUMS
    else
        shasum -a 256 -c SHA256SUMS
    fi
)
mkdir "$staging/runtime"
tar -xzf "$staging/$archive" -C "$staging/runtime"
python3 patch.py "$staging/runtime"
mv "$staging/runtime" runtime
if [ ! -e .env ]; then cp .env.example .env; fi
