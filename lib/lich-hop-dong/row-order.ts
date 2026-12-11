import { LichHopDongRow } from './types';

/**
 * Thứ tự hiển thị và xuất file: lúa khô → lúa tươi → loại khác (nếp tươi...).
 * Trong cùng nhóm giữ nguyên thứ tự người dùng đã sắp.
 */
export function paddyRank(riceType: string): number {
  const t = riceType.toUpperCase();
  if (t.includes('KHÔ')) return 0;
  if (t.includes('TƯƠI')) return 1;
  return 2;
}

export function sortByPaddyType(rows: LichHopDongRow[]): LichHopDongRow[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => paddyRank(a.row.riceType) - paddyRank(b.row.riceType) || a.index - b.index)
    .map((item) => item.row);
}
