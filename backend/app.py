"""Flask API server for the Video Downloader application."""

import atexit
import io
import logging
import mimetypes
import os
import sys
import time
from urllib.parse import quote, urlparse
import uuid

# Ensure backend directory is on sys.path whether run from root or backend/
BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from flask import Flask, Response, g, jsonify, redirect, request, send_file, stream_with_context
from flask_cors import CORS
from werkzeug.middleware.proxy_fix import ProxyFix
import yt_dlp

from config import Config
from services.cleanup import TempStorageManager
from services.downloader import (
    DownloadServiceError,
    VideoDownloaderService,
    detect_js_runtimes,
    has_ffmpeg,
    has_ffprobe,
)
from services.rate_limiter import RateLimiter
from services.site_store import SiteStore, SiteStoreError
from services.url_validator import (
    UrlValidationError,
    validate_format_id,
    validate_job_id,
    validate_video_url,
)

logging.basicConfig(
    level=getattr(logging, Config.LOG_LEVEL, logging.INFO),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("video_downloader.api")


def _client_ip() -> str:
    """Resolve real client IP behind Render/Express reverse proxy."""
    if request.access_route:
        first = str(request.access_route[0]).strip()
        if first:
            return first
    return request.remote_addr or "unknown"


def _has_curl_cffi() -> bool:
    try:
        import curl_cffi  # noqa: F401
        return True
    except Exception:
        return False


def _health_payload() -> dict:
    return {
        "status": "ok",
        "service": "video-downloader-api",
        "environment": Config.ENV,
        "region": Config.RENDER_REGION or None,
        "yt_dlp_version": yt_dlp.version.__version__,
        "ffmpeg_available": has_ffmpeg(),
        "ffprobe_available": has_ffprobe(),
        "curl_cffi_available": _has_curl_cffi(),
        "proxy_configured": Config.has_any_proxy(),
        "cookies_configured": Config.has_any_cookies(),
        "js_runtimes": list(detect_js_runtimes().keys()),
        "max_download_size_mb": Config.MAX_DOWNLOAD_SIZE_MB,
        "supported_platforms": ["youtube", "instagram", "facebook"],
    }


def create_app() -> Flask:
    app = Flask(__name__)
    # Ceiling accommodates multipart owner profile photo uploads; non-upload routes are capped to 32 KB below.
    app.config["MAX_CONTENT_LENGTH"] = Config.MAX_AVATAR_SIZE_BYTES + 256 * 1024

    # Trust 1 reverse-proxy hop (Render / Express local gateway) for client IP & scheme
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)  # type: ignore[method-assign]

    CORS(
        app,
        resources={
            r"/api/*": {"origins": Config.ALLOWED_ORIGINS},
            r"/health": {"origins": Config.ALLOWED_ORIGINS},
            r"/": {"origins": Config.ALLOWED_ORIGINS},
        },
        methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Accept", "Authorization"],
        expose_headers=["Content-Disposition", "Content-Length", "Retry-After", "X-Request-Id"],
        supports_credentials=False,
        max_age=600,
    )

    temp_manager = TempStorageManager(
        root_dir=Config.TEMP_ROOT_DIR,
        ttl_seconds=Config.TEMP_FILE_TTL_SECONDS,
        cleanup_interval=Config.CLEANUP_INTERVAL_SECONDS,
    )
    temp_manager.cleanup_all_orphans_on_startup()

    downloader = VideoDownloaderService(temp_manager=temp_manager)
    temp_manager.start_background_cleaner(downloader.get_active_job_ids)

    site_store = SiteStore(
        data_dir=Config.PERSISTENT_DATA_DIR,
        max_avatar_size_bytes=Config.MAX_AVATAR_SIZE_BYTES,
        env_admin_username=Config.ADMIN_USERNAME,
        env_admin_password=Config.ADMIN_PASSWORD,
        session_ttl_seconds=Config.ADMIN_SESSION_TTL_SECONDS,
        database_url=Config.DATABASE_URL,
        db_pool_min_size=Config.DB_POOL_MIN_SIZE,
        db_pool_max_size=Config.DB_POOL_MAX_SIZE,
        db_connect_timeout_seconds=Config.DB_CONNECT_TIMEOUT_SECONDS,
        supabase_url=Config.SUPABASE_URL,
        supabase_service_role_key=Config.SUPABASE_SERVICE_ROLE_KEY,
        supabase_storage_bucket=Config.SUPABASE_STORAGE_BUCKET,
        is_render=Config.IS_RENDER,
        persistent_dir_explicit=Config.PERSISTENT_DATA_DIR_EXPLICIT,
    )
    atexit.register(site_store.close)

    analyze_limiter = RateLimiter(
        max_requests=Config.ANALYZE_RATE_LIMIT,
        window_seconds=Config.RATE_LIMIT_WINDOW_SECONDS,
    )
    download_limiter = RateLimiter(
        max_requests=Config.DOWNLOAD_RATE_LIMIT,
        window_seconds=Config.RATE_LIMIT_WINDOW_SECONDS,
    )
    admin_auth_limiter = RateLimiter(
        max_requests=Config.ADMIN_LOGIN_RATE_LIMIT,
        window_seconds=Config.RATE_LIMIT_WINDOW_SECONDS,
    )

    js_runtimes = detect_js_runtimes()
    configured_origins_summary = [
        o.pattern if hasattr(o, "pattern") else str(o) for o in Config.ALLOWED_ORIGINS
    ]
    logger.info(
        "Initialized Flask API (env=%s, python=%s, yt-dlp=%s, ffmpeg=%s, ffprobe=%s, curl_cffi=%s, js_runtimes=%s, storage_mode=%s, db_connected=%s, supabase_storage=%s, cors_origins=%s)",
        Config.ENV,
        sys.executable,
        yt_dlp.version.__version__,
        has_ffmpeg(),
        has_ffprobe(),
        _has_curl_cffi(),
        list(js_runtimes.keys()),
        site_store.storage_mode,
        site_store.db_connected,
        site_store.supabase_storage.configured,
        configured_origins_summary,
    )

    def _extract_bearer_token() -> str | None:
        auth_header = (request.headers.get("Authorization") or "").strip()
        if not auth_header.lower().startswith("bearer "):
            return None
        token = auth_header[7:].strip()
        return token or None

    def _is_verified_supabase_public_url(url: str) -> bool:
        parsed = urlparse(url)
        host = (parsed.hostname or "").lower()
        return (
            parsed.scheme == "https"
            and (host.endswith(".supabase.co") or host.endswith(".supabase.in"))
            and parsed.path.startswith("/storage/v1/object/public/")
        )

    def _require_admin() -> tuple[str | None, tuple[Response, int] | None]:
        token = _extract_bearer_token()
        try:
            username = site_store.verify_session_token(token)
        except SiteStoreError as err:
            return None, (jsonify({"code": err.code, "error": err.message}), err.http_status)
        if not username:
            return None, (
                jsonify(
                    {
                        "code": "UNAUTHORIZED",
                        "error": "Administrator authentication is required.",
                    }
                ),
                401,
            )
        return username, None

    @app.before_request
    def _track_request_start():
        g.request_start = time.monotonic()
        g.request_id = uuid.uuid4().hex[:12]
        # Keep non-upload endpoints tightly bounded to 32 KB
        if request.path != "/api/admin/avatar" and request.content_length is not None:
            if request.content_length > 32 * 1024:
                return (
                    jsonify(
                        {
                            "code": "PAYLOAD_TOO_LARGE",
                            "error": "Request payload is too large.",
                        }
                    ),
                    413,
                )
        return None

    @app.after_request
    def _security_headers_and_logging(response: Response) -> Response:
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers.setdefault("Cache-Control", "no-store")
        req_id = getattr(g, "request_id", None)
        if req_id:
            response.headers["X-Request-Id"] = req_id

        origin = request.headers.get("Origin")
        acao = response.headers.get("Access-Control-Allow-Origin")
        if origin and not acao:
            logger.warning(
                "[req=%s] CORS rejected origin=%r for %s %s (ip=%s)",
                req_id or "-",
                origin,
                request.method,
                request.path,
                _client_ip(),
            )

        started = getattr(g, "request_start", None)
        elapsed_ms = round((time.monotonic() - started) * 1000, 1) if started else 0.0
        if request.path not in ("/health", "/api/health") or response.status_code >= 400:
            logger.info(
                "[req=%s] %s %s -> %s (%.1fms) ip=%s origin=%s",
                req_id or "-",
                request.method,
                request.path,
                response.status_code,
                elapsed_ms,
                _client_ip(),
                origin or "-",
            )
        return response

    @app.get("/")
    def root_status():
        return jsonify(
            {
                "service": "video-downloader-api",
                "status": "ok",
                "health": "/health",
                "api_health": "/api/health",
            }
        ), 200

    @app.get("/health")
    def health_root():
        return jsonify({"status": "healthy", "service": "video-downloader-api"}), 200

    @app.get("/api/health")
    def health_api():
        payload = _health_payload()
        db_health = site_store.check_database_health()
        payload["site_storage_mode"] = db_health.get("storage_mode", site_store.storage_mode)
        payload["database_configured"] = db_health.get("database_configured", False)
        payload["database_connected"] = db_health.get("database_connected", False)
        payload["database_engine"] = db_health.get("database_engine", "postgresql")
        payload["pooler_mode"] = db_health.get("pooler_mode")
        payload["supabase_storage_configured"] = db_health.get("supabase_storage_configured", False)
        payload["tables_verified"] = db_health.get("tables_verified", False)
        return jsonify(payload), 200

    @app.post("/api/analyze")
    def analyze():
        allowed, retry_after = analyze_limiter.check(_client_ip())
        if not allowed:
            resp = jsonify(
                {
                    "code": "RATE_LIMITED",
                    "error": f"Too many analysis requests. Please wait {retry_after} seconds and try again.",
                }
            )
            resp.status_code = 429
            resp.headers["Retry-After"] = str(retry_after)
            return resp

        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"code": "INVALID_BODY", "error": "Invalid JSON request body."}), 400

        try:
            validated = validate_video_url(payload.get("url", ""), resolve_dns=True)
            metadata = downloader.analyze_video(validated)
            return jsonify(metadata), 200
        except UrlValidationError as err:
            logger.warning("[req=%s] /api/analyze validation error: %s", getattr(g, "request_id", "-"), err.code)
            return jsonify({"code": err.code, "error": err.message}), 400
        except DownloadServiceError as err:
            logger.warning(
                "[req=%s] /api/analyze service error: status=%s code=%s",
                getattr(g, "request_id", "-"),
                err.http_status,
                err.code,
            )
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Unexpected error during /api/analyze")
            return (
                jsonify(
                    {
                        "code": "SERVER_ERROR",
                        "error": "Unable to analyze this video right now. Please try again shortly.",
                    }
                ),
                500,
            )

    @app.post("/api/download")
    def start_download():
        allowed, retry_after = download_limiter.check(_client_ip())
        if not allowed:
            resp = jsonify(
                {
                    "code": "RATE_LIMITED",
                    "error": f"Download limit reached. Please wait {retry_after} seconds before starting another download.",
                }
            )
            resp.status_code = 429
            resp.headers["Retry-After"] = str(retry_after)
            return resp

        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"code": "INVALID_BODY", "error": "Invalid JSON request body."}), 400

        try:
            validated = validate_video_url(payload.get("url", ""), resolve_dns=True)
            format_id = validate_format_id(payload.get("format_id", "best"))
            job = downloader.start_download(validated, format_id)
            return jsonify(job.to_public_dict()), 202
        except UrlValidationError as err:
            logger.warning("[req=%s] /api/download validation error: %s", getattr(g, "request_id", "-"), err.code)
            return jsonify({"code": err.code, "error": err.message}), 400
        except DownloadServiceError as err:
            logger.warning(
                "[req=%s] /api/download service error: status=%s code=%s",
                getattr(g, "request_id", "-"),
                err.http_status,
                err.code,
            )
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Unexpected error during /api/download")
            return (
                jsonify(
                    {
                        "code": "SERVER_ERROR",
                        "error": "Could not start the download right now. Please try again.",
                    }
                ),
                500,
            )

    @app.get("/api/jobs/<job_id>")
    def job_status(job_id: str):
        try:
            valid_id = validate_job_id(job_id)
        except UrlValidationError as err:
            return jsonify({"code": err.code, "error": err.message}), 400

        job = downloader.get_job(valid_id)
        if job is None:
            return (
                jsonify(
                    {
                        "code": "JOB_NOT_FOUND",
                        "error": "Download session not found or has expired.",
                    }
                ),
                404,
            )
        return jsonify(job.to_public_dict()), 200

    @app.get("/api/jobs/<job_id>/file")
    def download_file(job_id: str):
        try:
            valid_id = validate_job_id(job_id)
            file_path, safe_filename, file_size = downloader.get_download_file(valid_id)
        except UrlValidationError as err:
            return jsonify({"code": err.code, "error": err.message}), 400
        except DownloadServiceError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Unexpected error preparing download file")
            return (
                jsonify(
                    {
                        "code": "FILE_ERROR",
                        "error": "Unable to retrieve the downloaded file.",
                    }
                ),
                500,
            )

        mime_type, _ = mimetypes.guess_type(safe_filename)
        content_type = mime_type or "application/octet-stream"
        encoded_name = quote(safe_filename, safe="")

        def _stream():
            chunk_size = 64 * 1024
            bytes_sent = 0
            try:
                with open(file_path, "rb") as handle:
                    while True:
                        chunk = handle.read(chunk_size)
                        if not chunk:
                            break
                        bytes_sent += len(chunk)
                        yield chunk
            finally:
                # Only shorten cleanup window once the full file was actually delivered
                if bytes_sent >= file_size and file_size > 0:
                    downloader.mark_stream_completed(valid_id)

        response = Response(stream_with_context(_stream()), mimetype=content_type)
        response.headers["Content-Length"] = str(file_size)
        response.headers["Accept-Ranges"] = "none"
        response.headers["Content-Disposition"] = (
            f'attachment; filename="{safe_filename}"; filename*=UTF-8\'\'{encoded_name}'
        )
        return response

    @app.delete("/api/jobs/<job_id>")
    def cancel_job(job_id: str):
        try:
            valid_id = validate_job_id(job_id)
        except UrlValidationError as err:
            return jsonify({"code": err.code, "error": err.message}), 400

        downloader.cancel_or_cleanup_job(valid_id)
        return jsonify({"status": "cleaned"}), 200

    # =========================================================================
    # Public Site Profile, Social Links & Avatar Endpoints
    # =========================================================================
    @app.get("/api/site/public")
    def get_public_site():
        try:
            return jsonify(site_store.get_public_site_config()), 200
        except SiteStoreError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Failed to read public site configuration")
            return jsonify({"code": "SERVER_ERROR", "error": "Unable to load site configuration."}), 500

    @app.get("/api/site/avatar")
    def get_owner_avatar():
        try:
            avatar = site_store.get_owner_avatar_payload()
        except SiteStoreError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Failed to read owner profile photo")
            return jsonify({"code": "SERVER_ERROR", "error": "Unable to load profile photo."}), 500

        if not avatar:
            return jsonify({"code": "NOT_FOUND", "error": "No owner profile photo is currently uploaded."}), 404

        public_url = str(avatar.get("public_url") or "").strip()
        if public_url and _is_verified_supabase_public_url(public_url):
            resp = redirect(public_url, code=302)
            resp.headers["Cache-Control"] = "public, no-cache, must-revalidate"
            return resp

        file_path = avatar.get("file_path")
        mime_type = str(avatar["mime_type"])
        etag_val = str(avatar.get("sha256") or avatar["updated_at"])
        if file_path and os.path.isfile(file_path):
            response = send_file(file_path, mimetype=mime_type, conditional=True)
        elif avatar.get("image_data"):
            response = send_file(
                io.BytesIO(avatar["image_data"]),
                mimetype=mime_type,
                conditional=False,
            )
        else:
            return jsonify({"code": "NOT_FOUND", "error": "No owner profile photo is currently uploaded."}), 404
        response.headers["Cache-Control"] = "public, no-cache, must-revalidate"
        response.headers["Cross-Origin-Resource-Policy"] = "cross-origin"
        response.headers["Content-Disposition"] = "inline"
        response.headers["ETag"] = f'"{etag_val}"'
        return response

    # =========================================================================
    # Protected Admin Authentication & Management Endpoints
    # =========================================================================
    @app.get("/api/admin/auth/status")
    def admin_auth_status():
        token = _extract_bearer_token()
        try:
            username = site_store.verify_session_token(token)
            configured = site_store.is_admin_configured()
        except SiteStoreError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Unexpected error checking admin auth status")
            return jsonify({"code": "SERVER_ERROR", "error": "Unable to verify admin status."}), 500
        return (
            jsonify(
                {
                    "configured": configured,
                    "env_managed": site_store.is_env_admin_configured(),
                    "authenticated": bool(username),
                    "username": username if username else None,
                }
            ),
            200,
        )

    @app.post("/api/admin/auth/setup")
    def admin_auth_setup():
        allowed, retry_after = admin_auth_limiter.check(_client_ip())
        if not allowed:
            resp = jsonify(
                {
                    "code": "RATE_LIMITED",
                    "error": f"Too many attempts. Please wait {retry_after} seconds and try again.",
                }
            )
            resp.status_code = 429
            resp.headers["Retry-After"] = str(retry_after)
            return resp

        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"code": "INVALID_BODY", "error": "Invalid JSON request body."}), 400

        try:
            session = site_store.setup_initial_admin(
                username=str(payload.get("username") or ""),
                password=str(payload.get("password") or ""),
            )
            return jsonify(session), 201
        except SiteStoreError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Unexpected error during admin setup")
            return jsonify({"code": "SERVER_ERROR", "error": "Could not complete admin setup."}), 500

    @app.post("/api/admin/auth/login")
    def admin_auth_login():
        allowed, retry_after = admin_auth_limiter.check(_client_ip())
        if not allowed:
            resp = jsonify(
                {
                    "code": "RATE_LIMITED",
                    "error": f"Too many sign-in attempts. Please wait {retry_after} seconds and try again.",
                }
            )
            resp.status_code = 429
            resp.headers["Retry-After"] = str(retry_after)
            return resp

        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"code": "INVALID_BODY", "error": "Invalid JSON request body."}), 400

        try:
            session = site_store.authenticate_admin(
                username=str(payload.get("username") or ""),
                password=str(payload.get("password") or ""),
            )
            return jsonify(session), 200
        except SiteStoreError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Unexpected error during admin login")
            return jsonify({"code": "SERVER_ERROR", "error": "Unable to sign in right now."}), 500

    @app.post("/api/admin/auth/logout")
    def admin_auth_logout():
        token = _extract_bearer_token()
        try:
            site_store.revoke_session_token(token)
        except SiteStoreError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        return jsonify({"status": "signed_out"}), 200

    @app.post("/api/admin/auth/change-password")
    def admin_change_password():
        _username, err_resp = _require_admin()
        if err_resp:
            return err_resp

        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"code": "INVALID_BODY", "error": "Invalid JSON request body."}), 400

        try:
            site_store.change_admin_password(
                current_password=str(payload.get("current_password") or ""),
                new_password=str(payload.get("new_password") or ""),
                current_token=_extract_bearer_token(),
            )
            return jsonify({"status": "password_updated"}), 200
        except SiteStoreError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Unexpected error changing admin password")
            return jsonify({"code": "SERVER_ERROR", "error": "Could not update password."}), 500

    @app.get("/api/admin/settings")
    def admin_get_settings():
        _username, err_resp = _require_admin()
        if err_resp:
            return err_resp
        try:
            return jsonify(site_store.get_admin_site_config()), 200
        except SiteStoreError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Unexpected error reading admin settings")
            return jsonify({"code": "SERVER_ERROR", "error": "Could not load admin settings."}), 500

    @app.put("/api/admin/settings")
    def admin_update_settings():
        _username, err_resp = _require_admin()
        if err_resp:
            return err_resp

        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"code": "INVALID_BODY", "error": "Invalid JSON request body."}), 400

        try:
            updated = site_store.update_settings(payload)
            return jsonify(updated), 200
        except SiteStoreError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Unexpected error updating site settings")
            return jsonify({"code": "SERVER_ERROR", "error": "Could not save website settings."}), 500

    @app.put("/api/admin/social-links")
    def admin_update_social_links():
        _username, err_resp = _require_admin()
        if err_resp:
            return err_resp

        payload = request.get_json(silent=True)
        if not isinstance(payload, dict) or "social_links" not in payload:
            return jsonify({"code": "INVALID_BODY", "error": "Expected JSON object with social_links list."}), 400

        try:
            updated = site_store.update_social_links(payload["social_links"])
            return jsonify(updated), 200
        except SiteStoreError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Unexpected error updating social links")
            return jsonify({"code": "SERVER_ERROR", "error": "Could not save social media links."}), 500

    @app.post("/api/admin/avatar")
    def admin_upload_avatar():
        _username, err_resp = _require_admin()
        if err_resp:
            return err_resp

        uploaded = request.files.get("file")
        if uploaded is None:
            return jsonify({"code": "MISSING_FILE", "error": "Please select an image file to upload."}), 400

        try:
            raw_bytes = uploaded.read(Config.MAX_AVATAR_SIZE_BYTES + 1)
            updated = site_store.save_owner_avatar(raw_bytes)
            return jsonify(updated), 200
        except SiteStoreError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Unexpected error uploading owner profile photo")
            return jsonify({"code": "SERVER_ERROR", "error": "Could not upload profile photo."}), 500

    @app.delete("/api/admin/avatar")
    def admin_delete_avatar():
        _username, err_resp = _require_admin()
        if err_resp:
            return err_resp

        try:
            updated = site_store.remove_owner_avatar()
            return jsonify(updated), 200
        except SiteStoreError as err:
            return jsonify({"code": err.code, "error": err.message}), err.http_status
        except Exception:
            logger.exception("Unexpected error removing owner profile photo")
            return jsonify({"code": "SERVER_ERROR", "error": "Could not remove profile photo."}), 500

    @app.errorhandler(400)
    def bad_request(_exc):
        return jsonify({"code": "INVALID_REQUEST", "error": "Invalid request."}), 400

    @app.errorhandler(404)
    def not_found(_exc):
        return jsonify({"code": "NOT_FOUND", "error": "Endpoint not found."}), 404

    @app.errorhandler(405)
    def method_not_allowed(_exc):
        return jsonify({"code": "METHOD_NOT_ALLOWED", "error": "HTTP method not allowed."}), 405

    @app.errorhandler(413)
    def request_too_large(_exc):
        return jsonify({"code": "PAYLOAD_TOO_LARGE", "error": "Request payload is too large."}), 413

    @app.errorhandler(500)
    def internal_error(_exc):
        logger.exception("Unhandled 500 error in Flask API")
        return (
            jsonify(
                {
                    "code": "SERVER_ERROR",
                    "error": "An unexpected server error occurred.",
                }
            ),
            500,
        )

    return app


app = create_app()

if __name__ == "__main__":
    app.run(host=Config.HOST, port=Config.PORT, debug=Config.DEBUG, threaded=True)
