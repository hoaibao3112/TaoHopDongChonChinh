import * as XLSX from 'xlsx';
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
