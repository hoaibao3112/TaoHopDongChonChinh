/**
 * Tiện ích chuẩn hoá chuỗi tiếng Việt để dò cột theo tên tiêu đề,
 * bất kể dấu, hoa/thường, xuống dòng hay khoảng trắng thừa.
 * Dùng cho việc tự dò cột trong các file Excel Lúa Khô / Lúa Tươi / Xay Lức,
 * vì các file này được nhân viên chỉnh sửa tay hằng ngày nên có thể lệch cột
 * hoặc đổi nhãn tiêu đề (vd: "TL Thu Hồi Đầu Vào" vs "TL Thu Hồi LK Đầu Vào").
 */
export function normalizeHeader(value: unknown): string {
  if (typeof value !== 'string') return '';
  let text = value.replace(/[đĐ]/g, 'd');
  text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  text = text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
  return text;
}

/**
 * Tìm chỉ số cột đầu tiên trong một dòng tiêu đề mà nội dung (đã chuẩn hoá)
 * chứa TẤT CẢ các token bắt buộc và KHÔNG chứa token loại trừ nào.
 */
export function findColumn(
  headerRow: unknown[] | undefined,
  mustIncludeTokens: string[],
  excludeTokens: string[] = []
): number {
  if (!headerRow) return -1;
  for (let i = 0; i < headerRow.length; i++) {
    const norm = normalizeHeader(headerRow[i]);
    if (!norm) continue;
    const hasAll = mustIncludeTokens.every((t) => norm.includes(t));
    if (!hasAll) continue;
    const hasExcluded = excludeTokens.some((t) => norm.includes(t));
    if (hasExcluded) continue;
    return i;
  }
  return -1;
}

/**
 * Dò dòng tiêu đề trong N dòng đầu của sheet: dòng đầu tiên có đủ các "bộ token"
 * bắt buộc (mỗi phần tử của mustIncludeSets là 1 bộ token cho 1 cột cần có).
 */
export function findHeaderRowIndex(
  rows: unknown[][],
  mustIncludeSets: string[][],
  maxScan = 15
): number {
  const limit = Math.min(maxScan, rows.length);
  for (let r = 0; r < limit; r++) {
    const row = rows[r] || [];
    const ok = mustIncludeSets.every((tokens) => findColumn(row, tokens) !== -1);
    if (ok) return r;
  }
  return -1;
}

export function toTrimmedString(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export function toNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.trim();
    if (!cleaned || cleaned.startsWith('#')) return null; // ví dụ lỗi #DIV/0!
    // Số kiểu VN: "1.234,56" -> "1234.56"
    const normalized = cleaned.includes(',') && cleaned.includes('.')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.replace(',', '.');
    const n = parseFloat(normalized);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** Chuyển 1 ô ngày (Date | số serial Excel | chuỗi dd/mm/yyyy | yyyy-mm-dd) thành khoá 'yyyy-mm-dd'. */
export function toDateKey(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = value.getMonth() + 1;
    const d = value.getDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value >= 35000 && value <= 60000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  if (typeof value === 'string') {
    const dmy = value.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (dmy) {
      const [, d, m, y] = dmy;
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    const ymd = value.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (ymd) {
      const [, y, m, d] = ymd;
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
  }
  return null;
}

export function formatDmy(dateKey: string | null): string {
  if (!dateKey) return '';
  const [y, m, d] = dateKey.split('-');
  return `${d}/${m}/${y}`;
}

/** Chuẩn hóa giá trị cột Mã Lau (bỏ khoảng trắng, 0 hoặc giá trị <= 0 coi như trống). */
export function normalizeMaLau(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return '';
    return Number.isInteger(raw)
      ? String(raw)
      : String(Math.round(raw * 1000) / 1000);
  }
  const s = String(raw).trim().replace(/\s+/g, '').toUpperCase();
  if (!s || /^0+(?:[.,]0+)?$/.test(s)) return '';
  return s;
}

/** Suy tháng YYYY-MM từ đuôi DDMMYYxx của Mã Lô khi thiếu Ngày Cân. */
export function inferMonthKeyFromLotCode(lotCode: string): string {
  const m = (lotCode || '').trim().match(/(\d{2})(\d{2})(\d{2})\d{2}$/);
  if (!m) return '';
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yy = Number(m[3]);
  if (dd < 1 || dd > 31 || mm < 1 || mm > 12) return '';
  return `20${String(yy).padStart(2, '0')}-${String(mm).padStart(2, '0')}`;
}

/** Xác định tháng (YYYY-MM) từ Ngày Cân, fallback sang Mã Lô nếu thiếu Ngày Cân. */
export function resolveRiceMonthKey(
  ngayCanIso: string | null | undefined,
  lotCode: string
): string {
  if (ngayCanIso && /^\d{4}-\d{2}/.test(ngayCanIso)) {
    return ngayCanIso.slice(0, 7);
  }
  return inferMonthKeyFromLotCode(lotCode);
}
