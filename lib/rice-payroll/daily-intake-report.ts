import * as XLSX from 'xlsx';
import { formatExcelDate } from './unground-report-parser';

export interface DailyIntakeKhoRow {
  id: string;
  hd: string;
  ngayCan: string;
  loaiLua: string;
  slKg: number;
  phuongTien: string;
  isPendingVehicle: boolean; // PT CHƯA VỀ, CHỜ TT
  pendingNote?: string;
}

export interface DailyIntakeTuoiRow {
  id: string;
  hd: string;
  ngayCan: string;
  loaiLua: string;
  slKg: number;
  diaDiemSay: string;
  phuongTien?: string;
  isPendingVehicle?: boolean; // PT CHƯA VỀ, CHỜ TT
  pendingNote?: string;
}

export interface DailyIntakeBreakdownItem {
  key: string;
  label: string;
  kg: number;
}

export interface DailyIntakePendingVehicle {
  ngayCan: string;
  phuongTien: string;
  loaiLua: string;
  slKg: number;
  riceKind?: 'kho' | 'tuoi';
  pendingNote?: string;
}

export interface DailyIntakeReportResult {
  reportDate: string;
  totalKg: number;
  contractKg: number;
  outsideContractKg: number;
  tuoiTotalKg: number;
  tuoiByType: DailyIntakeBreakdownItem[];
  tuoiByFacility: DailyIntakeBreakdownItem[];
  khoTotalKg: number;
  khoByType: DailyIntakeBreakdownItem[];
  pendingVehicles: {
    count: number;
    khoCount: number;
    tuoiCount: number;
    minDate: string;
    maxDate: string;
    vehicles: DailyIntakePendingVehicle[];
  };
  zaloText: string;
}

function safeClampWorksheet(ws: XLSX.WorkSheet, maxRows = 20000, maxCols = 50): void {
  if (!ws || !ws['!ref']) return;
  try {
    const range = XLSX.utils.decode_range(ws['!ref']);
    if (range.e.r > maxRows) range.e.r = maxRows;
    if (range.e.c > maxCols) range.e.c = maxCols;
    ws['!ref'] = XLSX.utils.encode_range(range);
  } catch (e) {
    console.warn('safeClampWorksheet error:', e);
  }
}

export function formatKgVN(num: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(num));
}

/**
 * Lấy ngày hôm qua (lùi 1 ngày) theo múi giờ Việt Nam (DD/MM/YYYY)
 */
export function getYesterdayDateStr(baseDate: Date = new Date()): string {
  // Chuyển sang giờ VN (UTC+7)
  const vnNow = new Date(baseDate.getTime() + 7 * 60 * 60 * 1000);
  vnNow.setUTCDate(vnNow.getUTCDate() - 1);
  const d = String(vnNow.getUTCDate()).padStart(2, '0');
  const m = String(vnNow.getUTCMonth() + 1).padStart(2, '0');
  const y = vnNow.getUTCFullYear();
  return `${d}/${m}/${y}`;
}

/**
 * Chuẩn hóa số hợp đồng: '00', '0', '' -> ngoài hợp đồng; còn lại -> theo hợp đồng
 */
export function isOutsideContract(hdRaw: string): boolean {
  const clean = String(hdRaw || '')
    .trim()
    .replace(/^'+/, '');
  return clean === '' || clean === '0' || clean === '00';
}

function parseDateValue(dStr: string): number {
  const m = dStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return 0;
  return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
}

function stripDiacriticsUpper(val: unknown): string {
  return String(val ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function isNonVehiclePendingFalsePositive(asciiUpper: string): boolean {
  return (
    asciiUpper.includes('PHIEU') ||
    asciiUpper.includes('HOA DON') ||
    asciiUpper.includes('SO LIEU') ||
    asciiUpper.includes('TIEN ')
  );
}

function detectPendingVehicleStatus(
  statusCells: unknown[],
  tailCells: unknown[]
): { isPending: boolean; pendingNote: string } {
  const cleanText = (val: unknown) => String(val ?? '').replace(/\s+/g, ' ').trim();

  const statusNormalized = statusCells
    .map((c) => ({ raw: cleanText(c), ascii: stripDiacriticsUpper(c) }))
    .filter((x) => x.ascii !== '');

  const tailNormalized = tailCells
    .map((c) => ({ raw: cleanText(c), ascii: stripDiacriticsUpper(c) }))
    .filter((x) => x.ascii !== '');

  const tailJoined = tailNormalized.map((x) => x.ascii).join(' | ');
  if (!tailJoined) {
    return { isPending: false, pendingNote: '' };
  }

  const hasWaitingPay =
    tailJoined.includes('CHO TT') ||
    tailJoined.includes('CHO THANH TOAN');
  const hasUnpaid =
    hasWaitingPay ||
    tailJoined.includes('CHUA TT') ||
    tailJoined.includes('CHUA THANH TOAN');

  // 1. Cụm rõ ràng: "PT CHƯA VỀ", "PHƯƠNG TIỆN CHƯA VỀ" ở bất kỳ cột hậu kiểm nào
  const explicitPtMatch = tailNormalized.find(
    (x) =>
      x.ascii.includes('PT CHUA VE') ||
      x.ascii.includes('PHUONG TIEN CHUA VE')
  );
  if (explicitPtMatch) {
    return { isPending: true, pendingNote: explicitPtMatch.raw };
  }

  // 2. "CHƯA VỀ" kết hợp với trạng thái chờ/chưa TT hoặc chờ cân/chờ nhập
  const hasChuaVeTail = tailNormalized.find(
    (x) => /\bCHUA VE\b/.test(x.ascii) && !isNonVehiclePendingFalsePositive(x.ascii)
  );
  if (
    hasChuaVeTail &&
    (hasUnpaid || tailJoined.includes('CHO CAN') || tailJoined.includes('CHO NHAP'))
  ) {
    const payCell = tailNormalized.find(
      (x) =>
        x !== hasChuaVeTail &&
        (x.ascii.includes('CHO TT') ||
          x.ascii.includes('CHO THANH TOAN') ||
          x.ascii.includes('CHUA TT') ||
          x.ascii.includes('CHUA THANH TOAN'))
    );
    const note = payCell ? `${hasChuaVeTail.raw} (${payCell.raw})` : hasChuaVeTail.raw;
    return { isPending: true, pendingNote: note };
  }

  // 3. Cột trạng thái/nhập kho/nhập sấy ghi trực tiếp "CHƯA VỀ"
  const statusChuaVe = statusNormalized.find(
    (x) => /\bCHUA VE\b/.test(x.ascii) && !isNonVehiclePendingFalsePositive(x.ascii)
  );
  if (statusChuaVe) {
    return { isPending: true, pendingNote: statusChuaVe.raw };
  }

  // 4. Trạng thái "ĐANG VỀ" kèm ghi rõ "CHỜ TT" / "CHỜ THANH TOÁN"
  const statusDangVe = statusNormalized.find((x) => /\bDANG VE\b/.test(x.ascii));
  if (statusDangVe && hasWaitingPay) {
    const payCell = tailNormalized.find(
      (x) => x.ascii.includes('CHO TT') || x.ascii.includes('CHO THANH TOAN')
    );
    const note =
      payCell && payCell.raw !== statusDangVe.raw
        ? `${statusDangVe.raw} (${payCell.raw})`
        : statusDangVe.raw;
    return { isPending: true, pendingNote: note };
  }

  return { isPending: false, pendingNote: '' };
}

export function countUniquePendingVehicles(
  rows: ReadonlyArray<{ isPendingVehicle?: boolean; phuongTien?: string; id: string }>
): number {
  return new Set(
    rows
      .filter((r) => r.isPendingVehicle)
      .map((r) => (r.phuongTien || r.id).trim().toUpperCase())
  ).size;
}

function formatTuoiRiceLabel(rawType: string): string {
  const clean = rawType.trim();
  const upper = clean.toUpperCase();
  if (!upper) return 'Lúa tươi khác';
  if (upper.includes('TL6T') && (upper.includes('LOẠI 2') || upper.includes('LOAI 2'))) {
    return 'Lúa tươi TL6T Loại 2';
  }
  if (upper.includes('TL6T')) {
    return `Lúa tươi ${upper}`;
  }
  if (upper.startsWith('LÚA TƯƠI')) {
    return clean;
  }
  const withoutLua = clean.replace(/^lúa\s+/i, '').trim();
  return `Lúa tươi ${withoutLua}`;
}

function formatKhoRiceLabel(rawType: string): string {
  const clean = rawType.trim();
  const upper = clean.toUpperCase();
  if (!upper) return 'Lúa khô khác';
  if (upper === 'NẾP' || upper === 'NEP') return 'Lúa Nếp Khô';
  if (upper.startsWith('LÚA KHÔ')) return clean;
  const normalized = clean
    .replace(/^lúa\s+khô\s+/i, '')
    .replace(/^lúa\s+/i, '')
    .replace(/\s+khô$/i, '')
    .trim();
  return `Lúa khô ${normalized}`;
}

function normalizeFacilityLabel(rawFacility: string): string {
  const upper = rawFacility.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!upper) return 'Chưa rõ';
  if (upper === 'CƠ SỞ I' || upper === 'CƠ SỞ 1' || upper === 'CS1') return 'CS1';
  if (upper === 'CƠ SỞ II' || upper === 'CƠ SỞ 2' || upper === 'CS2') return 'CS2';
  if (upper === 'NSX TM' || upper === 'NSX') return 'NSX TM';
  if (upper === 'TOÀN VINH') return 'Toàn Vinh';
  if (upper === 'THUẬN THÀNH') return 'Thuận Thành';

  const ascii = stripDiacriticsUpper(rawFacility);
  if (
    /\bCHUA VE\b/.test(ascii) ||
    /\bDANG VE\b/.test(ascii) ||
    ascii.includes('CHO TT') ||
    ascii.includes('CHO THANH TOAN')
  ) {
    return 'Chưa rõ';
  }

  return rawFacility.trim();
}

function findIntakeHeaderRowIndex(rows: unknown[][], fallbackIdx: number): number {
  for (let i = 0; i < Math.min(15, rows.length); i++) {
    const joined = (rows[i] || [])
      .map((c) => String(c || '').toLowerCase().replace(/\s+/g, ' ').trim())
      .join(' | ');
    if (joined.includes('ngày') && joined.includes('cân') && joined.includes('loại lúa')) {
      return i;
    }
  }
  return rows.length > fallbackIdx ? fallbackIdx : -1;
}

/**
 * Đọc toàn bộ các dòng hợp lệ từ file Lúa Khô (bao gồm cả đã xay, chưa xay và PT chưa về chờ TT)
 */
export function parseDailyIntakeKhoExcel(
  fileData: ArrayBuffer | Uint8Array | Buffer
): DailyIntakeKhoRow[] {
  const wb = XLSX.read(fileData, {
    type: 'buffer',
    dense: true,
    cellFormula: false,
    cellHTML: false,
    cellText: false,
  });
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  if (!ws) return [];

  safeClampWorksheet(ws, 15000, 40);

  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
  const headerIdx = findIntakeHeaderRowIndex(rows, 5);
  if (headerIdx === -1) return [];

  let colHd = -1;
  let colWeighDate = -1;
  let colVehicle = -1;
  let colRiceType = -1;
  let colQty = -1;
  let colNhapCty = -1;
  let colNhapNsx = -1;
  let colCanCtyNsx = -1;
  let colNote = -1;

  const header = rows[headerIdx] || [];
  header.forEach((cell, idx) => {
    const txt = String(cell || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (colHd === -1 && (txt === 'hđ' || txt === 'số hđ')) colHd = idx;
    if (colWeighDate === -1 && txt.includes('ngày') && txt.includes('cân')) colWeighDate = idx;
    if (colVehicle === -1 && txt.includes('phương tiện')) colVehicle = idx;
    if (colRiceType === -1 && txt.includes('loại lúa')) colRiceType = idx;
    if (colQty === -1 && txt.includes('số lượng') && txt.includes('lúa khô')) colQty = idx;
    if (colNhapCty === -1 && txt === 'nhập cty') colNhapCty = idx;
    if (colNhapNsx === -1 && txt === 'nhập nsx tm') colNhapNsx = idx;
    if (colCanCtyNsx === -1 && txt.includes('cân cty')) colCanCtyNsx = idx;
    if (colNote === -1 && txt === 'ghi chú') colNote = idx;
  });

  if (colHd === -1) colHd = 0;
  if (colWeighDate === -1) colWeighDate = 1;
  if (colVehicle === -1) colVehicle = 4;
  if (colRiceType === -1) colRiceType = 5;
  if (colQty === -1) colQty = 7;
  if (colNhapCty === -1) colNhapCty = 28;
  if (colNhapNsx === -1) colNhapNsx = 29;
  if (colCanCtyNsx === -1) colCanCtyNsx = 30;
  if (colNote === -1) colNote = 33;

  const result: DailyIntakeKhoRow[] = [];
  let consecutiveEmpty = 0;

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length === 0) {
      consecutiveEmpty++;
      if (consecutiveEmpty > 50) break;
      continue;
    }

    const riceType = String(r[colRiceType] || '').trim().toUpperCase();
    const sl = parseFloat(String(r[colQty])) || 0;
    const ngayCan = formatExcelDate(r[colWeighDate]);
    const pendingInfo = detectPendingVehicleStatus(
      [r[colNhapCty], r[colNhapNsx], r[colCanCtyNsx], r[colNote]],
      r.slice(8)
    );

    if (riceType && ngayCan && (sl > 0 || pendingInfo.isPending)) {
      consecutiveEmpty = 0;

      result.push({
        id: `dk-${i}`,
        hd: String(r[colHd] ?? '').trim(),
        ngayCan,
        loaiLua: riceType,
        slKg: sl,
        phuongTien: String(r[colVehicle] || '').trim(),
        isPendingVehicle: pendingInfo.isPending,
        ...(pendingInfo.pendingNote ? { pendingNote: pendingInfo.pendingNote } : {}),
      });
    } else {
      consecutiveEmpty++;
      if (consecutiveEmpty > 50) break;
    }
  }

  return result;
}

/**
 * Đọc toàn bộ các dòng hợp lệ từ file Lúa Tươi theo ngày cân (kèm nhận diện PT chưa về chờ TT)
 */
export function parseDailyIntakeTuoiExcel(
  fileData: ArrayBuffer | Uint8Array | Buffer
): DailyIntakeTuoiRow[] {
  const wb = XLSX.read(fileData, {
    type: 'buffer',
    dense: true,
    cellFormula: false,
    cellHTML: false,
    cellText: false,
  });
  const sheetName = wb.SheetNames.find((s) => s.toUpperCase().includes('LUA')) || wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  if (!ws) return [];

  safeClampWorksheet(ws, 20000, 55);

  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
  const headerIdx = findIntakeHeaderRowIndex(rows, 2);
  if (headerIdx === -1) return [];

  let colHd = -1;
  let colWeighDate = -1;
  let colVehicle = -1;
  let colRiceType = -1;
  let colQty = -1;
  let colDryDate = -1;
  let colFacility = -1;
  let colScaleNote = -1;
  let colDryWeight = -1;
  let colNote = -1;

  const header = rows[headerIdx] || [];
  header.forEach((cell, idx) => {
    const txt = String(cell || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (colHd === -1 && (txt === 'số hđ' || txt === 'hđ')) colHd = idx;
    if (colWeighDate === -1 && txt.includes('ngày') && txt.includes('cân')) colWeighDate = idx;
    if (
      colVehicle === -1 &&
      (txt === 'phương tiện' ||
        (txt.includes('phương tiện') && !txt.includes('tăng bo') && !txt.includes('chở lúa khô')))
    ) {
      colVehicle = idx;
    }
    if (colRiceType === -1 && txt.includes('loại lúa')) colRiceType = idx;
    if (colQty === -1 && txt.includes('số lượng') && txt.includes('kg')) colQty = idx;
    if (colDryDate === -1 && txt.includes('ngày') && txt.includes('nhập sấy')) colDryDate = idx;
    if (colFacility === -1 && (txt.includes('địa điểm sấy') || txt.includes('cơ sở sấy'))) {
      colFacility = idx;
    }
    if (
      colScaleNote === -1 &&
      (txt.includes('ghi chú cân nhập') || txt.includes('tình trạng cân'))
    ) {
      colScaleNote = idx;
    }
    if (colDryWeight === -1 && txt.includes('cân nhập sấy')) colDryWeight = idx;
    if (colNote === -1 && txt === 'ghi chú') colNote = idx;
  });

  if (colHd === -1) colHd = 0;
  if (colWeighDate === -1) colWeighDate = 1;
  if (colVehicle === -1) colVehicle = 4;
  if (colRiceType === -1) colRiceType = 5;
  if (colQty === -1) colQty = 7;
  if (colDryDate === -1) colDryDate = 24;
  if (colFacility === -1) colFacility = 25;
  if (colScaleNote === -1) colScaleNote = 26;
  if (colDryWeight === -1) colDryWeight = 27;
  if (colNote === -1) colNote = 42;

  const result: DailyIntakeTuoiRow[] = [];
  let consecutiveEmpty = 0;

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length === 0) {
      consecutiveEmpty++;
      if (consecutiveEmpty > 50) break;
      continue;
    }

    const riceType = String(r[colRiceType] || '').trim().toUpperCase();
    const sl = parseFloat(String(r[colQty])) || parseFloat(String(r[colDryWeight])) || 0;
    const ngayCan = formatExcelDate(r[colWeighDate]);
    const pendingInfo = detectPendingVehicleStatus(
      [r[colDryDate], r[colFacility], r[colScaleNote], r[colDryWeight], r[colNote]],
      r.slice(8)
    );

    if (riceType && ngayCan && (sl > 0 || pendingInfo.isPending)) {
      consecutiveEmpty = 0;
      result.push({
        id: `dt-${i}`,
        hd: String(r[colHd] ?? '').trim(),
        ngayCan,
        loaiLua: riceType,
        slKg: sl,
        diaDiemSay: String(r[colFacility] || '').trim(),
        phuongTien: String(r[colVehicle] || '').trim(),
        isPendingVehicle: pendingInfo.isPending,
        ...(pendingInfo.pendingNote ? { pendingNote: pendingInfo.pendingNote } : {}),
      });
    } else {
      consecutiveEmpty++;
      if (consecutiveEmpty > 50) break;
    }
  }

  return result;
}

const FACILITY_ORDER = ['CS1', 'CS2', 'NSX TM', 'Toàn Vinh', 'Thuận Thành'];

interface PendingGroupSummary {
  count: number;
  minDate: string;
  maxDate: string;
  minTs: number;
  maxTs: number;
  vehicles: DailyIntakePendingVehicle[];
}

function collectPendingGroup(
  rows: ReadonlyArray<{
    id: string;
    ngayCan: string;
    loaiLua: string;
    slKg: number;
    phuongTien?: string;
    isPendingVehicle?: boolean;
    pendingNote?: string;
  }>,
  riceKind: 'kho' | 'tuoi'
): PendingGroupSummary {
  const uniqueVehicles = new Set<string>();
  const vehicles: DailyIntakePendingVehicle[] = [];
  let minDate = '';
  let maxDate = '';
  let minTs = Infinity;
  let maxTs = -Infinity;

  for (const r of rows) {
    if (!r.isPendingVehicle) continue;
    const vKey = (r.phuongTien || r.id).trim().toUpperCase();
    uniqueVehicles.add(vKey);
    vehicles.push({
      ngayCan: r.ngayCan,
      phuongTien: r.phuongTien || '',
      loaiLua: r.loaiLua,
      slKg: r.slKg,
      riceKind,
      ...(r.pendingNote ? { pendingNote: r.pendingNote } : {}),
    });
    const ts = parseDateValue(r.ngayCan);
    if (ts > 0) {
      if (ts < minTs) {
        minTs = ts;
        minDate = r.ngayCan;
      }
      if (ts > maxTs) {
        maxTs = ts;
        maxDate = r.ngayCan;
      }
    }
  }

  return {
    count: uniqueVehicles.size,
    minDate,
    maxDate,
    minTs,
    maxTs,
    vehicles,
  };
}

function formatPendingGroupNoteLine(
  group: PendingGroupSummary,
  riceLabel: 'lúa tươi' | 'lúa khô',
  fallbackDate: string
): string {
  const countStr = String(group.count).padStart(2, '0');
  const dateRange =
    group.minDate && group.maxDate && group.minDate !== group.maxDate
      ? `Từ ngày ${group.minDate} - ${group.maxDate}`
      : `Ngày ${group.minDate || fallbackDate}`;
  return `${dateRange}: còn tổng cộng ${countStr} phương tiện ${riceLabel} chưa về, chờ thanh toán`;
}

/**
 * Tổng hợp Báo cáo Lúa Tươi & Lúa Khô nhập trong 1 ngày cụ thể
 */
export function buildDailyIntakeReport(
  khoRows: DailyIntakeKhoRow[],
  tuoiRows: DailyIntakeTuoiRow[],
  targetDate: string
): DailyIntakeReportResult {
  const cleanDate = targetDate.trim();
  const dayKho = khoRows.filter((r) => r.ngayCan === cleanDate);
  const dayTuoi = tuoiRows.filter((r) => r.ngayCan === cleanDate);

  let contractKg = 0;
  let outsideContractKg = 0;

  for (const r of dayTuoi) {
    if (isOutsideContract(r.hd)) outsideContractKg += r.slKg;
    else contractKg += r.slKg;
  }
  for (const r of dayKho) {
    if (isOutsideContract(r.hd)) outsideContractKg += r.slKg;
    else contractKg += r.slKg;
  }

  // Lúa tươi theo loại & cơ sở sấy
  let tuoiTotalKg = 0;
  const tuoiTypeMap = new Map<string, number>();
  const tuoiFacMap = new Map<string, number>();

  for (const r of dayTuoi) {
    if (r.slKg <= 0) continue;
    tuoiTotalKg += r.slKg;
    tuoiTypeMap.set(r.loaiLua, (tuoiTypeMap.get(r.loaiLua) || 0) + r.slKg);

    const facLabel = normalizeFacilityLabel(r.diaDiemSay);
    tuoiFacMap.set(facLabel, (tuoiFacMap.get(facLabel) || 0) + r.slKg);
  }

  const tuoiByType: DailyIntakeBreakdownItem[] = Array.from(tuoiTypeMap.entries()).map(
    ([key, kg]) => ({
      key,
      label: formatTuoiRiceLabel(key),
      kg,
    })
  );

  const tuoiByFacility: DailyIntakeBreakdownItem[] = Array.from(tuoiFacMap.entries())
    .sort((a, b) => {
      const ia = FACILITY_ORDER.indexOf(a[0]);
      const ib = FACILITY_ORDER.indexOf(b[0]);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a[0].localeCompare(b[0], 'vi');
    })
    .map(([key, kg]) => ({
      key,
      label: `Nhập sấy ${key}`,
      kg,
    }));

  // Lúa khô theo loại
  let khoTotalKg = 0;
  const khoTypeMap = new Map<string, number>();
  for (const r of dayKho) {
    if (r.slKg <= 0) continue;
    khoTotalKg += r.slKg;
    khoTypeMap.set(r.loaiLua, (khoTypeMap.get(r.loaiLua) || 0) + r.slKg);
  }

  const khoByType: DailyIntakeBreakdownItem[] = Array.from(khoTypeMap.entries()).map(
    ([key, kg]) => ({
      key,
      label: formatKhoRiceLabel(key),
      kg,
    })
  );

  const totalKg = tuoiTotalKg + khoTotalKg;

  // Quét cả File Lúa Tươi và File Lúa Khô tìm các phương tiện PT CHƯA VỀ, CHỜ TT
  const tuoiPending = collectPendingGroup(tuoiRows, 'tuoi');
  const khoPending = collectPendingGroup(khoRows, 'kho');
  const pendingCount = tuoiPending.count + khoPending.count;
  const vehiclesList = [...tuoiPending.vehicles, ...khoPending.vehicles];

  let minDate = '';
  let maxDate = '';
  const allMinTs = Math.min(tuoiPending.minTs, khoPending.minTs);
  const allMaxTs = Math.max(tuoiPending.maxTs, khoPending.maxTs);
  if (Number.isFinite(allMinTs)) {
    minDate =
      tuoiPending.minTs <= khoPending.minTs ? tuoiPending.minDate : khoPending.minDate;
  }
  if (Number.isFinite(allMaxTs)) {
    maxDate =
      tuoiPending.maxTs >= khoPending.maxTs ? tuoiPending.maxDate : khoPending.maxDate;
  }

  // Tạo văn bản Zalo chuẩn
  const lines: string[] = [];
  lines.push(`🌾 🌾 Dạ, e gửi Báo cáo Lúa tươi và Lúa khô nhập ngày ${cleanDate}:`);
  lines.push(`Tổng lượng: ${formatKgVN(totalKg)} kg`);
  lines.push(`- Nhận theo hợp đồng: ${formatKgVN(contractKg)} kg`);
  lines.push(`- Nhận ngoài hợp đồng: ${formatKgVN(outsideContractKg)} kg`);
  lines.push('');

  lines.push(`* Tổng lượng lúa tươi: ${formatKgVN(tuoiTotalKg)} kg`);
  for (const t of tuoiByType) {
    lines.push(`- ${t.label}: ${formatKgVN(t.kg)} kg`);
  }
  for (const f of tuoiByFacility) {
    lines.push(` + ${f.label}: ${formatKgVN(f.kg)} kg`);
  }
  lines.push('');

  if (khoByType.length === 1) {
    lines.push(`* Tổng lượng ${khoByType[0].label}: ${formatKgVN(khoTotalKg)} kg`);
  } else {
    lines.push(`* Tổng lượng lúa khô: ${formatKgVN(khoTotalKg)} kg`);
    for (const k of khoByType) {
      lines.push(`- ${k.label}: ${formatKgVN(k.kg)} kg`);
    }
  }
  lines.push('');

  lines.push('* Ghi chú:');
  if (pendingCount > 0) {
    if (tuoiPending.count > 0) {
      lines.push(formatPendingGroupNoteLine(tuoiPending, 'lúa tươi', cleanDate));
    }
    if (khoPending.count > 0) {
      lines.push(formatPendingGroupNoteLine(khoPending, 'lúa khô', cleanDate));
    }
  } else {
    lines.push('Không có phương tiện chưa về, chờ thanh toán.');
  }

  return {
    reportDate: cleanDate,
    totalKg,
    contractKg,
    outsideContractKg,
    tuoiTotalKg,
    tuoiByType,
    tuoiByFacility,
    khoTotalKg,
    khoByType,
    pendingVehicles: {
      count: pendingCount,
      khoCount: khoPending.count,
      tuoiCount: tuoiPending.count,
      minDate,
      maxDate,
      vehicles: vehiclesList,
    },
    zaloText: lines.join('\n'),
  };
}
