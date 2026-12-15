-- =============================================================================
-- DAXORA — Safe, Idempotent Supabase Migration & RLS Initialization
-- =============================================================================
-- Safe to run on both brand-new and existing Supabase databases:
--   - Does NOT drop any existing tables or delete any existing data
--   - Preserves existing admin user: 71fb98c3-d3b5-4c37-aba8-8576f08efdac
--   - Ensures exact tables, columns, Storage bucket, and RLS policies required
--     by the Daxora frontend (src/services/siteApi.ts & AdminDashboard.tsx)
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Authorized Administrator Allowlist (public.admin_users)
--    Frontend queries: SELECT id FROM public.admin_users LIMIT 1
--    RLS checks: user_id = auth.uid() OR id = auth.uid() OR lower(email) match
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Safely add any missing columns if public.admin_users already existed
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.admin_users ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

-- Backfill id/user_id/email safely on existing rows without deleting anything
UPDATE public.admin_users
SET id = gen_random_uuid()
WHERE id IS NULL;

UPDATE public.admin_users a
SET user_id = u.id
FROM auth.users u
WHERE a.user_id IS NULL
  AND (
    a.id = u.id
    OR (a.email IS NOT NULL AND lower(a.email) = lower(u.email))
  );

UPDATE public.admin_users a
SET email = u.email
FROM auth.users u
WHERE (a.email IS NULL OR trim(a.email) = '')
  AND a.user_id = u.id;

-- Preserve existing admin user: 71fb98c3-d3b5-4c37-aba8-8576f08efdac
DO $$
DECLARE
  v_admin_uid constant uuid := '71fb98c3-d3b5-4c37-aba8-8576f08efdac'::uuid;
  v_admin_email text;
BEGIN
  SELECT u.email
    INTO v_admin_email
  FROM auth.users u
  WHERE u.id = v_admin_uid
  LIMIT 1;

  IF EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE user_id = v_admin_uid
       OR id = v_admin_uid
       OR (v_admin_email IS NOT NULL AND lower(email) = lower(v_admin_email))
  ) THEN
    UPDATE public.admin_users
    SET
      id = COALESCE(id, gen_random_uuid()),
      user_id = v_admin_uid,
      email = COALESCE(NULLIF(trim(email), ''), v_admin_email)
    WHERE user_id = v_admin_uid
       OR id = v_admin_uid
       OR (v_admin_email IS NOT NULL AND lower(email) = lower(v_admin_email));
  ELSE
    -- If email is NULL (user not yet created in auth.users), ensure column accepts NULL before insert
    IF v_admin_email IS NULL THEN
      ALTER TABLE public.admin_users ALTER COLUMN email DROP NOT NULL;
    END IF;
    INSERT INTO public.admin_users (id, user_id, email)
    VALUES (gen_random_uuid(), v_admin_uid, v_admin_email);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_admin_users_user_id
  ON public.admin_users (user_id);

CREATE INDEX IF NOT EXISTS idx_admin_users_lower_email
  ON public.admin_users (lower(email));

-- -----------------------------------------------------------------------------
-- 2. Security-Definer Admin Check Helper (used by all table & Storage RLS)
-- -----------------------------------------------------------------------------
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
    WHERE auth.uid() IS NOT NULL
      AND (
        a.user_id = auth.uid()
        OR a.id = auth.uid()
        OR (
          coalesce(auth.jwt() ->> 'email', '') <> ''
          AND a.email IS NOT NULL
          AND lower(a.email) = lower(auth.jwt() ->> 'email')
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_daxora_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_daxora_admin() TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Website Settings & Owner Profile Photo Metadata (public.site_settings)
--    Singleton row: id = 1
--    Preserves any legacy key-value site_settings table non-destructively
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_has_key_col boolean;
  v_has_id_col boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'site_settings' AND column_name = 'key'
  ) INTO v_has_key_col;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'site_settings' AND column_name = 'id'
  ) INTO v_has_id_col;

  -- If a legacy key-value site_settings table exists (key/value without id),
  -- rename it safely instead of dropping it so zero data is lost.
  IF v_has_key_col AND NOT v_has_id_col THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'site_settings_legacy_kv'
    ) THEN
      ALTER TABLE public.site_settings RENAME TO site_settings_legacy_kv;
    END IF;
  END IF;
END $$;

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

-- Safely add any missing columns if public.site_settings already existed
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS site_name text NOT NULL DEFAULT 'Daxora';
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS site_tagline text NOT NULL DEFAULT '';
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS owner_name text NOT NULL DEFAULT '';
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS owner_role text NOT NULL DEFAULT '';
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS contact_email text NOT NULL DEFAULT '';
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS social_section_title text NOT NULL DEFAULT 'Connect With Us';
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS social_section_subtitle text NOT NULL DEFAULT '';
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS show_owner_photo boolean NOT NULL DEFAULT true;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS show_social_section boolean NOT NULL DEFAULT true;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS owner_photo_url text;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS owner_photo_path text;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS owner_photo_mime_type text;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS owner_photo_size bigint;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS owner_photo_updated_at timestamptz;
ALTER TABLE public.site_settings ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Ensure singleton row id = 1 exists & unique index on id for PostgREST upsert
CREATE UNIQUE INDEX IF NOT EXISTS idx_site_settings_id_unique
  ON public.site_settings (id);

INSERT INTO public.site_settings (id)
SELECT 1
WHERE NOT EXISTS (SELECT 1 FROM public.site_settings WHERE id = 1);

-- Migrate any saved values from legacy KV table / owner_avatar table if present
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'site_settings_legacy_kv'
  ) THEN
    EXECUTE $sql$
      UPDATE public.site_settings s
      SET
        site_name = COALESCE(NULLIF((SELECT value FROM public.site_settings_legacy_kv WHERE key = 'site_name'), ''), s.site_name),
        site_tagline = COALESCE((SELECT value FROM public.site_settings_legacy_kv WHERE key = 'site_tagline'), s.site_tagline),
        owner_name = COALESCE((SELECT value FROM public.site_settings_legacy_kv WHERE key = 'owner_name'), s.owner_name),
        owner_role = COALESCE((SELECT value FROM public.site_settings_legacy_kv WHERE key = 'owner_role'), s.owner_role),
        contact_email = COALESCE((SELECT value FROM public.site_settings_legacy_kv WHERE key = 'contact_email'), s.contact_email),
        social_section_title = COALESCE(NULLIF((SELECT value FROM public.site_settings_legacy_kv WHERE key = 'social_section_title'), ''), s.social_section_title),
        social_section_subtitle = COALESCE((SELECT value FROM public.site_settings_legacy_kv WHERE key = 'social_section_subtitle'), s.social_section_subtitle),
        show_owner_photo = COALESCE((SELECT lower(value) = 'true' FROM public.site_settings_legacy_kv WHERE key = 'show_owner_photo'), s.show_owner_photo),
        show_social_section = COALESCE((SELECT lower(value) = 'true' FROM public.site_settings_legacy_kv WHERE key = 'show_social_section'), s.show_social_section),
        updated_at = now()
      WHERE s.id = 1
    $sql$;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'owner_avatar' AND column_name = 'public_url'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'owner_avatar' AND column_name = 'storage_object_path'
  ) THEN
    EXECUTE $sql$
      UPDATE public.site_settings s
      SET
        owner_photo_url = COALESCE(s.owner_photo_url, a.public_url),
        owner_photo_path = COALESCE(s.owner_photo_path, a.storage_object_path),
        owner_photo_mime_type = COALESCE(s.owner_photo_mime_type, a.mime_type),
        owner_photo_size = COALESCE(s.owner_photo_size, a.file_size),
        owner_photo_updated_at = COALESCE(s.owner_photo_updated_at, now())
      FROM public.owner_avatar a
      WHERE s.id = 1 AND a.id = 1 AND a.public_url IS NOT NULL
    $sql$;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 4. Social Media Links (public.social_links)
--    Built-in platforms + unlimited custom links (up to 20 enforced in app)
-- -----------------------------------------------------------------------------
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

-- Safely add any missing columns if public.social_links already existed
ALTER TABLE public.social_links ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT 'custom';
ALTER TABLE public.social_links ADD COLUMN IF NOT EXISTS label text NOT NULL DEFAULT 'Link';
ALTER TABLE public.social_links ADD COLUMN IF NOT EXISTS url text NOT NULL DEFAULT '';
ALTER TABLE public.social_links ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.social_links ADD COLUMN IF NOT EXISTS is_custom boolean NOT NULL DEFAULT false;
ALTER TABLE public.social_links ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;
ALTER TABLE public.social_links ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS idx_social_links_id_unique
  ON public.social_links (id);

-- Safely upgrade legacy integer/bigint column types in-place without data loss
DO $$
DECLARE
  v_type text;
BEGIN
  SELECT data_type INTO v_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'social_links' AND column_name = 'enabled';
  IF v_type IN ('integer', 'smallint', 'bigint') THEN
    ALTER TABLE public.social_links ALTER COLUMN enabled DROP DEFAULT;
    ALTER TABLE public.social_links ALTER COLUMN enabled TYPE boolean USING (enabled <> 0);
    ALTER TABLE public.social_links ALTER COLUMN enabled SET DEFAULT false;
  END IF;

  SELECT data_type INTO v_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'social_links' AND column_name = 'is_custom';
  IF v_type IN ('integer', 'smallint', 'bigint') THEN
    ALTER TABLE public.social_links ALTER COLUMN is_custom DROP DEFAULT;
    ALTER TABLE public.social_links ALTER COLUMN is_custom TYPE boolean USING (is_custom <> 0);
    ALTER TABLE public.social_links ALTER COLUMN is_custom SET DEFAULT false;
  END IF;

  SELECT data_type INTO v_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'social_links' AND column_name = 'updated_at';
  IF v_type IN ('integer', 'bigint') THEN
    ALTER TABLE public.social_links ALTER COLUMN updated_at DROP DEFAULT;
    ALTER TABLE public.social_links
      ALTER COLUMN updated_at TYPE timestamptz
      USING (CASE WHEN updated_at > 0 THEN to_timestamp(updated_at) ELSE now() END);
    ALTER TABLE public.social_links ALTER COLUMN updated_at SET DEFAULT now();
  END IF;
END $$;

-- Seed default built-in social platforms only if missing (preserves existing URLs)
INSERT INTO public.social_links (id, platform, label, url, enabled, is_custom, sort_order)
SELECT v.id, v.platform, v.label, v.url, v.enabled, v.is_custom, v.sort_order
FROM (
  VALUES
    ('instagram', 'instagram', 'Instagram', '', false, false, 0),
    ('youtube',   'youtube',   'YouTube',   '', false, false, 1),
    ('facebook',  'facebook',  'Facebook',  '', false, false, 2),
    ('telegram',  'telegram',  'Telegram',  '', false, false, 3),
    ('whatsapp',  'whatsapp',  'WhatsApp',  '', false, false, 4)
) AS v(id, platform, label, url, enabled, is_custom, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.social_links existing WHERE existing.id = v.id
);

-- -----------------------------------------------------------------------------
-- 5. Table Permissions (RLS enforces row/role authorization)
-- -----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT ON public.admin_users TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.admin_users FROM anon, authenticated;

GRANT SELECT ON public.site_settings TO anon, authenticated;
GRANT INSERT, UPDATE ON public.site_settings TO authenticated;

GRANT SELECT ON public.social_links TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.social_links TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. Enable Row Level Security (RLS) & Policies
-- -----------------------------------------------------------------------------
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_links ENABLE ROW LEVEL SECURITY;

-- 6a. admin_users: authenticated users can only verify their own admin record
DROP POLICY IF EXISTS "admin_users_select_self" ON public.admin_users;
CREATE POLICY "admin_users_select_self"
  ON public.admin_users
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR id = auth.uid()
    OR (
      coalesce(auth.jwt() ->> 'email', '') <> ''
      AND email IS NOT NULL
      AND lower(email) = lower(auth.jwt() ->> 'email')
    )
  );

-- 6b. site_settings: public read-only; authorized admin write-only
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

-- 6c. social_links: public reads enabled links with URLs; admins manage all rows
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

-- -----------------------------------------------------------------------------
-- 7. Supabase Storage Bucket & RLS Policies (daxora-assets)
--    Public read for owner photos; admin-only upload/replace/delete under owner/
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- 8. Enable Supabase Realtime for Instant Homepage Sync (idempotent)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'site_settings'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.site_settings;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'social_links'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.social_links;
    END IF;
  END IF;
END $$;

COMMIT;
