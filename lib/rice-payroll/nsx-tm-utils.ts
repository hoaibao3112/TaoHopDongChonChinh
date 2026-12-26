import { NSXTMEntry, NSXTMTeamKey, NSXTMVehicleType } from './nsx-tm-types';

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
  if (entry.priceLocked || !isLuaTuoiSayEntry(entry)) return entry;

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
 * Loại bỏ dấu tiếng Việt (an toàn cả chuỗi Unicode tổ hợp NFD & dựng sẵn NFC).
 */
export function stripVietnameseDiacritics(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

/**
 * Tách danh sách Mã Lô từ ô Excel (cách nhau bởi khoảng trắng, xuống dòng, dấu phẩy hoặc chấm phẩy),
 * chuẩn hóa UPPERCASE và loại bỏ trùng lặp.
 */
export function extractLotCodes(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  const text = String(raw).normalize('NFC').trim().toUpperCase();
  if (!text) return [];
  const tokens = text
    .split(/[\s,;|]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  return Array.from(new Set(tokens));
}

/**
 * Chuẩn hóa tên Đội (ĐỨC / QUÝ) từ ô Excel; trả về null nếu trống hoặc không rõ.
 */
export function normalizeTeamFromCell(raw: unknown): NSXTMTeamKey | null {
  if (raw === undefined || raw === null) return null;
  const normalized = stripVietnameseDiacritics(String(raw).normalize('NFC').trim()).toUpperCase();
  if (!normalized) return null;
  if (normalized === 'DUC' || /\bDUC\b/.test(normalized)) return 'ĐỨC';
  if (normalized === 'QUY' || /\bQUY\b/.test(normalized)) return 'QUÝ';
  return null;
}

/**
 * Kiểm tra Điểm Sấy thuộc nhóm chuyển lúa khô về NSX TM xay (CS1, CS2, lò ngoài...)
 * Loại trừ:
 *  - Ô trống
 *  - "Lúa khô" (mua ngoài — đã có ở File Lúa Khô)
 *  - Chứa "NSX" hoặc bằng "CCĐTM" (sấy trực tiếp tại NSX TM/ĐTM — đã tính ở File Lúa Tươi)
 */
export function isNonNsxDryFacility(facility: string): boolean {
  const nfc = (facility || '').normalize('NFC').trim();
  if (!nfc) return false;
  const strippedUpper = stripVietnameseDiacritics(nfc).toUpperCase();
  if (strippedUpper === 'LUA KHO') return false;
  if (strippedUpper.includes('NSX') || strippedUpper === 'CCDTM') return false;
  return true;
}

/**
 * Định dạng cụm phương tiện thống nhất theo chuẩn bảng lương (giữ nguyên tiền tố TÀU/GHE/SALAN/XE).
 */
export function formatVehiclePrefixText(
  vehicleName: string,
  vehicleType: NSXTMVehicleType
): string {
  const vehicle = (vehicleName || '').trim();
  const vUpper = vehicle.toUpperCase();
  if (
    vUpper.startsWith('TÀU') ||
    vUpper.startsWith('GHE') ||
    vUpper.startsWith('SALAN') ||
    vUpper.startsWith('SÀ LAN') ||
    vUpper.startsWith('XE')
  ) {
    return vehicle;
  }
  if (vehicleType === 'XE') {
    return vehicle ? `1 xe ${vehicle}` : '1 xe';
  }
  return vehicle ? `ghe ${vehicle}` : 'ghe';
}

/**
 * Tạo câu mô tả công việc chuẩn bảng lương cho các chuyến nhập lúa khô (CS1/CS2/Lò ngoài chuyển xuống).
 */
export function buildDryTransferJobDescription(params: {
  vehicleName: string;
  vehicleType: NSXTMVehicleType;
  riceType: string;
  customerName: string;
}): string {
  const ptText = formatVehiclePrefixText(params.vehicleName, params.vehicleType);
  const cleanRiceType = (params.riceType || '').replace(/^lúa\s+/i, '').trim();
  const customer = (params.customerName || '').trim();
  const parts = [`Nhập ${ptText} lúa khô`];
  if (cleanRiceType) parts.push(cleanRiceType);
  if (customer) parts.push(`của ${customer}`);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Kiểm tra nghiêm ngặt giá trị ô ngày (Excel serial hợp lệ hoặc dd/mm/yyyy hợp lệ),
 * trả về '' nếu là text tự do hoặc số không phải ngày.
 */
export function parseStrictVnDateStr(val: unknown): string {
  if (val === undefined || val === null || val === '') return '';
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val < 35000 || val > 65000) return '';
    return formatToDateStr(val);
  }
  const formatted = formatToDateStr(val);
  const m = formatted.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return '';
  const day = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const year = parseInt(m[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) {
    return '';
  }
  return formatted;
}

/**
 * Tự động phân chia ĐỘI xen kẽ 2 ngày (2 ngày Đức - 2 ngày Quý):
 * Bảo toàn những dòng đã khóa đội từ file nguồn (`teamLockedFromSource === true`,
 * ví dụ cột `Đội nhập lúa khô` trong `LỨC NSX`); chỉ tính và chia cho các dòng chưa khóa.
 */
export function autoAssignAlternating2Days(entries: NSXTMEntry[]): NSXTMEntry[] {
  const uniqueDates = Array.from(
    new Set(
      entries
        .filter((e) => !e.teamLockedFromSource)
        .map((e) => e.date)
        .filter(Boolean)
    )
  );
  uniqueDates.sort((a, b) => parseVnDate(a) - parseVnDate(b));

  // Gán đội cho từng ngày theo chu kỳ 2 ngày: 0,1 -> ĐỨC; 2,3 -> QUÝ; 4,5 -> ĐỨC...
  const dateToTeamMap = new Map<string, NSXTMTeamKey>();
  uniqueDates.forEach((dateStr, index) => {
    const cycle = Math.floor(index / 2) % 2;
    dateToTeamMap.set(dateStr, cycle === 0 ? 'ĐỨC' : 'QUÝ');
  });

  return entries.map((e) => {
    if (e.teamLockedFromSource) {
      return e;
    }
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

/**
 * Loại bỏ các dòng `TUOI_CHUYEN_NSX` nếu bất kỳ Mã Lô nào của dòng đó đã có mặt
 * trong các dòng `FILE_XAY_NSX` hoặc tập `extraXayLotCodes`.
 */
export function dedupDryTransferEntries(
  entries: NSXTMEntry[],
  extraXayLotCodes?: Set<string>
): NSXTMEntry[] {
  const xayLotSet = new Set<string>(
    extraXayLotCodes ? Array.from(extraXayLotCodes).map((c) => c.toUpperCase()) : []
  );
  for (const entry of entries) {
    if (entry.entryOrigin === 'FILE_XAY_NSX' && Array.isArray(entry.lotCodes)) {
      for (const code of entry.lotCodes) {
        if (code) xayLotSet.add(code.toUpperCase());
      }
    }
  }
  if (xayLotSet.size === 0) return entries;

  return entries.filter((entry) => {
    if (entry.entryOrigin !== 'TUOI_CHUYEN_NSX') return true;
    if (!entry.lotCodes || entry.lotCodes.length === 0) return true;
    return !entry.lotCodes.some((code) => xayLotSet.has(code.toUpperCase()));
  });
}


