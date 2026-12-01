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
});
