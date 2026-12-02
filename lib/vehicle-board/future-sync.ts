import { sanitizeBoardState } from './defaults';
import { VehicleBoardState, VehicleItem, VehicleJobInfo } from './types';

export interface VehicleBoardDiff {
  added: VehicleItem[];
  updated: VehicleItem[];
  removedIds: string[];
}

export function getTodayVNDateString(now: Date = new Date()): string {
  const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return vn.toISOString().slice(0, 10);
}

/**
 * Chỉ đồng bộ sang các ngày tương lai khi đang chỉnh sửa ngày hiện tại hoặc tương lai (sourceDate >= todayVN).
 * Nếu sourceDate < todayVN (đã qua ngày mới và đang sửa lại lịch sử ngày cũ) -> không đụng tới các ngày sau.
 */
export function shouldPropagateToFuture(
  sourceDate: string,
  todayVN: string = getTodayVNDateString()
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sourceDate)) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayVN)) return false;
  return sourceDate >= todayVN;
}

function stableJobInfoKey(jobInfo?: VehicleJobInfo): string {
  if (!jobInfo) return '';
  const clean = {
    khachHangs: (jobInfo.khachHangs || []).map((s) => s.trim()).filter(Boolean),
    loaiLua: jobInfo.loaiLua || undefined,
    khoiLuongTan:
      typeof jobInfo.khoiLuongTan === 'number' && Number.isFinite(jobInfo.khoiLuongTan)
        ? jobInfo.khoiLuongTan
        : undefined,
    ghiChu: jobInfo.ghiChu?.trim() || undefined,
    nhapKhoXong: jobInfo.nhapKhoXong ? true : undefined,
  };
  if (
    clean.khachHangs.length === 0 &&
    !clean.loaiLua &&
    clean.khoiLuongTan === undefined &&
    !clean.ghiChu &&
    !clean.nhapKhoXong
  ) {
    return '';
  }
  return JSON.stringify(clean);
}

/**
 * So sánh nội dung thực sự của phương tiện (không tính `order` thuần túy bị dịch chuyển khi xe khác ra/vào cột).
 */
export function hasVehicleMeaningfulChange(prev: VehicleItem, next: VehicleItem): boolean {
  return (
    prev.columnId !== next.columnId ||
    prev.name !== next.name ||
    prev.group !== next.group ||
    prev.capacityTons !== next.capacityTons ||
    (prev.regNumber || '') !== (next.regNumber || '') ||
    (prev.codeNumber || '') !== (next.codeNumber || '') ||
    (prev.note || '') !== (next.note || '') ||
    stableJobInfoKey(prev.jobInfo) !== stableJobInfoKey(next.jobInfo)
  );
}

export function computeVehicleBoardDiff(
  prevVehicles: VehicleItem[],
  nextVehicles: VehicleItem[]
): VehicleBoardDiff {
  const prevById = new Map(prevVehicles.map((v) => [v.id, v]));
  const nextById = new Map(nextVehicles.map((v) => [v.id, v]));

  const added: VehicleItem[] = [];
  const updated: VehicleItem[] = [];
  const removedIds: string[] = [];

  for (const nextV of nextVehicles) {
    const prevV = prevById.get(nextV.id);
    if (!prevV) {
      added.push(nextV);
    } else if (hasVehicleMeaningfulChange(prevV, nextV)) {
      updated.push(nextV);
    }
  }

  for (const prevV of prevVehicles) {
    if (!nextById.has(prevV.id)) {
      removedIds.push(prevV.id);
    }
  }

  return { added, updated, removedIds };
}

export function isDiffEmpty(diff: VehicleBoardDiff): boolean {
  return diff.added.length === 0 && diff.updated.length === 0 && diff.removedIds.length === 0;
}

/**
 * Áp dụng phần thay đổi từ ngày nguồn (added / updated / removedIds) vào bảng ngày tương lai,
 * đồng thời giữ nguyên mọi chỉnh sửa riêng ở ngày tương lai đối với những phương tiện không nằm trong diff.
 */
export function applyVehicleBoardDiff(
  futureState: VehicleBoardState,
  diff: VehicleBoardDiff,
  futureDate?: string
): VehicleBoardState {
  const removedSet = new Set(diff.removedIds);
  const updatedById = new Map(diff.updated.map((v) => [v.id, v]));

  const nextList: VehicleItem[] = [];
  const seenIds = new Set<string>();

  for (const fv of futureState.vehicles) {
    if (removedSet.has(fv.id)) continue;
    const replacement = updatedById.get(fv.id);
    if (replacement) {
      nextList.push({
        ...replacement,
        order: fv.columnId === replacement.columnId ? fv.order : 9999,
      });
    } else {
      nextList.push(fv);
    }
    seenIds.add(fv.id);
  }

  for (const upV of diff.updated) {
    if (!seenIds.has(upV.id)) {
      nextList.push({ ...upV, order: 9999 });
      seenIds.add(upV.id);
    }
  }

  for (const addV of diff.added) {
    if (!seenIds.has(addV.id)) {
      nextList.push({ ...addV, order: 9999 });
      seenIds.add(addV.id);
    }
  }

  const sanitized = sanitizeBoardState({
    ...futureState,
    date: futureDate || futureState.date,
    inheritedFromDate: undefined,
    vehicles: nextList,
    updatedAt: new Date().toISOString(),
  });

  return {
    ...sanitized,
    date: futureDate || futureState.date,
  };
}
