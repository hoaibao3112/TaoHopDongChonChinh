import * as XLSX from 'xlsx';
import { RECEIVING_KCS_OPTIONS } from './kcs-options';
import { LichHopDongRow } from './types';

export interface ContractWorkbookEntry {
  entryId: string;
  expectedDate: string; // YYYY-MM-DD (có thể rỗng nếu chưa có ngày)
  expectedDateDisplay: string; // DD/MM/YYYY
  contractStatus: 'MỚI' | 'ĐANG NHẬN';
  kcs: string; // KCS ký / chốt hợp đồng
  supplier: string;
  contractNo: string;
  season: string;
  riceType: string;
  quantityKg: number;
  pricePerKg: number;
  location: string;
  note: string;
  receiveVehicle: string;
}

export interface ParsedContractWorkbookResult {
  sheetName: string;
  entries: ContractWorkbookEntry[];
  warnings: string[];
}

const SEASON_BY_SUFFIX: Record<string, string> = {
  HT: 'Vụ Hè Thu',
  ĐX: 'Vụ Đông Xuân',
  DX: 'Vụ Đông Xuân',
  TĐ: 'Vụ Thu Đông',
  TD: 'Vụ Thu Đông',
};

function normalizeHeader(h: unknown): string {
  return String(h ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function parseExcelDateIso(val: unknown): string {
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
    let yyyy = dmy[3];
    if (yyyy.length === 2) yyyy = `20${yyyy}`;
    return `${yyyy}-${mm}-${dd}`;
  }
  return '';
}

function formatIsoToDmy(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

function parseNumber(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const str = String(val ?? '').trim();
  if (!str) return 0;
  const cleaned = str.replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function normalizeActiveStatus(rawStatus: string): 'MỚI' | 'ĐANG NHẬN' | null {
  const up = rawStatus.trim().replace(/\s+/g, ' ').toUpperCase();
  if (up === 'MỚI' || up === 'MOI') return 'MỚI';
  if (up === 'ĐANG NHẬN' || up === 'DANG NHAN') return 'ĐANG NHẬN';
  return null;
}

function splitContractNoAndSeason(rawContractNo: string): {
  contractNo: string;
  season: string;
} {
  const trimmed = rawContractNo.trim();
  if (!trimmed) return { contractNo: '', season: 'Vụ Hè Thu' };
  const slashIdx = trimmed.indexOf('/');
  if (slashIdx === -1) return { contractNo: trimmed, season: 'Vụ Hè Thu' };

  const contractNo = trimmed.slice(0, slashIdx).trim();
  const suffixRaw = trimmed.slice(slashIdx + 1).trim().toUpperCase();
  const matchedKey = Object.keys(SEASON_BY_SUFFIX).find((k) =>
    suffixRaw.startsWith(k)
  );
  const season = matchedKey ? SEASON_BY_SUFFIX[matchedKey] : `Vụ ${suffixRaw}`;
  return { contractNo, season };
}

function buildRiceType(paddyCategory: string, riceType: string): string {
  const cat = paddyCategory.trim().replace(/\s+/g, ' ').toUpperCase();
  const type = riceType.trim().replace(/\s+/g, ' ').toUpperCase();
  if (cat.startsWith('NẾP')) return cat;
  if (cat && type) {
    return type.includes(cat) ? type : `${cat} ${type}`;
  }
  return type || cat || 'LÚA TƯƠI OM18';
}

function findColumnIndices(headers: string[]) {
  const findIdx = (patterns: RegExp[]) =>
    headers.findIndex((h) => patterns.some((p) => p.test(h)));

  return {
    kcs: findIdx([/^KCS\b/, /KCS KÝ HĐ/]),
    contractNo: findIdx([/^SỐ HĐ/]),
    supplier: findIdx([/^NHÀ CUNG CẤP/, /^KHÁCH HÀNG/]),
    paddyCategory: findIdx([/LOẠI HỢP ĐỒNG \(LÚA\)/]),
    riceType: findIdx([/^LOẠI LÚA/]),
    expectedDate: findIdx([/NGÀY NHẬN HÀNG DỰ KIẾN/, /NGÀY NHẬN/, /NGÀY THU HOẠCH/]),
    quantityKg: findIdx([/SỐ LƯỢNG HĐ/, /^SỐ LƯỢNG \(KG\)/, /^SỐ LƯỢNG$/]),
    unitPrice: findIdx([/GIÁ HẾT PHÍ/, /^ĐƠN GIÁ/, /^GIÁ$/]),
    location: findIdx([/ĐỊA ĐIỂM CÂN/, /^ĐỊA ĐIỂM/]),
    actualReceivedKg: findIdx([/SỐ LƯỢNG THỰC TẾ NHẬN/]),
    remainingKg: findIdx([/SỐ LƯỢNG CÒN LẠI/]),
    contractStatus: findIdx([/TRẠNG THÁI HĐ/, /TRẠNG THÁI/]),
    vehicle: findIdx([/^PHƯƠNG TIỆN/]),
    note: findIdx([/^GHI CHÚ/]),
  };
}

/**
 * Đọc file Excel hợp đồng (.xlsx/.xls) cho trang Lên Lịch Hợp Đồng.
 * Chỉ giữ lại các hợp đồng có trạng thái `MỚI` hoặc `ĐANG NHẬN` và khối lượng > 0.
 */
export function parseContractWorkbookForSchedule(
  buffer: ArrayBuffer
): ParsedContractWorkbookResult {
  const wb = XLSX.read(buffer, { type: 'array' });
  const preferredSheet =
    wb.SheetNames.find((n) => n.toUpperCase().includes('CHI TIẾT HĐ 2026')) ||
    wb.SheetNames.find((n) => n.toUpperCase().includes('CHI TIẾT HĐ')) ||
    wb.SheetNames[0];

  if (!preferredSheet) {
    return {
      sheetName: '',
      entries: [],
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
      entries: [],
      warnings: [`Không tìm thấy dòng tiêu đề chứa "NHÀ CUNG CẤP" trong sheet "${preferredSheet}".`],
    };
  }

  const headers = (rows[headerRowIdx] || []).map(normalizeHeader);
  const cols = findColumnIndices(headers);
  const entries: ContractWorkbookEntry[] = [];

  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const supplier =
      cols.supplier >= 0 ? String(row[cols.supplier] ?? '').trim().toUpperCase() : '';
    if (!supplier || supplier.startsWith('TỔNG')) continue;

    const rawStatus =
      cols.contractStatus >= 0 ? String(row[cols.contractStatus] ?? '') : '';
    const activeStatus = normalizeActiveStatus(rawStatus);
    if (!activeStatus) continue;

    const quantityKg = cols.quantityKg >= 0 ? parseNumber(row[cols.quantityKg]) : 0;
    const actualReceivedKg =
      cols.actualReceivedKg >= 0 ? parseNumber(row[cols.actualReceivedKg]) : 0;
    const remainingKg = cols.remainingKg >= 0 ? parseNumber(row[cols.remainingKg]) : 0;

    const rawRemainingCell = cols.remainingKg >= 0 ? row[cols.remainingKg] : null;
    const hasRemainingCell =
      rawRemainingCell !== null &&
      rawRemainingCell !== undefined &&
      String(rawRemainingCell).trim() !== '';

    // Loại bỏ nếu đã hết số lượng còn lại hoặc đã nhận đủ theo HĐ
    if (hasRemainingCell && remainingKg <= 0) continue;
    if (quantityKg > 0 && actualReceivedKg >= quantityKg) continue;

    const planKg = hasRemainingCell
      ? remainingKg
      : quantityKg > 0
        ? quantityKg
        : remainingKg;
    if (planKg <= 0) continue;

    const expectedDate =
      cols.expectedDate >= 0 ? parseExcelDateIso(row[cols.expectedDate]) : '';
    const rawContractNo =
      cols.contractNo >= 0 ? String(row[cols.contractNo] ?? '').trim() : '';
    const { contractNo, season } = splitContractNoAndSeason(rawContractNo);

    const kcs =
      cols.kcs >= 0 ? String(row[cols.kcs] ?? '').trim().toUpperCase() : '';
    const paddyCategory =
      cols.paddyCategory >= 0 ? String(row[cols.paddyCategory] ?? '') : '';
    const riceTypeRaw = cols.riceType >= 0 ? String(row[cols.riceType] ?? '') : '';
    const pricePerKg = cols.unitPrice >= 0 ? parseNumber(row[cols.unitPrice]) : 0;
    const location =
      cols.location >= 0 ? String(row[cols.location] ?? '').trim().toUpperCase() : '';
    const receiveVehicle =
      cols.vehicle >= 0 ? String(row[cols.vehicle] ?? '').trim().toUpperCase() : '';
    const note = cols.note >= 0 ? String(row[cols.note] ?? '').trim() : '';

    entries.push({
      entryId: `hd-row-${i + 1}`,
      expectedDate,
      expectedDateDisplay: formatIsoToDmy(expectedDate),
      contractStatus: activeStatus,
      kcs,
      supplier,
      contractNo,
      season,
      riceType: buildRiceType(paddyCategory, riceTypeRaw),
      quantityKg: Math.round(planKg),
      pricePerKg: Math.round(pricePerKg),
      location,
      note,
      receiveVehicle,
    });
  }

  return {
    sheetName: preferredSheet,
    entries,
    warnings: [],
  };
}

/**
 * Chuyển 1 dòng hợp đồng thành dòng trong Lên Lịch Hợp Đồng.
 * `receivingKcs` luôn để trống để người dùng tự nhập.
 */
export function contractEntryToLichRow(entry: ContractWorkbookEntry): LichHopDongRow {
  return {
    id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kcs: entry.kcs,
    receivingKcs: '',
    supplier: entry.supplier,
    contractNo: entry.contractNo,
    season: entry.season,
    riceType: entry.riceType,
    quantityKg: entry.quantityKg,
    pricePerKg: entry.pricePerKg,
    location: entry.location,
    note: entry.note,
    receiveVehicle: entry.receiveVehicle,
  };
}

export function buildContractRowDedupeKey(
  row: Pick<LichHopDongRow, 'supplier' | 'contractNo' | 'riceType' | 'quantityKg'>
): string {
  return [
    row.supplier.trim().toUpperCase(),
    row.contractNo.trim().toUpperCase(),
    row.riceType.trim().toUpperCase(),
    Math.round(row.quantityKg),
  ].join('__');
}

/**
 * Tạo các dòng KCS còn thiếu (trong 8 KCS nhận cố định) để thêm vào bảng lịch,
 * giúp người dùng gán ghi chú như "CHỐT LÚA" hoặc "TRỐNG".
 */
export function createMissingKcsRows(
  existingRows: LichHopDongRow[],
  kcsList: readonly string[] = RECEIVING_KCS_OPTIONS
): LichHopDongRow[] {
  const assigned = new Set(
    existingRows
      .map((r) => (r.receivingKcs ?? '').trim().toUpperCase())
      .filter(Boolean)
  );

  return kcsList
    .filter((name) => !assigned.has(name.toUpperCase()))
    .map((name, idx) => ({
      id: `r-kcs-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      kcs: '',
      receivingKcs: name,
      supplier: '',
      contractNo: '',
      season: '',
      riceType: '',
      quantityKg: 0,
      pricePerKg: 0,
      location: '',
      note: '',
      receiveVehicle: '',
    }));
}

function normMatchText(val: string): string {
  return val.trim().replace(/\s+/g, ' ').toUpperCase();
}

/**
 * Tìm hợp đồng khớp nhất cho 1 dòng trong bảng theo thứ tự ưu tiên:
 * 1) NCC + Số HĐ + Loại lúa
 * 2) NCC + Số HĐ
 * 3) NCC + Loại lúa
 * 4) NCC (ưu tiên dòng có đầy đủ giá & địa điểm)
 */
export function findBestContractMatchForRow(
  row: Pick<LichHopDongRow, 'supplier' | 'contractNo' | 'riceType'>,
  entries: ContractWorkbookEntry[]
): ContractWorkbookEntry | null {
  const sup = normMatchText(row.supplier);
  if (!sup) return null;

  const bySupplier = entries.filter((e) => normMatchText(e.supplier) === sup);
  if (bySupplier.length === 0) return null;

  const hd = normMatchText(row.contractNo);
  const rice = normMatchText(row.riceType);

  if (hd && rice) {
    const exactBoth = bySupplier.find(
      (e) => normMatchText(e.contractNo) === hd && normMatchText(e.riceType) === rice
    );
    if (exactBoth) return exactBoth;
  }

  if (hd) {
    const byHd = bySupplier.find((e) => normMatchText(e.contractNo) === hd);
    if (byHd) return byHd;
  }

  if (rice) {
    const byRice = bySupplier.find((e) => normMatchText(e.riceType) === rice);
    if (byRice) return byRice;
  }

  return (
    bySupplier.find((e) => e.pricePerKg > 0 && e.location.trim() !== '') ||
    bySupplier[0]
  );
}

export interface AutoFillResult {
  nextRows: LichHopDongRow[];
  updatedCount: number;
  unmatchedSuppliers: string[];
}

/**
 * Tự động điền Giá hết phí, Địa điểm cân và KCS chốt (nếu trống) từ file Hợp đồng.
 * Không bao giờ ghi đè `receivingKcs` (KCS nhận).
 */
export function autoFillRowsFromContracts(
  rows: LichHopDongRow[],
  entries: ContractWorkbookEntry[],
  options?: { onlySupplier?: string; overwriteExisting?: boolean }
): AutoFillResult {
  const onlySup = options?.onlySupplier ? normMatchText(options.onlySupplier) : '';
  const overwrite = Boolean(options?.overwriteExisting);
  let updatedCount = 0;
  const unmatchedSet = new Set<string>();

  const nextRows = rows.map((r) => {
    const sup = normMatchText(r.supplier);
    if (!sup) return r;
    if (onlySup && sup !== onlySup) return r;

    const match = findBestContractMatchForRow(r, entries);
    if (!match) {
      unmatchedSet.add(r.supplier.trim());
      return r;
    }

    const nextContractNo =
      (overwrite || !r.contractNo.trim()) && match.contractNo.trim()
        ? match.contractNo
        : r.contractNo;
    const nextSeason =
      (overwrite || !r.season.trim() || !r.contractNo.trim()) && match.season.trim()
        ? match.season
        : r.season;
    const nextRiceType =
      (overwrite || !r.riceType.trim() || !r.contractNo.trim()) && match.riceType.trim()
        ? match.riceType
        : r.riceType;
    const nextQuantityKg =
      (overwrite || r.quantityKg <= 0) && match.quantityKg > 0
        ? match.quantityKg
        : r.quantityKg;
    const nextPrice =
      (overwrite || r.pricePerKg <= 0) && match.pricePerKg > 0
        ? match.pricePerKg
        : r.pricePerKg;
    const nextLocation =
      (overwrite || !r.location.trim()) && match.location.trim()
        ? match.location
        : r.location;
    const nextKcs =
      (overwrite || !r.kcs.trim()) && match.kcs.trim() ? match.kcs : r.kcs;

    if (
      nextContractNo !== r.contractNo ||
      nextSeason !== r.season ||
      nextRiceType !== r.riceType ||
      nextQuantityKg !== r.quantityKg ||
      nextPrice !== r.pricePerKg ||
      nextLocation !== r.location ||
      nextKcs !== r.kcs
    ) {
      updatedCount += 1;
      return {
        ...r,
        contractNo: nextContractNo,
        season: nextSeason,
        riceType: nextRiceType,
        quantityKg: nextQuantityKg,
        pricePerKg: nextPrice,
        location: nextLocation,
        kcs: nextKcs,
      };
    }
    return r;
  });

  return {
    nextRows,
    updatedCount,
    unmatchedSuppliers: Array.from(unmatchedSet),
  };
}

/**
 * Khi người dùng chọn/gõ tên Nhà cung cấp ngay trên bảng:
 * nếu khớp NCC trong file Hợp đồng thì tự điền Số HĐ, Vụ, Loại lúa, Số lượng, Giá, Địa điểm và KCS chốt.
 */
export function autoFillRowOnSupplierSelect(
  row: LichHopDongRow,
  supplierInput: string,
  entries: ContractWorkbookEntry[]
): LichHopDongRow {
  const upperSupplier = supplierInput.toUpperCase();
  const updatedRow: LichHopDongRow = { ...row, supplier: upperSupplier };
  if (entries.length === 0) return updatedRow;

  const supNorm = normMatchText(upperSupplier);
  if (!supNorm) return updatedRow;
  const hasExactSupplier = entries.some((e) => normMatchText(e.supplier) === supNorm);
  if (!hasExactSupplier) return updatedRow;

  const { nextRows } = autoFillRowsFromContracts([updatedRow], entries, {
    overwriteExisting: false,
  });
  return nextRows[0] ?? updatedRow;
}
