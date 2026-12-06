import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://cdlyljyhcxhpuqbsaxan.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_AeYMSkKgL09Rd0bZF4eTmw_2arKL1Ls';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  realtime: {
    params: {
      eventsPerSecond: 15
    }
  }
});

export interface MobileBillItem {
  id: string;
  name: string;
  qty: number;
  uCap?: number;
  lCap?: number;
  [key: string]: any;
}

export interface MobileBill {
  id: string;
  token: string;
  date: string;
  party: string;
  doc_type: string;
  vehicle?: string;
  total: number;
  status: string;
  raw_items: MobileBillItem[];
  dynamic_cols?: any[];
  last_modified_by?: string;
  updated_at?: string;
  version?: number;
}

export interface MobileUser {
  id: string;
  username: string;
  name: string;
  role: 'Staff' | 'Owner';
  prefix: string;
}
