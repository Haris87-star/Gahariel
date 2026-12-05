import { assertSafePaise, mulDivHalfUp } from './money.js';
import { DomainRuleError } from './phase3.js';

export interface BillLineItemCalcInput {
  materialName: string;
  specification?: string;
  unit: string;
  quantityMilli: number;
  unitRatePaise: number;
}

export interface BillArithmeticResult {
  itemsSubtotalPaise: number;
  computedTotalPaise: number;
  lineTotalsPaise: number[];
  isTotalOnlyBreakdown: boolean;
}

export function normalizeMaterialKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Deterministic integer-paise verification for MaterialPulse purchases.
 * Supports total-only breakdown when line items are unavailable/unreadable, while rejecting
 * arithmetic mismatches when line items are provided.
 */
export function validatePurchaseBillArithmetic(input: {
  items: readonly BillLineItemCalcInput[];
  isTotalOnlyBreakdown: boolean;
  discountPaise: number;
  transportPaise: number;
  taxPaise: number;
  totalAmountPaise: number;
  paidAtPurchasePaise: number;
}): BillArithmeticResult {
  assertSafePaise(input.totalAmountPaise, 'totalAmountPaise');
  assertSafePaise(input.paidAtPurchasePaise, 'paidAtPurchasePaise');
  assertSafePaise(input.discountPaise, 'discountPaise');
  assertSafePaise(input.transportPaise, 'transportPaise');
  assertSafePaise(input.taxPaise, 'taxPaise');

  if (input.totalAmountPaise <= 0) {
    throw new DomainRuleError('INVALID_BILL_TOTAL', 'Total purchase amount must be positive.');
  }
  if (input.paidAtPurchasePaise > input.totalAmountPaise) {
    throw new DomainRuleError(
      'OVERPAYMENT_AT_PURCHASE',
      'Paid amount at purchase cannot exceed total bill amount.',
    );
  }

  if (input.items.length === 0) {
    if (!input.isTotalOnlyBreakdown) {
      throw new DomainRuleError(
        'BILL_ITEMS_OR_TOTAL_ONLY_REQUIRED',
        'Provide itemized bill lines or explicitly mark total-only breakdown.',
      );
    }
    return {
      itemsSubtotalPaise: input.totalAmountPaise,
      computedTotalPaise: input.totalAmountPaise,
      lineTotalsPaise: [],
      isTotalOnlyBreakdown: true,
    };
  }

  const lineTotalsPaise: number[] = [];
  let itemsSubtotalPaise = 0;
  for (const item of input.items) {
    if (!Number.isInteger(item.quantityMilli) || item.quantityMilli <= 0) {
      throw new DomainRuleError('INVALID_QUANTITY', 'Item quantityMilli must be positive.');
    }
    assertSafePaise(item.unitRatePaise, 'unitRatePaise');
    const lineTotal = mulDivHalfUp(item.quantityMilli, item.unitRatePaise, 1000);
    lineTotalsPaise.push(lineTotal);
    itemsSubtotalPaise = assertSafePaise(itemsSubtotalPaise + lineTotal, 'itemsSubtotalPaise');
  }

  const computedTotalPaise = assertSafePaise(
    itemsSubtotalPaise - input.discountPaise + input.transportPaise + input.taxPaise,
    'computedTotalPaise',
  );
  if (computedTotalPaise !== input.totalAmountPaise) {
    throw new DomainRuleError(
      'BILL_ARITHMETIC_MISMATCH',
      `Bill arithmetic mismatch: expected ${String(computedTotalPaise)} paise from items/adjustments, got ${String(input.totalAmountPaise)} paise.`,
    );
  }

  return {
    itemsSubtotalPaise,
    computedTotalPaise,
    lineTotalsPaise,
    isTotalOnlyBreakdown: input.isTotalOnlyBreakdown,
  };
}

export interface ExistingPurchaseCandidate {
  id: string;
  supplierId: string;
  purchaseDate: string;
  totalAmountPaise: number;
  billNumber: string | null;
  billContentSha256: string | null;
}

export function detectPotentialDuplicatePurchase(
  candidate: {
    supplierId: string;
    purchaseDate: string;
    totalAmountPaise: number;
    billNumber?: string | null;
    billContentSha256?: string | null;
  },
  existing: readonly ExistingPurchaseCandidate[],
): {
  hasPossibleDuplicate: boolean;
  reasons: string[];
  matchingPurchaseIds: string[];
} {
  const reasons: string[] = [];
  const matchingIds = new Set<string>();
  const normBill = candidate.billNumber?.trim().toLowerCase() || null;

  for (const row of existing) {
    if (
      candidate.billContentSha256 &&
      row.billContentSha256 &&
      candidate.billContentSha256 === row.billContentSha256
    ) {
      reasons.push('SAME_BILL_CONTENT_HASH');
      matchingIds.add(row.id);
    }
    if (
      normBill &&
      row.billNumber &&
      row.supplierId === candidate.supplierId &&
      row.billNumber.trim().toLowerCase() === normBill
    ) {
      reasons.push('SAME_SUPPLIER_AND_BILL_NUMBER');
      matchingIds.add(row.id);
    }
    if (
      row.supplierId === candidate.supplierId &&
      row.purchaseDate === candidate.purchaseDate &&
      row.totalAmountPaise === candidate.totalAmountPaise
    ) {
      reasons.push('SAME_SUPPLIER_DATE_AND_AMOUNT');
      matchingIds.add(row.id);
    }
  }

  return {
    hasPossibleDuplicate: matchingIds.size > 0,
    reasons: Array.from(new Set(reasons)),
    matchingPurchaseIds: Array.from(matchingIds),
  };
}

export interface MaterialPricePoint {
  materialNameNorm: string;
  specificationNorm: string;
  unit: string;
  unitRatePaise: number;
  recordedDate: string;
}

/**
 * Compares strictly compatible materials (same normalized name, specification, and unit).
 * Never invents market rates or compares across incompatible units.
 */
export function compareCompatibleMaterialPrices(
  query: { materialName: string; specification?: string; unit: string },
  history: readonly MaterialPricePoint[],
): {
  sampleCount: number;
  minRatePaise: number;
  maxRatePaise: number;
  latestRatePaise: number;
} | null {
  const nameNorm = normalizeMaterialKey(query.materialName);
  const specNorm = normalizeMaterialKey(query.specification ?? '');
  const unitNorm = query.unit.trim().toLowerCase();

  const compatible = history
    .filter(
      (h) =>
        h.materialNameNorm === nameNorm &&
        h.specificationNorm === specNorm &&
        h.unit.trim().toLowerCase() === unitNorm,
    )
    .sort((a, b) => b.recordedDate.localeCompare(a.recordedDate));

  if (compatible.length === 0) return null;

  let minRatePaise = compatible[0]!.unitRatePaise;
  let maxRatePaise = compatible[0]!.unitRatePaise;
  for (const h of compatible) {
    if (h.unitRatePaise < minRatePaise) minRatePaise = h.unitRatePaise;
    if (h.unitRatePaise > maxRatePaise) maxRatePaise = h.unitRatePaise;
  }

  return {
    sampleCount: compatible.length,
    minRatePaise,
    maxRatePaise,
    latestRatePaise: compatible[0]!.unitRatePaise,
  };
}

export function sanitizeExportFilename(raw: string): string {
  const clean = raw
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\.{2,}/g, '_')
    .trim();
  return clean.slice(0, 120) || 'gahariel-export';
}

export function sanitizeArchivePath(raw: string): string {
  const segments = raw
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.replace(/[^a-zA-Z0-9._-]/g, '_'))
    .filter((s) => s && s !== '.' && s !== '..');
  return segments.join('/') || 'document.txt';
}

export function neutralizeSpreadsheetFormula(
  value: string | number | boolean | null | undefined,
): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function buildSafeCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | boolean | null | undefined>>,
): string {
  const escapeCell = (raw: string | number | boolean | null | undefined): string => {
    const safe = neutralizeSpreadsheetFormula(raw);
    if (/[",\n\r]/.test(safe)) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };
  const lines = [headers.map(escapeCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCell).join(','));
  }
  // UTF-8 BOM for clean Excel rendering of Kannada & INR symbol
  return `\uFEFF${lines.join('\r\n')}`;
}

// IEEE 802.3 CRC32 for pure-TS ZIP & XLSX packaging
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Builds a standards-compliant uncompressed (STORE) ZIP archive with sanitized entry paths.
 */
export function buildStoreZip(
  entries: ReadonlyArray<{ path: string; data: Uint8Array }>,
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const safePath = sanitizeArchivePath(entry.path);
    const nameBytes = encoder.encode(safePath);
    const data = entry.data;
    const sum = crc32(data);

    // Local File Header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    // Central Directory Header (46 bytes + name)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    localParts.push(lfh, data);
    centralParts.push(cdh);
    offset += lfh.length + data.length;
  }

  let cdSize = 0;
  for (const c of centralParts) cdSize += c.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const c of centralParts) {
    out.set(c, pos);
    pos += c.length;
  }
  out.set(eocd, pos);
  return out;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(idx: number): string {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/**
 * Generates a genuine OOXML .xlsx workbook (never mislabeled CSV) with formula-injection protection.
 */
export function buildGenuineXlsx(
  sheetName: string,
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | boolean | null | undefined>>,
): Uint8Array {
  const enc = new TextEncoder();
  const safeSheet = escapeXml(sheetName.replace(/[[\]:*?/\\]/g, '').slice(0, 31) || 'Sheet1');
  const allRows: Array<ReadonlyArray<string | number | boolean | null | undefined>> = [
    headers,
    ...rows,
  ];

  const sheetRowsXml = allRows
    .map((r, rIdx) => {
      const cellsXml = r
        .map((cell, cIdx) => {
          const ref = `${colLetter(cIdx)}${String(rIdx + 1)}`;
          if (typeof cell === 'number' && Number.isFinite(cell)) {
            return `<c r="${ref}" t="n"><v>${String(cell)}</v></c>`;
          }
          const safeText = escapeXml(neutralizeSpreadsheetFormula(cell));
          return `<c r="${ref}" t="inlineStr"><is><t>${safeText}</t></is></c>`;
        })
        .join('');
      return `<row r="${String(rIdx + 1)}">${cellsXml}</row>`;
    })
    .join('');

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '</Types>';

  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets><sheet name="${safeSheet}" sheetId="1" r:id="rId1"/></sheets>` +
    '</workbook>';

  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '</Relationships>';

  const worksheetXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetData>${sheetRowsXml}</sheetData>` +
    '</worksheet>';

  return buildStoreZip([
    { path: '[Content_Types].xml', data: enc.encode(contentTypes) },
    { path: '_rels/.rels', data: enc.encode(rootRels) },
    { path: 'xl/workbook.xml', data: enc.encode(workbookXml) },
    { path: 'xl/_rels/workbook.xml.rels', data: enc.encode(workbookRels) },
    { path: 'xl/worksheets/sheet1.xml', data: enc.encode(worksheetXml) },
  ]);
}
