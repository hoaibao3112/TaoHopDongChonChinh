import ExcelJS from 'exceljs';
import { LichHopDongRow } from './types';

export interface ImportedLichDay {
  date: string; // YYYY-MM-DD
  rows: LichHopDongRow[];
}

export interface ImportedLichResult {
  days: ImportedLichDay[];
  warnings: string[];
}

type ColumnKey =
  | 'date'
  | 'kcsChot'
  | 'kcsNhan'
  | 'supplier'
  | 'contract'
  | 'rice'
  | 'location'
  | 'qty'
  | 'price'
  | 'vehicle'
  | 'note';

const HEADER_PATTERNS: Array<[ColumnKey, RegExp]> = [
  ['date', /Ngày nhận/i],
  ['kcsChot', /KCS chốt/i],
  ['kcsNhan', /KCS nhận/i],
  ['supplier', /Nhà cung cấp/i],
  ['contract', /Số HĐ/i],
  ['rice', /Loại hàng/i],
  ['location', /Địa điểm/i],
  ['qty', /Số lượng/i],
  ['price', /Đơn giá/i],
  ['vehicle', /Phương tiện/i],
  ['note', /Ghi chú/i],
];

const SEASON_BY_SUFFIX: Record<string, string> = {
  HT: 'Vụ Hè Thu',
  ĐX: 'Vụ Đông Xuân',
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isoUtc(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** Lấy giá trị dạng chuỗi từ ô Excel (kể cả công thức, rich text). */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return isoUtc(value);
  if (typeof value === 'object') {
    const obj = value as { richText?: Array<{ text: string }>; result?: unknown; text?: unknown };
    if (Array.isArray(obj.richText)) return obj.richText.map((t) => t.text).join('').trim();
    if (obj.result !== undefined && obj.result !== null) return cellText(obj.result);
    if (obj.text !== undefined) return String(obj.text).trim();
    return '';
  }
  return String(value).trim();
}

/** Ô ngày: trả về YYYY-MM-DD nếu là ngày hợp lệ, ngược lại null. */
function cellDateIso(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return isoUtc(value);
  if (value && typeof value === 'object' && 'result' in value) {
    const result = (value as { result?: unknown }).result;
    if (result instanceof Date && !Number.isNaN(result.getTime())) return isoUtc(result);
  }
  return null;
}

function mapSeason(suffix: string): string {
  const key = suffix.trim().toUpperCase();
  return SEASON_BY_SUFFIX[key] ?? (key ? `Vụ ${key}` : '');
}

/**
 * Đọc file "LỊCH NHẬN HÀNG DỰ KIẾN" nhiều sheet, mỗi sheet 1–2 ngày.
 * Chỉ lấy dòng có STT + ngày nhận + nhà cung cấp; bỏ qua dòng tiêu đề ngày và TỔNG CỘNG.
 * Số lượng trong file là tấn, đổi sang kg.
 */
export async function parseLichNhanHangFile(buffer: Buffer): Promise<ImportedLichResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);

  const byDate = new Map<string, LichHopDongRow[]>();
  const warnings: string[] = [];

  for (const ws of wb.worksheets) {
    let cols: Partial<Record<ColumnKey, number>> | null = null;

    for (let r = 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const get = (c: number): unknown => row.getCell(c).value;

      // Nhận diện dòng tiêu đề bảng
      if (!cols) {
        if (cellText(get(1)).toUpperCase() !== 'STT') continue;
        const found: Partial<Record<ColumnKey, number>> = {};
        for (let c = 1; c <= ws.columnCount; c++) {
          const header = cellText(get(c));
          for (const [key, pattern] of HEADER_PATTERNS) {
            if (found[key] === undefined && pattern.test(header)) found[key] = c;
          }
        }
        if (found.date !== undefined && found.supplier !== undefined && found.qty !== undefined) {
          cols = found;
        }
        continue;
      }

      const date = cellDateIso(get(cols.date ?? 0));
      if (!date) continue; // dòng tiêu đề ngày, TỔNG CỘNG, dòng trống
      const supplier = cellText(get(cols.supplier ?? 0)).toUpperCase();
      if (!supplier) continue;

      const qtyTons = Number(cellText(get(cols.qty ?? 0)).replace(',', '.'));
      if (!Number.isFinite(qtyTons)) {
        warnings.push(`Sheet "${ws.name}" dòng ${r}: số lượng không hợp lệ, đã bỏ qua`);
        continue;
      }
      const price = Number(cellText(get(cols.price ?? 0)).replace(',', '.'));
      const contractRaw = cellText(get(cols.contract ?? 0));
      const [contractNumber = '', suffix = ''] = contractRaw.split('/');

      const item: LichHopDongRow = {
        id: `imp-${date}-${ws.name}-${r}`,
        kcs: cellText(get(cols.kcsChot ?? 0)).toUpperCase(),
        receivingKcs: cellText(get(cols.kcsNhan ?? 0)).toUpperCase(),
        supplier,
        contractNo: contractNumber.trim(),
        season: mapSeason(suffix),
        riceType: cellText(get(cols.rice ?? 0)).toUpperCase(),
        quantityKg: Math.round(qtyTons * 1000),
        pricePerKg: Number.isFinite(price) ? Math.round(price) : 0,
        location: cellText(get(cols.location ?? 0)),
        note: '', // Ghi chú nhập tay trên hệ thống, không lấy từ file
        receiveVehicle: cellText(get(cols.vehicle ?? 0)),
      };

      const list = byDate.get(date) ?? [];
      list.push(item);
      byDate.set(date, list);
    }
  }

  const days = Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rows]) => ({ date, rows }));

  return { days, warnings };
}
