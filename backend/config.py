"""Configuration for the Video Downloader Flask backend."""

import os
import re
import tempfile


def _int_env(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
        return value if value > 0 else default
    except ValueError:
        return default


def _bool_env(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name, "").strip().lower()
    if not raw:
        return default
    return raw in ("1", "true", "yes", "on")


def _parse_origins() -> list[str | re.Pattern[str]]:
    """Build explicit CORS origin list (and optional regex) without unsafe wildcards."""
    default_origins = (
        "https://dexora-in.vercel.app,"
        "https://dexora-in-git-main-ludo-team1.vercel.app,"
        "http://localhost:3000,"
        "http://127.0.0.1:3000,"
        "http://localhost:5173,"
        "http://127.0.0.1:5173"
    )
    raw_list = os.environ.get("ALLOWED_ORIGINS", default_origins)
    frontend_url = os.environ.get("FRONTEND_URL", "").strip()

    candidates = raw_list.split(",")
    if frontend_url:
        candidates.append(frontend_url)

    origins: list[str | re.Pattern[str]] = []
    seen: set[str] = set()
    for item in candidates:
        cleaned = item.strip().rstrip("/")
        if not cleaned or cleaned == "*":
            continue
        if cleaned not in seen:
            seen.add(cleaned)
            origins.append(cleaned)

    # Scoped regex for Dexora Vercel preview deployments (never wildcard *)
    default_regex = r"^https://dexora-[a-z0-9-]+\.vercel\.app$"
    origin_regex = os.environ.get("ALLOWED_ORIGIN_REGEX", default_regex).strip()
    if origin_regex and origin_regex.lower() != "none":
        try:
            origins.append(re.compile(origin_regex))
        except re.error:
            pass

    return origins


class Config:
    ENV: str = os.environ.get("FLASK_ENV", "production").strip().lower()
    HOST: str = os.environ.get("FLASK_HOST", "0.0.0.0" if os.environ.get("RENDER") else "127.0.0.1")
    PORT: int = _int_env("FLASK_PORT", _int_env("PORT", 5001))
    DEBUG: bool = _bool_env("FLASK_DEBUG", False)
    LOG_LEVEL: str = os.environ.get("LOG_LEVEL", "INFO").strip().upper()

    # Limits & timeouts
    MAX_DOWNLOAD_SIZE_MB: int = _int_env("MAX_DOWNLOAD_SIZE_MB", 250)
    MAX_DOWNLOAD_SIZE_BYTES: int = MAX_DOWNLOAD_SIZE_MB * 1024 * 1024
    ANALYZE_TIMEOUT_SECONDS: int = _int_env("ANALYZE_TIMEOUT_SECONDS", 30)
    DOWNLOAD_TIMEOUT_SECONDS: int = _int_env("DOWNLOAD_TIMEOUT_SECONDS", 180)
    SOCKET_TIMEOUT_SECONDS: int = _int_env("SOCKET_TIMEOUT_SECONDS", 15)
    MAX_CONCURRENT_DOWNLOADS: int = _int_env("MAX_CONCURRENT_DOWNLOADS", 4)

    # Rate limits (requests per window per IP)
    RATE_LIMIT_WINDOW_SECONDS: int = _int_env("RATE_LIMIT_WINDOW_SECONDS", 60)
    ANALYZE_RATE_LIMIT: int = _int_env("ANALYZE_RATE_LIMIT", 15)
    DOWNLOAD_RATE_LIMIT: int = _int_env("DOWNLOAD_RATE_LIMIT", 6)

    # Temporary storage & cleanup
    TEMP_ROOT_DIR: str = os.path.realpath(
        os.environ.get(
            "TEMP_DOWNLOAD_DIR",
            os.path.join(tempfile.gettempdir(), "video_downloader_tmp"),
        )
    )
    TEMP_FILE_TTL_SECONDS: int = _int_env("TEMP_FILE_TTL_SECONDS", 600)
    CLEANUP_INTERVAL_SECONDS: int = _int_env("CLEANUP_INTERVAL_SECONDS", 60)

    # CORS origins (explicit allowlist + optional scoped regex; wildcards rejected)
    ALLOWED_ORIGINS: list[str | re.Pattern[str]] = _parse_origins()
