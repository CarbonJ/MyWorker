#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# build-and-package.sh
# Builds MyWorker and zips the dist/ folder ready to copy to another machine.
# The zip holds only the built app; see DEPLOY.md for installing it.
# Run from the project root: ./build-and-package.sh
# ─────────────────────────────────────────────────────────────────────────────

set -e

DIST_DIR="dist"

# ── Read version from package.json ────────────────────────────────────────────
VERSION=$(node -p "require('./package.json').version")
OUTPUT_ZIP="myworker-app-v${VERSION}.zip"
echo "▶ Packaging version $VERSION..."

echo "▶ Running tests (includes backup-coverage guard)..."
npm test

echo "▶ Building MyWorker..."
npm run build

echo "▶ Creating $OUTPUT_ZIP..."
rm -f "$OUTPUT_ZIP"
cd "$DIST_DIR"
zip -rX "../$OUTPUT_ZIP" .
cd ..

echo ""
echo "✅ Done!  →  $OUTPUT_ZIP"
echo ""
echo "Install: unzip, then from that folder run"
echo "  python3 -m http.server 3000 --bind 127.0.0.1"
echo "open http://localhost:3000 in Chrome or Edge once, then stop the server."
