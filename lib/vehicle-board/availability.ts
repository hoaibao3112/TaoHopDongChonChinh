import { stripVietnameseHonorifics } from '../dang-tai/customers';
import { removeVietnameseTones } from '../dang-tai/unaccent';
import { isVehicleOnLeave } from './defaults';
import { VehicleItem } from './types';

export type DispatchAvailabilityKind =
  | 'available'
  | 'kho_done'
  | 'waiting_same_supplier'
  | 'waiting_other_supplier'
  | 'busy_kho'
  | 'busy_tuoi'
  | 'busy_tang_bo'
  | 'busy_gao'
  | 'on_leave';

export interface VehicleDispatchAvailability {
  selectable: boolean;
  statusKind: DispatchAvailabilityKind;
  shortBadge: string;
  reason: string;
  waitingCustomers: string[];
}

export function normalizeSupplierMatchKey(raw: string | undefined | null): string {
  if (!raw) return '';
  const stripped = stripVietnameseHonorifics(raw) || raw;
  return removeVietnameseTones(stripped)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSameSupplierName(
  waitingName: string,
  targetSupplier: string
): boolean {
  const wNorm = normalizeSupplierMatchKey(waitingName);
  const tNorm = normalizeSupplierMatchKey(targetSupplier);
  if (!wNorm || !tNorm) return false;
  if (wNorm === tNorm) return true;

  const wRaw = removeVietnameseTones(waitingName).replace(/\s+/g, ' ').trim();
  const tRaw = removeVietnameseTones(targetSupplier).replace(/\s+/g, ' ').trim();
  return Boolean(wRaw && tRaw && wRaw === tRaw);
}

/**
 * Đánh giá khả năng điều động phương tiện từ trạng thái thực tế ở /dieu-phoi-pt:
 * - Được chọn: PT Trống (không nghỉ), PT Nhận Lúa Khô đã tick "Đã nhập xong",
 *   hoặc PT Chờ đúng khách hàng của hợp đồng hiện tại.
 * - Khóa: PT Chờ nhóm khác (hoặc chưa ghi rõ khách), PT đang Nhận Lúa Khô chưa xong,
 *   PT Nhận Lúa Tươi, PT Tăng Bo, PT Nhận Gạo, và PT đang Nghỉ/Bảo trì.
 */
export function evaluateVehicleDispatchAvailability(
  vehicle: VehicleItem,
  targetSupplier?: string
): VehicleDispatchAvailability {
  const waitingCustomers =
    vehicle.jobInfo?.khachHangs?.map((s) => s.trim()).filter(Boolean) ?? [];
  const customerSummary = waitingCustomers.join(', ');

  if (isVehicleOnLeave(vehicle)) {
    return {
      selectable: false,
      statusKind: 'on_leave',
      shortBadge: '🚫 Nghỉ/Bảo trì',
      reason: vehicle.note ? `Đang nghỉ/bảo trì: ${vehicle.note}` : 'Đang nghỉ/bảo trì',
      waitingCustomers,
    };
  }

  switch (vehicle.columnId) {
    case 'pt_trong':
      return {
        selectable: true,
        statusKind: 'available',
        shortBadge: '🟢 PT Trống',
        reason: 'Phương tiện đang trống, sẵn sàng nhận chuyến',
        waitingCustomers,
      };

    case 'pt_nhan_lua_kho':
      if (vehicle.jobInfo?.nhapKhoXong) {
        return {
          selectable: true,
          statusKind: 'kho_done',
          shortBadge: '✅ Lúa khô đã xong',
          reason: customerSummary
            ? `Đã nhập lúa khô xong (${customerSummary}) — có thể điều nhận chuyến mới`
            : 'Đã nhập lúa khô xong — có thể điều nhận chuyến mới',
          waitingCustomers,
        };
      }
      return {
        selectable: false,
        statusKind: 'busy_kho',
        shortBadge: '🌾 Đang nhận lúa khô',
        reason: customerSummary
          ? `Đang nhận lúa khô (${customerSummary}) — chưa nhập xong`
          : 'Đang nhận lúa khô — chưa nhập xong',
        waitingCustomers,
      };

    case 'pt_cho': {
      const target = (targetSupplier || '').trim();
      const matchesTarget =
        Boolean(target) &&
        waitingCustomers.some((kh) => isSameSupplierName(kh, target));

      if (matchesTarget) {
        return {
          selectable: true,
          statusKind: 'waiting_same_supplier',
          shortBadge: `🟡 Chờ đúng ${target.toUpperCase()}`,
          reason: `Đang chờ đúng nhóm ${customerSummary || target} — khớp hợp đồng này`,
          waitingCustomers,
        };
      }

      return {
        selectable: false,
        statusKind: 'waiting_other_supplier',
        shortBadge: customerSummary ? `⏳ Chờ: ${customerSummary}` : '⏳ Đang PT Chờ',
        reason: customerSummary
          ? `Đang chờ ${customerSummary} — không được xếp nhận nhóm khác`
          : 'Đang ở cột PT Chờ — không được xếp nhận nhóm khác',
        waitingCustomers,
      };
    }

    case 'pt_nhan_lua_tuoi':
      return {
        selectable: false,
        statusKind: 'busy_tuoi',
        shortBadge: '🌱 Đang nhận lúa tươi',
        reason: customerSummary
          ? `Đang nhận lúa tươi (${customerSummary})`
          : 'Đang nhận lúa tươi',
        waitingCustomers,
      };

    case 'pt_tang_bo':
      return {
        selectable: false,
        statusKind: 'busy_tang_bo',
        shortBadge: '🚛 Đang tăng bo',
        reason: customerSummary
          ? `Đang chạy tăng bo (${customerSummary})`
          : 'Đang chạy tăng bo',
        waitingCustomers,
      };

    case 'pt_nhan_gao':
      return {
        selectable: false,
        statusKind: 'busy_gao',
        shortBadge: '📦 Đang nhận gạo',
        reason: customerSummary ? `Đang nhận gạo (${customerSummary})` : 'Đang nhận gạo',
        waitingCustomers,
      };
  }
}
