import * as XLSX from 'xlsx';
import { NSXTMEntry, NSXTMVehicleType } from './nsx-tm-types';
import { roundRiceTons } from './rounding';
import { assignSequentialNsxTmSourceKeys } from './stable-keys';
import {
  detectVehicleType,
  formatToDateStr,
  parseStrictVnDateStr,
  autoAssignAlternating2Days,
  autoAssignAlternating1Day,
  parseVnDate,
  stripVietnameseDiacritics,
  extractLotCodes,
  normalizeTeamFromCell,
  isNonNsxDryFacility,
  formatVehiclePrefixText,
  buildDryTransferJobDescription,
  dedupDryTransferEntries,
  DEFAULT_NSX_TM_SAY_XE_PRICE,
  DEFAULT_NSX_TM_SAY_GHE_PRICE,
  DEFAULT_NSX_TM_LUA_KHO_PRICE,
} from './nsx-tm-utils';

export {
  detectVehicleType,
  formatToDateStr,
  autoAssignAlternating2Days,
  autoAssignAlternating1Day,
  parseVnDate,
  dedupDryTransferEntries,
};

function parseKgNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  const parsed = parseFloat(String(raw ?? '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function findSheetByKeywords(
  wb: XLSX.WorkBook,
  keywords: string[],
  allowFirstSheetFallback = true
): XLSX.WorkSheet | undefined {
  for (const kw of keywords) {
    const matchedName = wb.SheetNames.find((n) =>
      stripVietnameseDiacritics(n.normalize('NFC')).toUpperCase().includes(kw)
    );
    if (matchedName && wb.Sheets[matchedName]) {
      return wb.Sheets[matchedName];
    }
  }
  if (!allowFirstSheetFallback) return undefined;
  const fallback = wb.SheetNames[0];
  return fallback ? wb.Sheets[fallback] : undefined;
}

/**
 * Tìm đúng sheet `LỨC NSX` trong file 1. XAY NONG SAN XANH_2026.xlsx;
 * từ chối tuyệt đối các sheet `LỨC 1`, `LỨC 2` hoặc workbook không có cột `Đội nhập lúa khô`.
 */
export function findXayNsxWorksheet(wb: XLSX.WorkBook): XLSX.WorkSheet | undefined {
  const direct = findSheetByKeywords(wb, ['LUC NSX'], false);
  if (direct) return direct;

  for (const name of wb.SheetNames) {
    const normName = stripVietnameseDiacritics(name.normalize('NFC')).toUpperCase();
    if (
      /\bLUC\s*[12]\b/.test(normName) ||
      normName.includes('XAY NSX DTM') ||
      normName.includes('THUAN THANH') ||
      normName.includes('PHUOC LOC')
    ) {
      continue;
    }
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const probe: unknown[][] = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      range: 0,
    });
    const idx = findHeaderRowIndex(probe, ['MA LO', 'DIEM SAY', 'DOI NHAP LUA KHO'], -1);
    if (idx !== -1) {
      return sheet;
    }
  }
  return undefined;
}

function findHeaderColIndex(
  headerRow: unknown[] | undefined,
  patterns: string[],
  fallbackIndex: number
): number {
  if (!headerRow || headerRow.length === 0) return fallbackIndex;
  for (const pattern of patterns) {
    const idx = headerRow.findIndex((cell) =>
      stripVietnameseDiacritics(String(cell ?? '').normalize('NFC'))
        .toUpperCase()
        .includes(pattern)
    );
    if (idx !== -1) return idx;
  }
  return fallbackIndex;
}

function findHeaderRowIndex(
  rawData: unknown[][],
  requiredTokens: string[],
  fallbackIndex: number
): number {
  const maxScan = Math.min(rawData.length, 10);
  for (let r = 0; r < maxScan; r++) {
    const row = rawData[r];
    if (!row || row.length === 0) continue;
    const joined = stripVietnameseDiacritics(
      row.map((c) => String(c ?? '').normalize('NFC')).join(' | ')
    ).toUpperCase();
    if (requiredTokens.every((t) => joined.includes(t))) {
      return r;
    }
  }
  return fallbackIndex;
}

/**
 * Parse File Lúa Tươi (THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx)
 * Header ở hàng 3 (index 2):
 *  - Cột D (index 3): KHÁCH HÀNG
 *  - Cột E (index 4): PHƯƠNG TIỆN
 *  - Cột F (index 5): LOẠI LÚA
 *  - Cột G (index 6): MÃ LÔ
 *  - Cột Y (index 24): NGÀY NHẬP SẤY
 *  - Cột Z (index 25): ĐỊA ĐIỂM SẤY (CƠ SỞ SẤY)
 *  - Cột AB (index 27): CÂN NHẬP SẤY (KG)
 */
export function parseLuaTuoiWorkbook(wb: XLSX.WorkBook): NSXTMEntry[] {
  const ws = findSheetByKeywords(wb, ['LUA TUOI']);
  if (!ws) return [];

  const rawData: unknown[][] = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    range: 0,
  });
  const headerIdx = findHeaderRowIndex(rawData, ['DIA DIEM SAY'], 2);
  const entries: NSXTMEntry[] = [];

  // Dữ liệu bắt đầu ngay sau dòng tiêu đề (trên file chuẩn là hàng 4 / index 3)
  for (let r = headerIdx + 1; r < rawData.length; r++) {
    const row = rawData[r];
    if (!row || row.length === 0) continue;

    const fac = String(row[25] || '').normalize('NFC').trim().toUpperCase(); // Cột Z: ĐỊA ĐIỂM SẤY
    // Lọc các mẻ tại NSX TM / NSX ĐTM / CCĐTM / TÂN MỸ
    const isNSXTM =
      fac.includes('NSX TM') ||
      fac.includes('NSX ĐTM') ||
      fac.includes('CCĐTM') ||
      fac.includes('TÂN MỸ') ||
      fac.includes('TM');
    if (!isNSXTM) continue;

    // Cột Y: NGÀY NHẬP SẤY (index 24), fallback Cột B: NGÀY CÂN (index 1)
    const dateRaw = row[24] || row[1];
    const dateStr = formatToDateStr(dateRaw);
    if (!dateStr) continue;

    const customer = String(row[3] || '').normalize('NFC').trim(); // Cột D: KHÁCH HÀNG (index 3)
    const vehicle = String(row[4] || '').normalize('NFC').trim();  // Cột E: PHƯƠNG TIỆN (index 4)
    const riceType = String(row[5] || '').normalize('NFC').trim(); // Cột F: LOẠI LÚA (index 5)
    const lotCodes = extractLotCodes(row[6]);                      // Cột G: MÃ LÔ (index 6)

    // Cột AB: CÂN NHẬP SẤY (KG) (index 27), fallback Cột H (index 7)
    const kg = parseKgNumber(row[27]) || parseKgNumber(row[7]);
    if (kg <= 0) continue;

    const vType = detectVehicleType(vehicle);

    // Đơn giá: Xe = 25.000 đ/tấn, Ghe = 15.000 đ/tấn
    const pricePerTon = vType === 'XE' ? DEFAULT_NSX_TM_SAY_XE_PRICE : DEFAULT_NSX_TM_SAY_GHE_PRICE;

    // Tấn quy đổi làm tròn theo nguyên tắc: >= 600kg làm tròn lên 1 tấn, < 600kg làm tròn xuống
    const tons = roundRiceTons(kg);
    const amount = tons * pricePerTon;

    const ptText = formatVehiclePrefixText(vehicle, vType);
    const cleanRiceType = riceType.replace(/^lúa\s+/i, '').trim();
    const workDesc = `Nhập ${ptText} lúa tươi ${cleanRiceType} của ${customer}`.replace(/\s+/g, ' ').trim();

    entries.push({
      id: `tuoi-${r}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      source: 'LUA_TUOI',
      entryOrigin: 'FILE_TUOI',
      sourceFacility: fac || 'NSX TM',
      lotCodes: lotCodes.length > 0 ? lotCodes : undefined,
      date: dateStr,
      team: 'ĐỨC', // Mặc định, sau đó hàm autoAssign sẽ chia xen kẽ
      customerName: customer,
      riceType,
      vehicleName: vehicle,
      vehicleType: vType,
      jobDescription: workDesc,
      weightKg: kg,
      roundedTons: tons,
      unitPriceSayXe: vType === 'XE' ? DEFAULT_NSX_TM_SAY_XE_PRICE : 0,
      unitPriceSayGhe: vType === 'GHE' ? DEFAULT_NSX_TM_SAY_GHE_PRICE : 0,
      thanhTienSay: amount,
      thanhTienLuaKho: 0,
      tongThanhTien: amount,
      facility: fac || 'NSX TM',
    });
  }

  return assignSequentialNsxTmSourceKeys(entries);
}

/**
 * Parse File Lúa Khô (THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx)
 * Header ở hàng 6 (index 5):
 *  - Cột D (index 3): NHÀ CUNG CẤP / KHÁCH HÀNG
 *  - Cột E (index 4): PHƯƠNG TIỆN
 *  - Cột F (index 5): LOẠI LÚA
 *  - Cột G (index 6): MÃ LÔ
 *  - Cột AD (index 29): NHẬP NSX TM (NGÀY)
 *  - Cột AE (index 30): CÂN CTY/ NSX (KG)
 */
export function parseLuaKhoWorkbook(wb: XLSX.WorkBook): NSXTMEntry[] {
  const ws = findSheetByKeywords(wb, ['LUA KHO', 'TONG HOP']);
  if (!ws) return [];

  const rawData: unknown[][] = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    range: 0,
  });
  const entries: NSXTMEntry[] = [];

  // Dữ liệu bắt đầu từ dòng 7 (index 6)
  for (let r = 6; r < rawData.length; r++) {
    const row = rawData[r];
    if (!row || row.length === 0) continue;

    // Cột AD: NGÀY NHẬP NSX TM (index 29)
    const dateRaw = row[29];
    // Cột AE: CÂN CTY/ NSX (KG) (index 30)
    const kg = parseKgNumber(row[30]);
    if (kg <= 0) continue; // Không nhập NSX TM hoặc không có số lượng

    const dateStr = formatToDateStr(dateRaw);
    if (!dateStr) continue;

    const customer = String(row[3] || '').normalize('NFC').trim(); // Cột D: NHÀ CUNG CẤP (index 3)
    const vehicle = String(row[4] || '').normalize('NFC').trim();  // Cột E: PHƯƠNG TIỆN (index 4)
    const riceType = String(row[5] || '').normalize('NFC').trim(); // Cột F: LOẠI LÚA (index 5)
    const lotCodes = extractLotCodes(row[6]);                      // Cột G: MÃ LÔ (index 6)

    const vType = detectVehicleType(vehicle);

    // Đơn giá lúa khô NSX TM: 20.000 đ/tấn
    const pricePerTon = DEFAULT_NSX_TM_LUA_KHO_PRICE;
    const tons = roundRiceTons(kg);
    const amount = tons * pricePerTon;

    const workDesc = buildDryTransferJobDescription({
      vehicleName: vehicle,
      vehicleType: vType,
      riceType,
      customerName: customer,
    });

    entries.push({
      id: `kho-${r}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      source: 'LUA_KHO',
      entryOrigin: 'FILE_KHO',
      lotCodes: lotCodes.length > 0 ? lotCodes : undefined,
      date: dateStr,
      team: 'ĐỨC',
      customerName: customer,
      riceType,
      vehicleName: vehicle,
      vehicleType: vType,
      jobDescription: workDesc,
      weightKg: kg,
      roundedTons: tons,
      unitPriceLuaKho: DEFAULT_NSX_TM_LUA_KHO_PRICE,
      thanhTienSay: 0,
      thanhTienLuaKho: amount,
      tongThanhTien: amount,
      facility: 'NSX TM',
    });
  }

  return assignSequentialNsxTmSourceKeys(entries);
}

/**
 * Trích xuất toàn bộ tập Mã Lô có trong sheet `LỨC NSX` (kể cả dòng NSX hay dòng CS1/CS2)
 * để đối chiếu chống tính trùng với cột NGÀY XAY Ở NSX của File Lúa Tươi.
 */
export function extractXayNsxAllLotCodes(wb: XLSX.WorkBook): Set<string> {
  const ws = findXayNsxWorksheet(wb);
  const lotSet = new Set<string>();
  if (!ws) return lotSet;

  const rawData: unknown[][] = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    range: 0,
  });
  const headerIdx = findHeaderRowIndex(rawData, ['MA LO', 'DIEM SAY'], 3);
  const colLot = findHeaderColIndex(rawData[headerIdx], ['MA LO'], 10);

  for (let r = headerIdx + 1; r < rawData.length; r++) {
    const row = rawData[r];
    if (!row || row.length === 0) continue;
    for (const code of extractLotCodes(row[colLot])) {
      lotSet.add(code);
    }
  }
  return lotSet;
}

/**
 * Parse File Xay Nông Sản Xanh (1. XAY NONG SAN XANH_2026.xlsx, sheet `LỨC NSX`)
 * Lấy các chuyến Lúa Khô sấy tại CƠ SỞ I, CƠ SỞ II và lò ngoài (trừ NSX TM/ĐTM & Lúa khô mua ngoài)
 * chuyển xuống NSX TM bơm lúa khô lên xay -> tính lương Nhập Lúa Khô (20.000 đ/tấn).
 */
export function parseXayNsxLuaKhoWorkbook(wb: XLSX.WorkBook): NSXTMEntry[] {
  const ws = findXayNsxWorksheet(wb);
  if (!ws) return [];

  const rawData: unknown[][] = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    range: 0,
  });
  const headerIdx = findHeaderRowIndex(rawData, ['MA LO', 'DIEM SAY'], 3);
  const headerRow = rawData[headerIdx];

  const colDate = findHeaderColIndex(headerRow, ['NGAY THANG'], 1);
  const colTeam = findHeaderColIndex(headerRow, ['DOI NHAP LUA KHO', 'DOI NHAP'], 3);
  const colVehicle = findHeaderColIndex(headerRow, ['TEN PHUONG TIEN', 'PHUONG TIEN'], 5);
  const colDiemSay = findHeaderColIndex(headerRow, ['DIEM SAY'], 6);
  const colCustomer = findHeaderColIndex(headerRow, ['MA HIEU (CO)', 'MA HIEU'], 8);
  const colRiceType = findHeaderColIndex(headerRow, ['LOAI LUA'], 9);
  const colLot = findHeaderColIndex(headerRow, ['MA LO'], 10);
  const colLkBon = findHeaderColIndex(headerRow, ['LUA KHO BON'], 12);
  const colLkGhe = findHeaderColIndex(headerRow, ['LUA KHO GHE'], 13);
  const colTongLk = findHeaderColIndex(headerRow, ['TONG LUA KHO'], 14);
  const colNgayXay = findHeaderColIndex(headerRow, ['NGAY XAY'], 25);

  const entries: NSXTMEntry[] = [];

  for (let r = headerIdx + 1; r < rawData.length; r++) {
    const row = rawData[r];
    if (!row || row.length === 0) continue;

    const diemSay = String(row[colDiemSay] || '').normalize('NFC').trim();
    if (!isNonNsxDryFacility(diemSay)) continue;

    const kg = parseKgNumber(row[colTongLk]) || parseKgNumber(row[colLkGhe]) || parseKgNumber(row[colLkBon]);
    if (kg <= 0) continue;

    const dateStr = parseStrictVnDateStr(row[colDate]) || parseStrictVnDateStr(row[colNgayXay]);
    if (!dateStr) continue;

    const teamFromCell = normalizeTeamFromCell(row[colTeam]);
    const customer = String(row[colCustomer] || '').normalize('NFC').trim();
    const vehicle = String(row[colVehicle] || '').normalize('NFC').trim();
    const riceType = String(row[colRiceType] || '').normalize('NFC').trim();
    const lotCodes = extractLotCodes(row[colLot]);
    const ngayXayStr = parseStrictVnDateStr(row[colNgayXay]);

    const vType = detectVehicleType(vehicle);
    const tons = roundRiceTons(kg);
    const amount = tons * DEFAULT_NSX_TM_LUA_KHO_PRICE;
    const workDesc = buildDryTransferJobDescription({
      vehicleName: vehicle,
      vehicleType: vType,
      riceType,
      customerName: customer,
    });

    const noteParts = [`Từ ${diemSay}`];
    if (ngayXayStr && ngayXayStr !== dateStr) {
      noteParts.push(`Xay ${ngayXayStr}`);
    }
    if (lotCodes.length > 0 && lotCodes.length <= 2) {
      noteParts.push(`Lô: ${lotCodes.join(', ')}`);
    } else if (lotCodes.length > 2) {
      noteParts.push(`${lotCodes.length} lô`);
    }

    entries.push({
      id: `xay-nsx-${r}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      source: 'LUA_KHO',
      entryOrigin: 'FILE_XAY_NSX',
      sourceFacility: diemSay,
      lotCodes: lotCodes.length > 0 ? lotCodes : undefined,
      teamLockedFromSource: teamFromCell !== null,
      date: dateStr,
      team: teamFromCell ?? 'ĐỨC',
      customerName: customer,
      riceType,
      vehicleName: vehicle,
      vehicleType: vType,
      jobDescription: workDesc,
      weightKg: kg,
      roundedTons: tons,
      unitPriceLuaKho: DEFAULT_NSX_TM_LUA_KHO_PRICE,
      thanhTienSay: 0,
      thanhTienLuaKho: amount,
      tongThanhTien: amount,
      facility: diemSay,
      note: noteParts.join(' • '),
    });
  }

  return assignSequentialNsxTmSourceKeys(entries);
}

interface PendingTuoiTransferRow {
  rowIndex: number;
  dateStr: string;
  ngayXayStr: string;
  facility: string;
  customer: string;
  riceType: string;
  vehicle: string;
  vType: NSXTMVehicleType;
  kgKho: number;
  lotCodes: string[];
}

/**
 * Đối chiếu bổ sung từ File Lúa Tươi (`LUA TUOI (2)`):
 * Lấy các lô sấy ở CƠ SỞ I / II / lò ngoài (không chứa NSX/TM) nhưng cột `NGÀY XAY Ở NSX` (cột AJ / 35)
 * đã có ngày hợp lệ và Mã Lô chưa nằm trong `existingXayLotCodes`.
 * Gom theo chuyến (`Ngày + Phương tiện chở lúa khô`) để không bị tách lẻ nhiều xe trên 1 ghe.
 */
export function parseLuaTuoiChuyenNsxEntries(
  wb: XLSX.WorkBook,
  existingXayLotCodes?: Set<string>
): NSXTMEntry[] {
  const ws = findSheetByKeywords(wb, ['LUA TUOI']);
  if (!ws) return [];

  const rawData: unknown[][] = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    range: 0,
  });
  const headerIdx = findHeaderRowIndex(rawData, ['MA LO', 'DIA DIEM SAY'], 2);
  const headerRow = rawData[headerIdx];

  const colCustomer = findHeaderColIndex(headerRow, ['KHACH HANG'], 3);
  const colRiceType = findHeaderColIndex(headerRow, ['LOAI LUA'], 5);
  const colLot = findHeaderColIndex(headerRow, ['MA LO'], 6);
  const colDiemSay = findHeaderColIndex(headerRow, ['DIA DIEM SAY'], 25);
  const colNgayXuongKho = findHeaderColIndex(headerRow, ['NGAY XUONG LUA KHO'], 30);
  const colSlKhoSauSay = findHeaderColIndex(headerRow, ['SO LIEU LUA KHO SAU SAY'], 31);
  const colPtChoKho = findHeaderColIndex(headerRow, ['PHUONG TIEN CHO LUA KHO'], 32);
  const colNgayXayNsx = findHeaderColIndex(headerRow, ['NGAY XAY O NSX'], 35);

  const grouped = new Map<string, PendingTuoiTransferRow[]>();

  for (let r = headerIdx + 1; r < rawData.length; r++) {
    const row = rawData[r];
    if (!row || row.length === 0) continue;

    const facRaw = String(row[colDiemSay] || '').normalize('NFC').trim();
    const facUpper = stripVietnameseDiacritics(facRaw).toUpperCase();
    // Chỉ lấy điểm sấy KHÔNG phải NSX/TM/Tân Mỹ và không phải Lúa Khô mua ngoài
    if (!facUpper || facUpper.includes('NSX') || facUpper.includes('TM') || facUpper === 'LUA KHO') {
      continue;
    }

    const ngayXayStr = parseStrictVnDateStr(row[colNgayXayNsx]);
    if (!ngayXayStr) continue; // Chưa chuyển xuống NSX TM xay

    const lotCodes = extractLotCodes(row[colLot]);
    if (existingXayLotCodes && lotCodes.some((code) => existingXayLotCodes.has(code))) {
      continue; // Đã có trong File Xay NSX -> bỏ qua để tránh tính trùng
    }

    const dateStr = parseStrictVnDateStr(row[colNgayXuongKho]) || ngayXayStr;
    const customer = String(row[colCustomer] || '').normalize('NFC').trim();
    const riceType = String(row[colRiceType] || '').normalize('NFC').trim();
    const ptKho = String(row[colPtChoKho] || '').normalize('NFC').trim();
    const kgKho = Math.max(0, parseKgNumber(row[colSlKhoSauSay]));
    const vType = detectVehicleType(ptKho);

    const groupKey = ptKho ? `${dateStr}__${ptKho.toUpperCase()}` : `__ROW_${r}`;
    const list = grouped.get(groupKey) || [];
    list.push({
      rowIndex: r,
      dateStr,
      ngayXayStr,
      facility: facRaw,
      customer,
      riceType,
      vehicle: ptKho,
      vType,
      kgKho,
      lotCodes,
    });
    grouped.set(groupKey, list);
  }

  const entries: NSXTMEntry[] = [];
  for (const [, rows] of grouped.entries()) {
    const first = rows[0];
    const totalKg = Math.round(rows.reduce((sum, item) => sum + item.kgKho, 0));
    const uniqueCustomers = Array.from(new Set(rows.map((i) => i.customer).filter(Boolean)));
    const uniqueRiceTypes = Array.from(new Set(rows.map((i) => i.riceType).filter(Boolean)));
    const uniqueFacilities = Array.from(new Set(rows.map((i) => i.facility).filter(Boolean)));
    const allLots = Array.from(new Set(rows.flatMap((i) => i.lotCodes)));

    const customerDisplay =
      uniqueCustomers.length <= 2
        ? uniqueCustomers.join(' + ')
        : `${uniqueCustomers.slice(0, 2).join(' + ')} (+${uniqueCustomers.length - 2})`;
    const riceDisplay = uniqueRiceTypes.join('/');
    const facilityDisplay = uniqueFacilities.join(', ');

    const tons = totalKg > 0 ? roundRiceTons(totalKg) : 0;
    const amount = tons * DEFAULT_NSX_TM_LUA_KHO_PRICE;
    const workDesc = buildDryTransferJobDescription({
      vehicleName: first.vehicle,
      vehicleType: first.vType,
      riceType: riceDisplay,
      customerName: customerDisplay,
    });

    const noteParts = [`Từ Lúa Tươi -> NSX (${facilityDisplay})`, `Xay ${first.ngayXayStr}`];
    if (allLots.length > 0) {
      noteParts.push(`Lô: ${allLots.join(', ')}`);
    }
    if (totalKg <= 0) {
      noteParts.push('Chưa có SL lúa khô sau sấy — cần đối chiếu/nhập tay');
    }

    entries.push({
      id: `tuoi-nsx-${first.rowIndex}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      source: 'LUA_KHO',
      entryOrigin: 'TUOI_CHUYEN_NSX',
      sourceFacility: facilityDisplay,
      lotCodes: allLots.length > 0 ? allLots : undefined,
      date: first.dateStr,
      team: 'ĐỨC',
      customerName: customerDisplay,
      riceType: riceDisplay,
      vehicleName: first.vehicle,
      vehicleType: first.vType,
      jobDescription: workDesc,
      weightKg: totalKg,
      roundedTons: tons,
      unitPriceLuaKho: DEFAULT_NSX_TM_LUA_KHO_PRICE,
      thanhTienSay: 0,
      thanhTienLuaKho: amount,
      tongThanhTien: amount,
      facility: facilityDisplay,
      note: noteParts.join(' • '),
    });
  }

  return assignSequentialNsxTmSourceKeys(entries);
}
