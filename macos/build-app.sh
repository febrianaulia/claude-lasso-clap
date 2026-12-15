#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_NAME="ClaudeLassoFloating"
APP_BUNDLE="${ROOT_DIR}/${APP_NAME}.app"
CONTENTS="${APP_BUNDLE}/Contents"
MACOS_DIR="${CONTENTS}/MacOS"
RES_DIR="${CONTENTS}/Resources"
WEB_RES="${RES_DIR}/web"

echo "🔨 Building ${APP_NAME}.app ..."

rm -rf "${APP_BUNDLE}"
mkdir -p "${MACOS_DIR}" "${WEB_RES}/js" "${WEB_RES}/assets"

# Copy standalone web assets & native macOS app icon into bundle
cp "${ROOT_DIR}/index.html" "${WEB_RES}/"
cp "${ROOT_DIR}/styles.css" "${WEB_RES}/"
cp "${ROOT_DIR}/js/"*.js "${WEB_RES}/js/"
cp "${ROOT_DIR}/assets/"* "${WEB_RES}/assets/"
if [ -f "${ROOT_DIR}/assets/AppIcon.icns" ]; then
  cp "${ROOT_DIR}/assets/AppIcon.icns" "${RES_DIR}/AppIcon.icns"
fi

# Write Info.plist with macOS Microphone permission description & icon
cat > "${CONTENTS}/Info.plist" << 'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>en</string>
    <key>CFBundleExecutable</key>
    <string>ClaudeLassoFloating</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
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
    <string>1.0.1</string>
    <key>CFBundleVersion</key>
    <string>2</string>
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

# Build Universal Binary (Apple Silicon arm64 + Intel x86_64) with fallback to native host arch
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

if swiftc -O -target arm64-apple-macosx13.0 -framework Cocoa -framework WebKit -framework AVFoundation "${ROOT_DIR}/macos/main.swift" -o "${TMP_DIR}/bin_arm64" 2>/dev/null \
   && swiftc -O -target x86_64-apple-macosx13.0 -framework Cocoa -framework WebKit -framework AVFoundation "${ROOT_DIR}/macos/main.swift" -o "${TMP_DIR}/bin_x86_64" 2>/dev/null; then
  lipo -create -output "${MACOS_DIR}/${APP_NAME}" "${TMP_DIR}/bin_arm64" "${TMP_DIR}/bin_x86_64"
  echo "✨ Built Universal Binary (arm64 + x86_64)"
else
  swiftc -O -framework Cocoa -framework WebKit -framework AVFoundation "${ROOT_DIR}/macos/main.swift" -o "${MACOS_DIR}/${APP_NAME}"
  echo "✨ Built native host architecture binary"
fi

# Ad-hoc sign so macOS TCC properly remembers Microphone permission
codesign --force --deep --sign - "${APP_BUNDLE}" >/dev/null 2>&1 || true

echo "✅ Built: ${APP_BUNDLE}"
