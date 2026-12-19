import {
  findColumn,
  findHeaderRowIndex,
  normalizeHeader,
  normalizeMaLau,
  resolveRiceMonthKey,
  toDateKey,
  toNumberOrNull,
  toTrimmedString,
  formatDmy,
} from './vn-text';
import {
  RecoveryReportInputSheets,
  RecoveryReportResult,
  RecoveryRow,
  RecoverySummary,
  SheetAoaMap,
} from './types';

type AOA = unknown[][];

interface LotInfo {
  book: 'KHO' | 'TUOI';
  lotCode: string;
  maLau: string;
  monthKey: string;
  ksc: string;
  nhaCungCap: string;
  diaDiemCan: string;
  /** Các ngày xay của lô (cột "Ngày xay" bên Lúa Khô, "Ngày xay máy 1/2/NSX" bên Lúa Tươi), dạng yyyy-mm-dd. */
  xayDates: Set<string>;
}

interface XaySheetRawRow {
  ngayThang: string | null;
  ngayXay: string | null;
  tenPhuongTien: string;
  diemSay: string;
  nhaCungCap: string;
  loaiLua: string;
  maLo: string;
  tyLe1: number | null;
  tyLe2: number | null;
  haoHut: number | null; // % ngót sau sấy (vd 14.52 nghĩa là 14.52%)
  chenhLech: number | null;
  canDauVao: number | null;
  tongLuaKho: number | null;
}

function parseHaoHutPercent(raw: unknown): number | null {
  const n = toNumberOrNull(raw);
  if (n == null) return null;
  if (typeof raw === 'string' && raw.includes('%')) return n;
  // Trong Excel, cột Tỷ Lệ Hao Hụt Lúa Khô (%) lưu dạng thập phân 0..1 (vd 0.1452 -> 14.52%)
  return Math.abs(n) <= 1.5 ? n * 100 : n;
}

function findSheetName(sheets: SheetAoaMap, wantName: string): string | undefined {
  const want = normalizeHeader(wantName);
  return Object.keys(sheets).find((n) => normalizeHeader(n) === want);
}

/**
 * Tìm sheet "nguồn gốc" (Lúa Khô / Lúa Tươi) phù hợp nhất:
 * ưu tiên sheet có tên khớp nameTokens, nếu không thì quét toàn bộ sheet
 * để tìm dòng có đủ cột "MÃ LÔ" + "NGÀY".
 */
function findBestMasterSheetRows(sheets: SheetAoaMap | null | undefined, nameTokens: string[]): AOA | null {
  if (!sheets) return null;
  const names = Object.keys(sheets);
  const byName = names.find((n) => nameTokens.every((t) => normalizeHeader(n).includes(t)));
  const ordered = byName ? [byName, ...names.filter((n) => n !== byName)] : names;
  for (const name of ordered) {
    const rows = sheets[name] ?? [];
    const headerIdx = findHeaderRowIndex(rows, [['MA', 'LO'], ['NGAY']], 10);
    if (headerIdx !== -1 && rows.length - headerIdx > 1) {
      return rows.slice(headerIdx);
    }
  }
  return null;
}
/** Các cột "ngày xay" trong một sheet nguồn (Lúa Khô: 1 cột; Lúa Tươi: máy 1, máy 2, NSX). */
function findXayDateColumns(header: unknown[]): number[] {
  const out: number[] = [];
  header.forEach((cell, i) => {
    const n = normalizeHeader(cell);
    if (n.includes('NGAY') && n.includes('XAY')) out.push(i);
  });
  return out;
}

interface LotLookupBundle {
  map: Map<string, LotInfo>;
  byMaLauGroup: Map<string, LotInfo[]>;
}

/**
 * Dựng bảng tra cứu Mã Lô -> { KSC, Nhà cung cấp, Địa điểm cân, các ngày xay }
 * từ file Lúa Khô (ưu tiên) và file Lúa Tươi, kèm nhóm (sổ, Mã Lau, YYYY-MM)
 * để khi File Xay gom nhiều xe/ghe lên 1 dòng vẫn tra đủ thông tin các lô cùng Mã Lau trong tháng.
 */
function buildLotLookup(khoRows: AOA | null, tuoiRows: AOA | null): LotLookupBundle {
  const map = new Map<string, LotInfo>();
  const byMaLauGroup = new Map<string, LotInfo[]>();

  function ingest(rows: AOA | null, book: 'KHO' | 'TUOI') {
    if (!rows || !rows.length) return;
    const header = rows[0];
    const colLot = findColumn(header, ['MA', 'LO']);
    if (colLot === -1) return;
    let colKsc = findColumn(header, ['NHAN', 'VIEN', 'THU', 'MUA']);
    if (colKsc === -1) colKsc = findColumn(header, ['NHAN', 'VIEN']);
    const colDiaDiem = findColumn(header, ['DIA', 'DIEM', 'CAN']);
    const colNgayCan = findColumn(header, ['NGAY', 'CAN']);
    const colMaLau = findColumn(header, ['MA', 'LAU']);
    const colNcc = findColumn(header, ['NHA', 'CUNG', 'CAP']);
    const colKhachHang = colNcc === -1 ? findColumn(header, ['KHACH', 'HANG']) : -1;
    const xayCols = findXayDateColumns(header);

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const lotRaw = row[colLot];
      if (typeof lotRaw !== 'string' || !lotRaw.trim()) continue;
      const lot = lotRaw.trim().toUpperCase();
      const xayHere = xayCols
        .map((i) => toDateKey(row[i]))
        .filter((d): d is string => d !== null);

      const ngayCanIso = colNgayCan !== -1 ? toDateKey(row[colNgayCan]) : null;
      const maLau = colMaLau !== -1 ? normalizeMaLau(row[colMaLau]) : '';
      const monthKey = resolveRiceMonthKey(ngayCanIso, lot);

      const existing = map.get(lot);
      if (existing) {
        xayHere.forEach((d) => existing.xayDates.add(d));
        if (!existing.maLau && maLau) existing.maLau = maLau;
        if (!existing.monthKey && monthKey) existing.monthKey = monthKey;
        continue;
      }
      const ncc = colNcc !== -1 ? row[colNcc] : colKhachHang !== -1 ? row[colKhachHang] : '';
      const info: LotInfo = {
        book,
        lotCode: lot,
        maLau,
        monthKey,
        ksc: colKsc !== -1 ? toTrimmedString(row[colKsc]) : '',
        nhaCungCap: toTrimmedString(ncc),
        diaDiemCan: colDiaDiem !== -1 ? toTrimmedString(row[colDiaDiem]) : '',
        xayDates: new Set(xayHere),
      };
      map.set(lot, info);
      if (maLau && monthKey) {
        const gKey = `${book}|${maLau}|${monthKey}`;
        const list = byMaLauGroup.get(gKey) ?? [];
        list.push(info);
        byMaLauGroup.set(gKey, list);
      }
    }
  }

  // Lúa Khô được ưu tiên: ingest trước để thông tin KSC/NCC/địa điểm lấy từ đây.
  ingest(khoRows, 'KHO');
  ingest(tuoiRows, 'TUOI');
  return { map, byMaLauGroup };
}

function expandWithSameMonthMaLau(
  lotLookup: LotLookupBundle,
  lotCode: string
): LotInfo[] {
  const direct = lotLookup.map.get(lotCode);
  if (!direct) return [];
  if (!direct.maLau || !direct.monthKey) return [direct];
  const group = lotLookup.byMaLauGroup.get(`${direct.book}|${direct.maLau}|${direct.monthKey}`) ?? [];
  if (group.length <= 1) return [direct];
  return [direct, ...group.filter((g) => g.lotCode !== direct.lotCode)];
}

/** Trích các dòng dữ liệu hợp lệ (có Mã Lô) từ 1 sheet xay (LỨC 1 / LỨC 2 / LỨC NSX). */
function extractXaySheetRows(rows: AOA): XaySheetRawRow[] {
  if (!rows.length) return [];
  const headerIdx = findHeaderRowIndex(rows, [['MA', 'LO'], ['NGAY', 'THANG']], 10);
  if (headerIdx === -1) return [];
  const header = rows[headerIdx];

  const col = {
    ngayThang: findColumn(header, ['NGAY', 'THANG']),
    ngayXay: findColumn(header, ['NGAY', 'XAY']),
    tenPhuongTien: findColumn(header, ['TEN', 'PHUONG', 'TIEN']),
    diemSay: findColumn(header, ['DIEM', 'SAY']),
    nhaCungCap: findColumn(header, ['MA', 'HIEU']),
    loaiLua: findColumn(header, ['LOAI', 'LUA']),
    maLo: findColumn(header, ['MA', 'LO']),
    tyLe1: findColumn(header, ['TY', 'LE', 'THU', 'HOI'], ['HAO', 'HUT']),
    tyLe2: findColumn(header, ['THU', 'HOI', 'DAU', 'VAO']),
    haoHut: findColumn(header, ['HAO', 'HUT'], ['DU', 'KIEN']),
    chenhLech: findColumn(header, ['CHENH', 'LECH']),
    canDauVao: findColumn(header, ['CAN', 'DAU', 'VAO']),
    tongLuaKho: findColumn(header, ['TONG', 'LUA', 'KHO']),
  };

  const out: XaySheetRawRow[] = [];
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    const maLoRaw = col.maLo !== -1 ? row[col.maLo] : null;
    if (typeof maLoRaw !== 'string' || !maLoRaw.trim()) continue; // bỏ dòng tổng / dòng trống

    out.push({
      ngayThang: col.ngayThang !== -1 ? toDateKey(row[col.ngayThang]) : null,
      ngayXay: col.ngayXay !== -1 ? toDateKey(row[col.ngayXay]) : null,
      tenPhuongTien: col.tenPhuongTien !== -1 ? toTrimmedString(row[col.tenPhuongTien]) : '',
      diemSay: col.diemSay !== -1 ? toTrimmedString(row[col.diemSay]) : '',
      nhaCungCap: col.nhaCungCap !== -1 ? toTrimmedString(row[col.nhaCungCap]) : '',
      loaiLua: col.loaiLua !== -1 ? toTrimmedString(row[col.loaiLua]) : '',
      maLo: maLoRaw.trim(),
      tyLe1: col.tyLe1 !== -1 ? toNumberOrNull(row[col.tyLe1]) : null,
      tyLe2: col.tyLe2 !== -1 ? toNumberOrNull(row[col.tyLe2]) : null,
      haoHut: col.haoHut !== -1 ? parseHaoHutPercent(row[col.haoHut]) : null,
      chenhLech: col.chenhLech !== -1 ? toNumberOrNull(row[col.chenhLech]) : null,
      canDauVao: col.canDauVao !== -1 ? toNumberOrNull(row[col.canDauVao]) : null,
      tongLuaKho: col.tongLuaKho !== -1 ? toNumberOrNull(row[col.tongLuaKho]) : null,
    });
  }
  return out;
}

/** Tách ô Mã Lô (có thể nhiều lô, mỗi lô 1 dòng) thành danh sách mã lô chuẩn hoá. */
function splitLots(maLo: string): string[] {
  return maLo
    .split(/\r?\n/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

export interface RecoveryRowWithXayDate extends RecoveryRow {
  xayDate: string | null; // 'yyyy-mm-dd' khớp trong khoảng lọc (hoặc ngày xay đầu tiên của lô)
}

export interface RecoveryRangeInput {
  khoSheets?: SheetAoaMap | null;
  tuoiSheets?: SheetAoaMap | null;
  xayLucSheets?: SheetAoaMap | null;
  xayNsxSheets?: SheetAoaMap | null;
  dateFrom?: string | null; // 'yyyy-mm-dd' hoặc null = không giới hạn đầu
  dateTo?: string | null;   // 'yyyy-mm-dd' hoặc null = không giới hạn cuối
}

export interface RecoveryRangeResult {
  rows: RecoveryRowWithXayDate[];
  availableXayDates: string[];
  notFoundLotCodes: string[];
  missingFiles: string[];
}

function resolveXayRowInfos(
  lotLookup: LotLookupBundle,
  e: XaySheetRawRow,
  matchesDate: ((d: string) => boolean) | null,
  notFoundLots: Set<string>
): {
  matchedInfos: LotInfo[];
  kscJoined: string;
  diaDiemJoined: string;
  nhaCungCapJoined: string;
} | null {
  const lots = splitLots(e.maLo);
  if (lots.length === 0) return null;

  // Ưu tiên cột "Ngày Xay" ngay trên File Xay; nếu trống (hoặc file mẫu cũ) mới fallback qua cột Ngày xay bên File Lúa
  let matchedLots: string[];
  if (matchesDate) {
    if (e.ngayXay) {
      if (!matchesDate(e.ngayXay)) return null;
      matchedLots = lots;
    } else {
      matchedLots = lots.filter((l) => {
        for (const info of expandWithSameMonthMaLau(lotLookup, l)) {
          for (const d of info.xayDates) {
            if (matchesDate(d)) return true;
          }
        }
        return false;
      });
      if (matchedLots.length === 0) return null;
    }
  } else {
    matchedLots = lots;
  }

  const orderedLots = [
    ...matchedLots,
    ...lots.filter((l) => !matchedLots.includes(l)),
  ];
  const matchedInfoMap = new Map<string, LotInfo>();
  for (const l of orderedLots) {
    for (const info of expandWithSameMonthMaLau(lotLookup, l)) {
      if (!matchedInfoMap.has(info.lotCode)) {
        matchedInfoMap.set(info.lotCode, info);
      }
    }
  }
  const matchedInfos = Array.from(matchedInfoMap.values());

  const uniqueJoin = (values: string[]) =>
    Array.from(new Set(values.map((v) => v.trim()).filter(Boolean))).join('\n');

  const kscJoined = uniqueJoin(matchedInfos.map((info) => info.ksc));
  const diaDiemJoined = uniqueJoin(matchedInfos.map((info) => info.diaDiemCan));

  const lookupSuppliers = matchedInfos
    .map((info) => info.nhaCungCap.trim())
    .filter(Boolean);
  const xaySuppliers = e.nhaCungCap
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const nhaCungCapJoined =
    lookupSuppliers.length >= lots.length
      ? uniqueJoin(lookupSuppliers)
      : lookupSuppliers.length > 0
        ? uniqueJoin(
            xaySuppliers.length > lookupSuppliers.length
              ? [...lookupSuppliers, ...xaySuppliers.slice(lookupSuppliers.length)]
              : lookupSuppliers
          )
        : uniqueJoin(xaySuppliers);

  lots.filter((l) => !lotLookup.map.has(l)).forEach((l) => notFoundLots.add(l));

  return { matchedInfos, kscJoined, diaDiemJoined, nhaCungCapJoined };
}

/**
 * Trích xuất & ghép tất cả dòng thu hồi theo khoảng ngày xay [dateFrom, dateTo].
 * Nếu cả dateFrom và dateTo đều trống: lấy toàn bộ các dòng có Mã Lô hợp lệ trong 2 file Xay.
 */
export function extractRecoveryRowsInRange(input: RecoveryRangeInput): RecoveryRangeResult {
  const missingFiles: string[] = [];
  if (!input.xayLucSheets && !input.xayNsxSheets) {
    missingFiles.push('Thiếu cả 2 file Xay (Lức 1,2 và NSX Xanh) nên không có dữ liệu.');
  }
  if (!input.khoSheets) {
    missingFiles.push('Thiếu file Lúa Khô: các lô Lúa Khô có thể chưa đủ KCS/vùng cân/ngày xay.');
  }
  if (!input.tuoiSheets) {
    missingFiles.push('Thiếu file Lúa Tươi: các lô Lúa Tươi có thể chưa đủ KCS/vùng cân/ngày xay.');
  }

  const khoRows = findBestMasterSheetRows(input.khoSheets, ['LUA', 'KHO']);
  const tuoiRows = findBestMasterSheetRows(input.tuoiSheets, ['LUA', 'TUOI']);
  const lotLookup = buildLotLookup(khoRows, tuoiRows);

  const availableDatesSet = new Set<string>();
  for (const info of lotLookup.map.values()) {
    for (const d of info.xayDates) availableDatesSet.add(d);
  }

  const from = input.dateFrom?.trim() || null;
  const to = input.dateTo?.trim() || null;
  const hasDateFilter = Boolean(from || to);

  const inRange = (d: string) => {
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  };

  const sheetPlan: { sheets: SheetAoaMap | null | undefined; wantName: string; label: RecoveryRow['sheetSource'] }[] = [
    { sheets: input.xayLucSheets, wantName: 'LỨC 1', label: 'LỨC 1' },
    { sheets: input.xayLucSheets, wantName: 'LỨC 2', label: 'LỨC 2' },
    { sheets: input.xayNsxSheets, wantName: 'LỨC NSX', label: 'LỨC NSX' },
  ];

  const rows: RecoveryRowWithXayDate[] = [];
  const notFoundLots = new Set<string>();

  for (const plan of sheetPlan) {
    if (!plan.sheets) continue;
    const actualName = findSheetName(plan.sheets, plan.wantName);
    if (!actualName) continue;
    const extracted = extractXaySheetRows(plan.sheets[actualName] ?? []);

    for (const e of extracted) {
      if (e.ngayXay) availableDatesSet.add(e.ngayXay);
      const resolved = resolveXayRowInfos(
        lotLookup,
        e,
        hasDateFilter ? inRange : null,
        notFoundLots
      );
      if (!resolved) continue;

      let pickedXayDate: string | null =
        e.ngayXay && (!hasDateFilter || inRange(e.ngayXay)) ? e.ngayXay : null;
      if (!pickedXayDate) {
        for (const info of resolved.matchedInfos) {
          const sortedDates = Array.from(info.xayDates).sort();
          const found = hasDateFilter ? sortedDates.find(inRange) : sortedDates[0];
          if (found) {
            pickedXayDate = found;
            break;
          }
        }
      }

      rows.push({
        ksc: resolved.kscJoined,
        ngayThang: e.ngayThang,
        xayDate: pickedXayDate ?? e.ngayXay ?? e.ngayThang,
        tenPhuongTien: e.tenPhuongTien,
        diemSay: e.diemSay,
        nhaCungCap: resolved.nhaCungCapJoined || e.nhaCungCap,
        loaiLua: e.loaiLua,
        maLo: e.maLo,
        tyLeThuHoiLuaKho: e.tyLe1,
        tlThuHoiDauVao: e.tyLe2,
        tyLeNgotSauSay: e.haoHut,
        chenhLech: e.chenhLech,
        diaDiemCan: resolved.diaDiemJoined,
        sheetSource: plan.label,
        tongLuaKhoForWeight: e.tongLuaKho,
        canDauVaoForWeight: e.canDauVao,
      });
    }
  }

  return {
    rows,
    availableXayDates: Array.from(availableDatesSet).sort((a, b) => b.localeCompare(a)),
    notFoundLotCodes: Array.from(notFoundLots),
    missingFiles,
  };
}

/**
 * Lọc & ghép dữ liệu "Thu Hồi Lúa Khô" theo NGÀY XAY (targetDateKey, mặc định là ngày hôm qua).
 *
 * Nguồn dữ liệu:
 *  - File Lúa Khô: cột "Ngày xay" của từng Mã Lô  -> quyết định lô nào được xay trong ngày.
 *  - File Lúa Tươi: các cột "Ngày xay máy 1 / máy 2 / ở NSX" của từng Mã Lô -> như trên.
 *  - File "Xay Lúa 1,2" (sheet 'LỨC 1' + 'LỨC 2') và "Xay Nông Sản Xanh" (sheet 'LỨC NSX')
 *    -> cung cấp số liệu thu hồi của từng xe/ghe.
 *
 * Một dòng xay được giữ lại khi BẤT KỲ Mã Lô nào trong dòng đó có ngày xay = targetDateKey.
 * Cột "Ngày Tháng" của file xay chỉ để hiển thị (có thể là ngày trước đó, vd 8/12, 9/12 trong báo cáo 10/12).
 * Thứ tự dòng giữ đúng thứ tự trong sheet gốc (LỨC 1 -> LỨC 2 -> LỨC NSX).
 */
export function buildRecoveryReport(input: RecoveryReportInputSheets): RecoveryReportResult {
  const missingFiles: string[] = [];
  if (!input.xayLucSheets && !input.xayNsxSheets) {
    missingFiles.push('Thiếu cả 2 file Xay (Lức 1,2 và NSX Xanh) nên không có dữ liệu để lọc.');
  }
  if (!input.khoSheets) {
    missingFiles.push('Thiếu file Lúa Khô: không biết lô nào xay trong ngày nên các lô Lúa Khô sẽ không được lọc ra.');
  }
  if (!input.tuoiSheets) {
    missingFiles.push('Thiếu file Lúa Tươi: không biết lô nào xay trong ngày nên các lô Lúa Tươi (ĐT8 Lần / Cơ Sở I...) sẽ không được lọc ra.');
  }

  const khoRows = findBestMasterSheetRows(input.khoSheets, ['LUA', 'KHO']);
  const tuoiRows = findBestMasterSheetRows(input.tuoiSheets, ['LUA', 'TUOI']);
  const lotLookup = buildLotLookup(khoRows, tuoiRows);

  const sheetPlan: { sheets: SheetAoaMap | null | undefined; wantName: string; label: RecoveryRow['sheetSource'] }[] = [
    { sheets: input.xayLucSheets, wantName: 'LỨC 1', label: 'LỨC 1' },
    { sheets: input.xayLucSheets, wantName: 'LỨC 2', label: 'LỨC 2' },
    { sheets: input.xayNsxSheets, wantName: 'LỨC NSX', label: 'LỨC NSX' },
  ];

  const rows: RecoveryRow[] = [];
  const notFoundLots = new Set<string>();

  for (const plan of sheetPlan) {
    if (!plan.sheets) continue;
    const actualName = findSheetName(plan.sheets, plan.wantName);
    if (!actualName) continue;
    const extracted = extractXaySheetRows(plan.sheets[actualName] ?? []);

    for (const e of extracted) {
      const resolved = resolveXayRowInfos(
        lotLookup,
        e,
        (d) => d === input.targetDateKey,
        notFoundLots
      );
      if (!resolved) continue;

      rows.push({
        ksc: resolved.kscJoined,
        ngayThang: e.ngayThang,
        tenPhuongTien: e.tenPhuongTien,
        diemSay: e.diemSay,
        nhaCungCap: resolved.nhaCungCapJoined || e.nhaCungCap,
        loaiLua: e.loaiLua,
        maLo: e.maLo,
        tyLeThuHoiLuaKho: e.tyLe1,
        tlThuHoiDauVao: e.tyLe2,
        tyLeNgotSauSay: e.haoHut,
        chenhLech: e.chenhLech,
        diaDiemCan: resolved.diaDiemJoined,
        sheetSource: plan.label,
        tongLuaKhoForWeight: e.tongLuaKho,
        canDauVaoForWeight: e.canDauVao,
      });
    }
  }

  // Dòng tổng hợp đầu trang: trung bình CÓ TRỌNG SỐ theo đúng cách nhà máy đang tính
  // (Tỷ lệ thu hồi lúa khô trọng số theo Tổng Lúa Khô; TL thu hồi đầu vào trọng số theo Cân Đầu Vào),
  // còn Chênh lệch tổng là tổng cộng số học (có thể âm).
  let sumTongLuaKho = 0;
  let sumTyle1Weighted = 0;
  let sumCanDauVao = 0;
  let sumTyle2Weighted = 0;
  let sumHaoHutWeight = 0;
  let sumHaoHutWeighted = 0;
  let sumChenhLech = 0;
  let hasChenhLech = false;

  for (const r of rows) {
    if (r.tyLeThuHoiLuaKho != null && r.tongLuaKhoForWeight) {
      sumTyle1Weighted += r.tyLeThuHoiLuaKho * r.tongLuaKhoForWeight;
      sumTongLuaKho += r.tongLuaKhoForWeight;
    }
    if (r.tlThuHoiDauVao != null && r.canDauVaoForWeight) {
      sumTyle2Weighted += r.tlThuHoiDauVao * r.canDauVaoForWeight;
      sumCanDauVao += r.canDauVaoForWeight;
    }
    if (r.tyLeNgotSauSay != null && r.canDauVaoForWeight) {
      sumHaoHutWeighted += r.tyLeNgotSauSay * r.canDauVaoForWeight;
      sumHaoHutWeight += r.canDauVaoForWeight;
    }
    if (r.chenhLech != null) {
      sumChenhLech += r.chenhLech;
      hasChenhLech = true;
    }
  }

  const summary: RecoverySummary = {
    avgTyLeThuHoiLuaKho: sumTongLuaKho > 0 ? sumTyle1Weighted / sumTongLuaKho : null,
    avgTlThuHoiDauVao: sumCanDauVao > 0 ? sumTyle2Weighted / sumCanDauVao : null,
    avgTyLeNgotSauSay: sumHaoHutWeight > 0 ? sumHaoHutWeighted / sumHaoHutWeight : null,
    totalChenhLech: hasChenhLech ? sumChenhLech : null,
    rowCount: rows.length,
    targetDateKey: input.targetDateKey,
    targetDateDmy: formatDmy(input.targetDateKey),
    notFoundLotCodes: Array.from(notFoundLots),
    missingFiles,
  };

  return { rows, summary };
}
