import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://cdlyljyhcxhpuqbsaxan.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_AeYMSkKgL09Rd0bZF4eTmw_2arKL1Ls';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export interface AppUser {
  id: string;
  username: string;
  password: string;
  full_name: string;
  prefix: string;
  role: 'Owner' | 'Staff';
  access_scope: 'Both' | 'Desktop' | 'Mobile';
  is_active: boolean;
  last_login_at?: string | null;
  created_at?: string;
  updated_at?: string;
}
