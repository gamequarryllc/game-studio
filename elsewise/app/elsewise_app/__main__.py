# SPDX-License-Identifier: GPL-3.0-or-later
"""elsewise-app command line."""
import argparse
import json
import sys

from . import __version__


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    # Browsers start the host with extra arguments (origin, manifest path).
    if argv and argv[0] == "native-host":
        from . import native_host

        native_host.main()
        return 0
    if argv and (argv[0].startswith("chrome-extension://") or argv[0].endswith(".json")):
        from . import native_host

        native_host.main()
        return 0

    if argv and argv[0] == "sync-flatpak-extension":  # used by install.sh
        from . import install, safefs

        if len(argv) != 3:
            print("usage: sync-flatpak-extension SRC FLATPAK_ID", file=sys.stderr)
            return 2
        try:
            install.sync_flatpak_extension(argv[1], argv[2])
        except (safefs.UnsafePathError, ValueError) as e:
            print(f"Elsewise: refusing to copy the extension for {argv[2]}: {e}", file=sys.stderr)
            return 1
        return 0

    if argv and argv[0] == "writer":
        from . import writer

        return writer.cli(argv[1:])

    p = argparse.ArgumentParser(prog="elsewise-app", description="Elsewise background app")
    p.add_argument("--version", action="version", version=__version__)
    sub = p.add_subparsers(dest="cmd")
    sub.add_parser("run", help="run the tray app (this is what starts at login)")
    i = sub.add_parser("install", help="register with your browsers and start at login")
    i.add_argument("--browser", action="append", help="chrome, chromium, brave, edge or firefox (default: every one found)")
    i.add_argument("--chrome-id", action="append", help="extra Chrome extension id to allow (e.g. a Web Store build)")
    i.add_argument("--no-autostart", action="store_true")
    sub.add_parser("uninstall", help="remove browser registration and the login item")
    sub.add_parser("status", help="show what the extension last reported")
    pa = sub.add_parser("pause", help="pause the noise")
    pa.add_argument("minutes", type=int, nargs="?", default=60)
    sub.add_parser("resume", help="resume the noise")
    sub.add_parser("open-dashboard", help="open the dashboard in your browser")
    sub.add_parser("measure-now", help="read your ad-profile pages now (Google My Ad Center, Meta), in the noise window")
    sub.add_parser("reload", help="reload the extension after an update")
    args = p.parse_args(argv)

    if args.cmd == "run":
        from . import daemon

        daemon.run()
    elif args.cmd == "install":
        from . import install

        print(json.dumps(install.install(args.browser, args.chrome_id, not args.no_autostart), indent=2))
    elif args.cmd == "uninstall":
        from . import install

        install.uninstall()
        print("Removed.")
    elif args.cmd == "status":
        from . import ipc

        st = ipc.read_status()
        age = ipc.heartbeat_age()
        print(json.dumps({"extension": st, "seconds_since_heartbeat": None if age == float("inf") else round(age)}, indent=2))
    elif args.cmd in ("pause", "resume", "open-dashboard", "measure-now", "reload"):
        from . import ipc

        extra = {"minutes": args.minutes} if args.cmd == "pause" else {}
        ipc.send_command(args.cmd, **extra)
        print("Sent. The extension picks it up within a few seconds if your browser is open.")
    else:
        p.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
