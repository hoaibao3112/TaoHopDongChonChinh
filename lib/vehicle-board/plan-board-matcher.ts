import { removeVietnameseTones } from '../dang-tai/unaccent';
import { isVehicleOnLeave } from './defaults';
import { DailyPlanRow, VehicleItem } from './types';

function normCustomerName(raw: string): string {
  return removeVietnameseTones(raw || '')
    .toUpperCase()
    .replace(/\b(NHOM|LUA|TUOI|KHO|NEP|CHO)\b/g, ' ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface BoardGroupMissingInPlan {
  customerName: string;
  vehicleNames: string[];
}

export interface PlanRowMissingVehicle {
  rowId: string;
  supplier: string;
  kcs: string;
  quantityKg: number;
}

export interface PlanBoardMatchResult {
  updatedRows: DailyPlanRow[];
  assignedVehiclesCount: number;
  boardGroupsMissingInPlan: BoardGroupMissingInPlan[];
  planRowsMissingVehicle: PlanRowMissingVehicle[];
}

/**
 * Tự động đối chiếu các phương tiện đang gắn khách hàng trên Bảng 6 Cột (đặc biệt cột PT CHỜ)
 * vào cột `PHƯƠNG TIỆN NHẬN HÀNG` của tab Kế Hoạch Nhận Hàng Ngày, đồng thời phát hiện:
 * 1) Nhóm có PT đang chờ/điều trên Bảng 6 Cột nhưng chưa có trong lịch kế hoạch.
 * 2) Nhóm có trong lịch kế hoạch (>0 kg, không phải Lúa xe) nhưng chưa có PT nào.
 */
export function matchPlanRowsWithBoardVehicles(
  rows: DailyPlanRow[],
  vehicles: VehicleItem[]
): PlanBoardMatchResult {
  const activeVehicles = vehicles.filter(
    (v) => v.columnId !== 'pt_trong' && !isVehicleOnLeave(v) && (v.jobInfo?.khachHangs?.length || 0) > 0
  );

  const matchedBoardCustomers = new Set<string>();
  let assignedVehiclesCount = 0;

  const updatedRows = rows.map((row) => {
    const supNorm = normCustomerName(row.supplier);
    if (!supNorm) return row;

    const matchingVehicleIds: string[] = [];
    for (const v of activeVehicles) {
      const khList = v.jobInfo?.khachHangs || [];
      const isMatch = khList.some((kh) => {
        const khNorm = normCustomerName(kh);
        if (!khNorm) return false;
        if (supNorm.includes(khNorm) || khNorm.includes(supNorm)) {
          matchedBoardCustomers.add(khNorm);
          return true;
        }
        return false;
      });
      if (isMatch) {
        matchingVehicleIds.push(v.id);
      }
    }

    if (matchingVehicleIds.length === 0) return row;
    const mergedIds = Array.from(new Set([...row.vehicleIds, ...matchingVehicleIds]));
    if (mergedIds.length > row.vehicleIds.length) {
      assignedVehiclesCount += mergedIds.length - row.vehicleIds.length;
    }
    return {
      ...row,
      vehicleIds: mergedIds,
    };
  });

  // 1) Các nhóm trên Bảng 6 Cột (PT CHỜ / đang điều) nhưng không thấy trong bảng Kế hoạch ngày
  const missingBoardMap = new Map<string, { display: string; names: Set<string> }>();
  for (const v of activeVehicles) {
    for (const kh of v.jobInfo?.khachHangs || []) {
      const khNorm = normCustomerName(kh);
      if (!khNorm || matchedBoardCustomers.has(khNorm)) continue;
      const cur = missingBoardMap.get(khNorm) || {
        display: kh.trim().toUpperCase(),
        names: new Set<string>(),
      };
      cur.names.add(v.name);
      missingBoardMap.set(khNorm, cur);
    }
  }

  const boardGroupsMissingInPlan: BoardGroupMissingInPlan[] = Array.from(
    missingBoardMap.values()
  ).map((g) => ({
    customerName: g.display,
    vehicleNames: Array.from(g.names),
  }));

  // 2) Các dòng trong Kế hoạch ngày (> 0 kg, không phải Nhận lúa xe) nhưng chưa có PT nào
  const planRowsMissingVehicle: PlanRowMissingVehicle[] = updatedRows
    .filter((r) => {
      if (r.quantityKg <= 0) return false;
      if (r.vehicleIds.length > 0) return false;
      const locUp = removeVietnameseTones(`${r.location} ${r.note}`).toUpperCase();
      if (locUp.includes('LUA XE') || locUp.includes('TRUC CONG TY')) return false;
      return true;
    })
    .map((r) => ({
      rowId: r.id,
      supplier: r.supplier || '(Chưa rõ NCC)',
      kcs: r.kcs,
      quantityKg: r.quantityKg,
    }));

  return {
    updatedRows,
    assignedVehiclesCount,
    boardGroupsMissingInPlan,
    planRowsMissingVehicle,
  };
}
