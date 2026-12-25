import * as XLSX from 'xlsx';
import {
  escapeHtml,
  renderStyledLinesToHtml,
  StyledLine,
} from '@/lib/clipboard/richZaloCopy';
import { getYesterdayDateStr } from '@/lib/rice-payroll/daily-intake-report';
import { detectVehicleType } from '@/lib/rice-payroll/nsx-tm-utils';
import { normalizeDate, safeFormatDate } from './validator';

export interface HuskShipmentRow {
  rowNumber: number;
  dateIso: string; // YYYY-MM-DD
  dateDisplay: string; // DD/MM/YYYY
  team: string;
  vehicleName: string;
  kgXe: number;
  kgGhe: number;
  customer: string;
  note: string;
  outsideKg?: number;
  isOutsideExplicit?: boolean;
}

export interface HuskCustomerBreakdownItem {
  key: string;
  displayName: string;
  totalKg: number;
  xeCount: number;
  gheCount: number;
  isCoSo: boolean;
}

export interface DailyHuskExportReportResult {
  dateIso: string;
  dateDisplay: string;
  totalKg: number;
  hdKg: number;
  hdXeCount: number;
  hdGheCount: number;
  hdXnkKg: number;
  hdNsxKg: number;
  csKg: number;
  csXeCount: number;
  csGheCount: number;
  csCustomerCount: number;
  outsideHdKg: number;
  outsideXeCount: number;
  outsideGheCount: number;
  outsideCustomerCount: number;
  xeKg: number;
  xeCount: number;
  xeXnkKg: number;
  xeXnkCount: number;
  xeNsxKg: number;
  xeNsxCount: number;
  gheKg: number;
  gheCount: number;
  gheXnkKg: number;
  gheXnkCount: number;
  gheNsxKg: number;
  gheNsxCount: number;
  customerBreakdown: HuskCustomerBreakdownItem[];
  plainText: string;
  styledLines: StyledLine[];
  html: string;
  warnings: string[];
}

export type HuskTeamGroup = 'XNK' | 'NSX';

const TARGET_SHEET_NAME = 'Xuat Trấu Cty';
const MAX_SCAN_COLS = 19; // Cột A..T (bao phủ cả trường hợp thêm cột Ngoài HĐ mở rộng bên phải)

const HUSK_CUSTOMER_DISPLAY_MAP: Record<string, string> = {
  'TRANG BẾN TRE': 'Trang Bến Tre',
  'CHỊ MAI (TBN)': 'Chị Mai TBN',
  'CHỊ MAI(TBN)': 'Chị Mai TBN',
  'CHỊ MAI ( TBN)': 'Chị Mai TBN',
  'THÁI BẢO NGỌC': 'Chị Mai TBN',
  'CÔ LIỄU': 'Cô Liễu',
  'ÚT LIỄU': 'Út Liễu',
  'ÚT DƯƠNG LIỄU': 'Út Dương Liễu',
  'PHAN TIẾN': 'Phan Tiến',
  'TIẾN CÁI BÈ': 'Phan Tiến',
  'NAM HH': 'Nam HH',
  'NAM HOÀNG OANH': 'Nam HH',
  'NAM HOÀNG HOANH': 'Nam HH',
  'CHỊ 7 (CTC)': 'Chị 7',
  'CHỊ 7': 'Chị 7',
  'CHỊ BÉ BẢY': 'Chị 7',
  'CẨM THANH XUÂN': 'Cẩm Thanh Xuân',
  'CẨM (THANH XUÂN)': 'Cẩm Thanh Xuân',
  'CHỊ CẨM': 'Cẩm Thanh Xuân',
  'ĐĂNG THÀNH PHÁT': 'Đăng Thành Phát',
  'GIANG THANH BÌNH': 'Giang Thanh Bình',
  'CHỊ BÉ BA (LMA)': 'Chị Bé Ba (LMA)',
  'CHỊ BÉ BA ( L M A )': 'Chị Bé Ba (LMA)',
  'CHỊ BÉ BA (TTM)': 'Chị Bé Ba',
  'CHỊ BÉ BA': 'Chị Bé Ba',
  'MY TÂM': 'My Tâm',
  'MY TÂM (GIANG TB)': 'My Tâm',
  'TRÂM ANH': 'Trâm Anh',
  'ĐƯỢC PHƯỜNG': 'Được Phường',
  'HOÀNG ANH DUY': 'Hoàng Anh Duy',
  'TOÀN VINH': 'Toàn Vinh',
  'TRĂNG TOÀN VINH': 'Toàn Vinh',
  'TRẤU PHƯỢNG': 'Trấu Phượng',
  'KIM LOAN': 'Kim Loan',
  'HIẾU CẦN THƠ': 'Hiếu Cần Thơ',
};

const HUSK_VEHICLE_DISPLAY_MAP: Record<string, string> = {
  'ÔNG 5': 'Ông 5',
  'BÁC 5': 'Bác 5',
};

export function formatViNumber(num: number): string {
  return Math.round(num)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function pad2(num: number): string {
  return num < 10 ? `0${num}` : `${num}`;
}

export function formatDateDDMMYYYY(dateStr: string): string {
  const norm = normalizeDate(dateStr);
  const parts = norm.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

/**
 * Chuẩn hóa tên đội xuất trong cột B thành 2 nhóm XNK hoặc NSX.
 */
export function classifyHuskTeam(teamRaw: string): {
  group: HuskTeamGroup;
  isUnknown: boolean;
} {
  const clean = (teamRaw || '').normalize('NFC').trim();
  if (!clean) {
    return { group: 'XNK', isUnknown: true };
  }
  if (/nsx|đội\s*đức|đội\s*quý|\bđức\b|\bquý\b/i.test(clean)) {
    return { group: 'NSX', isUnknown: false };
  }
  if (/xnk|hạnh|hanh|giang|đtm|ccđtm/i.test(clean)) {
    return { group: 'XNK', isUnknown: false };
  }
  return { group: 'XNK', isUnknown: true };
}

/**
 * Nhận diện chuyến xuất về Cơ sở (kể cả lỗi chính tả phổ biến như CỞ SỞ 1, CƠ CỞ 1 hoặc KH CHƠN CHÍNH).
 */
export function isCoSoRow(noteRaw: string, customerRaw: string): boolean {
  const note = (noteRaw || '').normalize('NFC').trim();
  const cust = (customerRaw || '').normalize('NFC').trim();
  return (
    /cơ\s*sở|cở\s*sở|cơ\s*cở|cs\s*[12]/i.test(note) ||
    /chơn\s*chính/i.test(cust)
  );
}

/**
 * Nhận diện chuyến xuất Ngoài HĐ / Bán lẻ.
 */
export function isOutsideContractRow(noteRaw: string): boolean {
  const note = (noteRaw || '').normalize('NFC').trim();
  return /ngoài\s*hđ|bán\s*lẻ/i.test(note);
}

function toVietnameseTitleCase(raw: string): string {
  return raw
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/(^|\s)\S/g, (ch) => ch.toUpperCase());
}

/**
 * Chuẩn hóa tên hiển thị trên mục "* Trong đó:" của báo cáo xuất trấu.
 * - Với chuyến Cơ sở (Chơn Chính): gom theo tên phương tiện (vd: Ông 5).
 * - Với khách ngoài: map theo bảng tên gọn (vd: CHỊ 7 (CTC) -> Chị 7).
 */
export function formatHuskCustomerDisplay(
  rawCustomer: string,
  rawVehicle: string,
  isCoSo: boolean
): { key: string; displayName: string } {
  if (isCoSo) {
    const cleanVeh = (rawVehicle || '').normalize('NFC').trim().replace(/\s+/g, ' ');
    const upperVeh = cleanVeh.toUpperCase();
    const mappedVeh =
      HUSK_VEHICLE_DISPLAY_MAP[upperVeh] ||
      (cleanVeh ? toVietnameseTitleCase(cleanVeh) : 'Cơ sở');
    return {
      key: `COSO:${mappedVeh.toUpperCase()}`,
      displayName: mappedVeh,
    };
  }

  const upperCust = (rawCustomer || '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
  const mappedCust =
    HUSK_CUSTOMER_DISPLAY_MAP[upperCust] ||
    (upperCust ? toVietnameseTitleCase(rawCustomer) : 'Khách lẻ');
  return {
    key: `CUST:${mappedCust.toUpperCase()}`,
    displayName: mappedCust,
  };
}

/**
 * Lấy ngày hôm qua theo múi giờ Việt Nam ở dạng YYYY-MM-DD.
 */
export function getYesterdayIsoVN(baseDate: Date = new Date()): string {
  return normalizeDate(getYesterdayDateStr(baseDate));
}

function parseExcelDateCell(raw: unknown): { dateIso: string; dateDisplay: string } | null {
  if (raw === null || raw === undefined || raw === '') return null;

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 100000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const y = String(parsed.y);
      const m = pad2(parsed.m);
      const d = pad2(parsed.d);
      return { dateIso: `${y}-${m}-${d}`, dateDisplay: `${d}/${m}/${y}` };
    }
  }

  if (raw instanceof Date && !isNaN(raw.getTime())) {
    const dateIso = safeFormatDate(raw);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
      return { dateIso, dateDisplay: formatDateDDMMYYYY(dateIso) };
    }
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dmy) {
      const dd = pad2(parseInt(dmy[1], 10));
      const mm = pad2(parseInt(dmy[2], 10));
      const yyyy = dmy[3];
      return { dateIso: `${yyyy}-${mm}-${dd}`, dateDisplay: `${dd}/${mm}/${yyyy}` };
    }
    const ymd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (ymd) {
      return {
        dateIso: `${ymd[1]}-${ymd[2]}-${ymd[3]}`,
        dateDisplay: `${ymd[3]}/${ymd[2]}/${ymd[1]}`,
      };
    }
  }

  return null;
}

function parseKgValue(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  }
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/[,\s]/g, '');
    const num = Number(cleaned);
    return Number.isFinite(num) && num > 0 ? num : 0;
  }
  return 0;
}

function clampSheetCols(ws: XLSX.WorkSheet, maxColIdx = MAX_SCAN_COLS): void {
  if (!ws || !ws['!ref']) return;
  try {
    const range = XLSX.utils.decode_range(ws['!ref']);
    if (range.e.c > maxColIdx) {
      range.e.c = maxColIdx;
      ws['!ref'] = XLSX.utils.encode_range(range);
    }
  } catch {
    // ignore malformed !ref
  }
}

function findMatchingSheetName(sheetNames: string[]): string | undefined {
  const norm = (s: string) => s.normalize('NFC').trim().toLowerCase();
  const target = norm(TARGET_SHEET_NAME);
  return (
    sheetNames.find((n) => norm(n) === target) ||
    sheetNames.find((n) => norm(n) === 'xuất trấu cty') ||
    sheetNames.find((n) => norm(n).includes('xuat trau') || norm(n).includes('xuất trấu'))
  );
}

export interface XuatTrauCtyColIndices {
  colDate: number;
  colTeam: number;
  colVehicle: number;
  colXe: number;
  colGhe: number;
  colCustomer: number;
  colNote: number;
  colOutside: number;
}

/**
 * Dò vị trí cột trên dòng tiêu đề sheet "Xuat Trấu Cty" (fallback về A, B, C, D, E, H, I),
 * tự nhận diện thêm cột "Ngoài HĐ" / "Xuất ngoài HĐ" nếu có.
 */
export function resolveXuatTrauCtyColumnIndices(
  headerRow: unknown[]
): XuatTrauCtyColIndices {
  let colDate = 0;
  let colTeam = 1;
  let colVehicle = 2;
  let colXe = 3;
  let colGhe = 4;
  let colCustomer = 7;
  let colNote = 8;
  let colOutside = -1;

  (headerRow || []).forEach((cell, idx) => {
    const txt = String(cell || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!txt) return;
    if (txt.includes('ngày tháng')) colDate = idx;
    else if (txt.includes('đội xuất')) colTeam = idx;
    else if (txt.includes('tên phương tiện')) colVehicle = idx;
    else if (txt.includes('xuất xe')) colXe = idx;
    else if (txt.includes('xuất ghe')) colGhe = idx;
    else if (colOutside === -1 && /ngoài\s*(?:hđ|hợp\s*đồng)/i.test(txt)) colOutside = idx;
    else if (txt.includes('khách hàng')) colCustomer = idx;
    else if (txt === 'ghi chú' && idx >= 7) colNote = Math.min(colNote, idx);
  });

  return {
    colDate,
    colTeam,
    colVehicle,
    colXe,
    colGhe,
    colCustomer,
    colNote,
    colOutside,
  };
}

/**
 * Chuẩn hóa số kg Xe, kg Ghe và số lượng Ngoài HĐ cho 1 dòng Excel:
 * - Nếu cột Ngoài HĐ có số > 0 và Xuất Xe/Xuất Ghe đều = 0 -> tự phân loại Xe/Ghe theo phương tiện.
 * - Nếu Xuất Xe/Xuất Ghe đã có số và cột Ngoài HĐ cũng có số -> tránh cộng trùng tổng lượng.
 */
export function normalizeRowWithOutsideColumn(params: {
  rawOutsideCell: unknown;
  vehicleName: string;
  kgXe: number;
  kgGhe: number;
  customer: string;
  note: string;
}): {
  kgXe: number;
  kgGhe: number;
  outsideKg?: number;
  isOutsideExplicit?: boolean;
} {
  let { kgXe, kgGhe } = params;
  const outsideVal = parseKgValue(params.rawOutsideCell);
  const outsideText = String(params.rawOutsideCell ?? '').normalize('NFC').trim();
  const isCoSo = isCoSoRow(params.note, params.customer);
  const hasExplicitMarker = Boolean(
    !isCoSo &&
      outsideVal === 0 &&
      outsideText &&
      !/^(0|không|hđ|-)$/i.test(outsideText)
  );

  if (kgXe <= 0 && kgGhe <= 0 && outsideVal > 0) {
    const vType = detectVehicleType(params.vehicleName);
    if (vType === 'XE') {
      kgXe = outsideVal;
    } else {
      kgGhe = outsideVal;
    }
    return {
      kgXe,
      kgGhe,
      outsideKg: isCoSo ? 0 : outsideVal,
      isOutsideExplicit: !isCoSo,
    };
  }

  const baseKg = kgXe + kgGhe;
  if (!isCoSo && outsideVal > 0 && baseKg > 0) {
    return {
      kgXe,
      kgGhe,
      outsideKg: Math.min(outsideVal, baseKg),
      isOutsideExplicit: true,
    };
  }

  if (hasExplicitMarker && baseKg > 0) {
    return {
      kgXe,
      kgGhe,
      outsideKg: baseKg,
      isOutsideExplicit: true,
    };
  }

  return { kgXe, kgGhe };
}

/**
 * Đọc nhanh dữ liệu chuyến xuất trấu từ sheet "Xuat Trấu Cty" của file Excel.
 * Chỉ nạp 1 sheet và giới hạn các cột đầu (A..T) để đạt tốc độ cao trên trình duyệt.
 */
export function parseXuatTrauCtyFromBuffer(
  buffer: ArrayBuffer | Uint8Array | Buffer
): { sheetName: string; rows: HuskShipmentRow[] } {
  const inputType = buffer instanceof ArrayBuffer ? 'array' : 'buffer';

  // Bước 1: Quét danh sách tên sheet nhẹ để chọn đúng 1 sheet cần đọc
  const metaWb = XLSX.read(buffer, {
    type: inputType,
    bookSheets: true,
  });

  const matchedSheet = findMatchingSheetName(metaWb.SheetNames || []);
  if (!matchedSheet) {
    throw new Error(`Không tìm thấy sheet "${TARGET_SHEET_NAME}" trong file Excel.`);
  }

  // Bước 2: Chỉ parse duy nhất sheet "Xuat Trấu Cty" với serial ngày gốc (cellDates: false)
  const wb = XLSX.read(buffer, {
    type: inputType,
    sheets: [matchedSheet],
    cellDates: false,
    cellFormula: false,
    cellHTML: false,
    cellText: false,
    dense: true,
  });

  const ws = wb.Sheets[matchedSheet];
  if (!ws) {
    throw new Error(`Không thể đọc dữ liệu từ sheet "${matchedSheet}".`);
  }

  clampSheetCols(ws, MAX_SCAN_COLS);
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: true,
    defval: null,
  });

  // Dò vị trí cột trên dòng tiêu đề (dòng 3 -> index 2), fallback về A, B, C, D, E, H, I
  const cols = resolveXuatTrauCtyColumnIndices(rawRows[2] || []);

  const rows: HuskShipmentRow[] = [];

  for (let i = 3; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!row || row.length === 0) continue;

    // Dừng nếu gặp hộp văn bản báo cáo tổng hợp ở cuối sheet
    let isSummaryBox = false;
    for (let c = 0; c <= Math.min(row.length - 1, 9); c++) {
      const val = row[c];
      if (
        typeof val === 'string' &&
        /báo cáo xuất trấu|dạ em gửi báo cáo|tổng lượng\s*:/i.test(val)
      ) {
        isSummaryBox = true;
        break;
      }
    }
    if (isSummaryBox) break;

    const dateParsed = parseExcelDateCell(row[cols.colDate]);
    if (!dateParsed) continue;

    const rawXe = parseKgValue(row[cols.colXe]);
    const rawGhe = parseKgValue(row[cols.colGhe]);
    const vehicleName = String(row[cols.colVehicle] ?? '').normalize('NFC').trim();
    const customer = String(row[cols.colCustomer] ?? '').normalize('NFC').trim();
    const note = String(row[cols.colNote] ?? '').normalize('NFC').trim();
    const rawOutsideCell = cols.colOutside >= 0 ? row[cols.colOutside] : undefined;

    const normalized = normalizeRowWithOutsideColumn({
      rawOutsideCell,
      vehicleName,
      kgXe: rawXe,
      kgGhe: rawGhe,
      customer,
      note,
    });

    if (normalized.kgXe <= 0 && normalized.kgGhe <= 0) continue;

    rows.push({
      rowNumber: i + 1,
      dateIso: dateParsed.dateIso,
      dateDisplay: dateParsed.dateDisplay,
      team: String(row[cols.colTeam] ?? '').normalize('NFC').trim(),
      vehicleName,
      kgXe: normalized.kgXe,
      kgGhe: normalized.kgGhe,
      customer,
      note,
      outsideKg: normalized.outsideKg,
      isOutsideExplicit: normalized.isOutsideExplicit,
    });
  }

  return { sheetName: matchedSheet, rows };
}

/**
 * Trả về danh sách ngày duy nhất có dữ liệu, sắp xếp mới nhất -> cũ nhất.
 */
export function getAvailableHuskReportDates(rows: HuskShipmentRow[]): string[] {
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.dateIso) seen.add(r.dateIso);
  }
  return Array.from(seen).sort((a, b) => b.localeCompare(a));
}

/**
 * Tổng hợp báo cáo xuất trấu của 1 ngày cụ thể từ danh sách dòng chuẩn hóa.
 * Dùng chung cho cả trang /bao-cao-xuat-trau và /xuat-trau (Đoạn 1).
 */
export function buildDailyHuskExportReport(
  rows: HuskShipmentRow[],
  targetDateStr: string
): DailyHuskExportReportResult {
  const dateIso = normalizeDate(targetDateStr);
  const dateDisplay = formatDateDDMMYYYY(dateIso);
  const dayRows = rows.filter((r) => normalizeDate(r.dateIso) === dateIso);

  let totalKg = 0;
  let hdKg = 0;
  let hdXeCount = 0;
  let hdGheCount = 0;
  let hdXnkKg = 0;
  let hdNsxKg = 0;
  let csKg = 0;
  let csXeCount = 0;
  let csGheCount = 0;
  let outsideHdKg = 0;
  let outsideXeCount = 0;
  let outsideGheCount = 0;

  let xeKg = 0;
  let xeCount = 0;
  let xeXnkKg = 0;
  let xeXnkCount = 0;
  let xeNsxKg = 0;
  let xeNsxCount = 0;

  let gheKg = 0;
  let gheCount = 0;
  let gheXnkKg = 0;
  let gheXnkCount = 0;
  let gheNsxKg = 0;
  let gheNsxCount = 0;

  const unknownTeams = new Set<string>();
  const csCustomerKeys = new Set<string>();
  const outsideCustomerKeys = new Set<string>();
  const breakdownMap = new Map<string, HuskCustomerBreakdownItem>();

  for (const item of dayRows) {
    const rowKg = (Number(item.kgXe) || 0) + (Number(item.kgGhe) || 0);
    if (rowKg <= 0) continue;

    totalKg += rowKg;

    const teamInfo = classifyHuskTeam(item.team);
    if (teamInfo.isUnknown) {
      unknownTeams.add(item.team || '(Trống)');
    }

    const isCoSo = isCoSoRow(item.note, item.customer);
    const { key, displayName } = formatHuskCustomerDisplay(
      item.customer,
      item.vehicleName,
      isCoSo
    );

    if (isCoSo) {
      csKg += rowKg;
      if (item.kgXe > 0) csXeCount++;
      if (item.kgGhe > 0) csGheCount++;
      csCustomerKeys.add(key);
    } else {
      const explicitOutside =
        typeof item.outsideKg === 'number' && item.outsideKg > 0
          ? Math.min(item.outsideKg, rowKg)
          : isOutsideContractRow(item.note) || item.isOutsideExplicit
          ? rowKg
          : 0;
      const rowHdKg = Math.max(0, rowKg - explicitOutside);

      outsideHdKg += explicitOutside;
      hdKg += rowHdKg;

      if (explicitOutside > 0) {
        if (item.kgXe > 0) outsideXeCount++;
        if (item.kgGhe > 0) outsideGheCount++;
        outsideCustomerKeys.add(key);
      }

      if (rowHdKg > 0) {
        if (item.kgXe > 0) hdXeCount++;
        if (item.kgGhe > 0) hdGheCount++;
        if (teamInfo.group === 'NSX') {
          hdNsxKg += rowHdKg;
        } else {
          hdXnkKg += rowHdKg;
        }
      }
    }

    if (item.kgXe > 0) {
      xeKg += item.kgXe;
      xeCount++;
      if (teamInfo.group === 'NSX') {
        xeNsxKg += item.kgXe;
        xeNsxCount++;
      } else {
        xeXnkKg += item.kgXe;
        xeXnkCount++;
      }
    }

    if (item.kgGhe > 0) {
      gheKg += item.kgGhe;
      gheCount++;
      if (teamInfo.group === 'NSX') {
        gheNsxKg += item.kgGhe;
        gheNsxCount++;
      } else {
        gheXnkKg += item.kgGhe;
        gheXnkCount++;
      }
    }

    const existing = breakdownMap.get(key) || {
      key,
      displayName,
      totalKg: 0,
      xeCount: 0,
      gheCount: 0,
      isCoSo,
    };

    existing.totalKg += rowKg;
    if (item.kgXe > 0) existing.xeCount++;
    if (item.kgGhe > 0) existing.gheCount++;
    breakdownMap.set(key, existing);
  }

  const customerBreakdown = Array.from(breakdownMap.values());

  // Xây dựng đồng thời StyledLine[] (nguồn chuẩn tạo HTML + Ảnh PNG) và plainText
  const styledLines: StyledLine[] = [];
  const plainLines: string[] = [];

  const pushMetricLine = (label: string, valueText: string) => {
    styledLines.push({
      segments: [
        { text: `${label} `, color: 'red', bold: true },
        { text: valueText, color: 'green', bold: true },
      ],
    });
    plainLines.push(`${label} ${valueText}`);
  };

  // Dòng 1: Tiêu đề đỏ đậm toàn dòng
  const headerLine = `Dạ em gửi báo cáo xuất trấu ngày ${dateDisplay}`;
  styledLines.push({ segments: [{ text: headerLine, color: 'red', bold: true }] });
  plainLines.push(headerLine);

  // Dòng 2-5: Tổng lượng, Xuất HĐ, Xuất Cơ sở, Xuất Ngoài HĐ (luôn hiển thị đủ 4 mục)
  pushMetricLine('Tổng lượng:', `${formatViNumber(totalKg)} kg`);
  pushMetricLine('Xuất HĐ:', hdKg > 0 ? `${formatViNumber(hdKg)} kg` : 'Không xuất');
  pushMetricLine('Xuất Cơ sở:', csKg > 0 ? `${formatViNumber(csKg)} kg` : 'Không xuất');
  pushMetricLine(
    'Xuất Ngoài HĐ:',
    outsideHdKg > 0 ? `${formatViNumber(outsideHdKg)} kg` : 'Không xuất'
  );

  // Mục 1_Xuất xe
  if (xeKg > 0) {
    const xeHeader = `1_Xuất xe: ${formatViNumber(xeKg)} kg (${pad2(xeCount)} xe)`;
    styledLines.push({ segments: [{ text: xeHeader, color: 'dark', bold: true }] });
    plainLines.push(xeHeader);

    if (xeXnkCount > 0) {
      const line = `    + XNK: ${formatViNumber(xeXnkKg)} kg (${pad2(xeXnkCount)} xe)`;
      styledLines.push({ segments: [{ text: line, color: 'default' }] });
      plainLines.push(line);
    }
    if (xeNsxCount > 0) {
      const line = `    + NSX: ${formatViNumber(xeNsxKg)} kg (${pad2(xeNsxCount)} xe)`;
      styledLines.push({ segments: [{ text: line, color: 'default' }] });
      plainLines.push(line);
    }
  } else {
    const xeHeader = '1_Xuất xe: Không xuất';
    styledLines.push({ segments: [{ text: xeHeader, color: 'dark', bold: true }] });
    plainLines.push(xeHeader);
  }

  // Mục 2_Xuất ghe
  if (gheKg === 0) {
    const gheHeader = '2_Xuất ghe: Không xuất';
    styledLines.push({ segments: [{ text: gheHeader, color: 'dark', bold: true }] });
    plainLines.push(gheHeader);
  } else if (gheXnkCount > 0 && gheNsxCount === 0) {
    const gheHeader = `2_Xuất ghe: ${formatViNumber(gheKg)} kg (${pad2(gheCount)} ghe)_XNK`;
    styledLines.push({ segments: [{ text: gheHeader, color: 'dark', bold: true }] });
    plainLines.push(gheHeader);
  } else if (gheNsxCount > 0 && gheXnkCount === 0) {
    const gheHeader = `2_Xuất ghe: ${formatViNumber(gheKg)} kg (${pad2(gheCount)} ghe)_NSX`;
    styledLines.push({ segments: [{ text: gheHeader, color: 'dark', bold: true }] });
    plainLines.push(gheHeader);
  } else {
    const gheHeader = `2_Xuất ghe: ${formatViNumber(gheKg)} kg (${pad2(gheCount)} ghe)`;
    styledLines.push({ segments: [{ text: gheHeader, color: 'dark', bold: true }] });
    plainLines.push(gheHeader);

    const xnkLine = `    + XNK: ${formatViNumber(gheXnkKg)} kg (${pad2(gheXnkCount)} ghe)`;
    styledLines.push({ segments: [{ text: xnkLine, color: 'default' }] });
    plainLines.push(xnkLine);

    const nsxLine = `    + NSX: ${formatViNumber(gheNsxKg)} kg (${pad2(gheNsxCount)} ghe)`;
    styledLines.push({ segments: [{ text: nsxLine, color: 'default' }] });
    plainLines.push(nsxLine);
  }

  // Mục * Trong đó:
  const inWhichLine = '* Trong đó:';
  styledLines.push({
    segments: [{ text: inWhichLine, color: 'dark', bold: true, italic: true, underline: true }],
  });
  plainLines.push(inWhichLine);

  if (customerBreakdown.length === 0) {
    const emptyLine = `    (Chưa có chuyến xuất nào trong ngày ${dateDisplay})`;
    styledLines.push({ segments: [{ text: emptyLine, color: 'muted', italic: true }] });
    plainLines.push(emptyLine);
  } else {
    customerBreakdown.forEach((agg, idx) => {
      const vehicleParts: string[] = [];
      if (agg.xeCount > 0) vehicleParts.push(`${pad2(agg.xeCount)} xe`);
      if (agg.gheCount > 0) vehicleParts.push(`${pad2(agg.gheCount)} ghe`);
      const vehText = vehicleParts.length > 0 ? ` (${vehicleParts.join(', ')})` : '';
      const line = `    ${idx + 1}_${agg.displayName}: ${formatViNumber(agg.totalKg)} kg${vehText}`;
      styledLines.push({ segments: [{ text: line, color: 'default' }] });
      plainLines.push(line);
    });
  }

  const warnings: string[] = [];
  if (unknownTeams.size > 0) {
    warnings.push(
      `Phát hiện tên Đội Xuất chưa rõ nhóm XNK/NSX (${Array.from(unknownTeams).join(', ')}) — đang tạm tính vào nhóm XNK.`
    );
  }

  const html = renderStyledLinesToHtml(styledLines);
  const plainText = plainLines.join('\n');

  return {
    dateIso,
    dateDisplay,
    totalKg,
    hdKg,
    hdXeCount,
    hdGheCount,
    hdXnkKg,
    hdNsxKg,
    csKg,
    csXeCount,
    csGheCount,
    csCustomerCount: csCustomerKeys.size,
    outsideHdKg,
    outsideXeCount,
    outsideGheCount,
    outsideCustomerCount: outsideCustomerKeys.size,
    xeKg,
    xeCount,
    xeXnkKg,
    xeXnkCount,
    xeNsxKg,
    xeNsxCount,
    gheKg,
    gheCount,
    gheXnkKg,
    gheXnkCount,
    gheNsxKg,
    gheNsxCount,
    customerBreakdown,
    plainText,
    styledLines,
    html,
    warnings,
  };
}

/**
 * Tạo nội dung file .html độc lập hoàn chỉnh mô phỏng bong bóng báo cáo Zalo để tải về máy.
 */
export function buildStandaloneHuskReportHtml(report: DailyHuskExportReportResult): string {
  const titleText = escapeHtml(`Báo cáo xuất trấu ngày ${report.dateDisplay}`);
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${titleText}</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: #eef5ff;
      font-family: 'Segoe UI', Arial, sans-serif;
    }
    .bubble {
      width: 100%;
      max-width: 520px;
      background: #ffffff;
      border: 1px solid #d5e3f8;
      border-radius: 16px;
      padding: 20px 24px;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
    }
    .meta {
      margin-top: 14px;
      padding-top: 10px;
      border-top: 1px dashed #e2e8f0;
      font-size: 11px;
      color: #64748b;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .bubble { box-shadow: none; border-color: #cbd5e1; }
    }
  </style>
</head>
<body>
  <main class="bubble">
    ${report.html}
    <div class="meta">XNK Chơn Chính • Báo cáo xuất trấu ngày ${escapeHtml(report.dateDisplay)}</div>
  </main>
</body>
</html>`;
}
