import * as XLSX from 'xlsx';
import {
  normalizeAsciiHeader,
  normalizeHeader,
  normalizeText,
  normalizeVarietyName,
  parseExcelDateInfo,
  ParsedExcelDateInfo,
  sortMonthKeysDesc,
  toNumber,
} from './excel-utils';
import {
  KcsVsActualStat,
  LotTraceabilityItem,
  LucMillingAlertItem,
  LucMillingBatchDetail,
  LucMillingDailyPoint,
  LucMillingFacilityStat,
  LucMillingMachineStat,
  LucMillingVarietyStat,
  MillingOutputSummary,
  PipelineSummary,
} from './types';

export interface IntakeLotLinkSource {
  source: 'Lúa Tươi' | 'Lúa Khô';
  dateStr: string;
  monthKey: string;
  timestamp: number;
  lotCode: string;
  supplier: string;
  buyer: string;
  variety: string;
  facility: string;
  weightKg: number;
  afterDryingKg: number;
  totalCost: number;
  kcsTotalYield: number;
  milledDateStr: string;
}

interface ParsedLucRow {
  machineId: 'luc_1' | 'luc_2' | 'luc_nsx';
  machineLabel: 'LỨC 1' | 'LỨC 2' | 'LỨC NSX';
  intakeDateInfo: ParsedExcelDateInfo | null;
  millingDateInfo: ParsedExcelDateInfo | null;
  millingCode: string;
  vehicle: string;
  dryingPoint: string;
  supplierHint: string;
  variety: string;
  rawLotCode: string;
  lotCodes: string[];
  inputRawKg: number;
  dryFromSiloKg: number;
  dryFromBoatKg: number;
  totalDryMilledKg: number;
  brownRiceKg: number;
  huskKg: number;
  riceSilo: string;
  note: string;
  isMilled: boolean;
}

const MACHINE_ORDER: Array<{ id: 'luc_1' | 'luc_2' | 'luc_nsx'; label: 'LỨC 1' | 'LỨC 2' | 'LỨC NSX' }> = [
  { id: 'luc_1', label: 'LỨC 1' },
  { id: 'luc_2', label: 'LỨC 2' },
  { id: 'luc_nsx', label: 'LỨC NSX' },
];

function normalizeDryingPoint(raw: unknown): string {
  const up = normalizeHeader(raw);
  if (!up) return 'Chưa phân bổ';
  if (up.includes('LÚA KHÔ') || up.includes('LUA KHO')) return 'Lúa Khô (Mua Thẳng)';
  if (up.includes('CS 1') || up.includes('CƠ SỞ I') || up.includes('CS1')) return 'Cơ Sở I';
  if (up.includes('CS 2') || up.includes('CƠ SỞ II') || up.includes('CS2')) return 'Cơ Sở II';
  if (up.includes('NSX')) return 'NSX ĐTM';
  return normalizeText(raw);
}

function splitLotCodes(raw: unknown): string[] {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s || s === '-') return [];
  return Array.from(
    new Set(
      s
        .split(/[\r\n,;+\s/]+/)
        .map((c) => c.trim())
        .filter((c) => c.length >= 4)
    )
  );
}

interface LucSheetColMap {
  headerRowIdx: number;
  ngayThang: number;
  maXay: number;
  phuongTien: number;
  diemSay: number;
  maHieu: number;
  loaiLua: number;
  maLo: number;
  canDauVao: number;
  luaKhoBon: number;
  luaKhoGhe: number;
  tongLuaKho: number;
  gaoSay: number;
  bonGao: number;
  ngayXay: number;
  trauThu: number;
  ghiChu: number;
}

function detectLucColumns(rows: unknown[][]): LucSheetColMap | null {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const norm = (rows[r] || []).map(normalizeAsciiHeader);
    const idxNgayXay = norm.findIndex((c) => c === 'ngay xay' || c.startsWith('ngay xay'));
    const idxTongLK = norm.findIndex((c) => c.includes('tong lua kho'));
    if (idxNgayXay === -1 || idxTongLK === -1) continue;

    return {
      headerRowIdx: r,
      ngayThang: norm.findIndex((c) => c.includes('ngay thang')),
      maXay: norm.findIndex((c) => c === 'ma xay'),
      phuongTien: norm.findIndex((c) => c.includes('ten phuong tien')),
      diemSay: norm.findIndex((c) => c.includes('diem say')),
      maHieu: norm.findIndex((c) => c.includes('ma hieu')),
      loaiLua: norm.findIndex((c) => c.includes('loai lua')),
      maLo: norm.findIndex((c) => c === 'ma lo' || c.startsWith('ma lo')),
      canDauVao: norm.findIndex((c) => c.includes('can dau vao')),
      luaKhoBon: norm.findIndex((c) => c.includes('lua kho bon')),
      luaKhoGhe: norm.findIndex((c) => c.includes('lua kho ghe')),
      tongLuaKho: idxTongLK,
      gaoSay: norm.findIndex((c) => c.includes('so luong gao s')),
      bonGao: norm.findIndex((c) => c.includes('bon chua gao')),
      ngayXay: idxNgayXay,
      trauThu: norm.findIndex((c) => c.includes('tong thu trau')),
      ghiChu: norm.findIndex((c) => c === 'ghi chu'),
    };
  }
  return null;
}

function parseLucSheet(
  ws: XLSX.WorkSheet | undefined,
  machineId: 'luc_1' | 'luc_2' | 'luc_nsx',
  machineLabel: 'LỨC 1' | 'LỨC 2' | 'LỨC NSX'
): ParsedLucRow[] {
  if (!ws) return [];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
  const cols = detectLucColumns(rows);
  if (!cols) return [];

  const parsed: ParsedLucRow[] = [];
  for (let r = cols.headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const intakeDateInfo = cols.ngayThang >= 0 ? parseExcelDateInfo(row[cols.ngayThang]) : null;
    const millingDateInfo = parseExcelDateInfo(row[cols.ngayXay]);

    const inputRawKg = cols.canDauVao >= 0 ? toNumber(row[cols.canDauVao]) : 0;
    const dryFromSiloKg = cols.luaKhoBon >= 0 ? toNumber(row[cols.luaKhoBon]) : 0;
    const dryFromBoatKg = cols.luaKhoGhe >= 0 ? toNumber(row[cols.luaKhoGhe]) : 0;
    const rawTotalDry = cols.tongLuaKho >= 0 ? toNumber(row[cols.tongLuaKho]) : 0;
    const totalDryMilledKg = rawTotalDry > 0 ? rawTotalDry : dryFromSiloKg + dryFromBoatKg;
    const brownRiceKg = cols.gaoSay >= 0 ? toNumber(row[cols.gaoSay]) : 0;
    let huskKg = cols.trauThu >= 0 ? toNumber(row[cols.trauThu]) : 0;

    // Trên Excel công thức Trấu = Tổng lúa khô - Gạo sầy; nếu lô chưa xay (gaoSay == 0) thì giá trị trấu đang bằng tổng lúa khô -> phải đặt về 0
    if (brownRiceKg <= 0 && totalDryMilledKg > 0 && Math.abs(huskKg - totalDryMilledKg) < 1) {
      huskKg = 0;
    }

    const isMilled = Boolean(millingDateInfo) && (brownRiceKg > 0 || totalDryMilledKg > 0);
    const isWaiting = !millingDateInfo && Boolean(intakeDateInfo) && totalDryMilledKg > 0 && brownRiceKg <= 0;

    if (!isMilled && !isWaiting) continue;

    const rawLotCode = cols.maLo >= 0 ? normalizeText(row[cols.maLo]) : '';
    const lotCodes = splitLotCodes(cols.maLo >= 0 ? row[cols.maLo] : '');

    parsed.push({
      machineId,
      machineLabel,
      intakeDateInfo,
      millingDateInfo,
      millingCode: cols.maXay >= 0 ? normalizeText(row[cols.maXay]) : '',
      vehicle: cols.phuongTien >= 0 ? normalizeText(row[cols.phuongTien]) : '',
      dryingPoint: cols.diemSay >= 0 ? normalizeDryingPoint(row[cols.diemSay]) : 'Chưa phân bổ',
      supplierHint: cols.maHieu >= 0 ? normalizeText(row[cols.maHieu]) : '',
      variety: cols.loaiLua >= 0 ? normalizeVarietyName(row[cols.loaiLua]) : 'Chưa phân loại',
      rawLotCode,
      lotCodes,
      inputRawKg: inputRawKg > 0 ? inputRawKg : totalDryMilledKg,
      dryFromSiloKg,
      dryFromBoatKg,
      totalDryMilledKg,
      brownRiceKg,
      huskKg,
      riceSilo: cols.bonGao >= 0 ? normalizeText(row[cols.bonGao]) : '',
      note: cols.ghiChu >= 0 ? normalizeText(row[cols.ghiChu]) : '',
      isMilled,
    });
  }

  return parsed;
}

export function parseLuc12Workbook(data: Uint8Array): ParsedLucRow[] {
  const meta = XLSX.read(data, { type: 'array', bookSheets: true });
  const sheetLuc1 = meta.SheetNames.find((n) => normalizeAsciiHeader(n) === 'luc 1');
  const sheetLuc2 = meta.SheetNames.find((n) => normalizeAsciiHeader(n) === 'luc 2');
  const targets = [sheetLuc1, sheetLuc2].filter((s): s is string => Boolean(s));
  if (targets.length === 0) return [];

  const wb = XLSX.read(data, { type: 'array', sheets: targets });
  return [
    ...(sheetLuc1 ? parseLucSheet(wb.Sheets[sheetLuc1], 'luc_1', 'LỨC 1') : []),
    ...(sheetLuc2 ? parseLucSheet(wb.Sheets[sheetLuc2], 'luc_2', 'LỨC 2') : []),
  ];
}

export function parseLucNsxWorkbook(data: Uint8Array): ParsedLucRow[] {
  const meta = XLSX.read(data, { type: 'array', bookSheets: true });
  const sheetNsx =
    meta.SheetNames.find((n) => normalizeAsciiHeader(n).includes('luc nsx')) ||
    meta.SheetNames.find((n) => normalizeAsciiHeader(n).includes('xay nsx')) ||
    meta.SheetNames[0];
  if (!sheetNsx) return [];

  const wb = XLSX.read(data, { type: 'array', sheets: [sheetNsx] });
  return parseLucSheet(wb.Sheets[sheetNsx], 'luc_nsx', 'LỨC NSX');
}

export function collectMillingMonthKeys(rows: ParsedLucRow[]): string[] {
  const set = new Set<string>();
  for (const r of rows) {
    if (r.isMilled && r.millingDateInfo) {
      set.add(r.millingDateInfo.monthKey);
    }
  }
  return sortMonthKeysDesc(set);
}

function calcPer20(numeratorKg: number, denominatorKg: number): number {
  if (denominatorKg <= 0 || numeratorKg <= 0) return 0;
  return Number(((numeratorKg / denominatorKg) * 20).toFixed(2));
}

function calcPct(numerator: number, denominator: number, decimals = 2): number {
  if (denominator <= 0) return 0;
  return Number(((numerator / denominator) * 100).toFixed(decimals));
}

export function buildMillingAndPipelineStats(params: {
  luc12Rows: ParsedLucRow[];
  lucNsxRows: ParsedLucRow[];
  hasLuc12File: boolean;
  hasLucNsxFile: boolean;
  selectedMonth: string;
  intakeYears: Set<number>;
  allIntakeLots: IntakeLotLinkSource[];
  periodIntakeLots: IntakeLotLinkSource[];
  contractTotalKg: number;
  periodIntakeFreshKg: number;
  periodIntakeDryKg: number;
  periodAfterDryingTotalKg: number;
  periodTotalAllIntakeCost: number;
}): {
  millingOutput?: MillingOutputSummary;
  pipeline?: PipelineSummary;
  lotTraceability?: LotTraceabilityItem[];
} {
  const allRows = [...params.luc12Rows, ...params.lucNsxRows];
  if (allRows.length === 0 && !params.hasLuc12File && !params.hasLucNsxFile) {
    return {};
  }

  const availableMillingMonths = collectMillingMonthKeys(allRows);

  // Khi lọc ALL nhưng các file thu mua chỉ thuộc 1 năm (vd 2026), tránh cộng gộp dữ liệu lịch sử 2024/2025 còn sót trên đầu sheet Lức
  const shouldRestrictYear =
    params.selectedMonth === 'ALL' && params.intakeYears.size > 0;

  const matchesPeriod = (d: ParsedExcelDateInfo | null): boolean => {
    if (!d) return false;
    if (params.selectedMonth !== 'ALL') return d.monthKey === params.selectedMonth;
    if (shouldRestrictYear) {
      const year = Number(d.monthKey.split('/')[1]);
      return params.intakeYears.has(year);
    }
    return true;
  };

  const milledRows = allRows.filter((r) => r.isMilled && matchesPeriod(r.millingDateInfo));
  const waitingRows = allRows.filter((r) => !r.isMilled && matchesPeriod(r.intakeDateInfo));

  // Index tất cả lô thu mua theo Mã Lô (không giới hạn tháng để ghép được cả lô nhập cuối tháng trước xay tháng này)
  const intakeByCode = new Map<string, IntakeLotLinkSource[]>();
  for (const lot of params.allIntakeLots) {
    const code = lot.lotCode.trim().toUpperCase();
    if (!code || code === '-') continue;
    const arr = intakeByCode.get(code) || [];
    arr.push(lot);
    intakeByCode.set(code, arr);
  }

  // Index tất cả mẻ xay theo Mã Lô để phục vụ bảng Truy Xuất Mã Lô
  const millingByCode = new Map<string, ParsedLucRow[]>();
  for (const m of allRows) {
    for (const code of m.lotCodes) {
      const arr = millingByCode.get(code) || [];
      arr.push(m);
      millingByCode.set(code, arr);
    }
  }

  // 1. Thống kê theo từng máy (LỨC 1, LỨC 2, LỨC NSX)
  const byMachine: LucMillingMachineStat[] = MACHINE_ORDER.map(({ id, label }) => {
    const mRows = milledRows.filter((r) => r.machineId === id);
    const wRows = waitingRows.filter((r) => r.machineId === id);

    const inputRawKg = mRows.reduce((s, r) => s + r.inputRawKg, 0);
    const dryFromSiloKg = mRows.reduce((s, r) => s + r.dryFromSiloKg, 0);
    const dryFromBoatKg = mRows.reduce((s, r) => s + r.dryFromBoatKg, 0);
    const totalDryMilledKg = mRows.reduce((s, r) => s + r.totalDryMilledKg, 0);
    const brownRiceKg = mRows.reduce((s, r) => s + r.brownRiceKg, 0);
    const huskKg = mRows.reduce((s, r) => s + r.huskKg, 0);
    const waitingDryKg = wRows.reduce((s, r) => s + r.totalDryMilledKg, 0);

    return {
      machineId: id,
      machineLabel: label,
      batchCount: mRows.length,
      inputRawKg,
      dryFromSiloKg,
      dryFromBoatKg,
      totalDryMilledKg,
      brownRiceKg,
      huskKg,
      diffDryVsRawKg: totalDryMilledKg - inputRawKg,
      dryRecoveryPer20Kg: calcPer20(brownRiceKg, totalDryMilledKg),
      rawRecoveryPer20Kg: calcPer20(brownRiceKg, inputRawKg),
      huskPer20Kg: calcPer20(huskKg, totalDryMilledKg),
      brownRiceRatePct: calcPct(brownRiceKg, totalDryMilledKg),
      waitingDryKg,
      waitingLotsCount: wRows.length,
    };
  });

  // 2. Tổng hợp toàn bộ các mẻ xay
  const totalInputRawKg = milledRows.reduce((s, r) => s + r.inputRawKg, 0);
  const totalDryFromSiloKg = milledRows.reduce((s, r) => s + r.dryFromSiloKg, 0);
  const totalDryFromBoatKg = milledRows.reduce((s, r) => s + r.dryFromBoatKg, 0);
  const totalDryMilledKg = milledRows.reduce((s, r) => s + r.totalDryMilledKg, 0);
  const totalBrownRiceKg = milledRows.reduce((s, r) => s + r.brownRiceKg, 0);
  const totalHuskKg = milledRows.reduce((s, r) => s + r.huskKg, 0);
  const totalWaitingDryKg = waitingRows.reduce((s, r) => s + r.totalDryMilledKg, 0);

  // 3. Theo giống lúa, theo Điểm Sấy, theo Ngày Xay
  const varietyAcc = new Map<
    string,
    { batches: number; inputRawKg: number; totalDryMilledKg: number; brownRiceKg: number; huskKg: number }
  >();
  const dryingAcc = new Map<
    string,
    { batches: number; inputRawKg: number; totalDryMilledKg: number; brownRiceKg: number; huskKg: number }
  >();
  const dailyAcc = new Map<string, LucMillingDailyPoint>();

  // Đối chiếu KCS dự kiến vs Xay thực tế + giá thành trên các lô khớp Mã Lô
  const kcsVsActualAcc = new Map<
    string,
    {
      matchedLots: number;
      totalRawInputKg: number;
      totalDryMilledKg: number;
      actualBrownRiceKg: number;
      weightedKcsSum: number;
      weightedKcsKg: number;
    }
  >();

  let matchedBatchCount = 0;
  let matchedIntakeRawKg = 0;
  let matchedBrownRiceKg = 0;
  let matchedTotalCost = 0;

  const alerts: LucMillingAlertItem[] = [];
  const batchDetails: LucMillingBatchDetail[] = [];

  for (const r of milledRows) {
    // Variety
    const va = varietyAcc.get(r.variety) || {
      batches: 0,
      inputRawKg: 0,
      totalDryMilledKg: 0,
      brownRiceKg: 0,
      huskKg: 0,
    };
    va.batches += 1;
    va.inputRawKg += r.inputRawKg;
    va.totalDryMilledKg += r.totalDryMilledKg;
    va.brownRiceKg += r.brownRiceKg;
    va.huskKg += r.huskKg;
    varietyAcc.set(r.variety, va);

    // Drying point
    const da = dryingAcc.get(r.dryingPoint) || {
      batches: 0,
      inputRawKg: 0,
      totalDryMilledKg: 0,
      brownRiceKg: 0,
      huskKg: 0,
    };
    da.batches += 1;
    da.inputRawKg += r.inputRawKg;
    da.totalDryMilledKg += r.totalDryMilledKg;
    da.brownRiceKg += r.brownRiceKg;
    da.huskKg += r.huskKg;
    dryingAcc.set(r.dryingPoint, da);

    // Daily trend
    if (r.millingDateInfo) {
      const existing = dailyAcc.get(r.millingDateInfo.dateStr) || {
        date: r.millingDateInfo.dateStr,
        dayOfMonth: r.millingDateInfo.day,
        totalDryMilledKg: 0,
        brownRiceKg: 0,
        huskKg: 0,
        dryRecoveryPer20Kg: 0,
        batches: 0,
      };
      existing.totalDryMilledKg += r.totalDryMilledKg;
      existing.brownRiceKg += r.brownRiceKg;
      existing.huskKg += r.huskKg;
      existing.batches += 1;
      existing.dryRecoveryPer20Kg = calcPer20(existing.brownRiceKg, existing.totalDryMilledKg);
      dailyAcc.set(r.millingDateInfo.dateStr, existing);
    }

    const dryRec = calcPer20(r.brownRiceKg, r.totalDryMilledKg);
    const rawRec = calcPer20(r.brownRiceKg, r.inputRawKg);

    // Alerts
    const reasons: string[] = [];
    if (r.totalDryMilledKg > 0 && dryRec > 0 && dryRec < 14.0) {
      reasons.push(`Thu hồi lúa khô thấp (${dryRec} kg/20)`);
    }
    if (r.inputRawKg > 0 && r.totalDryMilledKg > 0) {
      const dryLossPct = ((r.inputRawKg - r.totalDryMilledKg) / r.inputRawKg) * 100;
      if (dryLossPct > 22) {
        reasons.push(`Hao hụt từ đầu vào cao (${dryLossPct.toFixed(1)}%)`);
      }
    }
    if (r.brownRiceKg > 0 && r.huskKg > 0 && r.totalDryMilledKg > 0) {
      const balanceDiff = Math.abs(r.brownRiceKg + r.huskKg - r.totalDryMilledKg);
      if (balanceDiff > Math.max(500, r.totalDryMilledKg * 0.03)) {
        reasons.push(`Lệch cân Gạo + Trấu vs Lúa khô (${Math.round(balanceDiff).toLocaleString('vi-VN')} kg)`);
      }
    }
    if (reasons.length > 0) {
      alerts.push({
        machineLabel: r.machineLabel,
        millingDate: r.millingDateInfo?.dateStr || '-',
        millingCode: r.millingCode || '-',
        lotCode: r.rawLotCode || '-',
        variety: r.variety,
        dryingPoint: r.dryingPoint,
        inputRawKg: r.inputRawKg,
        totalDryMilledKg: r.totalDryMilledKg,
        brownRiceKg: r.brownRiceKg,
        huskKg: r.huskKg,
        dryRecoveryPer20Kg: dryRec,
        rawRecoveryPer20Kg: rawRec,
        alertReason: reasons.join(' • '),
      });
    }

    batchDetails.push({
      machineLabel: r.machineLabel,
      intakeDate: r.intakeDateInfo?.dateStr || '-',
      millingDate: r.millingDateInfo?.dateStr || '-',
      millingCode: r.millingCode || '-',
      lotCode: r.rawLotCode || '-',
      dryingPoint: r.dryingPoint,
      supplierHint: r.supplierHint || '-',
      vehicle: r.vehicle || '-',
      variety: r.variety,
      inputRawKg: r.inputRawKg,
      totalDryMilledKg: r.totalDryMilledKg,
      brownRiceKg: r.brownRiceKg,
      huskKg: r.huskKg,
      dryRecoveryPer20Kg: dryRec,
      rawRecoveryPer20Kg: rawRec,
      riceSilo: r.riceSilo || '-',
    });

    // Cross-match Mã Lô với file Lúa Tươi & Khô để đối chiếu KCS + tính giá thành thực tế gạo sầy
    if (r.lotCodes.length > 0 && r.brownRiceKg > 0) {
      const matchedIntakes: IntakeLotLinkSource[] = [];
      for (const code of r.lotCodes) {
        const list = intakeByCode.get(code);
        if (list) matchedIntakes.push(...list);
      }

      if (matchedIntakes.length > 0) {
        const batchIntakeKg = matchedIntakes.reduce((s, it) => s + it.weightKg, 0);
        const batchIntakeCost = matchedIntakes.reduce((s, it) => s + it.totalCost, 0);
        if (batchIntakeCost > 0) {
          matchedBatchCount += 1;
          matchedIntakeRawKg += batchIntakeKg;
          matchedBrownRiceKg += r.brownRiceKg;
          matchedTotalCost += batchIntakeCost;
        }

        // KCS dự kiến có trọng số trên các lô khớp
        const kcsLots = matchedIntakes.filter((it) => it.kcsTotalYield > 0);
        if (kcsLots.length > 0) {
          const kv = kcsVsActualAcc.get(r.variety) || {
            matchedLots: 0,
            totalRawInputKg: 0,
            totalDryMilledKg: 0,
            actualBrownRiceKg: 0,
            weightedKcsSum: 0,
            weightedKcsKg: 0,
          };
          kv.matchedLots += 1;
          kv.totalRawInputKg += r.inputRawKg;
          kv.totalDryMilledKg += r.totalDryMilledKg;
          kv.actualBrownRiceKg += r.brownRiceKg;
          for (const kl of kcsLots) {
            kv.weightedKcsSum += kl.kcsTotalYield * kl.weightKg;
            kv.weightedKcsKg += kl.weightKg;
          }
          kcsVsActualAcc.set(r.variety, kv);
        }
      }
    }
  }

  const byVariety: LucMillingVarietyStat[] = Array.from(varietyAcc.entries())
    .map(([variety, v]) => ({
      variety,
      batchCount: v.batches,
      inputRawKg: v.inputRawKg,
      totalDryMilledKg: v.totalDryMilledKg,
      brownRiceKg: v.brownRiceKg,
      huskKg: v.huskKg,
      dryRecoveryPer20Kg: calcPer20(v.brownRiceKg, v.totalDryMilledKg),
      rawRecoveryPer20Kg: calcPer20(v.brownRiceKg, v.inputRawKg),
      huskPer20Kg: calcPer20(v.huskKg, v.totalDryMilledKg),
      brownRiceRatePct: calcPct(v.brownRiceKg, v.totalDryMilledKg),
      sharePercent: calcPct(v.brownRiceKg, totalBrownRiceKg, 1),
    }))
    .sort((a, b) => b.brownRiceKg - a.brownRiceKg);

  const byDryingPoint: LucMillingFacilityStat[] = Array.from(dryingAcc.entries())
    .map(([dryingPoint, v]) => ({
      dryingPoint,
      batchCount: v.batches,
      inputRawKg: v.inputRawKg,
      totalDryMilledKg: v.totalDryMilledKg,
      brownRiceKg: v.brownRiceKg,
      huskKg: v.huskKg,
      dryingLossPct: calcPct(v.inputRawKg - v.totalDryMilledKg, v.inputRawKg, 2),
      dryRecoveryPer20Kg: calcPer20(v.brownRiceKg, v.totalDryMilledKg),
      rawRecoveryPer20Kg: calcPer20(v.brownRiceKg, v.inputRawKg),
    }))
    .sort((a, b) => b.brownRiceKg - a.brownRiceKg);

  const dailyTrend = Array.from(dailyAcc.values()).sort((a, b) => {
    const [da, ma, ya] = a.date.split('/').map(Number);
    const [db, mb, yb] = b.date.split('/').map(Number);
    return Date.UTC(ya, ma - 1, da) - Date.UTC(yb, mb - 1, db);
  });

  const kcsVsActual: KcsVsActualStat[] = Array.from(kcsVsActualAcc.entries())
    .map(([variety, v]) => {
      const avgKcs =
        v.weightedKcsKg > 0 ? Number((v.weightedKcsSum / v.weightedKcsKg).toFixed(2)) : 0;
      const actualRaw = calcPer20(v.actualBrownRiceKg, v.totalRawInputKg);
      const actualDry = calcPer20(v.actualBrownRiceKg, v.totalDryMilledKg);
      return {
        variety,
        matchedLots: v.matchedLots,
        totalRawInputKg: v.totalRawInputKg,
        totalDryMilledKg: v.totalDryMilledKg,
        actualBrownRiceKg: v.actualBrownRiceKg,
        avgKcsPredictedPer20Kg: avgKcs,
        actualRawRecoveryPer20Kg: actualRaw,
        actualDryRecoveryPer20Kg: actualDry,
        variancePer20Kg: Number((actualRaw - avgKcs).toFixed(2)),
      };
    })
    .sort((a, b) => b.actualBrownRiceKg - a.actualBrownRiceKg);

  // Giá thành bình quân / kg gạo sầy: ưu tiên trên các lô khớp chính xác chi phí -> fallback tỷ lệ chi phí/kg đầu vào trong kỳ
  const periodIntakeRawKg = params.periodIntakeFreshKg + params.periodIntakeDryKg;
  const fallbackRawUnitCost =
    periodIntakeRawKg > 0 ? params.periodTotalAllIntakeCost / periodIntakeRawKg : 0;
  const matchedBrownRiceCostPerKg =
    matchedBrownRiceKg > 0 ? Math.round(matchedTotalCost / matchedBrownRiceKg) : 0;
  const avgRawRecoveryPer20Kg = calcPer20(totalBrownRiceKg, totalInputRawKg);
  const estimatedBrownRiceUnitCostPerKg =
    matchedBrownRiceCostPerKg > 0
      ? matchedBrownRiceCostPerKg
      : totalBrownRiceKg > 0 && fallbackRawUnitCost > 0 && avgRawRecoveryPer20Kg > 0
        ? Math.round(fallbackRawUnitCost * (20 / avgRawRecoveryPer20Kg))
        : 0;

  // Sắp xếp các mẻ gần đây mới nhất lên đầu
  const recentBatches = [...batchDetails]
    .sort((a, b) => {
      const toTs = (s: string) => {
        const [d, m, y] = s.split('/').map(Number);
        return y && m && d ? Date.UTC(y, m - 1, d) : 0;
      };
      return toTs(b.millingDate) - toTs(a.millingDate);
    })
    .slice(0, 150);

  const millingOutput: MillingOutputSummary = {
    hasLuc12File: params.hasLuc12File,
    hasLucNsxFile: params.hasLucNsxFile,
    availableMillingMonths,
    totalBatches: milledRows.length,
    totalInputRawKg,
    totalDryFromSiloKg,
    totalDryFromBoatKg,
    totalDryMilledKg,
    totalBrownRiceKg,
    totalHuskKg,
    totalWaitingDryKg,
    totalWaitingLots: waitingRows.length,
    avgDryRecoveryPer20Kg: calcPer20(totalBrownRiceKg, totalDryMilledKg),
    avgRawRecoveryPer20Kg,
    avgHuskPer20Kg: calcPer20(totalHuskKg, totalDryMilledKg),
    brownRiceRatePct: calcPct(totalBrownRiceKg, totalDryMilledKg),
    estimatedBrownRiceUnitCostPerKg,
    byMachine,
    byVariety,
    byDryingPoint,
    dailyTrend,
    kcsVsActual,
    alerts: alerts.slice(0, 100),
    recentBatches,
  };

  // 4. Pipeline trọn quy trình (End-to-End) & Truy xuất theo Mã Lô
  const pipeline: PipelineSummary = {
    contractTotalKg: params.contractTotalKg,
    intakeFreshKg: params.periodIntakeFreshKg,
    intakeDryKg: params.periodIntakeDryKg,
    intakeTotalRawKg: periodIntakeRawKg,
    afterDryingTotalKg: params.periodAfterDryingTotalKg,
    milledDryKg: totalDryMilledKg,
    waitingMillDryKg: totalWaitingDryKg,
    brownRiceOutputKg: totalBrownRiceKg,
    huskOutputKg: totalHuskKg,
    overallBrownRiceYieldPct: calcPct(totalBrownRiceKg, totalDryMilledKg),
    overallRawToBrownPct: calcPct(totalBrownRiceKg, totalInputRawKg),
    matchedBatchCount,
    matchedIntakeRawKg,
    matchedBrownRiceKg,
    matchedBrownRiceCostPerKg,
  };

  // Xây dựng bảng Truy Xuất Mã Lô cho kỳ chọn (ưu tiên các lô nhập trong kỳ + các mẻ xay trong kỳ chưa có trong file nhập)
  const lotTraceability: LotTraceabilityItem[] = [];
  const seenLotCodes = new Set<string>();

  for (const lot of params.periodIntakeLots) {
    const code = lot.lotCode.trim().toUpperCase();
    if (!code || code === '-') continue;
    seenLotCodes.add(code);

    const linkedMills = millingByCode.get(code) || [];
    const milledLinked = linkedMills.filter((m) => m.isMilled);
    const waitingLinked = linkedMills.filter((m) => !m.isMilled);

    if (milledLinked.length > 0) {
      // Nếu 1 mẻ gộp nhiều Mã Lô, chia tỷ lệ gạo sầy theo phần trăm đóng góp đầu vào của lô để không thổi phồng khi xem từng lô
      let milledDryKg = 0;
      let brownRiceKg = 0;
      let huskKg = 0;
      for (const m of milledLinked) {
        const shareFactor =
          m.lotCodes.length > 1 && m.inputRawKg > 0 && lot.weightKg > 0
            ? Math.min(1, lot.weightKg / m.inputRawKg)
            : 1;
        milledDryKg += m.totalDryMilledKg * shareFactor;
        brownRiceKg += m.brownRiceKg * shareFactor;
        huskKg += m.huskKg * shareFactor;
      }

      const machines = Array.from(new Set(milledLinked.map((m) => m.machineLabel))).join(', ');
      const millingDates = Array.from(
        new Set(milledLinked.map((m) => m.millingDateInfo?.dateStr).filter(Boolean))
      ).join(', ');
      const millingCodes = Array.from(
        new Set(milledLinked.map((m) => m.millingCode).filter(Boolean))
      ).join(', ');
      const silos = Array.from(
        new Set(milledLinked.map((m) => m.riceSilo).filter(Boolean))
      ).join(', ');

      lotTraceability.push({
        lotCode: lot.lotCode,
        source: lot.source,
        intakeDate: lot.dateStr,
        supplier: lot.supplier,
        buyer: lot.buyer,
        variety: lot.variety,
        dryingFacility: lot.facility,
        intakeRawKg: lot.weightKg,
        totalIntakeCost: lot.totalCost,
        afterDryingKg: lot.afterDryingKg,
        kcsPredictedPer20Kg: lot.kcsTotalYield,
        millingMachine: machines,
        millingDate: millingDates || lot.milledDateStr || '-',
        millingCode: millingCodes || '-',
        milledDryKg: Math.round(milledDryKg),
        brownRiceKg: Math.round(brownRiceKg),
        huskKg: Math.round(huskKg),
        dryRecoveryPer20Kg: calcPer20(brownRiceKg, milledDryKg),
        rawRecoveryPer20Kg: calcPer20(brownRiceKg, lot.weightKg),
        riceSilo: silos || '-',
        brownRiceCostPerKg: brownRiceKg > 0 ? Math.round(lot.totalCost / brownRiceKg) : 0,
        status: 'Đã ra gạo sầy',
      });
    } else if (waitingLinked.length > 0) {
      const machines = Array.from(new Set(waitingLinked.map((m) => m.machineLabel))).join(', ');
      const waitingKg = waitingLinked.reduce((s, m) => s + m.totalDryMilledKg, 0);
      lotTraceability.push({
        lotCode: lot.lotCode,
        source: lot.source,
        intakeDate: lot.dateStr,
        supplier: lot.supplier,
        buyer: lot.buyer,
        variety: lot.variety,
        dryingFacility: lot.facility,
        intakeRawKg: lot.weightKg,
        totalIntakeCost: lot.totalCost,
        afterDryingKg: lot.afterDryingKg,
        kcsPredictedPer20Kg: lot.kcsTotalYield,
        millingMachine: machines,
        millingDate: '-',
        millingCode: '-',
        milledDryKg: waitingKg,
        brownRiceKg: 0,
        huskKg: 0,
        dryRecoveryPer20Kg: 0,
        rawRecoveryPer20Kg: 0,
        riceSilo: '-',
        brownRiceCostPerKg: 0,
        status: 'Chờ xay tại lức',
      });
    } else {
      lotTraceability.push({
        lotCode: lot.lotCode,
        source: lot.source,
        intakeDate: lot.dateStr,
        supplier: lot.supplier,
        buyer: lot.buyer,
        variety: lot.variety,
        dryingFacility: lot.facility,
        intakeRawKg: lot.weightKg,
        totalIntakeCost: lot.totalCost,
        afterDryingKg: lot.afterDryingKg,
        kcsPredictedPer20Kg: lot.kcsTotalYield,
        millingMachine: lot.milledDateStr ? 'Đã ghi ngày xay (chưa khớp Lức)' : '-',
        millingDate: lot.milledDateStr || '-',
        millingCode: '-',
        milledDryKg: 0,
        brownRiceKg: 0,
        huskKg: 0,
        dryRecoveryPer20Kg: 0,
        rawRecoveryPer20Kg: 0,
        riceSilo: '-',
        brownRiceCostPerKg: 0,
        status: 'Chưa đưa vào lức xay',
      });
    }
  }

  // Bổ sung các mẻ đã xay trong kỳ mà Mã Lô thuộc tháng trước (khớp với allIntakeLots) hoặc chưa có trong file nhập hiện tại
  for (const m of milledRows) {
    const primaryCode = (m.rawLotCode || m.millingCode || '').trim();
    const matchedIntakes: IntakeLotLinkSource[] = [];
    for (const c of m.lotCodes) {
      const list = intakeByCode.get(c);
      if (list) matchedIntakes.push(...list);
    }

    if (m.lotCodes.some((c) => seenLotCodes.has(c))) continue;

    const intakeRaw = matchedIntakes.length > 0
      ? matchedIntakes.reduce((s, x) => s + x.weightKg, 0)
      : m.inputRawKg;
    const totalCost = matchedIntakes.reduce((s, x) => s + x.totalCost, 0);
    const kcsPred =
      matchedIntakes.length > 0 && intakeRaw > 0
        ? Number(
            (
              matchedIntakes.reduce((s, x) => s + x.kcsTotalYield * x.weightKg, 0) / intakeRaw
            ).toFixed(2)
          )
        : 0;

    lotTraceability.push({
      lotCode: primaryCode || '-',
      source: matchedIntakes[0]?.source || 'Chỉ có ở Lức Xay',
      intakeDate: matchedIntakes[0]?.dateStr || m.intakeDateInfo?.dateStr || '-',
      supplier: matchedIntakes[0]?.supplier || m.supplierHint || '-',
      buyer: matchedIntakes[0]?.buyer || '-',
      variety: m.variety,
      dryingFacility: m.dryingPoint,
      intakeRawKg: intakeRaw,
      totalIntakeCost: totalCost,
      afterDryingKg: m.totalDryMilledKg,
      kcsPredictedPer20Kg: kcsPred,
      millingMachine: m.machineLabel,
      millingDate: m.millingDateInfo?.dateStr || '-',
      millingCode: m.millingCode || '-',
      milledDryKg: m.totalDryMilledKg,
      brownRiceKg: m.brownRiceKg,
      huskKg: m.huskKg,
      dryRecoveryPer20Kg: calcPer20(m.brownRiceKg, m.totalDryMilledKg),
      rawRecoveryPer20Kg: calcPer20(m.brownRiceKg, intakeRaw),
      riceSilo: m.riceSilo || '-',
      brownRiceCostPerKg: totalCost > 0 && m.brownRiceKg > 0 ? Math.round(totalCost / m.brownRiceKg) : 0,
      status: 'Đã ra gạo sầy',
    });
  }

  return {
    millingOutput,
    pipeline,
    lotTraceability: lotTraceability.slice(0, 300),
  };
}
