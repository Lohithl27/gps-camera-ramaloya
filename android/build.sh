#!/bin/bash
# Builds the signed APK from ../app and this folder. Needs Java 17 and Google's Android tools.
set -euo pipefail
cd "$(dirname "$0")"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}"
SDK="${ANDROID_HOME:-$HOME/Library/Android/sdk}"; BT="$SDK/build-tools/35.0.0"; JAR="$SDK/platforms/android-35/android.jar"
VERSION_CODE="${VERSION_CODE:-3}"; VERSION_NAME="${VERSION_NAME:-1.2-trial}"
OUT="${OUT:-../GPS-Camera-RAMALOYA-$VERSION_NAME.apk}"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/assets" "$T/classes" "$T/dex" signing
rsync -a --exclude sw.js --exclude manifest.webmanifest ../app/ "$T/assets/"

# The signing key proves updates come from you. Back up the signing folder: a lost key cannot be replaced.
if [ ! -f signing/release.jks ]; then
  (umask 077; openssl rand -hex 24 > signing/password.txt
   "$JAVA_HOME/bin/keytool" -genkeypair -keystore signing/release.jks -alias gpscamera -keyalg RSA -keysize 3072 -validity 10950 \
     -storepass:file signing/password.txt -dname "CN=RAMALOYA GPS Camera")
fi
"$BT/aapt2" compile --dir res -o "$T/res.zip"
"$BT/aapt2" link ${DEBUG:+--debug-mode} -o "$T/base.apk" -I "$JAR" --manifest AndroidManifest.xml -A "$T/assets" \
  --min-sdk-version 26 --target-sdk-version 34 --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" "$T/res.zip"
"$JAVA_HOME/bin/javac" -nowarn -encoding UTF-8 -source 11 -target 11 -classpath "$JAR" -d "$T/classes" $(find src -name '*.java') 2>&1 | grep -vE '^(Note|warning)|^1 warning' || true
[ -n "$(find "$T/classes" -name MainActivity.class)" ]
PATH="$JAVA_HOME/bin:$PATH" "$BT/d8" --release --min-api 26 --lib "$JAR" --output "$T/dex" $(find "$T/classes" -name '*.class')
(cd "$T/dex" && zip -q ../base.apk classes.dex)
"$BT/zipalign" -f 4 "$T/base.apk" "$T/aligned.apk"
PATH="$JAVA_HOME/bin:$PATH" "$BT/apksigner" sign --ks signing/release.jks --ks-pass file:signing/password.txt --out "$OUT" "$T/aligned.apk"
rm -f "$OUT.idsig"
PATH="$JAVA_HOME/bin:$PATH" "$BT/apksigner" verify "$OUT"
echo "Built $OUT"
