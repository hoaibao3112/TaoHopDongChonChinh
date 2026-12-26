import { fnv1aHex, normKeyPart } from '@/lib/rice-payroll/stable-keys';
import {
  DEFAULT_CONT_OTHER_PRICE,
  DEFAULT_CONT_PRICE,
  LauDtmEntry,
  LauDtmIoType,
  LauDtmTeam,
  LauDtmTeamSummary,
} from './types';

function toFiniteNonNegative(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[,\s]/g, '').trim();
    if (!cleaned) return fallback;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  }
  return fallback;
}

function toNullableNonNegative(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[,\s]/g, '').trim();
    if (!cleaned || cleaned === '-') return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

function roundKgValue(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * Chuẩn hóa ngày làm việc về ISO YYYY-MM-DD từ các định dạng YYYY-MM-DD hoặc D/M/YYYY.
 */
export function normalizeWorkDateIso(raw: string): string {
  const trimmed = (raw || '').trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmyMatch) {
    const yrRaw = dmyMatch[3];
    const year = yrRaw.length === 2 ? `20${yrRaw}` : yrRaw;
    return `${year}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }
  return '';
}

/**
 * Chuẩn hóa M/D/YYYY (file Excel Mỹ) hoặc DD/MM/YYYY từ chuỗi cell.
 */
export function getMonthKeyFromIsoDate(workDateIso: string): string {
  const norm = normalizeWorkDateIso(workDateIso);
  return norm ? norm.slice(0, 7) : '';
}

export function formatIsoDateVN(workDateIso: string): string {
  const norm = normalizeWorkDateIso(workDateIso);
  if (!norm) return workDateIso;
  const [y, m, d] = norm.split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Tự chọn đội theo quy tắc ngày chẵn / ngày lẻ.
 */
export function resolveDefaultTeamByDate(
  workDateIso: string,
  evenDayTeam: LauDtmTeam = 'BÌNH'
): LauDtmTeam {
  const norm = normalizeWorkDateIso(workDateIso);
  if (!norm) return evenDayTeam;
  const day = parseInt(norm.slice(8, 10), 10);
  if (!Number.isFinite(day)) return evenDayTeam;
  const oddDayTeam: LauDtmTeam = evenDayTeam === 'BÌNH' ? 'TÈO' : 'BÌNH';
  return day % 2 === 0 ? evenDayTeam : oddDayTeam;
}

export interface CalculateLauDtmInput {
  bagCount: number | string;
  unitWeightKg?: number | string | null;
  totalKg?: number | string | null;
  manualKgOverride?: boolean;
  truckScaleKg?: number | string | null;
  hasCont?: boolean;
  containerNo?: string;
  contPrice?: number | string;
  truckPrice?: number | string;
  baggingPalletPrice?: number | string;
  otherPrice?: number | string;
  isPaidAlready?: boolean;
  note?: string;
}

export interface CalculatedLauDtmFields {
  bagCount: number;
  unitWeightKg: number | null;
  totalKg: number;
  manualKgOverride: boolean;
  truckScaleKg: number | null;
  hasCont: boolean;
  containerNo: string;
  contPrice: number;
  contAmount: number;
  truckPrice: number;
  truckAmount: number;
  baggingPalletPrice: number;
  baggingPalletAmount: number;
  otherPrice: number;
  otherAmount: number;
  totalAmount: number;
  isPaidAlready: boolean;
  note: string;
}

/**
 * Tính toán dùng chung trên cả FE (live preview) và BE (authoritative recompute):
 * - SỐ LƯỢNG (KG) = SỐ LƯỢNG (BAO) * TỊNH (KG) (hoặc nhập tay KG nếu manualKgOverride)
 * - ĐÓNG CONT (XE) = SỐ LƯỢNG (KG) * ĐƠN GIÁ ĐÓNG CONT (mặc định 25 đ/kg khi có đóng cont)
 * - XUẤT/XUỐNG XE = SỐ LƯỢNG (BAO) * ĐƠN GIÁ XUẤT/XUỐNG XE
 * - MAY TÚI + CHẤT PALET = SỐ LƯỢNG (BAO) * ĐƠN GIÁ MAY TÚI + CHẤT PALET
 * - CPHÍ KHÁC (BỒI DƯỠNG) = SỐ LƯỢNG (KG) * ĐƠN GIÁ CPHÍ KHÁC (mặc định 5 đ/kg khi có đóng cont)
 * - Đã nhận tiền rồi (isPaidAlready) => 4 thành tiền & tổng tiền = 0
 */
export function calculateLauDtmAmounts(input: CalculateLauDtmInput): CalculatedLauDtmFields {
  const bagCount = roundKgValue(toFiniteNonNegative(input.bagCount, 0));
  const unitWeightKg = toNullableNonNegative(input.unitWeightKg);
  const manualKgOverride = Boolean(input.manualKgOverride);
  const rawTotalKg = toNullableNonNegative(input.totalKg);
  const truckScaleKg = toNullableNonNegative(input.truckScaleKg);

  let totalKg = 0;
  if (manualKgOverride && rawTotalKg !== null) {
    totalKg = roundKgValue(rawTotalKg);
  } else if (unitWeightKg !== null && unitWeightKg > 0) {
    totalKg = roundKgValue(bagCount * unitWeightKg);
  } else if (manualKgOverride) {
    totalKg = 0;
  }

  const hasCont = Boolean(input.hasCont);
  const containerNo = hasCont ? (input.containerNo || '').trim() : '';

  const rawNote = (input.note || '').trim();
  const isPaidAlready = Boolean(input.isPaidAlready);
  const note = isPaidAlready && !rawNote ? 'NHẬN TIỀN RỒI' : rawNote;

  const contPrice = hasCont
    ? toFiniteNonNegative(
        input.contPrice !== undefined && input.contPrice !== '' ? input.contPrice : DEFAULT_CONT_PRICE,
        DEFAULT_CONT_PRICE
      )
    : 0;
  const truckPrice = toFiniteNonNegative(input.truckPrice, 0);
  const baggingPalletPrice = toFiniteNonNegative(input.baggingPalletPrice, 0);
  const otherPrice = toFiniteNonNegative(
    hasCont && (input.otherPrice === undefined || input.otherPrice === '')
      ? DEFAULT_CONT_OTHER_PRICE
      : input.otherPrice,
    0
  );

  if (isPaidAlready) {
    return {
      bagCount,
      unitWeightKg,
      totalKg,
      manualKgOverride,
      truckScaleKg,
      hasCont,
      containerNo,
      contPrice: 0,
      contAmount: 0,
      truckPrice: 0,
      truckAmount: 0,
      baggingPalletPrice: 0,
      baggingPalletAmount: 0,
      otherPrice: 0,
      otherAmount: 0,
      totalAmount: 0,
      isPaidAlready: true,
      note,
    };
  }

  const contAmount = Math.round(totalKg * contPrice);
  const truckAmount = Math.round(bagCount * truckPrice);
  const baggingPalletAmount = Math.round(bagCount * baggingPalletPrice);
  const otherAmount = Math.round(totalKg * otherPrice);
  const totalAmount = contAmount + truckAmount + baggingPalletAmount + otherAmount;

  return {
    bagCount,
    unitWeightKg,
    totalKg,
    manualKgOverride,
    truckScaleKg,
    hasCont,
    containerNo,
    contPrice,
    contAmount,
    truckPrice,
    truckAmount,
    baggingPalletPrice,
    baggingPalletAmount,
    otherPrice,
    otherAmount,
    totalAmount,
    isPaidAlready: false,
    note,
  };
}

export function normalizeLauDtmTeam(raw: unknown): LauDtmTeam {
  const upper = String(raw || '').toUpperCase().trim();
  if (upper.includes('TÈO') || upper.includes('TEO')) return 'TÈO';
  return 'BÌNH';
}

export function normalizeLauDtmIoType(raw: unknown): LauDtmIoType {
  const upper = String(raw || '').toUpperCase().trim();
  if (upper === 'N' || upper.startsWith('NHẬP') || upper.startsWith('NHAP')) return 'N';
  if (upper === 'X' || upper.startsWith('XUẤT') || upper.startsWith('XUAT')) return 'X';
  return '';
}

export function buildLauDtmSourceBaseKey(fields: {
  workDate: string;
  team: LauDtmTeam;
  jobDescription: string;
  commodity: string;
  bagCount: number;
  unitWeightKg: number | null;
  vehiclePlate: string;
  containerNo: string;
}): string {
  const parts = [
    normKeyPart(fields.workDate),
    normKeyPart(fields.team),
    normKeyPart(fields.jobDescription),
    normKeyPart(fields.commodity),
    String(Math.round(fields.bagCount * 100)),
    fields.unitWeightKg !== null ? String(Math.round(fields.unitWeightKg * 100)) : '',
    normKeyPart(fields.vehiclePlate),
    normKeyPart(fields.containerNo),
  ];
  return `ldtm-${fnv1aHex(parts.join('|'))}`;
}

export function summarizeLauDtmTeam(entries: LauDtmEntry[], team: LauDtmTeam): LauDtmTeamSummary {
  const filtered = entries.filter((e) => e.team === team);
  return filtered.reduce<LauDtmTeamSummary>(
    (acc, item) => {
      acc.rowCount += 1;
      acc.bagCount += item.bagCount || 0;
      acc.totalKg += item.totalKg || 0;
      acc.truckScaleKg += item.truckScaleKg || 0;
      acc.contAmount += item.contAmount || 0;
      acc.truckAmount += item.truckAmount || 0;
      acc.baggingPalletAmount += item.baggingPalletAmount || 0;
      acc.otherAmount += item.otherAmount || 0;
      acc.totalAmount += item.totalAmount || 0;
      return acc;
    },
    {
      team,
      rowCount: 0,
      bagCount: 0,
      totalKg: 0,
      truckScaleKg: 0,
      contAmount: 0,
      truckAmount: 0,
      baggingPalletAmount: 0,
      otherAmount: 0,
      totalAmount: 0,
    }
  );
}
