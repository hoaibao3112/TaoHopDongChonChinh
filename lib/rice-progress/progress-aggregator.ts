import {
  normalizeContractNoKey,
  normalizeSupplierKey,
} from '../contract-deduction/contract-parser';
import { ContractGroup, ContractSheetRow } from '../contract-deduction/types';
import {
  countUniquePendingVehicles,
  DailyIntakeKhoRow,
  DailyIntakeTuoiRow,
  formatKgVN,
  isOutsideContract,
} from '../rice-payroll/daily-intake-report';
import {
  ContractProgressAnomaly,
  DailyPlanDay,
  DailyPlanItem,
  DailyProgressRow,
  KcsPlanSummary,
  MonthlyProgressRow,
  PlanCarryoverAdjustment,
  ProgressReportResult,
  ProgressTotals,
  ProgressViewMode,
  VarietyProgressSummary,
} from './types';

function dmyToIso(dmy: string): string {
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return '';
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function isoToDmy(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function calcPct(actual: number, plan: number): number | null {
  if (plan <= 0) return null;
  return Number(((actual / plan) * 100).toFixed(1));
}

function formatPct(pct: number | null): string {
  if (pct === null) return '-';
  return `${pct.toFixed(1).replace('.', ',')}%`;
}

function formatTonsVN(kg: number): string {
  const tons = kg / 1000;
  return new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(tons);
}

export interface BuildProgressReportInput {
  planDays: DailyPlanDay[];
  tuoiRows: DailyIntakeTuoiRow[];
  khoRows: DailyIntakeKhoRow[];
  contractRows?: ContractSheetRow[];
  contractGroups?: ContractGroup[];
  carryovers?: PlanCarryoverAdjustment[];
  mode: ProgressViewMode;
  dateIso?: string;
  fromIso?: string;
  toIso?: string;
  monthKey?: string;
  year?: string;
  /** Kế hoạch nhập tay (kg) khi không có File Kế Hoạch Ngày */
  manualPlan?: {
    contractKg: number;
    outsideKg: number;
  };
}

export function applyPlanCarryovers(
  planDays: DailyPlanDay[],
  carryovers: PlanCarryoverAdjustment[]
): DailyPlanDay[] {
  if (!carryovers || carryovers.length === 0) return planDays;

  const dayMap = new Map<string, DailyPlanDay>();
  for (const d of planDays) {
    dayMap.set(d.dateIso, {
      ...d,
      items: d.items.map((it) => ({ ...it })),
    });
  }

  for (const adj of carryovers) {
    if (adj.movedKg <= 0) continue;
    const srcDay = dayMap.get(adj.fromDateIso);
    if (!srcDay) continue;

    const srcItem =
      srcDay.items.find((it) => it.id === adj.itemId) ||
      srcDay.items.find(
        (it) =>
          it.supplier === adj.supplier &&
          it.contractNo === adj.contractNo &&
          it.variety === adj.variety
      );
    if (!srcItem) continue;

    const actualMove = Math.min(adj.movedKg, srcItem.quantityKg);
    if (actualMove <= 0) continue;

    srcItem.quantityKg -= actualMove;
    srcItem.note = srcItem.note
      ? `${srcItem.note} | Cù lại ${formatKgVN(actualMove)} kg -> ${isoToDmy(adj.toDateIso)}`
      : `Cù lại ${formatKgVN(actualMove)} kg -> ${isoToDmy(adj.toDateIso)}`;

    if (!adj.deductOnly && adj.toDateIso && adj.toDateIso !== adj.fromDateIso) {
      const [y, m] = adj.toDateIso.split('-');
      let dstDay = dayMap.get(adj.toDateIso);
      if (!dstDay) {
        dstDay = {
          dateIso: adj.toDateIso,
          dateDmy: isoToDmy(adj.toDateIso),
          monthKey: `${m}/${y}`,
          year: y,
          sheetName: `${adj.toDateIso.slice(8, 10)}.${m}.${y}`,
          totalKg: 0,
          contractKg: 0,
          outsideKg: 0,
          items: [],
        };
        dayMap.set(adj.toDateIso, dstDay);
      }
      dstDay.items.push({
        ...srcItem,
        id: `${srcItem.id}-carry-${adj.id}`,
        dateIso: adj.toDateIso,
        dateDmy: isoToDmy(adj.toDateIso),
        quantityKg: actualMove,
        note: `Cù lại từ ${isoToDmy(adj.fromDateIso)}${adj.note ? `: ${adj.note}` : ''}`,
      });
    }
  }

  const out: DailyPlanDay[] = [];
  for (const d of dayMap.values()) {
    d.items = d.items.filter((it) => it.quantityKg > 0);
    d.contractKg = d.items.reduce((s, it) => s + (it.isOutsideContract ? 0 : it.quantityKg), 0);
    d.outsideKg = d.items.reduce((s, it) => s + (it.isOutsideContract ? it.quantityKg : 0), 0);
    d.totalKg = d.contractKg + d.outsideKg;
    out.push(d);
  }

  return out.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
}

interface ActualDayBucket {
  totalKg: number;
  contractKg: number;
  outsideKg: number;
  tuoiKg: number;
  khoKg: number;
  varietyMap: Map<string, number>;
}

interface ContractDayBucket {
  planKg: number;
  receivedKg: number;
}

function matchesFilter(
  iso: string,
  mode: ProgressViewMode,
  dateIso: string,
  fromIso: string,
  toIso: string,
  monthKey: string,
  year: string
): boolean {
  if (!iso) return false;
  if (mode === 'day') return iso === dateIso;
  if (mode === 'range') {
    if (fromIso && iso < fromIso) return false;
    if (toIso && iso > toIso) return false;
    return true;
  }
  if (mode === 'month') {
    const [y, m] = iso.split('-');
    return `${m}/${y}` === monthKey;
  }
  if (mode === 'year') {
    return iso.startsWith(`${year}-`);
  }
  return true;
}

function diffDaysIso(aIso: string, bIso: string): number {
  const a = new Date(`${aIso}T00:00:00Z`).getTime();
  const b = new Date(`${bIso}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

function detectContractAnomalies(
  contractGroups: ContractGroup[],
  periodPlanItems: DailyPlanItem[],
  mode: ProgressViewMode,
  dateIso: string,
  fromIso: string,
  toIso: string,
  monthKey: string,
  year: string
): ContractProgressAnomaly[] {
  const anomalies: ContractProgressAnomaly[] = [];
  const inPeriod = (iso: string) =>
    matchesFilter(iso, mode, dateIso, fromIso, toIso, monthKey, year);

  const groupByKey = new Map<string, ContractGroup[]>();
  for (const g of contractGroups) {
    const key = `${g.supplierNorm}|${g.contractNoNorm}`;
    const list = groupByKey.get(key) || [];
    list.push(g);
    groupByKey.set(key, list);
  }

  for (const g of contractGroups) {
    const hasExpectedInPeriod = g.rows.some((r) => inPeriod(r.expectedDateIso));
    const hasDeductInPeriod = g.rows.some((r) => inPeriod(r.existingDeductDateIso));
    if (!hasExpectedInPeriod && !hasDeductInPeriod) continue;

    // Quy ước nghiệp vụ: chỉ cần tiền cọc đã trừ hết (hoặc trạng thái đã đóng) là coi như HẾT HĐ
    const isDepositFullyDeducted =
      g.totalDeposit > 0 && g.existingDeductedDeposit >= g.totalDeposit;
    const isEffectivelyClosed = g.isFullyClosed || isDepositFullyDeducted;
    const closedLabel = g.isFullyClosed
      ? 'HẾT HĐ'
      : 'HẾT CỌC (chưa đổi trạng thái HĐ)';

    for (const r of g.rows) {
      if (hasExpectedInPeriod && !r.expectedDateIso && r.existingReceivedKg > 0) {
        anomalies.push({
          kind: 'unscheduled_actual',
          rowNumber: r.rowNumber,
          supplier: r.supplier,
          contractNo: r.contractNo,
          expectedDateDmy: '-',
          deductDateDmy: r.existingDeductDateIso ? isoToDmy(r.existingDeductDateIso) : '-',
          planKg: r.contractKg,
          receivedKg: r.existingReceivedKg,
          status: r.status || (isDepositFullyDeducted ? 'HẾT CỌC' : '-'),
          message: `HĐ có lịch trong kỳ nhưng dòng #${r.rowNumber} trống ngày dự kiến lại có thực nhận ${formatKgVN(r.existingReceivedKg)} kg.`,
        });
      } else if (
        inPeriod(r.expectedDateIso) &&
        r.contractKg > 0 &&
        r.existingReceivedKg === 0 &&
        isEffectivelyClosed
      ) {
        anomalies.push({
          kind: 'closed_early_zero_row',
          rowNumber: r.rowNumber,
          supplier: r.supplier,
          contractNo: r.contractNo,
          expectedDateDmy: isoToDmy(r.expectedDateIso),
          deductDateDmy: r.existingDeductDateIso ? isoToDmy(r.existingDeductDateIso) : '-',
          planKg: r.contractKg,
          receivedKg: 0,
          status: isDepositFullyDeducted && !g.isFullyClosed ? 'HẾT CỌC' : r.status || 'HẾT HĐ',
          message: `Dòng #${r.rowNumber} (${isoToDmy(r.expectedDateIso)}) ghi 0 kg nhưng HĐ đã ${closedLabel} (trừ cọc ${formatKgVN(g.existingDeductedDeposit)} / ${formatKgVN(g.totalDeposit)} đ, thực nhận ${formatKgVN(g.existingReceivedKg)} kg).`,
        });
      } else if (inPeriod(r.expectedDateIso) && r.contractKg === 0 && r.existingReceivedKg > 0) {
        anomalies.push({
          kind: 'zero_plan_with_actual',
          rowNumber: r.rowNumber,
          supplier: r.supplier,
          contractNo: r.contractNo,
          expectedDateDmy: isoToDmy(r.expectedDateIso),
          deductDateDmy: r.existingDeductDateIso ? isoToDmy(r.existingDeductDateIso) : '-',
          planKg: 0,
          receivedKg: r.existingReceivedKg,
          status: r.status || '-',
          message: `Dòng #${r.rowNumber} (${isoToDmy(r.expectedDateIso)}) kế hoạch = 0 kg nhưng thực nhận ${formatKgVN(r.existingReceivedKg)} kg.`,
        });
      }

      if (
        (inPeriod(r.expectedDateIso) || inPeriod(r.existingDeductDateIso)) &&
        r.expectedDateIso &&
        r.existingDeductDateIso &&
        r.existingReceivedKg > 0 &&
        r.existingDeductDateIso < r.expectedDateIso
      ) {
        const earlyDays = diffDaysIso(r.existingDeductDateIso, r.expectedDateIso);
        if (earlyDays > 20) {
          anomalies.push({
            kind: 'suspicious_deduct_date',
            rowNumber: r.rowNumber,
            supplier: r.supplier,
            contractNo: r.contractNo,
            expectedDateDmy: isoToDmy(r.expectedDateIso),
            deductDateDmy: isoToDmy(r.existingDeductDateIso),
            planKg: r.contractKg,
            receivedKg: r.existingReceivedKg,
            status: r.status || '-',
            message: `Dòng #${r.rowNumber}: nghi gõ nhầm ngày trừ cọc (${isoToDmy(r.existingDeductDateIso)}) so với ngày dự kiến (${isoToDmy(r.expectedDateIso)}).`,
          });
        } else if (earlyDays >= 1) {
          anomalies.push({
            kind: 'actual_earlier_than_contract',
            rowNumber: r.rowNumber,
            supplier: r.supplier,
            contractNo: r.contractNo,
            expectedDateDmy: isoToDmy(r.expectedDateIso),
            deductDateDmy: isoToDmy(r.existingDeductDateIso),
            planKg: r.contractKg,
            receivedKg: r.existingReceivedKg,
            status: r.status || '-',
            message: `Nhận thực tế SỚM hơn File HĐ ${earlyDays} ngày: đã trừ cọc ${isoToDmy(r.existingDeductDateIso)} (${formatKgVN(r.existingReceivedKg)} kg) dù dự kiến HĐ là ${isoToDmy(r.expectedDateIso)}.`,
          });
        }
      }
    }
  }

  // Đối chiếu lịch trong file KẾ HOẠCH NHẬN HÀNG HẰNG NGÀY với File Hợp Đồng
  for (const item of periodPlanItems) {
    if (item.isOutsideContract) continue;
    const key = `${normalizeSupplierKey(item.supplier)}|${normalizeContractNoKey(item.contractNo)}`;
    const candidates = groupByKey.get(key);
    if (!candidates || candidates.length === 0) continue;

    // Ưu tiên HĐ đang mở hoặc có ngày dự kiến gần nhất với ngày kế hoạch
    const matched =
      candidates.find((g) => !g.isFullyClosed && !(g.totalDeposit > 0 && g.existingDeductedDeposit >= g.totalDeposit)) ||
      candidates[candidates.length - 1];
    if (!matched) continue;

    const isDepositDone =
      matched.totalDeposit > 0 && matched.existingDeductedDeposit >= matched.totalDeposit;
    const isClosed = matched.isFullyClosed || isDepositDone;

    const expectedDates = matched.rows
      .map((r) => r.expectedDateIso)
      .filter(Boolean)
      .sort();
    const earliestExp = expectedDates[0] || '';
    const latestExp = expectedDates[expectedDates.length - 1] || '';

    const lastDeductIso = matched.rows
      .map((r) => r.existingDeductDateIso)
      .filter(Boolean)
      .sort()
      .pop() || '';

    if (isClosed && lastDeductIso && lastDeductIso < item.dateIso && candidates.length === 1) {
      anomalies.push({
        kind: 'plan_for_closed_contract',
        rowNumber: item.rowNumber,
        supplier: item.supplier,
        contractNo: item.contractNo,
        expectedDateDmy: earliestExp ? isoToDmy(earliestExp) : '-',
        deductDateDmy: isoToDmy(lastDeductIso),
        planKg: item.quantityKg,
        receivedKg: matched.existingReceivedKg,
        status: isDepositDone && !matched.isFullyClosed ? 'HẾT CỌC' : 'HẾT HĐ',
        message: `Lịch ngày ${item.dateDmy} lên kế hoạch ${formatKgVN(item.quantityKg)} kg (HĐ ${item.contractNo}), nhưng trên File HĐ đã đóng từ ${isoToDmy(lastDeductIso)}.`,
      });
      continue;
    }

    if (earliestExp && item.dateIso < earliestExp) {
      const earlyDays = diffDaysIso(item.dateIso, earliestExp);
      anomalies.push({
        kind: 'plan_earlier_than_contract',
        rowNumber: item.rowNumber,
        supplier: item.supplier,
        contractNo: item.contractNo,
        expectedDateDmy: isoToDmy(earliestExp),
        deductDateDmy: item.dateDmy,
        planKg: item.quantityKg,
        receivedKg: 0,
        status: 'NHẬN SỚM',
        message: `Lịch ngày ${item.dateDmy} dự kiến nhận ${formatKgVN(item.quantityKg)} kg — SỚM hơn ${earlyDays} ngày so với ngày dự kiến đầu tiên trên File HĐ (${isoToDmy(earliestExp)}).`,
      });
    } else if (!isClosed && latestExp && item.dateIso > latestExp) {
      const lateDays = diffDaysIso(latestExp, item.dateIso);
      anomalies.push({
        kind: 'plan_later_than_contract',
        rowNumber: item.rowNumber,
        supplier: item.supplier,
        contractNo: item.contractNo,
        expectedDateDmy: isoToDmy(latestExp),
        deductDateDmy: item.dateDmy,
        planKg: item.quantityKg,
        receivedKg: 0,
        status: 'NHẬN TRỄ',
        message: `Lịch ngày ${item.dateDmy} dự kiến nhận ${formatKgVN(item.quantityKg)} kg — TRỄ hơn ${lateDays} ngày so với ngày dự kiến cuối trên File HĐ (${isoToDmy(latestExp)}).`,
      });
    }
  }

  return anomalies;
}

export function buildProgressReport(input: BuildProgressReportInput): ProgressReportResult {
  const {
    planDays: rawPlanDays,
    tuoiRows,
    khoRows,
    contractRows = [],
    contractGroups = [],
    carryovers = [],
    mode,
  } = input;

  const planDays = applyPlanCarryovers(rawPlanDays, carryovers);

  const planByDate = new Map<string, DailyPlanDay>();
  for (const d of planDays) {
    planByDate.set(d.dateIso, d);
  }

  const actualByDate = new Map<string, ActualDayBucket>();
  const ensureActual = (iso: string): ActualDayBucket => {
    const existing = actualByDate.get(iso);
    if (existing) return existing;
    const next: ActualDayBucket = {
      totalKg: 0,
      contractKg: 0,
      outsideKg: 0,
      tuoiKg: 0,
      khoKg: 0,
      varietyMap: new Map<string, number>(),
    };
    actualByDate.set(iso, next);
    return next;
  };

  for (const r of tuoiRows) {
    const iso = dmyToIso(r.ngayCan);
    if (!iso) continue;
    const b = ensureActual(iso);
    b.totalKg += r.slKg;
    b.tuoiKg += r.slKg;
    if (isOutsideContract(r.hd)) b.outsideKg += r.slKg;
    else b.contractKg += r.slKg;
    const vKey = `${r.loaiLua.trim().toUpperCase()} TƯƠI`.replace(/\s+/g, ' ');
    b.varietyMap.set(vKey, (b.varietyMap.get(vKey) || 0) + r.slKg);
  }

  for (const r of khoRows) {
    const iso = dmyToIso(r.ngayCan);
    if (!iso) continue;
    const b = ensureActual(iso);
    b.totalKg += r.slKg;
    b.khoKg += r.slKg;
    if (isOutsideContract(r.hd)) b.outsideKg += r.slKg;
    else b.contractKg += r.slKg;
    const rawV = r.loaiLua.trim().toUpperCase();
    const vKey = rawV.includes('KHÔ') || rawV.includes('NẾP') ? rawV : `${rawV} KHÔ`;
    b.varietyMap.set(vKey, (b.varietyMap.get(vKey) || 0) + r.slKg);
  }

  const contractByDate = new Map<string, ContractDayBucket>();
  for (const r of contractRows) {
    if (!r.expectedDateIso) continue;
    const b = contractByDate.get(r.expectedDateIso) || { planKg: 0, receivedKg: 0 };
    b.planKg += r.contractKg;
    b.receivedKg += r.existingReceivedKg;
    contractByDate.set(r.expectedDateIso, b);
  }

  const allDateSet = new Set<string>([
    ...planByDate.keys(),
    ...actualByDate.keys(),
  ]);
  const availableDatesIso = Array.from(allDateSet).sort((a, b) => b.localeCompare(a));

  const monthSet = new Set<string>();
  const yearSet = new Set<string>();
  for (const iso of availableDatesIso) {
    const [y, m] = iso.split('-');
    if (y && m) {
      monthSet.add(`${m}/${y}`);
      yearSet.add(y);
    }
  }
  const availableMonths = Array.from(monthSet).sort((a, b) => {
    const [ma, ya] = a.split('/').map(Number);
    const [mb, yb] = b.split('/').map(Number);
    return yb !== ya ? yb - ya : mb - ma;
  });
  const availableYears = Array.from(yearSet).sort((a, b) => b.localeCompare(a));

  const effectiveDateIso = input.dateIso || availableDatesIso[0] || '';
  const effectiveMonthKey = input.monthKey || availableMonths[0] || '';
  const effectiveYear = input.year || availableYears[0] || '';
  const effectiveFromIso = input.fromIso || '';
  const effectiveToIso = input.toIso || '';

  const filteredDates = Array.from(allDateSet)
    .filter((iso) =>
      matchesFilter(
        iso,
        mode,
        effectiveDateIso,
        effectiveFromIso,
        effectiveToIso,
        effectiveMonthKey,
        effectiveYear
      )
    )
    .sort((a, b) => a.localeCompare(b));

  const dailyRows: DailyProgressRow[] = [];
  const kcsMap = new Map<string, KcsPlanSummary>();
  const varietyMap = new Map<string, { planKg: number; actualKg: number }>();
  const dayPlanItems: DailyPlanItem[] = [];
  const missingPlanDatesDmy: string[] = [];

  for (const iso of filteredDates) {
    const plan = planByDate.get(iso);
    const actual = actualByDate.get(iso);
    const contract = contractByDate.get(iso);

    const planTotalKg = plan?.totalKg || 0;
    const planContractKg = plan?.contractKg || 0;
    const planOutsideKg = plan?.outsideKg || 0;

    const actualTotalKg = actual?.totalKg || 0;
    const actualContractKg = actual?.contractKg || 0;
    const actualOutsideKg = actual?.outsideKg || 0;
    const actualTuoiKg = actual?.tuoiKg || 0;
    const actualKhoKg = actual?.khoKg || 0;

    const hasPlanSheet = Boolean(plan);
    const missingPlanTab = !hasPlanSheet && actualTotalKg > 0;
    if (missingPlanTab) {
      missingPlanDatesDmy.push(isoToDmy(iso));
    }

    const contractFilePlanKg = contract?.planKg || 0;
    const contractFileReceivedKg = contract?.receivedKg || 0;

    const [y, m] = iso.split('-');
    dailyRows.push({
      dateIso: iso,
      dateDmy: isoToDmy(iso),
      monthKey: `${m}/${y}`,
      hasPlanSheet,
      missingPlanTab,
      planTotalKg,
      planContractKg,
      planOutsideKg,
      actualTotalKg,
      actualContractKg,
      actualOutsideKg,
      actualTuoiKg,
      actualKhoKg,
      diffTotalKg: actualTotalKg - planTotalKg,
      diffContractKg: actualContractKg - planContractKg,
      diffOutsideKg: actualOutsideKg - planOutsideKg,
      pctTotal: calcPct(actualTotalKg, planTotalKg),
      pctContract: calcPct(actualContractKg, planContractKg),
      pctOutside: calcPct(actualOutsideKg, planOutsideKg),
      contractFilePlanKg,
      contractFileReceivedKg,
      contractFilePct: calcPct(contractFileReceivedKg, contractFilePlanKg),
    });

    if (plan) {
      dayPlanItems.push(...plan.items);
      for (const it of plan.items) {
        const k = kcsMap.get(it.kcs) || {
          kcs: it.kcs,
          planTotalKg: 0,
          planContractKg: 0,
          planOutsideKg: 0,
          tripCount: 0,
        };
        k.planTotalKg += it.quantityKg;
        if (it.isOutsideContract) k.planOutsideKg += it.quantityKg;
        else k.planContractKg += it.quantityKg;
        k.tripCount += 1;
        kcsMap.set(it.kcs, k);

        const v = varietyMap.get(it.variety) || { planKg: 0, actualKg: 0 };
        v.planKg += it.quantityKg;
        varietyMap.set(it.variety, v);
      }
    }

    if (actual) {
      for (const [vName, kg] of actual.varietyMap.entries()) {
        const v = varietyMap.get(vName) || { planKg: 0, actualKg: 0 };
        v.actualKg += kg;
        varietyMap.set(vName, v);
      }
    }
  }

  const monthlyMap = new Map<string, MonthlyProgressRow>();
  for (const r of dailyRows) {
    const m = monthlyMap.get(r.monthKey) || {
      monthKey: r.monthKey,
      monthLabel: `Tháng ${r.monthKey}`,
      daysWithPlan: 0,
      daysWithActual: 0,
      planTotalKg: 0,
      planContractKg: 0,
      planOutsideKg: 0,
      actualTotalKg: 0,
      actualContractKg: 0,
      actualOutsideKg: 0,
      actualTuoiKg: 0,
      actualKhoKg: 0,
      diffTotalKg: 0,
      pctTotal: null,
      pctContract: null,
      pctOutside: null,
      contractFilePlanKg: 0,
      contractFileReceivedKg: 0,
    };
    if (r.hasPlanSheet) m.daysWithPlan += 1;
    if (r.actualTotalKg > 0) m.daysWithActual += 1;
    m.planTotalKg += r.planTotalKg;
    m.planContractKg += r.planContractKg;
    m.planOutsideKg += r.planOutsideKg;
    m.actualTotalKg += r.actualTotalKg;
    m.actualContractKg += r.actualContractKg;
    m.actualOutsideKg += r.actualOutsideKg;
    m.actualTuoiKg += r.actualTuoiKg;
    m.actualKhoKg += r.actualKhoKg;
    m.contractFilePlanKg += r.contractFilePlanKg;
    m.contractFileReceivedKg += r.contractFileReceivedKg;
    m.diffTotalKg = m.actualTotalKg - m.planTotalKg;
    m.pctTotal = calcPct(m.actualTotalKg, m.planTotalKg);
    m.pctContract = calcPct(m.actualContractKg, m.planContractKg);
    m.pctOutside = calcPct(m.actualOutsideKg, m.planOutsideKg);
    monthlyMap.set(r.monthKey, m);
  }

  const monthlyRows = Array.from(monthlyMap.values()).sort((a, b) => {
    const [ma, ya] = a.monthKey.split('/').map(Number);
    const [mb, yb] = b.monthKey.split('/').map(Number);
    return ya !== yb ? ya - yb : ma - mb;
  });

  const totals = dailyRows.reduce<ProgressTotals>(
    (acc, r) => {
      acc.planTotalKg += r.planTotalKg;
      acc.planContractKg += r.planContractKg;
      acc.planOutsideKg += r.planOutsideKg;
      acc.actualTotalKg += r.actualTotalKg;
      acc.actualContractKg += r.actualContractKg;
      acc.actualOutsideKg += r.actualOutsideKg;
      acc.actualTuoiKg += r.actualTuoiKg;
      acc.actualKhoKg += r.actualKhoKg;
      acc.contractFilePlanKg += r.contractFilePlanKg;
      acc.contractFileReceivedKg += r.contractFileReceivedKg;
      return acc;
    },
    {
      planTotalKg: 0,
      planContractKg: 0,
      planOutsideKg: 0,
      actualTotalKg: 0,
      actualContractKg: 0,
      actualOutsideKg: 0,
      actualTuoiKg: 0,
      actualKhoKg: 0,
      diffTotalKg: 0,
      diffContractKg: 0,
      diffOutsideKg: 0,
      pctTotal: null,
      pctContract: null,
      pctOutside: null,
      contractFilePlanKg: 0,
      contractFileReceivedKg: 0,
      contractFilePct: null,
    }
  );
  totals.diffTotalKg = totals.actualTotalKg - totals.planTotalKg;
  totals.diffContractKg = totals.actualContractKg - totals.planContractKg;
  totals.diffOutsideKg = totals.actualOutsideKg - totals.planOutsideKg;
  totals.pctTotal = calcPct(totals.actualTotalKg, totals.planTotalKg);
  totals.pctContract = calcPct(totals.actualContractKg, totals.planContractKg);
  totals.pctOutside = calcPct(totals.actualOutsideKg, totals.planOutsideKg);
  totals.contractFilePct = calcPct(totals.contractFileReceivedKg, totals.contractFilePlanKg);

  const byKcs = Array.from(kcsMap.values()).sort((a, b) => b.planTotalKg - a.planTotalKg);
  const byVariety: VarietyProgressSummary[] = Array.from(varietyMap.entries())
    .map(([variety, v]) => ({
      variety,
      planKg: v.planKg,
      actualKg: v.actualKg,
      diffKg: v.actualKg - v.planKg,
      pct: calcPct(v.actualKg, v.planKg),
    }))
    .sort((a, b) => Math.max(b.planKg, b.actualKg) - Math.max(a.planKg, a.actualKg));

  const anomalies =
    contractGroups.length > 0
      ? detectContractAnomalies(
        contractGroups,
        dayPlanItems,
        mode,
        effectiveDateIso,
        effectiveFromIso,
        effectiveToIso,
        effectiveMonthKey,
        effectiveYear
      )
      : [];

  const pendingKhoVehiclesCount = countUniquePendingVehicles(khoRows);
  const pendingTuoiVehiclesCount = countUniquePendingVehicles(tuoiRows);
  const pendingVehiclesCount = pendingKhoVehiclesCount + pendingTuoiVehiclesCount;

  const periodLabel =
    mode === 'day'
      ? `ngày ${isoToDmy(effectiveDateIso)}`
      : mode === 'range'
        ? `từ ${effectiveFromIso ? isoToDmy(effectiveFromIso) : '...'} đến ${effectiveToIso ? isoToDmy(effectiveToIso) : '...'}`
        : mode === 'month'
          ? `tháng ${effectiveMonthKey}`
          : `năm ${effectiveYear}`;

  const hasManualPlan =
    rawPlanDays.length === 0 &&
    Boolean(input.manualPlan) &&
    ((input.manualPlan?.contractKg ?? 0) > 0 || (input.manualPlan?.outsideKg ?? 0) > 0);

  if (hasManualPlan && input.manualPlan) {
    totals.planContractKg = Math.max(0, Math.round(input.manualPlan.contractKg));
    totals.planOutsideKg = Math.max(0, Math.round(input.manualPlan.outsideKg));
    totals.planTotalKg = totals.planContractKg + totals.planOutsideKg;
    totals.diffTotalKg = totals.actualTotalKg - totals.planTotalKg;
    totals.pctTotal = calcPct(totals.actualTotalKg, totals.planTotalKg);
    totals.pctContract = calcPct(totals.actualContractKg, totals.planContractKg);
    totals.pctOutside = calcPct(totals.actualOutsideKg, totals.planOutsideKg);
  }

  const hasNoPlanFile = rawPlanDays.length === 0 && !hasManualPlan;
  const suppressMissingPlanWarning = rawPlanDays.length === 0;
  const shortLines: string[] = [];
  if (hasNoPlanFile) {
    shortLines.push(`Dạ em gửi, TỔNG HỢP LƯỢNG LÚA THỰC NHẬN ${periodLabel}:`);
    shortLines.push(`- Tổng thực nhận: ${formatTonsVN(totals.actualTotalKg)} tấn`);
    shortLines.push(`  + Trong hợp đồng: ${formatTonsVN(totals.actualContractKg)} tấn`);
    shortLines.push(`  + Ngoài hợp đồng: ${formatTonsVN(totals.actualOutsideKg)} tấn`);
    shortLines.push(
      `- Cơ cấu: Lúa tươi ${formatTonsVN(totals.actualTuoiKg)} tấn | Lúa khô ${formatTonsVN(totals.actualKhoKg)} tấn`
    );
    if (dailyRows.length > 1 && dailyRows.length <= 31) {
      const daySummaries = dailyRows
        .filter((r) => r.actualTotalKg > 0)
        .map(
          (r) =>
            `${r.dateDmy.slice(0, 5)}: ${formatTonsVN(r.actualTotalKg)} tấn (HĐ ${formatTonsVN(r.actualContractKg)} - Ngoài ${formatTonsVN(r.actualOutsideKg)})`
        )
        .join(', ');
      if (daySummaries) {
        shortLines.push('');
        shortLines.push(`Theo từng ngày: ${daySummaries}.`);
      }
    }
  } else {
    shortLines.push(`Dạ em gửi, TỔNG HỢP TIẾN ĐỘ NHẬN HÀNG ${periodLabel}:`);
    shortLines.push(`- Kế hoạch nhận dự kiến: ${formatTonsVN(totals.planTotalKg)} tấn`);
    shortLines.push(
      `  + Theo HĐ: ${formatTonsVN(totals.planContractKg)} tấn | Ngoài HĐ: ${formatTonsVN(totals.planOutsideKg)} tấn`
    );
    shortLines.push(
      `- Thực tế nhận tổng lượng: ${formatTonsVN(totals.actualTotalKg)} tấn => Đạt ${formatPct(totals.pctTotal)}`
    );
    shortLines.push(
      `  + Theo HĐ: ${formatTonsVN(totals.actualContractKg)} tấn => Đạt ${formatPct(totals.pctContract)}`
    );
    shortLines.push(
      `  + Ngoài HĐ: ${formatTonsVN(totals.actualOutsideKg)} tấn => Đạt ${formatPct(totals.pctOutside)}`
    );
    if (dailyRows.length > 1 && dailyRows.length <= 31) {
      const daySummaries = dailyRows
        .filter((r) => r.planTotalKg > 0 || r.actualTotalKg > 0)
        .map((r) => `${r.dateDmy.slice(0, 5)} đạt ${formatPct(r.pctTotal)}`)
        .join(', ');
      if (daySummaries) {
        shortLines.push('');
        shortLines.push(`Theo từng ngày: ${daySummaries}.`);
      }
    }
  }

  const isInSelectedPeriod = (iso: string) =>
    matchesFilter(
      iso,
      mode,
      effectiveDateIso,
      effectiveFromIso,
      effectiveToIso,
      effectiveMonthKey,
      effectiveYear
    );

  const carryoverParts: string[] = [];
  let outgoingMovedKg = 0;
  let incomingMovedKg = 0;
  for (const c of carryovers) {
    if (c.movedKg <= 0) continue;
    const fromInPeriod = isInSelectedPeriod(c.fromDateIso);
    const toInPeriod = !c.deductOnly && Boolean(c.toDateIso) && isInSelectedPeriod(c.toDateIso);
    if (!fromInPeriod && !toInPeriod) continue;

    const supplierLabel = c.supplier.trim() || (c.isOutsideContract ? 'Ngoài HĐ' : 'Không rõ nhóm');
    if (fromInPeriod) {
      outgoingMovedKg += c.movedKg;
      const targetPart =
        !c.deductOnly && c.toDateIso ? ` sang ngày ${isoToDmy(c.toDateIso)}` : ' (trừ kế hoạch)';
      carryoverParts.push(`cù lại ${formatTonsVN(c.movedKg)} tấn của ${supplierLabel}${targetPart}`);
    }
    if (toInPeriod) {
      incomingMovedKg += c.movedKg;
      if (!fromInPeriod) {
        carryoverParts.push(
          `nhận cù lại ${formatTonsVN(c.movedKg)} tấn của ${supplierLabel} từ ngày ${isoToDmy(c.fromDateIso)}`
        );
      }
    }
  }

  let carryoverNote = '';
  if (carryoverParts.length > 0) {
    const originalPeriodPlanKg = Math.max(0, totals.planTotalKg + outgoingMovedKg - incomingMovedKg);
    if (outgoingMovedKg > 0 && incomingMovedKg === 0) {
      carryoverNote = `* Ghi chú: Kế hoạch nhận hàng gốc ${formatTonsVN(originalPeriodPlanKg)} tấn, còn ${formatTonsVN(totals.planTotalKg)} tấn do ${carryoverParts.join('; ')}.`;
    } else if (incomingMovedKg > 0 && outgoingMovedKg === 0) {
      carryoverNote = `* Ghi chú: Kế hoạch nhận hàng gốc ${formatTonsVN(originalPeriodPlanKg)} tấn, tăng lên ${formatTonsVN(totals.planTotalKg)} tấn do ${carryoverParts.join('; ')}.`;
    } else {
      carryoverNote = `* Ghi chú: Điều chỉnh cù lại trong kỳ (${formatTonsVN(originalPeriodPlanKg)} tấn → ${formatTonsVN(totals.planTotalKg)} tấn): ${carryoverParts.join('; ')}.`;
    }
  }

  if (!suppressMissingPlanWarning && missingPlanDatesDmy.length > 0) {
    shortLines.push(`* Lưu ý: chưa có tab kế hoạch ngày ${missingPlanDatesDmy.join(', ')}.`);
  }
  if (carryoverNote) {
    shortLines.push(carryoverNote);
  }

  const detailLines: string[] = [];
  if (hasNoPlanFile) {
    detailLines.push(`🌾 🌾 Dạ, em gửi Báo cáo Tổng hợp Thu Mua thực tế ${periodLabel}:`);
    detailLines.push(
      `Tổng thực nhận: ${formatKgVN(totals.actualTotalKg)} kg (${formatTonsVN(totals.actualTotalKg)} tấn)`
    );
    detailLines.push(
      `- Trong hợp đồng: ${formatKgVN(totals.actualContractKg)} kg (${formatTonsVN(totals.actualContractKg)} tấn)`
    );
    detailLines.push(
      `- Ngoài hợp đồng ('00): ${formatKgVN(totals.actualOutsideKg)} kg (${formatTonsVN(totals.actualOutsideKg)} tấn)`
    );
  } else {
    detailLines.push(`🌾 🌾 Dạ, em gửi Báo cáo Tổng hợp Thu Mua & Tiến độ ${periodLabel}:`);
    detailLines.push(`Tổng thực nhận: ${formatKgVN(totals.actualTotalKg)} kg / KH ${formatKgVN(totals.planTotalKg)} kg (Đạt ${formatPct(totals.pctTotal)})`);
    detailLines.push(`- Theo hợp đồng: ${formatKgVN(totals.actualContractKg)} kg / KH ${formatKgVN(totals.planContractKg)} kg (${formatPct(totals.pctContract)})`);
    detailLines.push(`- Ngoài hợp đồng ('00): ${formatKgVN(totals.actualOutsideKg)} kg / KH ${formatKgVN(totals.planOutsideKg)} kg (${formatPct(totals.pctOutside)})`);
  }
  detailLines.push('');
  detailLines.push(`* Cơ cấu thực nhập: Lúa tươi ${formatKgVN(totals.actualTuoiKg)} kg | Lúa khô ${formatKgVN(totals.actualKhoKg)} kg`);
  if (totals.contractFilePlanKg > 0) {
    detailLines.push(
      `* Đối chiếu File HĐ dài hạn: Thực nhận ${formatKgVN(totals.contractFileReceivedKg)} kg / KH ${formatKgVN(totals.contractFilePlanKg)} kg (${formatPct(totals.contractFilePct)})`
    );
  }
  if (carryoverNote) {
    detailLines.push(carryoverNote);
  }
  if (pendingVehiclesCount > 0) {
    if (pendingTuoiVehiclesCount > 0 && pendingKhoVehiclesCount === 0) {
      detailLines.push(
        `* Ghi chú: hiện còn ${String(pendingTuoiVehiclesCount).padStart(2, '0')} phương tiện lúa tươi chưa về, chờ thanh toán.`
      );
    } else if (pendingKhoVehiclesCount > 0 && pendingTuoiVehiclesCount === 0) {
      detailLines.push(
        `* Ghi chú: hiện còn ${String(pendingKhoVehiclesCount).padStart(2, '0')} phương tiện lúa khô chưa về, chờ thanh toán.`
      );
    } else {
      detailLines.push(
        `* Ghi chú: hiện còn ${String(pendingVehiclesCount).padStart(2, '0')} phương tiện chưa về, chờ thanh toán (${String(pendingTuoiVehiclesCount).padStart(2, '0')} lúa tươi, ${String(pendingKhoVehiclesCount).padStart(2, '0')} lúa khô).`
      );
    }
  }
  if (!suppressMissingPlanWarning && missingPlanDatesDmy.length > 0) {
    detailLines.push(`* Thiếu tab kế hoạch ngày: ${missingPlanDatesDmy.join(', ')}.`);
  }

  return {
    mode,
    periodLabel,
    availableDatesIso,
    availableMonths,
    availableYears,
    totals,
    dailyRows,
    monthlyRows,
    dayPlanItems,
    byKcs,
    byVariety,
    anomalies,
    missingPlanDatesDmy,
    pendingVehiclesCount,
    pendingKhoVehiclesCount,
    pendingTuoiVehiclesCount,
    zaloShortText: shortLines.join('\n'),
    zaloDetailText: detailLines.join('\n'),
  };
}
