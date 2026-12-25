import { z } from 'zod';
import { normalizeAsciiHeader, parseExcelDateInfo } from '@/lib/rice-stats/excel-utils';
import {
  AppliedFilterChip,
  RiceAnomalySummary,
  RiceAvailabilitySummary,
  RiceDatasetScope,
  RiceDimensionSummaryItem,
  RiceFilterExecutionResult,
  RiceFilterPlan,
  RiceFilterTotals,
  RiceQueryRow,
  RiceSummaryBreakdown,
} from './types';

export const HIGH_LOSS_THRESHOLD_PCT = 3;

export const RiceFilterPlanSchema = z.object({
  dataset: z.enum(['fresh', 'dry', 'both']).default('both'),
  dateMode: z
    .enum([
      'all',
      'today',
      'yesterday',
      'this_week',
      'this_month',
      'latest_in_file',
      'exact_date',
      'month',
      'last_n_days',
      'date_range',
    ])
    .default('all'),
  dateValue: z.string().nullable().optional(),
  dateEndValue: z.string().nullable().optional(),
  monthValue: z.string().nullable().optional(),
  lastNDays: z.number().int().min(1).max(365).nullable().optional(),
  dryingStatus: z
    .enum([
      'all',
      'not_weighed_drying',
      'waiting_intake',
      'weighed_drying',
      'no_dry_output',
      'unmilled',
      'milled',
    ])
    .default('all'),
  dryStatus: z
    .enum([
      'all',
      'not_arrived_or_waiting_tt',
      'waiting_nsx',
      'not_weighed_warehouse',
      'weighed_warehouse',
      'unmilled',
      'milled',
    ])
    .default('all'),
  paymentStatus: z.enum(['all', 'unpaid', 'paid', 'advance_only']).default('all'),
  supplierQuery: z.string().nullable().optional(),
  buyerQuery: z.string().nullable().optional(),
  varietyQuery: z.string().nullable().optional(),
  varieties: z.array(z.string()).nullable().optional(),
  vehicleQuery: z.string().nullable().optional(),
  lotCodeQuery: z.string().nullable().optional(),
  contractNoQuery: z.string().nullable().optional(),
  facilityQuery: z.string().nullable().optional(),
  teamQuery: z.string().nullable().optional(),
  textQuery: z.string().nullable().optional(),
  missingPriceOnly: z.boolean().default(false),
  missingWeighOnly: z.boolean().optional().default(false),
  minWeightKg: z.number().nonnegative().nullable().optional(),
  maxWeightKg: z.number().nonnegative().nullable().optional(),
  minHaoHutPct: z.number().nonnegative().nullable().optional(),
  millAsOfDmy: z.string().nullable().optional(),
  millOnDmy: z.string().nullable().optional(),
  showBuyerSummary: z.boolean().optional().default(false),
  showSupplierSummary: z.boolean().optional().default(false),
  anomalyMode: z
    .enum([
      'none',
      'missing_price',
      'stale_unweighed_fresh',
      'dry_not_arrived',
      'high_loss',
      'duplicate_candidate',
    ])
    .optional()
    .default('none'),
  summaryTab: z
    .enum(['variety', 'supplier', 'buyer', 'facility', 'date', 'bank'])
    .nullable()
    .optional(),
  sortBy: z
    .enum(['date_desc', 'date_asc', 'weight_desc', 'amount_desc', 'supplier_asc'])
    .default('date_desc'),
  intentType: z.enum(['filter', 'availability']).optional().default('filter'),
});

export const DEFAULT_RICE_FILTER_PLAN: RiceFilterPlan = {
  millAsOfDmy: null,
  showBuyerSummary: false,
  millOnDmy: null,
  showSupplierSummary: false,
  varieties: null,
  minHaoHutPct: null,
  maxWeightKg: null,
  missingWeighOnly: false,
  anomalyMode: 'none',
  summaryTab: null,
  dataset: 'both',
  dateMode: 'all',
  dateValue: null,
  dateEndValue: null,
  monthValue: null,
  lastNDays: null,
  dryingStatus: 'all',
  dryStatus: 'all',
  paymentStatus: 'all',
  supplierQuery: null,
  buyerQuery: null,
  varietyQuery: null,
  vehicleQuery: null,
  lotCodeQuery: null,
  contractNoQuery: null,
  facilityQuery: null,
  teamQuery: null,
  textQuery: null,
  missingPriceOnly: false,
  minWeightKg: null,
  sortBy: 'date_desc',
  intentType: 'filter',
};

function toAsciiUpper(val: string | null | undefined): string {
  if (!val) return '';
  return normalizeAsciiHeader(val).toUpperCase().trim();
}

function getTodayVietnamDmy(referenceNow: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(referenceNow);
  const dd = parts.find((p) => p.type === 'day')?.value ?? '01';
  const mm = parts.find((p) => p.type === 'month')?.value ?? '01';
  const yyyy = parts.find((p) => p.type === 'year')?.value ?? String(referenceNow.getFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

function shiftDmyDays(dmy: string, deltaDays: number): string {
  const info = parseExcelDateInfo(dmy);
  if (!info) return dmy;
  const d = new Date(info.timestamp + deltaDays * 86400 * 1000);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function parseDmyTs(dmy: string | null | undefined): number | null {
  if (!dmy) return null;
  return parseExcelDateInfo(dmy)?.timestamp ?? null;
}

function matchesVariety(row: RiceQueryRow, query: string): boolean {
  const q = toAsciiUpper(query);
  if (!q) return true;
  const raw = toAsciiUpper(row.loaiLua);
  const norm = toAsciiUpper(row.loaiLuaChuan);
  if (q === 'DT8' || q.includes('DAI THOM')) {
    return raw.includes('DT8') || raw.includes('DAI THOM') || norm.includes('DT8');
  }
  return raw.includes(q) || norm.includes(q);
}

function matchesFuzzyField(fieldValue: string, query: string): boolean {
  const q = toAsciiUpper(query);
  if (!q) return true;
  const f = toAsciiUpper(fieldValue);
  return f.includes(q);
}

/**
 * Bộ phân tích câu hỏi tiếng Việt dự phòng (chạy tức thì không cần API hoặc khi Gemini fallback).
 */
/** Đổi ngày dạng dd/mm/yyyy (hoặc yyyy-mm-dd) thành số yyyymmdd để so sánh; 0 nếu không đọc được. */
function dmyToKey(value: string | null | undefined): number {
  if (!value) return 0;
  const s = String(value).trim();
  const m1 = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (m1) return Number(m1[3]) * 10000 + Number(m1[2]) * 100 + Number(m1[1]);
  const m2 = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m2) return Number(m2[1]) * 10000 + Number(m2[2]) * 100 + Number(m2[3]);
  return 0;
}

/** Cộng/trừ số ngày vào một ngày dd/mm/yyyy. */
function shiftDmy(dmy: string, days: number): string {
  const k = dmyToKey(dmy);
  if (!k) return dmy;
  const y = Math.floor(k / 10000);
  const mo = Math.floor(k / 100) % 100;
  const d = k % 100;
  const dt = new Date(Date.UTC(y, mo - 1, d + days));
  return `${String(dt.getUTCDate()).padStart(2, '0')}/${String(dt.getUTCMonth() + 1).padStart(2, '0')}/${dt.getUTCFullYear()}`;
}

const VARIETY_RULES: ReadonlyArray<{ canonical: string; patterns: readonly RegExp[] }> = [
  { canonical: 'OM18', patterns: [/\bOM\s*18\b/] },
  { canonical: 'ĐT8', patterns: [/\bDT\s*8\b/, /\bDAI THOM\s*8?\b/] },
  { canonical: '5451', patterns: [/\b5451\b/] },
  { canonical: 'ST25', patterns: [/\bST\s*25\b/] },
  { canonical: 'ST24', patterns: [/\bST\s*24\b/] },
  { canonical: 'STCPC', patterns: [/\bSTCPC\b/] },
  { canonical: 'NẾP', patterns: [/\bNEP\b/] },
  { canonical: '504', patterns: [/\b504\b/] },
  { canonical: 'JASMINE', patterns: [/\bJASMINE\b/] },
  { canonical: 'JAPONICA', patterns: [/\bJAPONICA\b/, /\bDS1\b/] },
  { canonical: 'RVT', patterns: [/\bRVT\b/] },
  { canonical: 'CÀ NGAY', patterns: [/\bCA NGAY\b/] },
];

function parseDatePartDmy(rawPart: string, currentYear: string): string | null {
  const m = rawPart.trim().match(/^(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  let yyyy = m[3] || currentYear;
  if (yyyy.length === 2) yyyy = `20${yyyy}`;
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${yyyy}`;
}

function parseNumericQuantityKg(rawNum: string, unit: string): number | null {
  const clean = rawNum.trim();
  const normalizedNum =
    unit === 'KG' || unit === 'KY'
      ? /^\d{1,3}(?:\.\d{3})+$/.test(clean)
        ? Number(clean.replace(/\./g, ''))
        : Number(clean.replace(',', '.'))
      : Number(clean.replace(',', '.'));
  if (!Number.isFinite(normalizedNum) || normalizedNum < 0) return null;
  return unit === 'TAN' ? Math.round(normalizedNum * 1000) : Math.round(normalizedNum);
}

/** Đọc ngày được nhắc trong câu: hôm nay / hôm qua / hôm kia / dd/mm (/yyyy). Trả về dd/mm/yyyy hoặc null. */
function resolveQueryDmy(q: string, todayDmy: string, currentYear: string): string | null {
  if (q.includes('HOM NAY') || q.includes('NGAY NAY')) return todayDmy;
  if (q.includes('HOM QUA')) return shiftDmy(todayDmy, -1);
  if (q.includes('HOM KIA')) return shiftDmy(todayDmy, -2);
  const m = q.match(/(\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?)/);
  if (!m) return null;
  return parseDatePartDmy(m[1], currentYear);
}

export function parseRiceQueryRuleBased(
  rawQuery: string,
  options: {
    defaultDataset?: RiceDatasetScope;
    todayDmy?: string;
    knownSuppliers?: string[];
    knownBuyers?: string[];
  } = {}
): RiceFilterPlan {
  const todayDmy = options.todayDmy || getTodayVietnamDmy();
  const currentYear = todayDmy.slice(-4) || String(new Date().getFullYear());
  const q = toAsciiUpper(rawQuery);
  const plan: RiceFilterPlan = {
    ...DEFAULT_RICE_FILTER_PLAN,
    dataset: options.defaultDataset ?? 'both',
  };

  if (!q) return plan;

  const mentionsFresh =
    q.includes('LUA TUOI') ||
    q.includes('NHAP SAY') ||
    q.includes('SAU SAY') ||
    q.includes('CHUA CAN SAY') ||
    q.includes('LO SAY');
  const mentionsDry =
    q.includes('LUA KHO') ||
    q.includes('PT CHUA VE') ||
    q.includes('CHUA VE') ||
    q.includes('DANG VE') ||
    q.includes('CHO NHAP NSX') ||
    q.includes('CAN CTY');

  if (mentionsFresh && !mentionsDry) plan.dataset = 'fresh';
  else if (mentionsDry && !mentionsFresh) plan.dataset = 'dry';

  // Nhận diện ý định hỏi "có về không / bao nhiêu tấn / mấy xe..."
  if (
    q.includes('CO VE KHONG') ||
    q.includes('CO VE CHUA') ||
    q.includes('VE KHONG') ||
    q.includes('BAO NHIEU TAN') ||
    q.includes('MAY TAN') ||
    q.includes('BAO NHIEU KG') ||
    q.includes('BAO NHIEU KY') ||
    q.includes('VE BAO NHIEU')
  ) {
    plan.intentType = 'availability';
  }

  // Ngày cân: ưu tiên nhận diện khoảng ngày "từ dd/mm đến dd/mm" trước
  const rangeMatch = q.match(
    /(?:TU\s+(?:NGAY\s+)?)?(\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?)\s*(?:DEN|TOI|-)\s*(?:NGAY\s+)?(\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?)/
  );
  const parsedRangeStart = rangeMatch ? parseDatePartDmy(rangeMatch[1], currentYear) : null;
  const parsedRangeEnd = rangeMatch ? parseDatePartDmy(rangeMatch[2], currentYear) : null;

  if (parsedRangeStart && parsedRangeEnd) {
    plan.dateMode = 'date_range';
    plan.dateValue = parsedRangeStart;
    plan.dateEndValue = parsedRangeEnd;
  } else if (q.includes('HOM NAY') || q.includes('NGAY NAY')) {
    plan.dateMode = 'today';
  } else if (q.includes('HOM QUA')) {
    plan.dateMode = 'yesterday';
  } else if (q.includes('HOM KIA')) {
    plan.dateMode = 'exact_date';
    plan.dateValue = shiftDmy(todayDmy, -2);
  } else if (q.includes('TUAN NAY')) {
    plan.dateMode = 'this_week';
  } else if (q.includes('TUAN TRUOC')) {
    const todayTs = parseDmyTs(todayDmy);
    if (todayTs !== null) {
      const d = new Date(todayTs);
      const dayOfWeek = d.getUTCDay();
      const diffToThisMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const lastMonday = shiftDmy(todayDmy, diffToThisMonday - 7);
      const lastSunday = shiftDmy(lastMonday, 6);
      plan.dateMode = 'date_range';
      plan.dateValue = lastMonday;
      plan.dateEndValue = lastSunday;
    }
  } else if (q.includes('THANG NAY')) {
    plan.dateMode = 'this_month';
  } else if (q.includes('THANG TRUOC')) {
    const parts = todayDmy.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (parts) {
      let prevMonth = Number(parts[2]) - 1;
      let prevYear = Number(parts[3]);
      if (prevMonth === 0) {
        prevMonth = 12;
        prevYear -= 1;
      }
      plan.dateMode = 'month';
      plan.monthValue = `${String(prevMonth).padStart(2, '0')}/${prevYear}`;
    }
  } else if (q.includes('MOI NHAT') || q.includes('GAN NHAT')) {
    plan.dateMode = 'latest_in_file';
  } else {
    const exactDate = q.match(/(\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?)/);
    const lastDaysMatch = q.match(/(\d{1,2})\s+NGAY/);
    const monthMatch = q.match(/THANG\s*(\d{1,2})(?:\s*[\/\-NAM]*\s*(\d{4}))?/);

    const resolvedExact = exactDate ? parseDatePartDmy(exactDate[1], currentYear) : null;
    if (resolvedExact) {
      plan.dateMode = 'exact_date';
      plan.dateValue = resolvedExact;
    } else if (lastDaysMatch) {
      plan.dateMode = 'last_n_days';
      plan.lastNDays = Math.max(1, Math.min(365, Number(lastDaysMatch[1]) || 7));
    } else if (monthMatch) {
      const mm = monthMatch[1].padStart(2, '0');
      const yyyy = monthMatch[2] || currentYear;
      plan.dateMode = 'month';
      plan.monthValue = `${mm}/${yyyy}`;
    }
  }

  // Trạng thái Lúa Tươi (Sấy / Xay)
  if (
    q.includes('CHUA DUOC CAN NHAP SAY') ||
    q.includes('CHUA CAN NHAP SAY') ||
    q.includes('CHUA CAN SAY') ||
    q.includes('CHUA NHAP SAY') ||
    q.includes('CHUA VO LO')
  ) {
    plan.dryingStatus = 'not_weighed_drying';
    if (!mentionsDry) plan.dataset = 'fresh';
  } else if (q.includes('CHO NHAP') && !q.includes('NSX')) {
    plan.dryingStatus = 'waiting_intake';
  } else if (q.includes('DA CAN SAY') || q.includes('DA NHAP SAY')) {
    plan.dryingStatus = 'weighed_drying';
    plan.dataset = 'fresh';
  } else if (q.includes('CHUA XUONG LUA KHO') || q.includes('CHUA XUONG KHO')) {
    plan.dryingStatus = 'no_dry_output';
    plan.dataset = 'fresh';
  } else if (q.includes('CHUA XAY')) {
    plan.dryingStatus = 'unmilled';
    plan.dryStatus = 'unmilled';
  } else if (q.includes('DA XAY')) {
    plan.dryingStatus = 'milled';
    plan.dryStatus = 'milled';
  }

  // Trạng thái Lúa Khô (Ghe chưa về / Chờ nhập NSX / Chưa cân kho)
  if (q.includes('CHO NHAP NSX')) {
    plan.dryStatus = 'waiting_nsx';
    plan.dataset = 'dry';
  } else if (
    q.includes('CHUA VE') ||
    q.includes('DANG VE') ||
    (plan.dataset === 'dry' && q.includes('CHO TT'))
  ) {
    plan.dryStatus = 'not_weighed_warehouse';
    plan.dataset = 'dry';
  } else if (q.includes('CHUA CAN KHO') || q.includes('CHUA CAN CTY')) {
    plan.dryStatus = 'not_weighed_warehouse';
    plan.dataset = 'dry';
  } else if (
    plan.dryingStatus === 'all' &&
    plan.dryStatus === 'all' &&
    /\bCHUA CAN\b/.test(q)
  ) {
    plan.missingWeighOnly = true;
  }

  // Trạng thái Thanh Toán
  const isPureArrivalQuery =
    plan.dataset === 'dry' &&
    (q.includes('CHUA VE') || q.includes('DANG VE')) &&
    !q.includes('CHUA THANH TOAN') &&
    !q.includes('CON NO');

  if (!isPureArrivalQuery && (q.includes('CHUA TT') || q.includes('CHUA THANH TOAN') || q.includes('CON NO'))) {
    plan.paymentStatus = 'unpaid';
  } else if (q.includes('DA TT') || q.includes('DA THANH TOAN')) {
    plan.paymentStatus = 'paid';
  } else if (q.includes('TAM UNG')) {
    plan.paymentStatus = 'advance_only';
  }

  // Thiếu giá
  if (
    q.includes('CHUA CO GIA') ||
    q.includes('THIEU GIA') ||
    q.includes('CHUA DIEN GIA') ||
    q.includes('THIEU DON GIA') ||
    q.includes('CHUA CO DON GIA')
  ) {
    plan.missingPriceOnly = true;
  }

  // Lọc nhiều loại lúa (1 loại -> varietyQuery; >= 2 loại -> varieties[])
  const foundVarieties = VARIETY_RULES.filter((vr) => vr.patterns.some((re) => re.test(q))).map(
    (vr) => vr.canonical
  );
  if (foundVarieties.length === 1) {
    plan.varietyQuery = foundVarieties[0];
  } else if (foundVarieties.length > 1) {
    plan.varieties = foundVarieties;
  }

  // Ngưỡng trọng lượng & hao hụt
  const minWeightMatch = q.match(/(?:TREN|>=|>|HON|TU)\s*(\d+(?:[.,]\d+)?)\s*(TAN|KG|KY)\b/);
  if (minWeightMatch) {
    const kg = parseNumericQuantityKg(minWeightMatch[1], minWeightMatch[2]);
    if (kg !== null) plan.minWeightKg = kg;
  }
  const maxWeightMatch = q.match(/(?:DUOI|<=|<|NHO HON)\s*(\d+(?:[.,]\d+)?)\s*(TAN|KG|KY)\b/);
  if (maxWeightMatch) {
    const kg = parseNumericQuantityKg(maxWeightMatch[1], maxWeightMatch[2]);
    if (kg !== null) plan.maxWeightKg = kg;
  }

  const lossMatch = q.match(/HAO HUT\s*(?:TREN|>=|>|TU|CAO HON)?\s*(\d+(?:[.,]\d+)?)\s*%/);
  if (lossMatch) {
    const pct = Number(lossMatch[1].replace(',', '.'));
    if (Number.isFinite(pct) && pct >= 0) {
      plan.minHaoHutPct = pct;
    }
  } else if (
    q.includes('HAO HUT CAO') ||
    q.includes('HAO HUT NHIEU') ||
    q.includes('HAO HUT BAT THUONG')
  ) {
    plan.minHaoHutPct = HIGH_LOSS_THRESHOLD_PCT;
    plan.anomalyMode = 'high_loss';
  }

  if (q.includes('TRUNG PHIEU') || q.includes('TRUNG MA LO') || q.includes('TRUNG XE')) {
    plan.anomalyMode = 'duplicate_candidate';
  } else if (q.includes('QUA HAN') || q.includes('LAU CHUA CAN')) {
    plan.anomalyMode = 'stale_unweighed_fresh';
  }

  // Cơ sở sấy
  if (q.includes('CO SO I') || q.includes('CO SO 1') || q.includes('CS1')) plan.facilityQuery = 'CƠ SỞ I';
  else if (q.includes('CO SO II') || q.includes('CO SO 2') || q.includes('CS2')) plan.facilityQuery = 'CƠ SỞ II';
  else if (q.includes('TOAN VINH')) plan.facilityQuery = 'TOÀN VINH';
  else if (q.includes('NSX')) plan.facilityQuery = 'NSX';

  // Khớp tên Nhà cung cấp & NV Thu Mua đã biết trong file
  if (options.knownSuppliers && options.knownSuppliers.length > 0) {
    const matchedSupplier = options.knownSuppliers
      .slice()
      .sort((a, b) => b.length - a.length)
      .find((sup) => {
        const asciiSup = toAsciiUpper(sup);
        return asciiSup.length >= 4 && q.includes(asciiSup);
      });
    if (matchedSupplier) plan.supplierQuery = matchedSupplier;
  }

  if (options.knownBuyers && options.knownBuyers.length > 0) {
    const matchedBuyer = options.knownBuyers
      .slice()
      .sort((a, b) => b.length - a.length)
      .find((bName) => {
        const asciiBuyer = toAsciiUpper(bName);
        if (!asciiBuyer) return false;
        return new RegExp(`(?:^|\\s)${asciiBuyer}(?:$|\\s)`).test(q);
      });
    if (matchedBuyer) plan.buyerQuery = matchedBuyer;
  }

  // Biển số xe nếu có (vd 63C 15877 hoặc 63C-15877 hoặc NGUYÊN NGUYÊN 15)
  const plateMatch = q.match(/\b([0-9]{2}[A-Z]{1,2}\s*[-]?\s*[0-9]{4,5})\b/);
  if (plateMatch) {
    plan.vehicleQuery = plateMatch[1].replace('-', ' ').replace(/\s+/g, ' ');
  } else if (q.includes('NGUYEN NGUYEN')) {
    const nn = q.match(/NGUYEN NGUYEN\s*\d*/);
    if (nn) plan.vehicleQuery = nn[0];
  }

  // Số HĐ nếu hỏi rõ "HĐ 01" / "SO HD 02"
  const contractMatch = q.match(/(?:SO HD|HD)\s*([0-9]{1,2}(?:\+[0-9]{1,2})?)/);
  if (contractMatch) {
    plan.contractNoQuery = contractMatch[1].padStart(2, '0');
  }

  // "chưa xay hôm nay" / "chưa xay 11/12" / "chưa xay hôm qua":
  // lọc theo NGÀY XAY (trừ khi user hỏi khoảng ngày cân từ...đến...). Lô được giữ khi ngày xay trống hoặc sau ngày đó.
  if (q.includes('CHUA XAY') && plan.dateMode !== 'date_range') {
    const asOf = resolveQueryDmy(q, todayDmy, currentYear);
    if (asOf) {
      plan.millAsOfDmy = asOf;
      plan.dateMode = 'all';
      plan.dateValue = null;
      plan.dryingStatus = 'all';
      plan.dryStatus = 'all';
    }
  }

  // "KCS nào nhận hàng", "ai nhận hàng", "nhân viên nào nhận": hiện bảng tổng hợp theo KCS
  if (
    q.includes('KCS NAO') ||
    q.includes('AI NHAN') ||
    q.includes('NHAN VIEN NAO') ||
    q.includes('NHAN HANG') ||
    q.includes('THEO KCS') ||
    q.includes('THEO THU MUA')
  ) {
    plan.showBuyerSummary = true;
    plan.summaryTab = 'buyer';
  }

  // "xay hôm nay" / "đã xay ngày 11/12" / "hôm qua xay bao nhiêu": lô xay ĐÚNG ngày đó
  if (!q.includes('CHUA XAY') && /\bXAY\b/.test(q) && plan.dateMode !== 'date_range') {
    const onDay = resolveQueryDmy(q, todayDmy, currentYear);
    if (onDay) {
      plan.millOnDmy = onDay;
      plan.dateMode = 'all';
      plan.dateValue = null;
      plan.dryingStatus = 'all';
      plan.dryStatus = 'all';
    }
  }

  // "NCC nào giao hôm nay", "nhà cung cấp nào giao hàng", "công nợ NCC": tổng hợp theo nhà cung cấp
  if (
    q.includes('NCC NAO') ||
    q.includes('NHA CUNG CAP NAO') ||
    q.includes('GIAO HANG') ||
    q.includes('THEO NCC') ||
    q.includes('THEO NHA CUNG CAP') ||
    q.includes('CONG NO')
  ) {
    plan.showSupplierSummary = true;
    plan.summaryTab = 'supplier';
  } else if (q.includes('THEO LOAI') || q.includes('TUNG LOAI') || q.includes('TUNG GIONG')) {
    plan.summaryTab = 'variety';
  } else if (q.includes('THEO CO SO') || q.includes('THEO LO SAY') || q.includes('THEO KHO')) {
    plan.summaryTab = 'facility';
  } else if (q.includes('THEO NGAY')) {
    plan.summaryTab = 'date';
  } else if (q.includes('THEO NGAN HANG')) {
    plan.summaryTab = 'bank';
  }

  return plan;
}

function resolveTargetDateBounds(
  rows: RiceQueryRow[],
  plan: RiceFilterPlan,
  todayDmy: string
): {
  exactTs: number | null;
  monthKey: string | null;
  minTs: number | null;
  maxTs: number | null;
  resolvedLabel: string | null;
} {
  if (plan.dateMode === 'all') {
    return { exactTs: null, monthKey: null, minTs: null, maxTs: null, resolvedLabel: null };
  }

  if (plan.dateMode === 'today') {
    return {
      exactTs: parseDmyTs(todayDmy),
      monthKey: null,
      minTs: null,
      maxTs: null,
      resolvedLabel: `Ngày hôm nay (${todayDmy})`,
    };
  }

  if (plan.dateMode === 'yesterday') {
    const yest = shiftDmyDays(todayDmy, -1);
    return {
      exactTs: parseDmyTs(yest),
      monthKey: null,
      minTs: null,
      maxTs: null,
      resolvedLabel: `Hôm qua (${yest})`,
    };
  }

  if (plan.dateMode === 'this_week') {
    const todayTs = parseDmyTs(todayDmy);
    if (todayTs !== null) {
      const d = new Date(todayTs);
      const dayOfWeek = d.getUTCDay(); // 0=CN, 1=T2..6=T7
      const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      const mondayTs = todayTs + diffToMonday * 86400 * 1000;
      const sundayTs = mondayTs + 6 * 86400 * 1000;
      return {
        exactTs: null,
        monthKey: null,
        minTs: mondayTs,
        maxTs: sundayTs,
        resolvedLabel: 'Tuần này',
      };
    }
  }

  if (plan.dateMode === 'this_month') {
    const mParts = todayDmy.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (mParts) {
      const monthKey = `${mParts[2]}/${mParts[3]}`;
      return {
        exactTs: null,
        monthKey,
        minTs: null,
        maxTs: null,
        resolvedLabel: `Tháng ${monthKey}`,
      };
    }
  }

  if (plan.dateMode === 'latest_in_file') {
    const maxTs = rows.reduce((m, r) => (r.dateTs > m ? r.dateTs : m), 0);
    const maxRow = rows.find((r) => r.dateTs === maxTs);
    return {
      exactTs: maxTs > 0 ? maxTs : null,
      monthKey: null,
      minTs: null,
      maxTs: null,
      resolvedLabel: maxRow ? `Ngày mới nhất trong file (${maxRow.ngayCan})` : null,
    };
  }

  if (plan.dateMode === 'exact_date' && plan.dateValue) {
    const info = parseExcelDateInfo(plan.dateValue);
    return {
      exactTs: info?.timestamp ?? null,
      monthKey: null,
      minTs: null,
      maxTs: null,
      resolvedLabel: info ? `Ngày ${info.dateStr}` : `Ngày ${plan.dateValue}`,
    };
  }

  if (plan.dateMode === 'month' && plan.monthValue) {
    const m = plan.monthValue.trim().match(/^(\d{1,2})\/(\d{2,4})$/);
    const normMonth = m
      ? `${m[1].padStart(2, '0')}/${m[2].length === 2 ? `20${m[2]}` : m[2]}`
      : plan.monthValue.trim();
    return {
      exactTs: null,
      monthKey: normMonth,
      minTs: null,
      maxTs: null,
      resolvedLabel: `Tháng ${normMonth}`,
    };
  }

  if (plan.dateMode === 'last_n_days' && plan.lastNDays) {
    const maxTs = rows.reduce((m, r) => (r.dateTs > m ? r.dateTs : m), 0);
    const anchorTs = maxTs > 0 ? maxTs : parseDmyTs(todayDmy) ?? Date.now();
    const minTs = anchorTs - (plan.lastNDays - 1) * 86400 * 1000;
    return {
      exactTs: null,
      monthKey: null,
      minTs,
      maxTs: anchorTs,
      resolvedLabel: `${plan.lastNDays} ngày gần nhất`,
    };
  }

  if (plan.dateMode === 'date_range') {
    let minTs = parseDmyTs(plan.dateValue);
    let maxTs = parseDmyTs(plan.dateEndValue);
    let startStr = plan.dateValue;
    let endStr = plan.dateEndValue;
    if (minTs !== null && maxTs !== null && minTs > maxTs) {
      [minTs, maxTs] = [maxTs, minTs];
      [startStr, endStr] = [endStr, startStr];
    }
    return {
      exactTs: null,
      monthKey: null,
      minTs,
      maxTs,
      resolvedLabel:
        startStr && endStr
          ? `Từ ${startStr} đến ${endStr}`
          : startStr || endStr || null,
    };
  }

  return { exactTs: null, monthKey: null, minTs: null, maxTs: null, resolvedLabel: null };
}

function buildTotals(rows: RiceQueryRow[]): RiceFilterTotals {
  return rows.reduce<RiceFilterTotals>(
    (acc, r) => {
      acc.rowCount += 1;
      if (r.source === 'fresh') acc.freshCount += 1;
      else acc.dryCount += 1;
      acc.totalSoLuongKg += r.soLuongKg;
      acc.totalThanhTien += r.thanhTien;
      acc.totalTruCoc += r.truCoc;
      acc.totalTamUng += r.tamUng;
      acc.totalThanhToan += r.thanhToan;
      acc.totalCanThucTeKg += r.canThucTeKg;
      acc.totalHaoHutKg += r.haoHutKg;
      acc.totalLuaKhoSauSayKg += r.luaKhoSauSayKg;
      if (r.isUnpaid) acc.unpaidCount += 1;
      if (r.donGia <= 0) acc.missingPriceCount += 1;
      return acc;
    },
    {
      rowCount: 0,
      freshCount: 0,
      dryCount: 0,
      totalSoLuongKg: 0,
      totalThanhTien: 0,
      totalTruCoc: 0,
      totalTamUng: 0,
      totalThanhToan: 0,
      totalCanThucTeKg: 0,
      totalHaoHutKg: 0,
      totalLuaKhoSauSayKg: 0,
      unpaidCount: 0,
      missingPriceCount: 0,
    }
  );
}

export function detectRiceAnomalies(
  pool: RiceQueryRow[],
  todayDmy: string
): RiceAnomalySummary {
  const maxPoolTs = pool.reduce((m, r) => (r.dateTs > m ? r.dateTs : m), 0);
  const anchorTs = maxPoolTs > 0 ? maxPoolTs : parseDmyTs(todayDmy) ?? Date.now();
  const staleCutoffTs = anchorTs - 2 * 86400 * 1000;
  const staleCutoffDt = new Date(staleCutoffTs);
  const staleCutoffDmy = `${String(staleCutoffDt.getUTCDate()).padStart(2, '0')}/${String(
    staleCutoffDt.getUTCMonth() + 1
  ).padStart(2, '0')}/${staleCutoffDt.getUTCFullYear()}`;

  // Nhóm ứng viên nghi trùng theo (nguồn + ngày + mã lô/phương tiện + số lượng kg)
  const dupBuckets = new Map<string, string[]>();
  for (const r of pool) {
    const lotKey = r.maLo.trim();
    if (lotKey.length >= 5) {
      const k = `${r.source}|LOT|${r.ngayCan}|${lotKey}|${r.soLuongKg}`;
      const list = dupBuckets.get(k) ?? [];
      list.push(r.id);
      dupBuckets.set(k, list);
    }
    const vehKey = r.phuongTien.trim().replace(/\s+/g, ' ');
    if (vehKey.length >= 4) {
      const k = `${r.source}|VEH|${r.ngayCan}|${vehKey}|${r.soLuongKg}`;
      const list = dupBuckets.get(k) ?? [];
      list.push(r.id);
      dupBuckets.set(k, list);
    }
  }

  const duplicateIdSet = new Set<string>();
  for (const ids of dupBuckets.values()) {
    if (ids.length > 1) {
      ids.forEach((id) => duplicateIdSet.add(id));
    }
  }

  let missingPriceCount = 0;
  let staleUnweighedFreshCount = 0;
  let dryNotArrivedCount = 0;
  let highLossCount = 0;

  for (const r of pool) {
    if (r.donGia <= 0) missingPriceCount += 1;
    if (
      r.source === 'fresh' &&
      r.isNotWeighedDrying &&
      !r.isMilled &&
      r.dateTs > 0 &&
      r.dateTs <= staleCutoffTs
    ) {
      staleUnweighedFreshCount += 1;
    }
    if (r.source === 'dry' && (r.isPtNotArrived || r.isWaitingNsx)) {
      dryNotArrivedCount += 1;
    }
    if (r.canThucTeKg > 0 && r.haoHutPct >= HIGH_LOSS_THRESHOLD_PCT) {
      highLossCount += 1;
    }
  }

  const duplicateIds = Array.from(duplicateIdSet);
  return {
    missingPriceCount,
    staleUnweighedFreshCount,
    dryNotArrivedCount,
    highLossCount,
    duplicateCount: duplicateIds.length,
    duplicateIds,
    staleCutoffDmy,
  };
}

function aggregateByDimension(
  rows: RiceQueryRow[],
  keyFn: (row: RiceQueryRow) => string,
  sortMode: 'kg_desc' | 'date_desc' = 'kg_desc'
): RiceDimensionSummaryItem[] {
  const map = new Map<
    string,
    {
      count: number;
      freshCount: number;
      dryCount: number;
      totalKg: number;
      totalAmount: number;
      unpaidAmount: number;
      unpaidCount: number;
      lossWeightSum: number;
      lossPctWeightedSum: number;
      missingPriceCount: number;
    }
  >();

  for (const r of rows) {
    const k = keyFn(r).trim() || '(chưa rõ)';
    const cur = map.get(k) ?? {
      count: 0,
      freshCount: 0,
      dryCount: 0,
      totalKg: 0,
      totalAmount: 0,
      unpaidAmount: 0,
      unpaidCount: 0,
      lossWeightSum: 0,
      lossPctWeightedSum: 0,
      missingPriceCount: 0,
    };
    cur.count += 1;
    if (r.source === 'fresh') cur.freshCount += 1;
    else cur.dryCount += 1;
    cur.totalKg += r.soLuongKg;
    cur.totalAmount += r.thanhTien;
    if (r.isUnpaid) {
      cur.unpaidCount += 1;
      cur.unpaidAmount += r.thanhToan > 0 ? r.thanhToan : r.thanhTien;
    }
    if (r.canThucTeKg > 0 && r.haoHutPct !== 0) {
      cur.lossWeightSum += r.soLuongKg;
      cur.lossPctWeightedSum += r.haoHutPct * r.soLuongKg;
    }
    if (r.donGia <= 0) cur.missingPriceCount += 1;
    map.set(k, cur);
  }

  const list: RiceDimensionSummaryItem[] = Array.from(map.entries()).map(([key, v]) => ({
    key,
    count: v.count,
    freshCount: v.freshCount,
    dryCount: v.dryCount,
    totalKg: v.totalKg,
    tons: Number((v.totalKg / 1000).toFixed(2)),
    totalAmount: v.totalAmount,
    unpaidAmount: v.unpaidAmount,
    unpaidCount: v.unpaidCount,
    avgHaoHutPct:
      v.lossWeightSum > 0 ? Number((v.lossPctWeightedSum / v.lossWeightSum).toFixed(2)) : 0,
    missingPriceCount: v.missingPriceCount,
  }));

  if (sortMode === 'date_desc') {
    return list.sort((a, b) => dmyToKey(b.key) - dmyToKey(a.key));
  }
  return list.sort((a, b) => b.totalKg - a.totalKg);
}

export function buildRiceSummaries(rows: RiceQueryRow[]): RiceSummaryBreakdown {
  return {
    byVariety: aggregateByDimension(rows, (r) => r.loaiLuaChuan || r.loaiLua || 'KHÁC'),
    bySupplier: aggregateByDimension(rows, (r) => r.nhaCungCap),
    byBuyer: aggregateByDimension(rows, (r) => r.nhanVienThuMua),
    byFacility: aggregateByDimension(rows, (r) => r.noiNhapHoacKho || '(Chưa nhập kho/sấy)'),
    byDate: aggregateByDimension(rows, (r) => r.ngayCan, 'date_desc'),
    byBank: aggregateByDimension(rows, (r) => r.nganHang || 'CHƯA TT'),
  };
}

function passesNonDateFilters(
  row: RiceQueryRow,
  plan: RiceFilterPlan,
  anomalyContext?: { staleCutoffTs: number; duplicateIdSet: Set<string> }
): boolean {
  if (row.source === 'fresh') {
    if (plan.dryingStatus === 'not_weighed_drying' && !row.isNotWeighedDrying) return false;
    if (plan.dryingStatus === 'waiting_intake' && !row.isWaitingIntakeDrying) return false;
    if (plan.dryingStatus === 'weighed_drying' && row.canThucTeKg <= 0) return false;
    if (plan.dryingStatus === 'no_dry_output' && row.luaKhoSauSayKg > 0) return false;
    if (plan.dryingStatus === 'unmilled' && row.isMilled) return false;
    if (plan.dryingStatus === 'milled' && !row.isMilled) return false;
  } else {
    if (plan.dryStatus === 'not_arrived_or_waiting_tt' && !(row.isPtNotArrived || row.isWaitingNsx)) {
      return false;
    }
    if (plan.dryStatus === 'waiting_nsx' && !row.isWaitingNsx) return false;
    if (plan.dryStatus === 'not_weighed_warehouse' && !row.isNotWeighedWarehouse) return false;
    if (plan.dryStatus === 'weighed_warehouse' && row.canThucTeKg <= 0) return false;
    if (plan.dryStatus === 'unmilled' && row.isMilled) return false;
    if (plan.dryStatus === 'milled' && !row.isMilled) return false;
  }

  // Lọc theo ngày xay áp dụng đồng nhất cho CẢ Lúa Tươi và Lúa Khô
  if (plan.millAsOfDmy) {
    const asOfKey = dmyToKey(plan.millAsOfDmy);
    const xayKey = dmyToKey(row.ngayXay);
    if (xayKey !== 0 && xayKey <= asOfKey) return false;
  }
  if (plan.millOnDmy && dmyToKey(row.ngayXay) !== dmyToKey(plan.millOnDmy)) {
    return false;
  }

  if (plan.missingWeighOnly && !(row.isNotWeighedDrying || row.isNotWeighedWarehouse)) {
    return false;
  }

  if (plan.paymentStatus === 'unpaid' && !row.isUnpaid) return false;
  if (plan.paymentStatus === 'paid' && row.isUnpaid) return false;
  if (plan.paymentStatus === 'advance_only' && row.tamUng <= 0) return false;

  if (plan.supplierQuery && !matchesFuzzyField(row.nhaCungCap, plan.supplierQuery)) return false;
  if (plan.buyerQuery && !matchesFuzzyField(row.nhanVienThuMua, plan.buyerQuery)) return false;

  const varietyTargets = Array.from(
    new Set([
      ...(plan.varietyQuery ? [plan.varietyQuery] : []),
      ...(plan.varieties || []),
    ].filter(Boolean))
  );
  if (varietyTargets.length > 0 && !varietyTargets.some((v) => matchesVariety(row, v))) {
    return false;
  }

  if (
    plan.vehicleQuery &&
    !matchesFuzzyField(row.phuongTien.replace(/-/g, ' '), plan.vehicleQuery.replace(/-/g, ' '))
  ) {
    return false;
  }
  if (plan.lotCodeQuery && !matchesFuzzyField(row.maLo, plan.lotCodeQuery)) return false;
  if (plan.contractNoQuery && !matchesFuzzyField(row.soHd, plan.contractNoQuery)) return false;
  if (plan.facilityQuery && !matchesFuzzyField(row.noiNhapHoacKho, plan.facilityQuery)) return false;
  if (plan.teamQuery && !matchesFuzzyField(row.doiNhapCty, plan.teamQuery)) return false;
  if (plan.missingPriceOnly && row.donGia > 0) return false;
  if (plan.minWeightKg != null && row.soLuongKg < plan.minWeightKg) return false;
  if (plan.maxWeightKg != null && row.soLuongKg > plan.maxWeightKg) return false;
  if (plan.minHaoHutPct != null && (row.canThucTeKg <= 0 || row.haoHutPct < plan.minHaoHutPct)) {
    return false;
  }

  if (plan.anomalyMode && plan.anomalyMode !== 'none' && anomalyContext) {
    if (plan.anomalyMode === 'missing_price' && row.donGia > 0) return false;
    if (
      plan.anomalyMode === 'stale_unweighed_fresh' &&
      !(
        row.source === 'fresh' &&
        row.isNotWeighedDrying &&
        !row.isMilled &&
        row.dateTs > 0 &&
        row.dateTs <= anomalyContext.staleCutoffTs
      )
    ) {
      return false;
    }
    if (plan.anomalyMode === 'dry_not_arrived' && !(row.source === 'dry' && (row.isPtNotArrived || row.isWaitingNsx))) {
      return false;
    }
    if (plan.anomalyMode === 'high_loss' && !(row.canThucTeKg > 0 && row.haoHutPct >= HIGH_LOSS_THRESHOLD_PCT)) {
      return false;
    }
    if (plan.anomalyMode === 'duplicate_candidate' && !anomalyContext.duplicateIdSet.has(row.id)) {
      return false;
    }
  }

  if (plan.textQuery) {
    const combined = [
      row.soHd,
      row.ngayCan,
      row.nhanVienThuMua,
      row.nhaCungCap,
      row.phuongTien,
      row.loaiLua,
      row.maLo,
      row.nganHang,
      row.noiNhapHoacKho,
      row.trangThai,
      row.diaDiemCan,
      row.doiNhapCty,
      row.ghiChu,
    ].join(' ');
    if (!matchesFuzzyField(combined, plan.textQuery)) return false;
  }

  return true;
}

function buildAvailabilitySummary(
  matchedRows: RiceQueryRow[],
  nonDateMatchedPool: RiceQueryRow[],
  plan: RiceFilterPlan
): RiceAvailabilitySummary {
  const varietyMap = new Map<string, { count: number; kg: number }>();
  let totalKg = 0;
  let freshKg = 0;
  let dryKg = 0;

  for (const r of matchedRows) {
    totalKg += r.soLuongKg;
    if (r.source === 'fresh') freshKg += r.soLuongKg;
    else dryKg += r.soLuongKg;

    const vName = r.loaiLuaChuan || r.loaiLua || 'KHÁC';
    const prev = varietyMap.get(vName) ?? { count: 0, kg: 0 };
    prev.count += 1;
    prev.kg += r.soLuongKg;
    varietyMap.set(vName, prev);
  }

  const byVariety = Array.from(varietyMap.entries())
    .map(([name, info]) => ({
      name,
      count: info.count,
      kg: info.kg,
      tons: Number((info.kg / 1000).toFixed(2)),
    }))
    .sort((a, b) => b.kg - a.kg);

  let lastMatchingDate: RiceAvailabilitySummary['lastMatchingDate'] = null;
  if (matchedRows.length === 0 && plan.dateMode !== 'all' && nonDateMatchedPool.length > 0) {
    const maxTs = nonDateMatchedPool.reduce((m, r) => (r.dateTs > m ? r.dateTs : m), 0);
    const onLastDay = nonDateMatchedPool.filter((r) => r.dateTs === maxTs);
    if (onLastDay.length > 0) {
      const dayKg = onLastDay.reduce((s, r) => s + r.soLuongKg, 0);
      lastMatchingDate = {
        date: onLastDay[0].ngayCan,
        count: onLastDay.length,
        totalKg: dayKg,
        totalTons: Number((dayKg / 1000).toFixed(2)),
      };
    }
  }

  return {
    isAvailabilityCheck: plan.intentType === 'availability',
    hasStock: matchedRows.length > 0,
    totalKg,
    totalTons: Number((totalKg / 1000).toFixed(2)),
    freshTons: Number((freshKg / 1000).toFixed(2)),
    dryTons: Number((dryKg / 1000).toFixed(2)),
    byVariety,
    lastMatchingDate,
  };
}

/**
 * Thực thi kế hoạch lọc RiceFilterPlan trực tiếp trên toàn bộ dòng Excel đã đọc (100% chính xác số liệu).
 */
export function executeRiceFilterPlan(
  freshRows: RiceQueryRow[],
  dryRows: RiceQueryRow[],
  plan: RiceFilterPlan,
  todayDmy: string = getTodayVietnamDmy()
): RiceFilterExecutionResult {
  const pool: RiceQueryRow[] =
    plan.dataset === 'fresh'
      ? freshRows
      : plan.dataset === 'dry'
      ? dryRows
      : [...freshRows, ...dryRows];

  const anomalies = detectRiceAnomalies(pool, todayDmy);
  const anomalyContext = {
    staleCutoffTs: parseDmyTs(anomalies.staleCutoffDmy) ?? 0,
    duplicateIdSet: new Set(anomalies.duplicateIds),
  };

  const dateBounds = resolveTargetDateBounds(pool, plan, todayDmy);

  const nonDateMatchedPool = pool.filter((row) =>
    passesNonDateFilters(row, plan, anomalyContext)
  );

  const filtered = nonDateMatchedPool.filter((row) => {
    if (dateBounds.exactTs !== null && row.dateTs !== dateBounds.exactTs) return false;
    if (dateBounds.monthKey !== null && row.monthKey !== dateBounds.monthKey) return false;
    if (dateBounds.minTs !== null && row.dateTs < dateBounds.minTs) return false;
    if (dateBounds.maxTs !== null && row.dateTs > dateBounds.maxTs) return false;
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    switch (plan.sortBy) {
      case 'date_asc':
        return a.dateTs - b.dateTs || a.rowNumber - b.rowNumber;
      case 'weight_desc':
        return b.soLuongKg - a.soLuongKg;
      case 'amount_desc':
        return b.thanhTien - a.thanhTien;
      case 'supplier_asc':
        return a.nhaCungCap.localeCompare(b.nhaCungCap, 'vi') || b.dateTs - a.dateTs;
      case 'date_desc':
      default:
        return b.dateTs - a.dateTs || a.rowNumber - b.rowNumber;
    }
  });

  const summaries = buildRiceSummaries(sorted);

  const buyerSummary = plan.showBuyerSummary
    ? summaries.byBuyer.map((s) => ({
        buyer: s.key,
        count: s.count,
        kg: s.totalKg,
        tons: s.tons,
      }))
    : undefined;

  const supplierSummary = plan.showSupplierSummary
    ? summaries.bySupplier.map((s) => ({
        buyer: s.key,
        count: s.count,
        kg: s.totalKg,
        tons: s.tons,
      }))
    : undefined;

  const appliedChips: AppliedFilterChip[] = [];
  if (plan.dataset !== 'both') {
    appliedChips.push({
      key: 'dataset',
      label: plan.dataset === 'fresh' ? 'File: Lúa Tươi' : 'File: Lúa Khô',
    });
  }
  if (dateBounds.resolvedLabel) {
    appliedChips.push({ key: 'date', label: dateBounds.resolvedLabel });
  }
  if (plan.millOnDmy) {
    appliedChips.push({ key: 'millOnDmy', label: `Xay ngày ${plan.millOnDmy}` });
  }
  if (plan.millAsOfDmy) {
    appliedChips.push({ key: 'millAsOfDmy', label: `Chưa xay tính đến ${plan.millAsOfDmy}` });
  }
  if (plan.dryingStatus !== 'all') {
    const labelMap: Record<string, string> = {
      not_weighed_drying: 'Chưa cân nhập sấy',
      waiting_intake: 'Đang chờ nhập sấy',
      weighed_drying: 'Đã cân nhập sấy',
      no_dry_output: 'Chưa xuống lúa khô',
      unmilled: 'Chưa xay',
      milled: 'Đã xay',
    };
    appliedChips.push({ key: 'dryingStatus', label: labelMap[plan.dryingStatus] });
  }
  if (plan.dryStatus !== 'all') {
    const labelMap: Record<string, string> = {
      not_arrived_or_waiting_tt: 'PT chưa về chờ TT / Chờ NSX',
      waiting_nsx: 'Chờ nhập NSX',
      not_weighed_warehouse: 'Chưa cân CTY/NSX (Chưa về / Chờ nhập)',
      weighed_warehouse: 'Đã cân kho CTY/NSX',
      unmilled: 'Chưa xay',
      milled: 'Đã xay',
    };
    appliedChips.push({ key: 'dryStatus', label: labelMap[plan.dryStatus] });
  }
  if (plan.missingWeighOnly) {
    appliedChips.push({ key: 'missingWeighOnly', label: 'Chưa cân sấy / chưa cân kho' });
  }
  if (plan.paymentStatus !== 'all') {
    const labelMap: Record<string, string> = {
      unpaid: 'Chưa thanh toán (CHƯA TT)',
      paid: 'Đã thanh toán',
      advance_only: 'Có tạm ứng',
    };
    appliedChips.push({ key: 'paymentStatus', label: labelMap[plan.paymentStatus] });
  }
  if (plan.supplierQuery) appliedChips.push({ key: 'supplierQuery', label: `NCC: ${plan.supplierQuery}` });
  if (plan.buyerQuery) appliedChips.push({ key: 'buyerQuery', label: `Thu mua: ${plan.buyerQuery}` });
  const activeVarieties = Array.from(
    new Set([
      ...(plan.varietyQuery ? [plan.varietyQuery] : []),
      ...(plan.varieties || []),
    ].filter(Boolean))
  );
  if (activeVarieties.length > 1) {
    appliedChips.push({ key: 'varieties', label: `Giống: ${activeVarieties.join(', ')}` });
  } else if (activeVarieties.length === 1) {
    appliedChips.push({ key: 'varietyQuery', label: `Giống: ${activeVarieties[0]}` });
  }
  if (plan.vehicleQuery) appliedChips.push({ key: 'vehicleQuery', label: `PT: ${plan.vehicleQuery}` });
  if (plan.lotCodeQuery) appliedChips.push({ key: 'lotCodeQuery', label: `Mã lô: ${plan.lotCodeQuery}` });
  if (plan.contractNoQuery) appliedChips.push({ key: 'contractNoQuery', label: `HĐ: ${plan.contractNoQuery}` });
  if (plan.facilityQuery) appliedChips.push({ key: 'facilityQuery', label: `Nơi nhập: ${plan.facilityQuery}` });
  if (plan.teamQuery) appliedChips.push({ key: 'teamQuery', label: `Đội: ${plan.teamQuery}` });
  if (plan.missingPriceOnly) appliedChips.push({ key: 'missingPriceOnly', label: 'Chưa có giá' });
  if (plan.minWeightKg != null) {
    appliedChips.push({
      key: 'minWeightKg',
      label: `KL >= ${plan.minWeightKg.toLocaleString('vi-VN')} kg`,
    });
  }
  if (plan.maxWeightKg != null) {
    appliedChips.push({
      key: 'maxWeightKg',
      label: `KL <= ${plan.maxWeightKg.toLocaleString('vi-VN')} kg`,
    });
  }
  if (plan.minHaoHutPct != null) {
    appliedChips.push({ key: 'minHaoHutPct', label: `Hao hụt >= ${plan.minHaoHutPct}%` });
  }
  if (plan.anomalyMode && plan.anomalyMode !== 'none') {
    const anomLabel: Record<string, string> = {
      missing_price: 'Cảnh báo: Thiếu giá',
      stale_unweighed_fresh: 'Cảnh báo: Chưa cân sấy > 2 ngày',
      dry_not_arrived: 'Cảnh báo: PT khô chưa về / chờ NSX',
      high_loss: `Cảnh báo: Hao hụt >= ${HIGH_LOSS_THRESHOLD_PCT}%`,
      duplicate_candidate: 'Cảnh báo: Nghi trùng phiếu',
    };
    appliedChips.push({ key: 'anomalyMode', label: anomLabel[plan.anomalyMode] });
  }
  if (plan.textQuery) appliedChips.push({ key: 'textQuery', label: `Từ khóa: ${plan.textQuery}` });

  const planExplanation =
    appliedChips.length > 0
      ? appliedChips.map((c) => c.label).join(' · ')
      : 'Đang hiển thị toàn bộ dữ liệu đã nạp';

  // Gợi ý ngày mới nhất có trong file nếu lọc "Hôm nay" / "Hôm qua" ra 0 dòng
  let fallbackLatestDateHint: string | null = null;
  if (sorted.length === 0 && (plan.dateMode === 'today' || plan.dateMode === 'yesterday') && pool.length > 0) {
    const maxTs = pool.reduce((m, r) => (r.dateTs > m ? r.dateTs : m), 0);
    const maxRow = pool.find((r) => r.dateTs === maxTs);
    if (maxRow) {
      fallbackLatestDateHint = maxRow.ngayCan;
    }
  }

  const availabilitySummary = buildAvailabilitySummary(sorted, nonDateMatchedPool, plan);

  return {
    rows: sorted,
    buyerSummary,
    supplierSummary,
    summaries,
    anomalies,
    planExplanation,
    totals: buildTotals(sorted),
    appliedChips,
    fallbackLatestDateHint,
    availabilitySummary,
  };
}
