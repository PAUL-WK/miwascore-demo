// Supabase client for the satellite indices pages. Set VITE_SUPABASE_URL and
// VITE_SUPABASE_ANON_KEY at build time; without them those pages explain how to connect.
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const supabaseConfigured = Boolean(url && anonKey)
export const supabase = supabaseConfigured
  ? createClient(url, anonKey, { auth: { persistSession: true, storageKey: 'agrisense-satellite-auth' } })
  : null
