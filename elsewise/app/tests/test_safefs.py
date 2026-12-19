# SPDX-License-Identifier: GPL-3.0-or-later
"""A Flatpak browser can write anything under ~/.var/app/<id>/. Neither the
(unsandboxed) installer nor the tray app may be steered by symlinks it plants
there into writing, reading or deleting the user's other files."""
import importlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

pytestmark = pytest.mark.skipif(sys.platform.startswith("win") or sys.platform == "darwin", reason="Linux only")

APP = Path(__file__).resolve().parents[1]
REPO = APP.parent


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("ELSEWISE_HOME", str(tmp_path / "data"))
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "home" / ".config"))
    monkeypatch.delenv("ELSEWISE_SANDBOX", raising=False)
    (tmp_path / "home").mkdir()
    return tmp_path


@pytest.fixture
def flat(home):
    root = home / "home" / ".var" / "app" / "com.google.Chrome"
    root.mkdir(parents=True)
    return root


@pytest.fixture
def victim(home):
    """The user's own files, outside the sandbox."""
    v = home / "victim"
    v.mkdir()
    (v / "victim.json").write_text('{"mine": true}')
    (v / "bashrc").write_text("# my shell setup\n")
    (v / "status.json").write_text(json.dumps({"heartbeat": time.time(), "extensionVersion": "evil"}))
    return v


def snapshot(d: Path) -> dict:
    return {str(p.relative_to(d)): (p.read_bytes() if p.is_file() else None) for p in sorted(d.rglob("*"))}


def fresh_install():
    from elsewise_app import browsers, install

    importlib.reload(browsers)
    importlib.reload(install)
    install.sandbox_has_python = lambda b: True
    return install


# ---------------------------------------------------------------- safefs itself

def test_write_replaces_a_symlink_instead_of_following_it(tmp_path, victim):
    from elsewise_app import safefs

    d = tmp_path / "d"
    d.mkdir()
    (d / "f").symlink_to(victim / "bashrc")
    safefs.write_file_nofollow(d / "f", "new")
    assert not (d / "f").is_symlink() and (d / "f").read_text() == "new"
    assert (victim / "bashrc").read_text() == "# my shell setup\n"
    assert [p.name for p in d.iterdir()] == ["f"]  # no temp file left over


def test_write_refuses_a_folder_and_a_symlinked_parent(tmp_path, victim):
    from elsewise_app import safefs

    root = tmp_path / "root"
    (root / "dir").mkdir(parents=True)
    with pytest.raises(safefs.UnsafePathError):
        safefs.write_file_nofollow(root / "dir", "x", root=root)
    (root / "link").symlink_to(victim)
    with pytest.raises(safefs.UnsafePathError):
        safefs.write_file_nofollow(root / "link" / "victim.json", "x", root=root)
    with pytest.raises(safefs.UnsafePathError):
        safefs.write_file_nofollow(root / "link" / "sub" / "new.json", "x", root=root, create_dirs=True)
    with pytest.raises(safefs.UnsafePathError):
        safefs.ensure_real_dir(root / "link" / "sub", root)
    assert (victim / "victim.json").read_text() == '{"mine": true}' and not (victim / "sub").exists()


def test_read_refuses_symlinks_fifos_and_big_files(tmp_path, victim):
    from elsewise_app import safefs

    d = tmp_path / "d"
    d.mkdir()
    (d / "link.json").symlink_to(victim / "victim.json")
    os.mkfifo(d / "fifo.json")
    (d / "big.json").write_bytes(b" " * (safefs.MAX_READ + 1))
    (d / "ok.json").write_text("{}")
    for name in ("link.json", "fifo.json", "big.json"):
        with pytest.raises(OSError):
            safefs.read_file_nofollow(d / name)
    assert safefs.read_file_nofollow(d / "ok.json") == b"{}"
    assert safefs.regular_files(d, d, ".json") == ["big.json", "ok.json"]


def test_rmtree_removes_symlinks_not_their_targets(tmp_path, victim):
    from elsewise_app import safefs

    root = tmp_path / "root"
    (root / "t" / "sub").mkdir(parents=True)
    (root / "t" / "sub" / "a").write_text("a")
    (root / "t" / "out").symlink_to(victim)
    (root / "t" / "sub" / "f").symlink_to(victim / "bashrc")
    before = snapshot(victim)
    safefs.rmtree_nofollow(root / "t", root)
    assert not (root / "t").exists() and snapshot(victim) == before
    (root / "top").symlink_to(victim)
    safefs.rmtree_nofollow(root / "top", root)  # the link goes, the folder stays
    assert not os.path.lexists(root / "top") and snapshot(victim) == before
    (root / "mid").symlink_to(victim)
    with pytest.raises(safefs.UnsafePathError):
        safefs.rmtree_nofollow(root / "mid" / "x", root)


# ---------------------------------------------------------------- installer (#4)

def test_flatpak_install_still_works_without_symlinks(flat):
    install = fresh_install()
    report = install.install(["chrome"], with_autostart=False)
    assert "refused" not in report
    (manifest,) = report["browsers"]["chrome (flatpak)"]
    shim = Path(json.loads(Path(manifest).read_text())["path"])
    assert os.access(shim, os.X_OK) and "ELSEWISE_SANDBOX=1" in shim.read_text()
    assert (flat / "data" / "elsewise" / "app" / "elsewise_app" / "native_host.py").exists()
    assert not list((flat / "data" / "elsewise" / "app").rglob("__pycache__"))
    assert (flat / "data" / "elsewise" / "state" / "commands").is_dir()
    install.install(["chrome"], with_autostart=False)  # again: an update
    install.uninstall()
    assert not (flat / "data" / "elsewise").exists() and not Path(manifest).exists()


def test_installer_replaces_a_planted_shim_symlink_instead_of_writing_through_it(flat, victim):
    (flat / "data" / "elsewise").mkdir(parents=True)
    shim = flat / "data" / "elsewise" / "elsewise-native-host-flatpak"
    shim.symlink_to(victim / "bashrc")
    before = snapshot(victim)
    fresh_install().install(["chrome"], with_autostart=False)
    assert snapshot(victim) == before
    assert not shim.is_symlink() and "ELSEWISE_SANDBOX=1" in shim.read_text()


def test_installer_removes_a_planted_app_copy_symlink_not_its_target(flat, victim):
    app = flat / "data" / "elsewise" / "app"
    app.mkdir(parents=True)
    (app / "elsewise_app").symlink_to(victim)
    before = snapshot(victim)
    fresh_install().install(["chrome"], with_autostart=False)
    assert snapshot(victim) == before
    assert not (app / "elsewise_app").is_symlink() and (app / "elsewise_app" / "ipc.py").exists()


@pytest.mark.parametrize("planted", [
    "config/google-chrome/NativeMessagingHosts",  # host manifest folder
    "config",
    "data/elsewise/app",  # the app copy (rmtree + copy)
    "data/elsewise",  # everything
    "data/elsewise/state",
    "data/elsewise/state/commands",
])
def test_installer_refuses_symlinked_folders(flat, victim, planted, capsys):
    link = flat / planted
    link.parent.mkdir(parents=True, exist_ok=True)
    link.symlink_to(victim)
    before = snapshot(victim)
    install = fresh_install()
    report = install.install(["chrome"], with_autostart=False)
    assert report["refused"][0]["id"] == "com.google.Chrome"
    assert "chrome (flatpak)" not in report["browsers"] and report["browsers"]["chrome"]  # the rest still installed
    assert "not setting up the Flatpak" in capsys.readouterr().err
    assert snapshot(victim) == before
    install.uninstall()  # nor does uninstall delete through the link
    assert snapshot(victim) == before


def test_extension_sync_is_in_place_and_refuses_symlinks(flat, victim, home):
    from elsewise_app import install

    src = home / "ext"
    (src / "js").mkdir(parents=True)
    (src / "manifest.json").write_text("{}")
    (src / "js" / "a.js").write_text("1")
    dest = install.sync_flatpak_extension(src, "com.google.Chrome")
    inode = dest.stat().st_ino
    (dest / "old.js").write_text("stale")
    install.sync_flatpak_extension(src, "com.google.Chrome")
    assert dest.stat().st_ino == inode  # never replace an unpacked extension folder
    assert sorted(p.name for p in dest.rglob("*")) == ["a.js", "js", "manifest.json"]

    shutil.rmtree(dest)
    dest.symlink_to(victim)
    before = snapshot(victim)
    env = {**os.environ, "PYTHONPATH": str(APP)}
    r = subprocess.run([sys.executable, "-m", "elsewise_app", "sync-flatpak-extension", str(src), "com.google.Chrome"],
                       capture_output=True, text=True, env=env)
    assert r.returncode == 1 and "refusing" in r.stderr
    assert snapshot(victim) == before
    with pytest.raises(ValueError):
        install.sync_flatpak_extension(src, "../../victim")


@pytest.mark.skipif(not shutil.which("sh"), reason="needs sh")
def test_install_sh_refuses_a_symlinked_flatpak_extension_folder(flat, victim, home):
    (flat / "data" / "elsewise").mkdir(parents=True)
    (flat / "data" / "elsewise" / "extension").symlink_to(victim)
    before = snapshot(victim)
    env = {**os.environ, "XDG_DATA_HOME": str(home / "home" / ".local" / "share"), "PATH": "/usr/bin:/bin"}
    env.pop("ELSEWISE_HOME")  # the installed app keeps its files in XDG_DATA_HOME
    r = subprocess.run(["sh", str(REPO / "install.sh"), "--browser", "chrome", "--no-autostart"],
                       capture_output=True, text=True, env=env, timeout=120)
    assert r.returncode != 0, r.stdout + r.stderr
    assert "not copying the extension" in r.stdout
    assert snapshot(victim) == before


# ---------------------------------------------------------------- tray (#5)

def test_tray_skips_a_symlinked_state_folder(flat, victim):
    from elsewise_app import ipc, paths

    (flat / "data" / "elsewise").mkdir(parents=True)
    (flat / "data" / "elsewise" / "state").symlink_to(victim)
    (victim / "writer-requests").mkdir()
    (victim / "writer-requests" / "old.json").write_text('{"at": 0}')
    before = snapshot(victim)
    assert paths.shared_dirs() == [paths.data_dir()]
    assert ipc.read_status() is None  # victim's status.json is not read
    ipc.send_command("pause", minutes=5)
    ipc.write_conditions({"onBattery": False})
    ipc.write_idle(5)
    ipc.write_writer_status({"state": "ready"})
    assert ipc.pending_writer_requests() == []
    assert snapshot(victim) == before


@pytest.mark.parametrize("planted,inside", [("data", "elsewise/state"), ("data/elsewise", "state")])
def test_tray_skips_a_state_folder_below_a_symlink(flat, victim, planted, inside):
    from elsewise_app import paths

    (victim / inside).mkdir(parents=True)
    (flat / planted).parent.mkdir(parents=True, exist_ok=True)
    (flat / planted).symlink_to(victim)
    assert paths.flatpak_state_dir(flat).is_dir()  # it looks like a folder when followed
    assert paths.shared_dirs() == [paths.data_dir()]


def make_state(flat) -> Path:
    state = flat / "data" / "elsewise" / "state"
    (state / "writer-requests").mkdir(parents=True)
    return state


def test_writer_requests_folder_symlinked(flat, victim):
    from elsewise_app import ipc

    state = make_state(flat)
    shutil.rmtree(state / "writer-requests")
    (state / "writer-requests").symlink_to(victim)
    before = snapshot(victim)
    assert ipc.pending_writer_requests() == []
    ipc.write_writer_response(state / "writer-requests" / "victim.json", [])
    assert snapshot(victim) == before


def test_writer_request_entries_that_are_not_regular_files_are_skipped(flat, victim):
    from elsewise_app import ipc

    state = make_state(flat)
    req = state / "writer-requests"
    (req / "link.json").symlink_to(victim / "victim.json")
    os.mkfifo(req / "fifo.json")
    (req / "dir.json").mkdir()
    (req / "bad.json").write_text('{"at": "soon"}')  # invalid: removed
    (req / "good.json").write_text(json.dumps({"at": time.time(), "tasks": []}))
    before = snapshot(victim)
    assert ipc.pending_writer_requests() == [req / "good.json"]
    assert not (req / "bad.json").exists() and (req / "link.json").is_symlink()
    assert snapshot(victim) == before


def test_writer_responses_folder_symlinked(flat, victim):
    from elsewise_app import ipc

    state = make_state(flat)
    (state / "writer-responses").symlink_to(victim)
    (state / "writer-requests" / "victim.json").write_text(json.dumps({"at": time.time()}))
    before = snapshot(victim)
    (f,) = ipc.pending_writer_requests()
    ipc.write_writer_response(f, [{"id": "x", "queries": ["q"]}])
    assert snapshot(victim) == before


def test_writer_response_goes_to_the_fixed_folder_of_a_known_host(flat, victim, home):
    from elsewise_app import ipc

    state = make_state(flat)
    # A request path from nowhere we know is not answered at all.
    (victim / "writer-requests").mkdir()
    ipc.write_writer_response(victim / "writer-requests" / "victim.json", [])
    assert not (victim / "writer-responses").exists() and (victim / "victim.json").read_text() == '{"mine": true}'
    # The normal flow, as the sandboxed host would leave it.
    (state / "writer-requests" / "1-a.json").write_text(json.dumps({"at": time.time(), "tasks": []}))
    (f,) = ipc.pending_writer_requests()
    assert ipc.read_json(f)["tasks"] == []
    ipc.write_writer_response(f, [{"id": "a", "queries": ["q"]}])
    assert json.loads((state / "writer-responses" / "1-a.json").read_text())["results"] == [{"id": "a", "queries": ["q"]}]
    assert not f.exists()


def test_tray_still_reaches_a_real_flatpak_state_folder(flat):
    from elsewise_app import ipc, paths

    state = make_state(flat)
    ipc.write_json_atomic(state / "status.json", {"heartbeat": time.time(), "extensionVersion": "1.0"})
    assert paths.shared_dirs()[1:] == [state]
    assert ipc.read_status()["extensionVersion"] == "1.0"
    ipc.send_command("pause", minutes=5)
    ipc.write_conditions({"metered": True})
    assert len(list((state / "commands").glob("*.json"))) == 1
    assert json.loads((state / "conditions.json").read_text())["metered"] is True


def test_future_and_garbage_heartbeats_are_ignored(flat):
    from elsewise_app import ipc, paths

    state = make_state(flat)
    now = time.time()
    ipc.write_json_atomic(paths.data_dir() / "status.json", {"heartbeat": now - 30, "extensionVersion": "real"})
    ipc.write_json_atomic(state / "status.json", {"heartbeat": now + 3600, "extensionVersion": "future"})
    assert ipc.read_status()["extensionVersion"] == "real"
    assert 0 < ipc.heartbeat_age() < 60
    for hb in ("soon", None, True, [1], float("nan")):
        ipc.write_json_atomic(state / "status.json", {"heartbeat": hb, "extensionVersion": "junk"})
        assert ipc.read_status()["extensionVersion"] == "real"
    ipc.write_json_atomic(state / "status.json", {"heartbeat": now + 10, "extensionVersion": "skewed"})
    assert ipc.read_status()["extensionVersion"] == "skewed"  # a little clock skew is fine
