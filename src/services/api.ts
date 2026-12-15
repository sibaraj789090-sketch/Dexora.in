import type { DownloadJob, VideoInfo } from '../types/video';

const ANALYZE_REQUEST_TIMEOUT_MS = 75_000;
const STANDARD_REQUEST_TIMEOUT_MS = 45_000;

const DEFAULT_PRODUCTION_API_URL = 'https://dexora-in.onrender.com';

function resolveApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL || '').trim();
  let candidate = raw;

  if (!candidate && import.meta.env.PROD && typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    const isLocalOrDevPreview =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('ais-dev-');
    if (!isLocalOrDevPreview) {
      candidate = DEFAULT_PRODUCTION_API_URL;
    }
  }

  if (!candidate) {
    return '';
  }

  // Strip trailing slashes and an accidental trailing /api suffix to prevent /api/api/* URLs
  const normalized = candidate.replace(/\/+$/, '').replace(/\/api$/i, '');

  // Only permit valid http(s) origins when a full URL is provided
  if (normalized && !/^https?:\/\//i.test(normalized)) {
    return '';
  }

  return normalized;
}

const API_BASE = resolveApiBaseUrl();

export function getApiBaseUrl(): string {
  return API_BASE;
}

export interface BackendHealth {
  status: string;
  service?: string;
  environment?: string;
  yt_dlp_version?: string;
  ffmpeg_available?: boolean;
  js_runtimes?: string[];
  max_download_size_mb?: number;
  supported_platforms?: string[];
}

export class ApiRequestError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.status = status;
  }
}

function buildTimeoutSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const cleanup = () => {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  };

  return {
    signal: controller.signal,
    cleanup,
    didTimeout: () => timedOut,
  };
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');

  let data: unknown = null;
  if (isJson) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const record = (data && typeof data === 'object' ? data : {}) as {
      code?: string;
      error?: string;
    };

    if (record.code) {
      throw new ApiRequestError(record.code, record.error || 'Request failed.', response.status);
    }

    if (response.status === 429) {
      throw new ApiRequestError(
        'RATE_LIMITED',
        'Too many requests. Please wait a moment and try again.',
        response.status
      );
    }

    if (response.status === 404 || response.status === 405) {
      throw new ApiRequestError(
        'BACKEND_NOT_CONFIGURED',
        'The video downloader backend API is not connected to this deployment. Deploy the Python Flask backend on Render and set VITE_API_BASE_URL in Vercel.',
        response.status
      );
    }

    if (response.status === 504) {
      throw new ApiRequestError(
        'TIMEOUT',
        'The server timed out while contacting the platform. Please try again.',
        response.status
      );
    }

    if (response.status >= 502 && response.status <= 503) {
      throw new ApiRequestError(
        'BACKEND_UNAVAILABLE',
        'The video processing backend is starting up or temporarily unavailable. Please try again shortly.',
        response.status
      );
    }

    throw new ApiRequestError(
      'EXTRACTION_FAILED',
      record.error || 'Request failed.',
      response.status
    );
  }

  // Guard against static hosts (such as Vercel SPA rewrites) returning HTML with HTTP 200
  if (!isJson || !data || typeof data !== 'object') {
    throw new ApiRequestError(
      'BACKEND_NOT_CONFIGURED',
      'The video downloader backend API is not connected to this deployment. Deploy the Python Flask backend on Render and set VITE_API_BASE_URL in Vercel.',
      response.status
    );
  }

  return data as T;
}

export async function checkBackendHealth(signal?: AbortSignal): Promise<BackendHealth> {
  const { signal: combinedSignal, cleanup, didTimeout } = buildTimeoutSignal(
    STANDARD_REQUEST_TIMEOUT_MS,
    signal
  );
  try {
    const response = await fetch(`${API_BASE}/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: combinedSignal,
    });
    return await parseJsonResponse<BackendHealth>(response);
  } catch (err) {
    if (err instanceof ApiRequestError) throw err;
    if (didTimeout()) {
      throw new ApiRequestError('TIMEOUT', 'Backend health check timed out.', 504);
    }
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiRequestError('NETWORK_ERROR', 'Could not reach the backend server.', 0);
  } finally {
    cleanup();
  }
}

export async function analyzeVideoUrl(url: string, signal?: AbortSignal): Promise<VideoInfo> {
  const { signal: combinedSignal, cleanup, didTimeout } = buildTimeoutSignal(
    ANALYZE_REQUEST_TIMEOUT_MS,
    signal
  );
  try {
    const response = await fetch(`${API_BASE}/api/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ url }),
      signal: combinedSignal,
    });
    return await parseJsonResponse<VideoInfo>(response);
  } catch (err) {
    if (err instanceof ApiRequestError) throw err;
    if (didTimeout()) {
      throw new ApiRequestError(
        'TIMEOUT',
        'The backend server took too long to respond (if hosted on Render free tier, it may be waking up—please retry once).',
        504
      );
    }
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiRequestError('NETWORK_ERROR', 'Could not reach the server.', 0);
  } finally {
    cleanup();
  }
}

export async function startDownloadJob(
  url: string,
  formatId: string,
  options?: { kind?: 'video' | 'audio'; height?: number }
): Promise<DownloadJob> {
  const { signal, cleanup, didTimeout } = buildTimeoutSignal(STANDARD_REQUEST_TIMEOUT_MS);
  try {
    const body: Record<string, unknown> = { url, format_id: formatId };
    if (options?.kind) {
      body.kind = options.kind;
    }
    if (typeof options?.height === 'number' && options.height > 0) {
      body.height = options.height;
    }
    const response = await fetch(`${API_BASE}/api/download`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    });
    return await parseJsonResponse<DownloadJob>(response);
  } catch (err) {
    if (err instanceof ApiRequestError) throw err;
    if (didTimeout()) {
      throw new ApiRequestError(
        'TIMEOUT',
        'Starting the download timed out. Please try again.',
        504
      );
    }
    throw new ApiRequestError('NETWORK_ERROR', 'Could not reach the server.', 0);
  } finally {
    cleanup();
  }
}

export async function fetchDownloadJobStatus(jobId: string): Promise<DownloadJob> {
  const { signal, cleanup, didTimeout } = buildTimeoutSignal(STANDARD_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_BASE}/api/jobs/${encodeURIComponent(jobId)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    });
    return await parseJsonResponse<DownloadJob>(response);
  } catch (err) {
    if (err instanceof ApiRequestError) throw err;
    if (didTimeout()) {
      throw new ApiRequestError('TIMEOUT', 'Checking download status timed out.', 504);
    }
    throw new ApiRequestError('NETWORK_ERROR', 'Could not reach the server.', 0);
  } finally {
    cleanup();
  }
}

export async function cancelDownloadJob(jobId: string): Promise<void> {
  const { signal, cleanup } = buildTimeoutSignal(10_000);
  try {
    await fetch(`${API_BASE}/api/jobs/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
      signal,
    });
  } catch {
    // Best-effort cleanup
  } finally {
    cleanup();
  }
}

export function getJobFileDownloadUrl(jobId: string): string {
  return `${API_BASE}/api/jobs/${encodeURIComponent(jobId)}/file`;
}
