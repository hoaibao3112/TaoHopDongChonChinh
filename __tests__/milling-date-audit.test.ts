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
});
