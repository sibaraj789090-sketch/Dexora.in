import type { DownloadJob, VideoInfo } from '../types/video';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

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

async function parseJsonResponse<T>(response: Response): Promise<T> {
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const record = (data && typeof data === 'object' ? data : {}) as {
      code?: string;
      error?: string;
    };
    throw new ApiRequestError(
      record.code || (response.status === 429 ? 'RATE_LIMITED' : 'EXTRACTION_FAILED'),
      record.error || 'Request failed.',
      response.status
    );
  }

  return data as T;
}

export async function analyzeVideoUrl(url: string, signal?: AbortSignal): Promise<VideoInfo> {
  try {
    const response = await fetch(`${API_BASE}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal,
    });
    return await parseJsonResponse<VideoInfo>(response);
  } catch (err) {
    if (err instanceof ApiRequestError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiRequestError('NETWORK_ERROR', 'Could not reach the server.', 0);
  }
}

export async function startDownloadJob(url: string, formatId: string): Promise<DownloadJob> {
  try {
    const response = await fetch(`${API_BASE}/api/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, format_id: formatId }),
    });
    return await parseJsonResponse<DownloadJob>(response);
  } catch (err) {
    if (err instanceof ApiRequestError) throw err;
    throw new ApiRequestError('NETWORK_ERROR', 'Could not reach the server.', 0);
  }
}

export async function fetchDownloadJobStatus(jobId: string): Promise<DownloadJob> {
  try {
    const response = await fetch(`${API_BASE}/api/jobs/${encodeURIComponent(jobId)}`, {
      method: 'GET',
      cache: 'no-store',
    });
    return await parseJsonResponse<DownloadJob>(response);
  } catch (err) {
    if (err instanceof ApiRequestError) throw err;
    throw new ApiRequestError('NETWORK_ERROR', 'Could not reach the server.', 0);
  }
}

export async function cancelDownloadJob(jobId: string): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/jobs/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
    });
  } catch {
    // Best-effort cleanup
  }
}

export function getJobFileDownloadUrl(jobId: string): string {
  return `${API_BASE}/api/jobs/${encodeURIComponent(jobId)}/file`;
}
