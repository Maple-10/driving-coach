#!/bin/sh
# Rebuilds app/vendor/firebase.mjs from the pinned Firebase version.
set -e
cd "$(dirname "$0")"
npm install --no-save --no-audit --no-fund firebase@13.1.0 esbuild@0.25.0
npx esbuild firebase-entry.js --bundle --format=esm --minify --outfile=../app/vendor/firebase.mjs
