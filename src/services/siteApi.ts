import { ApiRequestError, getApiBaseUrl } from './api';
import type {
  AdminAuthStatus,
  AdminLoginSession,
  AdminSiteConfig,
  AdminSocialLink,
  PublicSiteConfig,
  SiteSettingsFields,
} from '../types/site';

const REQUEST_TIMEOUT_MS = 45_000;
const PUBLIC_SITE_CACHE_KEY = 'daxora_public_site_cache_v1';
const SITE_SYNC_CHANNEL = 'daxora_site_sync_v1';
const BARE_DOMAIN_PATTERN = /^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(?:[/:?#].*)?$/;

export function normalizeExternalUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  let trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (!trimmed.includes('://') && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    if (BARE_DOMAIN_PATTERN.test(trimmed)) {
      trimmed = `https://${trimmed}`;
    }
  }
  return trimmed;
}

export function isSafeExternalUrl(rawUrl?: string | null): boolean {
  const normalized = normalizeExternalUrl(rawUrl);
  if (!normalized) return false;
  try {
    const parsed = new URL(normalized);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      Boolean(parsed.hostname) &&
      parsed.hostname.includes('.')
    );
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

export function adminConfigToPublicConfig(adminConfig: AdminSiteConfig): PublicSiteConfig {
  const enabledLinks = adminConfig.social_links
    .filter((item) => item.enabled && isSafeExternalUrl(item.url))
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((item) => ({
      id: item.id,
      platform: item.platform,
      label: item.label,
      url: normalizeExternalUrl(item.url),
      is_custom: item.is_custom,
    }));

  const showPhoto = adminConfig.settings.show_owner_photo;
  const ownerPhotoUrl = showPhoto && adminConfig.owner_photo ? adminConfig.owner_photo.url : null;

  return {
    ...adminConfig.settings,
    owner_photo_url: ownerPhotoUrl,
    owner_photo_updated_at: adminConfig.owner_photo?.updated_at ?? null,
    social_links: enabledLinks,
    updated_at: Math.max(
      adminConfig.meta.updated_at || 0,
      adminConfig.owner_photo?.updated_at || 0
    ),
  };
}

/**
 * Public display cache ONLY (never stores credentials or session tokens).
 * Keeps public branding/links/photo visible immediately during Render cold starts,
 * and always revalidates fresh from GET /api/site/public.
 */
export function readCachedPublicSiteConfig(): PublicSiteConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PUBLIC_SITE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PublicSiteConfig;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.social_links)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeCachedPublicSiteConfig(data: PublicSiteConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PUBLIC_SITE_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function notifyPublicSiteUpdated(data: PublicSiteConfig): void {
  writeCachedPublicSiteConfig(data);
  if (typeof window === 'undefined') return;
  try {
    if ('BroadcastChannel' in window) {
      const channel = new BroadcastChannel(SITE_SYNC_CHANNEL);
      channel.postMessage({ type: 'SITE_UPDATED', payload: data });
      channel.close();
    }
  } catch {
    // BroadcastChannel unavailable
  }
}

export function subscribePublicSiteUpdates(
  onUpdate: (data: PublicSiteConfig) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  let channel: BroadcastChannel | null = null;
  try {
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel(SITE_SYNC_CHANNEL);
      channel.onmessage = (event: MessageEvent) => {
        if (event.data?.type === 'SITE_UPDATED' && event.data?.payload) {
          onUpdate(event.data.payload as PublicSiteConfig);
        }
      };
    }
  } catch {
    channel = null;
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== PUBLIC_SITE_CACHE_KEY || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue) as PublicSiteConfig;
      if (parsed && Array.isArray(parsed.social_links)) {
        onUpdate(parsed);
      }
    } catch {
      // Ignore malformed cache payload
    }
  };

  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener('storage', handleStorage);
    if (channel) {
      channel.close();
    }
  };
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
  const data = await requestJson<PublicSiteConfig>('/api/site/public', { signal });
  writeCachedPublicSiteConfig(data);
  return data;
}

export async function fetchPublicSiteConfigWithRetry(
  signal?: AbortSignal,
  maxAttempts = 3
): Promise<PublicSiteConfig> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      return await fetchPublicSiteConfig(signal);
    } catch (err) {
      lastError = err;
      if (signal?.aborted || attempt === maxAttempts - 1) {
        throw err;
      }
      const delayMs = 1500 * (attempt + 1);
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        }, delayMs);
        const onAbort = () => {
          window.clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    }
  }
  throw lastError;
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
