# SPDX-License-Identifier: GPL-3.0-or-later
import io
import json
import os
import struct
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("ELSEWISE_HOME", str(tmp_path / "data"))
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "home" / ".config"))
    (tmp_path / "home").mkdir()
    return tmp_path


def test_native_message_round_trip():
    from elsewise_app.native_host import encode_message, read_message

    raw = encode_message({"type": "hello", "version": "0.1.0", "text": "héllo"})
    assert struct.unpack("<I", raw[:4])[0] == len(raw) - 4
    assert read_message(io.BytesIO(raw)) == {"type": "hello", "version": "0.1.0", "text": "héllo"}
    assert read_message(io.BytesIO(b"")) is None


def test_host_writes_status_and_forwards_commands(monkeypatch):
    from elsewise_app import ipc, native_host

    monkeypatch.setattr(native_host.conditions, "snapshot", lambda: {"onBattery": False, "metered": False, "cpuHigh": False, "fullscreen": False, "inCall": False})
    msgs = native_host.encode_message({"type": "hello", "version": "0.1.0"}) + native_host.encode_message({"type": "status", "running": True, "activity": "Marisol: Moving to Denver"})
    out = io.BytesIO()
    host = native_host.Host(io.BytesIO(msgs), out)
    host.reader()
    st = ipc.read_status()
    assert st["running"] is True and st["extensionVersion"] == "0.1.0"
    assert ipc.heartbeat_age() < 5
    sent = native_host.read_message(io.BytesIO(out.getvalue()))
    assert sent["type"] == "conditions"

    cid = ipc.send_command("pause", minutes=30)
    cmds = ipc.take_commands()
    assert cmds[0]["cmd"] == "pause" and cmds[0]["minutes"] == 30 and cmds[0]["id"] == cid
    assert ipc.take_commands() == []


def test_stale_commands_are_dropped():
    from elsewise_app import ipc, paths

    ipc.write_json_atomic(paths.commands_dir() / "0-old.json", {"type": "command", "cmd": "resume", "at": time.time() - 3600})
    assert ipc.take_commands() == []


def _supply(root, name, **files):
    d = root / name
    d.mkdir(parents=True)
    for k, v in files.items():
        (d / k).write_text(v)


def test_mac_low_battery():
    from elsewise_app.conditions import _mac_low_battery

    assert _mac_low_battery("Now drawing from 'Battery Power'\n -InternalBattery-0 18%; discharging") is True
    assert _mac_low_battery("Now drawing from 'Battery Power'\n -InternalBattery-0 80%; discharging") is False
    assert _mac_low_battery("Now drawing from 'AC Power'\n -InternalBattery-0 10%; charging") is False


def test_battery_detection(tmp_path):
    from elsewise_app.conditions import _linux_on_battery

    r = tmp_path / "ps1"
    _supply(r, "BAT0", type="Battery", status="Discharging", capacity="15")
    assert _linux_on_battery(r) is True
    r = tmp_path / "ps1b"
    _supply(r, "BAT0", type="Battery", status="Discharging", capacity="64")
    assert _linux_on_battery(r) is False  # unplugged but not low: keep going
    r = tmp_path / "ps1c"
    _supply(r, "BAT0", type="Battery", status="Discharging", capacity="20")
    assert _linux_on_battery(r) is True
    r = tmp_path / "ps2"
    _supply(r, "AC", type="Mains", online="1")
    _supply(r, "BAT0", type="Battery", status="Charging")
    assert _linux_on_battery(r) is False
    r = tmp_path / "ps3"
    _supply(r, "hid-mouse", type="Battery", status="Discharging", scope="Device")
    assert _linux_on_battery(r) is False  # a mouse battery is not the laptop's
    r = tmp_path / "ps4"
    r.mkdir()
    assert _linux_on_battery(r) is False  # desktop


def test_metered_parsing():
    from elsewise_app.conditions import parse_nmcli_metered

    out = "GENERAL.STATE:100 (connected)\nGENERAL.METERED:yes (guessed)\nGENERAL.STATE:20 (unavailable)\nGENERAL.METERED:no\n"
    assert parse_nmcli_metered(out) is True
    assert parse_nmcli_metered("GENERAL.STATE:100 (connected)\nGENERAL.METERED:no\n") is False
    assert parse_nmcli_metered("GENERAL.STATE:30 (disconnected)\nGENERAL.METERED:yes\n") is False
    assert parse_nmcli_metered("") is False


def test_mic_in_use(tmp_path, monkeypatch):
    from elsewise_app import conditions

    status = tmp_path / "proc" / "asound" / "card0" / "pcm0c" / "sub0" / "status"
    status.parent.mkdir(parents=True)
    status.write_text("state: RUNNING\n")
    monkeypatch.setattr(conditions, "PROC", tmp_path / "proc")
    monkeypatch.setattr(conditions, "platform", lambda: "linux")
    assert conditions.mic_in_use() is True
    status.write_text("closed\n")
    assert conditions.mic_in_use() is False


def test_host_manifests():
    from elsewise_app import FIREFOX_EXTENSION_ID, NATIVE_HOST_NAME
    from elsewise_app.install import host_manifest

    c = host_manifest("chromium", "/x/host", ["abc"])
    assert c["name"] == NATIVE_HOST_NAME and c["type"] == "stdio" and c["path"] == "/x/host"
    assert "chrome-extension://abc/" in c["allowed_origins"] and all(o.endswith("/") for o in c["allowed_origins"])
    f = host_manifest("firefox", "/x/host")
    assert f["allowed_extensions"] == [FIREFOX_EXTENSION_ID] and "allowed_origins" not in f


def test_install_writes_manifests_launcher_and_autostart(monkeypatch):
    if sys.platform.startswith("win") or sys.platform == "darwin":
        pytest.skip("Linux paths")
    import importlib

    from elsewise_app import browsers, install

    importlib.reload(browsers)
    importlib.reload(install)
    report = install.install(["chrome", "firefox"])
    for files in report["browsers"].values():
        for f in files:
            m = json.loads(Path(f).read_text())
            assert m["path"] == report["launcher"]
    launcher = Path(report["launcher"])
    assert os.access(launcher, os.X_OK) and "native-host" in launcher.read_text()
    desktop = Path(report["autostart"]).read_text()
    assert "Exec=env PYTHONPATH=" in desktop and "-m elsewise_app run" in desktop
    install.uninstall()
    for files in report["browsers"].values():
        for f in files:
            assert not Path(f).exists()
    assert not Path(report["autostart"]).exists()


def test_native_host_launcher_runs():
    """The launcher the browser runs actually speaks the protocol."""
    if sys.platform.startswith("win"):
        pytest.skip("shell launcher")
    import subprocess

    from elsewise_app import install
    from elsewise_app.native_host import encode_message, read_message

    launcher = install.write_host_launcher(str(Path(__file__).resolve().parents[1]))
    p = subprocess.Popen([str(launcher), "chrome-extension://inhpdbgokceeaaenpdiniajljjngibef/"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=os.environ.copy())
    p.stdin.write(encode_message({"type": "hello", "version": "0.1.0"}))
    p.stdin.flush()
    reply = read_message(p.stdout)
    p.stdin.close()
    p.wait(timeout=10)
    assert reply["type"] == "conditions" and set(reply) >= {"onBattery", "metered", "cpuHigh", "fullscreen", "inCall"}


def test_decide_launch_logic():
    from elsewise_app.daemon import LaunchState, decide

    cfg = {"launch_when_closed": True, "launch_hours": [8, 23]}
    ok = {"onBattery": False, "metered": False}
    st = LaunchState()
    t = 1_000_000.0
    assert decide(t, 12, 10, True, cfg, ok, st, "d") == "ok"
    assert decide(t, 12, 999, False, cfg, ok, st, "d") == "launch"
    st.launched_at = t
    assert decide(t + 60, 12, 999, True, cfg, ok, st, "d") == "wait"
    # extension never answered: count a failure, back off, never loop
    assert decide(t + 300, 12, 999, True, cfg, ok, st, "d") == "no_extension"
    assert st.failures == 1
    assert decide(t + 301, 12, 999, False, cfg, ok, st, "d") == "wait"  # backoff
    assert decide(t + 4000, 12, 999, False, cfg, ok, st, "d") == "launch"
    st.failures = 3
    assert decide(t + 9000, 12, 999, False, cfg, ok, st, "d") == "gave_up"
    assert decide(t + 9000, 12, 999, False, cfg, ok, st, "next-day") == "launch"  # resets daily
    st2 = LaunchState()
    assert decide(t, 3, 999, False, cfg, ok, st2, "d") == "outside_hours"
    assert decide(t, 12, 999, False, cfg, {"onBattery": True}, st2, "d") == "resting"
    assert decide(t, 12, 999, False, {**cfg, "launch_when_closed": False}, ok, st2, "d") == "disabled"


def test_process_name_matching():
    from elsewise_app.browsers import by_id, is_running

    assert is_running(by_id("chrome"), ["bash", "chrome"])
    assert is_running(by_id("firefox"), ["firefox-bin"])
    assert not is_running(by_id("brave"), ["chrome"])


def test_chromium_launch_opens_the_idle_page():
    from elsewise_app.browsers import by_id

    assert by_id("chrome").launch_args(["abc"]) == ["chrome-extension://abc/ui/idle.html"]
    assert by_id("chrome").launch_args(["abc"], "Profile 2") == ["--profile-directory=Profile 2", "chrome-extension://abc/ui/idle.html"]
    assert by_id("firefox").launch_args(["abc"]) == []
    assert by_id("firefox").launch_args(["abc"], "Profile 2") == []


def test_launch_names_the_profile_elsewise_runs_in(tmp_path):
    """Chromium opens the profile used last unless told; on a shared
    computer that can be one without Elsewise, so pick the profile that
    holds the extension's storage, newest first."""
    import os
    from elsewise_app.browsers import by_id, extension_profile

    ext = "inhpdbgokceeaaenpdiniajljjngibef"
    assert extension_profile(tmp_path, [ext]) is None  # nothing installed: open as before
    assert extension_profile(tmp_path / "missing", [ext]) is None
    for name in ("Default", "Profile 1", "Guest Profile"):
        (tmp_path / name / "Local Extension Settings").mkdir(parents=True)
    (tmp_path / "Default" / "Local Extension Settings" / "some-other-extension").mkdir()
    assert extension_profile(tmp_path, [ext]) is None
    store = tmp_path / "Profile 1" / "Local Extension Settings" / ext
    store.mkdir()
    (store / "000003.log").write_text("x")
    assert extension_profile(tmp_path, [ext]) == "Profile 1"
    # installed in two profiles: the one written most recently wins
    other = tmp_path / "Default" / "Local Extension Settings" / ext
    other.mkdir()
    (other / "000005.log").write_text("x")
    for d in (store, store / "000003.log"):
        os.utime(d, (1_000, 1_000))
    assert extension_profile(tmp_path, [ext]) == "Default"
    (tmp_path / "Guest Profile" / "Local Extension Settings" / ext).mkdir()  # never the guest profile
    assert extension_profile(tmp_path, [ext]) == "Default"


def test_user_data_dirs(monkeypatch):
    import elsewise_app.browsers as br

    monkeypatch.setattr(br, "platform", lambda: "linux")
    monkeypatch.setenv("XDG_CONFIG_HOME", "/x/cfg")
    assert br.by_id("chrome").user_data_dir() == br.Path("/x/cfg/google-chrome")
    assert br.by_id("chrome").user_data_dir(flatpak=True) == br.HOME / ".var/app/com.google.Chrome/config/google-chrome"
    assert br.by_id("brave").user_data_dir(flatpak=True) == br.HOME / ".var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser"
    assert br.by_id("firefox").user_data_dir() is None
    monkeypatch.setattr(br, "platform", lambda: "windows")
    monkeypatch.setenv("LOCALAPPDATA", "C:/Users/u/AppData/Local")
    assert br.by_id("edge").user_data_dir() == br.Path("C:/Users/u/AppData/Local") / "Microsoft\\Edge\\User Data"


def test_cli_status_and_pause(capsys):
    from elsewise_app import ipc
    from elsewise_app.__main__ import main

    main(["pause", "15"])
    assert ipc.take_commands()[0]["minutes"] == 15
    main(["status"])
    assert "seconds_since_heartbeat" in capsys.readouterr().out


def test_flatpak_browser_gets_sandboxed_host(home, monkeypatch):
    if sys.platform.startswith("win") or sys.platform == "darwin":
        pytest.skip("Linux only")
    import importlib
    import subprocess

    flat = Path(os.environ["HOME"]) / ".var" / "app" / "com.google.Chrome"
    flat.mkdir(parents=True)
    from elsewise_app import browsers, install

    importlib.reload(browsers)
    importlib.reload(install)
    monkeypatch.setattr(install, "sandbox_has_python", lambda b: True)
    report = install.install(["chrome"], with_autostart=False)
    files = report["browsers"]["chrome (flatpak)"]
    assert report["flatpak"] == [{"id": "com.google.Chrome", "python": True}]
    manifest = json.loads(Path(files[0]).read_text())
    assert files[0].startswith(str(flat / "config" / "google-chrome" / "NativeMessagingHosts"))
    shim = Path(manifest["path"])
    assert str(shim).startswith(str(flat)) and os.access(shim, os.X_OK)
    text = shim.read_text()
    assert "ELSEWISE_SANDBOX=1" in text and "override" not in report
    app = flat / "data" / "elsewise" / "app"
    state = flat / "data" / "elsewise" / "state"
    assert (app / "elsewise_app" / "native_host.py").exists()

    # Run the shim as the browser would, but with ELSEWISE_HOME of the tray app
    # unset, and talk to it: the status must land in the shared state folder.
    from elsewise_app import ipc, native_host

    env = {k: v for k, v in os.environ.items() if k != "ELSEWISE_HOME"}
    ipc.write_json_atomic(state / "conditions.json", {"onBattery": True, "metered": False, "at": time.time()})
    proc = subprocess.Popen([str(shim), "chrome-extension://x/"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env)
    proc.stdin.write(native_host.encode_message({"type": "hello", "version": "9.9"}))
    proc.stdin.flush()
    first = native_host.read_message(proc.stdout)
    proc.stdin.close()
    proc.wait(timeout=10)
    assert first["type"] == "conditions" and first["onBattery"] is True
    assert json.loads((state / "status.json").read_text())["extensionVersion"] == "9.9"

    # The tray app sees that host and reaches it.
    assert ipc.read_status()["extensionVersion"] == "9.9"
    ipc.send_command("pause", minutes=5)
    assert len(list((state / "commands").glob("*.json"))) == 1
    ipc.write_conditions({"onBattery": False, "metered": True})
    assert json.loads((state / "conditions.json").read_text())["metered"] is True

    install.uninstall()
    assert not Path(files[0]).exists() and not (flat / "data" / "elsewise").exists()


def test_sandboxed_host_without_shared_conditions_assumes_nothing(monkeypatch):
    from elsewise_app import native_host

    monkeypatch.setenv("ELSEWISE_SANDBOX", "1")
    assert native_host.current_conditions() == {"onBattery": False, "metered": False, "cpuHigh": False, "fullscreen": False, "inCall": False}


def test_host_answers_idle_requests(monkeypatch):
    from elsewise_app import native_host

    monkeypatch.setattr(native_host.idle, "input_idle_ms", lambda: 4200)
    out = io.BytesIO()
    native_host.Host(io.BytesIO(native_host.encode_message({"type": "idle", "id": 7})), out).reader()
    assert native_host.read_message(io.BytesIO(out.getvalue())) == {"type": "idle", "id": 7, "ms": 4200}


def test_idle_shared_for_sandboxed_hosts_ages_and_expires(monkeypatch, tmp_path):
    from elsewise_app import ipc, paths

    ipc.write_json_atomic(paths.data_dir() / "idle.json", {"ms": 1000, "at": 100.0})
    assert ipc.read_idle(now=101.5) == 2500  # still idle: time keeps adding up
    assert ipc.read_idle(now=110.0) is None  # stale: the tray stopped sharing
    ipc.write_json_atomic(paths.data_dir() / "idle.json", {"ms": None, "at": 100.0})
    assert ipc.read_idle(now=100.5) is None  # desktop doesn't report idle


def test_gdbus_idle_parsing():
    from elsewise_app.idle import parse_gdbus_uint64

    assert parse_gdbus_uint64("(uint64 15234,)\n") == 15234
    assert parse_gdbus_uint64("Error: no such name") is None


def test_code_stamp_sees_updates(tmp_path):
    import os
    from elsewise_app import daemon
    f = tmp_path / "a.py"
    f.write_text("x")
    os.utime(f, (100, 100))
    first = daemon.code_stamp(str(tmp_path))
    os.utime(f, (200, 200))
    assert daemon.code_stamp(str(tmp_path)) > first
    assert daemon.code_stamp(str(tmp_path / "missing")) == 0.0


def test_cpu_busy_needs_sustained_load_and_skips_boot():
    from elsewise_app import conditions as c
    recent = []
    for _ in range(c.CPU_WINDOW - 1):
        assert not c.cpu_busy(99.0, recent, 3600)  # one spike or a few minutes isn't busy
    assert c.cpu_busy(99.0, recent, 3600)
    assert not c.cpu_busy(99.0, recent, 120)  # just booted
    recent2 = []
    for v in [99, 99, 99, 99, 20]:
        busy = c.cpu_busy(v, recent2, 3600)
    assert not busy  # average 83% < 85%
