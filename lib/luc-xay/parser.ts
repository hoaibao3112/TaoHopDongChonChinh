import * as XLSX from 'xlsx';
import {
  DailyBreakdownRow,
  DailyMillingReport,
  LucMachineId,
  LucMillingRow,
  LucXayParsedResult,
  MachineSummary,
  MonthlyMillingReport,
  RiceTypeBreakdown,
} from './types';

const BALANCE_TOLERANCE_KG = 1.5;

const MACHINE_LABELS: Record<LucMachineId, string> = {
  luc_1: 'LỨC 1',
  luc_2: 'LỨC 2',
  luc_nsx: 'LỨC NSX',
};

function normalizeHeader(val: unknown): string {
  return String(val ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumber(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/\s+/g, '');
    if (!cleaned) return 0;
    // Handle Vietnamese/English number formats safely
    const num = Number(cleaned.replace(/,/g, ''));
    return Number.isFinite(num) ? num : 0;
  }
  return 0;
}

export function parseExcelDateToIso(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;

  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(val) * 86400000;
    const d = new Date(utcMs);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const yyyy = val.getUTCFullYear();
    const mm = String(val.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(val.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  const str = String(val).trim();
  if (!str) return null;

  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  const vnMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (vnMatch) {
    const [, d, m, rawY] = vnMatch;
    const y = rawY.length === 2 ? `20${rawY}` : rawY;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  return null;
}

interface SheetColumnMap {
  headerRowIdx: number;
  ngayThang: number;
  maXay: number;
  phuongTien: number;
  diemSay: number;
  loaiLua: number;
  luaKhoBon: number;
  luaKhoGhe: number;
  tongLuaKho: number;
  gaoSay: number;
  ngayXay: number;
  trauThu: number;
  ghiChu: number;
}

function detectColumnMap(rows: unknown[][]): SheetColumnMap | null {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const row = rows[r] || [];
    const normCells = row.map(normalizeHeader);
    const idxNgayXay = normCells.findIndex((c) => c === 'ngay xay' || c.startsWith('ngay xay'));
    const idxTongLK = normCells.findIndex((c) => c.includes('tong lua kho'));
    if (idxNgayXay === -1 || idxTongLK === -1) continue;

    return {
      headerRowIdx: r,
      ngayThang: normCells.findIndex((c) => c.includes('ngay thang')),
      maXay: normCells.findIndex((c) => c === 'ma xay'),
      phuongTien: normCells.findIndex((c) => c.includes('ten phuong tien')),
      diemSay: normCells.findIndex((c) => c.includes('diem say')),
      loaiLua: normCells.findIndex((c) => c.includes('loai lua')),
      luaKhoBon: normCells.findIndex((c) => c.includes('lua kho bon')),
      luaKhoGhe: normCells.findIndex((c) => c.includes('lua kho ghe')),
      tongLuaKho: idxTongLK,
      gaoSay: normCells.findIndex((c) => c.includes('so luong gao say')),
      ngayXay: idxNgayXay,
      trauThu: normCells.findIndex((c) => c.includes('tong thu trau')),
      ghiChu: normCells.findIndex((c) => c === 'ghi chu'),
    };
  }
  return null;
}

function parseMachineSheet(
  ws: XLSX.WorkSheet | undefined,
  machineId: LucMachineId
): LucMillingRow[] {
  if (!ws) return [];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
  const cols = detectColumnMap(rawRows);
  if (!cols) return [];

  const result: LucMillingRow[] = [];
  for (let r = cols.headerRowIdx + 1; r < rawRows.length; r++) {
    const row = rawRows[r] || [];
    const ngayXayIso = parseExcelDateToIso(row[cols.ngayXay]);
    if (!ngayXayIso) continue;

    const luaKhoBonKg = cols.luaKhoBon >= 0 ? parseNumber(row[cols.luaKhoBon]) : 0;
    const luaKhoGheKg = cols.luaKhoGhe >= 0 ? parseNumber(row[cols.luaKhoGhe]) : 0;
    const rawTongLuaKho = cols.tongLuaKho >= 0 ? parseNumber(row[cols.tongLuaKho]) : 0;
    const tongLuaKhoKg = rawTongLuaKho > 0 ? rawTongLuaKho : luaKhoBonKg + luaKhoGheKg;
    const gaoSayKg = cols.gaoSay >= 0 ? parseNumber(row[cols.gaoSay]) : 0;
    const trauThuKg = cols.trauThu >= 0 ? parseNumber(row[cols.trauThu]) : 0;

    // Skip empty template rows that only have a date
    if (tongLuaKhoKg === 0 && gaoSayKg === 0 && trauThuKg === 0) continue;

    const balanceDiffKg = gaoSayKg + trauThuKg - tongLuaKhoKg;
    const loaiLua = String(cols.loaiLua >= 0 ? row[cols.loaiLua] : '').trim() || 'Chưa phân loại';

    result.push({
      machineId,
      machineLabel: MACHINE_LABELS[machineId],
      rowIndex: r + 1,
      ngayXay: ngayXayIso,
      monthKey: ngayXayIso.slice(0, 7),
      ngayNhap: cols.ngayThang >= 0 ? parseExcelDateToIso(row[cols.ngayThang]) || undefined : undefined,
      maXay: cols.maXay >= 0 ? String(row[cols.maXay] ?? '').trim() || undefined : undefined,
      phuongTien: cols.phuongTien >= 0 ? String(row[cols.phuongTien] ?? '').trim() || undefined : undefined,
      diemSay: cols.diemSay >= 0 ? String(row[cols.diemSay] ?? '').trim() || undefined : undefined,
      loaiLua,
      luaKhoBonKg,
      luaKhoGheKg,
      tongLuaKhoKg,
      gaoSayKg,
      trauThuKg,
      balanceDiffKg,
      hasBalanceMismatch: Math.abs(balanceDiffKg) > BALANCE_TOLERANCE_KG,
      ghiChu: cols.ghiChu >= 0 ? String(row[cols.ghiChu] ?? '').trim() || undefined : undefined,
    });
  }

  return result;
}

function findSheetIgnoreCase(wb: XLSX.WorkBook, targetNames: string[]): XLSX.WorkSheet | undefined {
  for (const name of wb.SheetNames) {
    const norm = normalizeHeader(name);
    if (targetNames.some((t) => norm === normalizeHeader(t))) {
      return wb.Sheets[name];
    }
  }
  return undefined;
}

export interface ParseLucXayWorkbooksOptions {
  luc12Buffer?: ArrayBuffer | Uint8Array | Buffer | null;
  nsxBuffer?: ArrayBuffer | Uint8Array | Buffer | null;
}

export function parseLucXayWorkbooks({
  luc12Buffer,
  nsxBuffer,
}: ParseLucXayWorkbooksOptions): LucXayParsedResult {
  const allRows: LucMillingRow[] = [];
  let luc1Rows = 0;
  let luc2Rows = 0;
  let lucNsxRows = 0;

  if (luc12Buffer) {
    const wb1 = XLSX.read(luc12Buffer, { type: 'array' });
    const r1 = parseMachineSheet(findSheetIgnoreCase(wb1, ['LỨC 1', 'LUC 1']), 'luc_1');
    const r2 = parseMachineSheet(findSheetIgnoreCase(wb1, ['LỨC 2', 'LUC 2']), 'luc_2');
    luc1Rows = r1.length;
    luc2Rows = r2.length;
    allRows.push(...r1, ...r2);
  }

  if (nsxBuffer) {
    const wb2 = XLSX.read(nsxBuffer, { type: 'array' });
    const rNsx = parseMachineSheet(findSheetIgnoreCase(wb2, ['LỨC NSX', 'LUC NSX']), 'luc_nsx');
    lucNsxRows = rNsx.length;
    allRows.push(...rNsx);
  }

  allRows.sort((a, b) => a.ngayXay.localeCompare(b.ngayXay) || a.machineId.localeCompare(b.machineId));

  const monthSet = new Set<string>();
  const dateSet = new Set<string>();
  for (const row of allRows) {
    monthSet.add(row.monthKey);
    dateSet.add(row.ngayXay);
  }

  return {
    rows: allRows,
    availableMonths: Array.from(monthSet).sort((a, b) => b.localeCompare(a)),
    availableDates: Array.from(dateSet).sort((a, b) => b.localeCompare(a)),
    fileSummary: { luc1Rows, luc2Rows, lucNsxRows },
  };
}

function buildMachineSummary(
  machineId: LucMachineId | 'combined',
  machineLabel: string,
  rows: LucMillingRow[]
): MachineSummary {
  const riceMap = new Map<string, RiceTypeBreakdown>();
  let luaKhoBonKg = 0;
  let luaKhoGheKg = 0;
  let tongLuaKhoKg = 0;
  let gaoSayKg = 0;
  let trauThuKg = 0;
  let mismatchCount = 0;

  for (const r of rows) {
    luaKhoBonKg += r.luaKhoBonKg;
    luaKhoGheKg += r.luaKhoGheKg;
    tongLuaKhoKg += r.tongLuaKhoKg;
    gaoSayKg += r.gaoSayKg;
    trauThuKg += r.trauThuKg;
    if (r.hasBalanceMismatch) mismatchCount++;

    const key = r.loaiLua;
    const cur = riceMap.get(key) || {
      loaiLua: key,
      count: 0,
      luaKhoBonKg: 0,
      luaKhoGheKg: 0,
      tongLuaKhoKg: 0,
      gaoSayKg: 0,
      trauThuKg: 0,
      balanceDiffKg: 0,
    };
    cur.count += 1;
    cur.luaKhoBonKg += r.luaKhoBonKg;
    cur.luaKhoGheKg += r.luaKhoGheKg;
    cur.tongLuaKhoKg += r.tongLuaKhoKg;
    cur.gaoSayKg += r.gaoSayKg;
    cur.trauThuKg += r.trauThuKg;
    cur.balanceDiffKg += r.balanceDiffKg;
    riceMap.set(key, cur);
  }

  return {
    machineId,
    machineLabel,
    rowCount: rows.length,
    luaKhoBonKg,
    luaKhoGheKg,
    tongLuaKhoKg,
    gaoSayKg,
    trauThuKg,
    balanceDiffKg: gaoSayKg + trauThuKg - tongLuaKhoKg,
    mismatchCount,
    byRiceType: Array.from(riceMap.values()).sort((a, b) => b.tongLuaKhoKg - a.tongLuaKhoKg),
  };
}

export function aggregateDailyReport(allRows: LucMillingRow[], date: string): DailyMillingReport {
  const dayRows = allRows.filter((r) => r.ngayXay === date);
  const luc1 = dayRows.filter((r) => r.machineId === 'luc_1');
  const luc2 = dayRows.filter((r) => r.machineId === 'luc_2');
  const lucNsx = dayRows.filter((r) => r.machineId === 'luc_nsx');

  return {
    date,
    machines: {
      luc_1: buildMachineSummary('luc_1', 'LỨC 1', luc1),
      luc_2: buildMachineSummary('luc_2', 'LỨC 2', luc2),
      luc_nsx: buildMachineSummary('luc_nsx', 'LỨC NSX', lucNsx),
    },
    combined: buildMachineSummary('combined', 'TỔNG CỘNG 3 MÁY', dayRows),
    rows: dayRows,
  };
}

export function aggregateMonthlyReport(allRows: LucMillingRow[], monthKey: string): MonthlyMillingReport {
  const monthRows = allRows.filter((r) => r.monthKey === monthKey);
  const luc1 = monthRows.filter((r) => r.machineId === 'luc_1');
  const luc2 = monthRows.filter((r) => r.machineId === 'luc_2');
  const lucNsx = monthRows.filter((r) => r.machineId === 'luc_nsx');

  const dayMap = new Map<string, DailyBreakdownRow>();
  for (const r of monthRows) {
    const cur = dayMap.get(r.ngayXay) || {
      date: r.ngayXay,
      luc1Kg: 0,
      luc2Kg: 0,
      lucNsxKg: 0,
      luaKhoBonKg: 0,
      luaKhoGheKg: 0,
      tongLuaKhoKg: 0,
      gaoSayKg: 0,
      trauThuKg: 0,
      balanceDiffKg: 0,
      mismatchCount: 0,
    };
    if (r.machineId === 'luc_1') cur.luc1Kg += r.tongLuaKhoKg;
    else if (r.machineId === 'luc_2') cur.luc2Kg += r.tongLuaKhoKg;
    else cur.lucNsxKg += r.tongLuaKhoKg;
    cur.luaKhoBonKg += r.luaKhoBonKg;
    cur.luaKhoGheKg += r.luaKhoGheKg;
    cur.tongLuaKhoKg += r.tongLuaKhoKg;
    cur.gaoSayKg += r.gaoSayKg;
    cur.trauThuKg += r.trauThuKg;
    cur.balanceDiffKg += r.balanceDiffKg;
    if (r.hasBalanceMismatch) cur.mismatchCount += 1;
    dayMap.set(r.ngayXay, cur);
  }

  return {
    monthKey,
    machines: {
      luc_1: buildMachineSummary('luc_1', 'LỨC 1', luc1),
      luc_2: buildMachineSummary('luc_2', 'LỨC 2', luc2),
      luc_nsx: buildMachineSummary('luc_nsx', 'LỨC NSX', lucNsx),
    },
    combined: buildMachineSummary('combined', 'TỔNG CỘNG 3 MÁY', monthRows),
    dailyBreakdown: Array.from(dayMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    rows: monthRows,
  };
}
