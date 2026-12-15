import { ScannedBangKeData } from './audit';
import { formatNumberVi } from './calculator';

export interface ScannedWeighingSlipRow {
  stt: number;
  farmerName: string;
  quantityKg: number;
}

export interface ScannedWeighingSlipData {
  customerName: string;
  kcsName: string;
  dateDisplay: string;
  riceVariety: string;
  vehicleCode: string;
  rows: ScannedWeighingSlipRow[];
  printedTotalKg: number;
  bagCount: number;
  bagDeductionKg: number;
  impurityDeductionKg: number;
  printedRemainingKg: number;
}

export interface WeighingSlipAuditResult {
  sumRowsKg: number;
  expectedRemainingKg: number;
  printedRemainingKg: number;
  totalDiffKg: number;
  remainingDiffKg: number;
  hasError: boolean;
  errorMessages: string[];
}

export interface QuantityCrossCheckResult {
  slipAudits: WeighingSlipAuditResult[];
  bangKeTotalKg: number;
  slipsExpectedTotalKg: number;
  slipsPrintedTotalKg: number;
  diffKg: number;
  isMatched: boolean;
  hasSlipInternalError: boolean;
  summaryMessage: string;
}

/**
 * Kiểm tra nội bộ một Phiếu Cân chi tiết:
 * - Cộng tổng từng hộ cân (`sumRowsKg`)
 * - Trừ bao (kg) + trừ tạp chất (kg) -> ra `expectedRemainingKg`
 * - Đối chiếu với `TỔNG CỘNG` (nếu ghi) và `CÒN LẠI` ghi trên phiếu
 */
export function auditWeighingSlip(
  slip: ScannedWeighingSlipData
): WeighingSlipAuditResult {
  const sumRowsKg = slip.rows.reduce((s, r) => s + (r.quantityKg || 0), 0);
  const deductions = (slip.bagDeductionKg || 0) + (slip.impurityDeductionKg || 0);
  const expectedRemainingKg = Math.max(0, sumRowsKg - deductions);

  const errorMessages: string[] = [];

  const totalDiffKg =
    slip.printedTotalKg > 0 ? slip.printedTotalKg - sumRowsKg : 0;
  if (slip.printedTotalKg > 0 && totalDiffKg !== 0) {
    errorMessages.push(
      `Sai TỔNG CỘNG trên Phiếu Cân (${slip.vehicleCode || slip.customerName || 'Phiếu'}): cộng các hộ = ${formatNumberVi(sumRowsKg)} kg, trên phiếu ghi ${formatNumberVi(slip.printedTotalKg)} kg (lệch ${formatNumberVi(Math.abs(totalDiffKg))} kg).`
    );
  }

  const remainingDiffKg = slip.printedRemainingKg - expectedRemainingKg;
  if (remainingDiffKg !== 0) {
    errorMessages.push(
      `Sai CÒN LẠI trên Phiếu Cân (${slip.vehicleCode || slip.customerName || 'Phiếu'}): tính đúng = ${formatNumberVi(expectedRemainingKg)} kg, trên phiếu ghi ${formatNumberVi(slip.printedRemainingKg)} kg (lệch ${formatNumberVi(Math.abs(remainingDiffKg))} kg).`
    );
  }

  return {
    sumRowsKg,
    expectedRemainingKg,
    printedRemainingKg: slip.printedRemainingKg,
    totalDiffKg,
    remainingDiffKg,
    hasError: errorMessages.length > 0,
    errorMessages,
  };
}

/**
 * Đối chiếu tổng số lượng (kg) từ các Phiếu Cân chi tiết với tổng số lượng trên Bảng Kê Mua Hàng.
 */
export function crossCheckBangKeWithWeighingSlips(
  bangKe: ScannedBangKeData,
  slips: ScannedWeighingSlipData[]
): QuantityCrossCheckResult {
  const slipAudits = slips.map((s) => auditWeighingSlip(s));
  const bangKeTotalKg = bangKe.rows.reduce((s, r) => s + (r.quantityKg || 0), 0);
  const slipsExpectedTotalKg = slipAudits.reduce(
    (s, a) => s + a.expectedRemainingKg,
    0
  );
  const slipsPrintedTotalKg = slipAudits.reduce(
    (s, a) => s + a.printedRemainingKg,
    0
  );

  const diffKg = bangKeTotalKg - slipsExpectedTotalKg;
  const hasSlipInternalError = slipAudits.some((a) => a.hasError);
  const isMatched = !hasSlipInternalError && diffKg === 0;

  let summaryMessage = '';
  if (hasSlipInternalError && diffKg === 0) {
    summaryMessage = `Tổng Bảng Kê khớp ${formatNumberVi(bangKeTotalKg)} kg với số tính lại từ các hộ, nhưng trên Phiếu Cân có lỗi cộng/ghi số ở dòng tổng/còn lại.`;
  } else if (diffKg === 0) {
    summaryMessage = `✅ Khớp số lượng chi tiết: Phiếu Cân (${formatNumberVi(slipsExpectedTotalKg)} kg) = Bảng Kê (${formatNumberVi(bangKeTotalKg)} kg).`;
  } else {
    summaryMessage = `❌ LỆCH SỐ LƯỢNG ${formatNumberVi(Math.abs(diffKg))} kg: Phiếu Cân tính đúng là ${formatNumberVi(slipsExpectedTotalKg)} kg, Bảng Kê đang tính tiền ${formatNumberVi(bangKeTotalKg)} kg.`;
  }

  return {
    slipAudits,
    bangKeTotalKg,
    slipsExpectedTotalKg,
    slipsPrintedTotalKg,
    diffKg,
    isMatched,
    hasSlipInternalError,
    summaryMessage,
  };
}
