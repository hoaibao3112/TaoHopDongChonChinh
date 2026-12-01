import { VehicleItem } from '@/lib/vehicle-board/types';

export interface ContractScheduleItem {
  id: string;
  kcs: string;
  signDate: string; // YYYY-MM-DD hoặc chuỗi gốc nếu không parse được
  contractNo: string;
  priceType: string; // CỐ ĐỊNH | CHIA ĐÔI | ...
  supplier: string;
  paddyCategory: string; // LÚA TƯƠI | LÚA KHÔ | ...
  riceType: string; // OM18 | ST25 | ĐT8 | ...
  expectedDate: string; // YYYY-MM-DD
  quantityKg: number;
  pricePerKg: number;
  location: string;
  remainingDeposit: number;
  actualReceivedKg: number;
  remainingKg: number;
  contractStatus: string;
  vehicleIds: string[];
  vehicleText: string;
  isTangBo?: boolean;
  note: string;
  pushedToPlanDate?: string;
}

export interface ContractScheduleState {
  items: ContractScheduleItem[];
  updatedAt: string;
}

/**
 * Quy tắc mặc định của sếp:
 * Nhóm Nguyên Nguyên 16, 19, 21 mặc định ưu tiên chạy Tăng Bo (không phải 20).
 */
export const DEFAULT_TANG_BO_NN_NUMBERS = new Set(['16', '19', '21']);

export function isDefaultTangBoVehicle(vehicle: Pick<VehicleItem, 'group' | 'codeNumber' | 'name'>): boolean {
  if (vehicle.group !== 'nguyen_nguyen') return false;
  const code = (vehicle.codeNumber || '').replace(/^0+/, '');
  if (DEFAULT_TANG_BO_NN_NUMBERS.has(code)) return true;
  const match = vehicle.name.match(/\b(16|19|21)\b/);
  return Boolean(match);
}

/**
 * Luôn ưu tiên 25 PT Nguyên Nguyên lên đầu (sắp theo số hiệu 01 -> 25),
 * sau đó mới tới các PT ngoài.
 */
export function sortVehiclesWithNNPriority(vehicles: VehicleItem[]): VehicleItem[] {
  return [...vehicles].sort((a, b) => {
    const aIsNN = a.group === 'nguyen_nguyen' ? 0 : 1;
    const bIsNN = b.group === 'nguyen_nguyen' ? 0 : 1;
    if (aIsNN !== bIsNN) return aIsNN - bIsNN;
    if (aIsNN === 0) {
      const aNum = parseInt(a.codeNumber || '999', 10);
      const bNum = parseInt(b.codeNumber || '999', 10);
      if (aNum !== bNum) return aNum - bNum;
    }
    return a.name.localeCompare(b.name, 'vi');
  });
}
