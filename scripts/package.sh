#!/bin/sh
# Builds dist/air-tough-<version>.zip from extension/, with only the files the browser loads.
# Usage: ./scripts/package.sh   (prints the path of the zip)
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
ext="$root/extension"
dist="$root/dist"

version=$(node -p "require(process.argv[1]).version" "$ext/manifest.json")

# Every file the manifest references must exist, or the package would not load.
missing=$(node -e '
  const fs = require("fs"), path = require("path");
  const dir = process.argv[1];
  const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const files = [
    ...(m.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
    ...(m.web_accessible_resources || []).flatMap((w) => w.resources || []),
    ...(m.action && m.action.default_popup ? [m.action.default_popup] : []),
  ];
  console.log(files.filter((f) => !fs.existsSync(path.join(dir, f))).join(" "));
' "$ext")
if [ -n "$missing" ]; then
  echo "package.sh: files referenced by manifest.json are missing: $missing" >&2
  exit 1
fi

out="$dist/air-tough-$version.zip"
mkdir -p "$dist"
rm -f "$out"
(cd "$ext" && zip -qr "$out" . -x 'tests/*' 'package.json' 'README.md' '.*' '*/.*')

echo "dist/air-tough-$version.zip"
