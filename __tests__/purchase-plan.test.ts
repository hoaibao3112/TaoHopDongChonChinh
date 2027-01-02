import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import {
  buildPurchasePlanMonth,
  buildPurchasePlanRowKey,
  DEFAULT_RICE_THRESHOLDS,
  formatThresholdLabels,
  getThresholdColorLevel,
  parseContractRowsForCalendar,
} from '../lib/purchase-plan/calendar-parser';
import { ParsedContractRow } from '../lib/rice-stats/contract-stats-parser';

describe('purchase-plan calendar parser & thresholds', () => {
  it('applies exact color thresholds for dry rice (800/1000) and fresh rice (500/999 -> red at >=1000)', () => {
    const t = DEFAULT_RICE_THRESHOLDS;
    expect(getThresholdColorLevel(0, t.dryGreenMaxTons, t.dryYellowMaxTons)).toBe('empty');
    expect(getThresholdColorLevel(800, t.dryGreenMaxTons, t.dryYellowMaxTons)).toBe('green');
    expect(getThresholdColorLevel(801, t.dryGreenMaxTons, t.dryYellowMaxTons)).toBe('yellow');
    expect(getThresholdColorLevel(1000, t.dryGreenMaxTons, t.dryYellowMaxTons)).toBe('yellow');
    expect(getThresholdColorLevel(1001, t.dryGreenMaxTons, t.dryYellowMaxTons)).toBe('red');

    expect(getThresholdColorLevel(0, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('empty');
    expect(getThresholdColorLevel(500, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('green');
    expect(getThresholdColorLevel(501, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('yellow');
    expect(getThresholdColorLevel(770, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('yellow');
    expect(getThresholdColorLevel(820, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('yellow');
    expect(getThresholdColorLevel(995, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('yellow');
    expect(getThresholdColorLevel(999, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('yellow');
    expect(getThresholdColorLevel(1000, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('red');

    expect(formatThresholdLabels(t.dryGreenMaxTons, t.dryYellowMaxTons)).toEqual({
      greenRange: '0–800T',
      yellowRange: '801–1000T',
      redRange: '>1000T',
    });
    expect(formatThresholdLabels(t.freshGreenMaxTons, t.freshYellowMaxTons)).toEqual({
      greenRange: '0–500T',
      yellowRange: '501–999T',
      redRange: '≥1000T',
    });
  });

  it('splits monthly calendar day cells into dry and fresh frames', () => {
    const rows: ParsedContractRow[] = [
      {
        kcs: 'NHÂN',
        signDate: '01/12/2026',
        signMonthKey: '12/2026',
        contractNo: '01/HT',
        priceType: 'CỐ ĐỊNH',
        supplier: 'CÔNG LONG ĐỊNH',
        riceForm: 'LÚA KHÔ',
        variety: 'OM18',
        expectedDate: '08/12/2026',
        expectedMonthKey: '12/2026',
        expectedTs: Date.UTC(2026, 11, 8),
        contractKg: 850000,
        unitPrice: 8600,
        contractAmount: 7310000000,
        deposit: 0,
        depositBank: '-',
        depositDeducted: 0,
        depositRemaining: 0,
        receivedKg: 0,
        remainingKg: 850000,
        status: 'MỚI',
      },
      {
        kcs: 'KHÁNH',
        signDate: '02/12/2026',
        signMonthKey: '12/2026',
        contractNo: '02/HT',
        priceType: 'CỐ ĐỊNH',
        supplier: 'THÊM VĨNH ĐẠI',
        riceForm: 'LÚA TƯƠI',
        variety: 'OM18',
        expectedDate: '08/12/2026',
        expectedMonthKey: '12/2026',
        expectedTs: Date.UTC(2026, 11, 8),
        contractKg: 450000,
        unitPrice: 7500,
        contractAmount: 3375000000,
        deposit: 0,
        depositBank: '-',
        depositDeducted: 0,
        depositRemaining: 0,
        receivedKg: 0,
        remainingKg: 450000,
        status: 'MỚI',
      },
    ];

    const summary = buildPurchasePlanMonth(rows, '12/2026', false);
    expect(summary.days).toHaveLength(31);
    const day8 = summary.days.find((d) => d.dayNumber === 8);
    expect(day8?.dry.totalTons).toBe(850);
    expect(day8?.dry.contractsCount).toBe(1);
    expect(day8?.fresh.totalTons).toBe(450);
    expect(day8?.fresh.contractsCount).toBe(1);
    expect(day8?.totalTons).toBe(1300);
  });

  it('parses real HỢP ĐỒNG LÚA NĂM 2026.xlsx if present', () => {
    const filePath = path.join(process.cwd(), 'HỢP ĐỒNG LÚA NĂM 2026.xlsx');
    if (!fs.existsSync(filePath)) return;

    const rows = parseContractRowsForCalendar(fs.readFileSync(filePath));
    expect(rows.length).toBeGreaterThan(100);
    const dec = buildPurchasePlanMonth(rows, '12/2026', false);
    expect(dec.days).toHaveLength(31);
    expect(dec.totalTons).toBeGreaterThan(0);
  });

  it('skips small leftover (<50%) of partially received ĐANG NHẬN contracts, keeps major remaining, and excludes HẾT HĐ', () => {
    const rows: ParsedContractRow[] = [
      {
        kcs: 'NHÂN',
        signDate: '04/12/2026',
        signMonthKey: '12/2026',
        contractNo: '02/HT',
        priceType: 'CỐ ĐỊNH',
        supplier: 'HẢI GIỒNG RIỀNG',
        riceForm: 'LÚA KHÔ',
        variety: 'OM18',
        expectedDate: '10/12/2026',
        expectedMonthKey: '12/2026',
        expectedTs: Date.UTC(2026, 11, 10),
        contractKg: 150000,
        unitPrice: 8630,
        contractAmount: 1294500000,
        deposit: 0,
        depositBank: '-',
        depositDeducted: 0,
        depositRemaining: 0,
        receivedKg: 140000,
        remainingKg: 10000,
        status: 'ĐANG NHẬN',
      },
      {
        kcs: 'MINH',
        signDate: '04/12/2026',
        signMonthKey: '12/2026',
        contractNo: '03/HT',
        priceType: 'CỐ ĐỊNH',
        supplier: 'KHÁCH CÒN NHIỀU',
        riceForm: 'LÚA KHÔ',
        variety: 'OM18',
        expectedDate: '10/12/2026',
        expectedMonthKey: '12/2026',
        expectedTs: Date.UTC(2026, 11, 10),
        contractKg: 200000,
        unitPrice: 8600,
        contractAmount: 1720000000,
        deposit: 0,
        depositBank: '-',
        depositDeducted: 0,
        depositRemaining: 0,
        receivedKg: 30000,
        remainingKg: 170000,
        status: 'ĐANG NHẬN',
      },
      {
        kcs: 'THỨC',
        signDate: '01/12/2026',
        signMonthKey: '12/2026',
        contractNo: '01/HT',
        priceType: 'CỐ ĐỊNH',
        supplier: 'HĐ ĐÃ XONG',
        riceForm: 'LÚA KHÔ',
        variety: 'OM18',
        expectedDate: '10/12/2026',
        expectedMonthKey: '12/2026',
        expectedTs: Date.UTC(2026, 11, 10),
        contractKg: 150000,
        unitPrice: 8600,
        contractAmount: 1290000000,
        deposit: 0,
        depositBank: '-',
        depositDeducted: 0,
        depositRemaining: 0,
        receivedKg: 150000,
        remainingKg: 0,
        status: 'HẾT HĐ',
      },
    ];

    const summary = buildPurchasePlanMonth(rows, '12/2026', true);
    const day10 = summary.days.find((d) => d.dayNumber === 10);
    expect(day10?.dry.contractsCount).toBe(1);
    expect(day10?.dry.totalKg).toBe(170000);
    expect(day10?.totalKg).toBe(170000);
  });

  it('auto-offsets prior excess across days & month boundary and supports manual web adjustments', () => {
    const rows: ParsedContractRow[] = [
      // Ngày 28/12 nhận dư +130T (-130.000 còn lại)
      {
        rowIndex: 10,
        kcs: 'MINH',
        signDate: '20/12/2026',
        signMonthKey: '12/2026',
        contractNo: '01/TĐ',
        priceType: 'CỐ ĐỊNH',
        supplier: 'ANH A',
        riceForm: 'LÚA TƯƠI',
        variety: 'OM18',
        expectedDate: '28/12/2026',
        expectedMonthKey: '12/2026',
        expectedTs: Date.UTC(2026, 11, 28),
        deductDate: '28/12/2026',
        contractKg: 100000,
        unitPrice: 7000,
        contractAmount: 700000000,
        deposit: 0,
        depositBank: '-',
        depositDeducted: 0,
        depositRemaining: 0,
        receivedKg: 230000,
        remainingKg: -130000,
        signedRemainingKg: -130000,
        status: 'ĐANG NHẬN',
      },
      // Ngày 29/12 kế hoạch 100T -> tự cấn trừ hết còn 0T (dư 30T qua 31/12)
      {
        rowIndex: 11,
        kcs: 'MINH',
        signDate: '20/12/2026',
        signMonthKey: '12/2026',
        contractNo: '01/TĐ',
        priceType: 'CỐ ĐỊNH',
        supplier: 'ANH A',
        riceForm: 'LÚA TƯƠI',
        variety: 'OM18',
        expectedDate: '29/12/2026',
        expectedMonthKey: '12/2026',
        expectedTs: Date.UTC(2026, 11, 29),
        contractKg: 100000,
        unitPrice: 7000,
        contractAmount: 700000000,
        deposit: 0,
        depositBank: '-',
        depositDeducted: 0,
        depositRemaining: 0,
        receivedKg: 0,
        remainingKg: 100000,
        signedRemainingKg: 100000,
        status: 'ĐANG NHẬN',
      },
      // Ngày 31/12 kế hoạch 20T -> trừ 20T từ phần dư 30T -> còn 0T, dư 10T chảy sang 02/01/2027!
      {
        rowIndex: 12,
        kcs: 'MINH',
        signDate: '20/12/2026',
        signMonthKey: '12/2026',
        contractNo: '01/TĐ',
        priceType: 'CỐ ĐỊNH',
        supplier: 'ANH A',
        riceForm: 'LÚA TƯƠI',
        variety: 'OM18',
        expectedDate: '31/12/2026',
        expectedMonthKey: '12/2026',
        expectedTs: Date.UTC(2026, 11, 31),
        contractKg: 20000,
        unitPrice: 7000,
        contractAmount: 140000000,
        deposit: 0,
        depositBank: '-',
        depositDeducted: 0,
        depositRemaining: 0,
        receivedKg: 0,
        remainingKg: 20000,
        signedRemainingKg: 20000,
        status: 'ĐANG NHẬN',
      },
      // Ngày 02/01/2027: 50T -> trừ tiếp 10T dư từ tháng 12 -> còn 40T
      {
        rowIndex: 13,
        kcs: 'MINH',
        signDate: '20/12/2026',
        signMonthKey: '12/2026',
        contractNo: '01/TĐ',
        priceType: 'CỐ ĐỊNH',
        supplier: 'ANH A',
        riceForm: 'LÚA TƯƠI',
        variety: 'OM18',
        expectedDate: '02/01/2027',
        expectedMonthKey: '01/2027',
        expectedTs: Date.UTC(2027, 0, 2),
        contractKg: 50000,
        unitPrice: 7000,
        contractAmount: 350000000,
        deposit: 0,
        depositBank: '-',
        depositDeducted: 0,
        depositRemaining: 0,
        receivedKg: 0,
        remainingKg: 50000,
        signedRemainingKg: 50000,
        status: 'ĐANG NHẬN',
      },
      // NCC khác ngày 29/12: nhận sớm 1 phần ngày 28/12 (40T/100T) -> còn 60T
      {
        rowIndex: 14,
        kcs: 'THUẬN',
        signDate: '20/12/2026',
        signMonthKey: '12/2026',
        contractNo: '02/TĐ',
        priceType: 'CỐ ĐỊNH',
        supplier: 'CHỊ B',
        riceForm: 'LÚA TƯƠI',
        variety: 'ST24',
        expectedDate: '29/12/2026',
        expectedMonthKey: '12/2026',
        expectedTs: Date.UTC(2026, 11, 29),
        deductDate: '28/12/2026',
        contractKg: 100000,
        unitPrice: 8000,
        contractAmount: 800000000,
        deposit: 0,
        depositBank: '-',
        depositDeducted: 0,
        depositRemaining: 0,
        receivedKg: 40000,
        remainingKg: 60000,
        signedRemainingKg: 60000,
        status: 'ĐANG NHẬN',
      },
    ];

    const decSummary = buildPurchasePlanMonth(rows, '12/2026', true);
    const dec29 = decSummary.days.find((d) => d.dayNumber === 29);
    const dec31 = decSummary.days.find((d) => d.dayNumber === 31);
    expect(dec29?.fresh.totalKg).toBe(60000);
    expect(dec29?.fresh.contractsCount).toBe(1);
    expect(dec29?.fresh.entries.find((e) => e.row.rowIndex === 11)?.finalPlanKg).toBe(0);
    expect(dec31?.fresh.totalKg).toBe(0);

    // Xuyên tháng: tháng 01/2027 tự trừ tiếp 10T dư từ tháng 12 -> còn 40T
    const janSummary = buildPurchasePlanMonth(rows, '01/2027', true);
    const jan2 = janSummary.days.find((d) => d.dayNumber === 2);
    expect(jan2?.fresh.totalKg).toBe(40000);
    expect(jan2?.fresh.totalAmountVnd).toBe(280000000);

    // Điều chỉnh tay trên web cho CHỊ B: trừ thêm 15T -> còn 45T, rồi tích bỏ -> 0T
    const chiBKey = buildPurchasePlanRowKey(rows[4]);
    const reducedDec = buildPurchasePlanMonth(rows, '12/2026', true, {
      rowAdjustments: { [chiBKey]: { earlyReceivedKg: 15000 } },
    });
    expect(reducedDec.days.find((d) => d.dayNumber === 29)?.fresh.totalKg).toBe(45000);

    const excludedDec = buildPurchasePlanMonth(rows, '12/2026', true, {
      rowAdjustments: { [chiBKey]: { excluded: true } },
    });
    expect(excludedDec.days.find((d) => d.dayNumber === 29)?.fresh.totalKg).toBe(0);
    expect(excludedDec.days.find((d) => d.dayNumber === 29)?.fresh.entries.find((e) => e.rowKey === chiBKey)?.manualExcluded).toBe(true);
  });

  it('rounds all tonnage outputs (totalTons, dryTotalTons, freshTotalTons) to whole integers without decimal places', () => {
    const rows: ParsedContractRow[] = [
      {
        rowIndex: 1,
        kcs: 'ĐẠT',
        signDate: '20/12/2026',
        signMonthKey: '12/2026',
        contractNo: '09/TĐ',
        priceType: 'CỐ ĐỊNH',
        supplier: 'LÀM TRÒN KG',
        riceForm: 'LÚA TƯƠI',
        variety: 'OM18',
        expectedDate: '29/12/2026',
        expectedMonthKey: '12/2026',
        expectedTs: Date.UTC(2026, 11, 29),
        contractKg: 489531,
        unitPrice: 7000,
        contractAmount: 3426717000,
        deposit: 0,
        depositBank: '-',
        depositDeducted: 0,
        depositRemaining: 0,
        receivedKg: 0,
        remainingKg: 489531,
        signedRemainingKg: 489531,
        status: 'MỚI',
      },
      {
        rowIndex: 2,
        kcs: 'ĐẠT',
        signDate: '20/12/2026',
        signMonthKey: '12/2026',
        contractNo: '10/TĐ',
        priceType: 'CỐ ĐỊNH',
        supplier: 'LÀM TRÒN KHÔ',
        riceForm: 'LÚA KHÔ',
        variety: 'OM18',
        expectedDate: '29/12/2026',
        expectedMonthKey: '12/2026',
        expectedTs: Date.UTC(2026, 11, 29),
        contractKg: 50200,
        unitPrice: 8000,
        contractAmount: 401600000,
        deposit: 0,
        depositBank: '-',
        depositDeducted: 0,
        depositRemaining: 0,
        receivedKg: 0,
        remainingKg: 50200,
        signedRemainingKg: 50200,
        status: 'MỚI',
      },
    ];

    const summary = buildPurchasePlanMonth(rows, '12/2026', true);
    const day29 = summary.days.find((d) => d.dayNumber === 29);
    expect(day29?.fresh.totalKg).toBe(490000);
    expect(day29?.dry.totalKg).toBe(50000);
    expect(day29?.totalKg).toBe(540000);
    expect(day29?.fresh.totalTons).toBe(490);
    expect(day29?.dry.totalTons).toBe(50);
    expect(day29?.totalTons).toBe(540);
    expect(summary.freshTotalTons).toBe(490);
    expect(summary.dryTotalTons).toBe(50);
    expect(summary.totalTons).toBe(540);
  });
});
