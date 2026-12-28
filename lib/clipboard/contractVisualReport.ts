import {
  GeneratedContractExcelReport,
  formatCompactDateRanges,
  formatIsoToDmy,
  getVietnameseWeekdayUpper,
} from './contractExcelToReport';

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
  totalKg: number;
  confirmedKg: number;
  projectedKg: number;
}

export interface VisualDayInput {
  dateIso: string;
  dateDisplay: string;
  weekdayLabel: string;
  totalKg: number;
  status: 'confirmed' | 'projected' | 'mixed';
  isChangedByNewContract: boolean;
  items: VisualVarietyItem[];
}

export interface VisualContractRow {
  id: string;
  startDateIso: string;
  endDateIso: string;
  dateRangeLabel: string;
  subDateLabel: string;
  dayCount: number;
  perDayKg: number;
  totalKg: number;
  status: 'confirmed' | 'projected' | 'mixed';
  isChangedByNewContract: boolean;
  items: VisualVarietyItem[];
}

export interface VisualVarietySummary {
  key: string;
  label: string;
  shortLabel: string;
  isDry: boolean;
  hasHomePaddy: boolean;
  totalKg: number;
  confirmedKg: number;
  projectedKg: number;
}

export interface VisualContractReport {
  reportDateDisplay: string;
  fromDateDisplay: string;
  toDateDisplay: string;
  changeSummaryText: string;
  newlySignedDateDisplay: string;
  kcsLabel: string;
  totalDays: number;
  compressedRowCount: number;
  totalKg: number;
  confirmedKg: number;
  projectedKg: number;
  varietySummaries: VisualVarietySummary[];
  rows: VisualContractRow[];
}

export interface BuildVisualReportOptions {
  groupIdenticalDays?: boolean;
  newlySignedDateIso?: string;
  kcsLabel?: string;
}

function dmyToIso(dmy: string): string {
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return '';
  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${yyyy}-${mm}-${dd}`;
}

function diffDaysIso(aIso: string, bIso: string): number {
  const a = new Date(`${aIso}T00:00:00Z`).getTime();
  const b = new Date(`${bIso}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 999;
  return Math.round((b - a) / 86400000);
}

function addDaysIsoLocal(iso: string, days: number): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setUTCDate(dt.getUTCDate() + days);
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
  // Mã giống có số hoặc mã ngắn (ĐT8, OM18, ST24 VT, ST25, IR504, TL6T, ĐS1, 5451...) giữ nguyên in hoa
  if (/\d/.test(up) || up.length <= 4) {
    return up;
  }
  // Tên giống thuần chữ nhiều âm tiết (NÀNG HOA, ĐÀI THƠM...) viết Title Case gọn mắt
  return up
    .toLowerCase()
    .split(' ')
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

export function buildShortVarietyLabel(fullLabel: string): {
  shortLabel: string;
  isDry: boolean;
} {
  const clean = fullLabel.trim().replace(/\s+/g, ' ');
  const up = clean.toUpperCase();

  if (up.startsWith('NẾP KHÔ') || up.startsWith('NEP KHO')) {
    return { shortLabel: 'Nếp khô', isDry: true };
  }
  if (up.startsWith('NẾP TƯƠI') || up.startsWith('NEP TUOI') || up === 'NẾP') {
    return { shortLabel: 'Nếp tươi', isDry: false };
  }
  if (up.startsWith('LÚA KHÔ') || up.startsWith('LUA KHO')) {
    const rest = clean.replace(/^l[úu]a\s+kh[ôo]\s*/i, '');
    const formatted = formatVarietyTokenName(rest);
    return {
      shortLabel: formatted ? `Khô ${formatted}` : 'Lúa khô',
      isDry: true,
    };
  }
  if (up.startsWith('LÚA TƯƠI') || up.startsWith('LUA TUOI')) {
    const rest = clean.replace(/^l[úu]a\s+t[ươuo]+i\s*/i, '');
    const formatted = formatVarietyTokenName(rest);
    return {
      shortLabel: formatted || 'Lúa tươi',
      isDry: false,
    };
  }
  const isDry = up.includes('KHÔ') || up.includes('KHO');
  return { shortLabel: formatVarietyTokenName(clean), isDry };
}

export function getVarietyColorStyle(shortLabel: string, isDry = false): VisualVarietyColorStyle {
  const up = shortLabel.toUpperCase();
  if (up.includes('NẾP')) {
    return { bg: '#fefce8', border: '#fde047', text: '#a16207', accent: '#ca8a04' };
  }
  if (up.includes('ST24 VT') || up.includes('ST24VT')) {
    return { bg: '#e0f2fe', border: '#7dd3fc', text: '#0369a1', accent: '#0284c7' };
  }
  if (up.includes('ST24')) {
    return { bg: '#f5f3ff', border: '#ddd6fe', text: '#6d28d9', accent: '#7c3aed' };
  }
  if (up.includes('ST25')) {
    return { bg: '#ecfdf5', border: '#a7f3d0', text: '#047857', accent: '#059669' };
  }
  if (up.includes('OM18')) {
    return { bg: '#f0fdfa', border: '#99f6e4', text: '#0f766e', accent: '#0d9488' };
  }
  if (up.includes('ĐT8') || up.includes('ĐÀI THƠM')) {
    return { bg: '#eff6ff', border: '#bfdbfe', text: '#1d4ed8', accent: '#2563eb' };
  }
  if (up.includes('NÀNG HOA') || up.includes('NANG HOA')) {
    return { bg: '#fff7ed', border: '#fed7aa', text: '#c2410c', accent: '#ea580c' };
  }
  if (isDry) {
    return { bg: '#fef3c7', border: '#fcd34d', text: '#92400e', accent: '#d97706' };
  }
  return { bg: '#f8fafc', border: '#cbd5e1', text: '#334155', accent: '#475569' };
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
    const { shortLabel, isDry } = buildShortVarietyLabel(cleanLabel);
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
        totalKg: raw.kg,
        confirmedKg: conf,
        projectedKg: proj,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const rank = (it: VisualVarietyItem) => {
      const up = it.label.toUpperCase();
      if (up.startsWith('NẾP')) return 0;
      if (!it.isDry) return 1;
      return 2;
    };
    const rDiff = rank(a) - rank(b);
    if (rDiff !== 0) return rDiff;
    const lDiff = a.shortLabel.localeCompare(b.shortLabel, 'vi');
    if (lDiff !== 0) return lDiff;
    return Number(a.isHomePaddy) - Number(b.isHomePaddy);
  });
}

function areDayItemsIdentical(a: VisualVarietyItem[], b: VisualVarietyItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ia = a[i];
    const ib = b[i];
    if (
      ia.key !== ib.key ||
      ia.totalKg !== ib.totalKg ||
      ia.confirmedKg !== ib.confirmedKg ||
      ia.projectedKg !== ib.projectedKg ||
      ia.isHomePaddy !== ib.isHomePaddy
    ) {
      return false;
    }
  }
  return true;
}

function formatDateRangeShort(startIso: string, endIso: string): string {
  const [y1, m1, d1] = startIso.split('-');
  const [y2, m2, d2] = endIso.split('-');
  if (!y1 || !y2) return startIso;
  if (startIso === endIso) return `${d1}/${m1}`;
  if (y1 === y2 && m1 === m2) return `${d1}–${d2}/${m2}`;
  if (y1 === y2) return `${d1}/${m1}–${d2}/${m2}`;
  return `${d1}/${m1}/${y1.slice(2)}–${d2}/${m2}/${y2.slice(2)}`;
}

function finalizeVisualReport(params: {
  days: VisualDayInput[];
  reportDateDisplay: string;
  fromDateDisplay: string;
  toDateDisplay: string;
  changeSummaryText: string;
  newlySignedDateDisplay: string;
  kcsLabel: string;
  groupIdenticalDays: boolean;
}): VisualContractReport {
  const sortedDays = [...params.days].sort((a, b) => a.dateIso.localeCompare(b.dateIso));

  let totalKg = 0;
  let confirmedKg = 0;
  let projectedKg = 0;
  const varietyMap = new Map<string, VisualVarietySummary>();

  for (const day of sortedDays) {
    totalKg += day.totalKg;
    for (const item of day.items) {
      confirmedKg += item.confirmedKg;
      projectedKg += item.projectedKg;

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
          hasHomePaddy: item.isHomePaddy,
          totalKg: item.totalKg,
          confirmedKg: item.confirmedKg,
          projectedKg: item.projectedKg,
        });
      }
    }
  }

  // Nếu có ngày chỉ có header tổng mà không có item chi tiết
  const itemSumKg = confirmedKg + projectedKg;
  if (totalKg > itemSumKg) {
    const diff = totalKg - itemSumKg;
    confirmedKg += diff;
  }

  const rows: VisualContractRow[] = [];
  let currentGroup: VisualDayInput[] = [];

  const flushGroup = () => {
    if (currentGroup.length === 0) return;
    const first = currentGroup[0];
    const last = currentGroup[currentGroup.length - 1];
    const dayCount = currentGroup.length;
    const perDayKg = first.totalKg;
    const groupTotalKg = currentGroup.reduce((s, d) => s + d.totalKg, 0);

    rows.push({
      id: `${first.dateIso}_${last.dateIso}`,
      startDateIso: first.dateIso,
      endDateIso: last.dateIso,
      dateRangeLabel: formatDateRangeShort(first.dateIso, last.dateIso),
      subDateLabel:
        dayCount === 1
          ? formatWeekdayDisplay(first.weekdayLabel)
          : `${dayCount} ngày`,
      dayCount,
      perDayKg,
      totalKg: groupTotalKg,
      status: first.status,
      isChangedByNewContract: first.isChangedByNewContract,
      items: first.items,
    });
    currentGroup = [];
  };

  for (const day of sortedDays) {
    if (currentGroup.length === 0) {
      currentGroup.push(day);
      continue;
    }

    const prev = currentGroup[currentGroup.length - 1];
    const canMerge =
      params.groupIdenticalDays &&
      diffDaysIso(prev.dateIso, day.dateIso) === 1 &&
      prev.status === day.status &&
      prev.isChangedByNewContract === day.isChangedByNewContract &&
      prev.totalKg === day.totalKg &&
      areDayItemsIdentical(prev.items, day.items);

    if (canMerge) {
      currentGroup.push(day);
    } else {
      flushGroup();
      currentGroup.push(day);
    }
  }
  flushGroup();

  const varietySummaries = Array.from(varietyMap.values()).sort(
    (a, b) => b.totalKg - a.totalKg || a.shortLabel.localeCompare(b.shortLabel, 'vi')
  );

  return {
    reportDateDisplay: params.reportDateDisplay,
    fromDateDisplay:
      params.fromDateDisplay || (sortedDays[0]?.dateDisplay ?? ''),
    toDateDisplay:
      params.toDateDisplay || (sortedDays[sortedDays.length - 1]?.dateDisplay ?? ''),
    changeSummaryText: params.changeSummaryText,
    newlySignedDateDisplay: params.newlySignedDateDisplay,
    kcsLabel: params.kcsLabel,
    totalDays: sortedDays.length,
    compressedRowCount: rows.length,
    totalKg,
    confirmedKg,
    projectedKg,
    varietySummaries,
    rows,
  };
}

/**
 * Chuyển kết quả từ `generateContractReportFromExcelBuffer` sang cấu trúc Báo Cáo Hình Ảnh Rút Gọn.
 */
export function buildVisualContractReportFromExcel(
  excelReport: GeneratedContractExcelReport,
  meta: {
    reportDateIso: string;
    fromDateIso: string;
    newlySignedDateIso?: string;
    kcsFilter?: string;
    groupIdenticalDays?: boolean;
  }
): VisualContractReport {
  const changedSet = new Set(excelReport.affectedChangeDates);
  const days: VisualDayInput[] = excelReport.days.map((d) => {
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
  const changeSummaryText =
    excelReport.affectedChangeDates.length > 0 && newlySignedDisplay
      ? `Thay đổi ${formatCompactDateRanges(excelReport.affectedChangeDates, false)} (HĐ ký mới ${newlySignedDisplay})`
      : '';

  return finalizeVisualReport({
    days,
    reportDateDisplay: meta.reportDateIso ? formatIsoToDmy(meta.reportDateIso) : '',
    fromDateDisplay: meta.fromDateIso ? formatIsoToDmy(meta.fromDateIso) : '',
    toDateDisplay: days[days.length - 1]?.dateDisplay ?? '',
    changeSummaryText,
    newlySignedDateDisplay: newlySignedDisplay,
    kcsLabel: meta.kcsFilter && meta.kcsFilter !== 'ALL' ? meta.kcsFilter.toUpperCase() : '',
    groupIdenticalDays: meta.groupIdenticalDays ?? true,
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
 * Chuyển đổi văn bản báo cáo kế hoạch hợp đồng (kể cả bản dài 29 ngày) thành cấu trúc Báo Cáo Hình Ảnh Rút Gọn.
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

        // Hỗ trợ dạng "(trong đó 170 tấn lượng đã chốt)" khi header là "(dự kiến)"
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

  const visualDays: VisualDayInput[] = parsedDays
    .filter((d) => d.dateIso)
    .map((d) => {
      const items = mergeDayVarieties(d.rawItems);
      const sumItemsKg = items.reduce((s, it) => s + it.totalKg, 0);
      const totalKg = sumItemsKg > 0 ? sumItemsKg : d.headerKg;
      const projKg = items.reduce((s, it) => s + it.projectedKg, 0);
      const status: VisualDayInput['status'] =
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
    groupIdenticalDays: options?.groupIdenticalDays ?? true,
  });
}
