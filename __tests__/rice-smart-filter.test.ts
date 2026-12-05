import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseDryRiceWorkbook, parseFreshRiceWorkbook } from '../lib/rice-query/excel-parser';
import { executeRiceFilterPlan, parseRiceQueryRuleBased } from '../lib/rice-query/filter-engine';
import { buildFilteredRiceWorkbookBuffer } from '../lib/rice-query/export-filtered-excel';

const FRESH_FILE = path.join(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');
const DRY_FILE = path.join(process.cwd(), 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx');

describe('rice-smart-filter parser & engine', () => {
  it('chuyen cau hoi tieng Viet thanh bo loc Excel chuan xac', () => {
    const q1 = parseRiceQueryRuleBased('Lúa tươi hôm nay mã nào chưa được cân nhập sấy', {
      todayDmy: '05/12/2026',
    });
    expect(q1.dataset).toBe('fresh');
    expect(q1.dateMode).toBe('today');
    expect(q1.dryingStatus).toBe('not_weighed_drying');

    const q2 = parseRiceQueryRuleBased('Lúa khô ghe nào chờ TT hoặc đang về', {
      todayDmy: '05/12/2026',
    });
    expect(q2.dataset).toBe('dry');
    expect(q2.dryStatus).toBe('not_weighed_warehouse');
    expect(q2.paymentStatus).toBe('all');

    const q3 = parseRiceQueryRuleBased('Lúa tươi chưa thanh toán của Quân Hưng Hà tháng 11', {
      todayDmy: '05/12/2026',
      knownSuppliers: ['QUÂN HƯNG HÀ', 'ÚT BẮC HÒA'],
      knownBuyers: ['NHƠN', 'KHÁNH'],
    });
    expect(q3.dataset).toBe('fresh');
    expect(q3.paymentStatus).toBe('unpaid');
    expect(q3.supplierQuery).toBe('QUÂN HƯNG HÀ');
    expect(q3.dateMode).toBe('month');
    expect(q3.monthValue).toBe('11/2026');

    const q4 = parseRiceQueryRuleBased('Tìm ĐT8 tại Cơ Sở I chưa có giá', {
      todayDmy: '05/12/2026',
    });
    expect(q4.varietyQuery).toBe('ĐT8');
    expect(q4.facilityQuery).toBe('CƠ SỞ I');
    expect(q4.missingPriceOnly).toBe(true);
  });

  it('doc va loc chinh xac tren 2 file Excel thuc te cua Chon Chinh + xuat file Excel co SUM', async () => {
    expect(fs.existsSync(FRESH_FILE)).toBe(true);
    expect(fs.existsSync(DRY_FILE)).toBe(true);

    const freshParsed = parseFreshRiceWorkbook(fs.readFileSync(FRESH_FILE));
    const dryParsed = parseDryRiceWorkbook(fs.readFileSync(DRY_FILE));

    expect(freshParsed.rows.length).toBeGreaterThan(2500);
    expect(dryParsed.rows.length).toBe(423);
    expect(freshParsed.latestDate).toBe('24/11/2026');

    // 1. Lọc "hôm nay" (05/12/2026) trên file mẫu đến 24/11 -> trả 0 dòng và gợi ý ngày mới nhất 24/11/2026
    const todayPlan = parseRiceQueryRuleBased('Lúa tươi hôm nay mã nào chưa được cân nhập sấy', {
      todayDmy: '05/12/2026',
    });
    const todayResult = executeRiceFilterPlan(
      freshParsed.rows,
      dryParsed.rows,
      todayPlan,
      '05/12/2026'
    );
    expect(todayResult.rows).toHaveLength(0);
    expect(todayResult.fallbackLatestDateHint).toBe('24/11/2026');

    // 2. Lọc đúng ngày 24/11/2026 chưa cân nhập sấy -> thấy đúng các lô 24/11/2026 đang chờ cân sấy
    const date24Plan = parseRiceQueryRuleBased('Lúa tươi 24/11/2026 mã nào chưa được cân nhập sấy', {
      todayDmy: '05/12/2026',
    });
    const res24 = executeRiceFilterPlan(
      freshParsed.rows,
      dryParsed.rows,
      date24Plan,
      '05/12/2026'
    );
    expect(res24.rows.length).toBeGreaterThan(0);
    expect(res24.rows.every((r) => r.ngayCan === '24/11/2026' && r.isNotWeighedDrying)).toBe(true);
    expect(res24.rows.some((r) => r.maLo === 'QHH24112601')).toBe(true);
    expect(res24.totals.totalSoLuongKg).toBe(
      res24.rows.reduce((sum, r) => sum + r.soLuongKg, 0)
    );

    // 3. Lọc Lúa Khô ghe chưa về chờ TT hoặc đang về
    const dryPlan = parseRiceQueryRuleBased('Lúa khô ghe nào chờ TT hoặc đang về', {
      todayDmy: '05/12/2026',
    });
    const dryWaitingRes = executeRiceFilterPlan(
      freshParsed.rows,
      dryParsed.rows,
      dryPlan,
      '05/12/2026'
    );
    expect(dryWaitingRes.rows.length).toBeGreaterThan(0);
    expect(dryWaitingRes.rows.every((r) => r.source === 'dry' && r.isNotWeighedWarehouse)).toBe(true);
    expect(dryWaitingRes.rows.some((r) => r.maLo === 'QTH24112601')).toBe(true);
    expect(dryWaitingRes.rows.some((r) => r.maLo === 'SATH24112601')).toBe(true);

    // 4. Xuất file Excel từ kết quả lọc -> có công thức SUM ở dòng 2 và đủ số dòng dữ liệu
    const outBuf = await buildFilteredRiceWorkbookBuffer(res24, 'Lúa tươi 24/11/2026 chưa cân nhập sấy');
    const outWb = new ExcelJS.Workbook();
    await outWb.xlsx.load(outBuf);
    const outWs = outWb.getWorksheet('KET QUA LOC');
    expect(outWs).toBeDefined();
    expect(outWs?.getCell('J2').value).toMatchObject({
      formula: expect.stringContaining('SUM(J4:J'),
    });
    expect(outWs?.actualRowCount).toBe(3 + res24.rows.length);
  });
});
