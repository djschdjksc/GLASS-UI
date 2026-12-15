import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { 
  CornerDownRight, 
  ArrowDown, 
  ArrowLeft, 
  ArrowUp, 
  X, 
  Check, 
  SlidersHorizontal, 
  Type, 
  Maximize2,
  RotateCcw,
  Keyboard
} from 'lucide-react';
import type { EnterDirection } from '../types';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  enterDirection: EnterDirection;
  onSetEnterDirection: (dir: EnterDirection) => void;
  rowHeight: number;
  onSetRowHeight: (h: number) => void;
  tableFontSize: number;
  onSetTableFontSize: (size: number) => void;
  onToast: (msg: string, type?: 'success' | 'info' | 'warning') => void;
  align?: 'left' | 'right';
  triggerRef?: React.RefObject<HTMLElement | null>;
}

export const TableSettingsDropdown: React.FC<Props> = ({
  isOpen,
  onClose,
  enterDirection,
  onSetEnterDirection,
  rowHeight,
  onSetRowHeight,
  tableFontSize,
  onSetTableFontSize,
  onToast,
  align = 'left',
  triggerRef
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [coords, setCoords] = useState<{ top: number; left?: number; right?: number }>({ top: 0 });

  // Compute fixed positioning relative to viewport
  useEffect(() => {
    if (!isOpen) return;
    const triggerEl = triggerRef?.current || anchorRef.current?.parentElement;
    if (triggerEl) {
      const rect = triggerEl.getBoundingClientRect();
      const popoverWidth = 310;
      let left: number | undefined;
      let right: number | undefined;

      if (align === 'right') {
        const calculatedRight = Math.max(8, window.innerWidth - rect.right);
        if (calculatedRight + popoverWidth > window.innerWidth) {
          left = 8;
        } else {
          right = calculatedRight;
        }
      } else {
        const calculatedLeft = rect.left;
        if (calculatedLeft + popoverWidth > window.innerWidth) {
          left = Math.max(8, window.innerWidth - popoverWidth - 8);
        } else {
          left = Math.max(8, calculatedLeft);
        }
      }

      setCoords({
        top: rect.bottom + 6,
        left,
        right
      });
    }
  }, [isOpen, align, triggerRef]);

  // Close when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const triggerEl = triggerRef?.current || anchorRef.current?.parentElement;
      if (triggerEl && triggerEl.contains(e.target as Node)) {
        return;
      }
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isOpen, onClose, triggerRef]);

  // Close on Escape key (Shadcn pattern)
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

  const ROW_HEIGHT_PRESETS = [
    { label: 'Compact', value: 24 },
    { label: 'Normal', value: 28 },
    { label: 'Comfort', value: 34 },
    { label: 'Large', value: 42 }
  ];

  const FONT_SIZE_PRESETS = [
    { label: 'Small', value: 11 },
    { label: 'Medium', value: 12 },
    { label: 'Large', value: 14 },
    { label: 'Extra', value: 16 }
  ];

  const DIRECTIONS: { key: EnterDirection; label: string; icon: React.ReactNode; hint: string }[] = [
    { key: 'right', label: 'Right', icon: <CornerDownRight size={13} />, hint: '➔ Next Col' },
    { key: 'down', label: 'Down', icon: <ArrowDown size={13} />, hint: '🠗 Next Row' },
    { key: 'left', label: 'Left', icon: <ArrowLeft size={13} />, hint: '🠔 Prev Col' },
    { key: 'up', label: 'Up', icon: <ArrowUp size={13} />, hint: '🠕 Prev Row' },
  ];

  const popoverContent = isOpen ? (
    <div
      ref={panelRef}
      style={{
        position: 'fixed',
        top: `${coords.top}px`,
        ...(coords.left !== undefined ? { left: `${coords.left}px` } : {}),
        ...(coords.right !== undefined ? { right: `${coords.right}px` } : {}),
        width: '306px',
        background: 'linear-gradient(155deg, rgba(28, 38, 56, 0.90) 0%, rgba(13, 18, 30, 0.94) 100%)',
        backdropFilter: 'blur(34px) saturate(200%) brightness(1.06)',
        WebkitBackdropFilter: 'blur(34px) saturate(200%) brightness(1.06)',
        border: '1px solid rgba(255, 255, 255, 0.22)',
        borderRadius: '18px',
        padding: '16px',
        boxShadow: '0 24px 60px rgba(0, 0, 0, 0.68), inset 0 1.5px 1px rgba(255, 255, 255, 0.35)',
        zIndex: 99999999,
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        color: '#f8fafc',
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, "Inter", sans-serif',
        animation: 'appleGlassPop 0.18s cubic-bezier(0.16, 1, 0.3, 1) forwards'
      }}
    >
      <style>{`
        @keyframes appleGlassPop {
          from { opacity: 0; transform: scale(0.96) translateY(-6px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
        .apple-glass-slider {
          -webkit-appearance: none;
          appearance: none;
          width: 100%;
          height: 5px;
          background: rgba(255, 255, 255, 0.14);
          border-radius: 9999px;
          outline: none;
          transition: background 0.15s;
        }
        .apple-glass-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #ffffff;
          cursor: pointer;
          border: 2px solid rgba(56, 189, 248, 0.85);
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45), 0 0 0 2px rgba(56, 189, 248, 0.2);
          transition: transform 0.12s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .apple-glass-slider::-webkit-slider-thumb:hover {
          transform: scale(1.15);
        }
      `}</style>

      {/* Header (macOS Tahoe Liquid Glass Header) */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '12px', borderBottom: '1px solid rgba(255, 255, 255, 0.1)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '30px',
            height: '30px',
            borderRadius: '10px',
            background: 'rgba(56, 189, 248, 0.16)',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.2)'
          }}>
            <SlidersHorizontal size={14} color="#7dd3fc" />
          </div>
          <div>
            <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#ffffff', letterSpacing: '-0.01em' }}>
              Table Settings
            </div>
            <div style={{ fontSize: '10.5px', color: 'rgba(226, 232, 240, 0.65)', marginTop: '1px' }}>
              Grid navigation &amp; display size
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          style={{
            background: 'rgba(255, 255, 255, 0.08)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            color: 'rgba(226, 232, 240, 0.78)',
            cursor: 'pointer',
            width: '26px',
            height: '26px',
            borderRadius: '999px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'all 0.15s ease'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = '#ffffff';
            e.currentTarget.style.background = 'rgba(255, 255, 255, 0.18)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'rgba(226, 232, 240, 0.78)';
            e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)';
          }}
        >
          <X size={13} />
        </button>
      </div>

      {/* 1. ENTER JUMP DIRECTION */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <label style={{ fontSize: '11.5px', fontWeight: 600, color: 'rgba(226, 232, 240, 0.85)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Keyboard size={12} color="#7dd3fc" />
            <span>Enter Jump Direction</span>
          </label>
          <span style={{ 
            fontSize: '10px', 
            fontWeight: 700, 
            padding: '2px 8px', 
            borderRadius: '999px', 
            background: 'rgba(56, 189, 248, 0.16)', 
            border: '1px solid rgba(56, 189, 248, 0.35)',
            color: '#7dd3fc',
            textTransform: 'uppercase',
            letterSpacing: '0.04em'
          }}>
            {enterDirection}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px' }}>
          {DIRECTIONS.map((dir) => {
            const isActive = enterDirection === dir.key;
            return (
              <button
                key={dir.key}
                type="button"
                onClick={() => {
                  onSetEnterDirection(dir.key);
                  onToast(`Enter Direction: ${dir.label.toUpperCase()}`, 'info');
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: '10px',
                  fontSize: '11.5px',
                  fontWeight: isActive ? 600 : 500,
                  cursor: 'pointer',
                  transition: 'all 0.15s cubic-bezier(0.16, 1, 0.3, 1)',
                  background: isActive ? 'rgba(56, 189, 248, 0.22)' : 'rgba(255, 255, 255, 0.05)',
                  color: isActive ? '#ffffff' : 'rgba(226, 232, 240, 0.78)',
                  border: isActive ? '1px solid rgba(56, 189, 248, 0.55)' : '1px solid rgba(255, 255, 255, 0.1)',
                  boxShadow: isActive ? 'inset 0 1px 0 rgba(255, 255, 255, 0.25)' : 'none',
                }}
                onMouseEnter={(e) => {
                  if (!isActive) {
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.22)';
                    e.currentTarget.style.color = '#ffffff';
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isActive) {
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                    e.currentTarget.style.color = 'rgba(226, 232, 240, 0.78)';
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
                  }
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ color: isActive ? '#7dd3fc' : 'rgba(226, 232, 240, 0.6)' }}>{dir.icon}</span>
                  <span>{dir.label}</span>
                </div>
                {isActive && <Check size={12} strokeWidth={2.8} color="#7dd3fc" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. ROW HEIGHT */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '12px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <label style={{ fontSize: '11.5px', fontWeight: 600, color: 'rgba(226, 232, 240, 0.85)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Maximize2 size={12} color="#7dd3fc" />
            <span>Row Height</span>
          </label>
          <span style={{ 
            fontSize: '11px', 
            fontWeight: 700, 
            padding: '2px 8px', 
            borderRadius: '999px', 
            background: 'rgba(255, 255, 255, 0.08)', 
            border: '1px solid rgba(255, 255, 255, 0.14)',
            color: '#ffffff',
            fontFamily: "'JetBrains Mono', monospace"
          }}>
            {rowHeight}px
          </span>
        </div>

        <input
          type="range"
          min="22"
          max="50"
          step="2"
          value={rowHeight}
          onChange={(e) => onSetRowHeight(Number(e.target.value))}
          className="apple-glass-slider"
        />

        {/* Preset Pills */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '5px', marginTop: '2px' }}>
          {ROW_HEIGHT_PRESETS.map((p) => {
            const isSelected = rowHeight === p.value;
            return (
              <button
                key={p.value}
                type="button"
                onClick={() => {
                  onSetRowHeight(p.value);
                  onToast(`Row Height: ${p.value}px`, 'info');
                }}
                style={{
                  padding: '5px 2px',
                  borderRadius: '8px',
                  border: isSelected ? '1px solid rgba(56, 189, 248, 0.55)' : '1px solid rgba(255, 255, 255, 0.1)',
                  background: isSelected ? 'rgba(56, 189, 248, 0.22)' : 'rgba(255, 255, 255, 0.05)',
                  color: isSelected ? '#ffffff' : 'rgba(226, 232, 240, 0.72)',
                  fontSize: '10.5px',
                  fontWeight: isSelected ? 700 : 500,
                  cursor: 'pointer',
                  textAlign: 'center',
                  transition: 'all 0.15s ease'
                }}
                onMouseEnter={(e) => {
                  if (!isSelected) {
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.22)';
                    e.currentTarget.style.color = '#ffffff';
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isSelected) {
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                    e.currentTarget.style.color = 'rgba(226, 232, 240, 0.72)';
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
                  }
                }}
              >
                {p.value}px
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. FONT SIZE */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '12px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <label style={{ fontSize: '11.5px', fontWeight: 600, color: 'rgba(226, 232, 240, 0.85)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Type size={12} color="#7dd3fc" />
            <span>Table Text Size</span>
          </label>
          <span style={{ 
            fontSize: '11px', 
            fontWeight: 700, 
            padding: '2px 8px', 
            borderRadius: '999px', 
            background: 'rgba(255, 255, 255, 0.08)', 
            border: '1px solid rgba(255, 255, 255, 0.14)',
            color: '#ffffff',
            fontFamily: "'JetBrains Mono', monospace"
          }}>
            {tableFontSize}px
          </span>
        </div>

        <input
          type="range"
          min="10"
          max="18"
          step="1"
          value={tableFontSize}
          onChange={(e) => onSetTableFontSize(Number(e.target.value))}
          className="apple-glass-slider"
        />

        {/* Preset Pills */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '5px', marginTop: '2px' }}>
          {FONT_SIZE_PRESETS.map((p) => {
            const isSelected = tableFontSize === p.value;
            return (
              <button
                key={p.value}
                type="button"
                onClick={() => {
                  onSetTableFontSize(p.value);
                  onToast(`Text Size: ${p.value}px`, 'info');
                }}
                style={{
                  padding: '5px 2px',
                  borderRadius: '8px',
                  border: isSelected ? '1px solid rgba(56, 189, 248, 0.55)' : '1px solid rgba(255, 255, 255, 0.1)',
                  background: isSelected ? 'rgba(56, 189, 248, 0.22)' : 'rgba(255, 255, 255, 0.05)',
                  color: isSelected ? '#ffffff' : 'rgba(226, 232, 240, 0.72)',
                  fontSize: '10.5px',
                  fontWeight: isSelected ? 700 : 500,
                  cursor: 'pointer',
                  textAlign: 'center',
                  transition: 'all 0.15s ease'
                }}
                onMouseEnter={(e) => {
                  if (!isSelected) {
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.22)';
                    e.currentTarget.style.color = '#ffffff';
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isSelected) {
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
                    e.currentTarget.style.color = 'rgba(226, 232, 240, 0.72)';
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
                  }
                }}
              >
                {p.value}px
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. RESET BUTTON */}
      <div style={{ paddingTop: '10px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <button
          type="button"
          onClick={() => {
            onSetEnterDirection('right');
            onSetRowHeight(28);
            onSetTableFontSize(12);
            localStorage.removeItem('modern_app_enter_dir');
            localStorage.removeItem('modern_app_row_height');
            localStorage.removeItem('modern_app_table_font_size');
            onToast('Settings reset to defaults', 'info');
            onClose();
          }}
          style={{
            width: '100%',
            padding: '8px 12px',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            background: 'rgba(255, 255, 255, 0.05)',
            color: 'rgba(226, 232, 240, 0.85)',
            fontSize: '11.5px',
            fontWeight: 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            transition: 'all 0.15s ease'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = '#fca5a5';
            e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.4)';
            e.currentTarget.style.background = 'rgba(239, 68, 68, 0.14)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'rgba(226, 232, 240, 0.85)';
            e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.12)';
            e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
          }}
        >
          <RotateCcw size={12} />
          <span>Reset to Defaults</span>
        </button>
      </div>

      {/* Footer Info */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '2px', fontSize: '10px', color: 'rgba(226, 232, 240, 0.45)' }}>
        <span>Auto-saved to preferences</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <kbd style={{ 
            padding: '1px 5px', 
            borderRadius: '5px', 
            background: 'rgba(255, 255, 255, 0.08)', 
            border: '1px solid rgba(255, 255, 255, 0.16)', 
            color: 'rgba(226, 232, 240, 0.8)',
            fontSize: '9px',
            fontFamily: 'monospace'
          }}>ESC</kbd>
          <span>to close</span>
        </span>
      </div>
    </div>
  ) : null;

  return (
    <>
      <span ref={anchorRef} style={{ display: 'none' }} />
      {isOpen && popoverContent && createPortal(popoverContent, document.body)}
    </>
  );
};
