#!/bin/sh
# Copy the shared music engine into the extension so Chrome can load it.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
cp "$root/intensity-music.js" "$root/extension/intensity-music.js"
echo "synced intensity-music.js -> extension/"
