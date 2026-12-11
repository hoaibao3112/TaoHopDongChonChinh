import * as XLSX from 'xlsx';
import {
  findColumn,
  findHeaderRowIndex,
  normalizeHeader,
  toDateKey,
  toNumberOrNull,
  toTrimmedString,
  formatDmy,
} from './vn-text';
import { RecoveryReportInputBuffers, RecoveryReportResult, RecoveryRow, RecoverySummary } from './types';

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
  ngayXayKey: string | null;
}

function sheetToAoa(wb: XLSX.WorkBook, sheetName: string): AOA {
  const ws = wb.Sheets[sheetName];
  if (!ws) return [];
  return XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null }) as AOA;
}

function readWorkbook(buf: Buffer): XLSX.WorkBook {
  return XLSX.read(buf, { type: 'buffer', cellDates: true });
}

/**
 * Tìm sheet "nguồn gốc" (Lúa Khô / Lúa Tươi) phù hợp nhất trong workbook:
 * ưu tiên theo tên sheet khớp nameTokens, nếu không thì quét toàn bộ sheet
 * để tìm dòng có đủ cột "MÃ LÔ" + "NGÀY".
 */
function findBestMasterSheetRows(buf: Buffer, nameTokens: string[]): AOA | null {
  const wb = readWorkbook(buf);
  const byName = wb.SheetNames.find((n) => nameTokens.every((t) => normalizeHeader(n).includes(t)));
  const ordered = byName ? [byName, ...wb.SheetNames.filter((n) => n !== byName)] : wb.SheetNames;
  for (const name of ordered) {
    const rows = sheetToAoa(wb, name);
    const headerIdx = findHeaderRowIndex(rows, [['MA', 'LO'], ['NGAY']], 10);
    if (headerIdx !== -1 && rows.length - headerIdx > 1) {
      return rows.slice(headerIdx);
    }
  }
  return null;
}

/**
 * Dựng bảng tra cứu Mã Lô -> { KSC (nhân viên thu mua), Địa điểm cân }
 * từ file Lúa Khô (ưu tiên) và file Lúa Tươi (chỉ bổ sung các mã lô chưa có,
 * vì một số lô "ĐT8 Lần" / "Cơ Sở I" chỉ được ghi nhận bên file Lúa Tươi).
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
      map.set(lot, {
        ksc: colKsc !== -1 ? toTrimmedString(row[colKsc]) : '',
        nhaCungCap:
          colNcc !== -1 ? toTrimmedString(row[colNcc]) : colKhachHang !== -1 ? toTrimmedString(row[colKhachHang]) : '',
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
    ngayXay: findColumn(header, ['NGAY', 'XAY']),
  };

  const out: XaySheetRawRow[] = [];
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    const maLoRaw = col.maLo !== -1 ? row[col.maLo] : null;
    if (typeof maLoRaw !== 'string' || !maLoRaw.trim()) continue; // bỏ dòng tổng/dòng trống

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
      ngayXayKey: col.ngayXay !== -1 ? toDateKey(row[col.ngayXay]) : null,
    });
  }
  return out;
}

/**
 * Lọc & ghép dữ liệu "Thu Hồi Lúa Khô" theo ngày xay (mặc định là ngày hôm qua,
 * do màn hình truyền `targetDateKey` sang).
 *
 * Nguồn dữ liệu:
 *  - File "Xay Lúa 1,2": sheet 'LỨC 1' + 'LỨC 2' -> dữ liệu xay tại nhà máy Công ty.
 *  - File "Xay Nông Sản Xanh": sheet 'LỨC NSX' -> dữ liệu xay tại NSX TM.
 *  - File Lúa Khô / Lúa Tươi: chỉ dùng để tra KSC (Nhân viên thu mua) và Địa điểm cân theo Mã Lô,
 *    vì 2 cột này không có sẵn trong file xay.
 *
 * Thứ tự dòng kết quả giữ đúng thứ tự xuất hiện trong sheet gốc (LỨC 1 -> LỨC 2 -> LỨC NSX)
 * để khớp với cách sắp xếp trong bảng báo cáo thủ công hiện có.
 */
export function buildRecoveryReport(input: RecoveryReportInputBuffers): RecoveryReportResult {
  const missingFiles: string[] = [];
  if (!input.xayLucBuf && !input.xayNsxBuf) {
    missingFiles.push('Thiếu cả 2 file Xay (Lức 1,2 và NSX Xanh) nên không có dữ liệu để lọc.');
  }
  if (!input.khoBuf) missingFiles.push('Thiếu file Lúa Khô (dùng để tra KSC / địa điểm cân).');
  if (!input.tuoiBuf) missingFiles.push('Thiếu file Lúa Tươi (dùng để tra KSC / địa điểm cân cho các lô ĐT8 Lần / Cơ Sở I...).');

  const khoRows = input.khoBuf ? findBestMasterSheetRows(input.khoBuf, ['LUA', 'KHO']) : null;
  const tuoiRows = input.tuoiBuf ? findBestMasterSheetRows(input.tuoiBuf, ['LUA', 'TUOI']) : null;
  const lotLookup = buildLotLookup(khoRows, tuoiRows);

  const xayLucWb = input.xayLucBuf ? readWorkbook(input.xayLucBuf) : null;
  const xayNsxWb = input.xayNsxBuf ? readWorkbook(input.xayNsxBuf) : null;

  const sheetPlan: { wb: XLSX.WorkBook | null; wantName: string; label: RecoveryRow['sheetSource'] }[] = [
    { wb: xayLucWb, wantName: 'LỨC 1', label: 'LỨC 1' },
    { wb: xayLucWb, wantName: 'LỨC 2', label: 'LỨC 2' },
    { wb: xayNsxWb, wantName: 'LỨC NSX', label: 'LỨC NSX' },
  ];

  const rows: RecoveryRow[] = [];
  const notFoundLots = new Set<string>();

  for (const plan of sheetPlan) {
    if (!plan.wb) continue;
    const actualName = plan.wb.SheetNames.find((n) => normalizeHeader(n) === normalizeHeader(plan.wantName));
    if (!actualName) continue;
    const raw = sheetToAoa(plan.wb, actualName);
    const extracted = extractXaySheetRows(raw);

    for (const e of extracted) {
      // Cột 'Ngày Tháng' trong file Xay chính là ngày xay (không có cột 'Ngày Xay' riêng).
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
  // (Tỷ Lệ Thu Hồi Lúa Khô trọng số theo Tổng Lúa Khô; TL Thu Hồi Đầu Vào trọng số theo Cân Đầu Vào),
  // và Chênh Lệch tổng là tổng cộng số học (có thể âm).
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
