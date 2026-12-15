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


CORE_PRODUCTION_ORIGINS: tuple[str, ...] = (
    "https://daxora.in",
    "https://www.daxora.in",
    "https://dexora-in-7ubx.vercel.app",
    "https://dexora-in.vercel.app",
    "https://dexora-in-git-main-ludo-team1.vercel.app",
    "https://dexora.in",
    "https://www.dexora.in",
    "https://ais-pre-tnrtdncjdulzg4tipxogow-645792423999.asia-southeast1.run.app",
)

LOCAL_DEV_ORIGINS: tuple[str, ...] = (
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
)


def _parse_origins() -> list[str | re.Pattern[str]]:
    """Build explicit CORS origin list (and optional scoped regex) without unsafe wildcards."""
    raw_list = os.environ.get("ALLOWED_ORIGINS", "")
    frontend_url = os.environ.get("FRONTEND_URL", "").strip()

    candidates: list[str] = list(CORE_PRODUCTION_ORIGINS)
    if os.environ.get("FLASK_ENV", "production").strip().lower() != "production" or not os.environ.get("RENDER"):
        candidates.extend(LOCAL_DEV_ORIGINS)
    if raw_list.strip():
        candidates.extend(raw_list.split(","))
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

    # Scoped regex for Daxora / Dexora Vercel preview deployments (never wildcard *)
    default_regex = r"^https://(dexora|daxora)-[a-z0-9-]+\.vercel\.app$"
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

    # Persistent storage for site settings, social links, and owner profile photo:
    # 1) Supabase PostgreSQL via Session Pooler DATABASE_URL (server-side secret only)
    # 2) Supabase Storage for persistent owner profile photo files (server-side service role key only)
    DATABASE_URL: str = os.environ.get("DATABASE_URL", "").strip()
    DB_POOL_MIN_SIZE: int = _int_env("DB_POOL_MIN_SIZE", 1)
    DB_POOL_MAX_SIZE: int = _int_env("DB_POOL_MAX_SIZE", 5)
    DB_CONNECT_TIMEOUT_SECONDS: int = _int_env("DB_CONNECT_TIMEOUT_SECONDS", 10)

    SUPABASE_URL: str = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    SUPABASE_SERVICE_ROLE_KEY: str = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    SUPABASE_STORAGE_BUCKET: str = (
        os.environ.get("SUPABASE_STORAGE_BUCKET", "daxora-assets").strip() or "daxora-assets"
    )

    IS_RENDER: bool = bool(os.environ.get("RENDER", "").strip())
    PERSISTENT_DATA_DIR_EXPLICIT: bool = bool(os.environ.get("PERSISTENT_DATA_DIR", "").strip())
    PERSISTENT_DATA_DIR: str = os.path.realpath(
        os.environ.get(
            "PERSISTENT_DATA_DIR",
            os.path.join(os.path.dirname(os.path.abspath(__file__)), "data"),
        )
    )
    MAX_AVATAR_SIZE_BYTES: int = _int_env("MAX_AVATAR_SIZE_MB", 5) * 1024 * 1024

    # Server-side Admin Dashboard configuration (never exposed to frontend)
    ADMIN_USERNAME: str = os.environ.get("ADMIN_USERNAME", "admin").strip() or "admin"
    ADMIN_PASSWORD: str = os.environ.get("ADMIN_PASSWORD", "")
    ADMIN_SESSION_TTL_SECONDS: int = _int_env("ADMIN_SESSION_TTL_SECONDS", 43200)
    ADMIN_LOGIN_RATE_LIMIT: int = _int_env("ADMIN_LOGIN_RATE_LIMIT", 6)

    # Deployment region metadata (provided automatically by Render as RENDER_REGION, e.g. "singapore" or "oregon")
    RENDER_REGION: str = os.environ.get("RENDER_REGION", "").strip().lower()

    # Optional server-side yt-dlp proxy configuration (never exposed to clients or logs)
    YTDLP_PROXY: str = os.environ.get("YTDLP_PROXY", "").strip()
    YTDLP_INSTAGRAM_PROXY: str = os.environ.get("YTDLP_INSTAGRAM_PROXY", "").strip()
    YTDLP_YOUTUBE_PROXY: str = os.environ.get("YTDLP_YOUTUBE_PROXY", "").strip()

    # Optional server-side yt-dlp cookies configuration (file path or base64 env var for Render Free tier)
    YTDLP_COOKIES_FILE: str = os.environ.get("YTDLP_COOKIES_FILE", "").strip()
    YTDLP_COOKIES_B64: str = os.environ.get("YTDLP_COOKIES_B64", "").strip()
    YTDLP_INSTAGRAM_COOKIES_FILE: str = os.environ.get("YTDLP_INSTAGRAM_COOKIES_FILE", "").strip()
    YTDLP_INSTAGRAM_COOKIES_B64: str = os.environ.get("YTDLP_INSTAGRAM_COOKIES_B64", "").strip()
    YTDLP_YOUTUBE_COOKIES_FILE: str = os.environ.get("YTDLP_YOUTUBE_COOKIES_FILE", "").strip()
    YTDLP_YOUTUBE_COOKIES_B64: str = os.environ.get("YTDLP_YOUTUBE_COOKIES_B64", "").strip()

    YTDLP_YOUTUBE_PLAYER_CLIENTS: tuple[str, ...] = tuple(
        c.strip()
        for c in os.environ.get("YTDLP_YOUTUBE_PLAYER_CLIENTS", "").split(",")
        if c.strip()
    )
    YTDLP_PO_TOKEN: str = os.environ.get("YTDLP_PO_TOKEN", "").strip()

    @classmethod
    def proxy_for_platform(cls, platform: str | None) -> str:
        if platform == "instagram" and cls.YTDLP_INSTAGRAM_PROXY:
            return cls.YTDLP_INSTAGRAM_PROXY
        if platform == "youtube" and cls.YTDLP_YOUTUBE_PROXY:
            return cls.YTDLP_YOUTUBE_PROXY
        return cls.YTDLP_PROXY

    @classmethod
    def has_any_proxy(cls) -> bool:
        return bool(cls.YTDLP_PROXY or cls.YTDLP_INSTAGRAM_PROXY or cls.YTDLP_YOUTUBE_PROXY)

    @classmethod
    def has_any_cookies(cls) -> bool:
        return bool(
            cls.YTDLP_COOKIES_FILE
            or cls.YTDLP_COOKIES_B64
            or cls.YTDLP_INSTAGRAM_COOKIES_FILE
            or cls.YTDLP_INSTAGRAM_COOKIES_B64
            or cls.YTDLP_YOUTUBE_COOKIES_FILE
            or cls.YTDLP_YOUTUBE_COOKIES_B64
        )

    # CORS origins (explicit allowlist + optional scoped regex; wildcards rejected)
    ALLOWED_ORIGINS: list[str | re.Pattern[str]] = _parse_origins()
