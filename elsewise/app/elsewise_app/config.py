# SPDX-License-Identifier: GPL-3.0-or-later
"""App settings (data folder/config.json)."""
from typing import Any, Dict

from . import ipc, paths

DEFAULTS: Dict[str, Any] = {
    "browser": "auto",  # or chrome, chromium, brave, edge, firefox
    "browsers": [],  # browsers the installer registered the host for
    "launch_when_closed": True,
    "launch_hours": [8, 23],  # only open the browser between these local hours
    "check_seconds": 60,
    "writer": True,  # on-device search writer, when a model is pinned for this computer
    "writer_model": None,  # None = the manifest's default
    "writer_local_manifest": False,  # testing: use a manifest made by `writer pin`
}


def load() -> Dict[str, Any]:
    cfg = dict(DEFAULTS)
    cfg.update(ipc.read_json(paths.config_path(), {}) or {})
    return cfg


def save(cfg: Dict[str, Any]) -> None:
    ipc.write_json_atomic(paths.config_path(), cfg)
