import { ApiRequestError, getApiBaseUrl } from './api';
import type {
  AdminAuthStatus,
  AdminLoginSession,
  AdminSiteConfig,
  AdminSocialLink,
  PublicSiteConfig,
  SiteSettingsFields,
} from '../types/site';

const REQUEST_TIMEOUT_MS = 30_000;

export function isSafeExternalUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function resolveBackendAssetUrl(assetPath?: string | null): string | null {
  if (!assetPath) return null;
  const trimmed = assetPath.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const base = getApiBaseUrl();
  if (!base) {
    return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  }
  return `${base}${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
}

async function requestJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    token?: string | null;
    body?: unknown;
    formData?: FormData;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const base = getApiBaseUrl();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  let fetchBody: BodyInit | undefined;
  if (options.formData) {
    fetchBody = options.formData;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchBody = JSON.stringify(options.body);
  }

  try {
    const response = await fetch(`${base}${path}`, {
      method: options.method || 'GET',
      headers,
      body: fetchBody,
      cache: 'no-store',
      signal: controller.signal,
    });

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
      throw new ApiRequestError(
        record.code || (response.status === 401 ? 'UNAUTHORIZED' : 'REQUEST_FAILED'),
        record.error || `Request failed (${response.status}).`,
        response.status
      );
    }

    if (!isJson || !data || typeof data !== 'object') {
      throw new ApiRequestError(
        'BACKEND_NOT_CONFIGURED',
        'Could not parse JSON response from backend API.',
        response.status
      );
    }

    return data as T;
  } catch (err) {
    if (err instanceof ApiRequestError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiRequestError('TIMEOUT', 'Request timed out. Please try again.', 504);
    }
    throw new ApiRequestError('NETWORK_ERROR', 'Could not reach the backend server.', 0);
  } finally {
    window.clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function fetchPublicSiteConfig(signal?: AbortSignal): Promise<PublicSiteConfig> {
  return requestJson<PublicSiteConfig>('/api/site/public', { signal });
}

export async function fetchAdminAuthStatus(
  token?: string | null,
  signal?: AbortSignal
): Promise<AdminAuthStatus> {
  return requestJson<AdminAuthStatus>('/api/admin/auth/status', { token, signal });
}

export async function setupInitialAdmin(
  username: string,
  password: string
): Promise<AdminLoginSession> {
  return requestJson<AdminLoginSession>('/api/admin/auth/setup', {
    method: 'POST',
    body: { username, password },
  });
}

export async function loginAdmin(
  username: string,
  password: string
): Promise<AdminLoginSession> {
  return requestJson<AdminLoginSession>('/api/admin/auth/login', {
    method: 'POST',
    body: { username, password },
  });
}

export async function logoutAdmin(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await requestJson<{ status: string }>('/api/admin/auth/logout', {
      method: 'POST',
      token,
    });
  } catch {
    // Best-effort server logout
  }
}

export async function changeAdminPassword(
  token: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  await requestJson<{ status: string }>('/api/admin/auth/change-password', {
    method: 'POST',
    token,
    body: {
      current_password: currentPassword,
      new_password: newPassword,
    },
  });
}

export async function fetchAdminSettings(token: string): Promise<AdminSiteConfig> {
  return requestJson<AdminSiteConfig>('/api/admin/settings', { token });
}

export async function updateAdminSettings(
  token: string,
  patch: Partial<SiteSettingsFields>
): Promise<AdminSiteConfig> {
  return requestJson<AdminSiteConfig>('/api/admin/settings', {
    method: 'PUT',
    token,
    body: patch,
  });
}

export async function updateAdminSocialLinks(
  token: string,
  links: Array<Pick<AdminSocialLink, 'id' | 'platform' | 'label' | 'url' | 'enabled' | 'sort_order'>>
): Promise<AdminSiteConfig> {
  return requestJson<AdminSiteConfig>('/api/admin/social-links', {
    method: 'PUT',
    token,
    body: { social_links: links },
  });
}

export async function uploadAdminAvatar(token: string, file: File): Promise<AdminSiteConfig> {
  const formData = new FormData();
  formData.append('file', file);
  return requestJson<AdminSiteConfig>('/api/admin/avatar', {
    method: 'POST',
    token,
    formData,
  });
}

export async function deleteAdminAvatar(token: string): Promise<AdminSiteConfig> {
  return requestJson<AdminSiteConfig>('/api/admin/avatar', {
    method: 'DELETE',
    token,
  });
}
