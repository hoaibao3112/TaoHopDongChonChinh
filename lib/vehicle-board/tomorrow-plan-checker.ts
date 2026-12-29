import { removeVietnameseTones } from '../dang-tai/unaccent';
import { DailyPlanDay, DailyPlanItem } from '../rice-progress/types';
import { DispatchOrder, VehicleColumnId } from './types';

function normGroupName(raw: string): string {
  return removeVietnameseTones(raw || '')
    .toUpperCase()
    .replace(/\b(NHOM|LUA|TUOI|KHO|NEP)\b/g, ' ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function addDaysIso(iso: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export interface TomorrowDispatchGroupCheck {
  groupKey: string;
  customerGroup: string;
  kcs: string;
  dispatchDateIso: string;
  targetDateIso: string;
  orders: DispatchOrder[];
  vehicleCodes: string[];
  matchedInTomorrow: boolean;
  tomorrowItems: DailyPlanItem[];
  suggestedColumn: VehicleColumnId;
}

/**
 * Đối chiếu các nhóm đã điều tàu hôm nay (`dispatchDateIso`) với tab ngày mai (`targetDateIso`)
 * trong file `KẾ HOẠCH NHẬN HÀNG HẰNG NGÀY.xlsx`.
 */
export function checkDispatchesAgainstTomorrowPlan(
  orders: DispatchOrder[],
  planDays: DailyPlanDay[],
  dispatchDateIso: string
): {
  targetDateIso: string;
  hasTomorrowSheet: boolean;
  tomorrowTotalKg: number;
  groups: TomorrowDispatchGroupCheck[];
} {
  const targetDateIso = addDaysIso(dispatchDateIso, 1);
  const tomorrowDay = planDays.find((d) => d.dateIso === targetDateIso);
  const hasTomorrowSheet = Boolean(tomorrowDay);
  const tomorrowItemsAll = tomorrowDay?.items || [];

  // Gom nhóm các lệnh điều trong ngày dispatchDateIso (hoặc targetDateIso === dispatchDateIso)
  const dayOrders = orders.filter(
    (o) =>
      !o.manualDone &&
      (o.dispatchDateIso === dispatchDateIso || o.targetDateIso === targetDateIso)
  );

  const byGroup = new Map<string, DispatchOrder[]>();
  for (const o of dayOrders) {
    const key = `${normGroupName(o.customerGroup)}|${normGroupName(o.kcs)}`;
    const list = byGroup.get(key) || [];
    list.push(o);
    byGroup.set(key, list);
  }

  const groups: TomorrowDispatchGroupCheck[] = [];

  for (const [groupKey, grpOrders] of byGroup.entries()) {
    const first = grpOrders[0];
    const custNorm = normGroupName(first.customerGroup);
    const kcsNorm = normGroupName(first.kcs);

    const matchedItems = tomorrowItemsAll.filter((it) => {
      const supNorm = normGroupName(it.supplier);
      const itKcsNorm = normGroupName(it.kcs);
      if (custNorm && supNorm && (supNorm.includes(custNorm) || custNorm.includes(supNorm))) {
        return true;
      }
      if (!custNorm && kcsNorm && itKcsNorm === kcsNorm) {
        return true;
      }
      return false;
    });

    const hasTuoi = matchedItems.some((it) => it.riceForm === 'TUOI');
    const hasKho = matchedItems.some((it) => it.riceForm === 'KHO');
    const suggestedColumn: VehicleColumnId = hasTuoi
      ? 'pt_nhan_lua_tuoi'
      : hasKho
        ? 'pt_nhan_lua_kho'
        : 'pt_trong';

    groups.push({
      groupKey,
      customerGroup: first.customerGroup || '(Chưa rõ nhóm)',
      kcs: first.kcs || '',
      dispatchDateIso,
      targetDateIso: first.targetDateIso || targetDateIso,
      orders: grpOrders,
      vehicleCodes: Array.from(new Set(grpOrders.map((o) => o.vehicleCode))),
      matchedInTomorrow: matchedItems.length > 0,
      tomorrowItems: matchedItems,
      suggestedColumn,
    });
  }

  return {
    targetDateIso,
    hasTomorrowSheet,
    tomorrowTotalKg: tomorrowDay?.totalKg || 0,
    groups,
  };
}
