import { describe, expect, it } from 'vitest';
import {
  buildGenuineXlsx,
  buildSafeCsv,
  buildStoreZip,
  compareCompatibleMaterialPrices,
  detectPotentialDuplicatePurchase,
  DomainRuleError,
  neutralizeSpreadsheetFormula,
  sanitizeArchivePath,
  sanitizeExportFilename,
  validatePurchaseBillArithmetic,
} from '@gahariel/domain';

describe('Phase 9B MaterialPulse Bill Intelligence & Data Freedom Export Domain', () => {
  it('validates exact printed-bill arithmetic with discount, transport, and tax, and supports total-only mode', () => {
    // 50 bags * ₹400 = ₹20,000 (2_000_000 paise) - ₹500 discount + ₹1,000 transport + ₹3,600 tax = ₹24,100 (2_410_000)
    const ok = validatePurchaseBillArithmetic({
      items: [
        {
          materialName: 'OPC 53 Cement',
          specification: '50kg',
          unit: 'bag',
          quantityMilli: 50_000,
          unitRatePaise: 40_000,
        },
      ],
      isTotalOnlyBreakdown: false,
      discountPaise: 50_000,
      transportPaise: 100_000,
      taxPaise: 360_000,
      totalAmountPaise: 2_410_000,
      paidAtPurchasePaise: 1_000_000,
    });
    expect(ok.itemsSubtotalPaise).toBe(2_000_000);
    expect(ok.computedTotalPaise).toBe(2_410_000);

    // Arithmetic mismatch rejected
    expect(() =>
      validatePurchaseBillArithmetic({
        items: [
          {
            materialName: 'OPC 53 Cement',
            unit: 'bag',
            quantityMilli: 50_000,
            unitRatePaise: 40_000,
          },
        ],
        isTotalOnlyBreakdown: false,
        discountPaise: 0,
        transportPaise: 0,
        taxPaise: 0,
        totalAmountPaise: 1_500_000,
        paidAtPurchasePaise: 0,
      }),
    ).toThrow(DomainRuleError);

    // Unreadable handwriting -> total-only breakdown allowed when explicitly flagged
    const totalOnly = validatePurchaseBillArithmetic({
      items: [],
      isTotalOnlyBreakdown: true,
      discountPaise: 0,
      transportPaise: 0,
      taxPaise: 0,
      totalAmountPaise: 850_000,
      paidAtPurchasePaise: 850_000,
    });
    expect(totalOnly.isTotalOnlyBreakdown).toBe(true);
  });

  it('detects potential duplicate purchases and compares strictly compatible material prices', () => {
    const dup = detectPotentialDuplicatePurchase(
      {
        supplierId: 'sup_1',
        purchaseDate: '2026-12-05',
        totalAmountPaise: 2_000_000,
        billNumber: 'INV-101',
      },
      [
        {
          id: 'spu_old',
          supplierId: 'sup_1',
          purchaseDate: '2026-12-05',
          totalAmountPaise: 2_000_000,
          billNumber: 'inv-101',
          billContentSha256: null,
        },
      ],
    );
    expect(dup.hasPossibleDuplicate).toBe(true);
    expect(dup.reasons).toContain('SAME_SUPPLIER_AND_BILL_NUMBER');

    const priceCmp = compareCompatibleMaterialPrices(
      { materialName: 'OPC 53 Cement', specification: '50kg', unit: 'bag' },
      [
        {
          materialNameNorm: 'opc 53 cement',
          specificationNorm: '50kg',
          unit: 'bag',
          unitRatePaise: 40_000,
          recordedDate: '2026-12-01',
        },
        {
          materialNameNorm: 'opc 53 cement',
          specificationNorm: '50kg',
          unit: 'kg', // incompatible unit must be excluded!
          unitRatePaise: 800,
          recordedDate: '2026-12-02',
        },
      ],
    );
    expect(priceCmp).toEqual({
      sampleCount: 1,
      minRatePaise: 40_000,
      maxRatePaise: 40_000,
      latestRatePaise: 40_000,
    });
  });

  it('neutralizes spreadsheet formula injection and builds genuine XLSX & ZIP binaries', () => {
    expect(neutralizeSpreadsheetFormula('=CMD("calc")')).toBe('\'=CMD("calc")');
    expect(neutralizeSpreadsheetFormula('+1+1')).toBe("'+1+1");
    expect(neutralizeSpreadsheetFormula('-2*3')).toBe("'-2*3");
    expect(neutralizeSpreadsheetFormula('@SUM(A1)')).toBe("'@SUM(A1)");

    const csv = buildSafeCsv(['Name', 'Formula'], [['Cement', '=1+1']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'=1+1");

    expect(sanitizeExportFilename('../secret/../../report:1?.xlsx')).toBe(
      '__secret_____report_1_.xlsx',
    );
    expect(sanitizeArchivePath('../../etc/passwd')).toBe('etc/passwd');

    const xlsx = buildGenuineXlsx('Saturday Report', ['Item', 'Amount'], [['Cement', 40000]]);
    expect(xlsx[0]).toBe(0x50); // P
    expect(xlsx[1]).toBe(0x4b); // K
    expect(xlsx[2]).toBe(0x03);
    expect(xlsx[3]).toBe(0x04);

    const zip = buildStoreZip([
      { path: 'index.json', data: new TextEncoder().encode('{"ok":true}') },
    ]);
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);

    // Independently parse local ZIP headers inside XLSX and verify XML workbook parts
    const xlsxDecoder = new TextDecoder();
    let offset = 0;
    const entries = new Map<string, string>();
    const view = new DataView(xlsx.buffer, xlsx.byteOffset, xlsx.byteLength);
    while (offset + 30 <= xlsx.byteLength && view.getUint32(offset, true) === 0x04034b50) {
      const compSize = view.getUint32(offset + 18, true);
      const nameLen = view.getUint16(offset + 26, true);
      const extraLen = view.getUint16(offset + 28, true);
      const nameStart = offset + 30;
      const fileName = xlsxDecoder.decode(xlsx.subarray(nameStart, nameStart + nameLen));
      const dataStart = nameStart + nameLen + extraLen;
      entries.set(fileName, xlsxDecoder.decode(xlsx.subarray(dataStart, dataStart + compSize)));
      offset = dataStart + compSize;
    }
    expect(entries.has('xl/workbook.xml')).toBe(true);
    expect(entries.has('xl/worksheets/sheet1.xml')).toBe(true);
    expect(entries.get('xl/worksheets/sheet1.xml')).toContain('Cement');
    expect(entries.get('xl/worksheets/sheet1.xml')).toContain('40000');
  });
});
