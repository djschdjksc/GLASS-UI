import React, { useState, useEffect } from 'react';
import { X, FileEdit, Check, Trash2 } from 'lucide-react';
import { macAudio } from '../utils/macAudio';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  note: string;
  onSaveNote: (note: string) => void;
}

const PRESET_TAGS = [
  'PENDING',
  'PARTIAL DISPATCH',
  'BALANCE REMAINING',
  'DRIVER COD',
  'HOLD DELIVERY',
  'URGENT'
];

export const NoteModal: React.FC<Props> = ({ isOpen, onClose, note, onSaveNote }) => {
  const [text, setText] = useState(note || '');

  useEffect(() => {
    setText(note || '');
  }, [note, isOpen]);

  if (!isOpen) return null;

  const handleAddTag = (tagLabel: string) => {
    macAudio.playPop();
    setText(prev => {
      const clean = prev.trim();
      if (!clean) return tagLabel;
      if (clean.toUpperCase().includes(tagLabel)) return clean;
      return `${clean} | ${tagLabel}`;
    });
  };

  const handleClear = () => {
    macAudio.playPop();
    setText('');
  };

  const handleSave = () => {
    macAudio.playSuccess();
    onSaveNote(text.trim());
    onClose();
  };

  const isPending = text.toUpperCase().includes('PENDING');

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
        padding: '20px'
      }}
      onClick={onClose}
    >
      <div 
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '540px',
          maxWidth: '96vw',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '22px',
          border: isPending ? '1px solid rgba(245, 158, 11, 0.45)' : '1px solid rgba(255, 255, 255, 0.16)',
          boxShadow: '0 32px 84px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
          background: 'linear-gradient(155deg, rgba(28, 36, 52, 0.94) 0%, rgba(12, 16, 26, 0.97) 100%)',
          backdropFilter: 'blur(34px) saturate(200%)',
          WebkitBackdropFilter: 'blur(34px) saturate(200%)',
          overflow: 'hidden',
          fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif'
        }}
      >
        {/* Apple Liquid Glass Header */}
        <div style={{
          padding: '16px 22px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          background: 'rgba(255, 255, 255, 0.03)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '11px' }}>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '11px',
              background: isPending ? 'rgba(245, 158, 11, 0.16)' : 'rgba(56, 189, 248, 0.16)',
              border: isPending ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid rgba(56, 189, 248, 0.35)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.2)'
            }}>
              <FileEdit size={17} color={isPending ? '#fbbf24' : '#7dd3fc'} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '15px', fontWeight: 700, color: '#ffffff', letterSpacing: '-0.01em' }}>
                  Bill Notes &amp; Remarks
                </span>
                <span style={{
                  fontSize: '10px',
                  fontWeight: 600,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  color: 'rgba(226, 232, 240, 0.78)'
                }}>
                  Alt+N
                </span>
                {isPending && (
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      padding: '2px 9px',
                      borderRadius: '999px',
                      background: 'rgba(245, 158, 11, 0.2)',
                      color: '#fbbf24',
                      border: '1px solid rgba(245, 158, 11, 0.45)'
                    }}
                  >
                    PENDING
                  </span>
                )}
              </div>
              <div style={{ fontSize: '11.5px', color: 'rgba(226, 232, 240, 0.6)', marginTop: '1px' }}>
                Delivery terms, driver instructions &amp; balance remarks
              </div>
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

        {/* Body */}
        <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Quick Presets */}
          <div>
            <div style={{ fontSize: '10.5px', fontWeight: 600, color: 'rgba(226, 232, 240, 0.6)', marginBottom: '8px', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
              Quick Presets (Click to add)
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {PRESET_TAGS.map(tag => {
                const isTagPending = tag === 'PENDING';
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleAddTag(tag)}
                    style={{
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '4px 11px',
                      borderRadius: '999px',
                      border: isTagPending ? '1px solid rgba(245, 158, 11, 0.45)' : '1px solid rgba(255, 255, 255, 0.14)',
                      color: isTagPending ? '#fbbf24' : '#e2e8f0',
                      background: isTagPending ? 'rgba(245, 158, 11, 0.15)' : 'rgba(255, 255, 255, 0.06)',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease'
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = isTagPending ? 'rgba(245, 158, 11, 0.25)' : 'rgba(56, 189, 248, 0.18)';
                      e.currentTarget.style.borderColor = isTagPending ? 'rgba(245, 158, 11, 0.65)' : 'rgba(56, 189, 248, 0.45)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = isTagPending ? 'rgba(245, 158, 11, 0.15)' : 'rgba(255, 255, 255, 0.06)';
                      e.currentTarget.style.borderColor = isTagPending ? 'rgba(245, 158, 11, 0.45)' : 'rgba(255, 255, 255, 0.14)';
                    }}
                  >
                    + {tag}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Textarea */}
          <div style={{ position: 'relative' }}>
            <textarea
              rows={5}
              placeholder="Delivery terms, driver instructions, pending balance remarks..."
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  handleSave();
                }
              }}
              autoFocus
              style={{
                width: '100%',
                resize: 'vertical',
                fontFamily: 'inherit',
                fontSize: '13px',
                lineHeight: '1.55',
                padding: '12px 14px 26px 14px',
                borderRadius: '14px',
                background: 'rgba(255, 255, 255, 0.06)',
                border: isPending ? '1px solid rgba(245, 158, 11, 0.4)' : '1px solid rgba(255, 255, 255, 0.14)',
                color: '#ffffff',
                outline: 'none',
                boxSizing: 'border-box',
                transition: 'border-color 0.15s ease, box-shadow 0.15s ease'
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = isPending ? 'rgba(245, 158, 11, 0.65)' : 'rgba(56, 189, 248, 0.55)';
                e.currentTarget.style.boxShadow = isPending ? '0 0 0 3px rgba(245, 158, 11, 0.14)' : '0 0 0 3px rgba(56, 189, 248, 0.16)';
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = isPending ? 'rgba(245, 158, 11, 0.4)' : 'rgba(255, 255, 255, 0.14)';
                e.currentTarget.style.boxShadow = 'none';
              }}
            />

            <div
              style={{
                position: 'absolute',
                bottom: '9px',
                right: '12px',
                fontSize: '10.5px',
                color: 'rgba(226, 232, 240, 0.45)',
                pointerEvents: 'none'
              }}
            >
              {text.length} chars • Ctrl+Enter to save
            </div>
          </div>
        </div>

        {/* Footer */}
        <div style={{
          padding: '13px 22px',
          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
          background: 'rgba(255, 255, 255, 0.03)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          {text ? (
            <button
              type="button"
              onClick={handleClear}
              style={{
                fontSize: '12px',
                fontWeight: 600,
                padding: '6px 13px',
                borderRadius: '999px',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                background: 'rgba(239, 68, 68, 0.14)',
                color: '#fca5a5',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                transition: 'all 0.15s ease'
              }}
            >
              <Trash2 size={12} />
              <span>Clear</span>
            </button>
          ) : <div />}

          <div style={{ display: 'flex', gap: '8px' }}>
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
            <button 
              type="button" 
              onClick={handleSave} 
              style={{
                fontSize: '12.5px',
                fontWeight: 600,
                padding: '7px 18px',
                borderRadius: '999px',
                border: '1px solid rgba(125, 211, 252, 0.45)',
                background: 'linear-gradient(135deg, #38bdf8 0%, #0284c7 100%)',
                color: '#ffffff',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 8px 20px rgba(2, 132, 199, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.3)',
                transition: 'all 0.15s ease'
              }}
            >
              <Check size={13} />
              <span>Save Note</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
