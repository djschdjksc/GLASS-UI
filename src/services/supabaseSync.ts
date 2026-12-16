import { supabase, getUserProfile, billRecordToSupabase, supabaseToBillRecord } from './supabaseClient';
import { localDb } from './db/localDb';
import type { BillRecord } from './db/schema';
import { macAudio } from '../utils/macAudio';

export interface BillChangeLog {
  id: string;
  bill_id: string;
  bill_token: string;
  user_name: string;
  change_type: string;
  field_name: string;
  old_value: string;
  new_value: string;
  changed_at: string;
}

export interface OnlineUserPresence {
  id: string;
  name: string;
  username?: string;
  role?: string;
  avatar: string;
  onlineAt: number;
}

type SyncNotificationCallback = (msg: { title: string; body: string; type: 'bill' | 'chat' | 'info' }) => void;
let notificationCallback: SyncNotificationCallback | null = null;

export const setSyncNotificationListener = (cb: SyncNotificationCallback) => {
  notificationCallback = cb;
};

const DESKTOP_LAST_SYNC_KEY = 'glass_desktop_bills_last_sync_iso';
const PENDING_CLOUD_BILLS_KEY = 'glass_pending_cloud_bills_v1';
const PENDING_CLOUD_MASTER_KEY = 'glass_pending_cloud_master_v1';

class SupabaseSyncService {
  private isInitialized = false;
  private channel: any = null;
  private presenceChannel: any = null;
  private onlineUsers: OnlineUserPresence[] = [];
  private presenceListeners = new Set<(users: OnlineUserPresence[]) => void>();

  public getOnlineUsers(): OnlineUserPresence[] {
    return this.onlineUsers;
  }

  public subscribeOnlineUsers(cb: (users: OnlineUserPresence[]) => void): () => void {
    this.presenceListeners.add(cb);
    cb(this.onlineUsers);
    return () => {
      this.presenceListeners.delete(cb);
    };
  }

  private notifyPresenceListeners() {
    this.presenceListeners.forEach((cb) => {
      try {
        cb(this.onlineUsers);
      } catch {}
    });
  }

  private getCurrentPresencePayload(): OnlineUserPresence {
    const profile = getUserProfile();
    let authUser: any = null;
    try {
      const raw = localStorage.getItem('glass_desktop_auth_user_v1');
      if (raw) authUser = JSON.parse(raw);
    } catch {}
    const id = String(authUser?.id || authUser?.username || profile.name || 'user');
    return {
      id,
      name: authUser?.full_name || profile.name || 'User',
      username: authUser?.username || '',
      role: authUser?.role || profile.role || 'Staff',
      avatar: profile.avatar || `/avatars/${profile.avatarId || 1}.webp`,
      onlineAt: Date.now()
    };
  }

  public async trackCurrentPresence(): Promise<void> {
    if (!this.presenceChannel) return;
    try {
      if (!localStorage.getItem('glass_desktop_auth_user_v1')) return;
      await this.presenceChannel.track(this.getCurrentPresencePayload());
    } catch {}
  }

  private broadcastMasterChange(table: string) {
    try {
      if (!this.channel) return;
      this.channel.send({
        type: 'broadcast',
        event: 'master_sync',
        payload: { table, ts: Date.now() }
      });
    } catch {}
  }

  private queuePendingBill(row: any) {
    try {
      const existing: any[] = JSON.parse(localStorage.getItem(PENDING_CLOUD_BILLS_KEY) || '[]');
      const filtered = existing.filter((r) => r.id !== row.id);
      filtered.push(row);
      localStorage.setItem(PENDING_CLOUD_BILLS_KEY, JSON.stringify(filtered));
    } catch {}
  }

  public async flushPendingBills(): Promise<void> {
    try {
      const pending: any[] = JSON.parse(localStorage.getItem(PENDING_CLOUD_BILLS_KEY) || '[]');
      if (!pending.length) return;
      const { error } = await supabase.from('bills').upsert(pending);
      if (!error) {
        localStorage.removeItem(PENDING_CLOUD_BILLS_KEY);
      }
    } catch {}
  }

  private updateLastSyncIso(iso?: string) {
    if (!iso) return;
    const prev = localStorage.getItem(DESKTOP_LAST_SYNC_KEY) || '';
    if (!prev || iso > prev) {
      localStorage.setItem(DESKTOP_LAST_SYNC_KEY, iso);
    }
  }

  public async init() {
    if (this.isInitialized) return;
    this.isInitialized = true;

    try {
      // 0. Wait for local IndexedDB cache warm-up so UI renders instantaneously
      await localDb.waitForCache();

      // 1. Flush any offline queued bills & master operations + Initial Cloud Pull & Local Merge
      await Promise.all([this.flushPendingBills(), this.flushPendingMasterOps()]);
      const shouldForceFullBills = localDb.getBills().length === 0;
      await Promise.all([
        this.pullAllCloudBills(shouldForceFullBills),
        this.pullAllMasterTables()
      ]);
      window.addEventListener('online', () => {
        this.flushPendingBills();
        this.flushPendingMasterOps();
      });

      // 2. Realtime Subscription to 'bills', 'parties', 'stock_vouchers', 'party_receipts', 'conversions'
      this.channel = supabase
        .channel('public:glass_all_tables')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'bills' },
          async (payload: any) => {
            const currentUser = getUserProfile();
            const { eventType, new: newRow, old: oldRow } = payload;

            if (eventType === 'DELETE') {
              if (oldRow && oldRow.id) {
                await localDb.deleteBill(oldRow.id, false);
              }
              return;
            }

            if (newRow && newRow.id) {
              const incomingBill = supabaseToBillRecord(newRow);

              // Don't toast for edits made by this exact user
              const isMine = newRow.last_modified_by === currentUser.name;

              // Always apply to local database so local cache is 100% updated
              await localDb.applyRemoteDelta({ bills: [incomingBill] });
              if (newRow.updated_at) this.updateLastSyncIso(newRow.updated_at);

              if (!isMine) {
                try {
                  macAudio.playSuccess();
                } catch {}

                const action = eventType === 'INSERT' ? 'Naya Bill Aaya' : 'Bill Update Hua';
                const toastMsg = `${action}: Token #${incomingBill.token} (${incomingBill.party}) from ${newRow.last_modified_by || 'User'}`;
                
                if (notificationCallback) {
                  notificationCallback({
                    title: action,
                    body: toastMsg,
                    type: 'bill'
                  });
                }

                // Dispatch global event for UI components to listen to
                window.dispatchEvent(new CustomEvent('cloud_bill_received', { detail: incomingBill }));
              }
            }
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'parties' },
          async (payload: any) => {
            const { eventType, new: newRow, old: oldRow } = payload;
            if (eventType === 'DELETE' && oldRow?.id) {
              await localDb.deleteParty(oldRow.id, false);
              return;
            }
            if (newRow?.id) {
              await localDb.applyRemoteDelta({
                parties: [{
                  id: newRow.id,
                  name: newRow.name || '',
                  contact: newRow.phone || '',
                  phone: newRow.phone || '',
                  city: newRow.station || '',
                  station: newRow.station || '',
                  district: newRow.district || '',
                  state: newRow.state_name || '',
                  pincode: newRow.pincode || '',
                  balance: Number(newRow.balance || 0),
                  limit: Number(newRow.party_limit || 500000),
                  gstin: newRow.gstin || '',
                  updatedAt: Number(newRow.updated_at || Date.now()),
                  synced: true
                }]
              });
            }
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'stock_vouchers' },
          () => {
            this.pullStockVouchers();
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'party_receipts' },
          () => {
            window.dispatchEvent(new CustomEvent('cloud_receipts_updated'));
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'conversions' },
          () => {
            this.pullConversions(true);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'control_groups' },
          () => {
            this.pullControlGroups(true);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'bill_item_names' },
          () => {
            this.pullBillItemNames(true);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'skip_main_groups' },
          () => {
            this.pullSkipItems(true);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'skip_sub_groups' },
          () => {
            this.pullSkipItems(true);
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'skip_items' },
          () => {
            this.pullSkipItems(true);
          }
        )
        .on(
          'broadcast',
          { event: 'master_sync' },
          ({ payload }: any) => {
            const tbl = payload?.table;
            if (tbl === 'skip_items' || tbl === 'skip_sub_groups' || tbl === 'skip_main_groups') {
              this.pullSkipItems(true);
            } else if (tbl === 'conversions') {
              this.pullConversions(true);
            } else if (tbl === 'control_groups') {
              this.pullControlGroups(true);
            } else if (tbl === 'bill_item_names') {
              this.pullBillItemNames(true);
            } else if (tbl === 'parties') {
              this.pullParties();
            } else if (tbl === 'stock_vouchers') {
              this.pullStockVouchers();
            }
          }
        )
        .subscribe();

      // 3. Realtime Presence for Online Users DP Strip in Bill UI
      const currentPresence = this.getCurrentPresencePayload();
      this.presenceChannel = supabase.channel('glass_online_users_presence', {
        config: { presence: { key: currentPresence.id } }
      });

      this.presenceChannel
        .on('presence', { event: 'sync' }, () => {
          try {
            const state = this.presenceChannel.presenceState() as Record<string, any[]>;
            const list: OnlineUserPresence[] = [];
            Object.entries(state || {}).forEach(([key, metas]) => {
              if (Array.isArray(metas) && metas.length > 0) {
                const latest = metas[metas.length - 1];
                list.push({
                  id: String(latest?.id || key),
                  name: String(latest?.name || 'User'),
                  username: latest?.username ? String(latest.username) : '',
                  role: latest?.role ? String(latest.role) : '',
                  avatar: String(latest?.avatar || '/avatars/1.webp'),
                  onlineAt: Number(latest?.onlineAt || Date.now())
                });
              }
            });
            list.sort((a, b) => a.name.localeCompare(b.name));
            this.onlineUsers = list;
            this.notifyPresenceListeners();
          } catch {}
        })
        .subscribe(async (status: string) => {
          if (status === 'SUBSCRIBED') {
            await this.trackCurrentPresence();
          }
        });

      window.addEventListener('storage', () => {
        this.trackCurrentPresence();
      });
      window.addEventListener('desktop_auth_logout', () => {
        try {
          this.presenceChannel?.untrack();
        } catch {}
      });
    } catch (err) {
      console.warn('Supabase realtime init notice:', err);
    }
  }

  // Incremental Delta Pull: only fetch bills updated since last_sync_iso (supports 10,000+ rows)
  public async pullAllCloudBills(forceFull = false): Promise<number> {
    try {
      const effectiveForceFull = forceFull || localDb.getBills().length === 0;
      const lastSyncIso = effectiveForceFull ? '' : (localStorage.getItem(DESKTOP_LAST_SYNC_KEY) || '');
      const PAGE_SIZE = 500;
      let offset = 0;
      let totalApplied = 0;
      let newestIso = lastSyncIso;

      while (true) {
        let query = supabase
          .from('bills')
          .select('*')
          .order('updated_at', { ascending: true })
          .range(offset, offset + PAGE_SIZE - 1);

        if (lastSyncIso) {
          query = query.gt('updated_at', lastSyncIso);
        }

        const { data, error } = await query;
        if (error) {
          console.warn('Error fetching cloud bills delta:', error.message);
          break;
        }
        if (!data || data.length === 0) break;

        const records = data.map(supabaseToBillRecord);
        await localDb.applyRemoteDelta({ bills: records });
        totalApplied += records.length;

        const batchLastIso = data[data.length - 1]?.updated_at;
        if (batchLastIso && (!newestIso || batchLastIso > newestIso)) {
          newestIso = batchLastIso;
        }

        if (data.length < PAGE_SIZE) break;
        offset += PAGE_SIZE;
      }

      if (newestIso) {
        this.updateLastSyncIso(newestIso);
      }

      // If cloud DB was cleared (0 bills) and no offline bills are queued, clear stale local cache automatically
      const hasPending = Boolean(localStorage.getItem(PENDING_CLOUD_BILLS_KEY));
      if (!hasPending && localDb.getBills().length > 0) {
        const { count, error: countErr } = await supabase
          .from('bills')
          .select('id', { count: 'exact', head: true });
        if (!countErr && count === 0) {
          await localDb.clearLocalBillsCache();
        }
      }

      return totalApplied;
    } catch (e) {
      console.warn('Failed cloud bill delta sync:', e);
      return 0;
    }
  }

  // 0ms Optimistic Save: Local Cache First, Cloud Sync & Audit in Background
  public async saveAndSyncBill(bill: BillRecord, previousBill?: BillRecord): Promise<BillRecord> {
    const user = getUserProfile();
    const userName = user.name || 'User';

    // 1. Instantly save locally (0ms — UI never waits on network)
    await localDb.saveBill(bill, false);

    // 2. Background Push to Cloud (non-blocking)
    const row = billRecordToSupabase(bill, userName);
    if (!previousBill) {
      (row as any).created_by = userName;
    }

    void (async () => {
      try {
        const { error } = await supabase.from('bills').upsert(row);
        if (error) {
          console.warn('Supabase push queued for retry:', error.message);
          this.queuePendingBill(row);
        } else {
          await this.auditBillChanges(bill, previousBill, userName);
        }
      } catch (err: any) {
        console.warn('Cloud bill sync queued offline:', err);
        this.queuePendingBill(row);
      }
    })();

    return bill;
  }

  // 0ms Optimistic Delete: Local Cache First, Cloud Delete & Audit in Background
  public async deleteBill(id: string): Promise<void> {
    const existing = localDb.getBills().find((b) => b.id === id);
    await localDb.deleteBill(id, false);
    void (async () => {
      try {
        await supabase.from('bills').delete().eq('id', id);
        await this.logActivity({
          billId: id,
          billToken: String(existing?.token || id),
          changeType: 'DELETE',
          fieldName: 'Bill Deleted',
          oldValue: existing ? `${existing.party} (₹${existing.total || 0})` : id,
          newValue: 'Deleted'
        });
      } catch (e) {
        console.warn('Failed to delete bill from cloud:', e);
      }
    })();
  }

  // Compare previousBill with new bill and log every single cell change
  private async auditBillChanges(current: BillRecord, prev?: BillRecord, userName = 'User') {
    const changes: {
      bill_id: string;
      bill_token: string;
      user_name: string;
      change_type: string;
      field_name: string;
      old_value: string;
      new_value: string;
    }[] = [];

    const billId = current.id;
    const token = String(current.token);

    if (!prev) {
      changes.push({
        bill_id: billId,
        bill_token: token,
        user_name: userName,
        change_type: 'CREATE',
        field_name: 'Bill Created',
        old_value: '-',
        new_value: `Total ₹${current.total} (${current.party})`
      });
    } else {
      // Header changes
      if (prev.party !== current.party) {
        changes.push({
          bill_id: billId,
          bill_token: token,
          user_name: userName,
          change_type: 'CELL_EDIT',
          field_name: 'Party Name',
          old_value: prev.party || '-',
          new_value: current.party || '-'
        });
      }
      if (prev.docType !== current.docType) {
        changes.push({
          bill_id: billId,
          bill_token: token,
          user_name: userName,
          change_type: 'CELL_EDIT',
          field_name: 'Doc Type',
          old_value: prev.docType || '-',
          new_value: current.docType || '-'
        });
      }
      if (prev.vehicle !== current.vehicle) {
        changes.push({
          bill_id: billId,
          bill_token: token,
          user_name: userName,
          change_type: 'CELL_EDIT',
          field_name: 'Vehicle No',
          old_value: prev.vehicle || '-',
          new_value: current.vehicle || '-'
        });
      }
      if (prev.date !== current.date) {
        changes.push({
          bill_id: billId,
          bill_token: token,
          user_name: userName,
          change_type: 'CELL_EDIT',
          field_name: 'Bill Date',
          old_value: prev.date || '-',
          new_value: current.date || '-'
        });
      }
      if (prev.total !== current.total) {
        changes.push({
          bill_id: billId,
          bill_token: token,
          user_name: userName,
          change_type: 'CELL_EDIT',
          field_name: 'Grand Total',
          old_value: `₹${prev.total}`,
          new_value: `₹${current.total}`
        });
      }

      // Check Raw Items changes
      const maxRaw = Math.max(prev.rawItems?.length || 0, current.rawItems?.length || 0);
      for (let i = 0; i < maxRaw; i++) {
        const pR = prev.rawItems?.[i];
        const cR = current.rawItems?.[i];
        if (!pR && cR && (cR.name || cR.qty)) {
          changes.push({
            bill_id: billId,
            bill_token: token,
            user_name: userName,
            change_type: 'ITEM_ADDED',
            field_name: `Raw Row #${i + 1}`,
            old_value: 'Empty',
            new_value: `${cR.name} (Qty: ${cR.qty})`
          });
        } else if (pR && !cR) {
          changes.push({
            bill_id: billId,
            bill_token: token,
            user_name: userName,
            change_type: 'ITEM_REMOVED',
            field_name: `Raw Row #${i + 1}`,
            old_value: `${pR.name} (Qty: ${pR.qty})`,
            new_value: 'Deleted'
          });
        } else if (pR && cR) {
          if (pR.name !== cR.name) {
            changes.push({
              bill_id: billId,
              bill_token: token,
              user_name: userName,
              change_type: 'CELL_EDIT',
              field_name: `Raw #${i + 1} Name`,
              old_value: pR.name,
              new_value: cR.name
            });
          }
          if (Number(pR.qty) !== Number(cR.qty)) {
            changes.push({
              bill_id: billId,
              bill_token: token,
              user_name: userName,
              change_type: 'CELL_EDIT',
              field_name: `Raw #${i + 1} (${cR.name}) Qty`,
              old_value: String(pR.qty),
              new_value: String(cR.qty)
            });
          }
          if (Number(pR.uCap) !== Number(cR.uCap)) {
            changes.push({
              bill_id: billId,
              bill_token: token,
              user_name: userName,
              change_type: 'CELL_EDIT',
              field_name: `Raw #${i + 1} U-Cap`,
              old_value: String(pR.uCap),
              new_value: String(cR.uCap)
            });
          }
          if (Number(pR.lCap) !== Number(cR.lCap)) {
            changes.push({
              bill_id: billId,
              bill_token: token,
              user_name: userName,
              change_type: 'CELL_EDIT',
              field_name: `Raw #${i + 1} L-Cap`,
              old_value: String(pR.lCap),
              new_value: String(cR.lCap)
            });
          }
        }
      }

      // Check Finished / Mould Items changes
      const maxMould = Math.max(prev.finishedItems?.length || 0, current.finishedItems?.length || 0);
      for (let i = 0; i < maxMould; i++) {
        const pF = prev.finishedItems?.[i];
        const cF = current.finishedItems?.[i];
        if (!pF && cF && (cF.mould || cF.qty)) {
          changes.push({
            bill_id: billId,
            bill_token: token,
            user_name: userName,
            change_type: 'ITEM_ADDED',
            field_name: `Mould Row #${i + 1}`,
            old_value: 'Empty',
            new_value: `${cF.mould} (Qty: ${cF.qty}, Rate: ₹${cF.price})`
          });
        } else if (pF && !cF) {
          changes.push({
            bill_id: billId,
            bill_token: token,
            user_name: userName,
            change_type: 'ITEM_REMOVED',
            field_name: `Mould Row #${i + 1}`,
            old_value: `${pF.mould} (Qty: ${pF.qty})`,
            new_value: 'Deleted'
          });
        } else if (pF && cF) {
          if (pF.mould !== cF.mould) {
            changes.push({
              bill_id: billId,
              bill_token: token,
              user_name: userName,
              change_type: 'CELL_EDIT',
              field_name: `Mould #${i + 1} Name`,
              old_value: pF.mould,
              new_value: cF.mould
            });
          }
          if (Number(pF.qty) !== Number(cF.qty)) {
            changes.push({
              bill_id: billId,
              bill_token: token,
              user_name: userName,
              change_type: 'CELL_EDIT',
              field_name: `Mould #${i + 1} (${cF.mould}) Qty`,
              old_value: String(pF.qty),
              new_value: String(cF.qty)
            });
          }
          if (Number(pF.price) !== Number(cF.price)) {
            changes.push({
              bill_id: billId,
              bill_token: token,
              user_name: userName,
              change_type: 'CELL_EDIT',
              field_name: `Mould #${i + 1} (${cF.mould}) Rate/Price`,
              old_value: `₹${pF.price}`,
              new_value: `₹${cF.price}`
            });
          }
        }
      }
    }

    if (changes.length > 0) {
      try {
        await supabase.from('bill_change_logs').insert(changes);
        await this.pruneOldAuditLogs();
      } catch (e) {
        console.warn('Failed to insert audit change logs:', e);
      }
    }
  }

  // Keep ONLY latest 50 logs AND delete logs older than 24 hours
  public async pruneOldAuditLogs(): Promise<void> {
    try {
      const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      await supabase.from('bill_change_logs').delete().lt('changed_at', cutoffIso);

      const { data: excess } = await supabase
        .from('bill_change_logs')
        .select('id')
        .order('changed_at', { ascending: false })
        .range(50, 500);
      if (excess && excess.length > 0) {
        await supabase.from('bill_change_logs').delete().in('id', excess.map((r: any) => r.id));
      }
    } catch {}
  }

  public async logActivity(params: {
    billId: string;
    billToken: string;
    changeType: string;
    fieldName: string;
    oldValue?: string;
    newValue?: string;
  }): Promise<void> {
    try {
      const user = getUserProfile();
      await supabase.from('bill_change_logs').insert({
        bill_id: params.billId,
        bill_token: params.billToken,
        user_name: user.name || 'User',
        change_type: params.changeType,
        field_name: params.fieldName,
        old_value: params.oldValue ?? '-',
        new_value: params.newValue ?? '-'
      });
      await this.pruneOldAuditLogs();
    } catch {}
  }

  // Fetch all recent activity across the software (latest 50 within last 24h)
  public async getAllRecentAuditHistory(limit = 50): Promise<BillChangeLog[]> {
    try {
      const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await supabase
        .from('bill_change_logs')
        .select('*')
        .gte('changed_at', cutoffIso)
        .order('changed_at', { ascending: false })
        .limit(limit);

      if (error) return [];
      return data || [];
    } catch {
      return [];
    }
  }

  // Fetch change history for a given bill
  public async getBillAuditHistory(billId: string): Promise<BillChangeLog[]> {
    try {
      const { data, error } = await supabase
        .from('bill_change_logs')
        .select('*')
        .eq('bill_id', billId)
        .order('changed_at', { ascending: false });

      if (error) {
        console.error('Error fetching bill change logs:', error);
        return [];
      }
      return data || [];
    } catch {
      return [];
    }
  }

  // =========================================================================
  // MULTI-USER MASTER DATA & VOUCHERS REALTIME SYNC
  // =========================================================================
  public async pullAllMasterTables(): Promise<void> {
    await Promise.allSettled([
      this.pullParties(),
      this.pullStockVouchers(),
      this.pullConversions(),
      this.pullControlGroups(),
      this.pullBillItemNames(),
      this.pullSkipItems()
    ]);
  }

  public async pullParties(): Promise<void> {
    try {
      const PAGE = 1000;
      let offset = 0;
      const all: any[] = [];
      while (true) {
        const { data, error } = await supabase
          .from('parties')
          .select('*')
          .range(offset, offset + PAGE - 1);
        if (error || !data || data.length === 0) break;
        all.push(...data);
        if (data.length < PAGE) break;
        offset += PAGE;
      }
      if (all.length > 0) {
        await localDb.applyRemoteDelta({
          parties: all.map((p) => ({
            id: p.id,
            name: p.name || '',
            contact: p.phone || '',
            phone: p.phone || '',
            city: p.station || '',
            station: p.station || '',
            district: p.district || '',
            state: p.state_name || '',
            pincode: p.pincode || '',
            balance: Number(p.balance || 0),
            limit: Number(p.party_limit || 500000),
            gstin: p.gstin || '',
            updatedAt: Number(p.updated_at || Date.now()),
            synced: true
          }))
        });
      }
    } catch {}
  }

  public async pushParty(party: any): Promise<void> {
    try {
      await supabase.from('parties').upsert({
        id: party.id,
        name: party.name || '',
        phone: party.phone || '',
        station: party.station || '',
        district: party.district || '',
        state_name: party.state || '',
        pincode: party.pincode || '',
        balance: Number(party.balance || 0),
        party_limit: Number(party.limit || 500000),
        gstin: party.gstin || '',
        updated_at: Number(party.updatedAt || Date.now())
      });
    } catch {}
  }

  public async removeParty(id: string): Promise<void> {
    try {
      await supabase.from('parties').delete().eq('id', id);
    } catch {}
  }

  public async pullStockVouchers(): Promise<void> {
    try {
      const { data, error } = await supabase
        .from('stock_vouchers')
        .select('*')
        .order('id', { ascending: false })
        .limit(1000);
      if (!error && Array.isArray(data) && data.length > 0) {
        const mapped = data.map((v: any) => ({
          id: v.id,
          voucherNo: v.voucher_no,
          date: v.date,
          partyName: v.party_name || '',
          remarks: v.remarks || '',
          items: Array.isArray(v.items) ? v.items : [],
          dynamicCols: Array.isArray(v.dynamic_cols) ? v.dynamic_cols : [],
          createdAt: Number(v.created_at || Date.now()),
          updatedAt: Number(v.updated_at || Date.now())
        }));
        localStorage.setItem('modern_stock_vouchers', JSON.stringify(mapped));
        window.dispatchEvent(new CustomEvent('cloud_vouchers_updated', { detail: mapped }));
      }
    } catch {}
  }

  public async pushStockVoucher(v: any): Promise<void> {
    try {
      await supabase.from('stock_vouchers').upsert({
        id: Number(v.id),
        voucher_no: String(v.voucherNo || ''),
        date: String(v.date || ''),
        party_name: String(v.partyName || ''),
        remarks: String(v.remarks || ''),
        items: v.items || [],
        dynamic_cols: v.dynamicCols || [],
        created_at: Number(v.createdAt || Date.now()),
        updated_at: Number(v.updatedAt || Date.now())
      });
      await this.logActivity({
        billId: `VOUCHER-${v.id}`,
        billToken: String(v.voucherNo || `VOUCHER-${v.id}`),
        changeType: 'VOUCHER_SAVE',
        fieldName: 'Stock Voucher Saved',
        oldValue: '-',
        newValue: `${(v.items || []).length} items (${v.date || ''})`
      });
    } catch {}
  }

  public async removeStockVoucher(id: number): Promise<void> {
    try {
      await supabase.from('stock_vouchers').delete().eq('id', id);
      await this.logActivity({
        billId: `VOUCHER-${id}`,
        billToken: `VOUCHER-${id}`,
        changeType: 'VOUCHER_DELETE',
        fieldName: 'Stock Voucher Deleted',
        oldValue: `Voucher #${id}`,
        newValue: 'Deleted'
      });
    } catch {}
  }

  public async pushReceipt(r: { id: string; party: string; amount: number; receipt_date: string; remarks?: string }): Promise<void> {
    try {
      await supabase.from('party_receipts').upsert({
        id: r.id,
        party: r.party,
        amount: Number(r.amount || 0),
        receipt_date: r.receipt_date,
        remarks: r.remarks || 'Payment Received',
        created_at: Date.now()
      });
      await this.logActivity({
        billId: r.id,
        billToken: 'RECEIPT',
        changeType: 'RECEIPT_CREATE',
        fieldName: `Receipt (${r.party})`,
        oldValue: '-',
        newValue: `₹${r.amount} (${r.receipt_date})`
      });
    } catch {}
  }

  public async removeReceipt(id: string): Promise<void> {
    try {
      await supabase.from('party_receipts').delete().eq('id', id);
      await this.logActivity({
        billId: id,
        billToken: 'RECEIPT',
        changeType: 'RECEIPT_DELETE',
        fieldName: 'Receipt Deleted',
        oldValue: id,
        newValue: 'Deleted'
      });
    } catch {}
  }

  public async pullConversions(allowEmpty = false): Promise<void> {
    try {
      const { data, error } = await supabase.from('conversions').select('*').limit(5000);
      if (!error && Array.isArray(data) && (data.length > 0 || allowEmpty)) {
        const mapped = data.map((c: any) => ({
          id: c.id,
          shortcut: c.shortcut,
          conversion: c.conversion,
          size: c.size || '',
          uCap: c.u_cap || '0',
          lCap: c.l_cap || '0',
          multiplication: Number(c.multiplication ?? 1),
          color: c.color || '#000000',
          boxSize: Number(c.box_size ?? 1),
          weightPerPcs: Number(c.weight_per_pcs ?? 0),
          minRate: Number(c.min_rate ?? 0),
          maxRate: Number(c.max_rate ?? 0),
          realItemName: c.real_item_name || '',
          groupName: c.group_name || ''
        }));
        localStorage.setItem('billapp_conversions', JSON.stringify(mapped));
        try {
          const { syncMasterCacheToLocalSqlite } = await import('./db/sqliteDb');
          await syncMasterCacheToLocalSqlite('conversions', mapped);
        } catch {}
        window.dispatchEvent(new CustomEvent('cloud_conversions_updated', { detail: mapped }));
        window.dispatchEvent(new CustomEvent('billapp_conversions_updated', { detail: mapped }));
      }
    } catch {}
  }

  public async pullControlGroups(allowEmpty = false): Promise<void> {
    try {
      const { data, error } = await supabase
        .from('control_groups')
        .select('*')
        .order('sort_order', { ascending: true })
        .limit(5000);
      if (!error && Array.isArray(data) && (data.length > 0 || allowEmpty)) {
        const mapped = data.map((g: any) => ({
          id: String(g.id),
          groupName: g.group_name || '',
          groupIndex: g.group_index || '',
          weightPerPc: Number(g.weight_per_pc ?? 0),
          pcsPerBox: Number(g.pcs_per_box ?? 1),
          multiplication: Number(g.multiplication ?? 1),
          realItemName: g.real_item_name || '',
          skipEq: Boolean(g.skip_eq),
          chainParent: g.chain_parent || 'NONE',
          sortOrder: Number(g.sort_order ?? 0)
        }));
        localStorage.setItem('billapp_control_groups', JSON.stringify(mapped));
        try {
          const { syncMasterCacheToLocalSqlite } = await import('./db/sqliteDb');
          await syncMasterCacheToLocalSqlite('control_groups', mapped);
        } catch {}
        window.dispatchEvent(new CustomEvent('billapp_control_groups_updated', { detail: mapped }));
      }
    } catch {}
  }

  public async pullBillItemNames(allowEmpty = false): Promise<void> {
    try {
      const { data, error } = await supabase.from('bill_item_names').select('*').limit(5000);
      if (!error && Array.isArray(data) && (data.length > 0 || allowEmpty)) {
        const mapped = data.map((b: any) => ({
          id: String(b.id),
          groupName: b.group_name || '',
          itemName: b.item_name || '',
          value: b.value || '',
          // Keep compatibility fields used by BillItemNameTab / ControlPanelView
          shortCode: b.item_name || '',
          printName: b.value || '',
          category: b.group_name || 'GENERAL'
        }));
        localStorage.setItem('billapp_bill_maps', JSON.stringify(mapped));
        try {
          const { syncMasterCacheToLocalSqlite } = await import('./db/sqliteDb');
          await syncMasterCacheToLocalSqlite('bill_item_names', mapped);
        } catch {}
        window.dispatchEvent(new CustomEvent('billapp_bill_maps_updated', { detail: mapped }));
      }
    } catch {}
  }

  public async pullSkipItems(allowEmpty = false): Promise<void> {
    try {
      const [mainRes, subRes, itemRes] = await Promise.all([
        supabase.from('skip_main_groups').select('*').limit(1000),
        supabase.from('skip_sub_groups').select('*').limit(2000),
        supabase.from('skip_items').select('*').limit(5000)
      ]);
      const hasMain = !mainRes.error && Array.isArray(mainRes.data) && (mainRes.data.length > 0 || allowEmpty);
      const hasSub = !subRes.error && Array.isArray(subRes.data) && (subRes.data.length > 0 || allowEmpty);
      const hasItems = !itemRes.error && Array.isArray(itemRes.data) && (itemRes.data.length > 0 || allowEmpty);

      if (hasMain) {
        const mappedMain = mainRes.data!.map((m: any) => ({
          id: String(m.id),
          name: m.name || ''
        }));
        localStorage.setItem('billapp_skip_main_groups', JSON.stringify(mappedMain));
        try {
          const { syncMasterCacheToLocalSqlite } = await import('./db/sqliteDb');
          await syncMasterCacheToLocalSqlite('skip_main_groups', mappedMain);
        } catch {}
      }

      if (hasSub) {
        const mappedSub = subRes.data!.map((s: any) => ({
          id: String(s.id),
          mainGroupId: s.main_group_id || '',
          mainGroup: s.main_group || 'General',
          groupName: s.group_name || '',
          sumColumn: s.sum_column || 'QTY'
        }));
        localStorage.setItem('billapp_skip_sub_groups', JSON.stringify(mappedSub));
        try {
          const { syncMasterCacheToLocalSqlite } = await import('./db/sqliteDb');
          await syncMasterCacheToLocalSqlite('skip_sub_groups', mappedSub);
        } catch {}
      }

      if (hasItems) {
        const mappedItems = itemRes.data!.map((it: any) => ({
          id: String(it.id),
          subGroupId: it.sub_group_id || '',
          mainGroup: it.main_group || 'General',
          groupName: it.group_name || '',
          itemPrefix: it.item_prefix || ''
        }));
        localStorage.setItem('billapp_skip_items', JSON.stringify(mappedItems));
        try {
          const { syncMasterCacheToLocalSqlite } = await import('./db/sqliteDb');
          await syncMasterCacheToLocalSqlite('skip_items', mappedItems);
        } catch {}
      }

      if (hasMain || hasSub || hasItems) {
        window.dispatchEvent(new CustomEvent('billapp_skip_items_updated'));
      }
    } catch {}
  }

  private queueMasterOp(op: { type: 'upsert' | 'bulk' | 'delete' | 'deleteIn'; table: string; payload: any }) {
    try {
      const existing: any[] = JSON.parse(localStorage.getItem(PENDING_CLOUD_MASTER_KEY) || '[]');
      existing.push({ ...op, ts: Date.now() });
      localStorage.setItem(PENDING_CLOUD_MASTER_KEY, JSON.stringify(existing));
    } catch {}
  }

  public async flushPendingMasterOps(): Promise<void> {
    try {
      const pending: any[] = JSON.parse(localStorage.getItem(PENDING_CLOUD_MASTER_KEY) || '[]');
      if (!pending.length) return;
      const remaining: any[] = [];
      for (const op of pending) {
        try {
          if (op.type === 'upsert') {
            const { error } = await (supabase.from(op.table) as any).upsert(op.payload);
            if (error) remaining.push(op);
          } else if (op.type === 'bulk') {
            const rows = op.payload as Record<string, any>[];
            let failed = false;
            for (let i = 0; i < rows.length; i += 100) {
              const { error } = await (supabase.from(op.table) as any).upsert(rows.slice(i, i + 100));
              if (error) { failed = true; break; }
            }
            if (failed) remaining.push(op);
          } else if (op.type === 'delete') {
            const { error } = await (supabase.from(op.table) as any).delete().eq(op.payload.idCol || 'id', op.payload.id);
            if (error) remaining.push(op);
          } else if (op.type === 'deleteIn') {
            const { error } = await (supabase.from(op.table) as any).delete().in(op.payload.col, op.payload.values);
            if (error) remaining.push(op);
          }
        } catch {
          remaining.push(op);
        }
      }
      if (remaining.length === 0) {
        localStorage.removeItem(PENDING_CLOUD_MASTER_KEY);
      } else {
        localStorage.setItem(PENDING_CLOUD_MASTER_KEY, JSON.stringify(remaining));
      }
    } catch {}
  }

  public async pushTableRow(table: string, row: Record<string, any>): Promise<void> {
    try {
      const { error } = await supabase.from(table).upsert(row);
      if (error) throw error;
      this.broadcastMasterChange(table);
    } catch {
      this.queueMasterOp({ type: 'upsert', table, payload: row });
    }
  }

  public async pushTableBulk(table: string, rows: Record<string, any>[]): Promise<void> {
    if (!rows.length) return;
    try {
      for (let i = 0; i < rows.length; i += 100) {
        const { error } = await supabase.from(table).upsert(rows.slice(i, i + 100));
        if (error) throw error;
      }
      this.broadcastMasterChange(table);
    } catch {
      this.queueMasterOp({ type: 'bulk', table, payload: rows });
    }
  }

  public async deleteTableRow(table: string, id: string, idCol = 'id'): Promise<void> {
    try {
      const { error } = await supabase.from(table).delete().eq(idCol, id);
      if (error) throw error;
      this.broadcastMasterChange(table);
    } catch {
      this.queueMasterOp({ type: 'delete', table, payload: { id, idCol } });
    }
  }

  public async replaceTableBulk(
    table: string,
    rows: Record<string, any>[],
    filterCol?: string,
    filterValues?: string[]
  ): Promise<void> {
    try {
      if (filterCol && filterValues && filterValues.length > 0) {
        const { error: delErr } = await supabase.from(table).delete().in(filterCol, filterValues);
        if (delErr) throw delErr;
      } else if (!filterCol) {
        // Full replace: delete all existing rows where id is not null
        const { error: delErr } = await supabase.from(table).delete().neq('id', '__never__');
        if (delErr) throw delErr;
      }
      if (rows.length > 0) {
        await this.pushTableBulk(table, rows);
      } else {
        this.broadcastMasterChange(table);
      }
    } catch {
      if (filterCol && filterValues && filterValues.length > 0) {
        this.queueMasterOp({ type: 'deleteIn', table, payload: { col: filterCol, values: filterValues } });
      }
      if (rows.length > 0) {
        this.queueMasterOp({ type: 'bulk', table, payload: rows });
      }
    }
  }
}

export const supabaseSyncService = new SupabaseSyncService();
