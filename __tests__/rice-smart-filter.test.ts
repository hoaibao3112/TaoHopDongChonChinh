import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseDryRiceWorkbook, parseFreshRiceWorkbook } from '../lib/rice-query/excel-parser';
import { executeRiceFilterPlan, parseRiceQueryRuleBased } from '../lib/rice-query/filter-engine';
import { buildFilteredRiceWorkbookBuffer } from '../lib/rice-query/export-filtered-excel';
import { buildRiceFilterZaloSummary } from '../lib/rice-query/zalo-summary';
import type { RiceQueryRow } from '../lib/rice-query/types';

const FRESH_FILE = path.join(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');
const DRY_FILE = path.join(process.cwd(), 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx');

const HAS_RICE_FILTER_REAL_FILES = fs.existsSync(FRESH_FILE) && fs.existsSync(DRY_FILE);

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

    const q5 = parseRiceQueryRuleBased('Hôm nay OM18 có về không bao nhiêu tấn', {
      todayDmy: '05/12/2026',
    });
    expect(q5.dataset).toBe('both');
    expect(q5.dateMode).toBe('today');
    expect(q5.varietyQuery).toBe('OM18');
    expect(q5.dryStatus).toBe('all');
    expect(q5.intentType).toBe('availability');

    const q6 = parseRiceQueryRuleBased('Tuần này lúa Nếp có về không mấy tấn', {
      todayDmy: '05/12/2026',
    });
    expect(q6.dateMode).toBe('this_week');
    expect(q6.varietyQuery).toBe('NẾP');
    expect(q6.intentType).toBe('availability');
  });

  it.skipIf(!HAS_RICE_FILTER_REAL_FILES)('doc va loc chinh xac tren 2 file Excel thuc te cua Chon Chinh + kiem tra co ve / so tan + xuat Excel', async () => {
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

    // 5. Hỏi loại lúa OM18 ngày 24/11/2026 có về không bao nhiêu tấn
    const om18Plan = parseRiceQueryRuleBased('24/11/2026 OM18 có về không bao nhiêu tấn', {
      todayDmy: '05/12/2026',
    });
    const om18Res = executeRiceFilterPlan(
      freshParsed.rows,
      dryParsed.rows,
      om18Plan,
      '05/12/2026'
    );
    expect(om18Res.availabilitySummary.isAvailabilityCheck).toBe(true);
    expect(om18Res.availabilitySummary.hasStock).toBe(true);
    expect(om18Res.availabilitySummary.totalKg).toBeGreaterThan(200000);
    expect(om18Res.availabilitySummary.totalTons).toBeGreaterThan(200);

    // 6. Hỏi ST25 hôm nay (không có ngày 05/12) -> tự gợi ý ngày gần nhất có ST25 về
    const st25TodayPlan = parseRiceQueryRuleBased('Hôm nay ST25 có về không bao nhiêu tấn', {
      todayDmy: '05/12/2026',
    });
    const st25Res = executeRiceFilterPlan(
      freshParsed.rows,
      dryParsed.rows,
      st25TodayPlan,
      '05/12/2026'
    );
    expect(st25Res.availabilitySummary.hasStock).toBe(false);
    expect(st25Res.availabilitySummary.lastMatchingDate).not.toBeNull();
    expect(st25Res.availabilitySummary.lastMatchingDate?.totalTons).toBeGreaterThan(0);
  });

  it('hỗ trợ khoảng ngày từ...đến..., lọc nhiều giống lúa, ngưỡng trọng lượng/hao hụt, Pivot đa chiều, Radar cảnh báo & Zalo summary', async () => {
    const makeRow = (id: string, over: Partial<RiceQueryRow>): RiceQueryRow => ({
      id,
      source: 'fresh',
      rowNumber: Number(id.replace(/\D/g, '')) || 1,
      soHd: '01',
      ngayCan: '12/12/2026',
      dateTs: Date.UTC(2026, 11, 12),
      monthKey: '12/2026',
      nhanVienThuMua: 'NHƠN',
      nhaCungCap: 'QUÂN HƯNG HÀ',
      phuongTien: '63C-15877',
      loaiLua: 'OM18',
      loaiLuaChuan: 'OM18',
      maLo: `L-${id}`,
      soLuongKg: 35000,
      donGia: 7000,
      thanhTien: 245000000,
      truCoc: 0,
      tamUng: 0,
      thanhToan: 245000000,
      nganHang: 'MBBANK',
      ngayThanhToan: '13/12/2026',
      ngayNhap: '12/12/2026',
      noiNhapHoacKho: 'CƠ SỞ I',
      trangThai: 'ĐÃ CÂN SẤY',
      canThucTeKg: 34000,
      haoHutKg: 1000,
      haoHutPct: 2.86,
      luaKhoSauSayKg: 30000,
      ngayXay: '',
      diaDiemCan: 'ĐỒNG THÁP',
      doiNhapCty: 'ĐỨC',
      ghiChu: '',
      isNotWeighedDrying: false,
      isWaitingIntakeDrying: false,
      isPtNotArrived: false,
      isWaitingNsx: false,
      isNotWeighedWarehouse: false,
      isUnpaid: false,
      isMilled: false,
      ...over,
    });

    // 1. Parse khoảng ngày + nhiều giống lúa + trọng lượng + hao hụt
    const rangePlan = parseRiceQueryRuleBased(
      'Lúa tươi từ 01/12 đến 15/12 OM18 và ĐT8 trên 30 tấn hao hụt trên 2.5%',
      { todayDmy: '16/12/2026' }
    );
    expect(rangePlan.dateMode).toBe('date_range');
    expect(rangePlan.dateValue).toBe('01/12/2026');
    expect(rangePlan.dateEndValue).toBe('15/12/2026');
    expect(rangePlan.varieties).toEqual(['OM18', 'ĐT8']);
    expect(rangePlan.minWeightKg).toBe(30000);
    expect(rangePlan.minHaoHutPct).toBe(2.5);

    const rows: RiceQueryRow[] = [
      makeRow('1', { loaiLuaChuan: 'OM18', soLuongKg: 35000, haoHutPct: 3.5 }),
      makeRow('2', {
        loaiLua: 'ĐÀI THƠM 8',
        loaiLuaChuan: 'ĐT8',
        soLuongKg: 32000,
        haoHutPct: 2.8,
        nganHang: 'CHƯA TT',
        isUnpaid: true,
        donGia: 0,
        thanhTien: 0,
        thanhToan: 190000000,
      }),
      makeRow('3', { loaiLua: 'ST25', loaiLuaChuan: 'ST25', soLuongKg: 40000, haoHutPct: 4.0 }), // sai giống
      makeRow('4', {
        loaiLuaChuan: 'OM18',
        soLuongKg: 25000, // dưới 30 tấn
        haoHutPct: 3.2,
      }),
      makeRow('5', {
        // trùng phiếu với dòng 1 (cùng ngayCan, maLo/xe, soLuongKg)
        loaiLuaChuan: 'OM18',
        maLo: 'L-1',
        soLuongKg: 35000,
        haoHutPct: 3.5,
      }),
      makeRow('6', {
        ngayCan: '05/12/2026',
        dateTs: Date.UTC(2026, 11, 5),
        canThucTeKg: 0,
        haoHutPct: 0,
        isNotWeighedDrying: true,
      }),
    ];

    const res = executeRiceFilterPlan(rows, [], rangePlan, '16/12/2026');
    expect(res.rows.map((r) => r.id)).toEqual(['1', '2', '5']);
    expect(res.summaries.byVariety.map((v) => v.key)).toEqual(['OM18', 'ĐT8']);
    expect(res.summaries.bySupplier[0].unpaidCount).toBe(1);
    expect(res.summaries.bySupplier[0].unpaidAmount).toBe(190000000);
    expect(res.anomalies.missingPriceCount).toBe(1);
    expect(res.anomalies.staleUnweighedFreshCount).toBe(1);
    expect(res.anomalies.highLossCount).toBe(4);
    expect(res.anomalies.duplicateCount).toBe(2);

    // 2. Lọc theo chế độ cảnh báo trùng phiếu
    const dupRes = executeRiceFilterPlan(
      rows,
      [],
      { ...rangePlan, varieties: null, minWeightKg: null, minHaoHutPct: null, anomalyMode: 'duplicate_candidate' },
      '16/12/2026'
    );
    expect(dupRes.rows.map((r) => r.id)).toEqual(['1', '5']);

    // 3. Tạo tóm tắt Zalo & xuất Excel 2 sheet
    const zalo = buildRiceFilterZaloSummary(res, 'OM18 & ĐT8 hao hụt cao');
    expect(zalo.plainText).toContain('OM18');
    expect(zalo.plainText).toContain('ĐT8');
    expect(zalo.html).toContain('<font color="#db342e"><b>');

    const wbBuf = await buildFilteredRiceWorkbookBuffer(res, 'Test 2 Sheet');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(wbBuf);
    const sumSheet = wb.getWorksheet('TONG HOP');
    expect(sumSheet).toBeDefined();
    expect(sumSheet?.actualRowCount).toBeGreaterThan(10);

    // 4. Kiểm tra tự chuẩn hóa khoảng ngày ngược & từ khóa "thiếu đơn giá"
    const missingUnitPrice = parseRiceQueryRuleBased('Các xe thiếu đơn giá hôm nay', {
      todayDmy: '16/12/2026',
    });
    expect(missingUnitPrice.missingPriceOnly).toBe(true);

    const reversedRangeRes = executeRiceFilterPlan(
      rows,
      [],
      {
        ...rangePlan,
        varieties: null,
        minWeightKg: null,
        minHaoHutPct: null,
        dateMode: 'date_range',
        dateValue: '15/12/2026',
        dateEndValue: '01/12/2026',
      },
      '16/12/2026'
    );
    expect(reversedRangeRes.rows).toHaveLength(6);
    expect(reversedRangeRes.planExplanation).toContain('Từ 01/12/2026 đến 15/12/2026');
  });
});
