"""Flask API server for the Daxora Video Downloader (Render downloader-only service)."""

import logging
import mimetypes
import os
import sys
import time
from urllib.parse import quote
import uuid

# Ensure backend directory is on sys.path whether run from root or backend/
BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from flask import Flask, Response, g, jsonify, request, stream_with_context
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
        "instagram_force_ipv4": Config.YTDLP_INSTAGRAM_FORCE_IPV4,
        "proxy_configured": Config.has_any_proxy(),
        "cookies_configured": Config.has_any_cookies(),
        "js_runtimes": list(detect_js_runtimes().keys()),
        "max_download_size_mb": Config.MAX_DOWNLOAD_SIZE_MB,
        "supported_platforms": ["youtube", "instagram", "facebook"],
    }


def create_app() -> Flask:
    app = Flask(__name__)
    # Downloader JSON payloads are tiny; cap request bodies tightly to 32 KB.
    app.config["MAX_CONTENT_LENGTH"] = 32 * 1024

    # Trust 1 reverse-proxy hop (Render / Express local gateway) for client IP & scheme
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)  # type: ignore[method-assign]

    CORS(
        app,
        resources={
            r"/api/*": {"origins": Config.ALLOWED_ORIGINS},
            r"/health": {"origins": Config.ALLOWED_ORIGINS},
            r"/": {"origins": Config.ALLOWED_ORIGINS},
        },
        methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Accept"],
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

    analyze_limiter = RateLimiter(
        max_requests=Config.ANALYZE_RATE_LIMIT,
        window_seconds=Config.RATE_LIMIT_WINDOW_SECONDS,
    )
    download_limiter = RateLimiter(
        max_requests=Config.DOWNLOAD_RATE_LIMIT,
        window_seconds=Config.RATE_LIMIT_WINDOW_SECONDS,
    )

    js_runtimes = detect_js_runtimes()
    configured_origins_summary = [
        o.pattern if hasattr(o, "pattern") else str(o) for o in Config.ALLOWED_ORIGINS
    ]
    logger.info(
        "Initialized Daxora Downloader Flask API (env=%s, python=%s, yt-dlp=%s, ffmpeg=%s, ffprobe=%s, curl_cffi=%s, js_runtimes=%s, cors_origins=%s)",
        Config.ENV,
        sys.executable,
        yt_dlp.version.__version__,
        has_ffmpeg(),
        has_ffprobe(),
        _has_curl_cffi(),
        list(js_runtimes.keys()),
        configured_origins_summary,
    )

    @app.before_request
    def _track_request_start():
        g.request_start = time.monotonic()
        g.request_id = uuid.uuid4().hex[:12]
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
        return jsonify(_health_payload()), 200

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

            raw_kind = payload.get("kind")
            requested_kind: str | None = None
            if raw_kind is not None:
                if not isinstance(raw_kind, str) or raw_kind.strip().lower() not in ("video", "audio"):
                    raise UrlValidationError("INVALID_FORMAT", "Invalid media kind requested.")
                requested_kind = raw_kind.strip().lower()

            raw_height = payload.get("height")
            requested_height: int | None = None
            if raw_height is not None:
                if isinstance(raw_height, bool) or not isinstance(raw_height, (int, float)):
                    raise UrlValidationError("INVALID_FORMAT", "Invalid resolution requested.")
                h_int = int(raw_height)
                if h_int < 0 or h_int > 8640:
                    raise UrlValidationError("INVALID_FORMAT", "Invalid resolution requested.")
                requested_height = h_int

            job = downloader.start_download(
                validated,
                format_id,
                requested_kind=requested_kind,
                requested_height=requested_height,
            )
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
