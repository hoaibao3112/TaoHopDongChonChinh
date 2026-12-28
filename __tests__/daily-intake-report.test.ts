import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import {
  getYesterdayDateStr,
  isOutsideContract,
  parseDailyIntakeKhoExcel,
  parseDailyIntakeTuoiExcel,
  buildDailyIntakeReport,
} from '../lib/rice-payroll/daily-intake-report';

describe('Daily Intake Report (Báo cáo Lúa tươi & Lúa khô nhập ngày)', () => {
  it('getYesterdayDateStr should subtract 1 day in VN timezone', () => {
    // 2026-11-25T04:00:00Z = 2026-11-25 11:00 VN -> yesterday is 24/11/2026
    const d = new Date('2026-11-25T04:00:00.000Z');
    expect(getYesterdayDateStr(d)).toBe('24/11/2026');
  });

  it('isOutsideContract should identify 00, 0, empty as outside contract', () => {
    expect(isOutsideContract('00')).toBe(true);
    expect(isOutsideContract("'00")).toBe(true);
    expect(isOutsideContract('0')).toBe(true);
    expect(isOutsideContract('')).toBe(true);
    expect(isOutsideContract('01')).toBe(false);
    expect(isOutsideContract('01/HT')).toBe(false);
    expect(isOutsideContract('05')).toBe(false);
  });

  it('should parse real Excel files and generate accurate report for 24/11/2026', () => {
    const khoPath = path.join(process.cwd(), 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx');
    const tuoiPath = path.join(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');

    if (!fs.existsSync(khoPath) || !fs.existsSync(tuoiPath)) {
      return;
    }

    const khoRows = parseDailyIntakeKhoExcel(fs.readFileSync(khoPath));
    const tuoiRows = parseDailyIntakeTuoiExcel(fs.readFileSync(tuoiPath));

    const report = buildDailyIntakeReport(khoRows, tuoiRows, '24/11/2026');

    expect(report.reportDate).toBe('24/11/2026');
    expect(report.totalKg).toBe(1072620);
    expect(report.tuoiTotalKg).toBe(804491);
    expect(report.khoTotalKg).toBe(268129);
    expect(report.contractKg + report.outsideContractKg).toBe(report.totalKg);

    // Kiểm tra phân loại theo loại lúa tươi
    const om18 = report.tuoiByType.find((t) => t.key === 'OM18');
    const tl6t = report.tuoiByType.find((t) => t.key.includes('TL6T'));
    expect(om18?.kg).toBe(337581);
    expect(tl6t?.kg).toBe(466910);

    // Kiểm tra phân loại theo cơ sở sấy
    const facMap = Object.fromEntries(report.tuoiByFacility.map((f) => [f.key, f.kg]));
    expect(facMap['CS1']).toBe(225388);
    expect(facMap['CS2']).toBe(188370);
    expect(facMap['NSX TM']).toBe(242643);
    expect(facMap['Toàn Vinh']).toBe(148090);

    // Kiểm tra phương tiện chưa về chờ thanh toán
    expect(report.pendingVehicles.count).toBe(6);
    expect(report.pendingVehicles.minDate).toBe('18/11/2026');
    expect(report.pendingVehicles.maxDate).toBe('24/11/2026');

    expect(report.zaloText).toContain('Dạ, e gửi Báo cáo Lúa tươi và Lúa khô nhập ngày 24/11/2026:');
    expect(report.zaloText).toContain('Tổng lượng: 1.072.620 kg');
    expect(report.zaloText).toContain('Tổng lượng Lúa Nếp Khô: 268.129 kg');
    expect(report.zaloText).toContain('Từ ngày 18/11/2026 - 24/11/2026: còn tổng cộng 06 phương tiện lúa khô chưa về, chờ thanh toán');
  });

  it('detects pending vehicles written in Lúa Tươi Excel across notes/status/facility columns without false positives', () => {
    const wb = XLSX.utils.book_new();
    const header = new Array(48).fill('');
    header[0] = 'SỐ HĐ';
    header[1] = 'NGÀY CÂN';
    header[3] = 'KHÁCH HÀNG';
    header[4] = 'PHƯƠNG TIỆN';
    header[5] = 'LOẠI LÚA';
    header[7] = 'SỐ LƯỢNG (KG)';
    header[14] = 'NGÂN HÀNG';
    header[18] = 'PHƯƠNG TIỆN TĂNG BO LÚA TƯƠI NHẬP SẤY';
    header[24] = 'NGÀY NHẬP SẤY';
    header[25] = 'ĐỊA ĐIỂM SẤY (CƠ SỞ SẤY)';
    header[26] = 'GHI CHÚ CÂN NHẬP (TÌNH TRẠNG CÂN)';
    header[27] = 'CÂN NHẬP SẤY (KG)';
    header[32] = 'PHƯƠNG TIỆN CHỞ LÚA KHÔ (TĂNG BO SAU SẤY)';
    header[42] = 'GHI CHÚ';
    header[47] = 'SỐ LƯỢNG (KG)'; // duplicate header at col 47 must not clobber col 7

    const makeRow = (overrides: Record<number, unknown>) => {
      const r = new Array(48).fill('');
      for (const [k, v] of Object.entries(overrides)) {
        r[Number(k)] = v;
      }
      return r;
    };

    const ws = XLSX.utils.aoa_to_sheet([
      ['', 'TỔNG HỢP NHẬP LÚA TƯƠI NĂM 2026'],
      [],
      header,
      // 1. Ghi trong Tình trạng cân (col 26) -> match
      makeRow({
        0: '01',
        1: '26/12/2026',
        4: 'GHE TUYẾT',
        5: 'OM18',
        7: 40000,
        14: 'CHỜ TT',
        26: 'PT CHƯA VỀ, CHỜ TT',
      }),
      // 2. Cùng phương tiện GHE TUYẾT nhưng 1 dòng nữa -> gộp thành 1 PT khi đếm
      makeRow({
        0: '01',
        1: '27/12/2026',
        4: 'GHE TUYẾT',
        5: 'ĐT8',
        7: 15000,
        26: 'PT CHƯA VỀ, CHỜ TT',
      }),
      // 3. Ghi thiếu dấu trong Ghi chú (col 42) -> match
      makeRow({
        0: '02',
        1: '27/12/2026',
        4: 'TÀU ĐÔ 49',
        5: 'ST24 VT',
        7: 50000,
        42: 'phương tiện chưa vê chờ tt',
      }),
      // 4. Ghi trực tiếp vào Địa điểm sấy (col 25) -> match & normalize facility thành "Chưa rõ"
      makeRow({
        0: '03',
        1: '27/12/2026',
        4: 'GHE NHÂN',
        5: 'OM18',
        7: 30000,
        25: 'PT CHƯA VỀ, CHỜ TT',
      }),
      // 5. Đã nhập sấy CS1 và chỉ ghi CHƯA TT ở Ngân hàng -> KHÔNG phải PT chưa về
      makeRow({
        0: '04',
        1: '27/12/2026',
        4: '64H 04933',
        5: 'ST24 VT',
        7: 35000,
        14: 'CHƯA TT',
        24: '27/12/2026',
        25: 'CƠ SỞ I',
        27: 34900,
      }),
      // 6. Ghi ĐANG VỀ kèm MBBANK (đã thanh toán) -> KHÔNG phải chưa về chờ TT
      makeRow({
        0: '05',
        1: '27/12/2026',
        4: 'GHE HÓA',
        5: 'OM18',
        7: 45000,
        14: 'MBBANK',
        26: 'ĐANG VỀ',
        42: 'PT ĐANG VỀ, DK 17H VỀ TỚI CTY',
      }),
      // 7. Ghi CHƯA VỀ PHIẾU -> KHÔNG match nhầm
      makeRow({
        0: '06',
        1: '27/12/2026',
        4: '63C 15877',
        5: 'OM18',
        7: 25000,
        25: 'NSX TM',
        42: 'CHƯA VỀ PHIẾU CÂN',
      }),
    ]);

    XLSX.utils.book_append_sheet(wb, ws, 'LUA TUOI (2)');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const tuoiRows = parseDailyIntakeTuoiExcel(buf);
    expect(tuoiRows).toHaveLength(7);

    const report = buildDailyIntakeReport([], tuoiRows, '27/12/2026');
    expect(report.totalKg).toBe(200000);
    expect(report.tuoiTotalKg).toBe(200000);
    expect(report.pendingVehicles.tuoiCount).toBe(3); // GHE TUYẾT, TÀU ĐÔ 49, GHE NHÂN
    expect(report.pendingVehicles.khoCount).toBe(0);
    expect(report.pendingVehicles.count).toBe(3);
    expect(report.pendingVehicles.minDate).toBe('26/12/2026');
    expect(report.pendingVehicles.maxDate).toBe('27/12/2026');
    expect(report.pendingVehicles.vehicles).toHaveLength(4);
    expect(report.pendingVehicles.vehicles.every((v) => v.riceKind === 'tuoi')).toBe(true);

    // Đảm bảo col 25 ghi "PT CHƯA VỀ, CHỜ TT" không sinh "+ Nhập sấy PT CHƯA VỀ..."
    expect(report.zaloText).not.toContain('+ Nhập sấy PT CHƯA VỀ');
    expect(report.zaloText).toContain('+ Nhập sấy Chưa rõ: 140.000 kg');
    expect(report.zaloText).toContain(
      'Từ ngày 26/12/2026 - 27/12/2026: còn tổng cộng 03 phương tiện lúa tươi chưa về, chờ thanh toán'
    );

    // Khi có cả Lúa Tươi và Lúa Khô chưa về -> hiển thị cả 2 dòng ghi chú rõ ràng
    const combinedReport = buildDailyIntakeReport(
      [
        {
          id: 'dk-1',
          hd: '01',
          ngayCan: '25/12/2026',
          loaiLua: 'OM18',
          slKg: 80000,
          phuongTien: 'NGUYÊN NGUYÊN 01',
          isPendingVehicle: true,
          pendingNote: 'PT CHƯA VỀ, CHỜ TT',
        },
      ],
      tuoiRows,
      '27/12/2026'
    );
    expect(combinedReport.pendingVehicles.count).toBe(4);
    expect(combinedReport.pendingVehicles.tuoiCount).toBe(3);
    expect(combinedReport.pendingVehicles.khoCount).toBe(1);
    expect(combinedReport.zaloText).toContain(
      'Từ ngày 26/12/2026 - 27/12/2026: còn tổng cộng 03 phương tiện lúa tươi chưa về, chờ thanh toán'
    );
    expect(combinedReport.zaloText).toContain(
      'Ngày 25/12/2026: còn tổng cộng 01 phương tiện lúa khô chưa về, chờ thanh toán'
    );

    // Khi không có phương tiện nào chưa về
    const emptyPending = buildDailyIntakeReport([], [], '27/12/2026');
    expect(emptyPending.pendingVehicles.count).toBe(0);
    expect(emptyPending.zaloText).toContain('Không có phương tiện chưa về, chờ thanh toán.');
  });

  it('detects pending vehicles in Lúa Khô Excel (synthetic workbook)', () => {
    const wb = XLSX.utils.book_new();
    const header = new Array(35).fill('');
    header[0] = 'HĐ';
    header[1] = 'NGÀY CÂN';
    header[4] = 'PHƯƠNG TIỆN vận chuyển lúa Khô';
    header[5] = 'LOẠI LÚA';
    header[7] = 'SỐ LƯỢNG Lúa Khô';
    header[13] = 'NGÂN HÀNG';
    header[28] = 'NHẬP CTY';
    header[29] = 'NHẬP NSX TM';
    header[30] = 'CÂN CTY/ NSX';
    header[33] = 'GHI CHÚ';

    const r1 = new Array(35).fill('');
    r1[0] = '01';
    r1[1] = '27/12/2026';
    r1[4] = 'NGUYÊN NGUYÊN 12';
    r1[5] = 'NẾP';
    r1[7] = 100000;
    r1[28] = 'PT CHƯA VỀ, CHỜ TT';

    const r2 = new Array(35).fill('');
    r2[0] = '01';
    r2[1] = '27/12/2026';
    r2[4] = 'NGUYÊN NGUYÊN 01';
    r2[5] = 'OM18';
    r2[7] = 85000;
    r2[28] = 'PT ĐANG VỀ, DK SÁNG 28.12 VỀ TỚI CÔNG TY';
    r2[13] = 'VIETINBANK';

    const ws = XLSX.utils.aoa_to_sheet([[], [], [], [], [], header, r1, r2]);
    XLSX.utils.book_append_sheet(wb, ws, 'LUA KHÔ 2026');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const khoRows = parseDailyIntakeKhoExcel(buf);
    expect(khoRows).toHaveLength(2);
    expect(khoRows[0].isPendingVehicle).toBe(true);
    expect(khoRows[1].isPendingVehicle).toBe(false);

    const report = buildDailyIntakeReport(khoRows, [], '27/12/2026');
    expect(report.pendingVehicles.count).toBe(1);
    expect(report.pendingVehicles.khoCount).toBe(1);
    expect(report.pendingVehicles.tuoiCount).toBe(0);
    expect(report.zaloText).toContain(
      'Ngày 27/12/2026: còn tổng cộng 01 phương tiện lúa khô chưa về, chờ thanh toán'
    );
  });
});
