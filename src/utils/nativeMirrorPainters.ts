// 1:1 Pixel-Perfect Canvas Painters matching Python PyQt6 LedgerPainter & BillPainter (Equation mode)
import { formatIndianCurrency, formatDisplayDate } from './billCanvasPainter';
import { sanitizePrintName } from './printHtmlHelper';

export interface LedgerPrintPayload {
  party: string;
  partyInfo?: {
    station?: string;
    district?: string;
    state?: string;
    phone?: string;
    gstin?: string;
  } | null;
  openingBalance?: number;
  dateFrom?: string;
  dateTo?: string;
  entries?: Array<any>;
  totalDebit?: number;
  totalCredit?: number;
  netBalance?: number;
}

export interface EquationPrintPayload {
  title?: string;
  billNo?: string;
  billToken?: string;
  date?: string;
  party?: string;
  grandTotal?: number;
  contributors?: Array<{ name: string; paidAmount: number | string; billTotal: number }>;
  items?: Array<any>;
}

function fmtAmt(val: number): string {
  return Math.abs(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function drawAlignedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  align: 'left' | 'center' | 'right' = 'left'
) {
  const cy = y + h / 2;
  ctx.textBaseline = 'middle';
  if (align === 'center') {
    ctx.textAlign = 'center';
    ctx.fillText(text, x + w / 2, cy, w);
  } else if (align === 'right') {
    ctx.textAlign = 'right';
    ctx.fillText(text, x + w, cy, w);
  } else {
    ctx.textAlign = 'left';
    ctx.fillText(text, x, cy, w);
  }
}

/**
 * Renders Ledger pages 1:1 matching server/ledger_painter_engine.py (1000 x 1414 virtual canvas)
 */
export function renderLedgerPagesToDataUrls(payload: LedgerPrintPayload): string[] {
  const W = 1000;
  const H = 1414;
  const SCALE = 2.5; // razor-sharp 2500x3535 (300+ DPI) print output
  const rowH = 24;

  const party = String(payload.party || '').trim() || 'All Parties';
  const dateFrom = String(payload.dateFrom || '').trim();
  const dateTo = String(payload.dateTo || '').trim();
  const entries = Array.isArray(payload.entries) ? payload.entries : [];
  const partyInfo = payload.partyInfo || {};
  const openingBalance = Number(payload.openingBalance || 0) || 0;

  let totalDr = 0;
  let totalCr = 0;
  for (const e of entries) {
    if (String(e.type || '').toUpperCase() === 'OPENING BALANCE') continue;
    totalDr += Number(String(e.debit || 0).replace(/[₹,]/g, '').trim()) || 0;
    totalCr += Number(String(e.credit || 0).replace(/[₹,]/g, '').trim()) || 0;
  }
  if (payload.totalDebit !== undefined && payload.totalDebit !== null) {
    totalDr = Number(payload.totalDebit) || 0;
  }
  if (payload.totalCredit !== undefined && payload.totalCredit !== null) {
    totalCr = Number(payload.totalCredit) || 0;
  }
  const net =
    payload.netBalance !== undefined && payload.netBalance !== null
      ? Number(payload.netBalance) || 0
      : Math.round((openingBalance + totalDr - totalCr) * 100) / 100;

  // Paginate identically to LedgerPainter._paginate()
  const pages: any[][] = [];
  let currPage: any[] = [];
  let yCalc = 240;
  const maxY = H - 80;
  for (const item of entries) {
    if (yCalc + rowH > maxY) {
      pages.push(currPage);
      currPage = [];
      yCalc = 80;
    }
    currPage.push(item);
    yCalc += rowH;
  }
  if (yCalc + rowH + 30 > maxY && currPage.length > 0) {
    pages.push(currPage);
    pages.push([]);
  } else {
    pages.push(currPage);
  }
  const totalPages = Math.max(1, pages.length);

  const tableW = W - 80;
  const colWs = [0.11, 0.11, 0.1, 0.28, 0.13, 0.13, 0.14].map((p) => Math.floor(tableW * p));
  const cols = ['Date', 'Type', 'Voucher #', 'Particulars', 'Debit (Dr)', 'Credit (Cr)', 'Balance'];

  const urls: string[] = [];

  for (let pageNum = 0; pageNum < totalPages; pageNum++) {
    const canvas = document.createElement('canvas');
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(SCALE, SCALE);

    // White background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    let y = 35;
    if (pageNum === 0) {
      ctx.fillStyle = '#1e3a5f';
      ctx.font = 'bold 30px "Segoe UI", Arial, sans-serif';
      drawAlignedText(ctx, 'LEDGER / KHATA BAHI', 0, y, W, 36, 'center');
      y += 42;

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 20px "Segoe UI", Arial, sans-serif';
      drawAlignedText(ctx, `Party: ${party}`, 40, y, W - 80, 26, 'left');
      y += 26;

      const metaParts: string[] = [];
      if (partyInfo.phone) metaParts.push(`Phone: ${partyInfo.phone}`);
      if (partyInfo.gstin) metaParts.push(`GSTIN: ${partyInfo.gstin}`);
      const loc = [partyInfo.station, partyInfo.district, partyInfo.state].filter(Boolean).join(', ');
      if (loc) metaParts.push(`Station: ${loc}`);

      if (metaParts.length > 0) {
        ctx.fillStyle = '#64748b';
        ctx.font = '13px "Segoe UI", Arial, sans-serif';
        drawAlignedText(ctx, metaParts.join('    |    '), 40, y, W - 80, 20, 'left');
        y += 22;
      }

      ctx.fillStyle = '#334155';
      ctx.font = '14px "Segoe UI", Arial, sans-serif';
      let pText = `Period: ${dateFrom || 'Start'} to ${dateTo || 'Current'}`;
      if (openingBalance !== 0) {
        const opSign = openingBalance > 0 ? 'Dr' : 'Cr';
        pText += `    |    Opening Balance (B/F): ₹${fmtAmt(openingBalance)} ${opSign}`;
      }
      drawAlignedText(ctx, pText, 40, y, W - 80, 22, 'left');
      y += 26;

      const netSign = net > 0 ? 'Dr' : net < 0 ? 'Cr' : 'Nil';
      const summaryTxt = `Total Billed (Dr): ₹${fmtAmt(totalDr)}    |    Total Received (Cr): ₹${fmtAmt(totalCr)}    |    Net Closing Balance: ₹${fmtAmt(net)} ${netSign}`;
      ctx.fillStyle = net > 0 ? '#dc2626' : net < 0 ? '#16a34a' : '#475569';
      ctx.font = 'bold 15px "Segoe UI", Arial, sans-serif';
      drawAlignedText(ctx, summaryTxt, 40, y, W - 80, 24, 'left');
      y += 28;

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(40, y);
      ctx.lineTo(W - 40, y);
      ctx.stroke();
      y += 12;
    } else {
      ctx.fillStyle = '#1e3a5f';
      ctx.font = 'bold 16px "Segoe UI", Arial, sans-serif';
      drawAlignedText(
        ctx,
        `Party: ${party}    |    Period: ${dateFrom || 'Start'} to ${dateTo || 'Current'} (Page ${pageNum + 1} of ${totalPages})`,
        40,
        y,
        W - 80,
        24,
        'left'
      );
      y += 32;
    }

    // Table Header
    ctx.fillStyle = '#1e3a5f';
    ctx.fillRect(40, y, tableW, 26);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px "Segoe UI", Arial, sans-serif';
    let x = 40;
    cols.forEach((ch, ci) => {
      const cw = colWs[ci];
      const align = ci === 3 ? 'left' : ci >= 4 ? 'right' : 'center';
      const xPad = ci >= 3 ? 8 : 0;
      drawAlignedText(ctx, ch, x + xPad, y, cw - xPad * 2, 26, align);
      x += cw;
    });
    y += 26;

    // Rows
    ctx.font = '13px "Segoe UI", Arial, sans-serif';
    const pageEntries = pages[pageNum] || [];
    pageEntries.forEach((item, rIdx) => {
      const typeVal = String(item.type || '').trim().toUpperCase();
      const isOpening = typeVal === 'OPENING BALANCE';

      ctx.fillStyle = isOpening ? '#fef9c3' : rIdx % 2 === 0 ? '#f8fafc' : '#ffffff';
      ctx.fillRect(40, y, tableW, rowH);

      const dateVal = String(item.date || '').trim();
      const billVal = String(item.voucher ?? item.billNo ?? item.bill_no ?? '').trim();
      const partVal = String(item.particulars || item.description || '').trim();
      const drNum = Number(item.debit || 0);
      const crNum = Number(item.credit || 0);
      const drVal = drNum > 0 ? `₹${fmtAmt(drNum)}` : '—';
      const crVal = crNum > 0 ? `₹${fmtAmt(crNum)}` : '—';

      const balRaw = item.balance ?? item.runningBalance;
      let balVal = '—';
      if (typeof balRaw === 'number') {
        balVal = `₹${fmtAmt(balRaw)}` + (balRaw > 0 ? ' Dr' : balRaw < 0 ? ' Cr' : '');
      } else if (balRaw !== undefined && balRaw !== null && String(balRaw).trim() !== '') {
        balVal = String(balRaw);
      }

      const rowData = [dateVal, isOpening ? 'B/F' : typeVal, billVal, partVal, drVal, crVal, balVal];
      let rx = 40;
      rowData.forEach((val, ci) => {
        const cw = colWs[ci];
        const align = ci === 3 ? 'left' : ci >= 4 ? 'right' : 'center';
        const xPad = ci >= 3 ? 8 : 2;
        if (isOpening) {
          ctx.fillStyle = '#b45309';
        } else if (ci === 4 && val !== '—') {
          ctx.fillStyle = '#dc2626';
        } else if (ci === 5 && val !== '—') {
          ctx.fillStyle = '#16a34a';
        } else if (ci === 6 && val !== '—') {
          ctx.fillStyle = val.includes('Dr') ? '#dc2626' : val.includes('Cr') ? '#16a34a' : '#374151';
        } else {
          ctx.fillStyle = '#374151';
        }
        drawAlignedText(ctx, val, rx + xPad, y, cw - xPad * 2, rowH, align);
        rx += cw;
      });

      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(40, y + rowH);
      ctx.lineTo(W - 40, y + rowH);
      ctx.stroke();
      y += rowH;
    });

    // Totals Row on last page
    if (pageNum === totalPages - 1) {
      y += 4;
      ctx.strokeStyle = '#1e3a5f';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(40, y);
      ctx.lineTo(W - 40, y);
      ctx.moveTo(40, y + 2);
      ctx.lineTo(W - 40, y + 2);
      ctx.stroke();
      y += 5;

      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(40, y, tableW, rowH);

      ctx.font = 'bold 13px "Segoe UI", Arial, sans-serif';
      const labelW = colWs[0] + colWs[1] + colWs[2] + colWs[3];
      ctx.fillStyle = '#1e3a5f';
      drawAlignedText(ctx, 'TOTALS / CLOSING BALANCE: ', 42, y, labelW - 10, rowH, 'right');

      const xDr = 40 + labelW;
      const valDr = totalDr > 0 ? `₹${fmtAmt(totalDr)}` : '—';
      ctx.fillStyle = totalDr > 0 ? '#dc2626' : '#374151';
      drawAlignedText(ctx, valDr, xDr + 2, y, colWs[4] - 10, rowH, 'right');

      const xCr = xDr + colWs[4];
      const valCr = totalCr > 0 ? `₹${fmtAmt(totalCr)}` : '—';
      ctx.fillStyle = totalCr > 0 ? '#16a34a' : '#374151';
      drawAlignedText(ctx, valCr, xCr + 2, y, colWs[5] - 10, rowH, 'right');

      const xBal = xCr + colWs[5];
      let valBal = `₹${fmtAmt(net)}`;
      if (net > 0) {
        valBal += ' Dr';
        ctx.fillStyle = '#dc2626';
      } else if (net < 0) {
        valBal += ' Cr';
        ctx.fillStyle = '#16a34a';
      } else {
        valBal = 'Nil (₹0.00)';
        ctx.fillStyle = '#374151';
      }
      drawAlignedText(ctx, valBal, xBal + 2, y, colWs[6] - 10, rowH, 'right');

      y += rowH;
      ctx.strokeStyle = '#1e3a5f';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(40, y);
      ctx.lineTo(W - 40, y);
      ctx.moveTo(40, y + 2);
      ctx.lineTo(W - 40, y + 2);
      ctx.stroke();
    }

    // Footer page number
    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px "Segoe UI", Arial, sans-serif';
    drawAlignedText(ctx, `Page ${pageNum + 1} of ${totalPages}`, 40, H - 35, W - 80, 20, 'right');

    urls.push(canvas.toDataURL('image/png'));
  }

  return urls;
}

/**
 * Renders Equation Report pages 1:1 matching server/bill_painter_engine.py (is_equation=True, W=1414)
 */
export function renderEquationPagesToDataUrls(payload: EquationPrintPayload): string[] {
  const W = 1414;
  const H = 2000;
  const margin = 30;
  const rowsPerPage = 27;
  const items = Array.isArray(payload.items) ? payload.items : [];
  const totalPages = Math.max(1, Math.ceil(items.length / rowsPerPage));

  const cols: Array<[string, number]> = [
    ['ITEM NAME', 330],
    ['PCS', 100],
    ['BOXES', 90],
    ['MULT', 100],
    ['BILL QTY', 140],
    ['PRICE', 140],
    ['WEIGHT', 150],
    ['TOTAL', 240]
  ];
  const rowH = 85;

  let sumPcs = 0;
  let sumBoxes = 0;
  let sumWeight = 0;
  let sumAmt = 0;
  for (const it of items) {
    sumPcs += Number(it.pcs ?? it.actual_qty ?? 0) || 0;
    sumBoxes += Number(it.boxes ?? 0) || 0;
    sumWeight += Number(it.weight ?? 0) || 0;
    sumAmt += Number(it.total ?? 0) || 0;
  }
  if (payload.grandTotal !== undefined && payload.grandTotal !== null && Number(payload.grandTotal) > 0) {
    sumAmt = Number(payload.grandTotal);
  }

  const urls: string[] = [];

  for (let pageNum = 0; pageNum < totalPages; pageNum++) {
    const startIdx = pageNum * rowsPerPage;
    const pageItems = items.slice(startIdx, startIdx + rowsPerPage);
    const isLastPage = pageNum === totalPages - 1;

    const SCALE = 2.5;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(W * SCALE);
    canvas.height = Math.round(H * SCALE);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(SCALE, SCALE);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // Header matching BillPainter _draw_loading_header
    let curY = 20;
    ctx.fillStyle = '#000000';
    ctx.font = 'bold 48px "Segoe UI", Arial, sans-serif';
    drawAlignedText(ctx, 'EQUATION REPORT', margin, curY, W - margin * 2, 60, 'center');
    curY += 70;

    ctx.font = 'bold 28px "Segoe UI", Arial, sans-serif';
    const billNo = String(payload.billToken || payload.billNo || 'EQUATION');
    const dateStr = formatDisplayDate(String(payload.date || ''));
    drawAlignedText(ctx, `BILL NO: ${billNo}`, margin, curY, 600, 40, 'left');
    drawAlignedText(ctx, `DATE: ${dateStr}`, W - margin - 500, curY, 500, 40, 'right');
    curY += 42;

    drawAlignedText(ctx, `PARTY: ${String(payload.party || 'MULTI-PARTY REPORT').toUpperCase()}`, margin, curY, W - margin * 2, 40, 'left');
    curY += 46;

    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(margin, curY);
    ctx.lineTo(W - margin, curY);
    ctx.stroke();
    curY += 12;

    let lastParty: string | null = null;
    for (const item of pageItems) {
      const currentParty = String(item.party || 'Unknown');
      const sharePer = String(item.sharePct ?? item.share_per ?? '').replace('%', '').trim();
      const desc = sanitizePrintName(String(item.item ?? item.desc ?? item.itemName ?? ''));
      const pcs = String(Number(item.pcs ?? item.actual_qty ?? 0) || 0);
      const boxes = String(Number(item.boxes ?? 0) || 0);
      const mult = String(item.mult ?? '1');
      const billQty = String(item.billQty ?? item.bill_qty ?? '0');
      const rate = fmtAmt(Number(item.price ?? item.rate ?? 0) || 0);
      const weight = (Number(item.weight ?? 0) || 0).toFixed(2);
      const total = fmtAmt(Number(item.total ?? 0) || 0);
      const paidAmt = String(item.paid_amt ?? item.partyPaidAmt ?? '0');

      if (currentParty !== lastParty) {
        lastParty = currentParty;
        curY += 20;
        ctx.fillStyle = '#1e40af';
        ctx.font = 'bold 30px "Segoe UI", Arial, sans-serif';
        let headerText = `PARTY: ${currentParty}`;
        if (sharePer && sharePer !== '0') headerText += ` (${sharePer}%)`;
        drawAlignedText(ctx, headerText, margin, curY, W - margin * 2, 60, 'left');

        if (paidAmt && paidAmt !== '0') {
          drawAlignedText(ctx, `TOTAL: ₹ ${paidAmt}`, margin, curY, W - margin * 2, 60, 'right');
        }
        curY += 70;

        // Table Header
        let xHdr = margin;
        ctx.font = 'bold 24px "Segoe UI", Arial, sans-serif';
        for (const [txtHdr, wHdr] of cols) {
          ctx.fillStyle = '#000000';
          ctx.fillRect(xHdr, curY, wHdr, rowH);
          ctx.fillStyle = '#ffffff';
          drawAlignedText(ctx, txtHdr, xHdr + 5, curY, wHdr - 10, rowH, 'center');
          xHdr += wHdr;
        }
        curY += rowH;
      }

      // Data Row
      ctx.font = 'bold 25px "Segoe UI", Arial, sans-serif';
      const rowData = [desc, pcs, boxes, mult, billQty, rate, weight, total];
      let rx = margin;
      rowData.forEach((val, i) => {
        const w = cols[i][1];
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2;
        ctx.strokeRect(rx, curY, w, rowH);
        ctx.fillStyle = '#000000';
        const align = i === 0 ? 'left' : i >= 5 ? 'right' : 'center';
        drawAlignedText(ctx, String(val), rx + 10, curY, w - 20, rowH, align);
        rx += w;
      });
      curY += rowH;
    }

    if (isLastPage) {
      curY += 10;
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(margin, curY);
      ctx.lineTo(W - margin, curY);
      ctx.stroke();
      curY += 10;

      ctx.fillStyle = '#000000';
      ctx.font = 'bold 30px "Segoe UI", Arial, sans-serif';
      drawAlignedText(ctx, 'GRAND TOTAL:', margin, curY, 330, 60, 'left');
      const xPcs = margin + 330;
      drawAlignedText(ctx, String(sumPcs), xPcs, curY, 100, 60, 'center');
      const xBoxes = xPcs + 100;
      drawAlignedText(ctx, String(sumBoxes), xBoxes, curY, 90, 60, 'center');
      const xWeight = margin + 330 + 100 + 90 + 100 + 140 + 140;
      drawAlignedText(ctx, sumWeight.toFixed(2), xWeight, curY, 150, 60, 'center');
      const xTotal = xWeight + 150;
      drawAlignedText(ctx, formatIndianCurrency(sumAmt), xTotal, curY, 240, 60, 'right');
    }

    urls.push(canvas.toDataURL('image/png'));
  }

  return urls;
}
