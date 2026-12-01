import * as XLSX from 'xlsx';
import { VehicleItem } from '@/lib/vehicle-board/types';
import { ContractScheduleItem } from './contract-schedule-types';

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
    // Excel serial date (epoch 1899-12-30)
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

function parseNumber(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const str = String(val ?? '').trim();
  if (!str) return 0;
  // Loại bỏ dấu phẩy/chấm phân cách hàng nghìn kiểu VN/EN
  const cleaned = str.replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Cố gắng khớp chuỗi phương tiện từ Excel (vd: "1. SALAN ĐÔ (46)\n1. TỚI (28)") với danh sách PT hiện có
 */
export function matchVehicleIdsFromText(
  vehicleText: string,
  vehicles: VehicleItem[]
): string[] {
  const raw = (vehicleText || '').trim();
  if (!raw || vehicles.length === 0) return [];
  const upper = raw.toUpperCase();
  const matched: string[] = [];

  for (const v of vehicles) {
    const nameUp = v.name.toUpperCase();
    const code = (v.codeNumber || '').trim();
    const byName = nameUp && upper.includes(nameUp);
    const byNN =
      v.group === 'nguyen_nguyen' &&
      code &&
      new RegExp(`(?:NN|NGUYÊN\\s*NGUYÊN)\\s*0?${parseInt(code, 10)}\\b`, 'i').test(upper);
    const byCodeParen =
      code && new RegExp(`\\(\\s*0?${parseInt(code, 10)}\\s*\\)`).test(upper);

    if (byName || byNN || byCodeParen) {
      matched.push(v.id);
    }
  }

  return Array.from(new Set(matched));
}

function findColumnIndices(headers: string[]) {
  const findIdx = (patterns: RegExp[]) =>
    headers.findIndex((h) => patterns.some((p) => p.test(h)));

  return {
    kcs: findIdx([/^KCS/, /KCS KÝ HĐ/]),
    signDate: findIdx([/^NGÀY KÝ/]),
    contractNo: findIdx([/^SỐ HĐ/]),
    priceType: findIdx([/LOẠI HỢP ĐỒNG \(GIÁ\)/, /^LOẠI HĐ$/]),
    supplier: findIdx([/^NHÀ CUNG CẤP/, /^KHÁCH HÀNG/]),
    paddyCategory: findIdx([/LOẠI HỢP ĐỒNG \(LÚA\)/]),
    riceType: findIdx([/^LOẠI LÚA/]),
    expectedDate: findIdx([/NGÀY NHẬN HÀNG DỰ KIẾN/, /NGÀY NHẬN/, /NGÀY THU HOẠCH/]),
    quantityKg: findIdx([/SỐ LƯỢNG HĐ/, /^SỐ LƯỢNG \(KG\)/, /^SỐ LƯỢNG/]),
    pricePerKg: findIdx([/^ĐƠN GIÁ/]),
    location: findIdx([/ĐỊA ĐIỂM CÂN/, /^ĐỊA ĐIỂM/]),
    remainingDeposit: findIdx([/TIỀN CỌC CÒN LẠI/, /^TIỀN CỌC$/]),
    vehicleText: findIdx([/^PHƯƠNG TIỆN/]),
    actualReceivedKg: findIdx([/SỐ LƯỢNG THỰC TẾ NHẬN/]),
    remainingKg: findIdx([/SỐ LƯỢNG CÒN LẠI/]),
    contractStatus: findIdx([/TRẠNG THÁI HĐ/, /TRẠNG THÁI/]),
    note: findIdx([/^GHI CHÚ/]),
  };
}

/**
 * Chỉ giữ lại các hợp đồng còn hiệu lực (MỚI, ĐANG NHẬN, hoặc chưa có trạng thái nhưng còn SL).
 * Bỏ qua hoàn toàn các dòng HẾT HĐ, HỦY HĐ, BỎ CỌC, HOÀN CỌC, ĐỀN CỌC...
 */
export function isClosedOrCancelledStatus(status: string): boolean {
  const s = (status || '').trim().toUpperCase();
  if (!s) return false;
  return (
    s.includes('HẾT') ||
    s.includes('HỦY') ||
    s.includes('HUỶ') ||
    s.includes('BỎ CỌC') ||
    s.includes('HOÀN CỌC') ||
    s.includes('ĐỀN CỌC') ||
    s.includes('HOÀN TẤT') ||
    s.includes('XONG')
  );
}

export function getCutoffDate15DaysAgo(referenceDate?: string): string {
  const base =
    referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)
      ? new Date(`${referenceDate}T00:00:00Z`)
      : new Date(Date.now() + 7 * 60 * 60 * 1000);
  const cutoff = new Date(base.getTime() - 15 * 24 * 60 * 60 * 1000);
  return cutoff.toISOString().slice(0, 10);
}

/**
 * Chỉ giữ lại các hợp đồng có trạng thái ĐANG NHẬN hoặc MỚI:
 * - Nếu ĐANG NHẬN: luôn giữ (miễn còn sản lượng).
 * - Nếu MỚI: chỉ giữ các ngày gần (trong vòng 15 ngày gần đây) hoặc tương lai; quá 15 ngày thì bỏ.
 * - Bỏ toàn bộ HẾT HĐ, HỦY HĐ, BỎ CỌC, HOÀN CỌC, ĐỀN CỌC...
 */
export function shouldKeepContractRow(
  item: {
    contractStatus?: string;
    expectedDate?: string;
    quantityKg?: number;
    remainingKg?: number;
    actualReceivedKg?: number;
    vehicleText?: string;
  },
  referenceDate?: string
): boolean {
  const st = (item.contractStatus || '').trim().toUpperCase();
  if (st !== 'MỚI' && st !== 'ĐANG NHẬN') return false;

  const vt = (item.vehicleText || '').trim().toUpperCase();
  if (vt && isClosedOrCancelledStatus(vt)) return false;

  const qty = item.quantityKg || 0;
  const rem = item.remainingKg || 0;
  const act = item.actualReceivedKg || 0;

  if (qty <= 0 && rem <= 0) return false;
  if (qty > 0 && rem <= 0 && act >= qty) return false;

  if (st === 'ĐANG NHẬN') return true;

  // Trạng thái MỚI: chỉ lấy từ (hôm nay - 15 ngày) trở đi
  const exp = (item.expectedDate || '').trim();
  if (!exp || !/^\d{4}-\d{2}-\d{2}$/.test(exp)) return false;
  const cutoff = getCutoffDate15DaysAgo(referenceDate);
  return exp >= cutoff;
}

function buildItemFromRow(
  row: unknown[],
  cols: ReturnType<typeof findColumnIndices>,
  vehicles: VehicleItem[],
  seed: number,
  referenceDate?: string
): { item: ContractScheduleItem | null; skippedClosed: boolean } {
  const supplier = cols.supplier >= 0 ? String(row[cols.supplier] ?? '').trim() : '';
  const contractNo = cols.contractNo >= 0 ? String(row[cols.contractNo] ?? '').trim() : '';
  const quantityKg = cols.quantityKg >= 0 ? parseNumber(row[cols.quantityKg]) : 0;
  const expectedDate = cols.expectedDate >= 0 ? parseExcelDate(row[cols.expectedDate]) : '';

  // Bỏ qua dòng trống / dòng tổng cộng
  if (!supplier || supplier.toUpperCase() === 'TỔNG CỘNG') {
    return { item: null, skippedClosed: false };
  }
  if (!expectedDate && quantityKg <= 0 && !contractNo) {
    return { item: null, skippedClosed: false };
  }

  const contractStatus =
    cols.contractStatus >= 0 ? String(row[cols.contractStatus] ?? '').trim() : '';
  const actualReceivedKg =
    cols.actualReceivedKg >= 0 ? parseNumber(row[cols.actualReceivedKg]) : 0;
  const remainingKgRaw = cols.remainingKg >= 0 ? parseNumber(row[cols.remainingKg]) : 0;
  const remainingKg =
    cols.remainingKg >= 0 ? remainingKgRaw : Math.max(0, quantityKg - actualReceivedKg);

  const vehicleTextRaw = cols.vehicleText >= 0 ? String(row[cols.vehicleText] ?? '').trim() : '';
  // Loại bỏ giá trị "0" hoặc "-" do công thức Excel trả về
  const vehicleText =
    vehicleTextRaw === '0' || vehicleTextRaw === '-' ? '' : vehicleTextRaw;

  // Nếu có cột Trạng thái HĐ trong file/bảng, áp dụng lọc chặt ĐANG NHẬN / MỚI + mốc 15 ngày
  if (cols.contractStatus >= 0) {
    const keep = shouldKeepContractRow(
      {
        contractStatus,
        expectedDate,
        quantityKg,
        remainingKg,
        actualReceivedKg,
        vehicleText: vehicleTextRaw,
      },
      referenceDate
    );
    if (!keep) {
      return { item: null, skippedClosed: true };
    }
  } else if (isClosedOrCancelledStatus(vehicleTextRaw)) {
    return { item: null, skippedClosed: true };
  }

  const vehicleIds = matchVehicleIdsFromText(vehicleText, vehicles);

  return {
    skippedClosed: false,
    item: {
      id: `hd-${Date.now()}-${seed}`,
      kcs: cols.kcs >= 0 ? String(row[cols.kcs] ?? '').trim() : '',
      signDate: cols.signDate >= 0 ? parseExcelDate(row[cols.signDate]) : '',
      contractNo,
      priceType: cols.priceType >= 0 ? String(row[cols.priceType] ?? '').trim() : '',
      supplier,
      paddyCategory: cols.paddyCategory >= 0 ? String(row[cols.paddyCategory] ?? '').trim() : '',
      riceType: cols.riceType >= 0 ? String(row[cols.riceType] ?? '').trim() : '',
      expectedDate,
      quantityKg,
      pricePerKg: cols.pricePerKg >= 0 ? parseNumber(row[cols.pricePerKg]) : 0,
      location: cols.location >= 0 ? String(row[cols.location] ?? '').trim() : '',
      remainingDeposit:
        cols.remainingDeposit >= 0 ? parseNumber(row[cols.remainingDeposit]) : 0,
      actualReceivedKg,
      remainingKg,
      contractStatus: contractStatus || 'MỚI',
      vehicleIds,
      vehicleText,
      isTangBo: false,
      note: cols.note >= 0 ? String(row[cols.note] ?? '').trim() : '',
    },
  };
}

export function parseContractExcelBuffer(
  buffer: ArrayBuffer,
  vehicles: VehicleItem[] = [],
  referenceDate?: string
): { sheetName: string; items: ContractScheduleItem[]; skippedClosedCount: number } {
  const wb = XLSX.read(buffer, { type: 'array' });
  const preferredSheet =
    wb.SheetNames.find((n) => n.toUpperCase().includes('CHI TIẾT HĐ 2026')) ||
    wb.SheetNames.find((n) => n.toUpperCase().includes('CHI TIẾT HĐ')) ||
    wb.SheetNames[0];

  if (!preferredSheet) {
    return { sheetName: '', items: [], skippedClosedCount: 0 };
  }

  const ws = wb.Sheets[preferredSheet];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null });

  // Tìm dòng header chứa "NHÀ CUNG CẤP"
  let headerRowIdx = -1;
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const normalized = (rows[i] || []).map(normalizeHeader);
    if (normalized.some((h) => h.includes('NHÀ CUNG CẤP'))) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx === -1) {
    return { sheetName: preferredSheet, items: [], skippedClosedCount: 0 };
  }

  const headers = (rows[headerRowIdx] || []).map(normalizeHeader);
  const cols = findColumnIndices(headers);
  const items: ContractScheduleItem[] = [];
  let skippedClosedCount = 0;

  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => c === null || c === '')) continue;
    const { item, skippedClosed } = buildItemFromRow(row, cols, vehicles, i, referenceDate);
    if (skippedClosed) skippedClosedCount++;
    if (item) items.push(item);
  }

  return { sheetName: preferredSheet, items, skippedClosedCount };
}

export function parseContractScheduleFromTsv(
  rawText: string,
  vehicles: VehicleItem[] = []
): ContractScheduleItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.split('\t'))
    .filter((cells) => cells.some((c) => c.trim() !== ''));

  if (lines.length === 0) return [];

  const firstNormalized = lines[0].map(normalizeHeader);
  const hasHeader = firstNormalized.some(
    (h) => h.includes('NHÀ CUNG CẤP') || h.includes('KCS') || h.includes('SỐ HĐ')
  );

  if (hasHeader) {
    const cols = findColumnIndices(firstNormalized);
    const items: ContractScheduleItem[] = [];
    for (let i = 1; i < lines.length; i++) {
      const { item } = buildItemFromRow(lines[i], cols, vehicles, i);
      if (item) items.push(item);
    }
    return items;
  }

  // Không có header: mặc định map theo thứ tự phổ biến khi copy từ CHI TIẾT HĐ 2026
  // Nếu >= 12 cột: theo CHI TIẾT HĐ 2026; nếu < 12 cột: KCS | Số HĐ | NCC | Loại lúa | Ngày nhận | SL | Đơn giá | Địa điểm | PT | Ghi chú
  const items: ContractScheduleItem[] = [];
  for (let i = 0; i < lines.length; i++) {
    const c = lines[i];
    if (c.length >= 12) {
      const cols = {
        kcs: 0,
        signDate: 1,
        contractNo: 2,
        priceType: 3,
        supplier: 4,
        paddyCategory: 5,
        riceType: 6,
        expectedDate: 7,
        quantityKg: 8,
        pricePerKg: 9,
        location: 11,
        remainingDeposit: 19,
        vehicleText: 18,
        actualReceivedKg: 20,
        remainingKg: 21,
        contractStatus: 22,
        note: -1,
      };
      const { item } = buildItemFromRow(c, cols, vehicles, i);
      if (item) items.push(item);
    } else {
      const cols = {
        kcs: 0,
        signDate: -1,
        contractNo: 1,
        priceType: -1,
        supplier: 2,
        paddyCategory: -1,
        riceType: 3,
        expectedDate: 4,
        quantityKg: 5,
        pricePerKg: 6,
        location: 7,
        remainingDeposit: -1,
        vehicleText: 8,
        actualReceivedKg: -1,
        remainingKg: -1,
        contractStatus: -1,
        note: 9,
      };
      const { item } = buildItemFromRow(c, cols, vehicles, i);
      if (item) items.push(item);
    }
  }
  return items;
}
