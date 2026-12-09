import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import {
  buildPurchasePlanMonth,
  DEFAULT_RICE_THRESHOLDS,
  getThresholdColorLevel,
  parseContractRowsForCalendar,
} from '../lib/purchase-plan/calendar-parser';
import { ParsedContractRow } from '../lib/rice-stats/contract-stats-parser';

describe('purchase-plan calendar parser & thresholds', () => {
  it('applies exact color thresholds for dry rice (800/1000) and fresh rice (500/700)', () => {
    const t = DEFAULT_RICE_THRESHOLDS;
    expect(getThresholdColorLevel(0, t.dryGreenMaxTons, t.dryYellowMaxTons)).toBe('empty');
    expect(getThresholdColorLevel(800, t.dryGreenMaxTons, t.dryYellowMaxTons)).toBe('green');
    expect(getThresholdColorLevel(801, t.dryGreenMaxTons, t.dryYellowMaxTons)).toBe('yellow');
    expect(getThresholdColorLevel(1000, t.dryGreenMaxTons, t.dryYellowMaxTons)).toBe('yellow');
    expect(getThresholdColorLevel(1001, t.dryGreenMaxTons, t.dryYellowMaxTons)).toBe('red');

    expect(getThresholdColorLevel(0, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('empty');
    expect(getThresholdColorLevel(500, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('green');
    expect(getThresholdColorLevel(501, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('yellow');
    expect(getThresholdColorLevel(700, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('yellow');
    expect(getThresholdColorLevel(701, t.freshGreenMaxTons, t.freshYellowMaxTons)).toBe('red');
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
});
