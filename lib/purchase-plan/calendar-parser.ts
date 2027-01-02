import { removeVietnameseTones } from '../dang-tai/unaccent';
import { ParsedContractRow, parseContractWorkbook } from '../rice-stats/contract-stats-parser';

export type PlanColorLevel = 'empty' | 'green' | 'yellow' | 'red';

export interface RiceThresholds {
  dryGreenMaxTons: number; // 800
  dryYellowMaxTons: number; // 1000
  freshGreenMaxTons: number; // 500
  freshYellowMaxTons: number; // 999 (< 1000 giữ vàng, >= 1000 mới đỏ)
}

export const DEFAULT_RICE_THRESHOLDS: RiceThresholds = {
  dryGreenMaxTons: 800,
  dryYellowMaxTons: 1000,
  freshGreenMaxTons: 500,
  freshYellowMaxTons: 999,
};

export function formatThresholdLabels(
  greenMax: number,
  yellowMax: number
): { greenRange: string; yellowRange: string; redRange: string } {
  return {
    greenRange: `0–${greenMax}T`,
    yellowRange: `${greenMax + 1}–${yellowMax}T`,
    redRange: yellowMax === 999 ? '≥1000T' : `>${yellowMax}T`,
  };
}

export interface PurchasePlanRowAdjustment {
  /** Tích bỏ hẳn dòng khỏi lịch (vd: dự kiến nhận ngày 29 nhưng 28 đã nhận xong). */
  excluded?: boolean;
  /** Số kg đã nhận sớm thêm ngoài thực tế để trừ thẳng vào dòng này. */
  earlyReceivedKg?: number;
}

export interface PurchasePlanBuildOptions {
  /** Tự động lấy lượng nhận dư (CÒN LẠI âm) ở các ngày trước trừ bù qua dòng ngày sau cùng HĐ/NCC. Mặc định true. */
  autoOffsetExcess?: boolean;
  /** Điều chỉnh thủ công từng dòng từ UI theo `buildPurchasePlanRowKey`. */
  rowAdjustments?: Record<string, PurchasePlanRowAdjustment>;
}

export interface PurchasePlanCalendarEntry {
  rowKey: string;
  row: ParsedContractRow;
  expectedIso: string;
  isDry: boolean;
  rawPlanKg: number;
  excessOffsetKg: number;
  manualEarlyKg: number;
  manualExcluded: boolean;
  finalPlanKg: number;
  finalAmountVnd: number;
  isEarlyReceipt: boolean;
  excessSourceRows: number[];
}

export interface PurchasePlanDayBucket {
  contractsCount: number;
  totalKg: number;
  totalTons: number;
  totalAmountVnd: number;
  rows: ParsedContractRow[];
  entries: PurchasePlanCalendarEntry[];
}

export interface PurchasePlanDaySummary {
  dateIso: string; // YYYY-MM-DD
  dateDmy: string; // DD/MM/YYYY
  dayNumber: number;
  dry: PurchasePlanDayBucket;
  fresh: PurchasePlanDayBucket;
  totalContractsCount: number;
  totalKg: number;
  totalTons: number;
  totalAmountVnd: number;
}

export interface PurchasePlanMonthSummary {
  monthKey: string; // MM/YYYY
  days: PurchasePlanDaySummary[];
  dryTotalKg: number;
  dryTotalTons: number;
  dryTotalAmountVnd: number;
  freshTotalKg: number;
  freshTotalTons: number;
  freshTotalAmountVnd: number;
  totalKg: number;
  totalTons: number;
  totalAmountVnd: number;
  /** Tất cả dòng trong tháng có thể điều chỉnh / đã bị cấn trừ (để hiện danh sách chi tiết & chỉnh nhanh). */
  adjustableEntries: PurchasePlanCalendarEntry[];
  offsetCount: number;
  earlyReceiptCount: number;
}

function dmyToIso(dmy: string): string {
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return '';
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function roundKgToWholeTon(kg: number): number {
  if (!Number.isFinite(kg) || kg <= 0) return 0;
  return Math.round(kg / 1000) * 1000;
}

export function buildPurchasePlanRowKey(r: ParsedContractRow, fallbackIdx = 0): string {
  const rowId = r.rowIndex && r.rowIndex > 0 ? String(r.rowIndex) : `idx${fallbackIdx}`;
  const datePart = dmyToIso(r.expectedDate) || r.expectedDate;
  return `${rowId}_${datePart}`;
}

function buildPurchaseGroupKey(r: ParsedContractRow): string {
  const sup = (r.supplier || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const hd = (r.contractNo || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const form = (r.riceForm || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const variety = (r.variety || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const hdPart = hd && hd !== '-' ? hd : `NOSIGN_${r.signDate || 'NONE'}`;
  return `${sup}__${hdPart}__${form}__${variety}`;
}

export function isDryRiceForm(riceForm: string): boolean {
  const ascii = removeVietnameseTones(riceForm || '').toUpperCase();
  return ascii.includes('KHO');
}

export function getThresholdColorLevel(
  tons: number,
  greenMax: number,
  yellowMax: number
): PlanColorLevel {
  if (tons <= 0) return 'empty';
  if (tons <= greenMax) return 'green';
  if (tons <= yellowMax) return 'yellow';
  return 'red';
}

export function parseContractRowsForCalendar(buffer: ArrayBuffer | Uint8Array | Buffer): ParsedContractRow[] {
  const arr = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return parseContractWorkbook(arr);
}

export function getEffectivePlanKg(r: ParsedContractRow): number {
  if (r.receivedKg > 0) {
    // Bỏ phần lẻ còn lại (< 50% HĐ) của các dòng đã nhận thực tế (vd nhận 140T/150T thì bỏ 10T lẻ)
    if (r.contractKg > 0 && r.remainingKg < r.contractKg * 0.5) {
      return 0;
    }
    return Math.max(0, r.remainingKg);
  }
  return r.contractKg > 0 ? r.contractKg : Math.max(0, r.remainingKg);
}

export function getEffectivePlanAmountVnd(r: ParsedContractRow, overrideKg?: number): number {
  const kg = overrideKg !== undefined ? Math.max(0, overrideKg) : getEffectivePlanKg(r);
  if (kg <= 0) return 0;
  if (r.receivedKg > 0 || (overrideKg !== undefined && overrideKg !== r.contractKg)) {
    return r.unitPrice > 0 ? kg * r.unitPrice : Math.round(r.contractAmount * (r.contractKg > 0 ? kg / r.contractKg : 1));
  }
  return r.contractAmount > 0 ? r.contractAmount : kg * r.unitPrice;
}

export function buildPurchasePlanMonth(
  allRows: ParsedContractRow[],
  monthKey: string,
  onlyActiveContracts = true,
  options?: PurchasePlanBuildOptions
): PurchasePlanMonthSummary {
  const [mmStr, yyyyStr] = monthKey.split('/');
  const mm = Number(mmStr);
  const yyyy = Number(yyyyStr);
  const daysInMonth = mm && yyyy ? new Date(Date.UTC(yyyy, mm, 0)).getUTCDate() : 31;
  const autoOffsetExcess = options?.autoOffsetExcess ?? true;
  const rowAdjustments = options?.rowAdjustments;

  // Lọc theo trạng thái (nếu bật) trên toàn bộ các tháng để tính cấn trừ lũy kế chính xác xuyên ngày/tháng
  const candidatesByGroup = new Map<
    string,
    Array<{ row: ParsedContractRow; seq: number; expectedIso: string }>
  >();

  for (let idx = 0; idx < allRows.length; idx++) {
    const r = allRows[idx];
    if (onlyActiveContracts) {
      const st = r.status.trim().toUpperCase();
      if (st !== 'MỚI' && st !== 'ĐANG NHẬN' && st !== '') continue;
    }
    const expectedIso = dmyToIso(r.expectedDate);
    if (!expectedIso) continue;
    const gKey = buildPurchaseGroupKey(r);
    const arr = candidatesByGroup.get(gKey) || [];
    arr.push({ row: r, seq: idx, expectedIso });
    candidatesByGroup.set(gKey, arr);
  }

  const byIso = new Map<string, PurchasePlanCalendarEntry[]>();
  const adjustableEntries: PurchasePlanCalendarEntry[] = [];
  let offsetCount = 0;
  let earlyReceiptCount = 0;

  for (const groupItems of candidatesByGroup.values()) {
    groupItems.sort(
      (a, b) =>
        a.expectedIso.localeCompare(b.expectedIso) ||
        (a.row.rowIndex ?? a.seq) - (b.row.rowIndex ?? b.seq)
    );

    let carryExcessKg = 0;
    let carrySourceRows: number[] = [];

    for (const item of groupItems) {
      const r = item.row;
      const rawPlanKg = getEffectivePlanKg(r);
      const signedRem =
        r.signedRemainingKg !== undefined
          ? r.signedRemainingKg
          : r.contractKg - r.receivedKg;

      let excessOffsetKg = 0;
      let afterExcessKg = rawPlanKg;
      let usedSourceRows: number[] = [];

      if (autoOffsetExcess) {
        if (rawPlanKg > 0 && carryExcessKg > 0) {
          excessOffsetKg = Math.min(rawPlanKg, carryExcessKg);
          afterExcessKg = rawPlanKg - excessOffsetKg;
          carryExcessKg -= excessOffsetKg;
          usedSourceRows = [...carrySourceRows];
          if (carryExcessKg === 0) carrySourceRows = [];
        } else if (signedRem < 0) {
          carryExcessKg += -signedRem;
          carrySourceRows.push(r.rowIndex ?? item.seq + 1);
        } else if (r.receivedKg > 0 && signedRem > 0 && carryExcessKg > 0) {
          carryExcessKg = Math.max(0, carryExcessKg - signedRem);
          if (carryExcessKg === 0) carrySourceRows = [];
        } else if (rawPlanKg === 0 && signedRem > 0 && carryExcessKg > 0) {
          carryExcessKg = Math.max(0, carryExcessKg - signedRem);
          if (carryExcessKg === 0) carrySourceRows = [];
        }
      }

      if (r.expectedMonthKey !== monthKey) {
        continue;
      }

      const rowKey = buildPurchasePlanRowKey(r, item.seq);
      const adj =
        rowAdjustments?.[rowKey] ||
        (r.rowIndex ? rowAdjustments?.[String(r.rowIndex)] : undefined);
      const manualExcluded = Boolean(adj?.excluded);
      const manualEarlyKg = Math.max(0, Math.round(adj?.earlyReceivedKg ?? 0));
      const finalPlanKg = manualExcluded
        ? 0
        : roundKgToWholeTon(Math.max(0, afterExcessKg - manualEarlyKg));
      const finalAmountVnd = getEffectivePlanAmountVnd(r, finalPlanKg);

      const deductIso = dmyToIso(r.deductDate || '');
      const isEarlyReceipt = Boolean(
        (deductIso && deductIso < item.expectedIso) ||
          (r.receivedKg > 0 && rawPlanKg > 0)
      );

      if (
        rawPlanKg <= 0 &&
        excessOffsetKg <= 0 &&
        !manualExcluded &&
        manualEarlyKg <= 0
      ) {
        continue;
      }

      const entry: PurchasePlanCalendarEntry = {
        rowKey,
        row: r,
        expectedIso: item.expectedIso,
        isDry: isDryRiceForm(r.riceForm),
        rawPlanKg,
        excessOffsetKg,
        manualEarlyKg,
        manualExcluded,
        finalPlanKg,
        finalAmountVnd,
        isEarlyReceipt,
        excessSourceRows: usedSourceRows,
      };

      const dayList = byIso.get(item.expectedIso) || [];
      dayList.push(entry);
      byIso.set(item.expectedIso, dayList);
      adjustableEntries.push(entry);

      if (excessOffsetKg > 0) offsetCount++;
      if (isEarlyReceipt) earlyReceiptCount++;
    }
  }

  adjustableEntries.sort(
    (a, b) =>
      a.expectedIso.localeCompare(b.expectedIso) ||
      a.row.supplier.localeCompare(b.row.supplier, 'vi') ||
      (a.row.rowIndex ?? 0) - (b.row.rowIndex ?? 0)
  );

  const buildBucket = (entries: PurchasePlanCalendarEntry[]): PurchasePlanDayBucket => {
    const activeEntries = entries.filter((e) => e.finalPlanKg > 0);
    const uniqueContracts = new Set(
      activeEntries.map(
        (e) => `${e.row.supplier.toUpperCase()}|${e.row.contractNo.toUpperCase()}`
      )
    );
    const totalKg = activeEntries.reduce((s, e) => s + e.finalPlanKg, 0);
    const totalAmountVnd = activeEntries.reduce((s, e) => s + e.finalAmountVnd, 0);
    return {
      contractsCount: uniqueContracts.size,
      totalKg: Math.round(totalKg),
      totalTons: Math.round(totalKg / 1000),
      totalAmountVnd: Math.round(totalAmountVnd),
      rows: activeEntries.map((e) => e.row),
      entries,
    };
  };

  const days: PurchasePlanDaySummary[] = [];
  let dryTotalKg = 0;
  let dryTotalAmountVnd = 0;
  let freshTotalKg = 0;
  let freshTotalAmountVnd = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const ddStr = String(d).padStart(2, '0');
    const iso = `${yyyyStr}-${mmStr.padStart(2, '0')}-${ddStr}`;
    const dmy = `${ddStr}/${mmStr.padStart(2, '0')}/${yyyyStr}`;
    const dayEntries = byIso.get(iso) || [];

    const dryEntries = dayEntries.filter((e) => e.isDry);
    const freshEntries = dayEntries.filter((e) => !e.isDry);

    const dry = buildBucket(dryEntries);
    const fresh = buildBucket(freshEntries);

    dryTotalKg += dry.totalKg;
    dryTotalAmountVnd += dry.totalAmountVnd;
    freshTotalKg += fresh.totalKg;
    freshTotalAmountVnd += fresh.totalAmountVnd;

    const totalKg = dry.totalKg + fresh.totalKg;
    const allContracts = new Set(
      dayEntries
        .filter((e) => e.finalPlanKg > 0)
        .map((e) => `${e.row.supplier.toUpperCase()}|${e.row.contractNo.toUpperCase()}`)
    );

    days.push({
      dateIso: iso,
      dateDmy: dmy,
      dayNumber: d,
      dry,
      fresh,
      totalContractsCount: allContracts.size,
      totalKg: Math.round(totalKg),
      totalTons: Math.round(totalKg / 1000),
      totalAmountVnd: dry.totalAmountVnd + fresh.totalAmountVnd,
    });
  }

  const totalKg = dryTotalKg + freshTotalKg;

  return {
    monthKey,
    days,
    dryTotalKg: Math.round(dryTotalKg),
    dryTotalTons: Math.round(dryTotalKg / 1000),
    dryTotalAmountVnd: Math.round(dryTotalAmountVnd),
    freshTotalKg: Math.round(freshTotalKg),
    freshTotalTons: Math.round(freshTotalKg / 1000),
    freshTotalAmountVnd: Math.round(freshTotalAmountVnd),
    totalKg: Math.round(totalKg),
    totalTons: Math.round(totalKg / 1000),
    totalAmountVnd: Math.round(dryTotalAmountVnd + freshTotalAmountVnd),
    adjustableEntries,
    offsetCount,
    earlyReceiptCount,
  };
}

export function getAvailableContractMonths(allRows: ParsedContractRow[]): string[] {
  const set = new Set<string>();
  for (const r of allRows) {
    if (r.expectedMonthKey && /^\d{2}\/\d{4}$/.test(r.expectedMonthKey)) {
      set.add(r.expectedMonthKey);
    }
  }
  return Array.from(set).sort((a, b) => {
    const [ma, ya] = a.split('/').map(Number);
    const [mb, yb] = b.split('/').map(Number);
    return ya !== yb ? ya - yb : ma - mb;
  });
}
