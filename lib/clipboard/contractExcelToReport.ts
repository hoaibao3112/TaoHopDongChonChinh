import * as XLSX from 'xlsx';

export interface ContractRowAdjustment {
  /** Tích bỏ hẳn dòng này khỏi báo cáo (vd: dự kiến nhận ngày 29 nhưng ngày 28 đã nhận xong). */
  excluded?: boolean;
  /** Số kg đã nhận sớm thêm trong thực tế (ngoài số đã ghi trên Excel), sẽ trừ thẳng vào dòng này. */
  earlyReceivedKg?: number;
}

export interface ExcelContractRow {
  rowIndex: number;
  kcs: string;
  signDate: string; // YYYY-MM-DD
  contractNo: string;
  priceType: string; // e.g. CỐ ĐỊNH, CHIA ĐÔI+/-300
  supplier: string;
  paddyCategory: string; // e.g. LÚA TƯƠI, LÚA KHÔ, NẾP TƯƠI
  riceType: string; // e.g. OM18, 4625, ST24
  expectedDate: string; // YYYY-MM-DD
  deductDate: string; // NGÀY TRỪ CỌC (YYYY-MM-DD)
  quantityKg: number;
  unitPrice: number;
  amountVnd: number;
  actualReceivedKg: number;
  remainingKg: number;
  rawPlanKg: number;
  excessOffsetKg: number;
  manualEarlyKg: number;
  manualExcluded: boolean;
  planKg: number;
  contractStatus: string;
  rawNote: string;
  isProjected: boolean;
  isHomePaddy: boolean;
  isEarlyReceipt: boolean;
}

export interface ContractReportGroupItem {
  label: string; // e.g. "Lúa tươi OM18"
  kg: number;
  isProjected: boolean;
  isHomePaddy: boolean;
}

export interface ContractReportDay {
  dateIso: string; // YYYY-MM-DD
  dateDisplay: string; // DD/MM/YYYY
  weekdayLabel: string; // CHỦ NHẬT | THỨ 2..7
  totalKg: number;
  status: 'confirmed' | 'projected' | 'mixed';
  items: ContractReportGroupItem[];
}

export interface ContractExcelReportOptions {
  /** Ngày ghi trên đầu báo cáo (YYYY-MM-DD). Mặc định lùi 1 ngày so với hôm nay. */
  reportDate: string;
  /** Ngày bắt đầu kế hoạch nhận hàng (YYYY-MM-DD). Mặc định = reportDate + 1 ngày. */
  fromDate: string;
  /** Ngày kết thúc kế hoạch (tùy chọn YYYY-MM-DD). */
  toDate?: string;
  /** Ngày ký hợp đồng mới cần nêu thay đổi kế hoạch (YYYY-MM-DD, tùy chọn). */
  newlySignedDate?: string;
  /** Nếu bật, chỉ lấy các HĐ có ngày ký <= maxSignDate. */
  maxSignDate?: string;
  /** Chỉ lấy các dòng của KCS này (so khớp không phân biệt hoa thường). Bỏ trống = tất cả. */
  kcsFilter?: string;
  /** Tự động lấy phần nhận dư (CÒN LẠI âm / vượt kế hoạch) ở các ngày trước trừ bù qua dòng ngày sau cùng HĐ/NCC. Mặc định true. */
  autoOffsetExcess?: boolean;
  /** Điều chỉnh thủ công từng dòng theo key `${rowIndex}_${expectedDate}` hoặc `${rowIndex}`. */
  rowAdjustments?: Record<string, ContractRowAdjustment>;
}

export interface ProjectedRowDetail {
  rowIndex: number;
  expectedDateDisplay: string;
  supplier: string;
  riceLabel: string;
  planKg: number;
  sourceCells: string[];
}

export interface ExcessOffsetDetail {
  targetRowIndex: number;
  targetExpectedDateDisplay: string;
  supplier: string;
  contractNo: string;
  riceLabel: string;
  sourceRows: number[];
  rawPlanKg: number;
  offsetKg: number;
  remainingAfterOffsetKg: number;
}

export interface GeneratedContractExcelReport {
  sheetName: string;
  reportText: string;
  days: ContractReportDay[];
  filteredRows: ExcelContractRow[];
  /** Danh sách đầy đủ các dòng từ fromDate (gồm cả dòng bị cấn trừ hết hoặc người dùng tích bỏ trên web) để hiển thị bảng điều chỉnh nhanh. */
  adjustableRows: ExcelContractRow[];
  totalKg: number;
  totalRows: number;
  affectedChangeDates: string[];
  latestSignDate: string;
  projectedDetails: ProjectedRowDetail[];
  offsetDetails: ExcessOffsetDetail[];
  warnings: string[];
}

function normalizeHeader(h: unknown): string {
  return String(h ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function parseExcelDate(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 80000) {
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(val) * 86400000;
    return new Date(utcMs).toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    const yyyy = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${yyyy}-${mm}-${dd}`;
  }
  return '';
}

function parseNumber(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const str = String(val ?? '').trim();
  if (!str) return 0;
  const cleaned = str.replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function roundKgToWholeTon(kg: number): number {
  if (!Number.isFinite(kg) || kg <= 0) return 0;
  return Math.round(kg / 1000) * 1000;
}

export function formatIsoToDmy(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function formatIsoToDm(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}`;
}

export function addDaysIso(iso: string, days: number): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function getTodayVietnamIso(nowMs = Date.now()): string {
  const vnMs = nowMs + 7 * 3600 * 1000;
  return new Date(vnMs).toISOString().slice(0, 10);
}

export function formatNumberVi(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function getVietnameseWeekdayUpper(iso: string): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '';
  const day = dt.getUTCDay();
  if (day === 0) return 'CHỦ NHẬT';
  return `THỨ ${day + 1}`;
}

function formatPaddyCategory(rawCategory: string): string {
  const upper = rawCategory.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!upper) return 'Lúa';
  if (upper.includes('NẾP') && upper.includes('TƯƠI')) return 'Nếp tươi';
  if (upper.includes('NẾP') && upper.includes('KHÔ')) return 'Nếp khô';
  if (upper.includes('LÚA') && upper.includes('TƯƠI')) return 'Lúa tươi';
  if (upper.includes('LÚA') && upper.includes('KHÔ')) return 'Lúa khô';
  const words = upper.toLowerCase().split(' ');
  return words
    .map((w, idx) => (idx === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function buildRiceLabel(paddyCategory: string, riceType: string): string {
  const cat = formatPaddyCategory(paddyCategory);
  if (cat.toUpperCase().startsWith('NẾP')) {
    return cat;
  }
  const type = riceType.trim().replace(/\s+/g, ' ').toUpperCase();
  return type ? `${cat} ${type}` : cat;
}

/**
 * Nhận diện dòng "chưa chốt lượng" / "lượng dự kiến" từ ghi chú ở các cột ghi chú hoặc cột phụ cuối bảng.
 * Theo quy ước của người dùng: có note dự kiến / chưa chốt -> dự kiến; không có -> đã chốt lượng nhận.
 */
export function isProjectedNoteText(noteText: string): boolean {
  const norm = noteText.trim().toUpperCase();
  if (!norm) return false;
  return (
    norm.includes('DỰ KIẾN') ||
    norm.includes('DU KIEN') ||
    norm.includes('CHƯA CHỐT') ||
    norm.includes('CHUA CHOT') ||
    /\bDK\b/.test(norm)
  );
}

function isHomePaddyRow(supplier: string, noteText: string): boolean {
  const supUp = supplier.toUpperCase();
  const noteUp = noteText.toUpperCase();
  return (
    supUp.includes('ĐẤT NHÀ') ||
    supUp.includes('LÚA NHÀ') ||
    noteUp.includes('LÚA NHÀ')
  );
}

function findColumnIndices(headers: string[]) {
  const findIdx = (patterns: RegExp[]) =>
    headers.findIndex((h) => patterns.some((p) => p.test(h)));

  return {
    kcs: findIdx([/^KCS/]),
    signDate: findIdx([/^NGÀY KÝ/]),
    contractNo: findIdx([/^SỐ HĐ/]),
    priceType: findIdx([/LOẠI HỢP ĐỒNG \(GIÁ\)/, /LOẠI HỢP ĐỒNG$/]),
    supplier: findIdx([/^NHÀ CUNG CẤP/, /^KHÁCH HÀNG/]),
    paddyCategory: findIdx([/LOẠI HỢP ĐỒNG \(LÚA\)/]),
    riceType: findIdx([/^LOẠI LÚA/]),
    expectedDate: findIdx([/NGÀY NHẬN HÀNG DỰ KIẾN/, /NGÀY NHẬN/, /NGÀY THU HOẠCH/]),
    quantityKg: findIdx([/SỐ LƯỢNG HĐ/, /^SỐ LƯỢNG \(KG\)/, /^SỐ LƯỢNG/]),
    unitPrice: findIdx([/^ĐƠN GIÁ/, /^GIÁ/]),
    amountVnd: findIdx([/^THÀNH TIỀN/]),
    deductDate: findIdx([/^NGÀY TRỪ CỌC/, /^NGÀY TRỪ/]),
    actualReceivedKg: findIdx([/SỐ LƯỢNG THỰC TẾ NHẬN/]),
    remainingKg: findIdx([/SỐ LƯỢNG CÒN LẠI/]),
    contractStatus: findIdx([/TRẠNG THÁI HĐ/, /TRẠNG THÁI/]),
    note: findIdx([/^GHI CHÚ/]),
  };
}

function buildContractGroupKey(params: {
  supplier: string;
  contractNo: string;
  riceLabel: string;
  signDate: string;
}): string {
  const sup = params.supplier.trim().replace(/\s+/g, ' ').toUpperCase();
  const hd = params.contractNo.trim().replace(/\s+/g, ' ').toUpperCase();
  const rice = params.riceLabel.trim().replace(/\s+/g, ' ').toUpperCase();
  const hdPart = hd || `NOSIGN_${params.signDate || 'NONE'}`;
  return `${sup}__${hdPart}__${rice}`;
}

export function buildAdjustmentRowKey(rowIndex: number, expectedDate: string): string {
  return `${rowIndex}_${expectedDate}`;
}

interface ParsedCandidateRow {
  rowIndex: number;
  kcs: string;
  signDate: string;
  contractNo: string;
  priceType: string;
  supplier: string;
  paddyCategory: string;
  riceType: string;
  riceLabel: string;
  expectedDate: string;
  deductDate: string;
  quantityKg: number;
  unitPrice: number;
  rawAmountVnd: number;
  actualReceivedKg: number;
  remainingKg: number;
  signedRemainingKg: number;
  hasMinorRemainderSkipped: boolean;
  rawPlanKg: number;
  contractStatus: string;
  rawNote: string;
  projectedSourceCells: string[];
  isProjected: boolean;
  isHomePaddy: boolean;
  isEarlyReceipt: boolean;
  groupKey: string;
}

function collectRowNoteInfo(
  row: unknown[],
  cols: ReturnType<typeof findColumnIndices>
): { rawNote: string; projectedSourceCells: string[] } {
  const parts: string[] = [];
  const projectedSourceCells: string[] = [];

  const pushCell = (colIdx: number) => {
    const val = String(row[colIdx] ?? '').trim();
    if (!val) return;
    parts.push(val);
    if (isProjectedNoteText(val)) {
      const colLetter = XLSX.utils.encode_col(colIdx);
      projectedSourceCells.push(`Cột ${colLetter}: "${val}"`);
    }
  };

  if (cols.note >= 0) {
    pushCell(cols.note);
  }
  const trailingStart = cols.contractStatus >= 0 ? cols.contractStatus + 1 : 23;
  for (let c = trailingStart; c < row.length; c++) {
    if (c === cols.note) continue;
    pushCell(c);
  }
  return { rawNote: parts.join(' | '), projectedSourceCells };
}

function diffDaysIso(aIso: string, bIso: string): number {
  const a = new Date(`${aIso}T00:00:00Z`).getTime();
  const b = new Date(`${bIso}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

/**
 * Định dạng danh sách ngày YYYY-MM-DD thành cụm dễ đọc:
 * vd ["2026-12-06", ..., "2026-12-12", "2026-12-18"]
 *  -> "từ ngày 06/12/2026 đến ngày 12/12/2026 và ngày 18/12/2026"
 */
export function formatVietnameseDateRanges(sortedIsoDates: string[]): string {
  if (sortedIsoDates.length === 0) return '';
  const unique = Array.from(new Set(sortedIsoDates)).sort();
  const runs: Array<{ start: string; end: string }> = [];

  for (const iso of unique) {
    const last = runs[runs.length - 1];
    if (last && diffDaysIso(last.end, iso) === 1) {
      last.end = iso;
    } else {
      runs.push({ start: iso, end: iso });
    }
  }

  const phrases = runs.map((run) => {
    if (run.start === run.end) {
      return `ngày ${formatIsoToDmy(run.start)}`;
    }
    return `từ ngày ${formatIsoToDmy(run.start)} đến ngày ${formatIsoToDmy(run.end)}`;
  });

  if (phrases.length === 1) return phrases[0];
  if (phrases.length === 2) return `${phrases[0]} và ${phrases[1]}`;
  return `${phrases.slice(0, -1).join(', ')} và ${phrases[phrases.length - 1]}`;
}

/**
 * Định dạng danh sách ngày YYYY-MM-DD thành dạng rút gọn cho mục GHI CHÚ:
 * vd ["2026-12-15", "2026-12-16", "2026-12-28"] -> "15-16/12, 28/12/2026"
 */
export function formatCompactDateRanges(
  sortedIsoDates: string[],
  includeYearOnLast = true
): string {
  if (sortedIsoDates.length === 0) return '';
  const unique = Array.from(new Set(sortedIsoDates)).sort();
  const runs: Array<{ start: string; end: string }> = [];

  for (const iso of unique) {
    const last = runs[runs.length - 1];
    if (last && diffDaysIso(last.end, iso) === 1) {
      last.end = iso;
    } else {
      runs.push({ start: iso, end: iso });
    }
  }

  return runs
    .map((run, idx) => {
      const isLast = idx === runs.length - 1;
      const showYear = isLast && includeYearOnLast;
      if (run.start === run.end) {
        return showYear ? formatIsoToDmy(run.start) : formatIsoToDm(run.start);
      }
      const [y1, m1, d1] = run.start.split('-');
      const [y2, m2, d2] = run.end.split('-');
      if (y1 === y2 && m1 === m2) {
        return `${d1}-${d2}/${m2}${showYear ? `/${y2}` : ''}`;
      }
      if (y1 === y2) {
        return `${d1}/${m1}-${d2}/${m2}${showYear ? `/${y2}` : ''}`;
      }
      return `${d1}/${m1}/${y1}-${d2}/${m2}/${y2}`;
    })
    .join(', ');
}

function formatTonsLabel(kg: number): string {
  const tons = Math.round(kg / 1000);
  return `${new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(tons)} tấn`;
}

function buildNotesSection(days: ContractReportDay[]): string[] {
  if (days.length === 0) return [];

  const confirmedDates: string[] = [];
  const projectedDates: string[] = [];
  const mixedGroups = new Map<string, string[]>();

  for (const cur of days) {
    if (cur.status === 'confirmed') {
      confirmedDates.push(cur.dateIso);
    } else if (cur.status === 'projected') {
      projectedDates.push(cur.dateIso);
    } else {
      const projectedItems = cur.items.filter((it) => it.isProjected);
      const itemSummary =
        projectedItems.length > 0
          ? projectedItems
              .map((it) => `${it.label.toLowerCase()} (${formatTonsLabel(it.kg)})`)
              .join(', ')
          : 'một phần lượng nhận';
      const dates = mixedGroups.get(itemSummary) || [];
      dates.push(cur.dateIso);
      mixedGroups.set(itemSummary, dates);
    }
  }

  const noteLines: string[] = ['GHI CHÚ:'];

  if (confirmedDates.length > 0) {
    noteLines.push(
      `- Ngày ${formatCompactDateRanges(confirmedDates, true)}: lượng nhận đã chốt.`
    );
  }

  if (projectedDates.length > 0) {
    noteLines.push(
      `- Ngày ${formatCompactDateRanges(projectedDates, true)}: toàn bộ lượng nhận là lượng dự kiến.`
    );
  }

  if (mixedGroups.size === 1) {
    const [[summary, dates]] = Array.from(mixedGroups.entries());
    noteLines.push(
      `- Ngày ${formatCompactDateRanges(dates, true)}: chỉ ${summary} là lượng dự kiến (còn lại đã chốt).`
    );
  } else if (mixedGroups.size > 1) {
    noteLines.push('- Lượng dự kiến riêng (các loại còn lại đã chốt):');
    for (const [summary, dates] of mixedGroups.entries()) {
      noteLines.push(`+ ${formatCompactDateRanges(dates, false)}: ${summary}`);
    }
  }

  return noteLines;
}

function sortGroupItems(a: ContractReportGroupItem, b: ContractReportGroupItem): number {
  const rank = (label: string) => {
    const up = label.toUpperCase();
    if (up.startsWith('NẾP')) return 0;
    if (up.startsWith('LÚA TƯƠI')) return 1;
    if (up.startsWith('LÚA KHÔ')) return 2;
    return 3;
  };
  const ra = rank(a.label);
  const rb = rank(b.label);
  if (ra !== rb) return ra - rb;
  if (a.label !== b.label) return a.label.localeCompare(b.label, 'vi');
  if (a.isHomePaddy !== b.isHomePaddy) return a.isHomePaddy ? 1 : -1;
  return Number(a.isProjected) - Number(b.isProjected);
}

/**
 * Nạp file Excel hợp đồng (.xlsx / .xls) và tạo nội dung Báo Cáo Kế Hoạch Nhận Lúa Theo Hợp Đồng.
 */
export function generateContractReportFromExcelBuffer(
  buffer: ArrayBuffer,
  options: ContractExcelReportOptions
): GeneratedContractExcelReport {
  const wb = XLSX.read(buffer, { type: 'array' });
  const preferredSheet =
    wb.SheetNames.find((n) => n.toUpperCase().includes('CHI TIẾT HĐ 2026')) ||
    wb.SheetNames.find((n) => n.toUpperCase().includes('CHI TIẾT HĐ')) ||
    wb.SheetNames[0];

  const warnings: string[] = [];

  if (!preferredSheet) {
    return {
      sheetName: '',
      reportText: '',
      days: [],
      filteredRows: [],
      adjustableRows: [],
      totalKg: 0,
      totalRows: 0,
      affectedChangeDates: [],
      latestSignDate: '',
      projectedDetails: [],
      offsetDetails: [],
      warnings: ['Không tìm thấy sheet dữ liệu trong file Excel.'],
    };
  }

  const ws = wb.Sheets[preferredSheet];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null });

  let headerRowIdx = -1;
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const normalized = (rows[i] || []).map(normalizeHeader);
    if (normalized.some((h) => h.includes('NHÀ CUNG CẤP'))) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx === -1) {
    return {
      sheetName: preferredSheet,
      reportText: '',
      days: [],
      filteredRows: [],
      adjustableRows: [],
      totalKg: 0,
      totalRows: 0,
      affectedChangeDates: [],
      latestSignDate: '',
      projectedDetails: [],
      offsetDetails: [],
      warnings: [`Không tìm thấy dòng tiêu đề chứa "NHÀ CUNG CẤP" trong sheet "${preferredSheet}".`],
    };
  }

  const headers = (rows[headerRowIdx] || []).map(normalizeHeader);
  const cols = findColumnIndices(headers);
  const candidatesByGroup = new Map<string, ParsedCandidateRow[]>();
  const projectedDetails: ProjectedRowDetail[] = [];
  const offsetDetails: ExcessOffsetDetail[] = [];
  let latestSignDate = '';

  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => c === null || c === '')) continue;

    const supplier = cols.supplier >= 0 ? String(row[cols.supplier] ?? '').trim() : '';
    if (!supplier || supplier.toUpperCase() === 'TỔNG CỘNG') continue;

    const contractStatus =
      cols.contractStatus >= 0
        ? String(row[cols.contractStatus] ?? '').replace(/\s+/g, ' ').trim()
        : '';
    const statusUp = contractStatus.toUpperCase();

    // Chỉ lấy đúng các hợp đồng có trạng thái MỚI hoặc ĐANG NHẬN
    if (cols.contractStatus >= 0) {
      if (statusUp !== 'MỚI' && statusUp !== 'ĐANG NHẬN') continue;
    }

    const expectedDate = cols.expectedDate >= 0 ? parseExcelDate(row[cols.expectedDate]) : '';
    if (!expectedDate) continue;

    const signDate = cols.signDate >= 0 ? parseExcelDate(row[cols.signDate]) : '';
    if (signDate && (!latestSignDate || signDate > latestSignDate)) {
      latestSignDate = signDate;
    }

    if (options.maxSignDate && signDate && signDate > options.maxSignDate) {
      continue;
    }

    const kcs = cols.kcs >= 0 ? String(row[cols.kcs] ?? '').trim() : '';
    if (options.kcsFilter && kcs.toUpperCase() !== options.kcsFilter.toUpperCase()) continue;

    const quantityKg = cols.quantityKg >= 0 ? parseNumber(row[cols.quantityKg]) : 0;
    const actualReceivedKg =
      cols.actualReceivedKg >= 0 ? parseNumber(row[cols.actualReceivedKg]) : 0;
    const hasRemainingCell =
      cols.remainingKg >= 0 &&
      row[cols.remainingKg] !== null &&
      row[cols.remainingKg] !== undefined &&
      String(row[cols.remainingKg]).trim() !== '';
    const signedRemainingKg = hasRemainingCell
      ? parseNumber(row[cols.remainingKg])
      : quantityKg - actualReceivedKg;
    const remainingKg = hasRemainingCell
      ? signedRemainingKg
      : Math.max(0, quantityKg - actualReceivedKg);

    // Bỏ phần lẻ còn lại (< 50% HĐ) của các dòng đã nhận thực tế (vd nhận 140T/150T thì bỏ 10T lẻ)
    const hasMinorRemainderSkipped =
      actualReceivedKg > 0 && quantityKg > 0 && remainingKg < quantityKg * 0.5;

    const rawPlanKg = hasMinorRemainderSkipped
      ? 0
      : Math.max(
          0,
          actualReceivedKg > 0 && hasRemainingCell
            ? remainingKg
            : quantityKg > 0
              ? quantityKg
              : remainingKg
        );

    const deductDate = cols.deductDate >= 0 ? parseExcelDate(row[cols.deductDate]) : '';
    const priceType = cols.priceType >= 0 ? String(row[cols.priceType] ?? '').trim() : '';
    const unitPrice = cols.unitPrice >= 0 ? parseNumber(row[cols.unitPrice]) : 0;
    const rawAmountVnd = cols.amountVnd >= 0 ? parseNumber(row[cols.amountVnd]) : 0;
    const paddyCategory =
      cols.paddyCategory >= 0 ? String(row[cols.paddyCategory] ?? '').trim() : '';
    const riceType = cols.riceType >= 0 ? String(row[cols.riceType] ?? '').trim() : '';
    const riceLabel = buildRiceLabel(paddyCategory, riceType);
    const contractNo = cols.contractNo >= 0 ? String(row[cols.contractNo] ?? '').trim() : '';
    const { rawNote, projectedSourceCells } = collectRowNoteInfo(row, cols);
    const isProjected = isProjectedNoteText(rawNote);
    const isEarlyReceipt = Boolean(
      (deductDate && deductDate < expectedDate) ||
        (actualReceivedKg > 0 && expectedDate >= options.fromDate)
    );

    const groupKey = buildContractGroupKey({
      supplier,
      contractNo,
      riceLabel,
      signDate,
    });

    const candidate: ParsedCandidateRow = {
      rowIndex: i + 1,
      kcs,
      signDate,
      contractNo,
      priceType,
      supplier,
      paddyCategory,
      riceType,
      riceLabel,
      expectedDate,
      deductDate,
      quantityKg,
      unitPrice,
      rawAmountVnd,
      actualReceivedKg,
      remainingKg,
      signedRemainingKg,
      hasMinorRemainderSkipped,
      rawPlanKg,
      contractStatus: contractStatus || 'MỚI',
      rawNote,
      projectedSourceCells,
      isProjected,
      isHomePaddy: isHomePaddyRow(supplier, rawNote),
      isEarlyReceipt,
      groupKey,
    };

    const arr = candidatesByGroup.get(groupKey) || [];
    arr.push(candidate);
    candidatesByGroup.set(groupKey, arr);
  }

  const autoOffsetExcess = options.autoOffsetExcess ?? true;
  const parsedRows: ExcelContractRow[] = [];
  const adjustableRows: ExcelContractRow[] = [];

  for (const groupRows of candidatesByGroup.values()) {
    groupRows.sort(
      (a, b) => a.expectedDate.localeCompare(b.expectedDate) || a.rowIndex - b.rowIndex
    );

    let carryExcessKg = 0;
    let excessSourceRows: number[] = [];

    for (const c of groupRows) {
      if (c.expectedDate < options.fromDate) {
        if (autoOffsetExcess) {
          if (c.signedRemainingKg < 0) {
            carryExcessKg += -c.signedRemainingKg;
            excessSourceRows.push(c.rowIndex);
          } else if (c.signedRemainingKg > 0 && carryExcessKg > 0) {
            carryExcessKg = Math.max(0, carryExcessKg - c.signedRemainingKg);
            if (carryExcessKg === 0) excessSourceRows = [];
          }
        }
        continue;
      }

      if (options.toDate && c.expectedDate > options.toDate) {
        continue;
      }

      let excessOffsetKg = 0;
      let afterExcessKg = c.rawPlanKg;

      if (autoOffsetExcess) {
        if (c.rawPlanKg > 0 && carryExcessKg > 0) {
          excessOffsetKg = Math.min(c.rawPlanKg, carryExcessKg);
          afterExcessKg = c.rawPlanKg - excessOffsetKg;
          carryExcessKg -= excessOffsetKg;

          offsetDetails.push({
            targetRowIndex: c.rowIndex,
            targetExpectedDateDisplay: formatIsoToDmy(c.expectedDate),
            supplier: c.supplier,
            contractNo: c.contractNo,
            riceLabel: c.riceLabel,
            sourceRows: [...excessSourceRows],
            rawPlanKg: c.rawPlanKg,
            offsetKg: excessOffsetKg,
            remainingAfterOffsetKg: roundKgToWholeTon(afterExcessKg),
          });

          if (carryExcessKg === 0) {
            excessSourceRows = [];
          }
        } else if (c.signedRemainingKg < 0) {
          // Dòng từ fromDate trở đi nhưng đã nhận vượt sớm (Còn lại âm) -> cộng dồn cấn trừ sang ngày tiếp theo
          carryExcessKg += -c.signedRemainingKg;
          excessSourceRows.push(c.rowIndex);
        } else if (c.hasMinorRemainderSkipped && c.signedRemainingKg > 0 && carryExcessKg > 0) {
          carryExcessKg = Math.max(0, carryExcessKg - c.signedRemainingKg);
          if (carryExcessKg === 0) excessSourceRows = [];
        }
      }

      const adjKey = buildAdjustmentRowKey(c.rowIndex, c.expectedDate);
      const override =
        options.rowAdjustments?.[adjKey] || options.rowAdjustments?.[String(c.rowIndex)];
      const manualExcluded = Boolean(override?.excluded);
      const manualEarlyKg = Math.max(0, Math.round(override?.earlyReceivedKg ?? 0));
      const planKg = manualExcluded ? 0 : roundKgToWholeTon(Math.max(0, afterExcessKg - manualEarlyKg));

      const amountVnd =
        c.actualReceivedKg > 0 || excessOffsetKg > 0 || manualEarlyKg > 0
          ? c.unitPrice > 0
            ? Math.round(planKg * c.unitPrice)
            : c.rawAmountVnd
          : c.rawAmountVnd > 0
            ? c.rawAmountVnd
            : Math.round(planKg * c.unitPrice);

      const builtRow: ExcelContractRow = {
        rowIndex: c.rowIndex,
        kcs: c.kcs,
        signDate: c.signDate,
        contractNo: c.contractNo,
        priceType: c.priceType,
        supplier: c.supplier,
        paddyCategory: c.paddyCategory,
        riceType: c.riceType,
        expectedDate: c.expectedDate,
        deductDate: c.deductDate,
        quantityKg: c.quantityKg,
        unitPrice: c.unitPrice,
        amountVnd,
        actualReceivedKg: c.actualReceivedKg,
        remainingKg: c.remainingKg,
        rawPlanKg: c.rawPlanKg,
        excessOffsetKg,
        manualEarlyKg,
        manualExcluded,
        planKg,
        contractStatus: c.contractStatus,
        rawNote: c.rawNote,
        isProjected: c.isProjected,
        isHomePaddy: c.isHomePaddy,
        isEarlyReceipt: c.isEarlyReceipt,
      };

      if (c.rawPlanKg > 0 || excessOffsetKg > 0 || manualExcluded || manualEarlyKg > 0) {
        adjustableRows.push(builtRow);
      }

      if (planKg <= 0) continue;

      if (c.isProjected) {
        projectedDetails.push({
          rowIndex: c.rowIndex,
          expectedDateDisplay: formatIsoToDmy(c.expectedDate),
          supplier: c.supplier,
          riceLabel: c.riceLabel,
          planKg,
          sourceCells: c.projectedSourceCells,
        });
      }

      parsedRows.push(builtRow);
    }
  }

  // Nhóm theo ngày nhận dự kiến
  const byDate = new Map<string, ExcelContractRow[]>();
  const affectedDateSet = new Set<string>();

  for (const item of parsedRows) {
    const arr = byDate.get(item.expectedDate) || [];
    arr.push(item);
    byDate.set(item.expectedDate, arr);

    if (options.newlySignedDate && item.signDate === options.newlySignedDate) {
      affectedDateSet.add(item.expectedDate);
    }
  }

  const sortedDates = Array.from(byDate.keys()).sort();
  const days: ContractReportDay[] = sortedDates.map((dateIso) => {
    const dayRows = byDate.get(dateIso) || [];
    const groupMap = new Map<string, ContractReportGroupItem>();
    let totalKg = 0;
    let projectedKg = 0;

    for (const r of dayRows) {
      totalKg += r.planKg;
      if (r.isProjected) projectedKg += r.planKg;

      const label = buildRiceLabel(r.paddyCategory, r.riceType);
      const key = `${label}__${r.isHomePaddy ? 'home' : 'ext'}__${r.isProjected ? 'proj' : 'conf'}`;
      const existing = groupMap.get(key);
      if (existing) {
        existing.kg += r.planKg;
      } else {
        groupMap.set(key, {
          label,
          kg: r.planKg,
          isProjected: r.isProjected,
          isHomePaddy: r.isHomePaddy,
        });
      }
    }

    const items = Array.from(groupMap.values()).sort(sortGroupItems);
    const status: ContractReportDay['status'] =
      projectedKg === 0
        ? 'confirmed'
        : projectedKg >= totalKg
          ? 'projected'
          : 'mixed';

    return {
      dateIso,
      dateDisplay: formatIsoToDmy(dateIso),
      weekdayLabel: getVietnameseWeekdayUpper(dateIso),
      totalKg,
      status,
      items,
    };
  });

  const sortRowsChrono = (list: ExcelContractRow[]) =>
    [...list].sort((a, b) => {
      if (a.expectedDate !== b.expectedDate) {
        return a.expectedDate.localeCompare(b.expectedDate);
      }
      const supCmp = a.supplier.localeCompare(b.supplier, 'vi');
      if (supCmp !== 0) return supCmp;
      return a.rowIndex - b.rowIndex;
    });

  const sortedAdjustableRows = sortRowsChrono(adjustableRows);
  const parseDmyToSortIso = (dmy: string) => {
    const m = dmy.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : dmy;
  };
  projectedDetails.sort(
    (a, b) =>
      parseDmyToSortIso(a.expectedDateDisplay).localeCompare(
        parseDmyToSortIso(b.expectedDateDisplay)
      ) || a.rowIndex - b.rowIndex
  );
  offsetDetails.sort(
    (a, b) =>
      parseDmyToSortIso(a.targetExpectedDateDisplay).localeCompare(
        parseDmyToSortIso(b.targetExpectedDateDisplay)
      ) || a.targetRowIndex - b.targetRowIndex
  );

  if (days.length === 0) {
    warnings.push(
      `Không có hợp đồng MỚI / ĐANG NHẬN nào có sản lượng kế hoạch từ ngày ${formatIsoToDmy(options.fromDate)}.`
    );
    return {
      sheetName: preferredSheet,
      reportText: '',
      days: [],
      filteredRows: [],
      adjustableRows: sortedAdjustableRows,
      totalKg: 0,
      totalRows: 0,
      affectedChangeDates: [],
      latestSignDate,
      projectedDetails: [],
      offsetDetails,
      warnings,
    };
  }

  const rangeStartDmy = formatIsoToDmy(options.fromDate);
  const rangeEndDmy = days[days.length - 1].dateDisplay;
  const reportDateDmy = formatIsoToDmy(options.reportDate);
  const affectedChangeDates = Array.from(affectedDateSet).sort();

  let introLine = `Dạ em gửi BÁO CÁO ngày ${reportDateDmy} về kế hoạch nhận lúa theo HỢP ĐỒNG từ ngày ${rangeStartDmy} đến ${rangeEndDmy}.`;
  if (options.newlySignedDate && affectedChangeDates.length > 0) {
    const changePhrase = formatVietnameseDateRanges(affectedChangeDates);
    introLine += `Thay đổi kế hoạch nhận ${changePhrase} do phát sinh hợp đồng ký mới ngày ${formatIsoToDmy(options.newlySignedDate)}.`;
  }

  const outputLines: string[] = [introLine, '👉 Trong đó: 🌾 🌾 🌾', ''];

  days.forEach((day, idx) => {
    const daySuffix = day.status === 'projected' ? ' (dự kiến)' : '';
    outputLines.push(
      `${idx + 1}. Kế hoạch nhận lúa ${day.weekdayLabel} ngày ${day.dateDisplay} là ${formatNumberVi(day.totalKg)} kg${daySuffix}`
    );

    for (const item of day.items) {
      const homeSuffix = item.isHomePaddy ? ' ( LÚA NHÀ )' : '';
      const projSuffix =
        day.status === 'mixed' && item.isProjected ? ' (dự kiến)' : '';
      outputLines.push(
        `- ${item.label}: ${formatNumberVi(item.kg)} kg${homeSuffix}${projSuffix}`
      );
    }

    outputLines.push('');
  });

  const noteLines = buildNotesSection(days);
  outputLines.push(...noteLines);

  const totalKg = days.reduce((sum, d) => sum + d.totalKg, 0);

  const filteredRows = sortRowsChrono(parsedRows);

  return {
    sheetName: preferredSheet,
    reportText: (options.kcsFilter ? `KCS: ${options.kcsFilter.toUpperCase()}\n` : '') + outputLines.join('\n').trim(),
    days,
    filteredRows,
    adjustableRows: sortedAdjustableRows,
    totalKg,
    totalRows: parsedRows.length,
    affectedChangeDates,
    latestSignDate,
    projectedDetails,
    offsetDetails,
    warnings,
  };
}
