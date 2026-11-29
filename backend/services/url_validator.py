"""Strict server-side URL validation, platform detection, and SSRF protection."""

from dataclasses import dataclass
import ipaddress
import re
import socket
from urllib.parse import urlparse


MAX_URL_LENGTH = 2048

YOUTUBE_HOSTS = frozenset({
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "youtu.be",
    "music.youtube.com",
})

INSTAGRAM_HOSTS = frozenset({
    "instagram.com",
    "www.instagram.com",
    "m.instagram.com",
    "instagr.am",
    "www.instagr.am",
})

FACEBOOK_HOSTS = frozenset({
    "facebook.com",
    "www.facebook.com",
    "m.facebook.com",
    "web.facebook.com",
    "fb.watch",
    "www.fb.watch",
})

SUPPORTED_HOSTS = YOUTUBE_HOSTS | INSTAGRAM_HOSTS | FACEBOOK_HOSTS

CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f\s]")
FORMAT_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.+\-/]{0,160}$")
JOB_ID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
)
INSTAGRAM_MEDIA_TYPES = frozenset({"reel", "reels", "p", "tv"})
INSTAGRAM_USERNAME_RE = re.compile(r"^[A-Za-z0-9._]{1,30}$")
INSTAGRAM_CODE_RE = re.compile(r"^[A-Za-z0-9_-]{5,64}$")


class UrlValidationError(ValueError):
    """Raised when a supplied URL fails validation or policy checks."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class ValidatedUrl:
    normalized_url: str
    platform: str  # "youtube" | "instagram" | "facebook"
    hostname: str


def validate_format_id(format_id: str) -> str:
    """Validate a yt-dlp format selector string."""
    if not isinstance(format_id, str):
        raise UrlValidationError("INVALID_FORMAT", "Please select a valid download format.")
    cleaned = format_id.strip()
    if not cleaned or ".." in cleaned or "//" in cleaned or not FORMAT_ID_RE.match(cleaned):
        raise UrlValidationError("INVALID_FORMAT", "Selected format identifier is invalid.")
    return cleaned


def validate_job_id(job_id: str) -> str:
    """Validate a UUIDv4 job identifier."""
    if not isinstance(job_id, str) or not JOB_ID_RE.match(job_id):
        raise UrlValidationError("INVALID_JOB", "Invalid download job reference.")
    return job_id


def _assert_public_hostname(hostname: str) -> None:
    """Resolve hostname and verify all returned IP addresses are globally routable."""
    # Reject raw IP literals outright — supported platforms always use domain names.
    try:
        ipaddress.ip_address(hostname)
        raise UrlValidationError(
            "UNSUPPORTED_PLATFORM",
            "Direct IP addresses are not supported. Please paste a YouTube, Instagram, or Facebook link.",
        )
    except ValueError:
        pass

    try:
        addr_infos = socket.getaddrinfo(hostname, 443, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise UrlValidationError(
            "NETWORK_ERROR",
            "Could not reach the platform host. Please check the link and try again.",
        )

    if not addr_infos:
        raise UrlValidationError(
            "NETWORK_ERROR",
            "Could not resolve the platform host.",
        )

    for info in addr_infos:
        ip_str = info[4][0]
        try:
            ip_obj = ipaddress.ip_address(ip_str)
        except ValueError:
            raise UrlValidationError("INVALID_URL", "Invalid host address detected.")
        if (
            not ip_obj.is_global
            or ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            raise UrlValidationError(
                "BLOCKED_HOST",
                "This destination address is not allowed.",
            )


def _normalize_instagram_url(path: str) -> str:
    """Validate and canonicalize Instagram Reel/Post/TV and share URLs."""
    segments = [seg for seg in (path or "").split("/") if seg]
    if len(segments) < 2:
        raise UrlValidationError(
            "INVALID_VIDEO_URL",
            "Please paste a direct Instagram Reel or public video post link (for example, instagram.com/reel/...).",
        )

    first = segments[0].lower()

    # Standard format: /reel/<shortcode>, /reels/<shortcode>, /p/<shortcode>, /tv/<shortcode>
    if first in INSTAGRAM_MEDIA_TYPES:
        code = segments[1]
        if not INSTAGRAM_CODE_RE.match(code):
            raise UrlValidationError(
                "INVALID_VIDEO_URL",
                "This Instagram Reel link appears incomplete.",
            )
        canonical_type = "reel" if first == "reels" else first
        return f"https://www.instagram.com/{canonical_type}/{code}/"

    # Mobile share links: /share/reel/<id> or /share/<id>
    if first == "share":
        if len(segments) >= 3 and segments[1].lower() in ("reel", "p", "tv", "video"):
            share_id = segments[2]
            if not INSTAGRAM_CODE_RE.match(share_id):
                raise UrlValidationError(
                    "INVALID_VIDEO_URL",
                    "This Instagram share link appears incomplete.",
                )
            return f"https://www.instagram.com/share/{segments[1].lower()}/{share_id}/"
        share_id = segments[1]
        if not INSTAGRAM_CODE_RE.match(share_id):
            raise UrlValidationError(
                "INVALID_VIDEO_URL",
                "This Instagram share link appears incomplete.",
            )
        return f"https://www.instagram.com/share/{share_id}/"

    # Username-prefixed links: /<username>/reel/<shortcode>, /<username>/p/<shortcode>, etc.
    if len(segments) >= 3 and segments[1].lower() in INSTAGRAM_MEDIA_TYPES:
        username = segments[0]
        media_type = segments[1].lower()
        code = segments[2]
        if not INSTAGRAM_USERNAME_RE.match(username) or not INSTAGRAM_CODE_RE.match(code):
            raise UrlValidationError(
                "INVALID_VIDEO_URL",
                "This Instagram Reel link appears incomplete.",
            )
        canonical_type = "reel" if media_type == "reels" else media_type
        return f"https://www.instagram.com/{canonical_type}/{code}/"

    raise UrlValidationError(
        "INVALID_VIDEO_URL",
        "Please paste a direct Instagram Reel or public video post link (for example, instagram.com/reel/...).",
    )


def _validate_platform_path(platform: str, hostname: str, path: str, query: str) -> str | None:
    """Verify the URL path points to a video/reel resource rather than a generic homepage.
    Returns an optional canonical URL override (used for Instagram).
    """
    clean_path = (path or "").strip("/")

    if platform == "youtube":
        if hostname == "youtu.be":
            if not clean_path:
                raise UrlValidationError(
                    "INVALID_VIDEO_URL",
                    "Please paste a specific YouTube video or Shorts link.",
                )
            return None
        if clean_path in ("", "feed", "channel", "results", "playlist"):
            raise UrlValidationError(
                "INVALID_VIDEO_URL",
                "Please paste a single YouTube video or Shorts URL (playlists and homepages are not supported).",
            )
        if clean_path == "watch" and "v=" not in (query or ""):
            raise UrlValidationError(
                "INVALID_VIDEO_URL",
                "This YouTube link is missing a video ID.",
            )
        return None

    if platform == "instagram":
        return _normalize_instagram_url(path)

    if platform == "facebook":
        if hostname in ("fb.watch", "www.fb.watch"):
            if not clean_path:
                raise UrlValidationError(
                    "INVALID_VIDEO_URL",
                    "This Facebook short link appears incomplete.",
                )
            return None
        if not clean_path:
            raise UrlValidationError(
                "INVALID_VIDEO_URL",
                "Please paste a direct Facebook video or Reel URL.",
            )
        lower_path = f"/{clean_path.lower()}"
        valid_fb = (
            "/watch" in lower_path
            or "/videos/" in lower_path
            or "/reel/" in lower_path
            or "/share/v/" in lower_path
            or "/share/r/" in lower_path
            or "video.php" in lower_path
            or "story.php" in lower_path
        )
        if not valid_fb:
            raise UrlValidationError(
                "INVALID_VIDEO_URL",
                "Please paste a direct Facebook video or Reel link (for example, facebook.com/reel/... or fb.watch/...).",
            )

    return None


def validate_video_url(raw_url: str, resolve_dns: bool = True) -> ValidatedUrl:
    """Validate and normalize a user-supplied video URL."""
    if not isinstance(raw_url, str):
        raise UrlValidationError("INVALID_URL", "Please enter a valid video URL.")

    url = raw_url.strip()
    if not url:
        raise UrlValidationError("EMPTY_URL", "Please paste a video link to analyze.")

    if len(url) > MAX_URL_LENGTH:
        raise UrlValidationError("URL_TOO_LONG", "The provided URL is too long.")

    if url.startswith("-"):
        raise UrlValidationError("INVALID_URL", "Please enter a valid http or https URL.")

    if CONTROL_CHAR_RE.search(url):
        raise UrlValidationError(
            "INVALID_URL",
            "The URL contains invalid spaces or control characters.",
        )

    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise UrlValidationError(
            "INVALID_SCHEME",
            "Only standard http:// and https:// video links are supported.",
        )

    if parsed.username or parsed.password:
        raise UrlValidationError(
            "INVALID_URL",
            "URLs containing embedded credentials are not permitted.",
        )

    if parsed.port is not None and parsed.port not in (80, 443):
        raise UrlValidationError(
            "INVALID_URL",
            "Custom network ports are not supported.",
        )

    hostname = (parsed.hostname or "").lower().rstrip(".")
    if not hostname or hostname not in SUPPORTED_HOSTS:
        raise UrlValidationError(
            "UNSUPPORTED_PLATFORM",
            "Unsupported link. Currently supported platforms are YouTube, Instagram Reels, and Facebook videos.",
        )

    if hostname in YOUTUBE_HOSTS:
        platform = "youtube"
    elif hostname in INSTAGRAM_HOSTS:
        platform = "instagram"
    else:
        platform = "facebook"

    canonical_override = _validate_platform_path(platform, hostname, parsed.path, parsed.query)

    if resolve_dns:
        _assert_public_hostname(hostname)
        if canonical_override:
            canonical_host = (urlparse(canonical_override).hostname or "").lower().rstrip(".")
            if canonical_host and canonical_host != hostname:
                _assert_public_hostname(canonical_host)

    # Enforce https normalization
    normalized = canonical_override or parsed._replace(scheme="https", fragment="").geturl()
    return ValidatedUrl(
        normalized_url=normalized,
        platform=platform,
        hostname=hostname,
    )
