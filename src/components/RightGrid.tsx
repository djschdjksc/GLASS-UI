import React, { useState, useEffect, useRef, useMemo } from 'react';
import type { FinishedItem, EnterDirection } from '../types';
import { resolveItemNameWithMode } from '../utils/itemExpansion';
import { TableSettingsDropdown } from './TableSettingsDropdown';
import { RowContextMenu } from './RowContextMenu';
import type { RowContextMenuState } from './RowContextMenu';
import { CosmicSearchInput } from './common/CosmicSearchInput';
import { Search, CornerDownRight, Settings, ArrowDown, ArrowLeft, ArrowUp, Copy, ClipboardPaste, ChevronDown, ChevronsUpDown, Check, Plus, Trash2, History, Boxes } from 'lucide-react';
import { AnimatedCounter } from './common/AnimatedCounter';
import { Tooltip } from './ui/shadcn';
import { SQLITE_CONTROL_CONVERSIONS } from '../data/sqliteControlPanel';
import { validateMouldRate } from '../utils/mouldUtils';
import type { RateValidationResult } from '../utils/mouldUtils';
import { macAudio } from '../utils/macAudio';

const evaluateMathExpression = (val: string): number => {
  const clean = val.replace(/^=/, '').replace(/[₹,]/g, '').trim();
  if (!clean) return 0;
  if (!/^[\d+\-*/.()\s]+$/.test(clean)) {
    const parsed = parseFloat(clean);
    return isNaN(parsed) ? 0 : parsed;
  }
  try {
    const res = Function("'use strict'; return (" + clean + ")")();
    return typeof res === 'number' && !isNaN(res) && isFinite(res) ? Math.round(res * 100) / 100 : 0;
  } catch {
    const parsed = parseFloat(clean);
    return isNaN(parsed) ? 0 : parsed;
  }
};

interface CellCoord {
  r: number;
  c: number;
}

interface Props {
  conversions?: any[];
  autoConvert?: boolean;
  autoItem?: boolean;
  items: FinishedItem[];
  expectedTotalQty?: number;
  onUpdateItem: (id: string, field: keyof FinishedItem, value: any) => void;
  onBulkPaste: (pastedRows: any[], startRow?: number, startCol?: number) => void;
  onAddNewRow: () => void;
  onInsertRow: (index: number) => void;
  onDeleteRows: (indices: number[]) => void;
  onReorderItems: (from: number, to: number) => void;
  onClearCells: (cells: { rowIndex: number; colIndex: number }[]) => void;
  onToast: (msg: string, type?: 'success' | 'info' | 'warning') => void;
  onJumpToLeftGrid?: (row: number) => void;
  enterDirection: EnterDirection;
  onSetEnterDirection: (dir: EnterDirection) => void;
  tableFontSize: number;
  onSetTableFontSize: (size: number) => void;
  rowHeight: number;
  onSetRowHeight: (height: number) => void;
  isActiveTable?: boolean;
  onActivateTable?: () => void;
  onLoadOldPrice?: () => void;
  onActiveRowChange?: (item: FinishedItem | null) => void;
  splitRowIndex?: number | null;
  onOpenItemGroups?: () => void;
  customItemGroupsCount?: number;
}

const DEFAULT_RIGHT_COLS = {
  index: 38,
  mould: 190,
  qty: 75,
  price: 90,
  total: 110
};

export const RightGrid: React.FC<Props> = ({
  autoConvert = true,
  autoItem = false,
  splitRowIndex = null,
  items,
  expectedTotalQty,
  onUpdateItem,
  onBulkPaste,
  onAddNewRow,
  onInsertRow,
  onDeleteRows,
  onReorderItems,
  onClearCells,
  onToast,
  onJumpToLeftGrid,
  enterDirection,
  onSetEnterDirection,
  tableFontSize,
  onSetTableFontSize,
  rowHeight,
  onSetRowHeight,
  isActiveTable = false,
  onActivateTable,
  onLoadOldPrice,
  onActiveRowChange,
  onOpenItemGroups,
  customItemGroupsCount = 0,
  conversions = []
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  
  // Rate Warning Popup state when user enters rate outside [min, max]
  const [rateWarning, setRateWarning] = useState<{
    item: FinishedItem;
    rowIndex: number;
    evaluatedPrice: number;
    validation: RateValidationResult;
    pendingNextCell?: { r: number; c: number; isNewRow: boolean };
  } | null>(null);

  const handleCloseRateWarning = (keepPrice: boolean) => {
    if (!rateWarning) return;
    const { item, rowIndex, evaluatedPrice, pendingNextCell } = rateWarning;
    setRateWarning(null);

    if (keepPrice) {
      macAudio.playSuccess();
      onUpdateItem(item.id, 'price', evaluatedPrice);
      setCellDrafts(prev => {
        const next = { ...prev };
        delete next[rowIndex + '-2'];
        return next;
      });
      if (pendingNextCell) {
        if (pendingNextCell.isNewRow) {
          onAddNewRow();
        }
        setTimeout(() => {
          focusCell(pendingNextCell.r, pendingNextCell.c);
          setActiveCell({ r: pendingNextCell.r, c: pendingNextCell.c });
          setAnchorCell({ r: pendingNextCell.r, c: pendingNextCell.c });
          setSelectedCellKeys(new Set([`${pendingNextCell.r}-${pendingNextCell.c}`]));
        }, pendingNextCell.isNewRow ? 50 : 10);
      }
    } else {
      macAudio.playClick();
      setTimeout(() => {
        focusCell(rowIndex, 2);
        setActiveCell({ r: rowIndex, c: 2 });
        setAnchorCell({ r: rowIndex, c: 2 });
        setSelectedCellKeys(new Set([`${rowIndex}-2`]));
        const input = document.getElementById(`right-cell-${rowIndex}-2`) as HTMLInputElement | null;
        if (input) {
          input.focus();
          input.select();
        }
      }, 50);
    }
  };

  useEffect(() => {
    if (!rateWarning) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        handleCloseRateWarning(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [rateWarning]);
  
  // Header Sorting: A to Z / Z to A and Small to Large / Large to Small
  const [sortField, setSortField] = useState<'mould' | 'qty' | 'price' | 'total' | null>(null);
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const toggleSort = (field: 'mould' | 'qty' | 'price' | 'total') => {
    if (sortField === field) {
      if (sortOrder === 'asc') {
        setSortOrder('desc');
        onToast(`Sorted ${field.toUpperCase()} (Large ➔ Small / Z ➔ A)`, 'info');
      } else {
        setSortField(null);
        onToast('Sort cleared', 'info');
      }
    } else {
      setSortField(field);
      setSortOrder('asc');
      onToast(`Sorted ${field.toUpperCase()} (Small ➔ Large / A ➔ Z)`, 'info');
    }
  };
  
  // Persistent Column Widths
  const [colWidths, setColWidths] = useState(() => {
    try {
      const saved = localStorage.getItem('modern_right_cols');
      const parsed = saved ? JSON.parse(saved) : {};
      return { ...DEFAULT_RIGHT_COLS, ...parsed };
    } catch {
      return DEFAULT_RIGHT_COLS;
    }
  });

  const [resizingCol, setResizingCol] = useState<string | null>(null);
  const startXRef = useRef(0);
  const startWidthRef = useRef(0);
  const tableContainerRef = useRef<HTMLDivElement | null>(null);

  const startResizeCol = (colKey: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setResizingCol(colKey);
    startXRef.current = e.clientX;
    startWidthRef.current = (colWidths as any)[colKey] || 80;
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!resizingCol) return;
      const diff = e.clientX - startXRef.current;
      const newWidth = Math.max(35, startWidthRef.current + diff);
      setColWidths((prev: any) => {
        const updated = { ...prev, [resizingCol]: newWidth };
        try {
          localStorage.setItem('modern_right_cols', JSON.stringify(updated));
        } catch {}
        return updated;
      });
    };

    const handleMouseUp = () => {
      if (resizingCol) setResizingCol(null);
    };

    if (resizingCol) {
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    } else {
      document.body.style.cursor = '';
      document.body.style.userSelect = 'text';
    }

    const handleTableWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = e.currentTarget;
    const direction = e.deltaY > 0 ? 1 : -1;
    container.scrollTop += direction * rowHeight;
  };

  return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = 'text';
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [resizingCol]);

  useEffect(() => {
    if (isActiveTable === false) {
      setActiveCell(null);
      setSelectedCellKeys(new Set());
      setSelectedRows([]);
      setSelectedCol(null);
    }
  }, [isActiveTable]);

  // Selection States
  const [selectedCellKeys, setSelectedCellKeys] = useState<Set<string>>(new Set());
  const [activeCell, setActiveCell] = useState<CellCoord | null>(null);
  const [anchorCell, setAnchorCell] = useState<CellCoord | null>({ r: 0, c: 0 });
  const [isMouseDown, setIsMouseDown] = useState(false);
  const [selectedRows, setSelectedRows] = useState<number[]>([]);
  const [selectedCol, setSelectedCol] = useState<number | null>(null);
  const [showDirMenu, setShowDirMenu] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);

  // Local editing cache
  const [cellDrafts, setCellDrafts] = useState<Record<string, string>>({});

  // Memoized filtered and sorted items
  const filteredItems = useMemo(() => {
    let result = items.filter(it =>
      (it?.mould || '').toLowerCase().includes((searchQuery || '').toLowerCase())
    );

    if (sortField) {
      result = [...result].sort((a, b) => {
        const valA = a[sortField];
        const valB = b[sortField];
        if (typeof valA === 'string' && typeof valB === 'string') {
          return sortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }
        const numA = Number(valA) || 0;
        const numB = Number(valB) || 0;
        return sortOrder === 'asc' ? numA - numB : numB - numA;
      });
    }
    return result;
  }, [items, searchQuery, sortField, sortOrder]);

  // Track previous active mould to avoid duplicate/infinite state notifications
  const prevActiveMouldRef = useRef<string | null>(null);

  // Notify parent component when active row changes (for instantaneous Left Table highlight)
  useEffect(() => {
    const activeItem = (activeCell && activeCell.r >= 0 && activeCell.r < filteredItems.length)
      ? filteredItems[activeCell.r]
      : null;
    const activeMould = activeItem?.mould ? activeItem.mould.trim() : null;

    if (prevActiveMouldRef.current !== activeMould) {
      prevActiveMouldRef.current = activeMould;
      onActiveRowChange?.(activeItem);
    }
  }, [activeCell?.r, filteredItems, onActiveRowChange]);

  const totalQty = items.reduce((acc, it) => acc + (Number(it.qty) || 0), 0);
  const grandTotal = items.reduce((acc, it) => acc + (Number(it.total) || 0), 0);
  const isQtyMismatch = expectedTotalQty !== undefined && totalQty !== expectedTotalQty;

  const hasLots = useMemo(() => {
    return items.some(it => /\(lot 1\)/i.test(it?.mould || '')) && items.some(it => /\(lot 2\)/i.test(it?.mould || ''));
  }, [items]);

  const firstLot2Idx = useMemo(() => {
    if (!hasLots) return -1;
    return filteredItems.findIndex(it => /\(lot 2\)/i.test(it?.mould || ''));
  }, [filteredItems, hasLots]);

  const lot1Items = useMemo(() => items.filter(it => /\(lot 1\)/i.test(it?.mould || '')), [items]);
  const lot2Items = useMemo(() => items.filter(it => /\(lot 2\)/i.test(it?.mould || '')), [items]);

  const lot1Qty = useMemo(() => lot1Items.reduce((acc, it) => acc + (Number(it.qty) || 0), 0), [lot1Items]);
  const lot2Qty = useMemo(() => lot2Items.reduce((acc, it) => acc + (Number(it.qty) || 0), 0), [lot2Items]);

  const lot1Total = useMemo(() => lot1Items.reduce((acc, it) => acc + (Number(it.total) || 0), 0), [lot1Items]);
  const lot2Total = useMemo(() => lot2Items.reduce((acc, it) => acc + (Number(it.total) || 0), 0), [lot2Items]);

  const [isRowResizing, setIsRowResizing] = useState<boolean>(false);
  const [contextMenu, setContextMenu] = useState<RowContextMenuState>({ isOpen: false, x: 0, y: 0, rowIndex: 0 });
  const [draggedRowIndex, setDraggedRowIndex] = useState<number | null>(null);
  const [dragOverRowIndex, setDragOverRowIndex] = useState<number | null>(null);

  const handleRowContextMenu = (e: React.MouseEvent, rowIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      isOpen: true,
      x: e.clientX,
      y: e.clientY,
      rowIndex
    });
  };
  

  const handleRowResizeMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const startH = rowHeight;
    setIsRowResizing(true);

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaY = moveEvent.clientY - startY;
      const nextH = Math.max(20, Math.min(65, Math.round(startH + deltaY)));
      onSetRowHeight(nextH);
    };

    const onMouseUp = () => {
      setIsRowResizing(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const formatCurrency = (amount: number) => {
    if (!amount || amount === 0) return '';
    return '₹' + amount.toLocaleString('en-IN');
  };

  const ensureCellVisible = (element: HTMLElement | null) => {
    if (!element || !tableContainerRef.current) return;
    const container = tableContainerRef.current;
    
    requestAnimationFrame(() => {
      const elRect = element.getBoundingClientRect();
      const contRect = container.getBoundingClientRect();

      const footerEl = container.querySelector('tfoot');
      const footerHeight = footerEl ? footerEl.getBoundingClientRect().height : 50;
      const theadEl = container.querySelector('thead');
      const theadHeight = theadEl ? theadEl.getBoundingClientRect().height : 36;

      const bottomBuffer = footerHeight + 30;
      const topBuffer = theadHeight + 10;

      if (elRect.bottom > contRect.bottom - bottomBuffer) {
        const delta = elRect.bottom - (contRect.bottom - bottomBuffer);
        container.scrollTop += Math.ceil(delta);
      } else if (elRect.top < contRect.top + topBuffer) {
        const delta = (contRect.top + topBuffer) - elRect.top;
        container.scrollTop -= Math.ceil(delta);
      }

      const leftBuffer = (colWidths.index || 40) + 10;
      const rightBuffer = 20;
      if (elRect.left < contRect.left + leftBuffer) {
        const deltaX = (contRect.left + leftBuffer) - elRect.left;
        container.scrollLeft -= Math.ceil(deltaX);
      } else if (elRect.right > contRect.right - rightBuffer) {
        const deltaX = elRect.right - (contRect.right - rightBuffer);
        container.scrollLeft += Math.ceil(deltaX);
      }
    });
  };

  const focusCell = (row: number, col: number) => {
    const doFocus = (input: HTMLInputElement) => {
      try {
        input.focus({ preventScroll: true });
        input.select();
      } catch {
        input.focus();
      }
      ensureCellVisible(input);
    };

    const input = document.getElementById('right-cell-' + row + '-' + col) as HTMLInputElement;
    if (input) {
      doFocus(input);
    } else {
      setTimeout(() => {
        const retryInput = document.getElementById('right-cell-' + row + '-' + col) as HTMLInputElement;
        if (retryInput) {
          doFocus(retryInput);
        } else {
          setTimeout(() => {
            const finalRetry = document.getElementById('right-cell-' + row + '-' + col) as HTMLInputElement;
            if (finalRetry) {
              doFocus(finalRetry);
            }
          }, 80);
        }
      }, 40);
    }
  };

  useEffect(() => {
    if (!activeCell) return;
    const input = document.getElementById(`right-cell-${activeCell.r}-${activeCell.c}`) as HTMLInputElement;
    if (input) {
      ensureCellVisible(input);
    }
  }, [activeCell?.r, activeCell?.c]);

  const getCellValue = (r: number, c: number): string => {
    const it = filteredItems[r];
    if (!it) return '';
    if (c === 0) return it.mould;
    if (c === 1) return String(it.qty);
    if (c === 2) return String(it.price);
    if (c === 3) return String(it.total);
    return '';
  };

    const commitMouldNameCell = (rowIndex: number) => {
    const item = filteredItems[rowIndex];
    if (!item) return;
    const draftKey = rowIndex + '-0';
    const rawVal = cellDrafts[draftKey] !== undefined ? cellDrafts[draftKey] : (item.mould || '');
    if (!rawVal.trim() || rawVal.trim() === 'Mould Name' || rawVal.trim() === 'Standard Mould') {
      if (item.mould !== '') onUpdateItem(item.id, 'mould', '');
      setCellDrafts(prev => {
        const next = { ...prev };
        delete next[draftKey];
        return next;
      });
      return;
    }

    const prevMouldName = rowIndex > 0 ? filteredItems[rowIndex - 1]?.mould : undefined;
    const { finalName } = resolveItemNameWithMode({
      rawVal,
      rowIndex,
      prevItemName: prevMouldName,
      autoConvert: !!autoConvert,
      autoItem: !!autoItem,
      simpleMode: false
    });

    if (finalName !== item.mould) onUpdateItem(item.id, 'mould', finalName);
    setCellDrafts(prev => {
      const next = { ...prev };
      delete next[draftKey];
      return next;
    });
  };

  const commitNumericCell = (rowIndex: number, colIndex: number, field: 'qty' | 'price') => {
    const item = filteredItems[rowIndex];
    if (!item) return;
    const draftKey = rowIndex + '-' + colIndex;
    if (cellDrafts[draftKey] !== undefined) {
      const rawText = cellDrafts[draftKey];
      const evaluated = evaluateMathExpression(rawText);
      if (field === 'qty') {
        onUpdateItem(item.id, 'qty', evaluated);
      } else if (field === 'price') {
        onUpdateItem(item.id, 'price', evaluated);
        if (evaluated > 0) {
          const activeConvs = (conversions && conversions.length > 0) ? conversions : SQLITE_CONTROL_CONVERSIONS;
          const validation = validateMouldRate(item.mould, evaluated, activeConvs);
          if (!validation.isValid) {
            if (validation.isTooLow) {
              onToast(`⚠️ ${item.mould}: Rate ₹${evaluated} minimum rate (₹${validation.minRate}) se kam hai!`, 'warning');
            } else if (validation.isTooHigh) {
              onToast(`⚠️ ${item.mould}: Rate ₹${evaluated} maximum rate (₹${validation.maxRate}) se zyada hai!`, 'warning');
            }
          }
        }
      }
      setCellDrafts(prev => {
        const next = { ...prev };
        delete next[draftKey];
        return next;
      });
    }
  };

  const commitCell = (rowIndex: number, colIndex: number, field: 'mould' | 'qty' | 'price') => {
    if (colIndex === 0) {
      commitMouldNameCell(rowIndex);
    } else if (field === 'qty' || field === 'price') {
      commitNumericCell(rowIndex, colIndex, field);
    }
  };

  const selectAllGrid = () => {
    const keys = new Set<string>();
    for (let r = 0; r < filteredItems.length; r++) {
      for (let c = 0; c < 3; c++) {
        keys.add(r + '-' + c);
      }
    }
    setSelectedCellKeys(keys);
    setSelectedRows(filteredItems.map((_, i) => i));
    setSelectedCol(null);
    onToast('Selected All Cells (' + filteredItems.length + ' Rows)', 'info');
  };

  // Global Table Keydown
  useEffect(() => {
    const handleGlobalTableKey = (e: KeyboardEvent) => {
      if (!isActiveTable) return;

      // Ctrl + A: Select All Grid Cells
      if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        selectAllGrid();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selectedCellKeys.size > 1) {
        e.preventDefault();
        handleCopyGrid();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        const target = e.target as HTMLElement;
        if (!target || target.tagName !== 'INPUT') {
          e.preventDefault();
          navigator.clipboard.readText().then(text => {
            if (text) executeGridPaste(text, activeCell?.r ?? 0, activeCell?.c ?? 0);
          }).catch(() => {
            onToast('Click in cell & press Ctrl+V to paste', 'info');
          });
          return;
        }
      }

      if (e.key === 'Insert') {
        if (e.repeat) return;
        e.preventDefault();
        e.stopPropagation();
        const targetRow = activeCell ? activeCell?.r + 1 : (selectedRows.length > 0 ? selectedRows[selectedRows.length - 1] + 1 : items.length);
        onInsertRow(targetRow);
        setTimeout(() => focusCell(targetRow, activeCell ? activeCell?.c : 0), 50);
        return;
      }

      if ((e.ctrlKey || (e as any).metaKey) && (e.key === 'Delete' || e.key === 'Backspace')) {
        const target = e.target as HTMLElement;
        if (target && target.tagName === 'INPUT') {
          return;
        }
        if (e.repeat) return;
        e.preventDefault();
        e.stopPropagation();
        const targetRow = activeCell ? activeCell?.r : (selectedRows.length > 0 ? selectedRows[0] : 0);
        if (targetRow >= 0 && targetRow < filteredItems.length) {
          onDeleteRows([targetRow]);
          onToast(`Deleted Row #${targetRow + 1} (Ctrl+Delete)`, 'warning');
        }
        return;
      }

      if (e.key === 'Delete') {
        if (selectedRows.length > 0) {
          e.preventDefault();
          onDeleteRows(selectedRows);
          setSelectedRows([]);
          return;
        }

        if (selectedCellKeys.size > 1) {
          e.preventDefault();
          const cellsToClear: { rowIndex: number; colIndex: number }[] = [];
          selectedCellKeys.forEach(key => {
            const [r, c] = key.split('-').map(Number);
            cellsToClear.push({ rowIndex: r, colIndex: c });
          });
          onClearCells(cellsToClear);
          return;
        }
      }
    };

    window.addEventListener('keydown', handleGlobalTableKey);
    const handleTableWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = e.currentTarget;
    const direction = e.deltaY > 0 ? 1 : -1;
    container.scrollTop += direction * rowHeight;
  };

  return () => window.removeEventListener('keydown', handleGlobalTableKey);
  }, [activeCell, selectedRows, selectedCellKeys, items.length]);

  const handleCopyGrid = () => {
    let tsv = '';
    let count = 0;

    if (selectedRows.length > 0) {
      tsv = selectedRows.map(r => {
        const it = filteredItems[r];
        return it ? `${it.mould}\t${it.qty}\t${it.price}\t${it.total}` : '';
      }).filter(Boolean).join('\n');
      count = selectedRows.length;
    } else if (selectedCellKeys.size > 1) {
      let minR = Infinity, maxR = -Infinity, minC = Infinity, maxC = -Infinity;
      selectedCellKeys.forEach(key => {
        const [r, c] = key.split('-').map(Number);
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      });

      const lines: string[] = [];
      for (let r = minR; r <= maxR; r++) {
        const rowCols: string[] = [];
        for (let c = minC; c <= maxC; c++) {
          if (selectedCellKeys.has(`${r}-${c}`)) {
            rowCols.push(getCellValue(r, c));
          } else {
            rowCols.push('');
          }
        }
        lines.push(rowCols.join('\t'));
      }
      tsv = lines.join('\n');
      count = selectedCellKeys.size;
    } else {
      tsv = items.map(it => `${it.mould}\t${it.qty}\t${it.price}\t${it.total}`).join('\n');
      count = items.length;
    }

    navigator.clipboard.writeText(tsv).then(() => {
      onToast(`Copied ${count} mould items/cells to Clipboard!`, 'success');
    }).catch(() => {
      onToast('Clipboard write permission denied', 'warning');
    });
  };


  const executeGridPaste = (text: string, startR: number, startC: number) => {
    if (!text || !text.trim()) return;

    let lines = text.trim().split(/\r?\n/).map(line => line.split('\t'));
    
    if (lines.length > 0 && lines[0].some(col => /item|name|qty|cap|spec|mould|price|total/i.test(col.trim()))) {
      lines = lines.slice(1);
    }

    if (lines.length === 0) return;

    onBulkPaste(lines, startR, startC);

    const newKeys = new Set<string>();
    lines.forEach((line, rIdx) => {
      line.forEach((_, cIdx) => {
        newKeys.add(`${startR + rIdx}-${startC + cIdx}`);
      });
    });
    setSelectedCellKeys(newKeys);
    setActiveCell({ r: startR, c: startC });
  };

  const handlePasteButtonClick = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        onToast('Clipboard is empty!', 'warning');
        return;
      }
      executeGridPaste(text, activeCell?.r ?? 0, activeCell?.c ?? 0);
    } catch {
      onToast('Click in cell & press Ctrl+V to paste', 'info');
    }
  };

  const handleInputPaste = (r: number, c: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (text && (text.includes('\t') || text.includes('\n'))) {
      e.preventDefault();
      e.stopPropagation();
      executeGridPaste(text, r, c);
    }
  };

  const handleInputMouseDown = (r: number, c: number, e: React.MouseEvent<HTMLInputElement>) => {
    // Right Click (button 2): Keep multi-selection intact if clicked on an already selected item!
    if (e.button === 2) {
      const cellKey = `${r}-${c}`;
      if (selectedCellKeys.has(cellKey) || selectedRows.includes(r)) {
        return;
      }
      setSelectedCellKeys(new Set([cellKey]));
      setSelectedRows([r]);
      setSelectedCol(null);
      setActiveCell({ r, c });
      setAnchorCell({ r, c });
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const key = `${r}-${c}`;
      setSelectedCellKeys(prev => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
      setActiveCell({ r, c });
      setAnchorCell({ r, c });
      setSelectedRows([]);
      setSelectedCol(null);
      return;
    }

    if (e.shiftKey && anchorCell) {
      e.preventDefault();
      const minR = Math.min(anchorCell.r, r);
      const maxR = Math.max(anchorCell.r, r);
      const minC = Math.min(anchorCell.c, c);
      const maxC = Math.max(anchorCell.c, c);
      const keys = new Set<string>();
      for (let row = minR; row <= maxR; row++) {
        for (let col = minC; col <= maxC; col++) {
          keys.add(`${row}-${col}`);
        }
      }
      setSelectedCellKeys(keys);
      setActiveCell({ r, c });
      setSelectedRows([]);
      setSelectedCol(null);
      return;
    }

    setIsMouseDown(true);
    setAnchorCell({ r, c });
    setActiveCell({ r, c });
    setSelectedCellKeys(new Set([`${r}-${c}`]));
    setSelectedRows([]);
    setSelectedCol(null);
  };

  const handleInputMouseEnter = (r: number, c: number) => {
    if (isMouseDown && anchorCell) {
      const minR = Math.min(anchorCell.r, r);
      const maxR = Math.max(anchorCell.r, r);
      const minC = Math.min(anchorCell.c, c);
      const maxC = Math.max(anchorCell.c, c);
      const keys = new Set<string>();
      for (let row = minR; row <= maxR; row++) {
        for (let col = minC; col <= maxC; col++) {
          keys.add(`${row}-${col}`);
        }
      }
      setSelectedCellKeys(keys);
      setActiveCell({ r, c });
    }
  };

  const handleMouseUp = () => {
    setIsMouseDown(false);
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIndex: number,
    colIndex: number,
    field: 'mould' | 'qty' | 'price'
  ) => {
    // 1. CTRL + A: Select All Grid Cells
    if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      e.stopPropagation();
      selectAllGrid();
      return;
    }

    // 1. CTRL + DELETE: Instantly delete active row
    if ((e.ctrlKey || e.metaKey) && (e.key === 'Delete' || e.key === 'Backspace')) {
      if (e.repeat) return;
      e.preventDefault();
      e.stopPropagation();
      onDeleteRows([rowIndex]);
      onToast(`Deleted Row #${rowIndex + 1} (Ctrl+Delete)`, 'warning');
      const nextTargetRow = Math.min(rowIndex, filteredItems.length - 2);
      if (nextTargetRow >= 0) {
        setTimeout(() => {
          focusCell(nextTargetRow, colIndex);
          setActiveCell({ r: nextTargetRow, c: colIndex });
          setAnchorCell({ r: nextTargetRow, c: colIndex });
          setSelectedCellKeys(new Set([`${nextTargetRow}-${colIndex}`]));
        }, 30);
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();

      let nextRow = rowIndex;
      let nextCol = colIndex;

      if (enterDirection === 'right') {
        if (colIndex < 2) {
          nextCol = colIndex + 1;
        } else {
          nextCol = 0;
          nextRow = rowIndex + 1;
        }
      } else if (enterDirection === 'down') {
        nextRow = rowIndex + 1;
      } else if (enterDirection === 'left') {
        if (colIndex > 0) {
          nextCol = colIndex - 1;
        } else {
          nextCol = 2;
          nextRow = Math.max(0, rowIndex - 1);
        }
      } else if (enterDirection === 'up') {
        nextRow = Math.max(0, rowIndex - 1);
      }

      const isNewRow = nextRow >= filteredItems.length;

      // Rate Check on Enter in Price cell
      if (field === 'price') {
        const item = filteredItems[rowIndex];
        if (item) {
          const draftKey = rowIndex + '-2';
          const rawText = cellDrafts[draftKey] !== undefined ? cellDrafts[draftKey] : (item.price === 0 ? '' : String(item.price));
          const evaluated = evaluateMathExpression(rawText);
          if (evaluated > 0) {
            const activeConvs = (conversions && conversions.length > 0) ? conversions : SQLITE_CONTROL_CONVERSIONS;
            const validation = validateMouldRate(item.mould, evaluated, activeConvs);

            if (!validation.isValid && (validation.isTooLow || validation.isTooHigh)) {
              macAudio.playPop();
              setRateWarning({
                item,
                rowIndex,
                evaluatedPrice: evaluated,
                validation,
                pendingNextCell: { r: nextRow, c: nextCol, isNewRow }
              });
              return;
            }
          }
        }
      }

      commitCell(rowIndex, colIndex, field);

      if (isNewRow) {
        onAddNewRow();
      }

      setTimeout(() => {
        focusCell(nextRow, nextCol);
        setActiveCell({ r: nextRow, c: nextCol });
        setAnchorCell({ r: nextRow, c: nextCol });
        setSelectedCellKeys(new Set([`${nextRow}-${nextCol}`]));
        setSelectedCol(null);
        setSelectedRows([]);
      }, isNewRow ? 50 : 10);
      return;
    }

    const expandSelectionTo = (targetR: number, targetC: number) => {
      const maxCol = 2;
      const clampedR = Math.max(0, Math.min(filteredItems.length - 1, targetR));
      const clampedC = Math.max(0, Math.min(maxCol, targetC));

      const anchor = anchorCell || { r: rowIndex, c: colIndex };
      if (!anchorCell) setAnchorCell(anchor);

      const minR = Math.min(anchor.r, clampedR);
      const maxR = Math.max(anchor.r, clampedR);
      const minC = Math.min(anchor.c, clampedC);
      const maxC = Math.max(anchor.c, clampedC);

      const keys = new Set<string>();
      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          keys.add(r + '-' + c);
        }
      }
      setSelectedCellKeys(keys);
      setActiveCell({ r: clampedR, c: clampedC });
      focusCell(clampedR, clampedC);
    };

    if (e.key === 'ArrowRight') {
      const target = e.target as HTMLInputElement;
      if (e.ctrlKey || e.metaKey) {
        return; // Allow Ctrl+ArrowRight and Ctrl+Shift+ArrowRight to bubble for Next Bill!
      }
      if (e.shiftKey) {
        e.preventDefault();
        commitCell(rowIndex, colIndex, field);
        expandSelectionTo(rowIndex, colIndex + 1);
        return;
      }
      if (target.selectionEnd === target.value.length || e.altKey) {
        e.preventDefault();
        commitCell(rowIndex, colIndex, field);
        if (colIndex < 2) {
          focusCell(rowIndex, colIndex + 1);
          setActiveCell({ r: rowIndex, c: colIndex + 1 });
          setAnchorCell({ r: rowIndex, c: colIndex + 1 });
          setSelectedCellKeys(new Set([rowIndex + '-' + (colIndex + 1)]));
        } else if (rowIndex + 1 < filteredItems.length) {
          focusCell(rowIndex + 1, 0);
          setActiveCell({ r: rowIndex + 1, c: 0 });
          setAnchorCell({ r: rowIndex + 1, c: 0 });
          setSelectedCellKeys(new Set([(rowIndex + 1) + '-0']));
        }
      }
    } else if (e.key === 'ArrowLeft') {
      const target = e.target as HTMLInputElement;
      if (e.ctrlKey || e.metaKey) {
        return; // Allow Ctrl+ArrowLeft and Ctrl+Shift+ArrowLeft to bubble for Prev Bill!
      }
      if (e.shiftKey) {
        e.preventDefault();
        commitCell(rowIndex, colIndex, field);
        expandSelectionTo(rowIndex, colIndex - 1);
        return;
      }
      if (target.selectionStart === 0 || e.altKey) {
        e.preventDefault();
        commitCell(rowIndex, colIndex, field);
        if (colIndex > 0) {
          focusCell(rowIndex, colIndex - 1);
          setActiveCell({ r: rowIndex, c: colIndex - 1 });
          setAnchorCell({ r: rowIndex, c: colIndex - 1 });
          setSelectedCellKeys(new Set([rowIndex + '-' + (colIndex - 1)]));
        } else {
          if (onJumpToLeftGrid) {
            onJumpToLeftGrid(rowIndex);
          } else if (rowIndex > 0) {
            focusCell(rowIndex - 1, 2);
            setActiveCell({ r: rowIndex - 1, c: 2 });
            setAnchorCell({ r: rowIndex - 1, c: 2 });
            setSelectedCellKeys(new Set([(rowIndex - 1) + '-2']));
          }
        }
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      commitCell(rowIndex, colIndex, field);

      // Shift + ArrowDown: Shift row DOWN
      if (e.shiftKey) {
        if (rowIndex + 1 < filteredItems.length) {
          onReorderItems(rowIndex, rowIndex + 1);
          setTimeout(() => {
            focusCell(rowIndex + 1, colIndex);
            setActiveCell({ r: rowIndex + 1, c: colIndex });
            setAnchorCell({ r: rowIndex + 1, c: colIndex });
            setSelectedCellKeys(new Set([(rowIndex + 1) + '-' + colIndex]));
          }, 30);
          onToast('Row #' + (rowIndex + 2) + ' shifted down (Shift+Down)', 'info');
        }
        return;
      }

      // Ctrl + ArrowDown: Multi-cell selection downwards
      if (e.ctrlKey || e.metaKey) {
        expandSelectionTo(rowIndex + 1, colIndex);
        return;
      }

      if (rowIndex + 1 < filteredItems.length) {
        focusCell(rowIndex + 1, colIndex);
        setActiveCell({ r: rowIndex + 1, c: colIndex });
        setAnchorCell({ r: rowIndex + 1, c: colIndex });
        setSelectedCellKeys(new Set([(rowIndex + 1) + '-' + colIndex]));
      } else {
        onAddNewRow();
        setTimeout(() => {
          focusCell(rowIndex + 1, colIndex);
          setActiveCell({ r: rowIndex + 1, c: colIndex });
          setAnchorCell({ r: rowIndex + 1, c: colIndex });
          setSelectedCellKeys(new Set([(rowIndex + 1) + '-' + colIndex]));
        }, 50);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      commitCell(rowIndex, colIndex, field);

      // Shift + ArrowUp: Shift row UP
      if (e.shiftKey) {
        if (rowIndex > 0) {
          onReorderItems(rowIndex, rowIndex - 1);
          setTimeout(() => {
            focusCell(rowIndex - 1, colIndex);
            setActiveCell({ r: rowIndex - 1, c: colIndex });
            setAnchorCell({ r: rowIndex - 1, c: colIndex });
            setSelectedCellKeys(new Set([(rowIndex - 1) + '-' + colIndex]));
          }, 30);
          onToast('Row #' + rowIndex + ' shifted up (Shift+Up)', 'info');
        }
        return;
      }

      // Ctrl + ArrowUp: Multi-cell selection upwards
      if (e.ctrlKey || e.metaKey) {
        expandSelectionTo(rowIndex - 1, colIndex);
        return;
      }

      if (rowIndex > 0) {
        focusCell(rowIndex - 1, colIndex);
        setActiveCell({ r: rowIndex - 1, c: colIndex });
        setAnchorCell({ r: rowIndex - 1, c: colIndex });
        setSelectedCellKeys(new Set([(rowIndex - 1) + '-' + colIndex]));
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      commitCell(rowIndex, colIndex, field);
      if (!e.shiftKey) {
        if (colIndex < 2) {
          focusCell(rowIndex, colIndex + 1);
          setActiveCell({ r: rowIndex, c: colIndex + 1 });
          setAnchorCell({ r: rowIndex, c: colIndex + 1 });
          setSelectedCellKeys(new Set([`${rowIndex}-${colIndex + 1}`]));
        } else {
          const nxtR = rowIndex + 1;
          const isNewRow = nxtR >= filteredItems.length;
          if (isNewRow) onAddNewRow();
          setTimeout(() => {
            focusCell(nxtR, 0);
            setActiveCell({ r: nxtR, c: 0 });
            setAnchorCell({ r: nxtR, c: 0 });
            setSelectedCellKeys(new Set([`${nxtR}-0`]));
          }, isNewRow ? 50 : 15);
        }
      } else {
        if (colIndex > 0) {
          focusCell(rowIndex, colIndex - 1);
          setActiveCell({ r: rowIndex, c: colIndex - 1 });
          setAnchorCell({ r: rowIndex, c: colIndex - 1 });
          setSelectedCellKeys(new Set([`${rowIndex}-${colIndex - 1}`]));
        } else {
          if (onJumpToLeftGrid) {
            onJumpToLeftGrid(rowIndex);
          } else if (rowIndex > 0) {
            focusCell(rowIndex - 1, 2);
            setActiveCell({ r: rowIndex - 1, c: 2 });
            setAnchorCell({ r: rowIndex - 1, c: 2 });
            setSelectedCellKeys(new Set([`${rowIndex - 1}-2`]));
          }
        }
      }
    }
  };

  const handleTableWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = e.currentTarget;
    const direction = e.deltaY > 0 ? 1 : -1;
    container.scrollTop += direction * rowHeight;
  };

  return (
    <div 
      data-np-zone="4"
      className="glass-panel" 
      style={{ 
        display: 'flex', 
        flexDirection: 'column', 
        height: '100%', 
        padding: '10px 14px',
        overflow: 'hidden',
        border: isActiveTable ? '1.5px solid rgba(59, 130, 246, 0.6)' : '1px solid rgba(255, 255, 255, 0.08)',
        boxShadow: isActiveTable ? '0 0 15px rgba(59, 130, 246, 0.15)' : 'none',
        transition: 'border 0.2s ease, box-shadow 0.2s ease'
      }}
      onMouseUp={handleMouseUp}
      onMouseDownCapture={() => onActivateTable?.()}
      onFocusCapture={() => onActivateTable?.()}
    >
      {/* Top Header */}
      <div 
        style={{ 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'space-between',
          marginBottom: '8px'
        }}
      >
        <span
          style={{
            fontSize: '13px',
            fontWeight: 800,
            letterSpacing: '0.8px',
            color: '#ffffff',
            marginLeft: '8px',
            fontFamily: '"SF Pro Display", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
            textTransform: 'uppercase',
            userSelect: 'none'
          }}
        >
          SUMMARY
        </span>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {/* Add Mould Button */}
          <Tooltip title="Add New Mould (Insert)" side="bottom">
            <button
              data-np-target="4-3"
              type="button"
              onClick={onAddNewRow}
              className="apple-box-btn"
              style={{ width: '28px', height: '28px', borderRadius: '6px' }}
            >
              <Plus size={13} color="#34d399" />
            </button>
          </Tooltip>

          {/* Delete Moulds Button */}
          <Tooltip title="Delete Selected Mould (Delete)" side="bottom">
            <button
              data-np-target="4-4"
              type="button"
              onClick={() => {
                if (selectedRows.length > 0) onDeleteRows(selectedRows);
                else if (activeCell) onDeleteRows([activeCell.r]);
                else if (filteredItems.length > 0) onDeleteRows([filteredItems.length - 1]);
              }}
              className="apple-box-btn"
              style={{ width: '28px', height: '28px', borderRadius: '6px' }}
            >
              <Trash2 size={13} color="#f87171" />
            </button>
          </Tooltip>

          {/* Copy Button */}
          <Tooltip title="Copy Table / Selected Cells (Ctrl+C)" side="bottom">
            <button
              type="button"
              onClick={handleCopyGrid}
              className="apple-box-btn"
              style={{ width: '28px', height: '28px', borderRadius: '6px' }}
            >
              <Copy size={13} />
            </button>
          </Tooltip>

          {/* Dedicated Paste Button */}
          <Tooltip title="Paste Table from Clipboard (Ctrl+V)" side="bottom">
            <button
              data-np-target="4-5"
              type="button"
              onClick={handlePasteButtonClick}
              className="apple-box-btn"
              style={{ width: '28px', height: '28px', borderRadius: '6px' }}
            >
              <ClipboardPaste size={13} />
            </button>
          </Tooltip>

          {/* Item Groups Button (Bill-Specific Mould Groups for Ctrl+G) */}
          {onOpenItemGroups && (
            <Tooltip title="Item Groups / Custom Moulds (Ctrl+G)" side="bottom">
              <button
                type="button"
                onClick={onOpenItemGroups}
                className="apple-box-btn"
                style={{ 
                  width: customItemGroupsCount > 0 ? 'auto' : '28px', 
                  height: '28px', 
                  borderRadius: '6px',
                  padding: customItemGroupsCount > 0 ? '0 8px' : 0,
                  gap: '5px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: customItemGroupsCount > 0 ? 'rgba(56, 189, 248, 0.15)' : undefined,
                  borderColor: customItemGroupsCount > 0 ? 'rgba(56, 189, 248, 0.4)' : undefined
                }}
              >
                <Boxes size={13} style={{ color: customItemGroupsCount > 0 ? '#38bdf8' : '#ffffff' }} />
                {customItemGroupsCount > 0 && (
                  <span style={{ fontSize: '11px', fontWeight: 600, color: '#38bdf8' }}>
                    {customItemGroupsCount}
                  </span>
                )}
              </button>
            </Tooltip>
          )}

          {/* Load Old Price Button */}
          {onLoadOldPrice && (
            <Tooltip title="View Recent Rate History (Alt+P)" side="bottom">
              <button
                type="button"
                onClick={onLoadOldPrice}
                className="apple-box-btn"
                style={{ width: '28px', height: '28px', borderRadius: '6px' }}
              >
                <History size={13} color="#f59e0b" />
              </button>
            </Tooltip>
          )}

          {/* Jump Left Button */}
          {onJumpToLeftGrid && (
            <Tooltip title="Jump to Left Grid (Left Arrow)" side="bottom">
              <button
                data-np-target="4-6"
                type="button"
                onClick={() => onJumpToLeftGrid(activeCell?.r || 0)}
                className="apple-box-btn"
                style={{ width: '28px', height: '28px', borderRadius: '6px' }}
              >
                <ArrowLeft size={13} color="#38bdf8" />
              </button>
            </Tooltip>
          )}

          {/* Table Settings Button & Popover */}
          <div style={{ position: 'relative' }}>
            <Tooltip title="Table Settings (Alt+S)" side="bottom">
              <button
                ref={settingsBtnRef}
                type="button"
                onClick={() => setShowSettings(prev => !prev)}
                className="apple-box-btn"
                style={{ 
                  width: '28px', 
                  height: '28px', 
                  borderRadius: '6px',
                  background: showSettings ? 'rgba(0, 113, 227, 0.35)' : 'rgba(255, 255, 255, 0.05)',
                  borderColor: showSettings ? '#0071e3' : 'rgba(255, 255, 255, 0.12)'
                }}
              >
                <Settings size={13} color={showSettings ? '#38bdf8' : '#d4d4d8'} />
              </button>
            </Tooltip>

            <TableSettingsDropdown
              isOpen={showSettings}
              onClose={() => setShowSettings(false)}
              enterDirection={enterDirection}
              onSetEnterDirection={onSetEnterDirection}
              rowHeight={rowHeight}
              onSetRowHeight={onSetRowHeight}
              tableFontSize={tableFontSize}
              onSetTableFontSize={onSetTableFontSize}
              onToast={onToast}
              align="right"
              triggerRef={settingsBtnRef}
            />
          </div>

          {/* Spotlight Cosmic Search Pill */}
          <CosmicSearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            width={150}
          />
        </div>
      </div>

      {/* Excel Data Table */}
      <div 
        ref={tableContainerRef}
        className="apple-table-container"
        onWheel={handleTableWheel}
        onPaste={(e) => {
          const text = e.clipboardData.getData('text');
          if (text) {
            e.preventDefault();
            executeGridPaste(text, activeCell?.r ?? 0, activeCell?.c ?? 0);
          }
        }}
        style={{ 
          flex: 1, 
          overflowY: 'auto', 
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '8px',
          background: 'rgba(0, 0, 0, 0.22)',
          position: 'relative',
          scrollPaddingTop: '46px',
          scrollPaddingBottom: '120px'
        }}
      >
        <table className="apple-table">
          <colgroup>
            <col style={{ width: colWidths.index + 'px' }} />
            <col style={{ width: colWidths.mould + 'px' }} />
            <col style={{ width: colWidths.qty + 'px' }} />
            <col style={{ width: colWidths.price + 'px' }} />
            <col style={{ width: colWidths.total + 'px' }} />
          </colgroup>
          <thead style={{ position: 'sticky', top: 0, zIndex: 20 }}>
            <tr>
              <th 
                style={{ 
                  width: colWidths.index + 'px', 
                  textAlign: 'center', 
                  position: 'sticky', 
                  top: 0, 
                  zIndex: 20, 
                  background: '#121722',
                  borderBottom: '2px solid rgba(255, 255, 255, 0.15)',
                  boxShadow: '0 2px 6px rgba(0, 0, 0, 0.5)'
                }}
                onClick={() => { setSelectedRows([]); setSelectedCol(null); setSelectedCellKeys(new Set()); }}
                title="Deselect all"
              >
                <span>#</span>
              </th>

              <th 
                style={{ 
                  width: colWidths.mould + 'px', 
                  height: rowHeight + 'px', 
                  padding: 0, 
                  position: 'sticky', 
                  top: 0, 
                  zIndex: 20, 
                  background: '#121722',
                  borderBottom: '2px solid rgba(255, 255, 255, 0.15)',
                  boxShadow: '0 2px 6px rgba(0, 0, 0, 0.5)'
                }}
                onClick={() => { 
                  setSelectedCol(0); 
                  setSelectedRows([]); 
                  const keys = new Set<string>();
                  filteredItems.forEach((_, idx) => keys.add(idx + '-0'));
                  setSelectedCellKeys(keys);
                  toggleSort('mould');
                }} 
                className={(isActiveTable && selectedCol === 0) ? 'col-selected' : ''}
                title="Click to select column, drag right border to resize"
              >
                <span>MOULD SPECIFICATION {sortField === 'mould' ? (sortOrder === 'asc' ? ' ↑ (A-Z)' : ' ↓ (Z-A)') : ''}</span>
                <div className="th-resizer" onMouseDown={(e) => startResizeCol('mould', e)} />
              </th>

              <th 
                style={{ 
                  width: colWidths.qty + 'px', 
                  textAlign: 'center', 
                  position: 'sticky', 
                  top: 0, 
                  zIndex: 20, 
                  background: '#121722',
                  borderBottom: '2px solid rgba(255, 255, 255, 0.15)',
                  boxShadow: '0 2px 6px rgba(0, 0, 0, 0.5)'
                }} 
                onClick={() => { 
                  setSelectedCol(1); 
                  setSelectedRows([]); 
                  const keys = new Set<string>();
                  filteredItems.forEach((_, idx) => keys.add(idx + '-1'));
                  setSelectedCellKeys(keys);
                  toggleSort('qty');
                }}
                className={(isActiveTable && selectedCol === 1) ? 'col-selected' : ''}
                title="Click to select column, drag right border to resize"
              >
                <span>QTY {sortField === 'qty' ? (sortOrder === 'asc' ? ' ↑ (Min)' : ' ↓ (Max)') : ''}</span>
                <div className="th-resizer" onMouseDown={(e) => startResizeCol('qty', e)} />
              </th>

              <th 
                style={{ 
                  width: colWidths.price + 'px', 
                  textAlign: 'center', 
                  position: 'sticky', 
                  top: 0, 
                  zIndex: 20, 
                  background: '#121722',
                  borderBottom: '2px solid rgba(255, 255, 255, 0.15)',
                  boxShadow: '0 2px 6px rgba(0, 0, 0, 0.5)'
                }} 
                onClick={() => { 
                  setSelectedCol(2); 
                  setSelectedRows([]); 
                  const keys = new Set<string>();
                  filteredItems.forEach((_, idx) => keys.add(idx + '-2'));
                  setSelectedCellKeys(keys);
                  toggleSort('price');
                }}
                className={(isActiveTable && selectedCol === 2) ? 'col-selected' : ''}
                title="Click to select column, drag right border to resize"
              >
                <span>PRICE (₹) {sortField === 'price' ? (sortOrder === 'asc' ? ' ↑ (Min)' : ' ↓ (Max)') : ''}</span>
                <div className="th-resizer" onMouseDown={(e) => startResizeCol('price', e)} />
              </th>

              <th 
                style={{ 
                  width: colWidths.total + 'px', 
                  textAlign: 'center', 
                  position: 'sticky', 
                  top: 0, 
                  zIndex: 20, 
                  background: '#121722',
                  borderBottom: '2px solid rgba(255, 255, 255, 0.15)',
                  boxShadow: '0 2px 6px rgba(0, 0, 0, 0.5)'
                }} 
                onClick={() => { 
                  setSelectedCol(3); 
                  setSelectedRows([]); 
                  const keys = new Set<string>();
                  filteredItems.forEach((_, idx) => keys.add(idx + '-3'));
                  setSelectedCellKeys(keys);
                  toggleSort('total');
                }}
                className={(isActiveTable && selectedCol === 3) ? 'col-selected' : ''}
                title="Click to select column, drag right border to resize"
              >
                <span>TOTAL (₹) {sortField === 'total' ? (sortOrder === 'asc' ? ' ↑ (Min)' : ' ↓ (Max)') : ''}</span>
                <div className="th-resizer" onMouseDown={(e) => startResizeCol('total', e)} />
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredItems.map((item, rIdx) => {
              const isRowSelected = isActiveTable && selectedRows.includes(rIdx);
              const isRowActive = isActiveTable && activeCell?.r === rIdx;

              return (
                <React.Fragment key={item.id}>
                  {hasLots && firstLot2Idx !== -1 && rIdx === firstLot2Idx && (
                    <tr key="__right_grid_lot_divider__" style={{ background: '#090d16' }}>
                      <td
                        colSpan={5}
                        style={{
                          padding: '6px 12px',
                          background: 'linear-gradient(90deg, rgba(30, 27, 75, 0.96) 0%, rgba(15, 23, 42, 0.98) 50%, rgba(67, 20, 7, 0.96) 100%)',
                          borderTop: '2px dashed #f59e0b',
                          borderBottom: '2px solid rgba(245, 158, 11, 0.5)',
                          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 3px 12px rgba(0, 0, 0, 0.6)',
                          userSelect: 'none'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            background: 'rgba(245, 158, 11, 0.22)',
                            color: '#fbbf24',
                            border: '1px solid rgba(245, 158, 11, 0.55)',
                            padding: '2px 8px',
                            borderRadius: '4px',
                            fontSize: '11px',
                            fontWeight: 800,
                            letterSpacing: '0.04em',
                            textTransform: 'uppercase'
                          }}>
                            ✂️ SECTION 2 / LOT 2 ITEMS (NEW RATE)
                          </span>
                          <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 500 }}>
                            Lot 1: <strong style={{ color: '#38bdf8' }}>₹{lot1Total.toLocaleString('en-IN')}</strong> ({lot1Qty} pcs)
                            &nbsp;•&nbsp;
                            Lot 2: <strong style={{ color: '#fb923c' }}>₹{lot2Total.toLocaleString('en-IN')}</strong> ({lot2Qty} pcs)
                          </span>
                        </div>
                      </td>
                    </tr>
                  )}
                  <tr 
                    key={item.id} 
                    className={
                      (isRowActive ? 'row-active-highlight ' : '') +
                      (isRowSelected ? 'row-selected ' : '') + 
                      (dragOverRowIndex === rIdx ? 'drag-over-active ' : '')
                    }
                    onContextMenu={(e) => handleRowContextMenu(e, rIdx)}
                  >
                  <td 
                    style={{ 
                      width: `${colWidths.index}px`, 
                      height: `${rowHeight}px`, 
                      textAlign: 'center', 
                      fontSize: '11px', 
                      cursor: 'pointer', 
                      userSelect: 'none',
                      position: 'relative',
                      padding: 0
                    }}
                    className={(isRowActive ? 'row-header-active ' : '') + (isRowSelected ? 'row-header-selected ' : '') + 'row-header-draggable'}
                    draggable
                    onDragStart={(e) => {
                      setDraggedRowIndex(rIdx);
                      e.dataTransfer.setData('text/plain', String(rIdx));
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverRowIndex(rIdx);
                    }}
                    onDragLeave={() => {
                      if (dragOverRowIndex === rIdx) setDragOverRowIndex(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedRowIndex !== null && draggedRowIndex !== rIdx) {
                        onReorderItems(draggedRowIndex, rIdx);
                      }
                      setDraggedRowIndex(null);
                      setDragOverRowIndex(null);
                    }}
                    onClick={(e) => {
                      setSelectedCol(null);
                      if (e.ctrlKey) {
                        setSelectedRows(prev => prev.includes(rIdx) ? prev.filter(x => x !== rIdx) : [...prev, rIdx]);
                      } else if (e.shiftKey && selectedRows.length > 0) {
                        const last = selectedRows[selectedRows.length - 1];
                        const start = Math.min(last, rIdx);
                        const end = Math.max(last, rIdx);
                        const range: number[] = [];
                        for (let i = start; i <= end; i++) range.push(i);
                        setSelectedRows(range);
                      } else {
                        setSelectedRows(prev => prev.length === 1 && prev[0] === rIdx ? [] : [rIdx]);
                      }
                    }}
                    title="Click row to select"
                  >
                    {rIdx + 1}
                    <div
                      className={'row-resizer ' + (isRowResizing ? 'resizing' : '')}
                      onMouseDown={handleRowResizeMouseDown}
                      title="Drag to resize ALL row heights"
                    />
                  </td>

                  {/* Col 0: Mould Description */}
                  <td 
                    style={{ width: `${colWidths.mould}px` }}
                    className={((isActiveTable && selectedCol === 0) ? 'col-selected ' : '') + ((isActiveTable && selectedCellKeys.has(rIdx + '-0')) ? 'cell-selected' : '')}
                  >
                    <input
                      id={'right-cell-' + rIdx + '-0'}
                      data-np-target={rIdx === 0 ? '4-1' : (rIdx === filteredItems.length - 1 ? '4-2' : undefined)}
                      type="text"
                      className="excel-cell-input"
                      value={cellDrafts[rIdx + '-0'] !== undefined ? cellDrafts[rIdx + '-0'] : ((item.mould === 'Mould Name' || item.mould === 'Standard Mould') ? '' : (item.mould || ''))}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-lpignore="true"
                      data-form-type="other"
                      onMouseDown={(e) => handleInputMouseDown(rIdx, 0, e)}
                      onMouseEnter={() => handleInputMouseEnter(rIdx, 0)}
                      onPaste={(e) => handleInputPaste(rIdx, 0, e)}
                      onFocus={() => {
                        onActivateTable?.();
                        setActiveCell({ r: rIdx, c: 0 });
                        setAnchorCell({ r: rIdx, c: 0 });
                        setSelectedCellKeys(new Set([`${rIdx}-0`]));
                        setSelectedCol(null);
                        setSelectedRows([]);
                      }}
                      onChange={(e) => {
                        const rawVal = e.target.value;
                        setCellDrafts(prev => ({ ...prev, [`${rIdx}-0`]: rawVal }));
                      }}
                      onBlur={() => commitCell(rIdx, 0, 'mould')}
                      onKeyDown={(e) => handleCellKeyDown(e, rIdx, 0, 'mould')}
                    />
                  </td>

                  {/* Col 1: QTY */}
                  <td 
                    style={{ width: `${colWidths.qty}px`, height: `${rowHeight}px`, padding: 0 }}
                    className={((isActiveTable && selectedCol === 1) ? 'col-selected ' : '') + ((isActiveTable && selectedCellKeys.has(rIdx + '-1')) ? 'cell-selected' : '')}
                  >
                    <input
                      id={'right-cell-' + rIdx + '-1'}
                      type="text"
                      inputMode="decimal"
                      className="excel-cell-input"
                      style={{ textAlign: 'center', fontWeight: 600 }}
                      value={cellDrafts[rIdx + '-1'] !== undefined ? cellDrafts[rIdx + '-1'] : (item.qty === 0 ? '' : item.qty)}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-lpignore="true"
                      data-form-type="other"
                      onMouseDown={(e) => handleInputMouseDown(rIdx, 1, e)}
                      onMouseEnter={() => handleInputMouseEnter(rIdx, 1)}
                      onPaste={(e) => handleInputPaste(rIdx, 1, e)}
                      onFocus={() => {
                        onActivateTable?.();
                        setActiveCell({ r: rIdx, c: 1 });
                        setAnchorCell({ r: rIdx, c: 1 });
                        setSelectedCellKeys(new Set([`${rIdx}-1`]));
                        setSelectedCol(null);
                        setSelectedRows([]);
                        setCellDrafts(prev => ({ ...prev, [rIdx + '-1']: item.qty === 0 ? '' : String(item.qty) }));
                      }}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/[^0-9+\-*/.()\s=]/g, '');
                        setCellDrafts(prev => ({ ...prev, [rIdx + '-1']: clean }));
                      }}
                      onBlur={() => commitNumericCell(rIdx, 1, 'qty')}
                      onKeyDown={(e) => handleCellKeyDown(e, rIdx, 1, 'qty')}
                    />
                  </td>

                  {/* Col 2: PRICE */}
                  <td 
                    style={{ width: `${colWidths.price}px`, height: `${rowHeight}px`, padding: 0 }}
                    className={((isActiveTable && selectedCol === 2) ? 'col-selected ' : '') + ((isActiveTable && selectedCellKeys.has(rIdx + '-2')) ? 'cell-selected' : '')}
                  >
                    <div style={{ position: 'relative', width: '100%', height: '100%', display: 'flex', alignItems: 'center' }}>
                      <span 
                        style={{ 
                          position: 'absolute', 
                          left: '6px', 
                          pointerEvents: 'none', 
                          color: '#a1a1aa', 
                          fontSize: '11px',
                          fontWeight: 600,
                          userSelect: 'none',
                          opacity: 0.75
                        }}
                      >
                        ₹
                      </span>
                      <input
                        id={'right-cell-' + rIdx + '-2'}
                        data-field="price"
                        data-col="2"
                        type="text"
                        inputMode="decimal"
                        className="excel-cell-input price-input"
                        style={{ textAlign: 'center', width: '100%', paddingLeft: '14px' }}
                        value={cellDrafts[rIdx + '-2'] !== undefined ? cellDrafts[rIdx + '-2'] : (item.price === 0 ? '' : item.price)}
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-lpignore="true"
                        data-form-type="other"
                        onMouseDown={(e) => handleInputMouseDown(rIdx, 2, e)}
                        onMouseEnter={() => handleInputMouseEnter(rIdx, 2)}
                        onPaste={(e) => handleInputPaste(rIdx, 2, e)}
                        onFocus={() => {
                          onActivateTable?.();
                          setActiveCell({ r: rIdx, c: 2 });
                          setAnchorCell({ r: rIdx, c: 2 });
                          setSelectedCellKeys(new Set([`${rIdx}-2`]));
                          setSelectedCol(null);
                          setSelectedRows([]);
                          setCellDrafts(prev => ({ ...prev, [rIdx + '-2']: item.price === 0 ? '' : String(item.price) }));
                        }}
                        onChange={(e) => {
                          const clean = e.target.value.replace(/[^0-9+\-*/.()\s=₹]/g, '');
                          setCellDrafts(prev => ({ ...prev, [rIdx + '-2']: clean }));
                        }}
                        onBlur={() => commitNumericCell(rIdx, 2, 'price')}
                        onKeyDown={(e) => handleCellKeyDown(e, rIdx, 2, 'price')}
                      />
                    </div>
                  </td>

                  {/* Col 3: TOTAL */}
                  <td 
                    style={{ width: `${colWidths.total}px`, textAlign: 'center', fontWeight: 600, color: '#e4e4e7', fontFamily: "'JetBrains Mono', monospace" }}
                    className={((isActiveTable && selectedCol === 3) ? 'col-selected ' : '') + ((isActiveTable && selectedCellKeys.has(rIdx + '-3')) ? 'cell-selected' : '')} 
                    onClick={() => {
                      setSelectedCellKeys(new Set([`${rIdx}-3`]));
                      setActiveCell({ r: rIdx, c: 3 });
                    }}
                  >
                    {formatCurrency(item.total)}
                  </td>
                </tr>
              </React.Fragment>
            );
          })}
          {/* Bottom scroll cushion so bottom rows never get hidden behind sticky totals footer */}
          <tr key="__bottom_scroll_spacer__" style={{ height: '70px', pointerEvents: 'none' }} aria-hidden>
            <td colSpan={5} style={{ border: 'none', background: 'transparent', padding: 0 }} />
          </tr>
        </tbody>

        {/* Table Footer Rows with Grand Total and Optional Lot Subtotals */}
        <tfoot>
          {hasLots && (
            <>
              {/* Lot 1 Subtotal Row */}
              <tr style={{ background: 'rgba(56, 189, 248, 0.08)', borderTop: '1px solid rgba(56, 189, 248, 0.35)' }}>
                <td style={{ textAlign: 'center', padding: '0 2px' }}>
                  <span style={{ fontSize: '9px', fontWeight: 800, color: '#38bdf8', background: 'rgba(56, 189, 248, 0.2)', padding: '1px 3px', borderRadius: '3px' }}>
                    LOT 1
                  </span>
                </td>
                <td style={{ color: '#38bdf8', fontSize: '11px', fontWeight: 700 }}>
                  LOT 1 SUBTOTAL ({lot1Items.length} Moulds)
                </td>
                <td style={{ textAlign: 'center', color: '#7dd3fc', fontFamily: "'JetBrains Mono', monospace", fontSize: '11px' }}>
                  <AnimatedCounter value={lot1Qty} />
                </td>
                <td style={{ textAlign: 'center', color: '#a1a1aa' }}>-</td>
                <td style={{ textAlign: 'center', fontWeight: 800, fontSize: '12px', color: '#7dd3fc', fontFamily: "'JetBrains Mono', monospace" }}>
                  <AnimatedCounter value={lot1Total} prefix="₹ " formatIndian={true} />
                </td>
              </tr>

              {/* Lot 2 Subtotal Row */}
              <tr style={{ background: 'rgba(249, 115, 22, 0.08)', borderTop: '1px solid rgba(249, 115, 22, 0.35)' }}>
                <td style={{ textAlign: 'center', padding: '0 2px' }}>
                  <span style={{ fontSize: '9px', fontWeight: 800, color: '#fb923c', background: 'rgba(249, 115, 22, 0.2)', padding: '1px 3px', borderRadius: '3px' }}>
                    LOT 2
                  </span>
                </td>
                <td style={{ color: '#fb923c', fontSize: '11px', fontWeight: 700 }}>
                  LOT 2 SUBTOTAL ({lot2Items.length} Moulds)
                </td>
                <td style={{ textAlign: 'center', color: '#fdba74', fontFamily: "'JetBrains Mono', monospace", fontSize: '11px' }}>
                  <AnimatedCounter value={lot2Qty} />
                </td>
                <td style={{ textAlign: 'center', color: '#a1a1aa' }}>-</td>
                <td style={{ textAlign: 'center', fontWeight: 800, fontSize: '12px', color: '#fdba74', fontFamily: "'JetBrains Mono', monospace" }}>
                  <AnimatedCounter value={lot2Total} prefix="₹ " formatIndian={true} />
                </td>
              </tr>
            </>
          )}

          {/* Grand Total Row */}
          <tr style={hasLots ? { background: 'rgba(16, 185, 129, 0.08)', borderTop: '2px solid rgba(52, 211, 153, 0.4)' } : undefined}>
            <td style={{ textAlign: 'center', color: '#a1a1aa' }}>TOTAL</td>
            <td style={{ color: '#a1a1aa', fontSize: '11px' }}>
              <AnimatedCounter value={items.filter(it => it.mould).length} suffix=" Moulds Active" />
            </td>
            <td 
              style={{ 
                textAlign: 'center', 
                color: isQtyMismatch ? '#ef4444' : '#ffffff', 
                fontFamily: "'JetBrains Mono', monospace",
                fontWeight: isQtyMismatch ? 800 : 'normal'
              }}
            >
              <Tooltip 
                title={
                  isQtyMismatch 
                    ? `⚠️ Qty Mismatch: Summary Qty (${totalQty}) ≠ Product Total (${expectedTotalQty})` 
                    : `Total Qty: ${totalQty}`
                } 
                placement="top" 
                color="#0f172a"
              >
                <span style={{ display: 'inline-block' }}>
                  <AnimatedCounter 
                    value={totalQty} 
                    style={{ 
                      color: isQtyMismatch ? '#ef4444' : '#ffffff',
                      fontWeight: isQtyMismatch ? 800 : undefined
                    }} 
                  />
                </span>
              </Tooltip>
            </td>
            <td style={{ textAlign: 'center', color: '#a1a1aa' }}>-</td>
            <td style={{ textAlign: 'center', fontWeight: 800, fontSize: '14px', color: '#34c759', fontFamily: "'JetBrains Mono', monospace" }}>
              <AnimatedCounter
                value={grandTotal}
                prefix="₹ "
                formatIndian={true}
                style={{ color: '#34c759', fontSize: '14px', fontWeight: 800 }}
              />
            </td>
          </tr>
        </tfoot>
        </table>
      </div>
    
      {/* Row Right-Click Context Menu */}
      <RowContextMenu
        contextMenu={contextMenu}
        onClose={() => setContextMenu(prev => ({ ...prev, isOpen: false }))}
        onInsertAbove={(idx) => {
          onInsertRow(idx);
          onToast(`Inserted row above #${idx + 1}`, 'info');
        }}
        onInsertBelow={(idx) => {
          onInsertRow(idx);
          onToast(`Inserted row below #${idx}`, 'info');
        }}
        onDeleteRow={(idx) => {
          onDeleteRows([idx]);
          onToast(`Deleted row #${idx + 1}`, 'warning');
        }}
        onClearRow={(idx) => {
          onClearCells([
            { rowIndex: idx, colIndex: 0 },
            { rowIndex: idx, colIndex: 1 },
            { rowIndex: idx, colIndex: 2 },
            { rowIndex: idx, colIndex: 3 }
          ]);
          onToast(`Cleared row #${idx + 1}`, 'info');
        }}
      />

      {/* ─── Rate Warning Popup (Triggered on Enter when rate is too low or too high) ─── */}
      {rateWarning && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.78)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            zIndex: 99999999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            animation: 'fadeIn 0.15s ease'
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              handleCloseRateWarning(false);
            }
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '430px',
              background: 'linear-gradient(155deg, rgba(28, 36, 52, 0.94) 0%, rgba(12, 16, 26, 0.97) 100%)',
              backdropFilter: 'blur(34px) saturate(200%)',
              WebkitBackdropFilter: 'blur(34px) saturate(200%)',
              border: `1.5px solid ${rateWarning.validation.isTooLow ? 'rgba(245, 158, 11, 0.6)' : 'rgba(239, 68, 68, 0.6)'}`,
              borderRadius: '22px',
              padding: '22px 24px',
              boxShadow: `0 30px 75px -15px ${rateWarning.validation.isTooLow ? 'rgba(245, 158, 11, 0.28)' : 'rgba(239, 68, 68, 0.28)'}, inset 0 1px 0 rgba(255, 255, 255, 0.18)`,
              color: '#f8fafc',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
              fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif'
            }}
          >
            {/* Icon + Title */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '12px',
                  background: rateWarning.validation.isTooLow ? 'rgba(245, 158, 11, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                  border: `1px solid ${rateWarning.validation.isTooLow ? 'rgba(245, 158, 11, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '22px'
                }}
              >
                {rateWarning.validation.isTooLow ? '⚠️' : '🚨'}
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: rateWarning.validation.isTooLow ? '#fbbf24' : '#f87171' }}>
                  {rateWarning.validation.isTooLow ? 'Rate Bahut Kam Hai!' : 'Rate Bahut Zyada Hai!'}
                </h3>
                <p style={{ margin: '2px 0 0 0', fontSize: '11px', color: 'rgba(226, 232, 240, 0.65)' }}>
                  {rateWarning.validation.isTooLow ? 'Entered rate is below minimum permitted rate' : 'Entered rate exceeds maximum permitted rate'}
                </p>
              </div>
            </div>

            {/* Info Card */}
            <div
              style={{
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                borderRadius: '14px',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255, 255, 255, 0.1)', paddingBottom: '6px' }}>
                <span style={{ fontSize: '12px', color: 'rgba(226, 232, 240, 0.68)' }}>Mould Name</span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: '#7dd3fc' }}>{rateWarning.item.mould || '—'}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '12px', color: 'rgba(226, 232, 240, 0.68)' }}>Lagaya Gaya Rate</span>
                <span style={{ fontSize: '16px', fontWeight: 800, color: rateWarning.validation.isTooLow ? '#fbbf24' : '#f87171' }}>
                  ₹{rateWarning.evaluatedPrice}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '4px', borderTop: '1px dashed rgba(255, 255, 255, 0.12)' }}>
                <span style={{ fontSize: '11px', color: '#71717a' }}>Permitted Range</span>
                <span style={{ fontSize: '12px', fontWeight: 600, color: '#e4e4e7' }}>
                  Min: <span style={{ color: '#34d399' }}>₹{rateWarning.validation.minRate || '0'}</span>
                  {'  •  '}
                  Max: <span style={{ color: '#f59e0b' }}>₹{rateWarning.validation.maxRate || '—'}</span>
                </span>
              </div>
            </div>

            <p style={{ margin: 0, fontSize: '12px', color: '#d4d4d8', lineHeight: 1.4 }}>
              {rateWarning.validation.isTooLow
                ? `Aapne ₹${rateWarning.evaluatedPrice} rate lagaya hai, jabki iska minimum rate ₹${rateWarning.validation.minRate} set hai.`
                : `Aapne ₹${rateWarning.evaluatedPrice} rate lagaya hai, jabki iska maximum rate ₹${rateWarning.validation.maxRate} set hai.`}
            </p>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => handleCloseRateWarning(false)}
                style={{
                  flex: 1,
                  height: '36px',
                  borderRadius: '8px',
                  background: 'linear-gradient(135deg, #38bdf8 0%, #0284c7 100%)',
                  border: 'none',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '12px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  boxShadow: '0 2px 10px rgba(56, 189, 248, 0.3)'
                }}
                autoFocus
              >
                <span>✏️ Rate Change Karein (Enter / Esc)</span>
              </button>
              <button
                type="button"
                onClick={() => handleCloseRateWarning(true)}
                style={{
                  height: '36px',
                  padding: '0 14px',
                  borderRadius: '8px',
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#a1a1aa',
                  fontWeight: 600,
                  fontSize: '11px',
                  cursor: 'pointer'
                }}
              >
                <span>Keep ₹{rateWarning.evaluatedPrice}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};


export default RightGrid;
