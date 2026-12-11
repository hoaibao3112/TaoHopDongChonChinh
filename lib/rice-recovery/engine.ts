import {
  findColumn,
  findHeaderRowIndex,
  normalizeHeader,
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
  ksc: string;
  nhaCungCap: string;
  diaDiemCan: string;
}

interface XaySheetRawRow {
  ngayThang: string | null;
  tenPhuongTien: string;
  diemSay: string;
  nhaCungCap: string;
  loaiLua: string;
  maLo: string;
  tyLe1: number | null;
  tyLe2: number | null;
  chenhLech: number | null;
  canDauVao: number | null;
  tongLuaKho: number | null;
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
/**
 * Dựng bảng tra cứu Mã Lô -> { KSC, Nhà cung cấp, Địa điểm cân }
 * từ file Lúa Khô (ưu tiên) và file Lúa Tươi (chỉ bổ sung các mã chưa có).
 * Nhà cung cấp: file khô dùng cột "NHÀ CUNG CẤP"; file tươi dùng cột "KHÁCH HÀNG".
 */
function buildLotLookup(khoRows: AOA | null, tuoiRows: AOA | null): Map<string, LotInfo> {
  const map = new Map<string, LotInfo>();

  function ingest(rows: AOA | null) {
    if (!rows || !rows.length) return;
    const header = rows[0];
    const colLot = findColumn(header, ['MA', 'LO']);
    if (colLot === -1) return;
    let colKsc = findColumn(header, ['NHAN', 'VIEN', 'THU', 'MUA']);
    if (colKsc === -1) colKsc = findColumn(header, ['NHAN', 'VIEN']);
    const colDiaDiem = findColumn(header, ['DIA', 'DIEM', 'CAN']);
    const colNcc = findColumn(header, ['NHA', 'CUNG', 'CAP']);
    const colKhachHang = colNcc === -1 ? findColumn(header, ['KHACH', 'HANG']) : -1;

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const lotRaw = row[colLot];
      if (typeof lotRaw !== 'string' || !lotRaw.trim()) continue;
      const lot = lotRaw.trim().toUpperCase();
      if (map.has(lot)) continue; // giữ nguồn xuất hiện trước (ưu tiên Lúa Khô)
      const ncc =
        colNcc !== -1 ? row[colNcc] : colKhachHang !== -1 ? row[colKhachHang] : '';
      map.set(lot, {
        ksc: colKsc !== -1 ? toTrimmedString(row[colKsc]) : '',
        nhaCungCap: toTrimmedString(ncc),
        diaDiemCan: colDiaDiem !== -1 ? toTrimmedString(row[colDiaDiem]) : '',
      });
    }
  }

  ingest(khoRows);
  ingest(tuoiRows);
  return map;
}

/** Trích các dòng dữ liệu hợp lệ (có Mã Lô) từ 1 sheet xay (LỨC 1 / LỨC 2 / LỨC NSX). */
function extractXaySheetRows(rows: AOA): XaySheetRawRow[] {
  if (!rows.length) return [];
  const headerIdx = findHeaderRowIndex(rows, [['MA', 'LO'], ['NGAY', 'THANG']], 10);
  if (headerIdx === -1) return [];
  const header = rows[headerIdx];

  const col = {
    ngayThang: findColumn(header, ['NGAY', 'THANG']),
    tenPhuongTien: findColumn(header, ['TEN', 'PHUONG', 'TIEN']),
    diemSay: findColumn(header, ['DIEM', 'SAY']),
    nhaCungCap: findColumn(header, ['MA', 'HIEU']),
    loaiLua: findColumn(header, ['LOAI', 'LUA']),
    maLo: findColumn(header, ['MA', 'LO']),
    tyLe1: findColumn(header, ['TY', 'LE', 'THU', 'HOI'], ['HAO', 'HUT']),
    tyLe2: findColumn(header, ['THU', 'HOI', 'DAU', 'VAO']),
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
      tenPhuongTien: col.tenPhuongTien !== -1 ? toTrimmedString(row[col.tenPhuongTien]) : '',
      diemSay: col.diemSay !== -1 ? toTrimmedString(row[col.diemSay]) : '',
      nhaCungCap: col.nhaCungCap !== -1 ? toTrimmedString(row[col.nhaCungCap]) : '',
      loaiLua: col.loaiLua !== -1 ? toTrimmedString(row[col.loaiLua]) : '',
      maLo: maLoRaw.trim(),
      tyLe1: col.tyLe1 !== -1 ? toNumberOrNull(row[col.tyLe1]) : null,
      tyLe2: col.tyLe2 !== -1 ? toNumberOrNull(row[col.tyLe2]) : null,
      chenhLech: col.chenhLech !== -1 ? toNumberOrNull(row[col.chenhLech]) : null,
      canDauVao: col.canDauVao !== -1 ? toNumberOrNull(row[col.canDauVao]) : null,
      tongLuaKho: col.tongLuaKho !== -1 ? toNumberOrNull(row[col.tongLuaKho]) : null,
    });
  }
  return out;
}
/**
 * Lọc & ghép dữ liệu "Thu Hồi Lúa Khô" theo ngày xay (targetDateKey, mặc định là ngày hôm qua).
 *
 * Nguồn dữ liệu:
 *  - File "Xay Lúa 1,2": sheet 'LỨC 1' + 'LỨC 2' -> xay tại nhà máy Công ty.
 *  - File "Xay Nông Sản Xanh": sheet 'LỨC NSX' -> xay tại NSX TM.
 *  - File Lúa Khô / Lúa Tươi: chỉ dùng để tra KSC, Nhà cung cấp và Địa điểm cân theo Mã Lô.
 *
 * Lọc theo cột "Ngày Tháng" của file xay (không có cột "Ngày Xay" riêng).
 * Thứ tự dòng giữ đúng thứ tự xuất hiện trong sheet gốc (LỨC 1 -> LỨC 2 -> LỨC NSX).
 */
export function buildRecoveryReport(input: RecoveryReportInputSheets): RecoveryReportResult {
  const missingFiles: string[] = [];
  if (!input.xayLucSheets && !input.xayNsxSheets) {
    missingFiles.push('Thiếu cả 2 file Xay (Lức 1,2 và NSX Xanh) nên không có dữ liệu để lọc.');
  }
  if (!input.khoSheets) missingFiles.push('Thiếu file Lúa Khô (dùng để tra KSC / địa điểm cân).');
  if (!input.tuoiSheets) {
    missingFiles.push('Thiếu file Lúa Tươi (dùng để tra KSC / địa điểm cân cho các lô ĐT8 Lần / Cơ Sở I...).');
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
      if (!e.ngayThang || e.ngayThang !== input.targetDateKey) continue;

      const firstLot = e.maLo.split(/\r?\n/)[0]?.trim().toUpperCase() ?? '';
      const lotInfo = firstLot ? lotLookup.get(firstLot) : undefined;
      if (!lotInfo) notFoundLots.add(firstLot || e.maLo);

      rows.push({
        ksc: lotInfo?.ksc ?? '',
        ngayThang: e.ngayThang,
        tenPhuongTien: e.tenPhuongTien,
        diemSay: e.diemSay,
        nhaCungCap: lotInfo?.nhaCungCap || e.nhaCungCap,
        loaiLua: e.loaiLua,
        maLo: e.maLo,
        tyLeThuHoiLuaKho: e.tyLe1,
        tlThuHoiDauVao: e.tyLe2,
        chenhLech: e.chenhLech,
        diaDiemCan: lotInfo?.diaDiemCan ?? '',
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
    if (r.chenhLech != null) {
      sumChenhLech += r.chenhLech;
      hasChenhLech = true;
    }
  }

  const summary: RecoverySummary = {
    avgTyLeThuHoiLuaKho: sumTongLuaKho > 0 ? sumTyle1Weighted / sumTongLuaKho : null,
    avgTlThuHoiDauVao: sumCanDauVao > 0 ? sumTyle2Weighted / sumCanDauVao : null,
    totalChenhLech: hasChenhLech ? sumChenhLech : null,
    rowCount: rows.length,
    targetDateKey: input.targetDateKey,
    targetDateDmy: formatDmy(input.targetDateKey),
    notFoundLotCodes: Array.from(notFoundLots),
    missingFiles,
  };

  return { rows, summary };
}