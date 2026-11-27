import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { macAudio } from '../utils/macAudio';

export type ItemEntryMode = 'CONVERSION' | 'AUTO_ITEM' | 'SIMPLE';

interface HudState {
  visible: boolean;
  mode: ItemEntryMode;
  title: string;
  subtitle: string;
}

interface ItemModeContextType {
  mode: ItemEntryMode;
  autoConvert: boolean;
  autoItem: boolean;
  simpleMode: boolean;
  setMode: (mode: ItemEntryMode) => void;
  cycleMode: () => void;
  handleToggle: (key: 'autoConvert' | 'autoItem' | 'simpleMode' | 'rowMode') => void;
}

const ItemModeContext = createContext<ItemModeContextType | null>(null);

const STORAGE_KEY = 'global_item_entry_mode';

export const ItemModeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setModeState] = useState<ItemEntryMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'AUTO_ITEM' || saved === 'SIMPLE' || saved === 'CONVERSION') {
      return saved;
    }
    return 'CONVERSION';
  });

  const [hud, setHud] = useState<HudState>({
    visible: false,
    mode: 'CONVERSION',
    title: '',
    subtitle: ''
  });

  const hudTimerRef = useRef<any>(null);

  const showHud = useCallback((newMode: ItemEntryMode) => {
    if (hudTimerRef.current) clearTimeout(hudTimerRef.current);

    let title = 'CONVERSION MODE';
    let subtitle = 'Shortcuts Auto-Expand to Full Item Names & Caps';

    if (newMode === 'AUTO_ITEM') {
      title = 'AUTO ITEM MODE';
      subtitle = 'Sticky Prefix for Numbers & Quick Suggestions Active';
    } else if (newMode === 'SIMPLE') {
      title = 'SIMPLE MODE';
      subtitle = 'Direct Manual Typing (Auto-Expansions Disabled)';
    }

    setHud({
      visible: true,
      mode: newMode,
      title,
      subtitle
    });

    hudTimerRef.current = setTimeout(() => {
      setHud((prev) => ({ ...prev, visible: false }));
    }, 1400);
  }, []);

  const setMode = useCallback(
    (newMode: ItemEntryMode) => {
      setModeState(newMode);
      localStorage.setItem(STORAGE_KEY, newMode);
      macAudio.playPop();
      showHud(newMode);
    },
    [showHud]
  );

  const cycleMode = useCallback(() => {
    setModeState((prev) => {
      // Toggle exclusively between CONVERSION and AUTO_ITEM (Simple mode remains for manual/paste toggle)
      const next: ItemEntryMode = prev === 'CONVERSION' ? 'AUTO_ITEM' : 'CONVERSION';

      localStorage.setItem(STORAGE_KEY, next);
      macAudio.playPop();
      showHud(next);
      return next;
    });
  }, [showHud]);

  const handleToggle = useCallback(
    (key: 'autoConvert' | 'autoItem' | 'simpleMode' | 'rowMode') => {
      if (key === 'autoConvert') {
        setMode(mode === 'CONVERSION' ? 'SIMPLE' : 'CONVERSION');
      } else if (key === 'autoItem') {
        setMode(mode === 'AUTO_ITEM' ? 'SIMPLE' : 'AUTO_ITEM');
      } else if (key === 'simpleMode') {
        setMode(mode === 'SIMPLE' ? 'CONVERSION' : 'SIMPLE');
      }
    },
    [mode, setMode]
  );

  // Global Right-Hand Numpad Shortcut Listener
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // If Digital Calculator modal is actively open, let its keypad logic handle arithmetic
      const calcEl = document.getElementById('digital-calc-modal');
      if (calcEl && calcEl.offsetParent !== null) {
        return;
      }

      // Check for Alt shortcuts matching Python reference app:
      // Alt+A: Auto Convert
      if (e.altKey && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        e.stopPropagation();
        handleToggle('autoConvert');
        return;
      }
      // Alt+Z: Auto Item
      if (e.altKey && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        e.stopPropagation();
        handleToggle('autoItem');
        return;
      }
      // Alt+X: Simple Mode
      if (e.altKey && (e.key === 'x' || e.key === 'X')) {
        e.preventDefault();
        e.stopPropagation();
        handleToggle('simpleMode');
        return;
      }

      // Check for Numpad Multiply (*) - Right hand natural rest position key
      const isNumpadMultiply = e.code === 'NumpadMultiply' || (e.key === '*' && (e.location === 3 || !e.shiftKey));
      const isF8 = e.key === 'F8';

      if (isNumpadMultiply || isF8) {
        const activeEl = document.activeElement as HTMLElement | null;
        const isInput = Boolean(activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA'));

        if (isInput && isNumpadMultiply) {
          const isItemNameInput = Boolean(
            activeEl?.classList?.contains('item-name-input') ||
            (activeEl?.id && /^left-cell-\d+-0$/.test(activeEl.id)) ||
            activeEl?.getAttribute('data-field') === 'name'
          );

          if (!isItemNameInput) {
            // User is in a numeric/formula cell or another column (Qty, U Cap, L Cap, size cols, price, etc.)
            // Allow typing '*' so auto-solve math expressions like '4*4' can be entered freely!
            return;
          }
        }

        e.preventDefault();
        e.stopPropagation();
        cycleMode();
        return;
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
    };
  }, [cycleMode, setMode, handleToggle]);

  const autoConvert = mode === 'CONVERSION';
  const autoItem = mode === 'AUTO_ITEM';
  const simpleMode = mode === 'SIMPLE';

  return (
    <ItemModeContext.Provider
      value={{
        mode,
        autoConvert,
        autoItem,
        simpleMode,
        setMode,
        cycleMode,
        handleToggle
      }}
    >
      {children}

      {/* Floating Apple Liquid Glass HUD Pill (iOS 26 / macOS Tahoe) */}
      {hud.visible && (
        <div
          style={{
            position: 'fixed',
            top: '28px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 999999,
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '10px 20px',
            background: 'linear-gradient(145deg, rgba(255, 255, 255, 0.18) 0%, rgba(255, 255, 255, 0.06) 55%, rgba(255, 255, 255, 0.12) 100%)',
            backdropFilter: 'blur(34px) saturate(200%) brightness(1.12)',
            WebkitBackdropFilter: 'blur(34px) saturate(200%) brightness(1.12)',
            border: '1px solid rgba(255, 255, 255, 0.32)',
            borderRadius: '9999px',
            boxShadow: '0 20px 48px rgba(0, 0, 0, 0.48), inset 0 1.5px 1px rgba(255, 255, 255, 0.55), inset 0 -1px 1px rgba(255, 255, 255, 0.12)',
            animation: 'fadeInSlideDown 0.2s cubic-bezier(0.22, 1, 0.36, 1)',
            color: '#ffffff'
          }}
        >
          {/* Glossy 3D Indicator orb */}
          <div
            style={{
              width: '11px',
              height: '11px',
              borderRadius: '50%',
              flexShrink: 0,
              background:
                hud.mode === 'CONVERSION'
                  ? 'linear-gradient(135deg, #7dd3fc 0%, #0a84ff 100%)'
                  : hud.mode === 'AUTO_ITEM'
                  ? 'linear-gradient(135deg, #6ee7b7 0%, #10b981 100%)'
                  : 'linear-gradient(135deg, #fcd34d 0%, #f59e0b 100%)',
              border: '1px solid rgba(255, 255, 255, 0.55)',
              boxShadow: `0 0 14px ${
                hud.mode === 'CONVERSION'
                  ? 'rgba(56, 189, 248, 0.75)'
                  : hud.mode === 'AUTO_ITEM'
                  ? 'rgba(52, 211, 153, 0.75)'
                  : 'rgba(245, 158, 11, 0.75)'
              }, inset 0 1px 2px rgba(255, 255, 255, 0.7)`
            }}
          />

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 700,
                letterSpacing: '0.06em',
                color: '#ffffff',
                textShadow: '0 1px 2px rgba(0, 0, 0, 0.45)',
                textTransform: 'uppercase',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <span>{hud.title}</span>
              <span
                style={{
                  fontSize: '10px',
                  padding: '2px 8px',
                  borderRadius: '9999px',
                  background: 'rgba(255, 255, 255, 0.14)',
                  border: '1px solid rgba(255, 255, 255, 0.24)',
                  boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.32)',
                  color: '#ffffff',
                  fontWeight: 600
                }}
              >
                Numpad *
              </span>
            </div>
            <div
              style={{
                fontSize: '11px',
                color: 'rgba(248, 250, 252, 0.88)',
                textShadow: '0 1px 2px rgba(0, 0, 0, 0.4)',
                fontWeight: 500,
                marginTop: '2px'
              }}
            >
              {hud.subtitle}
            </div>
          </div>
        </div>
      )}
    </ItemModeContext.Provider>
  );
};

export const useItemMode = () => {
  const ctx = useContext(ItemModeContext);
  if (!ctx) {
    throw new Error('useItemMode must be used within an ItemModeProvider');
  }
  return ctx;
};
