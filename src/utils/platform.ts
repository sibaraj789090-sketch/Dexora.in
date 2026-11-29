import type { ClientValidationResult, SupportedPlatform } from '../types/video';

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'music.youtube.com',
]);

const INSTAGRAM_HOSTS = new Set([
  'instagram.com',
  'www.instagram.com',
  'm.instagram.com',
  'instagr.am',
  'www.instagr.am',
]);

const INSTAGRAM_MEDIA_TYPES = new Set(['reel', 'reels', 'p', 'tv']);
const INSTAGRAM_USERNAME_RE = /^[A-Za-z0-9._]{1,30}$/;
const INSTAGRAM_CODE_RE = /^[A-Za-z0-9_-]{5,64}$/;

const FACEBOOK_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'web.facebook.com',
  'fb.watch',
  'www.fb.watch',
]);

export function detectAndValidateUrl(rawInput: string): ClientValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, platform: null, errorCode: 'EMPTY_URL' };
  }

  if (trimmed.length > 2048 || /\s/.test(trimmed)) {
    return { valid: false, platform: null, errorCode: 'INVALID_URL' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, platform: null, errorCode: 'INVALID_URL' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, platform: null, errorCode: 'INVALID_SCHEME' };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const cleanPath = parsed.pathname.replace(/^\/+|\/+$/g, '');

  if (YOUTUBE_HOSTS.has(host)) {
    if (host === 'youtu.be') {
      if (!cleanPath) {
        return { valid: false, platform: 'youtube', errorCode: 'INVALID_VIDEO_URL' };
      }
      return { valid: true, platform: 'youtube', errorCode: null };
    }
    if (['', 'feed', 'channel', 'results', 'playlist'].includes(cleanPath)) {
      return { valid: false, platform: 'youtube', errorCode: 'INVALID_VIDEO_URL' };
    }
    if (cleanPath === 'watch' && !parsed.searchParams.get('v')) {
      return { valid: false, platform: 'youtube', errorCode: 'INVALID_VIDEO_URL' };
    }
    return { valid: true, platform: 'youtube', errorCode: null };
  }

  if (INSTAGRAM_HOSTS.has(host)) {
    const segments = cleanPath.split('/').filter(Boolean);
    if (segments.length < 2) {
      return { valid: false, platform: 'instagram', errorCode: 'INVALID_VIDEO_URL' };
    }
    const first = segments[0].toLowerCase();

    // /reel/<code>, /reels/<code>, /p/<code>, /tv/<code>
    if (INSTAGRAM_MEDIA_TYPES.has(first) && INSTAGRAM_CODE_RE.test(segments[1])) {
      return { valid: true, platform: 'instagram', errorCode: null };
    }

    // /share/reel/<id> or /share/<id>
    if (first === 'share') {
      if (
        segments.length >= 3 &&
        ['reel', 'p', 'tv', 'video'].includes(segments[1].toLowerCase()) &&
        INSTAGRAM_CODE_RE.test(segments[2])
      ) {
        return { valid: true, platform: 'instagram', errorCode: null };
      }
      if (INSTAGRAM_CODE_RE.test(segments[1])) {
        return { valid: true, platform: 'instagram', errorCode: null };
      }
    }

    // /<username>/reel/<code>, /<username>/p/<code>, etc.
    if (
      segments.length >= 3 &&
      INSTAGRAM_USERNAME_RE.test(segments[0]) &&
      INSTAGRAM_MEDIA_TYPES.has(segments[1].toLowerCase()) &&
      INSTAGRAM_CODE_RE.test(segments[2])
    ) {
      return { valid: true, platform: 'instagram', errorCode: null };
    }

    return { valid: false, platform: 'instagram', errorCode: 'INVALID_VIDEO_URL' };
  }

  if (FACEBOOK_HOSTS.has(host)) {
    if (host === 'fb.watch' || host === 'www.fb.watch') {
      if (!cleanPath) {
        return { valid: false, platform: 'facebook', errorCode: 'INVALID_VIDEO_URL' };
      }
      return { valid: true, platform: 'facebook', errorCode: null };
    }
    const lowerPath = `/${cleanPath.toLowerCase()}`;
    const validFb =
      lowerPath.includes('/watch') ||
      lowerPath.includes('/videos/') ||
      lowerPath.includes('/reel/') ||
      lowerPath.includes('/share/v/') ||
      lowerPath.includes('/share/r/') ||
      lowerPath.includes('video.php') ||
      lowerPath.includes('story.php');
    if (!cleanPath || !validFb) {
      return { valid: false, platform: 'facebook', errorCode: 'INVALID_VIDEO_URL' };
    }
    return { valid: true, platform: 'facebook', errorCode: null };
  }

  return { valid: false, platform: null, errorCode: 'UNSUPPORTED_PLATFORM' };
}

export function detectPlatformQuick(rawInput: string): SupportedPlatform | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const host = new URL(candidate).hostname.toLowerCase().replace(/\.$/, '');
    if (YOUTUBE_HOSTS.has(host)) return 'youtube';
    if (INSTAGRAM_HOSTS.has(host)) return 'instagram';
    if (FACEBOOK_HOSTS.has(host)) return 'facebook';
    return null;
  } catch {
    return null;
  }
}

export function formatDuration(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return null;
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number | null | undefined): string | null {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatSpeed(bps: number | null | undefined): string | null {
  if (!bps || !Number.isFinite(bps) || bps <= 0) return null;
  if (bps < 1024 * 1024) {
    return `${(bps / 1024).toFixed(0)} KB/s`;
  }
  return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function formatViews(count: number | null): string | null {
  if (count === null || !Number.isFinite(count) || count < 0) return null;
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(count);
}
