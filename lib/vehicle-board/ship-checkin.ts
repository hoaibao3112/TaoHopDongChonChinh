import { VEHICLE_COLUMNS } from './defaults';
import { VehicleItem } from './types';

export type ShipCheckinStatus =
  | 'received_order'
  | 'loading_rice'
  | 'transshipping'
  | 'completed';

export interface ShipCheckinStatusMeta {
  id: ShipCheckinStatus;
  stepNumber: number;
  label: string;
  shortLabel: string;
  icon: string;
  subtitle: string;
  buttonClass: string;
  badgeClass: string;
}

export const SHIP_CHECKIN_STATUSES: ShipCheckinStatusMeta[] = [
  {
    id: 'received_order',
    stepNumber: 1,
    label: 'ĐÃ NHẬN LỆNH',
    shortLabel: 'Đã nhận lệnh',
    icon: '📩',
    subtitle: 'Đã xem lệnh điều tàu và đang cho tàu chạy',
    buttonClass:
      'bg-amber-400 hover:bg-amber-500 active:bg-amber-600 text-slate-950 border-amber-600',
    badgeClass: 'bg-amber-100 text-amber-950 border-amber-300',
  },
  {
    id: 'loading_rice',
    stepNumber: 2,
    label: 'ĐANG NHẬN HÀNG',
    shortLabel: 'Đang nhận hàng',
    icon: '🌾',
    subtitle: 'Tàu đã tới nơi và đang bốc / nhận lúa',
    buttonClass:
      'bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white border-blue-800',
    badgeClass: 'bg-blue-100 text-blue-950 border-blue-300',
  },
  {
    id: 'transshipping',
    stepNumber: 3,
    label: 'ĐANG TĂNG BO',
    shortLabel: 'Đang tăng bo',
    icon: '🚤',
    subtitle: 'Tàu đang chạy tăng bo / chuyển tải',
    buttonClass:
      'bg-purple-600 hover:bg-purple-700 active:bg-purple-800 text-white border-purple-800',
    badgeClass: 'bg-purple-100 text-purple-950 border-purple-300',
  },
  {
    id: 'completed',
    stepNumber: 4,
    label: 'ĐÃ XONG / ĐANG VỀ',
    shortLabel: 'Đã xong / Về',
    icon: '✅',
    subtitle: 'Đã nhận xong hàng, đang chạy về',
    buttonClass:
      'bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white border-emerald-800',
    badgeClass: 'bg-emerald-100 text-emerald-950 border-emerald-300',
  },
];

export const SHIP_CHECKIN_STATUS_MAP: Record<ShipCheckinStatus, ShipCheckinStatusMeta> = {
  received_order: SHIP_CHECKIN_STATUSES[0],
  loading_rice: SHIP_CHECKIN_STATUSES[1],
  transshipping: SHIP_CHECKIN_STATUSES[2],
  completed: SHIP_CHECKIN_STATUSES[3],
};

export function getShipCheckinMeta(status: string): ShipCheckinStatusMeta | null {
  if (
    status === 'received_order' ||
    status === 'loading_rice' ||
    status === 'transshipping' ||
    status === 'completed'
  ) {
    return SHIP_CHECKIN_STATUS_MAP[status];
  }
  return null;
}

export function formatCheckinTimeVn(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function buildShipZaloMessage(params: {
  vehicle: VehicleItem;
  dateLabelDmy: string;
  url: string;
}): string {
  const { vehicle, dateLabelDmy, url } = params;
  const colMeta = VEHICLE_COLUMNS.find((c) => c.id === vehicle.columnId);
  const colLabel = colMeta ? colMeta.shortLabel : 'Điều tàu';
  const customers = vehicle.jobInfo?.khachHangs?.filter(Boolean).join(', ') || '';
  const riceKind =
    vehicle.jobInfo?.loaiLua === 'tuoi'
      ? 'Lúa tươi'
      : vehicle.jobInfo?.loaiLua === 'kho'
        ? 'Lúa khô'
        : '';
  const noteText = vehicle.jobInfo?.ghiChu?.trim() || vehicle.note?.trim() || '';

  const lines = [
    `🚢 LỆNH ĐIỀU TÀU: ${vehicle.name} (${dateLabelDmy})`,
    `• Trạng thái: ${colLabel}${riceKind ? ` (${riceKind})` : ''}`,
  ];
  if (customers) lines.push(`• Khách hàng / Nơi nhận: ${customers}`);
  if (noteText) lines.push(`• Ghi chú: ${noteText}`);
  lines.push('');
  lines.push('👉 Bấm vào link dưới đây rồi ấn 1 nút xác nhận giúp công ty:');
  lines.push(url);

  return lines.join('\n');
}
