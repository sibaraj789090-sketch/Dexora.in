"""Persistent Supabase PostgreSQL (Session Pooler) + Supabase Storage data layer for Daxora."""

from __future__ import annotations

from contextlib import contextmanager
import hashlib
import hmac
import logging
import os
import re
import secrets
import sqlite3
import threading
import time
from typing import Any, Iterator
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

try:
    import psycopg
    from psycopg.rows import dict_row
except ImportError:  # pragma: no cover
    psycopg = None  # type: ignore[assignment]
    dict_row = None  # type: ignore[assignment]

try:
    from psycopg_pool import ConnectionPool
except ImportError:  # pragma: no cover
    ConnectionPool = None  # type: ignore[assignment]

from services.supabase_storage import SupabaseStorageError, SupabaseStorageService

logger = logging.getLogger("video_downloader.site_store")

EMAIL_RE = re.compile(r"^[^\s@<>\"']+@[^\s@<>\"']+\.[^\s@<>\"']{2,}$")
USERNAME_RE = re.compile(r"^[a-zA-Z0-9._@-]{3,64}$")
SOCIAL_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
BARE_DOMAIN_RE = re.compile(r"^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(?:[/:?#].*)?$")

REQUIRED_TABLES: tuple[str, ...] = (
    "site_settings",
    "social_links",
    "owner_avatar",
    "admin_auth",
    "admin_sessions",
)

BUILTIN_SOCIAL_PLATFORMS: tuple[tuple[str, str, int], ...] = (
    ("instagram", "Instagram", 0),
    ("youtube", "YouTube", 1),
    ("facebook", "Facebook", 2),
    ("telegram", "Telegram", 3),
    ("whatsapp", "WhatsApp", 4),
)

ALLOWED_PLATFORMS: frozenset[str] = frozenset(
    {"instagram", "youtube", "facebook", "telegram", "whatsapp", "custom"}
)

DEFAULT_SITE_SETTINGS: dict[str, str] = {
    "site_name": "Daxora",
    "site_tagline": "",
    "owner_name": "",
    "owner_role": "",
    "contact_email": "",
    "social_section_title": "Connect With Us",
    "social_section_subtitle": "",
    "show_owner_photo": "true",
    "show_social_section": "true",
}

MAX_SOCIAL_LINKS = 20
MIN_PASSWORD_LENGTH = 10
MAX_PASSWORD_LENGTH = 128

# Strict magic-byte image signatures (blocks SVG/HTML/JS/polyglot uploads)
ALLOWED_IMAGE_SIGNATURES: tuple[tuple[str, str, Any], ...] = (
    ("image/jpeg", "jpg", lambda b: len(b) >= 3 and b[:3] == b"\xff\xd8\xff"),
    ("image/png", "png", lambda b: len(b) >= 8 and b[:8] == b"\x89PNG\r\n\x1a\n"),
    ("image/webp", "webp", lambda b: len(b) >= 12 and b[:4] == b"RIFF" and b[8:12] == b"WEBP"),
)


class SiteStoreError(Exception):
    """Sanitized service error for admin, database, and site settings operations."""

    def __init__(self, code: str, message: str, http_status: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.http_status = http_status


def _hash_password_scrypt(password: str, salt_hex: str) -> str:
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=bytes.fromhex(salt_hex),
        n=16384,
        r=8,
        p=1,
        dklen=64,
    )
    return derived.hex()


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _validate_http_url(raw_url: str) -> str:
    cleaned = (raw_url or "").strip()
    if not cleaned:
        return ""
    if len(cleaned) > 500:
        raise SiteStoreError("INVALID_URL", "Social media URL is too long (max 500 characters).", 400)

    if "://" not in cleaned and not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", cleaned):
        if BARE_DOMAIN_RE.match(cleaned):
            cleaned = f"https://{cleaned}"

    parsed = urlparse(cleaned)
    scheme = (parsed.scheme or "").lower()
    if scheme not in ("https", "http"):
        raise SiteStoreError(
            "INVALID_URL",
            "Social media URLs must start with https:// or http://.",
            400,
        )
    if not parsed.netloc or not parsed.hostname or "." not in parsed.hostname:
        raise SiteStoreError("INVALID_URL", "Please enter a valid social media URL.", 400)
    return cleaned


def _validate_email(raw_email: str) -> str:
    cleaned = (raw_email or "").strip()
    if not cleaned:
        return ""
    if len(cleaned) > 160 or not EMAIL_RE.match(cleaned):
        raise SiteStoreError("INVALID_EMAIL", "Please enter a valid contact email address.", 400)
    return cleaned


def _detect_image_type(raw_bytes: bytes) -> tuple[str, str]:
    """Validate uploaded avatar bytes by magic signature (JPEG, PNG, WebP only)."""
    for mime_type, ext, matcher in ALLOWED_IMAGE_SIGNATURES:
        if matcher(raw_bytes):
            return mime_type, ext
    raise SiteStoreError(
        "INVALID_IMAGE_TYPE",
        "Unsupported image file. Please upload a valid JPG, PNG, or WebP image.",
        400,
    )


def prepare_postgres_dsn(raw_url: str) -> str:
    """Normalize DATABASE_URL for Supabase PostgreSQL Session Pooler with required SSL."""
    cleaned = (raw_url or "").strip()
    if not cleaned:
        return ""
    if cleaned.startswith("postgres://"):
        cleaned = "postgresql://" + cleaned[len("postgres://") :]
    if not cleaned.startswith("postgresql://"):
        return ""

    parsed = urlparse(cleaned)
    query_params = dict(parse_qsl(parsed.query, keep_blank_values=True))
    hostname = (parsed.hostname or "").lower()

    # Enforce TLS for Supabase and all remote PostgreSQL hosts unless explicitly overridden
    is_local_host = hostname in ("localhost", "127.0.0.1", "::1")
    if "sslmode" not in query_params and not is_local_host:
        query_params["sslmode"] = "require"

    rebuilt = parsed._replace(query=urlencode(query_params))
    return urlunparse(rebuilt)


def describe_postgres_target_safely(dsn: str) -> dict[str, Any]:
    """Return non-sensitive connection metadata for logs (NEVER includes username or password)."""
    if not dsn:
        return {}
    parsed = urlparse(dsn)
    hostname = (parsed.hostname or "").lower()
    port = parsed.port or 5432
    dbname = (parsed.path or "").lstrip("/") or "postgres"
    query_params = dict(parse_qsl(parsed.query, keep_blank_values=True))
    is_supabase_pooler = "pooler.supabase.com" in hostname
    pooler_mode = (
        "session_pooler"
        if is_supabase_pooler and port == 5432
        else "transaction_pooler"
        if is_supabase_pooler and port == 6543
        else "direct"
    )
    return {
        "host": hostname or "unknown",
        "port": port,
        "database": dbname,
        "sslmode": query_params.get("sslmode", "default"),
        "pooler_mode": pooler_mode,
    }


def _scrub_error_for_log(exc: BaseException) -> str:
    """Sanitize database exception messages so credentials/DSNs never appear in logs."""
    msg = str(exc)
    msg = re.sub(r"postgres(?:ql)?://[^\s\"']+", "postgresql://[REDACTED]", msg, flags=re.IGNORECASE)
    msg = re.sub(r"password=[^\s&\"']+", "password=[REDACTED]", msg, flags=re.IGNORECASE)
    return msg[:300]


class _DBSession:
    """Thin parameterized query adapter supporting PostgreSQL (and local dev SQLite only when DATABASE_URL is unset)."""

    def __init__(self, conn: Any, is_postgres: bool):
        self._conn = conn
        self.is_postgres = is_postgres

    def _prepare_sql(self, sql: str) -> str:
        return sql.replace("?", "%s") if self.is_postgres else sql

    def execute(self, sql: str, params: tuple[Any, ...] = ()) -> Any:
        prepared = self._prepare_sql(sql)
        return self._conn.execute(prepared, params)

    def executemany(self, sql: str, seq_of_params: list[tuple[Any, ...]]) -> None:
        prepared = self._prepare_sql(sql)
        if self.is_postgres:
            with self._conn.cursor() as cur:
                cur.executemany(prepared, seq_of_params)
        else:
            self._conn.executemany(prepared, seq_of_params)

    def fetchone(self, sql: str, params: tuple[Any, ...] = ()) -> Any:
        return self.execute(sql, params).fetchone()

    def fetchall(self, sql: str, params: tuple[Any, ...] = ()) -> list[Any]:
        return list(self.execute(sql, params).fetchall())


class SiteStore:
    """Persistent PostgreSQL (Supabase Session Pooler) + Supabase Storage manager for Daxora."""

    def __init__(
        self,
        data_dir: str,
        max_avatar_size_bytes: int,
        env_admin_username: str = "admin",
        env_admin_password: str = "",
        session_ttl_seconds: int = 43200,
        database_url: str = "",
        db_pool_min_size: int = 1,
        db_pool_max_size: int = 5,
        db_connect_timeout_seconds: int = 10,
        supabase_url: str = "",
        supabase_service_role_key: str = "",
        supabase_storage_bucket: str = "daxora-assets",
        is_render: bool = False,
        persistent_dir_explicit: bool = False,
    ):
        self.data_dir = os.path.realpath(data_dir)
        self.uploads_dir = os.path.realpath(os.path.join(self.data_dir, "uploads"))
        self.db_path = os.path.join(self.data_dir, "daxora_site.db")
        self.max_avatar_size_bytes = max_avatar_size_bytes
        self.env_admin_username = (env_admin_username or "admin").strip() or "admin"
        self.env_admin_password = env_admin_password or ""
        self.session_ttl_seconds = max(300, int(session_ttl_seconds))
        self.is_render = bool(is_render)
        self.persistent_dir_explicit = bool(persistent_dir_explicit)
        self._lock = threading.RLock()

        self._raw_database_url_present = bool((database_url or "").strip())
        self._database_url = prepare_postgres_dsn(database_url)
        self._db_pool_min_size = max(1, int(db_pool_min_size))
        self._db_pool_max_size = max(self._db_pool_min_size, min(20, int(db_pool_max_size)))
        self._db_connect_timeout = max(3, int(db_connect_timeout_seconds))
        self._pg_pool: Any = None

        self.db_connected = False
        self.db_initialized = False
        self.db_last_error: str | None = None
        self.db_target_summary: dict[str, Any] = {}

        # Optional Supabase Storage client for persistent owner avatar files
        self.supabase_storage = SupabaseStorageService(
            supabase_url=supabase_url,
            service_role_key=supabase_service_role_key,
            bucket_name=supabase_storage_bucket,
            max_file_size_bytes=max_avatar_size_bytes,
        )

        # Determine database engine strictly without silent SQLite replacement when DATABASE_URL is configured
        if self._raw_database_url_present:
            self._use_postgres = True
            self.storage_mode = "postgresql"
            if not self._database_url:
                self.db_last_error = "DATABASE_URL is invalid; expected a postgresql:// or postgres:// URI."
                logger.error("PostgreSQL configuration error: %s", self.db_last_error)
            elif psycopg is None:
                self.db_last_error = "psycopg driver is not installed on the server."
                logger.error("PostgreSQL configuration error: %s", self.db_last_error)
            else:
                self.db_target_summary = describe_postgres_target_safely(self._database_url)
                self._startup_connect_and_migrate_postgres()
        elif self.is_render and not self.persistent_dir_explicit:
            # On Render without DATABASE_URL or explicit persistent disk: do NOT silently store in ephemeral SQLite
            self._use_postgres = True
            self.storage_mode = "postgresql_unconfigured"
            self.db_last_error = "DATABASE_URL environment variable is not set on Render."
            logger.error(
                "DATABASE_URL is not configured on Render. Set DATABASE_URL to your Supabase PostgreSQL Session Pooler URI."
            )
        else:
            # Local development sandbox fallback ONLY when DATABASE_URL is unset outside Render
            self._use_postgres = False
            self.storage_mode = "sqlite_persistent"
            os.makedirs(self.data_dir, mode=0o750, exist_ok=True)
            os.makedirs(self.uploads_dir, mode=0o750, exist_ok=True)
            self._init_db()
            self.db_connected = True
            self.db_initialized = True
            logger.info("Initialized local development SiteStore (storage_mode=%s)", self.storage_mode)

    def _open_postgres_pool(self) -> None:
        if self._pg_pool is not None or not self._database_url or psycopg is None:
            return
        conn_kwargs: dict[str, Any] = {
            "row_factory": dict_row,
            # Disable auto-prepared statements for full compatibility with Supabase Session/Transaction Poolers
            "prepare_threshold": None,
            "connect_timeout": self._db_connect_timeout,
        }
        if ConnectionPool is not None:
            self._pg_pool = ConnectionPool(
                conninfo=self._database_url,
                min_size=self._db_pool_min_size,
                max_size=self._db_pool_max_size,
                timeout=float(self._db_connect_timeout),
                max_idle=300.0,
                kwargs=conn_kwargs,
                open=True,
            )

    def _startup_connect_and_migrate_postgres(self) -> None:
        """Verify Supabase PostgreSQL connectivity at startup and run safe idempotent migrations."""
        target = self.db_target_summary
        logger.info(
            "Connecting to PostgreSQL database (host=%s, port=%s, db=%s, sslmode=%s, mode=%s)",
            target.get("host"),
            target.get("port"),
            target.get("database"),
            target.get("sslmode"),
            target.get("pooler_mode"),
        )
        try:
            self._open_postgres_pool()
            with self._connect_raw_postgres() as db:
                row = db.fetchone("SELECT 1 AS ok, current_database() AS db_name")
                if not row or int(row["ok"]) != 1:
                    raise RuntimeError("PostgreSQL startup connectivity probe returned unexpected result.")
            self._init_db()
            self.db_connected = True
            self.db_initialized = True
            self.db_last_error = None
            logger.info(
                "PostgreSQL startup check passed & schema verified (host=%s, db=%s, tables=%s, supabase_storage=%s)",
                target.get("host"),
                target.get("database"),
                ",".join(REQUIRED_TABLES),
                self.supabase_storage.configured,
            )
        except Exception as exc:
            self.db_connected = False
            self.db_last_error = _scrub_error_for_log(exc)
            if self._pg_pool is not None:
                try:
                    self._pg_pool.close()
                except Exception:
                    pass
                self._pg_pool = None
            logger.error(
                "PostgreSQL startup connection failed (host=%s, port=%s, db=%s): %s",
                target.get("host"),
                target.get("port"),
                target.get("database"),
                self.db_last_error,
            )

    def _ensure_db_ready(self) -> None:
        if not self._use_postgres:
            return
        if not self._database_url:
            raise SiteStoreError(
                "DATABASE_NOT_CONFIGURED",
                "PostgreSQL DATABASE_URL is not configured on the server.",
                503,
            )
        if not self.db_initialized or not self.db_connected:
            with self._lock:
                if not self.db_initialized or not self.db_connected:
                    self._startup_connect_and_migrate_postgres()
        if not self.db_connected:
            raise SiteStoreError(
                "DATABASE_UNAVAILABLE",
                "Could not connect to the PostgreSQL database. Check DATABASE_URL and database availability.",
                503,
            )

    @contextmanager
    def _connect_raw_postgres(self) -> Iterator[_DBSession]:
        if psycopg is None or not self._database_url:
            raise SiteStoreError(
                "DATABASE_NOT_CONFIGURED",
                "PostgreSQL driver or DATABASE_URL is missing.",
                503,
            )
        if self._pg_pool is not None:
            with self._pg_pool.connection() as conn:
                try:
                    yield _DBSession(conn, is_postgres=True)
                    conn.commit()
                except Exception:
                    conn.rollback()
                    raise
        else:
            conn = psycopg.connect(
                self._database_url,
                row_factory=dict_row,
                prepare_threshold=None,
                connect_timeout=self._db_connect_timeout,
            )
            try:
                yield _DBSession(conn, is_postgres=True)
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

    @contextmanager
    def _connect(self) -> Iterator[_DBSession]:
        if self._use_postgres:
            self._ensure_db_ready()
            try:
                with self._connect_raw_postgres() as db:
                    yield db
            except SiteStoreError:
                raise
            except Exception as exc:
                self.db_connected = False
                self.db_last_error = _scrub_error_for_log(exc)
                logger.error("PostgreSQL query error: %s", self.db_last_error)
                raise SiteStoreError(
                    "DATABASE_ERROR",
                    "Database operation failed. Please try again shortly.",
                    503,
                )
        else:
            conn = sqlite3.connect(self.db_path, timeout=15.0)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA foreign_keys=ON")
            try:
                yield _DBSession(conn, is_postgres=False)
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

    def close(self) -> None:
        if self._pg_pool is not None:
            try:
                self._pg_pool.close()
            except Exception:
                pass
            self._pg_pool = None

    def check_database_health(self) -> dict[str, Any]:
        """Run a live SELECT 1 health check and return non-sensitive database status."""
        if self._use_postgres:
            if not self._database_url:
                return {
                    "database_configured": False,
                    "database_connected": False,
                    "database_engine": "postgresql",
                    "storage_mode": self.storage_mode,
                    "supabase_storage_configured": self.supabase_storage.configured,
                    "tables_verified": False,
                }
            try:
                self._ensure_db_ready()
                with self._connect_raw_postgres() as db:
                    row = db.fetchone("SELECT 1 AS ok")
                    connected = bool(row and int(row["ok"]) == 1)
                self.db_connected = connected
                return {
                    "database_configured": True,
                    "database_connected": connected,
                    "database_engine": "postgresql",
                    "storage_mode": self.storage_mode,
                    "pooler_mode": self.db_target_summary.get("pooler_mode"),
                    "supabase_storage_configured": self.supabase_storage.configured,
                    "tables_verified": self.db_initialized,
                }
            except Exception as exc:
                self.db_connected = False
                self.db_last_error = _scrub_error_for_log(exc)
                return {
                    "database_configured": True,
                    "database_connected": False,
                    "database_engine": "postgresql",
                    "storage_mode": self.storage_mode,
                    "pooler_mode": self.db_target_summary.get("pooler_mode"),
                    "supabase_storage_configured": self.supabase_storage.configured,
                    "tables_verified": self.db_initialized,
                }

        return {
            "database_configured": True,
            "database_connected": True,
            "database_engine": "sqlite",
            "storage_mode": self.storage_mode,
            "supabase_storage_configured": self.supabase_storage.configured,
            "tables_verified": self.db_initialized,
        }

    def _ensure_confined_upload_path(self, candidate_path: str) -> str:
        resolved = os.path.realpath(candidate_path)
        prefix = self.uploads_dir + os.sep
        if not resolved.startswith(prefix):
            raise SiteStoreError("INVALID_PATH", "Invalid storage path.", 400)
        return resolved

    def _write_disk_cache_atomic(self, filename: str, raw_bytes: bytes) -> str:
        os.makedirs(self.uploads_dir, mode=0o750, exist_ok=True)
        target_path = self._ensure_confined_upload_path(os.path.join(self.uploads_dir, filename))
        tmp_path = self._ensure_confined_upload_path(
            os.path.join(self.uploads_dir, f".tmp_{secrets.token_hex(4)}_{filename}")
        )
        try:
            with open(tmp_path, "wb") as handle:
                handle.write(raw_bytes)
            os.replace(tmp_path, target_path)
        except Exception:
            try:
                if os.path.exists(tmp_path):
                    os.unlink(tmp_path)
            except OSError:
                pass
            raise
        return target_path

    def _init_db(self) -> None:
        now = int(time.time())
        blob_type = "BYTEA" if self._use_postgres else "BLOB"
        int_ts_type = "BIGINT" if self._use_postgres else "INTEGER"

        statements = [
            f"""
            CREATE TABLE IF NOT EXISTS site_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at {int_ts_type} NOT NULL
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS social_links (
                id TEXT PRIMARY KEY,
                platform TEXT NOT NULL,
                label TEXT NOT NULL,
                url TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 0,
                is_custom INTEGER NOT NULL DEFAULT 0,
                sort_order INTEGER NOT NULL DEFAULT 0,
                updated_at {int_ts_type} NOT NULL
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS owner_avatar (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                sha256 TEXT NOT NULL,
                public_url TEXT,
                storage_provider TEXT NOT NULL DEFAULT 'postgresql',
                storage_bucket TEXT,
                storage_object_path TEXT,
                image_data {blob_type},
                updated_at {int_ts_type} NOT NULL
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS admin_auth (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                username TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                created_at {int_ts_type} NOT NULL,
                updated_at {int_ts_type} NOT NULL
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS admin_sessions (
                token_hash TEXT PRIMARY KEY,
                username TEXT NOT NULL,
                created_at {int_ts_type} NOT NULL,
                expires_at {int_ts_type} NOT NULL
            )
            """,
        ]

        ctx = self._connect_raw_postgres() if self._use_postgres else self._connect()
        with self._lock:
            with ctx as db:
                for stmt in statements:
                    db.execute(stmt)

                # Safe idempotent column migrations for pre-existing owner_avatar tables
                if db.is_postgres:
                    db.execute("ALTER TABLE owner_avatar ADD COLUMN IF NOT EXISTS public_url TEXT")
                    db.execute(
                        "ALTER TABLE owner_avatar ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'postgresql'"
                    )
                    db.execute("ALTER TABLE owner_avatar ADD COLUMN IF NOT EXISTS storage_bucket TEXT")
                    db.execute("ALTER TABLE owner_avatar ADD COLUMN IF NOT EXISTS storage_object_path TEXT")
                    db.execute("ALTER TABLE owner_avatar ADD COLUMN IF NOT EXISTS image_data BYTEA")
                else:
                    cols = {
                        str(r["name"])
                        for r in db.fetchall("PRAGMA table_info(owner_avatar)")
                    }
                    if "public_url" not in cols:
                        db.execute("ALTER TABLE owner_avatar ADD COLUMN public_url TEXT")
                    if "storage_provider" not in cols:
                        db.execute(
                            "ALTER TABLE owner_avatar ADD COLUMN storage_provider TEXT NOT NULL DEFAULT 'sqlite'"
                        )
                    if "storage_bucket" not in cols:
                        db.execute("ALTER TABLE owner_avatar ADD COLUMN storage_bucket TEXT")
                    if "storage_object_path" not in cols:
                        db.execute("ALTER TABLE owner_avatar ADD COLUMN storage_object_path TEXT")
                    if "image_data" not in cols:
                        db.execute("ALTER TABLE owner_avatar ADD COLUMN image_data BLOB")

                # Seed default settings only if missing
                for key, value in DEFAULT_SITE_SETTINGS.items():
                    db.execute(
                        """
                        INSERT INTO site_settings (key, value, updated_at)
                        VALUES (?, ?, ?)
                        ON CONFLICT(key) DO NOTHING
                        """,
                        (key, value, now),
                    )

                # Seed built-in social media slots disabled with empty URLs (never fake links)
                for platform_id, label, sort_order in BUILTIN_SOCIAL_PLATFORMS:
                    db.execute(
                        """
                        INSERT INTO social_links
                            (id, platform, label, url, enabled, is_custom, sort_order, updated_at)
                        VALUES (?, ?, ?, '', 0, 0, ?, ?)
                        ON CONFLICT(id) DO NOTHING
                        """,
                        (platform_id, platform_id, label, sort_order, now),
                    )

    # -------------------------------------------------------------------------
    # Admin Authentication & Sessions
    # -------------------------------------------------------------------------
    def is_env_admin_configured(self) -> bool:
        return bool(self.env_admin_password)

    def has_db_admin(self) -> bool:
        with self._lock:
            with self._connect() as db:
                row = db.fetchone("SELECT id FROM admin_auth WHERE id = 1")
                return row is not None

    def is_admin_configured(self) -> bool:
        return self.is_env_admin_configured() or self.has_db_admin()

    def setup_initial_admin(self, username: str, password: str) -> dict[str, Any]:
        """One-time atomic admin account setup when no env password or DB admin exists yet."""
        if self.is_env_admin_configured():
            raise SiteStoreError(
                "SETUP_LOCKED",
                "Administrator credentials are already configured on the server.",
                403,
            )

        cleaned_user = (username or "").strip()
        if not USERNAME_RE.match(cleaned_user):
            raise SiteStoreError(
                "INVALID_USERNAME",
                "Username must be 3–64 characters and contain only letters, numbers, dots, underscores, hyphens, or @.",
                400,
            )
        if not isinstance(password, str) or len(password) < MIN_PASSWORD_LENGTH or len(password) > MAX_PASSWORD_LENGTH:
            raise SiteStoreError(
                "WEAK_PASSWORD",
                f"Password must be between {MIN_PASSWORD_LENGTH} and {MAX_PASSWORD_LENGTH} characters.",
                400,
            )

        salt_hex = secrets.token_hex(16)
        password_hash = _hash_password_scrypt(password, salt_hex)
        now = int(time.time())

        integrity_errors: tuple[type[BaseException], ...] = (sqlite3.IntegrityError,)
        if psycopg is not None:
            integrity_errors = (sqlite3.IntegrityError, psycopg.IntegrityError)

        with self._lock:
            with self._connect() as db:
                try:
                    db.execute(
                        """
                        INSERT INTO admin_auth (id, username, password_hash, salt, created_at, updated_at)
                        VALUES (1, ?, ?, ?, ?, ?)
                        """,
                        (cleaned_user, password_hash, salt_hex, now, now),
                    )
                except integrity_errors:
                    raise SiteStoreError(
                        "SETUP_LOCKED",
                        "An administrator account has already been configured.",
                        403,
                    )

            token, expires_at = self._create_session_locked(cleaned_user)

        logger.info("Initial administrator account claimed via one-time setup")
        return {
            "token": token,
            "username": cleaned_user,
            "expires_at": expires_at,
            "env_managed": False,
        }

    def authenticate_admin(self, username: str, password: str) -> dict[str, Any]:
        cleaned_user = (username or "").strip()
        if not cleaned_user or not isinstance(password, str) or not password:
            raise SiteStoreError("INVALID_CREDENTIALS", "Invalid username or password.", 401)

        if self.is_env_admin_configured():
            user_ok = hmac.compare_digest(cleaned_user.lower(), self.env_admin_username.lower())
            pass_ok = hmac.compare_digest(
                hashlib.sha256(password.encode("utf-8")).digest(),
                hashlib.sha256(self.env_admin_password.encode("utf-8")).digest(),
            )
            if not (user_ok and pass_ok):
                raise SiteStoreError("INVALID_CREDENTIALS", "Invalid username or password.", 401)
            with self._lock:
                token, expires_at = self._create_session_locked(self.env_admin_username)
            return {
                "token": token,
                "username": self.env_admin_username,
                "expires_at": expires_at,
                "env_managed": True,
            }

        with self._lock:
            with self._connect() as db:
                row = db.fetchone(
                    "SELECT username, password_hash, salt FROM admin_auth WHERE id = 1"
                )
            if row is None:
                raise SiteStoreError(
                    "ADMIN_NOT_CONFIGURED",
                    "Administrator setup is required before signing in.",
                    403,
                )
            computed = _hash_password_scrypt(password, str(row["salt"]))
            user_ok = hmac.compare_digest(cleaned_user.lower(), str(row["username"]).lower())
            pass_ok = hmac.compare_digest(computed, str(row["password_hash"]))
            if not (user_ok and pass_ok):
                raise SiteStoreError("INVALID_CREDENTIALS", "Invalid username or password.", 401)
            token, expires_at = self._create_session_locked(str(row["username"]))
            return {
                "token": token,
                "username": str(row["username"]),
                "expires_at": expires_at,
                "env_managed": False,
            }

    def _create_session_locked(self, username: str) -> tuple[str, int]:
        now = int(time.time())
        expires_at = now + self.session_ttl_seconds
        raw_token = secrets.token_urlsafe(36)
        token_hash = _hash_token(raw_token)
        with self._connect() as db:
            db.execute("DELETE FROM admin_sessions WHERE expires_at <= ?", (now,))
            db.execute(
                """
                INSERT INTO admin_sessions (token_hash, username, created_at, expires_at)
                VALUES (?, ?, ?, ?)
                """,
                (token_hash, username, now, expires_at),
            )
        return raw_token, expires_at

    def verify_session_token(self, token: str | None) -> str | None:
        if not token or len(token) < 20 or len(token) > 256:
            return None
        now = int(time.time())
        token_hash = _hash_token(token)
        with self._lock:
            with self._connect() as db:
                row = db.fetchone(
                    "SELECT username, expires_at FROM admin_sessions WHERE token_hash = ?",
                    (token_hash,),
                )
                if row is None:
                    return None
                if int(row["expires_at"]) <= now:
                    db.execute("DELETE FROM admin_sessions WHERE token_hash = ?", (token_hash,))
                    return None
                return str(row["username"])

    def revoke_session_token(self, token: str | None) -> None:
        if not token:
            return
        token_hash = _hash_token(token)
        with self._lock:
            with self._connect() as db:
                db.execute("DELETE FROM admin_sessions WHERE token_hash = ?", (token_hash,))

    def change_admin_password(
        self, current_password: str, new_password: str, current_token: str | None = None
    ) -> None:
        if self.is_env_admin_configured():
            raise SiteStoreError(
                "ENV_MANAGED_AUTH",
                "Admin password is managed by the server ADMIN_PASSWORD environment variable. Update it in your hosting dashboard.",
                400,
            )
        if not isinstance(new_password, str) or len(new_password) < MIN_PASSWORD_LENGTH or len(new_password) > MAX_PASSWORD_LENGTH:
            raise SiteStoreError(
                "WEAK_PASSWORD",
                f"New password must be between {MIN_PASSWORD_LENGTH} and {MAX_PASSWORD_LENGTH} characters.",
                400,
            )

        with self._lock:
            with self._connect() as db:
                row = db.fetchone("SELECT password_hash, salt FROM admin_auth WHERE id = 1")
                if row is None:
                    raise SiteStoreError("ADMIN_NOT_CONFIGURED", "Admin account not configured.", 403)
                computed = _hash_password_scrypt(current_password or "", str(row["salt"]))
                if not hmac.compare_digest(computed, str(row["password_hash"])):
                    raise SiteStoreError("INVALID_CREDENTIALS", "Current password is incorrect.", 401)

                new_salt = secrets.token_hex(16)
                new_hash = _hash_password_scrypt(new_password, new_salt)
                now = int(time.time())
                db.execute(
                    "UPDATE admin_auth SET password_hash = ?, salt = ?, updated_at = ? WHERE id = 1",
                    (new_hash, new_salt, now),
                )
                if current_token:
                    keep_hash = _hash_token(current_token)
                    db.execute("DELETE FROM admin_sessions WHERE token_hash != ?", (keep_hash,))
                else:
                    db.execute("DELETE FROM admin_sessions")

    # -------------------------------------------------------------------------
    # Settings, Social Links & Avatar Management
    # -------------------------------------------------------------------------
    def _read_settings_map(self, db: _DBSession) -> tuple[dict[str, str], int]:
        rows = db.fetchall("SELECT key, value, updated_at FROM site_settings")
        data = dict(DEFAULT_SITE_SETTINGS)
        max_updated = 0
        for row in rows:
            data[str(row["key"])] = str(row["value"])
            if int(row["updated_at"]) > max_updated:
                max_updated = int(row["updated_at"])
        return data, max_updated

    def _read_social_links(self, db: _DBSession, only_enabled: bool = False) -> list[dict[str, Any]]:
        if only_enabled:
            rows = db.fetchall(
                """
                SELECT id, platform, label, url, enabled, is_custom, sort_order, updated_at
                FROM social_links
                WHERE enabled = 1 AND url != ''
                ORDER BY sort_order ASC, id ASC
                """
            )
        else:
            rows = db.fetchall(
                """
                SELECT id, platform, label, url, enabled, is_custom, sort_order, updated_at
                FROM social_links
                ORDER BY sort_order ASC, id ASC
                """
            )

        links: list[dict[str, Any]] = []
        for row in rows:
            url_val = str(row["url"] or "").strip()
            if only_enabled and not (url_val.startswith("https://") or url_val.startswith("http://")):
                continue
            links.append(
                {
                    "id": str(row["id"]),
                    "platform": str(row["platform"]),
                    "label": str(row["label"]),
                    "url": url_val,
                    "enabled": bool(row["enabled"]),
                    "is_custom": bool(row["is_custom"]),
                    "sort_order": int(row["sort_order"]),
                    "updated_at": int(row["updated_at"]),
                }
            )
        return links

    def _read_avatar_meta(self, db: _DBSession, include_bytes: bool = False) -> dict[str, Any] | None:
        if include_bytes:
            row = db.fetchone(
                """
                SELECT filename, mime_type, file_size, sha256, public_url,
                       storage_provider, storage_bucket, storage_object_path,
                       image_data, updated_at
                FROM owner_avatar WHERE id = 1
                """
            )
        else:
            row = db.fetchone(
                """
                SELECT filename, mime_type, file_size, sha256, public_url,
                       storage_provider, storage_bucket, storage_object_path,
                       updated_at,
                       CASE WHEN image_data IS NOT NULL THEN 1 ELSE 0 END AS has_db_bytes
                FROM owner_avatar WHERE id = 1
                """
            )
        if row is None:
            return None

        filename = str(row["filename"])
        public_url = str(row["public_url"] or "").strip() or None
        if public_url and not public_url.startswith("https://"):
            public_url = None

        confined: str | None = None
        if not public_url:
            try:
                candidate = self._ensure_confined_upload_path(os.path.join(self.uploads_dir, filename))
                if os.path.isfile(candidate):
                    confined = candidate
            except SiteStoreError:
                confined = None

        raw_bytes: bytes | None = None
        if include_bytes:
            blob = row["image_data"]
            if blob is not None:
                raw_bytes = bytes(blob)
            has_bytes = bool(raw_bytes)
        else:
            has_bytes = bool(row["has_db_bytes"])

        # Avatar is available if backed by Supabase Storage public URL, DB bytes, or confined local file
        if not public_url and confined is None and not has_bytes:
            return None

        return {
            "filename": filename,
            "mime_type": str(row["mime_type"]),
            "file_size": int(row["file_size"]),
            "sha256": str(row["sha256"]),
            "public_url": public_url,
            "storage_provider": str(row["storage_provider"] or "postgresql"),
            "storage_bucket": str(row["storage_bucket"] or "") or None,
            "storage_object_path": str(row["storage_object_path"] or "") or None,
            "updated_at": int(row["updated_at"]),
            "file_path": confined,
            "image_data": raw_bytes,
        }

    def _build_avatar_public_url(self, avatar: dict[str, Any] | None) -> str | None:
        if not avatar:
            return None
        version = f"{avatar['updated_at']}-{avatar['sha256'][:8]}"
        if avatar.get("public_url"):
            sep = "&" if "?" in avatar["public_url"] else "?"
            return f"{avatar['public_url']}{sep}v={version}"
        return f"/api/site/avatar?v={version}"

    def get_public_site_config(self) -> dict[str, Any]:
        """Return safe, public-only website configuration from PostgreSQL (never exposes admin data)."""
        with self._lock:
            with self._connect() as db:
                settings, updated_at = self._read_settings_map(db)
                enabled_links = self._read_social_links(db, only_enabled=True)
                avatar = self._read_avatar_meta(db, include_bytes=False)

        show_owner_photo = settings.get("show_owner_photo", "true").lower() == "true"
        show_social_section = settings.get("show_social_section", "true").lower() == "true"
        avatar_url = self._build_avatar_public_url(avatar) if show_owner_photo else None

        return {
            "site_name": settings.get("site_name") or "Daxora",
            "site_tagline": settings.get("site_tagline") or "",
            "owner_name": settings.get("owner_name") or "",
            "owner_role": settings.get("owner_role") or "",
            "contact_email": settings.get("contact_email") or "",
            "social_section_title": settings.get("social_section_title") or "Connect With Us",
            "social_section_subtitle": settings.get("social_section_subtitle") or "",
            "show_owner_photo": show_owner_photo,
            "show_social_section": show_social_section,
            "owner_photo_url": avatar_url,
            "owner_photo_updated_at": avatar["updated_at"] if avatar else None,
            "social_links": [
                {
                    "id": item["id"],
                    "platform": item["platform"],
                    "label": item["label"],
                    "url": item["url"],
                    "is_custom": item["is_custom"],
                }
                for item in enabled_links
            ],
            "updated_at": max(
                updated_at,
                avatar["updated_at"] if avatar else 0,
                max((item["updated_at"] for item in enabled_links), default=0),
            ),
        }

    def get_admin_site_config(self) -> dict[str, Any]:
        """Return full site configuration for authenticated admins from the same DB tables."""
        with self._lock:
            with self._connect() as db:
                settings, updated_at = self._read_settings_map(db)
                all_links = self._read_social_links(db, only_enabled=False)
                avatar = self._read_avatar_meta(db, include_bytes=False)

        return {
            "settings": {
                "site_name": settings.get("site_name") or "Daxora",
                "site_tagline": settings.get("site_tagline") or "",
                "owner_name": settings.get("owner_name") or "",
                "owner_role": settings.get("owner_role") or "",
                "contact_email": settings.get("contact_email") or "",
                "social_section_title": settings.get("social_section_title") or "Connect With Us",
                "social_section_subtitle": settings.get("social_section_subtitle") or "",
                "show_owner_photo": settings.get("show_owner_photo", "true").lower() == "true",
                "show_social_section": settings.get("show_social_section", "true").lower() == "true",
            },
            "owner_photo": (
                {
                    "url": self._build_avatar_public_url(avatar),
                    "mime_type": avatar["mime_type"],
                    "file_size": avatar["file_size"],
                    "storage_provider": avatar["storage_provider"],
                    "updated_at": avatar["updated_at"],
                }
                if avatar
                else None
            ),
            "social_links": all_links,
            "meta": {
                "env_managed_auth": self.is_env_admin_configured(),
                "max_avatar_size_mb": round(self.max_avatar_size_bytes / (1024 * 1024), 1),
                "storage_mode": self.storage_mode,
                "supabase_storage_configured": self.supabase_storage.configured,
                "is_ephemeral_render": self.storage_mode not in ("postgresql", "sqlite_persistent"),
                "updated_at": updated_at,
            },
        }

    def update_settings(self, payload: dict[str, Any]) -> dict[str, Any]:
        if not isinstance(payload, dict):
            raise SiteStoreError("INVALID_BODY", "Expected JSON object.", 400)

        updates: dict[str, str] = {}

        if "site_name" in payload:
            val = str(payload.get("site_name") or "").strip()
            if not val or len(val) > 60:
                raise SiteStoreError("INVALID_FIELD", "Site name must be 1–60 characters.", 400)
            updates["site_name"] = val

        if "site_tagline" in payload:
            val = str(payload.get("site_tagline") or "").strip()
            if len(val) > 160:
                raise SiteStoreError("INVALID_FIELD", "Site tagline must be 160 characters or fewer.", 400)
            updates["site_tagline"] = val

        if "owner_name" in payload:
            val = str(payload.get("owner_name") or "").strip()
            if len(val) > 80:
                raise SiteStoreError("INVALID_FIELD", "Owner name must be 80 characters or fewer.", 400)
            updates["owner_name"] = val

        if "owner_role" in payload:
            val = str(payload.get("owner_role") or "").strip()
            if len(val) > 80:
                raise SiteStoreError("INVALID_FIELD", "Owner role must be 80 characters or fewer.", 400)
            updates["owner_role"] = val

        if "contact_email" in payload:
            updates["contact_email"] = _validate_email(str(payload.get("contact_email") or ""))

        if "social_section_title" in payload:
            val = str(payload.get("social_section_title") or "").strip() or "Connect With Us"
            if len(val) > 80:
                raise SiteStoreError("INVALID_FIELD", "Section title must be 80 characters or fewer.", 400)
            updates["social_section_title"] = val

        if "social_section_subtitle" in payload:
            val = str(payload.get("social_section_subtitle") or "").strip()
            if len(val) > 200:
                raise SiteStoreError("INVALID_FIELD", "Section subtitle must be 200 characters or fewer.", 400)
            updates["social_section_subtitle"] = val

        if "show_owner_photo" in payload:
            if not isinstance(payload["show_owner_photo"], bool):
                raise SiteStoreError("INVALID_FIELD", "show_owner_photo must be a boolean.", 400)
            updates["show_owner_photo"] = "true" if payload["show_owner_photo"] else "false"

        if "show_social_section" in payload:
            if not isinstance(payload["show_social_section"], bool):
                raise SiteStoreError("INVALID_FIELD", "show_social_section must be a boolean.", 400)
            updates["show_social_section"] = "true" if payload["show_social_section"] else "false"

        if not updates:
            raise SiteStoreError("NO_CHANGES", "No recognized settings fields were provided.", 400)

        now = int(time.time())
        with self._lock:
            with self._connect() as db:
                for key, value in updates.items():
                    db.execute(
                        """
                        INSERT INTO site_settings (key, value, updated_at)
                        VALUES (?, ?, ?)
                        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                        """,
                        (key, value, now),
                    )
        return self.get_admin_site_config()

    def update_social_links(self, links_payload: Any) -> dict[str, Any]:
        if not isinstance(links_payload, list):
            raise SiteStoreError("INVALID_BODY", "Expected a list of social links.", 400)
        if len(links_payload) > MAX_SOCIAL_LINKS:
            raise SiteStoreError(
                "TOO_MANY_LINKS",
                f"Maximum {MAX_SOCIAL_LINKS} social media links are allowed.",
                400,
            )

        builtin_ids = {p[0] for p in BUILTIN_SOCIAL_PLATFORMS}
        validated_rows: list[tuple[str, str, str, str, int, int, int, int]] = []
        seen_ids: set[str] = set()
        now = int(time.time())

        for idx, raw_item in enumerate(links_payload):
            if not isinstance(raw_item, dict):
                raise SiteStoreError("INVALID_LINK", "Each social link entry must be an object.", 400)

            raw_id = str(raw_item.get("id") or "").strip()
            if not raw_id:
                raw_id = f"custom_{secrets.token_hex(4)}"
            if not SOCIAL_ID_RE.match(raw_id) or raw_id in seen_ids:
                raise SiteStoreError("INVALID_LINK_ID", "Invalid or duplicate social link identifier.", 400)
            seen_ids.add(raw_id)

            is_builtin = raw_id in builtin_ids
            platform = raw_id if is_builtin else str(raw_item.get("platform") or "custom").strip().lower()
            if platform not in ALLOWED_PLATFORMS:
                platform = "custom"

            label = str(raw_item.get("label") or "").strip()
            if not label or len(label) > 60:
                raise SiteStoreError("INVALID_LABEL", "Each social link label must be 1–60 characters.", 400)

            url_val = _validate_http_url(str(raw_item.get("url") or ""))
            enabled = bool(raw_item.get("enabled", False))
            if enabled and not url_val:
                raise SiteStoreError(
                    "MISSING_URL",
                    f'Please provide a valid URL before enabling "{label}".',
                    400,
                )

            sort_order = raw_item.get("sort_order", idx)
            try:
                sort_int = int(sort_order)
            except (TypeError, ValueError):
                sort_int = idx

            validated_rows.append(
                (
                    raw_id,
                    platform,
                    label,
                    url_val,
                    1 if enabled else 0,
                    0 if is_builtin else 1,
                    sort_int,
                    now,
                )
            )

        for platform_id, default_label, default_order in BUILTIN_SOCIAL_PLATFORMS:
            if platform_id not in seen_ids:
                validated_rows.append(
                    (platform_id, platform_id, default_label, "", 0, 0, default_order, now)
                )

        with self._lock:
            with self._connect() as db:
                db.execute("DELETE FROM social_links")
                db.executemany(
                    """
                    INSERT INTO social_links
                        (id, platform, label, url, enabled, is_custom, sort_order, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    validated_rows,
                )

        return self.get_admin_site_config()

    def save_owner_avatar(self, raw_bytes: bytes) -> dict[str, Any]:
        if not raw_bytes:
            raise SiteStoreError("EMPTY_FILE", "Please select an image file to upload.", 400)
        if len(raw_bytes) > self.max_avatar_size_bytes:
            max_mb = round(self.max_avatar_size_bytes / (1024 * 1024), 1)
            raise SiteStoreError(
                "FILE_TOO_LARGE",
                f"Profile photo exceeds the maximum allowed size ({max_mb} MB).",
                413,
            )

        mime_type, ext = _detect_image_type(raw_bytes)
        digest = hashlib.sha256(raw_bytes).hexdigest()
        now = int(time.time())
        filename = f"owner_avatar_{now}_{secrets.token_hex(4)}.{ext}"

        with self._lock:
            with self._connect() as db:
                previous = self._read_avatar_meta(db, include_bytes=False)

            public_url: str | None = None
            storage_bucket: str | None = None
            storage_object_path: str | None = None
            stored_blob: bytes | None = None
            target_disk_path: str | None = None

            if self.supabase_storage.configured:
                object_path = f"owner/{filename}"
                try:
                    uploaded = self.supabase_storage.upload_public_image(
                        object_path=object_path,
                        raw_bytes=raw_bytes,
                        mime_type=mime_type,
                    )
                except SupabaseStorageError as err:
                    raise SiteStoreError(err.code, err.message, err.http_status)
                public_url = uploaded["public_url"]
                storage_bucket = uploaded["bucket"]
                storage_object_path = uploaded["object_path"]
                storage_provider = "supabase_storage"
                stored_blob = None
            else:
                storage_provider = "postgresql" if self._use_postgres else "sqlite"
                stored_blob = raw_bytes
                target_disk_path = self._write_disk_cache_atomic(filename, raw_bytes)

            with self._connect() as db:
                db.execute(
                    """
                    INSERT INTO owner_avatar
                        (id, filename, mime_type, file_size, sha256, public_url,
                         storage_provider, storage_bucket, storage_object_path, image_data, updated_at)
                    VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        filename = excluded.filename,
                        mime_type = excluded.mime_type,
                        file_size = excluded.file_size,
                        sha256 = excluded.sha256,
                        public_url = excluded.public_url,
                        storage_provider = excluded.storage_provider,
                        storage_bucket = excluded.storage_bucket,
                        storage_object_path = excluded.storage_object_path,
                        image_data = excluded.image_data,
                        updated_at = excluded.updated_at
                    """,
                    (
                        filename,
                        mime_type,
                        len(raw_bytes),
                        digest,
                        public_url,
                        storage_provider,
                        storage_bucket,
                        storage_object_path,
                        stored_blob,
                        now,
                    ),
                )

            # Cleanup replaced avatar file from previous storage location
            if previous:
                if (
                    previous.get("storage_provider") == "supabase_storage"
                    and previous.get("storage_object_path")
                    and previous.get("storage_object_path") != storage_object_path
                ):
                    self.supabase_storage.delete_object(
                        previous.get("storage_bucket"),
                        previous.get("storage_object_path"),
                    )
                if previous.get("file_path") and previous["file_path"] != target_disk_path:
                    try:
                        if os.path.isfile(previous["file_path"]):
                            os.unlink(previous["file_path"])
                    except OSError:
                        logger.warning("Could not remove previous local owner avatar cache file")

        return self.get_admin_site_config()

    def remove_owner_avatar(self) -> dict[str, Any]:
        with self._lock:
            with self._connect() as db:
                previous = self._read_avatar_meta(db, include_bytes=False)
                db.execute("DELETE FROM owner_avatar WHERE id = 1")
            if previous:
                if previous.get("storage_provider") == "supabase_storage" and previous.get("storage_object_path"):
                    self.supabase_storage.delete_object(
                        previous.get("storage_bucket"),
                        previous.get("storage_object_path"),
                    )
                if previous.get("file_path"):
                    try:
                        if os.path.isfile(previous["file_path"]):
                            os.unlink(previous["file_path"])
                    except OSError:
                        logger.warning("Could not delete removed local owner avatar cache file")
        return self.get_admin_site_config()

    def get_owner_avatar_payload(self) -> dict[str, Any] | None:
        """Return Supabase Storage public URL, confined local cache path, or validated DB bytes."""
        with self._lock:
            with self._connect() as db:
                avatar = self._read_avatar_meta(db, include_bytes=False)
                if not avatar:
                    return None
                if avatar.get("public_url"):
                    return avatar
                if avatar.get("file_path") and os.path.isfile(avatar["file_path"]):
                    return avatar

                full_avatar = self._read_avatar_meta(db, include_bytes=True)
                if not full_avatar or not full_avatar.get("image_data"):
                    return None

                try:
                    full_avatar["file_path"] = self._write_disk_cache_atomic(
                        full_avatar["filename"], full_avatar["image_data"]
                    )
                except Exception:
                    full_avatar["file_path"] = None
                return full_avatar

    def get_owner_avatar_file(self) -> tuple[str, str, int, int] | None:
        payload = self.get_owner_avatar_payload()
        if not payload or not payload.get("file_path"):
            return None
        return (
            payload["file_path"],
            payload["mime_type"],
            payload["file_size"],
            payload["updated_at"],
        )
