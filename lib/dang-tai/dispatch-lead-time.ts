export type DistanceZone = 'near' | 'medium' | 'far' | 'unknown';

export interface DispatchLeadTimeInfo {
  zone: DistanceZone;
  zoneLabel: string;
  leadDays: number;
  dispatchDate: string; // YYYY-MM-DD (ngày tàu cần xuất phát từ Đốc Binh Kiều)
  urgency: 'overdue' | 'today' | 'tomorrow' | 'upcoming' | 'assigned';
  urgencyLabel: string;
}

function removeAccents(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function shiftDateISO(dateStr: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function formatShortVN(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [, m, d] = dateStr.split('-');
  return `${d}/${m}`;
}

const FAR_KEYWORDS = [
  'kien giang', 'go quao', 'giong rieng', 'ngoc chuc', 'vinh thuan', 'u minh', 'rach gia', 'hon dat', 'giang thanh', 'ha tien', 'tan hiep',
  'bac lieu', 'phuoc long', 'hong dan', 'gia rai', 'dong hai',
  'ca mau', 'thoi binh', 'tran van thoi', 'nam can',
  'soc trang', 'my tu', 'nga nam', 'thanh tri', 'ke sach', 'long phu', 'tran de', 'vinh chau',
  'tri ton', 'tinh bien', 'an phu', 'chau doc', 'tan chau', 'phu tan',
  'mien bac', 'ha noi', 'hai phong', 'mien trung', 'da nang', 'binh duong', 'dong nai', 'vung tau',
];

const MEDIUM_KEYWORDS = [
  'an giang', 'cho moi', 'long xuyen', 'thoai son', 'chau thanh', 'chau phu',
  'can tho', 'thot not', 'co do', 'vinh thanh', 'thoi lai', 'phong dien', 'o mon',
  'hau giang', 'vi thanh', 'long my', 'phung hiep', 'nga bay',
  'vinh long', 'binh minh', 'tra on', 'vung liem', 'tam binh', 'mang thit',
  'ben tre', 'tra vinh', 'cang long', 'cau ke', 'tieu can',
];

const NEAR_KEYWORDS = [
  'dong thap', 'doc binh kieu', 'thap muoi', 'cao lanh', 'tam nong', 'thanh binh', 'hong ngu', 'tan hong', 'lap vo', 'lai vung', 'sa dec',
  'tien giang', 'cai lay', 'cai be', 'tan phuoc', 'my tho', 'go cong', 'cho gao',
  'long an', 'tay ninh', 'moc hoa', 'tan thanh', 'thanh hoa', 'vinh hung', 'tan hung', 'kien tuong', 'duc hue', 'binh hoa', 'tuyen binh', 'bac hoa',
];

/**
 * Ước tính vùng khoảng cách & số ngày cần điều tàu xuất phát trước
 * tính từ bến gốc: Đốc Binh Kiều, Tháp Mười, Đồng Tháp.
 */
export function estimateDispatchLeadTime(
  location: string,
  supplier: string,
  expectedDate: string,
  hasAssignedVehicle: boolean,
  todayVN: string
): DispatchLeadTimeInfo {
  const hay = removeAccents(`${location || ''} ${supplier || ''}`);

  let zone: DistanceZone = 'unknown';
  let zoneLabel = 'Chưa rõ tuyến';
  let leadDays = 2;

  if (FAR_KEYWORDS.some((kw) => hay.includes(kw))) {
    zone = 'far';
    zoneLabel = 'Xa (đi trước 3 ngày)';
    leadDays = 3;
  } else if (MEDIUM_KEYWORDS.some((kw) => hay.includes(kw))) {
    zone = 'medium';
    zoneLabel = 'Trung bình (đi trước 2 ngày)';
    leadDays = 2;
  } else if (NEAR_KEYWORDS.some((kw) => hay.includes(kw))) {
    zone = 'near';
    zoneLabel = 'Gần ĐBK (đi trước 1 ngày)';
    leadDays = 1;
  }

  const dispatchDate = shiftDateISO(expectedDate, -leadDays);
  const tomorrowVN = shiftDateISO(todayVN, 1);

  if (!dispatchDate) {
    return {
      zone,
      zoneLabel,
      leadDays,
      dispatchDate: '',
      urgency: hasAssignedVehicle ? 'assigned' : 'upcoming',
      urgencyLabel: zoneLabel,
    };
  }

  if (hasAssignedVehicle) {
    return {
      zone,
      zoneLabel,
      leadDays,
      dispatchDate,
      urgency: 'assigned',
      urgencyLabel: `Xuất phát trước ${formatShortVN(dispatchDate)}`,
    };
  }

  if (dispatchDate < todayVN) {
    return {
      zone,
      zoneLabel,
      leadDays,
      dispatchDate,
      urgency: 'overdue',
      urgencyLabel: `🚨 Trễ hạn điều (lẽ ra ${formatShortVN(dispatchDate)})`,
    };
  }
  if (dispatchDate === todayVN) {
    return {
      zone,
      zoneLabel,
      leadDays,
      dispatchDate,
      urgency: 'today',
      urgencyLabel: `🚨 Cần điều hôm nay (${formatShortVN(dispatchDate)})`,
    };
  }
  if (dispatchDate === tomorrowVN) {
    return {
      zone,
      zoneLabel,
      leadDays,
      dispatchDate,
      urgency: 'tomorrow',
      urgencyLabel: `🟠 Điều ngày mai (${formatShortVN(dispatchDate)})`,
    };
  }

  return {
    zone,
    zoneLabel,
    leadDays,
    dispatchDate,
    urgency: 'upcoming',
    urgencyLabel: `🟢 Điều ngày ${formatShortVN(dispatchDate)}`,
  };
}
