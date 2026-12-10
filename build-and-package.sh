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

echo "▶ Checking dependencies..."
# Installed packages must match package-lock.json exactly (offline check)
if ! npm ls --all >/dev/null 2>&1; then
  echo "❌ node_modules doesn't match package-lock.json. Run: npm ci"
  exit 1
fi
# Registry signatures and known vulnerabilities in shipped (non-dev) packages.
# These need the network: offline they warn instead of failing.
run_online_check() {
  local label="$1"; shift
  local out
  if out=$("$@" 2>&1); then
    echo "  ✓ $label"
  elif echo "$out" | grep -qiE "ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|network"; then
    echo "  ⚠ $label skipped (offline)"
  else
    echo "$out"
    echo "❌ $label failed"
    exit 1
  fi
}
run_online_check "Registry signatures" npm audit signatures
run_online_check "No high/critical advisories in shipped packages" npm audit --omit=dev --audit-level=high

echo "▶ Linting..."
npx eslint . --quiet

echo "▶ Running tests (includes backup-coverage and vendored-engine checksums)..."
npm test

echo "▶ Building MyWorker..."
npm run build

echo "▶ Browser tests of the built app (startup, folder save, reload, search, offline, display name)..."
E2E_BROWSER="${MYWORKER_E2E_BROWSER:-/Applications/Chromium.app/Contents/MacOS/Chromium}"
if [ -x "$E2E_BROWSER" ]; then
  MYWORKER_E2E_BROWSER="$E2E_BROWSER" npx playwright test
else
  echo "⚠️  Skipped: no Chromium at $E2E_BROWSER (set MYWORKER_E2E_BROWSER to a Chrome/Edge/Chromium binary)."
fi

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
