"""
M05 — Unified Database & Storage Infrastructure Abstraction Layer.

Provides storage-backend-agnostic helpers (local FileSystemStorage & S3/Cloudflare R2)
so rendering, audio, and asset pipelines never rely on hard-coded `.path` assumptions
and can generate presigned URLs or temporary local copies safely.
"""
from __future__ import annotations

import os
import tempfile
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from django.conf import settings
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import connection


def is_s3_enabled() -> bool:
    return bool(getattr(settings, "USE_S3_STORAGE", False))


def _sanitize_rel_path(relative_path: str) -> str:
    cleaned = str(relative_path or "").replace("\\", "/").lstrip("/")
    parts = [p for p in cleaned.split("/") if p not in ("", ".")]
    if any(p == ".." for p in parts):
        raise ValueError("Path traversal is not permitted in storage keys.")
    if not parts:
        raise ValueError("Storage path cannot be empty.")
    return "/".join(parts)


def save_bytes(relative_path: str, data: bytes, overwrite: bool = False) -> str:
    """Save raw bytes to the active Django default_storage and return the stored key."""
    key = _sanitize_rel_path(relative_path)
    if overwrite and default_storage.exists(key):
        default_storage.delete(key)
    return default_storage.save(key, ContentFile(data))


def read_bytes(relative_path: str) -> bytes:
    """Read raw bytes from active default_storage (works for both local & S3/R2)."""
    key = _sanitize_rel_path(relative_path)
    with default_storage.open(key, "rb") as fh:
        return fh.read()


def delete_file(relative_path: str) -> bool:
    """Delete a file from active default_storage if it exists."""
    key = _sanitize_rel_path(relative_path)
    if default_storage.exists(key):
        default_storage.delete(key)
        return True
    return False


def get_file_size(relative_path: str) -> int:
    """Return file size in bytes without crashing if missing or remote."""
    if not relative_path:
        return 0
    try:
        key = _sanitize_rel_path(relative_path)
        return int(default_storage.size(key))
    except Exception:
        return 0


def get_file_url(relative_path: str, expires_in: int | None = None) -> str:
    """
    Return a public or presigned URL for a stored key.
    On S3/R2 with AWS_QUERYSTRING_AUTH=True, django-storages automatically signs the URL.
    """
    key = _sanitize_rel_path(relative_path)
    if expires_in is not None and is_s3_enabled():
        try:
            return default_storage.url(key, expire=int(expires_in))
        except TypeError:
            pass
    return default_storage.url(key)


@contextmanager
def local_file_path(relative_path: str) -> Iterator[Path]:
    """
    Yield a local filesystem Path for FFmpeg / Playwright / vtracer.
    - On local storage: yields the real path directly (zero copy).
    - On S3/R2 storage (where .path raises NotImplementedError): streams to a
      temporary file and cleans it up automatically on context exit.
    """
    key = _sanitize_rel_path(relative_path)
    try:
        direct = default_storage.path(key)
        yield Path(direct)
        return
    except NotImplementedError:
        pass

    suffix = Path(key).suffix or ".bin"
    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            with default_storage.open(key, "rb") as src:
                for chunk in iter(lambda: src.read(65536), b""):
                    tmp.write(chunk)
            tmp_path = Path(tmp.name)
        yield tmp_path
    finally:
        if tmp_path and tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


def compute_user_storage_bytes(user) -> int:
    """Compute real storage bytes used by a user's uploaded 2D assets and audio tracks."""
    from apps.assets.models import CartoonAsset2D
    from apps.audio.models import AudioTrackAsset

    total = 0
    if user and getattr(user, "is_authenticated", False):
        assets_qs = CartoonAsset2D.objects.filter(owner=user)
        audio_qs = AudioTrackAsset.objects.filter(owner=user)
    else:
        assets_qs = CartoonAsset2D.objects.filter(owner__isnull=True)
        audio_qs = AudioTrackAsset.objects.filter(owner__isnull=True)

    for a in assets_qs.only("image"):
        if a.image and a.image.name:
            total += get_file_size(a.image.name)
    for t in audio_qs.only("audio_file"):
        if t.audio_file and t.audio_file.name:
            total += get_file_size(t.audio_file.name)
    return total


def get_storage_diagnostics() -> dict:
    """Return live Database, Cache, and Media Storage diagnostics for Admin/Ops."""
    db_ok = False
    db_engine = settings.DATABASES["default"].get("ENGINE", "unknown")
    try:
        with connection.cursor() as cur:
            cur.execute("SELECT 1")
            db_ok = True
    except Exception:
        db_ok = False

    cache_ok = False
    try:
        cache.set("_vmaker_m05_probe", "1", timeout=10)
        cache_ok = cache.get("_vmaker_m05_probe") == "1"
    except Exception:
        cache_ok = False

    media_files = 0
    media_bytes = 0
    media_root = Path(settings.MEDIA_ROOT)
    if not is_s3_enabled() and media_root.exists():
        for root_dir, _, files in os.walk(media_root):
            for fname in files:
                fpath = Path(root_dir) / fname
                try:
                    media_bytes += fpath.stat().st_size
                    media_files += 1
                except OSError:
                    pass

    return {
        "database": {
            "ok": db_ok,
            "engine": db_engine.split(".")[-1],
            "conn_max_age": settings.DATABASES["default"].get("CONN_MAX_AGE", 0),
        },
        "cache": {
            "ok": cache_ok,
            "backend": settings.CACHES["default"]["BACKEND"].split(".")[-1],
        },
        "storage": {
            "backend": "s3" if is_s3_enabled() else "local",
            "presigned_urls": bool(getattr(settings, "AWS_QUERYSTRING_AUTH", False)) if is_s3_enabled() else False,
            "media_url": settings.MEDIA_URL,
            "local_file_count": media_files,
            "local_total_bytes": media_bytes,
            "local_total_mb": round(media_bytes / (1024 * 1024), 2),
        },
    }
