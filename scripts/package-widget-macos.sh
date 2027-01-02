#!/bin/bash
# Run after npm run tauri -- build --bundles app on Apple Silicon.
set -euo pipefail
cd "$(dirname "$0")/.."
app=src-tauri/target/release/bundle/macos/OpenTokenMonitor.app
src=src-tauri/widget
ext="$app/Contents/PlugIns/OpenTokenWidget.appex"
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")
out="${1:-$PWD/src-tauri/target/release/bundle/OpenTokenMonitor-${version}-arm64.dmg}"
mkdir -p "$ext/Contents/MacOS" "$ext/Contents/Resources"
cp "$src/Info.plist" "$ext/Contents/"
for key in CFBundleVersion CFBundleShortVersionString; do
  /usr/libexec/PlistBuddy -c "Set :$key $version" "$ext/Contents/Info.plist"
done
cp public/providers/{antigravity-icon,claude-ai-icon,chatgpt-icon,grok-icon}.png "$ext/Contents/Resources/"
xcrun swiftc -parse-as-library -target arm64-apple-macos14.0 -application-extension -O -Xlinker -e -Xlinker _NSExtensionMain "$src/OpenTokenWidget.swift" -o "$ext/Contents/MacOS/OpenTokenWidget"
sign_identity="${WIDGET_SIGN_IDENTITY:-}"
if [[ -z "$sign_identity" ]]; then
    if security find-identity -v -p codesigning 2>/dev/null | grep -Fq '"OpenTokenMonitor Local Signer"'; then
        sign_identity="OpenTokenMonitor Local Signer"
    else
        sign_identity="-"
    fi
fi
codesign --force --sign "$sign_identity" --options runtime --entitlements "$src/Widget.entitlements" "$ext"
codesign --force --sign "$sign_identity" --options runtime --entitlements src-tauri/entitlements.plist "$app"
codesign --verify --deep --strict "$app"
stage=$(mktemp -d)
trap 'rm -rf "${stage:-}"' EXIT
ditto "$app" "$stage/OpenTokenMonitor.app"
ln -s /Applications "$stage/Applications"
hdiutil create -volname "OpenTokenMonitor $version" -srcfolder "$stage" -format UDZO -ov "$out"
hdiutil verify "$out"
