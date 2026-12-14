/**
 * Danh sách KCS lấy từ file HỢP ĐỒNG LÚA NĂM 2026 (sheet CHI TIẾT HĐ 2026).
 * Đã loại "0" (dữ liệu rỗng) và "THỊNH + THUẬN" (gộp 2 người, không phải KCS).
 * THUẬT (5 dòng) có thể là gõ nhầm THUẬN nên chưa đưa vào; xác nhận rồi thêm nếu đúng.
 */
export const LICH_KCS_OPTIONS: readonly string[] = [
  'MINH',
  'THUẬN',
  'NHÂN',
  'ĐẠT',
  'THỨC',
  'ĐÔ',
  'TẤN',
  'THỊNH',
  'NHƠN',
  'LÊN',
  'NGOAN',
  'QUÂN',
  'LÂM',
];

export const RECEIVING_KCS_OPTIONS: readonly string[] = [
  'MINH',
  'ĐẠT',
  'ĐÔ',
  'THUẬN',
  'NHÂN',
  'NHƠN',
  'KHÁNH',
  'HÌNH',
];

export const SCHEDULE_NOTE_OPTIONS: readonly string[] = [
  'CHỐT LÚA',
  'TRỐNG',
];
