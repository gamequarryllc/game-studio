#!/bin/bash
# Photographs an Android test APK on the Android Emulator: a phone and a tablet, light and dark, every main screen
# with the sample home loaded. Runs on Ubuntu with KVM after tools/android_app_build.sh (the "ui-review" mode of the
# Android app build). Pictures are small JPEGs for a person to look at.
#
#   tools/android_ui_review.sh <apk> <package> <scheme> <out folder>
#
# Which screen opens comes from a link the app understands in a playtest build:
# <scheme>://review?sample=1&pro=1&to=item (apps/plainproof/src/app/review.tsx).
set -uo pipefail

apk="${1:?apk}"; package="${2:?package}"; scheme="${3:?scheme}"; out="${4:?out folder}"
mkdir -p "$out"
sdk="${ANDROID_HOME:-$ANDROID_SDK_ROOT}"
image="system-images;android-35;google_apis;x86_64"
screens=(rooms room item items item-form report settings places)
notes=()

say() { echo "$*"; notes+=("$*"); }

yes | "$sdk/cmdline-tools/latest/bin/sdkmanager" --install "$image" "emulator" "platform-tools" > /dev/null

shoot() {
  local name="$1" query="$2"
  adb shell am force-stop "$package"
  adb shell am start -W -a android.intent.action.VIEW -d "\"$scheme://review?$query\"" > /dev/null
  sleep 8
  adb exec-out screencap -p > "$out/.raw.png"
  if [ -s "$out/.raw.png" ]; then
    convert "$out/.raw.png" -resize 1000x1000 -quality 70 "$out/$name.jpg"
  else
    say "$name: no picture"
  fi
  rm -f "$out/.raw.png"
}

for device in pixel_8 pixel_tablet; do
  label="${device/pixel_8/phone}"; label="${label/pixel_tablet/tablet}"
  echo no | "$sdk/cmdline-tools/latest/bin/avdmanager" create avd -n "review-$label" -k "$image" -d "$device" --force > /dev/null
  "$sdk/emulator/emulator" -avd "review-$label" -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect > "$out/.emulator-$label.log" 2>&1 &
  adb wait-for-device
  for _ in $(seq 1 120); do
    [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
    sleep 5
  done
  if [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" != "1" ]; then
    say "$label: the emulator did not start"
    adb emu kill > /dev/null 2>&1; sleep 5; continue
  fi
  adb shell settings put global window_animation_scale 0
  adb shell settings put global transition_animation_scale 0
  adb install -r "$apk" > /dev/null || { say "$label: the APK did not install"; adb emu kill; sleep 5; continue; }
  say "$label: $(adb shell wm size | tr -d '\r' | tail -1), $(adb shell wm density | tr -d '\r' | tail -1)"
  for mode in light dark; do
    if [ "$mode" = dark ]; then adb shell cmd uimode night yes > /dev/null; else adb shell cmd uimode night no > /dev/null; fi
    for screen in "${screens[@]}"; do
      if [ "$screen" = rooms ]; then shoot "$label-$mode-$screen" "sample=1&pro=1"; else shoot "$label-$mode-$screen" "to=$screen"; fi
    done
  done
  adb emu kill > /dev/null 2>&1
  sleep 8
done
rm -f "$out"/.emulator-*.log

count="$(ls "$out"/*.jpg 2>/dev/null | wc -l)"
{ echo "# Android emulator review"; echo; for n in "${notes[@]}"; do echo "- $n"; done; echo; echo "$count pictures."; } > "$out/README.md"
echo "$count pictures"
[ "$count" -gt 0 ]
