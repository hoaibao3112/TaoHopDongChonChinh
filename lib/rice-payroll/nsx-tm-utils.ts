import { NSXTMEntry, NSXTMVehicleType } from './nsx-tm-types';

export const DEFAULT_NSX_TM_SAY_XE_PRICE = 25_000;
export const DEFAULT_NSX_TM_SAY_GHE_PRICE = 15_000;
export const DEFAULT_NSX_TM_LUA_KHO_PRICE = 20_000;
export const DEFAULT_NSX_TM_TRAU_GHE_PRICE = 11_000;

/**
 * Chuẩn hóa đơn giá nguyên không âm; trả về fallback nếu không hợp lệ.
 */
export function normalizeNonNegativePrice(val: unknown, fallback: number): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val >= 0 ? Math.round(val) : fallback;
  }
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : fallback;
  }
  return fallback;
}

/**
 * Tổng thành tiền của một dòng NSX TM (khớp với công thức SUM trong Excel xuất ra).
 */
export function computeNSXTMEntryTotal(
  entry: Pick<
    NSXTMEntry,
    | 'thanhTienSay'
    | 'thanhTienLuaKho'
    | 'thanhTienVoBon'
    | 'thanhTienXuatGao'
    | 'thanhTienXuatTrau'
  >
): number {
  return (
    (entry.thanhTienSay || 0) +
    (entry.thanhTienLuaKho || 0) +
    (entry.thanhTienVoBon || 0) +
    (entry.thanhTienXuatGao || 0) +
    (entry.thanhTienXuatTrau || 0)
  );
}

/**
 * Xác định dòng Trấu Ghe thuần túy — loại trừ tuyệt đối Lúa Tươi, Lúa Khô và các nhóm khác
 * (kể cả khi tên khách hàng có chứa từ "Trấu", vd: "Trấu Phượng") để không chồng chéo đơn giá.
 */
export function isTrauGheEntry(entry: NSXTMEntry): boolean {
  if (entry.source === 'LUA_TUOI' || entry.source === 'LUA_KHO') {
    return false;
  }
  if (
    (entry.unitPriceLuaKho ?? 0) > 0 ||
    (entry.unitPriceVoBon ?? 0) > 0 ||
    (entry.unitPriceXuatGao ?? 0) > 0 ||
    (entry.unitPriceSayXe ?? 0) > 0 ||
    (entry.unitPriceSayGhe ?? 0) > 0
  ) {
    return false;
  }
  const isTrau =
    Boolean(entry.unitPriceXuatTrau && entry.unitPriceXuatTrau > 0) ||
    entry.riceType === 'Trấu' ||
    /trấu/i.test(entry.jobDescription || '');
  if (!isTrau) return false;
  if (entry.vehicleType === 'XE' && !/ghe/i.test(entry.jobDescription || '')) {
    return false;
  }
  return entry.vehicleType === 'GHE' || /ghe/i.test(entry.jobDescription || '');
}

/**
 * Xác định dòng Sấy Lúa Tươi (LUA_TUOI) thuần túy chịu tác động bởi Giá Xe / Giá Ghe Lúa Tươi.
 * Tách biệt hoàn toàn với Lúa Khô, Trấu Ghe/Xe, Vô Bồn, Xuất Gạo và các dòng thủ công khác.
 */
export function isLuaTuoiSayEntry(entry: NSXTMEntry): boolean {
  if (entry.source !== 'LUA_TUOI') return false;
  if (
    (entry.unitPriceLuaKho ?? 0) > 0 ||
    (entry.unitPriceXuatTrau ?? 0) > 0 ||
    (entry.unitPriceVoBon ?? 0) > 0 ||
    (entry.unitPriceXuatGao ?? 0) > 0
  ) {
    return false;
  }
  return true;
}

/**
 * Suy ra loại phương tiện Xe/Ghe cho dòng sấy Lúa Tươi một cách an toàn.
 */
export function resolveSayVehicleType(entry: NSXTMEntry): NSXTMVehicleType {
  if (entry.vehicleType === 'XE' || entry.vehicleType === 'GHE') {
    return entry.vehicleType;
  }
  if ((entry.unitPriceSayXe ?? 0) > 0 && (entry.unitPriceSayGhe ?? 0) === 0) {
    return 'XE';
  }
  if ((entry.unitPriceSayGhe ?? 0) > 0 && (entry.unitPriceSayXe ?? 0) === 0) {
    return 'GHE';
  }
  return detectVehicleType(entry.vehicleName);
}

/**
 * Áp dụng đơn giá Xe / Ghe Lúa Tươi cho 1 dòng nếu thuộc nhóm Lúa Tươi;
 * các nhóm khác (Lúa Khô, Trấu, Vô Bồn, Gạo) được giữ nguyên vẹn tham chiếu.
 */
export function applySayUnitPricesToEntry(
  entry: NSXTMEntry,
  sayXePrice: number,
  sayGhePrice: number
): NSXTMEntry {
  if (!isLuaTuoiSayEntry(entry)) return entry;

  const safeXe = normalizeNonNegativePrice(sayXePrice, DEFAULT_NSX_TM_SAY_XE_PRICE);
  const safeGhe = normalizeNonNegativePrice(sayGhePrice, DEFAULT_NSX_TM_SAY_GHE_PRICE);
  const vType = resolveSayVehicleType(entry);
  const appliedPrice = vType === 'XE' ? safeXe : safeGhe;
  const nextSayMoney = Math.round((entry.roundedTons || 0) * appliedPrice);

  const updated: NSXTMEntry = {
    ...entry,
    vehicleType: vType,
    unitPriceSayXe: vType === 'XE' ? safeXe : 0,
    unitPriceSayGhe: vType === 'GHE' ? safeGhe : 0,
    thanhTienSay: nextSayMoney,
  };
  updated.tongThanhTien = computeNSXTMEntryTotal(updated);
  return updated;
}

/**
 * Áp dụng đồng bộ đơn giá Xe & Ghe Lúa Tươi xuống toàn bộ danh sách dữ liệu.
 */
export function applySayUnitPricesToEntries(
  entries: NSXTMEntry[],
  sayXePrice: number,
  sayGhePrice: number
): NSXTMEntry[] {
  return entries.map((entry) => applySayUnitPricesToEntry(entry, sayXePrice, sayGhePrice));
}

/**
 * Áp dụng đơn giá Trấu Ghe xuống toàn bộ dòng Trấu Ghe thuần túy.
 */
export function applyTrauGheUnitPriceToEntries(
  entries: NSXTMEntry[],
  trauGhePrice: number
): NSXTMEntry[] {
  const safePrice = normalizeNonNegativePrice(trauGhePrice, DEFAULT_NSX_TM_TRAU_GHE_PRICE);
  return entries.map((entry) => {
    if (!isTrauGheEntry(entry)) return entry;
    const amount = Math.round((entry.roundedTons || 0) * safePrice);
    const updated: NSXTMEntry = {
      ...entry,
      unitPriceXuatTrau: safePrice,
      thanhTienXuatTrau: amount,
    };
    updated.tongThanhTien = computeNSXTMEntryTotal(updated);
    return updated;
  });
}

/**
 * Xác định đơn giá Xe & Ghe Lúa Tươi hiển thị trên header file Excel xuất ra
 * (ưu tiên giá trị cấu hình từ payload, sau đó suy ra từ danh sách mẻ Lúa Tươi, cuối cùng dùng mặc định).
 */
export function resolveExportSayUnitPrices(
  entries: NSXTMEntry[],
  sayXeUnitPrice?: number,
  sayGheUnitPrice?: number
): { sayXePrice: number; sayGhePrice: number } {
  const inferredXe = entries.find(
    (entry) =>
      isLuaTuoiSayEntry(entry) &&
      resolveSayVehicleType(entry) === 'XE' &&
      typeof entry.unitPriceSayXe === 'number'
  )?.unitPriceSayXe;

  const inferredGhe = entries.find(
    (entry) =>
      isLuaTuoiSayEntry(entry) &&
      resolveSayVehicleType(entry) === 'GHE' &&
      typeof entry.unitPriceSayGhe === 'number'
  )?.unitPriceSayGhe;

  return {
    sayXePrice:
      typeof sayXeUnitPrice === 'number' && Number.isFinite(sayXeUnitPrice) && sayXeUnitPrice >= 0
        ? Math.round(sayXeUnitPrice)
        : normalizeNonNegativePrice(inferredXe, DEFAULT_NSX_TM_SAY_XE_PRICE),
    sayGhePrice:
      typeof sayGheUnitPrice === 'number' && Number.isFinite(sayGheUnitPrice) && sayGheUnitPrice >= 0
        ? Math.round(sayGheUnitPrice)
        : normalizeNonNegativePrice(inferredGhe, DEFAULT_NSX_TM_SAY_GHE_PRICE),
  };
}

/**
 * Kiểm tra phương tiện là Xe hay Ghe
 */
export function detectVehicleType(vehicleName: string): NSXTMVehicleType {
  const v = (vehicleName || '').trim().toUpperCase();
  if (!v) return 'GHE';

  // Nếu có chữ XE, XE TẢI, TẢI, ĐẦU KÉO
  if (v.includes('XE') || v.includes('TẢI') || v.includes('ĐẦU KÉO') || v.includes('CONTAINER')) {
    return 'XE';
  }

  // Nếu có chữ GHE, TÀU, SALAN, SÀ LAN, VỎ, XUỒNG, NN (Nguyên Nguyên)
  if (v.includes('GHE') || v.includes('TÀU') || v.includes('SALAN') || v.includes('SÀ LAN') || v.startsWith('NN')) {
    return 'GHE';
  }

  // Kiểm tra biển số xe Việt Nam: VD 62H 00596, 66A 47312, 36H-13062, 54Y 7029, 63C 13680, 47H 03528...
  const licensePlateRegex = /\b\d{2}[A-Z]\s*[-]?\s*\d{3,5}\b/i;
  if (licensePlateRegex.test(v)) {
    return 'XE';
  }

  // Mặc định sông nước miền Tây là Ghe nếu không phải biển số xe
  return 'GHE';
}

/**
 * Chuyển số serial Excel hoặc chuỗi ngày thành DD/MM/YYYY
 */
export function formatToDateStr(val: unknown): string {
  if (val === undefined || val === null || val === '') return '';

  if (typeof val === 'number') {
    // Excel serial date (Windows 1900 system)
    const utcDays = Math.floor(val - 25569);
    const dateObj = new Date(utcDays * 86400 * 1000);
    const d = String(dateObj.getUTCDate()).padStart(2, '0');
    const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
    const y = dateObj.getUTCFullYear();
    return `${d}/${m}/${y}`;
  }

  const str = String(val).trim();
  if (!str) return '';

  // Đã có dạng DD/MM/YYYY
  const dmYMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmYMatch) {
    const d = dmYMatch[1].padStart(2, '0');
    const m = dmYMatch[2].padStart(2, '0');
    const y = dmYMatch[3];
    return `${d}/${m}/${y}`;
  }

  // Dạng ISO YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    return `${d}/${m}/${y}`;
  }

  return str;
}

/**
 * Parse chuỗi DD/MM/YYYY thành timestamp để sắp xếp
 */
export function parseVnDate(str: string): number {
  if (!str) return 0;
  const match = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (match) {
    const d = parseInt(match[1], 10);
    const m = parseInt(match[2], 10) - 1;
    const y = parseInt(match[3], 10);
    return new Date(y, m, d).getTime();
  }
  return 0;
}

/**
 * Tự động phân chia ĐỘI xen kẽ 2 ngày (2 ngày Đức - 2 ngày Quý):
 * Nhóm theo ngày tăng dần.
 * Ngày 1 & 2 -> ĐỨC
 * Ngày 3 & 4 -> QUÝ
 * Ngày 5 & 6 -> ĐỨC
 * ...
 */
export function autoAssignAlternating2Days(entries: NSXTMEntry[]): NSXTMEntry[] {
  // Lấy danh sách các ngày duy nhất có trong dữ liệu và sắp xếp theo thứ tự thời gian
  const uniqueDates = Array.from(new Set(entries.map((e) => e.date).filter(Boolean)));
  uniqueDates.sort((a, b) => parseVnDate(a) - parseVnDate(b));

  // Gán đội cho từng ngày theo chu kỳ 2 ngày: 0,1 -> ĐỨC; 2,3 -> QUÝ; 4,5 -> ĐỨC...
  const dateToTeamMap = new Map<string, 'ĐỨC' | 'QUÝ'>();
  uniqueDates.forEach((dateStr, index) => {
    const cycle = Math.floor(index / 2) % 2;
    dateToTeamMap.set(dateStr, cycle === 0 ? 'ĐỨC' : 'QUÝ');
  });

  return entries.map((e) => {
    const assignedTeam = dateToTeamMap.get(e.date) || 'ĐỨC';
    return {
      ...e,
      team: assignedTeam,
    };
  });
}

/**
 * Tự động phân chia ĐỘI xen kẽ 1 ngày (Chẵn / Lẻ)
 */
export function autoAssignAlternating1Day(entries: NSXTMEntry[]): NSXTMEntry[] {
  return entries.map((e) => {
    const day = parseInt(e.date.split('/')[0] || '1', 10);
    return {
      ...e,
      team: day % 2 !== 0 ? 'ĐỨC' : 'QUÝ', // Ngày lẻ: ĐỨC, Ngày chẵn: QUÝ
    };
  });
}

/**
 * Chuyển đổi chuỗi ngày thành khóa sắp xếp số (dd/mm/yyyy -> yyyymmdd)
 */
export function parseDateSortKey(dateVal?: unknown): number {
  if (!dateVal) return 0;
  if (typeof dateVal === 'number') return dateVal;
  const str = String(dateVal).trim();
  if (str.includes('/')) {
    const parts = str.split('/');
    if (parts.length >= 3) {
      const d = parseInt(parts[0], 10) || 0;
      const m = parseInt(parts[1], 10) || 0;
      let y = parseInt(parts[2], 10) || 0;
      if (y < 100) y += 2000;
      return y * 10000 + m * 100 + d;
    }
  } else if (str.includes('-')) {
    const parts = str.split('-');
    if (parts.length >= 3) {
      if (parts[0].length === 4) {
        const y = parseInt(parts[0], 10) || 0;
        const m = parseInt(parts[1], 10) || 0;
        const d = parseInt(parts[2], 10) || 0;
        return y * 10000 + m * 100 + d;
      } else {
        const d = parseInt(parts[0], 10) || 0;
        const m = parseInt(parts[1], 10) || 0;
        let y = parseInt(parts[2], 10) || 0;
        if (y < 100) y += 2000;
        return y * 10000 + m * 100 + d;
      }
    }
  }
  return 0;
}

/**
 * Sắp xếp danh sách mẻ nhập sấy NSX TM theo thứ tự ngày tăng dần từ 1 đến 30/31
 */
export function sortEntriesByDate(list: NSXTMEntry[]): NSXTMEntry[] {
  return list
    .map((item, originalIndex) => ({ item, originalIndex }))
    .sort((a, b) => {
      const kA = parseDateSortKey(a.item.date);
      const kB = parseDateSortKey(b.item.date);
      if (kA !== kB) return kA - kB;
      return a.originalIndex - b.originalIndex;
    })
    .map(({ item }) => item);
}


