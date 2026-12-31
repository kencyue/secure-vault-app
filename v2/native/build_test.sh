#!/usr/bin/env bash
set -euo pipefail
# Run from original repo root; destination MUST be new. Test APK is isolated by applicationId.
repo=$(pwd)
dest=${1:?provide a new test build directory}
origin=${2:-}
gateway_user=${3:-}
: "${ANDROID_HOME:?set ANDROID_HOME to installed Android SDK}"
export CI=1 ANDROID_SDK_ROOT="$ANDROID_HOME"
python3 v2/vendor.py
python3 v2/native/prepare_test.py "$repo" "$dest" --origin "$origin" --gateway-user "$gateway_user"
cd "$dest"
npm ci --legacy-peer-deps
npm uninstall @aparajita/capacitor-biometric-auth @capacitor/filesystem @capacitor/share --legacy-peer-deps --ignore-scripts
npx cap sync android
npm audit --omit=dev --audit-level=high
printf 'sdk.dir=%s\n' "$ANDROID_HOME" > android/local.properties
cd android
chmod +x gradlew
./gradlew --no-daemon assembleDebug
