import * as XLSX from 'xlsx';
import {
  AuditedBangKeRow,
  auditBangKeData,
  BangKeAuditResult,
  ScannedBangKeData,
  ScannedBangKeRow,
} from '@/lib/bang-ke/audit';
import { formatNumberVi } from '@/lib/bang-ke/calculator';
import {
  CustomerAlias,
  MasterCustomer,
  normalizeCustomerName,
  stripVietnameseHonorifics,
} from '@/lib/dang-tai/customers';
import { normalizePlate } from '@/lib/dang-tai/plate';
import { removeVietnameseTones } from '@/lib/dang-tai/unaccent';
import { sanitizeExcelCell } from '@/lib/excel/sanitizeCell';
import { extractVarietyFromSlip } from '@/lib/rice-intake/slip-to-excel-row';
import {
  findCol,
  findHeaderRowIndex,
  normalizeHeader,
  parseExcelDateInfo,
} from '@/lib/rice-stats/excel-utils';

export type ReconcileSeverity = 'error' | 'warning' | 'info';

export type ReconcileIssueCode =
  | 'BANG_KE_INTERNAL_ERROR'
  | 'MISSING_VOUCHER_IN_EXCEL'
  | 'MISSING_ROW_IN_EXCEL'
  | 'DATE_OFFSET_CANDIDATE'
  | 'MISSING_REQUIRED_COLUMN'
  | 'MISSING_KCS_COLUMN'
  | 'FORMULA_ERROR'
  | 'FORMULA_HARDCODED'
  | 'QTY_MISMATCH'
  | 'DEPOSIT_MISMATCH'
  | 'ADVANCE_MISMATCH'
  | 'CONTRACT_NO_MISMATCH'
  | 'PRICE_MISMATCH'
  | 'PRICE_FEE_DIFF'
  | 'PAYMENT_MISMATCH'
  | 'BANK_STATUS_SUSPECT'
  | 'VARIETY_MISMATCH'
  | 'BUYER_MISMATCH'
  | 'RECOVERY_MISMATCH';

export interface ReconcileIssue {
  id: string;
  severity: ReconcileSeverity;
  code: ReconcileIssueCode;
  columnLabel?: string;
  excelRowNumber?: number;
  voucherValue?: string;
  excelValue?: string;
  title: string;
  detail: string;
  suggestion: string;
}

export interface ParsedRecoveryEval {
  raw: string;
  lossText: string;
  lossMin: number | null;
  lossMax: number | null;
  totalYieldKg: number | null;
  headRiceKg: number | null;
}

export interface FreshRiceReconcileRow {
  rowNumber: number;
  sheetName: string;
  contractNoRaw: string;
  contractNoNorm: string;
  dateIso: string;
  dateDmy: string;
  dateSerial: number | null;
  buyerRaw: string;
  buyerNorm: string;
  customerRaw: string;
  customerNormalized: string;
  customerAscii: string;
  vehicleRaw: string;
  vehicleKey: string;
  riceVarietyRaw: string;
  riceVarietyCanonical: string;
  lotCode: string;
  quantityKg: number | null;
  unitPrice: number | null;
  extraSale: number;
  totalAmount: number | null;
  totalHasFormula: boolean;
  depositAmount: number;
  depositRawBlank: boolean;
  advanceAmount: number;
  advanceRawBlank: boolean;
  paymentAmount: number | null;
  paymentHasFormula: boolean;
  bank: string;
  payDate: string;
  maLau: string;
  kcsLossRaw: string;
  kcsTotalYieldKg: number | null;
  kcsHeadRiceKg: number | null;
  weighingLocation: string;
  hasFormulaError: boolean;
  formulaErrorCols: string[];
}

export interface ReconcileVoucherInput {
  id: string;
  fileName: string;
  data: ScannedBangKeData;
  normalizedSellerName?: string;
}

export interface ReconciledRowMatch {
  voucherRowIndex: number;
  voucherRow: ScannedBangKeRow;
  excelRow: FreshRiceReconcileRow | null;
  matchConfidence: 'exact' | 'fuzzy' | 'date_offset' | 'unmatched';
  issues: ReconcileIssue[];
}

export type VoucherReconcileStatus =
  | 'ok'
  | 'missing_in_excel'
  | 'mismatch'
  | 'missing_columns'
  | 'bang_ke_error';

export interface VoucherVehicleGroup {
  groupIndex: number;
  vehicle: string;
  lines: AuditedBangKeRow[];
  varieties: string[];
  totalQtyKg: number;
  totalExactAmount: number;
  totalPrintedAmount: number;
  targetAmount: number;
  weightedAvgPrice: number;
  simpleAvgPrice: number;
  isMultiPrice: boolean;
  excelPriceFormula: string;
}

export interface ReconciledVoucherResult {
  voucherId: string;
  fileName: string;
  customerDisplay: string;
  customerNormalized: string;
  dateDmy: string;
  dateIso: string;
  kcsName: string;
  bangKeAudit: BangKeAuditResult;
  parsedRecovery: ParsedRecoveryEval | null;
  vehicleGroups: VoucherVehicleGroup[];
  rowMatches: ReconciledRowMatch[];
  matchedExcelRows: FreshRiceReconcileRow[];
  voucherIssues: ReconcileIssue[];
  status: VoucherReconcileStatus;
  totals: {
    voucherTotalKg: number;
    excelTotalKg: number;
    voucherTotalAmount: number;
    excelTotalAmount: number;
    voucherDeposit: number;
    excelDepositSum: number;
    voucherAdvance: number;
    excelAdvanceSum: number;
    voucherRemainingSigned: number;
    excelPaymentSum: number;
  };
}

export interface ExtraExcelRowNotice {
  excelRow: FreshRiceReconcileRow;
  reason: string;
}

export interface CoveredDateInfo {
  dateIso: string;
  dateDmy: string;
  voucherCount: number;
  excelRowCount: number;
}

export interface BatchReconcileSummary {
  totalVouchers: number;
  matchedOkCount: number;
  bangKeErrorCount: number;
  missingVoucherCount: number;
  mismatchCount: number;
  missingColumnsCount: number;
  extraExcelRowsCount: number;
  totalIssues: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
}

export interface BatchReconcileResult {
  sheetName: string;
  totalExcelRows: number;
  vouchers: ReconciledVoucherResult[];
  extraExcelRows: ExtraExcelRowNotice[];
  coveredDates: CoveredDateInfo[];
  summary: BatchReconcileSummary;
}

export interface ReconcileBatchOptions {
  customAliases?: CustomerAlias[];
  customCustomers?: MasterCustomer[];
  /** Tùy chọn: chỉ quét đối chiếu các phiếu và dòng Excel thuộc ngày này (YYYY-MM-DD). */
  filterDateIso?: string;
}

const EXCEL_ERROR_CELL_RE = /^#(REF|VALUE|NAME|DIV\/0|N\/A|NUM)!?\??$/i;

function toAsciiUpper(raw: string | null | undefined): string {
  if (!raw) return '';
  return removeVietnameseTones(raw)
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toNumberOrNull(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.trim().replace(/,/g, '');
    if (!cleaned || EXCEL_ERROR_CELL_RE.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parseVnDecimal(raw: string): number | null {
  const s = raw.trim().replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function formatKcsLossVal(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number' && Number.isFinite(val)) {
    const normalized = Math.abs(val) < 1 && val > 0 ? Math.round(val * 1000) / 10 : val;
    return Number.isInteger(normalized) ? String(normalized) : String(normalized);
  }
  return String(val).trim().replace('%', '').replace(/\s+/g, '');
}

/**
 * Chuẩn hóa chuỗi ngày (DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD) sang cặp { dateIso, dateDmy }.
 */
export function normalizeVoucherDate(raw: string | null | undefined): {
  dateIso: string;
  dateDmy: string;
} {
  const info = parseExcelDateInfo(raw ?? '');
  if (!info) return { dateIso: '', dateDmy: '' };
  const [dd, mm, yyyy] = info.dateStr.split('/');
  return {
    dateDmy: info.dateStr,
    dateIso: `${yyyy}-${mm}-${dd}`,
  };
}

function dateIsoToSerial(dateIso: string): number | null {
  const m = dateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Math.round(ms / 86400000 + 25569);
}

/**
 * Phân tích dòng ĐÁNH GIÁ THU HỒI trên phiếu (vd: "15% - 13,5 - 8,4kg", "17% TT 13,2kg 8kg", "13-14% - 13,5 - 8,6").
 */
export function parseRecoveryEvaluation(raw: string | null | undefined): ParsedRecoveryEval | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;

  let lossText = '';
  let lossMin: number | null = null;
  let lossMax: number | null = null;
  let remainder = text;

  const pctRangeMatch = text.match(/(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*%/);
  const leadingRangeNoPct = text.match(/^\s*(\d{1,2})-(\d{1,2})\s*\//);
  const pctSingleMatch = text.match(/(\d+(?:[.,]\d+)?)\s*%/);

  if (pctRangeMatch) {
    const a = parseVnDecimal(pctRangeMatch[1]);
    const b = parseVnDecimal(pctRangeMatch[2]);
    if (a !== null && b !== null) {
      lossMin = a;
      lossMax = b;
      lossText = `${a}-${b}`;
      remainder = text.replace(pctRangeMatch[0], ' ');
    }
  } else if (leadingRangeNoPct) {
    const a = parseVnDecimal(leadingRangeNoPct[1]);
    const b = parseVnDecimal(leadingRangeNoPct[2]);
    if (a !== null && b !== null) {
      lossMin = a;
      lossMax = b;
      lossText = `${a}-${b}`;
      remainder = text.replace(leadingRangeNoPct[0], ' ');
    }
  } else if (pctSingleMatch) {
    const v = parseVnDecimal(pctSingleMatch[1]);
    if (v !== null) {
      lossMin = v;
      lossMax = v;
      lossText = String(v);
      remainder = text.replace(pctSingleMatch[0], ' ');
    }
  }

  const nums: number[] = [];
  const tokenMatches = remainder.matchAll(/\d+(?:[.,]\d+)?/g);
  for (const m of tokenMatches) {
    const n = parseVnDecimal(m[0]);
    if (n !== null && n > 0 && n < 100) {
      nums.push(n);
    }
  }

  // Nếu không có dấu % nhưng có đủ 3 số tách biệt (vd "15 - 13,5 - 8,4kg") -> số đầu là Mất %
  if (!lossText && nums.length >= 3) {
    const first = nums.shift()!;
    lossMin = first;
    lossMax = first;
    lossText = String(first);
  }

  let totalYieldKg: number | null = null;
  let headRiceKg: number | null = null;

  if (nums.length >= 2) {
    totalYieldKg = nums[0];
    headRiceKg = nums[1];
  } else if (nums.length === 1) {
    if (nums[0] >= 10) totalYieldKg = nums[0];
    else headRiceKg = nums[0];
  }

  if (!lossText && totalYieldKg === null && headRiceKg === null) return null;

  return {
    raw: text,
    lossText,
    lossMin,
    lossMax,
    totalYieldKg,
    headRiceKg,
  };
}

/**
 * Chuẩn hóa tên phương tiện để so khớp linh hoạt giữa Bảng Kê viết tay và File Lúa Tươi:
 * - "NGUYÊN NGUYÊN 11", "NN 11", "Sà lan NN-11" -> "NGUYEN NGUYEN 11"
 * - "69H-00247", "69H 00247", "69H.00247" -> "69H00247"
 * - "Ghe Đời Tỉa", "ĐỜI TỈA" -> "DOI TIA"
 */
export function normalizeVehicleKey(raw: string | null | undefined): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';

  const compactPlate = normalizePlate(s);
  if (/^[0-9]{2}[A-Z]{1,2}[0-9]{4,5}$/.test(compactPlate)) {
    return compactPlate;
  }

  let ascii = toAsciiUpper(s)
    .replace(/\b(?:GHE|TAU|SALAN|SA LAN|XUONG|XE|TAI|CHIEC|PHUONG TIEN|NGOAI)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!ascii) {
    ascii = toAsciiUpper(s);
  }

  ascii = ascii.replace(/\bNN\s*0*(\d+)\b/g, 'NGUYEN NGUYEN $1');
  ascii = ascii.replace(/\bNGUYEN\s+NGUYEN\s+0*(\d+)\b/g, 'NGUYEN NGUYEN $1');

  return ascii.replace(/\s+/g, ' ').trim();
}

export function computeVehicleSimilarity(v1: string, v2: string): number {
  const k1 = normalizeVehicleKey(v1);
  const k2 = normalizeVehicleKey(v2);
  if (!k1 || !k2) return 0;
  if (k1 === k2) return 1;

  const p1 = normalizePlate(v1);
  const p2 = normalizePlate(v2);
  if (p1 && p2 && p1 === p2) return 1;

  const t1 = k1.split(' ').filter(Boolean);
  const t2 = k2.split(' ').filter(Boolean);
  if (t1.length === 0 || t2.length === 0) return 0;

  if (t1.slice().sort().join(' ') === t2.slice().sort().join(' ')) {
    return 0.96;
  }

  const set2 = new Set(t2);
  const overlap = t1.filter((t) => set2.has(t)).length;
  const union = new Set([...t1, ...t2]).size;
  if (overlap === 0) return 0;

  // Nếu có số đuôi khác nhau (vd NGUYEN NGUYEN 11 vs NGUYEN NGUYEN 14) -> phạt nặng
  const nums1 = t1.filter((t) => /^\d+$/.test(t));
  const nums2 = t2.filter((t) => /^\d+$/.test(t));
  if (nums1.length > 0 && nums2.length > 0 && nums1.join(',') !== nums2.join(',')) {
    return 0.1;
  }

  // Trường hợp phiếu ghi kèm số tấn/mã ghe (vd "Sà lan Đô 46" vs "SALAN ĐÔ", "Ghe Hảo 50" vs "GHE HẢO")
  const words1 = t1.filter((t) => !/^\d+$/.test(t));
  const words2 = t2.filter((t) => !/^\d+$/.test(t));
  if (
    words1.length > 0 &&
    words1.join(' ') === words2.join(' ') &&
    (nums1.length === 0 || nums2.length === 0)
  ) {
    return 0.85;
  }

  return overlap / union;
}

/**
 * Chuẩn hóa tên loại lúa về dạng gốc so sánh (vd "LT OM18" -> "OM18", "ST24 VT" -> "ST24 VT").
 */
export function canonicalVarietyForCompare(raw: string | null | undefined): string {
  const extracted = extractVarietyFromSlip(raw);
  if (!extracted) return '';
  const ascii = toAsciiUpper(extracted);
  if (ascii === 'DAI THOM 8' || ascii === 'DT8') return 'ĐT8';
  return extracted.toUpperCase().replace(/\s+/g, ' ').trim();
}

function areVarietiesCompatible(voucherVariety: string, excelVariety: string): {
  status: 'exact' | 'compatible' | 'mismatch';
} {
  const v1 = canonicalVarietyForCompare(voucherVariety);
  const v2 = canonicalVarietyForCompare(excelVariety);
  if (!v1 || !v2) return { status: 'exact' };
  if (v1 === v2) return { status: 'exact' };

  const a1 = toAsciiUpper(v1);
  const a2 = toAsciiUpper(v2);
  if (a1 === a2) return { status: 'exact' };
  if (a1.includes(a2) || a2.includes(a1)) return { status: 'compatible' };

  const base1 = a1.split(' ')[0];
  const base2 = a2.split(' ')[0];
  if (base1 && base2 && base1 === base2) return { status: 'compatible' };

  return { status: 'mismatch' };
}

function extractContractNoDigits(raw: string | null | undefined): string {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s) return '';
  if (/^(KH[ÔO]NG|K\s*C[ỌO]C|KC|TR[ỐO]NG|-|00?)$/i.test(s)) return '';
  const m = s.match(/(\d{1,3})/);
  if (!m) return '';
  return m[1].replace(/^0+(?=\d)/, '');
}

function normalizeContractNoExcel(raw: unknown): string {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s || s === '-' || s === '0' || s === '00' || s === 'NGOÀI') return '';
  return s.replace(/^0+(?=\d)/, '');
}

function resolveCustomerTokens(
  raw: string,
  aliases: CustomerAlias[],
  customCustomers: MasterCustomer[]
): { normalized: string; ascii: string; strippedAscii: string } {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { normalized: '', ascii: '', strippedAscii: '' };
  const normalized = normalizeCustomerName(trimmed, aliases, customCustomers);
  const ascii = toAsciiUpper(normalized || trimmed);
  const stripped = stripVietnameseHonorifics(trimmed) || trimmed;
  const strippedAscii = toAsciiUpper(stripped);
  return { normalized: normalized || trimmed.toUpperCase(), ascii, strippedAscii };
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 4;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function areCustomersMatching(
  voucherCust: { normalized: string; ascii: string; strippedAscii: string },
  excelRow: FreshRiceReconcileRow
): boolean {
  if (!voucherCust.ascii || !excelRow.customerAscii) return false;
  if (voucherCust.normalized === excelRow.customerNormalized) return true;
  if (
    voucherCust.ascii === excelRow.customerAscii ||
    voucherCust.strippedAscii === excelRow.customerAscii
  ) {
    return true;
  }
  if (levenshtein(voucherCust.ascii, excelRow.customerAscii) <= 2) return true;
  if (levenshtein(voucherCust.strippedAscii, excelRow.customerAscii) <= 2) return true;
  return false;
}

/**
 * Đọc sheet Lúa Tươi (`LUA TUOI (2)`) từ buffer Excel phục vụ đối chiếu Bảng Kê.
 * Tự động bỏ qua các dòng công thức trắng sẵn ở cuối file.
 */
export function parseFreshRiceSheetForReconcile(
  buffer: Uint8Array | Buffer,
  options: Pick<ReconcileBatchOptions, 'customAliases' | 'customCustomers'> = {}
): { sheetName: string; rows: FreshRiceReconcileRow[] } {
  const aliases = options.customAliases ?? [];
  const customCustomers = options.customCustomers ?? [];

  const wb = XLSX.read(buffer, { type: 'array', cellFormula: true });
  const preferred = ['LUA TUOI (2)', 'LUA TUOI'];
  const candidates = [
    ...preferred.filter((n) => wb.SheetNames.includes(n)),
    ...wb.SheetNames.filter((n) => !preferred.includes(n)),
  ];

  let targetSheetName = '';
  let ws: XLSX.WorkSheet | null = null;
  let headerIdx = -1;
  let rawRows: unknown[][] = [];

  for (const name of candidates) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
    const foundIdx = findHeaderRowIndex(rows, ['KHÁCH HÀNG', 'SỐ LƯỢNG']);
    if (foundIdx >= 0) {
      targetSheetName = name;
      ws = sheet;
      headerIdx = foundIdx;
      rawRows = rows;
      break;
    }
  }

  if (!ws || headerIdx < 0) {
    throw new Error(
      'Không tìm thấy sheet Lúa Tươi hợp lệ (cần có tiêu đề cột KHÁCH HÀNG và SỐ LƯỢNG).'
    );
  }

  const headers = (rawRows[headerIdx] || []).map(normalizeHeader);
  const colHd = findCol(headers, ['SỐ HĐ'], 0);
  const colDate = findCol(headers, ['NGÀY CÂN'], 1);
  const colBuyer = findCol(headers, ['NHÂN VIÊN THU MUA'], 2);
  const colCustomer = findCol(headers, ['KHÁCH HÀNG'], 3);
  const colVehicle = findCol(headers, ['PHƯƠNG TIỆN'], 4);
  const colVariety = findCol(headers, ['LOẠI LÚA'], 5);
  const colLot = findCol(headers, ['MÃ LÔ'], 6);
  const colQty = findCol(headers, ['SỐ LƯỢNG'], 7);
  const colPrice = findCol(headers, ['GIÁ HẾT PHÍ', 'GIÁ LÚA'], 8);
  const colExtra = findCol(headers, ['SANG LÚA'], 9);
  const colTotal = findCol(headers, ['THÀNH TIỀN LỌT LÒNG'], 10);
  const colDeposit = findCol(headers, ['TRỪ CỌC'], 11);
  const colAdvance = findCol(headers, ['TẠM ỨNG'], 12);
  const colPayment = findCol(headers, ['THANH TOÁN'], 13);
  const colBank = findCol(headers, ['NGÂN HÀNG'], 14);
  const colPayDate = findCol(headers, ['NGÀY THANH TOÁN'], 15);
  const colMaLau = findCol(headers, ['MÃ LAU'], 36);
  const colKcsLoss = findCol(headers, ['KCS ĐÁNH GIÁ (MẤT %)', 'MẤT %'], 37);
  const colKcsYield = findCol(headers, ['KCS ĐÁNH GIÁ TỔNG THU', 'TỔNG THU'], 38);
  const colKcsHead = findCol(headers, ['KCS ĐÁNH GIÁ ĐẦU GẠO', 'ĐẦU GẠO'], 39);
  const colLocation = findCol(headers, ['ĐỊA ĐIỂM CÂN'], 40);

  const parsedRows: FreshRiceReconcileRow[] = [];

  for (let r = headerIdx + 1; r < rawRows.length; r++) {
    const row = rawRows[r] || [];
    const dateVal = row[colDate];
    const custRaw = String(row[colCustomer] ?? '').trim();
    const vehicleRaw = String(row[colVehicle] ?? '').trim();
    const lotRaw = String(row[colLot] ?? '').trim();
    const buyerRaw = String(row[colBuyer] ?? '').trim();
    const qtyVal = toNumberOrNull(row[colQty]);

    // Bỏ qua các dòng công thức trắng sẵn ở cuối sheet (không có Ngày, KH, PT, Mã lô, KCS, SL)
    const hasCoreInput =
      String(dateVal ?? '').trim() !== '' ||
      custRaw !== '' ||
      vehicleRaw !== '' ||
      lotRaw !== '' ||
      buyerRaw !== '' ||
      (qtyVal !== null && qtyVal > 0);
    if (!hasCoreInput) continue;

    const dateInfo = parseExcelDateInfo(dateVal);
    let dateIso = '';
    let dateDmy = '';
    if (dateInfo) {
      dateDmy = dateInfo.dateStr;
      const [dd, mm, yyyy] = dateInfo.dateStr.split('/');
      dateIso = `${yyyy}-${mm}-${dd}`;
    }

    const formulaErrorCols: string[] = [];
    for (let c = 0; c < Math.min(42, row.length); c++) {
      const s = String(row[c] ?? '').trim();
      if (EXCEL_ERROR_CELL_RE.test(s)) {
        formulaErrorCols.push(headers[c] || XLSX.utils.encode_col(c));
      }
    }

    const rowNum1 = r + 1;
    const totalCell = ws[XLSX.utils.encode_col(colTotal) + rowNum1] as XLSX.CellObject | undefined;
    const payCell = ws[XLSX.utils.encode_col(colPayment) + rowNum1] as XLSX.CellObject | undefined;

    const custInfo = resolveCustomerTokens(custRaw, aliases, customCustomers);
    const depositCellRaw = row[colDeposit];
    const advanceCellRaw = row[colAdvance];

    parsedRows.push({
      rowNumber: rowNum1,
      sheetName: targetSheetName,
      contractNoRaw: String(row[colHd] ?? '').trim(),
      contractNoNorm: normalizeContractNoExcel(row[colHd]),
      dateIso,
      dateDmy,
      dateSerial: dateInfo ? dateIsoToSerial(dateIso) : null,
      buyerRaw,
      buyerNorm: toAsciiUpper(buyerRaw),
      customerRaw: custRaw,
      customerNormalized: custInfo.normalized,
      customerAscii: custInfo.ascii,
      vehicleRaw,
      vehicleKey: normalizeVehicleKey(vehicleRaw),
      riceVarietyRaw: String(row[colVariety] ?? '').trim().toUpperCase(),
      riceVarietyCanonical: canonicalVarietyForCompare(String(row[colVariety] ?? '')),
      lotCode: lotRaw.toUpperCase(),
      quantityKg: qtyVal,
      unitPrice: toNumberOrNull(row[colPrice]),
      extraSale: toNumberOrNull(row[colExtra]) ?? 0,
      totalAmount: toNumberOrNull(row[colTotal]),
      totalHasFormula: Boolean(totalCell?.f),
      depositAmount: toNumberOrNull(depositCellRaw) ?? 0,
      depositRawBlank: String(depositCellRaw ?? '').trim() === '',
      advanceAmount: toNumberOrNull(advanceCellRaw) ?? 0,
      advanceRawBlank: String(advanceCellRaw ?? '').trim() === '',
      paymentAmount: toNumberOrNull(row[colPayment]),
      paymentHasFormula: Boolean(payCell?.f),
      bank: String(row[colBank] ?? '').trim(),
      payDate: String(row[colPayDate] ?? '').trim(),
      maLau: String(row[colMaLau] ?? '').trim(),
      kcsLossRaw: formatKcsLossVal(row[colKcsLoss]),
      kcsTotalYieldKg: toNumberOrNull(row[colKcsYield]),
      kcsHeadRiceKg: toNumberOrNull(row[colKcsHead]),
      weighingLocation: String(row[colLocation] ?? '').trim(),
      hasFormulaError: formulaErrorCols.length > 0,
      formulaErrorCols,
    });
  }

  return { sheetName: targetSheetName, rows: parsedRows };
}

function formatDecimalVi(value: number, maxFractionDigits = 2): string {
  if (!Number.isFinite(value)) return '0';
  return new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : Math.min(2, maxFractionDigits),
    maximumFractionDigits: maxFractionDigits,
  }).format(value);
}

/**
 * Gom các dòng hàng hóa trên Bảng Kê theo từng Phương Tiện để tính Đơn giá bình quân gia quyền
 * (vì File Lúa Tươi chỉ có 1 cột Đơn giá cho 1 dòng phương tiện).
 */
export function buildVoucherVehicleGroups(rows: AuditedBangKeRow[]): VoucherVehicleGroup[] {
  const groups: { vehicle: string; lines: AuditedBangKeRow[] }[] = [];

  for (const row of rows) {
    const rawVehicle = row.vehicle.trim();
    if (!rawVehicle) {
      if (groups.length > 0) {
        groups[groups.length - 1].lines.push(row);
      } else {
        groups.push({ vehicle: '', lines: [row] });
      }
      continue;
    }

    const existing = groups.find(
      (g) => g.vehicle && computeVehicleSimilarity(g.vehicle, rawVehicle) >= 0.9
    );
    if (existing) {
      existing.lines.push(row);
    } else {
      groups.push({ vehicle: rawVehicle, lines: [row] });
    }
  }

  return groups.map((g, idx) => {
    const totalQtyKg = g.lines.reduce((s, l) => s + l.quantityKg, 0);
    const totalExactAmount = g.lines.reduce((s, l) => s + l.expectedExact, 0);
    const totalPrintedAmount = g.lines.reduce((s, l) => s + l.printedAmount, 0);
    const targetAmount =
      totalPrintedAmount > 0 && Math.abs(totalPrintedAmount - totalExactAmount) < 1000
        ? totalPrintedAmount
        : totalExactAmount;

    const weightedAvgPrice = totalQtyKg > 0 ? targetAmount / totalQtyKg : 0;
    const positivePrices = g.lines.map((l) => l.unitPrice).filter((p) => p > 0);
    const uniquePrices = Array.from(new Set(positivePrices));
    const simpleAvgPrice =
      positivePrices.length > 0
        ? positivePrices.reduce((s, p) => s + p, 0) / positivePrices.length
        : 0;
    const isMultiPrice = g.lines.length >= 2 && uniquePrices.length >= 2;

    const varieties = Array.from(
      new Set(g.lines.map((l) => l.riceVariety.trim()).filter(Boolean))
    );

    const excelPriceFormula =
      totalQtyKg > 0 && targetAmount > 0 ? `=${targetAmount}/${totalQtyKg}` : '';

    return {
      groupIndex: idx,
      vehicle: g.vehicle,
      lines: g.lines,
      varieties,
      totalQtyKg,
      totalExactAmount,
      totalPrintedAmount,
      targetAmount,
      weightedAvgPrice,
      simpleAvgPrice,
      isMultiPrice,
      excelPriceFormula,
    };
  });
}

interface MatchUnit {
  groupIndex: number;
  vehicle: string;
  lines: AuditedBangKeRow[];
  lineIndices: number[];
  totalQtyKg: number;
  targetAmount: number;
  weightedAvgPrice: number;
  simpleAvgPrice: number;
  isMultiPrice: boolean;
  excelPriceFormula: string;
}

function createUnitMatcherScore(
  unit: MatchUnit,
  excelRow: FreshRiceReconcileRow
): number {
  let score = 0;

  const vSim = computeVehicleSimilarity(unit.vehicle, excelRow.vehicleRaw);
  if (vSim === 1) score += 100;
  else if (vSim >= 0.7) score += Math.round(vSim * 85);
  else if (vSim > 0.25) score += 20;

  if (excelRow.quantityKg !== null && unit.totalQtyKg > 0) {
    const qtyDiff = Math.abs(excelRow.quantityKg - unit.totalQtyKg);
    if (qtyDiff === 0) score += 90;
    else if (qtyDiff <= 50) score += 45;
    else if (qtyDiff <= 500) score += 20;
  }

  const hasExactVar = unit.lines.some(
    (l) => areVarietiesCompatible(l.riceVariety, excelRow.riceVarietyRaw).status === 'exact'
  );
  const hasCompatVar = unit.lines.some(
    (l) => areVarietiesCompatible(l.riceVariety, excelRow.riceVarietyRaw).status === 'compatible'
  );
  if (hasExactVar) score += 25;
  else if (hasCompatVar) score += 15;

  return score;
}

/**
 * Quyết định từng nhóm phương tiện nên ghép gộp (1 dòng Excel cho cả xe nhiều mức giá)
 * hay ghép tách lẻ (nếu trong Excel thực sự đã tách ra nhiều dòng cho từng mức giá).
 */
function buildAdaptiveMatchUnits(
  groups: VoucherVehicleGroup[],
  auditedRows: AuditedBangKeRow[],
  exactPool: FreshRiceReconcileRow[]
): MatchUnit[] {
  const units: MatchUnit[] = [];

  for (const grp of groups) {
    const lineIndices = grp.lines.map((l) => auditedRows.indexOf(l));

    if (grp.lines.length >= 2) {
      const vehicleCandidates = grp.vehicle
        ? exactPool.filter((e) => computeVehicleSimilarity(grp.vehicle, e.vehicleRaw) >= 0.6)
        : exactPool;

      const hasConsolidatedMatch = vehicleCandidates.some(
        (e) => e.quantityKg !== null && Math.abs(e.quantityKg - grp.totalQtyKg) <= 50
      );
      const splitMatchesCount = grp.lines.filter((line) =>
        vehicleCandidates.some(
          (e) => e.quantityKg !== null && Math.abs(e.quantityKg - line.quantityKg) <= 50
        )
      ).length;

      // Chỉ tách riêng nếu Excel thực sự tách >= 2 dòng khớp từng phần và không có dòng gộp tổng
      if (!hasConsolidatedMatch && splitMatchesCount >= 2) {
        grp.lines.forEach((line, i) => {
          units.push({
            groupIndex: grp.groupIndex,
            vehicle: line.vehicle.trim() || grp.vehicle,
            lines: [line],
            lineIndices: [lineIndices[i]],
            totalQtyKg: line.quantityKg,
            targetAmount: line.expectedExact,
            weightedAvgPrice: line.unitPrice,
            simpleAvgPrice: line.unitPrice,
            isMultiPrice: false,
            excelPriceFormula: '',
          });
        });
        continue;
      }
    }

    units.push({
      groupIndex: grp.groupIndex,
      vehicle: grp.vehicle,
      lines: grp.lines,
      lineIndices,
      totalQtyKg: grp.totalQtyKg,
      targetAmount: grp.targetAmount,
      weightedAvgPrice: grp.weightedAvgPrice,
      simpleAvgPrice: grp.simpleAvgPrice,
      isMultiPrice: grp.isMultiPrice,
      excelPriceFormula: grp.excelPriceFormula,
    });
  }

  return units;
}

function assignUnitsGreedy(
  units: MatchUnit[],
  candidates: FreshRiceReconcileRow[],
  alreadyClaimedExcelRows: Set<number>
): { matched: (FreshRiceReconcileRow | null)[]; scores: number[] } {
  const available = candidates.filter((c) => !alreadyClaimedExcelRows.has(c.rowNumber));
  const pairs: { uIdx: number; eIdx: number; score: number }[] = [];

  for (let uIdx = 0; uIdx < units.length; uIdx++) {
    const unit = units[uIdx];
    for (let eIdx = 0; eIdx < available.length; eIdx++) {
      const eRow = available[eIdx];
      const score = createUnitMatcherScore(unit, eRow);
      if (score >= 25) {
        pairs.push({ uIdx, eIdx, score });
      }
    }
  }

  pairs.sort((a, b) => b.score - a.score);

  const matched: (FreshRiceReconcileRow | null)[] = Array(units.length).fill(null);
  const scores: number[] = Array(units.length).fill(0);
  const usedU = new Set<number>();
  const usedE = new Set<number>();

  for (const p of pairs) {
    if (usedU.has(p.uIdx) || usedE.has(p.eIdx)) continue;
    usedU.add(p.uIdx);
    usedE.add(p.eIdx);
    matched[p.uIdx] = available[p.eIdx];
    scores[p.uIdx] = p.score;
    alreadyClaimedExcelRows.add(available[p.eIdx].rowNumber);
  }

  return { matched, scores };
}

function buildUnitMissingAndValueIssues(
  voucher: ReconcileVoucherInput,
  unit: MatchUnit,
  excelRow: FreshRiceReconcileRow,
  parsedRecovery: ParsedRecoveryEval | null,
  kcsAscii: string,
  issuePrefix: string
): { issues: ReconcileIssue[]; hasPriceFeeDiff: boolean } {
  const issues: ReconcileIssue[] = [];
  let seq = 0;
  let hasPriceFeeDiff = false;

  const push = (partial: Omit<ReconcileIssue, 'id'>) => {
    seq++;
    issues.push({
      id: `${issuePrefix}-r${excelRow.rowNumber}-${seq}`,
      excelRowNumber: excelRow.rowNumber,
      ...partial,
    });
  };

  // 1. Kiểm tra công thức Excel
  if (excelRow.hasFormulaError) {
    push({
      severity: 'error',
      code: 'FORMULA_ERROR',
      columnLabel: excelRow.formulaErrorCols.join(', '),
      title: `Dòng ${excelRow.rowNumber}: Lỗi công thức Excel`,
      detail: `Ô tại cột ${excelRow.formulaErrorCols.join(', ')} đang hiển thị mã lỗi (#REF!, #VALUE!...).`,
      suggestion: 'Mở file Excel tại dòng này để sửa lại công thức.',
    });
  }

  if (!excelRow.totalHasFormula && excelRow.quantityKg && excelRow.unitPrice) {
    push({
      severity: 'warning',
      code: 'FORMULA_HARDCODED',
      columnLabel: 'Cột K (Thành tiền)',
      title: `Dòng ${excelRow.rowNumber}: Cột K mất công thức`,
      detail: 'Ô Thành tiền lọt lòng đang là số gõ tay cứng (không phải =H*I+J).',
      suggestion: 'Kéo lại công thức từ dòng trên xuống.',
    });
  }

  if (!excelRow.paymentHasFormula && excelRow.totalAmount !== null) {
    push({
      severity: 'warning',
      code: 'FORMULA_HARDCODED',
      columnLabel: 'Cột N (Thanh toán)',
      title: `Dòng ${excelRow.rowNumber}: Cột N mất công thức`,
      detail: 'Ô Thanh toán đang là số gõ tay cứng (không phải =K-L-M).',
      suggestion: 'Kéo lại công thức =K-L-M để tự trừ cọc & tạm ứng.',
    });
  }

  // 2. Kiểm tra thiếu cột bắt buộc khi nhập từ Bảng Kê
  const missingReqCols: string[] = [];
  if (!excelRow.contractNoRaw) missingReqCols.push('A (Số HĐ)');
  if (!excelRow.dateDmy) missingReqCols.push('B (Ngày cân)');
  if (!excelRow.buyerRaw) missingReqCols.push('C (KCS / NV thu mua)');
  if (!excelRow.customerRaw) missingReqCols.push('D (Khách hàng)');
  if (!excelRow.vehicleRaw) missingReqCols.push('E (Phương tiện)');
  if (!excelRow.riceVarietyRaw) missingReqCols.push('F (Loại lúa)');
  if (!excelRow.lotCode) missingReqCols.push('G (Mã lô)');
  if (excelRow.quantityKg === null || excelRow.quantityKg <= 0) {
    missingReqCols.push('H (Số lượng kg)');
  }
  if (excelRow.unitPrice === null || excelRow.unitPrice <= 0) {
    missingReqCols.push('I (Đơn giá)');
  }
  if (!excelRow.bank) missingReqCols.push('O (Ngân hàng / Trạng thái TT)');

  if (missingReqCols.length > 0) {
    push({
      severity: 'error',
      code: 'MISSING_REQUIRED_COLUMN',
      columnLabel: missingReqCols.join(', '),
      title: `Dòng ${excelRow.rowNumber}: Thiếu ${missingReqCols.length} cột bắt buộc chưa điền`,
      detail: `Chưa điền: ${missingReqCols.join(', ')}.`,
      suggestion: 'Điền đầy đủ các cột trống trên file Lúa Tươi (nếu ngoài HĐ ghi 00 ở cột A; chưa trả tiền ghi CHƯA TT ở cột O).',
    });
  }

  // 3. Kiểm tra các cột thông tin KCS & Mã lau
  const missingKcsCols: string[] = [];
  if (!excelRow.maLau) missingKcsCols.push('AK (Mã lau)');
  if (!excelRow.kcsLossRaw) missingKcsCols.push('AL (Mất %)');
  if (excelRow.kcsTotalYieldKg === null || excelRow.kcsTotalYieldKg <= 0) {
    missingKcsCols.push('AM (Tổng thu kg)');
  }
  if (excelRow.kcsHeadRiceKg === null || excelRow.kcsHeadRiceKg <= 0) {
    missingKcsCols.push('AN (Đầu gạo kg)');
  }
  if (!excelRow.weighingLocation) missingKcsCols.push('AO (Địa điểm cân)');

  if (missingKcsCols.length > 0) {
    const hasEvaluationOnSlip = Boolean(parsedRecovery || voucher.data.sellerAddress.trim());
    push({
      severity: hasEvaluationOnSlip ? 'warning' : 'info',
      code: 'MISSING_KCS_COLUMN',
      columnLabel: missingKcsCols.join(', '),
      title: `Dòng ${excelRow.rowNumber}: Chưa điền cột KCS / Kho (${missingKcsCols.length} cột)`,
      detail: `Đang trống: ${missingKcsCols.join(', ')}.`,
      suggestion: [
        parsedRecovery ? `Đánh giá thu hồi trên phiếu: "${parsedRecovery.raw}"` : '',
        voucher.data.sellerAddress ? `Địa chỉ trên phiếu: "${voucher.data.sellerAddress}"` : '',
      ]
        .filter(Boolean)
        .join(' · ') || 'Bổ sung Mã lau (AK) và thông số đánh giá KCS nếu đã có trên phiếu.',
    });
  }

  // 4. Đối chiếu SỐ LƯỢNG (KG) — Bắt buộc khớp từng kg (đã gộp tổng các dòng cùng phương tiện nếu có)
  if (excelRow.quantityKg !== null && unit.totalQtyKg > 0) {
    const qtyDiff = excelRow.quantityKg - unit.totalQtyKg;
    if (qtyDiff !== 0) {
      push({
        severity: 'error',
        code: 'QTY_MISMATCH',
        columnLabel: 'Cột H (Số lượng kg)',
        voucherValue: `${formatNumberVi(unit.totalQtyKg)} kg`,
        excelValue: `${formatNumberVi(excelRow.quantityKg)} kg`,
        title: `Dòng ${excelRow.rowNumber}: Lệch SỐ LƯỢNG ${formatNumberVi(Math.abs(qtyDiff))} kg`,
        detail: `Phiếu ghi ${formatNumberVi(unit.totalQtyKg)} kg, Excel cột H đang ghi ${formatNumberVi(excelRow.quantityKg)} kg.`,
        suggestion: `Sửa cột H dòng ${excelRow.rowNumber} thành ${formatNumberVi(unit.totalQtyKg)}.`,
      });
    }
  }

  // 5. Đối chiếu ĐƠN GIÁ (Cột I) & THÀNH TIỀN (hỗ trợ cả đơn giá thường lẫn đơn giá bình quân gia quyền)
  if (excelRow.unitPrice !== null && excelRow.unitPrice > 0 && unit.weightedAvgPrice > 0) {
    const excelQty = excelRow.quantityKg ?? unit.totalQtyKg;
    const excelTotal = excelRow.totalAmount ?? Math.round(excelQty * excelRow.unitPrice);
    const totalDiff = excelTotal - unit.targetAmount;

    if (unit.isMultiPrice) {
      // Phương tiện có nhiều mức giá -> Bắt buộc kiểm tra bình quân gia quyền theo trọng số SL
      if (Math.abs(totalDiff) >= 1000) {
        const isSimpleAverageMistake =
          Math.abs(unit.simpleAvgPrice - unit.weightedAvgPrice) > 1 &&
          Math.abs(excelRow.unitPrice - unit.simpleAvgPrice) <= 2;

        const isIntegerRoundingMistake =
          Math.abs(excelRow.unitPrice - Math.round(unit.weightedAvgPrice)) <= 1 &&
          Math.abs(excelRow.unitPrice - unit.weightedAvgPrice) > 0.01;

        const unitPriceDiff = excelRow.unitPrice - unit.weightedAvgPrice;

        if (isSimpleAverageMistake) {
          push({
            severity: 'error',
            code: 'PRICE_MISMATCH',
            columnLabel: 'Cột I (Đơn giá BQ gia quyền)',
            voucherValue: `${formatDecimalVi(unit.weightedAvgPrice)} đ (${formatNumberVi(unit.targetAmount)} đ)`,
            excelValue: `${formatDecimalVi(excelRow.unitPrice)} đ (${formatNumberVi(excelTotal)} đ)`,
            title: `Dòng ${excelRow.rowNumber}: Đang chia trung bình cộng đơn giản (sai trọng số SL)`,
            detail: `Bạn đang lấy trung bình đơn giản ${formatDecimalVi(unit.simpleAvgPrice)} đ/kg nên thành tiền thành ${formatNumberVi(excelTotal)} đ (lệch ${formatNumberVi(Math.abs(totalDiff))} đ so với phiếu ${formatNumberVi(unit.targetAmount)} đ).`,
            suggestion: `Nhập công thức ${unit.excelPriceFormula} vào cột I (đơn giá BQ đúng = ${formatDecimalVi(unit.weightedAvgPrice)} đ/kg).`,
          });
        } else if (isIntegerRoundingMistake) {
          push({
            severity: 'warning',
            code: 'PRICE_MISMATCH',
            columnLabel: 'Cột I (Đơn giá BQ gia quyền)',
            voucherValue: `${formatDecimalVi(unit.weightedAvgPrice)} đ (${formatNumberVi(unit.targetAmount)} đ)`,
            excelValue: `${formatDecimalVi(excelRow.unitPrice)} đ (${formatNumberVi(excelTotal)} đ)`,
            title: `Dòng ${excelRow.rowNumber}: Làm tròn đơn giá BQ gây lệch ${formatNumberVi(Math.abs(totalDiff))} đ`,
            detail: `Làm tròn cột I thành số nguyên (${formatDecimalVi(excelRow.unitPrice)}) làm thành tiền thành ${formatNumberVi(excelTotal)} đ (phiếu là ${formatNumberVi(unit.targetAmount)} đ).`,
            suggestion: `Dùng nguyên công thức chia ${unit.excelPriceFormula} để giữ đủ số lẻ thập phân, không lệch tiền.`,
          });
        } else if (unitPriceDiff > 1 && unitPriceDiff <= 300) {
          hasPriceFeeDiff = true;
          push({
            severity: 'info',
            code: 'PRICE_FEE_DIFF',
            columnLabel: 'Cột I (Giá hết phí)',
            voucherValue: `${formatDecimalVi(unit.weightedAvgPrice)} đ`,
            excelValue: `${formatDecimalVi(excelRow.unitPrice)} đ`,
            title: `Dòng ${excelRow.rowNumber}: Giá BQ Excel cao hơn phiếu +${formatDecimalVi(unitPriceDiff)} đ/kg`,
            detail: `Đơn giá BQ trên phiếu là ${formatDecimalVi(unit.weightedAvgPrice)} đ/kg, Excel ghi ${formatDecimalVi(excelRow.unitPrice)} đ/kg (thường do cộng phí cò / công đoàn).`,
            suggestion: `Nếu không cộng thêm phí ngoài phiếu thì sửa cột I thành ${unit.excelPriceFormula}.`,
          });
        } else {
          push({
            severity: 'error',
            code: 'PRICE_MISMATCH',
            columnLabel: 'Cột I (Đơn giá BQ) & K (Thành tiền)',
            voucherValue: `${formatDecimalVi(unit.weightedAvgPrice)} đ (${formatNumberVi(unit.targetAmount)} đ)`,
            excelValue: `${formatDecimalVi(excelRow.unitPrice)} đ (${formatNumberVi(excelTotal)} đ)`,
            title: `Dòng ${excelRow.rowNumber}: Lệch Đơn giá BQ / Thành tiền ${formatNumberVi(Math.abs(totalDiff))} đ`,
            detail: `Phiếu cộng các mức giá = ${formatNumberVi(unit.targetAmount)} đ (Đơn giá BQ gia quyền = ${formatDecimalVi(unit.weightedAvgPrice)} đ/kg), Excel đang ghi ${formatDecimalVi(excelRow.unitPrice)} đ/kg (Thành tiền ${formatNumberVi(excelTotal)} đ).`,
            suggestion: `Sửa cột I dòng ${excelRow.rowNumber} thành công thức ${unit.excelPriceFormula}.`,
          });
        }
      }
    } else {
      const voucherUnitPrice = unit.lines[0]?.unitPrice || Math.round(unit.weightedAvgPrice);
      const roundedExcelPrice = Math.round(excelRow.unitPrice);
      const priceDiff = roundedExcelPrice - voucherUnitPrice;

      if (Math.abs(priceDiff) > 1 && Math.abs(totalDiff) >= 1000) {
        if (priceDiff > 0 && priceDiff <= 300) {
          hasPriceFeeDiff = true;
          push({
            severity: 'info',
            code: 'PRICE_FEE_DIFF',
            columnLabel: 'Cột I (Giá hết phí)',
            voucherValue: `${formatNumberVi(voucherUnitPrice)} đ`,
            excelValue: `${formatNumberVi(roundedExcelPrice)} đ`,
            title: `Dòng ${excelRow.rowNumber}: Giá Excel cao hơn phiếu +${formatNumberVi(priceDiff)} đ/kg`,
            detail: `Phiếu ghi ${formatNumberVi(voucherUnitPrice)} đ/kg, Excel cột I ghi ${formatNumberVi(roundedExcelPrice)} đ/kg (thường do đã cộng phí cò / công đoàn).`,
            suggestion: 'Kiểm tra nhanh nếu có cộng phí cò/công đoàn thì hợp lệ; nếu không có phí thì sửa lại bằng giá phiếu.',
          });
        } else {
          push({
            severity: 'error',
            code: 'PRICE_MISMATCH',
            columnLabel: 'Cột I (Đơn giá)',
            voucherValue: `${formatNumberVi(voucherUnitPrice)} đ`,
            excelValue: `${formatNumberVi(roundedExcelPrice)} đ`,
            title: `Dòng ${excelRow.rowNumber}: Lệch ĐƠN GIÁ ${formatNumberVi(Math.abs(priceDiff))} đ/kg`,
            detail: `Phiếu ghi ${formatNumberVi(voucherUnitPrice)} đ/kg, Excel cột I đang ghi ${formatNumberVi(roundedExcelPrice)} đ/kg.`,
            suggestion: `Đối chiếu lại đơn giá dòng ${excelRow.rowNumber} (chênh ${formatNumberVi(Math.abs(priceDiff))} đ/kg).`,
          });
        }
      }
    }
  }

  // 6. Đối chiếu LOẠI LÚA (Cột F) — Chỉ báo lỗi nếu KHÔNG khớp bất kỳ dòng nào của phương tiện đó
  const nonEmptyVarieties = unit.lines.map((l) => l.riceVariety.trim()).filter(Boolean);
  if (nonEmptyVarieties.length > 0 && excelRow.riceVarietyRaw) {
    const anyCompatible = nonEmptyVarieties.some(
      (vName) => areVarietiesCompatible(vName, excelRow.riceVarietyRaw).status !== 'mismatch'
    );
    if (!anyCompatible) {
      push({
        severity: 'error',
        code: 'VARIETY_MISMATCH',
        columnLabel: 'Cột F (Loại lúa)',
        voucherValue: nonEmptyVarieties.join(' + '),
        excelValue: excelRow.riceVarietyRaw,
        title: `Dòng ${excelRow.rowNumber}: Sai LOẠI LÚA`,
        detail: `Phiếu ghi "${nonEmptyVarieties.join(' + ')}", Excel cột F ghi "${excelRow.riceVarietyRaw}".`,
        suggestion: 'Sửa lại tên giống lúa ở cột F cho đúng với phiếu.',
      });
    }
  }

  // 7. Đối chiếu NHÂN VIÊN KCS (Cột C)
  if (kcsAscii && excelRow.buyerNorm && !excelRow.buyerNorm.includes(kcsAscii) && !kcsAscii.includes(excelRow.buyerNorm)) {
    push({
      severity: 'warning',
      code: 'BUYER_MISMATCH',
      columnLabel: 'Cột C (NV Thu mua)',
      voucherValue: voucher.data.kcsName,
      excelValue: excelRow.buyerRaw,
      title: `Dòng ${excelRow.rowNumber}: Khác tên KCS`,
      detail: `Phiếu ghi KCS "${voucher.data.kcsName}", Excel cột C ghi "${excelRow.buyerRaw}".`,
      suggestion: 'Kiểm tra lại xem có gõ nhầm tên KCS không.',
    });
  }

  // 8. Đối chiếu ĐÁNH GIÁ THU HỒI (Cột AL, AM, AN)
  if (parsedRecovery) {
    const diffs: string[] = [];
    if (parsedRecovery.lossText && excelRow.kcsLossRaw && parsedRecovery.lossText !== excelRow.kcsLossRaw) {
      diffs.push(`Mất % (AL): phiếu ${parsedRecovery.lossText}% vs Excel ${excelRow.kcsLossRaw}%`);
    }
    if (
      parsedRecovery.totalYieldKg !== null &&
      excelRow.kcsTotalYieldKg !== null &&
      Math.abs(parsedRecovery.totalYieldKg - excelRow.kcsTotalYieldKg) > 0.05
    ) {
      diffs.push(`Tổng thu (AM): phiếu ${parsedRecovery.totalYieldKg} vs Excel ${excelRow.kcsTotalYieldKg}`);
    }
    if (
      parsedRecovery.headRiceKg !== null &&
      excelRow.kcsHeadRiceKg !== null &&
      Math.abs(parsedRecovery.headRiceKg - excelRow.kcsHeadRiceKg) > 0.05
    ) {
      diffs.push(`Đầu gạo (AN): phiếu ${parsedRecovery.headRiceKg} vs Excel ${excelRow.kcsHeadRiceKg}`);
    }

    if (diffs.length > 0) {
      push({
        severity: 'warning',
        code: 'RECOVERY_MISMATCH',
        columnLabel: 'Cột AL–AN (Đánh giá thu hồi)',
        voucherValue: parsedRecovery.raw,
        excelValue: `${excelRow.kcsLossRaw || '?'}% - ${excelRow.kcsTotalYieldKg ?? '?'} - ${excelRow.kcsHeadRiceKg ?? '?'}`,
        title: `Dòng ${excelRow.rowNumber}: Lệch Đánh giá thu hồi KCS`,
        detail: diffs.join('; '),
        suggestion: `Cập nhật lại AL/AM/AN theo dòng Đánh giá thu hồi "${parsedRecovery.raw}" trên phiếu.`,
      });
    }
  }

  return { issues, hasPriceFeeDiff };
}

/**
 * Đối chiếu hàng loạt nhiều ảnh Bảng Kê Mua Hàng với sheet LUA TUOI (2) trong File Lúa Tươi.
 */
export function reconcileBangKeBatchWithFreshRice(
  vouchers: ReconcileVoucherInput[],
  excelRows: FreshRiceReconcileRow[],
  options: ReconcileBatchOptions = {}
): BatchReconcileResult {
  const aliases = options.customAliases ?? [];
  const customCustomers = options.customCustomers ?? [];
  const sheetName = excelRows[0]?.sheetName || 'LUA TUOI (2)';

  const claimedExcelRows = new Set<number>();
  const coveredDateMap = new Map<string, { dateDmy: string; voucherCount: number }>();
  const results: ReconciledVoucherResult[] = [];

  for (const voucher of vouchers) {
    const { dateIso, dateDmy } = normalizeVoucherDate(voucher.data.dateDisplay);
    if (options.filterDateIso && dateIso && dateIso !== options.filterDateIso) {
      continue;
    }

    if (dateIso) {
      const existingDate = coveredDateMap.get(dateIso);
      if (existingDate) existingDate.voucherCount++;
      else coveredDateMap.set(dateIso, { dateDmy, voucherCount: 1 });
    }

    const bangKeAudit = auditBangKeData(voucher.data);
    const parsedRecovery = parseRecoveryEvaluation(voucher.data.recoveryEvaluation);
    const voucherCustInfo = resolveCustomerTokens(
      voucher.normalizedSellerName || voucher.data.sellerName,
      aliases,
      customCustomers
    );
    const kcsAscii = toAsciiUpper(voucher.data.kcsName);

    const voucherIssues: ReconcileIssue[] = [];
    if (bangKeAudit.hasError) {
      bangKeAudit.issues.forEach((iss, idx) => {
        voucherIssues.push({
          id: `${voucher.id}-bk-${idx}`,
          severity: 'error',
          code: 'BANG_KE_INTERNAL_ERROR',
          title: `Sai trên Bảng Kê: ${iss.title}`,
          detail: iss.detail,
          suggestion: 'Kiểm tra lại phép tính trên phiếu KCS trước khi nhập hoặc chốt tiền.',
        });
      });
    }

    const exactPool = excelRows.filter(
      (r) =>
        (!dateIso || r.dateIso === dateIso) &&
        areCustomersMatching(voucherCustInfo, r)
    );

    const itemRows = bangKeAudit.auditedRows;
    const vehicleGroups = buildVoucherVehicleGroups(itemRows);
    const matchUnits = buildAdaptiveMatchUnits(vehicleGroups, itemRows, exactPool);
    const { matched: exactMatched } = assignUnitsGreedy(
      matchUnits,
      exactPool,
      claimedExcelRows
    );

    // Nếu không khớp dòng nào ở đúng ngày, thử tìm lệch ±1 ngày để gợi ý
    let dateOffsetPool: FreshRiceReconcileRow[] = [];
    const targetSerial = dateIso ? dateIsoToSerial(dateIso) : null;
    if (exactMatched.every((m) => m === null) && targetSerial !== null) {
      dateOffsetPool = excelRows.filter(
        (r) =>
          !claimedExcelRows.has(r.rowNumber) &&
          r.dateSerial !== null &&
          Math.abs(r.dateSerial - targetSerial) === 1 &&
          areCustomersMatching(voucherCustInfo, r)
      );
    }

    const rowMatches: ReconciledRowMatch[] = Array(itemRows.length);
    const matchedExcelRowsMap = new Map<number, FreshRiceReconcileRow>();
    let unmatchedUnitsCount = 0;
    let voucherHasPriceFeeDiff = false;

    matchUnits.forEach((unit, uIdx) => {
      const eRow = exactMatched[uIdx];
      if (!eRow) {
        unmatchedUnitsCount++;
        const offsetHint = dateOffsetPool[0];
        const rowIssue: ReconcileIssue = offsetHint
          ? {
              id: `${voucher.id}-miss-u${uIdx}`,
              severity: 'warning',
              code: 'DATE_OFFSET_CANDIDATE',
              excelRowNumber: offsetHint.rowNumber,
              voucherValue: `${dateDmy} · ${unit.vehicle || '—'} · ${formatNumberVi(unit.totalQtyKg)} kg`,
              excelValue: `Dòng ${offsetHint.rowNumber} (${offsetHint.dateDmy}) · ${offsetHint.vehicleRaw} · ${formatNumberVi(offsetHint.quantityKg)} kg`,
              title: `Không thấy đúng ngày ${dateDmy}, nhưng có dòng lệch 1 ngày ở Excel (dòng ${offsetHint.rowNumber})`,
              detail: `Dòng ${offsetHint.rowNumber} trong Excel cùng khách "${offsetHint.customerRaw}" ghi ngày ${offsetHint.dateDmy}.`,
              suggestion: 'Kiểm tra lại NGÀY CÂN trên phiếu vs cột B trong Excel xem có ghi nhầm ngày không.',
            }
          : {
              id: `${voucher.id}-miss-u${uIdx}`,
              severity: 'error',
              code: exactPool.length > 0 ? 'MISSING_ROW_IN_EXCEL' : 'MISSING_VOUCHER_IN_EXCEL',
              voucherValue: `${unit.vehicle || 'Xe/ghe'} · ${formatNumberVi(unit.totalQtyKg)} kg`,
              title:
                exactPool.length > 0
                  ? `Thiếu phương tiện "${unit.vehicle || `Nhóm ${uIdx + 1}`}" trong Excel`
                  : `Chưa nhập phiếu này vào File Lúa Tươi`,
              detail: `Phiếu "${voucherCustInfo.normalized}" ngày ${dateDmy || '?'} (${unit.vehicle || 'chưa rõ PT'}, ${formatNumberVi(unit.totalQtyKg)} kg) chưa tìm thấy dòng tương ứng trong sheet ${sheetName}.`,
              suggestion: 'Nhập bổ sung dòng này vào File Lúa Tươi hoặc kiểm tra xem có ghi nhầm tên Khách Hàng / Ngày Cân không.',
            };

        voucherIssues.push(rowIssue);
        unit.lineIndices.forEach((lineIdx) => {
          rowMatches[lineIdx] = {
            voucherRowIndex: lineIdx,
            voucherRow: itemRows[lineIdx],
            excelRow: null,
            matchConfidence: offsetHint ? 'date_offset' : 'unmatched',
            issues: [rowIssue],
          };
        });
        return;
      }

      matchedExcelRowsMap.set(eRow.rowNumber, eRow);
      const { issues: unitIssues, hasPriceFeeDiff } = buildUnitMissingAndValueIssues(
        voucher,
        unit,
        eRow,
        parsedRecovery,
        kcsAscii,
        voucher.id
      );
      if (hasPriceFeeDiff) voucherHasPriceFeeDiff = true;
      voucherIssues.push(...unitIssues);

      const isExactScore =
        computeVehicleSimilarity(unit.vehicle, eRow.vehicleRaw) >= 0.85 &&
        eRow.quantityKg === unit.totalQtyKg;

      unit.lineIndices.forEach((lineIdx) => {
        rowMatches[lineIdx] = {
          voucherRowIndex: lineIdx,
          voucherRow: itemRows[lineIdx],
          excelRow: eRow,
          matchConfidence: isExactScore ? 'exact' : 'fuzzy',
          issues: unitIssues,
        };
      });
    });

    const matchedExcelRows = Array.from(matchedExcelRowsMap.values());

    // Kiểm tra cấp NHÓM PHIẾU khi đã có ít nhất 1 dòng khớp trong Excel
    const voucherTotalKg = itemRows.reduce((s, r) => s + r.quantityKg, 0);
    const excelTotalKg = matchedExcelRows.reduce((s, r) => s + (r.quantityKg ?? 0), 0);
    const voucherTotalAmount = vehicleGroups.reduce((s, g) => s + g.targetAmount, 0);
    const excelTotalAmount = matchedExcelRows.reduce(
      (s, r) =>
        s +
        (r.totalAmount ?? Math.round((r.quantityKg ?? 0) * (r.unitPrice ?? 0))),
      0
    );
    const voucherDeposit = voucher.data.depositAmount || 0;
    const excelDepositSum = matchedExcelRows.reduce((s, r) => s + r.depositAmount, 0);
    const voucherAdvance = voucher.data.advanceAmount || 0;
    const excelAdvanceSum = matchedExcelRows.reduce((s, r) => s + r.advanceAmount, 0);
    const excelPaymentSum = matchedExcelRows.reduce((s, r) => s + (r.paymentAmount ?? 0), 0);
    const voucherRemainingSigned = bangKeAudit.expectedRemainingSigned;

    if (matchedExcelRows.length > 0) {
      const rowListLabel = matchedExcelRows.map((r) => r.rowNumber).join(', ');

      // 1. TRỪ CỌC (cột L — so tổng cả nhóm phiếu)
      const depositDiff = excelDepositSum - voucherDeposit;
      if (depositDiff !== 0) {
        voucherIssues.push({
          id: `${voucher.id}-grp-dep`,
          severity: 'error',
          code: 'DEPOSIT_MISMATCH',
          columnLabel: 'Cột L (Trừ cọc)',
          excelRowNumber: matchedExcelRows[0].rowNumber,
          voucherValue: `${formatNumberVi(voucherDeposit)} đ`,
          excelValue: `${formatNumberVi(excelDepositSum)} đ`,
          title:
            voucherDeposit > 0 && excelDepositSum === 0
              ? `QUÊN ĐIỀN TRỪ CỌC (${formatNumberVi(voucherDeposit)} đ)`
              : `SAI TIỀN TRỪ CỌC (lệch ${formatNumberVi(Math.abs(depositDiff))} đ)`,
          detail: `Phiếu ghi Trừ cọc ${formatNumberVi(voucherDeposit)} đ, tổng cột L các dòng (${rowListLabel}) trên Excel đang là ${formatNumberVi(excelDepositSum)} đ.`,
          suggestion: `Cập nhật cột L dòng ${matchedExcelRows[0].rowNumber} để tổng Trừ cọc khớp ${formatNumberVi(voucherDeposit)} đ.`,
        });
      }

      // 2. TẠM ỨNG (cột M — so tổng cả nhóm phiếu)
      const advanceDiff = excelAdvanceSum - voucherAdvance;
      if (advanceDiff !== 0) {
        voucherIssues.push({
          id: `${voucher.id}-grp-adv`,
          severity: 'error',
          code: 'ADVANCE_MISMATCH',
          columnLabel: 'Cột M (Tạm ứng)',
          excelRowNumber: matchedExcelRows[0].rowNumber,
          voucherValue: `${formatNumberVi(voucherAdvance)} đ`,
          excelValue: `${formatNumberVi(excelAdvanceSum)} đ`,
          title:
            voucherAdvance > 0 && excelAdvanceSum === 0
              ? `QUÊN ĐIỀN TẠM ỨNG (${formatNumberVi(voucherAdvance)} đ)`
              : `SAI TIỀN TẠM ỨNG (lệch ${formatNumberVi(Math.abs(advanceDiff))} đ)`,
          detail: `Phiếu ghi Trừ tạm ứng ${formatNumberVi(voucherAdvance)} đ, tổng cột M các dòng (${rowListLabel}) trên Excel đang là ${formatNumberVi(excelAdvanceSum)} đ.`,
          suggestion: `Cập nhật cột M dòng ${matchedExcelRows[0].rowNumber} để tổng Tạm ứng khớp ${formatNumberVi(voucherAdvance)} đ.`,
        });
      }

      // 3. SỐ HĐ TRỪ CỌC (cột A)
      const voucherContractNorm = extractContractNoDigits(voucher.data.depositContractNo);
      if (voucherContractNorm) {
        const mismatchedHdRow = matchedExcelRows.find(
          (r) => r.contractNoNorm !== voucherContractNorm
        );
        if (mismatchedHdRow) {
          voucherIssues.push({
            id: `${voucher.id}-grp-hd`,
            severity: 'warning',
            code: 'CONTRACT_NO_MISMATCH',
            columnLabel: 'Cột A (Số HĐ)',
            excelRowNumber: mismatchedHdRow.rowNumber,
            voucherValue: voucher.data.depositContractNo,
            excelValue: mismatchedHdRow.contractNoRaw || '(Trống)',
            title: `Dòng ${mismatchedHdRow.rowNumber}: Số HĐ chưa khớp với dòng Trừ cọc`,
            detail: `Phiếu ghi "TRỪ CỌC HĐ SỐ ${voucher.data.depositContractNo}", nhưng Excel cột A đang ghi "${mismatchedHdRow.contractNoRaw || 'Trống'}".`,
            suggestion: `Kiểm tra lại cột A dòng ${mismatchedHdRow.rowNumber} xem có đúng là HĐ ${voucherContractNorm} không.`,
          });
        }
      }

      // 4. THANH TOÁN / CÒN LẠI (cột N) — nếu không lệch giá phí cò và đã khớp đủ các nhóm phương tiện
      if (!voucherHasPriceFeeDiff && unmatchedUnitsCount === 0) {
        const payDiff = excelPaymentSum - voucherRemainingSigned;
        const payDiffPrinted = excelPaymentSum - bangKeAudit.printedRemainingSigned;
        if (Math.abs(payDiff) >= 1000 && Math.abs(payDiffPrinted) >= 1000) {
          voucherIssues.push({
            id: `${voucher.id}-grp-pay`,
            severity: 'error',
            code: 'PAYMENT_MISMATCH',
            columnLabel: 'Cột N (Thanh toán)',
            excelRowNumber: matchedExcelRows[0].rowNumber,
            voucherValue: `${formatNumberVi(voucherRemainingSigned)} đ`,
            excelValue: `${formatNumberVi(excelPaymentSum)} đ`,
            title: `Cột N (Thanh toán) lệch ${formatNumberVi(Math.abs(payDiff))} đ so với Còn lại trên phiếu`,
            detail: `Phiếu tính Còn lại ${formatNumberVi(voucherRemainingSigned)} đ, tổng cột N trên Excel (${rowListLabel}) đang là ${formatNumberVi(excelPaymentSum)} đ.`,
            suggestion: 'Kiểm tra lại các cột Số lượng (H), Giá (I), Trừ cọc (L), Tạm ứng (M) và công thức cột K, N.',
          });
        }
      }

      // 5. Cảnh báo trạng thái Ngân hàng khi Nợ lại cty (thanh toán âm)
      if (excelPaymentSum < 0) {
        const firstRow = matchedExcelRows[0];
        if (firstRow.bank && !/N[ỢO]|D[ƯU]|HO[ÀA]N|CH[ƯU]A/i.test(firstRow.bank)) {
          voucherIssues.push({
            id: `${voucher.id}-grp-bank`,
            severity: 'warning',
            code: 'BANK_STATUS_SUSPECT',
            columnLabel: 'Cột O (Ngân hàng)',
            excelRowNumber: firstRow.rowNumber,
            voucherValue: 'Nợ lại cty / Tạm ứng dư',
            excelValue: firstRow.bank,
            title: `Dòng ${firstRow.rowNumber}: Thanh toán âm nhưng cột O ghi "${firstRow.bank}"`,
            detail: 'Cột Thanh toán đang âm (khách nợ lại công ty) nên cột O thường ghi chú "CHƯA TT-NỢ LẠI CTY" hoặc "ĐÃ HOÀN".',
            suggestion: 'Xác nhận xem khách đã chuyển trả phần tiền dư lại cho công ty chưa.',
          });
        }
      }
    }

    // Xác định trạng thái tổng của phiếu
    let status: VoucherReconcileStatus = 'ok';
    const hasMissingAll = matchedExcelRows.length === 0;
    const hasMissingSubRow = matchedExcelRows.length > 0 && unmatchedUnitsCount > 0;
    const hasValueMismatch = voucherIssues.some((i) =>
      [
        'MISSING_ROW_IN_EXCEL',
        'QTY_MISMATCH',
        'DEPOSIT_MISMATCH',
        'ADVANCE_MISMATCH',
        'PRICE_MISMATCH',
        'PAYMENT_MISMATCH',
        'VARIETY_MISMATCH',
        'FORMULA_ERROR',
      ].includes(i.code)
    );
    const hasMissingCols = voucherIssues.some((i) =>
      ['MISSING_REQUIRED_COLUMN', 'MISSING_KCS_COLUMN', 'FORMULA_HARDCODED', 'CONTRACT_NO_MISMATCH', 'RECOVERY_MISMATCH', 'BUYER_MISMATCH', 'DATE_OFFSET_CANDIDATE', 'BANK_STATUS_SUSPECT'].includes(i.code)
    );

    if (bangKeAudit.hasError && hasMissingAll) status = 'bang_ke_error';
    else if (hasMissingAll) status = 'missing_in_excel';
    else if (bangKeAudit.hasError) status = 'bang_ke_error';
    else if (hasValueMismatch || hasMissingSubRow) status = 'mismatch';
    else if (hasMissingCols) status = 'missing_columns';

    results.push({
      voucherId: voucher.id,
      fileName: voucher.fileName,
      customerDisplay: voucher.data.sellerName || voucherCustInfo.normalized || 'Chưa rõ khách',
      customerNormalized: voucherCustInfo.normalized,
      dateDmy,
      dateIso,
      kcsName: voucher.data.kcsName,
      bangKeAudit,
      parsedRecovery,
      vehicleGroups,
      rowMatches,
      matchedExcelRows,
      voucherIssues,
      status,
      totals: {
        voucherTotalKg,
        excelTotalKg,
        voucherTotalAmount,
        excelTotalAmount,
        voucherDeposit,
        excelDepositSum,
        voucherAdvance,
        excelAdvanceSum,
        voucherRemainingSigned,
        excelPaymentSum,
      },
    });
  }

  // Tìm các dòng Excel thuộc các ngày đã kiểm tra nhưng chưa có Phiếu Bảng Kê đối chiếu
  const activeDates = new Set(coveredDateMap.keys());
  if (options.filterDateIso) activeDates.add(options.filterDateIso);

  const extraExcelRows: ExtraExcelRowNotice[] = [];
  const coveredDates: CoveredDateInfo[] = [];

  for (const dateIso of Array.from(activeDates).sort()) {
    const rowsOfDate = excelRows.filter((r) => r.dateIso === dateIso);
    const dateDmy = coveredDateMap.get(dateIso)?.dateDmy || rowsOfDate[0]?.dateDmy || dateIso;
    const voucherCount = coveredDateMap.get(dateIso)?.voucherCount ?? 0;

    coveredDates.push({
      dateIso,
      dateDmy,
      voucherCount,
      excelRowCount: rowsOfDate.length,
    });

    for (const r of rowsOfDate) {
      if (!claimedExcelRows.has(r.rowNumber)) {
        extraExcelRows.push({
          excelRow: r,
          reason: `Dòng ${r.rowNumber} ngày ${r.dateDmy} (${r.customerRaw || 'Chưa rõ KH'} - ${r.vehicleRaw || 'Chưa rõ PT'}) chưa có ảnh Bảng Kê đối chiếu.`,
        });
      }
    }
  }

  const allIssues = results.flatMap((r) => r.voucherIssues);
  const summary: BatchReconcileSummary = {
    totalVouchers: results.length,
    matchedOkCount: results.filter((r) => r.status === 'ok').length,
    bangKeErrorCount: results.filter((r) => r.status === 'bang_ke_error').length,
    missingVoucherCount: results.filter((r) => r.status === 'missing_in_excel').length,
    mismatchCount: results.filter((r) => r.status === 'mismatch').length,
    missingColumnsCount: results.filter((r) => r.status === 'missing_columns').length,
    extraExcelRowsCount: extraExcelRows.length,
    totalIssues: allIssues.length,
    errorCount: allIssues.filter((i) => i.severity === 'error').length,
    warningCount: allIssues.filter((i) => i.severity === 'warning').length,
    infoCount: allIssues.filter((i) => i.severity === 'info').length,
  };

  return {
    sheetName,
    totalExcelRows: excelRows.length,
    vouchers: results,
    extraExcelRows,
    coveredDates,
    summary,
  };
}

/**
 * Tạo nội dung báo cáo dạng text gọn gàng để copy gửi Zalo / kiểm tra nhanh.
 */
export function formatReconcileCopyText(result: BatchReconcileResult): string {
  const lines: string[] = [];
  const { summary } = result;
  const dateLabel =
    result.coveredDates.length > 0
      ? result.coveredDates.map((d) => d.dateDmy).join(', ')
      : 'Tất cả';

  lines.push(`ĐỐI CHIẾU BẢNG KÊ ↔ FILE LÚA TƯƠI (${dateLabel})`);
  lines.push(
    `- Tổng phiếu: ${summary.totalVouchers} | Đạt chuẩn: ${summary.matchedOkCount} | Chưa nhập Excel: ${summary.missingVoucherCount} | Lệch số liệu: ${summary.mismatchCount} | Thiếu cột: ${summary.missingColumnsCount} | Sai Bảng Kê: ${summary.bangKeErrorCount}`
  );

  const problemVouchers = result.vouchers.filter((v) => v.voucherIssues.length > 0);
  if (problemVouchers.length === 0 && result.extraExcelRows.length === 0) {
    lines.push('✅ TẤT CẢ PHIẾU ĐỀU TÍNH ĐÚNG VÀ KHỚP 100% VỚI FILE LÚA TƯƠI!');
    return lines.join('\n');
  }

  problemVouchers.forEach((v, idx) => {
    lines.push(`\n${idx + 1}. ${v.customerNormalized || v.customerDisplay} (${v.dateDmy || '?'}${v.kcsName ? ` - KCS ${v.kcsName}` : ''}):`);
    v.voucherIssues.forEach((iss) => {
      const icon = iss.severity === 'error' ? '❌' : iss.severity === 'warning' ? '⚠️' : 'ℹ️';
      lines.push(`   ${icon} ${iss.title} — ${iss.detail}`);
    });
  });

  if (result.extraExcelRows.length > 0) {
    lines.push(`\n📌 Dòng có trong Excel nhưng chưa thấy Bảng Kê đối chiếu (${result.extraExcelRows.length} dòng):`);
    result.extraExcelRows.forEach((ex, i) => {
      lines.push(
        `   ${i + 1}. Dòng ${ex.excelRow.rowNumber}: ${ex.excelRow.customerRaw} | ${ex.excelRow.vehicleRaw} | ${formatNumberVi(ex.excelRow.quantityKg ?? 0)} kg`
      );
    });
  }

  return lines.join('\n');
}

/**
 * Xuất báo cáo đối chiếu chi tiết ra file Excel (.xlsx) an toàn (đã sanitize CWE-1236).
 */
export function buildReconcileReportWorkbookBuffer(result: BatchReconcileResult): Uint8Array {
  const wb = XLSX.utils.book_new();

  const summaryRows = [
    ['BÁO CÁO ĐỐI CHIẾU BẢNG KÊ ↔ FILE LÚA TƯƠI'],
    ['Sheet đối chiếu', result.sheetName],
    ['Tổng dòng dữ liệu File Lúa Tươi', result.totalExcelRows],
    ['Tổng số phiếu đã kiểm tra', result.summary.totalVouchers],
    ['Số phiếu khớp chuẩn 100%', result.summary.matchedOkCount],
    ['Số phiếu chưa nhập vào Excel', result.summary.missingVoucherCount],
    ['Số phiếu lệch số liệu (SL / Trừ cọc / Tạm ứng / Giá)', result.summary.mismatchCount],
    ['Số phiếu thiếu cột cần điền bổ sung', result.summary.missingColumnsCount],
    ['Số phiếu tính sai ngay trên Bảng Kê (>=1.000đ)', result.summary.bangKeErrorCount],
    ['Dòng Excel trong ngày chưa có phiếu đối chiếu', result.summary.extraExcelRowsCount],
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 48 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'TongQuan');

  const issueHeaders = [
    'STT',
    'Khách Hàng / Nhóm',
    'Ngày Cân',
    'KCS',
    'Dòng Excel',
    'Mức Độ',
    'Cột Liên Quan',
    'Giá Trị Phiếu',
    'Giá Trị Excel',
    'Vấn Đề Phát Hiện',
    'Chi Tiết',
    'Gợi Ý Xử Lý',
  ];

  const sevLabel: Record<ReconcileSeverity, string> = {
    error: 'Nghiêm trọng',
    warning: 'Cảnh báo',
    info: 'Lưu ý',
  };

  const issueRows: (string | number)[][] = [];
  let idx = 0;
  for (const v of result.vouchers) {
    for (const iss of v.voucherIssues) {
      idx++;
      issueRows.push([
        idx,
        sanitizeExcelCell(v.customerNormalized || v.customerDisplay),
        sanitizeExcelCell(v.dateDmy),
        sanitizeExcelCell(v.kcsName),
        iss.excelRowNumber ?? '',
        sevLabel[iss.severity],
        sanitizeExcelCell(iss.columnLabel || ''),
        sanitizeExcelCell(iss.voucherValue || ''),
        sanitizeExcelCell(iss.excelValue || ''),
        sanitizeExcelCell(iss.title),
        sanitizeExcelCell(iss.detail),
        sanitizeExcelCell(iss.suggestion),
      ]);
    }
  }

  const wsIssues = XLSX.utils.aoa_to_sheet([issueHeaders, ...issueRows]);
  wsIssues['!cols'] = [
    { wch: 6 },
    { wch: 24 },
    { wch: 12 },
    { wch: 12 },
    { wch: 11 },
    { wch: 14 },
    { wch: 24 },
    { wch: 18 },
    { wch: 18 },
    { wch: 38 },
    { wch: 50 },
    { wch: 45 },
  ];
  XLSX.utils.book_append_sheet(wb, wsIssues, 'DanhSachLoi');

  if (result.extraExcelRows.length > 0) {
    const extraHeaders = [
      'Dòng Excel',
      'Ngày Cân',
      'KCS',
      'Khách Hàng',
      'Phương Tiện',
      'Loại Lúa',
      'Mã Lô',
      'Số Lượng (kg)',
      'Trừ Cọc',
      'Tạm Ứng',
    ];
    const extraData = result.extraExcelRows.map(({ excelRow: r }) => [
      r.rowNumber,
      sanitizeExcelCell(r.dateDmy),
      sanitizeExcelCell(r.buyerRaw),
      sanitizeExcelCell(r.customerRaw),
      sanitizeExcelCell(r.vehicleRaw),
      sanitizeExcelCell(r.riceVarietyRaw),
      sanitizeExcelCell(r.lotCode),
      r.quantityKg ?? '',
      r.depositAmount,
      r.advanceAmount,
    ]);
    const wsExtra = XLSX.utils.aoa_to_sheet([extraHeaders, ...extraData]);
    wsExtra['!cols'] = [
      { wch: 11 },
      { wch: 12 },
      { wch: 12 },
      { wch: 22 },
      { wch: 20 },
      { wch: 12 },
      { wch: 16 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, wsExtra, 'ExcelChuaCoPhieu');
  }

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Uint8Array;
}
