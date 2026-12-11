/** Thuần TS, không import server-only → dùng được cả client lẫn server. */

export const LICH_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const WEEKDAYS_VI = ['CHỦ NHẬT', 'THỨ 2', 'THỨ 3', 'THỨ 4', 'THỨ 5', 'THỨ 6', 'THỨ 7'] as const;

export function isValidIsoDate(value: string): boolean {
  return LICH_DATE_REGEX.test(value);
}

/** Ngày hôm nay theo múi giờ Việt Nam (UTC+7), dạng YYYY-MM-DD. */
export function getTodayVietnamIso(nowMs: number = Date.now()): string {
  return new Date(nowMs + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

export function addDaysIso(iso: string, days: number): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/**
 * Quy tắc khóa: chỉ sửa được ngày hôm nay và các ngày sau.
 * Ngày đã qua là lịch đã lưu lại, chỉ để xem.
 */
export function isEditableDate(date: string, todayIso: string): boolean {
  return isValidIsoDate(date) && date >= todayIso;
}

export function weekdayLabelVi(iso: string): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  return WEEKDAYS_VI[dt.getUTCDay()];
}

export function formatDmyVi(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** NGÀY 12 THÁNG 12 NĂM 2026 */
export function formatLongDateVi(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `NGÀY ${d} THÁNG ${m} NĂM ${y}`;
}

export function formatNumberVi(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
