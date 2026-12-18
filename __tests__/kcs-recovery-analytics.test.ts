import { describe, expect, it } from 'vitest';
import { extractRecoveryRowsInRange, RecoveryRowWithXayDate } from '../lib/rice-recovery/engine';
import {
  buildAnalyticsZaloSummary,
  buildKcsRecoveryAnalytics,
} from '../lib/rice-recovery/kcs-analytics';
import { buildAnalyticsExcelBuffer } from '../lib/rice-recovery/export-analytics-excel';

function makeRow(overrides: Partial<RecoveryRowWithXayDate> = {}): RecoveryRowWithXayDate {
  return {
    ksc: 'ĐẠT',
    ngayThang: '2026-12-15',
    xayDate: '2026-12-15',
    tenPhuongTien: 'NN 05',
    diemSay: 'LÒ SẤY CS1',
    nhaCungCap: 'SANG THẠNH HÓA',
    loaiLua: 'OM18',
    maLo: 'STH15122601',
    tyLeThuHoiLuaKho: 67.2,
    tlThuHoiDauVao: 66.5,
    tyLeNgotSauSay: 1.0,
    chenhLech: 500,
    diaDiemCan: 'THẠNH HÓA, LONG AN',
    sheetSource: 'LỨC 1',
    tongLuaKhoForWeight: 100000,
    canDauVaoForWeight: 101000,
    ...overrides,
  };
}

describe('KCS Recovery & Loss Analytics', () => {
  it('trích xuất đúng các lô theo khoảng ngày xay từ 4 sheet nguồn', () => {
    const khoSheets = {
      'LUA KHO': [
        ['MÃ LÔ', 'NHÂN VIÊN THU MUA', 'NHÀ CUNG CẤP', 'ĐỊA ĐIỂM CÂN', 'NGÀY XAY'],
        ['L1', 'ĐẠT', 'NCC A', 'VÙNG 1', '2026-12-10'],
        ['L2', 'NHÂN', 'NCC B', 'VÙNG 2', '2026-12-15'],
      ],
    };
    const xayLucSheets = {
      'LỨC 1': [
        ['NGÀY THÁNG', 'TÊN PHƯƠNG TIỆN', 'ĐIỂM SẤY', 'MÃ HIỆU', 'LOẠI LÚA', 'MÃ LÔ', 'CÂN ĐẦU VÀO', 'TỔNG LÚA KHÔ', 'TỶ LỆ THU HỒI LÚA KHÔ', 'TL THU HỒI ĐẦU VÀO', 'CHÊNH LỆCH'],
        ['2026-12-10', 'NN 01', 'CS1', 'NCC A', 'OM18', 'L1', 50000, 49500, 66.8, 66.0, 200],
        ['2026-12-15', 'NN 02', 'CS1', 'NCC B', 'OM18', 'L2', 80000, 79000, 63.2, 62.5, -500],
      ],
    };

    const ranged = extractRecoveryRowsInRange({
      khoSheets,
      xayLucSheets,
      dateFrom: '2026-12-14',
      dateTo: '2026-12-16',
    });
    expect(ranged.rows).toHaveLength(1);
    expect(ranged.rows[0].maLo).toBe('L2');
    expect(ranged.rows[0].ksc).toBe('NHÂN');

    const all = extractRecoveryRowsInRange({ khoSheets, xayLucSheets });
    expect(all.rows).toHaveLength(2);
  });

  it('tính trung bình trọng số theo KCS/NCC/Vùng và chấm đỏ lô thấp hơn chuẩn + TB giống', () => {
    const rows: RecoveryRowWithXayDate[] = [
      makeRow({
        ksc: 'ĐẠT',
        nhaCungCap: 'NCC TỐT',
        diaDiemCan: 'VÙNG LONG AN',
        maLo: 'L1',
        tyLeThuHoiLuaKho: 67.5,
        tongLuaKhoForWeight: 100000,
      }),
      makeRow({
        ksc: 'ĐẠT',
        nhaCungCap: 'NCC TỐT',
        diaDiemCan: 'VÙNG LONG AN',
        maLo: 'L2',
        tyLeThuHoiLuaKho: 66.5,
        tongLuaKhoForWeight: 100000,
      }),
      makeRow({
        ksc: 'MINH',
        nhaCungCap: 'NCC KÉM',
        diaDiemCan: 'VÙNG CÀ MAU',
        maLo: 'L3',
        tyLeThuHoiLuaKho: 62.5,
        tongLuaKhoForWeight: 100000,
      }),
    ];

    const res = buildKcsRecoveryAnalytics(rows, {
      thresholds: { OM18: 66, DEFAULT: 65 },
      dropBelowAvgPct: 1.5,
    });

    expect(res.summary.totalLots).toBe(3);
    expect(res.summary.badCount).toBe(1);
    expect(res.summary.goodCount).toBe(2);
    expect(res.summary.worstKcs?.groupKey).toBe('MINH');
    expect(res.summary.worstSupplier?.groupKey).toBe('NCC KÉM');
    expect(res.summary.worstRegion?.groupKey).toBe('VÙNG CÀ MAU');

    // MINH đứng đầu bảng xếp hạng (xấu nhất lên đầu)
    expect(res.byKcs[0].groupKey).toBe('MINH');
    expect(res.byKcs[0].status).toBe('bad');
    expect(res.byKcs[1].groupKey).toBe('ĐẠT');
    expect(res.byKcs[1].avgTyLeLuaKho).toBeCloseTo(67.0, 2);
    expect(res.byKcs[1].status).toBe('good');

    const zalo = buildAnalyticsZaloSummary(res, '01/12/2026 → 15/12/2026');
    expect(zalo).toContain('MINH');
    expect(zalo).toContain('NCC KÉM');
    expect(zalo).toContain('VÙNG CÀ MAU');
  });

  it('xuất được file Excel tổng hợp 5 sheet không lỗi', async () => {
    const res = buildKcsRecoveryAnalytics([makeRow()]);
    const buf = await buildAnalyticsExcelBuffer(res, 'Tháng 12/2026');
    expect(buf.byteLength).toBeGreaterThan(2000);
  });
});
