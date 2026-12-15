import React, { useState, useEffect, useRef, useMemo, useId } from 'react';
import { createPortal } from 'react-dom';
import { Building, Check, ChevronDown, X } from 'lucide-react';
import { Tooltip } from '../ui/shadcn';

export interface PartySearchOption {
  name: string;
  subtitle?: string;
}

export interface PartySearchInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onSelect: (partyName: string) => void;
  parties: PartySearchOption[];
  selectedParty?: string;
  placeholder?: string;
  autoFocus?: boolean;
  height?: string;
  width?: string;
  maxResults?: number;
  emptyMessage?: (query: string) => string;
  renderCreateOption?: (query: string, closeDropdown: () => void) => React.ReactNode;
  onEnterUnmatched?: (query: string, closeDropdown: () => void) => void;
  onAfterSelect?: () => void;
  dataNpTarget?: string;
  dataPartyInput?: string;
  capitalizeInput?: boolean;
  style?: React.CSSProperties;
  inputStyle?: React.CSSProperties;
  dropdownMinWidth?: number;
}

export const PartySearchInput: React.FC<PartySearchInputProps> = ({
  id,
  value,
  onChange,
  onSelect,
  parties,
  selectedParty,
  placeholder = 'Search party name...',
  autoFocus = false,
  height = '34px',
  width = '100%',
  maxResults = 50,
  emptyMessage,
  renderCreateOption,
  onEnterUnmatched,
  onAfterSelect,
  dataNpTarget,
  dataPartyInput,
  capitalizeInput = false,
  style,
  inputStyle,
  dropdownMinWidth = 0,
}) => {
  const reactId = useId();
  const inputId = id || `party-search-${reactId}`;
  const optPrefix = `party-opt-${reactId}`;

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 280,
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const filteredParties = useMemo(() => {
    const q = (value || '').trim().toLowerCase();
    if (!q) return parties.slice(0, maxResults);
    return parties
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.subtitle && p.subtitle.toLowerCase().includes(q))
      )
      .slice(0, maxResults);
  }, [parties, value, maxResults]);

  const updatePosition = () => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    setMenuPos({
      top: rect.bottom + 6,
      left: rect.left,
      width: Math.max(rect.width, dropdownMinWidth),
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!dropdownRef.current || !dropdownRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };

    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, dropdownMinWidth]);

  const handleChoose = (partyName: string) => {
    onSelect(partyName);
    setIsOpen(false);
    setHighlightedIndex(-1);
    onAfterSelect?.();
  };

  const activeSelected = (selectedParty !== undefined ? selectedParty : value || '').trim().toLowerCase();
  const trimmedQuery = (value || '').trim();
  const hasExactMatch = parties.some((p) => p.name.trim().toLowerCase() === trimmedQuery.toLowerCase());

  return (
    <div ref={containerRef} style={{ position: 'relative', width, ...style }}>
      <div style={{ display: 'flex', alignItems: 'center', position: 'relative' }}>
        <Building
          size={14}
          style={{
            position: 'absolute',
            left: '10px',
            color: '#71717a',
            pointerEvents: 'none',
            zIndex: 1,
          }}
        />
        <input
          ref={inputRef}
          id={inputId}
          data-search-box="true"
          data-np-target={dataNpTarget}
          data-party-input={dataPartyInput}
          data-lpignore="true"
          data-form-type="other"
          type="text"
          autoFocus={autoFocus}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={placeholder}
          value={value}
          onFocus={() => {
            setIsOpen(true);
            setHighlightedIndex(-1);
          }}
          onChange={(e) => {
            const raw = e.target.value;
            const nextVal =
              capitalizeInput && raw
                ? raw.replace(/(^|[\s\-_/(\[])([a-z])/g, (_, boundary, char) => boundary + char.toUpperCase())
                : raw;
            onChange(nextVal);
            setIsOpen(true);
            setHighlightedIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!isOpen) {
                setIsOpen(true);
                setHighlightedIndex(0);
              } else {
                setHighlightedIndex((prev) => {
                  const next = Math.min(prev + 1, filteredParties.length - 1);
                  const el = document.getElementById(`${optPrefix}-${next}`);
                  if (el) el.scrollIntoView({ block: 'nearest' });
                  return next;
                });
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHighlightedIndex((prev) => {
                const next = Math.max(prev - 1, 0);
                const el = document.getElementById(`${optPrefix}-${next}`);
                if (el) el.scrollIntoView({ block: 'nearest' });
                return next;
              });
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (isOpen && filteredParties.length > 0 && highlightedIndex >= 0 && highlightedIndex < filteredParties.length) {
                handleChoose(filteredParties[highlightedIndex].name);
                return;
              }
              if (trimmedQuery) {
                const exact = parties.find((p) => p.name.trim().toLowerCase() === trimmedQuery.toLowerCase());
                if (exact) {
                  handleChoose(exact.name);
                  return;
                }
              }
              if (onEnterUnmatched) {
                onEnterUnmatched(trimmedQuery, () => setIsOpen(false));
                return;
              }
              if (filteredParties.length > 0) {
                handleChoose(filteredParties[0].name);
              } else if (trimmedQuery) {
                handleChoose(trimmedQuery);
              }
            } else if (e.key === 'Escape' && isOpen) {
              e.preventDefault();
              e.stopPropagation();
              setIsOpen(false);
            }
          }}
          style={{
            width: '100%',
            height,
            background: 'rgba(255, 255, 255, 0.06)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
            border: isOpen ? '1px solid rgba(56, 189, 248, 0.55)' : '1px solid rgba(255, 255, 255, 0.14)',
            borderRadius: '10px',
            paddingLeft: '32px',
            paddingRight: '54px',
            color: '#f8fafc',
            fontSize: '13px',
            fontWeight: 500,
            outline: 'none',
            boxShadow: isOpen
              ? '0 0 0 3px rgba(56, 189, 248, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.18)'
              : 'inset 0 1px 0 rgba(255, 255, 255, 0.12)',
            boxSizing: 'border-box',
            textTransform: capitalizeInput ? 'capitalize' : undefined,
            transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
            ...inputStyle,
          }}
        />

        {/* Action Icons: Clear & Dropdown Toggle */}
        <div style={{ position: 'absolute', right: '6px', display: 'flex', alignItems: 'center', gap: '2px' }}>
          {value && (
            <Tooltip title="Clear search" side="bottom">
              <button
                type="button"
                tabIndex={-1}
                onClick={() => {
                  onChange('');
                  setIsOpen(true);
                  setHighlightedIndex(-1);
                  inputRef.current?.focus();
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#71717a',
                  cursor: 'pointer',
                  padding: '3px',
                  display: 'flex',
                  alignItems: 'center',
                  borderRadius: '4px',
                }}
              >
                <X size={12} />
              </button>
            </Tooltip>
          )}
          <Tooltip title="Toggle party list" side="bottom">
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                const nextOpen = !isOpen;
                setIsOpen(nextOpen);
                if (nextOpen) {
                  inputRef.current?.focus();
                }
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#71717a',
                cursor: 'pointer',
                padding: '3px',
                display: 'flex',
                alignItems: 'center',
                borderRadius: '4px',
              }}
            >
              <ChevronDown
                size={13}
                style={{
                  transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 0.15s ease',
                }}
              />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Dropdown List — Portaled to document.body (Ledger Apple Liquid Glass Style) */}
      {isOpen &&
        createPortal(
          <div
            ref={dropdownRef}
            onMouseDown={(e) => {
              e.preventDefault();
            }}
            style={{
              position: 'fixed',
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
              maxHeight: '280px',
              overflowY: 'auto',
              background: 'linear-gradient(155deg, rgba(28, 38, 56, 0.86) 0%, rgba(15, 23, 42, 0.82) 100%)',
              backdropFilter: 'blur(32px) saturate(200%) brightness(1.08)',
              WebkitBackdropFilter: 'blur(32px) saturate(200%) brightness(1.08)',
              border: '1px solid rgba(255, 255, 255, 0.26)',
              borderRadius: '16px',
              padding: '5px',
              boxShadow: '0 24px 56px rgba(0, 0, 0, 0.62), inset 0 1.5px 1px rgba(255, 255, 255, 0.45)',
              zIndex: 99999999,
              fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, "Inter", sans-serif',
            }}
          >
            {filteredParties.length === 0 ? (
              <div
                style={{
                  padding: '12px',
                  fontSize: '12px',
                  color: '#ffffff',
                  textAlign: 'center',
                }}
              >
                {emptyMessage
                  ? emptyMessage(value)
                  : trimmedQuery
                  ? `No parties match "${value}". Press Enter to search.`
                  : 'No parties available in database.'}
              </div>
            ) : (
              filteredParties.map((party, idx) => {
                const isSelected = activeSelected !== '' && activeSelected === party.name.trim().toLowerCase();
                const isHighlighted = idx === highlightedIndex;
                return (
                  <div
                    id={`${optPrefix}-${idx}`}
                    key={`${party.name}-${idx}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleChoose(party.name);
                    }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleChoose(party.name);
                    }}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    style={{
                      padding: '8px 11px',
                      fontSize: '12.5px',
                      borderRadius: '10px',
                      color: isSelected ? '#7dd3fc' : '#ffffff',
                      background: isHighlighted
                        ? 'rgba(255, 255, 255, 0.16)'
                        : isSelected
                        ? 'rgba(56, 189, 248, 0.2)'
                        : 'transparent',
                      boxShadow: isHighlighted ? 'inset 0 1px 0 rgba(255, 255, 255, 0.28)' : 'none',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      userSelect: 'none',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                      <span
                        style={{
                          fontWeight: isSelected || isHighlighted ? 600 : 500,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {party.name}
                      </span>
                      {party.subtitle && (
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 500,
                            color: '#cbd5e1',
                            background: 'rgba(255, 255, 255, 0.08)',
                            border: '1px solid rgba(255, 255, 255, 0.14)',
                            padding: '1px 6px',
                            borderRadius: '6px',
                            flexShrink: 0,
                          }}
                        >
                          {party.subtitle}
                        </span>
                      )}
                    </div>
                    {isSelected && <Check size={14} style={{ color: '#7dd3fc', flexShrink: 0 }} />}
                  </div>
                );
              })
            )}

            {trimmedQuery && !hasExactMatch && renderCreateOption && (
              <div style={{ marginTop: filteredParties.length > 0 ? '4px' : '0' }}>
                {renderCreateOption(trimmedQuery, () => setIsOpen(false))}
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
