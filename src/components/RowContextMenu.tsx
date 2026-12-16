import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowDown, Trash2, Eraser, Scissors, Boxes } from 'lucide-react';
import { macAudio } from '../utils/macAudio';

export interface RowContextMenuState {
  isOpen: boolean;
  x: number;
  y: number;
  rowIndex: number;
}

interface Props {
  contextMenu: RowContextMenuState;
  onClose: () => void;
  onInsertAbove: (index: number) => void;
  onInsertBelow: (index: number) => void;
  onDeleteRow: (index: number) => void;
  onClearRow: (index: number) => void;
  splitRowIndex?: number | null;
  onToggleTableSplit?: (index: number) => void;
  onMakeItemGroup?: (index: number) => void;
}

interface MenuItemProps {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  tone?: 'default' | 'warning' | 'danger' | 'accent';
  active?: boolean;
}

const ContextMenuItem: React.FC<MenuItemProps> = ({
  icon,
  label,
  onClick,
  tone = 'default',
  active = false
}) => {
  const [hovered, setHovered] = useState(false);

  const colorMap: Record<string, string> = {
    default: '#f1f5f9',
    warning: '#fbbf24',
    danger: '#f87171',
    accent: '#38bdf8'
  };

  const hoverBgMap: Record<string, string> = {
    default: 'rgba(255, 255, 255, 0.12)',
    warning: 'rgba(251, 191, 36, 0.16)',
    danger: 'rgba(239, 68, 68, 0.18)',
    accent: 'rgba(56, 189, 248, 0.18)'
  };

  return (
    <button
      type="button"
      onClick={() => {
        macAudio.playClick();
        onClick();
      }}
      onMouseEnter={() => {
        setHovered(true);
        macAudio.playHover();
      }}
      onMouseLeave={() => setHovered(false)}
      style={{
        width: '100%',
        padding: '7px 10px',
        borderRadius: '8px',
        border: 'none',
        background: hovered
          ? hoverBgMap[tone]
          : active
            ? 'rgba(249, 115, 22, 0.16)'
            : 'transparent',
        color: active ? '#fb923c' : colorMap[tone],
        fontSize: '12.5px',
        fontWeight: active ? 600 : 500,
        letterSpacing: '-0.1px',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        gap: '9px',
        textAlign: 'left',
        transition: 'background 0.12s ease, transform 0.1s ease',
        whiteSpace: 'nowrap'
      }}
    >
      <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '16px', flexShrink: 0 }}>
        {icon}
      </span>
      <span style={{ flex: 1 }}>{label}</span>
    </button>
  );
};

export const RowContextMenu: React.FC<Props> = ({
  contextMenu,
  onClose,
  onInsertAbove,
  onInsertBelow,
  onDeleteRow,
  onClearRow,
  splitRowIndex,
  onToggleTableSplit,
  onMakeItemGroup
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!contextMenu.isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [contextMenu.isOpen, onClose]);

  if (!contextMenu.isOpen) return null;

  const menuWidth = 232;
  const estimatedHeight =
    180 + (onToggleTableSplit ? 42 : 0) + (onMakeItemGroup ? 42 : 0);
  const safeX = Math.max(8, Math.min(contextMenu.x, window.innerWidth - menuWidth - 10));
  const safeY = Math.max(8, Math.min(contextMenu.y, window.innerHeight - estimatedHeight - 10));
  const isSplitHere = splitRowIndex === contextMenu.rowIndex + 1;

  return (
    <div
      ref={menuRef}
      style={{
        position: 'fixed',
        animation: 'antSlideDown 0.16s cubic-bezier(0.23, 1, 0.32, 1) forwards',
        transformOrigin: 'top left',
        left: `${safeX}px`,
        top: `${safeY}px`,
        width: `${menuWidth}px`,
        background: 'linear-gradient(160deg, rgba(30, 38, 54, 0.84) 0%, rgba(13, 18, 28, 0.92) 100%)',
        backdropFilter: 'blur(36px) saturate(210%)',
        WebkitBackdropFilter: 'blur(36px) saturate(210%)',
        border: '1px solid rgba(255, 255, 255, 0.16)',
        borderRadius: '14px',
        boxShadow: '0 20px 48px rgba(0, 0, 0, 0.58), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
        padding: '6px',
        zIndex: 9999999,
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
        fontFamily: "'SF Pro Display', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif"
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Subtle Apple-style Row Header */}
      <div
        style={{
          padding: '4px 10px 5px',
          fontSize: '10.5px',
          fontWeight: 700,
          letterSpacing: '0.4px',
          textTransform: 'uppercase',
          color: 'rgba(148, 163, 184, 0.85)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          marginBottom: '3px'
        }}
      >
        <span>Row Actions</span>
        <span
          style={{
            fontSize: '10px',
            padding: '1px 6px',
            borderRadius: '999px',
            background: 'rgba(56, 189, 248, 0.15)',
            color: '#7dd3fc',
            border: '1px solid rgba(56, 189, 248, 0.28)'
          }}
        >
          #{contextMenu.rowIndex + 1}
        </span>
      </div>

      <ContextMenuItem
        icon={<ArrowUp size={14} color="#38bdf8" />}
        label="Insert Row Above"
        onClick={() => {
          onInsertAbove(contextMenu.rowIndex);
          onClose();
        }}
      />

      <ContextMenuItem
        icon={<ArrowDown size={14} color="#34d399" />}
        label="Insert Row Below"
        onClick={() => {
          onInsertBelow(contextMenu.rowIndex + 1);
          onClose();
        }}
      />

      <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.09)', margin: '3px 6px' }} />

      <ContextMenuItem
        icon={<Eraser size={14} color="#fbbf24" />}
        label="Clear Row"
        tone="warning"
        onClick={() => {
          onClearRow(contextMenu.rowIndex);
          onClose();
        }}
      />

      <ContextMenuItem
        icon={<Trash2 size={14} color="#f87171" />}
        label="Delete Row"
        tone="danger"
        onClick={() => {
          onDeleteRow(contextMenu.rowIndex);
          onClose();
        }}
      />

      {onToggleTableSplit && (
        <>
          <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.09)', margin: '3px 6px' }} />
          <ContextMenuItem
            icon={<Scissors size={14} color={isSplitHere ? '#fb923c' : '#38bdf8'} />}
            label={isSplitHere ? 'Remove Table Divide' : `Divide Below Row #${contextMenu.rowIndex + 1}`}
            tone="accent"
            active={isSplitHere}
            onClick={() => {
              onToggleTableSplit(contextMenu.rowIndex);
              onClose();
            }}
          />
        </>
      )}

      {onMakeItemGroup && (
        <>
          <div style={{ height: '1px', background: 'rgba(255, 255, 255, 0.09)', margin: '3px 6px' }} />
          <ContextMenuItem
            icon={<Boxes size={14} color="#c084fc" />}
            label="Make Item Group"
            onClick={() => {
              onMakeItemGroup(contextMenu.rowIndex);
              onClose();
            }}
          />
        </>
      )}
    </div>
  );
};
