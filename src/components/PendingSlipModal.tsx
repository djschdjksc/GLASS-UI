import React, { useState, useMemo } from 'react';
import { X, Clock, Check, Printer, FileDiff, CheckCircle2, Receipt } from 'lucide-react';
import { Select, Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from './ui/shadcn';
import { localDb } from '../services/db/localDb';
import type { BillRecord } from '../services/db/schema';
import type { RawItem, BillHeader } from '../types';
import { macAudio } from '../utils/macAudio';
import { AnimatedCounter } from './common/AnimatedCounter';
import { getUserProfile, getNextUserToken } from '../services/supabaseClient';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentHeader: BillHeader;
  currentRawItems: RawItem[];
  dynamicCols: { field: string; label: string }[];
  onApplyPendingSlip: (pendingHeader: BillHeader, pendingRawItems: RawItem[], noteText: string) => void;
  onDirectPrintPending?: (header: BillHeader, rawItems: RawItem[]) => void;
  onToast: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const PendingSlipModal: React.FC<Props> = ({
  isOpen,
  onClose,
  currentHeader,
  currentRawItems,
  dynamicCols,
  onApplyPendingSlip,
  onDirectPrintPending,
  onToast
}) => {
  // Slip 1: Main Order Slip (jisme se maal nikalna hai)
  const [mainSlipToken, setMainSlipToken] = useState<string>('');

  // Slip 2: Dispatched Slip (jo maal chala gaya)
  const [dispSlipToken, setDispSlipToken] = useState<string>('');

  const allSavedBills = useMemo(() => {
    return localDb.getBills().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }, [isOpen]);

  // Find Main Bill
  const mainBill: BillRecord | undefined = useMemo(() => {
    if (!mainSlipToken) return undefined;
    const clean = mainSlipToken.trim();
    return allSavedBills.find(b => String(b.token) === clean || b.id === clean || b.id === `B-${clean}`);
  }, [mainSlipToken, allSavedBills]);

  // Find Dispatched Bill
  const dispatchedBill: BillRecord | undefined = useMemo(() => {
    if (!dispSlipToken) return undefined;
    const clean = dispSlipToken.trim();
    return allSavedBills.find(b => String(b.token) === clean || b.id === clean || b.id === `B-${clean}`);
  }, [dispSlipToken, allSavedBills]);

  const dispatchedItems: RawItem[] = useMemo(() => {
    return dispatchedBill?.rawItems || [];
  }, [dispatchedBill]);

  // Calculate Pending Balance: Main - Dispatched
  const pendingCalculation = useMemo(() => {
    if (!mainBill || !mainBill.rawItems || mainBill.rawItems.length === 0) {
      return { pendingRows: [], totalMain: 0, totalDisp: 0, totalPending: 0, omittedCount: 0 };
    }

    const sizeKeys = ['qty', ...dynamicCols.map(c => c.field), 'uCap', 'lCap'];
    const normalizeName = (name?: string) => (name || '').trim().replace(/\s+/g, ' ').toLowerCase();

    // Aggregate dispatched quantities by normalized item name (summing duplicate item rows)
    const dispItemMap = new Map<string, Record<string, number>>();
    dispatchedItems.forEach(r => {
      const nameKey = normalizeName(r.name);
      if (!nameKey) return;
      let existing = dispItemMap.get(nameKey);
      if (!existing) {
        existing = {};
        dispItemMap.set(nameKey, existing);
      }
      sizeKeys.forEach(colKey => {
        existing![colKey] = (existing![colKey] || 0) + Math.max(0, Number((r as any)[colKey]) || 0);
      });
    });

    let totalMain = 0;
    let totalDisp = 0;
    let totalPending = 0;
    let omittedCount = 0;

    const pendingRows: Array<{
      item: RawItem;
      mainRowTotal: number;
      dispRowTotal: number;
      pendingRowTotal: number;
    }> = [];

    mainBill.rawItems.forEach((mItem, idx) => {
      const nameKey = normalizeName(mItem.name);
      const hasAnyQty = sizeKeys.some(colKey => Math.max(0, Number((mItem as any)[colKey]) || 0) > 0);
      if (!nameKey && !hasAnyQty) return;

      // Match strictly by item name; if not present in Dispatched Slip, dispatched = 0 (full pending)
      const dRemaining = nameKey ? dispItemMap.get(nameKey) : undefined;

      let mainRowSum = 0;
      let dispRowSum = 0;
      let pendingRowSum = 0;

      const pendingItem: RawItem = {
        id: String(Date.now() + idx),
        name: mItem.name,
        partyCode: mItem.partyCode || '',
        qty: 0,
        uCap: 0,
        lCap: 0
      };

      sizeKeys.forEach(colKey => {
        const mVal = Math.max(0, Number((mItem as any)[colKey]) || 0);
        const availDisp = dRemaining ? (dRemaining[colKey] || 0) : 0;
        const usedDisp = Math.min(mVal, availDisp);
        if (dRemaining) {
          dRemaining[colKey] = Math.max(0, availDisp - usedDisp);
        }

        mainRowSum += mVal;
        dispRowSum += usedDisp;

        // Pending formula: Main - Dispatched (<= 0 becomes 0)
        const pendingVal = Math.max(0, mVal - usedDisp);

        (pendingItem as any)[colKey] = pendingVal;
        pendingRowSum += pendingVal;
      });

      totalMain += mainRowSum;
      totalDisp += dispRowSum;

      // Omit row if all columns have 0 pending
      if (pendingRowSum > 0) {
        pendingRows.push({
          item: pendingItem,
          mainRowTotal: mainRowSum,
          dispRowTotal: dispRowSum,
          pendingRowTotal: pendingRowSum
        });
        totalPending += pendingRowSum;
      } else {
        omittedCount++;
      }
    });

    return {
      pendingRows,
      totalMain,
      totalDisp,
      totalPending,
      omittedCount
    };
  }, [mainBill, dispatchedItems, dynamicCols]);

  if (!isOpen) return null;

  // Build options for Ant Design Select
  const billSelectOptions = allSavedBills.map(b => {
    const rawSum = (b.rawItems || []).reduce((acc, r) => acc + (Number(r.qty) || 0), 0);
    const displayPcs = b.total || rawSum;
    return {
      value: String(b.token),
      searchStr: `${b.token} ${b.party || ''} ${b.date || ''}`.toLowerCase(),
      icon: <Receipt size={14} style={{ color: '#38bdf8', flexShrink: 0 }} />,
      category: 'Saved Bills & Slips',
      label: (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '3px 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span
              style={{
                background: 'rgba(56, 189, 248, 0.15)',
                color: '#38bdf8',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                padding: '1px 6px',
                borderRadius: '4px',
                fontSize: '11px',
                fontWeight: 800,
                fontFamily: "'JetBrains Mono', monospace"
              }}
            >
              #{b.token}
            </span>
            <span style={{ fontWeight: 600, color: '#f8fafc', fontSize: '12px' }}>
              {b.party || 'CASH SALE'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '11px' }}>
            <span style={{ color: '#94a3b8' }}>{b.date}</span>
            <span style={{ color: '#34d399', fontWeight: 700, fontFamily: "'JetBrains Mono', monospace" }}>
              {displayPcs} pcs
            </span>
          </div>
        </div>
      )
    };
  });

  const handleApply = () => {
    if (!mainBill) {
      onToast('Pehle Main / Original Slip select karein!', 'warning');
      return;
    }

    if (!dispatchedBill) {
      onToast('Kripya Dispatched Slip (jo maal gaya) bhi select karein!', 'warning');
      return;
    }

    if (pendingCalculation.pendingRows.length === 0) {
      onToast('⚠️ Dono slips compare karne par koi maal pending nahi bacha!', 'info');
      return;
    }

    macAudio.playSuccess();

    // Fresh token for new pending slip
    const profile = getUserProfile();
    const nextToken = getNextUserToken(localDb.getBills(), profile.prefix);

    const noteString = `PENDING BALANCE (MAIN SLIP #${mainBill.token} - DISPATCHED SLIP #${dispatchedBill.token}) | PENDING`;

    const pendingHeader: BillHeader = {
      ...currentHeader,
      partyName: mainBill.party || currentHeader.partyName,
      docType: mainBill.docType || 'CHALLAN',
      tokenNo: nextToken,
      date: new Date().toISOString().split('T')[0]
    };

    const finalRawItems = pendingCalculation.pendingRows.map(r => r.item);
    const pad = Math.max(0, 10 - finalRawItems.length);
    for (let i = 0; i < pad; i++) {
      finalRawItems.push({
        id: String(Date.now() + 200 + i),
        name: '',
        qty: 0,
        uCap: 0,
        lCap: 0
      });
    }

    onApplyPendingSlip(pendingHeader, finalRawItems, noteString);
    onToast(`New Pending Slip #${nextToken} ready for Main Slip #${mainBill.token}! (${pendingCalculation.pendingRows.length} items)`, 'success');
    onClose();
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.58)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        zIndex: 99999999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '790px',
          maxWidth: '96vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '22px',
          border: '1px solid rgba(255, 255, 255, 0.16)',
          boxShadow: '0 32px 84px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
          background: 'linear-gradient(155deg, rgba(28, 36, 52, 0.94) 0%, rgba(12, 16, 26, 0.97) 100%)',
          backdropFilter: 'blur(34px) saturate(200%)',
          WebkitBackdropFilter: 'blur(34px) saturate(200%)',
          overflow: 'hidden',
          fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif'
        }}
      >
        {/* Apple Liquid Glass Header */}
        <div
          style={{
            padding: '16px 22px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'rgba(255, 255, 255, 0.03)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '11px',
                background: 'rgba(56, 189, 248, 0.16)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#7dd3fc',
                boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.2)'
              }}
            >
              <FileDiff size={17} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '15px', fontWeight: 700, color: '#ffffff', letterSpacing: '-0.01em' }}>
                  2-Slip Pending Balance Calculator
                </span>
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    padding: '2px 9px',
                    borderRadius: '999px',
                    background: 'rgba(56, 189, 248, 0.16)',
                    color: '#7dd3fc',
                    border: '1px solid rgba(56, 189, 248, 0.35)'
                  }}
                >
                  BALANCE SLIP
                </span>
              </div>
              <p style={{ fontSize: '11.5px', color: 'rgba(226, 232, 240, 0.65)', margin: '2px 0 0 0' }}>
                Main Slip se Dispatched Slip minus karke bacha hua pending maal nayi slip me load karein
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              background: 'rgba(255, 255, 255, 0.08)',
              color: 'rgba(226, 232, 240, 0.78)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.16)';
              e.currentTarget.style.color = '#ffffff';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)';
              e.currentTarget.style.color = 'rgba(226, 232, 240, 0.78)';
            }}
          >
            <X size={14} />
          </button>
        </div>

        {/* Modal Body */}
        <div style={{ padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: '14px', overflowY: 'auto' }}>
          
          {/* Dual Dropdowns Row */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            
            {/* Box 1: Main Order Slip */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '16px',
                background: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(56, 189, 248, 0.25)',
                boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.08)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#7dd3fc', letterSpacing: '0.03em' }}>
                  1. MAIN ORDER SLIP
                </span>
                {mainBill && (
                  <span style={{ fontSize: '10.5px', color: '#34d399', fontWeight: 700 }}>
                    #{mainBill.token} ({pendingCalculation.totalMain} pcs)
                  </span>
                )}
              </div>
              <div style={{ fontSize: '10.5px', color: 'rgba(226, 232, 240, 0.6)' }}>
                Pura master order (jisme se ghataana hai)
              </div>

              <Select
                placeholder="Slip number ya party search karein..."
                value={mainSlipToken || undefined}
                onValueChange={(val: string) => setMainSlipToken(val || '')}
                style={{ width: '100%', height: '34px' }}
                options={billSelectOptions}
                dropdownStyle={{ zIndex: 1000000005 }}
              />
            </div>

            {/* Box 2: Dispatched Slip */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '16px',
                background: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(251, 146, 60, 0.28)',
                boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.08)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#fb923c', letterSpacing: '0.03em' }}>
                  2. DISPATCHED SLIP
                </span>
                {dispatchedBill && (
                  <span style={{ fontSize: '10.5px', color: '#34d399', fontWeight: 700 }}>
                    #{dispatchedBill.token} ({pendingCalculation.totalDisp} pcs)
                  </span>
                )}
              </div>
              <div style={{ fontSize: '10.5px', color: 'rgba(226, 232, 240, 0.6)' }}>
                Jo maal chala gaya (gaya hua maal)
              </div>

              <Select
                placeholder="Slip number ya party search karein..."
                value={dispSlipToken || undefined}
                onValueChange={(val: string) => setDispSlipToken(val || '')}
                style={{ width: '100%', height: '34px' }}
                options={billSelectOptions.filter(o => o.value !== mainSlipToken)}
                dropdownStyle={{ zIndex: 1000000005 }}
              />
            </div>
          </div>

          {/* Quick Stat Pill Bar */}
          {mainBill && dispatchedBill && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '10px',
                background: 'rgba(255, 255, 255, 0.04)',
                padding: '10px 14px',
                borderRadius: '14px',
                border: '1px solid rgba(255, 255, 255, 0.1)'
              }}
            >
              <div>
                <div style={{ fontSize: '10px', color: 'rgba(226, 232, 240, 0.6)' }}>1. Main Slip Order</div>
                <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#7dd3fc', fontFamily: "'JetBrains Mono', monospace" }}>
                  <AnimatedCounter value={pendingCalculation.totalMain} suffix=" pcs" />
                </div>
              </div>
              <div>
                <div style={{ fontSize: '10px', color: 'rgba(226, 232, 240, 0.6)' }}>2. Dispatched</div>
                <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#fb923c', fontFamily: "'JetBrains Mono', monospace" }}>
                  <AnimatedCounter value={pendingCalculation.totalDisp} suffix=" pcs" />
                </div>
              </div>
              <div>
                <div style={{ fontSize: '10px', color: '#fef08a' }}>3. Pending Remaining</div>
                <div style={{ fontSize: '15px', fontWeight: 900, color: '#fbbf24', fontFamily: "'JetBrains Mono', monospace" }}>
                  <AnimatedCounter value={pendingCalculation.totalPending} suffix=" pcs" />
                </div>
              </div>
            </div>
          )}

          {/* Table Breakdown */}
          {mainBill && dispatchedBill ? (
            <div
              style={{
                borderRadius: '16px',
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '2px' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#f8fafc', letterSpacing: '0.03em' }}>
                  PENDING ITEMS BREAKDOWN
                </span>
                <span style={{ fontSize: '11px', color: 'rgba(226, 232, 240, 0.65)' }}>
                  {pendingCalculation.pendingRows.length} item(s) pending
                </span>
              </div>

              {pendingCalculation.pendingRows.length > 0 ? (
                <div style={{ maxHeight: '200px', overflowY: 'auto', borderRadius: '12px', border: '1px solid rgba(255, 255, 255, 0.1)' }}>
                  <Table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                    <TableHeader style={{
                      background: 'rgba(18, 24, 36, 0.90)',
                      backdropFilter: 'blur(16px)',
                      WebkitBackdropFilter: 'blur(16px)',
                      position: 'sticky',
                      top: 0,
                      zIndex: 5
                    }}>
                      <TableRow style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.1)' }}>
                        <TableHead style={{ width: '32px', textAlign: 'center', padding: '7px 4px', color: 'rgba(226, 232, 240, 0.65)', fontSize: '10.5px', fontWeight: 600 }}>#</TableHead>
                        <TableHead style={{ padding: '7px 8px', color: 'rgba(226, 232, 240, 0.65)', fontSize: '10.5px', fontWeight: 600 }}>ITEM NAME</TableHead>
                        <TableHead style={{ width: '100px', textAlign: 'right', padding: '7px 8px', color: '#7dd3fc', fontSize: '10.5px', fontWeight: 600 }}>MAIN SLIP</TableHead>
                        <TableHead style={{ width: '100px', textAlign: 'right', padding: '7px 8px', color: '#fb923c', fontSize: '10.5px', fontWeight: 600 }}>DISPATCHED</TableHead>
                        <TableHead style={{ width: '110px', textAlign: 'right', padding: '7px 8px', color: '#fbbf24', fontSize: '10.5px', fontWeight: 600 }}>PENDING</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pendingCalculation.pendingRows.map((p, idx) => (
                        <TableRow key={p.item.id || idx} style={{ height: '30px', borderBottom: '1px solid rgba(255, 255, 255, 0.06)', background: idx % 2 === 0 ? 'rgba(255, 255, 255, 0.02)' : 'transparent' }}>
                          <TableCell style={{ textAlign: 'center', color: 'rgba(226, 232, 240, 0.5)', padding: '5px 4px' }}>{idx + 1}</TableCell>
                          <TableCell style={{ fontWeight: 600, color: '#ffffff', padding: '5px 8px' }}>{p.item.name}</TableCell>
                          <TableCell style={{ textAlign: 'right', color: 'rgba(226, 232, 240, 0.72)', fontFamily: "'JetBrains Mono', monospace", padding: '5px 8px' }}>{p.mainRowTotal}</TableCell>
                          <TableCell style={{ textAlign: 'right', color: '#e2e8f0', fontFamily: "'JetBrains Mono', monospace", padding: '5px 8px' }}>{p.dispRowTotal}</TableCell>
                          <TableCell style={{ textAlign: 'right', fontWeight: 800, color: '#fbbf24', fontFamily: "'JetBrains Mono', monospace", padding: '5px 8px' }}>
                            {p.pendingRowTotal}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: '16px', color: '#34d399', fontSize: '12px', fontWeight: 600 }}>
                  <CheckCircle2 size={18} style={{ margin: '0 auto 6px auto', display: 'block' }} />
                  Main Slip #{mainBill.token} ka pura maal Dispatched Slip #{dispatchedBill.token} me chala gaya hai! Koi pending nahi hai.
                </div>
              )}

              {pendingCalculation.omittedCount > 0 && (
                <div style={{ fontSize: '10.5px', color: 'rgba(226, 232, 240, 0.5)', fontStyle: 'italic', paddingTop: '2px' }}>
                  ℹ️ {pendingCalculation.omittedCount} full row(s) automatically omitted (jinme 0 bacha tha).
                </div>
              )}
            </div>
          ) : (
            <div
              style={{
                padding: '28px',
                textAlign: 'center',
                color: 'rgba(226, 232, 240, 0.6)',
                background: 'rgba(255, 255, 255, 0.03)',
                borderRadius: '16px',
                border: '1px dashed rgba(255, 255, 255, 0.14)',
                fontSize: '12px'
              }}
            >
              Upar se <strong>Main Slip</strong> aur <strong>Dispatched Slip</strong> chunein taaki pending hisab nikal sake.
            </div>
          )}
        </div>

        {/* Apple Liquid Glass Footer */}
        <div
          style={{
            padding: '13px 22px',
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'rgba(255, 255, 255, 0.03)'
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              fontSize: '12.5px',
              fontWeight: 500,
              padding: '7px 16px',
              borderRadius: '999px',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              background: 'rgba(255, 255, 255, 0.06)',
              color: '#f8fafc',
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
          >
            Cancel
          </button>

          <div style={{ display: 'flex', gap: '8px' }}>
            {onDirectPrintPending && mainBill && pendingCalculation.pendingRows.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (mainBill) {
                    onDirectPrintPending(
                      {
                        ...currentHeader,
                        partyName: mainBill.party,
                        tokenNo: `${mainBill.token}-PENDING`
                      },
                      pendingCalculation.pendingRows.map(r => r.item)
                    );
                  }
                }}
                style={{
                  fontSize: '12.5px',
                  fontWeight: 600,
                  padding: '7px 16px',
                  borderRadius: '999px',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  background: 'rgba(255, 255, 255, 0.08)',
                  color: '#f8fafc',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  transition: 'all 0.15s ease'
                }}
              >
                <Printer size={13} color="#7dd3fc" />
                <span>Direct Print</span>
              </button>
            )}

            <button
              type="button"
              disabled={!mainBill || !dispatchedBill || pendingCalculation.pendingRows.length === 0}
              onClick={handleApply}
              style={{
                fontSize: '12.5px',
                fontWeight: 600,
                padding: '7px 18px',
                borderRadius: '999px',
                border: (!mainBill || !dispatchedBill || pendingCalculation.pendingRows.length === 0)
                  ? '1px solid rgba(255, 255, 255, 0.08)'
                  : '1px solid rgba(125, 211, 252, 0.45)',
                background: (!mainBill || !dispatchedBill || pendingCalculation.pendingRows.length === 0)
                  ? 'rgba(255, 255, 255, 0.06)'
                  : 'linear-gradient(135deg, #38bdf8 0%, #0284c7 100%)',
                color: (!mainBill || !dispatchedBill || pendingCalculation.pendingRows.length === 0)
                  ? 'rgba(226, 232, 240, 0.35)'
                  : '#ffffff',
                cursor: (!mainBill || !dispatchedBill || pendingCalculation.pendingRows.length === 0)
                  ? 'not-allowed'
                  : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: (!mainBill || !dispatchedBill || pendingCalculation.pendingRows.length === 0)
                  ? 'none'
                  : '0 8px 20px rgba(2, 132, 199, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.3)',
                transition: 'all 0.15s ease'
              }}
            >
              <Check size={13} />
              <span>Create Pending Slip ({pendingCalculation.totalPending} pcs)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PendingSlipModal;
