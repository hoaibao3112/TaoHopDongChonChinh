import * as XLSX from 'xlsx';
import { classifyVehicle } from '../contract-deduction/rice-extractor';
import {
  findColumn,
  findHeaderRowIndex,
  normalizeHeader,
  normalizeMaLau,
  resolveRiceMonthKey,
  toDateKey,
  toNumberOrNull,
  toTrimmedString,
} from '../rice-recovery/vn-text';
import type { SheetAoaMap } from '../rice-recovery/types';
import type {
  MillingImportSummary,
  MillingTargetSheet,
  PendingRiceLotRow,
  PendingXayIncompleteRow,
} from './types';

function toCellValue(v: unknown): unknown {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const day = new Date(v.getTime() + 12 * 60 * 60 * 1000);
    const y = day.getFullYear();
    const m = String(day.getMonth() + 1).padStart(2, '0');
    const d = String(day.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return v;
}

/** Đọc sheet cần thiết từ file Excel (2 File Lúa & 2 File Xay) giữ nguyên các cột cần dùng để nhập liệu. */
export async function readMillingWorkbookSheets(
  fileOrBuffer: File | ArrayBuffer
): Promise<SheetAoaMap> {
  const buf =
    fileOrBuffer instanceof ArrayBuffer ? fileOrBuffer : await fileOrBuffer.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const out: SheetAoaMap = {};

  for (const name of wb.SheetNames) {
    const norm = normalizeHeader(name);
    if (
      norm === 'LUC 1' ||
      norm === 'LUC 2' ||
      norm === 'LUC NSX' ||
      norm.startsWith('LUA')
    ) {
      const ws = wb.Sheets[name];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        raw: true,
        defval: null,
      }) as unknown[][];
      out[name] = rows.map((r) => r.map(toCellValue));
    }
  }
  return out;
}

function findMasterSheet(sheets: SheetAoaMap | null | undefined, tokens: string[]): unknown[][] | null {
  if (!sheets) return null;
  const names = Object.keys(sheets);
  const byName = names.find((n) => tokens.every((t) => normalizeHeader(n).includes(t)));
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

function splitLots(raw: string): string[] {
  return (raw || '')
    .split(/\r?\n/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

function inferSheetFromHint(
  diemSay: string,
  xayM1: string | null,
  xayM2: string | null,
  xayNsx: string | null,
  sourceKind: 'fresh' | 'dry'
): MillingTargetSheet {
  if (xayNsx) return 'LUC_NSX';
  if (xayM2) return 'LUC_2';
  if (xayM1) return 'LUC_1';
  const norm = normalizeHeader(diemSay);
  if (norm.includes('NSX') || norm.includes('NONG SAN XANH')) return 'LUC_NSX';
  if (norm.includes('CO SO II') || norm.includes('CS 2') || norm.includes('CS2')) return 'LUC_2';
  if (sourceKind === 'dry' && norm.includes('NSX')) return 'LUC_NSX';
  return 'LUC_1';
}

interface ParsedRiceMaster {
  rows: PendingRiceLotRow[];
  byLot: Map<string, PendingRiceLotRow>;
  byMaLauGroup: Map<string, PendingRiceLotRow[]>;
}

function getMaLauGroupKey(item: Pick<PendingRiceLotRow, 'sourceKind' | 'maLau' | 'maLauMonthKey'>): string {
  if (!item.maLau || !item.maLauMonthKey) return '';
  return `${item.sourceKind}|${item.maLau}|${item.maLauMonthKey}`;
}

function parseRiceMasterRows(
  tuoiSheets: SheetAoaMap | null | undefined,
  khoSheets: SheetAoaMap | null | undefined
): ParsedRiceMaster {
  const out: PendingRiceLotRow[] = [];
  const byLot = new Map<string, PendingRiceLotRow>();
  const byMaLauGroup = new Map<string, PendingRiceLotRow[]>();

  const parseSheet = (rows: unknown[][] | null, sourceKind: 'fresh' | 'dry') => {
    if (!rows || rows.length < 2) return;
    const hdr = rows[0];
    const cLot = findColumn(hdr, ['MA', 'LO']);
    if (cLot === -1) return;

    const cDate = findColumn(hdr, ['NGAY', 'CAN']);
    const cMaLau = findColumn(hdr, ['MA', 'LAU']);
    const cSupplier =
      sourceKind === 'fresh'
        ? findColumn(hdr, ['KHACH', 'HANG'])
        : findColumn(hdr, ['NHA', 'CUNG', 'CAP']);
    const cVehicle = findColumn(hdr, ['PHUONG', 'TIEN'], ['TANG', 'BO', 'CHO']);
    const cVariety = findColumn(hdr, ['LOAI', 'LUA']);
    const cWeight =
      sourceKind === 'fresh'
        ? findColumn(hdr, ['SO', 'LUONG', 'KG'], ['TANG', 'BO', 'KHO'])
        : findColumn(hdr, ['SO', 'LUONG', 'LUA', 'KHO']);
    const cDryHint = findColumn(hdr, ['SO', 'LIEU', 'LUA', 'KHO', 'SAU', 'SAY']);
    const cDiemSay = findColumn(hdr, ['DIA', 'DIEM', 'SAY']);
    const cDoiNhap = findColumn(hdr, ['DOI', 'NHAP']);
    const cXay1 = findColumn(hdr, ['NGAY', 'XAY', 'MAY', '1']);
    const cXay2 = findColumn(hdr, ['NGAY', 'XAY', 'MAY', '2']);
    const cXayNsx = findColumn(hdr, ['NGAY', 'XAY', 'NSX']);
    const cXayDry = findColumn(hdr, ['NGAY', 'XAY']);

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const maLo = toTrimmedString(row[cLot]).toUpperCase();
      if (!maLo) continue;

      const supplier = cSupplier !== -1 ? toTrimmedString(row[cSupplier]).toUpperCase() : '';
      const vehicle = cVehicle !== -1 ? toTrimmedString(row[cVehicle]).toUpperCase() : '';
      const riceVariety = cVariety !== -1 ? toTrimmedString(row[cVariety]).toUpperCase() : '';
      const weightKg = cWeight !== -1 ? (toNumberOrNull(row[cWeight]) ?? 0) : 0;
      const ngayCanIso = cDate !== -1 ? toDateKey(row[cDate]) : null;
      if (weightKg <= 0 || supplier.includes('TONG CONG') || supplier.includes('TỔNG CỘNG')) {
        continue;
      }

      const maLau = cMaLau !== -1 ? normalizeMaLau(row[cMaLau]) : '';
      const maLauMonthKey = resolveRiceMonthKey(ngayCanIso, maLo);

      const dryWeightHintKg = cDryHint !== -1 ? toNumberOrNull(row[cDryHint]) : null;
      const diemSayRaw = cDiemSay !== -1 ? toTrimmedString(row[cDiemSay]) : '';
      const diemSay = diemSayRaw || (sourceKind === 'dry' ? 'Lúa Khô' : '');
      const doiNhap = cDoiNhap !== -1 ? toTrimmedString(row[cDoiNhap]) : '';

      const x1 = cXay1 !== -1 ? toDateKey(row[cXay1]) : null;
      const x2 = cXay2 !== -1 ? toDateKey(row[cXay2]) : null;
      const xNsx = cXayNsx !== -1 ? toDateKey(row[cXayNsx]) : null;
      const xDry = sourceKind === 'dry' && cXayDry !== -1 ? toDateKey(row[cXayDry]) : null;
      const suggestedXayDateIso = x1 || x2 || xNsx || xDry || null;

      const item: PendingRiceLotRow = {
        uid: `${sourceKind}-${r + 1}-${maLo}`,
        sourceKind,
        excelRowNumber: r + 1,
        ngayCanIso,
        supplier,
        vehicle,
        isVehicle: classifyVehicle(vehicle) === 'XE',
        riceVariety,
        maLo,
        maLau: maLau || undefined,
        maLauMonthKey: maLauMonthKey || undefined,
        weightKg,
        dryWeightHintKg,
        diemSay,
        doiNhap,
        suggestedTargetSheet: inferSheetFromHint(diemSay, x1, x2, xNsx, sourceKind),
        suggestedXayDateIso,
        xayStatus: 'not_in_xay',
      };

      out.push(item);
      if (!byLot.has(maLo)) byLot.set(maLo, item);
      const groupKey = getMaLauGroupKey(item);
      if (groupKey) {
        const list = byMaLauGroup.get(groupKey) || [];
        list.push(item);
        byMaLauGroup.set(groupKey, list);
      }
    }
  };

  parseSheet(findMasterSheet(khoSheets, ['LUA', 'KHO']), 'dry');
  parseSheet(findMasterSheet(tuoiSheets, ['LUA', 'TUOI']), 'fresh');
  return { rows: out, byLot, byMaLauGroup };
}

/**
 * Kết hợp dữ liệu từ 2 File Lúa (Tươi/Khô) và 2 File Xay (Lứt 1-2 & NSX):
 * - Đánh dấu rõ lô nào đang dở ở File Xay (lấy hết dữ liệu File Xay + điền bù từ File Lúa để người dùng nhập tiếp Gạo Sầy).
 * - Đánh dấu lô nào chưa vào File Xay (sẵn sàng cho chọn ghe hoặc gộp nhiều xe từ File Lúa).
 */
export function buildMillingImportSummary(input: {
  tuoiSheets?: SheetAoaMap | null;
  khoSheets?: SheetAoaMap | null;
  xayLucSheets?: SheetAoaMap | null;
  xayNsxSheets?: SheetAoaMap | null;
}): MillingImportSummary {
  const warnings: string[] = [];
  const rice = parseRiceMasterRows(input.tuoiSheets, input.khoSheets);

  const incompleteXayRows: PendingXayIncompleteRow[] = [];
  const lotToStatus = new Map<string, 'incomplete' | 'done'>();

  const sheetPlans: { sheets: SheetAoaMap | null | undefined; sheetName: string; target: MillingTargetSheet }[] = [
    { sheets: input.xayLucSheets, sheetName: 'LỨC 1', target: 'LUC_1' },
    { sheets: input.xayLucSheets, sheetName: 'LỨC 2', target: 'LUC_2' },
    { sheets: input.xayNsxSheets, sheetName: 'LỨC NSX', target: 'LUC_NSX' },
  ];

  for (const plan of sheetPlans) {
    if (!plan.sheets) continue;
    const actualName = Object.keys(plan.sheets).find(
      (n) => normalizeHeader(n) === normalizeHeader(plan.sheetName)
    );
    if (!actualName) continue;

    const rows = plan.sheets[actualName] ?? [];
    const headerIdx = findHeaderRowIndex(rows, [['MA', 'LO'], ['NGAY', 'THANG']], 10);
    if (headerIdx === -1) continue;
    const hdr = rows[headerIdx];

    const col = {
      ngayThang: findColumn(hdr, ['NGAY', 'THANG']),
      maXay: findColumn(hdr, ['MA', 'XAY']),
      doiNhap: findColumn(hdr, ['DOI', 'NHAP']),
      thoRang: findColumn(hdr, ['THO', 'RANG']),
      tenPt: findColumn(hdr, ['TEN', 'PHUONG', 'TIEN']),
      diemSay: findColumn(hdr, ['DIEM', 'SAY']),
      khachHang: findColumn(hdr, ['KHACH', 'HANG']),
      maHieu: findColumn(hdr, ['MA', 'HIEU']),
      loaiLua: findColumn(hdr, ['LOAI', 'LUA']),
      maLo: findColumn(hdr, ['MA', 'LO']),
      canDauVao: findColumn(hdr, ['CAN', 'DAU', 'VAO']),
      lkBon: findColumn(hdr, ['LUA', 'KHO', 'BON']),
      lkGhe: findColumn(hdr, ['LUA', 'KHO', 'GHE']),
      tongLk: findColumn(hdr, ['TONG', 'LUA', 'KHO']),
      gaoSay: findColumn(hdr, ['GAO', 'SAY'], ['BON', 'CHUA']),
      bonChua: findColumn(hdr, ['BON', 'CHUA']),
      vao: findColumn(hdr, ['VAO'], ['DAU']),
      bonChuyen: findColumn(hdr, ['BON', 'CHUYEN']),
      ngayChuyen: findColumn(hdr, ['NGAY', 'CHUYEN']),
      lau: findColumn(hdr, ['LAU'], ['MA']),
      thanhTien: findColumn(hdr, ['THANH', 'TIEN'], ['TANG', 'BO']),
      doAm: findColumn(hdr, ['DO', 'AM']),
      ngayXay: findColumn(hdr, ['NGAY', 'XAY']),
      bonLua: findColumn(hdr, ['BON', 'LUA']),
      maLau: findColumn(hdr, ['MA', 'LAU']),
      donGiaTb: findColumn(hdr, ['DON', 'GIA', 'TANG', 'BO']),
      ghiChu: findColumn(hdr, ['GHI', 'CHU']),
    };

    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const maLoRaw = col.maLo !== -1 ? toTrimmedString(row[col.maLo]) : '';
      if (!maLoRaw) continue;

      const lkBon = col.lkBon !== -1 ? (toNumberOrNull(row[col.lkBon]) ?? 0) : 0;
      const lkGhe = col.lkGhe !== -1 ? (toNumberOrNull(row[col.lkGhe]) ?? 0) : 0;
      const tongLkVal = col.tongLk !== -1 ? (toNumberOrNull(row[col.tongLk]) ?? 0) : lkBon + lkGhe;
      const gaoSayVal = col.gaoSay !== -1 ? (toNumberOrNull(row[col.gaoSay]) ?? 0) : 0;
      const ngayXayStr = col.ngayXay !== -1 ? toDateKey(row[col.ngayXay]) || '' : '';

      const isComplete = tongLkVal > 0 && gaoSayVal > 0;
      const statusToAssign: 'done' | 'incomplete' = isComplete ? 'done' : 'incomplete';
      const lotCodes = splitLots(maLoRaw);

      const markStatus = (code: string) => {
        const prev = lotToStatus.get(code);
        if (prev === 'done' && statusToAssign === 'incomplete') return;
        lotToStatus.set(code, statusToAssign);
      };

      // Lan truyền trạng thái sang toàn bộ lô anh em cùng MÃ LAU trong CÙNG THÁNG
      const linkedRiceMap = new Map<string, PendingRiceLotRow>();
      for (const l of lotCodes) {
        markStatus(l);
        const anchor = rice.byLot.get(l);
        if (!anchor) continue;
        linkedRiceMap.set(anchor.uid, anchor);
        const gk = getMaLauGroupKey(anchor);
        const siblings = gk ? rice.byMaLauGroup.get(gk) || [] : [];
        for (const sib of siblings) {
          markStatus(sib.maLo);
          linkedRiceMap.set(sib.uid, sib);
        }
      }

      if (isComplete) continue;

      const linkedRice = Array.from(linkedRiceMap.values());

      const dryHints = linkedRice
        .map((x) => x.dryWeightHintKg)
        .filter((v): v is number => v != null && v > 0);
      const dryWeightHintKg =
        dryHints.length > 0 ? dryHints.reduce((s, v) => s + v, 0) : null;

      const maXay = col.maXay !== -1 ? toTrimmedString(row[col.maXay]) : '';
      const missingFields: string[] = [];
      if (!maXay) missingFields.push('Mã Xay');
      if (tongLkVal <= 0) missingFields.push('Lúa Khô Bồn/Ghe');
      if (gaoSayVal <= 0) missingFields.push('Số Lượng Gạo Sầy');
      if (!ngayXayStr) missingFields.push('Ngày Xay');

      const diemSay =
        (col.diemSay !== -1 ? toTrimmedString(row[col.diemSay]) : '') ||
        linkedRice.map((x) => x.diemSay).find(Boolean) ||
        '';
      const doiNhap =
        (col.doiNhap !== -1 ? toTrimmedString(row[col.doiNhap]) : '') ||
        linkedRice.map((x) => x.doiNhap).find(Boolean) ||
        '';

      incompleteXayRows.push({
        uid: `${plan.target}-${r + 1}`,
        targetSheet: plan.target,
        excelRowNumber: r + 1,
        ngayThang: col.ngayThang !== -1 ? toDateKey(row[col.ngayThang]) || '' : '',
        maXay,
        doiNhap,
        thoRang: col.thoRang !== -1 ? toTrimmedString(row[col.thoRang]) : '',
        tenPhuongTien: col.tenPt !== -1 ? toTrimmedString(row[col.tenPt]) : '',
        diemSay,
        khachHang: col.khachHang !== -1 ? toTrimmedString(row[col.khachHang]) : '',
        maHieu: col.maHieu !== -1 ? toTrimmedString(row[col.maHieu]) : '',
        loaiLua: col.loaiLua !== -1 ? toTrimmedString(row[col.loaiLua]) : '',
        maLo: maLoRaw,
        canDauVaoKg: col.canDauVao !== -1 ? (toNumberOrNull(row[col.canDauVao]) ?? 0) : 0,
        luaKhoBonKg: lkBon,
        luaKhoGheKg: lkGhe,
        soLuongGaoSayKg: gaoSayVal,
        bonChuaGao: col.bonChua !== -1 ? toTrimmedString(row[col.bonChua]) : '',
        vao: col.vao !== -1 ? toTrimmedString(row[col.vao]) : '',
        bonChuyen: col.bonChuyen !== -1 ? toTrimmedString(row[col.bonChuyen]) : '',
        ngayChuyen: col.ngayChuyen !== -1 ? toDateKey(row[col.ngayChuyen]) || '' : '',
        lau: col.lau !== -1 ? toTrimmedString(row[col.lau]) : '',
        thanhTien: col.thanhTien !== -1 ? toTrimmedString(row[col.thanhTien]) : '',
        doAm: col.doAm !== -1 ? toTrimmedString(row[col.doAm]) : '',
        ngayXay: ngayXayStr,
        bonLua: col.bonLua !== -1 ? toTrimmedString(row[col.bonLua]) : '',
        maLau: col.maLau !== -1 ? toTrimmedString(row[col.maLau]) : '',
        donGiaTangBo: col.donGiaTb !== -1 ? toNumberOrNull(row[col.donGiaTb]) : null,
        ghiChu: col.ghiChu !== -1 ? toTrimmedString(row[col.ghiChu]) : '',
        dryWeightHintKg,
        missingFields,
      });
    }
  }

  for (const r of rice.rows) {
    const st = lotToStatus.get(r.maLo);
    if (st === 'done') r.xayStatus = 'done_in_xay';
    else if (st === 'incomplete') r.xayStatus = 'incomplete_in_xay';
  }

  // Sắp xếp mới nhất lên đầu để người dùng dễ thấy các lô vừa về / vừa xay
  rice.rows.sort((a, b) => (b.ngayCanIso || '').localeCompare(a.ngayCanIso || '') || b.excelRowNumber - a.excelRowNumber);
  incompleteXayRows.sort((a, b) => b.excelRowNumber - a.excelRowNumber);

  return {
    incompleteXayRows,
    riceLots: rice.rows,
    doneLotCodes: Array.from(lotToStatus.entries())
      .filter(([, s]) => s === 'done')
      .map(([k]) => k),
    warnings,
  };
}
