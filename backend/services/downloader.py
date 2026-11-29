"""yt-dlp integration for safe video analysis and progressive download jobs."""

from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError
from dataclasses import dataclass, field
import os
import re
import shutil
import threading
import time
from typing import Any
from urllib.parse import urlparse
import uuid
import yt_dlp

from config import Config
from services.cleanup import TempStorageManager
from services.url_validator import ValidatedUrl


class DownloadServiceError(Exception):
    """Sanitized, user-facing service error without filesystem paths."""

    def __init__(self, code: str, message: str, http_status: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.http_status = http_status


class _JobCancelledError(Exception):
    pass


class _JobTimeoutError(Exception):
    pass


class _FileTooLargeError(Exception):
    pass


class _QuietLogger:
    """Suppresses yt-dlp stdout/stderr leaks while capturing last error line internally."""

    def debug(self, msg: str) -> None:
        pass

    def warning(self, msg: str) -> None:
        pass

    def error(self, msg: str) -> None:
        pass


def _has_ffmpeg() -> bool:
    return shutil.which("ffmpeg") is not None


def _sanitize_filename(title: str, ext: str) -> str:
    safe_ext = re.sub(r"[^a-zA-Z0-9]", "", (ext or "mp4").lower()) or "mp4"
    cleaned = re.sub(r"[^\w\s\-]", "", title or "video", flags=re.ASCII)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" ._-")
    if not cleaned:
        cleaned = "video"
    cleaned = cleaned[:80].strip()
    return f"{cleaned}.{safe_ext}"


def _safe_thumbnail_url(raw: Any) -> str | None:
    if not isinstance(raw, str):
        return None
    candidate = raw.strip()
    if not candidate:
        return None
    parsed = urlparse(candidate)
    if parsed.scheme in ("https", "http") and parsed.netloc:
        return candidate
    return None


def _classify_ytdlp_error(exc: Exception) -> DownloadServiceError:
    """Map raw yt-dlp exceptions to safe, human-readable error codes."""
    raw = str(exc).lower()

    if any(
        token in raw
        for token in (
            "private video",
            "sign in",
            "login required",
            "log in",
            "cookies",
            "authentication",
            "registered users",
            "members-only",
            "age-restricted",
            "confirm your age",
            "requested content is not available",
            "rate-limit reached or login required",
        )
    ):
        return DownloadServiceError(
            "ACCESS_RESTRICTED",
            "This video is private, age-restricted, or requires platform login. Only public or authorized videos can be downloaded.",
            http_status=403,
        )

    if any(token in raw for token in ("drm", "paywall", "purchase", "rental", "premium")):
        return DownloadServiceError(
            "DRM_OR_PAYWALL",
            "This content is protected by DRM or a paywall and cannot be downloaded.",
            http_status=403,
        )

    if any(
        token in raw
        for token in (
            "video unavailable",
            "not available",
            "removed",
            "deleted",
            "does not exist",
            "404",
            "no video formats found",
            "there is no video in this post",
        )
    ):
        return DownloadServiceError(
            "VIDEO_UNAVAILABLE",
            "This video could not be found or is no longer publicly available on the platform.",
            http_status=404,
        )

    if any(token in raw for token in ("timed out", "timeout")):
        return DownloadServiceError(
            "TIMEOUT",
            "The platform took too long to respond. Please try again in a moment.",
            http_status=504,
        )

    if any(token in raw for token in ("unsupported url", "unable to extract")):
        return DownloadServiceError(
            "UNSUPPORTED_URL",
            "This link format could not be processed. Please make sure it points to a public YouTube, Instagram Reel, or Facebook video.",
            http_status=400,
        )

    if any(token in raw for token in ("geo", "country", "region")):
        return DownloadServiceError(
            "GEO_RESTRICTED",
            "This video is region-restricted by the platform and cannot be accessed from this server.",
            http_status=403,
        )

    return DownloadServiceError(
        "EXTRACTION_FAILED",
        "Unable to fetch video details from the platform right now. Platform restrictions may apply.",
        http_status=502,
    )


def _quality_label(height: int | None, note: str | None) -> str:
    if height:
        if height >= 2160:
            return f"{height}p 4K"
        if height >= 1440:
            return f"{height}p QHD"
        if height >= 1080:
            return f"{height}p Full HD"
        if height >= 720:
            return f"{height}p HD"
        return f"{height}p"
    if note:
        return str(note)
    return "Standard"


def _estimate_size(fmt: dict[str, Any], duration: float | None) -> int | None:
    size = fmt.get("filesize") or fmt.get("filesize_approx")
    if isinstance(size, (int, float)) and size > 0:
        return int(size)
    tbr = fmt.get("tbr")
    if isinstance(tbr, (int, float)) and tbr > 0 and duration and duration > 0:
        return int((tbr * 1000 / 8) * duration)
    return None


def _normalize_formats(info: dict[str, Any], max_bytes: int) -> list[dict[str, Any]]:
    """Build a clean, deduplicated list of video and audio download options."""
    raw_formats = info.get("formats") or []
    duration = info.get("duration")
    ffmpeg_ok = _has_ffmpeg()

    best_audio_by_ext: dict[str, dict[str, Any]] = {}
    best_audio_overall: dict[str, Any] | None = None

    for fmt in raw_formats:
        if not isinstance(fmt, dict):
            continue
        if fmt.get("has_drm"):
            continue
        vcodec = fmt.get("vcodec")
        acodec = fmt.get("acodec")
        protocol = (fmt.get("protocol") or "").lower()
        if "m3u8" in protocol or "dash" in protocol:
            # Prefer non-fragmented when possible, but keep fallback if needed
            pass

        if (not vcodec or vcodec == "none") and acodec and acodec != "none":
            abr = float(fmt.get("abr") or fmt.get("tbr") or 0)
            ext = (fmt.get("ext") or "m4a").lower()
            prev = best_audio_by_ext.get(ext)
            if prev is None or abr > float(prev.get("abr") or prev.get("tbr") or 0):
                best_audio_by_ext[ext] = fmt
            if best_audio_overall is None or abr > float(
                best_audio_overall.get("abr") or best_audio_overall.get("tbr") or 0
            ):
                best_audio_overall = fmt

    # Prefer m4a audio for mp4 merges
    merge_audio = best_audio_by_ext.get("m4a") or best_audio_overall
    merge_audio_id = merge_audio.get("format_id") if merge_audio else None
    merge_audio_size = _estimate_size(merge_audio, duration) if merge_audio else 0

    video_by_height: dict[int, dict[str, Any]] = {}
    fallback_video_options: list[dict[str, Any]] = []

    for fmt in raw_formats:
        if not isinstance(fmt, dict):
            continue
        if fmt.get("has_drm"):
            continue
        vcodec = fmt.get("vcodec")
        acodec = fmt.get("acodec")
        fmt_id = fmt.get("format_id")
        if not fmt_id:
            continue

        has_video = bool(vcodec and vcodec != "none")
        has_audio = bool(acodec and acodec != "none")
        if not has_video:
            continue

        height = fmt.get("height")
        ext = (fmt.get("ext") or "mp4").lower()
        fps = fmt.get("fps")
        v_size = _estimate_size(fmt, duration)

        # Skip video-only formats if ffmpeg is not available to merge audio
        needs_merge = not has_audio
        if needs_merge and not (ffmpeg_ok and merge_audio_id):
            continue

        effective_format_id = f"{fmt_id}+{merge_audio_id}" if needs_merge else str(fmt_id)
        effective_ext = "mp4" if (needs_merge or ext == "mp4") else ext
        effective_size = None
        if v_size is not None:
            effective_size = v_size + (merge_audio_size or 0) if needs_merge else v_size

        # Score candidate to pick the cleanest stream per resolution height
        is_mp4 = 1 if effective_ext == "mp4" else 0
        is_h264 = 1 if "avc" in str(vcodec).lower() or "h264" in str(vcodec).lower() else 0
        is_progressive = 1 if not needs_merge else 0
        tbr = float(fmt.get("tbr") or 0)
        score = (is_mp4 * 1000) + (is_h264 * 400) + (is_progressive * 250) + min(tbr, 200)

        option = {
            "format_id": effective_format_id,
            "kind": "video",
            "quality": _quality_label(height, fmt.get("format_note")),
            "height": int(height) if isinstance(height, (int, float)) else 0,
            "ext": effective_ext,
            "filesize": effective_size,
            "fps": int(round(fps)) if isinstance(fps, (int, float)) and fps > 0 else None,
            "has_audio": True,
            "needs_merge": needs_merge,
            "exceeds_limit": bool(effective_size and effective_size > max_bytes),
            "_score": score,
        }

        if isinstance(height, (int, float)) and height > 0:
            h_key = int(height)
            # Keep sensible resolutions (up to 2160p, ignore tiny 144p thumbnails unless nothing else)
            existing = video_by_height.get(h_key)
            if existing is None or option["_score"] > existing["_score"]:
                video_by_height[h_key] = option
        else:
            fallback_video_options.append(option)

    video_options = sorted(
        video_by_height.values(),
        key=lambda item: (item["height"], item["_score"]),
        reverse=True,
    )

    # Filter out 144p if higher qualities are available
    if len(video_options) > 2:
        filtered = [v for v in video_options if v["height"] >= 240]
        if filtered:
            video_options = filtered

    if not video_options and fallback_video_options:
        video_options = sorted(
            fallback_video_options, key=lambda x: x["_score"], reverse=True
        )[:3]

    if not video_options:
        # Provide a clean best-available option when the platform returns a single unnamed stream
        video_options = [
            {
                "format_id": "best",
                "kind": "video",
                "quality": "Best Available",
                "height": 0,
                "ext": (info.get("ext") or "mp4").lower(),
                "filesize": _estimate_size(info, duration),
                "fps": None,
                "has_audio": True,
                "needs_merge": False,
                "exceeds_limit": False,
                "_score": 0,
            }
        ]

    # Audio-only options
    audio_options: list[dict[str, Any]] = []
    seen_audio_ids: set[str] = set()
    for candidate in (best_audio_by_ext.get("m4a"), best_audio_by_ext.get("webm"), best_audio_overall):
        if not candidate:
            continue
        fid = str(candidate.get("format_id") or "")
        if not fid or fid in seen_audio_ids:
            continue
        seen_audio_ids.add(fid)
        abr = candidate.get("abr") or candidate.get("tbr")
        bitrate_label = f"{int(round(abr))} kbps" if isinstance(abr, (int, float)) and abr > 0 else "Standard"
        a_size = _estimate_size(candidate, duration)
        a_ext = (candidate.get("ext") or "m4a").lower()
        audio_options.append(
            {
                "format_id": fid,
                "kind": "audio",
                "quality": f"Audio · {bitrate_label}",
                "height": 0,
                "ext": a_ext,
                "filesize": a_size,
                "fps": None,
                "has_audio": True,
                "needs_merge": False,
                "exceeds_limit": bool(a_size and a_size > max_bytes),
                "_score": float(abr or 0),
            }
        )

    audio_options.sort(key=lambda item: item["_score"], reverse=True)

    combined = video_options[:7] + audio_options[:3]
    for item in combined:
        item.pop("_score", None)
    return combined


@dataclass
class DownloadJob:
    job_id: str
    url: str
    platform: str
    format_id: str
    status: str = "queued"  # queued | downloading | merging | ready | error | cancelled
    progress: float = 0.0
    downloaded_bytes: int = 0
    total_bytes: int | None = None
    speed_bps: float | None = None
    eta_seconds: int | None = None
    filename: str | None = None
    file_size: int | None = None
    error_code: str | None = None
    error_message: str | None = None
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    _file_path: str | None = None
    _cancel_requested: bool = False

    def to_public_dict(self) -> dict[str, Any]:
        """Return safe JSON state without exposing server filesystem paths."""
        return {
            "job_id": self.job_id,
            "platform": self.platform,
            "status": self.status,
            "progress": round(min(max(self.progress, 0.0), 100.0), 1),
            "downloaded_bytes": self.downloaded_bytes,
            "total_bytes": self.total_bytes,
            "speed_bps": round(self.speed_bps, 1) if self.speed_bps else None,
            "eta_seconds": self.eta_seconds,
            "filename": self.filename,
            "file_size": self.file_size,
            "error_code": self.error_code,
            "error_message": self.error_message,
        }


class VideoDownloaderService:
    def __init__(self, temp_manager: TempStorageManager):
        self.temp_manager = temp_manager
        self._jobs: dict[str, DownloadJob] = {}
        self._lock = threading.Lock()
        self._analyze_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="analyze")
        self._download_semaphore = threading.BoundedSemaphore(Config.MAX_CONCURRENT_DOWNLOADS)

    def get_active_job_ids(self) -> set[str]:
        with self._lock:
            return {
                jid
                for jid, job in self._jobs.items()
                if job.status in ("queued", "downloading", "merging")
            }

    def _base_ydl_opts(self) -> dict[str, Any]:
        return {
            "quiet": True,
            "no_warnings": True,
            "logger": _QuietLogger(),
            "noplaylist": True,
            "socket_timeout": Config.SOCKET_TIMEOUT_SECONDS,
            "retries": 2,
            "fragment_retries": 2,
            "allow_unplayable_formats": False,
            "geo_bypass": False,
            "nocheckcertificate": False,
            "cachedir": False,
            "max_filesize": Config.MAX_DOWNLOAD_SIZE_BYTES,
        }

    def analyze_video(self, validated: ValidatedUrl) -> dict[str, Any]:
        """Extract metadata and available formats with a strict timeout."""

        def _extract() -> dict[str, Any]:
            opts = self._base_ydl_opts()
            opts["skip_download"] = True
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(validated.normalized_url, download=False)
                if not isinstance(info, dict):
                    raise DownloadServiceError(
                        "VIDEO_UNAVAILABLE",
                        "Could not read video metadata from this link.",
                        http_status=404,
                    )
                if info.get("_type") == "playlist":
                    entries = info.get("entries") or []
                    if not entries:
                        raise DownloadServiceError(
                            "VIDEO_UNAVAILABLE",
                            "No playable public video was found at this link.",
                            http_status=404,
                        )
                    info = entries[0]
                return info

        future = self._analyze_pool.submit(_extract)
        try:
            info = future.result(timeout=Config.ANALYZE_TIMEOUT_SECONDS)
        except FuturesTimeoutError:
            future.cancel()
            raise DownloadServiceError(
                "TIMEOUT",
                "Analyzing this link timed out. Please try again in a moment.",
                http_status=504,
            )
        except DownloadServiceError:
            raise
        except Exception as exc:
            raise _classify_ytdlp_error(exc)

        if info.get("is_live"):
            raise DownloadServiceError(
                "LIVE_STREAM_UNSUPPORTED",
                "Active live streams cannot be downloaded. Try again after the broadcast finishes.",
                http_status=400,
            )

        formats = _normalize_formats(info, Config.MAX_DOWNLOAD_SIZE_BYTES)
        duration = info.get("duration")

        return {
            "platform": validated.platform,
            "url": validated.normalized_url,
            "title": (info.get("title") or "Untitled Video").strip()[:200],
            "uploader": (
                info.get("uploader")
                or info.get("channel")
                or info.get("creator")
                or None
            ),
            "duration": int(round(duration)) if isinstance(duration, (int, float)) and duration >= 0 else None,
            "thumbnail": _safe_thumbnail_url(info.get("thumbnail")),
            "view_count": info.get("view_count") if isinstance(info.get("view_count"), int) else None,
            "upload_date": info.get("upload_date") if isinstance(info.get("upload_date"), str) else None,
            "max_size_mb": Config.MAX_DOWNLOAD_SIZE_MB,
            "formats": formats,
        }

    def start_download(self, validated: ValidatedUrl, format_id: str) -> DownloadJob:
        """Queue and start a background yt-dlp download job."""
        acquired = self._download_semaphore.acquire(blocking=False)
        if not acquired:
            raise DownloadServiceError(
                "SERVER_BUSY",
                "Too many downloads are currently in progress. Please try again in a few seconds.",
                http_status=429,
            )

        job_id = str(uuid.uuid4())
        job = DownloadJob(
            job_id=job_id,
            url=validated.normalized_url,
            platform=validated.platform,
            format_id=format_id,
            status="queued",
        )

        with self._lock:
            self._prune_old_jobs_locked()
            self._jobs[job_id] = job

        worker = threading.Thread(
            target=self._run_download_job,
            args=(job,),
            daemon=True,
            name=f"dl-{job_id[:8]}",
        )
        worker.start()
        return job

    def _run_download_job(self, job: DownloadJob) -> None:
        start_time = time.monotonic()
        job_dir: str | None = None

        try:
            job_dir = self.temp_manager.create_job_dir(job.job_id)
            output_template = os.path.join(job_dir, "media.%(ext)s")

            def _progress_hook(data: dict[str, Any]) -> None:
                if job._cancel_requested:
                    raise _JobCancelledError()

                if time.monotonic() - start_time > Config.DOWNLOAD_TIMEOUT_SECONDS:
                    raise _JobTimeoutError()

                status = data.get("status")
                downloaded = int(data.get("downloaded_bytes") or 0)
                total = data.get("total_bytes") or data.get("total_bytes_estimate")
                total_int = int(total) if isinstance(total, (int, float)) and total > 0 else None

                if downloaded > Config.MAX_DOWNLOAD_SIZE_BYTES or (
                    total_int and total_int > Config.MAX_DOWNLOAD_SIZE_BYTES
                ):
                    raise _FileTooLargeError()

                with self._lock:
                    if status == "downloading":
                        job.status = "downloading"
                        job.downloaded_bytes = downloaded
                        job.total_bytes = total_int
                        if total_int and total_int > 0:
                            job.progress = min(98.0, (downloaded / total_int) * 100.0)
                        job.speed_bps = data.get("speed")
                        eta = data.get("eta")
                        job.eta_seconds = int(eta) if isinstance(eta, (int, float)) and eta >= 0 else None
                        job.updated_at = time.time()
                    elif status == "finished":
                        job.status = "merging"
                        job.progress = 99.0
                        job.speed_bps = None
                        job.eta_seconds = 0
                        job.updated_at = time.time()

            def _postprocessor_hook(data: dict[str, Any]) -> None:
                if job._cancel_requested:
                    raise _JobCancelledError()
                if time.monotonic() - start_time > Config.DOWNLOAD_TIMEOUT_SECONDS:
                    raise _JobTimeoutError()
                with self._lock:
                    if data.get("status") in ("started", "processing"):
                        job.status = "merging"
                        job.progress = 99.0
                        job.updated_at = time.time()

            opts = self._base_ydl_opts()
            opts.update(
                {
                    "format": job.format_id,
                    "outtmpl": output_template,
                    "progress_hooks": [_progress_hook],
                    "postprocessor_hooks": [_postprocessor_hook],
                    "restrictfilenames": True,
                }
            )
            if "+" in job.format_id and _has_ffmpeg():
                opts["merge_output_format"] = "mp4"

            with self._lock:
                job.status = "downloading"
                job.updated_at = time.time()

            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(job.url, download=True)

            if job._cancel_requested:
                raise _JobCancelledError()

            # Locate the final downloaded file strictly inside job_dir
            candidates = [
                os.path.join(job_dir, name)
                for name in os.listdir(job_dir)
                if os.path.isfile(os.path.join(job_dir, name))
                and not name.endswith(".part")
                and not name.endswith(".ytdl")
            ]
            if not candidates:
                raise DownloadServiceError(
                    "DOWNLOAD_FAILED",
                    "The download did not produce a playable media file.",
                    http_status=500,
                )

            # Pick the largest finalized output file (in case intermediate files remained)
            final_path = max(candidates, key=lambda p: os.path.getsize(p))
            confined_path = self.temp_manager.ensure_confined_path(final_path)
            final_size = os.path.getsize(confined_path)

            if final_size <= 0:
                raise DownloadServiceError(
                    "DOWNLOAD_FAILED",
                    "Downloaded file was empty.",
                    http_status=500,
                )

            if final_size > Config.MAX_DOWNLOAD_SIZE_BYTES:
                raise _FileTooLargeError()

            _, ext_with_dot = os.path.splitext(confined_path)
            ext = ext_with_dot.lstrip(".") or (info.get("ext") if isinstance(info, dict) else "mp4")
            title = info.get("title") if isinstance(info, dict) else "video"
            safe_name = _sanitize_filename(str(title or "video"), str(ext or "mp4"))

            with self._lock:
                job.status = "ready"
                job.progress = 100.0
                job.downloaded_bytes = final_size
                job.total_bytes = final_size
                job.file_size = final_size
                job.filename = safe_name
                job.speed_bps = None
                job.eta_seconds = 0
                job._file_path = confined_path
                job.updated_at = time.time()

        except _JobCancelledError:
            self.temp_manager.remove_job_dir(job.job_id)
            with self._lock:
                job.status = "cancelled"
                job.error_code = "CANCELLED"
                job.error_message = "Download was cancelled."
                job._file_path = None
                job.updated_at = time.time()

        except _JobTimeoutError:
            self.temp_manager.remove_job_dir(job.job_id)
            with self._lock:
                job.status = "error"
                job.error_code = "TIMEOUT"
                job.error_message = "Download exceeded the server time limit. Try a smaller quality option."
                job._file_path = None
                job.updated_at = time.time()

        except _FileTooLargeError:
            self.temp_manager.remove_job_dir(job.job_id)
            with self._lock:
                job.status = "error"
                job.error_code = "SIZE_LIMIT_EXCEEDED"
                job.error_message = (
                    f"This video exceeds the {Config.MAX_DOWNLOAD_SIZE_MB} MB server limit. Please choose a lower quality option."
                )
                job._file_path = None
                job.updated_at = time.time()

        except DownloadServiceError as err:
            self.temp_manager.remove_job_dir(job.job_id)
            with self._lock:
                job.status = "error"
                job.error_code = err.code
                job.error_message = err.message
                job._file_path = None
                job.updated_at = time.time()

        except Exception as exc:
            self.temp_manager.remove_job_dir(job.job_id)
            # Detect yt-dlp max_filesize abort message cleanly
            raw = str(exc).lower()
            if "file is larger than max-filesize" in raw or "max-filesize" in raw:
                err = DownloadServiceError(
                    "SIZE_LIMIT_EXCEEDED",
                    f"This video exceeds the {Config.MAX_DOWNLOAD_SIZE_MB} MB server limit. Please choose a lower quality option.",
                    http_status=413,
                )
            else:
                err = _classify_ytdlp_error(exc)
            with self._lock:
                job.status = "error"
                job.error_code = err.code
                job.error_message = err.message
                job._file_path = None
                job.updated_at = time.time()

        finally:
            self._download_semaphore.release()

    def get_job(self, job_id: str) -> DownloadJob | None:
        with self._lock:
            return self._jobs.get(job_id)

    def get_download_file(self, job_id: str) -> tuple[str, str, int]:
        """Return (confined_path, safe_filename, size_bytes) for a ready job."""
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                raise DownloadServiceError(
                    "JOB_NOT_FOUND",
                    "Download session not found or has already expired.",
                    http_status=404,
                )
            if job.status != "ready" or not job._file_path or not job.filename:
                raise DownloadServiceError(
                    "JOB_NOT_READY",
                    "The file is not ready for download yet.",
                    http_status=409,
                )
            file_path = job._file_path
            filename = job.filename

        confined = self.temp_manager.ensure_confined_path(file_path)
        if not os.path.isfile(confined):
            raise DownloadServiceError(
                "FILE_EXPIRED",
                "This temporary file has expired. Please start the download again.",
                http_status=410,
            )
        return confined, filename, os.path.getsize(confined)

    def cancel_or_cleanup_job(self, job_id: str) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is not None:
                job._cancel_requested = True
                if job.status in ("ready", "error", "cancelled"):
                    job._file_path = None
                    self._jobs.pop(job_id, None)
        self.temp_manager.remove_job_dir(job_id)

    def mark_stream_completed(self, job_id: str) -> None:
        """Schedule quick cleanup after a short 60s grace window so retry clicks still succeed."""
        target_ts = time.time() - max(0, Config.TEMP_FILE_TTL_SECONDS - 60)
        with self._lock:
            job = self._jobs.get(job_id)
            if job is not None:
                job.updated_at = target_ts
        try:
            job_dir = self.temp_manager.ensure_confined_path(
                os.path.join(self.temp_manager.root_dir, job_id)
            )
            if os.path.isdir(job_dir):
                os.utime(job_dir, (target_ts, target_ts))
        except (OSError, ValueError):
            pass

    def _prune_old_jobs_locked(self) -> None:
        now = time.time()
        expired = [
            jid
            for jid, job in self._jobs.items()
            if job.status not in ("queued", "downloading", "merging")
            and now - job.updated_at > Config.TEMP_FILE_TTL_SECONDS
        ]
        for jid in expired:
            self._jobs.pop(jid, None)
            self.temp_manager.remove_job_dir(jid)
