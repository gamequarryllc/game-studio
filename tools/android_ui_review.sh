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

# ImageMagick 7 is "magick"; older runners have "convert"; some have neither.
im="$(command -v magick || command -v convert || true)"
if [ -z "$im" ]; then sudo apt-get install -y -qq imagemagick > /dev/null && im="$(command -v magick || command -v convert)"; fi
echo "image tool: ${im:-none}"

say() { echo "$*"; notes+=("$*"); }

# The runner's command-line tools can be too old for current system images (avdmanager then fails
# quietly), so install the newest first and use them. A second copy lands in latest-2 when
# "latest" already exists.
yes | "$sdk/cmdline-tools/latest/bin/sdkmanager" --install "cmdline-tools;latest" > /dev/null
tools="$(ls -d "$sdk"/cmdline-tools/latest-* 2>/dev/null | sort -V | tail -1)"
tools="${tools:-$sdk/cmdline-tools/latest}"
echo "command-line tools: $tools"
yes | "$tools/bin/sdkmanager" --install "$image" "emulator" "platform-tools" > /dev/null

shoot() {
  local name="$1" query="$2"
  adb shell am force-stop "$package"
  timeout 40 adb shell am start -W -a android.intent.action.VIEW -d "\"$scheme://review?$query\"" > /dev/null
  sleep 8
  adb exec-out screencap -p > "$out/.raw.png"
  if [ -s "$out/.raw.png" ]; then
    "$im" "$out/.raw.png" -resize 1000x1000 -quality 70 "$out/$name.jpg"
  else
    say "$name: no picture"
  fi
  rm -f "$out/.raw.png"
}

# The runner's avdmanager may not know newer Pixel profiles, so screens are set by hand:
# label width height density (a Pixel 8-sized phone and a Pixel Tablet-sized tablet).
for spec in "phone 1080 2400 420" "tablet 2560 1600 320"; do
  read -r label w h dpi <<< "$spec"
  echo "$label: making the emulator"
  echo no | "$tools/bin/avdmanager" create avd -n "review-$label" -k "$image" --force \
    || { say "$label: could not make the emulator"; continue; }
  cfg="$HOME/.android/avd/review-$label.avd/config.ini"
  { echo "hw.lcd.width=$w"; echo "hw.lcd.height=$h"; echo "hw.lcd.density=$dpi"; echo "hw.keyboard=yes"; echo "disk.dataPartition.size=4G"; } >> "$cfg"
  "$sdk/emulator/emulator" -avd "review-$label" -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect > "$out/.emulator-$label.log" 2>&1 &
  timeout 300 adb wait-for-device || { say "$label: the emulator did not appear"; tail -20 "$out/.emulator-$label.log"; adb emu kill > /dev/null 2>&1; sleep 5; continue; }
  echo "$label: booting"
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
  echo "$label: booted, installing"
  timeout 300 adb install -r "$apk" > /dev/null || { say "$label: the APK did not install"; adb emu kill; sleep 5; continue; }
  say "$label: $(adb shell wm size | tr -d '\r' | tail -1), $(adb shell wm density | tr -d '\r' | tail -1)"
  for mode in light dark; do
    if [ "$mode" = dark ]; then adb shell cmd uimode night yes > /dev/null; else adb shell cmd uimode night no > /dev/null; fi
    for screen in "${screens[@]}"; do
      if [ "$screen" = rooms ]; then shoot "$label-$mode-$screen" "sample=1&pro=1"; else shoot "$label-$mode-$screen" "to=$screen"; fi
    done
  done
  # Why the app stopped, if it did: the crash lines from the log, kept next to the pictures.
  adb logcat -d -b crash > "$out/$label-crash.txt" 2>/dev/null || true
  [ -s "$out/$label-crash.txt" ] && { say "$label: the app crashed, see $label-crash.txt"; head -60 "$out/$label-crash.txt"; } || rm -f "$out/$label-crash.txt"
  adb emu kill > /dev/null 2>&1
  sleep 8
done
rm -f "$out"/.emulator-*.log

count="$(ls "$out"/*.jpg 2>/dev/null | wc -l)"
{ echo "# Android emulator review"; echo; for n in "${notes[@]}"; do echo "- $n"; done; echo; echo "$count pictures."; } > "$out/README.md"
echo "$count pictures"
[ "$count" -gt 0 ]
