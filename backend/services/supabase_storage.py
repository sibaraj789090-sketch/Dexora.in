"""Server-side Supabase Storage client for persistent owner profile photo uploads."""

from __future__ import annotations

import json
import logging
import re
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlparse
from urllib.request import Request, urlopen

logger = logging.getLogger("video_downloader.supabase_storage")

BUCKET_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{1,62}$")
OBJECT_PATH_RE = re.compile(r"^[a-zA-Z0-9._/-]{1,200}$")
ALLOWED_SUPABASE_HOST_SUFFIXES = (".supabase.co", ".supabase.in")


class SupabaseStorageError(Exception):
    """Sanitized error raised when Supabase Storage operations fail."""

    def __init__(self, code: str, message: str, http_status: int = 502):
        super().__init__(message)
        self.code = code
        self.message = message
        self.http_status = http_status


def _validate_supabase_url(raw_url: str) -> str:
    cleaned = (raw_url or "").strip().rstrip("/")
    if not cleaned:
        return ""
    parsed = urlparse(cleaned)
    hostname = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not hostname:
        raise SupabaseStorageError(
            "INVALID_SUPABASE_URL",
            "SUPABASE_URL must be a valid https:// Supabase project URL.",
            500,
        )
    if not any(hostname.endswith(suffix) for suffix in ALLOWED_SUPABASE_HOST_SUFFIXES):
        raise SupabaseStorageError(
            "INVALID_SUPABASE_URL",
            "SUPABASE_URL must point to an official Supabase project domain.",
            500,
        )
    return f"https://{hostname}"


class SupabaseStorageService:
    """Minimal, hardened server-side client for Supabase Storage REST API.

    Uses SUPABASE_SERVICE_ROLE_KEY strictly on the backend (never logged or returned to clients).
    """

    def __init__(
        self,
        supabase_url: str,
        service_role_key: str,
        bucket_name: str = "daxora-assets",
        max_file_size_bytes: int = 5 * 1024 * 1024,
        timeout_seconds: int = 20,
    ):
        self.configured = False
        self.base_url = ""
        self._service_role_key = (service_role_key or "").strip()
        cleaned_bucket = (bucket_name or "daxora-assets").strip().lower()
        self.bucket_name = cleaned_bucket if BUCKET_NAME_RE.match(cleaned_bucket) else "daxora-assets"
        self.max_file_size_bytes = max_file_size_bytes
        self.timeout_seconds = timeout_seconds
        self._bucket_verified = False

        raw_url = (supabase_url or "").strip()
        if raw_url and self._service_role_key:
            try:
                self.base_url = _validate_supabase_url(raw_url)
                self.configured = True
                logger.info(
                    "Supabase Storage configured (host=%s, bucket=%s)",
                    urlparse(self.base_url).hostname,
                    self.bucket_name,
                )
            except SupabaseStorageError as err:
                logger.error("Invalid Supabase Storage configuration: %s", err.message)
        elif raw_url or self._service_role_key:
            logger.warning(
                "Partial Supabase Storage configuration detected; both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required."
            )

    def _auth_headers(self, extra: dict[str, str] | None = None) -> dict[str, str]:
        headers = {
            "Authorization": f"Bearer {self._service_role_key}",
            "apikey": self._service_role_key,
        }
        if extra:
            headers.update(extra)
        return headers

    def _request(
        self,
        method: str,
        path: str,
        data: bytes | None = None,
        headers: dict[str, str] | None = None,
    ) -> tuple[int, bytes]:
        if not self.configured:
            raise SupabaseStorageError(
                "STORAGE_NOT_CONFIGURED",
                "Supabase Storage is not configured on the server.",
                503,
            )
        url = f"{self.base_url}{path}"
        req = Request(url=url, data=data, headers=self._auth_headers(headers), method=method)
        try:
            with urlopen(req, timeout=self.timeout_seconds) as resp:
                return int(resp.status), resp.read()
        except HTTPError as err:
            body = b""
            try:
                body = err.read()
            except Exception:
                pass
            return int(err.code), body
        except URLError as err:
            logger.error("Supabase Storage network error on %s %s: %s", method, path, type(err.reason).__name__)
            raise SupabaseStorageError(
                "STORAGE_NETWORK_ERROR",
                "Could not connect to Supabase Storage. Please try again shortly.",
                503,
            )

    def ensure_bucket_exists(self) -> None:
        if not self.configured or self._bucket_verified:
            return

        bucket_encoded = quote(self.bucket_name, safe="")
        status, _ = self._request("GET", f"/storage/v1/bucket/{bucket_encoded}")
        if status == 200:
            self._bucket_verified = True
            return

        if status == 404:
            payload = json.dumps(
                {
                    "id": self.bucket_name,
                    "name": self.bucket_name,
                    "public": True,
                    "file_size_limit": self.max_file_size_bytes,
                    "allowed_mime_types": ["image/jpeg", "image/png", "image/webp"],
                }
            ).encode("utf-8")
            create_status, create_body = self._request(
                "POST",
                "/storage/v1/bucket",
                data=payload,
                headers={"Content-Type": "application/json"},
            )
            if create_status in (200, 201, 409):
                self._bucket_verified = True
                logger.info("Verified/created public Supabase Storage bucket '%s'", self.bucket_name)
                return
            logger.error(
                "Failed to create Supabase Storage bucket '%s' (status=%s)",
                self.bucket_name,
                create_status,
            )
            raise SupabaseStorageError(
                "STORAGE_BUCKET_ERROR",
                "Could not initialize Supabase Storage bucket. Verify bucket permissions and service role key.",
                502,
            )

        logger.error(
            "Could not verify Supabase Storage bucket '%s' (status=%s)",
            self.bucket_name,
            status,
        )
        raise SupabaseStorageError(
            "STORAGE_AUTH_ERROR",
            "Could not authenticate with Supabase Storage. Verify SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
            502,
        )

    def upload_public_image(self, object_path: str, raw_bytes: bytes, mime_type: str) -> dict[str, Any]:
        """Upload validated image bytes to Supabase Storage and return its public HTTPS URL."""
        cleaned_path = (object_path or "").strip().lstrip("/")
        if not cleaned_path or ".." in cleaned_path or not OBJECT_PATH_RE.match(cleaned_path):
            raise SupabaseStorageError("INVALID_OBJECT_PATH", "Invalid storage object key.", 400)

        self.ensure_bucket_exists()

        bucket_encoded = quote(self.bucket_name, safe="")
        object_encoded = quote(cleaned_path, safe="/")
        status, _ = self._request(
            "POST",
            f"/storage/v1/object/{bucket_encoded}/{object_encoded}",
            data=raw_bytes,
            headers={
                "Content-Type": mime_type,
                "x-upsert": "true",
                "cache-control": "public, max-age=31536000, immutable",
            },
        )
        if status not in (200, 201):
            logger.error(
                "Supabase Storage upload failed (bucket=%s, object=%s, status=%s)",
                self.bucket_name,
                cleaned_path,
                status,
            )
            raise SupabaseStorageError(
                "STORAGE_UPLOAD_FAILED",
                "Failed to store owner profile photo in Supabase Storage.",
                502,
            )

        public_url = f"{self.base_url}/storage/v1/object/public/{bucket_encoded}/{object_encoded}"
        logger.info(
            "Uploaded owner profile photo to Supabase Storage (bucket=%s, object=%s, bytes=%d)",
            self.bucket_name,
            cleaned_path,
            len(raw_bytes),
        )
        return {
            "bucket": self.bucket_name,
            "object_path": cleaned_path,
            "public_url": public_url,
        }

    def delete_object(self, bucket_name: str | None, object_path: str | None) -> None:
        """Best-effort deletion of a previous avatar object in Supabase Storage."""
        if not self.configured or not object_path:
            return
        cleaned_path = object_path.strip().lstrip("/")
        if not cleaned_path or ".." in cleaned_path or not OBJECT_PATH_RE.match(cleaned_path):
            return
        target_bucket = (bucket_name or self.bucket_name).strip().lower()
        if not BUCKET_NAME_RE.match(target_bucket):
            return

        bucket_encoded = quote(target_bucket, safe="")
        object_encoded = quote(cleaned_path, safe="/")
        try:
            status, _ = self._request(
                "DELETE",
                f"/storage/v1/object/{bucket_encoded}/{object_encoded}",
            )
            if status not in (200, 204, 404):
                logger.warning(
                    "Could not delete previous Supabase Storage object (bucket=%s, status=%s)",
                    target_bucket,
                    status,
                )
        except SupabaseStorageError:
            logger.warning("Skipping cleanup of previous Supabase Storage object due to network error")
