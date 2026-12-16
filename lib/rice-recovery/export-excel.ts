import * as XLSXStyle from 'xlsx-js-style';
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
  'Chênh Lệch (LK- ĐV)',
  'Địa điểm cân',
];

const COL_COUNT = HEADERS.length;
const COL_TYLE1 = 8;
const COL_TYLE2 = 9;
const COL_CHENHLECH = 10;
const COL_DIADIEM = 11;

const THIN = { style: 'thin', color: { rgb: 'B7B7B7' } } as const;
const BORDER_ALL = { top: THIN, bottom: THIN, left: THIN, right: THIN };

const HEADER_FILL = { patternType: 'solid', fgColor: { rgb: '0F766E' } } as const;
const SUMMARY_FILL = { patternType: 'solid', fgColor: { rgb: 'CCFBF1' } } as const;
const RED = { rgb: 'C00000' };

const CHENH_LECH_FORMAT = '#,##0;"- "#,##0';

function round2(n: number | null): number | null {
  if (n == null) return null;
  return Math.round(n * 100) / 100;
}

function cellRef(r: number, c: number): string {
  return XLSXStyle.utils.encode_cell({ r, c });
}

const CENTERED_COLS = new Set([0, 1, 2, 6, COL_TYLE1, COL_TYLE2, COL_CHENHLECH]);

/**
 * Xuất file Excel "BẢNG KÊ BÁO CÁO THU HỒI LÚA TƯƠI KHÔ NGÀY dd/mm/yyyy" với bố cục
 * và màu sắc tương tự mẫu báo cáo thủ công hiện tại:
 *  - Dòng 1: tiêu đề.
 *  - Dòng 2: dải tím nhạt, 3 ô số liệu tổng hợp (đỏ, đậm) nằm ngay trên 3 cột tỷ lệ/chênh lệch.
 *  - Dòng 3: tiêu đề cột (nền xanh đậm, chữ trắng).
 *  - Các dòng dữ liệu: cột "TL Thu Hồi Đầu Vào" luôn tô đỏ; cột "Chênh Lệch" tô đỏ khi âm.
 */
export function buildRecoveryReportWorkbookBuffer(result: RecoveryReportResult): Uint8Array {
  const { rows, summary } = result;

  const aoa: unknown[][] = [];
  aoa.push([`BẢNG KÊ BÁO CÁO THU HỒI LÚA TƯƠI KHÔ NGÀY ${summary.targetDateDmy}`]);

  const summaryRow: unknown[] = new Array(COL_COUNT).fill(null);
  summaryRow[COL_TYLE1] = round2(summary.avgTyLeThuHoiLuaKho);
  summaryRow[COL_TYLE2] = round2(summary.avgTlThuHoiDauVao);
  summaryRow[COL_CHENHLECH] = summary.totalChenhLech != null ? Math.round(summary.totalChenhLech) : null;
  aoa.push(summaryRow);

  aoa.push([...HEADERS]);

  rows.forEach((r, idx) => {
    aoa.push([
      idx + 1,
      r.ksc,
      formatDmy(r.ngayThang),
      r.tenPhuongTien,
      r.diemSay,
      r.nhaCungCap,
      r.loaiLua,
      r.maLo,
      round2(r.tyLeThuHoiLuaKho),
      round2(r.tlThuHoiDauVao),
      r.chenhLech != null ? Math.round(r.chenhLech) : null,
      r.diaDiemCan,
    ]);
  });

  const ws = XLSXStyle.utils.aoa_to_sheet(aoa);
  const DATA_START = 3;

  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: COL_COUNT - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: COL_TYLE1 - 1 } },
    { s: { r: 1, c: COL_DIADIEM }, e: { r: 1, c: COL_DIADIEM } },
  ];

  ws['!cols'] = [
    { wch: 5 },
    { wch: 8 },
    { wch: 11 },
    { wch: 20 },
    { wch: 12 },
    { wch: 22 },
    { wch: 10 },
    { wch: 16 },
    { wch: 14 },
    { wch: 14 },
    { wch: 13 },
    { wch: 26 },
  ];

  ws['!rows'] = [
    { hpt: 28 },
    { hpt: 22 },
    { hpt: 36 },
    ...rows.map((r) => {
      const lineCount = Math.max(
        1,
        r.nhaCungCap.split(/\r?\n/).length,
        r.maLo.split(/\r?\n/).length,
        r.diaDiemCan.split(/\r?\n/).length,
        r.ksc.split(/\r?\n/).length
      );
      return { hpt: Math.max(20, lineCount * 16) };
    }),
  ];

  // --- Dòng 1: tiêu đề ---
  const titleRef = cellRef(0, 0);
  if (ws[titleRef]) {
    ws[titleRef].s = {
      font: { bold: true, sz: 16 },
      alignment: { horizontal: 'left', vertical: 'center' },
    };
  }

  // --- Dòng 2: dải tổng hợp ---
  for (let c = 0; c < COL_COUNT; c++) {
    const ref = cellRef(1, c);
    if (!ws[ref]) ws[ref] = { t: 's', v: '' };
    const isMetricCol = c === COL_TYLE1 || c === COL_TYLE2 || c === COL_CHENHLECH;
    ws[ref].s = {
      fill: SUMMARY_FILL,
      font: isMetricCol ? { bold: true, color: RED, sz: 13 } : { sz: 11 },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: BORDER_ALL,
    };
    if (c === COL_CHENHLECH && typeof ws[ref].v === 'number') {
      ws[ref].z = CHENH_LECH_FORMAT;
    }
    if ((c === COL_TYLE1 || c === COL_TYLE2) && typeof ws[ref].v === 'number') {
      ws[ref].z = '0.00';
    }
  }

  // --- Dòng 3: tiêu đề cột ---
  for (let c = 0; c < COL_COUNT; c++) {
    const ref = cellRef(2, c);
    if (!ws[ref]) ws[ref] = { t: 's', v: HEADERS[c] };
    ws[ref].s = {
      fill: HEADER_FILL,
      font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 11 },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      border: BORDER_ALL,
    };
  }

  // --- Các dòng dữ liệu ---
  rows.forEach((r, idx) => {
    const rIdx = DATA_START + idx;
    for (let c = 0; c < COL_COUNT; c++) {
      const ref = cellRef(rIdx, c);
      if (!ws[ref]) ws[ref] = { t: 's', v: '' };

      const isTyLe2 = c === COL_TYLE2;
      const chenhLechNegative = c === COL_CHENHLECH && typeof r.chenhLech === 'number' && r.chenhLech < 0;

      ws[ref].s = {
        font: {
          color: isTyLe2 || chenhLechNegative ? RED : undefined,
          bold: isTyLe2,
        },
        alignment: {
          horizontal: CENTERED_COLS.has(c) ? 'center' : 'left',
          vertical: 'center',
          wrapText: true,
        },
        border: BORDER_ALL,
      };

      if (c === COL_CHENHLECH && typeof ws[ref].v === 'number') {
        ws[ref].z = CHENH_LECH_FORMAT;
      }
      if ((c === COL_TYLE1 || c === COL_TYLE2) && typeof ws[ref].v === 'number') {
        ws[ref].z = '0.00';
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
