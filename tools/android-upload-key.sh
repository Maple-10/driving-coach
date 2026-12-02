#!/usr/bin/env bash
# Makes Dryv's Google Play upload key and saves it as two GitHub secrets.
# Run ONCE in Google Cloud Shell (gh is signed in there as the repo owner):
#   cd ~/driving-coach && git pull && bash tools/android-upload-key.sh
#
# The key and its password stay in ~/dryv-keys in Cloud Shell (a backup) and in
# the repo's Actions secrets. Nothing is printed except the key's fingerprints.
# It refuses to run if a key already exists, so it can't replace one by accident.
set -euo pipefail

REPO="Maple-10/driving-coach"
DIR="$HOME/dryv-keys"
KS="$DIR/dryv-upload.p12"
ALIAS="dryv-upload"   # the same alias is in native/android/app/build.gradle

if [ -e "$KS" ]; then
  echo "An upload key already exists at $KS. Not making a new one." >&2
  exit 1
fi
command -v keytool >/dev/null || { echo "keytool (Java) is missing." >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "gh is not signed in. Run: gh auth login" >&2; exit 1; }

mkdir -p "$DIR" && chmod 700 "$DIR"
PASS="$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 32)"

keytool -genkeypair -storetype PKCS12 -keystore "$KS" -alias "$ALIAS" \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -storepass "$PASS" -keypass "$PASS" -dname "CN=Dryv, O=Dryv, C=CA" >/dev/null 2>&1
chmod 600 "$KS"
( umask 077; printf '%s' "$PASS" > "$DIR/password.txt" )

base64 -w0 "$KS" | gh secret set ANDROID_UPLOAD_KEYSTORE -R "$REPO"
printf '%s' "$PASS" | gh secret set ANDROID_UPLOAD_KEY_PASSWORD -R "$REPO"

echo
echo "Done. Upload key saved to $KS and to GitHub secrets on $REPO."
keytool -list -v -keystore "$KS" -alias "$ALIAS" -storepass "$PASS" | grep -E '^\s*(SHA1|SHA256):'
gh secret list -R "$REPO" | grep ANDROID_UPLOAD
