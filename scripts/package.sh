#!/bin/sh
# Builds the extension and zips its build output (apps/extension/dist) into dist/air-tough-<version>.zip.
# Usage: bun run package   (or ./scripts/package.sh; prints the path of the zip)
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
ext="$root/apps/extension"
build="$ext/dist"
dist="$root/dist"

# Always rebuild, so the zip never holds a stale build. build.ts fails if a file the manifest references is missing.
(cd "$ext" && bun build.ts) >&2

version=$(bun -e 'console.log((await Bun.file(process.argv[1]).json()).version)' "$build/manifest.json")

out="$dist/air-tough-$version.zip"
mkdir -p "$dist"
rm -f "$out"
(cd "$build" && zip -qr "$out" . -x '.*' '*/.*')

echo "dist/air-tough-$version.zip"
