#!/bin/bash
# Dedicated GitHub-hosted runner only. Local signing uses the publisher's Keychain.
set -euo pipefail
set +x
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == macOS && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || {
  echo 'For local signing, use npm run dmg:signed.' >&2
  exit 1
}
for key in APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD APPLE_TEAM_ID APPLE_API_KEY_BASE64 APPLE_API_KEY_ID APPLE_API_ISSUER; do
  if [ -z "${!key:-}" ]; then
    echo "Missing $key in the macos-signing environment. See docs/APPLE-SIGNING.md." >&2
    exit 1
  fi
done

private="$(mktemp -d "$RUNNER_TEMP/Anamnesis-signing.XXXXXX")"
chain="$private/build.keychain-db"
cleanup() {
  /usr/bin/security delete-keychain "$chain" >/dev/null 2>&1 || true
  rm -rf "$private"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

printf '%s' "$APPLE_CERTIFICATE" | /usr/bin/base64 -D > "$private/signing.p12"
printf '%s' "$APPLE_API_KEY_BASE64" | /usr/bin/base64 -D > "$private/notary.p8"
unset APPLE_CERTIFICATE APPLE_API_KEY_BASE64
password="$(/usr/bin/openssl rand -hex 32)"
/usr/bin/security create-keychain -p "$password" "$chain"
/usr/bin/security set-keychain-settings -lut 7200 "$chain"
/usr/bin/security unlock-keychain -p "$password" "$chain"
/usr/bin/security import "$private/signing.p12" -k "$chain" -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
unset APPLE_CERTIFICATE_PASSWORD
/usr/bin/security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$chain" >/dev/null
unset password
export ANAMNESIS_SIGNING_KEYCHAIN="$chain"
export ANAMNESIS_NOTARY_KEY="$private/notary.p8"
node scripts/macos-release.mjs check
node scripts/macos-release.mjs sign
