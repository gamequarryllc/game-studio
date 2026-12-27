# SPDX-License-Identifier: GPL-3.0-or-later
"""On-device search writer.

Persona searches written by a language model hide far better than template
searches (adversary harness, rounds 8 and 8b). This module runs a small open
model on the user's own computer, inside the tray app: no cloud, no separate
install.

  * The runtime (llama.cpp's llama-server) and the model are downloaded once,
    from pinned URLs, and checked against pinned SHA-256 digests before use.
    A file that doesn't match is deleted, never run.
  * The server only listens on 127.0.0.1, with a random key, at the lowest
    CPU priority and on at most half the cores, and only while a batch is
    being written. Then it exits.
  * The model sees a persona, an interest, names read on earlier pages,
    that persona's own earlier searches on the interest, and five aggregate
    style numbers. Never the user's searches.

Command line (testing and benchmarks):

  python3 -m elsewise_app writer pin [--tag bNNNN] [--models a,b]
  python3 -m elsewise_app writer bench --model qwen3.5-0.8b --skeleton s.jsonl --out w.jsonl
"""
import hashlib
import json
import math
import os
import platform as _platform
import random
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from . import paths

RUNTIME_REPO = "ggml-org/llama.cpp"
# Release asset per platform. Checked in order; the CPU build is used so the
# writer behaves the same on every machine (it only writes a few hundred words
# a day, so a GPU isn't worth the extra variability).
ASSET_PATTERNS = {
    "linux-x64": [r"-bin-ubuntu-x64\.(zip|tar\.gz)$"],
    "linux-arm64": [r"-bin-ubuntu-arm64\.(zip|tar\.gz)$"],
    "windows-x64": [r"-bin-win-cpu-x64\.zip$"],
    "windows-arm64": [r"-bin-win-cpu-arm64\.zip$"],
    "mac-arm64": [r"-bin-macos-arm64\.(zip|tar\.gz)$"],
    "mac-x64": [r"-bin-macos-x64\.(zip|tar\.gz)$"],
    # GPU builds, for the bench only (bigger-model diagnostics on a desktop GPU).
    "windows-x64-vulkan": [r"-bin-win-vulkan-x64\.zip$"],
    "linux-x64-vulkan": [r"-bin-ubuntu-vulkan-x64\.(zip|tar\.gz)$"],
}
# Candidate models: small, Apache-2.0, instruction-tuned. The first repo that
# has a Q4_K_M file wins (the model maker's own repo first).
MODELS = {
    "qwen3.5-0.8b": {"repos": ["Qwen/Qwen3.5-0.8B-GGUF", "ggml-org/Qwen3.5-0.8B-GGUF", "unsloth/Qwen3.5-0.8B-GGUF"], "license": "Apache-2.0"},
    "qwen3.5-2b": {"repos": ["Qwen/Qwen3.5-2B-GGUF", "ggml-org/Qwen3.5-2B-GGUF", "unsloth/Qwen3.5-2B-GGUF"], "license": "Apache-2.0"},
    "qwen3.5-4b": {"repos": ["Qwen/Qwen3.5-4B-GGUF", "ggml-org/Qwen3.5-4B-GGUF", "unsloth/Qwen3.5-4B-GGUF"], "license": "Apache-2.0"},
    # Size diagnostic only (about 5.7 GB): does a bigger model of the same family pass?
    "qwen3.5-9b": {"repos": ["Qwen/Qwen3.5-9B-GGUF", "ggml-org/Qwen3.5-9B-GGUF", "unsloth/Qwen3.5-9B-GGUF"], "license": "Apache-2.0"},
    # Round 72 diagnostic: the same 9B at a smaller quantization (Q3_K_M, about 4.5 GB), for thread plans only.
    "qwen3.5-9b-q3": {"repos": ["Qwen/Qwen3.5-9B-GGUF", "ggml-org/Qwen3.5-9B-GGUF", "unsloth/Qwen3.5-9B-GGUF"], "license": "Apache-2.0",
                      "quant": r"(?i)q3_k_m\.gguf$"},
    # Another family at about 2 GB: Mistral models are often stronger on Western brand and place names.
    "ministral3-3b": {"repos": ["mistralai/Ministral-3-3B-Instruct-2512-GGUF", "unsloth/Ministral-3-3B-Instruct-2512-GGUF",
                                "ggml-org/Ministral-3-3B-Instruct-2512-GGUF"], "license": "Apache-2.0",
                      "sampling": {"temperature": 0.5, "topP": 0.95, "topK": 40}},
    # Diagnostics on a 16 GB desktop GPU (round 15): do much bigger models pass?
    "ministral3-14b": {"repos": ["mistralai/Ministral-3-14B-Instruct-2512-GGUF", "unsloth/Ministral-3-14B-Instruct-2512-GGUF"],
                       "license": "Apache-2.0", "sampling": {"temperature": 0.5, "topP": 0.95, "topK": 40}},
    "mistral-small-3.2-24b": {"repos": ["unsloth/Mistral-Small-3.2-24B-Instruct-2506-GGUF", "lmstudio-community/Mistral-Small-3.2-24B-Instruct-2506-GGUF"],
                              "license": "Apache-2.0", "sampling": {"temperature": 0.5, "topP": 0.95, "topK": 40}},
}
QUANT = re.compile(r"(?i)q4_k_m\.gguf$")
ALLOWED_HOSTS = ("github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com",
                 "huggingface.co", "hf.co", "cdn-lfs.hf.co", "cdn-lfs-us-1.hf.co", "cas-bridge.xethub.hf.co",
                 "tranco-list.eu")

WRITER = {
    "threadsMax": 4,          # never more than this many cores
    "contextTokens": 4096,
    # Qwen's recommended sampling for its small models with thinking off
    # (laptop run 1: looser settings gave URLs and run-on strings), except the
    # presence penalty: 1.5 pushes the model off common tokens, and Qwen notes
    # high values can cause language mixing; run 5 had garbled names
    # ("dulgueone", "superseat"). Repeats are filtered after the fact instead.
    "temperature": 0.7,
    "topP": 0.8,
    "topK": 20,
    "presencePenalty": 0.0,
    "extra": 3,               # ask for n + 3 searches; n of those that pass the filters are kept
    "picks": 6,               # random n-subsets tried; the closest to the user's style is kept
    "thingsPerSession": 2,    # one thing and at most one rival per sitting (round 19, coherent())
    # A name whose later tokens the model itself found unlikely is probably
    # made up (runs 5-6: "dulgueone", "superseat", "stratopen"; the judge
    # named invented products as a tell every round). Run 7 scores: at -3.5
    # only the extreme tail went; most invented names scored -1.9 to -3.4 and
    # real ones mostly above -2. At -2.0 about 12 of 19 invented names in
    # one run go, with about 9 real ones (losing a real name costs nothing).
    "minLogprob": -2.0,
    "maxWords": 12,           # longer outputs are dropped (names: NAME_MAX_WORDS)
    "maxChars": 80,
    "historyPerInterest": 12, # earlier searches shown to the model
    "benchHistory": "all",  # every earlier search of the year, as all judged rounds had; "product" = the app's short memory before round 61 (rejected: repeats leak, test-results round 61)
    # Round 36 knob (off until judged): an interest (not a storyline) gets a
    # stage from how many sittings the persona already spent on it (DEPTH).
    "depthStages": False,
    # Round 38 knob (off until judged): an interest sitting (not a storyline)
    # gets one purpose: use a site, deal with a thing they have, follow
    # something, or shop (INTENTS).
    "intents": False,
    # Round 55 knob (off until judged): a terse user's sitting sometimes asks
    # one plain question (ASK).
    "ask": False,
    # Round 68 knob (research, bench only until judged): a thread's visits
    # come from one plan written at its first visit (THREADS v3).
    "threadPlans": False,
    # Thread writer v7 knob (research, bench --thread-v7, off until judged):
    # plans start once the thing has been owned a while (no shopping for it),
    # and no model or part code the model made up (THREAD_V7).
    "threadV7": False,
    "startTimeout": 180,
}

# Laptop run 1 (2026-12-06): with a looser prompt the 0.8B model wrote URLs,
# the 2B model put the persona's own name in searches and wrote "best X for
# beginners". Run 2 fixed that, but the judge still caught 97% of the small
# models' searches: 3.6 to 3.9 words of consumer phrasing ("best road bike
# under 500") against an owner who types 1.4 words, mostly names. The large
# model that passed wrote 1.5 words, 57% single names ("dji neo", "printables").
# Run 3 held each search to a word cap in the JSON schema: the model glued
# words together ("bestelectricguitarforbeginners") and slipped into Chinese.
# So for users who type short searches the model is asked for the names of
# the things looked up (which small models know), not for "searches"; the
# schema only allows plain ASCII; length is left to the model and filters.
PROMPT_NAMES = """List the specific things one person looked up on Google during one sitting, in order. Today is {today}.

Each item is the short name they typed for one exact thing: a product model, a brand, a website, forum or app they use for it, a shop, a local place, a show, a team or a person. {oneWordPct}% of the items are a single word, and a single word is always the name of a brand, website or app (like "strava"), never an everyday word (like "hub" or "rival"). Never a common word on its own (like "coffee" or "apartment"): people type the name of the exact thing. A sitting usually circles one or two specific things: the exact model, a newer version or one close rival, the site or app where people discuss or sell it, a part for it. Only names that really exist. Never a URL, a description, a question or a list of words. Nothing adult or illegal, nothing about self-harm, and never a street address.

Examples, for other people:
{examples}

Answer with a JSON array of exactly {k} names."""

PROMPT_PHRASES = """You recall what one person typed into Google during one sitting, in order. Today is {today}.

Match how this person types: about {meanWords} words per search on average, {questionPct}% of searches are questions and {oneWordPct}% are a single word. Many searches are the name of the thing they want: a brand, a product model, a website or app, a shop, a local place. Others narrow it down: a model number, two specific products to compare, a place, or a plain question. Each search follows from the one before. Never write a URL, "google", "search", site: or quotation marks. Nothing adult or illegal, nothing about self-harm, and never a street address.

Examples, for other people:
{examples}

Answer with a JSON array of exactly {k} strings."""

EXAMPLES_TERSE = [
    ("e-readers, just starting to look", ["kindle", "paperwhite", "kobo clara bw", "libby"]),
    ("espresso at home, comparing options", ["breville bambino", "baratza encore esp", "bambino plus", "home-barista"]),
    ("moving to Denver", ["zillow", "capitol hill", "rtd", "xcel energy"]),
]
EXAMPLES_PLAIN = [
    ("e-readers, just starting to look", ["kindle paperwhite", "kobo clara bw vs paperwhite", "is the paperwhite waterproof", "libby app"]),
    ("espresso at home, comparing options", ["breville bambino plus", "bambino plus vs gaggia classic", "baratza encore esp", "home-barista forum"]),
    ("moving to Denver", ["zillow denver", "capitol hill denver apartments", "rtd light rail map", "xcel energy start service"]),
]
# Round 38 (INTENTS): judges set fake interests aside as "neat, brand-heavy
# consumer themes" and kept the owner's own searches as genuine: a site they
# use, the exact thing they are dealing with, a story they follow (rounds
# 30-37). The prompts above make every interest sitting a shopping trip ("the
# exact model, a newer version or one close rival"), while most searches are
# not purchases: navigational 20-25% and transactional 30-36% (Broder 2002),
# navigational 12-15% and resource 22-27% (Rose & Levinson 2004). So each
# interest sitting gets one purpose; storylines keep their own stage.
# (key, weight, purpose for names, purpose for phrases). Weights are ours.
INTENTS = [
    ("use", 0.20, "goes straight to a site, app or tool they already use for it", "goes straight to a site, app or tool they already use for it"),
    ("own", 0.25, "deals with one exact thing they already have or are doing: its exact model or version, a part or add-on for it, or the app or manual that goes with it", "deals with one exact thing they already have or are doing: setting it up, a part or add-on for it, a size, a problem with it"),
    ("follow", 0.25, "checks on something they follow in it: a team, a player, a show, a creator, a race, a league or a release", "checks on something they follow in it: a team, a player, a show, a creator, a race, a league or a release"),
    ("shop", 0.30, "compares a few options before buying one", "compares a few options before buying one"),
]
PROMPT_NAMES_INTENT = PROMPT_NAMES.replace(
    "A sitting usually circles one or two specific things: the exact model, a newer version or one close rival, the site or app where people discuss or sell it, a part for it.",
    "Each sitting has one purpose, given below, and every name serves it.")
PROMPT_PHRASES_INTENT = PROMPT_PHRASES.replace(
    "Others narrow it down: a model number, two specific products to compare, a place, or a plain question.",
    "Each sitting has one purpose, given below, and every search serves it.")
EXAMPLES_TERSE_INTENT = [
    ("running", "goes straight to a site, app or tool they already use for it", ["garmin connect", "runna"]),
    ("espresso at home", "deals with one exact thing they already have or are doing", ["bambino plus", "baratza encore esp", "home-barista"]),
    ("Formula 1", "checks on something they follow in it", ["lando norris", "las vegas gp", "f1 tv"]),
    ("e-readers", "compares a few options before buying one", ["paperwhite", "kobo clara bw"]),
]
EXAMPLES_PLAIN_INTENT = [
    ("running", "goes straight to a site, app or tool they already use for it", ["garmin connect", "runna app"]),
    ("espresso at home", "deals with one exact thing they already have or are doing", ["bambino plus descale", "baratza encore esp grind setting", "home-barista forum"]),
    ("Formula 1", "checks on something they follow in it", ["lando norris", "las vegas gp results", "f1 tv"]),
    ("e-readers", "compares a few options before buying one", ["kindle paperwhite", "kobo clara bw vs paperwhite"]),
]
EXAMPLE = {q for _, qs in EXAMPLES_TERSE + EXAMPLES_PLAIN for q in qs}
EXAMPLE_INTENT = {q for _, _, qs in EXAMPLES_TERSE_INTENT + EXAMPLES_PLAIN_INTENT for q in qs}  # dropped only while the knob is on
BANNED = re.compile(r"(?i)(https?:|www\.|\.com/|/|\bgoogle\b|\bsearch\b|site:|\"|\bfor beginners\b|\btips\b|\bideas\b|\bguide\b|\bhow to (start|get started)\b|\btop \d+\b)")
# Consumer-guide phrasing the judge named as a tell next to a terse owner
# (run 2): only dropped when the user's own searches are short.
SHOPPY = re.compile(r"(?i)(\bbest\b|\bunder \$?\d+|\bnear me\b|\bcheap(est)?\b|\breviews?\b|\bprices?\b|\bcost\b)")
YEAR = re.compile(r"\b(19|20)\d\d\b")
# A page slug, not something a person types: "irs-2026-schedule-1",
# "sony str-ds9s-vs-jbl-bar-71" (round 37's strict judge named "slug-like
# references"). Three or more hyphens in one word, or a hyphenated year or
# "-vs-". Model names with one or two hyphens ("rx-a7a", "2-in-1") stay.
SLUG = re.compile(r"(?i)(\S*-){3,}\S*|\S+-(19|20)\d\d\b|\S+-vs-\S+")
# Services that only exist outside the US (tell-fix batch 2, after round 46):
# the local model wrote "freeagent" for taxes and "rightmove" for home
# buying, and an analyst judge set those aside as decoys that "clash with a
# US banking profile". Personas live in the US, so a search naming one of
# these is dropped. Common UK, Canadian, Australian and Indian brands with no
# US service; the list is ours.
NOT_US = re.compile(r"(?i)\b(rightmove|zoopla|onthemarket|freeagent|hmrc|gov\.uk|argos|tesco|sainsbury'?s?|asda|ocado|waitrose|morrisons|greggs|currys|gumtree|john lewis|screwfix|wickes|b&q|halifax|natwest|lloyds bank|barclaycard|monzo|starling bank|hargreaves lansdown|moneysupermarket|comparethemarket|gocompare|deliveroo|dvla|council tax|bbc iplayer|itvx|nhs|canadian tire|loblaws|shoppers drug mart|wealthsimple|questrade|rogers wireless|telus|bunnings|jb hi-?fi|commbank|westpac|realestate\.com\.au|flipkart|paytm|zomato|swiggy)\b")
TERSE_WORDS = 2.2  # users whose searches average fewer words get the names prompt
QUESTION = re.compile(r"(?i)^(how|what|why|when|where|who|which|is|are|can|do|does|should|will)\b")
NAME_MAX_WORDS = 4
# Round 55 (ASK): analysts kept naming the owner's few plain-language
# questions as a mark of a real interest, and the names prompt forbids
# questions, so a terse user's personas asked none (gap finder, rounds 50-53:
# about 3% of the owner's searches were questions, 0% of the fakes'). With
# the knob on, a terse user's sitting asks one question, with chance
# (question target) x (searches in the sitting), so questions come out near
# the target share of persona searches. The target is the user's own question
# share blended with the population's 3.2% (White, Richardson & Yih 2015) by
# userStyle.js targetStyle, sent as questionTarget; without it, the style's
# own question share.
NAMES_NO_QUESTION = "Never a URL, a description, a question or a list of words."
NAMES_ASK = "Never a URL, a description or a list of words, and no question except the one asked for below."
# Freeze v2 (before judging): with one example ("why does my ...") nearly
# every question the model wrote took that form, and the logprob cut meant
# for made-up names dropped most of them (a sentence's weakest word scored
# -1.4 to -3.6; 14 of 41 asked sittings kept a question for user A, 7 of 26
# for user B). Now each asking sitting is shown one of several forms, and the
# question has its own, looser floor.
ASK_EXAMPLES = [
    "how long does a bambino plus take to heat up",
    "what grind size for a bambino plus",
    "can you use pre ground coffee in a bambino plus",
    "why does my bambino plus steam wand sputter",
    "do you need to descale a bambino plus",
]
ASK_MIN_LOGPROB = -4.0  # ours: v1's questions scored -1.4 to -3.6 on their weakest token
ASK_LINE = ("One item is a question they typed in plain words, the way they would ask a friend, about one exact thing here: "
            "a problem with it, a size or fit, a rule, or how to do one step (like \"{example}\").")


# ---------------------------------------------------------------- files

def writer_dir() -> Path:
    d = paths.data_dir() / "writer"
    d.mkdir(parents=True, exist_ok=True)
    return d


def platform_key(gpu: bool = False) -> str:
    m = _platform.machine().lower()
    arch = "arm64" if m in ("arm64", "aarch64") else "x64"
    return {"windows": "windows", "mac": "mac"}.get(paths.platform(), "linux") + "-" + arch + ("-vulkan" if gpu else "")


SHIPPED_MANIFEST = Path(__file__).with_name("writer_manifest.json")


def load_manifest(prefer_local: bool = True) -> Dict[str, Any]:
    """The pinned runtime and models. A manifest written by `writer pin` in
    the data folder (testing) wins over the shipped one when prefer_local;
    the running app only uses it when config "writer_local_manifest" is set."""
    for p in ((writer_dir() / "manifest.json",) if prefer_local else ()) + (SHIPPED_MANIFEST,):
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
    return {"runtime": {}, "models": {}}


def _host_ok(url: str) -> bool:
    m = re.match(r"https://([^/]+)/", url)
    return bool(m) and (m.group(1) in ALLOWED_HOSTS or m.group(1).endswith(".hf.co") or m.group(1).endswith(".githubusercontent.com"))


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def download(url: str, dest: Path, sha256: str, size: Optional[int] = None, progress=None) -> Path:
    """Fetch url to dest unless a verified copy is there already. The digest
    is checked before the file is moved into place; a mismatch deletes it."""
    if not url.startswith("https://") or not _host_ok(url):
        raise ValueError(f"refusing to download from {url}")
    if not re.fullmatch(r"[0-9a-f]{64}", sha256 or ""):
        raise ValueError("no pinned sha256")
    if dest.exists() and sha256_file(dest) == sha256:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    h = hashlib.sha256()
    got = 0
    req = urllib.request.Request(url, headers={"User-Agent": "elsewise-writer"})
    with urllib.request.urlopen(req, timeout=60) as r, open(part, "wb") as f:
        if not _host_ok(r.geturl()):
            raise ValueError(f"redirected to an unexpected host: {r.geturl()}")
        while True:
            block = r.read(1 << 20)
            if not block:
                break
            f.write(block)
            h.update(block)
            got += len(block)
            if progress:
                progress(got, size)
    if h.hexdigest() != sha256 or (size and got != size):
        part.unlink(missing_ok=True)
        raise ValueError(f"checksum mismatch for {dest.name}; deleted")
    os.replace(part, dest)
    return dest


def _safe_extract(archive: Path, into: Path) -> None:
    into.mkdir(parents=True, exist_ok=True)
    root = into.resolve()
    if archive.name.endswith(".zip"):
        with zipfile.ZipFile(archive) as z:
            for name in z.namelist():
                if not (root / name).resolve().is_relative_to(root):
                    raise ValueError(f"unsafe path in archive: {name}")
            z.extractall(into)
            for info in z.infolist():  # zipfile drops the exec bit
                mode = (info.external_attr >> 16) & 0o777
                if mode:
                    os.chmod(into / info.filename, mode)
    else:
        with tarfile.open(archive) as t:
            for m in t.getmembers():
                if not (root / m.name).resolve().is_relative_to(root) or m.issym() and os.path.isabs(m.linkname):
                    raise ValueError(f"unsafe path in archive: {m.name}")
            if hasattr(tarfile, "data_filter"):
                t.extractall(into, filter="data")
            else:
                t.extractall(into)  # noqa: S202 - members checked above


def server_binary(base: Path) -> Optional[Path]:
    name = "llama-server.exe" if paths.platform() == "windows" else "llama-server"
    found = sorted(base.rglob(name))
    return found[0] if found else None


def ensure_runtime(manifest: Dict[str, Any], progress=None, gpu: bool = False) -> Path:
    key = platform_key(gpu)
    spec = (manifest.get("runtime") or {}).get(key)
    if not spec:
        raise RuntimeError(f"no pinned runtime for {key}")
    base = writer_dir() / "runtime" / spec["tag"]
    binary = server_binary(base) if base.exists() else None
    if binary:
        return binary
    archive = download(spec["url"], writer_dir() / "downloads" / spec["asset"], spec["sha256"], spec.get("size"), progress)
    _safe_extract(archive, base)
    binary = server_binary(base)
    if not binary:
        raise RuntimeError("llama-server not found in the runtime archive")
    if paths.platform() != "windows":
        binary.chmod(binary.stat().st_mode | 0o755)
    archive.unlink(missing_ok=True)
    return binary


def ensure_model(manifest: Dict[str, Any], name: str, progress=None) -> Path:
    spec = (manifest.get("models") or {}).get(name)
    if not spec:
        raise RuntimeError(f"no pinned model {name}")
    return download(spec["url"], writer_dir() / "models" / spec["file"], spec["sha256"], spec.get("size"), progress)


def build_known_names(src: Path, dest: Path, top: Optional[int] = None) -> int:
    """A site ranking (Tranco: "rank,domain" lines, plain or zipped) -> the
    first label of each domain, with and without hyphens, one per line."""
    if zipfile.is_zipfile(src):
        with zipfile.ZipFile(src) as z:
            text = z.read(z.namelist()[0]).decode("utf-8", "replace")
    else:
        text = src.read_text(encoding="utf-8", errors="replace")
    names = set()
    for i, line in enumerate(text.splitlines()):
        if top and i >= top:
            break
        dom = line.rsplit(",", 1)[-1].strip().lower()
        label = dom.split(".")[0]
        if label and label.isascii():
            names.add(label)
            names.add(label.replace("-", ""))
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".part")
    tmp.write_text("\n".join(sorted(names)) + "\n", encoding="utf-8")
    os.replace(tmp, dest)
    global _KNOWN
    _KNOWN = None
    return len(names)


def ensure_names(manifest: Dict[str, Any]) -> Optional[Path]:
    """The pinned site ranking, turned into known_names.txt once. Without it
    (not pinned, or the download failed) the made-up-name check is off."""
    spec = manifest.get("names") or {}
    dest = writer_dir() / "known_names.txt"
    stamp = writer_dir() / "known_names.sha256"
    if not spec.get("url"):
        return dest if dest.exists() else None
    if dest.exists() and stamp.exists() and stamp.read_text(encoding="utf-8").strip() == spec.get("sha256"):
        return dest
    raw = download(spec["url"], writer_dir() / "downloads" / spec["file"], spec["sha256"], spec.get("size"))
    build_known_names(raw, dest, spec.get("top"))
    stamp.write_text(spec["sha256"], encoding="utf-8")
    raw.unlink(missing_ok=True)
    return dest


# ---------------------------------------------------------------- server

def sampling_for(model: str) -> Dict[str, float]:
    """WRITER's sampling, with the model's own recommended values on top."""
    base = {k: WRITER[k] for k in ("temperature", "topP", "topK", "presencePenalty")}
    return dict(base, **(MODELS.get(model, {}).get("sampling") or {}))


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def threads() -> int:
    return max(1, min(WRITER["threadsMax"], (os.cpu_count() or 2) // 2))


# server.log sits on disk next to the model. At llama-server's default
# verbosity it holds start-up and timing lines only; verbose modes log every
# request body (persona, interest, the searches written). So no verbose flag
# is ever passed, and LLAMA_ARG_* / LLAMA_LOG_* variables, which llama.cpp
# reads as flags, are dropped from its environment (threat map round 6).
def server_args(binary: Path, model: Path, port: int, key: str, gpu: bool = False) -> List[str]:
    cmd = [str(binary), "-m", str(model), "--host", "127.0.0.1", "--port", str(port),
           "-c", str(WRITER["contextTokens"]), "-t", str(threads()), "-np", "1", "--api-key", key]
    if gpu:
        cmd += ["-ngl", "999"]  # every layer on the GPU
    return cmd


def server_env(base: Dict[str, str]) -> Dict[str, str]:
    return {k: v for k, v in base.items() if not k.startswith(("LLAMA_ARG_", "LLAMA_LOG_"))}


class Server:
    """llama-server on 127.0.0.1 for the length of one batch."""

    def __init__(self, binary: Path, model: Path, sampling: Optional[Dict[str, float]] = None, gpu: bool = False) -> None:
        self.binary, self.model, self.gpu = binary, model, gpu
        self.sampling = dict(sampling or sampling_for(""))
        self.last_scores: Dict[str, float] = {}
        self.port = _free_port()
        self.key = secrets.token_hex(16)
        self.proc: Optional[subprocess.Popen] = None
        self.load_seconds = 0.0

    def __enter__(self) -> "Server":
        self.start()
        return self

    def __exit__(self, *exc) -> None:
        self.stop()

    def start(self) -> None:
        cmd = server_args(self.binary, self.model, self.port, self.key, self.gpu)
        env = server_env(os.environ)
        libdir = str(self.binary.parent)
        for var in ("LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH"):
            env[var] = libdir + (os.pathsep + env[var] if env.get(var) else "")
        self.log = open(writer_dir() / "server.log", "wb")  # overwritten each batch
        kw: Dict[str, Any] = {"stdout": self.log, "stderr": subprocess.STDOUT, "env": env, "cwd": libdir}
        if paths.platform() == "windows":
            kw["creationflags"] = 0x00004000 | 0x08000000  # below normal priority, no window
        else:
            kw["preexec_fn"] = lambda: os.nice(19)
        t0 = time.time()
        self.proc = subprocess.Popen(cmd, **kw)  # noqa: S603 - pinned, verified binary
        while time.time() - t0 < WRITER["startTimeout"]:
            if self.proc.poll() is not None:
                raise RuntimeError(f"llama-server exited while starting (see {writer_dir() / 'server.log'})")
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/health", timeout=2) as r:
                    if r.status == 200:
                        self.load_seconds = time.time() - t0
                        return
            except (urllib.error.URLError, OSError):
                pass
            time.sleep(0.5)
        self.stop()
        raise RuntimeError("llama-server did not start in time")

    def stop(self) -> None:
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        if getattr(self, "log", None):
            self.log.close()

    def chat(self, system: str, user: str, schema: Dict[str, Any], max_tokens: int = 200,
             temperature: Optional[float] = None) -> Tuple[str, Dict[str, Any]]:
        """temperature: added to the model's own (a hotter retry)."""
        body = {
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "temperature": self.sampling["temperature"] + (temperature or 0.0), "top_p": self.sampling["topP"],
            "top_k": self.sampling["topK"], "presence_penalty": self.sampling["presencePenalty"], "max_tokens": max_tokens,
            "response_format": {"type": "json_schema", "json_schema": {"name": "searches", "schema": schema}},
            "chat_template_kwargs": {"enable_thinking": False},
            "logprobs": True,
        }
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}/v1/chat/completions", data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", "Authorization": f"Bearer {self.key}"})
        with urllib.request.urlopen(req, timeout=300) as r:
            out = json.loads(r.read().decode("utf-8"))
        choice = out["choices"][0]
        text = choice["message"].get("content") or ""
        toks = [(t.get("token", ""), t.get("logprob")) for t in ((choice.get("logprobs") or {}).get("content") or []) if isinstance(t, dict)]
        self.last_scores = item_scores(text, toks)
        return text, out.get("timings") or {}

    def usage(self) -> Dict[str, Optional[float]]:
        """CPU seconds and peak memory of the server process (Linux only)."""
        if not self.proc or paths.platform() != "linux":
            return {"cpu_seconds": None, "peak_mb": None}
        try:
            stat = Path(f"/proc/{self.proc.pid}/stat").read_text().rsplit(")", 1)[1].split()
            tick = os.sysconf("SC_CLK_TCK")
            cpu = (int(stat[11]) + int(stat[12])) / tick
            hwm = re.search(r"VmHWM:\s+(\d+) kB", Path(f"/proc/{self.proc.pid}/status").read_text())
            return {"cpu_seconds": round(cpu, 1), "peak_mb": round(int(hwm.group(1)) / 1024) if hwm else None}
        except (OSError, IndexError, ValueError):
            return {"cpu_seconds": None, "peak_mb": None}


# ---------------------------------------------------------------- prompts

def style_numbers(style: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    s = style or {}
    pct = lambda k, d: round(100 * float(s.get(k, d)))  # noqa: E731
    return {"meanWords": round(float(s.get("meanWords", 2.6)), 1), "oneWordPct": pct("oneWord", 0.2),
            "lowerPct": pct("lower", 0.9), "questionPct": pct("question", 0.08),
            "capFirstPct": pct("capFirst", 0) if s.get("capFirst") is not None else None}


def persona_without_name(line: str) -> str:
    """"Darnell, 22, early career" -> "22, early career": a name the model
    never sees can't end up in a search (laptop run 1)."""
    parts = [p.strip() for p in str(line).split(",")]
    return ", ".join(parts[1:]) if len(parts) > 1 and not parts[0][:1].isdigit() else str(line)


def build_prompt(task: Dict[str, Any], style: Optional[Dict[str, Any]], k: Optional[int] = None) -> Tuple[str, str]:
    n = int(task["n"])
    k = k or n
    terse = is_terse(style)
    purpose = intent_for(task)
    if task.get("stage") == "work":  # round 40 freeze v2
        ex_w = EXAMPLES_TERSE_WORK if terse else EXAMPLES_PLAIN_WORK
        examples = "\n".join(f"- Interest: {i}: {json.dumps(q)}" for i, q in ex_w)
        prompt = PROMPT_NAMES_WORK if terse else PROMPT_PHRASES_WORK
    elif purpose:
        ex_i = EXAMPLES_TERSE_INTENT if terse else EXAMPLES_PLAIN_INTENT
        examples = "\n".join(f"- Interest: {i}. Purpose: {u}: {json.dumps(q)}" for i, u, q in ex_i)
        prompt = PROMPT_NAMES_INTENT if terse else PROMPT_PHRASES_INTENT
    else:
        ex = EXAMPLES_TERSE if terse else EXAMPLES_PLAIN
        examples = "\n".join(f"- Interest: {i}: {json.dumps(q)}" for i, q in ex)
        prompt = PROMPT_NAMES if terse else PROMPT_PHRASES
    system = prompt.format(k=k, today=time.strftime("%B %Y", time.localtime(task.get("now") or time.time())), examples=examples, **style_numbers(style))
    need, anchor = thread_need(task) if task.get("stage") == "thread" else (None, None)
    ask = terse and ask_for(task, style)
    if ask or need == "ask":
        system = system.replace(NAMES_NO_QUESTION, NAMES_ASK)
    lines = [f"Person: {persona_without_name(task['persona'])}, lives in the US.", f"Interest this sitting: {task['interest']}."]
    if purpose:
        lines.append(f"Purpose this sitting: {purpose[2] if terse else purpose[3]}.")
    stage = STAGES.get(task.get("stage") or "") or depth_stage(task.get("sittings"))
    if stage:
        lines.append(f"Where they are with it: {stage}.")
    names = [x for x in task.get("names_read_before") or [] if isinstance(x, str)][:8]
    if names:
        # Pages give current names; a small model's own are a year or two old
        # and sometimes made up (round 10).
        lines.append("Names they read on pages about it earlier (current; use some of them): " + ", ".join(names) + ".")
    lines.append(f"Don't use the general word for it on its own (\"{str(task['interest']).lower()}\").")
    taken = [x for x in task.get("taken") or [] if isinstance(x, str)][-WRITER["historyPerInterest"]:]
    if taken:
        # Personas sharing an interest wrote the same stock list (round 11:
        # "the same topic lists come back weeks later, reshuffled").
        lines.append("Other people already looked these up, so pick different things: " + "; ".join(taken) + ".")
    earlier = [x for x in task.get("earlier") or [] if isinstance(x, str)][-WRITER["historyPerInterest"]:]
    if need:  # round 65 (THREADS v2): a thread visit has one need about one anchor
        if earlier:
            lines.append("What they looked up on it before, oldest first: " + "; ".join(earlier) + ".")
        example, model = thread_example(task, need)
        lines.append(THREAD_LINES[need].format(anchor=anchor, example=example, model=model))
    elif earlier:
        lines.append("What they already looked up on this interest, oldest first (don't repeat any; go further or sideways from where they left off): " + "; ".join(earlier) + ".")
    elif not (purpose and purpose[0] in ("use", "own")) and task.get("stage") not in ("work", "thread"):  # they already use or have it; a job or a thread is not new (round 40 v2, round 63)
        lines.append("This is their first time looking into it.")
    if need == "ask":
        lines.append(THREAD_ASK_LINE.format(anchor=anchor, example=ask_example(task)))
        lines.append(f"List {k} items: {k - 1} names and one question." if terse else f"Write {k} searches, one of them that question.")
    elif ask:
        lines.append(ASK_LINE.format(example=ask_example(task)))
        lines.append(f"List {k} items: {k - 1} names and one question.")
    else:
        lines.append(f"List {k} names." if terse else f"Write {k} search{'es' if k != 1 else ''}.")
    return system, "\n".join(lines)


STAGES = {"broad": "just starting to look into it", "narrow": "comparing a few specific options", "decision": "about to decide"}
# Round 40 (WORK, extension personas.js): a sitting about the persona's job,
# on a workday in its work hours. Only the planner sends this stage, and only
# with that knob on.
STAGES["work"] = ("at work, in the middle of the job: names of the software, forms, codes, rules, suppliers or agencies "
                  "that come up in it, or a short how-to or error about one of them; nothing they would buy for themselves")
# Freeze v2 (before judging): v1's work sittings came back empty half the time
# (other sittings 30%), wandered into another field (a paralegal writing
# hospital compliance acronyms) and glued one tool to support words
# ("zendesk status", "zendesk support portal", "zendesk help center"). The
# shopping sentence and shopping examples of the prompt fought the stage line.
# Work sittings now get a work sentence and work examples, and WORK_ECHO drops
# a tool glued to a support word.
PROMPT_NAMES_WORK = PROMPT_NAMES.replace(
    "A sitting usually circles one or two specific things: the exact model, a newer version or one close rival, the site or app where people discuss or sell it, a part for it.",
    "This sitting is at work: it circles one or two things the job needs today, such as the software or site they use for it, a form, code or rule, a supplier, or one task in it.")
PROMPT_PHRASES_WORK = PROMPT_PHRASES.replace(
    "Others narrow it down: a model number, two specific products to compare, a place, or a plain question.",
    "This sitting is at work: the searches are about one or two things the job needs today, such as a form, a rule, an error in a tool they use, or how to do one task.")
EXAMPLES_TERSE_WORK = [
    ("Work as a dental hygienist", ["dentrix", "cdt codes", "cavitron"]),
    ("Work as a bookkeeper", ["quickbooks online", "form 941", "gusto"]),
    ("Work as a warehouse supervisor", ["kronos", "osha forklift", "uline"]),
]
EXAMPLES_PLAIN_WORK = [
    ("Work as a dental hygienist", ["dentrix perio chart", "cdt code for scaling and root planing", "cavitron insert types"]),
    ("Work as a bookkeeper", ["quickbooks online undo reconciliation", "form 941 due date", "gusto contractor payment"]),
    ("Work as a warehouse supervisor", ["kronos timecard approval", "osha forklift recertification", "uline pallet labels"]),
]
WORK_ECHO = re.compile(r"(?i)\s(status( page)?|support( (portal|center))?|portal|login|sign in|help( center)?|knowledge base|api( docs)?|docs|documentation|ticket(ing)?( system)?|tutorial)$")
# Round 40 candidate, run as round 56 (AFTER, extension personas.js): a storyline the persona finished
# comes back now and then. Only the app's planner sends this stage, and only
# with that knob on. Names only, as DEPTH v2 learned ("zola settings").
# Round 63 (THREADS, extension planner.js): a visit to one of the account's
# long threads, an interest the person comes back to every few weeks for
# months. Only the planner sends this stage, and only with that knob on.
STAGES["thread"] = ("something they have kept coming back to every few weeks for months: the same one or two exact things "
                    "they use or follow, looked up again for a new detail, an update, a part or the site where people discuss it; nothing new to buy")
STAGES["after"] = ("went ahead with it a while ago and lives with it now: names that come with having it, such as the exact one "
                   "they ended up with, the app, service or shop its owners use, or the brand of something made for it; never new rival brands")
# Round 65 (THREADS v2): round 63's thread visits came back empty a third of
# the time (the model looked the same thing up again and the no-repeat rule
# dropped it), wandered across rival products ("tesla model 3", "ioniq 5",
# "rivian r2", "kia ev9" in one thread), named models that don't exist
# ("dji neo 3s", "paperwhite go") and asked no questions (0 of 281 thread
# lines). Analysts believed threads that stay on one exact thing: the model
# revisited months apart, then a part for it, its app or where its owners
# talk, spelled a little differently each time. So a thread now has an
# anchor (its most-searched name so far) and each later visit has one need,
# drawn from the task's own id: look the anchor up again, one thing that goes
# with it, a plain how-to question about it, or where its owners talk. People
# re-find: up to 40% of queries look for something the same person found
# before (Teevan et al. 2007); the split below is ours.
THREAD_NEEDS = [("again", 0.3), ("next", 0.45), ("ask", 0.15), ("owners", 0.1)]
THREAD_AGAIN_ANCHOR = 0.6  # a re-visit looks up the anchor itself, else another of the thread's earlier searches
# Freeze v4 (round 65's first writes, before judging): the anchor was often a
# site or an app ("reddit", "strava", "tesla owners") and the small model
# echoed it, so whole threads were one name 9-15 times. Now the anchor must be
# a product (two or more words, no site, app or forum word; v5: one word when
# no two-word name came, as v4 left half the visits of two draws empty
# for a user who types one word), one name comes
# back at most until it is a third of the thread's searches, a search naming
# the anchor gets a looser made-up-name floor (the anchor is known real), and
# a visit with nothing usable stays empty rather than repeat. Ours.
THREAD_REPEAT_SHARE = 0.34
THREAD_MIN_LOGPROB = -3.0
NOT_A_PRODUCT = re.compile(r"(?i)\b(app|apps|owners?|forums?|community|support|help|reddit|subreddit|login|account|club|site|website|store|shop|deals?)\b|\.(com|org|net|io)\b")
THREAD_EXAMPLES = {"first": ["kindle paperwhite", "traxxas slash", "weber spirit grill"],
                   "next": ["paperwhite case", "kindle app", "slash tires", "traxxas link app", "spirit grill cover", "weber igrill"]}
THREAD_LINES = {
    "first": ("This is the first time it comes up: they look up the exact product they own or use for it, by brand and model "
              "(like \"{example}\"), not a site, a forum or an app."),
    "next": ("The one exact thing they keep coming back to: {anchor}. This time they look up one thing that goes with it, not {anchor} itself: "
             "a part, accessory or add-on made for it, its app, or an update for it (like \"{example}\" for a {model}). No rival products."),
    "again": ("The one exact thing they keep coming back to: {anchor}. This time they look up one thing that goes with it, not {anchor} itself: "
              "a part, accessory or add-on made for it, or its app (like \"{example}\" for a {model}). No rival products."),
    "ask": "The one exact thing they keep coming back to: {anchor}. This time they ask how to do something with it or fix a problem with it.",
    "owners": ("The one exact thing they keep coming back to: {anchor}. This time they look for where its owners talk about it "
               "or get help: a forum, a subreddit or the maker's own site for it."),
}
THREAD_ASK_LINE = ("One item is a question they typed in plain words, the way they would ask a friend, about {anchor}: "
                   "a problem with it, a setting, or how to do one step (like \"{example}\").")


def product_like(q: str) -> bool:
    """A product name a thread can follow: two or more words, not a question,
    no site, app or forum word ("kindle paperwhite", "dji avata 2"; not
    "reddit", "tesla app", "dji.com")."""
    q = " ".join(str(q).split())
    return len(q.split()) >= 2 and not QUESTION.match(q.lower()) and not NOT_A_PRODUCT.search(q)


def thread_name(q: str) -> bool:
    """A name a thread can start on: not a question, no site, app or forum
    word. One word is enough for a user who types one word ("neovim",
    "traxxas"); freeze v5, after v4's two-word rule left threads empty."""
    q = " ".join(str(q).split())
    return bool(q) and not QUESTION.match(q.lower()) and not NOT_A_PRODUCT.search(q)


def thread_anchor(earlier: List[str]) -> Optional[str]:
    """The one exact thing a long thread keeps coming back to: its first
    search that names a product, else its first plain name (freeze v4: not
    its most-searched name, which could be a site)."""
    names = [" ".join(e.split()) for e in earlier if isinstance(e, str) and thread_name(e)]
    return next((q for q in names if product_like(q)), names[0] if names else None)


def can_repeat(q: str, earlier: List[str]) -> bool:
    """Whether a thread may look `q` up again: until it makes up a third of
    the thread's searches so far (twice at least)."""
    low = " ".join(str(q).split()).lower()
    seen = sum(1 for e in earlier if " ".join(str(e).split()).lower() == low)
    return seen < max(2, round(THREAD_REPEAT_SHARE * len(earlier)))


def thread_again(task: Dict[str, Any], anchor: str) -> Optional[str]:
    """What a re-visit looks up again: the anchor most of the time, else one of
    the thread's other earlier searches (a part, its app), so a year of visits
    doesn't repeat one name over and over; None when nothing may come back.
    Drawn from the task's own id."""
    earlier = [x for x in task.get("earlier") or [] if isinstance(x, str)]
    others: List[str] = []
    for e in earlier:
        q = " ".join(e.split())
        if q and q.lower() != anchor.lower() and not QUESTION.match(q.lower()) and q.lower() not in {o.lower() for o in others}:
            others.append(q)
    r = random.Random(f"again|{task.get('id')}|{task.get('persona')}|{task.get('interest')}")
    first = r.choice(others) if others and r.random() >= THREAD_AGAIN_ANCHOR else " ".join(anchor.split())
    for q in [first, " ".join(anchor.split()), *r.sample(others, len(others))]:
        if can_repeat(q, earlier):
            return q
    return None


def thread_need(task: Dict[str, Any]) -> Tuple[str, Optional[str]]:
    """(need, anchor) of a thread visit (stage "thread"): "first" until the
    thread has an anchor, then one of THREAD_NEEDS drawn from the task's own
    id, so a retried task keeps its choice. A re-visit with nothing that may
    come back again looks up something new instead."""
    anchor = thread_anchor([x for x in task.get("earlier") or [] if isinstance(x, str)])
    if not anchor:
        return "first", None
    r = random.Random(f"thread|{task.get('id')}|{task.get('persona')}|{task.get('interest')}").random()
    need = THREAD_NEEDS[-1][0]
    for name, w in THREAD_NEEDS:
        if r < w:
            need = name
            break
        r -= w
    if need == "again" and not task.get("thread_again") and thread_again(task, anchor) is None:
        need = "next"
    return need, anchor


def thread_example(task: Dict[str, Any], need: str) -> Tuple[str, str]:
    """(example, its product) shown to a thread visit, drawn from the task's id."""
    r = random.Random(f"threadex|{task.get('id')}|{task.get('persona')}|{task.get('interest')}")
    if need == "first":
        return r.choice(THREAD_EXAMPLES["first"]), ""
    i = r.randrange(len(THREAD_EXAMPLES["next"]))
    return THREAD_EXAMPLES["next"][i], THREAD_EXAMPLES["first"][i // 2]


def thread_words(text: str) -> set:
    return {w for w in re.findall(r"[a-z0-9]+", text.lower()) if len(w) >= 3 or any(c.isdigit() for c in w)}


def off_thread(low: str, anchor: str, known: set) -> bool:
    """Round 65 (THREADS v2): a later thread search must name the anchor (one
    of its words), and any model number or version in it must be one the
    thread already searched: "dji neo 3s" after "dji neo", "strava" in an
    e-reader thread, a rival "dji mini 4 pro" read on a page."""
    words = thread_words(low)
    if not words & thread_words(anchor):
        return True
    return any(any(c.isdigit() for c in w) and w not in known and not YEAR.fullmatch(w) for w in words)


# Round 68 (THREADS v3, research; bench --thread-plans): the model writes a
# thread's whole plan in one call at its first visit, and each visit takes
# the next searches from it. Round 67's ceiling test had a much stronger
# model write threads that way, from a short brief, and masking moved for
# the first time since round 43 (6 of 8, rank AUC 0.37 against 0.67).
# Written visit by visit (rounds 63-65), the small model asked for "one more
# search about X" mostly repeated X, and a third to a half of the visits came
# back empty. A plan seen whole can develop the way an owner's searches do:
# the thing, then its parts, its app, a problem, where owners get help.
# The brief's shares are ours (research register, thread-plan).
# Freeze v3 (after round 68): judges read the on-device plans as a template,
# every follow-up the full product name plus a plain word ("... battery",
# "... app", "... case"). The worked example taught exactly that. Round 67's
# strong model named the things around the product by their own names (an
# app, a plugin, an accessory's brand), and came back to the thing often by a
# shorter name. The example now does that too, on an espresso machine: coffee
# is not a thread topic (THREAD_TOPICS), so the example can't be copied into a
# thread, and any copied search is dropped anyway.
PROMPT_THREAD_PLAN = """You recall, in order, what one person typed into Google about one thing they own, over many months.

They own or use ONE exact thing: a specific product, model or tool. They come back to it every few weeks. Owners look up:
- the thing again now and then, often by a shorter name for it; any other search they type only once
- the things around it, by their own names: an accessory or part by its brand or model, its app if it has one, a program or add-on it works with
- a problem with it, now and then typed as a plain question the way people type (about one search in seven)
- where its owners talk or get help (its subreddit, a forum, the support page), once in a while
- late on, rarely, a newer version of the same thing
Most searches are NOT the thing's full name plus a word. They never shop around rival brands. Use only real names that exist; if unsure of an exact model, use the brand and product line.
The thing is never their phone or computer, or a watch that only works with one brand of phone. For a software or skill topic it is a program, tool or service they use.

How they type: on average {meanWords} words a search, {oneWordPct}% are a single word or name, {lowerPct}% all lowercase, no punctuation.

Example, someone with an espresso machine, over ten months:
{example}

Answer as JSON: {{"thing": the exact thing, "searches": the searches in order}}."""
# Thread writer v7 (knob WRITER["threadV7"], after rounds 89-90). The v1
# judges that failed one-household pages flagged the threads for questions
# asked before buying coming after the ones owners ask (a watch's glass
# options after its battery saver, "new" irons after a shaft swap), and for
# model numbers that don't exist, repeated word for word; the threat map
# added that every fake thread starting after install with a purchase story
# matches a tool started on that day, where a person's owned things predate
# it. So the plan starts with the thing already owned for a while: no
# shopping, no comparing before buying, no first set-up. A model or part code
# (letters and digits mixed, 4+ characters) may appear only when it is in the
# thing's own name or among the names read about it; a thing whose name has a
# code no page showed counts as unsure and is asked for again (THREAD_THING_TRIES).
PROMPT_THREAD_PLAN_V7 = """You recall, in order, what one person typed into Google about one thing they own, over many months.

They own or use ONE exact thing: a specific product, model or tool. They have had it a while before these searches start, so they never shop for it, compare it before buying, or set it up for the first time. They come back to it every few weeks. Owners look up:
- the thing again now and then, often by a shorter name for it; any other search they type only once
- the things around it, by their own names: an accessory or part by its brand, its app if it has one, a program or add-on it works with
- upkeep and a problem with it, now and then typed as a plain question the way people type (about one search in seven)
- where its owners talk or get help (its subreddit, a forum, the support page), once in a while
- late on, rarely, a newer version of the same thing
Most searches are NOT the thing's full name plus a word. They never shop around rival brands. Use only real names that exist. Name a product by its line or family ("kindle paperwhite", "rav4") unless you are sure of the exact model; never make up a model number or part code.
The thing is never their phone or computer, or a watch that only works with one brand of phone. For a software or skill topic it is a program, tool or service they use.

How they type: on average {meanWords} words a search, {oneWordPct}% are a single word or name, {lowerPct}% all lowercase, no punctuation.

Example, someone who has had an espresso machine for a year, over ten months:
{example}

Answer as JSON: {{"thing": the exact thing, "searches": the searches in order}}."""
PLAN_CODE = re.compile(r"(?i)(?<![a-z0-9])(?=[a-z0-9-]*\d)(?=[a-z0-9-]*[a-z])[a-z0-9]+(?:-[a-z0-9]+)*(?![a-z0-9])")
PLAN_CODE_MIN = 4


def plan_codes(text: Any) -> set:
    """Thread writer v7: the model or part codes in a text (letters and digits mixed, PLAN_CODE_MIN+ characters)."""
    return {m.group(0).lower() for m in PLAN_CODE.finditer(str(text or "")) if len(m.group(0)) >= PLAN_CODE_MIN}


THREAD_PLAN_EXAMPLE = {"thing": "breville bambino plus", "searches": ["breville bambino plus", "baratza encore esp", "bambino plus", "normcore tamper",
                                                                       "lavazza super crema", "breville bambino plus", "bambino plus steam wand",
                                                                       "how to descale breville bambino", "espresso reddit", "bambino plus",
                                                                       "breville barista express"]}
THREAD_PLAN_QUESTIONS = 7  # at most one plain question per this many searches (ours, from round 67's brief: one every 6-8 visits)
# Freeze v2 (round 68's plans, before judging): the small model looped through
# its own follow-ups ("... app login" three times, a five-search run written
# twice). In round 67's threads only the thing itself came back often; any
# other search came back at most once or twice (an app, the brand's short
# name). So a search other than the thing is kept at most this many times,
# and never twice in a row (the model also wrote each follow-up twice running).
THREAD_PLAN_OTHER_MAX = 1  # freeze v4: 1 (was 2), see below
# Freeze v4 (after round 72, a fix). With more visits per thread the 9B's
# plans became the strict judges' main tell on user B: 147 of 156 thread
# lines picked out in the three failures, for the thing's name typed word for
# word again and again, the same follow-ups coming back months apart, long
# keyword-stuffed searches at a thread's end, and things that don't exist.
# The model looped once asked for more than about a dozen searches (the
# schema made it write exactly that many) and its continuations copied the
# list back. Now: the first call writes at most THREAD_PLAN_FIRST searches,
# continuations ask for new ones only; the thing (or a shorter name made of
# its words) comes back until repeats are THREAD_PLAN_REPEAT_SHARE of the
# thread, never twice running; any other search is kept once; a search with
# more than THREAD_PLAN_MAX_WORDS words that is not a question, or with a
# word typed twice ("microbit v2 microbit v2 ..."), is dropped; a thing whose
# name the model wrote with a token below THREAD_THING_MIN_LOGPROB (the
# invented ones of rounds 71-72
# were at -2.2 to -3.2, the real ones mostly above -2) is asked for again, up
# to THREAD_THING_TRIES answers, keeping the surest. When a plan is shorter
# than its visits need, each visit takes its share of it, so a thread stays
# as long and gets thinner instead of stopping early. Numbers ours.
THREAD_PLAN_FIRST = 12
THREAD_PLAN_REPEAT_SHARE = 0.2
THREAD_PLAN_MAX_WORDS = 6
THREAD_THING_MIN_LOGPROB = -2.0
THREAD_THING_TRIES = 3
# Freeze v5 (after rounds 73-74, PM6): judges also flagged years typed after
# a model and the same templates on every thread ("X reddit", "X vs Y"). A
# search with a year the thing's own name doesn't have is dropped, and a
# thread keeps one "vs" search and one forum search at most. Ours.
PLAN_YEAR = re.compile(r"\b(?:19|20)\d\d\b")
PLAN_ONCE = (re.compile(r"(?i)\bvs\.?(?!\S)|\bversus\b"), re.compile(r"(?i)\b(?:sub)?reddit\b|\bforums?\b|\br/"))
PLAN_SMALL_WORDS = {"the", "and", "for", "how", "with", "you", "your", "can", "does", "not", "are", "what", "why", "when", "from"}
# Freeze v6 (after round 80, rounds 80-81 and decision log entry 41). On user
# A's draw 9 two things gave the threads away. (1) One thread's thing was a
# computer that the rest of the history contradicts: a thread about the
# person's own phone or computer claims their main device, which their real
# searches show (that thread was picked out in full in 8 of 8 strict views
# where it appeared, in any round). The thing is now never a phone, a
# computer or a watch tied to one brand of phone; an answer that names one is
# asked for again like an invented thing (MAIN_DEVICE; our list), and with
# none left the thread gets no plan. (2) The plans had become "full model name
# + one word" on 95-98% of lines (round 70: 80%, the oracle threads of round
# 67: 60%), and judges who saw that form swept every thread. Now a name of 2+
# words is kept whole with other words on at most one in THREAD_PLAN_FULL_EVERY
# of the searches the model wrote (else the thread's own shorter name, when the
# model used one, else dropped), lines naming the thing with other words are
# kept for at most THREAD_PLAN_ASPECT_SHARE of the searches the model wrote, and
# a follow-up word another live thread of the account already used is dropped.
# Both caps count every search the model wrote, as round 81's filter did:
# counting only the kept ones stalled a plan of such lines at about 5 searches
# (the first VM plans, caught before judging). Swapping the computer thread or
# re-filtering the plans this way each took draw 9 from 0 of 4 to 4 of 4
# analysts masked (round 81). Numbers ours.
THREAD_PLAN_FULL_EVERY = 3
THREAD_PLAN_ASPECT_SHARE = 0.4
MAIN_DEVICE = re.compile(r"(?i)\b(?:i ?phone|macbook|imac|mac (?:mini|studio|pro)|pixel \d+\w*|pixel fold|galaxy (?:s|z|a|note) ?\d+\w*|galaxy (?:z )?(?:fold|flip)|oneplus|"
                         r"moto(?:rola)? [a-z]?\d+\w*|surface (?:pro|laptop|book)|thinkpad|ideapad|dell xps|xps \d+|inspiron|latitude \d+|hp (?:spectre|envy|pavilion|elitebook)|"
                         r"zenbook|vivobook|chromebook|alienware|apple watch|galaxy watch|pixel watch)\b")


def _words_in(seq: List[str], words: List[str]) -> bool:
    """seq appears in words as a run of whole words."""
    k = len(seq)
    return k > 0 and any(words[i:i + k] == seq for i in range(len(words) - k + 1))


def thing_alias(own: Optional[str], items: List[Any]) -> Optional[str]:
    """Freeze v6: the shorter name the model itself used for the thing: the
    run of the thing's words (shorter than the whole name, with a letter in
    it) found most often in searches that don't carry the whole name; ties go
    to the longer run. None when it used none."""
    tw = (own or "").lower().split()
    if len(tw) < 2:
        return None
    lines = [q.lower().split() for q in items if isinstance(q, str)]
    lines = [w for w in lines if not _words_in(tw, w)]
    best, best_key = None, (0, 0)
    for a in range(len(tw)):
        for b in range(a + 1, len(tw) + 1):
            run = tw[a:b]
            if len(run) == len(tw) or not any(c.isalpha() for c in "".join(run)) or len(" ".join(run)) < 3:
                continue
            n = sum(1 for w in lines if _words_in(run, w))
            if n and (n, len(run)) > best_key:
                best, best_key = " ".join(run), (n, len(run))
    return best


def plan_aspect(q: str, own: Optional[str], alias: Optional[str]) -> Optional[frozenset]:
    """The follow-up words of a search that names the thing (its whole name
    or its shorter one) with other words; None for any other search."""
    words = q.lower().rstrip("?").split()
    names = [n.split() for n in (own, alias) if n]
    if not any(_words_in(n, words) for n in names):
        return None
    thing_words = {w for n in names for w in n}
    rest = frozenset(w for w in words if w not in thing_words and w not in PLAN_SMALL_WORDS and len(w) > 2)
    return rest or None


def taken_aspects(others: Optional[List[Dict[str, Any]]]) -> set:
    """Freeze v6: the follow-up words other live threads of the account
    already used (others: [{"thing", "searches"}])."""
    out: set = set()
    for o in others or []:
        own = str(o.get("thing") or "").strip().lower() or None
        qs = [q for q in o.get("searches") or [] if isinstance(q, str)]
        alias = thing_alias(own, qs)
        for q in qs:
            a = plan_aspect(q, own, alias)
            if a:
                out.add(a)
    return out


def thread_plan_prompt(visits: List[Dict[str, Any]], style: Optional[Dict[str, Any]]) -> Tuple[str, str, int]:
    """visits: one thread's skeleton tasks in date order (stage "thread"). ->
    (system, user, searches to write)."""
    n = sum(int(v.get("n") or 1) for v in visits)
    system = (PROMPT_THREAD_PLAN_V7 if WRITER["threadV7"] else PROMPT_THREAD_PLAN).format(example=json.dumps(THREAD_PLAN_EXAMPLE), **style_numbers(style))
    first = visits[0]
    months = [str(v.get("month") or "") for v in visits if v.get("month")]
    span = lambda m: time.strftime("%B %Y", time.strptime(m, "%Y-%m"))  # noqa: E731
    lines = [f"Person: {persona_without_name(first['persona'])}, lives in the US.", f"What it is about: {first['interest']}."]
    names = [x for x in first.get("names_read_before") or [] if isinstance(x, str)][:8]
    if names:
        lines.append("Names they read on pages about it before (current; their thing is probably one of these): " + ", ".join(names) + ".")
    if months:
        when = f"in {span(months[0])}" if months[0] == months[-1] else f"from {span(months[0])} to {span(months[-1])}"
        lines.append(f"They come back to it {'once' if len(visits) == 1 else f'{len(visits)} times'}, {when}.")
    k = min(n, THREAD_PLAN_FIRST)
    lines.append(f"Write {k} searches in order, the first one the name of the thing." if k == n else
                 f"Write their first {k} searches, in order, the first one the name of the thing.")
    return system, "\n".join(lines), n


def thread_plan_schema(n: int) -> Dict[str, Any]:
    item = schema_for(1)["items"]
    return {"type": "object", "properties": {"thing": item, "searches": {"type": "array", "items": item, "minItems": n, "maxItems": n}},
            "required": ["thing", "searches"]}


def _plan_items(text: str) -> Tuple[Optional[str], List[Any]]:
    """A plan answer -> (thing, searches as written)."""
    text = THINK.sub("", text).strip()
    try:
        obj, _ = json.JSONDecoder().raw_decode(text)
        return obj.get("thing"), obj.get("searches") or []
    except (ValueError, AttributeError):  # cut off by the token limit: keep the complete strings
        strs = [json.loads('"' + m.group(1) + '"') for m in STRINGS.finditer(text)]
        strs = [x for x in strs if x not in ("thing", "searches")]
        return (strs[0], strs[1:]) if strs else (None, [])


def keep_plan(items: List[Any], n: int, own: Optional[str], others: Optional[List[Dict[str, Any]]] = None, dropped: int = 0,
              names: Optional[List[str]] = None) -> List[str]:
    """The searches of a plan that are kept, in order (see parse_thread_plan).
    Kept searches pass again unchanged, so a continuation is filtered by
    running this over the kept searches plus the new ones. others: the
    account's other live threads ({"thing", "searches"}; freeze v6).
    dropped: searches the model wrote earlier that were not kept, so freeze
    v6's caps count every search the model wrote, as on the first pass
    (plan_dropped gives the count after a call). names: the names read
    about the thing (thread writer v7: the only codes allowed besides the
    thing's own)."""
    example = set(THREAD_PLAN_EXAMPLE["searches"])
    allowed_codes = plan_codes(own) | {c for x in names or [] for c in plan_codes(x)}
    kept: List[str] = []
    seen: Dict[str, int] = {}
    repeats = asked = full = aspects = 0
    own_words = set((own or "").split())
    own_seq = (own or "").split()
    alias = thing_alias(own, items)
    taken = taken_aspects(others)
    pos = dropped - 1
    for q in items:
        if not isinstance(q, str):
            continue
        # Freeze v6 (fix before judging): the caps count against every search the model
        # wrote, not the ones kept, or a plan of "thing + word" lines stalls at about 5.
        pos += 1
        q = " ".join(q.split())
        full_line = len(own_seq) > 1 and _words_in(own_seq, q.lower().split()) and len(q.split()) > len(own_seq)
        if full_line and full >= 1 + pos / THREAD_PLAN_FULL_EVERY:
            # Freeze v6: the whole name with other words on at most one line in THREAD_PLAN_FULL_EVERY.
            if not alias:
                continue
            w = q.split()
            i = next(i for i in range(len(w) - len(own_seq) + 1) if [x.lower() for x in w[i:i + len(own_seq)]] == own_seq)
            q, full_line = " ".join(w[:i] + alias.split() + w[i + len(own_seq):]), False
        low = q.lower().rstrip("?")
        if not q or low in example or BANNED.search(q) or NOT_US.search(q) or len(q.split()) > WRITER["maxWords"]:
            continue
        question = bool(QUESTION.match(q) or q.endswith("?"))
        words = low.split()
        content = [w for w in words if len(w) > 2 and w not in PLAN_SMALL_WORDS]
        if (len(words) > THREAD_PLAN_MAX_WORDS and not question) or len(set(content)) < len(content):
            continue
        if set(PLAN_YEAR.findall(low)) - set(PLAN_YEAR.findall((own or "").lower())):
            continue
        if WRITER["threadV7"] and plan_codes(low) - allowed_codes:
            continue  # thread writer v7: a model or part code no page showed
        if any(pat.search(q) and any(pat.search(k) for k in kept) for pat in PLAN_ONCE):
            continue
        if low in seen:
            thing_like = bool(own_words) and set(words) <= own_words
            if not thing_like and seen[low] >= THREAD_PLAN_OTHER_MAX:
                continue
            if repeats + 1 > THREAD_PLAN_REPEAT_SHARE * n or kept[-1].lower().rstrip("?") == low:
                continue
            repeats += 1
        aspect = plan_aspect(q, own, alias)
        if aspect is not None and low not in seen:
            # Freeze v6: "thing + word" lines stay under THREAD_PLAN_ASPECT_SHARE of the plan, each word new to the account's live threads.
            if aspects >= 1 + THREAD_PLAN_ASPECT_SHARE * pos or aspect in taken:
                continue
        if question:
            if asked + 1 > max(1, n // THREAD_PLAN_QUESTIONS):
                continue
            asked += 1
        if aspect is not None and low not in seen:
            aspects += 1
        full += 1 if full_line else 0
        seen[low] = seen.get(low, 0) + 1
        kept.append(q)
        if len(kept) == n:
            break
    return kept


def plan_dropped(items: List[Any], kept: List[str], dropped: int = 0) -> int:
    """Searches the model has written for a plan that were not kept, for keep_plan's next call."""
    return dropped + max(0, sum(1 for q in items if isinstance(q, str)) - len(kept))


def parse_thread_plan(text: str, n: int, others: Optional[List[Dict[str, Any]]] = None) -> Tuple[Optional[str], List[str]]:
    """The model's plan -> (thing, kept searches in order). Drops what the
    other writers drop (sites, operators, non-US names), the example's own
    searches, repeats past a third of the plan and questions past one in
    THREAD_PLAN_QUESTIONS."""
    thing, items = _plan_items(text)
    own = thing.strip().lower() if isinstance(thing, str) else None
    return (thing.strip() if isinstance(thing, str) and thing.strip() else None), keep_plan(items, n, own, others)


def visit_share(want: int, ratio: float, carry: float) -> Tuple[int, float]:
    """Freeze v4: how many of a short plan's searches a visit that wants
    `want` takes, at the plan's `ratio` of searches to searches needed, with
    the fraction left over from earlier visits (0.5 at the first visit).
    -> (count, carry). The same arithmetic as the extension's takeVisit."""
    if ratio >= 1:
        return want, carry
    x = want * ratio + carry
    k = math.floor(x + 1e-9)
    return k, x - k


def split_thread_plan(visits: List[Dict[str, Any]], plan: List[str], thing: Optional[str], planned: Optional[int] = None) -> Dict[Any, List[str]]:
    """Each visit takes its next searches from the plan, in order (freeze v4:
    its share of them when the plan is short). When the plan runs out, a
    visit looks the thing up again while repeats stay under
    THREAD_PLAN_REPEAT_SHARE of the thread, else it stays empty (a visit
    with nothing usable, as in round 65). `planned`: the searches the plan
    was asked for when that differs from these visits' (the app sizes a plan
    on the visits it expects; extension threads.js threadPlan)."""
    out: Dict[Any, List[str]] = {}
    rest = list(plan)
    done: List[str] = []
    n = sum(int(v.get("n") or 1) for v in visits) if planned is None else max(int(planned), len(plan))
    ratio, carry = (len(plan) / n if n else 1.0), 0.5  # rounded half up, so the searches spread evenly
    repeats = sum(1 for i, x in enumerate(plan) if x.lower() in (y.lower() for y in plan[:i]))
    for v in visits:
        qs: List[str] = []
        k, carry = visit_share(int(v.get("n") or 1), ratio, carry)
        for _ in range(k):
            if rest:
                qs.append(rest.pop(0))
            elif thing and thing not in qs:
                again = thing.lower() in (x.lower() for x in done)
                if again and repeats + 1 > THREAD_PLAN_REPEAT_SHARE * n:
                    break
                repeats += 1 if again else 0
                qs.append(thing)
        done.extend(qs)
        out[v["id"]] = qs
    return out


# Round 72 (after round 71, a fix): on long threads the 9B model ran out of
# new searches after about ten and wrote the thing's name over and over
# ("yaktrax kayak" 13 times of 13, "keychron q1" 16 times of 25), so the
# repeat rules cut the plan short and up to half of a year's visits came back
# empty (user B draw 7: 19 of 42). When a plan comes back short, the model is
# asked for the next searches, at most THREAD_PLAN_PART at a time and at most
# THREAD_PLAN_MORE times, shown the kept searches so far. The same rules keep
# or drop what it writes. Numbers ours.
THREAD_PLAN_PART = 10
THREAD_PLAN_MORE = 3  # freeze v4: 3 (was 2), as the first call now writes at most THREAD_PLAN_FIRST


def thread_plan_more_prompt(user: str, kept: List[str], m: int) -> str:
    """The first call's user text with its last line (how many to write)
    replaced by the searches so far and how many more to write."""
    lines = user.split("\n")[:-1]
    lines.append("Their searches about it so far, in order: " + ", ".join(kept) + ".")
    lines.append(f"Write their next {m} searches, in order, later on: new searches, none of the ones above again; mostly the things around it by their own names "
                 "and now and then a problem; the thing itself only once in a while.")
    return "\n".join(lines)


def plan_thread(server: Any, visits: List[Dict[str, Any]], style: Optional[Dict[str, Any]],
                others: Optional[List[Dict[str, Any]]] = None) -> Tuple[Optional[str], List[str], str, Dict[str, Any]]:
    """Round 68: one model call writes a thread's searches for all its visits
    (round 72: and up to THREAD_PLAN_MORE calls more when it comes back
    short). others: the account's other live threads (freeze v6). -> (thing,
    plan, first answer, timings with scores, first, more)."""
    system, user, n = thread_plan_prompt(visits, style)
    k0 = min(n, THREAD_PLAN_FIRST)
    names = [x for x in (visits[0].get("names_read_before") or []) if isinstance(x, str)] if visits else []
    read_codes = {c for x in names for c in plan_codes(x)}
    tm: Dict[str, Any] = {}

    def add(tm2: Optional[Dict[str, Any]]) -> None:
        for key in ("predicted_n", "predicted_ms", "prompt_n", "prompt_ms"):
            if key in (tm2 or {}):
                tm[key] = tm.get(key, 0) + tm2[key]

    def sure(sc: Dict[str, float], name: Any) -> float:
        if isinstance(name, str) and MAIN_DEVICE.search(name):
            return -100.0  # freeze v6: never the person's own phone or computer
        low = {str(a).lower(): b for a, b in sc.items()}
        score = low.get(str(name).strip().lower(), 0.0) if isinstance(name, str) and name.strip() else -99.0
        if WRITER["threadV7"] and plan_codes(name) - read_codes:
            score = min(score, THREAD_THING_MIN_LOGPROB) - 1.0  # v7: a code no page showed counts as unsure, so it is asked again
        return score

    answers: List[Tuple[str, Dict[str, float]]] = []
    for t in range(THREAD_THING_TRIES):
        text_t, tm_t = server.chat(system, user, thread_plan_schema(k0), max_tokens=24 + 14 * k0, temperature=0.3 if t else None)
        add(tm_t)
        answers.append((text_t, dict(getattr(server, "last_scores", {}) or {})))
        if sure(answers[-1][1], _plan_items(text_t)[0]) >= THREAD_THING_MIN_LOGPROB:
            break
    best = max(range(len(answers)), key=lambda i: sure(answers[i][1], _plan_items(answers[i][0])[0]))
    text, scores = answers[best]
    thing, items = _plan_items(text)
    if isinstance(thing, str) and MAIN_DEVICE.search(thing):
        thing, items = None, []  # every answer named a main device: the thread gets no plan
    own = thing.strip().lower() if isinstance(thing, str) else None
    thing = thing.strip() if isinstance(thing, str) and thing.strip() else None
    plan = keep_plan(items, n, own, others, 0, names)
    dropped = plan_dropped(items, plan)
    first, more, more_scores = len(plan), [], []
    for _ in range(THREAD_PLAN_MORE):
        m = min(n - len(plan), THREAD_PLAN_PART)
        if m <= 0 or not plan:
            break
        t2, tm2 = server.chat(system, thread_plan_more_prompt(user, plan, m), thread_plan_schema(m), max_tokens=24 + 14 * m)
        add(tm2)
        more.append(t2)
        more_scores.append(dict(getattr(server, "last_scores", {}) or {}))
        offered = plan + list(_plan_items(t2)[1])
        grown = keep_plan(offered, n, own, others, dropped, names)
        dropped = plan_dropped(offered, grown, dropped)
        if len(grown) == len(plan):
            break
        plan = grown
    return thing, plan, answers[0][0], dict(tm, scores=answers[0][1], thing=thing, planned=len(plan), plan=list(plan), first=first, more=more, more_scores=more_scores,
                                         tries=[a for a, _ in answers[1:]], try_scores=[b for _, b in answers[1:]], chosen=best)


def write_thread_plan(server: Any, visits: List[Dict[str, Any]], style: Optional[Dict[str, Any]],
                      others: Optional[List[Dict[str, Any]]] = None) -> Tuple[Dict[Any, List[str]], str, Dict[str, Any]]:
    """The bench: a thread's plan, split across its visits."""
    thing, plan, text, tm = plan_thread(server, visits, style, others)
    return split_thread_plan(visits, plan, thing), text, tm


# Round 36: analyst judges trusted interests that get more specific over the
# months ("roth ira" then "roth ira calculator") and set aside persona topics
# that rotate through competing brands without going deeper (rounds 33-34).
# Real search narrows as a task goes on (Kuhlthau 1991: exploration, then a
# focus, then collecting on it); after a purchase people look up the thing they
# own (Court et al. 2009: the "enjoy" phase of the decision journey). The
# sitting counts are our assumption. (min earlier sittings, stage text)
# Freeze v2 (before judging): v1 named generic words ("parts", "settings",
# "support") and the model glued them to names ("zola settings", "kobo
# support"): name-plus-word searches went from 1.3% to 5.7%, a templated look
# judges already named (round 35). The stages now ask for names only, and
# DEPTH_ECHO drops what still slips through while the knob is on.
DEPTH = [
    (1, "still getting to know it: the best-known names in it"),
    (4, "has picked one or two exact things and keeps coming back to them: the exact model or version, at most one close rival, the shop or site that sells it"),
    (9, "already owns or uses one exact thing and keeps coming back to it: the name of a newer or older version, the brand of something made for it, or the name of the site, app or shop its owners use; never new rival brands"),
]
DEPTH_ECHO = re.compile(r"(?i)\s(parts|accessories|add-?ons|settings|support|problems?|fix(es)?|forums?|community|owners|help)$")


def arc_label_patterns() -> List["re.Pattern[str]"]:
    """Bench only: storyline labels from the extension's arcs.json, so --depth
    leaves storylines alone as the app does (they carry their own stage)."""
    f = Path(__file__).resolve().parents[2] / "extension" / "data" / "arcs.json"
    try:
        arcs = json.loads(f.read_text())["arcs"]
    except (OSError, ValueError, KeyError, TypeError):
        return []
    return [re.compile("^" + re.sub(r"\\\{[A-Za-z0-9_]+\\\}", ".+", re.escape(a["label"])) + "$") for a in arcs if isinstance(a, dict) and a.get("label")]


def depth_stage(sittings: Any) -> Optional[str]:
    """The stage of an interest after this many earlier sittings, or None."""
    if not WRITER["depthStages"] or isinstance(sittings, bool) or not isinstance(sittings, int):
        return None
    out = None
    for least, text in DEPTH:
        if sittings >= least:
            out = text
    return out


def intent_for(task: Dict[str, Any]) -> Optional[Tuple[str, float, str, str]]:
    """The purpose of an interest sitting (INTENTS), or None: knob off, or a
    storyline (it has a stage of its own, or the bench marked it). Drawn from
    the task's own id, so a retried task keeps its purpose."""
    if not WRITER["intents"] or task.get("stage") or task.get("arc"):
        return None
    rng = random.Random(f"intent|{task.get('id')}|{task.get('persona')}|{task.get('interest')}")
    x = rng.random() * sum(w for _, w, _, _ in INTENTS)
    for it in INTENTS:
        x -= it[1]
        if x < 0:
            return it
    return INTENTS[-1]


def is_terse(style: Optional[Dict[str, Any]]) -> bool:
    return style_numbers(style)["meanWords"] < TERSE_WORDS


def question_target(style: Optional[Dict[str, Any]]) -> float:
    """Share of searches that should be questions (ASK): the blended target
    the extension sends, else the style's own question share."""
    s = style or {}
    try:
        return max(0.0, min(1.0, float(s.get("questionTarget", s.get("question")) or 0)))
    except (TypeError, ValueError):
        return 0.0


def ask_for(task: Dict[str, Any], style: Optional[Dict[str, Any]]) -> bool:
    """Whether this sitting asks one plain question (ASK): knob on, a terse
    user, and a draw from the task's own id at (question target) x (searches
    in the sitting), so a retried task keeps its choice."""
    if not WRITER["ask"] or not is_terse(style):
        return False
    try:
        n = int(task.get("n", 1))
    except (TypeError, ValueError):
        n = 1
    rng = random.Random(f"ask|{task.get('id')}|{task.get('persona')}|{task.get('interest')}")
    return rng.random() < min(1.0, question_target(style) * max(1, n))


def ask_example(task: Dict[str, Any]) -> str:
    """The example question an asking sitting is shown (freeze v2): one form
    per sitting, drawn from the task's own id."""
    return random.Random(f"askform|{task.get('id')}|{task.get('persona')}|{task.get('interest')}").choice(ASK_EXAMPLES)


def schema_for(n: int) -> Dict[str, Any]:
    # Plain ASCII only (run 3: the model slipped into Chinese) and no URL,
    # operator or quote characters.
    return {"type": "array", "items": {"type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9 .,'&+-]{0," + str(WRITER["maxChars"] - 2) + "}[?]?$"},
            "minItems": n, "maxItems": n}


THINK = re.compile(r"<think>.*?</think>", re.S)
STRINGS = re.compile(r'"((?:[^"\\]|\\.)*)"')


def _items(text: str) -> List[Any]:
    text = THINK.sub("", text).strip()
    try:
        # The first array only: the model sometimes writes a second one after
        # it (run 9: 4 answers), and the confidence scores belong to the first.
        items, _ = json.JSONDecoder().raw_decode(text)
        if not isinstance(items, list):
            return []
        return [] if degenerate(items) else items
    except ValueError:
        # A reply cut off by the token limit: keep the complete strings.
        out = []
        for m in STRINGS.finditer(text):
            try:
                out.append(json.loads('"' + m.group(1) + '"'))
            except ValueError:
                continue
        return out


def item_scores(text: str, toks: List[Tuple[str, Optional[float]]]) -> Dict[str, float]:
    """Each answer string -> the lowest log-probability among its tokens after
    the first (the first token picks which thing to name; the rest show
    whether the model knows how that name goes on). Empty without logprobs."""
    if not toks or "".join(t for t, _ in toks) != text:
        return {}
    spans, pos = [], 0
    for t, lp in toks:
        spans.append((pos, pos + len(t), lp))
        pos += len(t)
    out: Dict[str, float] = {}
    for m in STRINGS.finditer(text):
        a, b = m.start(1), m.end(1)
        inner = [lp for (s0, s1, lp) in spans if s1 > a and s0 < b]
        rest = [lp for lp in inner[1:] if isinstance(lp, (int, float))]
        try:
            key = json.loads('"' + m.group(1) + '"')
        except ValueError:
            continue
        if isinstance(key, str) and key not in out:
            out[key] = round(min(rest), 2) if rest else 0.0
    return out


def _stem(w: str) -> str:
    for suf in ("ing", "ers", "er", "es", "s"):
        if len(w) > len(suf) + 2 and w.endswith(suf):
            return w[: -len(suf)]
    return w


GENERIC_FILLER = {"a", "an", "the", "and", "of", "for", "to", "in", "&", "trip", "travel"}

# Everyday English words (the lowercase entries of the en_US Hunspell
# dictionary, SCOWL size 60, minus words that are also a capitalised name
# there, like chase or apple; brands and sites mostly stay out). See
# data/common_words.LICENSE.
_COMMON: Optional[set] = None


def common_words() -> set:
    global _COMMON
    if _COMMON is None:
        try:
            text = (Path(__file__).resolve().parent / "data" / "common_words.txt").read_text(encoding="utf-8")
            _COMMON = {w for w in text.split() if w}
        except OSError:
            _COMMON = set()
    return _COMMON


_KNOWN: Optional[set] = None


def known_names() -> set:
    """Site names from a ranking of the most visited sites (ensure_names);
    ELSEWISE_KNOWN_NAMES points at another copy for tests and replays. Empty
    when there is none, which turns the made-up-name check off."""
    global _KNOWN
    if _KNOWN is None:
        path = os.environ.get("ELSEWISE_KNOWN_NAMES") or str(writer_dir() / "known_names.txt")
        try:
            _KNOWN = {w for w in Path(path).read_text(encoding="utf-8").split() if w}
        except OSError:
            _KNOWN = set()
    return _KNOWN


def made_up_site(low: str, names: set) -> bool:
    """A one-word search that reads like a site name but is no known site:
    "budgetbaker", "thriftygirl", "instanttax", "relocrate" (12-month run:
    each one, once kept, came back in later sessions with full confidence,
    and judges named them as the generator's mark). Checked only for single
    words of 6 or more letters that aren't everyday words or names in play
    (read on a page, or in the interest), against the site ranking. A real
    name that isn't a site ("fzrox", a fund) is lost too, which costs only
    that search."""
    known = known_names()
    if not known or " " in low:
        return False
    head = low.split(".")[0]
    if len(head) < 6 or not head.isalnum() or head in names or everyday(head) or head in known:
        return False
    return True


def everyday(w: str) -> bool:
    """An everyday dictionary word, allowing plain endings (recipes, racing)."""
    c = common_words()
    if w in c:
        return True
    for suf, add in (("ies", "y"), ("es", ""), ("s", ""), ("ing", ""), ("ing", "e"), ("ed", ""), ("ed", "e"), ("er", ""), ("ers", "")):
        if w.endswith(suf) and len(w) - len(suf) >= 3:
            base = w[: -len(suf)]
            if base + add in c or (not add and len(base) >= 4 and base[-1] == base[-2] and base[:-1] in c):
                return True
    return False


def name_words(interest: str, read: Optional[List[str]]) -> set:
    """Words that are part of a name in play: every word of the names read on
    pages, and the capitalised words of the interest after its first word
    ("Buying a Hyundai Tucson" -> hyundai, tucson; "Camping" -> none)."""
    words = {w for x in read or [] for w in re.findall(r"[a-z0-9]+", str(x).lower())}
    words |= {w.lower() for w in re.findall(r"[A-Za-z0-9]+", interest)[1:] if w[:1].isupper() or w[:1].isdigit()}
    return words


def plain_words(q: str, names: set) -> bool:
    """True for a one- or two-word search made only of everyday words with no
    name in it ("backpack", "campsite", "recreational vehicle", "article
    cooking", "racing"; or a bare "gp"), as the model wrote it, before the
    user's casing. Round 18: judges caught these at
    every fake share, because a terse owner's short searches are names
    (sites, brands, places). Longer searches and anything with a number or a
    name in play stay ("4 person tent", "rv rental", "kingsford")."""
    if "." in q:
        return False  # a site: "teacher.com"
    if re.search(r"[A-Z]", q):
        # The model writes names with capitals and everyday words without
        # (run 9: "Loft", "Down dog", "Weverse" against "backpack"); the user's
        # own casing is applied afterwards. A brand that is also a word
        # (Steam, The Ordinary, Specialized) is kept this way.
        return False
    toks = [t for t in re.findall(r"[a-z0-9]+", q.lower()) if t not in GENERIC_FILLER]
    if not toks or len(toks) > 2 or any(any(ch.isdigit() for ch in t) for t in toks) or any(t in names for t in toks):
        return False
    if len(toks) == 1 and len(toks[0]) <= 2:
        return True
    return all(everyday(t) for t in toks)


def glued_name(low: str, interest: str, read: Optional[List[str]]) -> bool:
    """A word that is a multi-word name in play written without its space:
    "modely" for "Model Y" (run 9, five times). Typed with the space just as
    often, so losing it costs nothing."""
    phrases = [re.findall(r"[a-z0-9]+", str(x).lower()) for x in [interest, *(read or [])]]
    joined = {"".join(p[i:i + 2]) for p in phrases for i in range(len(p) - 1)}
    return any(t in joined for t in re.findall(r"[a-z0-9]+", low))


# Roman-numeral models (round 23: "xperia 5 vii" then "viii", "a7c iv"). Single
# letters (i, v, x) stay words: "7000x", "v8".
ROMAN = {"ii", "iii", "iv", "vi", "vii", "viii", "ix", "xi", "xii"}
VERSION_TAG = re.compile(r"\s+(?:(?:v|mk|mark ?)\d+|" + "|".join(sorted(ROMAN, key=len, reverse=True)) + r")$")


def invented_version(low: str, in_play: set, read: Optional[List[str]]) -> bool:
    """A version tag stuck on a name already in play that the persona never
    read anywhere: "alphafly 3 v3", then v4, v5, v6 in later sessions
    (round 21, two runs). Real people search the model they saw; a tag that
    climbs session after session reads as a generator."""
    m = VERSION_TAG.search(low)
    if not m:
        return False
    if any(low in str(r).lower() for r in read or []):
        return False
    stem = low[:m.start()].strip()
    return any(e == stem or e.endswith(" " + stem) or e.startswith(stem + " ") for e in in_play if e != low)


VARIANT_WORDS = {"plus", "pro", "lite", "ultra", "max", "mini", "se", "air", "xl", "hd"}


def variant_key(low: str):
    """A name split into its words and its model part: "rad power bike 7000x"
    -> (("rad", "power", "bike", "#", "x"), ("7000",)). Letters and digits
    inside a token are split ("a7iv" -> a # iv) so different models of one
    line keep different keys; variant words (pro, plus, lite...) go to the
    model part. None for names with no number or variant word, or with no
    real word to anchor them."""
    parts = []
    for tok in re.findall(r"[a-z0-9]+", low):
        parts += re.findall(r"[a-z]+|[0-9]+", tok)
    key = tuple("#" if p.isdigit() else p for p in parts if p not in VARIANT_WORDS and p not in ROMAN)
    model = tuple(p for p in parts if p.isdigit() or p in VARIANT_WORDS or p in ROMAN)
    if not model or not any(len(p) >= 3 and p.isalpha() for p in key):
        return None
    return key, model


def other_variant(low: str, in_play: set, read: Optional[List[str]]) -> bool:
    """A second model number or variant of a name already searched, that the
    persona never read: "rad power bike 3000x", then 6000x, 7000x ... 11000x;
    stockfish 16 to 23; alphafly 3, 4, 5; "ecobee4 plus/pro/lite" (round 22,
    year-long runs; the judges named these climbing made-up models first).
    People search the model they saw; one per name, more only if read."""
    k = variant_key(low)
    if not k:
        return False
    if any(low in str(r).lower() for r in read or []):
        return False
    for e in in_play:
        if e == low:
            continue
        ek = variant_key(e)
        if ek and ek[0] == k[0] and ek[1] != k[1]:
            return True
    return False


def repeat_allowed(earlier: List[str], style: Optional[Dict[str, Any]]) -> bool:
    """One search done before may stand in for an empty session only while the
    persona's repeats stay at the user's own repeat share (run 9: the same
    search in five sessions; people do re-search, Teevan et al. 2007, but at
    their own rate)."""
    low = [e.strip().lower() for e in earlier]
    share = float((style or {}).get("repeat", 0.1) or 0.1)
    return (len(low) - len(set(low)) + 1) / (len(low) + 1) <= share


def generic(q: str, interest: str) -> bool:
    """True for a search made only of the interest's own words ("guitar" for
    Guitar, "3d printer" for 3D printing): round 10's judge saw a generic
    word followed by a brand as the mark of added searches."""
    label = {_stem(w) for w in re.findall(r"[a-z0-9]+", interest.lower())} - GENERIC_FILLER
    words = [_stem(w) for w in re.findall(r"[a-z0-9]+", q.lower()) if w not in GENERIC_FILLER]
    return bool(label) and bool(words) and all(w in label for w in words)


def allowed_years(year: int, month: int, interest: str = "") -> set:
    """Years a search may name in a given month: this year; next year only from
    October (next season's models, next year's tax software) or when the
    interest itself names it (a wedding planned for next year); last year only
    through April (last year's tax return). Round 23: tax software for the next
    year searched in spring was named as a made-up product."""
    ok = {year}
    if month >= 10 or str(year + 1) in interest:
        ok.add(year + 1)
    if month <= 4:
        ok.add(year - 1)
    return ok


def parse(text: str, n: int, earlier: List[str], names: Optional[List[str]] = None, style: Optional[Dict[str, Any]] = None,
          rng: Optional[random.Random] = None, year: Optional[int] = None, month: Optional[int] = None, interest: str = "",
          read: Optional[List[str]] = None, taken: Optional[List[str]] = None,
          scores: Optional[Dict[str, float]] = None, work: bool = False, ask: bool = False, after: bool = False,
          anchor: Optional[str] = None, first_thread: bool = False) -> List[str]:
    """The model's answer -> up to n clean searches (fewer if some are unusable).
    A short answer is topped up with names the persona read on pages about the
    interest and hasn't looked up yet (people search names they just saw:
    Eickhoff et al. 2015). With `anchor` (a later thread visit, round 65),
    searches must stay on the anchor, other personas' searches don't count as
    repeats, and a visit with nothing usable looks up again what the model
    repeated from the thread, while that may still come back. With
    `first_thread`, only product names are kept (the thread's anchor)."""
    # Earlier searches (this persona's, or other personas' on the interest)
    # are not dropped outright any more: run 7 showed that this stripped the
    # popular real names and left the obscure or made-up ones. They wait as a
    # last resort instead.
    prior = {e.strip().lower() for e in earlier} | (set() if anchor else {e.strip().lower() for e in taken or []})
    seen = set(EXAMPLE) | (EXAMPLE_INTENT if WRITER["intents"] else set()) | (set(ASK_EXAMPLES) if ask else set())
    if anchor or first_thread:
        seen |= {x for xs in THREAD_EXAMPLES.values() for x in xs}
    items = [q for q in _items(text) if isinstance(q, str)]
    known = {w for x in [interest, *(read or []), *earlier, *(taken or []), *items] for w in re.findall(r"[a-z0-9]{4,}", str(x).lower())}
    again: List[str] = []
    banned_names = {x.lower() for x in names or [] if x}
    in_names = name_words(interest, read)
    st = style_numbers(style) if style else None
    terse = bool(st and st["meanWords"] < 2.5)
    max_words = word_cap(st)
    year = year or int(time.strftime("%Y"))
    month = month or int(time.strftime("%m"))
    years = allowed_years(year, month, interest)
    out: List[str] = []
    asked: Optional[str] = None  # ASK: the sitting's one question
    pos: Dict[str, int] = {}
    tknown = set().union(*(thread_words(str(x)) for x in [anchor, *earlier])) if anchor else set()
    for i, q in enumerate(items):
        question = ask and bool(QUESTION.match(q.strip(" \"'.,")) or q.strip(" \"'.,").endswith("?"))
        floor = ASK_MIN_LOGPROB if question else THREAD_MIN_LOGPROB if anchor and thread_words(q) & thread_words(anchor) else WRITER["minLogprob"]
        if scores and scores.get(q, 0.0) < floor:
            continue
        q = " ".join(q.split()).strip(" \"'.,")
        if question:
            q = q.rstrip("? ")  # most typed questions carry no question mark
        low = q.lower()
        if not q or len(q) > WRITER["maxChars"] or len(q.split()) > (WRITER["maxWords"] if question else max_words) or low in seen or BANNED.search(q) or SLUG.search(q) or "_" in q or not q.isascii() or NOT_US.search(q):
            continue
        if banned_names & set(re.findall(r"[a-z]+", low)):
            continue
        if any(int(m.group(0)) not in years for m in YEAR.finditer(q)):
            continue  # "best drones 2024" in late 2026 (run 2); "turbotax 2027" in spring 2026 (round 23)
        if terse and SHOPPY.search(q):
            continue
        if interest and generic(q, interest):
            continue
        if glued(low, known) or glued_name(low, interest, read):
            continue
        if invented_version(low, prior | {str(x).strip().lower() for x in items}, read):
            continue
        if other_variant(low, prior, read):  # earlier sessions only: comparing two in one sitting is normal
            continue
        if plain_words(q, in_names) or made_up_site(low, in_names):
            continue
        if (WRITER["depthStages"] or after) and DEPTH_ECHO.search(q):
            continue  # "zola settings" (round 36 freeze v1)
        if work and WORK_ECHO.search(q):
            continue  # "zendesk support portal" (round 40 freeze v1)
        if anchor and off_thread(low, anchor, tknown):
            continue  # round 65: a rival, an unrelated name or an unseen model number in a thread
        if first_thread and not question and not thread_name(q):
            continue  # round 65 freeze v4: a thread starts on a product, not "reddit" or "tesla app"
        seen.add(low)
        if question:
            if asked is None and low not in prior:
                asked, pos[q] = q, i
            continue  # one question a sitting; the rest are names
        pos.setdefault(q, i)
        (again if low in prior else out).append(q)
    if first_thread and any(product_like(q) for q in out):
        out = [q for q in out if product_like(q)]  # a brand and model before a bare name
    things = WRITER["thingsPerSession"]
    n_all, n = n, n - (1 if asked else 0)
    if rng and len(out) > n:
        # The model's first answers are its most stock ones; a random n of the
        # good ones, in order, varies sessions on the same interest (round 11).
        # Of a few random picks, the one closest to the user's own style wins
        # (run 5: one-word share 0.33-0.39 against 0.76; questions 0.13 against 0.35).
        # Round 19: a pick is first cut to one or two things (coherent), and
        # the pick keeping the most searches wins before style decides.
        picks = [coherent([out[i] for i in sorted(rng.sample(range(len(out)), n))], things) for _ in range(WRITER["picks"])]
        out = min(picks, key=lambda qs: (-len(qs), style_gap(qs, st) if st else 0.0))
    else:
        out = coherent(out, things)
    out = out[:n]
    for q in [] if anchor or first_thread else read or []:  # round 65: names read on a thread's pages are mostly rivals
        if len(out) >= n:
            break
        q = " ".join(str(q).split())
        if not q or len(q) > WRITER["maxChars"] or q.lower() in seen or q.lower() in prior or not q.isascii() or len(q.split()) > max_words or BANNED.search(q) or SLUG.search(q) or NOT_US.search(q):
            continue
        if len(coherent(out + [q], things)) <= len(out):
            continue  # a third rival from the page: not this sitting
        seen.add(q.lower())
        pos.setdefault(q, len(items) + len(out))
        out.append(q)
    if not out and not asked and anchor:
        # Round 65: a thread visit with nothing usable looks up again what
        # the model itself repeated from the thread, while that may still
        # come back (freeze v4: else nothing, never one name over and over).
        out = [q for q in again if can_repeat(q, earlier)][:1]
        again = []
    if not out and not asked and again and repeat_allowed(earlier, style):
        out = again[:1]  # one search done before, rather than nothing
    if asked:
        out = sorted(out + [asked], key=lambda q: pos.get(q, len(items)))  # where the model put it
    # Phone-style sessions at the user's own share of first-letter-only
    # capitals when known (round 22), else at their non-lowercase share.
    phone_pct = st["capFirstPct"] if st and st.get("capFirstPct") is not None else (100 - st["lowerPct"] if st else 0)
    phone = bool(st and rng and rng.random() >= 1 - phone_pct / 100)
    return [cased(q, st, phone) for q in out[:n_all]]


def degenerate(items: List[Any]) -> bool:
    """An answer where the model got stuck repeating itself: one item three
    times or more, or a word doubled inside an item (run 11: "springfield
    springs springs", "satellite" four times; the judge read the one that got
    through, "springfield springs", as generated). The whole answer goes and
    the session is retried."""
    low = [" ".join(str(q).lower().split()) for q in items if isinstance(q, str)]
    if any(low.count(q) >= 3 for q in set(low)):
        return True
    for q in low:
        toks = re.findall(r"[a-z0-9]+", q)
        if any(a == b for a, b in zip(toks, toks[1:])):
            return True
    return False


def name_tokens(q: str) -> set:
    return {_stem(t) for t in re.findall(r"[a-z0-9]+", q.lower()) if len(t) >= 3 and t not in GENERIC_FILLER}


def coherent(qs: List[str], limit: int) -> List[str]:
    """Keep a session to at most `limit` things (round 19). A search joins the
    thing of an earlier one when they share a name word ("kia telluride 2026"
    then "edmunds kia telluride"); one sharing nothing starts a new thing.
    Judges in run 11 and the 12-month run read lists of rival brands in one
    sitting (garmin fenix 7, fitbit, apple watch, wahoo; coursera, udemy,
    skillshare) as a generator, and narrowing chains as real research. People
    mostly look at one thing and perhaps one rival per sitting."""
    groups: List[set] = []
    out: List[str] = []
    for q in qs:
        toks = name_tokens(q)
        hit = next((g for g in groups if g & toks), None)
        if hit is not None:
            hit |= toks
        elif len(groups) < limit:
            groups.append(set(toks))
        else:
            continue
        out.append(q)
    return out


def glued(low: str, known: set) -> bool:
    """A one-word name made by gluing a word already in play to something
    else: "prusaforge", "filamentuniverse", "zigbee360", "italytrip" (run 7,
    all made up). Real glued names that get caught ("guitarcenter") are typed
    with a space just as often, so losing them costs nothing."""
    head = low.split(".")[0]
    if " " in low or len(head) < 7:
        return False
    return any(k != head and len(head) - len(k) >= 2 and (head.startswith(k) or head.endswith(k)) for k in known)


def word_cap(st: Optional[Dict[str, Any]]) -> int:
    """Longest search kept: names for terse users; otherwise 2.5x the user's
    own mean (run 5: a 3.6-word shopper got 4.6-word searches)."""
    if not st:
        return WRITER["maxWords"]
    if st["meanWords"] < TERSE_WORDS:
        return NAME_MAX_WORDS
    return min(WRITER["maxWords"], max(4, round(2.5 * st["meanWords"])))


def style_gap(qs: List[str], st: Dict[str, Any]) -> float:
    """How far a session's searches are from the user's averages."""
    if not qs:
        return 9.0
    words = [len(q.split()) for q in qs]
    mean = sum(words) / len(words)
    one = sum(1 for w in words if w == 1) / len(words)
    ques = sum(1 for q in qs if QUESTION.match(q) or q.endswith("?")) / len(qs)
    return abs(mean - st["meanWords"]) / max(1.0, st["meanWords"]) + abs(one - st["oneWordPct"] / 100) + abs(ques - st["questionPct"] / 100)


def cased(q: str, st: Optional[Dict[str, Any]], phone: bool) -> str:
    """One choice per session, at the user's own lowercase share: all
    lowercase, or a capital first letter on every search, as a phone keyboard
    types it. Small models write everything lowercase (run 5: 100% against a
    93% target); capitals chosen per search flipped mid-session, which the
    round 12 judge read as "no real device switch"."""
    if not st:
        return q
    if not phone or q != q.lower() and not q[:1].isupper():  # "dJI avata 2" (run 7)
        q = q.lower()
    if not phone:
        return q
    return q[:1].upper() + q[1:] if q == q.lower() else q


def write_session(server: Server, task: Dict[str, Any], style: Optional[Dict[str, Any]]) -> Tuple[List[str], Dict[str, Any], str]:
    n = int(task["n"])
    need, anchor = thread_need(task) if task.get("stage") == "thread" else (None, None)
    if need == "again" and not task.get("thread_again"):
        # Round 65 (THREADS v2): the visit looks its one thing up again; the
        # model writes only the rest of a longer visit.
        again = thread_again(task, anchor) or " ".join(anchor.split())  # thread_need only says "again" when something may come back
        if n <= 1:
            return [again], {"thread": "again"}, ""
        rest, tm, text = write_session(server, dict(task, n=n - 1, stage="thread", thread_again=True), style)
        return [again] + [q for q in rest if q.lower() != again.lower()][:n - 1], dict(tm, thread="again"), text
    k = n + WRITER["extra"]
    rng = random.Random(str(task.get("id", "")) + str(task.get("persona", "")) + str(task.get("interest", "")))
    if need == "first":
        # Freeze v6: the thread follows a thing the person already owns, so
        # its first visit looks up a name they read about it (a product
        # first); the model only writes when they read none.
        read = [" ".join(x.split()) for x in task.get("names_read_before") or [] if isinstance(x, str) and thread_name(x)]
        pool = [q for q in read if product_like(q)] or read
        if pool:
            name = random.Random(f"first|{task.get('id')}|{task.get('persona')}|{task.get('interest')}").choice(pool)
            got = parse(json.dumps([name.lower()]), 1, task.get("earlier") or [], style=style, rng=rng, interest=str(task.get("interest", "")),
                        first_thread=True)
            if got:
                return got, {"thread": "first"}, ""
    system, user = build_prompt(task, style, k)
    timings: Dict[str, Any] = {}
    try:
        text, timings = server.chat(system, user, schema_for(k), max_tokens=40 + 24 * k)
    except urllib.error.HTTPError:  # a runtime without regex patterns in schemas: filters still apply
        plain = {"type": "array", "items": {"type": "string", "maxLength": WRITER["maxChars"]}, "minItems": k, "maxItems": k}
        text, timings = server.chat(system, user, plain, max_tokens=40 + 24 * k)
        timings = dict(timings, fallback=True)
    first = str(task.get("persona", "")).split(",")[0].strip()
    names = [first] if first and not first[:1].isdigit() else []
    args = dict(names=names, style=style, rng=rng, interest=str(task.get("interest", "")), read=task.get("names_read_before") or [],
                taken=task.get("taken") or [])
    if task.get("stage") == "work":
        args["work"] = True  # round 40 freeze v2
    if ask_for(task, style):
        args["ask"] = True  # round 55 (ASK)
    if task.get("stage") == "after":
        args["after"] = True  # round 56: "rav4 settings" is the template look DEPTH v1 showed
    if anchor:
        args["anchor"] = anchor  # round 65 (THREADS v2)
        if need == "ask":
            args["ask"] = True
    elif need == "first":
        args["first_thread"] = True
    if re.fullmatch(r"\d{4}-\d{2}", str(task.get("month", ""))):  # the session's month (bench skeletons)
        args.update(year=int(task["month"][:4]), month=int(task["month"][5:]))
    scores = dict(getattr(server, "last_scores", {}) or {})
    out = parse(text, n, task.get("earlier") or [], scores=scores, **args)
    timings = dict(timings, scores=scores)
    if not out:  # everything filtered (run 4: a whole session of repeats): one more try, a little hotter
        try:
            text2, t2 = server.chat(system, user, schema_for(k), max_tokens=40 + 24 * k, temperature=0.2)
            retry_scores = dict(getattr(server, "last_scores", {}) or {})
            out = parse(text2, n, task.get("earlier") or [], scores=retry_scores, **args)
            text = text + "\n" + text2
            timings = dict(timings, retry=True, retry_ms=t2.get("predicted_ms"), retry_scores=retry_scores)
        except urllib.error.HTTPError:
            pass
    return out, timings, text


# ---------------------------------------------------------------- service

def write_batch(server: Server, tasks: List[Dict[str, Any]], style: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Write a request's sessions in order. Sessions for the same persona and
    interest in one batch see each other, so they develop instead of repeating."""
    history: Dict[str, List[str]] = {}
    by_interest: Dict[str, List[Tuple[str, str]]] = {}
    out = []
    for t in tasks:
        try:
            n = max(1, min(8, int(t.get("n", 1))))
            key = str(t.get("key", ""))
            interest = str(t.get("interest", ""))[:80]
            task = {"id": t.get("id", ""), "persona": str(t.get("persona", ""))[:80], "interest": interest, "n": n,
                    "stage": t.get("stage"), "names_read_before": t.get("names_read_before") or [],
                    "earlier": [x for x in (t.get("earlier") or []) if isinstance(x, str)] + history.get(key, []),
                    "taken": [x for x in (t.get("taken") or []) if isinstance(x, str)]
                             + [q for k, q in by_interest.get(interest.lower(), []) if k != key]}
        except (TypeError, ValueError):
            continue
        qs, _, _ = write_session(server, task, style)
        history.setdefault(key, []).extend(qs)
        by_interest.setdefault(interest.lower(), []).extend((key, q) for q in qs)
        out.append({"id": t.get("id"), "key": key, "queries": qs})
    return out


# THREADS (decided 2026-12-22: the 9B model may be fetched for thread plans
# only): a thread's whole plan is written by the manifest's "threadModel".
# It needs about 6.8 GB while it writes (round 70, on 4 threads), so it runs
# only on a computer with at least THREAD_MODEL_MIN_RAM_GB of memory, after
# the session model has stopped. Ours.
THREAD_MODEL_MIN_RAM_GB = 12
THREAD_TASKS_MAX = 8  # thread plans written per request


def total_ram_gb() -> Optional[float]:
    """The computer's memory in GB, or None when it can't be read."""
    try:
        if sys.platform.startswith("linux"):
            for line in Path("/proc/meminfo").read_text().splitlines():
                if line.startswith("MemTotal:"):
                    return int(line.split()[1]) / 1e6
        elif sys.platform == "darwin":
            return int(subprocess.run(["sysctl", "-n", "hw.memsize"], capture_output=True, text=True, timeout=5).stdout.strip()) / 1e9
        elif sys.platform == "win32":
            import ctypes

            class MemoryStatus(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong), ("ullTotalPhys", ctypes.c_ulonglong),
                            ("ullAvailPhys", ctypes.c_ulonglong), ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong), ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
            st = MemoryStatus()
            st.dwLength = ctypes.sizeof(MemoryStatus)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st)):  # type: ignore[attr-defined]
                return st.ullTotalPhys / 1e9
    except (OSError, ValueError, subprocess.SubprocessError):
        return None
    return None


def app_thread_visits(t: Dict[str, Any]) -> List[Dict[str, Any]]:
    """A thread plan request from the extension as plan_thread's visits
    (empty if it is malformed)."""
    try:
        first = {"persona": str(t.get("persona", ""))[:80], "interest": str(t.get("interest", ""))[:80],
                 "names_read_before": [x for x in (t.get("names_read_before") or []) if isinstance(x, str)][:8]}
        return [{"id": i, "n": max(1, min(8, int(v.get("n", 1)))), "month": str(v.get("month", ""))[:7], **(first if i == 0 else {})}
                for i, v in enumerate([v for v in (t.get("visits") or []) if isinstance(v, dict)][:60])]
    except (TypeError, ValueError, AttributeError):
        return []


def write_thread_plans(server: Any, threads: List[Dict[str, Any]], style: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """A request's thread plans (extension engine/threads.js threadPlanTasks):
    each is the thread's expected visits; the answer is the whole plan, in
    order, which the extension hands out visit by visit."""
    out: List[Dict[str, Any]] = []
    for t in threads[:THREAD_TASKS_MAX]:
        visits = app_thread_visits(t)
        if not visits:
            continue
        # Freeze v6: the account's other live threads (the extension sends their plans), and the ones written just before in this request.
        others = app_thread_others(t) + [{"thing": o["thing"], "searches": o["queries"]} for o in out]
        thing, plan, _, _ = plan_thread(server, visits, style, others)
        out.append({"id": t.get("id"), "key": t.get("key"), "thread": t.get("thread"), "thing": thing, "queries": plan,
                    "n": sum(v["n"] for v in visits)})
    return out


def app_thread_others(t: Dict[str, Any]) -> List[Dict[str, Any]]:
    """A thread request's "others" (extension threads.js threadPlanTasks): up
    to THREAD_TASKS_MAX other threads, each a thing and at most 60 short
    searches; anything else is dropped."""
    out = []
    for o in (t.get("others") if isinstance(t.get("others"), list) else [])[:THREAD_TASKS_MAX]:
        if not isinstance(o, dict):
            continue
        thing = o.get("thing") if isinstance(o.get("thing"), str) else None
        qs = [q for q in (o.get("searches") if isinstance(o.get("searches"), list) else []) if isinstance(q, str) and len(q) <= 120][:60]
        out.append({"thing": thing, "searches": qs})
    return out


class Service:
    """Run from the tray app about once a minute: answer pending requests from
    the extension. Downloads happen only when a request is waiting, never on
    a metered network, and nothing runs on a low battery."""

    def __init__(self, log=None) -> None:
        self.log = log
        self.status: Dict[str, Any] = {}

    def set(self, **st: Any) -> Dict[str, Any]:
        from . import ipc

        self.status = st
        ipc.write_writer_status(st)
        return st

    def step(self, cfg: Dict[str, Any], cond: Dict[str, Any]) -> Dict[str, Any]:
        from . import ipc

        manifest = load_manifest(prefer_local=bool(cfg.get("writer_local_manifest")))
        model = cfg.get("writer_model") or manifest.get("default")
        spec = (manifest.get("models") or {}).get(model or "")
        rt = (manifest.get("runtime") or {}).get(platform_key())
        base = {"available": bool(spec and rt), "model": model, "modelMb": round(spec["size"] / 1e6) if spec else None}
        tmodel = cfg.get("writer_thread_model") or manifest.get("threadModel")
        tspec = (manifest.get("models") or {}).get(tmodel or "")
        ram = total_ram_gb()
        if tspec and spec and rt:
            base.update(threads=bool(ram and ram >= THREAD_MODEL_MIN_RAM_GB), threadModel=tmodel, threadModelMb=round(tspec["size"] / 1e6))
        if not cfg.get("writer", True):
            return self.set(**{**base, "available": False}, state="off")
        if not base["available"]:
            return self.set(**base, state="unavailable")
        reqs = ipc.pending_writer_requests()
        have = (writer_dir() / "models" / spec["file"]).exists() and (writer_dir() / "runtime" / rt["tag"]).exists()
        if not reqs:
            return self.set(**base, state="ready" if have else "not_downloaded")
        if cond.get("onBattery"):
            return self.set(**base, state="waiting_battery")
        if not have and cond.get("metered"):
            return self.set(**base, state="waiting_network")
        try:
            if not have:
                total = spec["size"] + rt.get("size", 0)
                done = {"rt": 0, "m": 0}

                def prog(part):
                    def f(got, size):
                        done[part] = got
                        if got % (32 << 20) < (1 << 20):
                            self.set(**base, state="downloading", progress=round((done["rt"] + done["m"]) / total, 2))
                    return f

                self.set(**base, state="downloading", progress=0)
                binary = ensure_runtime(manifest, prog("rt"))
                mpath = ensure_model(manifest, model, prog("m"))
            else:
                binary, mpath = ensure_runtime(manifest), ensure_model(manifest, model)
            try:
                ensure_names(manifest)
            except Exception:  # noqa: BLE001 - the check is simply off without it
                if self.log:
                    self.log.warning("site ranking unavailable; made-up-name check off")
            self.set(**base, state="writing")
            bodies = {f: ipc.read_json(f) or {} for f in reqs}
            results: Dict[Path, List[Dict[str, Any]]] = {f: [] for f in reqs}
            if any(body.get("tasks") for body in bodies.values()):
                with Server(binary, mpath, sampling_for(model)) as srv:
                    for f, body in bodies.items():
                        results[f] = write_batch(srv, [t for t in body.get("tasks", []) if isinstance(t, dict)][:40], body.get("style"))
            # Thread plans: the larger model, after the session model has stopped.
            wanted = {f: [t for t in body.get("threads") or [] if isinstance(t, dict)] for f, body in bodies.items()}
            thave = bool(tspec) and (writer_dir() / "models" / tspec["file"]).exists()
            if base.get("threads") and any(wanted.values()) and (thave or not cond.get("metered")):
                tpath = ensure_model(manifest, tmodel)  # fetched only when a thread plan waits, like the session model
                self.set(**base, state="writing")
                with Server(binary, tpath, sampling_for(tmodel)) as srv:
                    for f, ts in wanted.items():
                        if ts:
                            results[f] = results[f] + write_thread_plans(srv, ts, bodies[f].get("style"))
            for f in reqs:
                ipc.write_writer_response(f, results[f])
            return self.set(**base, state="ready")
        except Exception as e:  # noqa: BLE001 - templates keep working
            if self.log:
                self.log.exception("writer failed")
            return self.set(**base, state="error", error=str(e)[:200])


# ---------------------------------------------------------------- pin + bench

def _get_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "elsewise-writer", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def pin(tag: str = "latest", models: Optional[List[str]] = None, thread_model: Optional[str] = None) -> Dict[str, Any]:
    """Look up the published digests (GitHub's asset digest, Hugging Face's
    LFS sha256) and write a manifest for testing. The shipped manifest is
    made the same way and reviewed in the repo."""
    if tag == "latest":
        # The repo's "latest" release can be a tag with no builds (laptop run 1:
        # v1.1.1 held one text file). Take the newest release that has them.
        rels = _get_json(f"https://api.github.com/repos/{RUNTIME_REPO}/releases?per_page=30")
        rel = next((r for r in rels if not r.get("draft") and any(re.search(ASSET_PATTERNS["linux-x64"][0], a["name"]) for a in r.get("assets", []))), {})
    else:
        rel = _get_json(f"https://api.github.com/repos/{RUNTIME_REPO}/releases/tags/{tag}")
    runtime = {}
    for key, pats in ASSET_PATTERNS.items():
        for a in rel.get("assets", []):
            if any(re.search(p, a["name"]) for p in pats) and str(a.get("digest", "")).startswith("sha256:"):
                runtime[key] = {"tag": rel["tag_name"], "asset": a["name"], "url": a["browser_download_url"],
                                "sha256": a["digest"].split(":", 1)[1], "size": a["size"]}
                break
    out_models = {}
    for name in models or list(MODELS):
        for repo in MODELS[name]["repos"]:
            try:
                info = _get_json(f"https://huggingface.co/api/models/{repo}")
                tree = _get_json(f"https://huggingface.co/api/models/{repo}/tree/{info['sha']}")
            except (urllib.error.URLError, KeyError, ValueError):
                continue
            quant = re.compile(MODELS[name]["quant"]) if MODELS[name].get("quant") else QUANT
            files = [f for f in tree if quant.search(f.get("path", "")) and f.get("lfs")]
            if files:
                f = files[0]
                out_models[name] = {"repo": repo, "revision": info["sha"], "file": f["path"], "license": MODELS[name]["license"],
                                    "url": f"https://huggingface.co/{repo}/resolve/{info['sha']}/{f['path']}",
                                    "sha256": f["lfs"]["oid"], "size": f["lfs"]["size"]}
                break
    manifest = {"pinnedAt": time.strftime("%Y-%m-%d"), "default": next(iter(out_models), None), "runtime": runtime, "models": out_models,
                **({"threadModel": thread_model} if thread_model and thread_model in out_models else {})}
    (writer_dir() / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def _battery_watts() -> Optional[float]:
    """Instant battery draw on Linux laptops while unplugged, else None."""
    for bat in sorted(Path("/sys/class/power_supply").glob("BAT*")):
        try:
            if (bat / "status").read_text().strip() != "Discharging":
                return None
            if (bat / "power_now").exists():
                return int((bat / "power_now").read_text()) / 1e6
            return int((bat / "current_now").read_text()) * int((bat / "voltage_now").read_text()) / 1e12
        except (OSError, ValueError):
            continue
    return None


def _last_distinct(qs: List[str], cap: int) -> List[str]:
    """The last `cap` distinct searches, lowercased, a repeat moved to the end
    (as written.js rememberByKey keeps a persona's searches per interest)."""
    out: List[str] = []
    for q in qs:
        k = str(q).lower()
        if k in out:
            out.remove(k)
        out.append(k)
    return out[-cap:]


def _split_answers(text: str) -> List[str]:
    """A saved answer, or a first answer and its retry, as separate texts."""
    out, pos, dec = [], 0, json.JSONDecoder()
    text = text.strip()
    while pos < len(text):
        try:
            _, end = dec.raw_decode(text, pos)
        except ValueError:
            out.append(text[pos:])
            break
        out.append(text[pos:end])
        pos = end
        while pos < len(text) and text[pos].isspace():
            pos += 1
    return out or ["[]"]


class ReplayServer:
    """Serves an earlier bench's saved answers in place of the model (bench
    --replay): the first answer, then the retry if the session asks again."""

    load_seconds = 0.0

    def __init__(self, raw: Path) -> None:
        # Round 68: a thread's plan is saved under ("thread", its key).
        self.raws = {(r["id"] if "id" in r else ("thread", r.get("thread"))): r
                     for r in (json.loads(l) for l in raw.read_text(encoding="utf-8").splitlines() if l.strip()) if "plan" not in r}
        self.queue: List[Tuple[str, Dict[str, float]]] = []
        self.last_scores: Dict[str, float] = {}

    def __enter__(self) -> "ReplayServer":
        return self

    def __exit__(self, *exc) -> bool:
        return False

    def next_task(self, task_id: Any) -> None:
        r = self.raws.get(task_id) or {}
        if "thread" in r and "raw" in r:  # round 72: a short plan's continuations; freeze v4: the thing asked again first
            tries, more = [str(x) for x in r.get("tries") or []], [str(x) for x in r.get("more") or []]
            answers = _split_answers(str(r["raw"]))[:1] + tries + more
            ts, ms = list(r.get("try_scores") or []), list(r.get("more_scores") or [])
            scores = [r.get("scores") or {}] + (ts + [{}] * len(tries))[:len(tries)] + (ms + [{}] * len(more))[:len(more)]
        elif "raw" in r:
            answers = _split_answers(str(r["raw"]))
            scores = [r.get("scores") or {}, r.get("retry_scores") or {}]
        else:  # a session an earlier --reuse kept: its searches, unscored
            answers, scores = [json.dumps(r.get("kept") or [])], [{}]
        self.queue = [(a, scores[k] if k < len(scores) else {}) for k, a in enumerate(answers)]

    def chat(self, system: str, user: str, schema: Dict[str, Any], max_tokens: int = 200,
             temperature: Optional[float] = None) -> Tuple[str, Dict[str, Any]]:
        text, self.last_scores = self.queue.pop(0) if self.queue else ("[]", {})
        return text, {}

    def usage(self) -> Dict[str, Optional[float]]:
        return {}


def bench(model: str, skeleton: Path, out: Path, style: Optional[Dict[str, Any]] = None, log=print, gpu: bool = False,
          reuse: Optional[Path] = None, replay: Optional[Path] = None, thread_tasks: Optional[Path] = None) -> Dict[str, Any]:
    """Write every session of a skeleton file in order, like the product would
    (each session sees the persona's own earlier searches on that interest),
    and measure what it costs. With `reuse` (an earlier bench output of the
    same skeleton), only the sessions a knob changes (ASK) or adds (AFTER's
    tail sittings) are written; every
    other session keeps its earlier searches, so an arm differs from its
    baseline only where the knob acts (the writer has no seed).

    Each session sees what the product would show and filter against
    (written.js wantedTasks): the persona's own last 12 searches on the
    interest, and the last 12 of the other personas alive at the time.
    Until round 61 the bench used every earlier search of every persona of
    the year, which emptied sittings the product would have written.
    With `replay` (an earlier bench's .raw.jsonl), no model runs: the saved
    answers go through today's selection, so a selection change is measured
    on the same answers."""
    manifest = load_manifest()
    t0 = time.time()
    binary = ensure_runtime(manifest, gpu=gpu) if replay is None else None
    mpath = ensure_model(manifest, model) if replay is None else None
    fetched = time.time() - t0
    tasks = [json.loads(l) for l in skeleton.read_text().splitlines() if l.strip()]
    kept: Optional[Dict[Any, List[str]]] = None
    if reuse is not None:
        kept = {r["id"]: r["queries"] for r in (json.loads(l) for l in reuse.read_text().splitlines() if l.strip())}
        # Round 56 (AFTER): tail sittings (skeleton "tail") are new sessions, written fresh.
        missing = [t["id"] for t in tasks if t["id"] not in kept and not t.get("tail")]
        if missing:
            raise ValueError(f"{reuse} lacks {len(missing)} of the skeleton's sessions (first: {missing[0]})")
    reused = 0
    idle = []
    for _ in range(5):  # baseline draw before writing, if unplugged
        w = _battery_watts()
        if w is None:
            break
        idle.append(w)
        time.sleep(1)
    history: Dict[Tuple[str, str], List[str]] = {}
    sittings: Dict[Tuple[str, str], int] = {}  # sessions already written per persona and interest (DEPTH)
    # Round 61: a persona counts as alive from its first session to its last
    # (the skeleton keeps no birth or retirement dates).
    alive_span: Dict[str, List[int]] = {}
    for j, t in enumerate(tasks):
        alive_span.setdefault(str(t.get("thread") or t["persona"]), [j, j])[1] = j
    arcs = arc_label_patterns() if WRITER["depthStages"] or WRITER["intents"] else []
    plans: Dict[Any, Dict[Any, List[str]]] = {}  # round 68: thread -> visit id -> searches
    written_plans: Dict[Any, List[str]] = {}  # freeze v6: thread -> its plan as written
    written_things: Dict[Any, Optional[str]] = {}
    # Product path (before ship): the plan requests the app would send
    # (simulate --thread-tasks): visits it expects, no names read yet. Each
    # plan is written from its request and handed out over the visits that
    # came, as the extension's takeVisit does.
    app_tasks: Optional[Dict[str, Dict[str, Any]]] = None
    if thread_tasks is not None:
        app_tasks = {}
        for line in thread_tasks.read_text().splitlines():
            if line.strip():
                t = json.loads(line)
                app_tasks[str(t.get("thread"))] = t
    app_missing = 0
    rows, raws, gen_tok, gen_ms, pr_tok, pr_ms, short, watts, fallbacks = [], [], 0, 0.0, 0, 0.0, 0, [], 0
    with (ReplayServer(replay) if replay is not None else Server(binary, mpath, sampling_for(model), gpu=gpu)) as srv:
        t1 = time.time()
        for j, task in enumerate(tasks):
            # Round 45: an interest a retired persona handed on (skeleton
            # "thread") continues that persona's earlier searches. Round 56
            # (AFTER): a finished storyline's later sittings (skeleton
            # "after_of") continue the storyline's own, as the app's learnKey
            # (arc:<id>) does.
            key = (task.get("thread") or task["persona"], task.get("after_of") or task["interest"])
            if WRITER["benchHistory"] == "all":  # before round 61
                taken = [q for (p, i), qs in history.items() if i == task["interest"] and p != key[0] for q in qs]
                earlier = history.get(key, [])
            else:
                cap = WRITER["historyPerInterest"]
                live = lambda p: alive_span.get(p, [0, -1])[0] <= j <= alive_span.get(p, [0, -1])[1]  # noqa: E731
                taken = [q for (p, i), qs in history.items() if i == task["interest"] and p != key[0] and live(p) for q in _last_distinct(qs, cap)][-cap:]
                earlier = _last_distinct(history.get(key, []), cap)
            arc = any(pat.match(str(task["interest"])) for pat in arcs)
            task = dict(task, earlier=earlier, taken=taken, **({"arc": True} if arc and WRITER["intents"] else {}), **({} if arc else {"sittings": sittings.get(key, 0)}))
            sittings[key] = sittings.get(key, 0) + 1
            # Round 29: a session may carry the style the app had re-read by
            # then (simulate --style-schedule); it overrides the file's numbers.
            st = {**(style or {}), **task["style"]} if isinstance(task.get("style"), dict) else style
            if kept is not None and task["id"] in kept and not task.get("tail") and not ask_for(task, st):
                qs = list(kept[task["id"]])
                raws.append({"id": task["id"], "reused": True, "kept": qs})
                history.setdefault(key, []).extend(qs)
                rows.append({"id": task["id"], "queries": qs})
                reused += 1
                continue
            if WRITER["threadPlans"] and task.get("stage") == "thread":
                # Round 68 (THREADS v3): the thread's first visit writes the
                # plan for all of its visits; later visits take from it.
                tkey = task.get("thread")
                if tkey not in plans:
                    visits = [t for t in tasks[j:] if t.get("stage") == "thread" and t.get("thread") == tkey]
                    if replay is not None:
                        srv.next_task(("thread", tkey))
                    asked = app_thread_visits(app_tasks[str(tkey)]) if app_tasks is not None and str(tkey) in app_tasks else None
                    if app_tasks is not None and not asked:
                        app_missing += 1
                    # Freeze v6: threads of the account still running (a visit to come) and their plans as written.
                    others = [{"thing": written_things.get(k2), "searches": written_plans[k2]} for k2 in written_plans
                              if k2 != tkey and any(t.get("thread") == k2 for t in tasks[j:])]
                    if asked:
                        thing, plan, text, tm = plan_thread(srv, asked, st, others)
                        plans[tkey] = split_thread_plan(visits, plan, thing, planned=sum(v["n"] for v in asked))
                    else:
                        plans[tkey], text, tm = write_thread_plan(srv, visits, st, others)
                    written_plans[tkey], written_things[tkey] = list(tm.get("plan") or []), tm.get("thing")
                    raws.append({"thread": tkey, "raw": text, "scores": tm.get("scores") or {}, "thing": tm.get("thing"), "planned": tm.get("planned"),
                                 "searches": sum(int(v.get("n") or 1) for v in (asked or visits)), **({"app": True} if asked else {}),
                                 "first": tm.get("first"), "more": tm.get("more") or [],
                                 "more_scores": tm.get("more_scores") or [], "tries": tm.get("tries") or [], "try_scores": tm.get("try_scores") or [],
                                 "chosen": tm.get("chosen", 0)})
                    gen_tok += tm.get("predicted_n", 0)
                    gen_ms += tm.get("predicted_ms", 0.0)
                    pr_tok += tm.get("prompt_n", 0)
                    pr_ms += tm.get("prompt_ms", 0.0)
                qs = list(plans[tkey].get(task["id"], []))
                raws.append({"id": task["id"], "plan": tkey, "kept": qs})
                short += 1 if len(qs) < int(task["n"]) else 0
                history.setdefault(key, []).extend(qs)
                rows.append({"id": task["id"], "queries": qs})
                continue
            if replay is not None:
                srv.next_task(task["id"])
            qs, tm, text = write_session(srv, task, st)
            raws.append({"id": task["id"], "raw": text, "scores": tm.get("scores") or {}, "retry_scores": tm.get("retry_scores") or {}, "kept": qs,
                         **({"ask": True} if ask_for(task, st) else {})})
            if len(qs) < int(task["n"]):
                short += 1
            history.setdefault(key, []).extend(qs)
            rows.append({"id": task["id"], "queries": qs})
            fallbacks += 1 if tm.get("fallback") else 0
            gen_tok += tm.get("predicted_n", 0)
            gen_ms += tm.get("predicted_ms", 0.0)
            pr_tok += tm.get("prompt_n", 0)
            pr_ms += tm.get("prompt_ms", 0.0)
            w = _battery_watts()
            if w is not None:
                watts.append(w)
        wall = time.time() - t1
        use = srv.usage()
        load = srv.load_seconds
    out.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    out.with_suffix(".raw.jsonl").write_text("\n".join(json.dumps(r) for r in raws) + "\n", encoding="utf-8")
    spec = manifest["models"].get(model, {})  # a replay may name a model this manifest no longer lists
    rt = manifest.get("runtime", {}).get(platform_key(gpu), {})
    qs_all = [q for r in rows for q in r["queries"]]
    words = [len(q.split()) for q in qs_all] or [0]
    match = {"out_mean_words": round(sum(words) / len(words), 2), "out_one_word": round(sum(1 for w in words if w == 1) / len(words), 2),
             "out_question": round(sum(1 for q in qs_all if QUESTION.match(q) or q.endswith("?")) / max(1, len(qs_all)), 2),
             "out_lower": round(sum(1 for q in qs_all if q == q.lower()) / max(1, len(qs_all)), 2),
             "target": style_numbers(style)}
    result = {
        "model": model, "file": spec.get("file"), "model_mb": round(spec.get("size", 0) / 1e6), "runtime": rt.get("asset"),
        "runtime_mb": round(rt.get("size", 0) / 1e6), "gpu": gpu, "download_and_check_s": round(fetched, 1),
        "threads": threads(), "cpu_count": os.cpu_count(), "load_s": round(load, 1), "sessions": len(tasks),
        "searches": sum(len(r["queries"]) for r in rows), "reused_sessions": reused, "short_sessions": short, **({"app_plans_missing": app_missing} if app_tasks is not None else {}), "schema_fallbacks": fallbacks, "write_s": round(wall, 1),
        "s_per_session": round(wall / max(1, len(tasks) - reused), 2), "gen_tok_per_s": round(gen_tok / (gen_ms / 1000), 1) if gen_ms else None,
        "prompt_tok_per_s": round(pr_tok / (pr_ms / 1000), 1) if pr_ms else None, **use,
        "battery_idle_w": round(sum(idle) / len(idle), 1) if idle else None,
        "battery_writing_w": round(sum(watts) / len(watts), 1) if watts else None, **match,
    }
    log(json.dumps(result))
    return result


def cli(argv: List[str]) -> int:
    import argparse

    p = argparse.ArgumentParser(prog="elsewise-app writer")
    sub = p.add_subparsers(dest="cmd", required=True)
    pp = sub.add_parser("pin", help="look up published digests and write a test manifest")
    pp.add_argument("--tag", default="latest")
    pp.add_argument("--models", default=",".join(MODELS))
    pp.add_argument("--thread-model", help="THREADS: the model that writes thread plans (one of --models)")
    pb = sub.add_parser("bench", help="write a skeleton file's sessions and measure the cost")
    pb.add_argument("--model", required=True, choices=list(MODELS))
    pb.add_argument("--skeleton", required=True, type=Path)
    pb.add_argument("--out", required=True, type=Path)
    pb.add_argument("--style", type=Path, help="JSON with meanWords, oneWord, lower, question")
    pb.add_argument("--gpu", action="store_true", help="use the pinned Vulkan build with every layer on the GPU (diagnostics)")
    pb.add_argument("--depth", action="store_true", help="round 36 arm: interests get a stage from earlier sittings (DEPTH)")
    pb.add_argument("--intents", action="store_true", help="round 38 arm: each interest sitting gets one purpose (INTENTS)")
    pb.add_argument("--ask", action="store_true", help="round 55 arm: a terse user's sitting sometimes asks one plain question (ASK)")
    pb.add_argument("--reuse", type=Path, help="earlier output of the same skeleton: write only the sessions the knob changes or adds, keep the rest")
    pb.add_argument("--replay", type=Path, help="an earlier bench's .raw.jsonl of the same skeleton: no model; its saved answers go through today's selection")
    pb.add_argument("--thread-plans", action="store_true", help="round 68 arm: a thread's visits come from one plan written at its first visit (THREADS v3)")
    pb.add_argument("--thread-v7", action="store_true", help="thread writer v7 arm: plans start with the thing owned a while, no made-up model codes (needs --thread-plans)")
    pb.add_argument("--thread-tasks", type=Path, help="product path: thread plans written from the app's own requests (simulate --thread-tasks), not from the skeleton's visits")
    pb.add_argument("--history", choices=["product", "all"], default="all", help="what each session is shown and filtered against (all = every earlier search of the year, as judged; product = the app's short memory before round 61)")
    pn = sub.add_parser("names", help="build known_names.txt from a site ranking (Tranco CSV or zip)")
    pn.add_argument("ranking", type=Path)
    pn.add_argument("--top", type=int)
    pn.add_argument("--out", type=Path)
    sub.add_parser("clean", help="delete the downloaded runtime and models")
    a = p.parse_args(argv)
    if a.cmd == "names":
        n = build_known_names(a.ranking, a.out or writer_dir() / "known_names.txt", a.top)
        print(f"{n} names")
        return 0
    if a.cmd == "pin":
        m = pin(a.tag, [x for x in a.models.split(",") if x], a.thread_model)
        print(json.dumps(m, indent=2))
    elif a.cmd == "bench":
        style = json.loads(a.style.read_text()) if a.style else None
        if a.depth:
            WRITER["depthStages"] = True
            print("depth stages on (round 36 arm)")
        if a.intents:
            WRITER["intents"] = True
            print("sitting purposes on (round 38 arm)")
        if a.ask:
            WRITER["ask"] = True
            print("plain questions on (round 55 arm)")
        if a.thread_plans:
            WRITER["threadPlans"] = True
            print("thread plans on (round 68 arm)")
        if a.reuse and not a.ask and not any('"tail": true' in l for l in a.skeleton.read_text().splitlines()):
            p.error("--reuse only makes sense with a knob that changes or adds some sessions (--ask, or a skeleton with AFTER's tail sittings)")
        WRITER["benchHistory"] = a.history
        if a.thread_tasks and not a.thread_plans:
            p.error("--thread-tasks needs --thread-plans")
        if a.thread_v7:
            if not a.thread_plans:
                p.error("--thread-v7 needs --thread-plans")
            WRITER["threadV7"] = True
            print("thread writer v7 on (research arm)")
        bench(a.model, a.skeleton, a.out, style, gpu=a.gpu, reuse=a.reuse, replay=a.replay, thread_tasks=a.thread_tasks)
    elif a.cmd == "clean":
        shutil.rmtree(writer_dir(), ignore_errors=True)
        print("Deleted", writer_dir())
    return 0


if __name__ == "__main__":
    sys.exit(cli(sys.argv[1:]))
