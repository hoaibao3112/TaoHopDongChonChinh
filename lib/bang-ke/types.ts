export type BagInputMode = 'amount' | 'count_x_price';

export type PaymentMethod = 'transfer' | 'cash' | 'none';

export interface BangKeRowInput {
  id: string;
  vehicle: string;
  riceVariety: string;
  quantityKg: string;
  unitPrice: string;
  /** Cho phép sửa tay Thành tiền của dòng nếu cần; để rỗng để hệ thống tự tính. */
  manualTotalAmount?: string;
}

export interface BangKeVoucherDraft {
  id: string;
  kcsName: string;
  day: string;
  month: string;
  year: string;
  sellerName: string;
  sellerPhone: string;
  sellerCccd: string;
  sellerAddress: string;
  rows: BangKeRowInput[];
  /** Mặc định làm tròn xuống hàng nghìn (chẵn 1.000đ) giống phiếu thực tế */
  roundDownToThousand: boolean;
  depositContractNo: string;
  depositAmount: string;
  advanceAmount: string;
  bagInputMode: BagInputMode;
  bagDeductionAmount: string;
  bagCount: string;
  bagUnitPrice: string;
  bagNote: string;
  /** Luôn hiện dòng TRỪ BAO trên phiếu để khớp mẫu có trừ bao */
  showBagRowWhenZero: boolean;
  /** Luôn hiện số tiền ở dòng CÒN LẠI kể cả khi chưa trừ khoản nào */
  alwaysShowRemaining: boolean;
  recoveryEvaluation: string;
  /** Để rỗng để tự đọc số tiền CÒN LẠI sang chữ tiếng Việt */
  amountInWordsOverride: string;
  paymentMethod: PaymentMethod;
  bankAccountNumber: string;
  bankName: string;
  bankAccountHolder: string;
  buyerSignerName: string;
  sellerSignerName: string;
  updatedAt: string;
}

export interface ComputedBangKeRow {
  stt: number;
  id: string;
  vehicle: string;
  riceVariety: string;
  quantityKg: number;
  unitPrice: number;
  computedAmount: number;
  finalAmount: number;
  isManualOverride: boolean;
}

export interface ComputedBangKeResult {
  rows: ComputedBangKeRow[];
  totalKg: number;
  totalAmount: number;
  depositAmount: number;
  advanceAmount: number;
  bagCount: number;
  bagUnitPrice: number;
  bagAmount: number;
  bagLabel: string;
  totalDeductions: number;
  remainingAmount: number;
  hasDeduction: boolean;
  shouldDisplayRemainingValue: boolean;
  shouldDisplayBagRow: boolean;
  autoAmountInWords: string;
  displayAmountInWords: string;
}
