import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import {
  auditMillingDates,
  parseMillingWorkbook,
  parseRiceLotsFromWorkbook,
} from '../lib/rice-audit/milling-date-audit';

function toBuf(aoa: unknown[][], sheetName: string): ArrayBuffer {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

describe('milling-date-audit', () => {
  it('tách nhiều Mã Lô trong 1 ô và phát hiện đúng matched, missing_date, wrong_date, wrong_column, not_found', () => {
    const luc12Wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      luc12Wb,
      XLSX.utils.aoa_to_sheet([
        ['STT', 'Ngày Tháng', 'Mã Xay', 'Tên Phương Tiện', 'Điểm Sấy', 'Khách Hàng', 'Mã Hiệu (Cò)', 'Loại Lúa', 'Mã Lô', 'Ngày Xay'],
        [1, '13/12/2026', 'M1-01', 'NN 10', 'Lúa Khô', 'Chơn Chính', 'LOAN KG', 'OM18', 'LKG12122601\r\nSTH14122601', '14/12/2026'],
        [2, '13/12/2026', 'M1-02', 'ĐỜI TỈA', 'CƠ SỞ I', 'Chơn Chính', 'TÂM AG', 'ST24', 'TAG13122601', '14/12/2026'],
        [3, '13/12/2026', 'M1-03', 'NN 07', 'Lúa Khô', 'Chơn Chính', 'HẢI GR', 'ĐT8', 'NOTFOUND01', '14/12/2026'],
      ]),
      'LỨC 1'
    );
    XLSX.utils.book_append_sheet(
      luc12Wb,
      XLSX.utils.aoa_to_sheet([
        ['STT', 'Ngày Tháng', 'Mã Xay', 'Tên Phương Tiện', 'Điểm Sấy', 'Khách Hàng', 'Mã Hiệu (Cò)', 'Loại Lúa', 'Mã Lô', 'Ngày Xay'],
        [1, '13/12/2026', 'M2-01', 'NN 04', 'CƠ SỞ I', 'Chơn Chính', 'DỐN KN', 'OM18', 'DKN12122601', '14/12/2026'],
      ]),
      'LỨC 2'
    );
    const luc12Buf = XLSX.write(luc12Wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const nsxBuf = toBuf(
      [
        ['STT', 'Ngày Tháng', 'Mã Xay', 'Tên Phương Tiện', 'Điểm Sấy', 'Khách Hàng', 'Mã Hiệu (Cò)', 'Loại Lúa', 'Mã Lô', 'Ngày Xay'],
        [1, '13/12/2026', 'NSX-01', 'NN 05', 'NSX TM', 'Chơn Chính', 'HẢI GR', 'OM18', 'HGR13122601', '14/12/2026'],
      ],
      'LỨC NSX'
    );

    const khoBuf = toBuf(
      [
        ['HĐ', 'NGÀY CÂN', 'NHÀ CUNG CẤP', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'SỐ LƯỢNG Lúa Khô', 'Ngày xay'],
        ['01', '12/12/2026', 'LOAN KG', 'NN 10', 'OM18', 'LKG12122601', 50000, '14/12/2026'], // matched
        ['02', '14/12/2026', 'SẼ TÂN HƯNG', 'NN 10', 'OM18', 'STH14122601', 40000, ''], // missing_date
      ],
      'LUA KHÔ 2026'
    );

    const tuoiBuf = toBuf(
      [
        ['SỐ HĐ', 'NGÀY CÂN', 'KHÁCH HÀNG', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'NGÀY XAY MÁY 1', 'NGÀY XAY MÁY 2', 'NGÀY XAY Ở NSX'],
        ['01', '13/12/2026', 'TÂM AG', 'ĐỜI TỈA', 'ST24', 'TAG13122601', '', '14/12/2026', ''], // wrong_column (M1 điền vào M2)
        ['02', '12/12/2026', 'DỐN KN', 'NN 04', 'OM18', 'DKN12122601', '', '13/12/2026', ''], // wrong_date (13/12 vs 14/12)
        ['03', '13/12/2026', 'HẢI GR', 'NN 05', 'OM18', 'HGR13122601', '', '', '14/12/2026'], // matched NSX
      ],
      'LUA TUOI (2)'
    );

    const millingEntries = [
      ...parseMillingWorkbook(luc12Buf, 'luc12'),
      ...parseMillingWorkbook(nsxBuf, 'nsx'),
    ];
    const riceRecords = [
      ...parseRiceLotsFromWorkbook(khoBuf, 'KHO'),
      ...parseRiceLotsFromWorkbook(tuoiBuf, 'TUOI'),
    ];

    const report = auditMillingDates({
      millingEntries,
      riceRecords,
      selectedDateIso: '2026-12-14',
    });

    expect(report.summary.totalChecked).toBe(6);
    expect(report.summary.matchedCount).toBe(2); // LKG12122601, HGR13122601
    expect(report.summary.missingDateCount).toBe(1); // STH14122601
    expect(report.summary.wrongDateOrColCount).toBe(2); // TAG13122601 (wrong_column), DKN12122601 (wrong_date)
    expect(report.summary.notFoundCount).toBe(1); // NOTFOUND01
  });

  it('đọc và đối chiếu được trên 4 file Excel thực tế của hệ thống (nếu có trên đĩa)', () => {
    const fLuc12 = path.resolve(process.cwd(), '1. FILE XAY_LUC 1 2_ 2026.xlsx');
    const fNsx = path.resolve(process.cwd(), '1. XAY NONG SAN XANH_2026.xlsx');
    const fKho = path.resolve(process.cwd(), 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx');
    const fTuoi = path.resolve(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');
    if (!fs.existsSync(fLuc12) || !fs.existsSync(fNsx) || !fs.existsSync(fKho) || !fs.existsSync(fTuoi)) {
      return;
    }

    const millingEntries = [
      ...parseMillingWorkbook(fs.readFileSync(fLuc12), 'luc12'),
      ...parseMillingWorkbook(fs.readFileSync(fNsx), 'nsx'),
    ];
    const riceRecords = [
      ...parseRiceLotsFromWorkbook(fs.readFileSync(fKho), 'KHO'),
      ...parseRiceLotsFromWorkbook(fs.readFileSync(fTuoi), 'TUOI'),
    ];

    expect(millingEntries.length).toBeGreaterThan(100);
    expect(riceRecords.length).toBeGreaterThan(100);

    const report = auditMillingDates({ millingEntries, riceRecords });
    expect(report.availableDatesIso.length).toBeGreaterThan(10);
    expect(report.items.length).toBeGreaterThan(0);
  });

  it('gom các lô Lúa Xe và Lúa Ghe cùng MÃ LAU trong cùng tháng và KHÔNG gom nhầm tháng khác', () => {
    const luc12Wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      luc12Wb,
      XLSX.utils.aoa_to_sheet([
        ['STT', 'Ngày Tháng', 'Mã Xay', 'Tên Phương Tiện', 'Điểm Sấy', 'Khách Hàng', 'Mã Hiệu (Cò)', 'Loại Lúa', 'Mã Lô', 'Ngày Xay', 'Mã Lau'],
        [1, '18/12/2026', 'M1-01', 'NN 14', 'CƠ SỞ I', 'Chơn Chính', 'VMD', 'OM18', 'VMD14122601', '18/12/2026', 264075],
        [2, '18/12/2026', 'M1-02', 'NN 10', 'Lúa Khô', 'Chơn Chính', 'LKG', 'OM18', 'LKG12122601', '18/12/2026', 135955],
      ]),
      'LỨC 1'
    );
    const luc12Buf = XLSX.write(luc12Wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const nsxBuf = toBuf(
      [
        ['STT', 'Ngày Tháng', 'Mã Xay', 'Điểm Sấy', 'Khách Hàng', 'Mã Hiệu (Cò)', 'Loại Lúa', 'Mã Lô', 'Ngày Xay', 'Mã Lau'],
        [1, '18/12/2026', 'NSX-01', 'NSX TM', 'Chơn Chính', 'TRƯỜNG CÀ MAU', 'ST24 VT', 'TCM16122603', '18/12/2026', 98450],
      ],
      'LỨC NSX'
    );

    const khoBuf = toBuf(
      [
        ['HĐ', 'NGÀY CÂN', 'NHÀ CUNG CẤP', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'SỐ LƯỢNG Lúa Khô', 'Ngày xay', 'Mã lau\r\nLúa khô (kg)'],
        ['01', '12/12/2026', 'LOAN KG', 'NN 10', 'OM18', 'LKG12122601', 70000, '18/12/2026', 135955],
        ['02', '14/12/2026', 'SẼ TÂN HƯNG', 'NN 02', 'OM18', 'STH14122601', 65955, '18/12/2026', 135955], // cùng Mã Lau tháng 12
        ['03', '15/11/2026', 'LOAN KG', 'NN 08', 'OM18', 'LKG15112601', 50000, '', 135955], // KHÁC THÁNG (11/2026) -> không được gom
      ],
      'LUA KHÔ 2026'
    );

    const tuoiBuf = toBuf(
      [
        ['SỐ HĐ', 'NGÀY CÂN', 'KHÁCH HÀNG', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'NGÀY XAY MÁY 1', 'NGÀY XAY MÁY 2', 'NGÀY XAY Ở NSX', 'MÃ LAU'],
        // Tháng 11 cùng Mã Lau 98450 nhưng ghi nhầm ngày 18/12 -> phải vẫn cảnh báo chiều ngược vì khác tháng!
        ['01', '15/11/2026', 'TRƯỜNG CÀ MAU', '69H 00001', 'ST24', 'TCM15112601', '', '', '18/12/2026', 98450],
        // 6 lô Lúa Xe tháng 12/2026 cùng Mã Lau 98450, bên NSX chỉ ghi TCM16122603
        ['01', '16/12/2026', 'TRƯỜNG CÀ MAU', '69H 01812', 'ST24', 'TCM16122603', '', '', '18/12/2026', 98450],
        ['01', '16/12/2026', 'TRƯỜNG CÀ MAU', '94C 02066', 'ST24', 'TCM16122604', '', '', '18/12/2026', 98450],
        ['01', '16/12/2026', 'TRƯỜNG CÀ MAU', '64H 03381', 'ST24', 'TCM16122605', '', '', '18/12/2026', 98450],
        ['01', '17/12/2026', 'TRƯỜNG CÀ MAU', '94C 01959', 'ST24', 'TCM17122601', '', '', '18/12/2026', 98450],
        ['01', '17/12/2026', 'TRƯỜNG CÀ MAU', '69H 03570', 'ST24', 'TCM17122602', '', '', '18/12/2026', 98450],
        ['01', '17/12/2026', 'TRƯỜNG CÀ MAU', '69C 01939', 'ST24', 'TCM17122603', '', '', '18/12/2026', 98450],
        // 2 lô Lúa Ghe tháng 12/2026 cùng Mã Lau 264075, nhưng DKN14122601 bị bỏ trống ngày xay -> phải báo missing_date
        ['02', '14/12/2026', 'VINH MỸ ĐÔNG', 'NGUYÊN NGUYÊN 14', 'OM18', 'VMD14122601', '18/12/2026', '', '', 264075],
        ['03', '14/12/2026', 'DỐN KÊNH NHÌ', 'NGUYÊN NGUYÊN 20', 'OM18', 'DKN14122601', '', '', '', 264075],
      ],
      'LUA TUOI (2)'
    );

    const report = auditMillingDates({
      millingEntries: [
        ...parseMillingWorkbook(luc12Buf, 'luc12'),
        ...parseMillingWorkbook(nsxBuf, 'nsx'),
      ],
      riceRecords: [
        ...parseRiceLotsFromWorkbook(khoBuf, 'KHO'),
        ...parseRiceLotsFromWorkbook(tuoiBuf, 'TUOI'),
      ],
      selectedDateIso: '2026-12-18',
    });

    const tcmItem = report.items.find((i) => i.milling.lotCode === 'TCM16122603');
    const lkgItem = report.items.find((i) => i.milling.lotCode === 'LKG12122601');
    const vmdItem = report.items.find((i) => i.milling.lotCode === 'VMD14122601');

    // Lúa Xe cùng Mã Lau tháng 12 khớp đủ 6/6 lô, không dính lô tháng 11
    expect(tcmItem?.status).toBe('matched');
    expect(tcmItem?.maLauGroup?.totalLots).toBe(6);

    // Lúa Khô cùng Mã Lau tháng 12 khớp đủ 2/2 lô, không tính lô LKG15112601 tháng 11
    expect(lkgItem?.status).toBe('matched');
    expect(lkgItem?.maLauGroup?.totalLots).toBe(2);

    // Lúa Ghe cùng Mã Lau phát hiện lô anh em DKN14122601 chưa điền Ngày xay
    expect(vmdItem?.status).toBe('missing_date');
    expect(vmdItem?.message).toContain('DKN14122601');

    // Cảnh báo chiều ngược: 5 lô TCM16122604..TCM17122603 và STH14122601 KHÔNG bị báo oan;
    // riêng TCM15112601 (tháng 11/2026) PHẢI vẫn bị cảnh báo vì khác tháng!
    expect(report.reverseAlerts.map((a) => a.rice.lotCode)).toEqual(['TCM15112601']);
  });
});
