-- =============================================================================
-- DAXORA — Supabase PostgreSQL Schema, Storage Bucket & Row Level Security (RLS)
-- =============================================================================
-- Run this entire script once in your Supabase Dashboard -> SQL Editor.
-- Safe to re-run (idempotent).
--
-- After running this script:
-- 1. Create your admin user in Supabase Dashboard -> Authentication -> Users
--    (Add user -> email + strong password, with "Auto Confirm User" enabled).
-- 2. Grant that user admin access by running:
--      INSERT INTO public.admin_users (email) VALUES ('your-admin-email@example.com')
--      ON CONFLICT (email) DO NOTHING;
-- =============================================================================

-- 1. Authorized Administrator Allowlist
CREATE TABLE IF NOT EXISTS public.admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_users_lower_email
  ON public.admin_users (lower(email));

-- 2. Security-Definer Admin Check Helper (used by all table & Storage RLS policies)
CREATE OR REPLACE FUNCTION public.is_daxora_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users a
    WHERE (auth.uid() IS NOT NULL AND a.user_id = auth.uid())
       OR (
         auth.uid() IS NOT NULL
         AND coalesce(auth.jwt() ->> 'email', '') <> ''
         AND lower(a.email) = lower(auth.jwt() ->> 'email')
       )
  );
$$;

REVOKE ALL ON FUNCTION public.is_daxora_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_daxora_admin() TO anon, authenticated;

-- 3. Website Settings & Owner Profile Photo Metadata (Singleton row: id = 1)
CREATE TABLE IF NOT EXISTS public.site_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  site_name text NOT NULL DEFAULT 'Daxora' CHECK (char_length(trim(site_name)) BETWEEN 1 AND 60),
  site_tagline text NOT NULL DEFAULT '' CHECK (char_length(site_tagline) <= 160),
  owner_name text NOT NULL DEFAULT '' CHECK (char_length(owner_name) <= 80),
  owner_role text NOT NULL DEFAULT '' CHECK (char_length(owner_role) <= 80),
  contact_email text NOT NULL DEFAULT '' CHECK (
    contact_email = ''
    OR (char_length(contact_email) <= 160 AND contact_email ~* '^[^\s@<>''"]+@[^\s@<>''"]+\.[^\s@<>''"]{2,}$')
  ),
  social_section_title text NOT NULL DEFAULT 'Connect With Us' CHECK (char_length(social_section_title) <= 80),
  social_section_subtitle text NOT NULL DEFAULT '' CHECK (char_length(social_section_subtitle) <= 200),
  show_owner_photo boolean NOT NULL DEFAULT true,
  show_social_section boolean NOT NULL DEFAULT true,
  owner_photo_url text CHECK (
    owner_photo_url IS NULL
    OR owner_photo_url ~* '^https://'
  ),
  owner_photo_path text,
  owner_photo_mime_type text CHECK (
    owner_photo_mime_type IS NULL
    OR owner_photo_mime_type IN ('image/jpeg', 'image/png', 'image/webp')
  ),
  owner_photo_size bigint CHECK (
    owner_photo_size IS NULL
    OR (owner_photo_size >= 0 AND owner_photo_size <= 5242880)
  ),
  owner_photo_updated_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.site_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 4. Social Media Links (Built-in + Custom)
CREATE TABLE IF NOT EXISTS public.social_links (
  id text PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  platform text NOT NULL CHECK (platform IN ('instagram', 'youtube', 'facebook', 'telegram', 'whatsapp', 'custom')),
  label text NOT NULL CHECK (char_length(trim(label)) BETWEEN 1 AND 60),
  url text NOT NULL DEFAULT '' CHECK (
    url = ''
    OR (char_length(url) <= 500 AND url ~* '^https?://[^\s/$.?#].[^\s]*$')
  ),
  enabled boolean NOT NULL DEFAULT false,
  is_custom boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.social_links (id, platform, label, url, enabled, is_custom, sort_order)
VALUES
  ('instagram', 'instagram', 'Instagram', '', false, false, 0),
  ('youtube',   'youtube',   'YouTube',   '', false, false, 1),
  ('facebook',  'facebook',  'Facebook',  '', false, false, 2),
  ('telegram',  'telegram',  'Telegram',  '', false, false, 3),
  ('whatsapp',  'whatsapp',  'WhatsApp',  '', false, false, 4)
ON CONFLICT (id) DO NOTHING;

-- 5. Enable Row Level Security (RLS) on all tables
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_links ENABLE ROW LEVEL SECURITY;

-- 5a. admin_users policies: Users may only check their own admin row; NO client writes allowed
DROP POLICY IF EXISTS "admin_users_select_self" ON public.admin_users;
CREATE POLICY "admin_users_select_self"
  ON public.admin_users
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      coalesce(auth.jwt() ->> 'email', '') <> ''
      AND lower(email) = lower(auth.jwt() ->> 'email')
    )
  );

-- 5b. site_settings policies: Public read-only; Admin-only writes
DROP POLICY IF EXISTS "site_settings_public_read" ON public.site_settings;
CREATE POLICY "site_settings_public_read"
  ON public.site_settings
  FOR SELECT
  TO anon, authenticated
  USING (id = 1);

DROP POLICY IF EXISTS "site_settings_admin_insert" ON public.site_settings;
CREATE POLICY "site_settings_admin_insert"
  ON public.site_settings
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_daxora_admin() AND id = 1);

DROP POLICY IF EXISTS "site_settings_admin_update" ON public.site_settings;
CREATE POLICY "site_settings_admin_update"
  ON public.site_settings
  FOR UPDATE
  TO authenticated
  USING (public.is_daxora_admin() AND id = 1)
  WITH CHECK (public.is_daxora_admin() AND id = 1);

-- 5c. social_links policies: Public reads only enabled links with non-empty URLs; Admins manage all
DROP POLICY IF EXISTS "social_links_public_read_enabled" ON public.social_links;
CREATE POLICY "social_links_public_read_enabled"
  ON public.social_links
  FOR SELECT
  TO anon, authenticated
  USING (
    (enabled = true AND length(trim(url)) > 0)
    OR public.is_daxora_admin()
  );

DROP POLICY IF EXISTS "social_links_admin_insert" ON public.social_links;
CREATE POLICY "social_links_admin_insert"
  ON public.social_links
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_daxora_admin());

DROP POLICY IF EXISTS "social_links_admin_update" ON public.social_links;
CREATE POLICY "social_links_admin_update"
  ON public.social_links
  FOR UPDATE
  TO authenticated
  USING (public.is_daxora_admin())
  WITH CHECK (public.is_daxora_admin());

DROP POLICY IF EXISTS "social_links_admin_delete" ON public.social_links;
CREATE POLICY "social_links_admin_delete"
  ON public.social_links
  FOR DELETE
  TO authenticated
  USING (public.is_daxora_admin());

-- 6. Supabase Storage Bucket for Owner Profile Photos (Public read, Admin-only upload/replace/delete)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'daxora-assets',
  'daxora-assets',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "daxora_assets_public_read" ON storage.objects;
CREATE POLICY "daxora_assets_public_read"
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'daxora-assets');

DROP POLICY IF EXISTS "daxora_assets_admin_insert" ON storage.objects;
CREATE POLICY "daxora_assets_admin_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'daxora-assets'
    AND (storage.foldername(name))[1] = 'owner'
    AND public.is_daxora_admin()
  );

DROP POLICY IF EXISTS "daxora_assets_admin_update" ON storage.objects;
CREATE POLICY "daxora_assets_admin_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'daxora-assets'
    AND (storage.foldername(name))[1] = 'owner'
    AND public.is_daxora_admin()
  )
  WITH CHECK (
    bucket_id = 'daxora-assets'
    AND (storage.foldername(name))[1] = 'owner'
    AND public.is_daxora_admin()
  );

DROP POLICY IF EXISTS "daxora_assets_admin_delete" ON storage.objects;
CREATE POLICY "daxora_assets_admin_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'daxora-assets'
    AND (storage.foldername(name))[1] = 'owner'
    AND public.is_daxora_admin()
  );
