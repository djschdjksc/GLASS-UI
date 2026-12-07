export interface FinancialYearOption {
  id: string; // e.g. '2026-2027' or 'ALL'
  label: string; // e.g. 'FY 2026-27' or 'All Years'
  startDate: string; // 'YYYY-MM-DD' or ''
  endDate: string; // 'YYYY-MM-DD' or ''
}

const FY_STORAGE_KEY = 'glass_active_fy_id_v1';

export function getFinancialYearRange(fyId: string): { startDate: string; endDate: string } {
  if (!fyId || fyId === 'ALL') {
    return { startDate: '', endDate: '' };
  }
  const match = fyId.match(/^(\d{4})-(\d{4})$/);
  if (!match) return { startDate: '', endDate: '' };
  const startYear = parseInt(match[1], 10);
  const endYear = parseInt(match[2], 10);
  return {
    startDate: `${startYear}-04-01`,
    endDate: `${endYear}-03-31`
  };
}

export function getCurrentFinancialYearId(refDate = new Date()): string {
  const year = refDate.getFullYear();
  const month = refDate.getMonth() + 1; // 1-12
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

export function formatFyLabel(fyId: string): string {
  if (!fyId || fyId === 'ALL') return 'All Years';
  const match = fyId.match(/^(\d{4})-(\d{4})$/);
  if (!match) return fyId;
  return `FY ${match[1]}-${match[2].slice(2)}`;
}

export function getFinancialYearOptions(dates: string[] = []): FinancialYearOption[] {
  const currentFy = getCurrentFinancialYearId();
  const currentStart = parseInt(currentFy.split('-')[0], 10);

  let minStart = currentStart - 2;
  let maxStart = currentStart + 1;

  for (const d of dates) {
    const clean = (d || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) continue;
    const y = parseInt(clean.slice(0, 4), 10);
    const m = parseInt(clean.slice(5, 7), 10);
    const fyStart = m >= 4 ? y : y - 1;
    if (fyStart < minStart) minStart = fyStart;
    if (fyStart > maxStart) maxStart = fyStart;
  }

  const options: FinancialYearOption[] = [
    { id: 'ALL', label: 'All Years', startDate: '', endDate: '' }
  ];

  for (let sy = maxStart; sy >= minStart; sy--) {
    const id = `${sy}-${sy + 1}`;
    options.push({
      id,
      label: `FY ${sy}-${String(sy + 1).slice(2)}`,
      startDate: `${sy}-04-01`,
      endDate: `${sy + 1}-03-31`
    });
  }
  return options;
}

export function getActiveFinancialYearId(): string {
  try {
    return localStorage.getItem(FY_STORAGE_KEY) || getCurrentFinancialYearId();
  } catch {
    return getCurrentFinancialYearId();
  }
}

export function setActiveFinancialYearId(fyId: string): void {
  try {
    localStorage.setItem(FY_STORAGE_KEY, fyId || 'ALL');
    window.dispatchEvent(new CustomEvent('fy_changed', { detail: fyId || 'ALL' }));
  } catch {}
}

export function isDateInFinancialYear(dateStr: string, fyId: string): boolean {
  if (!fyId || fyId === 'ALL') return true;
  const { startDate, endDate } = getFinancialYearRange(fyId);
  if (!startDate || !endDate) return true;
  const clean = (dateStr || '').slice(0, 10);
  if (!clean) return false;
  return clean >= startDate && clean <= endDate;
}
