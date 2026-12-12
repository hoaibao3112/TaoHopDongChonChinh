import { z } from 'zod';
import { normalizeAsciiHeader, parseExcelDateInfo } from '@/lib/rice-stats/excel-utils';
import {
  AppliedFilterChip,
  RiceAvailabilitySummary,
  RiceDatasetScope,
  RiceFilterExecutionResult,
  RiceFilterPlan,
  RiceFilterTotals,
  RiceQueryRow,
} from './types';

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
  vehicleQuery: z.string().nullable().optional(),
  lotCodeQuery: z.string().nullable().optional(),
  contractNoQuery: z.string().nullable().optional(),
  facilityQuery: z.string().nullable().optional(),
  teamQuery: z.string().nullable().optional(),
  textQuery: z.string().nullable().optional(),
  missingPriceOnly: z.boolean().default(false),
  minWeightKg: z.number().nonnegative().nullable().optional(),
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

/** Đọc ngày được nhắc trong câu: hôm nay / hôm qua / dd/mm (/yyyy). Trả về dd/mm/yyyy hoặc null. */
function resolveQueryDmy(q: string, todayDmy: string, currentYear: string): string | null {
  if (q.includes('HOM NAY') || q.includes('NGAY NAY')) return todayDmy;
  if (q.includes('HOM QUA')) return shiftDmy(todayDmy, -1);
  const m = q.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
  if (!m) return null;
  let yyyy = m[3] || currentYear;
  if (yyyy.length === 2) yyyy = `20${yyyy}`;
  return `${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}/${yyyy}`;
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

  const mentionsFresh = q.includes('LUA TUOI') || q.includes('NHAP SAY') || q.includes('SAU SAY') || q.includes('CHUA CAN SAY');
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

  // Ngày cân
  if (q.includes('HOM NAY') || q.includes('NGAY NAY')) {
    plan.dateMode = 'today';
  } else if (q.includes('HOM QUA')) {
    plan.dateMode = 'yesterday';
  } else if (q.includes('TUAN NAY')) {
    plan.dateMode = 'this_week';
  } else if (q.includes('THANG NAY')) {
    plan.dateMode = 'this_month';
  } else if (q.includes('MOI NHAT') || q.includes('GAN NHAT')) {
    plan.dateMode = 'latest_in_file';
  } else {
    const exactDate = q.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
    const lastDaysMatch = q.match(/(\d{1,2})\s+NGAY/);
    const monthMatch = q.match(/THANG\s*(\d{1,2})(?:\s*[\/\-NAM]*\s*(\d{4}))?/);

    if (exactDate) {
      const dd = exactDate[1].padStart(2, '0');
      const mm = exactDate[2].padStart(2, '0');
      let yyyy = exactDate[3] || currentYear;
      if (yyyy.length === 2) yyyy = `20${yyyy}`;
      plan.dateMode = 'exact_date';
      plan.dateValue = `${dd}/${mm}/${yyyy}`;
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
  if (q.includes('CHUA CO GIA') || q.includes('THIEU GIA') || q.includes('CHUA DIEN GIA')) {
    plan.missingPriceOnly = true;
  }

  // Loại lúa
  if (q.includes('OM18') || q.includes('OM 18')) plan.varietyQuery = 'OM18';
  else if (q.includes('DT8') || q.includes('DAI THOM')) plan.varietyQuery = 'ĐT8';
  else if (q.includes('5451')) plan.varietyQuery = '5451';
  else if (q.includes('ST25') || q.includes('ST 25')) plan.varietyQuery = 'ST25';
  else if (q.includes('ST24') || q.includes('ST 24')) plan.varietyQuery = 'ST24';
  else if (q.includes('STCPC')) plan.varietyQuery = 'STCPC';
  else if (q.includes('NEP')) plan.varietyQuery = 'NẾP';
  else if (q.includes('504')) plan.varietyQuery = '504';
  else if (q.includes('JASMINE')) plan.varietyQuery = 'JASMINE';
  else if (q.includes('JAPONICA') || q.includes('DS1')) plan.varietyQuery = 'JAPONICA';
  else if (q.includes('RVT')) plan.varietyQuery = 'RVT';
  else if (q.includes('CA NGAY')) plan.varietyQuery = 'CÀ NGAY';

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
  // lọc theo NGÀY XAY (không phải ngày cân). Lô được giữ khi ngày xay trống hoặc sau ngày đó.
  if (q.includes('CHUA XAY')) {
    let asOf: string | null = null;
    if (q.includes('HOM NAY') || q.includes('NGAY NAY')) {
      asOf = todayDmy;
    } else if (q.includes('HOM QUA')) {
      asOf = shiftDmy(todayDmy, -1);
    } else {
      const m = q.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
      if (m) {
        let yyyy = m[3] || currentYear;
        if (yyyy.length === 2) yyyy = `20${yyyy}`;
        asOf = `${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}/${yyyy}`;
      }
    }
    if (asOf) {
      plan.millAsOfDmy = asOf;
      plan.dateMode = 'all';
      plan.dateValue = null;
      plan.dryingStatus = 'all';
      plan.dryStatus = 'all';
    }
  }

  // "KCS nào nhận hàng", "ai nhận hàng", "nhân viên nào nhận": hiện bảng tổng hợp theo KCS
  if (q.includes('KCS NAO') || q.includes('AI NHAN') || q.includes('NHAN VIEN NAO') || q.includes('NHAN HANG')) {
    plan.showBuyerSummary = true;
  }

  // "xay hôm nay" / "đã xay ngày 11/12" / "hôm qua xay bao nhiêu": lô xay ĐÚNG ngày đó
  if (!q.includes('CHUA XAY') && q.includes('XAY')) {
    const onDay = resolveQueryDmy(q, todayDmy, currentYear);
    if (onDay) {
      plan.millOnDmy = onDay;
      plan.dateMode = 'all';
      plan.dateValue = null;
      plan.dryingStatus = 'all';
      plan.dryStatus = 'all';
    }
  }

  // "NCC nào giao hôm nay", "nhà cung cấp nào giao hàng": tổng hợp theo nhà cung cấp
  if (q.includes('NCC NAO') || q.includes('NHA CUNG CAP NAO') || q.includes('GIAO HANG')) {
    plan.showSupplierSummary = true;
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
    const minTs = parseDmyTs(plan.dateValue);
    const maxTs = parseDmyTs(plan.dateEndValue);
    return {
      exactTs: null,
      monthKey: null,
      minTs,
      maxTs,
      resolvedLabel:
        plan.dateValue && plan.dateEndValue
          ? `Từ ${plan.dateValue} đến ${plan.dateEndValue}`
          : plan.dateValue || null,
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

function passesNonDateFilters(row: RiceQueryRow, plan: RiceFilterPlan): boolean {
  if (row.source === 'fresh') {
    if (plan.dryingStatus === 'not_weighed_drying' && !row.isNotWeighedDrying) return false;
    if (plan.dryingStatus === 'waiting_intake' && !row.isWaitingIntakeDrying) return false;
    if (plan.dryingStatus === 'weighed_drying' && row.canThucTeKg <= 0) return false;
    if (plan.dryingStatus === 'no_dry_output' && row.luaKhoSauSayKg > 0) return false;
    if (plan.millAsOfDmy) {
      const asOfKey = dmyToKey(plan.millAsOfDmy);
      const xayKey = dmyToKey(row.ngayXay);
      if (xayKey !== 0 && xayKey <= asOfKey) return false; // đã xay trong/trước ngày này
    }
    if (plan.millOnDmy && dmyToKey(row.ngayXay) !== dmyToKey(plan.millOnDmy)) return false;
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

  if (plan.paymentStatus === 'unpaid' && !row.isUnpaid) return false;
  if (plan.paymentStatus === 'paid' && row.isUnpaid) return false;
  if (plan.paymentStatus === 'advance_only' && row.tamUng <= 0) return false;

  if (plan.supplierQuery && !matchesFuzzyField(row.nhaCungCap, plan.supplierQuery)) return false;
  if (plan.buyerQuery && !matchesFuzzyField(row.nhanVienThuMua, plan.buyerQuery)) return false;
  if (plan.varietyQuery && !matchesVariety(row, plan.varietyQuery)) return false;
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

  const dateBounds = resolveTargetDateBounds(pool, plan, todayDmy);

  const nonDateMatchedPool = pool.filter((row) => passesNonDateFilters(row, plan));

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

  let buyerSummary: { buyer: string; count: number; kg: number; tons: number }[] | undefined;
  if (plan.showBuyerSummary) {
    const byBuyer = new Map<string, { buyer: string; count: number; kg: number; tons: number }>();
    for (const r of filtered) {
      const name = (r.nhanVienThuMua || '').trim() || '(không rõ)';
      const cur = byBuyer.get(name) || { buyer: name, count: 0, kg: 0, tons: 0 };
      cur.count += 1;
      cur.kg += r.soLuongKg || 0;
      cur.tons = cur.kg / 1000;
      byBuyer.set(name, cur);
    }
    buyerSummary = Array.from(byBuyer.values()).sort((a, b) => b.kg - a.kg);
  }

  let supplierSummary: { buyer: string; count: number; kg: number; tons: number }[] | undefined;
  if (plan.showSupplierSummary) {
    const bySupplier = new Map<string, { buyer: string; count: number; kg: number; tons: number }>();
    for (const r of filtered) {
      const name = (r.nhaCungCap || '').trim() || '(không rõ)';
      const cur = bySupplier.get(name) || { buyer: name, count: 0, kg: 0, tons: 0 };
      cur.count += 1;
      cur.kg += r.soLuongKg || 0;
      cur.tons = cur.kg / 1000;
      bySupplier.set(name, cur);
    }
    supplierSummary = Array.from(bySupplier.values()).sort((a, b) => b.kg - a.kg);
  }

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
    appliedChips.push({ key: 'dryingStatus', label: `Xay ngày ${plan.millOnDmy}` });
  }
  if (plan.millAsOfDmy) {
    appliedChips.push({ key: 'dryingStatus', label: `Chưa xay tính đến ${plan.millAsOfDmy}` });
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
  if (plan.varietyQuery) appliedChips.push({ key: 'varietyQuery', label: `Giống: ${plan.varietyQuery}` });
  if (plan.vehicleQuery) appliedChips.push({ key: 'vehicleQuery', label: `PT: ${plan.vehicleQuery}` });
  if (plan.lotCodeQuery) appliedChips.push({ key: 'lotCodeQuery', label: `Mã lô: ${plan.lotCodeQuery}` });
  if (plan.contractNoQuery) appliedChips.push({ key: 'contractNoQuery', label: `HĐ: ${plan.contractNoQuery}` });
  if (plan.facilityQuery) appliedChips.push({ key: 'facilityQuery', label: `Nơi nhập: ${plan.facilityQuery}` });
  if (plan.teamQuery) appliedChips.push({ key: 'teamQuery', label: `Đội: ${plan.teamQuery}` });
  if (plan.missingPriceOnly) appliedChips.push({ key: 'missingPriceOnly', label: 'Chưa có giá' });
  if (plan.textQuery) appliedChips.push({ key: 'textQuery', label: `Từ khóa: ${plan.textQuery}` });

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
    totals: buildTotals(sorted),
    appliedChips,
    fallbackLatestDateHint,
    availabilitySummary,
  };
}
