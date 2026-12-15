import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_STORAGE_BUCKET =
  (import.meta.env.VITE_SUPABASE_STORAGE_BUCKET || 'daxora-assets').trim() || 'daxora-assets';

const RAW_SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const RAW_SUPABASE_ANON_KEY = (
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  ''
).trim();

function validateClientConfig(url: string, key: string): {
  valid: boolean;
  error: string | null;
} {
  if (!url || !key) {
    return {
      valid: false,
      error:
        'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your Vercel environment variables.',
    };
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return {
        valid: false,
        error: 'VITE_SUPABASE_URL must be a valid https:// Supabase project URL.',
      };
    }
  } catch {
    return {
      valid: false,
      error: 'VITE_SUPABASE_URL is not a valid URL.',
    };
  }

  // Defense-in-depth: block accidental exposure of a Supabase secret/service_role key in browser env
  if (key.startsWith('sb_secret_')) {
    return {
      valid: false,
      error:
        'Invalid frontend key: never use a Supabase secret/service_role key in VITE_SUPABASE_ANON_KEY. Use the public anon/publishable key instead.',
    };
  }

  return { valid: true, error: null };
}

const configValidation = validateClientConfig(RAW_SUPABASE_URL, RAW_SUPABASE_ANON_KEY);

export const supabase: SupabaseClient | null = configValidation.valid
  ? createClient(RAW_SUPABASE_URL, RAW_SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;

export function isSupabaseConfigured(): boolean {
  return supabase !== null;
}

export function getSupabaseConfigError(): string | null {
  return configValidation.error;
}
