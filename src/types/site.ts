export type SocialPlatform =
  | 'instagram'
  | 'youtube'
  | 'facebook'
  | 'telegram'
  | 'whatsapp'
  | 'custom';

export interface PublicSocialLink {
  id: string;
  platform: SocialPlatform;
  label: string;
  url: string;
  is_custom: boolean;
}

export interface AdminSocialLink extends PublicSocialLink {
  enabled: boolean;
  sort_order: number;
  updated_at?: number;
}

export interface SiteSettingsFields {
  site_name: string;
  site_tagline: string;
  owner_name: string;
  owner_role: string;
  contact_email: string;
  social_section_title: string;
  social_section_subtitle: string;
  show_owner_photo: boolean;
  show_social_section: boolean;
}

export interface PublicSiteConfig extends SiteSettingsFields {
  owner_photo_url: string | null;
  owner_photo_updated_at: number | null;
  social_links: PublicSocialLink[];
  updated_at: number;
}

export interface OwnerPhotoMeta {
  url: string;
  mime_type: string;
  file_size: number;
  storage_provider?: string;
  updated_at: number;
}

export interface AdminSiteConfig {
  settings: SiteSettingsFields;
  owner_photo: OwnerPhotoMeta | null;
  social_links: AdminSocialLink[];
  meta: {
    env_managed_auth: boolean;
    max_avatar_size_mb: number;
    storage_mode?:
      | 'postgresql'
      | 'postgresql_unconfigured'
      | 'sqlite_persistent'
      | 'sqlite_ephemeral';
    supabase_storage_configured?: boolean;
    is_ephemeral_render?: boolean;
    updated_at: number;
  };
}

export interface AdminAuthStatus {
  configured: boolean;
  env_managed: boolean;
  authenticated: boolean;
  username: string | null;
}

export interface AdminLoginSession {
  token: string;
  username: string;
  expires_at: number;
  env_managed: boolean;
}
