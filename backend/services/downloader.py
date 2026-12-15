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


def _install_curl_cffi_ipv4_resolver() -> None:
    """Ensure yt-dlp's curl_cffi request handler enforces CURLOPT_IPRESOLVE=CURL_IPRESOLVE_V4 when source_address='0.0.0.0'.

    On dual-stack IPv6+IPv4 cloud servers (e.g. Render), Instagram strips DASH/progressive audio tracks
    on many Reels when logged-out requests connect over IPv6 (yt-dlp#16327). Setting both source_address='0.0.0.0'
    and CURL_IPRESOLVE_V4 forces IPv4-only DNS resolution (A records) across urllib, requests, and curl_cffi.
    """
    try:
        from curl_cffi.const import CurlIpResolve, CurlOpt
        from yt_dlp.networking import _curlcffi as yt_curlcffi
        import curl_cffi
    except Exception:
        return

    rh_cls = getattr(yt_curlcffi, "CurlCFFIRH", None)
    if rh_cls is None or getattr(rh_cls, "_daxora_ipv4_patched", False):
        return

    orig_create = rh_cls._create_instance

    def _patched_create_instance(self: Any, cookiejar: Any = None) -> Any:
        if getattr(self, "source_address", None) == "0.0.0.0":
            try:
                return curl_cffi.requests.Session(
                    cookies=cookiejar,
                    curl_options={CurlOpt.IPRESOLVE: CurlIpResolve.V4},
                )
            except TypeError:
                session = orig_create(self, cookiejar=cookiejar)
                try:
                    session.curl.setopt(CurlOpt.IPRESOLVE, CurlIpResolve.V4)
                except Exception:
                    pass
                return session
        return orig_create(self, cookiejar=cookiejar)

    rh_cls._create_instance = _patched_create_instance
    rh_cls._daxora_ipv4_patched = True


_install_curl_cffi_ipv4_resolver()


def _is_ipv4_bind_error(exc: Exception) -> bool:
    """Detect local IPv4 bind/interface failures (e.g., on rare IPv6-only hosts) so we can retry without source_address."""
    raw = str(exc).lower()
    return any(
        token in raw
        for token in (
            "interface_failed",
            "couldn't bind",
            "could not bind",
            "cannot assign requested address",
            "failed binding local connection end",
            "bind failed",
        )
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


def require_ffmpeg(reason: str = "merge audio and video into an MP4 file") -> str:
    """Verify FFmpeg is installed at runtime and return its path, or raise a clear error."""
    bin_path = ffmpeg_path()
    if not bin_path:
        logger.error("Runtime tool check failed: FFmpeg is missing (needed to %s)", reason)
        raise DownloadServiceError(
            "FFMPEG_MISSING",
            f"FFmpeg is required on the server to {reason}, but it is not installed.",
            http_status=500,
        )
    return bin_path


def require_ffprobe() -> str:
    """Verify FFprobe is installed at runtime and return its path, or raise a clear error."""
    bin_path = ffprobe_path()
    if not bin_path:
        logger.error("Runtime tool check failed: FFprobe is missing")
        raise DownloadServiceError(
            "FFPROBE_MISSING",
            "FFprobe is required on the server to verify video and audio streams, but it is not installed.",
            http_status=500,
        )
    return bin_path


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


def probe_remote_media_streams(media_url: str, platform: str | None = None) -> dict[str, Any]:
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

    cmd = [
        probe_bin,
        "-v",
        "error",
        "-user_agent",
        BROWSER_USER_AGENT,
    ]
    if platform == "instagram":
        cmd.extend(
            [
                "-headers",
                "Referer: https://www.instagram.com/\r\nAccept-Language: en-IN,en-US;q=0.9,en;q=0.8\r\n",
            ]
        )
    proxy_raw = Config.proxy_for_platform(platform)
    if proxy_raw:
        proxy_parsed = urlparse(proxy_raw)
        if proxy_parsed.scheme.lower() in ("http", "https") and proxy_parsed.hostname:
            cmd.extend(["-http_proxy", proxy_raw])

    cmd.extend(
        [
            "-rw_timeout",
            "10000000",
            "-show_entries",
            "stream=index,codec_type,codec_name,profile,channels,sample_rate",
            "-of",
            "json",
            candidate,
        ]
    )

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=14,
            shell=False,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("Remote ffprobe skipped: %s", exc)
        return empty

    if proc.returncode != 0:
        logger.info("Remote ffprobe returned non-zero (%s): %s", proc.returncode, proc.stderr.strip()[:160])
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
    bin_path = require_ffmpeg("merge audio and video tracks into an MP4 file")
    require_ffprobe()

    audio_probe = probe_media_streams(audio_path)
    if not audio_probe.get("available") or not audio_probe.get("has_audio"):
        logger.error(
            "FFmpeg merge aborted: audio input has no verified audio stream (codecs=%s)",
            audio_probe.get("audio_codecs"),
        )
        raise DownloadServiceError(
            "NO_AUDIO_STREAM",
            "The selected audio track did not contain a valid audio stream to merge.",
            http_status=422,
        )

    preserve_audio_copy = bool(audio_probe.get("is_universal_mp4_audio"))
    logger.info(
        "FFmpeg merging video+audio -> MP4 (source audio codecs=%s profiles=%s mode=%s)",
        audio_probe.get("audio_codecs"),
        audio_probe.get("audio_profiles"),
        "stream-copy" if preserve_audio_copy else "transcode-aac-lc",
    )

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

    logger.info(
        "FFmpeg merge completed cleanly (output_bytes=%d)",
        os.path.getsize(output_path),
    )


def _extract_audio_ffmpeg(input_path: str, output_path: str) -> None:
    """Extract only the audio stream from a verified audio-bearing container into an M4A (AAC-LC) file."""
    bin_path = require_ffmpeg("extract audio from the downloaded media")
    require_ffprobe()

    src_probe = probe_media_streams(input_path)
    if not src_probe.get("available") or not src_probe.get("has_audio"):
        raise DownloadServiceError(
            "NO_AUDIO_STREAM",
            "This video does not contain an audio stream to extract.",
            http_status=422,
        )

    is_aac_lc = (
        src_probe.get("audio_codecs") == ["aac"]
        and bool(src_probe.get("audio_profiles"))
        and src_probe["audio_profiles"][0] in UNIVERSAL_AAC_LC_PROFILES
    )
    logger.info(
        "FFmpeg extracting audio-only M4A (source codecs=%s profiles=%s mode=%s)",
        src_probe.get("audio_codecs"),
        src_probe.get("audio_profiles"),
        "stream-copy" if is_aac_lc else "transcode-aac-lc",
    )

    cmd = [
        bin_path,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        input_path,
        "-vn",
        "-map",
        "0:a:0",
    ]
    if is_aac_lc:
        cmd.extend(["-c:a", "copy"])
    else:
        cmd.extend(["-c:a", "aac", "-profile:a", "aac_low", "-ar", "48000", "-ac", "2", "-b:a", "192k"])
    cmd.extend(["-movflags", "+faststart", output_path])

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
            "Extracting audio timed out. Please try again.",
            http_status=504,
        )
    except OSError as exc:
        logger.error("Failed to run ffmpeg audio extraction: %s", exc)
        raise DownloadServiceError(
            "AUDIO_MERGE_FAILED",
            "Could not extract audio into an M4A file.",
            http_status=500,
        )

    if proc.returncode != 0 or not os.path.isfile(output_path) or os.path.getsize(output_path) <= 0:
        logger.error("FFmpeg audio extraction failed (code=%s): %s", proc.returncode, proc.stderr.strip()[:300])
        raise DownloadServiceError(
            "AUDIO_MERGE_FAILED",
            "Could not extract a playable audio track from this video.",
            http_status=500,
        )


def _ensure_mp4_compatible_audio(file_path: str, probe: dict[str, Any], job_dir: str) -> str:
    """Ensure MP4 video audio is standard AAC-LC (or MP3) with +faststart so Android/iOS/desktop players never play muted."""
    _, ext_dot = os.path.splitext(file_path)
    if ext_dot.lower() not in (".mp4", ".m4v", ".mov"):
        return file_path

    if not probe.get("has_audio") or probe.get("is_universal_mp4_audio"):
        return file_path

    bin_path = require_ffmpeg("normalize MP4 audio to universal AAC-LC")

    remuxed_path = os.path.join(job_dir, "media_aac_lc.mp4")
    logger.info(
        "Transcoding non-universal MP4 audio codecs=%s profiles=%s -> aac(LC) 48kHz stereo +faststart",
        probe.get("audio_codecs"),
        probe.get("audio_profiles"),
    )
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
    except subprocess.TimeoutExpired:
        raise DownloadServiceError(
            "TIMEOUT",
            "Finalizing MP4 audio timed out. Please try again.",
            http_status=504,
        )
    except OSError as exc:
        logger.error("AAC-LC remux failed due to ffmpeg error: %s", exc)
        raise DownloadServiceError(
            "AUDIO_MERGE_FAILED",
            "Could not finalize universal MP4 audio playback for this video.",
            http_status=500,
        )

    if proc.returncode == 0 and os.path.isfile(remuxed_path) and os.path.getsize(remuxed_path) > 0:
        remuxed_probe = probe_media_streams(remuxed_path)
        if remuxed_probe.get("has_video") and remuxed_probe.get("has_audio"):
            logger.info(
                "Normalized MP4 audio codec=%s profile=%s -> %s(%s) 48kHz stereo for universal playback",
                probe.get("audio_codecs"),
                probe.get("audio_profiles"),
                remuxed_probe.get("audio_codecs"),
                remuxed_probe.get("audio_profiles"),
            )
            return remuxed_path

    logger.error("AAC-LC remux failed (code=%s): %s", proc.returncode, proc.stderr.strip()[:300])
    raise DownloadServiceError(
        "AUDIO_MERGE_FAILED",
        "Audio could not be converted into a universally playable MP4 track.",
        http_status=500,
    )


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


def _bitrate_score(tbr: Any) -> float:
    """Monotonic bitrate bonus so higher-bitrate HD variants (e.g. 3140 kbps) beat lower ones (e.g. 240 kbps)."""
    if not isinstance(tbr, (int, float)) or tbr <= 0:
        return 0.0
    return min(float(tbr) / 25.0, 200.0)


def _is_progressive_ig_mp4(fmt: dict[str, Any], platform: str | None) -> bool:
    """Detect Instagram non-DASH progressive video_versions MP4s (which often omit vcodec/acodec in yt-dlp metadata)."""
    if platform != "instagram":
        return False
    fmt_id_lower = str(fmt.get("format_id") or "").lower()
    ext = str(fmt.get("ext") or "").lower()
    if fmt_id_lower.startswith("dash") or ext not in ("mp4", "mov"):
        return False
    if _is_audio_only_format(fmt):
        return False
    return bool(
        isinstance(fmt.get("height"), (int, float))
        or isinstance(fmt.get("width"), (int, float))
        or fmt.get("url")
    )


def _is_progressive_fb_mp4(fmt: dict[str, Any], platform: str | None) -> bool:
    """Detect Facebook progressive hd/sd MP4s (which omit vcodec/acodec in yt-dlp metadata while carrying muxed H.264+AAC)."""
    if platform != "facebook":
        return False
    fmt_id_lower = str(fmt.get("format_id") or "").lower()
    ext = str(fmt.get("ext") or "").lower()
    return fmt_id_lower in ("hd", "sd") and ext in ("mp4", "mov") and bool(fmt.get("url"))


def _format_summary_str(fmt: dict[str, Any], stream_type: str = "") -> str:
    """Compact human-readable summary of a yt-dlp format entry for server logs."""
    fid = fmt.get("format_id")
    ext = fmt.get("ext")
    vcodec = fmt.get("vcodec")
    acodec = fmt.get("acodec")
    height = fmt.get("height")
    tbr = fmt.get("tbr")
    abr = fmt.get("abr")
    tbr_s = f"{round(float(tbr))}k" if isinstance(tbr, (int, float)) and tbr > 0 else "-"
    abr_s = f"{round(float(abr))}k" if isinstance(abr, (int, float)) and abr > 0 else "-"
    tag = f"[{stream_type}]" if stream_type else ""
    return f"{fid}{tag}:{ext}(v={vcodec},a={acodec},h={height},tbr={tbr_s},abr={abr_s})"


def _classify_raw_formats(
    raw_formats: list[Any],
    platform: str | None = None,
    verify_progressive_audio: bool = True,
) -> dict[str, Any]:
    """Partition raw yt-dlp formats accurately into video_only, audio_only, and verified combined streams.

    Critical rule: Never assume an Instagram progressive MP4 has audio when acodec is missing/none
    unless remote ffprobe confirms an actual audio stream inside the MP4 header.
    """
    best_audio_by_ext, best_audio_overall, merge_audio = _select_best_audio_formats(raw_formats)

    audio_only: list[dict[str, Any]] = []
    video_only: list[dict[str, Any]] = []
    combined: list[dict[str, Any]] = []
    verified_audio_prog_ids: set[str] = set()
    verified_silent_prog_ids: set[str] = set()

    # Probe Instagram progressive candidates via ffprobe header inspection when needed
    # (up to 3 candidates when no separate DASH audio exists, stopping early once verified audio is found).
    if platform == "instagram" and verify_progressive_audio and has_ffprobe():
        max_probes = 3 if merge_audio is None else 1
        probed_count = 0
        for candidate in raw_formats:
            if probed_count >= max_probes:
                break
            if not isinstance(candidate, dict) or candidate.get("has_drm") or not candidate.get("format_id"):
                continue
            if not _is_progressive_ig_mp4(candidate, platform):
                continue
            cand_id = str(candidate.get("format_id"))
            cand_acodec = str(candidate.get("acodec") or "").lower()
            cand_url = candidate.get("url")
            if not cand_url:
                continue
            # Explicit real audio codec already declared -> no need to remote-probe
            if cand_acodec and cand_acodec not in ("none", "unknown"):
                verified_audio_prog_ids.add(cand_id)
                continue
            probed_count += 1
            remote_probe = probe_remote_media_streams(str(cand_url), platform=platform)
            if remote_probe.get("available") and remote_probe.get("has_audio"):
                verified_audio_prog_ids.add(cand_id)
                logger.info(
                    "Remote ffprobe verified audio in Instagram progressive format=%s (audio_codecs=%s profiles=%s)",
                    cand_id,
                    remote_probe.get("audio_codecs"),
                    remote_probe.get("audio_profiles"),
                )
                if merge_audio is None:
                    break
            elif remote_probe.get("available") and remote_probe.get("has_video") and not remote_probe.get("has_audio"):
                verified_silent_prog_ids.add(cand_id)
                logger.info(
                    "Remote ffprobe confirmed Instagram progressive format=%s has NO audio stream (video-only)",
                    cand_id,
                )

    for fmt in raw_formats:
        if not isinstance(fmt, dict) or fmt.get("has_drm") or not fmt.get("format_id"):
            continue
        ext = (fmt.get("ext") or "mp4").lower()
        if ext in NON_MEDIA_EXTS:
            continue

        if _is_audio_only_format(fmt):
            audio_only.append(fmt)
            continue

        vcodec = str(fmt.get("vcodec") or "").lower()
        acodec = str(fmt.get("acodec") or "").lower()
        video_ext = str(fmt.get("video_ext") or "").lower()
        audio_ext = str(fmt.get("audio_ext") or "").lower()
        fmt_id_str = str(fmt.get("format_id"))

        if vcodec == "none" or (video_ext == "none" and not vcodec):
            continue

        is_ig_prog = _is_progressive_ig_mp4(fmt, platform)
        is_fb_prog = _is_progressive_fb_mp4(fmt, platform)
        has_video = bool(vcodec and vcodec != "none") or is_ig_prog or is_fb_prog
        if not has_video:
            continue

        if is_ig_prog:
            # Only treat an Instagram progressive MP4 as combined (audio+video) when audio is explicitly
            # declared OR verified via remote ffprobe (never blindly trust omitted acodec=None).
            has_audio = (
                (bool(acodec) and acodec not in ("none", "unknown"))
                or (fmt_id_str in verified_audio_prog_ids)
            )
            if fmt_id_str in verified_silent_prog_ids:
                has_audio = False
        elif is_fb_prog:
            has_audio = acodec != "none"
        elif acodec == "none" or (audio_ext == "none" and not acodec):
            has_audio = False
        elif acodec and acodec not in ("none", "unknown"):
            has_audio = True
        else:
            has_audio = False

        if has_audio:
            combined.append(fmt)
        else:
            video_only.append(fmt)

    return {
        "audio_only": audio_only,
        "video_only": video_only,
        "combined": combined,
        "best_audio_by_ext": best_audio_by_ext,
        "best_audio_overall": best_audio_overall,
        "merge_audio": merge_audio,
        "verified_audio_prog_ids": verified_audio_prog_ids,
        "verified_silent_prog_ids": verified_silent_prog_ids,
    }


def _has_any_audio_format(info: dict[str, Any], platform: str | None = None) -> bool:
    """Check whether extracted metadata contains at least one verified accessible audio or muxed audio+video stream."""
    raw_formats = info.get("formats") or []
    classified = _classify_raw_formats(raw_formats, platform=platform, verify_progressive_audio=True)
    return bool(classified["merge_audio"] is not None or classified["combined"])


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


def _video_stream_score(
    fmt: dict[str, Any],
    platform: str | None,
    effective_ext: str,
    is_combined: bool,
) -> float:
    """Rank video stream candidates: prefer MP4 + H.264 + higher bitrate; on Instagram never let progressive override DASH+audio."""
    vcodec = str(fmt.get("vcodec") or "").lower()
    fmt_id_lower = str(fmt.get("format_id") or "").lower()
    is_ig_prog = _is_progressive_ig_mp4(fmt, platform)
    is_fb_prog = _is_progressive_fb_mp4(fmt, platform)

    is_mp4 = 1 if effective_ext == "mp4" else 0
    is_h264 = 1 if ("avc" in vcodec or "h264" in vcodec or is_ig_prog or is_fb_prog) else 0
    # On Instagram, prefer DASH video+audio merge over progressive video_versions at the same resolution
    if platform == "instagram":
        mode_bonus = 200.0 if not is_combined else 0.0
    else:
        mode_bonus = 250.0 if is_combined else 0.0
    fb_hd_bonus = 300.0 if (is_fb_prog and fmt_id_lower == "hd") else 0.0
    return (is_mp4 * 1000.0) + (is_h264 * 400.0) + mode_bonus + fb_hd_bonus + _bitrate_score(fmt.get("tbr"))


def _normalize_formats(
    info: dict[str, Any],
    max_bytes: int,
    platform: str | None = None,
    classified: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Build a clean, deduplicated list of real video and audio download options.

    Never labels a video format has_audio=True unless backed by a real audio stream (either
    merged video+audio via FFmpeg or a verified combined audio+video stream).
    """
    raw_formats = info.get("formats") or []
    duration = info.get("duration")
    ffmpeg_ok = has_ffmpeg()

    if classified is None:
        classified = _classify_raw_formats(raw_formats, platform=platform, verify_progressive_audio=True)
    best_audio_by_ext: dict[str, dict[str, Any]] = classified["best_audio_by_ext"]
    best_audio_overall: dict[str, Any] | None = classified["best_audio_overall"]
    merge_audio: dict[str, Any] | None = classified["merge_audio"]
    video_only_list: list[dict[str, Any]] = classified["video_only"]
    combined_list: list[dict[str, Any]] = classified["combined"]

    merge_audio_id = str(merge_audio.get("format_id")) if merge_audio and merge_audio.get("format_id") else None
    merge_audio_size = _estimate_size(merge_audio, duration) if merge_audio else 0

    video_by_height: dict[int, dict[str, Any]] = {}
    fallback_video_options: list[dict[str, Any]] = []
    silent_video_by_height: dict[int, dict[str, Any]] = {}
    silent_fallback_options: list[dict[str, Any]] = []

    best_combined_for_audio: dict[str, Any] | None = None
    best_combined_score = -1.0

    # 1. Process verified combined (audio+video) streams
    for fmt in combined_list:
        fmt_id_str = str(fmt.get("format_id"))
        fmt_id_lower = fmt_id_str.lower()
        ext = (fmt.get("ext") or "mp4").lower()
        height = fmt.get("height")
        fps = fmt.get("fps")
        v_size = _estimate_size(fmt, duration)
        is_ig_prog = _is_progressive_ig_mp4(fmt, platform)
        is_fb_prog = _is_progressive_fb_mp4(fmt, platform)

        effective_ext = "mp4" if ext == "mp4" else ext
        score = _video_stream_score(fmt, platform, effective_ext, is_combined=True)
        if score > best_combined_score:
            best_combined_score = score
            best_combined_for_audio = fmt

        if is_fb_prog:
            fallback_note = "HD MP4" if fmt_id_lower == "hd" else "SD MP4"
        else:
            fallback_note = fmt.get("format_note") or ("Original MP4" if is_ig_prog else None)

        option = {
            "format_id": fmt_id_str,
            "kind": "video",
            "quality": _quality_label(height, fallback_note),
            "height": int(height) if isinstance(height, (int, float)) else 0,
            "ext": effective_ext,
            "filesize": v_size,
            "fps": int(round(fps)) if isinstance(fps, (int, float)) and fps > 0 else None,
            "has_audio": True,
            "needs_merge": False,
            "exceeds_limit": bool(v_size and v_size > max_bytes),
            "_score": score,
        }

        if isinstance(height, (int, float)) and height > 0:
            h_key = int(height)
            existing = video_by_height.get(h_key)
            if existing is None or option["_score"] > existing["_score"]:
                video_by_height[h_key] = option
        else:
            fallback_video_options.append(option)

    # 2. Process video-only streams (pair with separate audio OR combined audio via FFmpeg; otherwise keep honestly muted)
    has_audio_source_for_merge = bool(merge_audio_id or best_combined_for_audio)
    can_merge_separate = bool(ffmpeg_ok and merge_audio_id)

    for fmt in video_only_list:
        fmt_id_str = str(fmt.get("format_id"))
        ext = (fmt.get("ext") or "mp4").lower()
        height = fmt.get("height")
        fps = fmt.get("fps")
        v_size = _estimate_size(fmt, duration)
        is_ig_prog = _is_progressive_ig_mp4(fmt, platform)

        if can_merge_separate:
            effective_format_id = f"{fmt_id_str}+{merge_audio_id}"
            effective_ext = "mp4"
            effective_size = (v_size + (merge_audio_size or 0)) if v_size is not None else None
            score = _video_stream_score(fmt, platform, effective_ext, is_combined=False)
            fallback_note = fmt.get("format_note") or ("Original MP4" if is_ig_prog else None)
            option = {
                "format_id": effective_format_id,
                "kind": "video",
                "quality": _quality_label(height, fallback_note),
                "height": int(height) if isinstance(height, (int, float)) else 0,
                "ext": effective_ext,
                "filesize": effective_size,
                "fps": int(round(fps)) if isinstance(fps, (int, float)) and fps > 0 else None,
                "has_audio": True,
                "needs_merge": True,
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
        elif ffmpeg_ok and best_combined_for_audio is not None:
            # No separate DASH audio, but a verified audio-bearing combined stream exists:
            # expose HD video option paired with that audio source (merged via FFmpeg at download time)
            audio_src_id = str(best_combined_for_audio.get("format_id"))
            effective_format_id = f"{fmt_id_str}+{audio_src_id}"
            effective_ext = "mp4"
            score = _video_stream_score(fmt, platform, effective_ext, is_combined=False)
            fallback_note = fmt.get("format_note") or ("Original MP4" if is_ig_prog else None)
            option = {
                "format_id": effective_format_id,
                "kind": "video",
                "quality": _quality_label(height, fallback_note),
                "height": int(height) if isinstance(height, (int, float)) else 0,
                "ext": effective_ext,
                "filesize": v_size,
                "fps": int(round(fps)) if isinstance(fps, (int, float)) and fps > 0 else None,
                "has_audio": True,
                "needs_merge": True,
                "exceeds_limit": bool(v_size and v_size > max_bytes),
                "_score": score,
            }
            if isinstance(height, (int, float)) and height > 0:
                h_key = int(height)
                existing = video_by_height.get(h_key)
                if existing is None or option["_score"] > existing["_score"]:
                    video_by_height[h_key] = option
            else:
                fallback_video_options.append(option)
        else:
            # Genuinely video-only (no audio stream available, or FFmpeg missing)
            effective_ext_s = "mp4" if ext == "mp4" else ext
            silent_score = _video_stream_score(fmt, platform, effective_ext_s, is_combined=False)
            fallback_note_s = fmt.get("format_note") or ("Original MP4" if is_ig_prog else None)
            silent_opt = {
                "format_id": fmt_id_str,
                "kind": "video",
                "quality": _quality_label(height, fallback_note_s),
                "height": int(height) if isinstance(height, (int, float)) else 0,
                "ext": effective_ext_s,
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
        # Only append a verified combined progressive MP4 as an additional option when it truly has audio
        has_progressive = any(not v.get("needs_merge") for v in video_options)
        if not has_progressive:
            best_progressive = sorted(
                [opt for opt in fallback_video_options if not opt.get("needs_merge") and opt.get("has_audio")],
                key=lambda x: x["_score"],
                reverse=True,
            )
            if best_progressive:
                video_options.append(best_progressive[0])

    # If no audio-bearing video options were produced:
    # - Fail clearly if an audio stream DOES exist but FFmpeg is missing to merge it.
    # - Otherwise expose real video-only MP4 options honestly (has_audio=False).
    if not video_options and (silent_video_by_height or silent_fallback_options):
        if has_audio_source_for_merge and not ffmpeg_ok:
            raise DownloadServiceError(
                "FFMPEG_MISSING",
                "FFmpeg is required on the server to merge audio and video into an MP4 file, but it is not installed.",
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
        video_options = silent_sorted

    # Single-stream fallback when yt-dlp returned only a direct stream without a formats table
    if not video_options and info.get("url") and not info.get("has_drm"):
        info_acodec = str(info.get("acodec") or "").lower()
        fallback_fid = str(info.get("format_id") or "best")
        needs_merge = False
        has_audio_flag = bool(info_acodec and info_acodec not in ("none", "unknown"))
        if not has_audio_flag and platform == "instagram" and has_ffprobe():
            rp = probe_remote_media_streams(str(info.get("url")), platform=platform)
            has_audio_flag = bool(rp.get("available") and rp.get("has_audio"))
        if not has_audio_flag and ffmpeg_ok and merge_audio_id:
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

    # Audio-only options — ONLY expose when a real audio stream exists!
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

    # If no separate audio-only track exists, but a verified audio-bearing combined stream exists and FFmpeg is available,
    # expose a clean Audio Only extraction option (never exposed for genuinely muted videos!).
    if not audio_options and best_combined_for_audio is not None and ffmpeg_ok:
        src_fid = str(best_combined_for_audio.get("format_id"))
        audio_options.append(
            {
                "format_id": f"audio-extract-{src_fid}",
                "kind": "audio",
                "quality": "Audio · M4A (Extracted)",
                "height": 0,
                "ext": "m4a",
                "filesize": None,
                "fps": None,
                "has_audio": True,
                "needs_merge": True,
                "exceeds_limit": False,
                "_score": 128.0,
            }
        )

    audio_options.sort(key=lambda item: item["_score"], reverse=True)

    combined = video_options[:7] + audio_options[:3]
    for item in combined:
        item.pop("_score", None)
    return combined


@dataclass
class _DownloadPlan:
    strategy: str
    yt_dlp_format: str
    is_audio_only: bool
    expect_video: bool
    expect_audio: bool
    source_has_no_audio: bool = False
    selected_video_id: str | None = None
    selected_audio_id: str | None = None
    separate_audio_fallback_id: str | None = None
    target_height: int = 0
    extract_audio_with_ffmpeg: bool = False
    merge_video_and_combined_audio: bool = False
    merge_to_mp4: bool = False


@dataclass
class DownloadJob:
    job_id: str
    url: str
    platform: str
    format_id: str
    requested_kind: str | None = None
    requested_height: int | None = None
    status: str = "queued"  # queued | downloading | merging | ready | error | cancelled
    progress: float = 0.0
    downloaded_bytes: int = 0
    total_bytes: int | None = None
    speed_bps: float | None = None
    eta_seconds: int | None = None
    filename: str | None = None
    file_size: int | None = None
    has_video: bool | None = None
    has_audio: bool | None = None
    video_codec: str | None = None
    audio_codec: str | None = None
    audio_profile: str | None = None
    audio_warning: str | None = None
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
            "has_video": self.has_video,
            "has_audio": self.has_audio,
            "video_codec": self.video_codec,
            "audio_codec": self.audio_codec,
            "audio_profile": self.audio_profile,
            "audio_warning": self.audio_warning,
            "error_code": self.error_code,
            "error_message": self.error_message,
        }


class VideoDownloaderService:
    def __init__(self, temp_manager: TempStorageManager):
        self.temp_manager = temp_manager
        self._jobs: dict[str, DownloadJob] = {}
        self._ig_extractor_modes: dict[str, tuple[str, float]] = {}
        self._analyze_format_cache: dict[str, tuple[dict[str, dict[str, Any]], float]] = {}
        self._lock = threading.Lock()
        self._analyze_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="analyze")
        self._download_semaphore = threading.BoundedSemaphore(Config.MAX_CONCURRENT_DOWNLOADS)

    def _cache_analyze_formats(self, url: str, formats: list[dict[str, Any]]) -> None:
        now = time.time()
        mapping: dict[str, dict[str, Any]] = {}
        for item in formats:
            fid = str(item.get("format_id") or "")
            if not fid:
                continue
            mapping[fid] = {
                "kind": item.get("kind"),
                "height": int(item.get("height") or 0),
                "has_audio": bool(item.get("has_audio")),
                "needs_merge": bool(item.get("needs_merge")),
            }
        with self._lock:
            if len(self._analyze_format_cache) > 256:
                cutoff = now - 900
                self._analyze_format_cache = {
                    k: v for k, v in self._analyze_format_cache.items() if v[1] >= cutoff
                }
            self._analyze_format_cache[url] = (mapping, now)

    def _get_cached_format_hint(self, url: str, format_id: str) -> dict[str, Any] | None:
        now = time.time()
        with self._lock:
            entry = self._analyze_format_cache.get(url)
            if not entry:
                return None
            mapping, ts = entry
            if now - ts > 900:
                self._analyze_format_cache.pop(url, None)
                return None
            return mapping.get(format_id)

    @staticmethod
    def _unwrap_playlist_info(raw_info: Any, platform: str) -> dict[str, Any]:
        if not isinstance(raw_info, dict):
            raise DownloadServiceError(
                "VIDEO_UNAVAILABLE",
                "Could not read video metadata from this link.",
                http_status=404,
            )
        if raw_info.get("_type") == "playlist":
            entries = raw_info.get("entries") or []
            chosen = _select_best_playlist_entry(entries, platform=platform)
            if not chosen:
                raise DownloadServiceError(
                    "VIDEO_UNAVAILABLE",
                    "No playable public video was found at this link.",
                    http_status=404,
                )
            return chosen
        return raw_info

    @staticmethod
    def _log_available_formats(context_label: str, platform: str, classified: dict[str, Any]) -> None:
        video_only = classified["video_only"]
        audio_only = classified["audio_only"]
        combined = classified["combined"]
        summary: list[str] = []
        for f in audio_only[:4]:
            summary.append(_format_summary_str(f, "audio"))
        for f in combined[:4]:
            summary.append(_format_summary_str(f, "muxed"))
        for f in video_only[:8]:
            summary.append(_format_summary_str(f, "video"))
        logger.info(
            "[%s] Available %s formats: video_only=%d audio_only=%d combined=%d | details=%s",
            context_label,
            platform,
            len(video_only),
            len(audio_only),
            len(combined),
            summary,
        )

    @staticmethod
    def _pick_best_video_candidate(
        candidates: list[dict[str, Any]],
        requested_video_id: str | None,
        target_height: int,
        platform: str,
        is_combined: bool,
        duration: float | None,
    ) -> dict[str, Any] | None:
        """Select the best video candidate honoring requested_video_id or target_height without losing quality."""
        if not candidates:
            return None

        if requested_video_id:
            for fmt in candidates:
                if str(fmt.get("format_id") or "") == requested_video_id:
                    return fmt

        def _score_of(fmt: dict[str, Any]) -> float:
            ext = "mp4" if (not is_combined or (fmt.get("ext") or "mp4").lower() == "mp4") else (fmt.get("ext") or "mp4").lower()
            size = _estimate_size(fmt, duration)
            size_penalty = -5000.0 if (size and size > Config.MAX_DOWNLOAD_SIZE_BYTES) else 0.0
            return _video_stream_score(fmt, platform, ext, is_combined=is_combined) + size_penalty

        def _height_of(fmt: dict[str, Any]) -> int:
            h = fmt.get("height")
            return int(h) if isinstance(h, (int, float)) and h > 0 else 0

        if target_height > 0:
            exact = [f for f in candidates if _height_of(f) == target_height]
            if exact:
                return max(exact, key=_score_of)
            at_or_below = [f for f in candidates if 0 < _height_of(f) <= target_height]
            if at_or_below:
                best_h = max(_height_of(f) for f in at_or_below)
                return max((f for f in at_or_below if _height_of(f) == best_h), key=_score_of)
            with_height = [f for f in candidates if _height_of(f) > 0]
            if with_height:
                return min(with_height, key=lambda f: (abs(_height_of(f) - target_height), -_score_of(f)))

        return max(candidates, key=lambda f: (_height_of(f), _score_of(f)))

    def _extract_live_info_for_download(
        self,
        job: DownloadJob,
        ydl_logger: _CapturingLogger,
    ) -> tuple[dict[str, Any], type[yt_dlp.YoutubeDL]]:
        """Extract fresh metadata before downloading, applying YouTube/Instagram audio recovery fallbacks first."""
        preferred_mode = (
            self._get_ig_extractor_mode(job.url) if job.platform == "instagram" else None
        )
        primary_cls = self._ydl_class_for_mode(preferred_mode)
        opts = self._base_ydl_opts(ydl_logger, platform=job.platform)
        opts["skip_download"] = True

        used_cls = primary_cls
        try:
            with primary_cls(opts) as ydl:
                info = self._unwrap_playlist_info(ydl.extract_info(job.url, download=False), job.platform)
        except Exception as primary_exc:
            if opts.get("source_address") == "0.0.0.0" and _is_ipv4_bind_error(primary_exc):
                logger.warning(
                    "[job=%s] IPv4 source_address bind failed on host; retrying with default IP stack",
                    job.job_id[:8],
                )
                retry_opts = dict(opts)
                retry_opts.pop("source_address", None)
                with primary_cls(retry_opts) as retry_ydl:
                    info = self._unwrap_playlist_info(retry_ydl.extract_info(job.url, download=False), job.platform)
            else:
                raw_err = str(primary_exc).lower()
                is_yt_bot_challenge = (
                    job.platform == "youtube"
                    and not Config.YTDLP_YOUTUBE_PLAYER_CLIENTS
                    and any(
                        tok in raw_err
                        for tok in ("not a bot", "po_token", "confirm you're not a bot", "confirm you\u2019re not a bot")
                    )
                )
                if not is_yt_bot_challenge:
                    raise
                logger.info(
                    "[job=%s] YouTube default client challenged during download pre-check; trying fallback player clients",
                    job.job_id[:8],
                )
                fb_opts = self._base_ydl_opts(ydl_logger, platform="youtube")
                fb_opts["skip_download"] = True
                fb_opts["socket_timeout"] = min(Config.SOCKET_TIMEOUT_SECONDS, 10)
                yt_args = dict((fb_opts.get("extractor_args") or {}).get("youtube") or {})
                yt_args["player_client"] = ["tv_simply", "android_vr"]
                fb_opts["extractor_args"] = {"youtube": yt_args}
                with yt_dlp.YoutubeDL(fb_opts) as fb_ydl:
                    info = self._unwrap_playlist_info(fb_ydl.extract_info(job.url, download=False), job.platform)

        if job.platform == "instagram" and not _has_any_audio_format(info, platform="instagram"):
            logger.info(
                "[job=%s] Instagram primary extractor (ipv4=%s) returned no verified audio; trying fallbacks before selecting formats",
                job.job_id[:8],
                bool(opts.get("source_address") == "0.0.0.0"),
            )
            fallback_modes: list[tuple[str, type[yt_dlp.YoutubeDL], dict[str, Any]]] = [
                ("webpage_impersonate", _WebpageImpersonateYoutubeDL, {}),
                ("reel_webpage_impersonate", _ReelWebpageImpersonateYoutubeDL, {}),
                ("safari_impersonate", yt_dlp.YoutubeDL, {"_safari_impersonate": True}),
                ("no_impersonate", _NoImpersonateYoutubeDL, {}),
                ("default", yt_dlp.YoutubeDL, {}),
            ]
            for mode_name, candidate_cls, extra_cfg in fallback_modes:
                if candidate_cls is primary_cls and not extra_cfg:
                    continue
                try:
                    fb_opts = self._base_ydl_opts(ydl_logger, platform="instagram")
                    fb_opts["skip_download"] = True
                    fb_opts["socket_timeout"] = min(Config.SOCKET_TIMEOUT_SECONDS, 10)
                    if extra_cfg.get("_safari_impersonate"):
                        try:
                            from yt_dlp.networking.impersonate import ImpersonateTarget
                            fb_opts["impersonate"] = ImpersonateTarget.from_str("safari")
                        except Exception:
                            continue
                    with candidate_cls(fb_opts) as fb_ydl:
                        alt_info = self._unwrap_playlist_info(
                            fb_ydl.extract_info(job.url, download=False),
                            "instagram",
                        )
                    if _has_any_audio_format(alt_info, platform="instagram"):
                        logger.info(
                            "[job=%s] Instagram fallback (%s) recovered verified audio stream(s)",
                            job.job_id[:8],
                            mode_name,
                        )
                        if mode_name not in ("default", "safari_impersonate"):
                            self._set_ig_extractor_mode(job.url, mode_name)
                        return alt_info, candidate_cls
                except Exception as fb_exc:
                    logger.info(
                        "[job=%s] Instagram fallback (%s) did not recover audio: %s",
                        job.job_id[:8],
                        mode_name,
                        fb_exc,
                    )

        return info, used_cls

    def _resolve_download_plan(
        self,
        job: DownloadJob,
        info: dict[str, Any],
    ) -> _DownloadPlan:
        """Intelligently resolve video + audio streams from live formats.

        Never blindly passes a video-only format_id as a complete download when audio is available:
        - Prefers best matching video-only stream + best audio stream merged with FFmpeg into MP4.
        - Falls back to a verified combined audio+video stream when separate audio streams are unavailable.
        - Respects target resolution without sacrificing audio.
        - Extracts Audio Only strictly when a real audio stream exists.
        """
        raw_formats = info.get("formats") or []
        duration = info.get("duration")
        classified = _classify_raw_formats(raw_formats, platform=job.platform, verify_progressive_audio=True)
        self._log_available_formats(f"job={job.job_id[:8]}", job.platform, classified)

        video_only: list[dict[str, Any]] = classified["video_only"]
        audio_only: list[dict[str, Any]] = classified["audio_only"]
        combined: list[dict[str, Any]] = classified["combined"]
        merge_audio: dict[str, Any] | None = classified["merge_audio"]
        merge_audio_id = str(merge_audio.get("format_id")) if merge_audio and merge_audio.get("format_id") else None

        raw_by_id: dict[str, dict[str, Any]] = {
            str(f.get("format_id")): f
            for f in raw_formats
            if isinstance(f, dict) and f.get("format_id")
        }
        audio_only_ids = {str(f.get("format_id")) for f in audio_only}
        combined_ids = {str(f.get("format_id")) for f in combined}

        cached_hint = self._get_cached_format_hint(job.url, job.format_id)
        req_fid = job.format_id.strip()
        req_lower = req_fid.lower()

        requested_video_id: str | None = None
        requested_audio_id: str | None = None
        explicitly_requested_merge = "+" in req_fid

        if explicitly_requested_merge:
            parts = [p.strip() for p in req_fid.split("+", 1)]
            requested_video_id = parts[0] or None
            requested_audio_id = parts[1] or None
        elif req_lower.startswith("audio-extract-"):
            requested_audio_id = req_fid[len("audio-extract-") :] or None
        elif req_lower not in ("best", "bestaudio", "audio"):
            if req_fid in audio_only_ids:
                requested_audio_id = req_fid
            else:
                requested_video_id = req_fid

        # Determine intent: Audio Only vs Video+Audio
        is_audio_only = (
            job.requested_kind == "audio"
            or req_lower in ("bestaudio", "audio")
            or req_lower.startswith("audio-extract-")
            or (cached_hint is not None and cached_hint.get("kind") == "audio")
            or (not explicitly_requested_merge and req_fid in audio_only_ids)
        )

        # Determine requested target resolution (height)
        target_height = int(job.requested_height or 0)
        if target_height <= 0 and cached_hint and isinstance(cached_hint.get("height"), int):
            target_height = int(cached_hint["height"])
        if target_height <= 0 and requested_video_id and requested_video_id in raw_by_id:
            h_val = raw_by_id[requested_video_id].get("height")
            if isinstance(h_val, (int, float)) and h_val > 0:
                target_height = int(h_val)

        # === PATH 1: AUDIO ONLY ===
        if is_audio_only:
            if audio_only:
                chosen_audio_id = (
                    requested_audio_id
                    if (requested_audio_id and requested_audio_id in audio_only_ids)
                    else merge_audio_id
                )
                if not chosen_audio_id:
                    chosen_audio_id = str(audio_only[0].get("format_id"))
                plan = _DownloadPlan(
                    strategy="audio_only_direct",
                    yt_dlp_format=chosen_audio_id,
                    is_audio_only=True,
                    expect_video=False,
                    expect_audio=True,
                    selected_audio_id=chosen_audio_id,
                )
                logger.info(
                    "[job=%s] Resolved format plan: strategy=%s requested=%s -> format=%s",
                    job.job_id[:8],
                    plan.strategy,
                    req_fid,
                    plan.yt_dlp_format,
                )
                return plan

            if combined:
                require_ffmpeg("extract audio into an M4A file")
                best_combined = self._pick_best_video_candidate(
                    combined,
                    requested_audio_id,
                    target_height=0,
                    platform=job.platform,
                    is_combined=True,
                    duration=duration,
                )
                assert best_combined is not None
                src_id = str(best_combined.get("format_id"))
                plan = _DownloadPlan(
                    strategy="audio_only_ffmpeg_extract",
                    yt_dlp_format=src_id,
                    is_audio_only=True,
                    expect_video=False,
                    expect_audio=True,
                    selected_audio_id=src_id,
                    extract_audio_with_ffmpeg=True,
                )
                logger.info(
                    "[job=%s] Resolved format plan: strategy=%s requested=%s -> source_combined=%s (ffmpeg extract M4A)",
                    job.job_id[:8],
                    plan.strategy,
                    req_fid,
                    src_id,
                )
                return plan

            logger.warning(
                "[job=%s] Rejecting Audio Only request (requested=%s): source %s video has no audio stream",
                job.job_id[:8],
                req_fid,
                job.platform,
            )
            raise DownloadServiceError(
                "NO_AUDIO_STREAM",
                "This video does not contain an audio stream, so Audio Only extraction is unavailable.",
                http_status=422,
            )

        # === PATH 2: VIDEO WITH AUDIO ===
        # Priority 1: Separate Video-Only + Separate Audio-Only -> FFmpeg Merge to MP4
        # (Always preferred on Instagram when DASH streams exist, and mandatory whenever a video-only
        # stream or target resolution matching a video-only stream is requested.)
        exact_combined_requested = (
            not explicitly_requested_merge
            and requested_video_id is not None
            and requested_video_id in combined_ids
        )

        # On Instagram, prefer DASH video_only + audio_only merge unless user explicitly chose a verified
        # combined stream AND no specific DASH resolution was requested.
        prefer_separate_merge = bool(
            merge_audio_id
            and video_only
            and (
                not exact_combined_requested
                or job.platform == "instagram"
                or target_height > 0
            )
        )
        # Preserve explicit combined progressive selection on YouTube/Facebook (e.g. YouTube 18 or Facebook hd/sd)
        if exact_combined_requested and job.platform in ("youtube", "facebook"):
            prefer_separate_merge = False

        if prefer_separate_merge and merge_audio_id:
            require_ffmpeg("merge separate video and audio streams into an MP4 file")
            selected_video = self._pick_best_video_candidate(
                video_only,
                requested_video_id,
                target_height=target_height,
                platform=job.platform,
                is_combined=False,
                duration=duration,
            )
            if selected_video is not None:
                vid_id = str(selected_video.get("format_id"))
                aud_id = (
                    requested_audio_id
                    if (requested_audio_id and requested_audio_id in audio_only_ids)
                    else merge_audio_id
                )
                plan = _DownloadPlan(
                    strategy="separate_video_audio_merge",
                    yt_dlp_format=f"{vid_id}+{aud_id}",
                    is_audio_only=False,
                    expect_video=True,
                    expect_audio=True,
                    selected_video_id=vid_id,
                    selected_audio_id=aud_id,
                    separate_audio_fallback_id=aud_id,
                    target_height=int(selected_video.get("height") or target_height or 0),
                    merge_to_mp4=True,
                )
                logger.info(
                    "[job=%s] Resolved format plan: strategy=%s requested=%s target_h=%s -> video=%s + audio=%s (acodec=%s)",
                    job.job_id[:8],
                    plan.strategy,
                    req_fid,
                    plan.target_height,
                    vid_id,
                    aud_id,
                    raw_by_id.get(aud_id, {}).get("acodec"),
                )
                return plan

        # Priority 2: Verified Combined Audio+Video Fallback (when separate audio-only is unavailable,
        # OR user explicitly picked a combined stream on YouTube/Facebook)
        if combined:
            best_combined = self._pick_best_video_candidate(
                combined,
                requested_video_id if exact_combined_requested else None,
                target_height=target_height,
                platform=job.platform,
                is_combined=True,
                duration=duration,
            )
            assert best_combined is not None
            comb_id = str(best_combined.get("format_id"))
            comb_h = int(best_combined.get("height") or 0)

            # Respect requested HD resolution without sacrificing audio: if separate audio is missing
            # but we have a higher-resolution video-only stream + a verified combined audio source, merge them via FFmpeg!
            if (
                video_only
                and not exact_combined_requested
                and (target_height > comb_h or (job.platform == "instagram" and comb_h == 0))
                and has_ffmpeg()
            ):
                best_hd_video = self._pick_best_video_candidate(
                    video_only,
                    requested_video_id,
                    target_height=target_height,
                    platform=job.platform,
                    is_combined=False,
                    duration=duration,
                )
                if best_hd_video is not None:
                    hd_vid_id = str(best_hd_video.get("format_id"))
                    plan = _DownloadPlan(
                        strategy="hd_video_plus_combined_audio_merge",
                        yt_dlp_format=hd_vid_id,
                        is_audio_only=False,
                        expect_video=True,
                        expect_audio=True,
                        selected_video_id=hd_vid_id,
                        selected_audio_id=comb_id,
                        separate_audio_fallback_id=comb_id,
                        target_height=int(best_hd_video.get("height") or target_height or 0),
                        merge_video_and_combined_audio=True,
                        merge_to_mp4=True,
                    )
                    logger.info(
                        "[job=%s] Resolved format plan: strategy=%s requested=%s -> hd_video=%s + combined_audio=%s",
                        job.job_id[:8],
                        plan.strategy,
                        req_fid,
                        hd_vid_id,
                        comb_id,
                    )
                    return plan

            plan = _DownloadPlan(
                strategy="combined_fallback",
                yt_dlp_format=comb_id,
                is_audio_only=False,
                expect_video=True,
                expect_audio=True,
                selected_video_id=comb_id,
                selected_audio_id=comb_id,
                separate_audio_fallback_id=merge_audio_id,
                target_height=comb_h,
                merge_to_mp4=(job.platform == "instagram"),
            )
            logger.info(
                "[job=%s] Resolved format plan: strategy=%s requested=%s -> combined=%s (h=%s)",
                job.job_id[:8],
                plan.strategy,
                req_fid,
                comb_id,
                comb_h,
            )
            return plan

        # Priority 3: Genuinely Muted Video (NO audio stream exists anywhere across DASH, progressive, or webpage fallbacks)
        if video_only:
            if explicitly_requested_merge:
                raise DownloadServiceError(
                    "NO_AUDIO_STREAM",
                    "This video does not provide an accessible audio stream to merge.",
                    http_status=422,
                )
            best_silent = self._pick_best_video_candidate(
                video_only,
                requested_video_id,
                target_height=target_height,
                platform=job.platform,
                is_combined=False,
                duration=duration,
            )
            assert best_silent is not None
            silent_vid_id = str(best_silent.get("format_id"))
            plan = _DownloadPlan(
                strategy="genuinely_muted_video_only",
                yt_dlp_format=silent_vid_id,
                is_audio_only=False,
                expect_video=True,
                expect_audio=False,
                source_has_no_audio=True,
                selected_video_id=silent_vid_id,
                target_height=int(best_silent.get("height") or target_height or 0),
                merge_to_mp4=False,
            )
            logger.warning(
                "[job=%s] Resolved format plan: strategy=%s (source %s video has NO audio stream) requested=%s -> video_only=%s (h=%s)",
                job.job_id[:8],
                plan.strategy,
                job.platform,
                req_fid,
                silent_vid_id,
                plan.target_height,
            )
            return plan

        # Single direct-URL media with empty formats list
        if info.get("url") and not info.get("has_drm"):
            direct_acodec = str(info.get("acodec") or "").lower()
            has_direct_audio = bool(direct_acodec and direct_acodec not in ("none", "unknown"))
            plan = _DownloadPlan(
                strategy="direct_single_stream",
                yt_dlp_format=str(info.get("format_id") or "best"),
                is_audio_only=False,
                expect_video=True,
                expect_audio=has_direct_audio,
                source_has_no_audio=not has_direct_audio,
            )
            logger.info(
                "[job=%s] Resolved format plan: strategy=%s -> format=%s expect_audio=%s",
                job.job_id[:8],
                plan.strategy,
                plan.yt_dlp_format,
                plan.expect_audio,
            )
            return plan

        raise DownloadServiceError(
            "NO_PLAYABLE_FORMATS",
            "No downloadable public video or audio formats were found for this link.",
            http_status=404,
        )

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
            # Force IPv4 on Instagram when no explicit proxy is configured:
            # dual-stack cloud servers (Render/AWS/GCP) connect to Instagram over IPv6 by default,
            # causing Instagram to strip DASH/progressive audio on many Reels (yt-dlp#16327).
            if Config.YTDLP_INSTAGRAM_FORCE_IPV4 and not proxy_url:
                opts["source_address"] = "0.0.0.0"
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
            logger.info(
                "Analyzing %s URL via yt-dlp %s (force_ipv4=%s)",
                validated.platform,
                yt_dlp.version.__version__,
                bool(opts.get("source_address") == "0.0.0.0"),
            )

            try:
                with yt_dlp.YoutubeDL(opts) as ydl:
                    info = self._unwrap_playlist_info(
                        ydl.extract_info(validated.normalized_url, download=False),
                        validated.platform,
                    )
            except Exception as primary_exc:
                if opts.get("source_address") == "0.0.0.0" and _is_ipv4_bind_error(primary_exc):
                    logger.warning("IPv4 source_address bind failed during analyze; retrying with default IP stack")
                    retry_opts = dict(opts)
                    retry_opts.pop("source_address", None)
                    with yt_dlp.YoutubeDL(retry_opts) as retry_ydl:
                        info = self._unwrap_playlist_info(
                            retry_ydl.extract_info(validated.normalized_url, download=False),
                            validated.platform,
                        )
                else:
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
                            info = self._unwrap_playlist_info(
                                fb_ydl.extract_info(validated.normalized_url, download=False),
                                validated.platform,
                            )
                    except Exception:
                        raise primary_exc

            # Instagram GraphQL (PolarisLoggedOutDesktopWWWPostRootContentQuery) strips audio on some Reels
            # where webpage RelayPrefetchedStreamCache or alternate TLS impersonation still includes audio.
            if validated.platform == "instagram" and not _has_any_audio_format(info, platform="instagram"):
                logger.info(
                    "Instagram primary GraphQL (ipv4=%s) returned no verified audio streams; trying webpage & TLS fallbacks",
                    bool(opts.get("source_address") == "0.0.0.0"),
                )
                fallback_modes: tuple[tuple[str, type[yt_dlp.YoutubeDL], dict[str, Any]], ...] = (
                    ("webpage_impersonate", _WebpageImpersonateYoutubeDL, {}),
                    ("reel_webpage_impersonate", _ReelWebpageImpersonateYoutubeDL, {}),
                    ("safari_impersonate", yt_dlp.YoutubeDL, {"_safari_impersonate": True}),
                    ("no_impersonate", _NoImpersonateYoutubeDL, {}),
                )
                for mode_name, ydl_cls, extra_cfg in fallback_modes:
                    try:
                        fallback_logger = _CapturingLogger(context=f"analyze:instagram-{mode_name}")
                        fallback_opts = self._base_ydl_opts(fallback_logger, platform="instagram")
                        fallback_opts["skip_download"] = True
                        fallback_opts["socket_timeout"] = min(Config.SOCKET_TIMEOUT_SECONDS, 10)
                        if extra_cfg.get("_safari_impersonate"):
                            try:
                                from yt_dlp.networking.impersonate import ImpersonateTarget
                                fallback_opts["impersonate"] = ImpersonateTarget.from_str("safari")
                            except Exception:
                                continue
                        with ydl_cls(fallback_opts) as fallback_ydl:
                            alt_info = self._unwrap_playlist_info(
                                fallback_ydl.extract_info(validated.normalized_url, download=False),
                                validated.platform,
                            )
                        if _has_any_audio_format(alt_info, platform="instagram"):
                            logger.info(
                                "Instagram fallback (%s) recovered accessible audio stream(s)",
                                mode_name,
                            )
                            if mode_name != "safari_impersonate":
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
            classified_err = _classify_ytdlp_error(exc, ydl_logger.errors, ydl_logger.warnings)
            log_fn = logger.error if classified_err.http_status >= 500 else logger.warning
            log_fn(
                "yt-dlp analysis failed (%s -> %s/%s) platform=%s: %s | warnings=%s",
                type(exc).__name__,
                classified_err.http_status,
                classified_err.code,
                validated.platform,
                str(exc),
                ydl_logger.warnings[:5],
            )
            raise classified_err

        if info.get("is_live"):
            raise DownloadServiceError(
                "LIVE_STREAM_UNSUPPORTED",
                "Active live streams cannot be downloaded. Try again after the broadcast finishes.",
                http_status=400,
            )

        raw_fmts = info.get("formats") or []
        classified = _classify_raw_formats(raw_fmts, platform=validated.platform, verify_progressive_audio=True)
        self._log_available_formats("analyze", validated.platform, classified)

        formats = _normalize_formats(
            info,
            Config.MAX_DOWNLOAD_SIZE_BYTES,
            platform=validated.platform,
            classified=classified,
        )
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

        self._cache_analyze_formats(validated.normalized_url, formats)

        has_any_audio = any(bool(f.get("has_audio")) for f in formats)
        audio_notice: str | None = None
        if not has_any_audio:
            if validated.platform == "instagram":
                audio_notice = (
                    "Instagram does not provide an audio stream for this video "
                    "(the Reel is muted or its audio is currently unavailable on Instagram). "
                    "Only video-only (muted) MP4 download is available."
                )
            else:
                audio_notice = (
                    "The source platform returned only video-only streams without an audio track. "
                    "Only muted video download is available."
                )

        logger.info(
            "[analyze] Normalized %d formats for %s (has_audio=%s, video_opts=%d, audio_opts=%d)",
            len(formats),
            validated.platform,
            has_any_audio,
            sum(1 for f in formats if f.get("kind") == "video"),
            sum(1 for f in formats if f.get("kind") == "audio"),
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
            "has_audio": has_any_audio,
            "audio_notice": audio_notice,
            "formats": formats,
        }

    def start_download(
        self,
        validated: ValidatedUrl,
        format_id: str,
        requested_kind: str | None = None,
        requested_height: int | None = None,
    ) -> DownloadJob:
        """Queue and start a background yt-dlp download job with runtime media tool verification."""
        # Verify FFprobe is available at runtime before starting any download job
        require_ffprobe()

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
            requested_kind=requested_kind,
            requested_height=requested_height,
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
            require_ffprobe()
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

            with self._lock:
                job.status = "downloading"
                job.updated_at = time.time()

            # Step 1: Extract live metadata & resolve an intelligent download plan BEFORE downloading
            live_info, used_ydl_cls = self._extract_live_info_for_download(job, ydl_logger)
            if job._cancel_requested:
                raise _JobCancelledError()

            plan = self._resolve_download_plan(job, live_info)
            info = live_info

            def _list_downloaded_files(directory: str) -> list[str]:
                return [
                    os.path.join(directory, name)
                    for name in os.listdir(directory)
                    if os.path.isfile(os.path.join(directory, name))
                    and not name.endswith(".part")
                    and not name.endswith(".ytdl")
                ]

            # Step 2: Execute the resolved plan
            if plan.merge_video_and_combined_audio and plan.selected_video_id and plan.selected_audio_id:
                require_ffmpeg("merge HD video with audio from combined stream into MP4")
                video_dir = self.temp_manager.ensure_confined_path(os.path.join(job_dir, "hd_video"))
                audio_dir = self.temp_manager.ensure_confined_path(os.path.join(job_dir, "comb_audio"))
                os.makedirs(video_dir, mode=0o700, exist_ok=True)
                os.makedirs(audio_dir, mode=0o700, exist_ok=True)

                v_opts = self._base_ydl_opts(ydl_logger, platform=job.platform)
                v_opts.update(
                    {
                        "format": plan.selected_video_id,
                        "outtmpl": os.path.join(video_dir, "video.%(ext)s"),
                        "progress_hooks": [_progress_hook],
                        "restrictfilenames": True,
                    }
                )
                with used_ydl_cls(v_opts) as v_ydl:
                    v_ydl.extract_info(job.url, download=True)

                a_opts = self._base_ydl_opts(ydl_logger, platform=job.platform)
                a_opts.update(
                    {
                        "format": plan.selected_audio_id,
                        "outtmpl": os.path.join(audio_dir, "audio_src.%(ext)s"),
                        "restrictfilenames": True,
                    }
                )
                with used_ydl_cls(a_opts) as a_ydl:
                    a_ydl.extract_info(job.url, download=True)

                v_files = _list_downloaded_files(video_dir)
                a_files = _list_downloaded_files(audio_dir)
                if not v_files or not a_files:
                    raise DownloadServiceError(
                        "DOWNLOAD_FAILED",
                        "Could not download both video and audio streams for merging.",
                        http_status=500,
                    )
                with self._lock:
                    job.status = "merging"
                    job.progress = 99.0
                    job.updated_at = time.time()

                video_file = self.temp_manager.ensure_confined_path(max(v_files, key=lambda p: os.path.getsize(p)))
                audio_file = self.temp_manager.ensure_confined_path(max(a_files, key=lambda p: os.path.getsize(p)))
                merged_out = self.temp_manager.ensure_confined_path(os.path.join(job_dir, "media.mp4"))
                _merge_video_and_audio_ffmpeg(video_file, audio_file, merged_out)
                confined_path = merged_out
            else:
                opts = self._base_ydl_opts(ydl_logger, platform=job.platform)
                opts.update(
                    {
                        "format": plan.yt_dlp_format,
                        "outtmpl": output_template,
                        "progress_hooks": [_progress_hook],
                        "postprocessor_hooks": [_postprocessor_hook],
                        "restrictfilenames": True,
                    }
                )
                if plan.merge_to_mp4:
                    require_ffmpeg("merge video and audio streams into an MP4 file")
                    opts["merge_output_format"] = "mp4"
                    opts["postprocessor_args"] = {"merger": ["-movflags", "+faststart"]}

                try:
                    with used_ydl_cls(opts) as ydl:
                        dl_info = ydl.extract_info(job.url, download=True)
                        if isinstance(dl_info, dict):
                            info = self._unwrap_playlist_info(dl_info, job.platform)
                except Exception as dl_exc:
                    if opts.get("source_address") == "0.0.0.0" and _is_ipv4_bind_error(dl_exc):
                        logger.warning(
                            "[job=%s] IPv4 source_address bind failed during download; retrying with default IP stack",
                            job.job_id[:8],
                        )
                        retry_opts = dict(opts)
                        retry_opts.pop("source_address", None)
                        with used_ydl_cls(retry_opts) as retry_ydl:
                            dl_info = retry_ydl.extract_info(job.url, download=True)
                            if isinstance(dl_info, dict):
                                info = self._unwrap_playlist_info(dl_info, job.platform)
                    else:
                        raise

                if job._cancel_requested:
                    raise _JobCancelledError()

                candidates = _list_downloaded_files(job_dir)
                if not candidates:
                    raise DownloadServiceError(
                        "DOWNLOAD_FAILED",
                        "The download did not produce a playable media file.",
                        http_status=500,
                    )
                final_path = max(candidates, key=lambda p: os.path.getsize(p))
                confined_path = self.temp_manager.ensure_confined_path(final_path)

            if job._cancel_requested:
                raise _JobCancelledError()

            # Step 3: Post-download FFprobe verification (mandatory)
            probe = probe_media_streams(confined_path)
            if not probe.get("available"):
                raise DownloadServiceError(
                    "FFPROBE_MISSING",
                    "FFprobe could not inspect the downloaded media file.",
                    http_status=500,
                )
            logger.info(
                "[job=%s] FFprobe post-download (%s, strategy=%s): has_video=%s has_audio=%s v=%s a=%s profiles=%s universal_mp4_audio=%s",
                job.job_id[:8],
                job.platform,
                plan.strategy,
                probe["has_video"],
                probe["has_audio"],
                probe["video_codecs"],
                probe["audio_codecs"],
                probe.get("audio_profiles"),
                probe.get("is_universal_mp4_audio"),
            )

            # Step 4A: Audio-Only validation & FFmpeg extraction if needed
            if plan.is_audio_only:
                if not probe["has_audio"]:
                    raise DownloadServiceError(
                        "NO_AUDIO_STREAM",
                        "The downloaded track did not contain a verified audio stream.",
                        http_status=422,
                    )
                if plan.extract_audio_with_ffmpeg or probe["has_video"]:
                    with self._lock:
                        job.status = "merging"
                        job.progress = 99.0
                        job.updated_at = time.time()
                    extracted_audio = self.temp_manager.ensure_confined_path(
                        os.path.join(job_dir, "audio_only.m4a")
                    )
                    _extract_audio_ffmpeg(confined_path, extracted_audio)
                    confined_path = extracted_audio
                    probe = probe_media_streams(confined_path)
                    if not probe.get("available") or not probe.get("has_audio") or probe.get("has_video"):
                        raise DownloadServiceError(
                            "NO_AUDIO_STREAM",
                            "Failed to verify an audio-only stream after FFmpeg extraction.",
                            http_status=422,
                        )
            else:
                # Step 4B: Video validation — enforce video presence and audio integrity
                if not probe["has_video"]:
                    raise DownloadServiceError(
                        "DOWNLOAD_FAILED",
                        "The downloaded file did not contain a valid video stream.",
                        http_status=500,
                    )

                # If audio was expected but missing after download, perform one explicit FFmpeg recovery merge;
                # if still missing, fail loudly instead of silently returning a muted MP4!
                if not probe["has_audio"] and plan.expect_audio:
                    audio_recovery_id = plan.separate_audio_fallback_id or plan.selected_audio_id
                    if audio_recovery_id and has_ffmpeg():
                        logger.warning(
                            "[job=%s] Expected audio missing after primary download; attempting explicit FFmpeg audio merge with format=%s",
                            job.job_id[:8],
                            audio_recovery_id,
                        )
                        with self._lock:
                            job.status = "merging"
                            job.progress = 99.0
                            job.updated_at = time.time()
                        rec_dir = self.temp_manager.ensure_confined_path(os.path.join(job_dir, "audio_recovery"))
                        os.makedirs(rec_dir, mode=0o700, exist_ok=True)
                        rec_opts = self._base_ydl_opts(ydl_logger, platform=job.platform)
                        rec_opts.update(
                            {
                                "format": str(audio_recovery_id),
                                "outtmpl": os.path.join(rec_dir, "audio.%(ext)s"),
                                "restrictfilenames": True,
                            }
                        )
                        with used_ydl_cls(rec_opts) as rec_ydl:
                            rec_ydl.extract_info(job.url, download=True)
                        rec_files = _list_downloaded_files(rec_dir)
                        if rec_files:
                            rec_audio_path = self.temp_manager.ensure_confined_path(
                                max(rec_files, key=lambda p: os.path.getsize(p))
                            )
                            merged_path = self.temp_manager.ensure_confined_path(
                                os.path.join(job_dir, "merged_recovered_audio.mp4")
                            )
                            _merge_video_and_audio_ffmpeg(confined_path, rec_audio_path, merged_path)
                            confined_path = merged_path
                            probe = probe_media_streams(confined_path)

                    if not probe.get("has_audio"):
                        logger.error(
                            "[job=%s] Final audio integrity check FAILED: expected audio (strategy=%s) but output has no audio stream",
                            job.job_id[:8],
                            plan.strategy,
                        )
                        raise DownloadServiceError(
                            "AUDIO_MERGE_FAILED",
                            "Audio was available for this video, but could not be merged into the final MP4 file.",
                            http_status=422,
                        )

                # Normalize non-universal MP4 audio (e.g. Instagram HE-AAC mp4a.40.5, Opus, Vorbis) -> AAC-LC stereo
                if probe["has_audio"]:
                    with self._lock:
                        job.status = "merging"
                        job.progress = 99.0
                        job.updated_at = time.time()
                    compatible_path = _ensure_mp4_compatible_audio(confined_path, probe, job_dir)
                    confined_path = self.temp_manager.ensure_confined_path(compatible_path)
                    probe = probe_media_streams(confined_path)
                    if not probe.get("available") or not probe.get("has_video") or not probe.get("has_audio"):
                        raise DownloadServiceError(
                            "AUDIO_MERGE_FAILED",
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

            final_has_video = bool(probe.get("has_video"))
            final_has_audio = bool(probe.get("has_audio"))
            final_video_codec = probe["video_codecs"][0] if probe.get("video_codecs") else None
            final_audio_codec = probe["audio_codecs"][0] if probe.get("audio_codecs") else None
            final_audio_profile = (
                probe["audio_profiles"][0]
                if probe.get("audio_profiles") and probe["audio_profiles"][0]
                else None
            )

            audio_warning: str | None = None
            if final_has_video and not final_has_audio:
                audio_warning = (
                    "This Instagram video genuinely has no audio stream at the source (muted video or unavailable song). "
                    "The saved MP4 file contains video only."
                    if job.platform == "instagram"
                    else "This video genuinely has no audio stream at the source. The saved MP4 file contains video only."
                )

            logger.info(
                "[job=%s] FINAL FFprobe validation PASSED: platform=%s strategy=%s file=%s size=%d "
                "has_video=%s has_audio=%s video_codec=%s audio_codec=%s audio_profile=%s universal_mp4_audio=%s",
                job.job_id[:8],
                job.platform,
                plan.strategy,
                safe_name,
                final_size,
                final_has_video,
                final_has_audio,
                final_video_codec,
                final_audio_codec,
                final_audio_profile,
                probe.get("is_universal_mp4_audio"),
            )

            with self._lock:
                job.status = "ready"
                job.progress = 100.0
                job.downloaded_bytes = final_size
                job.total_bytes = final_size
                job.file_size = final_size
                job.filename = safe_name
                job.has_video = final_has_video
                job.has_audio = final_has_audio
                job.video_codec = final_video_codec
                job.audio_codec = final_audio_codec
                job.audio_profile = final_audio_profile
                job.audio_warning = audio_warning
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
