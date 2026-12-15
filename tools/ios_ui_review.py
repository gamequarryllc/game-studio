#!/usr/bin/env python3
"""Photographs an app on the iOS Simulator: iPad 11-inch, iPad 13-inch and iPhone Duo, light and dark, portrait and
landscape (and the Duo folded and open), so the screens can be checked without the devices. Runs on a Mac runner after
`tools/ios_app_build.sh <slug> simulator` (the "ui-review" mode of the iOS app build).

    tools/ios_ui_review.py --app path/to/Name.app --slug plainproof --out review/

Which screen to open comes from the app itself: a build with the developer tools in reads review.json in its folder
on launch (apps/plainproof/src/app/_layout.tsx, useReviewNote) and goes there with the sample home loaded. Rotating
and folding need a tool on the PATH named devicehubctl that speaks to Xcode's Device Hub; none is installed by the
workflow (no third-party tool runs in CI), so by default the pictures are portrait and the Duo stays in the pose it
starts in. The web build's e2e/wide-shots.cjs covers the other sizes with the same layout code. Pictures are small JPEGs (1000 px on the long side), for a
person to look at, not for the store.

Exits 0 when at least one device was photographed; writes review/README.md saying what was and wasn't.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time

SCREENS = {
    # name: (note for the app, which devices' passes take it)
    'rooms': {'sample': True, 'pro': True},
    'room': {'to': 'room'},
    'item': {'to': 'item'},
    'items': {'to': 'items'},
    'item-form': {'to': 'item-form'},
    'report': {'to': 'report'},
    'settings': {'to': 'settings'},
    'places': {'to': 'places'},
    'whats-new': {'to': 'whats-new'},
}
# Landscape and the other Duo pose: fewer screens, the ones whose layout changes most.
SHORT = ['rooms', 'item', 'report', 'settings', 'items']

DEVICES = [
    # label, device type name pattern, what to photograph
    ('ipad-13', r'^iPad Pro 13-inch', {'rotate': True}),
    ('ipad-11', r'^iPad Air 11-inch|^iPad Pro 11-inch|^iPad \(A16\)', {'rotate': True}),
    ('duo', r'^iPhone Duo', {'fold': True}),
]

log_lines = []


START = time.time()


def say(msg):
    msg = f'[{int(time.time() - START):>4}s] {msg}' if not msg.startswith('#') else msg
    print(msg, flush=True)
    log_lines.append(msg)


def run(*args, check=True, capture=True, timeout=180):
    r = subprocess.run(list(args), capture_output=capture, text=True, timeout=timeout)
    if check and r.returncode != 0:
        raise RuntimeError(f"{' '.join(args)} failed ({r.returncode}): {(r.stderr or r.stdout or '').strip()[:800]}")
    return r.stdout if capture else ''


def simctl(*args, **kw):
    return run('xcrun', 'simctl', *args, **kw)


def pick_device_type(pattern):
    types = json.loads(simctl('list', 'devicetypes', '-j'))['devicetypes']
    found = [t for t in types if re.search(pattern, t['name'])]
    return found[-1] if found else None


def pick_runtime(device_type):
    runtimes = json.loads(simctl('list', 'runtimes', '-j'))['runtimes']
    ok = [r for r in runtimes if r.get('isAvailable') and r.get('platform', 'iOS') == 'iOS'
          and any(s.get('identifier') == device_type['identifier'] for s in r.get('supportedDeviceTypes', []))]
    ok.sort(key=lambda r: [int(x) for x in re.findall(r'\d+', r.get('version', '0'))])
    return ok[-1] if ok else None


def hub(*args, check=False):
    tool = shutil.which('devicehubctl')
    if not tool:
        return None
    r = subprocess.run([tool, *args], capture_output=True, text=True, timeout=120)
    if r.returncode != 0:
        say(f'  devicehubctl {" ".join(args)}: {(r.stderr or r.stdout).strip()[:300]}')
        if check:
            raise RuntimeError('devicehubctl failed')
        return False
    return True


def shrink(src, dest):
    run('sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '70', '-Z', '1000', src, '--out', dest)
    os.remove(src)


class Device:
    def __init__(self, label, udid, bundle, out):
        self.label, self.udid, self.bundle, self.out = label, udid, bundle, out
        self.display = None  # the Duo's live display for its pose
        self.deadline = time.time() + 12 * 60  # one slow simulator shouldn't eat the others' time

    def note(self, note):
        data = simctl('get_app_container', self.udid, self.bundle, 'data').strip()
        folder = os.path.join(data, 'Documents', 'plainproof')
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, 'review.json'), 'w') as f:
            json.dump(note, f)

    def shoot(self, screen, suffix, wait=7):
        note = dict(SCREENS[screen])
        note.setdefault('sample', screen == 'rooms')
        simctl('terminate', self.udid, self.bundle, check=False)
        self.note(note)
        simctl('launch', self.udid, self.bundle)
        time.sleep(wait)
        raw = os.path.join(self.out, f'.{self.label}-{suffix}-{screen}.png')
        args = ['io', self.udid, 'screenshot']
        if self.display:
            args.append(f'--display={self.display}')
        simctl(*args, raw)
        shrink(raw, os.path.join(self.out, f'{self.label}-{suffix}-{screen}.jpg'))

    def pass_(self, suffix, screens):
        for screen in screens:
            if time.time() > self.deadline:
                say(f'  {self.label} {suffix}: out of time, skipped the rest')
                return
            say(f'  {self.label} {suffix} {screen}')
            try:
                self.shoot(screen, suffix)
            except Exception as e:  # one screen failing shouldn't lose the rest
                say(f'  {self.label} {suffix} {screen}: {e}')


def review_device(label, pattern, opts, app, bundle, out):
    dtype = pick_device_type(pattern)
    if not dtype:
        say(f'{label}: no simulator type matching {pattern!r} on this Xcode')
        return False
    runtime = pick_runtime(dtype)
    if not runtime:
        say(f'{label}: {dtype["name"]} has no installed iOS runtime')
        return False
    say(f'{label}: {dtype["name"]}, {runtime["name"]}')
    udid = simctl('create', f'review-{label}', dtype['identifier'], runtime['identifier']).strip()
    try:
        say(f'{label}: booting')
        simctl('boot', udid)
        simctl('bootstatus', udid, '-b', timeout=480)
        say(f'{label}: booted')
        simctl('status_bar', udid, 'override', '--time', '9:41', '--batteryState', 'charged', '--batteryLevel', '100',
               '--wifiBars', '3', check=False)
        simctl('install', udid, app)
        d = Device(label, udid, bundle, out)
        if opts.get('fold'):
            # Start open (the inner display), then closed.
            if hub(udid, 'pose', 'open'):
                time.sleep(4)
                d.display = 3
        for appearance in ('light', 'dark'):
            simctl('ui', udid, 'appearance', appearance)
            first = 'open' if opts.get('fold') and d.display == 3 else 'portrait'
            d.pass_(f'{appearance}-{first}', list(SCREENS))
            if opts.get('rotate') and hub(udid, 'rotate'):
                time.sleep(3)
                d.pass_(f'{appearance}-landscape', SHORT)
                hub(udid, 'rotate', '3')
                time.sleep(3)
            if opts.get('fold') and d.display == 3:
                if hub(udid, 'rotate'):
                    time.sleep(3)
                    d.pass_(f'{appearance}-open-rotated', SHORT)
                    hub(udid, 'rotate', '3')
                if hub(udid, 'pose', 'closed'):
                    time.sleep(4)
                    d.display = 1
                    d.pass_(f'{appearance}-closed', SHORT)
                    hub(udid, 'pose', 'open')
                    time.sleep(4)
                    d.display = 3
        return True
    finally:
        simctl('shutdown', udid, check=False)
        simctl('delete', udid, check=False)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--app', required=True)
    ap.add_argument('--bundle', required=True)
    ap.add_argument('--out', required=True)
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    say(f'devicehubctl: {"yes" if shutil.which("devicehubctl") else "not installed (portrait only, no folding)"}')
    if shutil.which('devicehubctl'):
        subprocess.run(['open', '-a', 'DeviceHub'], capture_output=True)
        time.sleep(5)
    done = 0
    for label, pattern, opts in DEVICES:
        try:
            done += 1 if review_device(label, pattern, opts, args.app, args.bundle, args.out) else 0
        except Exception as e:
            say(f'{label}: {e}')
    pics = sorted(p for p in os.listdir(args.out) if p.endswith('.jpg'))
    with open(os.path.join(args.out, 'README.md'), 'w') as f:
        f.write('# Simulator review\n\n' + '\n'.join(f'- {l}' for l in log_lines) + f'\n\n{len(pics)} pictures.\n')
    say(f'{len(pics)} pictures from {done} devices')
    sys.exit(0 if done > 0 and pics else 1)


if __name__ == '__main__':
    main()
