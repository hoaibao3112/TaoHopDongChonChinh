import {
  GeneratedContractExcelReport,
  formatCompactDateRanges,
  formatIsoToDmy,
  getVietnameseWeekdayUpper,
} from './contractExcelToReport';

export type PaddyGroup = 'fresh' | 'dry' | 'glutinous';

export interface VisualVarietyColorStyle {
  bg: string;
  border: string;
  text: string;
  accent: string;
}

export interface VisualVarietyItem {
  key: string;
  label: string;
  shortLabel: string;
  isDry: boolean;
  isHomePaddy: boolean;
  paddyGroup: PaddyGroup;
  totalKg: number;
  confirmedKg: number;
  projectedKg: number;
}

export interface VisualVarietySlice {
  key: string;
  label: string;
  shortLabel: string;
  kg: number;
  isDry: boolean;
  isHomePaddy: boolean;
  paddyGroup: PaddyGroup;
}

export interface VisualContractDay {
  id: string;
  dateIso: string;
  dateDisplay: string;
  shortDateLabel: string;
  weekdayLabel: string;
  totalKg: number;
  confirmedKg: number;
  projectedKg: number;
  status: 'confirmed' | 'projected' | 'mixed';
  isChangedByNewContract: boolean;
  items: VisualVarietyItem[];
  confirmedItems: VisualVarietySlice[];
  projectedItems: VisualVarietySlice[];
}

export interface VisualContractWeek {
  id: string;
  weekMondayIso: string;
  startDateIso: string;
  endDateIso: string;
  dateRangeLabel: string;
  dayCount: number;
  totalKg: number;
  confirmedKg: number;
  projectedKg: number;
  status: 'confirmed' | 'projected' | 'mixed';
  hasNewContractChange: boolean;
  changedDateRangesLabel: string;
  confirmedItems: VisualVarietySlice[];
  projectedItems: VisualVarietySlice[];
  days: VisualContractDay[];
}

export interface VisualVarietySummary {
  key: string;
  label: string;
  shortLabel: string;
  isDry: boolean;
  paddyGroup: PaddyGroup;
  hasHomePaddy: boolean;
  totalKg: number;
  confirmedKg: number;
  projectedKg: number;
  sharePct: number;
}

export interface VisualCategoryTotals {
  freshKg: number;
  dryKg: number;
  glutinousKg: number;
}

export interface VisualContractReport {
  reportDateDisplay: string;
  fromDateDisplay: string;
  toDateDisplay: string;
  changeSummaryText: string;
  newlySignedDateDisplay: string;
  kcsLabel: string;
  viewMode: 'tiered' | 'all';
  detailDayLimit: number;
  totalDays: number;
  displayRowCount: number;
  totalKg: number;
  confirmedKg: number;
  projectedKg: number;
  categoryTotals: VisualCategoryTotals;
  varietySummaries: VisualVarietySummary[];
  nearDays: VisualContractDay[];
  futureWeeks: VisualContractWeek[];
  allWeeks: VisualContractWeek[];
  allDays: VisualContractDay[];
}

export interface BuildVisualReportOptions {
  viewMode?: 'tiered' | 'all';
  detailDayLimit?: number;
  newlySignedDateIso?: string;
  kcsLabel?: string;
}

interface RawDayInput {
  dateIso: string;
  dateDisplay: string;
  weekdayLabel: string;
  totalKg: number;
  status: 'confirmed' | 'projected' | 'mixed';
  isChangedByNewContract: boolean;
  items: VisualVarietyItem[];
}

function dmyToIso(dmy: string): string {
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return '';
  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${yyyy}-${mm}-${dd}`;
}

function addDaysIsoLocal(iso: string, days: number): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function getIsoWeekMondayIso(dateIso: string): string {
  const dt = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateIso;
  const day = dt.getUTCDay();
  const offset = (day + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - offset);
  return dt.toISOString().slice(0, 10);
}

function parseViNumber(numStr: string): number {
  const cleaned = numStr.trim().replace(/\./g, '').replace(',', '.');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function formatTonsNumber(kg: number): string {
  const tons = kg / 1000;
  const rounded = Math.round(tons * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) < 0.05) {
    return new Intl.NumberFormat('vi-VN', {
      maximumFractionDigits: 0,
    }).format(Math.round(rounded));
  }
  return new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(rounded);
}

export function formatTonsCompact(kg: number): string {
  return `${formatTonsNumber(kg)}T`;
}

export function formatWeekdayDisplay(upperWeekday: string): string {
  const up = upperWeekday.trim().toUpperCase();
  if (!up) return '';
  if (up === 'CHỦ NHẬT') return 'Chủ nhật';
  const m = up.match(/^THỨ\s+(.+)$/);
  if (m) return `Thứ ${m[1]}`;
  return upperWeekday.trim();
}

function formatVarietyTokenName(rawVariety: string): string {
  const clean = rawVariety.trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  const up = clean.toUpperCase();
  if (/\d/.test(up) || up.length <= 4) {
    return up;
  }
  return up
    .toLowerCase()
    .split(' ')
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

function detectPaddyGroup(fullLabel: string, isDry: boolean): PaddyGroup {
  const up = fullLabel.toUpperCase();
  if (up.includes('NẾP') || up.includes('NEP')) return 'glutinous';
  if (isDry) return 'dry';
  return 'fresh';
}

export function buildShortVarietyLabel(fullLabel: string): {
  shortLabel: string;
  isDry: boolean;
  paddyGroup: PaddyGroup;
} {
  const clean = fullLabel.trim().replace(/\s+/g, ' ');
  const up = clean.toUpperCase();

  if (up.startsWith('NẾP KHÔ') || up.startsWith('NEP KHO')) {
    return { shortLabel: 'Nếp khô', isDry: true, paddyGroup: 'glutinous' };
  }
  if (up.startsWith('NẾP TƯƠI') || up.startsWith('NEP TUOI') || up === 'NẾP') {
    return { shortLabel: 'Nếp tươi', isDry: false, paddyGroup: 'glutinous' };
  }
  if (up.startsWith('LÚA KHÔ') || up.startsWith('LUA KHO')) {
    const rest = clean.replace(/^l[úu]a\s+kh[ôo]\s*/i, '');
    const formatted = formatVarietyTokenName(rest);
    return {
      shortLabel: formatted ? `Khô ${formatted}` : 'Lúa khô',
      isDry: true,
      paddyGroup: 'dry',
    };
  }
  if (up.startsWith('LÚA TƯƠI') || up.startsWith('LUA TUOI')) {
    const rest = clean.replace(/^l[úu]a\s+t[ươuo]+i\s*/i, '');
    const formatted = formatVarietyTokenName(rest);
    return {
      shortLabel: formatted || 'Lúa tươi',
      isDry: false,
      paddyGroup: 'fresh',
    };
  }
  const isDry = up.includes('KHÔ') || up.includes('KHO');
  return {
    shortLabel: formatVarietyTokenName(clean),
    isDry,
    paddyGroup: detectPaddyGroup(clean, isDry),
  };
}

export function getVarietyColorStyle(shortLabel: string, isDry = false): VisualVarietyColorStyle {
  const up = shortLabel.toUpperCase();
  if (up.includes('NẾP')) {
    return { bg: '#fefce8', border: '#fde047', text: '#a16207', accent: '#ca8a04' };
  }
  if (isDry) {
    return { bg: '#fffbeb', border: '#fde68a', text: '#92400e', accent: '#d97706' };
  }
  return { bg: '#f4f4f5', border: '#d4d4d8', text: '#27272a', accent: '#047857' };
}

function mergeDayVarieties(
  rawItems: Array<{
    label: string;
    kg: number;
    confirmedKg?: number;
    projectedKg?: number;
    isProjected?: boolean;
    isHomePaddy?: boolean;
  }>
): VisualVarietyItem[] {
  const map = new Map<string, VisualVarietyItem>();

  for (const raw of rawItems) {
    if (!raw.kg || raw.kg <= 0) continue;
    const cleanLabel = raw.label.trim().replace(/\s+/g, ' ');
    const isHomePaddy = Boolean(raw.isHomePaddy);
    const { shortLabel, isDry, paddyGroup } = buildShortVarietyLabel(cleanLabel);
    const key = `${cleanLabel.toUpperCase()}__${isHomePaddy ? 'home' : 'ext'}`;

    const conf =
      raw.confirmedKg !== undefined
        ? raw.confirmedKg
        : raw.isProjected
          ? 0
          : raw.kg;
    const proj =
      raw.projectedKg !== undefined
        ? raw.projectedKg
        : raw.isProjected
          ? raw.kg
          : 0;

    const existing = map.get(key);
    if (existing) {
      existing.totalKg += raw.kg;
      existing.confirmedKg += conf;
      existing.projectedKg += proj;
    } else {
      map.set(key, {
        key,
        label: cleanLabel,
        shortLabel,
        isDry,
        isHomePaddy,
        paddyGroup,
        totalKg: raw.kg,
        confirmedKg: conf,
        projectedKg: proj,
      });
    }
  }

  return Array.from(map.values()).sort(
    (a, b) =>
      b.totalKg - a.totalKg ||
      a.shortLabel.localeCompare(b.shortLabel, 'vi') ||
      Number(a.isHomePaddy) - Number(b.isHomePaddy)
  );
}

function splitSlicesFromItems(items: VisualVarietyItem[]): {
  confirmedItems: VisualVarietySlice[];
  projectedItems: VisualVarietySlice[];
} {
  const confirmedItems: VisualVarietySlice[] = [];
  const projectedItems: VisualVarietySlice[] = [];

  for (const item of items) {
    if (item.confirmedKg > 0) {
      confirmedItems.push({
        key: `${item.key}__c`,
        label: item.label,
        shortLabel: item.shortLabel,
        kg: item.confirmedKg,
        isDry: item.isDry,
        isHomePaddy: item.isHomePaddy,
        paddyGroup: item.paddyGroup,
      });
    }
    if (item.projectedKg > 0) {
      projectedItems.push({
        key: `${item.key}__p`,
        label: item.label,
        shortLabel: item.shortLabel,
        kg: item.projectedKg,
        isDry: item.isDry,
        isHomePaddy: item.isHomePaddy,
        paddyGroup: item.paddyGroup,
      });
    }
  }

  const sortSlices = (a: VisualVarietySlice, b: VisualVarietySlice) =>
    b.kg - a.kg ||
    a.shortLabel.localeCompare(b.shortLabel, 'vi') ||
    Number(a.isHomePaddy) - Number(b.isHomePaddy);

  confirmedItems.sort(sortSlices);
  projectedItems.sort(sortSlices);

  return { confirmedItems, projectedItems };
}

function formatDateRangeShort(startIso: string, endIso: string): string {
  const [y1, m1, d1] = startIso.split('-');
  const [y2, m2, d2] = endIso.split('-');
  if (!y1 || !y2) return startIso;
  if (startIso === endIso) return `${d1}/${m1}`;
  if (y1 === y2 && m1 === m2) return `${d1}–${d2}/${m2}`;
  return `${d1}/${m1}–${d2}/${m2}`;
}

function toVisualContractDay(day: RawDayInput): VisualContractDay {
  let confirmedKg = day.items.reduce((s, it) => s + it.confirmedKg, 0);
  let projectedKg = day.items.reduce((s, it) => s + it.projectedKg, 0);
  const itemSumKg = confirmedKg + projectedKg;

  if (day.totalKg > itemSumKg) {
    const diff = day.totalKg - itemSumKg;
    if (day.status === 'projected') projectedKg += diff;
    else confirmedKg += diff;
  }

  const status: VisualContractDay['status'] =
    projectedKg === 0
      ? 'confirmed'
      : confirmedKg === 0
        ? 'projected'
        : 'mixed';

  const [, mm, dd] = day.dateIso.split('-');
  const { confirmedItems, projectedItems } = splitSlicesFromItems(day.items);

  return {
    id: day.dateIso,
    dateIso: day.dateIso,
    dateDisplay: day.dateDisplay,
    shortDateLabel: dd && mm ? `${dd}/${mm}` : day.dateDisplay,
    weekdayLabel: formatWeekdayDisplay(day.weekdayLabel),
    totalKg: day.totalKg,
    confirmedKg,
    projectedKg,
    status,
    isChangedByNewContract: day.isChangedByNewContract,
    items: day.items,
    confirmedItems,
    projectedItems,
  };
}

function groupDaysByCalendarWeek(days: VisualContractDay[]): VisualContractWeek[] {
  if (days.length === 0) return [];

  const weekBuckets = new Map<string, VisualContractDay[]>();
  for (const day of days) {
    const mondayIso = getIsoWeekMondayIso(day.dateIso);
    const list = weekBuckets.get(mondayIso) || [];
    list.push(day);
    weekBuckets.set(mondayIso, list);
  }

  const sortedMondays = Array.from(weekBuckets.keys()).sort();
  return sortedMondays.map((mondayIso) => {
    const weekDays = weekBuckets.get(mondayIso) || [];
    const first = weekDays[0];
    const last = weekDays[weekDays.length - 1];

    let totalKg = 0;
    let confirmedKg = 0;
    let projectedKg = 0;
    const rawItems: Array<{
      label: string;
      kg: number;
      confirmedKg: number;
      projectedKg: number;
      isHomePaddy: boolean;
    }> = [];
    const changedIsos: string[] = [];

    for (const d of weekDays) {
      totalKg += d.totalKg;
      confirmedKg += d.confirmedKg;
      projectedKg += d.projectedKg;
      if (d.isChangedByNewContract) changedIsos.push(d.dateIso);
      for (const it of d.items) {
        rawItems.push({
          label: it.label,
          kg: it.totalKg,
          confirmedKg: it.confirmedKg,
          projectedKg: it.projectedKg,
          isHomePaddy: it.isHomePaddy,
        });
      }
    }

    const mergedWeekItems = mergeDayVarieties(rawItems);
    const { confirmedItems, projectedItems } = splitSlicesFromItems(mergedWeekItems);
    const status: VisualContractWeek['status'] =
      projectedKg === 0
        ? 'confirmed'
        : confirmedKg === 0
          ? 'projected'
          : 'mixed';

    return {
      id: `week_${first.dateIso}_${last.dateIso}`,
      weekMondayIso: mondayIso,
      startDateIso: first.dateIso,
      endDateIso: last.dateIso,
      dateRangeLabel: formatDateRangeShort(first.dateIso, last.dateIso),
      dayCount: weekDays.length,
      totalKg,
      confirmedKg,
      projectedKg,
      status,
      hasNewContractChange: changedIsos.length > 0,
      changedDateRangesLabel:
        changedIsos.length > 0 ? formatCompactDateRanges(changedIsos, false) : '',
      confirmedItems,
      projectedItems,
      days: weekDays,
    };
  });
}

function finalizeVisualReport(params: {
  days: RawDayInput[];
  reportDateDisplay: string;
  fromDateDisplay: string;
  toDateDisplay: string;
  changeSummaryText: string;
  newlySignedDateDisplay: string;
  kcsLabel: string;
  viewMode: 'tiered' | 'all';
  detailDayLimit: number;
}): VisualContractReport {
  const sortedRaw = [...params.days].sort((a, b) => a.dateIso.localeCompare(b.dateIso));
  const allDays = sortedRaw.map(toVisualContractDay);

  let totalKg = 0;
  let confirmedKg = 0;
  let projectedKg = 0;
  const categoryTotals: VisualCategoryTotals = {
    freshKg: 0,
    dryKg: 0,
    glutinousKg: 0,
  };
  const varietyMap = new Map<string, Omit<VisualVarietySummary, 'sharePct'>>();

  for (const day of allDays) {
    totalKg += day.totalKg;
    confirmedKg += day.confirmedKg;
    projectedKg += day.projectedKg;

    let itemsTotalForDay = 0;
    for (const item of day.items) {
      itemsTotalForDay += item.totalKg;
      if (item.paddyGroup === 'glutinous') categoryTotals.glutinousKg += item.totalKg;
      else if (item.paddyGroup === 'dry') categoryTotals.dryKg += item.totalKg;
      else categoryTotals.freshKg += item.totalKg;

      const sumKey = item.label.toUpperCase();
      const existing = varietyMap.get(sumKey);
      if (existing) {
        existing.totalKg += item.totalKg;
        existing.confirmedKg += item.confirmedKg;
        existing.projectedKg += item.projectedKg;
        if (item.isHomePaddy) existing.hasHomePaddy = true;
      } else {
        varietyMap.set(sumKey, {
          key: sumKey,
          label: item.label,
          shortLabel: item.shortLabel,
          isDry: item.isDry,
          paddyGroup: item.paddyGroup,
          hasHomePaddy: item.isHomePaddy,
          totalKg: item.totalKg,
          confirmedKg: item.confirmedKg,
          projectedKg: item.projectedKg,
        });
      }
    }

    if (day.totalKg > itemsTotalForDay) {
      categoryTotals.freshKg += day.totalKg - itemsTotalForDay;
    }
  }

  const varietySummaries: VisualVarietySummary[] = Array.from(varietyMap.values())
    .map((v) => ({
      ...v,
      sharePct: totalKg > 0 ? Math.round((v.totalKg / totalKg) * 100) : 0,
    }))
    .sort((a, b) => b.totalKg - a.totalKg || a.shortLabel.localeCompare(b.shortLabel, 'vi'));

  const limit =
    params.viewMode === 'all'
      ? allDays.length
      : Math.max(1, params.detailDayLimit);
  const nearDays = allDays.slice(0, limit);
  const remainingDays = params.viewMode === 'all' ? [] : allDays.slice(limit);
  const futureWeeks = groupDaysByCalendarWeek(remainingDays);
  const allWeeks = groupDaysByCalendarWeek(allDays);
  const displayRowCount = nearDays.length + futureWeeks.length;

  return {
    reportDateDisplay: params.reportDateDisplay,
    fromDateDisplay:
      params.fromDateDisplay || (allDays[0]?.dateDisplay ?? ''),
    toDateDisplay:
      params.toDateDisplay || (allDays[allDays.length - 1]?.dateDisplay ?? ''),
    changeSummaryText: params.changeSummaryText,
    newlySignedDateDisplay: params.newlySignedDateDisplay,
    kcsLabel: params.kcsLabel,
    viewMode: params.viewMode,
    detailDayLimit: limit,
    totalDays: allDays.length,
    displayRowCount,
    totalKg,
    confirmedKg,
    projectedKg,
    categoryTotals,
    varietySummaries,
    nearDays,
    futureWeeks,
    allWeeks,
    allDays,
  };
}

/**
 * Chuyển kết quả từ `generateContractReportFromExcelBuffer` sang cấu trúc Báo Cáo Hình Ảnh phân tầng 7 ngày + tuần.
 */
export function buildVisualContractReportFromExcel(
  excelReport: GeneratedContractExcelReport,
  meta: {
    reportDateIso: string;
    fromDateIso: string;
    newlySignedDateIso?: string;
    kcsFilter?: string;
    viewMode?: 'tiered' | 'all';
    detailDayLimit?: number;
  }
): VisualContractReport {
  const changedSet = new Set(excelReport.affectedChangeDates);
  const days: RawDayInput[] = excelReport.days.map((d) => {
    const items = mergeDayVarieties(
      d.items.map((it) => ({
        label: it.label,
        kg: it.kg,
        isProjected: it.isProjected,
        isHomePaddy: it.isHomePaddy,
      }))
    );
    return {
      dateIso: d.dateIso,
      dateDisplay: d.dateDisplay,
      weekdayLabel: d.weekdayLabel,
      totalKg: d.totalKg,
      status: d.status,
      isChangedByNewContract: changedSet.has(d.dateIso),
      items,
    };
  });

  const newlySignedDisplay = meta.newlySignedDateIso
    ? formatIsoToDmy(meta.newlySignedDateIso)
    : '';

  let changeSummaryText = '';
  if (excelReport.affectedChangeDates.length > 0 && newlySignedDisplay) {
    const rangeText = formatCompactDateRanges(excelReport.affectedChangeDates, false);
    const newRows = excelReport.filteredRows.filter(
      (r) => r.signDate === meta.newlySignedDateIso && r.planKg > 0
    );
    const newAddedKg = newRows.reduce((s, r) => s + r.planKg, 0);

    if (newAddedKg > 0) {
      const varTotals = new Map<string, number>();
      for (const r of newRows) {
        const cat = r.paddyCategory.trim();
        const type = r.riceType.trim();
        const rawLabel =
          cat.toUpperCase().includes('NẾP') ? cat : `${cat} ${type}`.trim();
        const { shortLabel } = buildShortVarietyLabel(rawLabel);
        varTotals.set(shortLabel, (varTotals.get(shortLabel) ?? 0) + r.planKg);
      }
      const sortedNames = Array.from(varTotals.entries())
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'))
        .map(([name]) => name);
      const topNames =
        sortedNames.length > 3
          ? `${sortedNames.slice(0, 3).join(', ')}, ...`
          : sortedNames.join(', ');
      changeSummaryText = `HĐ ký mới ${newlySignedDisplay} (+${formatTonsNumber(newAddedKg)} tấn${topNames ? `: ${topNames}` : ''}) · Tác động ${rangeText}`;
    } else {
      changeSummaryText = `Thay đổi ${rangeText} (HĐ ký mới ${newlySignedDisplay})`;
    }
  }

  return finalizeVisualReport({
    days,
    reportDateDisplay: meta.reportDateIso ? formatIsoToDmy(meta.reportDateIso) : '',
    fromDateDisplay: meta.fromDateIso ? formatIsoToDmy(meta.fromDateIso) : '',
    toDateDisplay: days[days.length - 1]?.dateDisplay ?? '',
    changeSummaryText,
    newlySignedDateDisplay: newlySignedDisplay,
    kcsLabel: meta.kcsFilter && meta.kcsFilter !== 'ALL' ? meta.kcsFilter.toUpperCase() : '',
    viewMode: meta.viewMode ?? 'tiered',
    detailDayLimit: meta.detailDayLimit ?? 7,
  });
}

function extractChangedDatesFromIntro(introLine: string): {
  changedIsoSet: Set<string>;
  changedDisplayRanges: string;
} {
  const changedIsoSet = new Set<string>();
  const m = introLine.match(
    /Thay\s+đổi\s+kế\s+hoạch(?:\s+nhận)?\s+(.+?)(?:do\s+phát\s+sinh|\.|$)/i
  );
  if (!m) {
    return { changedIsoSet, changedDisplayRanges: '' };
  }

  const clause = m[1].trim();
  const rangeRe =
    /từ\s+ngày\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s+đến(?:\s+ngày)?\s+(\d{1,2}\/\d{1,2}\/\d{2,4})/gi;
  let stripped = clause;
  for (const rm of clause.matchAll(rangeRe)) {
    const startIso = dmyToIso(rm[1]);
    const endIso = dmyToIso(rm[2]);
    if (startIso && endIso && startIso <= endIso) {
      let cur = startIso;
      for (let guard = 0; guard < 120 && cur <= endIso; guard++) {
        changedIsoSet.add(cur);
        cur = addDaysIsoLocal(cur, 1);
      }
    }
    stripped = stripped.replace(rm[0], ' ');
  }

  const singleRe = /(\d{1,2}\/\d{1,2}\/\d{2,4})/g;
  for (const sm of stripped.matchAll(singleRe)) {
    const iso = dmyToIso(sm[1]);
    if (iso) changedIsoSet.add(iso);
  }

  const sortedChanged = Array.from(changedIsoSet).sort();
  return {
    changedIsoSet,
    changedDisplayRanges:
      sortedChanged.length > 0 ? formatCompactDateRanges(sortedChanged, false) : '',
  };
}

/**
 * Chuyển đổi văn bản báo cáo kế hoạch hợp đồng thành cấu trúc Báo Cáo Hình Ảnh phân tầng 7 ngày + tuần.
 */
export function buildVisualContractReportFromText(
  rawText: string,
  options?: BuildVisualReportOptions
): VisualContractReport {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim().replace(/\s{2,}/g, ' '))
    .map((l) => l.replace(/^-([^\s])/, '- $1'))
    .map((l) => l.replace(/\b(Nếp\s+(?:tươi|khô))\s+4625\b/gi, '$1'));

  let kcsLabel = options?.kcsLabel || '';
  let reportDateDisplay = '';
  let fromDateDisplay = '';
  let toDateDisplay = '';
  let newlySignedDateDisplay = '';
  let changedIsoSet = new Set<string>();
  let changedDisplayRanges = '';

  const introBuffer: string[] = [];

  interface TempDay {
    dateIso: string;
    dateDisplay: string;
    weekdayLabel: string;
    headerKg: number;
    headerProjected: boolean;
    rawItems: Array<{
      label: string;
      kg: number;
      confirmedKg: number;
      projectedKg: number;
      isHomePaddy: boolean;
    }>;
  }

  const parsedDays: TempDay[] = [];
  let currentDay: TempDay | null = null;
  let inNoteSection = false;

  const dayHeaderRe =
    /^\d+\.\s*Kế\s+hoạch\s+nhận\s+lúa\s+(CHỦ\s+NHẬT|THỨ\s+\S+)\s+ngày\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s+là\s+([\d.,]+)\s*(kg|tấn)(.*)$/i;
  const bulletRe = /^[-+]\s*(.+?)\s*:\s*([\d.,]+)\s*(kg|tấn)(.*)$/i;

  for (const line of lines) {
    if (!line) continue;
    if (/^GHI CHÚ\s*:/i.test(line)) {
      inNoteSection = true;
      continue;
    }
    if (inNoteSection) continue;

    if (!currentDay && /^KCS\s*:/i.test(line)) {
      kcsLabel = line.replace(/^KCS\s*:\s*/i, '').trim().toUpperCase();
      continue;
    }

    const dayMatch = line.match(dayHeaderRe);
    if (dayMatch) {
      const weekdayLabel = dayMatch[1].toUpperCase();
      const dateDisplay = dayMatch[2];
      const dateIso = dmyToIso(dateDisplay);
      const val = parseViNumber(dayMatch[3]);
      const unit = dayMatch[4].toLowerCase();
      const headerKg = unit === 'tấn' ? Math.round(val * 1000) : Math.round(val);
      const trailing = dayMatch[5] || '';
      const headerProjected = /dự\s*kiến/i.test(trailing);

      currentDay = {
        dateIso,
        dateDisplay,
        weekdayLabel,
        headerKg,
        headerProjected,
        rawItems: [],
      };
      parsedDays.push(currentDay);
      continue;
    }

    if (currentDay) {
      const bm = line.match(bulletRe);
      if (bm) {
        const label = bm[1].trim();
        const val = parseViNumber(bm[2]);
        const unit = bm[3].toLowerCase();
        const kg = unit === 'tấn' ? Math.round(val * 1000) : Math.round(val);
        const trailing = bm[4] || '';
        const isHomePaddy = /LÚA\s+NHÀ/i.test(trailing);

        let confirmedKg = 0;
        let projectedKg = 0;

        const partialConfirmedMatch = trailing.match(
          /trong\s+đó\s+([\d.,]+)\s*(tấn|kg)\s+(?:lượng\s+)?đã\s+chốt/i
        );
        if (partialConfirmedMatch) {
          const partVal = parseViNumber(partialConfirmedMatch[1]);
          const partKg =
            partialConfirmedMatch[2].toLowerCase() === 'tấn'
              ? Math.round(partVal * 1000)
              : Math.round(partVal);
          confirmedKg = Math.min(kg, partKg);
          projectedKg = Math.max(0, kg - confirmedKg);
        } else if (currentDay.headerProjected || /dự\s*kiến/i.test(trailing)) {
          projectedKg = kg;
        } else {
          confirmedKg = kg;
        }

        currentDay.rawItems.push({
          label,
          kg,
          confirmedKg,
          projectedKg,
          isHomePaddy,
        });
      }
      continue;
    }

    if (!/^(?:👉\s*)?Trong đó\s*:/i.test(line)) {
      introBuffer.push(line);
    }
  }

  const introText = introBuffer.join(' ');
  const repMatch = introText.match(/BÁO\s+CÁO\s+ngày\s+(\d{1,2}\/\d{1,2}\/\d{2,4})/i);
  if (repMatch) reportDateDisplay = repMatch[1];

  const periodMatch = introText.match(
    /HỢP\s+ĐỒNG\s+từ\s+ngày\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s+đến(?:\s+ngày)?\s+(\d{1,2}\/\d{1,2}\/\d{2,4})/i
  );
  if (periodMatch) {
    fromDateDisplay = periodMatch[1];
    toDateDisplay = periodMatch[2];
  }

  const signedMatch = introText.match(/ký\s+mới\s+ngày\s+(\d{1,2}\/\d{1,2}\/\d{2,4})/i);
  if (signedMatch) {
    newlySignedDateDisplay = signedMatch[1];
  } else if (options?.newlySignedDateIso) {
    newlySignedDateDisplay = formatIsoToDmy(options.newlySignedDateIso);
  }

  const extracted = extractChangedDatesFromIntro(introText);
  changedIsoSet = extracted.changedIsoSet;
  changedDisplayRanges = extracted.changedDisplayRanges;

  const changeSummaryText =
    changedDisplayRanges && newlySignedDateDisplay
      ? `Thay đổi ${changedDisplayRanges} (HĐ ký mới ${newlySignedDateDisplay})`
      : changedDisplayRanges
        ? `Thay đổi ${changedDisplayRanges}`
        : '';

  const visualDays: RawDayInput[] = parsedDays
    .filter((d) => d.dateIso)
    .map((d) => {
      const items = mergeDayVarieties(d.rawItems);
      const sumItemsKg = items.reduce((s, it) => s + it.totalKg, 0);
      const totalKg = sumItemsKg > 0 ? sumItemsKg : d.headerKg;
      const projKg = items.reduce((s, it) => s + it.projectedKg, 0);
      const status: RawDayInput['status'] =
        items.length === 0
          ? d.headerProjected
            ? 'projected'
            : 'confirmed'
          : projKg === 0
            ? 'confirmed'
            : projKg >= totalKg
              ? 'projected'
              : 'mixed';

      return {
        dateIso: d.dateIso,
        dateDisplay: d.dateDisplay,
        weekdayLabel: d.weekdayLabel || getVietnameseWeekdayUpper(d.dateIso),
        totalKg,
        status,
        isChangedByNewContract: changedIsoSet.has(d.dateIso),
        items,
      };
    });

  return finalizeVisualReport({
    days: visualDays,
    reportDateDisplay,
    fromDateDisplay,
    toDateDisplay,
    changeSummaryText,
    newlySignedDateDisplay,
    kcsLabel,
    viewMode: options?.viewMode ?? 'tiered',
    detailDayLimit: options?.detailDayLimit ?? 7,
  });
}
