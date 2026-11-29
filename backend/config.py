"""Configuration for the Video Downloader Flask backend."""

import os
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


class Config:
    HOST: str = os.environ.get("FLASK_HOST", "127.0.0.1")
    PORT: int = _int_env("FLASK_PORT", 5001)
    DEBUG: bool = os.environ.get("FLASK_DEBUG", "false").lower() == "true"

    # Limits & timeouts
    MAX_DOWNLOAD_SIZE_MB: int = _int_env("MAX_DOWNLOAD_SIZE_MB", 250)
    MAX_DOWNLOAD_SIZE_BYTES: int = MAX_DOWNLOAD_SIZE_MB * 1024 * 1024
    ANALYZE_TIMEOUT_SECONDS: int = _int_env("ANALYZE_TIMEOUT_SECONDS", 25)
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

    # CORS origins (comma-separated). Defaults to local dev origins.
    ALLOWED_ORIGINS: list[str] = [
        origin.strip()
        for origin in os.environ.get(
            "ALLOWED_ORIGINS",
            "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173",
        ).split(",")
        if origin.strip()
    ]
