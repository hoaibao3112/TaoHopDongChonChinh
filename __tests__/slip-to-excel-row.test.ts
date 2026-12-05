import { describe, expect, it } from 'vitest';
import {
  buildExcelClipboardPayload,
  buildSingleColumnClipboardText,
  buildSlipExcelRow,
  extractVarietyFromSlip,
  formatDateForClipboard,
  formatVehicleForExcel,
  normalizeNumericCellForExcel,
  normalizeSlipDateDmy,
  sortSlipExcelRowsByDate,
} from '../lib/rice-intake/slip-to-excel-row';
import { OcrPhieuCanResult } from '../lib/dang-tai/types';

function makeOcrSlip(overrides: Partial<OcrPhieuCanResult> = {}): OcrPhieuCanResult {
  return {
    soPhieu: '9',
    soXe: '63C-15877',
    khachHang: 'UT BAC HOA',
    loaiHang: 'LUA TUOI DAI THOM',
    xuatNhap: 'Nhập',
    ngayCan: '05/12/2026',
    gioCan: '09:57:03',
    ngayGioCan: '05/12/2026 09:57:03',
    tlXeHangKg: 51530,
    tlXeKg: 14320,
    tlHangKg: 37210,
    ghiChu: 'Nhập ĐTM',
    ...overrides,
  };
}

describe('slip-to-excel-row helpers', () => {
  it('chuan hoa loai lua tu phieu can ve ma Excel chuan', () => {
    expect(extractVarietyFromSlip('LUA TUOI DAI THOM')).toBe('ĐT8');
    expect(extractVarietyFromSlip('Lúa tươi OM 18')).toBe('OM18');
    expect(extractVarietyFromSlip('LUA KHO 5451')).toBe('L5451');
    expect(extractVarietyFromSlip('Lúa IR 504')).toBe('L504');
    expect(extractVarietyFromSlip('ST 25')).toBe('ST25');
    expect(extractVarietyFromSlip('NẾP TƯƠI')).toBe('NẾP');
    expect(extractVarietyFromSlip('NẾP CPC')).toBe('NẾP CPC');
    expect(extractVarietyFromSlip('')).toBe('');
    expect(extractVarietyFromSlip(null)).toBe('');
  });

  it('chuan hoa ngay can ve DD/MM/YYYY tu nhieu dinh dang', () => {
    expect(normalizeSlipDateDmy('05/12/2026')).toBe('05/12/2026');
    expect(normalizeSlipDateDmy(null, '05/12/2026 09:57:03')).toBe('05/12/2026');
    expect(normalizeSlipDateDmy('2026-12-05')).toBe('05/12/2026');
    expect(normalizeSlipDateDmy('5/12/26')).toBe('05/12/2026');
    expect(normalizeSlipDateDmy('khong-hop-le')).toBe('');
  });

  it('dinh dang bien so xe tai bo dau gach ngang thanh khoang trang va giu nguyen ten ghe/salan', () => {
    expect(formatVehicleForExcel('55G-12345')).toBe('55G 12345');
    expect(formatVehicleForExcel('63C15877')).toBe('63C 15877');
    expect(formatVehicleForExcel('63C - 158.77')).toBe('63C 15877');
    expect(formatVehicleForExcel('  Ghe   Nhân ')).toBe('GHE NHÂN');
    expect(formatVehicleForExcel('Salan Đô')).toBe('SALAN ĐÔ');
  });

  it('tao dung 9 cot A..I tu ket qua OCR voi mac dinh So HD 00, Ma Lo va Gia Lua trong', () => {
    const row = buildSlipExcelRow({
      id: 'row-1',
      fileName: 'phieu-9.jpg',
      ocrData: makeOcrSlip(),
      normalizedCustomerName: 'ÚT BẮC HÒA',
      defaultBuyer: 'khánh',
    });

    expect(row.soHd).toBe('00');
    expect(row.ngayCan).toBe('05/12/2026');
    expect(row.nhanVienThuMua).toBe('KHÁNH');
    expect(row.khachHang).toBe('ÚT BẮC HÒA');
    expect(row.phuongTien).toBe('63C 15877');
    expect(row.loaiLua).toBe('ĐT8');
    expect(row.maLo).toBe('');
    expect(row.soLuongKg).toBe(37210);
    expect(row.giaLua).toBe('');
    expect(row.nganHang).toBe('CHƯA TT');
    expect(row.maLau).toBe(37210);
  });

  it('sap xep dong theo ngay can va gio can tang dan, day dong thieu ngay xuong cuoi', () => {
    const r1 = buildSlipExcelRow({
      id: '1',
      fileName: 'a.jpg',
      ocrData: makeOcrSlip({ ngayCan: '05/12/2026', gioCan: '10:30:00' }),
      normalizedCustomerName: 'A',
    });
    const r2 = buildSlipExcelRow({
      id: '2',
      fileName: 'b.jpg',
      ocrData: makeOcrSlip({ ngayCan: '04/12/2026', gioCan: '14:00:00' }),
      normalizedCustomerName: 'B',
    });
    const r3 = buildSlipExcelRow({
      id: '3',
      fileName: 'c.jpg',
      ocrData: makeOcrSlip({ ngayCan: '', ngayGioCan: null, gioCan: null }),
      normalizedCustomerName: 'C',
    });
    const r4 = buildSlipExcelRow({
      id: '4',
      fileName: 'd.jpg',
      ocrData: makeOcrSlip({ ngayCan: '05/12/2026', gioCan: '07:15:00' }),
      normalizedCustomerName: 'D',
    });

    const sorted = sortSlipExcelRowsByDate([r1, r2, r3, r4]);
    expect(sorted.map((r) => r.id)).toEqual(['2', '4', '1', '3']);
  });

  it('dinh dang ngay va so chuan truoc khi dua vao clipboard Excel', () => {
    expect(formatDateForClipboard('05/12/2026', 'iso')).toBe('2026-12-05');
    expect(formatDateForClipboard('05/12/2026', 'dmy')).toBe('05/12/2026');
    expect(formatDateForClipboard('05/12/2026', 'mdy')).toBe('12/05/2026');

    expect(normalizeNumericCellForExcel('7.500')).toBe('7500');
    expect(normalizeNumericCellForExcel('7,650')).toBe('7650');
    expect(normalizeNumericCellForExcel(37210)).toBe('37210');
    expect(normalizeNumericCellForExcel('')).toBe('');
  });

  it('tao HTML & TSV clipboard giu nguyen so 00 va dung thu tu 9 cot A..I', () => {
    const row = buildSlipExcelRow({
      id: 'row-1',
      fileName: 'phieu-9.jpg',
      ocrData: makeOcrSlip(),
      normalizedCustomerName: 'ÚT BẮC HÒA & CO',
      defaultBuyer: 'NHƠN',
    });
    row.giaLua = '7.500';

    const payload = buildExcelClipboardPayload([row], {
      datePasteFormat: 'iso',
      includeHeaders: false,
    });

    expect(payload.rowCount).toBe(1);
    expect(payload.plainText).toBe(
      '00\t2026-12-05\tNHƠN\tÚT BẮC HÒA & CO\t63C 15877\tĐT8\t\t37210\t7500'
    );
    expect(payload.excelPasteText).toBe(
      '="00"\t2026-12-05\tNHƠN\tÚT BẮC HÒA & CO\t63C 15877\tĐT8\t\t37210\t7500'
    );
    expect(payload.html).toContain("mso-number-format:'\\@';\">00</td>");
    expect(payload.html).toContain('<table border="1" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">');
    expect(payload.html).toContain("font-family:'Times New Roman',serif;font-size:14pt;");
    expect(payload.html).toContain('border:.5pt solid windowtext;');
    expect(payload.html).toContain('ÚT BẮC HÒA &amp; CO');

    const compoundRow = buildSlipExcelRow({
      id: 'row-2',
      fileName: 'phieu-10.jpg',
      ocrData: makeOcrSlip(),
      normalizedCustomerName: 'QUÂN HƯNG HÀ',
      defaultContractNo: '01+02',
    });
    const compoundPayload = buildExcelClipboardPayload([compoundRow], { datePasteFormat: 'iso' });
    expect(compoundPayload.excelPasteText).toMatch(/^01\+02\t/);

    const withHeader = buildExcelClipboardPayload([row], {
      datePasteFormat: 'dmy-text',
      includeHeaders: true,
    });
    const lines = withHeader.plainText.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('SỐ HĐ\tNGÀY CÂN\tNHÂN VIÊN THU MUA');
    expect(lines[1]).toContain('00\t05/12/2026\tNHƠN');
    expect(withHeader.html).toContain("mso-number-format:'\\@';text-align:right;\">05/12/2026</td>");
  });

  it('copy doc rieng Cot O (CHUA TT) va Cot AK (MA LAU) khong cham cong thuc o giua', () => {
    const r1 = buildSlipExcelRow({
      id: '1',
      fileName: 'a.jpg',
      ocrData: makeOcrSlip({ tlHangKg: 37210 }),
      normalizedCustomerName: 'ÚT BẮC HÒA',
    });
    const r2 = buildSlipExcelRow({
      id: '2',
      fileName: 'b.jpg',
      ocrData: makeOcrSlip({ tlHangKg: 16220 }),
      normalizedCustomerName: 'VŨ TẤN HỒNG',
    });
    r2.nganHang = 'MBBANK';
    r2.maLau = 53430;

    expect(buildSingleColumnClipboardText([r1, r2], 'O')).toBe('CHƯA TT\nMBBANK');
    expect(buildSingleColumnClipboardText([r1, r2], 'AK')).toBe('37210\n53430');
  });
});
