// Hindi Voice Summary & Speech Synthesizer (Row-by-Row & Cell-by-Cell Table Reader)
import type { RawItem, FinishedItem } from '../types';

export interface VoiceSummaryData {
  partyName?: string;
  activeTable?: 'left' | 'right' | null;
  rawItems?: RawItem[];
  finishedItems?: FinishedItem[];
  dynamicCols?: { field: string; label: string }[];
  hasPartyCodeCol?: boolean;
}

/**
 * Clean item/mould name for speech:
 * Strip all punctuation/symbols (like ., -, /, :, (, ), ,) while keeping letters, digits, and spaces.
 * Example: "B.F.P-(G) 716" -> "BFPG 716"
 */
export function cleanItemNameForSpeech(raw: string): string {
  return (raw || '')
    .replace(/[^a-zA-Z0-9\u0900-\u097F\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Clean column heading for speech (strip brackets/punctuation, keep readable heading).
 * Example: "QTY (10 FT)" -> "QTY 10 FT"
 */
function cleanHeadingForSpeech(label: string): string {
  return (label || '')
    .replace(/[^a-zA-Z0-9\u0900-\u097F\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function selectPreferredVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  const hindiVoice = voices.find(
    v => v.lang.startsWith('hi') || v.lang === 'hi-IN' || v.name.toLowerCase().includes('hindi')
  );
  if (hindiVoice) return hindiVoice;
  const indianVoice = voices.find(v => v.lang === 'en-IN' || v.lang.startsWith('en-IN'));
  return indianVoice || null;
}

function speakChunksSequentially(chunks: string[]) {
  if (chunks.length === 0) return;

  const preferredVoice = selectPreferredVoice();

  chunks.forEach((text) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'hi-IN';
    utterance.rate = 0.95;
    utterance.pitch = 1.0;
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }
    window.speechSynthesis.speak(utterance);
  });
}

export const speakVoiceSummaryHindi = (data: VoiceSummaryData) => {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    console.warn('SpeechSynthesis not supported in this environment');
    return;
  }

  // Cancel any ongoing speech
  window.speechSynthesis.cancel();

  const {
    partyName,
    activeTable = 'left',
    rawItems = [],
    finishedItems = [],
    dynamicCols = [],
    hasPartyCodeCol = false
  } = data;

  const cleanParty = cleanItemNameForSpeech(partyName || '');
  const chunks: string[] = [];

  if (cleanParty) {
    chunks.push(`पार्टी ${cleanParty}.`);
  }

  if (activeTable === 'right') {
    const validFinished = finishedItems.filter(
      f => (f.mould && f.mould.trim()) || Number(f.qty) > 0 || Number(f.price) > 0 || Number(f.total) > 0
    );

    if (validFinished.length === 0) {
      chunks.push('राइट टेबल में अभी कोई डाटा मौजूद नहीं है.');
      speakChunksSequentially(chunks);
      return;
    }

    validFinished.forEach((item, idx) => {
      const mouldClean = cleanItemNameForSpeech(item.mould || '');
      const qtyVal = Number(item.qty) || 0;
      const priceVal = Number(item.price) || 0;
      const totalVal = Number(item.total) || 0;

      const rowParts = [
        `लाइन ${idx + 1}`,
        `Mould Name ${mouldClean || 'खाली'}`,
        `Qty ${qtyVal > 0 ? qtyVal : 'खाली'}`,
        `Price ${priceVal > 0 ? priceVal : 'खाली'}`,
        `Total ${totalVal > 0 ? Math.round(totalVal) : 'खाली'}`
      ];
      chunks.push(rowParts.join(', ') + '.');
    });

    speakChunksSequentially(chunks);
    return;
  }

  // Default: Left Table (Raw Items)
  const validRaws = rawItems.filter(r => {
    if ((r.name && r.name.trim()) || (hasPartyCodeCol && r.partyCode && r.partyCode.trim())) return true;
    if (Number(r.qty) > 0 || Number(r.uCap) > 0 || Number(r.lCap) > 0) return true;
    return dynamicCols.some(dc => Number((r as any)[dc.field]) > 0);
  });

  if (validRaws.length === 0) {
    if (!cleanParty) {
      chunks.push('टेबल में अभी कोई डाटा मौजूद नहीं है. कृपया पहले आइटम या पार्टी भरें.');
    } else {
      chunks.push('लेफ्ट टेबल खाली है.');
    }
    speakChunksSequentially(chunks);
    return;
  }

  validRaws.forEach((row, idx) => {
    const rowParts: string[] = [`लाइन ${idx + 1}`];

    // 1. ITEM NAME
    const itemNameClean = cleanItemNameForSpeech(row.name || '');
    rowParts.push(`Item Name ${itemNameClean || 'खाली'}`);

    // 2. PARTY CODE (if visible)
    if (hasPartyCodeCol) {
      const codeClean = cleanItemNameForSpeech(row.partyCode || '');
      rowParts.push(`Party Code ${codeClean || 'खाली'}`);
    }

    // 3. QTY (10 FT)
    const qtyVal = Number(row.qty) || 0;
    rowParts.push(`QTY 10 FT ${qtyVal > 0 ? qtyVal : 'खाली'}`);

    // 4. Dynamic Size Columns
    dynamicCols.forEach(dc => {
      const heading = cleanHeadingForSpeech(dc.label || dc.field);
      const val = Number((row as any)[dc.field]) || 0;
      rowParts.push(`${heading} ${val > 0 ? val : 'खाली'}`);
    });

    // 5. U CAP
    const uCapVal = Number(row.uCap) || 0;
    rowParts.push(`U CAP ${uCapVal > 0 ? uCapVal : 'खाली'}`);

    // 6. L CAP
    const lCapVal = Number(row.lCap) || 0;
    rowParts.push(`L CAP ${lCapVal > 0 ? lCapVal : 'खाली'}`);

    chunks.push(rowParts.join(', ') + '.');
  });

  speakChunksSequentially(chunks);
};
