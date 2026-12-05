import { XeDangTai } from './types';

export interface GioDangTaiDisplayInfo {
  time: string;
  isOvernight: boolean;
  overnightDateLabel: string;
  badgeText: string;
  fullText: string;
}

/**
 * Chuẩn hóa chuỗi ngày (YYYY-MM-DD hoặc DD/MM/YYYY) về YYYY-MM-DD để so sánh.
 */
export function normalizeToIsoDate(dateStr?: string): string {
  const raw = (dateStr || '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const dmy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return '';
}

/**
 * Dịch chuyển ngày YYYY-MM-DD thêm/bớt số ngày (theo UTC để tránh lệch múi giờ).
 */
export function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const iso = normalizeToIsoDate(dateStr);
  if (!iso) return '';
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '';
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

/**
 * Định dạng ngày ngắn gọn DD/MM (vd "2026-12-04" -> "04/12").
 */
export function formatShortDateVi(dateStr?: string): string {
  const iso = normalizeToIsoDate(dateStr);
  if (!iso) return '';
  const [, mm, dd] = iso.split('-');
  return `${dd}/${mm}`;
}

/**
 * Nhận diện xe được đăng tài từ tối đêm qua so với ngày của bảng hiện tại.
 */
export function isOvernightRegistration(
  item: Pick<XeDangTai, 'dangTaiDemQua' | 'ngayDangTai'>,
  sheetDate?: string
): boolean {
  if (item.dangTaiDemQua === true) return true;
  const itemIso = normalizeToIsoDate(item.ngayDangTai);
  const sheetIso = normalizeToIsoDate(sheetDate);
  if (itemIso && sheetIso && itemIso < sheetIso) {
    return true;
  }
  return false;
}

/**
 * Tạo chuỗi hiển thị giờ đăng tài dễ hiểu cho cả người nhập và người xem
 * (tự động gắn nhãn "Đêm qua DD/MM" khi xe đăng tài vào tối đêm qua).
 */
export function formatGioDangTaiDisplay(
  item: Pick<XeDangTai, 'gioDangTai' | 'dangTaiDemQua' | 'ngayDangTai'>,
  sheetDate?: string
): GioDangTaiDisplayInfo {
  const time = (item.gioDangTai || '').trim();
  const isOvernight = isOvernightRegistration(item, sheetDate);

  if (!isOvernight) {
    return {
      time,
      isOvernight: false,
      overnightDateLabel: '',
      badgeText: '',
      fullText: time,
    };
  }

  const itemIso = normalizeToIsoDate(item.ngayDangTai);
  const sheetIso = normalizeToIsoDate(sheetDate);
  const prevIso =
    itemIso && (!sheetIso || itemIso < sheetIso)
      ? itemIso
      : sheetIso
        ? shiftIsoDate(sheetIso, -1)
        : '';
  const overnightDateLabel = formatShortDateVi(prevIso);
  const badgeText = overnightDateLabel ? `Đêm qua ${overnightDateLabel}` : 'Tối đêm qua';
  const fullText = time ? `${time} (${badgeText})` : badgeText;

  return {
    time,
    isOvernight: true,
    overnightDateLabel,
    badgeText,
    fullText,
  };
}

/**
 * Kiểm tra xe có thuộc nhóm đăng tài trước mốc ca sáng (mặc định 11:30) hay không.
 * Xe đăng tài từ tối đêm qua luôn được tính là đã đăng tài trước 11:30 hôm nay.
 */
export function isMorningShiftRegistration(
  item: Pick<XeDangTai, 'gioDangTai' | 'dangTaiDemQua' | 'ngayDangTai'>,
  sheetDate?: string,
  cutoffTime = '11:30'
): boolean {
  if (isOvernightRegistration(item, sheetDate)) return true;
  return !item.gioDangTai || item.gioDangTai <= cutoffTime;
}
