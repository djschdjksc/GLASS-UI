import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  History, 
  Search, 
  X, 
  Check, 
  ArrowRight, 
  Calendar, 
  Building2, 
  Package, 
  Sparkles,
  CheckSquare,
  Square,
  Clock,
  Tag
} from 'lucide-react';
import { localDb } from '../services/db/localDb';
import type { FinishedItem, RawItem } from '../types';
import { Tooltip, Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from './ui/shadcn';

export interface RateHistoryItem {
  id: string;
  mould: string;
  latestPrice: number;
  latestDate: string;
  latestToken: string;
  latestParty: string;
  timeAgo: string;
  isInCurrentBill: boolean;
  hasBilledToParty: boolean;
  partyLatestPrice?: number;
  partyLatestDate?: string;
  partyLatestToken?: string;
  partyTimeAgo?: string;
  overallLatestPrice: number;
  overallLatestDate: string;
  overallLatestToken: string;
  overallLatestParty: string;
  overallTimeAgo: string;
  history: {
    price: number;
    date: string;
    token: string;
    party: string;
  }[];
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentParty: string;
  currentFinishedItems: FinishedItem[];
  rawItems: RawItem[];
  onApplyRates: (selectedItems: { mould: string; price: number }[]) => void;
}

// Calculate relative time ago for "Kab Gaya" display
export function formatTimeAgo(dateStr: string): string {
  if (!dateStr) return 'Recent';
  const billDate = new Date(dateStr);
  if (isNaN(billDate.getTime())) return dateStr;
  const now = new Date();
  const diffMs = now.getTime() - billDate.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return 'Recent';
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths === 1) return '1 mo ago';
  if (diffMonths < 12) return `${diffMonths} mos ago`;
  const diffYears = Math.floor(diffDays / 365);
  return `${diffYears} yr${diffYears > 1 ? 's' : ''} ago`;
}

// Robust party matching matching variations, roots, and substrings
export function isPartyMatch(bParty: string, currentParty: string): boolean {
  if (!bParty || !currentParty) return false;
  const p1 = bParty.toLowerCase().trim();
  const p2 = currentParty.toLowerCase().trim();
  if (p1 === p2) return true;
  if (p1.includes(p2) || p2.includes(p1)) return true;
  const clean1 = p1.replace(/[-–—(),.]/g, ' ').replace(/\s+/g, ' ').trim();
  const clean2 = p2.replace(/[-–—(),.]/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean1 === clean2 || clean1.includes(clean2) || clean2.includes(clean1)) return true;
  const root1 = p1.split('-')[0].trim();
  const root2 = p2.split('-')[0].trim();
  if (root1.length >= 3 && root2.length >= 3 && (root1 === root2 || root1.includes(root2) || root2.includes(root1))) {
    return true;
  }
  return false;
}

export const RateHistoryModal: React.FC<Props> = ({
  isOpen,
  onClose,
  currentParty,
  currentFinishedItems,
  rawItems,
  onApplyRates
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'party' | 'all' | 'current_bill'>('party');
  const [selectedMoulds, setSelectedMoulds] = useState<Set<string>>(new Set());
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Set default active tab on open:
  // When a party name is provided, default to that party's rate history!
  useEffect(() => {
    if (isOpen) {
      if (currentParty && currentParty.trim().length > 0) {
        setActiveTab('party');
      } else {
        setActiveTab('all');
      }
      setSearchQuery('');
    }
  }, [isOpen, currentParty]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [isOpen, onClose]);

  // Focus search input on open
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 80);
    }
  }, [isOpen]);

  // Active item names currently in draft bill
  const currentBillMouldNames = useMemo(() => {
    const names = new Set<string>();
    currentFinishedItems.forEach(f => {
      const m = (f.mould || '').trim();
      if (m && m !== 'Mould Name' && m !== '-') names.add(m.toLowerCase());
    });
    rawItems.forEach(r => {
      const n = (r.name || '').trim();
      if (n) names.add(n.toLowerCase());
    });
    return names;
  }, [currentFinishedItems, rawItems]);

  // Compute rate history for all unique items across all bills,
  // tracking both party-specific recent bill & overall recent bill (kab gaya & rate)
  const rateHistoryData = useMemo(() => {
    if (!isOpen) return { all: [], party: [] };

    const sourceBills = localDb.getBills();

    // Sort bills strictly from NEWEST/MOST RECENT to OLDEST
    const sortedBills = [...sourceBills].sort((a, b) => {
      const timeA = a.createdAt || (a.date ? new Date(a.date).getTime() : 0) || Number(a.token) || 0;
      const timeB = b.createdAt || (b.date ? new Date(b.date).getTime() : 0) || Number(b.token) || 0;
      return timeB - timeA;
    });

    // 1. Overall Map: mouldKey -> most recent bill info across ALL bills
    const globalMap = new Map<string, {
      mould: string;
      latestPrice: number;
      latestDate: string;
      latestToken: string;
      latestParty: string;
      history: { price: number; date: string; token: string; party: string }[];
    }>();

    // 2. Party Map: mouldKey -> most recent bill info specifically for currentParty
    const partyMap = new Map<string, {
      mould: string;
      latestPrice: number;
      latestDate: string;
      latestToken: string;
      latestParty: string;
      history: { price: number; date: string; token: string; party: string }[];
    }>();

    for (const bill of sortedBills) {
      const bParty = (bill.party || '').trim();
      const bDate = bill.date || '';
      const bToken = String(bill.token || '');
      const isThisParty = isPartyMatch(bParty, currentParty);

      for (const item of bill.finishedItems || []) {
        const rawMould = (item.mould || '').trim();
        const price = Number(item.price) || 0;
        if (!rawMould || rawMould === 'Mould Name' || rawMould === '-' || price <= 0) continue;

        const key = rawMould.toLowerCase();
        const entry = { price, date: bDate, token: bToken, party: bParty };

        // Global entry (first encounter is most recent because sorted newest-first)
        if (!globalMap.has(key)) {
          globalMap.set(key, {
            mould: rawMould,
            latestPrice: price,
            latestDate: bDate,
            latestToken: bToken,
            latestParty: bParty,
            history: [entry]
          });
        } else {
          const g = globalMap.get(key)!;
          if (g.history.length < 8) g.history.push(entry);
        }

        // Party entry (most recent bill specifically for currentParty)
        if (isThisParty) {
          if (!partyMap.has(key)) {
            partyMap.set(key, {
              mould: rawMould,
              latestPrice: price,
              latestDate: bDate,
              latestToken: bToken,
              latestParty: bParty,
              history: [entry]
            });
          } else {
            const p = partyMap.get(key)!;
            if (p.history.length < 8) p.history.push(entry);
          }
        }
      }
    }

    // Build party items list (sorted by latest bill date descending)
    const partyList: RateHistoryItem[] = [];
    partyMap.forEach((val, key) => {
      const isInCurrent = currentBillMouldNames.has(key);
      const gVal = globalMap.get(key);
      partyList.push({
        id: `rate-party-${key}`,
        mould: val.mould,
        latestPrice: val.latestPrice,
        latestDate: val.latestDate,
        latestToken: val.latestToken,
        latestParty: val.latestParty,
        timeAgo: formatTimeAgo(val.latestDate),
        hasBilledToParty: true,
        partyLatestPrice: val.latestPrice,
        partyLatestDate: val.latestDate,
        partyLatestToken: val.latestToken,
        partyTimeAgo: formatTimeAgo(val.latestDate),
        overallLatestPrice: gVal ? gVal.latestPrice : val.latestPrice,
        overallLatestDate: gVal ? gVal.latestDate : val.latestDate,
        overallLatestToken: gVal ? gVal.latestToken : val.latestToken,
        overallLatestParty: gVal ? gVal.latestParty : val.latestParty,
        overallTimeAgo: formatTimeAgo(gVal ? gVal.latestDate : val.latestDate),
        isInCurrentBill: isInCurrent,
        history: val.history
      });
    });
    partyList.sort((a, b) => {
      if (a.isInCurrentBill && !b.isInCurrentBill) return -1;
      if (!a.isInCurrentBill && b.isInCurrentBill) return 1;
      const tA = a.latestDate ? new Date(a.latestDate).getTime() : 0;
      const tB = b.latestDate ? new Date(b.latestDate).getTime() : 0;
      if (tA !== tB) return tB - tA;
      return a.mould.localeCompare(b.mould);
    });

    // Build all unique items list (sorted by party-billed first, then latest bill date descending)
    const allList: RateHistoryItem[] = [];
    globalMap.forEach((val, key) => {
      const isInCurrent = currentBillMouldNames.has(key);
      const pVal = partyMap.get(key);
      const hasParty = !!pVal;

      allList.push({
        id: `rate-all-${key}`,
        mould: val.mould,
        latestPrice: hasParty ? pVal.latestPrice : val.latestPrice,
        latestDate: hasParty ? pVal.latestDate : val.latestDate,
        latestToken: hasParty ? pVal.latestToken : val.latestToken,
        latestParty: hasParty ? pVal.latestParty : val.latestParty,
        timeAgo: formatTimeAgo(hasParty ? pVal.latestDate : val.latestDate),
        hasBilledToParty: hasParty,
        partyLatestPrice: pVal?.latestPrice,
        partyLatestDate: pVal?.latestDate,
        partyLatestToken: pVal?.latestToken,
        partyTimeAgo: pVal?.latestDate ? formatTimeAgo(pVal.latestDate) : undefined,
        overallLatestPrice: val.latestPrice,
        overallLatestDate: val.latestDate,
        overallLatestToken: val.latestToken,
        overallLatestParty: val.latestParty,
        overallTimeAgo: formatTimeAgo(val.latestDate),
        isInCurrentBill: isInCurrent,
        history: hasParty ? pVal.history : val.history
      });
    });
    allList.sort((a, b) => {
      if (a.isInCurrentBill && !b.isInCurrentBill) return -1;
      if (!a.isInCurrentBill && b.isInCurrentBill) return 1;
      if (a.hasBilledToParty && !b.hasBilledToParty) return -1;
      if (!a.hasBilledToParty && b.hasBilledToParty) return 1;
      const tA = a.latestDate ? new Date(a.latestDate).getTime() : 0;
      const tB = b.latestDate ? new Date(b.latestDate).getTime() : 0;
      if (tA !== tB) return tB - tA;
      return a.mould.localeCompare(b.mould);
    });

    return { all: allList, party: partyList };
  }, [isOpen, currentBillMouldNames, currentParty]);

  // Initial selection: select items in current bill by default
  useEffect(() => {
    if (isOpen) {
      const initial = new Set<string>();
      rateHistoryData.all.forEach(item => {
        if (item.isInCurrentBill) {
          initial.add(item.mould);
        }
      });
      setSelectedMoulds(initial);
    }
  }, [isOpen, rateHistoryData]);

  // Source list based on active tab
  const sourceData = useMemo(() => {
    if (activeTab === 'party') return rateHistoryData.party;
    return rateHistoryData.all;
  }, [rateHistoryData, activeTab]);

  // Filtered items based on tab & search
  const filteredData = useMemo(() => {
    return sourceData.filter(item => {
      // current_bill tab filter
      if (activeTab === 'current_bill' && !item.isInCurrentBill) return false;

      // Search filter across item name, price, party, token, date
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchesName = item.mould.toLowerCase().includes(q);
        const matchesParty = (item.latestParty || '').toLowerCase().includes(q) || (item.overallLatestParty || '').toLowerCase().includes(q);
        const matchesPrice = String(item.latestPrice).includes(q);
        const matchesToken = String(item.latestToken).includes(q) || String(item.overallLatestToken).includes(q);
        const matchesDate = (item.latestDate || '').toLowerCase().includes(q) || (item.timeAgo || '').toLowerCase().includes(q);
        if (!matchesName && !matchesParty && !matchesPrice && !matchesToken && !matchesDate) return false;
      }

      return true;
    });
  }, [sourceData, activeTab, searchQuery]);

  // Toggle selection
  const toggleSelect = (mould: string) => {
    setSelectedMoulds(prev => {
      const next = new Set(prev);
      if (next.has(mould)) next.delete(mould);
      else next.add(mould);
      return next;
    });
  };

  const handleSelectAll = () => {
    if (selectedMoulds.size === filteredData.length && filteredData.length > 0) {
      setSelectedMoulds(new Set());
    } else {
      const next = new Set<string>();
      filteredData.forEach(item => next.add(item.mould));
      setSelectedMoulds(next);
    }
  };

  const handleApply = () => {
    const allItems = [...rateHistoryData.all, ...rateHistoryData.party];
    const seen = new Set<string>();
    const toApply = allItems
      .filter(item => {
        if (!selectedMoulds.has(item.mould) || seen.has(item.mould)) return false;
        seen.add(item.mould);
        return true;
      })
      .map(item => ({
        mould: item.mould,
        price: item.latestPrice
      }));

    if (toApply.length === 0) {
      onClose();
      return;
    }

    onApplyRates(toApply);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.58)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        zIndex: 9999999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        animation: 'fadeIn 0.15s ease'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* macOS Tahoe Liquid Glass Modal */}
      <div
        style={{
          width: '840px',
          maxWidth: '96vw',
          maxHeight: '92vh',
          background: 'linear-gradient(155deg, rgba(28, 36, 52, 0.94) 0%, rgba(12, 16, 26, 0.97) 100%)',
          backdropFilter: 'blur(34px) saturate(200%)',
          WebkitBackdropFilter: 'blur(34px) saturate(200%)',
          border: '1px solid rgba(255, 255, 255, 0.16)',
          borderRadius: '22px',
          boxShadow: '0 32px 84px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          animation: 'antSlideDown 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
          fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header (Apple Liquid Glass Header) */}
        <div style={{
          padding: '18px 24px 14px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '12px',
          background: 'rgba(255, 255, 255, 0.03)'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '38px',
                height: '38px',
                borderRadius: '12px',
                background: 'rgba(56, 189, 248, 0.16)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <History size={18} color="#7dd3fc" />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h2 style={{
                    margin: 0,
                    fontSize: '16px',
                    fontWeight: 700,
                    color: '#ffffff',
                    letterSpacing: '-0.02em'
                  }}>
                    Recent Rate History
                  </h2>
                  {currentParty && (
                    <span style={{
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '2px 10px',
                      borderRadius: '999px',
                      backgroundColor: 'rgba(56, 189, 248, 0.16)',
                      border: '1px solid rgba(56, 189, 248, 0.35)',
                      color: '#7dd3fc'
                    }}>
                      Party: {currentParty}
                    </span>
                  )}
                </div>
                <p style={{
                  margin: '3px 0 0',
                  fontSize: '12px',
                  color: 'rgba(226, 232, 240, 0.65)'
                }}>
                  {currentParty
                    ? `Showing rate history & last bill date (kab gaya) for "${currentParty}".`
                    : 'Showing recent rate history of all unique items across all bills.'}
                </p>
              </div>
            </div>
          </div>

          <Tooltip title="Close (Esc)" side="bottom">
            <button
              type="button"
              onClick={onClose}
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '999px',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                color: 'rgba(226, 232, 240, 0.78)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              <X size={14} />
            </button>
          </Tooltip>
        </div>

        {/* Toolbar & Filters */}
        <div style={{
          padding: '12px 24px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          backgroundColor: 'rgba(255, 255, 255, 0.02)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px'
        }}>
          {/* Top Row: Search Input */}
          <div style={{ position: 'relative', width: '100%' }}>
            <Search
              size={15}
              color="rgba(226, 232, 240, 0.55)"
              style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }}
            />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search by item name, rate, token #, date or party..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                height: '36px',
                padding: '0 14px 0 36px',
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                borderRadius: '11px',
                color: '#ffffff',
                fontSize: '13px',
                outline: 'none',
                boxSizing: 'border-box',
                transition: 'border-color 0.15s ease, box-shadow 0.15s ease'
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = 'rgba(56, 189, 248, 0.55)';
                e.currentTarget.style.boxShadow = '0 0 0 3px rgba(56, 189, 248, 0.16)';
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.12)';
                e.currentTarget.style.boxShadow = 'none';
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{
                  position: 'absolute',
                  right: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: 'none',
                  borderRadius: '999px',
                  width: '20px',
                  height: '20px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'rgba(226, 232, 240, 0.75)',
                  cursor: 'pointer'
                }}
              >
                <X size={12} />
              </button>
            )}
          </div>

          {/* Bottom Row: Apple Segmented Tabs & Select All */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            <div style={{
              display: 'inline-flex',
              backgroundColor: 'rgba(255, 255, 255, 0.05)',
              padding: '3px',
              borderRadius: '11px',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              gap: '3px'
            }}>
              {currentParty && (
                <button
                  type="button"
                  onClick={() => setActiveTab('party')}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '8px',
                    border: activeTab === 'party' ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid transparent',
                    backgroundColor: activeTab === 'party' ? 'rgba(56, 189, 248, 0.2)' : 'transparent',
                    color: activeTab === 'party' ? '#7dd3fc' : 'rgba(226, 232, 240, 0.72)',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <Building2 size={13} />
                  <span>{currentParty} Items ({rateHistoryData.party.length})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('all')}
                style={{
                  padding: '5px 12px',
                  borderRadius: '8px',
                  border: activeTab === 'all' ? '1px solid rgba(255, 255, 255, 0.2)' : '1px solid transparent',
                  backgroundColor: activeTab === 'all' ? 'rgba(255, 255, 255, 0.12)' : 'transparent',
                  color: activeTab === 'all' ? '#ffffff' : 'rgba(226, 232, 240, 0.72)',
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  transition: 'all 0.15s ease'
                }}
              >
                <Package size={13} />
                <span>All Unique Items ({rateHistoryData.all.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('current_bill')}
                style={{
                  padding: '5px 12px',
                  borderRadius: '8px',
                  border: activeTab === 'current_bill' ? '1px solid rgba(255, 255, 255, 0.2)' : '1px solid transparent',
                  backgroundColor: activeTab === 'current_bill' ? 'rgba(255, 255, 255, 0.12)' : 'transparent',
                  color: activeTab === 'current_bill' ? '#ffffff' : 'rgba(226, 232, 240, 0.72)',
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  transition: 'all 0.15s ease'
                }}
              >
                <Sparkles size={13} />
                <span>In Current Bill ({rateHistoryData.all.filter(i => i.isInCurrentBill).length})</span>
              </button>
            </div>

            {/* Select All / Deselect Toggle */}
            <button
              type="button"
              onClick={handleSelectAll}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '999px',
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                color: '#f8fafc',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              {selectedMoulds.size === filteredData.length && filteredData.length > 0 ? (
                <>
                  <CheckSquare size={13} color="#7dd3fc" />
                  <span>Deselect All</span>
                </>
              ) : (
                <>
                  <Square size={13} color="rgba(226, 232, 240, 0.65)" />
                  <span>Select All ({filteredData.length})</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Items List Table */}
        <div style={{
          flex: 1,
          overflowY: 'auto',
          maxHeight: '460px',
          backgroundColor: 'transparent'
        }}>
          {filteredData.length === 0 ? (
            <div style={{
              padding: '60px 20px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '8px'
            }}>
              <Package size={32} color="rgba(226, 232, 240, 0.35)" />
              <div style={{ fontSize: '13px', fontWeight: 600, color: '#e2e8f0' }}>
                No rate history found
              </div>
              <div style={{ fontSize: '12px', color: 'rgba(226, 232, 240, 0.55)', maxWidth: '340px' }}>
                {activeTab === 'party'
                  ? `No previous bills found with items for "${currentParty}". Switch to "All Unique Items" to view rates from all bills.`
                  : activeTab === 'current_bill'
                  ? 'No previous sales history recorded for the items currently in this draft bill.'
                  : 'No items match your search filter.'}
              </div>
            </div>
          ) : (
            <Table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <TableHeader style={{
                position: 'sticky',
                top: 0,
                zIndex: 10,
                backgroundColor: 'rgba(18, 24, 36, 0.90)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)'
              }}>
                <TableRow style={{
                  borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
                  fontSize: '11px',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: 'rgba(226, 232, 240, 0.65)'
                }}>
                  <TableHead style={{ padding: '10px 12px', width: '38px', textAlign: 'center' }}></TableHead>
                  <TableHead style={{ padding: '10px 14px' }}>Item / Mould Specification</TableHead>
                  <TableHead style={{ padding: '10px 14px', textAlign: 'right' }}>Recent Rate</TableHead>
                  <TableHead style={{ padding: '10px 14px' }}>Most Recent Bill (Kab Gaya)</TableHead>
                  <TableHead style={{ padding: '10px 14px' }}>Billed Party Context</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredData.map((item) => {
                  const isSelected = selectedMoulds.has(item.mould);

                  return (
                    <TableRow
                      key={item.id}
                      onClick={() => toggleSelect(item.mould)}
                      style={{
                        borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
                        backgroundColor: isSelected ? 'rgba(56, 189, 248, 0.14)' : 'transparent',
                        boxShadow: isSelected ? 'inset 3px 0 0 #38bdf8' : 'none',
                        cursor: 'pointer',
                        transition: 'background-color 0.12s ease',
                        fontSize: '12.5px'
                      }}
                    >
                      {/* Checkbox */}
                      <TableCell style={{ padding: '10px 12px', textAlign: 'center' }}>
                        <div style={{
                          width: '17px',
                          height: '17px',
                          borderRadius: '6px',
                          border: isSelected ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.25)',
                          backgroundColor: isSelected ? '#38bdf8' : 'rgba(255, 255, 255, 0.05)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          margin: '0 auto',
                          transition: 'all 0.12s ease'
                        }}>
                          {isSelected && <Check size={11} color="#09090b" strokeWidth={3} />}
                        </div>
                      </TableCell>

                      {/* Mould Specification */}
                      <TableCell style={{ padding: '10px 14px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 600, color: '#fafafa', fontSize: '13px' }}>
                            {item.mould}
                          </span>
                          {item.isInCurrentBill && (
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 600,
                              padding: '1px 6px',
                              borderRadius: '4px',
                              backgroundColor: 'rgba(56, 189, 248, 0.15)',
                              border: '1px solid rgba(56, 189, 248, 0.35)',
                              color: '#38bdf8'
                            }}>
                              In Current Bill
                            </span>
                          )}
                          {currentParty && item.hasBilledToParty && activeTab === 'all' && (
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 600,
                              padding: '1px 6px',
                              borderRadius: '4px',
                              backgroundColor: 'rgba(52, 211, 153, 0.12)',
                              border: '1px solid rgba(52, 211, 153, 0.3)',
                              color: '#34d399'
                            }}>
                              Billed to {currentParty}
                            </span>
                          )}
                          {currentParty && !item.hasBilledToParty && activeTab === 'all' && (
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 600,
                              padding: '1px 6px',
                              borderRadius: '4px',
                              backgroundColor: 'rgba(251, 191, 36, 0.1)',
                              border: '1px solid rgba(251, 191, 36, 0.25)',
                              color: '#fbbf24'
                            }}>
                              New for this party
                            </span>
                          )}
                        </div>
                      </TableCell>

                      {/* Recent Rate */}
                      <TableCell style={{ padding: '10px 14px', textAlign: 'right' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                          <span style={{
                            fontWeight: 700,
                            fontSize: '14px',
                            color: '#34d399',
                            fontFamily: "'JetBrains Mono', monospace"
                          }}>
                            ₹{item.latestPrice.toLocaleString('en-IN')}
                          </span>
                          {item.history.length > 1 && (
                            <span style={{ fontSize: '10px', color: '#71717a' }}>
                              Prev: ₹{item.history[1].price.toLocaleString('en-IN')}
                            </span>
                          )}
                        </div>
                      </TableCell>

                      {/* Sabse Recent Bill Kab Gaya (Date, Token, Time Ago) */}
                      <TableCell style={{ padding: '10px 14px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                          <Calendar size={13} style={{ color: '#38bdf8', flexShrink: 0 }} />
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span style={{ color: '#38bdf8', fontWeight: 700, fontSize: '12px' }}>
                                #{item.latestToken || '—'}
                              </span>
                              <span style={{ color: '#71717a', fontSize: '11px' }}>•</span>
                              <span style={{ color: '#e4e4e7', fontSize: '12px', fontWeight: 500 }}>
                                {item.latestDate || '—'}
                              </span>
                            </div>
                            <span style={{
                              fontSize: '10.5px',
                              fontWeight: 600,
                              color: item.timeAgo.includes('Today') || item.timeAgo.includes('Yesterday') || item.timeAgo.includes('d ago') ? '#34d399' : '#a1a1aa'
                            }}>
                              {item.timeAgo || 'Recent'}
                            </span>
                          </div>
                        </div>
                      </TableCell>

                      {/* Billed Party Context */}
                      <TableCell style={{ padding: '10px 14px', color: '#d4d4d8' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <Building2 size={12} style={{ color: item.hasBilledToParty ? '#38bdf8' : '#71717a', flexShrink: 0 }} />
                            <span style={{
                              fontWeight: item.hasBilledToParty ? 600 : 400,
                              color: item.hasBilledToParty ? '#fafafa' : '#a1a1aa',
                              fontSize: '12px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              maxWidth: '180px'
                            }}>
                              {item.latestParty || 'Standard Account'}
                            </span>
                          </div>
                          {item.history.length > 1 && (
                            <span style={{ fontSize: '10px', color: '#71717a', paddingLeft: '17px' }}>
                              {item.history.length} bills recorded
                            </span>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>

        {/* Footer (Apple Liquid Glass Footer) */}
        <div style={{
          padding: '14px 24px',
          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
          backgroundColor: 'rgba(255, 255, 255, 0.03)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px'
        }}>
          {/* Left stats */}
          <div style={{ fontSize: '12px', color: 'rgba(226, 232, 240, 0.65)' }}>
            <span>Selected: </span>
            <strong style={{ color: '#ffffff' }}>{selectedMoulds.size}</strong> of {filteredData.length} items
          </div>

          {/* Right Action Buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {/* Cancel Button */}
            <button
              type="button"
              onClick={onClose}
              style={{
                height: '36px',
                padding: '0 16px',
                borderRadius: '999px',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                color: '#f8fafc',
                fontSize: '13px',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                transition: 'all 0.15s ease'
              }}
            >
              Cancel (Esc)
            </button>

            {/* Load Button (Apple Liquid Blue Pill) */}
            <button
              type="button"
              onClick={handleApply}
              disabled={selectedMoulds.size === 0}
              style={{
                height: '36px',
                padding: '0 20px',
                borderRadius: '999px',
                border: selectedMoulds.size > 0 ? '1px solid rgba(125, 211, 252, 0.45)' : '1px solid rgba(255, 255, 255, 0.08)',
                background: selectedMoulds.size > 0
                  ? 'linear-gradient(135deg, #38bdf8 0%, #0284c7 100%)'
                  : 'rgba(255, 255, 255, 0.06)',
                color: selectedMoulds.size > 0 ? '#ffffff' : 'rgba(226, 232, 240, 0.35)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: selectedMoulds.size > 0 ? 'pointer' : 'not-allowed',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: selectedMoulds.size > 0 ? '0 8px 20px rgba(2, 132, 199, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.35)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              <Check size={14} />
              <span>Load Rates into Bill ({selectedMoulds.size})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
