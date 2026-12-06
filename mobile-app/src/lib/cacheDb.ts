import type { MobileBill } from './supabase';

const DB_NAME = 'glass_mobile_cache_v1';
const DB_VERSION = 2;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('bills')) {
        db.createObjectStore('bills', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('parties')) {
        db.createObjectStore('parties', { keyPath: 'name' });
      }
      if (!db.objectStoreNames.contains('vouchers')) {
        db.createObjectStore('vouchers', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('conversions')) {
        db.createObjectStore('conversions', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getMeta(key: string): Promise<string> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('meta', 'readonly');
    const req = tx.objectStore('meta').get(key);
    req.onsuccess = () => resolve(req.result?.value || '');
    req.onerror = () => resolve('');
  });
}

export async function setMeta(key: string, value: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ key, value });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllCachedBills(): Promise<MobileBill[]> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('bills', 'readonly');
    const req = tx.objectStore('bills').getAll();
    req.onsuccess = () => {
      const rows = (req.result || []) as MobileBill[];
      rows.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
      resolve(rows);
    };
    req.onerror = () => resolve([]);
  });
}

export async function putBillsBatch(bills: MobileBill[]): Promise<void> {
  if (!bills.length) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('bills', 'readwrite');
    const store = tx.objectStore('bills');
    for (const b of bills) {
      store.put(b);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteCachedBill(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('bills', 'readwrite');
    tx.objectStore('bills').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function getAllCachedParties(): Promise<string[]> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('parties', 'readonly');
    const req = tx.objectStore('parties').getAll();
    req.onsuccess = () => resolve((req.result || []).map((r: any) => r.name));
    req.onerror = () => resolve([]);
  });
}

export async function putPartiesBatch(names: string[]): Promise<void> {
  if (!names.length) return;
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('parties', 'readwrite');
    const store = tx.objectStore('parties');
    for (const name of names) {
      if (name) store.put({ name });
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function getAllCachedVouchers(): Promise<any[]> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('vouchers', 'readonly');
    const req = tx.objectStore('vouchers').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => resolve([]);
  });
}

export async function putVouchersBatch(vouchers: any[]): Promise<void> {
  if (!vouchers.length) return;
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('vouchers', 'readwrite');
    const store = tx.objectStore('vouchers');
    for (const v of vouchers) {
      store.put(v);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function getAllCachedConversions(): Promise<any[]> {
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('conversions', 'readonly');
    const req = tx.objectStore('conversions').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => resolve([]);
  });
}

export async function putConversionsBatch(rows: any[]): Promise<void> {
  if (!rows.length) return;
  const db = await openDb();
  return new Promise((resolve) => {
    const tx = db.transaction('conversions', 'readwrite');
    const store = tx.objectStore('conversions');
    for (const r of rows) {
      store.put(r);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}
