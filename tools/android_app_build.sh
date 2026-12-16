#!/bin/bash
# Builds one app (an Expo project in apps/<slug>/) for Android: a test APK for arm64 phones (and the x86_64 emulator). Needs Node, a JDK 21 and
# the Android SDK (the "Android app build" workflow runs it on Ubuntu).
#
#   tools/android_app_build.sh <slug>
#
# Environment:
#   FLAVOR         playtest (default: the Developer section is in, with "Pretend Pro is bought") or release
#   VERSION        version name (default: app.json's)
#   BUILD_NUMBER   version code; must go up with every build so a new APK installs over the old one (default 1)
#   WORK           scratch folder (default: a new temp folder); the APK is left at $WORK/<slug>-<version>-<build>.apk
#
# The APK is signed with the debug key that `expo prebuild` writes from React Native's template. It is the same key
# on every build, so each test copy installs over the last one. It is not the key a Google Play upload is signed with:
# that one is the owner's, kept as repository secrets, and is added when the app goes to Google Play.
#
# The Android project is never kept in the repo: `expo prebuild` writes it from app.json each time.
set -euo pipefail

slug="${1:?usage: tools/android_app_build.sh <slug>}"
root="$(cd "$(dirname "$0")/.." && pwd)"
app="$root/apps/$slug"
case "$slug" in *[!a-z0-9-]*|"") echo "Bad app name: $slug" >&2; exit 2;; esac
[ -f "$app/app.json" ] && [ -f "$app/package.json" ] || { echo "No app at apps/$slug" >&2; exit 2; }

FLAVOR="${FLAVOR:-playtest}"
case "$FLAVOR" in release|playtest) ;; *) echo "FLAVOR must be release or playtest" >&2; exit 2;; esac
VERSION="${VERSION:-$(node -e 'console.log(require(process.argv[1]).expo.version)' "$app/app.json")}"
BUILD_NUMBER="${BUILD_NUMBER:-1}"
echo "$VERSION" | grep -Eq '^[0-9]+(\.[0-9]+){0,2}$' || { echo "VERSION must look like 1.0.0" >&2; exit 2; }
echo "$BUILD_NUMBER" | grep -Eq '^[0-9]+$' || { echo "BUILD_NUMBER must be a whole number" >&2; exit 2; }
WORK="${WORK:-$(mktemp -d)}"
mkdir -p "$WORK/logs"
logs="$WORK/logs"

say() { printf '\n== %s\n' "$*"; }
quiet() {
  local log="$1"; shift
  if "$@" > "$log" 2>&1; then return 0; fi
  echo "$1 failed. Errors:" >&2
  grep -nE 'error:|FAILURE|What went wrong|Could not|e: ' "$log" | head -60 >&2 || true
  echo "--- last lines of $(basename "$log") ---" >&2
  tail -60 "$log" >&2
  return 1
}

package="$(node -e 'console.log(require(process.argv[1]).expo.android.package)' "$app/app.json")"
[ "$package" = "com.gamequarry.$(echo "$slug" | tr -d '-')" ] || { echo "app.json has Android package $package, expected com.gamequarry.<slug without dashes>" >&2; exit 2; }

say "Tools"
java -version 2>&1 | head -1
echo "node $(node --version), ANDROID_HOME=${ANDROID_HOME:-unset}"

say "Install the app's packages"
(cd "$app" && quiet "$logs/npm.log" npm ci --no-audit --no-fund)

rm -f "$app/.env.local"
if [ "$FLAVOR" = "playtest" ]; then
  export EXPO_PUBLIC_PLAYTEST=1
  echo "EXPO_PUBLIC_PLAYTEST=1" > "$app/.env.local"
else
  unset EXPO_PUBLIC_PLAYTEST
fi

say "Write the Android project (expo prebuild)"
rm -rf "$app/android"
(cd "$app" && APP_VERSION="$VERSION" APP_BUILD_NUMBER="$BUILD_NUMBER" CI=1 quiet "$logs/prebuild.log" npx expo prebuild --platform android --no-install)

# arm64 for phones, plus x86_64 so the same APK runs on the Android Emulator (an x86_64 machine; an arm64-only
# APK stops at once there: React Native's native code isn't found). Half the build of all four architectures.
# gradle.properties may end without a newline, so add one before appending, or the new line joins the last one.
props="$app/android/gradle.properties"
[ -z "$(tail -c1 "$props")" ] || echo >> "$props"
printf 'reactNativeArchitectures=arm64-v8a,x86_64\n' >> "$props"

say "Build the APK (gradle assembleRelease)"
(cd "$app/android" && quiet "$logs/gradle.log" ./gradlew --no-daemon assembleRelease)

apk="$app/android/app/build/outputs/apk/release/app-release.apk"
[ -s "$apk" ] || { echo "No APK at $apk" >&2; exit 1; }
out="$WORK/$slug-$VERSION-$BUILD_NUMBER.apk"
cp "$apk" "$out"

# What is inside: the package, the version code and that it is signed.
tools_dir="$(ls -d "${ANDROID_HOME:-$ANDROID_SDK_ROOT}"/build-tools/* | sort -V | tail -1)"
"$tools_dir/aapt2" dump badging "$out" 2>/dev/null | head -1 || true
echo "build tools: $tools_dir"
if ! signed="$("$tools_dir/apksigner" verify --print-certs "$out" 2>&1)"; then
  echo "$signed" >&2
  echo "The APK is not signed" >&2; exit 1
fi
echo "$signed" | grep -iE 'certificate (DN|SHA-256)' | head -2 | sed 's/^/Signer #1 /' || true
echo "size: $(du -h "$out" | cut -f1)"
say "OK: $out"
