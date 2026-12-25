import * as XLSXStyle from 'xlsx-js-style';
import { sanitizeExcelCell } from '@/lib/excel/sanitizeCell';
import {
  computeAutoColumnWidths,
  computeRowHeightPt,
  estimateWrappedLines,
} from './excel-layout';
import { RecoveryReportResult } from './types';
import { formatDmy } from './vn-text';

const HEADERS = [
  'STT',
  'KSC',
  'Ngày Tháng',
  'Tên Phương Tiện',
  'Điểm Sấy',
  'Nhà cung cấp',
  'Loại Lúa',
  'Mã Lô',
  'Tỷ Lệ Thu Hồi Lúa Khô (kg)',
  'TL Thu Hồi Đầu Vào (Kg)',
  'Phần Trăm Mất Sau Sấy (%)',
  'Địa điểm cân',
];

const COL_COUNT = HEADERS.length;
const COL_TYLE1 = 8;
const COL_TYLE2 = 9;
const COL_NGOT_SAU_SAY = 10;

// Giới hạn [tối thiểu, tối đa] độ rộng từng cột (wch) để chữ không bao giờ bị ### hoặc mất nét khi in/xem
const COL_WIDTH_BOUNDS: ReadonlyArray<readonly [number, number]> = [
  [6, 9],     // 0: STT
  [11, 24],   // 1: KSC
  [14, 16],   // 2: Ngày Tháng (luôn rộng >= 14 cho dd/mm/yyyy)
  [24, 38],   // 3: Tên Phương Tiện
  [15, 24],   // 4: Điểm Sấy
  [26, 44],   // 5: Nhà cung cấp
  [13, 22],   // 6: Loại Lúa
  [19, 28],   // 7: Mã Lô
  [19, 24],   // 8: Tỷ Lệ Thu Hồi Lúa Khô (kg)
  [19, 24],   // 9: TL Thu Hồi Đầu Vào (Kg)
  [18, 24],   // 10: Phần Trăm Mất Sau Sấy (%)
  [30, 50],   // 11: Địa điểm cân
];

const BORDER_COLOR = 'CBD5E1';
const TEAL_DARK = '0F766E';
const THIN_BORDER = { style: 'thin', color: { rgb: BORDER_COLOR } } as const;
const MED_TEAL_BORDER = { style: 'medium', color: { rgb: TEAL_DARK } } as const;
const BORDER_ALL = { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER };

const TITLE_FILL = { patternType: 'solid', fgColor: { rgb: 'F0FDFA' } } as const;
const HEADER_FILL = { patternType: 'solid', fgColor: { rgb: TEAL_DARK } } as const;
const SUMMARY_FILL = { patternType: 'solid', fgColor: { rgb: 'CCFBF1' } } as const;
const ZEBRA_EVEN_FILL = { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } } as const;
const ZEBRA_ODD_FILL = { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } } as const;

const RED = { rgb: 'C00000' };
const TEAL_TEXT = { rgb: TEAL_DARK };
const DARK_TEXT = { rgb: '0F172A' };
const BLUE_TEXT = { rgb: '0369A1' };

const FONT_NAME = 'Times New Roman';
const PERCENT_FORMAT = '0.00%';
const DECIMAL_FORMAT = '0.00';

function round2(n: number | null): number | null {
  if (n == null) return null;
  return Math.round(n * 100) / 100;
}

function cellRef(r: number, c: number): string {
  return XLSXStyle.utils.encode_cell({ r, c });
}

const CENTERED_COLS = new Set([0, 1, 2, 4, 6, COL_TYLE1, COL_TYLE2, COL_NGOT_SAU_SAY]);

/**
 * Xuất file Excel "BẢNG KÊ BÁO CÁO THU HỒI LÚA TƯƠI KHÔ NGÀY dd/mm/yyyy" với bố cục
 * thoáng đẹp, tự giãn độ rộng cột + chiều cao dòng theo nội dung để không bao giờ che khuất chữ:
 *  - Dòng 1: Tiêu đề báo cáo căn giữa, chữ to rõ ràng.
 *  - Dòng 2: Dải tổng hợp có nhãn "TRUNG BÌNH / TỔNG CỘNG (N LÔ)" và 3 chỉ số đỏ đậm.
 *  - Dòng 3: Tiêu đề cột (nền xanh đậm, chữ trắng).
 *  - Các dòng dữ liệu: xen kẽ màu nền dịu mắt, bọc chữ tự động + chiều cao đủ mọi dòng.
 */
export function buildRecoveryReportWorkbookBuffer(result: RecoveryReportResult): Uint8Array {
  const { rows, summary } = result;

  const aoa: unknown[][] = [];
  aoa.push([`BẢNG KÊ BÁO CÁO THU HỒI LÚA TƯƠI KHÔ NGÀY ${summary.targetDateDmy}`]);

  const summaryRow: unknown[] = new Array(COL_COUNT).fill(null);
  summaryRow[0] = `TRUNG BÌNH / TỔNG CỘNG (${summary.rowCount} LÔ)`;
  summaryRow[COL_TYLE1] = round2(summary.avgTyLeThuHoiLuaKho);
  summaryRow[COL_TYLE2] = round2(summary.avgTlThuHoiDauVao);
  summaryRow[COL_NGOT_SAU_SAY] =
    summary.avgTyLeNgotSauSay != null ? Math.round(summary.avgTyLeNgotSauSay * 100) / 10000 : null;
  aoa.push(summaryRow);

  aoa.push([...HEADERS]);

  const dataAoaRows: unknown[][] = rows.map((r, idx) => [
    idx + 1,
    sanitizeExcelCell(r.ksc),
    formatDmy(r.ngayThang),
    sanitizeExcelCell(r.tenPhuongTien),
    sanitizeExcelCell(r.diemSay),
    sanitizeExcelCell(r.nhaCungCap),
    sanitizeExcelCell(r.loaiLua),
    sanitizeExcelCell(r.maLo),
    round2(r.tyLeThuHoiLuaKho),
    round2(r.tlThuHoiDauVao),
    r.tyLeNgotSauSay != null ? Math.round(r.tyLeNgotSauSay * 100) / 10000 : null,
    sanitizeExcelCell(r.diaDiemCan),
  ]);
  aoa.push(...dataAoaRows);

  const ws = XLSXStyle.utils.aoa_to_sheet(aoa);
  const DATA_START = 3;

  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: COL_COUNT - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: COL_TYLE1 - 1 } },
  ];

  // Đo độ rộng cột từ dòng tổng hợp (trừ nhãn cột 0 đã merge), dòng header và toàn bộ dữ liệu
  const colWidths = computeAutoColumnWidths(
    [summaryRow.map((v, idx) => (idx === 0 ? '' : v)), HEADERS, ...dataAoaRows],
    COL_WIDTH_BOUNDS,
    { headerRowIndex: 1, paddingWch: 5, fontFactor: 1.22, wrapHeaderMaxLines: 2 }
  );
  ws['!cols'] = colWidths.map((wch) => ({ wch }));

  // Tính chiều cao đủ thoáng cho tiêu đề, tổng hợp, header và từng dòng dữ liệu
  const maxHeaderLines = HEADERS.reduce(
    (max, h, colIdx) => Math.max(max, estimateWrappedLines(h, colWidths[colIdx], 1.18)),
    1
  );

  ws['!rows'] = [
    { hpt: 36 },
    { hpt: 28 },
    { hpt: Math.max(42, maxHeaderLines * 17 + 12) },
    ...dataAoaRows.map((rowVals) => ({
      hpt: computeRowHeightPt(rowVals, colWidths, {
        minHeightPt: 26,
        lineHeightPt: 17,
        verticalPadPt: 10,
      }),
    })),
  ];

  // --- Dòng 1: tiêu đề ---
  for (let c = 0; c < COL_COUNT; c++) {
    const ref = cellRef(0, c);
    if (!ws[ref]) ws[ref] = { t: 's', v: '' };
    ws[ref].s = {
      fill: TITLE_FILL,
      font: { name: FONT_NAME, bold: true, sz: 15, color: TEAL_TEXT },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      border: { bottom: MED_TEAL_BORDER },
    };
  }

  // --- Dòng 2: dải tổng hợp ---
  for (let c = 0; c < COL_COUNT; c++) {
    const ref = cellRef(1, c);
    if (!ws[ref]) ws[ref] = { t: 's', v: '' };
    const isMetricCol = c === COL_TYLE1 || c === COL_TYLE2 || c === COL_NGOT_SAU_SAY;
    const isLabelCol = c < COL_TYLE1;
    ws[ref].s = {
      fill: SUMMARY_FILL,
      font: isMetricCol
        ? { name: FONT_NAME, bold: true, color: RED, sz: 12 }
        : { name: FONT_NAME, bold: true, color: TEAL_TEXT, sz: 11 },
      alignment: {
        horizontal: isLabelCol ? 'right' : 'center',
        vertical: 'center',
      },
      border: BORDER_ALL,
    };
    if (c === COL_NGOT_SAU_SAY && typeof ws[ref].v === 'number') {
      ws[ref].z = PERCENT_FORMAT;
    }
    if ((c === COL_TYLE1 || c === COL_TYLE2) && typeof ws[ref].v === 'number') {
      ws[ref].z = DECIMAL_FORMAT;
    }
  }

  // --- Dòng 3: tiêu đề cột ---
  for (let c = 0; c < COL_COUNT; c++) {
    const ref = cellRef(2, c);
    if (!ws[ref]) ws[ref] = { t: 's', v: HEADERS[c] };
    ws[ref].s = {
      fill: HEADER_FILL,
      font: { name: FONT_NAME, bold: true, color: { rgb: 'FFFFFF' }, sz: 11 },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      border: BORDER_ALL,
    };
  }

  // --- Các dòng dữ liệu ---
  rows.forEach((_r, idx) => {
    const rIdx = DATA_START + idx;
    const isLastRow = idx === rows.length - 1;
    const rowFill = idx % 2 === 0 ? ZEBRA_EVEN_FILL : ZEBRA_ODD_FILL;

    for (let c = 0; c < COL_COUNT; c++) {
      const ref = cellRef(rIdx, c);
      if (!ws[ref]) ws[ref] = { t: 's', v: '' };

      const isTyLe2 = c === COL_TYLE2;
      const isPercent = c === COL_NGOT_SAU_SAY;
      const isVariety = c === 6;
      const isKsc = c === 1;

      ws[ref].s = {
        fill: rowFill,
        font: {
          name: FONT_NAME,
          sz: 11,
          color: isTyLe2 ? RED : isVariety ? BLUE_TEXT : DARK_TEXT,
          bold: isTyLe2 || isPercent || isVariety || isKsc,
        },
        alignment: {
          horizontal: CENTERED_COLS.has(c) ? 'center' : 'left',
          vertical: 'center',
          wrapText: true,
        },
        border: {
          top: THIN_BORDER,
          left: THIN_BORDER,
          right: THIN_BORDER,
          bottom: isLastRow ? MED_TEAL_BORDER : THIN_BORDER,
        },
      };

      if (c === COL_NGOT_SAU_SAY && typeof ws[ref].v === 'number') {
        ws[ref].z = PERCENT_FORMAT;
      }
      if ((c === COL_TYLE1 || c === COL_TYLE2) && typeof ws[ref].v === 'number') {
        ws[ref].z = DECIMAL_FORMAT;
      }
    }
  });

  const wb = XLSXStyle.utils.book_new();
  XLSXStyle.utils.book_append_sheet(wb, ws, 'ThuHoi');
  const out = XLSXStyle.write(wb, { type: 'array', bookType: 'xlsx' });
  if (out instanceof Uint8Array) return out;
  if (Array.isArray(out)) return Uint8Array.from(out);
  return new Uint8Array(out as ArrayBuffer);
}
