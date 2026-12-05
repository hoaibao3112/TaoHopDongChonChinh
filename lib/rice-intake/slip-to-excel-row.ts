import { OcrPhieuCanResult } from '@/lib/dang-tai/types';
import { normalizePlate } from '@/lib/dang-tai/plate';
import { removeVietnameseTones } from '@/lib/dang-tai/unaccent';

export type DatePasteFormat = 'iso' | 'dmy' | 'dmy-text' | 'mdy';

export interface SlipExcelRow {
  id: string;
  fileName: string;
  soPhieu: string | null;
  gioCan: string | null;
  xuatNhap: string | null;
  /** Cột A: SỐ HĐ (mặc định '00') */
  soHd: string;
  /** Cột B: NGÀY CÂN (DD/MM/YYYY) */
  ngayCan: string;
  /** Cột C: NHÂN VIÊN THU MUA */
  nhanVienThuMua: string;
  /** Cột D: KHÁCH HÀNG */
  khachHang: string;
  /** Cột E: PHƯƠNG TIỆN */
  phuongTien: string;
  /** Cột F: LOẠI LÚA */
  loaiLua: string;
  /** Cột G: MÃ LÔ (tùy chọn / để trống) */
  maLo: string;
  /** Cột H: SỐ LƯỢNG (KG) */
  soLuongKg: number | '';
  /** Cột I: GIÁ LÚA (tùy chọn / để trống) */
  giaLua: string;
  /** Cột O: NGÂN HÀNG / TRẠNG THÁI TT (mặc định 'CHƯA TT') */
  nganHang?: string;
  /** Cột AK: MÃ LAU (mặc định = SỐ LƯỢNG KG) */
  maLau?: number | '';
  /** Ghi chú phụ đọc được trên phiếu để tham khảo */
  ghiChuOcr?: string;
}

export const DEFAULT_BUYER_NAMES: readonly string[] = [
  'KHÁNH',
  'NHƠN',
  'THỨC',
  'MINH',
  'ĐẠT',
  'THUẬN',
  'NHÂN',
  'TẤN',
  'ĐÔ',
  'THỊNH',
  'ĐỒNG',
  'QUÂN',
  'PHÁT',
  'THUẬT',
  'HIẾU NNX',
  'NGOAN NNX',
  'PHÚC NNX',
] as const;

export const STANDARD_VARIETY_SUGGESTIONS: readonly string[] = [
  'OM18',
  'ĐT8',
  'L5451',
  'ST25',
  'ST24',
  'STCPC',
  'NẾP',
  'L504',
  'JASMINE',
  'RVT',
  'ĐÀI THƠM 8',
] as const;

export const EXCEL_COLUMN_DEFS = [
  { col: 'A', key: 'soHd', label: 'SỐ HĐ' },
  { col: 'B', key: 'ngayCan', label: 'NGÀY CÂN' },
  { col: 'C', key: 'nhanVienThuMua', label: 'NHÂN VIÊN THU MUA' },
  { col: 'D', key: 'khachHang', label: 'KHÁCH HÀNG' },
  { col: 'E', key: 'phuongTien', label: 'PHƯƠNG TIỆN' },
  { col: 'F', key: 'loaiLua', label: 'LOẠI LÚA' },
  { col: 'G', key: 'maLo', label: 'MÃ LÔ' },
  { col: 'H', key: 'soLuongKg', label: 'SỐ LƯỢNG (KG)' },
  { col: 'I', key: 'giaLua', label: 'GIÁ LÚA' },
] as const;

/**
 * Rút gọn và chuẩn hóa tên loại lúa đọc từ phiếu cân sang ký hiệu file nhập lúa (OM18, ĐT8, L5451, ST25...).
 */
export function extractVarietyFromSlip(rawVariety: string | null | undefined): string {
  if (!rawVariety) return '';

  // Bỏ tiền tố "LÚA TƯƠI", "LUA TUOI", "LÚA KHÔ", "LUA KHO", "LÚA GIỐNG"
  const stripped = rawVariety
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(?:l[uú]a\s+(?:t[uư][oơ]i|kh[oô])|lua\s+(?:tuoi|kho))\s+/i, '')
    .trim();

  const source = stripped || rawVariety.trim();
  const asciiUpper = removeVietnameseTones(source).toUpperCase().replace(/\s+/g, ' ').trim();
  const compact = asciiUpper.replace(/\s+/g, '');

  if (!asciiUpper) return '';
  if (compact.includes('OM18')) return 'OM18';
  if (asciiUpper.includes('DAI THOM') || compact.includes('DT8')) return 'ĐT8';
  if (compact.includes('5451')) return 'L5451';
  if (compact.includes('504')) return 'L504';
  if (compact.includes('STCPC')) return 'STCPC';
  if (compact.includes('ST25')) return 'ST25';
  if (compact.includes('ST24')) return 'ST24';
  if (asciiUpper.includes('NEP CPC')) return 'NẾP CPC';
  if (asciiUpper.includes('NEP')) return 'NẾP';
  if (asciiUpper.includes('JASMINE')) return 'JASMINE';
  if (asciiUpper.includes('RVT')) return 'RVT';

  return source.toUpperCase();
}

/**
 * Chuẩn hóa ngày cân về DD/MM/YYYY từ ngayCan hoặc ngayGioCan.
 */
export function normalizeSlipDateDmy(
  ngayCan: string | null | undefined,
  ngayGioCan?: string | null
): string {
  const candidates = [ngayCan, ngayGioCan].filter((v): v is string => Boolean(v && v.trim()));

  for (const raw of candidates) {
    const s = raw.trim();

    // Ưu tiên kiểm tra YYYY-MM-DD / YYYY/MM/DD trước để tránh khớp nhầm 2 số cuối của năm (2026 -> 26)
    const ymd = s.match(/(?:^|[^\d])(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:$|[^\d])/);
    if (ymd) {
      const yyyy = Number(ymd[1]);
      const mm = Number(ymd[2]);
      const dd = Number(ymd[3]);
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
        return `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}/${yyyy}`;
      }
    }

    // Dạng DD/MM/YYYY hoặc DD-MM-YYYY hoặc DD/MM/YY
    const dmy = s.match(/(?:^|[^\d])(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(?:$|[^\d])/);
    if (dmy) {
      const dd = Number(dmy[1]);
      const mm = Number(dmy[2]);
      let yyyy = Number(dmy[3]);
      if (yyyy < 100) yyyy += 2000;
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
        return `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}/${yyyy}`;
      }
    }
  }

  return '';
}

/**
 * Định dạng biển số xe chuẩn file Excel (dùng khoảng trắng thay dấu '-', vd: 55G 12345, 63C 15877); giữ nguyên tên ghe/sà lan có dấu.
 */
export function formatVehicleForExcel(soXe: string | null | undefined): string {
  if (!soXe) return '';
  const trimmed = soXe.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!trimmed) return '';

  const compact = normalizePlate(trimmed);
  const truckMatch = compact.match(/^([0-9]{2}[A-Z]{1,2})([0-9]{4,5})$/);
  if (truckMatch) {
    return `${truckMatch[1]} ${truckMatch[2]}`;
  }
  return trimmed.replace(/([0-9]{2}[A-Z]{1,2})\s*[-–.]\s*([0-9]{4,5})/g, '$1 $2');
}

export interface BuildSlipExcelRowInput {
  id: string;
  fileName: string;
  ocrData: OcrPhieuCanResult;
  normalizedCustomerName: string;
  defaultContractNo?: string;
  defaultBuyer?: string;
}

/**
 * Chuyển kết quả OCR 1 phiếu cân thành 1 dòng 9 cột (A..I) khớp file Excel Nhập Lúa.
 */
export function buildSlipExcelRow({
  id,
  fileName,
  ocrData,
  normalizedCustomerName,
  defaultContractNo = '00',
  defaultBuyer = '',
}: BuildSlipExcelRowInput): SlipExcelRow {
  const weightRaw =
    typeof ocrData.tlHangKg === 'number' && Number.isFinite(ocrData.tlHangKg) && ocrData.tlHangKg > 0
      ? Math.round(ocrData.tlHangKg)
      : '';

  return {
    id,
    fileName,
    soPhieu: ocrData.soPhieu ?? null,
    gioCan: ocrData.gioCan ?? null,
    xuatNhap: ocrData.xuatNhap ?? null,
    soHd: (defaultContractNo || '00').trim() || '00',
    ngayCan: normalizeSlipDateDmy(ocrData.ngayCan, ocrData.ngayGioCan),
    nhanVienThuMua: defaultBuyer.trim().toUpperCase(),
    khachHang: (normalizedCustomerName || ocrData.khachHang || '').trim().toUpperCase(),
    phuongTien: formatVehicleForExcel(ocrData.soXe),
    loaiLua: extractVarietyFromSlip(ocrData.loaiHang),
    maLo: '',
    soLuongKg: weightRaw,
    giaLua: '',
    nganHang: 'CHƯA TT',
    maLau: weightRaw,
    ghiChuOcr: ocrData.ghiChu ? ocrData.ghiChu.trim() : undefined,
  };
}

/**
 * Chuyển chuỗi DD/MM/YYYY thành khóa sắp xếp số YYYYMMDD (không hợp lệ -> Infinity để xuống cuối).
 */
export function dmyToSortNumber(dmy: string): number {
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return Number.MAX_SAFE_INTEGER;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yyyy = Number(m[3]);
  return yyyy * 10000 + mm * 100 + dd;
}

/**
 * Sắp xếp danh sách dòng theo Ngày cân tăng dần, cùng ngày xếp theo Giờ cân tăng dần.
 */
export function sortSlipExcelRowsByDate(rows: SlipExcelRow[]): SlipExcelRow[] {
  return [...rows].sort((a, b) => {
    const da = dmyToSortNumber(a.ngayCan);
    const db = dmyToSortNumber(b.ngayCan);
    if (da !== db) return da - db;

    const ga = (a.gioCan || '').trim();
    const gb = (b.gioCan || '').trim();
    if (ga && gb) return ga.localeCompare(gb);
    return 0;
  });
}

/**
 * Định dạng Ngày Cân khi copy vào clipboard Excel theo lựa chọn locale.
 */
export function formatDateForClipboard(dmy: string, format: DatePasteFormat = 'iso'): string {
  const trimmed = dmy.trim();
  if (!trimmed) return '';

  const m = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return trimmed;

  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3];

  switch (format) {
    case 'iso':
      return `${yyyy}-${mm}-${dd}`;
    case 'mdy':
      return `${mm}/${dd}/${yyyy}`;
    case 'dmy':
    case 'dmy-text':
    default:
      return `${dd}/${mm}/${yyyy}`;
  }
}

/**
 * Làm sạch giá trị số (Số lượng hoặc Giá lúa) khi xuất sang Excel: bỏ dấu chấm/phẩy ngăn cách nghìn nếu có.
 */
export function normalizeNumericCellForExcel(val: string | number | '' | null | undefined): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? String(Math.round(val)) : '';
  }
  const s = val.trim();
  if (!s) return '';
  const digits = s.replace(/[.,\s]/g, '');
  if (/^\d+$/.test(digits)) {
    return String(Number(digits));
  }
  return s;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeTsvCell(text: string): string {
  return text.replace(/[\t\r\n]+/g, ' ').trim();
}

function formatPlainCellPreservingLeadingZero(text: string): string {
  const cleaned = sanitizeTsvCell(text);
  if (/^0\d+$/.test(cleaned)) {
    return `="${cleaned}"`;
  }
  return cleaned;
}

export interface ExcelClipboardOptions {
  datePasteFormat?: DatePasteFormat;
  includeHeaders?: boolean;
}

export interface ExcelClipboardPayload {
  html: string;
  plainText: string;
  /** TSV chuyên dùng dán Ctrl+V giữ nguyên 100% font/đường kẻ sẵn có của Excel và vẫn giữ số '00' */
  excelPasteText: string;
  rowCount: number;
}

/**
 * Tạo cả HTML table (giữ nguyên '00' bằng mso-number-format:'\@' khi dán vào Excel) và plain-text TSV.
 */
export function buildExcelClipboardPayload(
  rows: SlipExcelRow[],
  options: ExcelClipboardOptions = {}
): ExcelClipboardPayload {
  const datePasteFormat = options.datePasteFormat ?? 'iso';
  const includeHeaders = options.includeHeaders ?? false;

  const htmlRows: string[] = [];
  const tsvLines: string[] = [];
  const excelPasteLines: string[] = [];

  const baseTdStyle =
    "font-family:'Times New Roman',serif;font-size:14pt;color:#000000;border:.5pt solid windowtext;vertical-align:middle;";

  if (includeHeaders) {
    const headerCellsHtml = EXCEL_COLUMN_DEFS.map(
      (col) =>
        `<th style="${baseTdStyle}font-weight:bold;background:#f1f5f9;text-align:center;">${escapeHtml(col.label)}</th>`
    ).join('');
    htmlRows.push(`<tr>${headerCellsHtml}</tr>`);
    const headerLine = EXCEL_COLUMN_DEFS.map((col) => col.label).join('\t');
    tsvLines.push(headerLine);
    excelPasteLines.push(headerLine);
  }

  for (const row of rows) {
    const colA = (row.soHd || '00').trim() || '00';
    const colB = formatDateForClipboard(row.ngayCan, datePasteFormat);
    const colC = row.nhanVienThuMua.trim().toUpperCase();
    const colD = row.khachHang.trim().toUpperCase();
    const colE = row.phuongTien.trim().toUpperCase();
    const colF = row.loaiLua.trim().toUpperCase();
    const colG = row.maLo.trim().toUpperCase();
    const colH = normalizeNumericCellForExcel(row.soLuongKg);
    const colI = normalizeNumericCellForExcel(row.giaLua);

    const dateFormatRule = datePasteFormat === 'dmy-text' ? "mso-number-format:'\\@';" : '';
    const numFormatRule = "mso-number-format:'#,##0';text-align:right;";

    htmlRows.push(
      `<tr>` +
        `<td style="${baseTdStyle}mso-number-format:'\\@';">${escapeHtml(colA)}</td>` +
        `<td style="${baseTdStyle}${dateFormatRule}text-align:right;">${escapeHtml(colB)}</td>` +
        `<td style="${baseTdStyle}">${escapeHtml(colC)}</td>` +
        `<td style="${baseTdStyle}">${escapeHtml(colD)}</td>` +
        `<td style="${baseTdStyle}">${escapeHtml(colE)}</td>` +
        `<td style="${baseTdStyle}">${escapeHtml(colF)}</td>` +
        `<td style="${baseTdStyle}mso-number-format:'\\@';">${escapeHtml(colG)}</td>` +
        `<td style="${baseTdStyle}${colH ? numFormatRule : 'text-align:right;'}">${escapeHtml(colH)}</td>` +
        `<td style="${baseTdStyle}${colI ? numFormatRule : 'text-align:right;'}">${escapeHtml(colI)}</td>` +
      `</tr>`
    );

    const rawCells = [colA, colB, colC, colD, colE, colF, colG, colH, colI];
    tsvLines.push(rawCells.map(sanitizeTsvCell).join('\t'));
    excelPasteLines.push(
      [
        formatPlainCellPreservingLeadingZero(colA),
        sanitizeTsvCell(colB),
        sanitizeTsvCell(colC),
        sanitizeTsvCell(colD),
        sanitizeTsvCell(colE),
        sanitizeTsvCell(colF),
        formatPlainCellPreservingLeadingZero(colG),
        sanitizeTsvCell(colH),
        sanitizeTsvCell(colI),
      ].join('\t')
    );
  }

  const html = `<table border="1" cellspacing="0" cellpadding="0" style="border-collapse:collapse;"><tbody>${htmlRows.join('')}</tbody></table>`;
  const plainText = tsvLines.join('\n');
  const excelPasteText = excelPasteLines.join('\n');

  return {
    html,
    plainText,
    excelPasteText,
    rowCount: rows.length,
  };
}

export const PAYMENT_STATUS_SUGGESTIONS: readonly string[] = [
  'CHƯA TT',
  'MBBANK',
  'VIETINBANK',
  'VCB',
  'AGRIBANK',
  'BIDV',
  'ACB',
  'TIỀN MẶT',
] as const;

/**
 * Tạo chuỗi TSV dọc (mỗi dòng 1 giá trị) để dán thẳng vào Cột O ('CHƯA TT') hoặc Cột AK ('MÃ LAU')
 * trong Excel mà không ghi đè công thức các cột nằm giữa (K..N, R, U, X, AC..AD).
 */
export function buildSingleColumnClipboardText(
  rows: SlipExcelRow[],
  column: 'O' | 'AK'
): string {
  return rows
    .map((row) => {
      if (column === 'O') {
        const val = (row.nganHang ?? 'CHƯA TT').trim().toUpperCase();
        return sanitizeTsvCell(val || 'CHƯA TT');
      }
      const rawMaLau = row.maLau !== undefined ? row.maLau : row.soLuongKg;
      return sanitizeTsvCell(normalizeNumericCellForExcel(rawMaLau));
    })
    .join('\n');
}
