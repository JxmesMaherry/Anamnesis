#!/bin/bash
set -euo pipefail
smoke=true
if [ "${1:-}" = --inspect-only ]; then
  smoke=false
  shift
fi
[ "$#" -eq 2 ] || { echo 'Usage: verify-bundle.sh [--inspect-only] /path/Anamnesis.app /path/file.dmg' >&2; exit 1; }
app="$1"
dmg="$2"
[ -d "$app" ] && [ -s "$dmg" ]
version="$(node -p "require(process.argv[1]).version" "$(cd "$(dirname "$0")/.." && pwd)/package.json")"
plist="$app/Contents/Info.plist"
[ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleName' "$plist")" = "Anamnesis" ]
[ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$plist")" = "$version" ]
[ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$plist")" = "com.jxmesmaherry.hermesllm" ]
[ -s "$app/Contents/Resources/infra/compose.yaml" ]
[ -s "$app/Contents/Resources/THIRD-PARTY-LICENSES.txt" ]
[ -s "$app/Contents/Resources/LICENSE" ]
[ -s "$app/Contents/Resources/RESTIC-LICENSE.txt" ]
[ -x "$app/Contents/MacOS/restic" ]
executable="$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$plist")"
[ "$executable" = anamnesis ]
[ -x "$app/Contents/MacOS/$executable" ]
codesign --verify --deep --strict "$app"
for binary in "$app/Contents/MacOS/$executable" "$app/Contents/MacOS/restic"; do
  /usr/bin/lipo -verify_arch arm64 "$binary"
done
if [ "$smoke" = true ]; then
  "$app/Contents/MacOS/restic" version
  [ "$("$app/Contents/MacOS/$executable" --vault-protocol)" = HERMES_VAULT_CLI_V1 ]
fi
file "$app/Contents/MacOS/$executable"
strings_file="$(mktemp)"
trap 'rm -f "$strings_file"' EXIT
strings "$app/Contents/MacOS/$executable" > "$strings_file"
grep -q 'index\.html' "$strings_file" || { echo 'Embedded frontend index missing' >&2; exit 1; }
hdiutil verify "$dmg"
echo 'Verified app executable, embedded frontend index, bundled Compose resource, signature integrity and DMG.'
