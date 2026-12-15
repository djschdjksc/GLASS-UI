import type { BillPrintPayload } from './billCanvasPainter';
import { renderBillToCanvas } from './billCanvasPainter';
import {
  renderLedgerPagesToDataUrls,
  renderEquationPagesToDataUrls,
  type LedgerPrintPayload,
  type EquationPrintPayload
} from './nativeMirrorPainters';

// Build itemPrefix → mainGroup map from SQLite cache (same logic as LeftGrid)
export const sanitizePrintName = (text: string): string => {
  if (!text) return '';
  const processed = text.replace(/\(([^)]*)\)|([^\(\)]+)/g, (match, insideParen, outsideParen) => {
    if (insideParen !== undefined) {
      // Inside brackets: preserve exactly as-is (e.g. "(9.5)", "(9.5 FT)", "(LOT 1)")
      return `(${insideParen})`;
    }
    if (outsideParen !== undefined) {
      // Outside brackets: protect decimal dots between digits (e.g. 9.5), then remove non-decimal dots completely (e.g. C.M -> CM), replace hyphens with space
      return outsideParen
        .replace(/(?<=\d)\.(?=\d)/g, '__DECIMAL_DOT__')
        .replace(/\./g, '')
        .replace(/-/g, ' ')
        .replace(/__DECIMAL_DOT__/g, '.');
    }
    return match;
  });
  return processed.replace(/\s+/g, ' ').trim();
};

/**
 * Prints 1:1 pixel-perfect Canvas page images via an invisible iframe so Chrome Print
 * matches the Python PyQt6 BillPainter / LedgerPainter output identically.
 */
function printImagesViaIframe(imageDataUrls: string[], title = 'Print Document'): void {
  if (!imageDataUrls.length) return;

  const pagesHtml = imageDataUrls
    .map(
      (url, idx) =>
        `<div class="print-page${idx < imageDataUrls.length - 1 ? ' page-break' : ''}">
          <img src="${url}" alt="Page ${idx + 1}" />
        </div>`
    )
    .join('\n');

  const htmlContent = `<!DOCTYPE html>
  <html>
    <head>
      <meta charset="utf-8" />
      <title>${title}</title>
      <style>
        @page {
          size: A4 portrait;
          margin: 0;
        }
        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }
        html, body {
          width: 100%;
          background: #ffffff;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        .print-page {
          width: 210mm;
          margin: 0 auto;
          display: flex;
          justify-content: center;
          align-items: flex-start;
        }
        .print-page.page-break {
          page-break-after: always;
          break-after: page;
        }
        .print-page img {
          width: 100%;
          height: auto;
          display: block;
          image-rendering: -webkit-optimize-contrast;
          image-rendering: crisp-edges;
          filter: contrast(1.18);
        }
      </style>
    </head>
    <body>
      ${pagesHtml}
    </body>
  </html>`;

  let printFrame = document.getElementById('high-speed-print-frame') as HTMLIFrameElement | null;
  if (!printFrame) {
    printFrame = document.createElement('iframe');
    printFrame.id = 'high-speed-print-frame';
    printFrame.style.position = 'fixed';
    printFrame.style.right = '0';
    printFrame.style.bottom = '0';
    printFrame.style.width = '0';
    printFrame.style.height = '0';
    printFrame.style.border = '0';
    document.body.appendChild(printFrame);
  }

  const frameDoc = printFrame.contentWindow?.document || printFrame.contentDocument;
  if (frameDoc) {
    frameDoc.open();
    frameDoc.write(htmlContent);
    frameDoc.close();

    // Wait briefly for embedded data URLs to decode before opening print dialog
    setTimeout(() => {
      try {
        printFrame?.contentWindow?.focus();
        printFrame?.contentWindow?.print();
      } catch (err) {
        console.error('Direct print error:', err);
      }
    }, 120);
  }
}

export function directPrintBill(data: BillPrintPayload): void {
  const isSummaryOnly = data.mode === 'summary_only';
  const validItems = (data.items || []).filter(
    (it) => (it.name || '').trim().length > 0 || Number(it.qty) > 0
  );
  const rowsPerPage = Number(data.rowsPerPage) || 27;
  const totalPages = isSummaryOnly ? 1 : Math.max(1, Math.ceil(validItems.length / rowsPerPage));

  const pageUrls: string[] = [];
  for (let p = 0; p < totalPages; p++) {
    const canvas = renderBillToCanvas({
      ...data,
      pageNum: p,
      combineAllPages: false,
      isColorful: false,
      renderScale: 2.5
    });
    pageUrls.push(canvas.toDataURL('image/png'));
  }

  printImagesViaIframe(pageUrls, `Bill_${data.billNo || 'Print'}`);
}

export function directPrintLedger(payload: LedgerPrintPayload): void {
  const pageUrls = renderLedgerPagesToDataUrls(payload);
  printImagesViaIframe(pageUrls, `Ledger_${payload.party || 'Statement'}`);
}

export function directPrintEquation(payload: EquationPrintPayload): void {
  const pageUrls = renderEquationPagesToDataUrls(payload);
  printImagesViaIframe(pageUrls, `Equation_${payload.billToken || payload.billNo || 'Report'}`);
}
