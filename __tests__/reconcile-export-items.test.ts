import { describe, expect, it } from 'vitest';
import { buildReconciledExportItems } from '../lib/rice-payroll/reconcile-export-items';
import { RiceBatch } from '../lib/rice-payroll/types';

function makeBatch(id: string, date: string, tons: number): RiceBatch {
  return {
    id,
    weighDate: date,
    purchaser: 'NHÂN',
    customerName: 'KHÁCH TEST',
    vehicleName: 'GHE TEST',
    riceType: 'OM18',
    freshWeightKg: tons * 1000,
    freshBoVehicle: '',
    dryDate: date,
    dryFacility: 'CƠ SỞ I',
    dryWeightKg: tons * 1000,
    roundedTons: tons,
    dischargeDate: date,
    dryVehicle: '',
  };
}

describe('buildReconciledExportItems', () => {
  it('đồng bộ đúng Có Trở / Không Trở theo bảng lương trên web (vd: 24/11 = 0/391, 25/11 = 101/251)', () => {
    const batches: RiceBatch[] = [
      makeBatch('b1', '24/11/2026', 200),
      makeBatch('b2', '24/11/2026', 191),
      makeBatch('b3', '25/11/2026', 101),
      makeBatch('b4', '25/11/2026', 150),
      makeBatch('b5', '25/11/2026', 101),
    ];

    const rows = [
      { date: '24/11/2026', tonsCoTro: 0, tonsKhongTro: 391, priceCoTro: 20000, priceKhongTro: 16000 },
      { date: '25/11/2026', tonsCoTro: 101, tonsKhongTro: 251, priceCoTro: 20000, priceKhongTro: 16000 },
    ];

    const items = buildReconciledExportItems(batches, rows, {}, 'CS1', 20000, 16000);

    const coTons = items.filter((x) => x.isCoTro).reduce((s, x) => s + x.roundedTons, 0);
    const khongTons = items.filter((x) => !x.isCoTro).reduce((s, x) => s + x.roundedTons, 0);
    const totalMoney = items.reduce((s, x) => s + x.roundedTons * x.unitPrice, 0);

    expect(coTons).toBe(101);
    expect(khongTons).toBe(391 + 251); // 642
    expect(totalMoney).toBe(101 * 20000 + 642 * 16000);
  });

  it('tự tách mẻ ranh giới nếu số tấn Có Trở không khớp tổng nguyên của các mẻ', () => {
    const batches: RiceBatch[] = [
      makeBatch('b1', '26/11/2026', 100),
      makeBatch('b2', '26/11/2026', 100),
    ];
    const rows = [
      { date: '26/11/2026', tonsCoTro: 60, tonsKhongTro: 140, priceCoTro: 20000, priceKhongTro: 16000 },
    ];

    const items = buildReconciledExportItems(batches, rows, {}, 'CS1', 20000, 16000);
    const coTons = items.filter((x) => x.isCoTro).reduce((s, x) => s + x.roundedTons, 0);
    const khongTons = items.filter((x) => !x.isCoTro).reduce((s, x) => s + x.roundedTons, 0);

    expect(coTons).toBe(60);
    expect(khongTons).toBe(140);
  });

  it('giữ đủ tiền cho ngày chỉ nhập tay trên bảng lương mà không có mẻ trong file master', () => {
    const batches: RiceBatch[] = [makeBatch('b1', '24/11/2026', 100)];
    const rows = [
      { date: '24/11/2026', tonsCoTro: 100, tonsKhongTro: 0, priceCoTro: 20000, priceKhongTro: 16000 },
      { date: '27/11/2026', tonsCoTro: 50, tonsKhongTro: 80, priceCoTro: 20000, priceKhongTro: 16000 },
    ];

    const items = buildReconciledExportItems(batches, rows, {}, 'CS1', 20000, 16000);
    const totalMoney = items.reduce((s, x) => s + x.roundedTons * x.unitPrice, 0);
    expect(totalMoney).toBe(150 * 20000 + 80 * 16000);
  });

  it('bù hoặc cắt chênh lệch khi tổng tấn batch khác tổng tấn nhập trên bảng lương', () => {
    // Trường hợp batch ít hơn bảng lương (100 < 150) và batch nhiều hơn bảng lương (300 > 120)
    const batches: RiceBatch[] = [
      makeBatch('b1', '24/11/2026', 100),
      makeBatch('b2', '25/11/2026', 200),
      makeBatch('b3', '25/11/2026', 100),
    ];
    const rows = [
      { date: '24/11/2026', tonsCoTro: 150, tonsKhongTro: 0, priceCoTro: 20000, priceKhongTro: 16000 },
      { date: '25/11/2026', tonsCoTro: 20, tonsKhongTro: 100, priceCoTro: 20000, priceKhongTro: 16000 },
    ];

    const items = buildReconciledExportItems(batches, rows, {}, 'CS1', 20000, 16000);
    const coTons = items.filter((x) => x.isCoTro).reduce((s, x) => s + x.roundedTons, 0);
    const khongTons = items.filter((x) => !x.isCoTro).reduce((s, x) => s + x.roundedTons, 0);
    const totalMoney = items.reduce((s, x) => s + x.roundedTons * x.unitPrice, 0);

    expect(coTons).toBe(170);
    expect(khongTons).toBe(100);
    expect(totalMoney).toBe(170 * 20000 + 100 * 16000);
  });

  it('hỗ trợ chính xác số tấn thập phân khi đối chiếu tập con', () => {
    const batches: RiceBatch[] = [
      makeBatch('b1', '28/11/2026', 12.5),
      makeBatch('b2', '28/11/2026', 17.5),
    ];
    const rows = [
      { date: '28/11/2026', tonsCoTro: 12.5, tonsKhongTro: 17.5, priceCoTro: 20000, priceKhongTro: 16000 },
    ];

    const items = buildReconciledExportItems(batches, rows, {}, 'CS1', 20000, 16000);
    const totalMoney = items.reduce((s, x) => s + x.roundedTons * x.unitPrice, 0);
    expect(totalMoney).toBe(12.5 * 20000 + 17.5 * 16000);
  });
});
