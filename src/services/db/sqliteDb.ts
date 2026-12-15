/**
 * sqliteDb.ts — SQLite Database Service (via Python db_server on port 5006)
 * USB-portable: billapp.db stored on USB drive with the app
 * Falls back gracefully if server not running
 */

const HOST =
  typeof window !== 'undefined' && window.location.hostname
    ? window.location.hostname
    : '127.0.0.1';

export const IS_LOCAL_HOST =
  typeof window === 'undefined' ||
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1' ||
  window.location.hostname === '';

const isLanIp = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(HOST);

export const DB_URL = `http://${HOST}:5006`;
export const PRINT_URL = (IS_LOCAL_HOST || isLanIp) ? `http://${HOST}:5005` : 'http://127.0.0.1:5005';

// ─── Core fetch helpers ───────────────────────────────────────────────────────

async function dbGet<T>(path: string): Promise<T> {
  if (!IS_LOCAL_HOST) throw new Error('Local SQLite server unavailable on remote host');
  const res = await fetch(`${DB_URL}${path}`);
  if (!res.ok) throw new Error(`DB GET ${path} failed: ${res.status}`);
  return res.json();
}

async function dbPost<T = { success: boolean }>(path: string, body: any): Promise<T> {
  if (!IS_LOCAL_HOST) throw new Error('Local SQLite server unavailable on remote host');
  const res = await fetch(`${DB_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`DB POST ${path} failed: ${res.status}`);
  return res.json();
}

async function dbDelete(path: string): Promise<void> {
  if (!IS_LOCAL_HOST) throw new Error('Local SQLite server unavailable on remote host');
  const res = await fetch(`${DB_URL}${path}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`DB DELETE ${path} failed: ${res.status}`);
}

async function tryLocalPost(path: string, body: any): Promise<void> {
  if (!IS_LOCAL_HOST) return;
  try {
    await dbPost(path, body);
  } catch {}
}

async function tryLocalDelete(path: string): Promise<void> {
  if (!IS_LOCAL_HOST) return;
  try {
    await dbDelete(path);
  } catch {}
}

function readLocalCache<T = any>(key: string): T[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocalCache(key: string, data: any[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {}
}

/** Called by supabaseSyncService when Cloud pulls fresh master data to keep local SQLite warm */
export async function syncMasterCacheToLocalSqlite(
  table: 'conversions' | 'control_groups' | 'bill_item_names' | 'skip_main_groups' | 'skip_sub_groups' | 'skip_items',
  rows: any[]
): Promise<void> {
  if (!IS_LOCAL_HOST || !Array.isArray(rows)) return;
  try {
    if (table === 'conversions') {
      await tryLocalPost('/api/db/conversions/bulk', { mode: 'replace', conversions: rows });
    } else if (table === 'control_groups') {
      await tryLocalPost('/api/db/groups/bulk', rows);
    } else if (table === 'bill_item_names') {
      await tryLocalPost('/api/db/bill-item-names/bulk', { mode: 'replace', items: rows });
    } else if (table === 'skip_main_groups') {
      await tryLocalPost('/api/db/skip-main-groups/bulk', { mode: 'replace', groups: rows });
    } else if (table === 'skip_sub_groups') {
      await tryLocalPost('/api/db/skip-sub-groups/bulk', { mode: 'replace', groups: rows });
    } else if (table === 'skip_items') {
      _cachedSkipItems = rows;
      await tryLocalPost('/api/db/skip-items/bulk', { mode: 'replace', items: rows });
    }
  } catch {}
}

// ─── Status ───────────────────────────────────────────────────────────────────

export async function checkDbServer(): Promise<boolean> {
  try {
    const data = await dbGet<any>('/api/db/status');
    return data.status === 'ok';
  } catch {
    return false;
  }
}

export async function getDbInfo(): Promise<any> {
  return dbGet('/api/db/info');
}

// ─── Bills ────────────────────────────────────────────────────────────────────

export async function getBills(): Promise<any[]> {
  return dbGet('/api/db/bills');
}

export async function getBillById(id: string): Promise<any | null> {
  return dbGet(`/api/db/bills/${id}`);
}

export async function saveBill(bill: any): Promise<void> {
  // Clean empty rows before saving
  const clean = {
    ...bill,
    rawItems: (bill.rawItems || []).filter((r: any) =>
      (r.name && r.name.trim()) || Number(r.qty) > 0 || Number(r.uCap) > 0 || Number(r.lCap) > 0 ||
      Object.keys(r).some(k => (k.startsWith('col_') || k.startsWith('qty_')) && (Number(r[k]) || 0) > 0)
    ),
    finishedItems: (bill.finishedItems || []).filter((f: any) =>
      (f.mould && f.mould.trim() && f.mould !== 'Mould Name') &&
      (Number(f.qty) > 0 || Number(f.total) > 0 || Number(f.price) > 0)
    )
  };
  await dbPost('/api/db/bills', clean);
}

export async function deleteBill(id: string): Promise<void> {
  await dbDelete(`/api/db/bills/${id}`);
}

// ─── Parties ──────────────────────────────────────────────────────────────────

export async function getParties(): Promise<any[]> {
  return dbGet('/api/db/parties');
}

export async function saveParty(party: any): Promise<void> {
  await dbPost('/api/db/parties', party);
}

export async function deleteParty(id: string): Promise<void> {
  await dbDelete(`/api/db/parties/${id}`);
}

// ─── Skip Main Groups ─────────────────────────────────────────────────────────

export async function getSkipMainGroups(): Promise<any[]> {
  try {
    const res = await dbGet<any[]>('/api/db/skip-main-groups');
    if (Array.isArray(res)) {
      writeLocalCache('billapp_skip_main_groups', res);
      return res;
    }
  } catch {}
  return readLocalCache('billapp_skip_main_groups') || [];
}

export async function saveSkipMainGroup(group: any): Promise<void> {
  await tryLocalPost('/api/db/skip-main-groups', group);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.pushTableRow('skip_main_groups', {
      id: String(group.id),
      name: String(group.name || '')
    });
  }).catch(() => {});
}

export async function deleteSkipMainGroup(id: string): Promise<void> {
  await tryLocalDelete(`/api/db/skip-main-groups/${id}`);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.deleteTableRow('skip_main_groups', id);
  }).catch(() => {});
}

// ─── Skip Sub Groups ──────────────────────────────────────────────────────────

export async function getSkipSubGroups(): Promise<any[]> {
  try {
    const res = await dbGet<any[]>('/api/db/skip-sub-groups');
    if (Array.isArray(res)) {
      writeLocalCache('billapp_skip_sub_groups', res);
      return res;
    }
  } catch {}
  return readLocalCache('billapp_skip_sub_groups') || [];
}

export async function saveSkipSubGroup(group: any): Promise<void> {
  await tryLocalPost('/api/db/skip-sub-groups', group);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.pushTableRow('skip_sub_groups', {
      id: String(group.id),
      main_group_id: String(group.mainGroupId ?? group.main_group_id ?? ''),
      main_group: String(group.mainGroup ?? group.main_group ?? 'General'),
      group_name: String(group.groupName ?? group.group_name ?? ''),
      sum_column: String(group.sumColumn ?? group.sum_column ?? 'QTY')
    });
  }).catch(() => {});
}

export async function deleteSkipSubGroup(id: string): Promise<void> {
  await tryLocalDelete(`/api/db/skip-sub-groups/${id}`);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.deleteTableRow('skip_sub_groups', id);
  }).catch(() => {});
}

import { SQLITE_SKIP_ITEMS } from '../../data/sqliteSkipData';

let _cachedSkipItems: any[] = Array.isArray(SQLITE_SKIP_ITEMS) ? [...SQLITE_SKIP_ITEMS] : [];

export function getCachedSkipItems(): any[] {
  return _cachedSkipItems;
}

export function setCachedSkipItems(items: any[]): void {
  if (Array.isArray(items)) {
    _cachedSkipItems = items;
  }
}

// ─── Skip Items ───────────────────────────────────────────────────────────────

export async function getSkipItems(): Promise<any[]> {
  try {
    const res = await dbGet<any[]>('/api/db/skip-items');
    if (Array.isArray(res)) {
      _cachedSkipItems = res;
      writeLocalCache('billapp_skip_items', res);
      return res;
    }
  } catch (err) {
    if (IS_LOCAL_HOST) {
      console.warn('[sqliteDb] getSkipItems failed, falling back to cached items:', err);
    }
  }
  const cached = readLocalCache('billapp_skip_items');
  if (cached) {
    _cachedSkipItems = cached;
    return cached;
  }
  return _cachedSkipItems;
}

export async function saveSkipItem(item: any): Promise<void> {
  await tryLocalPost('/api/db/skip-items', item);
  getSkipItems().catch(() => {});
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.pushTableRow('skip_items', {
      id: String(item.id),
      sub_group_id: String(item.subGroupId ?? item.sub_group_id ?? ''),
      main_group: String(item.mainGroup ?? item.main_group ?? 'General'),
      group_name: String(item.groupName ?? item.group_name ?? ''),
      item_prefix: String(item.itemPrefix ?? item.item_prefix ?? '')
    });
  }).catch(() => {});
}

export async function deleteSkipItem(id: string): Promise<void> {
  await tryLocalDelete(`/api/db/skip-items/${id}`);
  _cachedSkipItems = _cachedSkipItems.filter(i => i.id !== id && i.itemPrefix !== id);
  writeLocalCache('billapp_skip_items', _cachedSkipItems);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.deleteTableRow('skip_items', id);
  }).catch(() => {});
}

// ─── Conversions ──────────────────────────────────────────────────────────────

export async function getConversions(): Promise<any[]> {
  try {
    const res = await dbGet<any[]>('/api/db/conversions');
    if (Array.isArray(res)) {
      writeLocalCache('billapp_conversions', res);
      return res;
    }
  } catch {}
  return readLocalCache('billapp_conversions') || [];
}

export async function saveConversion(conv: any): Promise<void> {
  await tryLocalPost('/api/db/conversions', conv);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.pushTableRow('conversions', {
      id: String(conv.id),
      shortcut: String(conv.shortcut || ''),
      conversion: String(conv.conversion || ''),
      size: String(conv.size || ''),
      u_cap: String(conv.uCap ?? conv.u_cap ?? '0'),
      l_cap: String(conv.lCap ?? conv.l_cap ?? '0'),
      multiplication: Number(conv.multiplication ?? 1),
      color: String(conv.color || '#000000'),
      box_size: Number(conv.boxSize ?? conv.box_size ?? 1),
      weight_per_pcs: Number(conv.weightPerPcs ?? conv.weight_per_pcs ?? 0),
      min_rate: Number(conv.minRate ?? conv.min_rate ?? 0),
      max_rate: Number(conv.maxRate ?? conv.max_rate ?? 0),
      real_item_name: String(conv.realItemName ?? conv.real_item_name ?? ''),
      group_name: String(conv.groupName ?? conv.group_name ?? ''),
      updated_at: Date.now()
    });
  }).catch(() => {});
}

export async function saveConversionsBulk(conversions: any[], mode: 'replace' | 'append' = 'replace'): Promise<void> {
  await tryLocalPost('/api/db/conversions/bulk', { mode, conversions });
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    const now = Date.now();
    const mapped = conversions.map((conv) => ({
      id: String(conv.id),
      shortcut: String(conv.shortcut || ''),
      conversion: String(conv.conversion || ''),
      size: String(conv.size || ''),
      u_cap: String(conv.uCap ?? conv.u_cap ?? '0'),
      l_cap: String(conv.lCap ?? conv.l_cap ?? '0'),
      multiplication: Number(conv.multiplication ?? 1),
      color: String(conv.color || '#000000'),
      box_size: Number(conv.boxSize ?? conv.box_size ?? 1),
      weight_per_pcs: Number(conv.weightPerPcs ?? conv.weight_per_pcs ?? 0),
      min_rate: Number(conv.minRate ?? conv.min_rate ?? 0),
      max_rate: Number(conv.maxRate ?? conv.max_rate ?? 0),
      real_item_name: String(conv.realItemName ?? conv.real_item_name ?? ''),
      group_name: String(conv.groupName ?? conv.group_name ?? ''),
      updated_at: now
    }));
    if (mode === 'replace') {
      supabaseSyncService.replaceTableBulk('conversions', mapped);
    } else {
      supabaseSyncService.pushTableBulk('conversions', mapped);
    }
  }).catch(() => {});
}

export async function deleteConversion(id: string): Promise<void> {
  await tryLocalDelete(`/api/db/conversions/${encodeURIComponent(id)}`);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.deleteTableRow('conversions', id);
  }).catch(() => {});
}

// ─── Skip Bulk Helpers ───────────────────────────────────────────────────────

export async function saveSkipItemsBulk(
  items: any[],
  mode: 'replace' | 'append' = 'replace',
  replaceGroups?: string[]
): Promise<void> {
  await tryLocalPost('/api/db/skip-items/bulk', { mode, items, replace_groups: replaceGroups });
  writeLocalCache('billapp_skip_items', items);
  _cachedSkipItems = items;
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    const mapped = items.map((item) => ({
      id: String(item.id),
      sub_group_id: String(item.subGroupId ?? item.sub_group_id ?? ''),
      main_group: String(item.mainGroup ?? item.main_group ?? 'General'),
      group_name: String(item.groupName ?? item.group_name ?? ''),
      item_prefix: String(item.itemPrefix ?? item.item_prefix ?? '')
    }));
    if (mode === 'replace') {
      supabaseSyncService.replaceTableBulk('skip_items', mapped);
    } else {
      supabaseSyncService.pushTableBulk('skip_items', mapped);
    }
  }).catch(() => {});
}

export async function saveSkipSubGroupsBulk(groups: any[], mode: 'replace' | 'append' = 'replace'): Promise<void> {
  await tryLocalPost('/api/db/skip-sub-groups/bulk', { mode, groups });
  writeLocalCache('billapp_skip_sub_groups', groups);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    const mapped = groups.map((group) => ({
      id: String(group.id),
      main_group_id: String(group.mainGroupId ?? group.main_group_id ?? ''),
      main_group: String(group.mainGroup ?? group.main_group ?? 'General'),
      group_name: String(group.groupName ?? group.group_name ?? ''),
      sum_column: String(group.sumColumn ?? group.sum_column ?? 'QTY')
    }));
    if (mode === 'replace') {
      supabaseSyncService.replaceTableBulk('skip_sub_groups', mapped);
    } else {
      supabaseSyncService.pushTableBulk('skip_sub_groups', mapped);
    }
  }).catch(() => {});
}

export async function saveSkipMainGroupsBulk(groups: any[], mode: 'replace' | 'append' = 'replace'): Promise<void> {
  await tryLocalPost('/api/db/skip-main-groups/bulk', { mode, groups });
  writeLocalCache('billapp_skip_main_groups', groups);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    const mapped = groups.map((group) => ({
      id: String(group.id),
      name: String(group.name || '')
    }));
    if (mode === 'replace') {
      supabaseSyncService.replaceTableBulk('skip_main_groups', mapped);
    } else {
      supabaseSyncService.pushTableBulk('skip_main_groups', mapped);
    }
  }).catch(() => {});
}

// ─── Bill Item Names (Reference Master) ──────────────────────────────────────

export async function getBillItemNames(): Promise<any[]> {
  try {
    const res = await dbGet<any[]>('/api/db/bill-item-names');
    if (Array.isArray(res)) {
      writeLocalCache('billapp_bill_maps', res);
      return res;
    }
  } catch {}
  return readLocalCache('billapp_bill_maps') || [];
}

export async function saveBillItemName(item: any): Promise<void> {
  await tryLocalPost('/api/db/bill-item-names', item);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.pushTableRow('bill_item_names', {
      id: String(item.id),
      group_name: String(item.groupName ?? item.group_name ?? item.category ?? ''),
      item_name: String(item.itemName ?? item.item_name ?? item.shortCode ?? ''),
      value: String(item.value ?? item.printName ?? ''),
      updated_at: Date.now()
    });
  }).catch(() => {});
}

export async function deleteBillItemName(id: string): Promise<void> {
  await tryLocalDelete(`/api/db/bill-item-names/${encodeURIComponent(id)}`);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.deleteTableRow('bill_item_names', id);
  }).catch(() => {});
}

export async function saveBillItemNamesBulk(items: any[], mode: 'replace' | 'append' = 'replace'): Promise<void> {
  await tryLocalPost('/api/db/bill-item-names/bulk', { mode, items });
  writeLocalCache('billapp_bill_maps', items);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    const now = Date.now();
    const mapped = items.map((item) => ({
      id: String(item.id),
      group_name: String(item.groupName ?? item.group_name ?? item.category ?? ''),
      item_name: String(item.itemName ?? item.item_name ?? item.shortCode ?? ''),
      value: String(item.value ?? item.printName ?? ''),
      updated_at: now
    }));
    if (mode === 'replace') {
      supabaseSyncService.replaceTableBulk('bill_item_names', mapped);
    } else {
      supabaseSyncService.pushTableBulk('bill_item_names', mapped);
    }
  }).catch(() => {});
}

// ─── Mould Prices ────────────────────────────────────────────────────────────

export async function getMouldPrices(): Promise<any[]> {
  return dbGet('/api/db/mould-prices');
}

export async function saveMouldPrice(mouldName: string, price: number): Promise<void> {
  await dbPost('/api/db/mould-prices', { mouldName, price });
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.pushTableRow('mould_prices', {
      mould_name: mouldName,
      price: Number(price || 0),
      updated_at: Date.now()
    });
  }).catch(() => {});
}

// ─── Bill Adjustments ────────────────────────────────────────────────────────

export async function getBillAdjustments(party?: string): Promise<any[]> {
  const path = party ? `/api/db/bill-adjustments?party=${encodeURIComponent(party)}` : '/api/db/bill-adjustments';
  return dbGet(path);
}

export async function saveBillAdjustment(adj: any): Promise<void> {
  await dbPost('/api/db/bill-adjustments', adj);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.pushTableRow('bill_adjustments', {
      id: String(adj.id),
      bill_db_id: adj.billDbId ?? adj.bill_db_id ?? null,
      party: adj.party || '',
      bill_date: adj.billDate ?? adj.bill_date ?? '',
      adj_type: adj.adjType ?? adj.adj_type ?? '',
      description: adj.description || '',
      amount: Number(adj.amount || 0),
      updated_at: Date.now()
    });
  }).catch(() => {});
}

export async function deleteBillAdjustment(id: string): Promise<void> {
  await dbDelete(`/api/db/bill-adjustments/${encodeURIComponent(id)}`);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.deleteTableRow('bill_adjustments', id);
  }).catch(() => {});
}

// ─── Control Groups (Manage Groups) ──────────────────────────────────────────

export async function getControlGroups(): Promise<any[]> {
  try {
    const res = await dbGet<any[]>('/api/db/groups');
    if (Array.isArray(res)) {
      writeLocalCache('billapp_control_groups', res);
      return res;
    }
  } catch {}
  return readLocalCache('billapp_control_groups') || [];
}

export async function saveControlGroup(group: any): Promise<void> {
  await tryLocalPost('/api/db/groups', group);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.pushTableRow('control_groups', {
      id: String(group.id),
      group_name: String(group.groupName ?? group.group_name ?? ''),
      group_index: String(group.groupIndex ?? group.group_index ?? ''),
      weight_per_pc: Number(group.weightPerPc ?? group.weight_per_pc ?? 0),
      pcs_per_box: Number(group.pcsPerBox ?? group.pcs_per_box ?? 1),
      multiplication: Number(group.multiplication ?? 1),
      real_item_name: String(group.realItemName ?? group.real_item_name ?? ''),
      skip_eq: Number(group.skipEq ?? group.skip_eq ?? 0),
      chain_parent: String(group.chainParent ?? group.chain_parent ?? 'NONE'),
      sort_order: Number(group.sortOrder ?? group.sort_order ?? 0),
      updated_at: Date.now()
    });
  }).catch(() => {});
}

export async function deleteControlGroup(id: string): Promise<void> {
  await tryLocalDelete(`/api/db/groups/${id}`);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    supabaseSyncService.deleteTableRow('control_groups', id);
  }).catch(() => {});
}

export async function saveControlGroupsBulk(groups: any[]): Promise<void> {
  await tryLocalPost('/api/db/groups/bulk', groups);
  writeLocalCache('billapp_control_groups', groups);
  import('../supabaseSync').then(({ supabaseSyncService }) => {
    const now = Date.now();
    supabaseSyncService.replaceTableBulk('control_groups', groups.map((group) => ({
      id: String(group.id),
      group_name: String(group.groupName ?? group.group_name ?? ''),
      group_index: String(group.groupIndex ?? group.group_index ?? ''),
      weight_per_pc: Number(group.weightPerPc ?? group.weight_per_pc ?? 0),
      pcs_per_box: Number(group.pcsPerBox ?? group.pcs_per_box ?? 1),
      multiplication: Number(group.multiplication ?? 1),
      real_item_name: String(group.realItemName ?? group.real_item_name ?? ''),
      skip_eq: Number(group.skipEq ?? group.skip_eq ?? 0),
      chain_parent: String(group.chainParent ?? group.chain_parent ?? 'NONE'),
      sort_order: Number(group.sortOrder ?? group.sort_order ?? 0),
      updated_at: now
    })));
  }).catch(() => {});
}

// ─── Stock ────────────────────────────────────────────────────────────────────

export async function getStockItems(): Promise<any[]> {
  return dbGet('/api/db/stock');
}

export async function saveStockItem(item: any): Promise<void> {
  await dbPost('/api/db/stock', item);
}

export async function deleteStockItem(id: string): Promise<void> {
  await dbDelete(`/api/db/stock/${id}`);
}

// ─── Ledger ───────────────────────────────────────────────────────────────────

export async function getLedgerEntries(partyId?: string): Promise<any[]> {
  const path = partyId ? `/api/db/ledger?partyId=${partyId}` : '/api/db/ledger';
  return dbGet(path);
}

export async function saveLedgerEntry(entry: any): Promise<void> {
  await dbPost('/api/db/ledger', entry);
}

// ─── Settings ─────────────────────────────────────────────────────────────────

export async function getSetting(key: string): Promise<string | null> {
  const data = await dbGet<{ value: string | null }>(`/api/db/settings/${key}`);
  return data ? data.value : null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await dbPost('/api/db/settings', { key, value });
}

export async function getAllSettings(): Promise<Record<string, string>> {
  try {
    const res = await dbGet<Record<string, string>>('/api/db/settings');
    return res || {};
  } catch {
    return {};
  }
}

export async function saveSettingsBulk(settings: Record<string, string>): Promise<void> {
  try {
    await dbPost('/api/db/settings', { settings });
  } catch (e) {
    console.warn('Failed to bulk save settings to SQLite:', e);
  }
}

// ─── Data Sync (Export/Import for other USB users) ───────────────────────────

export async function exportAllData(): Promise<{
  bills: any[];
  parties: any[];
  skipMainGroups: any[];
  skipSubGroups: any[];
  skipItems: any[];
  conversions: any[];
}> {
  const [bills, parties, skipMainGroups, skipSubGroups, skipItems, conversions] = await Promise.all([
    getBills(),
    getParties(),
    getSkipMainGroups(),
    getSkipSubGroups(),
    getSkipItems(),
    getConversions()
  ]);
  return { bills, parties, skipMainGroups, skipSubGroups, skipItems, conversions };
}

export async function importData(data: { bills?: any[]; parties?: any[] }): Promise<void> {
  await dbPost('/api/db/import', data);
}
