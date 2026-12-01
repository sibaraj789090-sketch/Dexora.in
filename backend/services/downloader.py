"""yt-dlp integration for safe video analysis and progressive download jobs."""

import base64
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError
from dataclasses import dataclass, field
from io import BytesIO
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from typing import Any
from urllib.parse import urlparse
import uuid
import yt_dlp
from yt_dlp.networking.common import Response as YtdlpResponse

from config import Config
from services.cleanup import TempStorageManager
from services.url_validator import UrlValidationError, ValidatedUrl, _assert_public_hostname

logger = logging.getLogger("video_downloader.ytdlp")

BROWSER_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)


class _WebpageImpersonateYoutubeDL(yt_dlp.YoutubeDL):
    """Keeps curl_cffi TLS impersonation enabled while skipping Instagram's audio-stripping GraphQL query."""

    def urlopen(self, req: Any) -> Any:
        url = req if isinstance(req, str) else getattr(req, "url", "")
        if isinstance(url, str) and "/api/graphql" in url and "instagram.com" in url:
            return YtdlpResponse(
                fp=BytesIO(b"{}"),
                url=url,
                headers={"Content-Type": "application/json"},
                status=200,
                reason="OK",
            )
        return super().urlopen(req)


class _ReelWebpageImpersonateYoutubeDL(_WebpageImpersonateYoutubeDL):
    """Variant of webpage impersonation that requests /reel/<shortcode>/ instead of /p/<shortcode>."""

    def urlopen(self, req: Any) -> Any:
        url = req if isinstance(req, str) else getattr(req, "url", "")
        if isinstance(url, str) and re.match(r"^https://www\.instagram\.com/p/[^/?#]+/?$", url):
            rewritten = re.sub(r"/p/([^/?#]+)/?$", r"/reel/\1/", url)
            if isinstance(req, str):
                req = rewritten
            elif hasattr(req, "url"):
                req.url = rewritten
        return super().urlopen(req)


class _NoImpersonateYoutubeDL(yt_dlp.YoutubeDL):
    """Fallback YoutubeDL that bypasses curl_cffi impersonation so Instagram falls back to webpage JSON."""

    def _impersonate_target_available(self, target: Any) -> bool:
        return False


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


class _CapturingLogger:
    """Captures yt-dlp warnings/errors into server logs and memory for accurate error classification."""

    def __init__(self, context: str):
        self.context = context
        self.warnings: list[str] = []
        self.errors: list[str] = []

    def debug(self, msg: str) -> None:
        pass

    def warning(self, msg: str) -> None:
        cleaned = str(msg).strip()
        if cleaned:
            if len(self.warnings) < 20:
                self.warnings.append(cleaned)
            logger.warning("[yt-dlp:%s] %s", self.context, cleaned)

    def error(self, msg: str) -> None:
        cleaned = str(msg).strip()
        if cleaned:
            if len(self.errors) < 20:
                self.errors.append(cleaned)
            # Upstream yt-dlp messages are classified by the caller; log here at warning level
            # so expected 4xx platform restrictions (bot check, private, 404) do not spam server errors.
            logger.warning("[yt-dlp:%s] %s", self.context, cleaned)


UNIVERSAL_AAC_LC_PROFILES = frozenset({"lc", "aac_low", "low"})
NON_MEDIA_EXTS = frozenset({"mhtml", "jpg", "jpeg", "png", "webp", "vtt", "srt", "ttml"})
AUDIO_ONLY_EXTS = frozenset({"m4a", "mp3", "aac", "ogg", "opus", "flac", "wav"})


def ffmpeg_path() -> str | None:
    return shutil.which("ffmpeg")


def ffprobe_path() -> str | None:
    return shutil.which("ffprobe")


def has_ffmpeg() -> bool:
    return ffmpeg_path() is not None


def has_ffprobe() -> bool:
    return ffprobe_path() is not None


def _parse_probe_streams(streams: list[Any]) -> dict[str, Any]:
    """Extract normalized video/audio codec, profile, and universal MP4 compatibility flags from ffprobe streams."""
    video_codecs: list[str] = []
    audio_codecs: list[str] = []
    audio_profiles: list[str] = []
    audio_streams_ok = True

    for s in streams:
        if not isinstance(s, dict):
            continue
        ctype = s.get("codec_type")
        cname = str(s.get("codec_name") or "").lower()
        if ctype == "video":
            video_codecs.append(cname)
        elif ctype == "audio":
            audio_codecs.append(cname)
            profile = str(s.get("profile") or "").strip().lower()
            audio_profiles.append(profile)
            try:
                channels = int(s.get("channels") or 0)
            except (TypeError, ValueError):
                channels = 0
            try:
                sample_rate = int(s.get("sample_rate") or 0)
            except (TypeError, ValueError):
                sample_rate = 0
            # Only standard AAC-LC or MP3 with valid channels/sample_rate is guaranteed across Android/iOS/browsers.
            # HE-AAC / HE-AACv2 (common on Instagram DASH), Opus, Vorbis, AC3, EAC3, ALAC can play muted on phones.
            is_aac_lc = cname == "aac" and profile in UNIVERSAL_AAC_LC_PROFILES
            is_mp3 = cname == "mp3"
            if not ((is_aac_lc or is_mp3) and channels >= 1 and sample_rate > 0):
                audio_streams_ok = False

    has_audio = len(audio_codecs) > 0
    return {
        "available": True,
        "has_video": len(video_codecs) > 0,
        "has_audio": has_audio,
        "video_codecs": video_codecs,
        "audio_codecs": audio_codecs,
        "audio_profiles": audio_profiles,
        "is_universal_mp4_audio": bool(has_audio and audio_streams_ok),
        "streams": streams,
    }


def probe_media_streams(file_path: str) -> dict[str, Any]:
    """Inspect media streams using ffprobe to verify video and audio presence, codecs, and AAC profiles."""
    probe_bin = ffprobe_path()
    empty = {
        "available": False,
        "has_video": False,
        "has_audio": False,
        "video_codecs": [],
        "audio_codecs": [],
        "audio_profiles": [],
        "is_universal_mp4_audio": False,
        "streams": [],
    }
    if not probe_bin:
        return empty

    try:
        proc = subprocess.run(
            [
                probe_bin,
                "-v",
                "error",
                "-show_entries",
                "stream=index,codec_type,codec_name,profile,channels,sample_rate,bit_rate,duration",
                "-of",
                "json",
                file_path,
            ],
            capture_output=True,
            text=True,
            timeout=15,
            shell=False,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("ffprobe execution failed: %s", exc)
        return empty

    if proc.returncode != 0:
        logger.warning("ffprobe returned non-zero (%s): %s", proc.returncode, proc.stderr.strip()[:200])
        return {**empty, "available": True}

    try:
        payload = json.loads(proc.stdout or "{}")
    except json.JSONDecodeError:
        payload = {}

    streams = payload.get("streams") if isinstance(payload, dict) else []
    if not isinstance(streams, list):
        streams = []

    return _parse_probe_streams(streams)


def probe_remote_media_streams(media_url: str) -> dict[str, Any]:
    """Quickly inspect a validated public HTTPS media URL header via ffprobe (no full download)."""
    probe_bin = ffprobe_path()
    empty = {
        "available": False,
        "has_video": False,
        "has_audio": False,
        "video_codecs": [],
        "audio_codecs": [],
        "audio_profiles": [],
        "is_universal_mp4_audio": False,
        "streams": [],
    }
    if not probe_bin or not isinstance(media_url, str):
        return empty

    candidate = media_url.strip()
    parsed = urlparse(candidate)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        return empty
    if parsed.port is not None and parsed.port != 443:
        return empty

    try:
        _assert_public_hostname(parsed.hostname.lower().rstrip("."))
    except UrlValidationError:
        return empty

    try:
        proc = subprocess.run(
            [
                probe_bin,
                "-v",
                "error",
                "-user_agent",
                BROWSER_USER_AGENT,
                "-rw_timeout",
                "6000000",
                "-show_entries",
                "stream=index,codec_type,codec_name,profile,channels,sample_rate",
                "-of",
                "json",
                candidate,
            ],
            capture_output=True,
            text=True,
            timeout=10,
            shell=False,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("Remote ffprobe skipped: %s", exc)
        return empty

    if proc.returncode != 0:
        return {**empty, "available": True}

    try:
        payload = json.loads(proc.stdout or "{}")
    except json.JSONDecodeError:
        payload = {}

    streams = payload.get("streams") if isinstance(payload, dict) else []
    if not isinstance(streams, list):
        streams = []

    return _parse_probe_streams(streams)


def _merge_video_and_audio_ffmpeg(video_path: str, audio_path: str, output_path: str) -> None:
    """Merge separate video and audio files into a universally playable MP4 with AAC-LC stereo audio."""
    bin_path = ffmpeg_path()
    if not bin_path:
        raise DownloadServiceError(
            "AUDIO_MERGE_FAILED",
            "FFmpeg is not available on the server to merge audio and video.",
            http_status=500,
        )

    audio_probe = probe_media_streams(audio_path)
    preserve_audio_copy = bool(audio_probe.get("is_universal_mp4_audio"))

    cmd = [
        bin_path,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-fflags",
        "+genpts",
        "-i",
        video_path,
        "-i",
        audio_path,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
    ]
    if preserve_audio_copy:
        cmd.extend(["-c:a", "copy"])
    else:
        cmd.extend(["-c:a", "aac", "-profile:a", "aac_low", "-ar", "48000", "-ac", "2", "-b:a", "192k"])
    cmd.extend(["-avoid_negative_ts", "make_zero", "-movflags", "+faststart", "-shortest", output_path])

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=90,
            shell=False,
            check=False,
        )
    except subprocess.TimeoutExpired:
        raise DownloadServiceError(
            "TIMEOUT",
            "Merging audio and video timed out. Please try again.",
            http_status=504,
        )
    except OSError as exc:
        logger.error("Failed to run ffmpeg merge: %s", exc)
        raise DownloadServiceError(
            "AUDIO_MERGE_FAILED",
            "Could not merge audio and video tracks into an MP4 file.",
            http_status=500,
        )

    if proc.returncode != 0 or not os.path.isfile(output_path) or os.path.getsize(output_path) <= 0:
        logger.error("FFmpeg merge failed (code=%s): %s", proc.returncode, proc.stderr.strip()[:300])
        raise DownloadServiceError(
            "AUDIO_MERGE_FAILED",
            "Could not merge audio and video tracks into a playable MP4 file.",
            http_status=500,
        )


def _ensure_mp4_compatible_audio(file_path: str, probe: dict[str, Any], job_dir: str) -> str:
    """Ensure MP4 video audio is standard AAC-LC (or MP3) with +faststart so Android/iOS/desktop players never play muted."""
    _, ext_dot = os.path.splitext(file_path)
    if ext_dot.lower() not in (".mp4", ".m4v", ".mov"):
        return file_path

    if not probe.get("has_audio") or probe.get("is_universal_mp4_audio"):
        return file_path

    bin_path = ffmpeg_path()
    if not bin_path:
        return file_path

    remuxed_path = os.path.join(job_dir, "media_aac_lc.mp4")
    cmd = [
        bin_path,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-fflags",
        "+genpts",
        "-i",
        file_path,
        "-map",
        "0:v:0",
        "-map",
        "0:a:0",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-profile:a",
        "aac_low",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-b:a",
        "192k",
        "-avoid_negative_ts",
        "make_zero",
        "-movflags",
        "+faststart",
        remuxed_path,
    ]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=90,
            shell=False,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("AAC-LC remux skipped due to ffmpeg error: %s", exc)
        return file_path

    if proc.returncode == 0 and os.path.isfile(remuxed_path) and os.path.getsize(remuxed_path) > 0:
        remuxed_probe = probe_media_streams(remuxed_path)
        if remuxed_probe.get("has_video") and remuxed_probe.get("has_audio"):
            logger.info(
                "Normalized MP4 audio codec=%s profile=%s -> aac(LC) 48kHz stereo for universal playback",
                probe.get("audio_codecs"),
                probe.get("audio_profiles"),
            )
            return remuxed_path
    return file_path


def detect_js_runtimes() -> dict[str, dict[str, str]]:
    """Detect installed JS runtimes (Node.js / Deno) for yt-dlp challenge solving."""
    runtimes: dict[str, dict[str, str]] = {}
    node_path = shutil.which("node")
    if node_path:
        runtimes["node"] = {"path": node_path}
    deno_path = shutil.which("deno")
    if deno_path:
        runtimes["deno"] = {"path": deno_path}
    return runtimes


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


def _classify_ytdlp_error(
    exc: Exception,
    captured_errors: list[str] | None = None,
    captured_warnings: list[str] | None = None,
) -> DownloadServiceError:
    """Map raw yt-dlp error output to distinct, accurate, user-friendly error responses."""
    combined_parts = [str(exc)]
    if captured_errors:
        combined_parts.extend(captured_errors)
    raw = " | ".join(combined_parts).lower()
    warnings_raw = " | ".join(captured_warnings).lower() if captured_warnings else ""

    # 1. Upstream platform rate limiting
    if any(
        token in raw
        for token in (
            "http error 429",
            "too many requests",
            "rate-limit reached",
            "rate limit",
            "please wait a few minutes before you try again",
        )
    ):
        return DownloadServiceError(
            "PLATFORM_RATE_LIMITED",
            "The source platform is temporarily rate-limiting requests from this server. Please wait a few minutes and try again.",
            http_status=429,
        )

    # 2. Anti-bot / automated datacenter IP challenge (distinct from private/login videos)
    if any(
        token in raw
        for token in (
            "confirm you're not a bot",
            "confirm you\u2019re not a bot",
            "not a bot",
            "captcha",
            "po_token",
            "bot detection",
        )
    ):
        return DownloadServiceError(
            "PLATFORM_RESTRICTED",
            "The platform temporarily blocked automated access from this server IP (bot verification challenge). Try another public link or retry later.",
            http_status=403,
        )

    # 3. Private videos / accounts
    if any(
        token in raw
        for token in (
            "private video",
            "this video is private",
            "only available to friends",
            "account is private",
            "private account",
        )
    ):
        return DownloadServiceError(
            "PRIVATE_VIDEO",
            "This video is private and cannot be downloaded. Only publicly accessible videos you own or are authorized to save are supported.",
            http_status=403,
        )

    # 4. Instagram-specific server access restriction / login gate
    if any(
        token in raw
        for token in (
            "empty media response",
            "instagram api is not granting access",
            "checkpoint_required",
            "login_required",
            "http error 401",
        )
    ):
        return DownloadServiceError(
            "INSTAGRAM_LOGIN_REQUIRED",
            "Instagram restricted unauthenticated server access for this Reel (login or authorization required). This tool does not bypass Instagram login or access controls.",
            http_status=403,
        )

    # 5. Photo or carousel post with no video stream
    if any(
        token in raw
        for token in (
            "there is no video in this post",
            "post is an image",
        )
    ):
        return DownloadServiceError(
            "NO_VIDEO_IN_POST",
            "This link points to a photo or carousel post with no downloadable video stream.",
            http_status=400,
        )

    # 6. Login / account / age-restricted / members-only videos
    if any(
        token in raw
        for token in (
            "login required",
            "log in to",
            "sign in to",
            "registered users",
            "members-only",
            "join this channel",
            "age-restricted",
            "confirm your age",
            "inappropriate for some users",
            "authentication",
            "cookies are needed",
            "use --cookies",
            "requested content is not available",
        )
    ):
        return DownloadServiceError(
            "LOGIN_REQUIRED",
            "This video requires a platform login, membership, or age verification. This tool does not bypass logins or account restrictions.",
            http_status=403,
        )

    # 7. DRM or paywalled media
    if any(
        token in raw
        for token in (
            "drm",
            "paywall",
            "requires payment",
            "purchase",
            "rental",
            "premium",
        )
    ):
        return DownloadServiceError(
            "DRM_OR_PAYWALL",
            "This content is protected by DRM or a paywall and cannot be downloaded.",
            http_status=403,
        )

    # 8. Region / geo-blocked videos
    if any(
        token in raw
        for token in (
            "not available in your country",
            "geo-restricted",
            "geo restricted",
            "blocked it in your country",
            "uploader has not made this video available in your country",
        )
    ):
        return DownloadServiceError(
            "GEO_RESTRICTED",
            "This video is region-restricted by the platform and cannot be accessed from this server location.",
            http_status=403,
        )

    # 9. Deleted / missing / non-video posts
    if any(
        token in raw
        for token in (
            "video unavailable",
            "this video is unavailable",
            "not available",
            "has been removed",
            "removed by the uploader",
            "deleted",
            "does not exist",
            "http error 404",
            "no video formats found",
            "requested format is not available",
        )
    ):
        return DownloadServiceError(
            "VIDEO_UNAVAILABLE",
            "This video could not be found, has no downloadable video stream, or was removed from the platform.",
            http_status=404,
        )

    # 10. Unsupported URL
    if any(
        token in raw
        for token in (
            "unsupported url",
            "no suitable extractor",
        )
    ):
        return DownloadServiceError(
            "UNSUPPORTED_URL",
            "This URL is not a supported video or Reel link. Please check the link and try again.",
            http_status=400,
        )

    # 11. Platform HTTP 403 / generic platform restriction
    if "http error 403" in raw or "forbidden" in raw:
        return DownloadServiceError(
            "PLATFORM_RESTRICTED",
            "The platform rejected this request (HTTP 403). Platform access restrictions may apply to this link.",
            http_status=403,
        )

    # 12. Timeouts
    if any(token in raw for token in ("timed out", "timeout")):
        return DownloadServiceError(
            "TIMEOUT",
            "The platform took too long to respond. Please try again in a moment.",
            http_status=504,
        )

    # 13. Upstream network or 5xx errors
    if any(
        token in raw
        for token in (
            "connection reset",
            "connection refused",
            "temporary failure in name resolution",
            "name or service not known",
            "ssl",
            "http error 500",
            "http error 502",
            "http error 503",
            "http error 504",
        )
    ):
        return DownloadServiceError(
            "NETWORK_ERROR",
            "Could not reach the source platform right now due to a network or upstream server issue. Please retry shortly.",
            http_status=502,
        )

    # 14. Check captured warnings if the primary exception message was generic
    if warnings_raw:
        if any(
            token in warnings_raw
            for token in ("confirm you're not a bot", "confirm you\u2019re not a bot", "not a bot", "po_token")
        ):
            return DownloadServiceError(
                "PLATFORM_RESTRICTED",
                "The platform temporarily blocked automated access from this server IP (bot verification challenge). Try another public link or retry later.",
                http_status=403,
            )
        if any(token in warnings_raw for token in ("http error 429", "rate-limit", "too many requests")):
            return DownloadServiceError(
                "PLATFORM_RATE_LIMITED",
                "The source platform is temporarily rate-limiting requests from this server. Please wait a few minutes and try again.",
                http_status=429,
            )
        if any(token in warnings_raw for token in ("empty media response", "login_required", "checkpoint_required")):
            return DownloadServiceError(
                "INSTAGRAM_LOGIN_REQUIRED",
                "Instagram restricted unauthenticated server access for this Reel (login or authorization required). This tool does not bypass Instagram login or access controls.",
                http_status=403,
            )

    return DownloadServiceError(
        "EXTRACTION_FAILED",
        "Could not extract downloadable formats from this video right now. Please try again later or test a different public link.",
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


def _is_audio_only_format(fmt: dict[str, Any]) -> bool:
    """Detect audio-only streams including Instagram/Facebook DASH audio tracks where codec strings may be omitted."""
    vcodec = str(fmt.get("vcodec") or "").lower()
    acodec = str(fmt.get("acodec") or "").lower()
    video_ext = str(fmt.get("video_ext") or "").lower()
    audio_ext = str(fmt.get("audio_ext") or "").lower()
    ext = str(fmt.get("ext") or "").lower()
    fmt_id = str(fmt.get("format_id") or "").lower()
    fmt_note = str(fmt.get("format_note") or "").lower()
    height = fmt.get("height")
    width = fmt.get("width")
    abr = fmt.get("abr")
    asr = fmt.get("asr")
    audio_channels = fmt.get("audio_channels")

    if ext in NON_MEDIA_EXTS:
        return False

    explicit_no_video = (vcodec == "none") or (video_ext == "none" and not vcodec)
    has_explicit_audio = (acodec not in ("", "none")) or (audio_ext not in ("", "none"))

    if explicit_no_video and has_explicit_audio:
        return True

    # Instagram/Facebook DASH audio tracks may omit codec strings in MPD XML
    has_audio_signals = (
        (isinstance(abr, (int, float)) and abr > 0)
        or (isinstance(asr, (int, float)) and asr > 0)
        or (isinstance(audio_channels, (int, float)) and audio_channels > 0)
        or "audio" in fmt_note
        or (fmt_id.startswith("dash") and fmt_id.endswith("a"))
    )
    if explicit_no_video and not height and not width and has_audio_signals:
        return True

    # Fallback for audio-only containers without height/vcodec
    if not vcodec and not height and ext in AUDIO_ONLY_EXTS and acodec != "none":
        return True

    return False


def _has_any_audio_format(info: dict[str, Any], platform: str | None = None) -> bool:
    """Check whether extracted metadata contains at least one accessible audio or muxed audio+video stream."""
    raw_formats = info.get("formats") or []
    _, _, merge_audio = _select_best_audio_formats(raw_formats)
    if merge_audio is not None:
        return True

    for fmt in raw_formats:
        if not isinstance(fmt, dict) or fmt.get("has_drm"):
            continue
        fmt_id = str(fmt.get("format_id") or "")
        ext = str(fmt.get("ext") or "").lower()
        acodec = str(fmt.get("acodec") or "").lower()
        if ext in NON_MEDIA_EXTS:
            continue
        if acodec and acodec not in ("none", "unknown"):
            return True
        if (
            platform == "instagram"
            and not fmt_id.lower().startswith("dash")
            and ext in ("mp4", "mov")
            and acodec != "none"
        ):
            return True
    return False


def _select_best_playlist_entry(entries: list[Any], platform: str | None = None) -> dict[str, Any] | None:
    """For carousel/multi-video posts, prefer the first video entry with audio, otherwise first with formats."""
    valid_entries = [e for e in entries if isinstance(e, dict) and (e.get("formats") or e.get("url"))]
    if not valid_entries:
        return None
    for entry in valid_entries:
        if _has_any_audio_format(entry, platform=platform):
            return entry
    return valid_entries[0]


def _select_best_audio_formats(
    raw_formats: list[Any],
) -> tuple[dict[str, dict[str, Any]], dict[str, Any] | None, dict[str, Any] | None]:
    """Return (best_audio_by_ext, best_audio_overall, preferred_merge_audio)."""
    best_audio_by_ext: dict[str, dict[str, Any]] = {}
    best_audio_overall: dict[str, Any] | None = None
    best_aac_audio: dict[str, Any] | None = None

    for fmt in raw_formats:
        if not isinstance(fmt, dict) or fmt.get("has_drm") or not fmt.get("format_id"):
            continue
        if not _is_audio_only_format(fmt):
            continue

        abr = float(fmt.get("abr") or fmt.get("tbr") or 0)
        ext = (fmt.get("ext") or fmt.get("audio_ext") or "m4a").lower()
        acodec = str(fmt.get("acodec") or "").lower()

        prev = best_audio_by_ext.get(ext)
        if prev is None or abr > float(prev.get("abr") or prev.get("tbr") or 0):
            best_audio_by_ext[ext] = fmt

        if best_audio_overall is None or abr > float(
            best_audio_overall.get("abr") or best_audio_overall.get("tbr") or 0
        ):
            best_audio_overall = fmt

        is_aac_compatible = ext == "m4a" or "mp4a" in acodec or "aac" in acodec
        if is_aac_compatible and (
            best_aac_audio is None
            or abr > float(best_aac_audio.get("abr") or best_aac_audio.get("tbr") or 0)
        ):
            best_aac_audio = fmt

    merge_audio = best_aac_audio or best_audio_by_ext.get("m4a") or best_audio_overall
    return best_audio_by_ext, best_audio_overall, merge_audio


def _normalize_formats(
    info: dict[str, Any],
    max_bytes: int,
    platform: str | None = None,
) -> list[dict[str, Any]]:
    """Build a clean, deduplicated list of real video and audio download options."""
    raw_formats = info.get("formats") or []
    duration = info.get("duration")
    ffmpeg_ok = has_ffmpeg()

    best_audio_by_ext, best_audio_overall, merge_audio = _select_best_audio_formats(raw_formats)
    merge_audio_id = merge_audio.get("format_id") if merge_audio else None
    merge_audio_size = _estimate_size(merge_audio, duration) if merge_audio else 0

    video_by_height: dict[int, dict[str, Any]] = {}
    fallback_video_options: list[dict[str, Any]] = []
    silent_video_by_height: dict[int, dict[str, Any]] = {}
    silent_fallback_options: list[dict[str, Any]] = []

    # When Instagram reports acodec="none" on progressive MP4s and provides no DASH audio,
    # probe up to 2 progressive MP4 headers quickly to catch misreported GraphQL has_audio=False.
    verified_audio_prog_ids: set[str] = set()
    if platform == "instagram" and not merge_audio_id:
        probed_count = 0
        for candidate in raw_formats:
            if probed_count >= 2:
                break
            if not isinstance(candidate, dict) or candidate.get("has_drm"):
                continue
            cand_id = str(candidate.get("format_id") or "")
            cand_ext = str(candidate.get("ext") or "").lower()
            cand_acodec = str(candidate.get("acodec") or "").lower()
            cand_url = candidate.get("url")
            if (
                cand_url
                and not cand_id.lower().startswith("dash")
                and cand_ext in ("mp4", "mov")
                and cand_acodec == "none"
                and not _is_audio_only_format(candidate)
            ):
                probed_count += 1
                remote_probe = probe_remote_media_streams(str(cand_url))
                if remote_probe.get("available") and remote_probe.get("has_audio"):
                    verified_audio_prog_ids.add(cand_id)
                    logger.info(
                        "Remote ffprobe confirmed real audio in Instagram progressive format=%s (%s)",
                        cand_id,
                        remote_probe.get("audio_codecs"),
                    )
                    break

    for fmt in raw_formats:
        if not isinstance(fmt, dict) or fmt.get("has_drm"):
            continue
        fmt_id = fmt.get("format_id")
        if not fmt_id:
            continue

        ext = (fmt.get("ext") or "mp4").lower()
        if ext in NON_MEDIA_EXTS:
            continue

        if _is_audio_only_format(fmt):
            continue

        vcodec_raw = fmt.get("vcodec")
        acodec_raw = fmt.get("acodec")
        vcodec = str(vcodec_raw).lower() if vcodec_raw else ""
        acodec = str(acodec_raw).lower() if acodec_raw else ""
        video_ext = str(fmt.get("video_ext") or "").lower()
        audio_ext = str(fmt.get("audio_ext") or "").lower()
        height = fmt.get("height")
        width = fmt.get("width")
        fmt_id_str = str(fmt_id)
        fmt_id_lower = fmt_id_str.lower()

        if vcodec == "none" or (video_ext == "none" and not vcodec):
            continue

        # Instagram progressive `video_versions` frequently omit vcodec (None) even though they are valid MP4s
        is_progressive_ig_mp4 = (
            platform == "instagram"
            and not fmt_id_lower.startswith("dash")
            and ext in ("mp4", "mov")
            and (isinstance(height, (int, float)) or isinstance(width, (int, float)) or bool(fmt.get("url")))
        )

        # Facebook progressive `hd` / `sd` MP4s omit both vcodec and acodec in yt-dlp metadata while carrying muxed H.264 + AAC
        is_progressive_fb_mp4 = (
            platform == "facebook"
            and fmt_id_lower in ("hd", "sd")
            and ext in ("mp4", "mov")
            and bool(fmt.get("url"))
        )

        has_video = bool(vcodec and vcodec != "none") or is_progressive_ig_mp4 or is_progressive_fb_mp4
        if not has_video:
            continue

        # Determine audio presence carefully:
        # - Instagram progressive video_versions sets acodec=None (with audio_ext="none") when audio IS present,
        #   and acodec="none" when Instagram reports has_audio=False (unless remote ffprobe proved audio exists).
        # - Facebook progressive `hd`/`sd` MP4s omit acodec (None) and contain muxed audio unless acodec=="none".
        # - For DASH/split tracks, acodec=="none" or audio_ext=="none" means video-only (merge with audio when available).
        if is_progressive_ig_mp4:
            has_audio = (acodec != "none") or (fmt_id_str in verified_audio_prog_ids)
        elif is_progressive_fb_mp4:
            has_audio = acodec != "none"
        elif acodec == "none" or (audio_ext == "none" and not acodec):
            has_audio = False
        elif acodec and acodec not in ("none", "unknown"):
            has_audio = True
        else:
            has_audio = False

        fps = fmt.get("fps")
        v_size = _estimate_size(fmt, duration)

        needs_merge = not has_audio
        can_merge = bool(ffmpeg_ok and merge_audio_id)

        if needs_merge and not can_merge:
            # Keep as a clearly-labeled silent/video-only fallback so genuinely silent Reels remain downloadable
            is_mp4_s = 1 if ext == "mp4" else 0
            is_h264_s = 1 if ("avc" in vcodec or "h264" in vcodec or is_progressive_ig_mp4 or is_progressive_fb_mp4) else 0
            tbr_s = float(fmt.get("tbr") or 0)
            silent_score = (is_mp4_s * 1000) + (is_h264_s * 400) + min(tbr_s, 200)
            fallback_note_s = fmt.get("format_note") or ("Original MP4" if is_progressive_ig_mp4 else None)
            silent_opt = {
                "format_id": fmt_id_str,
                "kind": "video",
                "quality": _quality_label(height, fallback_note_s),
                "height": int(height) if isinstance(height, (int, float)) else 0,
                "ext": "mp4" if ext == "mp4" else ext,
                "filesize": v_size,
                "fps": int(round(fps)) if isinstance(fps, (int, float)) and fps > 0 else None,
                "has_audio": False,
                "needs_merge": False,
                "exceeds_limit": bool(v_size and v_size > max_bytes),
                "_score": silent_score,
            }
            if isinstance(height, (int, float)) and height > 0:
                h_key = int(height)
                existing_s = silent_video_by_height.get(h_key)
                if existing_s is None or silent_opt["_score"] > existing_s["_score"]:
                    silent_video_by_height[h_key] = silent_opt
            else:
                silent_fallback_options.append(silent_opt)
            continue

        effective_format_id = f"{fmt_id_str}+{merge_audio_id}" if needs_merge else fmt_id_str
        effective_ext = "mp4" if (needs_merge or ext == "mp4") else ext
        effective_size = None
        if v_size is not None:
            effective_size = v_size + (merge_audio_size or 0) if needs_merge else v_size

        is_mp4 = 1 if effective_ext == "mp4" else 0
        is_h264 = 1 if ("avc" in vcodec or "h264" in vcodec or is_progressive_ig_mp4 or is_progressive_fb_mp4) else 0
        is_progressive = 1 if not needs_merge else 0
        tbr = float(fmt.get("tbr") or 0)
        fb_hd_bonus = 300 if (is_progressive_fb_mp4 and fmt_id_lower == "hd") else 0
        score = (is_mp4 * 1000) + (is_h264 * 400) + (is_progressive * 250) + fb_hd_bonus + min(tbr, 200)

        if is_progressive_fb_mp4:
            fallback_note = "HD MP4" if fmt_id_lower == "hd" else "SD MP4"
        else:
            fallback_note = fmt.get("format_note") or ("Original MP4" if is_progressive_ig_mp4 else None)
        option = {
            "format_id": effective_format_id,
            "kind": "video",
            "quality": _quality_label(height, fallback_note),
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

    if len(video_options) > 2:
        filtered = [v for v in video_options if v["height"] >= 240]
        if filtered:
            video_options = filtered

    if not video_options and fallback_video_options:
        video_options = sorted(
            fallback_video_options, key=lambda x: x["_score"], reverse=True
        )[:3]
    elif platform == "instagram" and fallback_video_options:
        # Keep the best combined progressive MP4 available alongside DASH merged options
        has_progressive = any(not v.get("needs_merge") for v in video_options)
        if not has_progressive:
            best_progressive = sorted(
                [opt for opt in fallback_video_options if not opt.get("needs_merge")],
                key=lambda x: x["_score"],
                reverse=True,
            )
            if best_progressive:
                video_options.append(best_progressive[0])

    # If no audio-bearing video streams exist, expose real video-only MP4 options honestly (has_audio=False)
    # unless FFmpeg is missing while an audio stream actually exists to merge.
    if not video_options and (silent_video_by_height or silent_fallback_options):
        if platform == "instagram" and merge_audio_id and not ffmpeg_ok:
            raise DownloadServiceError(
                "AUDIO_MERGE_FAILED",
                "FFmpeg is required on the server to merge Instagram audio and video streams.",
                http_status=500,
            )
        silent_sorted = sorted(
            silent_video_by_height.values(),
            key=lambda item: (item["height"], item["_score"]),
            reverse=True,
        )
        if not silent_sorted and silent_fallback_options:
            silent_sorted = sorted(
                silent_fallback_options, key=lambda x: x["_score"], reverse=True
            )[:3]
        elif platform == "instagram" and silent_fallback_options:
            best_silent_prog = sorted(
                silent_fallback_options, key=lambda x: x["_score"], reverse=True
            )
            if best_silent_prog:
                silent_sorted.append(best_silent_prog[0])
        video_options = silent_sorted

    # Single-stream fallback when yt-dlp returned only a direct stream without a formats table
    if not video_options and info.get("url") and not info.get("has_drm"):
        info_acodec = str(info.get("acodec") or "").lower()
        fallback_fid = str(info.get("format_id") or "best")
        needs_merge = False
        has_audio_flag = info_acodec != "none"
        if platform == "instagram" and fallback_fid.lower().startswith("dash") and ffmpeg_ok and merge_audio_id:
            fallback_fid = f"{fallback_fid}+{merge_audio_id}"
            needs_merge = True
            has_audio_flag = True
        video_options = [
            {
                "format_id": fallback_fid,
                "kind": "video",
                "quality": _quality_label(info.get("height"), info.get("format_note")),
                "height": int(info["height"]) if isinstance(info.get("height"), (int, float)) else 0,
                "ext": (info.get("ext") or "mp4").lower(),
                "filesize": _estimate_size(info, duration),
                "fps": None,
                "has_audio": has_audio_flag,
                "needs_merge": needs_merge,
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
        bitrate_label = (
            f"{int(round(abr))} kbps" if isinstance(abr, (int, float)) and abr > 0 else "Standard"
        )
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
        self._ig_extractor_modes: dict[str, tuple[str, float]] = {}
        self._lock = threading.Lock()
        self._analyze_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="analyze")
        self._download_semaphore = threading.BoundedSemaphore(Config.MAX_CONCURRENT_DOWNLOADS)

    def _set_ig_extractor_mode(self, url: str, mode: str) -> None:
        now = time.time()
        with self._lock:
            if len(self._ig_extractor_modes) > 256:
                cutoff = now - 900
                self._ig_extractor_modes = {
                    k: v for k, v in self._ig_extractor_modes.items() if v[1] >= cutoff
                }
            self._ig_extractor_modes[url] = (mode, now)

    def _get_ig_extractor_mode(self, url: str) -> str | None:
        now = time.time()
        with self._lock:
            entry = self._ig_extractor_modes.get(url)
            if not entry:
                return None
            mode, ts = entry
            if now - ts > 900:
                self._ig_extractor_modes.pop(url, None)
                return None
            return mode

    @staticmethod
    def _ydl_class_for_mode(mode: str | None) -> type[yt_dlp.YoutubeDL]:
        if mode == "webpage_impersonate":
            return _WebpageImpersonateYoutubeDL
        if mode == "reel_webpage_impersonate":
            return _ReelWebpageImpersonateYoutubeDL
        if mode == "no_impersonate":
            return _NoImpersonateYoutubeDL
        return yt_dlp.YoutubeDL

    def get_active_job_ids(self) -> set[str]:
        with self._lock:
            return {
                jid
                for jid, job in self._jobs.items()
                if job.status in ("queued", "downloading", "merging")
            }

    _cookie_cache: dict[str, str | None] = {}
    _cookie_lock = threading.Lock()

    @classmethod
    def _resolve_cookiefile(cls, platform: str | None) -> str | None:
        """Resolve a platform-scoped Netscape cookies file path (or materialize a base64 env var to 0600 file)."""
        cache_key = platform or "_default"
        with cls._cookie_lock:
            if cache_key in cls._cookie_cache:
                cached = cls._cookie_cache[cache_key]
                if not cached or os.path.isfile(cached):
                    return cached

            file_candidates: list[str] = []
            b64_candidates: list[tuple[str, str]] = []
            if platform == "instagram":
                if Config.YTDLP_INSTAGRAM_COOKIES_FILE:
                    file_candidates.append(Config.YTDLP_INSTAGRAM_COOKIES_FILE)
                if Config.YTDLP_INSTAGRAM_COOKIES_B64:
                    b64_candidates.append(("instagram", Config.YTDLP_INSTAGRAM_COOKIES_B64))
            elif platform == "youtube":
                if Config.YTDLP_YOUTUBE_COOKIES_FILE:
                    file_candidates.append(Config.YTDLP_YOUTUBE_COOKIES_FILE)
                if Config.YTDLP_YOUTUBE_COOKIES_B64:
                    b64_candidates.append(("youtube", Config.YTDLP_YOUTUBE_COOKIES_B64))

            if Config.YTDLP_COOKIES_FILE:
                file_candidates.append(Config.YTDLP_COOKIES_FILE)
            if Config.YTDLP_COOKIES_B64:
                b64_candidates.append(("default", Config.YTDLP_COOKIES_B64))

            for path in file_candidates:
                if os.path.isfile(path):
                    cls._cookie_cache[cache_key] = path
                    return path

            for label, b64_raw in b64_candidates:
                try:
                    decoded = base64.b64decode(b64_raw, validate=True)
                    if not decoded or len(decoded) > 512 * 1024:
                        logger.warning("Ignoring invalid or oversized %s base64 cookie payload", label)
                        continue
                    cookie_dir = os.path.join(tempfile.gettempdir(), "daxora_runtime_cookies")
                    os.makedirs(cookie_dir, mode=0o700, exist_ok=True)
                    os.chmod(cookie_dir, 0o700)
                    cookie_path = os.path.join(cookie_dir, f"{label}_cookies.txt")
                    fd = os.open(cookie_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                    with os.fdopen(fd, "wb") as handle:
                        handle.write(decoded)
                    cls._cookie_cache[cache_key] = cookie_path
                    return cookie_path
                except Exception as exc:
                    logger.warning("Failed to materialize %s base64 cookies: %s", label, type(exc).__name__)

            cls._cookie_cache[cache_key] = None
            return None

    @staticmethod
    def _validated_proxy(platform: str | None) -> str | None:
        proxy_raw = Config.proxy_for_platform(platform)
        if not proxy_raw:
            return None
        parsed = urlparse(proxy_raw)
        if parsed.scheme.lower() not in ("http", "https", "socks5", "socks5h") or not parsed.hostname:
            logger.warning("Ignoring malformed yt-dlp proxy URL for platform=%s", platform or "default")
            return None
        return proxy_raw

    def _base_ydl_opts(self, ydl_logger: _CapturingLogger, platform: str | None = None) -> dict[str, Any]:
        opts: dict[str, Any] = {
            "quiet": True,
            "no_warnings": False,
            "logger": ydl_logger,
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
        js_runtimes = detect_js_runtimes()
        if js_runtimes:
            opts["js_runtimes"] = js_runtimes
        ff_bin = ffmpeg_path()
        if ff_bin:
            opts["ffmpeg_location"] = os.path.dirname(ff_bin)
        cookiefile = self._resolve_cookiefile(platform)
        if cookiefile:
            opts["cookiefile"] = cookiefile
        proxy_url = self._validated_proxy(platform)
        if proxy_url:
            opts["proxy"] = proxy_url
        if platform == "instagram":
            opts["http_headers"] = {
                "Accept-Language": "en-IN,en-US;q=0.9,en;q=0.8",
            }
        if platform == "youtube":
            yt_args: dict[str, list[str]] = {}
            if Config.YTDLP_YOUTUBE_PLAYER_CLIENTS:
                yt_args["player_client"] = list(Config.YTDLP_YOUTUBE_PLAYER_CLIENTS)
            if Config.YTDLP_PO_TOKEN:
                yt_args["po_token"] = [Config.YTDLP_PO_TOKEN]
            if yt_args:
                opts["extractor_args"] = {"youtube": yt_args}
        return opts

    def analyze_video(self, validated: ValidatedUrl) -> dict[str, Any]:
        """Extract metadata and available formats with a strict timeout."""
        ydl_logger = _CapturingLogger(context=f"analyze:{validated.platform}")

        def _extract() -> dict[str, Any]:
            opts = self._base_ydl_opts(ydl_logger, platform=validated.platform)
            opts["skip_download"] = True
            logger.info("Analyzing %s URL via yt-dlp %s", validated.platform, yt_dlp.version.__version__)

            def _unwrap_info(raw_info: Any) -> dict[str, Any]:
                if not isinstance(raw_info, dict):
                    raise DownloadServiceError(
                        "VIDEO_UNAVAILABLE",
                        "Could not read video metadata from this link.",
                        http_status=404,
                    )
                if raw_info.get("_type") == "playlist":
                    entries = raw_info.get("entries") or []
                    chosen = _select_best_playlist_entry(entries, platform=validated.platform)
                    if not chosen:
                        raise DownloadServiceError(
                            "VIDEO_UNAVAILABLE",
                            "No playable public video was found at this link.",
                            http_status=404,
                        )
                    return chosen
                return raw_info

            try:
                with yt_dlp.YoutubeDL(opts) as ydl:
                    info = _unwrap_info(ydl.extract_info(validated.normalized_url, download=False))
            except Exception as primary_exc:
                raw_err = str(primary_exc).lower()
                is_yt_bot_challenge = (
                    validated.platform == "youtube"
                    and not Config.YTDLP_YOUTUBE_PLAYER_CLIENTS
                    and any(tok in raw_err for tok in ("not a bot", "po_token", "confirm you're not a bot", "confirm you\u2019re not a bot"))
                )
                if not is_yt_bot_challenge:
                    raise
                logger.info("YouTube default client challenged on server IP; retrying with fallback player clients")
                fb_logger = _CapturingLogger(context="analyze:youtube-fallback")
                fb_opts = self._base_ydl_opts(fb_logger, platform="youtube")
                fb_opts["skip_download"] = True
                fb_opts["socket_timeout"] = min(Config.SOCKET_TIMEOUT_SECONDS, 10)
                yt_extractor_args = dict((fb_opts.get("extractor_args") or {}).get("youtube") or {})
                yt_extractor_args["player_client"] = ["tv_simply", "android_vr"]
                fb_opts["extractor_args"] = {"youtube": yt_extractor_args}
                try:
                    with yt_dlp.YoutubeDL(fb_opts) as fb_ydl:
                        info = _unwrap_info(fb_ydl.extract_info(validated.normalized_url, download=False))
                except Exception:
                    raise primary_exc

            # Instagram GraphQL (PolarisLoggedOutDesktopWWWPostRootContentQuery) strips audio on many Reels
            # where the webpage RelayPrefetchedStreamCache still includes full DASH audio + muxed MP4 audio.
            # Try webpage extraction WITH curl_cffi TLS impersonation first so datacenter IPs aren't login-redirected.
            if validated.platform == "instagram" and not _has_any_audio_format(info, platform="instagram"):
                logger.info(
                    "Instagram primary GraphQL returned no audio streams; trying webpage extractors with TLS impersonation"
                )
                fallback_modes = (
                    ("webpage_impersonate", _WebpageImpersonateYoutubeDL),
                    ("reel_webpage_impersonate", _ReelWebpageImpersonateYoutubeDL),
                    ("no_impersonate", _NoImpersonateYoutubeDL),
                )
                for mode_name, ydl_cls in fallback_modes:
                    try:
                        fallback_logger = _CapturingLogger(context=f"analyze:instagram-{mode_name}")
                        fallback_opts = self._base_ydl_opts(fallback_logger, platform="instagram")
                        fallback_opts["skip_download"] = True
                        fallback_opts["socket_timeout"] = min(Config.SOCKET_TIMEOUT_SECONDS, 10)
                        with ydl_cls(fallback_opts) as fallback_ydl:
                            alt_info = _unwrap_info(
                                fallback_ydl.extract_info(validated.normalized_url, download=False)
                            )
                        if _has_any_audio_format(alt_info, platform="instagram"):
                            logger.info(
                                "Instagram fallback (%s) recovered accessible audio stream(s)",
                                mode_name,
                            )
                            self._set_ig_extractor_mode(validated.normalized_url, mode_name)
                            return alt_info
                    except Exception as fb_exc:
                        logger.info(
                            "Instagram fallback (%s) did not recover audio: %s",
                            mode_name,
                            fb_exc,
                        )

            return info

        future = self._analyze_pool.submit(_extract)
        try:
            info = future.result(timeout=Config.ANALYZE_TIMEOUT_SECONDS)
        except FuturesTimeoutError:
            future.cancel()
            logger.warning("Analysis timed out after %ss for platform=%s", Config.ANALYZE_TIMEOUT_SECONDS, validated.platform)
            raise DownloadServiceError(
                "TIMEOUT",
                "Analyzing this link timed out. Please try again in a moment.",
                http_status=504,
            )
        except DownloadServiceError:
            raise
        except Exception as exc:
            classified = _classify_ytdlp_error(exc, ydl_logger.errors, ydl_logger.warnings)
            log_fn = logger.error if classified.http_status >= 500 else logger.warning
            log_fn(
                "yt-dlp analysis failed (%s -> %s/%s) platform=%s: %s | warnings=%s",
                type(exc).__name__,
                classified.http_status,
                classified.code,
                validated.platform,
                str(exc),
                ydl_logger.warnings[:5],
            )
            raise classified

        if info.get("is_live"):
            raise DownloadServiceError(
                "LIVE_STREAM_UNSUPPORTED",
                "Active live streams cannot be downloaded. Try again after the broadcast finishes.",
                http_status=400,
            )

        raw_fmts = info.get("formats") or []
        sample_summary = [
            f"{f.get('format_id')}:{f.get('ext')}(v={f.get('vcodec')},a={f.get('acodec')},h={f.get('height')})"
            for f in raw_fmts[:8]
            if isinstance(f, dict)
        ]
        logger.info(
            "Extracted %d raw formats for platform=%s sample=%s",
            len(raw_fmts),
            validated.platform,
            sample_summary,
        )

        formats = _normalize_formats(info, Config.MAX_DOWNLOAD_SIZE_BYTES, platform=validated.platform)
        if not formats:
            logger.warning(
                "No downloadable non-DRM formats returned for platform=%s (warnings=%s)",
                validated.platform,
                ydl_logger.warnings[:5],
            )
            raise DownloadServiceError(
                "NO_PLAYABLE_FORMATS",
                "No downloadable public video or audio formats were returned for this link.",
                http_status=404,
            )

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
        ydl_logger = _CapturingLogger(context=f"download:{job.job_id[:8]}")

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

            effective_format = job.format_id
            if job.platform == "instagram" and effective_format == "best":
                effective_format = (
                    "bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[acodec!=none][vcodec!=none]/best[acodec!=none]/best"
                    if has_ffmpeg()
                    else "best[acodec!=none][vcodec!=none]/best[acodec!=none]/best"
                )

            opts = self._base_ydl_opts(ydl_logger, platform=job.platform)
            opts.update(
                {
                    "format": effective_format,
                    "outtmpl": output_template,
                    "progress_hooks": [_progress_hook],
                    "postprocessor_hooks": [_postprocessor_hook],
                    "restrictfilenames": True,
                }
            )
            if has_ffmpeg() and ("+" in effective_format or job.platform == "instagram"):
                opts["merge_output_format"] = "mp4"
                opts["postprocessor_args"] = {"merger": ["-movflags", "+faststart"]}

            with self._lock:
                job.status = "downloading"
                job.updated_at = time.time()

            preferred_mode = (
                self._get_ig_extractor_mode(job.url) if job.platform == "instagram" else None
            )
            primary_ydl_cls = self._ydl_class_for_mode(preferred_mode)
            used_ydl_cls = primary_ydl_cls

            try:
                with primary_ydl_cls(opts) as ydl:
                    info = ydl.extract_info(job.url, download=True)
            except Exception as primary_exc:
                if (
                    job.platform == "instagram"
                    and "requested format is not available" in str(primary_exc).lower()
                ):
                    retry_order: list[tuple[str, type[yt_dlp.YoutubeDL]]] = [
                        ("webpage_impersonate", _WebpageImpersonateYoutubeDL),
                        ("reel_webpage_impersonate", _ReelWebpageImpersonateYoutubeDL),
                        ("no_impersonate", _NoImpersonateYoutubeDL),
                        ("default", yt_dlp.YoutubeDL),
                    ]
                    info = None
                    last_retry_exc: Exception = primary_exc
                    for mode_name, candidate_cls in retry_order:
                        if candidate_cls is primary_ydl_cls:
                            continue
                        logger.info(
                            "Retrying Instagram download [job=%s] via %s for format=%s",
                            job.job_id[:8],
                            mode_name,
                            effective_format,
                        )
                        try:
                            with candidate_cls(opts) as fallback_ydl:
                                info = fallback_ydl.extract_info(job.url, download=True)
                            used_ydl_cls = candidate_cls
                            if mode_name != "default":
                                self._set_ig_extractor_mode(job.url, mode_name)
                            break
                        except Exception as retry_exc:
                            last_retry_exc = retry_exc
                    if info is None:
                        raise last_retry_exc
                else:
                    raise

            if isinstance(info, dict) and info.get("_type") == "playlist":
                chosen_entry = _select_best_playlist_entry(info.get("entries") or [], platform=job.platform)
                if chosen_entry:
                    info = chosen_entry

            if job._cancel_requested:
                raise _JobCancelledError()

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

            final_path = max(candidates, key=lambda p: os.path.getsize(p))
            confined_path = self.temp_manager.ensure_confined_path(final_path)

            # FFprobe stream verification, audio fallback merge / combined-stream fallback, and AAC-LC compatibility
            probe = probe_media_streams(confined_path)
            logger.info(
                "FFprobe %s output [job=%s]: available=%s has_video=%s has_audio=%s v=%s a=%s profiles=%s",
                job.platform,
                job.job_id[:8],
                probe["available"],
                probe["has_video"],
                probe["has_audio"],
                probe["video_codecs"],
                probe["audio_codecs"],
                probe.get("audio_profiles"),
            )

            # Only require an audio stream when the output actually contains video (skip for intentional audio-only downloads)
            if probe["available"] and probe["has_video"] and not probe["has_audio"]:
                raw_formats = info.get("formats") if isinstance(info, dict) else []
                _, _, fallback_audio = _select_best_audio_formats(raw_formats or [])
                fallback_audio_id = fallback_audio.get("format_id") if fallback_audio else None

                # Fallback 1: Download best separate audio track and merge with FFmpeg
                if fallback_audio_id and has_ffmpeg():
                    logger.info(
                        "%s output lacked audio [job=%s]; downloading audio track %s and merging with FFmpeg",
                        job.platform,
                        job.job_id[:8],
                        fallback_audio_id,
                    )
                    with self._lock:
                        job.status = "merging"
                        job.progress = 99.0
                        job.updated_at = time.time()

                    audio_dir = self.temp_manager.ensure_confined_path(os.path.join(job_dir, "audio_track"))
                    os.makedirs(audio_dir, mode=0o700, exist_ok=True)
                    audio_opts = self._base_ydl_opts(ydl_logger, platform=job.platform)
                    audio_opts.update(
                        {
                            "format": str(fallback_audio_id),
                            "outtmpl": os.path.join(audio_dir, "audio.%(ext)s"),
                            "restrictfilenames": True,
                        }
                    )
                    with used_ydl_cls(audio_opts) as audio_ydl:
                        audio_ydl.extract_info(job.url, download=True)

                    audio_files = [
                        os.path.join(audio_dir, name)
                        for name in os.listdir(audio_dir)
                        if os.path.isfile(os.path.join(audio_dir, name))
                        and not name.endswith(".part")
                        and not name.endswith(".ytdl")
                    ]
                    if audio_files:
                        audio_path = self.temp_manager.ensure_confined_path(
                            max(audio_files, key=lambda p: os.path.getsize(p))
                        )
                        merged_path = self.temp_manager.ensure_confined_path(
                            os.path.join(job_dir, "merged_with_audio.mp4")
                        )
                        _merge_video_and_audio_ffmpeg(confined_path, audio_path, merged_path)
                        confined_path = merged_path
                        probe = probe_media_streams(confined_path)
                        logger.info(
                            "FFprobe %s merged output [job=%s]: has_video=%s has_audio=%s v=%s a=%s profiles=%s",
                            job.platform,
                            job.job_id[:8],
                            probe["has_video"],
                            probe["has_audio"],
                            probe["video_codecs"],
                            probe["audio_codecs"],
                            probe.get("audio_profiles"),
                        )

                # Fallback 2 (Instagram): Try webpage extractors (with TLS impersonation first) for DASH audio
                # or muxed progressive MP4 audio, and mux recovered audio onto the HD video track.
                if not probe["has_audio"] and job.platform == "instagram":
                    # 2a. Check webpage extractors for a DASH audio track or audio-bearing progressive MP4
                    if has_ffmpeg():
                        alt_extractors: list[tuple[str, type[yt_dlp.YoutubeDL]]] = [
                            ("webpage_impersonate", _WebpageImpersonateYoutubeDL),
                            ("reel_webpage_impersonate", _ReelWebpageImpersonateYoutubeDL),
                            ("no_impersonate", _NoImpersonateYoutubeDL),
                        ]
                        for mode_name, alt_cls in alt_extractors:
                            if probe["has_audio"]:
                                break
                            try:
                                alt_opts = self._base_ydl_opts(ydl_logger, platform="instagram")
                                alt_opts["skip_download"] = True
                                alt_opts["socket_timeout"] = min(Config.SOCKET_TIMEOUT_SECONDS, 10)
                                with alt_cls(alt_opts) as alt_ydl:
                                    alt_meta = alt_ydl.extract_info(job.url, download=False)
                                if isinstance(alt_meta, dict) and alt_meta.get("_type") == "playlist":
                                    alt_meta = _select_best_playlist_entry(
                                        alt_meta.get("entries") or [], platform="instagram"
                                    )
                                alt_formats = alt_meta.get("formats") if isinstance(alt_meta, dict) else []
                                _, _, alt_audio = _select_best_audio_formats(alt_formats or [])
                                alt_audio_id = alt_audio.get("format_id") if alt_audio else None

                                # Prefer DASH audio track; otherwise try progressive MP4 from webpage metadata
                                audio_source_ids: list[str] = []
                                if alt_audio_id:
                                    audio_source_ids.append(str(alt_audio_id))
                                for afmt in alt_formats or []:
                                    if (
                                        isinstance(afmt, dict)
                                        and afmt.get("format_id")
                                        and not str(afmt.get("format_id")).lower().startswith("dash")
                                        and str(afmt.get("ext") or "").lower() in ("mp4", "mov")
                                        and not _is_audio_only_format(afmt)
                                        and str(afmt.get("acodec") or "").lower() != "none"
                                    ):
                                        fid_s = str(afmt.get("format_id"))
                                        if fid_s not in audio_source_ids:
                                            audio_source_ids.append(fid_s)
                                        break

                                for src_fid in audio_source_ids:
                                    logger.info(
                                        "Webpage fallback (%s) found Instagram audio source %s [job=%s]; downloading & merging",
                                        mode_name,
                                        src_fid,
                                        job.job_id[:8],
                                    )
                                    with self._lock:
                                        job.status = "merging"
                                        job.progress = 99.0
                                        job.updated_at = time.time()

                                    alt_audio_dir = self.temp_manager.ensure_confined_path(
                                        os.path.join(job_dir, f"alt_audio_{mode_name}")
                                    )
                                    os.makedirs(alt_audio_dir, mode=0o700, exist_ok=True)
                                    alt_dl_opts = self._base_ydl_opts(ydl_logger, platform="instagram")
                                    alt_dl_opts.update(
                                        {
                                            "format": src_fid,
                                            "outtmpl": os.path.join(alt_audio_dir, "audio.%(ext)s"),
                                            "restrictfilenames": True,
                                        }
                                    )
                                    with alt_cls(alt_dl_opts) as alt_dl_ydl:
                                        alt_dl_ydl.extract_info(job.url, download=True)
                                    alt_audio_files = [
                                        os.path.join(alt_audio_dir, name)
                                        for name in os.listdir(alt_audio_dir)
                                        if os.path.isfile(os.path.join(alt_audio_dir, name))
                                        and not name.endswith(".part")
                                        and not name.endswith(".ytdl")
                                    ]
                                    if alt_audio_files:
                                        alt_audio_path = self.temp_manager.ensure_confined_path(
                                            max(alt_audio_files, key=lambda p: os.path.getsize(p))
                                        )
                                        src_probe = probe_media_streams(alt_audio_path)
                                        if src_probe["available"] and src_probe["has_audio"]:
                                            merged_alt_path = self.temp_manager.ensure_confined_path(
                                                os.path.join(job_dir, "merged_alt_audio.mp4")
                                            )
                                            _merge_video_and_audio_ffmpeg(
                                                confined_path, alt_audio_path, merged_alt_path
                                            )
                                            merged_probe = probe_media_streams(merged_alt_path)
                                            if merged_probe["available"] and merged_probe["has_video"] and merged_probe["has_audio"]:
                                                confined_path = merged_alt_path
                                                probe = merged_probe
                                                self._set_ig_extractor_mode(job.url, mode_name)
                                                break
                            except Exception as alt_exc:
                                logger.warning(
                                    "Instagram webpage (%s) audio recovery failed [job=%s]: %s",
                                    mode_name,
                                    job.job_id[:8],
                                    alt_exc,
                                )

                    # 2b. Check primary progressive MP4 candidates (including ones with misreported acodec="none")
                    if not probe["has_audio"] and isinstance(raw_formats, list):
                        progressive_candidates = [
                            str(fmt.get("format_id"))
                            for fmt in raw_formats
                            if isinstance(fmt, dict)
                            and fmt.get("format_id")
                            and not str(fmt.get("format_id")).lower().startswith("dash")
                            and str(fmt.get("ext") or "").lower() in ("mp4", "mov")
                            and not _is_audio_only_format(fmt)
                            and str(fmt.get("format_id")) != job.format_id
                        ]
                        for prog_fid in progressive_candidates[:3]:
                            logger.info(
                                "Trying combined Instagram progressive fallback format=%s [job=%s]",
                                prog_fid,
                                job.job_id[:8],
                            )
                            fallback_dir = self.temp_manager.ensure_confined_path(
                                os.path.join(job_dir, f"prog_fallback_{re.sub(r'[^a-zA-Z0-9_-]', '_', prog_fid)}")
                            )
                            os.makedirs(fallback_dir, mode=0o700, exist_ok=True)
                            prog_opts = self._base_ydl_opts(ydl_logger, platform=job.platform)
                            prog_opts.update(
                                {
                                    "format": prog_fid,
                                    "outtmpl": os.path.join(fallback_dir, "media.%(ext)s"),
                                    "restrictfilenames": True,
                                }
                            )
                            try:
                                with used_ydl_cls(prog_opts) as prog_ydl:
                                    prog_ydl.extract_info(job.url, download=True)
                                prog_files = [
                                    os.path.join(fallback_dir, name)
                                    for name in os.listdir(fallback_dir)
                                    if os.path.isfile(os.path.join(fallback_dir, name))
                                    and not name.endswith(".part")
                                    and not name.endswith(".ytdl")
                                ]
                                if prog_files:
                                    prog_path = self.temp_manager.ensure_confined_path(
                                        max(prog_files, key=lambda p: os.path.getsize(p))
                                    )
                                    prog_probe = probe_media_streams(prog_path)
                                    if prog_probe["available"] and prog_probe["has_audio"]:
                                        # Mux progressive AAC audio onto the HD video when possible; otherwise use progressive MP4 directly
                                        if has_ffmpeg() and probe["has_video"]:
                                            try:
                                                muxed_path = self.temp_manager.ensure_confined_path(
                                                    os.path.join(job_dir, "merged_prog_audio.mp4")
                                                )
                                                _merge_video_and_audio_ffmpeg(confined_path, prog_path, muxed_path)
                                                muxed_probe = probe_media_streams(muxed_path)
                                                if muxed_probe["available"] and muxed_probe["has_video"] and muxed_probe["has_audio"]:
                                                    confined_path = muxed_path
                                                    probe = muxed_probe
                                                    logger.info(
                                                        "Muxed progressive audio onto HD Instagram video [job=%s] v=%s a=%s",
                                                        job.job_id[:8],
                                                        probe["video_codecs"],
                                                        probe["audio_codecs"],
                                                    )
                                                    break
                                            except Exception as mux_exc:
                                                logger.warning("HD+progressive audio mux failed, using progressive MP4 directly: %s", mux_exc)
                                        if prog_probe["has_video"]:
                                            confined_path = prog_path
                                            probe = prog_probe
                                            logger.info(
                                                "Instagram combined fallback succeeded [job=%s] format=%s v=%s a=%s",
                                                job.job_id[:8],
                                                prog_fid,
                                                probe["video_codecs"],
                                                probe["audio_codecs"],
                                            )
                                            break
                            except Exception as prog_exc:
                                logger.warning(
                                    "Instagram progressive fallback format=%s failed [job=%s]: %s",
                                    prog_fid,
                                    job.job_id[:8],
                                    prog_exc,
                                )

                # Only fail if the user explicitly requested a merged video+audio ("+") stream that lost audio.
                # Genuinely silent Reels (confirmed after DASH, webpage fallbacks, and progressive checks) deliver cleanly as video-only MP4.
                if not probe["has_audio"] and "+" in effective_format:
                    raise DownloadServiceError(
                        "NO_AUDIO_STREAM",
                        "The downloaded video did not contain an accessible audio stream.",
                        http_status=422,
                    )

            if probe["available"] and probe["has_video"] and probe["has_audio"]:
                compatible_path = _ensure_mp4_compatible_audio(confined_path, probe, job_dir)
                confined_path = self.temp_manager.ensure_confined_path(compatible_path)
                final_probe = probe_media_streams(confined_path)
                if final_probe["available"] and not final_probe["has_audio"]:
                    raise DownloadServiceError(
                        "NO_AUDIO_STREAM",
                        "Audio stream could not be preserved in the final MP4 file.",
                        http_status=422,
                    )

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
            logger.error("Download job %s timed out after %ss", job.job_id[:8], Config.DOWNLOAD_TIMEOUT_SECONDS)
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
            raw = str(exc).lower()
            if "file is larger than max-filesize" in raw or "max-filesize" in raw:
                err = DownloadServiceError(
                    "SIZE_LIMIT_EXCEEDED",
                    f"This video exceeds the {Config.MAX_DOWNLOAD_SIZE_MB} MB server limit. Please choose a lower quality option.",
                    http_status=413,
                )
            else:
                err = _classify_ytdlp_error(exc, ydl_logger.errors, ydl_logger.warnings)
            log_fn = logger.error if err.http_status >= 500 else logger.warning
            log_fn(
                "Download job %s failed (%s -> %s/%s) platform=%s: %s | warnings=%s",
                job.job_id[:8],
                type(exc).__name__,
                err.http_status,
                err.code,
                job.platform,
                str(exc),
                ydl_logger.warnings[:5],
            )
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
        """Schedule cleanup after a 180s grace window so retry clicks on mobile/desktop still succeed."""
        target_ts = time.time() - max(0, Config.TEMP_FILE_TTL_SECONDS - 180)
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
