// NEON variant of lib/supabase.ts (opt-in; the Supabase version stays the default).
// STATUS: written from Neon docs, NOT yet built or run.
import { createClient } from '@neon/neon-js/supabase';
const url = import.meta.env.VITE_NEON_URL as string | undefined;
export const configured = Boolean(url);
export const supabase = createClient(url ?? 'http://localhost');
