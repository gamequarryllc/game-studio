# SPDX-License-Identifier: GPL-3.0-or-later
"""File operations that don't follow symlinks, for folders a sandbox can write.

A Flatpak browser can write anything under its own ~/.var/app/<id>/. The
installer and the tray app run outside that sandbox and also write, read and
delete there, so a compromised browser could plant a symlink (say
.../data/elsewise/state -> ~/.config) and have us overwrite or delete the
user's own files. Everything here walks a path one folder at a time from a
trusted root, with directory file descriptors and O_NOFOLLOW, so a symlink
anywhere below the root is refused instead of followed, and a folder swapped
for a symlink half way through can't redirect us either. Every folder below
the root must also be owned by us.

POSIX only; on Windows the plain operations are used (no Flatpak there).
"""
import errno
import os
import stat
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Callable, Iterator, List, Optional, Union

MAX_READ = 1 << 20  # shared files are tiny; refuse anything over 1 MiB

_POSIX = os.name == "posix"
_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
_DIRECTORY = getattr(os, "O_DIRECTORY", 0)
_CLOEXEC = getattr(os, "O_CLOEXEC", 0)
_NONBLOCK = getattr(os, "O_NONBLOCK", 0)


class UnsafePathError(OSError):
    """A path below a trusted root is a symlink, not a folder, or not ours."""


def _parts(path: Path, root: Path) -> List[str]:
    try:
        rel = Path(path).relative_to(root)
    except ValueError:
        raise UnsafePathError(errno.EINVAL, f"{path} is not inside {root}") from None
    parts = list(rel.parts)
    if any(p in ("", ".", "..") for p in parts):
        raise UnsafePathError(errno.EINVAL, f"unexpected component in {path}")
    return parts


def _open_child_dir(parent_fd: int, name: str, shown: str) -> int:
    try:
        fd = os.open(name, os.O_RDONLY | _DIRECTORY | _NOFOLLOW | _CLOEXEC, dir_fd=parent_fd)
    except OSError as e:
        if e.errno in (errno.ELOOP, errno.ENOTDIR, errno.EMLINK):
            raise UnsafePathError(e.errno, f"not a real folder (symlink?): {shown}") from None
        raise
    st = os.fstat(fd)
    if not stat.S_ISDIR(st.st_mode) or st.st_uid != os.getuid():
        os.close(fd)
        raise UnsafePathError(errno.EPERM, f"not a folder of ours: {shown}")
    return fd


def open_dir(path: Path, root: Path, create: bool = False, mode: int = 0o700) -> int:
    """A file descriptor for `path`, reached from `root` (trusted, may itself
    be reached through symlinks) without following any symlink below it.
    Missing folders are made if `create`. The caller closes the fd."""
    path, root = Path(path), Path(root)
    parts = _parts(path, root)
    fd = os.open(str(root), os.O_RDONLY | _DIRECTORY | _CLOEXEC)
    try:
        shown = root
        for name in parts:
            shown = shown / name
            if create:
                try:
                    os.mkdir(name, mode, dir_fd=fd)
                except FileExistsError:
                    pass
            child = _open_child_dir(fd, name, str(shown))
            os.close(fd)
            fd = child
        return fd
    except BaseException:
        os.close(fd)
        raise


@contextmanager
def dir_fd(path: Path, root: Path, create: bool = False) -> Iterator[int]:
    fd = open_dir(path, root, create)
    try:
        yield fd
    finally:
        os.close(fd)


def ensure_real_dir(path: Path, root: Path, mode: int = 0o700) -> Path:
    """Make `path` (and any missing folder between it and `root`) and check
    that each one below `root` is a real folder of ours. Raises UnsafePathError."""
    if not _POSIX:
        Path(path).mkdir(parents=True, exist_ok=True)
        return Path(path)
    os.close(open_dir(path, root, create=True, mode=mode))
    return Path(path)


def is_real_dir(path: Path, root: Path) -> bool:
    """True if `path` exists and every folder from `root` to it is a real folder of ours."""
    if not _POSIX:
        return Path(path).is_dir()
    try:
        os.close(open_dir(path, root))
        return True
    except OSError:
        return False


def _write_at(dfd: int, name: str, data: bytes, mode: int, fsync: bool, exact_mode: bool = False) -> None:
    try:
        st = os.stat(name, dir_fd=dfd, follow_symlinks=False)
        if stat.S_ISDIR(st.st_mode):
            raise UnsafePathError(errno.EISDIR, f"is a folder: {name}")
    except FileNotFoundError:
        pass
    tmp = f".{name}.{uuid.uuid4().hex}.tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | _NOFOLLOW | _CLOEXEC, mode, dir_fd=dfd)
    try:
        try:
            if exact_mode:
                os.fchmod(fd, mode)
            view = memoryview(data)
            while view:
                view = view[os.write(fd, view):]
            if fsync:
                os.fsync(fd)
        finally:
            os.close(fd)
        # rename replaces a symlink at `name` itself rather than following it
        os.replace(tmp, name, src_dir_fd=dfd, dst_dir_fd=dfd)
    except BaseException:
        try:
            os.unlink(tmp, dir_fd=dfd)
        except OSError:
            pass
        raise


def write_file_nofollow(path: Path, data: Union[bytes, str], root: Optional[Path] = None, mode: int = 0o644,
                        fsync: bool = True, create_dirs: bool = False, exact_mode: bool = False) -> None:
    """Atomically replace `path` with `data`. Its folder is reached from `root`
    (default: the folder itself is trusted) without following symlinks; the temp
    file is made with O_EXCL|O_NOFOLLOW and renamed over the final name."""
    path = Path(path)
    if isinstance(data, str):
        data = data.encode("utf-8")
    root = Path(root) if root is not None else path.parent
    if not _POSIX:
        if create_dirs:
            path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
        tmp.write_bytes(data)
        os.replace(tmp, path)
        return
    with dir_fd(path.parent, root, create=create_dirs) as dfd:
        _write_at(dfd, path.name, data, mode, fsync, exact_mode)


def _read_at(dfd: int, name: str, max_bytes: int) -> bytes:
    fd = os.open(name, os.O_RDONLY | _NOFOLLOW | _NONBLOCK | _CLOEXEC, dir_fd=dfd)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise UnsafePathError(errno.EINVAL, f"not a regular file: {name}")
        if st.st_size > max_bytes:
            raise UnsafePathError(errno.EFBIG, f"too big: {name}")
        chunks, left = [], max_bytes + 1
        while left > 0:
            b = os.read(fd, min(left, 1 << 16))
            if not b:
                break
            chunks.append(b)
            left -= len(b)
        data = b"".join(chunks)
        if len(data) > max_bytes:
            raise UnsafePathError(errno.EFBIG, f"too big: {name}")
        return data
    finally:
        os.close(fd)


def read_file_nofollow(path: Path, root: Optional[Path] = None, max_bytes: int = MAX_READ) -> bytes:
    """Read a regular file (not a symlink, FIFO or device) of at most `max_bytes`."""
    path = Path(path)
    root = Path(root) if root is not None else path.parent
    if not _POSIX:
        data = path.read_bytes()
        if len(data) > max_bytes:
            raise UnsafePathError(errno.EFBIG, f"too big: {path}")
        return data
    with dir_fd(path.parent, root) as dfd:
        return _read_at(dfd, path.name, max_bytes)


def unlink_nofollow(path: Path, root: Optional[Path] = None, missing_ok: bool = True) -> None:
    """Remove a file (a symlink itself, never what it points to)."""
    path = Path(path)
    root = Path(root) if root is not None else path.parent
    try:
        if not _POSIX:
            path.unlink()
            return
        with dir_fd(path.parent, root) as dfd:
            os.unlink(path.name, dir_fd=dfd)
    except FileNotFoundError:
        if not missing_ok:
            raise


def regular_files(dirpath: Path, root: Path, suffix: str = "") -> List[str]:
    """Names of the regular files (no symlinks, no dot files) in a folder, sorted."""
    if not _POSIX:
        return sorted(p.name for p in Path(dirpath).iterdir() if p.name.endswith(suffix) and not p.name.startswith(".")
                      and not p.is_symlink() and p.is_file())
    with dir_fd(dirpath, root) as dfd:
        return _regular_files_at(dfd, suffix)


def _regular_files_at(dfd: int, suffix: str) -> List[str]:
    out = []
    for name in os.listdir(dfd):
        if name.startswith(".") or not name.endswith(suffix):
            continue
        try:
            st = os.stat(name, dir_fd=dfd, follow_symlinks=False)
        except OSError:
            continue
        if stat.S_ISREG(st.st_mode):
            out.append(name)
    return sorted(out)


def _rmtree_at(dfd: int, name: str) -> None:
    try:
        st = os.stat(name, dir_fd=dfd, follow_symlinks=False)
    except FileNotFoundError:
        return
    if not stat.S_ISDIR(st.st_mode):
        os.unlink(name, dir_fd=dfd)  # a symlink goes, its target stays
        return
    fd = os.open(name, os.O_RDONLY | _DIRECTORY | _NOFOLLOW | _CLOEXEC, dir_fd=dfd)
    try:
        _clear_at(fd)
    finally:
        os.close(fd)
    os.rmdir(name, dir_fd=dfd)


def _clear_at(fd: int) -> None:
    for child in os.listdir(fd):
        _rmtree_at(fd, child)


def rmtree_nofollow(path: Path, root: Path) -> None:
    """Delete `path` and everything in it without leaving the tree through a
    symlink. A symlink at `path` (or inside) is removed, not followed. Missing
    is fine; a symlinked folder between `root` and `path` raises UnsafePathError."""
    path = Path(path)
    if not _POSIX:
        import shutil

        shutil.rmtree(path, ignore_errors=True)
        return
    try:
        with dir_fd(path.parent, root) as dfd:
            _rmtree_at(dfd, path.name)
    except FileNotFoundError:
        pass


def _copy_into(src: Path, dfd: int, ignore: Callable[[str], bool]) -> None:
    for entry in sorted(os.scandir(src), key=lambda e: e.name):
        if ignore(entry.name):
            continue
        if entry.is_dir(follow_symlinks=False):
            try:
                os.mkdir(entry.name, 0o700, dir_fd=dfd)
            except FileExistsError:
                pass
            child = _open_child_dir(dfd, entry.name, entry.name)
            try:
                os.fchmod(child, 0o755)
                _copy_into(Path(entry.path), child, ignore)
            finally:
                os.close(child)
        elif entry.is_file(follow_symlinks=False):
            mode = 0o755 if entry.stat(follow_symlinks=False).st_mode & stat.S_IXUSR else 0o644
            _write_at(dfd, entry.name, Path(entry.path).read_bytes(), mode, fsync=False, exact_mode=True)


def sync_tree(src: Path, dest: Path, root: Path, ignore: Optional[Callable[[str], bool]] = None) -> None:
    """Make `dest` hold exactly a copy of `src`'s contents. `dest` itself is kept
    (a browser that loaded it as an unpacked extension breaks if it is replaced);
    only what is inside it is removed and copied anew. Refuses (UnsafePathError)
    if `dest` or any folder between `root` and it is a symlink or not ours."""
    ignore = ignore or (lambda name: False)
    if not _POSIX:
        import shutil

        Path(dest).mkdir(parents=True, exist_ok=True)
        for child in Path(dest).iterdir():
            shutil.rmtree(child) if child.is_dir() else child.unlink()
        shutil.copytree(src, dest, dirs_exist_ok=True, ignore=lambda d, names: [n for n in names if ignore(n)])
        return
    with dir_fd(dest, root, create=True) as dfd:
        _clear_at(dfd)
        _copy_into(Path(src), dfd, ignore)


def copy_tree(src: Path, dest: Path, root: Path, ignore: Optional[Callable[[str], bool]] = None) -> None:
    """Replace `dest` with a fresh copy of `src`, safely below `root`."""
    rmtree_nofollow(dest, root)
    sync_tree(src, dest, root, ignore)
