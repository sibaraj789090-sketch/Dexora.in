import {
  getSupabaseConfigError,
  isSupabaseConfigured,
  supabase,
  SUPABASE_STORAGE_BUCKET,
} from '../lib/supabase';
import type {
  AdminSessionStatus,
  AdminSiteConfig,
  AdminSocialLink,
  PublicSiteConfig,
  SiteSettingsFields,
  SocialPlatform,
} from '../types/site';

const PUBLIC_SITE_CACHE_KEY = 'daxora_public_site_cache_v2';
const SITE_SYNC_CHANNEL = 'daxora_site_sync_v2';
const BARE_DOMAIN_PATTERN = /^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(?:[/:?#].*)?$/;
const EMAIL_PATTERN = /^[^\s@<>'"]+@[^\s@<>'"]+\.[^\s@<>'"]{2,}$/;
const SOCIAL_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_AVATAR_SIZE_MB = 5;
const MAX_AVATAR_SIZE_BYTES = MAX_AVATAR_SIZE_MB * 1024 * 1024;
const MAX_SOCIAL_LINKS = 20;

const BUILTIN_PLATFORMS: ReadonlyArray<{
  id: SocialPlatform;
  label: string;
  sort_order: number;
}> = [
  { id: 'instagram', label: 'Instagram', sort_order: 0 },
  { id: 'youtube', label: 'YouTube', sort_order: 1 },
  { id: 'facebook', label: 'Facebook', sort_order: 2 },
  { id: 'telegram', label: 'Telegram', sort_order: 3 },
  { id: 'whatsapp', label: 'WhatsApp', sort_order: 4 },
];

const ALLOWED_PLATFORMS = new Set<SocialPlatform>([
  'instagram',
  'youtube',
  'facebook',
  'telegram',
  'whatsapp',
  'custom',
]);

interface SiteSettingsRow {
  id: number;
  site_name: string | null;
  site_tagline: string | null;
  owner_name: string | null;
  owner_role: string | null;
  contact_email: string | null;
  social_section_title: string | null;
  social_section_subtitle: string | null;
  show_owner_photo: boolean | null;
  show_social_section: boolean | null;
  owner_photo_url: string | null;
  owner_photo_path: string | null;
  owner_photo_mime_type: string | null;
  owner_photo_size: number | null;
  owner_photo_updated_at: string | null;
  updated_at: string | null;
}

interface SocialLinkRow {
  id: string;
  platform: string;
  label: string;
  url: string;
  enabled: boolean;
  is_custom: boolean;
  sort_order: number;
  updated_at: string | null;
}

export class SupabaseSiteError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SupabaseSiteError';
    this.code = code;
  }
}

function toEpochSeconds(iso?: string | null): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : 0;
}

function requireClient() {
  if (!supabase) {
    throw new SupabaseSiteError(
      'SUPABASE_NOT_CONFIGURED',
      getSupabaseConfigError() ||
        'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
    );
  }
  return supabase;
}

function mapSupabaseError(
  err: { code?: string; message?: string } | null | undefined,
  fallbackMessage: string
): SupabaseSiteError {
  if (!err) {
    return new SupabaseSiteError('SUPABASE_ERROR', fallbackMessage);
  }
  const code = String(err.code || '').toUpperCase();
  const rawMessage = String(err.message || '').trim();

  if (code === '42501' || /row-level security|permission denied|not authorized/i.test(rawMessage)) {
    return new SupabaseSiteError(
      'FORBIDDEN',
      'Permission denied by Supabase security policy. Verify your account is listed in public.admin_users.'
    );
  }
  if (code === '42P01' || code === 'PGRST205' || /relation .* does not exist/i.test(rawMessage)) {
    return new SupabaseSiteError(
      'SCHEMA_MISSING',
      'Supabase tables are not initialized yet. Run supabase/schema.sql in your Supabase SQL Editor.'
    );
  }
  if (/bucket not found/i.test(rawMessage)) {
    return new SupabaseSiteError(
      'BUCKET_MISSING',
      `Storage bucket "${SUPABASE_STORAGE_BUCKET}" was not found. Run supabase/schema.sql in Supabase SQL Editor.`
    );
  }
  if (/invalid login credentials/i.test(rawMessage)) {
    return new SupabaseSiteError('INVALID_CREDENTIALS', 'Invalid email or password.');
  }
  return new SupabaseSiteError(code || 'SUPABASE_ERROR', rawMessage || fallbackMessage);
}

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
  if (!normalized || normalized.length > 500) return false;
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

export function isSafeHttpsAssetUrl(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))
    );
  } catch {
    return false;
  }
}

export function resolveBackendAssetUrl(assetUrl?: string | null): string | null {
  if (!assetUrl) return null;
  const trimmed = assetUrl.trim();
  if (!trimmed) return null;
  return isSafeHttpsAssetUrl(trimmed) ? trimmed : null;
}

function appendVersionParam(url: string, updatedAtSec: number): string {
  if (!updatedAtSec) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${updatedAtSec}`;
}

function buildDefaultSettings(): SiteSettingsFields {
  return {
    site_name: 'Daxora',
    site_tagline: '',
    owner_name: '',
    owner_role: '',
    contact_email: '',
    social_section_title: 'Connect With Us',
    social_section_subtitle: '',
    show_owner_photo: true,
    show_social_section: true,
  };
}

function normalizeSettingsRow(row: SiteSettingsRow | null): SiteSettingsFields {
  const defaults = buildDefaultSettings();
  if (!row) return defaults;
  return {
    site_name: (row.site_name || '').trim() || defaults.site_name,
    site_tagline: (row.site_tagline || '').trim(),
    owner_name: (row.owner_name || '').trim(),
    owner_role: (row.owner_role || '').trim(),
    contact_email: (row.contact_email || '').trim(),
    social_section_title: (row.social_section_title || '').trim() || defaults.social_section_title,
    social_section_subtitle: (row.social_section_subtitle || '').trim(),
    show_owner_photo: row.show_owner_photo ?? true,
    show_social_section: row.show_social_section ?? true,
  };
}

function normalizeSocialRows(rows: SocialLinkRow[], includeBuiltins: boolean): AdminSocialLink[] {
  const byId = new Map<string, AdminSocialLink>();

  for (const row of rows) {
    const platform = ALLOWED_PLATFORMS.has(row.platform as SocialPlatform)
      ? (row.platform as SocialPlatform)
      : 'custom';
    byId.set(row.id, {
      id: row.id,
      platform,
      label: (row.label || '').trim() || platform,
      url: (row.url || '').trim(),
      enabled: Boolean(row.enabled),
      is_custom: Boolean(row.is_custom),
      sort_order: Number.isFinite(row.sort_order) ? row.sort_order : 0,
      updated_at: toEpochSeconds(row.updated_at),
    });
  }

  if (includeBuiltins) {
    for (const builtin of BUILTIN_PLATFORMS) {
      if (!byId.has(builtin.id)) {
        byId.set(builtin.id, {
          id: builtin.id,
          platform: builtin.id,
          label: builtin.label,
          url: '',
          enabled: false,
          is_custom: false,
          sort_order: builtin.sort_order,
          updated_at: 0,
        });
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.id.localeCompare(b.id);
  });
}

async function detectImageSignature(file: File): Promise<{ mimeType: string; ext: string }> {
  const headerSlice = file.slice(0, 12);
  const buffer = await headerSlice.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // JPEG: FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: 'png' };
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: 'image/webp', ext: 'webp' };
  }

  throw new SupabaseSiteError(
    'INVALID_IMAGE_TYPE',
    'Unsupported image file. Please upload a valid JPG, PNG, or WebP image.'
  );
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
  const ownerPhotoUrl =
    showPhoto && adminConfig.owner_photo && isSafeHttpsAssetUrl(adminConfig.owner_photo.url)
      ? adminConfig.owner_photo.url
      : null;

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
 * Public display cache ONLY (never stores credentials or tokens).
 * Keeps public branding/links/photo visible immediately on repeat visits while revalidating from Supabase.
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
    // Ignore private-mode or quota errors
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
      // Ignore malformed payload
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

/**
 * Optional Supabase Realtime listener so public visitors see admin changes immediately without refresh.
 */
export function subscribeSupabaseSiteRealtime(onChanged: () => void): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  const realtimeChannel = client
    .channel('daxora-public-site-changes')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'site_settings' },
      () => onChanged()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'social_links' },
      () => onChanged()
    )
    .subscribe();

  return () => {
    void client.removeChannel(realtimeChannel);
  };
}

// =============================================================================
// Public Homepage Reads (Direct from Supabase PostgreSQL with Public Read RLS)
// =============================================================================

export async function fetchPublicSiteConfig(): Promise<PublicSiteConfig> {
  const client = requireClient();

  const [settingsRes, linksRes] = await Promise.all([
    client
      .from('site_settings')
      .select(
        'id, site_name, site_tagline, owner_name, owner_role, contact_email, social_section_title, social_section_subtitle, show_owner_photo, show_social_section, owner_photo_url, owner_photo_updated_at, updated_at'
      )
      .eq('id', 1)
      .maybeSingle(),
    client
      .from('social_links')
      .select('id, platform, label, url, enabled, is_custom, sort_order, updated_at')
      .eq('enabled', true)
      .order('sort_order', { ascending: true }),
  ]);

  if (settingsRes.error) {
    throw mapSupabaseError(settingsRes.error, 'Unable to load website settings from Supabase.');
  }
  if (linksRes.error) {
    throw mapSupabaseError(linksRes.error, 'Unable to load social links from Supabase.');
  }

  const row = (settingsRes.data as SiteSettingsRow | null) || null;
  const settings = normalizeSettingsRow(row);
  const photoUpdatedAt = toEpochSeconds(row?.owner_photo_updated_at);
  const rawPhotoUrl = row?.owner_photo_url ? row.owner_photo_url.trim() : null;
  const safePhotoUrl =
    settings.show_owner_photo && rawPhotoUrl && isSafeHttpsAssetUrl(rawPhotoUrl)
      ? appendVersionParam(rawPhotoUrl, photoUpdatedAt)
      : null;

  const normalizedLinks = normalizeSocialRows(
    ((linksRes.data as SocialLinkRow[] | null) || []),
    false
  );
  const publicLinks = normalizedLinks
    .filter((item) => item.enabled && isSafeExternalUrl(item.url))
    .map((item) => ({
      id: item.id,
      platform: item.platform,
      label: item.label,
      url: normalizeExternalUrl(item.url),
      is_custom: item.is_custom,
    }));

  const latestLinkUpdate = normalizedLinks.reduce(
    (maxVal, item) => Math.max(maxVal, item.updated_at || 0),
    0
  );

  const result: PublicSiteConfig = {
    ...settings,
    owner_photo_url: safePhotoUrl,
    owner_photo_updated_at: photoUpdatedAt || null,
    social_links: publicLinks,
    updated_at: Math.max(toEpochSeconds(row?.updated_at), photoUpdatedAt, latestLinkUpdate),
  };

  writeCachedPublicSiteConfig(result);
  return result;
}

export async function fetchPublicSiteConfigWithRetry(
  signal?: AbortSignal,
  maxAttempts = 2
): Promise<PublicSiteConfig | null> {
  if (!isSupabaseConfigured()) {
    return null;
  }
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      return await fetchPublicSiteConfig();
    } catch (err) {
      lastError = err;
      if (signal?.aborted || attempt === maxAttempts - 1) {
        throw err;
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
  throw lastError;
}

// =============================================================================
// Supabase Auth & Admin Authorization (admin_users + RLS enforced)
// =============================================================================

async function verifyIsAuthorizedAdmin(): Promise<boolean> {
  const client = requireClient();
  // RLS policy admin_users_select_self only returns a row if auth.uid() or JWT email is in public.admin_users
  const { data, error } = await client.from('admin_users').select('id').limit(1);
  if (error) {
    throw mapSupabaseError(error, 'Unable to verify administrator permissions.');
  }
  return Array.isArray(data) && data.length > 0;
}

export async function fetchAdminSessionStatus(): Promise<AdminSessionStatus> {
  if (!isSupabaseConfigured() || !supabase) {
    return {
      configured: false,
      authenticated: false,
      authorized: false,
      userId: null,
      email: null,
      configError: getSupabaseConfigError(),
    };
  }

  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.user) {
    return {
      configured: true,
      authenticated: false,
      authorized: false,
      userId: null,
      email: null,
      configError: null,
    };
  }

  const user = data.session.user;
  const authorized = await verifyIsAuthorizedAdmin();
  return {
    configured: true,
    authenticated: true,
    authorized,
    userId: user.id,
    email: user.email || null,
    configError: null,
  };
}

export async function loginAdminWithSupabase(
  email: string,
  password: string
): Promise<AdminSessionStatus> {
  const client = requireClient();
  const cleanEmail = email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(cleanEmail)) {
    throw new SupabaseSiteError('INVALID_EMAIL', 'Please enter a valid administrator email address.');
  }
  if (!password) {
    throw new SupabaseSiteError('MISSING_PASSWORD', 'Please enter your password.');
  }

  const { data, error } = await client.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });
  if (error || !data.user) {
    throw mapSupabaseError(error, 'Invalid email or password.');
  }

  let authorized = false;
  try {
    authorized = await verifyIsAuthorizedAdmin();
  } catch (checkErr) {
    await client.auth.signOut();
    throw checkErr;
  }

  if (!authorized) {
    await client.auth.signOut();
    throw new SupabaseSiteError(
      'NOT_AUTHORIZED',
      'This account is authenticated in Supabase, but is not authorized in public.admin_users.'
    );
  }

  return {
    configured: true,
    authenticated: true,
    authorized: true,
    userId: data.user.id,
    email: data.user.email || cleanEmail,
    configError: null,
  };
}

export async function logoutAdminWithSupabase(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function changeAdminPasswordWithSupabase(
  email: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const client = requireClient();
  if (!currentPassword) {
    throw new SupabaseSiteError('INVALID_PASSWORD', 'Please enter your current password.');
  }
  if (newPassword.length < 10 || newPassword.length > 128) {
    throw new SupabaseSiteError(
      'WEAK_PASSWORD',
      'New password must be between 10 and 128 characters.'
    );
  }

  // Re-verify current password before allowing password change
  const { error: verifyError } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password: currentPassword,
  });
  if (verifyError) {
    throw new SupabaseSiteError('INVALID_PASSWORD', 'Current password is incorrect.');
  }

  const { error: updateError } = await client.auth.updateUser({
    password: newPassword,
  });
  if (updateError) {
    throw mapSupabaseError(updateError, 'Could not update administrator password.');
  }
}

export function subscribeAdminAuthState(onChange: () => void): () => void {
  if (!supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange(() => {
    onChange();
  });
  return () => {
    data.subscription.unsubscribe();
  };
}

// =============================================================================
// Admin Database & Storage Mutations (Protected by Supabase RLS Policies)
// =============================================================================

export async function fetchAdminSettings(): Promise<AdminSiteConfig> {
  const client = requireClient();

  const [settingsRes, linksRes] = await Promise.all([
    client.from('site_settings').select('*').eq('id', 1).maybeSingle(),
    client.from('social_links').select('*').order('sort_order', { ascending: true }),
  ]);

  if (settingsRes.error) {
    throw mapSupabaseError(settingsRes.error, 'Unable to load admin settings from Supabase.');
  }
  if (linksRes.error) {
    throw mapSupabaseError(linksRes.error, 'Unable to load social links from Supabase.');
  }

  const row = (settingsRes.data as SiteSettingsRow | null) || null;
  const settings = normalizeSettingsRow(row);
  const allLinks = normalizeSocialRows(((linksRes.data as SocialLinkRow[] | null) || []), true);
  const photoUpdatedAt = toEpochSeconds(row?.owner_photo_updated_at);
  const rawPhotoUrl = row?.owner_photo_url ? row.owner_photo_url.trim() : null;

  const ownerPhoto =
    rawPhotoUrl && isSafeHttpsAssetUrl(rawPhotoUrl)
      ? {
          url: appendVersionParam(rawPhotoUrl, photoUpdatedAt),
          storage_path: row?.owner_photo_path || null,
          mime_type: row?.owner_photo_mime_type || 'image/jpeg',
          file_size: Number(row?.owner_photo_size || 0),
          updated_at: photoUpdatedAt || toEpochSeconds(row?.updated_at),
        }
      : null;

  return {
    settings,
    owner_photo: ownerPhoto,
    social_links: allLinks,
    meta: {
      max_avatar_size_mb: MAX_AVATAR_SIZE_MB,
      storage_bucket: SUPABASE_STORAGE_BUCKET,
      supabase_connected: true,
      updated_at: toEpochSeconds(row?.updated_at),
    },
  };
}

export async function updateAdminSettings(
  patch: Partial<SiteSettingsFields>
): Promise<AdminSiteConfig> {
  const client = requireClient();
  const payload: Record<string, unknown> = {
    id: 1,
    updated_at: new Date().toISOString(),
  };

  if ('site_name' in patch) {
    const val = (patch.site_name || '').trim();
    if (!val || val.length > 60) {
      throw new SupabaseSiteError('INVALID_FIELD', 'Site name must be 1–60 characters.');
    }
    payload.site_name = val;
  }
  if ('site_tagline' in patch) {
    const val = (patch.site_tagline || '').trim();
    if (val.length > 160) {
      throw new SupabaseSiteError('INVALID_FIELD', 'Site tagline must be 160 characters or fewer.');
    }
    payload.site_tagline = val;
  }
  if ('owner_name' in patch) {
    const val = (patch.owner_name || '').trim();
    if (val.length > 80) {
      throw new SupabaseSiteError('INVALID_FIELD', 'Owner name must be 80 characters or fewer.');
    }
    payload.owner_name = val;
  }
  if ('owner_role' in patch) {
    const val = (patch.owner_role || '').trim();
    if (val.length > 80) {
      throw new SupabaseSiteError('INVALID_FIELD', 'Owner role must be 80 characters or fewer.');
    }
    payload.owner_role = val;
  }
  if ('contact_email' in patch) {
    const val = (patch.contact_email || '').trim();
    if (val && (val.length > 160 || !EMAIL_PATTERN.test(val))) {
      throw new SupabaseSiteError('INVALID_EMAIL', 'Please enter a valid contact email address.');
    }
    payload.contact_email = val;
  }
  if ('social_section_title' in patch) {
    const val = (patch.social_section_title || '').trim() || 'Connect With Us';
    if (val.length > 80) {
      throw new SupabaseSiteError('INVALID_FIELD', 'Section title must be 80 characters or fewer.');
    }
    payload.social_section_title = val;
  }
  if ('social_section_subtitle' in patch) {
    const val = (patch.social_section_subtitle || '').trim();
    if (val.length > 200) {
      throw new SupabaseSiteError('INVALID_FIELD', 'Section subtitle must be 200 characters or fewer.');
    }
    payload.social_section_subtitle = val;
  }
  if ('show_owner_photo' in patch && typeof patch.show_owner_photo === 'boolean') {
    payload.show_owner_photo = patch.show_owner_photo;
  }
  if ('show_social_section' in patch && typeof patch.show_social_section === 'boolean') {
    payload.show_social_section = patch.show_social_section;
  }

  const { error } = await client.from('site_settings').upsert(payload, { onConflict: 'id' });
  if (error) {
    throw mapSupabaseError(error, 'Could not save website settings to Supabase.');
  }

  return fetchAdminSettings();
}

export async function updateAdminSocialLinks(
  links: Array<Pick<AdminSocialLink, 'id' | 'platform' | 'label' | 'url' | 'enabled' | 'sort_order'>>
): Promise<AdminSiteConfig> {
  const client = requireClient();
  if (!Array.isArray(links)) {
    throw new SupabaseSiteError('INVALID_BODY', 'Expected a list of social links.');
  }
  if (links.length > MAX_SOCIAL_LINKS) {
    throw new SupabaseSiteError(
      'TOO_MANY_LINKS',
      `Maximum ${MAX_SOCIAL_LINKS} social media links are allowed.`
    );
  }

  const builtinIds = new Set(BUILTIN_PLATFORMS.map((b) => b.id as string));
  const seenIds = new Set<string>();
  const nowIso = new Date().toISOString();

  const rowsToUpsert: Array<{
    id: string;
    platform: SocialPlatform;
    label: string;
    url: string;
    enabled: boolean;
    is_custom: boolean;
    sort_order: number;
    updated_at: string;
  }> = [];

  for (let idx = 0; idx < links.length; idx += 1) {
    const item = links[idx];
    const rawId = (item.id || '').trim() || `custom_${Date.now()}_${idx}`;
    if (!SOCIAL_ID_PATTERN.test(rawId) || seenIds.has(rawId)) {
      throw new SupabaseSiteError('INVALID_LINK_ID', 'Invalid or duplicate social link identifier.');
    }
    seenIds.add(rawId);

    const isBuiltin = builtinIds.has(rawId);
    const platform: SocialPlatform = isBuiltin
      ? (rawId as SocialPlatform)
      : ALLOWED_PLATFORMS.has(item.platform)
        ? item.platform
        : 'custom';

    const label = (item.label || '').trim();
    if (!label || label.length > 60) {
      throw new SupabaseSiteError('INVALID_LABEL', 'Each social link label must be 1–60 characters.');
    }

    const normalizedUrl = normalizeExternalUrl(item.url);
    if (normalizedUrl && !isSafeExternalUrl(normalizedUrl)) {
      throw new SupabaseSiteError(
        'INVALID_URL',
        `Please enter a valid https:// or http:// URL for "${label}".`
      );
    }

    const enabled = Boolean(item.enabled);
    if (enabled && !normalizedUrl) {
      throw new SupabaseSiteError(
        'MISSING_URL',
        `Please provide a valid URL before enabling "${label}".`
      );
    }

    rowsToUpsert.push({
      id: rawId,
      platform,
      label,
      url: normalizedUrl,
      enabled,
      is_custom: !isBuiltin,
      sort_order: Number.isFinite(item.sort_order) ? item.sort_order : idx,
      updated_at: nowIso,
    });
  }

  // Ensure built-in platform rows always remain present
  for (const builtin of BUILTIN_PLATFORMS) {
    if (!seenIds.has(builtin.id)) {
      rowsToUpsert.push({
        id: builtin.id,
        platform: builtin.id,
        label: builtin.label,
        url: '',
        enabled: false,
        is_custom: false,
        sort_order: builtin.sort_order,
        updated_at: nowIso,
      });
    }
  }

  // Determine any removed custom links so we delete them cleanly from Supabase
  const existingRes = await client.from('social_links').select('id');
  if (existingRes.error) {
    throw mapSupabaseError(existingRes.error, 'Could not read existing social links from Supabase.');
  }

  const nextIds = new Set(rowsToUpsert.map((r) => r.id));
  const idsToDelete = ((existingRes.data as Array<{ id: string }> | null) || [])
    .map((r) => r.id)
    .filter((id) => !nextIds.has(id));

  const upsertRes = await client.from('social_links').upsert(rowsToUpsert, { onConflict: 'id' });
  if (upsertRes.error) {
    throw mapSupabaseError(upsertRes.error, 'Could not save social media links to Supabase.');
  }

  if (idsToDelete.length > 0) {
    const deleteRes = await client.from('social_links').delete().in('id', idsToDelete);
    if (deleteRes.error) {
      throw mapSupabaseError(deleteRes.error, 'Could not remove deleted social media links.');
    }
  }

  return fetchAdminSettings();
}

export async function uploadAdminAvatar(file: File): Promise<AdminSiteConfig> {
  const client = requireClient();

  if (!file || file.size <= 0) {
    throw new SupabaseSiteError('EMPTY_FILE', 'Please select an image file to upload.');
  }
  if (file.size > MAX_AVATAR_SIZE_BYTES) {
    throw new SupabaseSiteError(
      'FILE_TOO_LARGE',
      `Profile photo exceeds the maximum allowed size (${MAX_AVATAR_SIZE_MB} MB).`
    );
  }

  // Inspect actual file header bytes (blocks spoofed MIME types, SVG, HTML, scripts)
  const { mimeType, ext } = await detectImageSignature(file);

  // Read existing storage path so we can clean it up after the replacement succeeds
  const prevRes = await client
    .from('site_settings')
    .select('owner_photo_path')
    .eq('id', 1)
    .maybeSingle();
  const previousPath =
    (prevRes.data as { owner_photo_path?: string | null } | null)?.owner_photo_path || null;

  const randomSuffix =
    typeof crypto !== 'undefined' && 'getRandomValues' in crypto
      ? Array.from(crypto.getRandomValues(new Uint8Array(4)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
      : Math.random().toString(16).slice(2, 10);

  const objectPath = `owner/owner_avatar_${Date.now()}_${randomSuffix}.${ext}`;

  const uploadRes = await client.storage.from(SUPABASE_STORAGE_BUCKET).upload(objectPath, file, {
    contentType: mimeType,
    cacheControl: '31536000',
    upsert: false,
  });

  if (uploadRes.error) {
    throw mapSupabaseError(uploadRes.error, 'Could not upload profile photo to Supabase Storage.');
  }

  const publicUrlRes = client.storage.from(SUPABASE_STORAGE_BUCKET).getPublicUrl(objectPath);
  const publicUrl = publicUrlRes.data?.publicUrl?.trim() || '';
  if (!isSafeHttpsAssetUrl(publicUrl)) {
    throw new SupabaseSiteError(
      'INVALID_PUBLIC_URL',
      'Supabase Storage returned an invalid public image URL.'
    );
  }

  const nowIso = new Date().toISOString();
  const dbRes = await client.from('site_settings').upsert(
    {
      id: 1,
      owner_photo_url: publicUrl,
      owner_photo_path: objectPath,
      owner_photo_mime_type: mimeType,
      owner_photo_size: file.size,
      owner_photo_updated_at: nowIso,
      show_owner_photo: true,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (dbRes.error) {
    // Roll back orphaned upload if DB update failed
    await client.storage.from(SUPABASE_STORAGE_BUCKET).remove([objectPath]);
    throw mapSupabaseError(dbRes.error, 'Could not save uploaded photo URL in Supabase database.');
  }

  // Best-effort cleanup of replaced avatar in Supabase Storage
  if (previousPath && previousPath !== objectPath) {
    await client.storage.from(SUPABASE_STORAGE_BUCKET).remove([previousPath]);
  }

  return fetchAdminSettings();
}

export async function deleteAdminAvatar(): Promise<AdminSiteConfig> {
  const client = requireClient();

  const prevRes = await client
    .from('site_settings')
    .select('owner_photo_path')
    .eq('id', 1)
    .maybeSingle();
  const previousPath =
    (prevRes.data as { owner_photo_path?: string | null } | null)?.owner_photo_path || null;

  const nowIso = new Date().toISOString();
  const dbRes = await client.from('site_settings').upsert(
    {
      id: 1,
      owner_photo_url: null,
      owner_photo_path: null,
      owner_photo_mime_type: null,
      owner_photo_size: null,
      owner_photo_updated_at: null,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (dbRes.error) {
    throw mapSupabaseError(dbRes.error, 'Could not remove owner profile photo from database.');
  }

  if (previousPath) {
    await client.storage.from(SUPABASE_STORAGE_BUCKET).remove([previousPath]);
  }

  return fetchAdminSettings();
}
