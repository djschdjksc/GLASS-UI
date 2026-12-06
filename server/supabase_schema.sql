-- =========================================================================
-- GLASS-UI Complete Supabase PostgreSQL Schema
-- Run this once in Supabase Dashboard -> SQL Editor -> New Query -> Run
-- =========================================================================

-- 1. Parties
CREATE TABLE IF NOT EXISTS public.parties (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  station TEXT DEFAULT '',
  district TEXT DEFAULT '',
  state_name TEXT DEFAULT '',
  pincode TEXT DEFAULT '',
  balance DOUBLE PRECISION DEFAULT 0,
  party_limit DOUBLE PRECISION DEFAULT 500000,
  gstin TEXT DEFAULT '',
  updated_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
);

-- 2. Stock Vouchers (Inward Stock)
CREATE TABLE IF NOT EXISTS public.stock_vouchers (
  id BIGINT PRIMARY KEY,
  voucher_no TEXT NOT NULL,
  date TEXT NOT NULL,
  party_name TEXT DEFAULT '',
  remarks TEXT DEFAULT '',
  items JSONB DEFAULT '[]'::jsonb,
  dynamic_cols JSONB DEFAULT '[]'::jsonb,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

-- 3. Conversions
CREATE TABLE IF NOT EXISTS public.conversions (
  id TEXT PRIMARY KEY,
  shortcut TEXT NOT NULL,
  conversion TEXT NOT NULL,
  size TEXT DEFAULT '',
  u_cap TEXT DEFAULT '0',
  l_cap TEXT DEFAULT '0',
  multiplication DOUBLE PRECISION DEFAULT 1.0,
  color TEXT DEFAULT '#000000',
  box_size DOUBLE PRECISION DEFAULT 1.0,
  weight_per_pcs DOUBLE PRECISION DEFAULT 0.0,
  min_rate DOUBLE PRECISION DEFAULT 0.0,
  max_rate DOUBLE PRECISION DEFAULT 0.0,
  real_item_name TEXT DEFAULT '',
  group_name TEXT DEFAULT '',
  updated_at BIGINT NOT NULL
);

-- 4. Control Panel
CREATE TABLE IF NOT EXISTS public.control_panel (
  id TEXT PRIMARY KEY,
  shortcut TEXT NOT NULL,
  conversion TEXT NOT NULL,
  size TEXT DEFAULT '',
  u_cap TEXT DEFAULT '0',
  l_cap TEXT DEFAULT '0',
  multiplication DOUBLE PRECISION DEFAULT 1.0,
  color TEXT DEFAULT '#000000',
  box_size DOUBLE PRECISION DEFAULT 1.0,
  weight_per_pcs DOUBLE PRECISION DEFAULT 0.0,
  min_rate DOUBLE PRECISION DEFAULT 0.0,
  max_rate DOUBLE PRECISION DEFAULT 0.0,
  real_item_name TEXT DEFAULT '',
  group_name TEXT DEFAULT '',
  updated_at BIGINT NOT NULL
);

-- 5. Control Groups
CREATE TABLE IF NOT EXISTS public.control_groups (
  id TEXT PRIMARY KEY,
  group_name TEXT NOT NULL,
  group_index TEXT DEFAULT '',
  weight_per_pc DOUBLE PRECISION DEFAULT 0,
  pcs_per_box INTEGER DEFAULT 1,
  multiplication DOUBLE PRECISION DEFAULT 1.0,
  real_item_name TEXT DEFAULT '',
  skip_eq INTEGER DEFAULT 0,
  chain_parent TEXT DEFAULT 'NONE',
  sort_order INTEGER DEFAULT 0,
  updated_at BIGINT NOT NULL
);

-- 6. Bill Item Names
CREATE TABLE IF NOT EXISTS public.bill_item_names (
  id TEXT PRIMARY KEY,
  group_name TEXT NOT NULL,
  item_name TEXT NOT NULL,
  value TEXT DEFAULT '',
  updated_at BIGINT NOT NULL
);

-- 7. Skip Main Groups, Sub Groups, Items
CREATE TABLE IF NOT EXISTS public.skip_main_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.skip_sub_groups (
  id TEXT PRIMARY KEY,
  main_group_id TEXT NOT NULL,
  main_group TEXT NOT NULL,
  group_name TEXT NOT NULL,
  sum_column TEXT DEFAULT 'QTY'
);

CREATE TABLE IF NOT EXISTS public.skip_items (
  id TEXT PRIMARY KEY,
  sub_group_id TEXT NOT NULL,
  main_group TEXT NOT NULL,
  group_name TEXT NOT NULL,
  item_prefix TEXT NOT NULL
);

-- 8. Party Receipts, Mould Prices, Bill Adjustments, Settings
CREATE TABLE IF NOT EXISTS public.party_receipts (
  id TEXT PRIMARY KEY,
  party TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  receipt_date TEXT NOT NULL,
  remarks TEXT DEFAULT 'Payment Received',
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.mould_prices (
  mould_name TEXT PRIMARY KEY,
  price DOUBLE PRECISION DEFAULT 0,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.bill_adjustments (
  id TEXT PRIMARY KEY,
  bill_db_id INTEGER,
  party TEXT,
  bill_date TEXT,
  adj_type TEXT,
  description TEXT,
  amount DOUBLE PRECISION,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 9. App Users (Unified Admin Panel Auth for Desktop & Mobile)
CREATE TABLE IF NOT EXISTS public.app_users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  full_name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  role TEXT DEFAULT 'Staff',
  access_scope TEXT DEFAULT 'Both',
  is_active BOOLEAN DEFAULT true,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS + Open Policies (matching public.bills for multi-device sync)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'parties','stock_vouchers','conversions','control_panel','control_groups',
    'bill_item_names','skip_main_groups','skip_sub_groups','skip_items',
    'party_receipts','mould_prices','bill_adjustments','settings','app_users'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "allow_all_%s" ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE POLICY "allow_all_%s" ON public.%I FOR ALL USING (true) WITH CHECK (true);', tbl, tbl);
  END LOOP;
END $$;
