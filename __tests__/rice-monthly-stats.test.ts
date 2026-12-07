import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { analyzeRiceMonthlyStats } from '../lib/rice-stats/monthly-stats-parser';
import { buildRiceStatsExcelBuffer } from '../lib/rice-stats/excel-exporter';

describe('Thống Kê Tổng Hợp Lúa Tươi, Lúa Khô & Hợp Đồng 2026 (7 Nhóm)', () => {
  const freshPath = path.join(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');
  const dryPath = path.join(process.cwd(), 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx');
  const contractPath = path.join(process.cwd(), 'HỢP ĐỒNG LÚA NĂM 2026.xlsx');
  const luc12Path = path.join(process.cwd(), '1. FILE XAY_LUC 1 2_ 2026.xlsx');
  const lucNsxPath = path.join(process.cwd(), '1. XAY NONG SAN XANH_2026.xlsx');
  const hasCoreRealFiles =
    fs.existsSync(freshPath) && fs.existsSync(dryPath) && fs.existsSync(contractPath);
  const hasAllRealFiles =
    hasCoreRealFiles && fs.existsSync(luc12Path) && fs.existsSync(lucNsxPath);

  it('Phân tích 7 nhóm thống kê và xuất 7 sheets Excel trên dữ liệu tổng hợp', async () => {
    const freshWb = XLSX.utils.book_new();
    const freshRows = [
      ['SỐ HĐ', 'NGÀY CÂN', 'NHÂN VIÊN THU MUA', 'KHÁCH HÀNG', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'SỐ LƯỢNG (KG)', 'GIÁ HẾT PHÍ', 'SANG LÚA', 'THÀNH TIỀN LỌT LÒNG', 'TRỪ CỌC', 'TẠM ỨNG', 'THANH TOÁN (VNĐ)', 'NGÂN HÀNG', 'NGÀY THANH TOÁN'],
      ['01', '05/12/2026', 'ĐẠT', 'DÂN MỘC HÓA', 'GHE 01', 'OM18', 'DMH05122601', 100000, 7500, 0, 750000000, 20000000, 0, 730000000, 'VIETINBANK', '05/12/2026'],
    ];
    XLSX.utils.book_append_sheet(freshWb, XLSX.utils.aoa_to_sheet(freshRows), 'LUA TUOI (2)');
    const freshBuffer = XLSX.write(freshWb, { type: 'buffer', bookType: 'xlsx' });

    const dryWb = XLSX.utils.book_new();
    const dryRows = [
      ['SỐ HĐ', 'NGÀY CÂN', 'NHÂN VIÊN THU MUA', 'NHÀ CUNG CẤP', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'SỐ LƯỢNG LÚA KHÔ', 'GIÁ LÚA', 'THÀNH TIỀN LÚA', 'TẠM ỨNG', 'TRỪ CỌC', 'THANH TOÁN', 'NGÂN HÀNG', 'NGÀY THANH TOÁN'],
      ['01', '06/12/2026', 'NHÂN', 'TRƯỜNG CÀ MAU', 'XE 01', '5451', 'TCM06122601', 50000, 8800, 440000000, 0, 0, 440000000, 'MBBANK', '06/12/2026'],
    ];
    XLSX.utils.book_append_sheet(dryWb, XLSX.utils.aoa_to_sheet(dryRows), 'LUA KHÔ 2026');
    const dryBuffer = XLSX.write(dryWb, { type: 'buffer', bookType: 'xlsx' });

    const contractWb = XLSX.utils.book_new();
    const contractRows = [
      [''],
      ['KCS KÝ HĐ', 'NGÀY KÝ', 'SỐ HĐ', 'LOẠI HỢP ĐỒNG (GIÁ)', 'NHÀ CUNG CẤP', 'LOẠI HỢP ĐỒNG (LÚA)', 'LOẠI LÚA', 'NGÀY NHẬN HÀNG DỰ KIẾN', 'SỐ LƯỢNG HĐ KG', 'ĐƠN GIÁ', 'THÀNH TIỀN LÚA', '', '', 'TIỀN CỌC', '', 'NGÂN HÀNG CHUYỂN', 'TRỪ CỌC', '', '', 'TIỀN CỌC CÒN LẠI', 'SỐ LƯỢNG THỰC TẾ NHẬN', 'SỐ LƯỢNG CÒN LẠI', 'TRẠNG THÁI HĐ'],
      ['ĐẠT', '01/12/2026', '01/HT', 'CỐ ĐỊNH', 'DÂN MỘC HÓA', 'LÚA TƯƠI', 'OM18', '05/12/2026', 100000, 7500, 750000000, '', '', 20000000, '', 'VIETINBANK', 20000000, '', '', 0, 100000, 0, 'HẾT HĐ'],
    ];
    XLSX.utils.book_append_sheet(contractWb, XLSX.utils.aoa_to_sheet(contractRows), 'CHI TIẾT HĐ 2026');
    const contractBuffer = XLSX.write(contractWb, { type: 'buffer', bookType: 'xlsx' });

    const stats = analyzeRiceMonthlyStats({
      freshBuffer,
      dryBuffer,
      contractBuffer,
      monthKey: 'ALL',
    });

    expect(stats.overview.freshLots).toBe(1);
    expect(stats.overview.dryLots).toBe(1);
    expect(stats.overview.combinedTotalKg).toBe(150000);
    expect(stats.hasContractFile).toBe(true);
    expect(stats.contracts?.totalContracts).toBe(1);

    const excelBuf = await buildRiceStatsExcelBuffer(stats);
    const outWb = XLSX.read(excelBuf, { type: 'buffer' });
    expect(outWb.SheetNames).toHaveLength(7);
  });

  it.skipIf(!hasCoreRealFiles)('Phân tích đầy đủ 7 nhóm thống kê từ 3 file Excel thật và xuất ra 7 sheets hợp lệ', async () => {
    const freshExists = fs.existsSync(freshPath);
    const dryExists = fs.existsSync(dryPath);
    const contractExists = fs.existsSync(contractPath);
    expect(freshExists).toBe(true);
    expect(dryExists).toBe(true);
    expect(contractExists).toBe(true);

    const freshBuffer = fs.readFileSync(freshPath);
    const dryBuffer = fs.readFileSync(dryPath);
    const contractBuffer = fs.readFileSync(contractPath);

    const stats = analyzeRiceMonthlyStats({
      freshBuffer,
      dryBuffer,
      contractBuffer,
      monthKey: 'ALL',
    });

    // Nhóm 1: Sản lượng & Cơ cấu lúa
    expect(stats.availableMonths.length).toBeGreaterThan(0);
    expect(stats.overview.freshLots).toBeGreaterThan(100);
    expect(stats.overview.dryLots).toBeGreaterThan(50);
    expect(stats.overview.combinedTotalKg).toBeGreaterThan(0);
    expect(stats.varieties.length).toBeGreaterThan(0);
    expect(stats.dailyTrend.length).toBeGreaterThan(0);

    // Nhóm 2: Nhân viên thu mua, NCC & Vùng
    expect(stats.buyers.length).toBeGreaterThan(0);
    expect(stats.suppliers.length).toBeGreaterThan(0);
    expect(stats.regions.length).toBeGreaterThan(0);

    // Nhóm 3: Chi phí & Giá thành thực tế
    expect(stats.costBreakdown.grandTotalCost).toBeGreaterThan(0);
    expect(stats.costBreakdown.fresh.realUnitCostPerKg).toBeGreaterThan(0);
    expect(stats.costBreakdown.dry.realUnitCostPerKg).toBeGreaterThan(0);

    // Nhóm 4: Hao hụt, Cơ sở sấy & KCS
    expect(stats.facilities.length).toBeGreaterThan(0);
    expect(stats.kcsByVariety.length).toBeGreaterThan(0);

    // Nhóm 5: Tiến độ xay sát
    expect(stats.milling.totalLots).toBe(stats.overview.combinedTotalLots);
    expect(stats.milling.milledLots + stats.milling.unmilledLots).toBe(stats.milling.totalLots);

    // Nhóm 6: Tài chính & Công nợ
    expect(stats.financial.totalAmount).toBeGreaterThan(0);
    expect(stats.financial.banks.length).toBeGreaterThan(0);

    // Nhóm 7: Hợp đồng & Tiền cọc + Đối chiếu 3 file
    expect(stats.hasContractFile).toBe(true);
    expect(stats.contracts).toBeDefined();
    expect(stats.contracts!.totalContracts).toBeGreaterThan(100);
    expect(stats.contracts!.totalContractKg).toBeGreaterThan(0);
    expect(stats.contracts!.kcsRanking.length).toBeGreaterThan(0);

    // Kiểm tra lọc riêng 1 tháng (tháng mới nhất)
    const latestMonth = stats.availableMonths[0];
    const monthlyStats = analyzeRiceMonthlyStats({
      freshBuffer,
      dryBuffer,
      contractBuffer,
      monthKey: latestMonth,
    });
    expect(monthlyStats.monthKey).toBe(latestMonth);
    expect(monthlyStats.overview.combinedTotalLots).toBeGreaterThanOrEqual(0);

    // Kiểm tra xuất Excel 7 sheets (khi nạp 3 file)
    const excelBuf = await buildRiceStatsExcelBuffer(monthlyStats);
    expect(excelBuf.length).toBeGreaterThan(20000);
    const outWb = XLSX.read(excelBuf, { type: 'buffer' });
    expect(outWb.SheetNames).toHaveLength(7);
  });

  it.skipIf(!hasAllRealFiles)('Phân tích trọn quy trình 5 file (bao gồm Lức 1/2 & Lức NSX đến Gạo Sầy & Trấu) và xuất 9 sheets Excel', async () => {
    const luc12Path = path.join(process.cwd(), '1. FILE XAY_LUC 1 2_ 2026.xlsx');
    const lucNsxPath = path.join(process.cwd(), '1. XAY NONG SAN XANH_2026.xlsx');
    expect(fs.existsSync(luc12Path)).toBe(true);
    expect(fs.existsSync(lucNsxPath)).toBe(true);

    const freshBuffer = fs.readFileSync(freshPath);
    const dryBuffer = fs.readFileSync(dryPath);
    const contractBuffer = fs.readFileSync(contractPath);
    const luc12Buffer = fs.readFileSync(luc12Path);
    const lucNsxBuffer = fs.readFileSync(lucNsxPath);

    const stats5 = analyzeRiceMonthlyStats({
      freshBuffer,
      dryBuffer,
      contractBuffer,
      luc12Buffer,
      lucNsxBuffer,
      monthKey: '11/2026',
    });

    expect(stats5.hasLuc12File).toBe(true);
    expect(stats5.hasLucNsxFile).toBe(true);
    expect(stats5.millingOutput).toBeDefined();
    expect(stats5.millingOutput!.totalBatches).toBeGreaterThan(20);
    expect(stats5.millingOutput!.totalDryMilledKg).toBeGreaterThan(0);
    expect(stats5.millingOutput!.totalBrownRiceKg).toBeGreaterThan(0);
    expect(stats5.millingOutput!.totalHuskKg).toBeGreaterThan(0);
    expect(stats5.millingOutput!.avgDryRecoveryPer20Kg).toBeGreaterThan(10);
    expect(stats5.millingOutput!.avgDryRecoveryPer20Kg).toBeLessThan(20);
    expect(stats5.millingOutput!.byMachine).toHaveLength(3);
    expect(stats5.millingOutput!.byVariety.length).toBeGreaterThan(0);
    expect(stats5.millingOutput!.byDryingPoint.length).toBeGreaterThan(0);

    // Chuỗi quy trình & Truy xuất Mã Lô
    expect(stats5.pipeline).toBeDefined();
    expect(stats5.pipeline!.brownRiceOutputKg).toBe(stats5.millingOutput!.totalBrownRiceKg);
    expect(stats5.pipeline!.matchedBatchCount).toBeGreaterThan(0);
    expect(stats5.pipeline!.matchedBrownRiceCostPerKg).toBeGreaterThan(5000);
    expect(stats5.lotTraceability).toBeDefined();
    expect(stats5.lotTraceability!.some((l) => l.status === 'Đã ra gạo sầy')).toBe(true);

    // Kiểm tra xuất Excel đủ 9 sheets (bao gồm 5b. Luc Xay & Gao Say và 8. Quy Trinh & Ma Lo)
    const excelBuf9 = await buildRiceStatsExcelBuffer(stats5);
    const outWb9 = XLSX.read(excelBuf9, { type: 'buffer' });
    expect(outWb9.SheetNames).toHaveLength(9);
    expect(outWb9.SheetNames).toContain('5b. Luc Xay & Gao Say');
    expect(outWb9.SheetNames).toContain('8. Quy Trinh & Ma Lo');
  });
});
