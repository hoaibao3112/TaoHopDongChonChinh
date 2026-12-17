export function normalizeText(val: unknown): string {
  return String(val ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeHeader(val: unknown): string {
  return normalizeText(val).toUpperCase();
}

export function normalizeAsciiHeader(val: unknown): string {
  return normalizeText(val)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

export function toNumber(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  const s = String(val ?? '').trim();
  if (!s) return 0;
  const cleaned = s.replace(/,/g, '').replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function parsePercentValue(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) {
    // Trong Excel, 12.5% đôi khi lưu dạng 0.125 hoặc 12.5
    return Math.abs(val) < 1 ? val * 100 : val;
  }
  const s = String(val ?? '').trim();
  if (!s) return 0;
  const nums = s.match(/-?\d+(?:[.,]\d+)?/g);
  if (!nums || nums.length === 0) return 0;
  if (nums.length >= 2 && s.includes('-')) {
    const a = Number(nums[0].replace(',', '.'));
    const b = Number(nums[1].replace(',', '.'));
    if (Number.isFinite(a) && Number.isFinite(b)) return (a + b) / 2;
  }
  const n = Number(nums[0].replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

export interface ParsedExcelDateInfo {
  dateStr: string;
  monthKey: string;
  day: number;
  timestamp: number;
}

export function parseExcelDateInfo(val: unknown): ParsedExcelDateInfo | null {
  if (val === null || val === undefined || val === '') return null;

  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) {
      const dd = d.getUTCDate();
      const mm = d.getUTCMonth() + 1;
      const yyyy = d.getUTCFullYear();
      return {
        dateStr: `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}/${yyyy}`,
        monthKey: `${String(mm).padStart(2, '0')}/${yyyy}`,
        day: dd,
        timestamp: d.getTime(),
      };
    }
  }

  const s = normalizeText(val);
  const dmy = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/);
  if (dmy) {
    const dd = Number(dmy[1]);
    const mm = Number(dmy[2]);
    let yyyy = Number(dmy[3]);
    if (yyyy < 100) yyyy += 2000;
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      const ts = Date.UTC(yyyy, mm - 1, dd);
      return {
        dateStr: `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}/${yyyy}`,
        monthKey: `${String(mm).padStart(2, '0')}/${yyyy}`,
        day: dd,
        timestamp: ts,
      };
    }
  }

  const ymd = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymd) {
    const yyyy = Number(ymd[1]);
    const mm = Number(ymd[2]);
    const dd = Number(ymd[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      const ts = Date.UTC(yyyy, mm - 1, dd);
      return {
        dateStr: `${String(dd).padStart(2, '0')}/${String(mm).padStart(2, '0')}/${yyyy}`,
        monthKey: `${String(mm).padStart(2, '0')}/${yyyy}`,
        day: dd,
        timestamp: ts,
      };
    }
  }

  return null;
}

export function findHeaderRowIndex(rows: unknown[][], keywords: string[]): number {
  for (let i = 0; i < Math.min(15, rows.length); i++) {
    const row = rows[i] || [];
    const joined = row.map(normalizeHeader).join(' | ');
    if (keywords.every((kw) => joined.includes(kw))) {
      return i;
    }
  }
  return -1;
}

export function findCol(headers: string[], patterns: string[], fallbackIndex: number): number {
  for (const pat of patterns) {
    const idx = headers.findIndex((h) => h.includes(pat));
    if (idx !== -1) return idx;
  }
  return fallbackIndex;
}

export function sortMonthKeysDesc(months: Set<string>): string[] {
  return Array.from(months).sort((a, b) => {
    const [ma, ya] = a.split('/').map(Number);
    const [mb, yb] = b.split('/').map(Number);
    if (ya !== yb) return yb - ya;
    return mb - ma;
  });
}

export function normalizeVarietyName(raw: unknown): string {
  const s = normalizeHeader(raw);
  if (!s) return 'Chưa phân loại';
  if (s.includes('OM 18') || s === 'OM18') return 'OM18';
  if (s.includes('ST 25') || s.includes('ST25')) return 'ST25';
  if (s.includes('ST 24') || s.includes('ST24')) return 'ST24';
  if (s.includes('STCPC') || s.includes('ST CPC')) return 'STCPC';
  if (s.includes('5451')) return '5451';
  if (s.includes('NẾP') || s.includes('NEP')) return 'NẾP';
  if (s.includes('ĐÀI THƠM') || s.includes('DAI THOM') || s === 'DT8') return 'ĐÀI THƠM 8';
  if (s.includes('RVT')) return 'RVT';
  return s;
}
