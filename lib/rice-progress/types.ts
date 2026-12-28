export type ProgressViewMode = 'day' | 'range' | 'month' | 'year';

export type RiceFormKind = 'TUOI' | 'KHO' | 'OTHER';

export interface PlanCarryoverAdjustment {
  id: string;
  fromDateIso: string;
  toDateIso: string;
  itemId: string;
  supplier: string;
  contractNo: string;
  isOutsideContract: boolean;
  kcs: string;
  variety: string;
  originalKg: number;
  movedKg: number;
  /** true = chỉ trừ ở ngày gốc (vì tab ngày đích đã ghi rồi); false = trừ ngày gốc & cộng sang ngày đích */
  deductOnly: boolean;
  note: string;
  createdAt: string;
}

export interface DailyPlanItem {
  id: string;
  dateIso: string; // YYYY-MM-DD
  dateDmy: string; // DD/MM/YYYY
  sheetName: string;
  rowNumber: number;
  kcs: string;
  supplier: string;
  contractNo: string;
  isOutsideContract: boolean;
  variety: string;
  riceForm: RiceFormKind;
  quantityKg: number;
  unitPrice: number;
  amountVnd: number;
  location: string;
  note: string;
}

export interface DailyPlanDay {
  dateIso: string;
  dateDmy: string;
  monthKey: string; // MM/YYYY
  year: string; // YYYY
  sheetName: string;
  totalKg: number;
  contractKg: number;
  outsideKg: number;
  items: DailyPlanItem[];
}

export interface DailyPlanParseResult {
  days: DailyPlanDay[];
  totalSheetsScanned: number;
  validDateSheetsCount: number;
  skippedSheets: string[];
}

export interface DailyProgressRow {
  dateIso: string;
  dateDmy: string;
  monthKey: string;
  hasPlanSheet: boolean;
  missingPlanTab: boolean;
  planTotalKg: number;
  planContractKg: number;
  planOutsideKg: number;
  actualTotalKg: number;
  actualContractKg: number;
  actualOutsideKg: number;
  actualTuoiKg: number;
  actualKhoKg: number;
  diffTotalKg: number;
  diffContractKg: number;
  diffOutsideKg: number;
  pctTotal: number | null;
  pctContract: number | null;
  pctOutside: number | null;
  contractFilePlanKg: number;
  contractFileReceivedKg: number;
  contractFilePct: number | null;
}

export interface MonthlyProgressRow {
  monthKey: string; // MM/YYYY
  monthLabel: string; // Tháng MM/YYYY
  daysWithPlan: number;
  daysWithActual: number;
  planTotalKg: number;
  planContractKg: number;
  planOutsideKg: number;
  actualTotalKg: number;
  actualContractKg: number;
  actualOutsideKg: number;
  actualTuoiKg: number;
  actualKhoKg: number;
  diffTotalKg: number;
  pctTotal: number | null;
  pctContract: number | null;
  pctOutside: number | null;
  contractFilePlanKg: number;
  contractFileReceivedKg: number;
}

export interface KcsPlanSummary {
  kcs: string;
  planTotalKg: number;
  planContractKg: number;
  planOutsideKg: number;
  tripCount: number;
}

export interface VarietyProgressSummary {
  variety: string;
  planKg: number;
  actualKg: number;
  diffKg: number;
  pct: number | null;
}

export interface ContractProgressAnomaly {
  kind:
    | 'unscheduled_actual'
    | 'closed_early_zero_row'
    | 'zero_plan_with_actual'
    | 'plan_earlier_than_contract'
    | 'plan_later_than_contract'
    | 'plan_for_closed_contract'
    | 'actual_earlier_than_contract'
    | 'suspicious_deduct_date';
  rowNumber: number;
  supplier: string;
  contractNo: string;
  expectedDateDmy: string;
  deductDateDmy: string;
  planKg: number;
  receivedKg: number;
  status: string;
  message: string;
}

export interface ProgressTotals {
  planTotalKg: number;
  planContractKg: number;
  planOutsideKg: number;
  actualTotalKg: number;
  actualContractKg: number;
  actualOutsideKg: number;
  actualTuoiKg: number;
  actualKhoKg: number;
  diffTotalKg: number;
  diffContractKg: number;
  diffOutsideKg: number;
  pctTotal: number | null;
  pctContract: number | null;
  pctOutside: number | null;
  contractFilePlanKg: number;
  contractFileReceivedKg: number;
  contractFilePct: number | null;
}

export interface ProgressReportResult {
  mode: ProgressViewMode;
  periodLabel: string;
  availableDatesIso: string[];
  availableMonths: string[];
  availableYears: string[];
  totals: ProgressTotals;
  dailyRows: DailyProgressRow[];
  monthlyRows: MonthlyProgressRow[];
  dayPlanItems: DailyPlanItem[];
  byKcs: KcsPlanSummary[];
  byVariety: VarietyProgressSummary[];
  anomalies: ContractProgressAnomaly[];
  missingPlanDatesDmy: string[];
  pendingVehiclesCount: number;
  pendingKhoVehiclesCount?: number;
  pendingTuoiVehiclesCount?: number;
  zaloShortText: string;
  zaloDetailText: string;
}
