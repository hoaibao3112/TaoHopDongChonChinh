import ExcelJS from 'exceljs';
import { sanitizeExcelCell } from '@/lib/excel/sanitizeCell';
import { RiceFilterExecutionResult } from './types';

function parseDmyToUtcDate(dmy: string): Date | null {
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
}

/**
 * Tạo Buffer file Excel (.xlsx) từ kết quả đã lọc, có hàng TỔNG CỘNG công thức SUM ở dòng 2 và AutoFilter.
 */
export async function buildFilteredRiceWorkbookBuffer(
  result: RiceFilterExecutionResult,
  queryTitle: string
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('KET QUA LOC');

  const headers = [
    'NGUỒN FILE',
    'DÒNG GỐC',
    'SỐ HĐ',
    'NGÀY CÂN',
    'NV THU MUA',
    'NHÀ CUNG CẤP',
    'PHƯƠNG TIỆN',
    'LOẠI LÚA',
    'MÃ LÔ',
    'SỐ LƯỢNG (KG)',
    'ĐƠN GIÁ',
    'THÀNH TIỀN (VNĐ)',
    'TRỪ CỌC (VNĐ)',
    'TẠM ỨNG (VNĐ)',
    'THANH TOÁN (VNĐ)',
    'NGÂN HÀNG / TT',
    'NGÀY TT',
    'NGÀY NHẬP SẤY / KHO',
    'CƠ SỞ SẤY / KHO',
    'TRẠNG THÁI',
    'CÂN NHẬP / CTY (KG)',
    'HAO HỤT (KG)',
    'LÚA KHÔ SAU SẤY (KG)',
    'NGÀY XAY',
    'ĐỊA ĐIỂM CÂN',
    'ĐỘI NHẬP',
    'GHI CHÚ',
  ];

  const colCount = headers.length;
  const titleRow = ws.addRow([
    `KẾT QUẢ LỌC FILE LÚA${queryTitle ? `: ${queryTitle}` : ''} (${result.appliedChips.map((c) => c.label).join(' | ') || 'Tất cả'})`,
  ]);
  ws.mergeCells(1, 1, 1, colCount);
  titleRow.font = { name: 'Times New Roman', size: 13, bold: true, color: { argb: 'FF0F172A' } };
  titleRow.height = 24;
  titleRow.alignment = { vertical: 'middle', horizontal: 'left' };

  const startDataRow = 4;
  const endDataRow = Math.max(startDataRow, startDataRow + result.rows.length - 1);
  const sumFormula = (colLetter: string) =>
    result.rows.length > 0 ? { formula: `SUM(${colLetter}${startDataRow}:${colLetter}${endDataRow})` } : 0;

  // Dòng 2: Hàng TỔNG CỘNG chuẩn công thức SUM Excel
  const totalRowValues: unknown[] = new Array(colCount).fill('');
  totalRowValues[5] = `TỔNG CỘNG (${result.rows.length} dòng)`;
  totalRowValues[9] = sumFormula('J');
  totalRowValues[11] = sumFormula('L');
  totalRowValues[12] = sumFormula('M');
  totalRowValues[13] = sumFormula('N');
  totalRowValues[14] = sumFormula('O');
  totalRowValues[20] = sumFormula('U');
  totalRowValues[21] = sumFormula('V');
  totalRowValues[22] = sumFormula('W');

  const totalRow = ws.addRow(totalRowValues);
  totalRow.height = 22;
  totalRow.eachCell({ includeEmpty: true }, (cell, colIdx) => {
    cell.font = { name: 'Times New Roman', size: 12, bold: true, color: { argb: 'FF991B1B' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
    if ([10, 12, 13, 14, 15, 21, 22, 23].includes(colIdx)) {
      cell.numFmt = '#,##0';
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
    } else {
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    }
  });

  // Dòng 3: Tiêu đề cột
  const headerRow = ws.addRow(headers);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF065F46' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF064E3B' } },
      bottom: { style: 'thin', color: { argb: 'FF064E3B' } },
      left: { style: 'thin', color: { argb: 'FF064E3B' } },
      right: { style: 'thin', color: { argb: 'FF064E3B' } },
    };
  });

  ws.autoFilter = {
    from: { row: 3, column: 1 },
    to: { row: 3, column: colCount },
  };
  ws.views = [{ state: 'frozen', ySplit: 3 }];

  result.rows.forEach((r) => {
    const dateObj = parseDmyToUtcDate(r.ngayCan);
    const added = ws.addRow([
      r.source === 'fresh' ? 'LÚA TƯƠI' : 'LÚA KHÔ',
      r.rowNumber,
      sanitizeExcelCell(r.soHd),
      dateObj ?? sanitizeExcelCell(r.ngayCan),
      sanitizeExcelCell(r.nhanVienThuMua),
      sanitizeExcelCell(r.nhaCungCap),
      sanitizeExcelCell(r.phuongTien),
      sanitizeExcelCell(r.loaiLuaChuan || r.loaiLua),
      sanitizeExcelCell(r.maLo),
      r.soLuongKg,
      r.donGia || '',
      r.thanhTien || '',
      r.truCoc || '',
      r.tamUng || '',
      r.thanhToan || '',
      sanitizeExcelCell(r.nganHang),
      sanitizeExcelCell(r.ngayThanhToan),
      sanitizeExcelCell(r.ngayNhap),
      sanitizeExcelCell(r.noiNhapHoacKho),
      sanitizeExcelCell(r.trangThai),
      r.canThucTeKg || '',
      r.haoHutKg || '',
      r.luaKhoSauSayKg || '',
      sanitizeExcelCell(r.ngayXay),
      sanitizeExcelCell(r.diaDiemCan),
      sanitizeExcelCell(r.doiNhapCty),
      sanitizeExcelCell(r.ghiChu),
    ]);

    added.eachCell({ includeEmpty: true }, (cell, colIdx) => {
      cell.font = { name: 'Times New Roman', size: 11, color: { argb: 'FF0F172A' } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
      if (colIdx === 3 || colIdx === 9) {
        cell.numFmt = '@';
      } else if (colIdx === 4 && dateObj) {
        cell.numFmt = 'dd/mm/yyyy';
        cell.alignment = { horizontal: 'center' };
      } else if ([10, 11, 12, 13, 14, 15, 21, 22, 23].includes(colIdx) && cell.value !== '') {
        cell.numFmt = '#,##0';
        cell.alignment = { horizontal: 'right' };
      }
    });
  });

  ws.columns = [
    { width: 12 },
    { width: 10 },
    { width: 9 },
    { width: 13 },
    { width: 16 },
    { width: 24 },
    { width: 18 },
    { width: 12 },
    { width: 16 },
    { width: 15 },
    { width: 12 },
    { width: 17 },
    { width: 15 },
    { width: 15 },
    { width: 17 },
    { width: 16 },
    { width: 13 },
    { width: 16 },
    { width: 16 },
    { width: 22 },
    { width: 16 },
    { width: 13 },
    { width: 16 },
    { width: 13 },
    { width: 22 },
    { width: 12 },
    { width: 28 },
  ];

  return wb.xlsx.writeBuffer();
}
