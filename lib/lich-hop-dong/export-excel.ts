import ExcelJS from 'exceljs';
import { formatLongDateVi, weekdayLabelVi } from './date-utils';
import { sortByPaddyType } from './row-order';
import { LichHopDongRow } from './types';

const FONT_NAME = 'Times New Roman';
const COLOR_GREEN = 'FF00703C';
const COLOR_RED = 'FFC00000';
const COLOR_TOTAL_BG = 'FFFFF2CC';

const HEADERS = [
  'STT',
  'KCS',
  'NHÀ CUNG CẤP',
  'SỐ HĐ',
  'LOẠI LÚA',
  'SỐ LƯỢNG (KG)',
  'GIÁ HẾT PHÍ',
  'THÀNH TIỀN',
  'ĐỊA ĐIỂM',
  'GHI CHÚ',
  'PHƯƠNG TIỆN NHẬN HÀNG',
];
const COLUMN_WIDTHS = [6, 10, 26, 14, 20, 16, 13, 18, 40, 36, 24];
const LAST_COL = String.fromCharCode(64 + HEADERS.length); // K
const TITLE_ROW = 1;
const SUBTITLE_ROW = 2;
const HEADER_ROW = 3;
const FIRST_DATA_ROW = 4;
const FOOTNOTE =
  '* LƯU Ý: Tất cả các KCS tổng hợp công nợ cần THANH TOÁN GẤP vào NHÓM NHẬN HÀNG trước 9h sáng hằng ngày';

function applyThinBorder(cell: ExcelJS.Cell): void {
  const side = { style: 'thin' as const, color: { argb: 'FF000000' } };
  cell.border = { top: side, left: side, bottom: side, right: side };
}

/**
 * Xuất file Excel "Kế hoạch nhận hàng" theo đúng layout mẫu.
 * THÀNH TIỀN và dòng TỔNG CỘNG là công thức, nên user sửa số trong Excel vẫn tự tính lại.
 */
export async function buildLichHopDongExcelBuffer(params: {
  date: string;
  rows: LichHopDongRow[];
}): Promise<Buffer> {
  const { date } = params;
  const rows = sortByPaddyType(params.rows);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Công ty TNHH XNK Chơn Chính';
  wb.created = new Date();

  const ws = wb.addWorksheet('Lich_Hop_Dong', {
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  ws.views = [{ state: 'frozen', ySplit: HEADER_ROW }];
  COLUMN_WIDTHS.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  // Tiêu đề
  ws.mergeCells(`A${TITLE_ROW}:${LAST_COL}${TITLE_ROW}`);
  const title = ws.getCell(`A${TITLE_ROW}`);
  title.value = `KẾ HOẠCH NHẬN HÀNG ${weekdayLabelVi(date)}`;
  title.font = { name: FONT_NAME, size: 18, bold: true, color: { argb: COLOR_GREEN } };
  title.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(TITLE_ROW).height = 30;

  ws.mergeCells(`A${SUBTITLE_ROW}:${LAST_COL}${SUBTITLE_ROW}`);
  const subtitle = ws.getCell(`A${SUBTITLE_ROW}`);
  subtitle.value = formatLongDateVi(date);
  subtitle.font = { name: FONT_NAME, size: 16, bold: true, color: { argb: COLOR_RED } };
  subtitle.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(SUBTITLE_ROW).height = 26;

  // Header
  const headerRow = ws.getRow(HEADER_ROW);
  HEADERS.forEach((h, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = h;
    cell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_GREEN } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    applyThinBorder(cell);
  });
  headerRow.height = 34;

  // Dữ liệu
  rows.forEach((r, idx) => {
    const rowNo = FIRST_DATA_ROW + idx;
    const row = ws.getRow(rowNo);
    const contractCell = [r.contractNo, r.season].filter(Boolean).join('\n');

    row.getCell(1).value = idx + 1;
    row.getCell(2).value = r.kcs;
    row.getCell(3).value = r.supplier;
    row.getCell(4).value = contractCell;
    row.getCell(5).value = r.riceType;
    row.getCell(6).value = r.quantityKg;
    row.getCell(7).value = r.pricePerKg;
    row.getCell(8).value = {
      formula: `F${rowNo}*G${rowNo}`,
      result: r.quantityKg * r.pricePerKg,
    };
    row.getCell(9).value = r.location;
    row.getCell(10).value = r.note;
    row.getCell(11).value = r.receiveVehicle;

    for (let c = 1; c <= HEADERS.length; c++) {
      const cell = row.getCell(c);
      const isQty = c === 6;
      const isNote = c === 10;
      cell.font = {
        name: FONT_NAME,
        size: 11,
        bold: c === 1 || c === 2 || c === 3 || isQty || isNote,
        color: { argb: isNote ? COLOR_GREEN : isQty ? COLOR_RED : 'FF000000' },
      };
      const isNumeric = c === 6 || c === 7 || c === 8;
      cell.alignment = {
        horizontal: isNumeric ? 'right' : c === 1 || c === 2 || c === 4 || c === 10 || c === 11 ? 'center' : 'left',
        vertical: 'middle',
        wrapText: true,
      };
      if (isNumeric) cell.numFmt = '#,##0';
      applyThinBorder(cell);
    }
    row.height = 34;
  });

  // Dòng tổng cộng
  const totalRowNo = FIRST_DATA_ROW + rows.length;
  const hasRows = rows.length > 0;
  const qtyRange = `F${FIRST_DATA_ROW}:F${totalRowNo - 1}`;
  const amountRange = `H${FIRST_DATA_ROW}:H${totalRowNo - 1}`;
  const totalKg = rows.reduce((s, r) => s + r.quantityKg, 0);
  const totalAmount = rows.reduce((s, r) => s + r.quantityKg * r.pricePerKg, 0);

  ws.mergeCells(`A${totalRowNo}:E${totalRowNo}`);
  const totalLabel = ws.getCell(`A${totalRowNo}`);
  totalLabel.value = 'TỔNG CỘNG';
  totalLabel.font = { name: FONT_NAME, size: 12, bold: true, color: { argb: COLOR_RED } };
  totalLabel.alignment = { horizontal: 'center', vertical: 'middle' };

  const qtyTotal = ws.getCell(`F${totalRowNo}`);
  qtyTotal.value = hasRows ? { formula: `SUM(${qtyRange})`, result: totalKg } : 0;
  qtyTotal.numFmt = '#,##0';

  const amountTotal = ws.getCell(`H${totalRowNo}`);
  amountTotal.value = hasRows ? { formula: `SUM(${amountRange})`, result: totalAmount } : 0;
  amountTotal.numFmt = '#,##0';

  for (let c = 1; c <= HEADERS.length; c++) {
    const cell = ws.getCell(totalRowNo, c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_TOTAL_BG } };
    cell.font = { name: FONT_NAME, size: 12, bold: true, color: { argb: COLOR_RED } };
    cell.alignment = { horizontal: c === 6 || c === 8 ? 'right' : 'center', vertical: 'middle' };
    applyThinBorder(cell);
  }
  ws.getRow(totalRowNo).height = 26;

  // Ghi chú cuối trang
  const noteRowNo = totalRowNo + 2;
  ws.mergeCells(`A${noteRowNo}:${LAST_COL}${noteRowNo}`);
  const note = ws.getCell(`A${noteRowNo}`);
  note.value = FOOTNOTE;
  note.font = { name: FONT_NAME, size: 10, bold: true, italic: true, color: { argb: COLOR_RED } };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
