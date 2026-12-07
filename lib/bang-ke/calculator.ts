import { moneyToVietnameseWords } from '../number-to-vi-words';
import {
  BangKeRowInput,
  BangKeVoucherDraft,
  ComputedBangKeResult,
  ComputedBangKeRow,
} from './types';

export const DEFAULT_ROW_COUNT = 5;

export const QUICK_KCS_NAMES = [
  'KHÁNH',
  'MINH',
  'NHƠN',
  'THỨC',
  'ĐẠT',
  'THUẬN',
  'NHÂN',
  'TẤN',
] as const;

export const QUICK_VARIETY_CHIPS = [
  'LT OM18',
  'LK OM18',
  'OM18',
  'ĐT8',
  'LT ĐT8',
  'LK ĐT8',
  'ST25',
  'NẾP 4625',
] as const;

export const QUICK_RECOVERY_CHIPS = [
  '15% - 13,5kg - 9,3kg',
  '17% TT 13,2kg 8kg',
  'Hao hụt 15% TT 13,5kg ĐG 8,5kg',
  '15,5 - 9kg',
] as const;

export const QUICK_BANK_NAMES = [
  'VietinBank',
  'MB Bank',
  'Agribank',
  'Vietcombank',
  'BIDV',
  'Sacombank',
  'ACB',
  'Techcombank',
] as const;

/**
 * Chuyển chuỗi nhập kiểu Việt Nam (VD: "72.964", "24,000,000", "7600") thành số nguyên không âm.
 */
export function parseViInteger(raw: string | number | null | undefined): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  }
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return 0;
  const parsed = Number.parseInt(digits, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Format số nguyên dương thành chuỗi phân cách dấu chấm kiểu Việt Nam (VD: 554526000 -> "554.526.000").
 */
export function formatNumberVi(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.round(Math.abs(value));
  return sign + abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Format giá trị đang nhập trong ô input (rỗng nếu 0 để ô trống tự nhiên).
 */
export function formatInputIntegerVi(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  const parsed = Number.parseInt(digits, 10);
  if (!Number.isFinite(parsed)) return '';
  return formatNumberVi(parsed);
}

/**
 * Tính Thành tiền 1 dòng = Số lượng (kg) × Đơn giá (đ/kg).
 * Mặc định làm tròn xuống bội 1.000đ giống thực tế phiếu nhập (VD: 559.588.880 -> 559.588.000).
 */
export function computeLineAmount(
  quantityKg: number,
  unitPrice: number,
  roundDownToThousand: boolean
): number {
  if (quantityKg <= 0 || unitPrice <= 0) return 0;
  const raw = quantityKg * unitPrice;
  if (!roundDownToThousand) return Math.round(raw);
  return Math.floor(raw / 1000) * 1000;
}

export function getTodayVietnamDateParts(): {
  day: string;
  month: string;
  year: string;
} {
  const now = new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value || '';
    return {
      day: get('day') || '01',
      month: get('month') || '01',
      year: get('year') || '2026',
    };
  } catch {
    return {
      day: String(now.getDate()).padStart(2, '0'),
      month: String(now.getMonth() + 1).padStart(2, '0'),
      year: String(now.getFullYear()),
    };
  }
}

export function createEmptyBangKeRow(seed?: string): BangKeRowInput {
  const randomPart =
    seed ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  return {
    id: randomPart,
    vehicle: '',
    riceVariety: '',
    quantityKg: '',
    unitPrice: '',
    manualTotalAmount: '',
  };
}

export function createInitialBangKeDraft(): BangKeVoucherDraft {
  const { day, month, year } = getTodayVietnamDateParts();
  return {
    id: `bk-${Date.now()}`,
    kcsName: '',
    day,
    month,
    year,
    sellerName: '',
    sellerPhone: '',
    sellerCccd: '',
    sellerAddress: '',
    rows: Array.from({ length: DEFAULT_ROW_COUNT }, (_, idx) =>
      createEmptyBangKeRow(`init-${idx + 1}`)
    ),
    roundDownToThousand: true,
    depositContractNo: '',
    depositAmount: '',
    advanceAmount: '',
    bagInputMode: 'amount',
    bagDeductionAmount: '',
    bagCount: '',
    bagUnitPrice: '',
    bagNote: '',
    showBagRowWhenZero: true,
    alwaysShowRemaining: false,
    recoveryEvaluation: '',
    amountInWordsOverride: '',
    paymentMethod: 'transfer',
    bankAccountNumber: '',
    bankName: '',
    bankAccountHolder: '',
    buyerSignerName: '',
    sellerSignerName: '',
    updatedAt: new Date().toISOString(),
  };
}

export function formatMoneyInWordsSafe(amount: number): string {
  if (!Number.isFinite(amount)) return '';
  if (amount === 0) return 'Không đồng';
  if (amount < 0) {
    return `Âm ${moneyToVietnameseWords(Math.abs(amount)).toLowerCase()}`;
  }
  return moneyToVietnameseWords(amount);
}

/**
 * Tính toàn bộ bảng kê: từng dòng, TỔNG CỘNG (kg & tiền), TRỪ CỌC, TRỪ TẠM ỨNG, TRỪ BAO, CÒN LẠI và Bằng chữ.
 */
export function computeBangKe(draft: BangKeVoucherDraft): ComputedBangKeResult {
  const normalizedRows: BangKeRowInput[] =
    draft.rows.length >= DEFAULT_ROW_COUNT
      ? draft.rows
      : [
          ...draft.rows,
          ...Array.from(
            { length: DEFAULT_ROW_COUNT - draft.rows.length },
            (_, idx) => createEmptyBangKeRow(`pad-${idx + 1}`)
          ),
        ];

  const rows: ComputedBangKeRow[] = normalizedRows.map((row, idx) => {
    const quantityKg = parseViInteger(row.quantityKg);
    const unitPrice = parseViInteger(row.unitPrice);
    const computedAmount = computeLineAmount(
      quantityKg,
      unitPrice,
      draft.roundDownToThousand
    );
    const manualDigits = (row.manualTotalAmount || '').replace(/\D/g, '');
    const isManualOverride = manualDigits.length > 0;
    const finalAmount = isManualOverride
      ? parseViInteger(row.manualTotalAmount)
      : computedAmount;

    return {
      stt: idx + 1,
      id: row.id,
      vehicle: row.vehicle.trim(),
      riceVariety: row.riceVariety.trim(),
      quantityKg,
      unitPrice,
      computedAmount,
      finalAmount,
      isManualOverride,
    };
  });

  const totalKg = rows.reduce((sum, r) => sum + r.quantityKg, 0);
  const totalAmount = rows.reduce((sum, r) => sum + r.finalAmount, 0);

  const depositAmount = parseViInteger(draft.depositAmount);
  const advanceAmount = parseViInteger(draft.advanceAmount);
  const bagCount = parseViInteger(draft.bagCount);
  const bagUnitPrice = parseViInteger(draft.bagUnitPrice);
  const bagAmount =
    draft.bagInputMode === 'count_x_price'
      ? bagCount * bagUnitPrice
      : parseViInteger(draft.bagDeductionAmount);

  const bagNoteTrimmed = draft.bagNote.trim();
  let bagLabel = 'TRỪ BAO';
  if (draft.bagInputMode === 'count_x_price' && bagCount > 0 && bagUnitPrice > 0) {
    bagLabel = `TRỪ BAO (${formatNumberVi(bagCount)} bao × ${formatNumberVi(bagUnitPrice)})`;
    if (bagNoteTrimmed) bagLabel += ` - ${bagNoteTrimmed}`;
  } else if (bagNoteTrimmed) {
    bagLabel = `TRỪ BAO (${bagNoteTrimmed})`;
  }

  const totalDeductions = depositAmount + advanceAmount + bagAmount;
  const remainingAmount = totalAmount - totalDeductions;
  const hasDeduction = depositAmount > 0 || advanceAmount > 0 || bagAmount > 0;
  const shouldDisplayRemainingValue =
    totalAmount > 0 && (hasDeduction || draft.alwaysShowRemaining);
  const shouldDisplayBagRow = draft.showBagRowWhenZero || bagAmount > 0;

  const autoAmountInWords =
    totalAmount > 0 || hasDeduction ? formatMoneyInWordsSafe(remainingAmount) : '';
  const displayAmountInWords = draft.amountInWordsOverride.trim()
    ? draft.amountInWordsOverride.trim()
    : autoAmountInWords;

  return {
    rows,
    totalKg,
    totalAmount,
    depositAmount,
    advanceAmount,
    bagCount,
    bagUnitPrice,
    bagAmount,
    bagLabel,
    totalDeductions,
    remainingAmount,
    hasDeduction,
    shouldDisplayRemainingValue,
    shouldDisplayBagRow,
    autoAmountInWords,
    displayAmountInWords,
  };
}
