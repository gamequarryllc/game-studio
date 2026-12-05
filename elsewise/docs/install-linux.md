# Install on Linux

## 1. Background app

```sh
git clone https://github.com/gamequarryllc/game-studio.git
cd game-studio/elsewise
./install.sh                 # every browser found
./install.sh --browser chrome   # or just one: chrome, chromium, brave, edge, firefox
```

This copies Elsewise to `~/.local/share/elsewise`, registers the background app with your browsers and adds it to your login items (`~/.config/autostart/elsewise.desktop`). Python 3.9 or newer is the only requirement. For a tray icon, also install `pystray` and `Pillow` (`sudo apt install python3-pil python3-pystray`, or `pip install --user pystray pillow`).

Start it now without logging out:

```sh
PYTHONPATH=~/.local/share/elsewise/app python3 -m elsewise_app run &
```

## 2. Extension

**Chrome, Brave, Edge, Chromium:** open `chrome://extensions` (Brave: `brave://extensions`, Edge: `edge://extensions`), turn on **Developer mode**, click **Load unpacked** and choose `~/.local/share/elsewise/extension`.

**Firefox:** release Firefox only installs signed extensions. Until Elsewise is on Firefox Add-ons:
- for a quick try, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and pick `~/.local/share/elsewise/extension/manifest.json` (it is removed when Firefox restarts), or
- use Firefox Developer Edition or Nightly with `xpinstall.signatures.required` set to `false` in `about:config`.

If Firefox shows a banner in the dashboard asking for permission to visit websites, click **Allow**.

## 3. First run

A welcome window opens. Within a minute Elsewise reads your Google and Meta ad profiles in its own window (the day-0 snapshot), then creates the personas. Sign in to Google and Facebook in this browser first if you want those profiles measured.

## Check it is working

```sh
PYTHONPATH=~/.local/share/elsewise/app python3 -m elsewise_app status
```

`seconds_since_heartbeat` under 90 means the extension and the app are talking. The dashboard's Status page shows "Background app connected".

## Troubleshooting

- **"Background app not connected".** Run the status command. If there is no heartbeat, check the host is registered: `ls ~/.config/google-chrome/NativeMessagingHosts/` should list `elsewise.native_host.json`. Re-run `./install.sh` after moving the extension folder.
- **The browser keeps not opening when closed.** The app only opens it between 08:00 and 23:00, not on a low battery (20% or less, unplugged) or metered connections, and gives up for the day after 3 tries if the extension doesn't answer. Settings are in `~/.local/share/elsewise/config.json`; the log is `~/.local/share/elsewise/app.log`.
- **Flatpak browsers** (the Pop!_OS Shop and Flathub install these). The installer spots them and registers the app inside the browser's own folder (`~/.var/app/<browser id>/`). The link runs inside the browser's sandbox with the sandbox's own Python, and swaps files with the tray app in `~/.var/app/<browser id>/data/elsewise/state/`, so the browser needs no extra permissions. It also puts a copy of the extension in `~/.var/app/<browser id>/data/elsewise/extension`; load that one with Load unpacked (press Ctrl+L in the folder picker to paste the path). The browser can't see `~/.local/share`, and an extension loaded from there disappears when the browser restarts. Fully quit and reopen the browser after installing. Check with `flatpak list --app` if you're not sure which kind you have.
  - If you gave the browser `--talk-name=org.freedesktop.Flatpak` for an earlier version, take it back with `flatpak override --user --no-talk-name=org.freedesktop.Flatpak com.google.Chrome`. That permission lets the browser run any program on your computer.
  - If the installer says the sandbox has no Python, the link can't run inside it. The extension still works without it. You can install the browser's regular .deb package instead, or (not recommended) grant the permission above.
- **Snap browsers** can't start native hosts. The extension still works on its own; only the auto-open and the pause checks need the app.

## Uninstall

```sh
./uninstall.sh
```

Then remove the extension from your browser's extensions page.
