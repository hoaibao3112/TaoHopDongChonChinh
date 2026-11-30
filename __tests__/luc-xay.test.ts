import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import {
  aggregateDailyReport,
  aggregateMonthlyReport,
  parseExcelDateToIso,
  parseLucXayWorkbooks,
} from '../lib/luc-xay/parser';
import { buildLucXayExcelBuffer } from '../lib/luc-xay/export-excel';

describe('Báo Cáo Lức Xay (Lức 1, Lức 2 & Lức NSX)', () => {
  it('chuyển đổi chuẩn xác serial Excel và chuỗi ngày DD/MM/YYYY sang YYYY-MM-DD', () => {
    expect(parseExcelDateToIso(46327)).toBe('2026-11-01');
    expect(parseExcelDateToIso(46335)).toBe('2026-11-09');
    expect(parseExcelDateToIso('09/11/2026')).toBe('2026-11-09');
    expect(parseExcelDateToIso('2026-11-01')).toBe('2026-11-01');
  });

  it('đọc chuẩn xác 2 file Excel thực tế và khớp số liệu ngày 09/11/2026 trên Zalo', async () => {
    const f1Path = path.join(process.cwd(), '1. FILE XAY_LUC 1 2_ 2026.xlsx');
    const f2Path = path.join(process.cwd(), '1. XAY NONG SAN XANH_2026.xlsx');

    if (!fs.existsSync(f1Path) || !fs.existsSync(f2Path)) {
      return;
    }

    const luc12Buffer = fs.readFileSync(f1Path);
    const nsxBuffer = fs.readFileSync(f2Path);

    const parsed = parseLucXayWorkbooks({ luc12Buffer, nsxBuffer });
    expect(parsed.rows.length).toBeGreaterThan(100);
    expect(parsed.fileSummary.luc1Rows).toBeGreaterThan(0);
    expect(parsed.fileSummary.luc2Rows).toBeGreaterThan(0);
    expect(parsed.fileSummary.lucNsxRows).toBeGreaterThan(0);

    // Kiểm tra ngày 09/11/2026 theo mốc Ngày Xay (khớp ảnh Zalo LỨC 2: 135.037 / 103.714 / 31.323)
    const daily09 = aggregateDailyReport(parsed.rows, '2026-11-09');
    expect(Math.round(daily09.machines.luc_2.tongLuaKhoKg)).toBe(135037);
    expect(Math.round(daily09.machines.luc_2.gaoSayKg)).toBe(103714);
    expect(Math.round(daily09.machines.luc_2.trauThuKg)).toBe(31323);
    expect(Math.abs(daily09.machines.luc_2.balanceDiffKg)).toBeLessThan(1.5);

    // Kiểm tra tổng hợp tháng 11/2026
    const monthly11 = aggregateMonthlyReport(parsed.rows, '2026-11');
    expect(monthly11.combined.rowCount).toBeGreaterThan(0);
    expect(monthly11.dailyBreakdown.length).toBeGreaterThan(0);

    // Kiểm tra xuất Excel 2 sheet
    const excelBuf = await buildLucXayExcelBuffer({
      mode: 'daily',
      key: '2026-11-09',
      rows: parsed.rows,
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(excelBuf) as unknown as ArrayBuffer);
    expect(wb.getWorksheet('Tong_Hop_Luc_Xay')).toBeDefined();
    expect(wb.getWorksheet('Chi_Tiet_Me_Xay')).toBeDefined();
  });
});
