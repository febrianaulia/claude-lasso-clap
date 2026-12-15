#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_NAME="ClaudeLassoFloating"
APP_BUNDLE="${ROOT_DIR}/${APP_NAME}.app"
CONTENTS="${APP_BUNDLE}/Contents"
MACOS_DIR="${CONTENTS}/MacOS"
WEB_RES="${CONTENTS}/Resources/web"

echo "🔨 Building ${APP_NAME}.app ..."

rm -rf "${APP_BUNDLE}"
mkdir -p "${MACOS_DIR}" "${WEB_RES}/js" "${WEB_RES}/assets"

# Copy standalone web assets into bundle Resources/web
cp "${ROOT_DIR}/index.html" "${WEB_RES}/"
cp "${ROOT_DIR}/styles.css" "${WEB_RES}/"
cp "${ROOT_DIR}/js/"*.js "${WEB_RES}/js/"
cp "${ROOT_DIR}/assets/"* "${WEB_RES}/assets/"

# Write Info.plist with macOS Microphone permission description
cat > "${CONTENTS}/Info.plist" << 'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>en</string>
    <key>CFBundleExecutable</key>
    <string>ClaudeLassoFloating</string>
    <key>CFBundleIdentifier</key>
    <string>id.claudelasso.floating</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>Claude Lasso Floating</string>
    <key>CFBundleDisplayName</key>
    <string>Claude Lasso Floating</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>1.0.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>LSMinimumSystemVersion</key>
    <string>13.0</string>
    <key>LSUIElement</key>
    <true/>
    <key>NSHighResolutionCapable</key>
    <true/>
    <key>NSMicrophoneUsageDescription</key>
    <string>Claude Lasso Floating uses your laptop microphone locally to detect hand claps and trigger the lasso whip animation.</string>
</dict>
</plist>
EOF

# Compile native Swift binary
swiftc -O \
  -framework Cocoa \
  -framework WebKit \
  -framework AVFoundation \
  "${ROOT_DIR}/macos/main.swift" \
  -o "${MACOS_DIR}/${APP_NAME}"

# Ad-hoc sign so macOS TCC properly remembers Microphone permission
codesign --force --deep --sign - "${APP_BUNDLE}" >/dev/null 2>&1 || true

echo "✅ Built: ${APP_BUNDLE}"
