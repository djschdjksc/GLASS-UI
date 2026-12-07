import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Package,
  ShoppingBag,
  User,
  Search,
  RefreshCw,
  LogOut,
  Plus,
  X,
  CheckCircle2,
  Lock,
  Sparkles,
  Wifi,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Share2,
  ArrowUpDown,
  FileText
} from 'lucide-react';
import { supabase, type MobileBill, type MobileUser } from './lib/supabase';
import {
  deleteCachedBill,
  getAllCachedBills,
  getAllCachedConversions,
  getAllCachedParties,
  getAllCachedVouchers,
  getMeta,
  putBillsBatch,
  putConversionsBatch,
  putPartiesBatch,
  putVouchersBatch,
  setMeta
} from './lib/cacheDb';

const STOCK_PAGE_SIZE = 30;
const ORDER_PAGE_SIZE = 25;
const VOUCHER_PAGE_SIZE = 25;

const AUTH_STORAGE_KEY = 'glass_mobile_auth_v2';

type TabKey = 'stock' | 'orders' | 'vouchers' | 'profile';
type StockFilter = 'ALL' | 'FREE' | 'ORDERED' | 'ALERT';
type StockSort = 'NAME' | 'ORDER' | 'BAL';
type VoucherTypeFilter = 'ALL' | 'SALE' | 'PURCHASE' | 'SALE_RETURN' | 'ORDER';

function classifyVoucherType(docType?: string): Exclude<VoucherTypeFilter, 'ALL'> {
  const doc = (docType || 'SALE BILL').toUpperCase();
  if (doc.includes('RETURN')) return 'SALE_RETURN';
  if (doc.includes('PURCHASE')) return 'PURCHASE';
  if (doc.includes('ORDER')) return 'ORDER';
  return 'SALE';
}

function getVoucherMeta(kind: Exclude<VoucherTypeFilter, 'ALL'>) {
  switch (kind) {
    case 'PURCHASE':
      return { label: 'PURCHASE', color: '#7dd3fc', bg: 'rgba(14, 165, 233, 0.16)', border: 'rgba(125, 211, 252, 0.4)' };
    case 'SALE_RETURN':
      return { label: 'SALE RETURN', color: '#fda4af', bg: 'rgba(244, 63, 94, 0.16)', border: 'rgba(253, 164, 175, 0.4)' };
    case 'ORDER':
      return { label: 'ORDER', color: '#fbbf24', bg: 'rgba(245, 158, 11, 0.18)', border: 'rgba(251, 191, 36, 0.45)' };
    case 'SALE':
    default:
      return { label: 'SALE', color: '#6ee7b7', bg: 'rgba(16, 185, 129, 0.16)', border: 'rgba(110, 231, 183, 0.4)' };
  }
}

interface StockSummaryRow {
  itemName: string;
  inwardQty: number;
  outwardQty: number;
  balanceQty: number;
  orderQty: number;
  freeQty: number;
  balanceUCap: number;
  balanceLCap: number;
}

const splitItemAndSize = (rawName: string): { baseName: string; sizeLabel: string } => {
  const clean = (rawName || '').trim();
  const parenMatch = clean.match(/^(.*?)\s*\(([\d.]+\s*FT)\)\s*$/i);
  if (parenMatch) {
    return {
      baseName: parenMatch[1].trim(),
      sizeLabel: parenMatch[2].replace(/\s+/g, '').replace(/FT$/i, ' FT').toUpperCase()
    };
  }
  const tailMatch = clean.match(/^(.*?)\s+([\d.]+\s*FT)\s*$/i);
  if (tailMatch) {
    return {
      baseName: tailMatch[1].trim(),
      sizeLabel: tailMatch[2].replace(/\s+/g, '').replace(/FT$/i, ' FT').toUpperCase()
    };
  }
  return { baseName: clean, sizeLabel: '10 FT' };
};

const formatItemWithSize = (rawName: string, sizeLabel?: string): string => {
  const { baseName, sizeLabel: detected } = splitItemAndSize(rawName);
  if (!baseName) return '';
  const sizeNum = (sizeLabel || detected || '10').replace(/[^\d.]/g, '').trim() || '10';
  return `${baseName} (${sizeNum}FT)`;
};

export default function App() {
  const [user, setUser] = useState<MobileUser | null>(() => {
    try {
      const raw = localStorage.getItem(AUTH_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  // Login state (Admin-created User ID & Password)
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginChecking, setLoginChecking] = useState(false);
  const [loginError, setLoginError] = useState('');

  // App state
  const [activeTab, setActiveTab] = useState<TabKey>('stock');
  const [bills, setBills] = useState<MobileBill[]>([]);
  const [cloudParties, setCloudParties] = useState<string[]>([]);
  const [cloudVouchers, setCloudVouchers] = useState<any[]>([]);
  const [conversions, setConversions] = useState<any[]>([]);
  const [shortcutMode, setShortcutMode] = useState(true);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<string>('');
  const [toast, setToast] = useState<string>('');

  // Stock filters & pagination
  const [stockSearch, setStockSearch] = useState('');
  const deferredStockSearch = useDeferredValue(stockSearch);
  const [stockFilter, setStockFilter] = useState<StockFilter>('ALL');
  const [stockSort, setStockSort] = useState<StockSort>('NAME');
  const [stockPage, setStockPage] = useState(1);

  // Order filters, pagination & modal
  const [orderSearch, setOrderSearch] = useState('');
  const deferredOrderSearch = useDeferredValue(orderSearch);
  const [orderTodayOnly, setOrderTodayOnly] = useState(false);
  const [orderPage, setOrderPage] = useState(1);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [newParty, setNewParty] = useState('');
  const [showPartySuggest, setShowPartySuggest] = useState(false);
  const [deliveryDate, setDeliveryDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [orderRows, setOrderRows] = useState<{ name: string; qty: string; uCap: string; lCap: string }[]>([]);
  const [draftItem, setDraftItem] = useState<{ name: string; qty: string; uCap: string; lCap: string }>({
    name: '',
    qty: '',
    uCap: '',
    lCap: ''
  });
  const [editingRowIdx, setEditingRowIdx] = useState<number | null>(null);
  const [showItemSuggest, setShowItemSuggest] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [numKeyboardMode, setNumKeyboardMode] = useState(true);

  // Vouchers (read-only) filters & pagination
  const [voucherSearch, setVoucherSearch] = useState('');
  const deferredVoucherSearch = useDeferredValue(voucherSearch);
  const [voucherTypeFilter, setVoucherTypeFilter] = useState<VoucherTypeFilter>('ALL');
  const [voucherTodayOnly, setVoucherTodayOnly] = useState(false);
  const [voucherPage, setVoucherPage] = useState(1);
  const [expandedVoucherId, setExpandedVoucherId] = useState<string | null>(null);

  const focusScroll = (el: HTMLElement | null) => {
    if (!el) return;
    setTimeout(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
  };

  const focusOrderField = (id: string) => {
    setTimeout(() => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      if (el) {
        el.focus();
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 40);
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
  };

  const fetchCloudData = async (silent = false, forceFull = false) => {
    if (!silent) setLoading(true);
    else setSyncing(true);

    try {
      const lastSyncIso = forceFull ? '' : await getMeta('bills_last_sync_iso');
      const PAGE = 500;
      let offset = 0;
      let newestIso = lastSyncIso;
      const changedBills: MobileBill[] = [];

      // Incremental Delta Scan: only fetch rows updated after lastSyncIso
      while (true) {
        let query = supabase
          .from('bills')
          .select('id, token, date, party, doc_type, vehicle, total, status, raw_items, dynamic_cols, last_modified_by, updated_at, version')
          .order('updated_at', { ascending: true })
          .range(offset, offset + PAGE - 1);

        if (lastSyncIso) {
          query = query.gt('updated_at', lastSyncIso);
        }

        const { data, error } = await query;
        if (error) {
          console.warn('Supabase delta error:', error.message);
          showToast('Cloud sync error: ' + error.message);
          break;
        }
        if (!data || data.length === 0) break;

        changedBills.push(...(data as MobileBill[]));
        const batchLast = data[data.length - 1]?.updated_at;
        if (batchLast && (!newestIso || batchLast > newestIso)) {
          newestIso = batchLast;
        }
        if (data.length < PAGE) break;
        offset += PAGE;
      }

      if (changedBills.length > 0) {
        await putBillsBatch(changedBills);
        const updatedAll = await getAllCachedBills();
        setBills(updatedAll);
      }

      if (newestIso && newestIso !== lastSyncIso) {
        await setMeta('bills_last_sync_iso', newestIso);
      }
      setLastSync(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

      // Always ensure Conversions & Parties are loaded if not in state yet, or on manual/initial sync
      if (!silent || forceFull || conversions.length === 0 || cloudParties.length === 0) {
        const [pRes, vRes, cRes] = await Promise.allSettled([
          supabase.from('parties').select('name').limit(3000),
          supabase.from('stock_vouchers').select('id, items').limit(2000),
          supabase.from('conversions').select('id, shortcut, conversion, real_item_name, u_cap, l_cap').limit(1000)
        ]);

        if (pRes.status === 'fulfilled' && !pRes.value.error && Array.isArray(pRes.value.data)) {
          const pNames = pRes.value.data.map((p: any) => String(p.name || '').trim()).filter(Boolean);
          await putPartiesBatch(pNames);
          setCloudParties(pNames);
        }
        if (vRes.status === 'fulfilled' && !vRes.value.error && Array.isArray(vRes.value.data)) {
          await putVouchersBatch(vRes.value.data);
          setCloudVouchers(vRes.value.data);
        }
        if (cRes.status === 'fulfilled' && !cRes.value.error && Array.isArray(cRes.value.data)) {
          await putConversionsBatch(cRes.value.data);
          setConversions(cRes.value.data);
        }
      }
    } catch {
      showToast('Network error');
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    let active = true;

    // 1. Instant 0ms Local IndexedDB Cache Load
    (async () => {
      const [cachedBills, cachedParties, cachedVouchers, cachedConv] = await Promise.all([
        getAllCachedBills(),
        getAllCachedParties(),
        getAllCachedVouchers(),
        getAllCachedConversions()
      ]);
      if (!active) return;
      if (cachedBills.length > 0) {
        setBills(cachedBills);
        setLoading(false);
      }
      if (cachedParties.length > 0) setCloudParties(cachedParties);
      if (cachedVouchers.length > 0) setCloudVouchers(cachedVouchers);
      if (cachedConv.length > 0) setConversions(cachedConv);

      // 2. Background Delta Scan (only changed rows since last sync)
      fetchCloudData(cachedBills.length > 0);
    })();

    // 3. Realtime Single-Row Auto-Scan (zero full re-fetch!)
    const channel = supabase
      .channel('mobile:bills:realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bills' },
        async (payload: any) => {
          const { eventType, new: newRow, old: oldRow } = payload;
          if (eventType === 'DELETE' && oldRow?.id) {
            await deleteCachedBill(oldRow.id);
            setBills((prev) => prev.filter((b) => b.id !== oldRow.id));
            return;
          }
          if (newRow?.id) {
            const incoming = newRow as MobileBill;
            await putBillsBatch([incoming]);
            if (incoming.updated_at) {
              const prevIso = await getMeta('bills_last_sync_iso');
              if (!prevIso || incoming.updated_at > prevIso) {
                await setMeta('bills_last_sync_iso', incoming.updated_at);
              }
            }
            setBills((prev) => {
              const idx = prev.findIndex((b) => b.id === incoming.id);
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = incoming;
                return copy;
              }
              return [incoming, ...prev];
            });
            setLastSync(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [user]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = loginUsername.trim().toLowerCase();
    const pwd = loginPassword.trim();
    if (!uid || !pwd) {
      setLoginError('User ID aur Password dono daalein');
      return;
    }

    setLoginChecking(true);
    setLoginError('');
    try {
      const { data, error } = await supabase
        .from('app_users')
        .select('*')
        .eq('username', uid)
        .eq('password', pwd)
        .maybeSingle();

      if (error) {
        setLoginError('Server error: ' + error.message);
        return;
      }
      if (!data) {
        setLoginError('Galat User ID ya Password. Admin Panel se ID/Password lein.');
        return;
      }
      if (!data.is_active) {
        setLoginError('Aapka account Admin ne block kiya hua hai.');
        return;
      }
      if (data.access_scope === 'Desktop') {
        setLoginError('Aapko sirf Desktop access mila hai (Phone access nahi).');
        return;
      }

      const nextUser: MobileUser = {
        id: data.id,
        username: data.username,
        name: data.full_name,
        role: data.role === 'Owner' ? 'Owner' : 'Staff',
        prefix: data.prefix
      };
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(nextUser));
      setUser(nextUser);

      // Update last_login_at silently
      supabase.from('app_users').update({ last_login_at: new Date().toISOString() }).eq('id', data.id).then(() => {});
    } finally {
      setLoginChecking(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    setUser(null);
    setBills([]);
  };

  // All unique parties (from cloud parties table + bills)
  const allPartyNames = useMemo(() => {
    const set = new Set<string>(cloudParties);
    bills.forEach((b) => {
      const p = (b.party || '').trim();
      if (p) set.add(p);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [cloudParties, bills]);

  const partySuggestions = useMemo(() => {
    const q = newParty.trim().toLowerCase();
    if (!q) return allPartyNames.slice(0, 12);
    return allPartyNames.filter((p) => p.toLowerCase().includes(q)).slice(0, 15);
  }, [allPartyNames, newParty]);

  // Compute Stock Balance (multi-size aware, Order separated)
  const stockList = useMemo<StockSummaryRow[]>(() => {
    const map = new Map<string, {
      itemName: string;
      inwardQty: number;
      outwardQty: number;
      orderQty: number;
      inUCap: number;
      outUCap: number;
      inLCap: number;
      outLCap: number;
    }>();

    const getOrInit = (rawName: string) => {
      const clean = (rawName || '').trim();
      const key = clean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          itemName: clean,
          inwardQty: 0,
          outwardQty: 0,
          orderQty: 0,
          inUCap: 0,
          outUCap: 0,
          inLCap: 0,
          outLCap: 0
        });
      }
      return map.get(key)!;
    };

    const addQty = (name: string, qty: number, uCap: number, lCap: number, kind: 'IN' | 'OUT' | 'ORD') => {
      if (!name || qty <= 0) return;
      const r = getOrInit(name);
      if (kind === 'IN') {
        r.inwardQty += qty;
        r.inUCap += uCap;
        r.inLCap += lCap;
      } else if (kind === 'ORD') {
        r.orderQty += qty;
      } else {
        r.outwardQty += qty;
        r.outUCap += uCap;
        r.outLCap += lCap;
      }
    };

    // Stock Vouchers (if synced to Supabase)
    cloudVouchers.forEach((v) => {
      (v.items || []).forEach((it: any) => {
        const nm = formatItemWithSize(it.name || '');
        addQty(nm, Number(it.qty) || 0, Number(it.uCap) || 0, Number(it.lCap) || 0, 'IN');
      });
    });

    // Bills
    bills.forEach((b) => {
      const doc = (b.doc_type || 'SALE BILL').toUpperCase();
      const kind: 'IN' | 'OUT' | 'ORD' = doc.includes('PURCHASE')
        ? 'IN'
        : doc.includes('ORDER')
          ? 'ORD'
          : 'OUT';

      const dynCols = Array.isArray(b.dynamic_cols)
        ? b.dynamic_cols.filter((c: any) => c && !c.__meta && c.field)
        : [];

      (b.raw_items || []).forEach((it) => {
        const base = (it.name || '').trim();
        if (!base) return;

        // 1. Main 10FT
        const mainQty = Number(it.qty) || 0;
        if (mainQty > 0) {
          addQty(
            formatItemWithSize(base, '10FT'),
            mainQty,
            Number(it.uCap) || 0,
            Number(it.lCap) || 0,
            kind
          );
        }

        // 2. Dynamic size columns
        dynCols.forEach((col: any) => {
          const cQty = Number(it[col.field]) || 0;
          if (cQty > 0) {
            addQty(formatItemWithSize(base, col.label || '12FT'), cQty, 0, 0, kind);
          }
        });
      });
    });

    const out: StockSummaryRow[] = [];
    map.forEach((r) => {
      const bal = r.inwardQty - r.outwardQty;
      out.push({
        itemName: r.itemName,
        inwardQty: r.inwardQty,
        outwardQty: r.outwardQty,
        balanceQty: bal,
        orderQty: r.orderQty,
        freeQty: bal - r.orderQty,
        balanceUCap: r.inUCap - r.outUCap,
        balanceLCap: r.inLCap - r.outLCap
      });
    });

    return out;
  }, [bills, cloudVouchers]);

  const stockTotals = useMemo(() => {
    return stockList.reduce(
      (acc, r) => {
        acc.bal += r.balanceQty;
        acc.ord += r.orderQty;
        acc.free += r.freeQty;
        return acc;
      },
      { bal: 0, ord: 0, free: 0 }
    );
  }, [stockList]);

  const filteredStock = useMemo(() => {
    const q = deferredStockSearch.trim().toLowerCase();
    const list = stockList.filter((r) => {
      const matchQ = !q || r.itemName.toLowerCase().includes(q);
      let matchF = true;
      if (stockFilter === 'FREE') matchF = r.orderQty === 0 && r.balanceQty > 0;
      if (stockFilter === 'ORDERED') matchF = r.orderQty > 0;
      if (stockFilter === 'ALERT') matchF = r.balanceQty < 0 || (r.orderQty > 0 && r.freeQty <= 0);
      return matchQ && matchF;
    });

    return [...list].sort((a, b) => {
      if (stockSort === 'ORDER') return b.orderQty - a.orderQty || a.itemName.localeCompare(b.itemName);
      if (stockSort === 'BAL') return b.balanceQty - a.balanceQty || a.itemName.localeCompare(b.itemName);
      return a.itemName.localeCompare(b.itemName);
    });
  }, [stockList, deferredStockSearch, stockFilter, stockSort]);

  useEffect(() => {
    setStockPage(1);
  }, [deferredStockSearch, stockFilter, stockSort]);

  const stockTotalPages = Math.max(1, Math.ceil(filteredStock.length / STOCK_PAGE_SIZE));
  const stockSlice = useMemo(() => {
    const start = (stockPage - 1) * STOCK_PAGE_SIZE;
    return filteredStock.slice(start, start + STOCK_PAGE_SIZE);
  }, [filteredStock, stockPage]);

  const orderBills = useMemo(() => {
    const q = deferredOrderSearch.trim().toLowerCase();
    const todayStr = new Date().toISOString().split('T')[0];

    return bills
      .filter((b) => (b.doc_type || '').toUpperCase().includes('ORDER'))
      .filter((b) => !orderTodayOnly || b.date === todayStr)
      .filter((b) => {
        if (!q) return true;
        const inParty = (b.party || '').toLowerCase().includes(q);
        const inTok = String(b.token || '').toLowerCase().includes(q);
        const inVeh = String(b.vehicle || '').toLowerCase().includes(q);
        const inItems = (b.raw_items || []).some((it) => (it.name || '').toLowerCase().includes(q));
        return inParty || inTok || inVeh || inItems;
      });
  }, [bills, deferredOrderSearch, orderTodayOnly]);

  useEffect(() => {
    setOrderPage(1);
  }, [deferredOrderSearch, orderTodayOnly]);

  const orderTotalPages = Math.max(1, Math.ceil(orderBills.length / ORDER_PAGE_SIZE));
  const orderSlice = useMemo(() => {
    const start = (orderPage - 1) * ORDER_PAGE_SIZE;
    return orderBills.slice(start, start + ORDER_PAGE_SIZE);
  }, [orderBills, orderPage]);

  const voucherCounts = useMemo(() => {
    const counts = { ALL: bills.length, SALE: 0, PURCHASE: 0, SALE_RETURN: 0, ORDER: 0 };
    for (const b of bills) {
      counts[classifyVoucherType(b.doc_type)] += 1;
    }
    return counts;
  }, [bills]);

  const filteredVouchers = useMemo(() => {
    const q = deferredVoucherSearch.trim().toLowerCase();
    const todayStr = new Date().toISOString().split('T')[0];

    return bills
      .filter((b) => voucherTypeFilter === 'ALL' || classifyVoucherType(b.doc_type) === voucherTypeFilter)
      .filter((b) => !voucherTodayOnly || b.date === todayStr)
      .filter((b) => {
        if (!q) return true;
        const inParty = (b.party || '').toLowerCase().includes(q);
        const inTok = String(b.token || '').toLowerCase().includes(q);
        const inVeh = String(b.vehicle || '').toLowerCase().includes(q);
        const inDoc = String(b.doc_type || '').toLowerCase().includes(q);
        const inItems = (b.raw_items || []).some((it) => (it.name || '').toLowerCase().includes(q));
        return inParty || inTok || inVeh || inDoc || inItems;
      });
  }, [bills, deferredVoucherSearch, voucherTypeFilter, voucherTodayOnly]);

  useEffect(() => {
    setVoucherPage(1);
  }, [deferredVoucherSearch, voucherTypeFilter, voucherTodayOnly]);

  const voucherTotalPages = Math.max(1, Math.ceil(filteredVouchers.length / VOUCHER_PAGE_SIZE));
  const voucherSlice = useMemo(() => {
    const start = (voucherPage - 1) * VOUCHER_PAGE_SIZE;
    return filteredVouchers.slice(start, start + VOUCHER_PAGE_SIZE);
  }, [filteredVouchers, voucherPage]);

  // Sorted shortcuts by length descending for longest-prefix & compound matching (e.g. "2161" -> "C.M 161")
  const sortedShortcuts = useMemo(() => {
    return conversions
      .map((c) => {
        const sc = String(c.shortcut || '').trim();
        const conv = String(c.conversion || c.real_item_name || '').trim();
        return {
          sc,
          scLower: sc.toLowerCase(),
          conv,
          uCap: String(c.u_cap || ''),
          lCap: String(c.l_cap || '')
        };
      })
      .filter((x) => x.scLower && x.conv)
      .sort((a, b) => b.scLower.length - a.scLower.length);
  }, [conversions]);

  const resolveShortcut = (raw: string) => {
    const trimmed = (raw || '').trim();
    const valLower = trimmed.toLowerCase();
    if (!shortcutMode || !valLower) return null;

    // Skip if already expanded
    for (const sc of sortedShortcuts) {
      const convLower = sc.conv.toLowerCase();
      if (valLower === convLower || valLower.startsWith(convLower + ' ')) {
        return null;
      }
    }

    for (const sc of sortedShortcuts) {
      const code = sc.scLower;
      const isExact = valLower === code;
      const isSpace = valLower.startsWith(code + ' ');
      const isCompound = valLower.startsWith(code) && /^\d+/.test(valLower.slice(code.length)) && trimmed.length > code.length;

      if (isExact || isSpace || isCompound) {
        const remaining = trimmed.slice(code.length).trim();
        const itemName = remaining ? `${sc.conv} ${remaining}` : sc.conv;
        return { itemName, uCap: sc.uCap, lCap: sc.lCap };
      }
    }
    return null;
  };

  const commitDraftRow = () => {
    const exp = resolveShortcut(draftItem.name);
    const finalName = (exp ? exp.itemName : draftItem.name).trim();
    if (!finalName) {
      showToast('Item name ya shortcut daalein');
      focusOrderField('order-draft-name');
      return;
    }
    const nextRow = {
      name: finalName,
      qty: draftItem.qty,
      uCap: draftItem.uCap || (exp?.uCap && exp.uCap !== '0' ? exp.uCap : ''),
      lCap: draftItem.lCap || (exp?.lCap && exp.lCap !== '0' ? exp.lCap : '')
    };

    if (editingRowIdx !== null) {
      setOrderRows((prev) => prev.map((r, i) => (i === editingRowIdx ? nextRow : r)));
      setEditingRowIdx(null);
      showToast('Row updated!');
    } else {
      setOrderRows((prev) => [...prev, nextRow]);
    }
    setDraftItem({ name: '', qty: '', uCap: '', lCap: '' });
    setShowItemSuggest(false);
    focusOrderField('order-draft-name');
  };

  const handleSaveNewOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const party = newParty.trim();
    const allRows = draftItem.name.trim() ? [...orderRows, draftItem] : orderRows;
    const validItems = allRows
      .map((it, idx) => {
        const exp = resolveShortcut(it.name);
        return {
          id: String(idx + 1),
          name: (exp ? exp.itemName : it.name).trim(),
          qty: Number(it.qty) || 0,
          uCap: Number(it.uCap) || 0,
          lCap: Number(it.lCap) || 0
        };
      })
      .filter((it) => it.name && (it.qty > 0 || it.uCap > 0 || it.lCap > 0));

    if (!party) {
      showToast('Party name zaroori hai');
      return;
    }
    if (validItems.length === 0) {
      showToast('Kam se kam ek item table me add karein');
      return;
    }

    setSavingOrder(true);
    try {
      const now = new Date();
      let maxNum = 0;
      for (const b of bills) {
        const tok = String(b.token || '').trim();
        const m = tok.match(/(\d+)$/);
        if (m) {
          const numPart = parseInt(m[1], 10);
          if (!isNaN(numPart) && numPart > maxNum) maxNum = numPart;
        }
      }
      const token = String(maxNum + 1);
      const id = `B-${token}`;

      const payload = {
        id,
        token,
        date: deliveryDate || now.toISOString().split('T')[0],
        party,
        doc_type: 'ORDER',
        vehicle: `Delivery: ${deliveryDate || now.toISOString().split('T')[0]}`,
        type_selection: 'WHOLESALE',
        total: 0,
        status: 'ORDER',
        raw_items: validItems,
        finished_items: [],
        dynamic_cols: [{ __meta: true, vehicleType: '', adjustments: [], balanceLabel: 'BALANCE' }],
        created_by: user.name,
        last_modified_by: user.name,
        updated_at: now.toISOString(),
        version: 1
      };

      const { error } = await supabase.from('bills').upsert(payload);
      if (error) {
        showToast('Order save failed: ' + error.message);
      } else {
        // Log Order Create & auto-prune (>24h or >50)
        supabase.from('bill_change_logs').insert({
          bill_id: id,
          bill_token: token,
          user_name: user.name,
          change_type: 'ORDER_CREATE',
          field_name: 'Mobile Order Created',
          old_value: '-',
          new_value: `${party} (${validItems.length} items)`
        }).then(async () => {
          const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
          await supabase.from('bill_change_logs').delete().lt('changed_at', cutoffIso);
          const { data: excess } = await supabase.from('bill_change_logs').select('id').order('changed_at', { ascending: false }).range(50, 500);
          if (excess && excess.length > 0) {
            await supabase.from('bill_change_logs').delete().in('id', excess.map((r: any) => r.id));
          }
        });
        showToast(`Order #${token} save ho gaya!`);
        setNewParty('');
        setDeliveryDate(new Date().toISOString().split('T')[0]);
        setOrderRows([]);
        setDraftItem({ name: '', qty: '', uCap: '', lCap: '' });
        setEditingRowIdx(null);
        setShowNewOrder(false);
        fetchCloudData(true);
      }
    } finally {
      setSavingOrder(false);
    }
  };

  const handleDeleteOrder = async (id: string, token: string) => {
    if (!window.confirm(`Order #${token} delete karna hai?`)) return;
    const { error } = await supabase.from('bills').delete().eq('id', id);
    if (error) {
      showToast('Delete error: ' + error.message);
    } else {
      showToast(`Order #${token} deleted`);
      fetchCloudData(true);
    }
  };

  const handleShareBill = async (bill: MobileBill, labelOverride?: string) => {
    const label = labelOverride || getVoucherMeta(classifyVoucherType(bill.doc_type)).label;
    const lines = (bill.raw_items || []).map((it) => `• ${it.name}: ${it.qty}`).join('\n');
    const text = `*${label} #${bill.token}*\nParty: ${bill.party}\nDate: ${bill.date}${bill.vehicle ? `\nVehicle: ${bill.vehicle}` : ''}\n${lines}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${label} #${bill.token}`, text });
      } else {
        await navigator.clipboard.writeText(text);
        showToast(`${label} details copied!`);
      }
    } catch {}
  };

  const handleShareOrder = (ord: MobileBill) => handleShareBill(ord, 'ORDER');

  // =========================================================================
  // LOGIN PAGE
  // =========================================================================
  if (!user) {
    return (
      <div className="app-shell" style={{ padding: '24px 18px', justifyContent: 'center' }}>
        <div className="glass-card" style={{ padding: '26px 20px', boxShadow: '0 24px 48px rgba(0,0,0,0.45)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div
              style={{
                width: '46px',
                height: '46px',
                borderRadius: '14px',
                background: 'linear-gradient(135deg, #38bdf8, #2563eb)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 8px 20px rgba(56, 189, 248, 0.35)'
              }}
            >
              <Sparkles size={22} color="#fff" />
            </div>
            <div>
              <div style={{ fontSize: '19px', fontWeight: 800, letterSpacing: '-0.02em' }}>Glass Mobile</div>
              <div style={{ fontSize: '12px', color: 'var(--muted)' }}>Live Orders & Stock Balance</div>
            </div>
          </div>

          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', color: 'var(--muted)', marginBottom: '6px', fontWeight: 600 }}>
                User ID (Admin dwara diya gaya)
              </label>
              <input
                className="glass-input"
                type="text"
                placeholder="e.g. rohit"
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                autoCapitalize="none"
                autoFocus
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', color: 'var(--muted)', marginBottom: '6px', fontWeight: 600 }}>
                Password
              </label>
              <div style={{ position: 'relative' }}>
                <Lock size={15} color="#94a3b8" style={{ position: 'absolute', left: '12px', top: '13px' }} />
                <input
                  className="glass-input"
                  type="password"
                  placeholder="Enter Password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  style={{ paddingLeft: '36px' }}
                />
              </div>
            </div>

            {loginError && (
              <div style={{ fontSize: '12px', color: 'var(--red)', background: 'rgba(244,63,94,0.14)', padding: '9px 12px', borderRadius: '10px', border: '1px solid rgba(253,164,175,0.35)' }}>
                {loginError}
              </div>
            )}

            <button type="submit" className="primary-btn" style={{ marginTop: '4px' }} disabled={loginChecking}>
              {loginChecking ? 'Verifying...' : 'Login to App'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // =========================================================================
  // MAIN MOBILE APP
  // =========================================================================
  return (
    <div className="app-shell">
      {/* Top Sticky Header */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 40,
          padding: '12px 16px',
          background: 'rgba(6, 9, 19, 0.86)',
          backdropFilter: 'blur(20px)',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}
      >
        <div>
          <div style={{ fontSize: '16px', fontWeight: 800, letterSpacing: '-0.01em' }}>
            {activeTab === 'orders'
              ? 'Live Orders'
              : activeTab === 'vouchers'
                ? 'Vouchers'
                : activeTab === 'stock'
                  ? 'Stock Balance'
                  : 'Account'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Wifi size={11} color="#6ee7b7" />
            <span>Supabase Live • {bills.length} Bills {lastSync ? `• ${lastSync}` : ''}</span>
          </div>
        </div>

        <button
          type="button"
          className="pill-btn"
          onClick={() => fetchCloudData(true)}
          aria-label="Refresh"
          style={{ padding: '7px 11px' }}
        >
          <RefreshCw size={14} className={syncing ? 'spin' : ''} />
          <span>{syncing ? 'Sync...' : 'Sync'}</span>
        </button>
      </header>

      {/* Toast */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: '68px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 90,
            background: 'rgba(15, 23, 42, 0.96)',
            border: '1px solid rgba(56, 189, 248, 0.55)',
            color: '#fff',
            padding: '9px 16px',
            borderRadius: '9999px',
            fontSize: '12.5px',
            fontWeight: 600,
            boxShadow: '0 10px 28px rgba(0,0,0,0.5)',
            whiteSpace: 'nowrap'
          }}
        >
          {toast}
        </div>
      )}

      {/* MAIN CONTENT */}
      <main style={{ padding: '12px 14px', flex: 1, display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {/* ================= TAB 1: STOCK BALANCE ================= */}
        {activeTab === 'stock' && (
          <>
            {/* Summary KPIs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
              <div className="glass-card" style={{ padding: '10px 12px', borderRadius: '14px' }}>
                <div style={{ fontSize: '10.5px', color: 'var(--muted)', fontWeight: 600 }}>NET BALANCE</div>
                <div style={{ fontSize: '17px', fontWeight: 800, color: '#6ee7b7', marginTop: '2px' }}>{stockTotals.bal}</div>
              </div>
              <div className="glass-card" style={{ padding: '10px 12px', borderRadius: '14px' }}>
                <div style={{ fontSize: '10.5px', color: 'var(--muted)', fontWeight: 600 }}>ORDER BOOKED</div>
                <div style={{ fontSize: '17px', fontWeight: 800, color: '#fbbf24', marginTop: '2px' }}>{stockTotals.ord}</div>
              </div>
              <div className="glass-card" style={{ padding: '10px 12px', borderRadius: '14px' }}>
                <div style={{ fontSize: '10.5px', color: 'var(--muted)', fontWeight: 600 }}>FREE STOCK</div>
                <div style={{ fontSize: '17px', fontWeight: 800, color: stockTotals.free < 0 ? '#fda4af' : '#38bdf8', marginTop: '2px' }}>{stockTotals.free}</div>
              </div>
            </div>

            {/* Search + Sort */}
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: '12px', top: '12px' }} />
                <input
                  className="glass-input"
                  placeholder="Search item (e.g. Coke, 10FT, 12FT)..."
                  value={stockSearch}
                  onChange={(e) => setStockSearch(e.target.value)}
                  style={{ paddingLeft: '36px', paddingRight: stockSearch ? '34px' : '12px' }}
                />
                {stockSearch && (
                  <button
                    type="button"
                    onClick={() => setStockSearch('')}
                    style={{ position: 'absolute', right: '8px', top: '9px', background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '4px' }}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>

              <button
                type="button"
                className="pill-btn"
                style={{ padding: '10px 12px', borderRadius: '12px' }}
                onClick={() => setStockSort((s) => (s === 'NAME' ? 'ORDER' : s === 'ORDER' ? 'BAL' : 'NAME'))}
                title="Change sort order"
              >
                <ArrowUpDown size={14} />
                <span>{stockSort === 'NAME' ? 'A-Z' : stockSort === 'ORDER' ? 'Ord' : 'Bal'}</span>
              </button>
            </div>

            <div className="no-scrollbar" style={{ display: 'flex', gap: '7px', overflowX: 'auto', paddingBottom: '2px' }}>
              {([
                { key: 'ALL', label: `All (${stockList.length})` },
                { key: 'ORDERED', label: 'Order Booked' },
                { key: 'FREE', label: 'Free Stock' },
                { key: 'ALERT', label: 'Short / Alert' }
              ] as const).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={`pill-btn ${stockFilter === f.key ? 'active' : ''}`}
                  onClick={() => setStockFilter(f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '11px', color: 'var(--muted)', padding: '0 2px' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '9999px', background: '#6ee7b7' }} /> Free
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '9999px', background: '#fbbf24' }} /> Order Booked
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '9999px', background: '#fda4af' }} /> Full Booked / Negative
              </span>
            </div>

            {loading ? (
              <div className="glass-card" style={{ padding: '28px', textAlign: 'center', color: 'var(--muted)', fontSize: '13px' }}>
                Cloud se stock data load ho raha hai...
              </div>
            ) : filteredStock.length === 0 ? (
              <div className="glass-card" style={{ padding: '24px', textAlign: 'center', color: 'var(--muted)', fontSize: '13px' }}>
                Is search/filter ke liye koi item nahi mila.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
                {stockSlice.map((row) => {
                  const statusColor =
                    row.balanceQty < 0 || (row.orderQty > 0 && row.freeQty <= 0)
                      ? '#fda4af'
                      : row.orderQty > 0
                        ? '#fbbf24'
                        : '#6ee7b7';

                  return (
                    <div
                      key={row.itemName}
                      className="glass-card"
                      style={{ padding: '12px 14px', borderLeft: `3px solid ${statusColor}` }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        {(() => {
                          const { baseName, sizeLabel } = splitItemAndSize(row.itemName);
                          const is10 = sizeLabel === '10 FT';
                          return (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
                              <span style={{ fontSize: '14px', fontWeight: 700, color: '#fff' }}>{baseName}</span>
                              <span
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: '9999px',
                                  background: is10 ? 'rgba(56, 189, 248, 0.15)' : 'rgba(192, 132, 252, 0.2)',
                                  color: is10 ? '#7dd3fc' : '#e9d5ff',
                                  border: is10 ? '1px solid rgba(125, 211, 252, 0.32)' : '1px solid rgba(216, 180, 254, 0.4)'
                                }}
                              >
                                {sizeLabel}
                              </span>
                            </div>
                          );
                        })()}
                        <div style={{ fontSize: '15px', fontWeight: 800, color: statusColor, whiteSpace: 'nowrap' }}>
                          Bal: {row.balanceQty}
                        </div>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px', fontSize: '11.5px', color: 'var(--muted)' }}>
                        <span>In: <strong style={{ color: '#e2e8f0' }}>{row.inwardQty}</strong></span>
                        <span>Out: <strong style={{ color: '#e2e8f0' }}>{row.outwardQty}</strong></span>
                        <span>
                          Order:{' '}
                          <strong style={{ color: row.orderQty > 0 ? '#fbbf24' : '#64748b' }}>
                            {row.orderQty}
                          </strong>
                        </span>
                        <span>
                          Free:{' '}
                          <strong style={{ color: row.freeQty <= 0 ? '#fda4af' : '#6ee7b7' }}>
                            {row.freeQty}
                          </strong>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {filteredStock.length > STOCK_PAGE_SIZE && (
              <div className="glass-card" style={{ padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderRadius: '14px' }}>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={stockPage <= 1}
                  onClick={() => { setStockPage((p) => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  style={{ opacity: stockPage <= 1 ? 0.45 : 1 }}
                >
                  <ChevronLeft size={14} /> Prev
                </button>
                <span style={{ fontSize: '12px', color: 'var(--muted)', fontWeight: 600 }}>
                  Page {stockPage} / {stockTotalPages} • {filteredStock.length} items
                </span>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={stockPage >= stockTotalPages}
                  onClick={() => { setStockPage((p) => Math.min(stockTotalPages, p + 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  style={{ opacity: stockPage >= stockTotalPages ? 0.45 : 1 }}
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            )}
          </>
        )}

        {/* ================= TAB 2: ORDERS ================= */}
        {activeTab === 'orders' && (
          <>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: '12px', top: '12px' }} />
                <input
                  className="glass-input"
                  placeholder="Party name, token ya item search karein..."
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  style={{ paddingLeft: '36px', paddingRight: orderSearch ? '34px' : '12px' }}
                />
                {orderSearch && (
                  <button
                    type="button"
                    onClick={() => setOrderSearch('')}
                    style={{ position: 'absolute', right: '8px', top: '9px', background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '4px' }}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              <button
                type="button"
                className="primary-btn"
                style={{ width: 'auto', padding: '10px 14px', borderRadius: '12px', fontSize: '13px' }}
                onClick={() => setShowNewOrder(true)}
              >
                <Plus size={16} />
                <span>Order</span>
              </button>
            </div>

            {/* Quick Party & Date Filter Pills */}
            <div className="no-scrollbar" style={{ display: 'flex', gap: '7px', overflowX: 'auto', paddingBottom: '2px' }}>
              <button
                type="button"
                className={`pill-btn ${!orderTodayOnly && !orderSearch ? 'active' : ''}`}
                onClick={() => { setOrderTodayOnly(false); setOrderSearch(''); }}
              >
                All Orders ({bills.filter((b) => (b.doc_type || '').toUpperCase().includes('ORDER')).length})
              </button>
              <button
                type="button"
                className={`pill-btn ${orderTodayOnly ? 'active' : ''}`}
                onClick={() => setOrderTodayOnly((v) => !v)}
              >
                Today
              </button>
            </div>

            {loading ? (
              <div className="glass-card" style={{ padding: '28px', textAlign: 'center', color: 'var(--muted)', fontSize: '13px' }}>
                Cloud se orders load ho rahe hain...
              </div>
            ) : orderBills.length === 0 ? (
              <div className="glass-card" style={{ padding: '28px', textAlign: 'center', color: 'var(--muted)', fontSize: '13px' }}>
                Koi ORDER bill nahi mila. Naya Order banane ke liye <strong>+ Order</strong> dabayein.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {orderSlice.map((ord) => {
                  const isOpen = expandedOrderId === ord.id;
                  const totalQty = (ord.raw_items || []).reduce((acc, it) => acc + (Number(it.qty) || 0), 0);
                  return (
                    <div
                      key={ord.id}
                      className="glass-card"
                      style={{ padding: '13px 14px', borderLeft: '3px solid #fbbf24' }}
                      onClick={() => setExpandedOrderId(isOpen ? null : ord.id)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                        <div>
                          <div style={{ fontSize: '14.5px', fontWeight: 700, color: '#fff' }}>{ord.party}</div>
                          <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '2px' }}>
                            #{ord.token} • {ord.date} {ord.last_modified_by ? `• ${ord.last_modified_by}` : ''}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span
                            style={{
                              background: 'rgba(245, 158, 11, 0.2)',
                              color: '#fbbf24',
                              border: '1px solid rgba(251, 191, 36, 0.45)',
                              borderRadius: '9999px',
                              padding: '3px 9px',
                              fontSize: '11px',
                              fontWeight: 700
                            }}
                          >
                            {totalQty} Qty
                          </span>
                          {isOpen ? <ChevronUp size={16} color="#94a3b8" /> : <ChevronDown size={16} color="#94a3b8" />}
                        </div>
                      </div>

                      {isOpen && (
                        <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {/* Mini Table Header */}
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 52px 52px 52px', gap: '6px', padding: '4px 6px', borderRadius: '8px', background: 'rgba(255,255,255,0.04)', fontSize: '10px', fontWeight: 700, color: 'var(--muted)', letterSpacing: '0.04em' }}>
                            <span>ITEM</span>
                            <span style={{ textAlign: 'right', color: '#6ee7b7' }}>QTY</span>
                            <span style={{ textAlign: 'right', color: '#7dd3fc' }}>U CAP</span>
                            <span style={{ textAlign: 'right', color: '#d8b4fe' }}>L CAP</span>
                          </div>

                          {(ord.raw_items || []).map((it, i) => (
                            <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 52px 52px 52px', gap: '6px', padding: '4px 6px', fontSize: '12.5px', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.04)', fontVariantNumeric: 'tabular-nums' }}>
                              <span style={{ color: '#e2e8f0', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name}</span>
                              <span style={{ textAlign: 'right', color: '#fbbf24', fontWeight: 700 }}>{Number(it.qty) || 0}</span>
                              <span style={{ textAlign: 'right', color: '#7dd3fc', fontWeight: 600 }}>{Number(it.uCap) || 0}</span>
                              <span style={{ textAlign: 'right', color: '#d8b4fe', fontWeight: 600 }}>{Number(it.lCap) || 0}</span>
                            </div>
                          ))}

                          <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }} onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              className="pill-btn"
                              style={{ flex: 1, justifyContent: 'center' }}
                              onClick={() => handleShareOrder(ord)}
                            >
                              <Share2 size={13} /> Share
                            </button>
                            <button
                              type="button"
                              className="pill-btn"
                              style={{ color: '#fda4af', borderColor: 'rgba(253,164,175,0.35)' }}
                              onClick={() => handleDeleteOrder(ord.id, ord.token)}
                            >
                              <Trash2 size={13} /> Delete
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {orderBills.length > ORDER_PAGE_SIZE && (
              <div className="glass-card" style={{ padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderRadius: '14px' }}>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={orderPage <= 1}
                  onClick={() => { setOrderPage((p) => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  style={{ opacity: orderPage <= 1 ? 0.45 : 1 }}
                >
                  <ChevronLeft size={14} /> Prev
                </button>
                <span style={{ fontSize: '12px', color: 'var(--muted)', fontWeight: 600 }}>
                  Page {orderPage} / {orderTotalPages} • {orderBills.length} orders
                </span>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={orderPage >= orderTotalPages}
                  onClick={() => { setOrderPage((p) => Math.min(orderTotalPages, p + 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  style={{ opacity: orderPage >= orderTotalPages ? 0.45 : 1 }}
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            )}
          </>
        )}

        {/* ================= TAB 3: VOUCHERS (READ-ONLY) ================= */}
        {activeTab === 'vouchers' && (
          <>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: '12px', top: '12px' }} />
                <input
                  className="glass-input"
                  placeholder="Party, token, vehicle ya item search karein..."
                  value={voucherSearch}
                  onChange={(e) => setVoucherSearch(e.target.value)}
                  style={{ paddingLeft: '36px', paddingRight: voucherSearch ? '34px' : '12px' }}
                />
                {voucherSearch && (
                  <button
                    type="button"
                    onClick={() => setVoucherSearch('')}
                    style={{ position: 'absolute', right: '8px', top: '9px', background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '4px' }}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '9px 11px',
                  borderRadius: '12px',
                  background: 'rgba(148, 163, 184, 0.12)',
                  border: '1px solid rgba(148, 163, 184, 0.25)',
                  color: '#cbd5e1',
                  fontSize: '11px',
                  fontWeight: 700,
                  whiteSpace: 'nowrap'
                }}
              >
                <Lock size={12} />
                <span>View Only</span>
              </div>
            </div>

            {/* Voucher Type Filter Pills */}
            <div className="no-scrollbar" style={{ display: 'flex', gap: '7px', overflowX: 'auto', paddingBottom: '2px' }}>
              {(
                [
                  { key: 'ALL', label: `All (${voucherCounts.ALL})` },
                  { key: 'SALE', label: `Sale (${voucherCounts.SALE})` },
                  { key: 'PURCHASE', label: `Purchase (${voucherCounts.PURCHASE})` },
                  { key: 'SALE_RETURN', label: `Sale Return (${voucherCounts.SALE_RETURN})` },
                  { key: 'ORDER', label: `Order (${voucherCounts.ORDER})` }
                ] as { key: VoucherTypeFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={`pill-btn ${voucherTypeFilter === tab.key ? 'active' : ''}`}
                  onClick={() => setVoucherTypeFilter(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
              <button
                type="button"
                className={`pill-btn ${voucherTodayOnly ? 'active' : ''}`}
                onClick={() => setVoucherTodayOnly((v) => !v)}
              >
                Today
              </button>
            </div>

            {loading ? (
              <div className="glass-card" style={{ padding: '28px', textAlign: 'center', color: 'var(--muted)', fontSize: '13px' }}>
                Cloud se vouchers load ho rahe hain...
              </div>
            ) : filteredVouchers.length === 0 ? (
              <div className="glass-card" style={{ padding: '28px', textAlign: 'center', color: 'var(--muted)', fontSize: '13px' }}>
                Koi voucher nahi mila.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {voucherSlice.map((v) => {
                  const isOpen = expandedVoucherId === v.id;
                  const kind = classifyVoucherType(v.doc_type);
                  const meta = getVoucherMeta(kind);
                  const dynCols = Array.isArray(v.dynamic_cols)
                    ? v.dynamic_cols.filter((c: any) => c && !c.__meta && c.field)
                    : [];
                  const totalQty = (v.raw_items || []).reduce((acc, it) => {
                    let rowQty = Number(it.qty) || 0;
                    for (const col of dynCols) {
                      rowQty += Number(it[col.field]) || 0;
                    }
                    return acc + rowQty;
                  }, 0);

                  return (
                    <div
                      key={v.id}
                      className="glass-card"
                      style={{ padding: '13px 14px', borderLeft: `3px solid ${meta.color}`, cursor: 'pointer' }}
                      onClick={() => setExpandedVoucherId(isOpen ? null : v.id)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span
                              style={{
                                background: meta.bg,
                                color: meta.color,
                                border: `1px solid ${meta.border}`,
                                borderRadius: '6px',
                                padding: '2px 6px',
                                fontSize: '10px',
                                fontWeight: 800,
                                letterSpacing: '0.03em'
                              }}
                            >
                              {meta.label}
                            </span>
                            <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {v.party || 'Walk-in'}
                            </span>
                          </div>
                          <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '4px' }}>
                            #{v.token} • {v.date}
                            {v.vehicle ? ` • ${v.vehicle}` : ''}
                            {v.last_modified_by ? ` • ${v.last_modified_by}` : ''}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: '12px', fontWeight: 800, color: meta.color, fontVariantNumeric: 'tabular-nums' }}>
                              {totalQty} Qty
                            </div>
                            {Number(v.total) > 0 && (
                              <div style={{ fontSize: '11px', color: '#cbd5e1', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                                ₹{Number(v.total).toLocaleString('en-IN')}
                              </div>
                            )}
                          </div>
                          {isOpen ? <ChevronUp size={16} color="#94a3b8" /> : <ChevronDown size={16} color="#94a3b8" />}
                        </div>
                      </div>

                      {isOpen && (
                        <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 56px 50px 50px', gap: '6px', padding: '4px 6px', borderRadius: '8px', background: 'rgba(255,255,255,0.04)', fontSize: '10px', fontWeight: 700, color: 'var(--muted)', letterSpacing: '0.04em' }}>
                            <span>ITEM</span>
                            <span style={{ textAlign: 'right', color: '#6ee7b7' }}>QTY</span>
                            <span style={{ textAlign: 'right', color: '#7dd3fc' }}>U CAP</span>
                            <span style={{ textAlign: 'right', color: '#d8b4fe' }}>L CAP</span>
                          </div>

                          {(v.raw_items || []).map((it, i) => {
                            const extraCols = dynCols
                              .map((col: any) => ({ label: col.label || col.field, qty: Number(it[col.field]) || 0 }))
                              .filter((x: any) => x.qty > 0);
                            const mainQty = Number(it.qty) || 0;
                            const rowTotalQty = mainQty + extraCols.reduce((s: number, c: any) => s + c.qty, 0);

                            return (
                              <div key={i} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', padding: '4px 6px' }}>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 56px 50px 50px', gap: '6px', fontSize: '12.5px', alignItems: 'center', fontVariantNumeric: 'tabular-nums' }}>
                                  <span style={{ color: '#e2e8f0', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {it.name}
                                  </span>
                                  <span style={{ textAlign: 'right', color: meta.color, fontWeight: 700 }}>{rowTotalQty}</span>
                                  <span style={{ textAlign: 'right', color: '#7dd3fc', fontWeight: 600 }}>{Number(it.uCap) || 0}</span>
                                  <span style={{ textAlign: 'right', color: '#d8b4fe', fontWeight: 600 }}>{Number(it.lCap) || 0}</span>
                                </div>
                                {extraCols.length > 0 && (
                                  <div style={{ fontSize: '10.5px', color: 'var(--muted)', marginTop: '2px' }}>
                                    {mainQty > 0 ? `10FT: ${mainQty}` : ''}
                                    {extraCols.map((c: any) => `${mainQty > 0 ? ' • ' : ''}${c.label}: ${c.qty}`).join('')}
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '6px' }} onClick={(e) => e.stopPropagation()}>
                            <span style={{ fontSize: '11px', color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <Lock size={11} /> Read-only voucher
                            </span>
                            <button
                              type="button"
                              className="pill-btn"
                              onClick={() => handleShareBill(v, meta.label)}
                            >
                              <Share2 size={13} /> Share
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {filteredVouchers.length > VOUCHER_PAGE_SIZE && (
              <div className="glass-card" style={{ padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderRadius: '14px' }}>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={voucherPage <= 1}
                  onClick={() => { setVoucherPage((p) => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  style={{ opacity: voucherPage <= 1 ? 0.45 : 1 }}
                >
                  <ChevronLeft size={14} /> Prev
                </button>
                <span style={{ fontSize: '12px', color: 'var(--muted)', fontWeight: 600 }}>
                  Page {voucherPage} / {voucherTotalPages} • {filteredVouchers.length} vouchers
                </span>
                <button
                  type="button"
                  className="pill-btn"
                  disabled={voucherPage >= voucherTotalPages}
                  onClick={() => { setVoucherPage((p) => Math.min(voucherTotalPages, p + 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  style={{ opacity: voucherPage >= voucherTotalPages ? 0.45 : 1 }}
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            )}
          </>
        )}

        {/* ================= TAB 4: PROFILE ================= */}
        {activeTab === 'profile' && (
          <div className="glass-card" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '14px',
                  background: 'rgba(56, 189, 248, 0.2)',
                  border: '1px solid rgba(56, 189, 248, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <User size={20} color="#38bdf8" />
              </div>
              <div>
                <div style={{ fontSize: '16px', fontWeight: 700 }}>{user.name}</div>
                <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                  Role: {user.role} • Prefix: {user.prefix}
                </div>
              </div>
            </div>

            <div style={{ fontSize: '12.5px', color: 'var(--muted)', background: 'rgba(255,255,255,0.03)', padding: '12px', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#6ee7b7', fontWeight: 600, marginBottom: '2px' }}>
                <CheckCircle2 size={14} /> Connected to Supabase PostgreSQL
              </div>
              <div>Total Synced Bills: {bills.length}</div>
              <div>Active Orders: {orderBills.length}</div>
              <div>Tracked Stock Items: {stockList.length}</div>
              <div>Known Parties: {allPartyNames.length}</div>
            </div>

            <button
              type="button"
              className="pill-btn"
              onClick={handleLogout}
              style={{
                justifyContent: 'center',
                padding: '12px',
                borderRadius: '12px',
                borderColor: 'rgba(253, 164, 175, 0.4)',
                color: '#fda4af',
                background: 'rgba(244, 63, 94, 0.14)'
              }}
            >
              <LogOut size={15} />
              <span>Logout</span>
            </button>
          </div>
        )}
      </main>

      {/* NEW ORDER BOTTOM SHEET */}
      {showNewOrder && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 70,
            background: 'rgba(2, 6, 23, 0.78)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center'
          }}
        >
          <div
            className="glass-card"
            style={{
              width: '100%',
              maxWidth: '480px',
              borderBottomLeftRadius: 0,
              borderBottomRightRadius: 0,
              padding: '18px 16px 44vh',
              maxHeight: '92vh',
              overflowY: 'auto',
              background: '#0b1224'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', gap: '8px', position: 'sticky', top: '-18px', background: '#0b1224', paddingTop: '6px', paddingBottom: '10px', zIndex: 30, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
              <div style={{ fontSize: '16px', fontWeight: 800 }}>New Mobile Order</div>
              <button
                type="button"
                className="pill-btn"
                onClick={() => setShowNewOrder(false)}
                style={{ padding: '6px' }}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveNewOrder} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Party Name with Live Search Autocomplete (Opens Upward) */}
              <div style={{ position: 'relative' }}>
                <input
                  id="order-party-input"
                  className="glass-input"
                  placeholder="Search / Enter Party Name *"
                  enterKeyHint="next"
                  value={newParty}
                  onFocus={(e) => { setShowPartySuggest(true); focusScroll(e.currentTarget); }}
                  onBlur={() => setTimeout(() => setShowPartySuggest(false), 180)}
                  onChange={(e) => {
                    setNewParty(e.target.value);
                    setShowPartySuggest(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.keyCode === 13) {
                      e.preventDefault();
                      setShowPartySuggest(false);
                      focusOrderField('order-draft-name');
                    }
                  }}
                  required
                />
                {showPartySuggest && partySuggestions.length > 0 && (
                  <div className="suggest-box suggest-box-up">
                    {partySuggestions.map((p) => (
                      <button
                        key={p}
                        type="button"
                        className="suggest-item"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setNewParty(p);
                          setShowPartySuggest(false);
                        }}
                      >
                        <span>{p}</span>
                        <span style={{ fontSize: '11px', color: 'var(--blue)' }}>Select</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Delivery Date (Mal bhejne ki date) */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '8px 12px', borderRadius: '12px', background: 'rgba(15, 23, 42, 0.65)', border: '1px solid rgba(255, 255, 255, 0.14)' }}>
                <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--muted)' }}>Delivery Date</span>
                <input
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  style={{ background: 'transparent', border: 'none', color: '#fff', fontSize: '13.5px', fontWeight: 700, outline: 'none', colorScheme: 'dark' }}
                />
              </div>

              {/* Single Clean Entry Bar (Item/Shortcut + QTY | U CAP | L CAP) */}
              <div style={{ position: 'relative', padding: '11px', borderRadius: '14px', background: editingRowIdx !== null ? 'rgba(245, 158, 11, 0.1)' : 'rgba(56, 189, 248, 0.08)', border: editingRowIdx !== null ? '1px solid rgba(251, 191, 36, 0.45)' : '1px solid rgba(56, 189, 248, 0.28)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: editingRowIdx !== null ? '#fbbf24' : '#7dd3fc' }}>
                    {editingRowIdx !== null ? `Editing Row #${editingRowIdx + 1}` : 'Add Item Entry'}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button
                      type="button"
                      className={`pill-btn ${numKeyboardMode ? 'active' : ''}`}
                      style={{
                        padding: '3px 9px',
                        fontSize: '10.5px',
                        background: numKeyboardMode ? 'rgba(245, 158, 11, 0.25)' : 'rgba(255,255,255,0.08)',
                        borderColor: numKeyboardMode ? 'rgba(251, 191, 36, 0.6)' : 'rgba(255,255,255,0.18)',
                        color: numKeyboardMode ? '#fde68a' : '#e2e8f0'
                      }}
                      onClick={() => setNumKeyboardMode((v) => !v)}
                    >
                      {numKeyboardMode ? '123 NUM' : 'ABC KEY'}
                    </button>
                    <button
                      type="button"
                      className={`pill-btn ${shortcutMode ? 'active' : ''}`}
                      style={{ padding: '3px 9px', fontSize: '10.5px' }}
                      onClick={() => setShortcutMode((v) => !v)}
                    >
                      <Sparkles size={10} />
                      <span>Shortcuts: {shortcutMode ? 'ON' : 'OFF'} ({conversions.length})</span>
                    </button>
                  </div>
                </div>

                <input
                  id="order-draft-name"
                  className="glass-input"
                  inputMode={numKeyboardMode ? 'decimal' : 'text'}
                  enterKeyHint="next"
                  placeholder={numKeyboardMode ? 'Shortcut (e.g. 2161 → C.M 161) + Enter' : 'Item Name ya Shortcut + Enter'}
                  value={draftItem.name}
                  onFocus={(e) => { setShowItemSuggest(true); focusScroll(e.currentTarget); }}
                  onBlur={() => {
                    setTimeout(() => {
                      setShowItemSuggest(false);
                      setDraftItem((prev) => {
                        const exp = resolveShortcut(prev.name);
                        if (!exp) return prev;
                        return {
                          ...prev,
                          name: exp.itemName,
                          uCap: prev.uCap || (exp.uCap && exp.uCap !== '0' ? exp.uCap : ''),
                          lCap: prev.lCap || (exp.lCap && exp.lCap !== '0' ? exp.lCap : '')
                        };
                      });
                    }, 180);
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (shortcutMode && val.endsWith(' ')) {
                      const exp = resolveShortcut(val.trim());
                      if (exp) {
                        setDraftItem((prev) => ({
                          ...prev,
                          name: exp.itemName,
                          uCap: prev.uCap || (exp.uCap && exp.uCap !== '0' ? exp.uCap : ''),
                          lCap: prev.lCap || (exp.lCap && exp.lCap !== '0' ? exp.lCap : '')
                        }));
                        setShowItemSuggest(false);
                        focusOrderField('order-draft-qty');
                        return;
                      }
                    }
                    setDraftItem((prev) => ({ ...prev, name: val }));
                    setShowItemSuggest(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.keyCode === 13) {
                      e.preventDefault();
                      const exp = resolveShortcut(draftItem.name);
                      if (exp) {
                        setDraftItem((prev) => ({
                          ...prev,
                          name: exp.itemName,
                          uCap: prev.uCap || (exp.uCap && exp.uCap !== '0' ? exp.uCap : ''),
                          lCap: prev.lCap || (exp.lCap && exp.lCap !== '0' ? exp.lCap : '')
                        }));
                      }
                      setShowItemSuggest(false);
                      focusOrderField('order-draft-qty');
                    }
                  }}
                />

                {/* Upward Autocomplete for Shortcuts & Stock */}
                {showItemSuggest && (() => {
                  const q = draftItem.name.trim().toLowerCase();
                  const liveExp = resolveShortcut(draftItem.name);
                  const scMatches = shortcutMode
                    ? sortedShortcuts
                        .filter((s) => !q || s.scLower.includes(q) || s.conv.toLowerCase().includes(q))
                        .slice(0, 4)
                    : [];
                  const stkMatches = stockList
                    .filter((s) => !q || s.itemName.toLowerCase().includes(q))
                    .slice(0, 6);

                  if (!liveExp && scMatches.length === 0 && stkMatches.length === 0) return null;
                  return (
                    <div className="suggest-box suggest-box-up">
                      {liveExp && (
                        <button
                          type="button"
                          className="suggest-item"
                          style={{ background: 'rgba(56, 189, 248, 0.14)' }}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setDraftItem((prev) => ({
                              ...prev,
                              name: liveExp.itemName,
                              uCap: prev.uCap || (liveExp.uCap && liveExp.uCap !== '0' ? liveExp.uCap : ''),
                              lCap: prev.lCap || (liveExp.lCap && liveExp.lCap !== '0' ? liveExp.lCap : '')
                            }));
                            setShowItemSuggest(false);
                            focusOrderField('order-draft-qty');
                          }}
                        >
                          <span style={{ color: '#7dd3fc', fontWeight: 700 }}>Expand → {liveExp.itemName}</span>
                          <span style={{ fontSize: '10.5px', color: '#6ee7b7' }}>Tap / Enter</span>
                        </button>
                      )}
                      {scMatches.map((c) => (
                        <button
                          key={`sc-${c.sc}`}
                          type="button"
                          className="suggest-item"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setDraftItem((prev) => ({
                              ...prev,
                              name: c.conv,
                              uCap: prev.uCap || (c.uCap && c.uCap !== '0' ? c.uCap : ''),
                              lCap: prev.lCap || (c.lCap && c.lCap !== '0' ? c.lCap : '')
                            }));
                            setShowItemSuggest(false);
                            focusOrderField('order-draft-qty');
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '6px', background: 'rgba(251,191,36,0.2)', color: '#fbbf24', fontWeight: 700 }}>{c.sc}</span>
                            <span>→ {c.conv}</span>
                          </span>
                          <span style={{ fontSize: '10.5px', color: '#7dd3fc' }}>Prefix</span>
                        </button>
                      ))}
                      {stkMatches.map((s) => {
                        const { baseName, sizeLabel } = splitItemAndSize(s.itemName);
                        return (
                          <button
                            key={s.itemName}
                            type="button"
                            className="suggest-item"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setDraftItem((prev) => ({ ...prev, name: baseName }));
                              setShowItemSuggest(false);
                              focusOrderField('order-draft-qty');
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                              <span>{baseName}</span>
                              <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '9999px', background: 'rgba(56,189,248,0.16)', color: '#7dd3fc' }}>{sizeLabel}</span>
                            </span>
                            <span style={{ fontSize: '11px', color: s.freeQty > 0 ? '#6ee7b7' : '#fda4af' }}>Free: {s.freeQty}</span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}

                {/* 3 Columns: QTY | U CAP | L CAP + Add Button */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: '7px', alignItems: 'end' }}>
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 700, color: '#6ee7b7', marginBottom: '2px' }}>QTY</div>
                    <input
                      id="order-draft-qty"
                      className="glass-input"
                      type="number"
                      inputMode="decimal"
                      enterKeyHint="next"
                      placeholder="0"
                      value={draftItem.qty}
                      onFocus={(e) => focusScroll(e.currentTarget)}
                      onChange={(e) => setDraftItem((p) => ({ ...p, qty: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); focusOrderField('order-draft-ucap'); }
                      }}
                      style={{ padding: '9px 6px', textAlign: 'center', fontWeight: 700 }}
                    />
                  </div>
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 700, color: '#7dd3fc', marginBottom: '2px' }}>U CAP</div>
                    <input
                      id="order-draft-ucap"
                      className="glass-input"
                      type="number"
                      inputMode="decimal"
                      enterKeyHint="next"
                      placeholder="0"
                      value={draftItem.uCap}
                      onFocus={(e) => focusScroll(e.currentTarget)}
                      onChange={(e) => setDraftItem((p) => ({ ...p, uCap: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); focusOrderField('order-draft-lcap'); }
                      }}
                      style={{ padding: '9px 6px', textAlign: 'center', fontWeight: 700 }}
                    />
                  </div>
                  <div>
                    <div style={{ fontSize: '10px', fontWeight: 700, color: '#d8b4fe', marginBottom: '2px' }}>L CAP</div>
                    <input
                      id="order-draft-lcap"
                      className="glass-input"
                      type="number"
                      inputMode="decimal"
                      enterKeyHint="done"
                      placeholder="0"
                      value={draftItem.lCap}
                      onFocus={(e) => focusScroll(e.currentTarget)}
                      onChange={(e) => setDraftItem((p) => ({ ...p, lCap: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); commitDraftRow(); }
                      }}
                      style={{ padding: '9px 6px', textAlign: 'center', fontWeight: 700 }}
                    />
                  </div>
                  <button
                    type="button"
                    className="pill-btn active"
                    onClick={commitDraftRow}
                    style={{ height: '38px', borderRadius: '10px', padding: '0 13px' }}
                  >
                    {editingRowIdx !== null ? 'Update' : '+ Add'}
                  </button>
                </div>
              </div>

              {/* Clean Order Items Table (Tap any row to Edit!) */}
              <div style={{ borderRadius: '12px', border: '1px solid rgba(255,255,255,0.1)', overflow: 'hidden', background: 'rgba(255,255,255,0.025)' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 48px 48px 48px 28px', gap: '4px', padding: '7px 10px', background: 'rgba(255,255,255,0.05)', fontSize: '10px', fontWeight: 700, color: 'var(--muted)' }}>
                  <span>ITEM ({orderRows.length})</span>
                  <span style={{ textAlign: 'right', color: '#6ee7b7' }}>QTY</span>
                  <span style={{ textAlign: 'right', color: '#7dd3fc' }}>U</span>
                  <span style={{ textAlign: 'right', color: '#d8b4fe' }}>L</span>
                  <span />
                </div>
                {orderRows.length === 0 ? (
                  <div style={{ padding: '14px', textAlign: 'center', fontSize: '12px', color: 'var(--muted)' }}>
                    Upar item & qty enter karke <strong>Enter</strong> ya <strong>+ Add</strong> dabayein.
                  </div>
                ) : (
                  orderRows.map((row, idx) => (
                    <div
                      key={idx}
                      onClick={() => {
                        setDraftItem(row);
                        setEditingRowIdx(idx);
                        focusOrderField('order-draft-name');
                      }}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 48px 48px 48px 28px',
                        gap: '4px',
                        padding: '8px 10px',
                        fontSize: '12.5px',
                        alignItems: 'center',
                        borderTop: '1px solid rgba(255,255,255,0.06)',
                        background: editingRowIdx === idx ? 'rgba(245, 158, 11, 0.14)' : 'transparent',
                        cursor: 'pointer'
                      }}
                    >
                      <span style={{ color: '#fff', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.name}</span>
                      <span style={{ textAlign: 'right', color: '#6ee7b7', fontWeight: 700 }}>{row.qty || 0}</span>
                      <span style={{ textAlign: 'right', color: '#7dd3fc' }}>{row.uCap || 0}</span>
                      <span style={{ textAlign: 'right', color: '#d8b4fe' }}>{row.lCap || 0}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOrderRows((prev) => prev.filter((_, i) => i !== idx));
                          if (editingRowIdx === idx) {
                            setEditingRowIdx(null);
                            setDraftItem({ name: '', qty: '', uCap: '', lCap: '' });
                          }
                        }}
                        style={{ background: 'none', border: 'none', color: '#fda4af', padding: '2px', cursor: 'pointer', display: 'flex', justifyContent: 'center' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <button type="submit" className="primary-btn" disabled={savingOrder}>
                {savingOrder ? 'Saving to Cloud...' : `Save Order (${orderRows.length} Items)`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* BOTTOM NAVIGATION */}
      <nav className="bottom-nav">
        <button
          type="button"
          className={`nav-item ${activeTab === 'stock' ? 'active' : ''}`}
          onClick={() => setActiveTab('stock')}
        >
          <Package size={19} />
          <span>Stock</span>
        </button>
        <button
          type="button"
          className={`nav-item ${activeTab === 'orders' ? 'active' : ''}`}
          onClick={() => setActiveTab('orders')}
        >
          <ShoppingBag size={19} />
          <span>Orders</span>
        </button>
        <button
          type="button"
          className={`nav-item ${activeTab === 'vouchers' ? 'active' : ''}`}
          onClick={() => setActiveTab('vouchers')}
        >
          <FileText size={19} />
          <span>Vouchers</span>
        </button>
        <button
          type="button"
          className={`nav-item ${activeTab === 'profile' ? 'active' : ''}`}
          onClick={() => setActiveTab('profile')}
        >
          <User size={19} />
          <span>Account</span>
        </button>
      </nav>
    </div>
  );
}
