import { removeVietnameseTones } from '../dang-tai/unaccent';
import { ParsedContractRow, parseContractWorkbook } from '../rice-stats/contract-stats-parser';

export type PlanColorLevel = 'empty' | 'green' | 'yellow' | 'red';

export interface RiceThresholds {
  dryGreenMaxTons: number; // 800
  dryYellowMaxTons: number; // 1000
  freshGreenMaxTons: number; // 500
  freshYellowMaxTons: number; // 700
}

export const DEFAULT_RICE_THRESHOLDS: RiceThresholds = {
  dryGreenMaxTons: 800,
  dryYellowMaxTons: 1000,
  freshGreenMaxTons: 500,
  freshYellowMaxTons: 700,
};

export interface PurchasePlanDayBucket {
  contractsCount: number;
  totalKg: number;
  totalTons: number;
  totalAmountVnd: number;
  rows: ParsedContractRow[];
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
}

function dmyToIso(dmy: string): string {
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return '';
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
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

export function getEffectivePlanAmountVnd(r: ParsedContractRow): number {
  const kg = getEffectivePlanKg(r);
  if (r.receivedKg > 0) {
    return r.unitPrice > 0 ? kg * r.unitPrice : r.contractAmount;
  }
  return r.contractAmount > 0 ? r.contractAmount : kg * r.unitPrice;
}

export function buildPurchasePlanMonth(
  allRows: ParsedContractRow[],
  monthKey: string,
  onlyActiveContracts = true
): PurchasePlanMonthSummary {
  const [mmStr, yyyyStr] = monthKey.split('/');
  const mm = Number(mmStr);
  const yyyy = Number(yyyyStr);
  const daysInMonth = mm && yyyy ? new Date(Date.UTC(yyyy, mm, 0)).getUTCDate() : 31;

  const filtered = allRows.filter((r) => {
    if (r.expectedMonthKey !== monthKey) return false;
    if (getEffectivePlanKg(r) <= 0) return false;
    if (onlyActiveContracts) {
      const st = r.status.trim().toUpperCase();
      return st === 'MỚI' || st === 'ĐANG NHẬN' || st === '';
    }
    return true;
  });

  const byIso = new Map<string, ParsedContractRow[]>();
  for (const r of filtered) {
    const iso = dmyToIso(r.expectedDate);
    if (!iso) continue;
    const list = byIso.get(iso) || [];
    list.push(r);
    byIso.set(iso, list);
  }

  const buildBucket = (rows: ParsedContractRow[]): PurchasePlanDayBucket => {
    const uniqueContracts = new Set(
      rows.map((r) => `${r.supplier.toUpperCase()}|${r.contractNo.toUpperCase()}`)
    );
    const totalKg = rows.reduce((s, r) => s + getEffectivePlanKg(r), 0);
    const totalAmountVnd = rows.reduce((s, r) => s + getEffectivePlanAmountVnd(r), 0);
    return {
      contractsCount: uniqueContracts.size,
      totalKg,
      totalTons: Number((totalKg / 1000).toFixed(1)),
      totalAmountVnd: Math.round(totalAmountVnd),
      rows,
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
    const dayRows = byIso.get(iso) || [];

    const dryRows = dayRows.filter((r) => isDryRiceForm(r.riceForm));
    const freshRows = dayRows.filter((r) => !isDryRiceForm(r.riceForm));

    const dry = buildBucket(dryRows);
    const fresh = buildBucket(freshRows);

    dryTotalKg += dry.totalKg;
    dryTotalAmountVnd += dry.totalAmountVnd;
    freshTotalKg += fresh.totalKg;
    freshTotalAmountVnd += fresh.totalAmountVnd;

    const totalKg = dry.totalKg + fresh.totalKg;
    const allContracts = new Set(
      dayRows.map((r) => `${r.supplier.toUpperCase()}|${r.contractNo.toUpperCase()}`)
    );

    days.push({
      dateIso: iso,
      dateDmy: dmy,
      dayNumber: d,
      dry,
      fresh,
      totalContractsCount: allContracts.size,
      totalKg,
      totalTons: Number((totalKg / 1000).toFixed(1)),
      totalAmountVnd: dry.totalAmountVnd + fresh.totalAmountVnd,
    });
  }

  const totalKg = dryTotalKg + freshTotalKg;

  return {
    monthKey,
    days,
    dryTotalKg,
    dryTotalTons: Number((dryTotalKg / 1000).toFixed(1)),
    dryTotalAmountVnd: Math.round(dryTotalAmountVnd),
    freshTotalKg,
    freshTotalTons: Number((freshTotalKg / 1000).toFixed(1)),
    freshTotalAmountVnd: Math.round(freshTotalAmountVnd),
    totalKg,
    totalTons: Number((totalKg / 1000).toFixed(1)),
    totalAmountVnd: Math.round(dryTotalAmountVnd + freshTotalAmountVnd),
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
