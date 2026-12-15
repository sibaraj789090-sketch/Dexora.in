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
  storage_path: string | null;
  mime_type: string;
  file_size: number;
  updated_at: number;
}

export interface AdminSiteConfig {
  settings: SiteSettingsFields;
  owner_photo: OwnerPhotoMeta | null;
  social_links: AdminSocialLink[];
  meta: {
    max_avatar_size_mb: number;
    storage_bucket: string;
    supabase_connected: boolean;
    updated_at: number;
  };
}

export interface AdminSessionStatus {
  configured: boolean;
  authenticated: boolean;
  authorized: boolean;
  userId: string | null;
  email: string | null;
  configError: string | null;
}
