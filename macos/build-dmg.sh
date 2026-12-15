#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="$(node -p "require('${ROOT_DIR}/package.json').version")"
APP_BUNDLE="${ROOT_DIR}/ClaudeLassoFloating.app"
DIST_DIR="${ROOT_DIR}/dist"
DMG_NAME="Claude-Code-Lasso-${VERSION}-macOS.dmg"
DMG_PATH="${DIST_DIR}/${DMG_NAME}"

# Ensure .app bundle is freshly built
bash "${ROOT_DIR}/macos/build-app.sh"

mkdir -p "${DIST_DIR}"
rm -f "${DMG_PATH}"

STAGING="$(mktemp -d)"
trap 'rm -rf "${STAGING}"' EXIT

cp -R "${APP_BUNDLE}" "${STAGING}/Claude Lasso Floating.app"
ln -s /Applications "${STAGING}/Applications"

echo "📦 Packaging ${DMG_NAME} ..."
hdiutil create \
  -volname "Claude Code Lasso" \
  -srcfolder "${STAGING}" \
  -ov \
  -format UDZO \
  "${DMG_PATH}" >/dev/null

echo "✅ Created macOS DMG: ${DMG_PATH}"
ls -lh "${DMG_PATH}"
