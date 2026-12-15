"""Persistent SQLite storage, confined avatar uploads, and secure admin authentication for Daxora."""

from __future__ import annotations

import hashlib
import hmac
import logging
import os
import re
import secrets
import sqlite3
import threading
import time
from typing import Any
from urllib.parse import urlparse

logger = logging.getLogger("video_downloader.site_store")

EMAIL_RE = re.compile(r"^[^\s@<>\"']+@[^\s@<>\"']+\.[^\s@<>\"']{2,}$")
USERNAME_RE = re.compile(r"^[a-zA-Z0-9._@-]{3,64}$")
SOCIAL_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")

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
    """Sanitized service error for admin and site settings operations."""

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
    parsed = urlparse(cleaned)
    scheme = (parsed.scheme or "").lower()
    if scheme not in ("https", "http"):
        raise SiteStoreError(
            "INVALID_URL",
            "Social media URLs must start with https:// or http://.",
            400,
        )
    if not parsed.netloc or not parsed.hostname:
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


class SiteStore:
    """Thread-safe SQLite store and confined file manager for site settings and admin auth."""

    def __init__(
        self,
        data_dir: str,
        max_avatar_size_bytes: int,
        env_admin_username: str = "admin",
        env_admin_password: str = "",
        session_ttl_seconds: int = 43200,
    ):
        self.data_dir = os.path.realpath(data_dir)
        self.uploads_dir = os.path.realpath(os.path.join(self.data_dir, "uploads"))
        self.db_path = os.path.join(self.data_dir, "daxora_site.db")
        self.max_avatar_size_bytes = max_avatar_size_bytes
        self.env_admin_username = (env_admin_username or "admin").strip() or "admin"
        self.env_admin_password = env_admin_password or ""
        self.session_ttl_seconds = max(300, int(session_ttl_seconds))
        self._lock = threading.RLock()

        os.makedirs(self.data_dir, mode=0o750, exist_ok=True)
        os.makedirs(self.uploads_dir, mode=0o750, exist_ok=True)
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        return conn

    def _ensure_confined_upload_path(self, candidate_path: str) -> str:
        resolved = os.path.realpath(candidate_path)
        prefix = self.uploads_dir + os.sep
        if not resolved.startswith(prefix):
            raise SiteStoreError("INVALID_PATH", "Invalid storage path.", 400)
        return resolved

    def _init_db(self) -> None:
        now = int(time.time())
        with self._lock:
            with self._connect() as conn:
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS site_settings (
                        key TEXT PRIMARY KEY,
                        value TEXT NOT NULL,
                        updated_at INTEGER NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS social_links (
                        id TEXT PRIMARY KEY,
                        platform TEXT NOT NULL,
                        label TEXT NOT NULL,
                        url TEXT NOT NULL,
                        enabled INTEGER NOT NULL DEFAULT 0,
                        is_custom INTEGER NOT NULL DEFAULT 0,
                        sort_order INTEGER NOT NULL DEFAULT 0,
                        updated_at INTEGER NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS owner_avatar (
                        id INTEGER PRIMARY KEY CHECK (id = 1),
                        filename TEXT NOT NULL,
                        mime_type TEXT NOT NULL,
                        file_size INTEGER NOT NULL,
                        sha256 TEXT NOT NULL,
                        updated_at INTEGER NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS admin_auth (
                        id INTEGER PRIMARY KEY CHECK (id = 1),
                        username TEXT NOT NULL,
                        password_hash TEXT NOT NULL,
                        salt TEXT NOT NULL,
                        created_at INTEGER NOT NULL,
                        updated_at INTEGER NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS admin_sessions (
                        token_hash TEXT PRIMARY KEY,
                        username TEXT NOT NULL,
                        created_at INTEGER NOT NULL,
                        expires_at INTEGER NOT NULL
                    );
                    """
                )

                # Seed default settings only if missing
                for key, value in DEFAULT_SITE_SETTINGS.items():
                    conn.execute(
                        "INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)",
                        (key, value, now),
                    )

                # Seed built-in social media slots disabled with empty URLs (never fake links)
                for platform_id, label, sort_order in BUILTIN_SOCIAL_PLATFORMS:
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO social_links
                            (id, platform, label, url, enabled, is_custom, sort_order, updated_at)
                        VALUES (?, ?, ?, '', 0, 0, ?, ?)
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
            with self._connect() as conn:
                row = conn.execute("SELECT id FROM admin_auth WHERE id = 1").fetchone()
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

        with self._lock:
            with self._connect() as conn:
                try:
                    conn.execute(
                        """
                        INSERT INTO admin_auth (id, username, password_hash, salt, created_at, updated_at)
                        VALUES (1, ?, ?, ?, ?, ?)
                        """,
                        (cleaned_user, password_hash, salt_hex, now, now),
                    )
                except sqlite3.IntegrityError:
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
            # Constant-time comparison against server environment credentials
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
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT username, password_hash, salt FROM admin_auth WHERE id = 1"
                ).fetchone()
            if row is None:
                raise SiteStoreError(
                    "ADMIN_NOT_CONFIGURED",
                    "Administrator setup is required before signing in.",
                    403,
                )
            computed = _hash_password_scrypt(password, row["salt"])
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
        with self._connect() as conn:
            conn.execute("DELETE FROM admin_sessions WHERE expires_at <= ?", (now,))
            conn.execute(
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
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT username, expires_at FROM admin_sessions WHERE token_hash = ?",
                    (token_hash,),
                ).fetchone()
                if row is None:
                    return None
                if int(row["expires_at"]) <= now:
                    conn.execute("DELETE FROM admin_sessions WHERE token_hash = ?", (token_hash,))
                    return None
                return str(row["username"])

    def revoke_session_token(self, token: str | None) -> None:
        if not token:
            return
        token_hash = _hash_token(token)
        with self._lock:
            with self._connect() as conn:
                conn.execute("DELETE FROM admin_sessions WHERE token_hash = ?", (token_hash,))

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
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT password_hash, salt FROM admin_auth WHERE id = 1"
                ).fetchone()
                if row is None:
                    raise SiteStoreError("ADMIN_NOT_CONFIGURED", "Admin account not configured.", 403)
                computed = _hash_password_scrypt(current_password or "", row["salt"])
                if not hmac.compare_digest(computed, str(row["password_hash"])):
                    raise SiteStoreError("INVALID_CREDENTIALS", "Current password is incorrect.", 401)

                new_salt = secrets.token_hex(16)
                new_hash = _hash_password_scrypt(new_password, new_salt)
                now = int(time.time())
                conn.execute(
                    "UPDATE admin_auth SET password_hash = ?, salt = ?, updated_at = ? WHERE id = 1",
                    (new_hash, new_salt, now),
                )
                if current_token:
                    keep_hash = _hash_token(current_token)
                    conn.execute("DELETE FROM admin_sessions WHERE token_hash != ?", (keep_hash,))
                else:
                    conn.execute("DELETE FROM admin_sessions")

    # -------------------------------------------------------------------------
    # Settings, Social Links & Avatar Management
    # -------------------------------------------------------------------------
    def _read_settings_map(self, conn: sqlite3.Connection) -> tuple[dict[str, str], int]:
        rows = conn.execute("SELECT key, value, updated_at FROM site_settings").fetchall()
        data = dict(DEFAULT_SITE_SETTINGS)
        max_updated = 0
        for row in rows:
            data[str(row["key"])] = str(row["value"])
            if int(row["updated_at"]) > max_updated:
                max_updated = int(row["updated_at"])
        return data, max_updated

    def _read_social_links(self, conn: sqlite3.Connection, only_enabled: bool = False) -> list[dict[str, Any]]:
        if only_enabled:
            rows = conn.execute(
                """
                SELECT id, platform, label, url, enabled, is_custom, sort_order, updated_at
                FROM social_links
                WHERE enabled = 1 AND url != ''
                ORDER BY sort_order ASC, id ASC
                """
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, platform, label, url, enabled, is_custom, sort_order, updated_at
                FROM social_links
                ORDER BY sort_order ASC, id ASC
                """
            ).fetchall()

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

    def _read_avatar_meta(self, conn: sqlite3.Connection) -> dict[str, Any] | None:
        row = conn.execute(
            "SELECT filename, mime_type, file_size, sha256, updated_at FROM owner_avatar WHERE id = 1"
        ).fetchone()
        if row is None:
            return None
        file_path = os.path.join(self.uploads_dir, str(row["filename"]))
        try:
            confined = self._ensure_confined_upload_path(file_path)
        except SiteStoreError:
            return None
        if not os.path.isfile(confined):
            return None
        return {
            "filename": str(row["filename"]),
            "mime_type": str(row["mime_type"]),
            "file_size": int(row["file_size"]),
            "sha256": str(row["sha256"]),
            "updated_at": int(row["updated_at"]),
            "file_path": confined,
        }

    def get_public_site_config(self) -> dict[str, Any]:
        """Return safe, public-only website configuration (never exposes disabled links or admin data)."""
        with self._lock:
            with self._connect() as conn:
                settings, updated_at = self._read_settings_map(conn)
                enabled_links = self._read_social_links(conn, only_enabled=True)
                avatar = self._read_avatar_meta(conn)

        show_owner_photo = settings.get("show_owner_photo", "true").lower() == "true"
        show_social_section = settings.get("show_social_section", "true").lower() == "true"

        avatar_url = (
            f"/api/site/avatar?v={avatar['updated_at']}"
            if (avatar is not None and show_owner_photo)
            else None
        )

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
        """Return full site configuration for authenticated admins."""
        with self._lock:
            with self._connect() as conn:
                settings, updated_at = self._read_settings_map(conn)
                all_links = self._read_social_links(conn, only_enabled=False)
                avatar = self._read_avatar_meta(conn)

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
                    "url": f"/api/site/avatar?v={avatar['updated_at']}",
                    "mime_type": avatar["mime_type"],
                    "file_size": avatar["file_size"],
                    "updated_at": avatar["updated_at"],
                }
                if avatar
                else None
            ),
            "social_links": all_links,
            "meta": {
                "env_managed_auth": self.is_env_admin_configured(),
                "max_avatar_size_mb": round(self.max_avatar_size_bytes / (1024 * 1024), 1),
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
            with self._connect() as conn:
                for key, value in updates.items():
                    conn.execute(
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

        # Ensure all built-in slots always exist in the DB even if omitted
        for platform_id, default_label, default_order in BUILTIN_SOCIAL_PLATFORMS:
            if platform_id not in seen_ids:
                validated_rows.append(
                    (platform_id, platform_id, default_label, "", 0, 0, default_order, now)
                )

        with self._lock:
            with self._connect() as conn:
                conn.execute("DELETE FROM social_links")
                conn.executemany(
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
        target_path = self._ensure_confined_upload_path(os.path.join(self.uploads_dir, filename))

        with self._lock:
            with self._connect() as conn:
                previous = self._read_avatar_meta(conn)

            # Write atomically via temp file inside confined uploads directory
            tmp_path = self._ensure_confined_upload_path(os.path.join(self.uploads_dir, f".tmp_{filename}"))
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

            with self._connect() as conn:
                conn.execute(
                    """
                    INSERT INTO owner_avatar (id, filename, mime_type, file_size, sha256, updated_at)
                    VALUES (1, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        filename = excluded.filename,
                        mime_type = excluded.mime_type,
                        file_size = excluded.file_size,
                        sha256 = excluded.sha256,
                        updated_at = excluded.updated_at
                    """,
                    (filename, mime_type, len(raw_bytes), digest, now),
                )

            if previous and previous["file_path"] != target_path:
                try:
                    if os.path.isfile(previous["file_path"]):
                        os.unlink(previous["file_path"])
                except OSError:
                    logger.warning("Could not remove previous owner avatar file")

        return self.get_admin_site_config()

    def remove_owner_avatar(self) -> dict[str, Any]:
        with self._lock:
            with self._connect() as conn:
                previous = self._read_avatar_meta(conn)
                conn.execute("DELETE FROM owner_avatar WHERE id = 1")
            if previous:
                try:
                    if os.path.isfile(previous["file_path"]):
                        os.unlink(previous["file_path"])
                except OSError:
                    logger.warning("Could not delete removed owner avatar file")
        return self.get_admin_site_config()

    def get_owner_avatar_file(self) -> tuple[str, str, int, int] | None:
        """Return (confined_file_path, mime_type, file_size, updated_at) or None."""
        with self._lock:
            with self._connect() as conn:
                avatar = self._read_avatar_meta(conn)
        if not avatar:
            return None
        return (
            avatar["file_path"],
            avatar["mime_type"],
            avatar["file_size"],
            avatar["updated_at"],
        )
