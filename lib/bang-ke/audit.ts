import { formatNumberVi } from './calculator';

export const AUDIT_TOLERANCE_VND = 1000;

export interface ScannedBangKeRow {
  stt: number;
  vehicle: string;
  riceVariety: string;
  quantityKg: number;
  unitPrice: number;
  printedAmount: number;
}

export interface ScannedBangKeData {
  kcsName: string;
  dateDisplay: string;
  sellerName: string;
  sellerAddress: string;
  rows: ScannedBangKeRow[];
  printedTotalAmount: number;
  depositContractNo: string;
  depositAmount: number;
  advanceAmount: number;
  bagDeductionAmount: number;
  /** Giá trị tuyệt đối ghi ở dòng CÒN LẠI trên ảnh */
  printedRemainingAmount: number;
  /** true nếu trên ảnh ghi "Tạm ứng dư" / còn lại âm (KCS/khách phải trả lại) */
  isAdvanceSurplus: boolean;
  amountInWords: string;
}

export interface AuditedBangKeRow extends ScannedBangKeRow {
  expectedExact: number;
  expectedRounded1000: number;
  diffFromExact: number;
  diffFromRounded: number;
  /** Lệch nhỏ nhất so với tính đúng hoặc làm tròn 1.000đ */
  effectiveDiff: number;
  status: 'ok' | 'rounded_ok' | 'mismatch';
}

export interface BangKeAuditIssue {
  code: 'LINE_AMOUNT' | 'TOTAL_AMOUNT' | 'REMAINING_AMOUNT';
  severity: 'error' | 'info';
  title: string;
  detail: string;
  printedValue: number;
  expectedValue: number;
  diff: number;
}

export interface BangKeAuditResult {
  auditedRows: AuditedBangKeRow[];
  expectedTotalFromExact: number;
  expectedTotalFromLines: number;
  /** Còn lại có dấu: dương = công ty trả thêm; âm = tạm ứng dư */
  expectedRemainingSigned: number;
  printedRemainingSigned: number;
  totalDiff: number;
  remainingDiff: number;
  hasError: boolean;
  hasRoundingNote: boolean;
  issues: BangKeAuditIssue[];
}

function isWithinTolerance(diff: number): boolean {
  return Math.abs(diff) < AUDIT_TOLERANCE_VND;
}

/**
 * Kiểm tra toàn bộ phép tính của một phiếu bảng kê được quét từ ảnh:
 * - Sai lệch < 1.000đ (làm tròn đồng lẻ / tròn nghìn) -> chấp nhận được.
 * - Sai lệch >= 1.000đ ở bất kỳ dòng hàng, tổng cộng hoặc còn lại -> cảnh báo lỗi.
 */
export function auditBangKeData(data: ScannedBangKeData): BangKeAuditResult {
  const issues: BangKeAuditIssue[] = [];
  let hasRoundingNote = false;

  const auditedRows: AuditedBangKeRow[] = data.rows.map((row, idx) => {
    const expectedExact = Math.round(row.quantityKg * row.unitPrice);
    const expectedRounded1000 = Math.floor((row.quantityKg * row.unitPrice) / 1000) * 1000;
    const diffFromExact = row.printedAmount - expectedExact;
    const diffFromRounded = row.printedAmount - expectedRounded1000;

    const effectiveDiff =
      Math.abs(diffFromRounded) < Math.abs(diffFromExact)
        ? diffFromRounded
        : diffFromExact;

    let status: AuditedBangKeRow['status'] = 'ok';
    if (diffFromExact === 0) {
      status = 'ok';
    } else if (isWithinTolerance(diffFromExact) || diffFromRounded === 0) {
      status = 'rounded_ok';
      hasRoundingNote = true;
    } else {
      status = 'mismatch';
      issues.push({
        code: 'LINE_AMOUNT',
        severity: 'error',
        title: `Sai tiền dòng ${row.stt || idx + 1} (${row.riceVariety || 'Hàng hóa'})`,
        detail: `${formatNumberVi(row.quantityKg)} kg × ${formatNumberVi(row.unitPrice)} đ = ${formatNumberVi(expectedExact)} đ, trên ảnh ghi ${formatNumberVi(row.printedAmount)} đ (lệch ${formatNumberVi(Math.abs(effectiveDiff))} đ).`,
        printedValue: row.printedAmount,
        expectedValue: expectedExact,
        diff: effectiveDiff,
      });
    }

    return {
      ...row,
      expectedExact,
      expectedRounded1000,
      diffFromExact,
      diffFromRounded,
      effectiveDiff,
      status,
    };
  });

  const expectedTotalFromExact = auditedRows.reduce((s, r) => s + r.expectedExact, 0);
  const expectedTotalFromLines = auditedRows.reduce((s, r) => s + r.printedAmount, 0);

  // So sánh Tổng cộng trên ảnh với tổng từ các dòng.
  // Nếu phiếu chỉ có 1 dòng và KCS bỏ trống ô TỔNG CỘNG (printedTotalAmount === 0), chấp nhận dùng tổng từ dòng hàng.
  const isSingleRowBlankTotal =
    data.printedTotalAmount === 0 && auditedRows.length <= 1;

  const diffTotalVsLines = data.printedTotalAmount - expectedTotalFromLines;
  const diffTotalVsExact = data.printedTotalAmount - expectedTotalFromExact;
  const totalDiff = isSingleRowBlankTotal
    ? 0
    : Math.abs(diffTotalVsLines) < Math.abs(diffTotalVsExact)
      ? diffTotalVsLines
      : diffTotalVsExact;

  if (
    !isSingleRowBlankTotal &&
    !isWithinTolerance(diffTotalVsLines) &&
    !isWithinTolerance(diffTotalVsExact)
  ) {
    issues.push({
      code: 'TOTAL_AMOUNT',
      severity: 'error',
      title: 'Sai TỔNG CỘNG',
      detail: `Tổng đúng là ${formatNumberVi(expectedTotalFromLines)} đ, trên ảnh ghi ${formatNumberVi(data.printedTotalAmount)} đ (lệch ${formatNumberVi(Math.abs(totalDiff))} đ).`,
      printedValue: data.printedTotalAmount,
      expectedValue: expectedTotalFromLines,
      diff: totalDiff,
    });
  } else if (totalDiff !== 0) {
    hasRoundingNote = true;
  }

  const totalDeductions =
    (data.depositAmount || 0) + (data.advanceAmount || 0) + (data.bagDeductionAmount || 0);
  const baseTotal =
    !isSingleRowBlankTotal &&
    isWithinTolerance(diffTotalVsExact) &&
    data.printedTotalAmount > 0
      ? data.printedTotalAmount
      : expectedTotalFromLines > 0
        ? expectedTotalFromLines
        : expectedTotalFromExact;
  const expectedRemainingSigned = baseTotal - totalDeductions;
  const expectedRemainingExactSigned = expectedTotalFromExact - totalDeductions;

  const printedRemainingSigned = data.isAdvanceSurplus
    ? -Math.abs(data.printedRemainingAmount)
    : data.printedRemainingAmount;

  const remDiffBase = printedRemainingSigned - expectedRemainingSigned;
  const remDiffExact = printedRemainingSigned - expectedRemainingExactSigned;
  const remainingDiff =
    Math.abs(remDiffBase) < Math.abs(remDiffExact) ? remDiffBase : remDiffExact;

  if (!isWithinTolerance(remDiffBase) && !isWithinTolerance(remDiffExact)) {
    const formatSigned = (val: number) =>
      val < 0 ? `Tạm ứng dư ${formatNumberVi(Math.abs(val))} đ` : `${formatNumberVi(val)} đ`;

    issues.push({
      code: 'REMAINING_AMOUNT',
      severity: 'error',
      title: 'Sai số tiền CÒN LẠI sau khi trừ',
      detail: `Đúng phải là ${formatSigned(expectedRemainingExactSigned)}, trên ảnh ghi ${formatSigned(printedRemainingSigned)} (lệch ${formatNumberVi(Math.abs(remainingDiff))} đ).`,
      printedValue: printedRemainingSigned,
      expectedValue: expectedRemainingExactSigned,
      diff: remainingDiff,
    });
  } else if (remainingDiff !== 0) {
    hasRoundingNote = true;
  }

  return {
    auditedRows,
    expectedTotalFromExact,
    expectedTotalFromLines,
    expectedRemainingSigned: expectedRemainingExactSigned,
    printedRemainingSigned,
    totalDiff,
    remainingDiff,
    hasError: issues.some((i) => i.severity === 'error'),
    hasRoundingNote,
    issues,
  };
}

/**
 * Tạo nội dung văn bản gọn, rõ ràng để người dùng copy kiểm tra hoặc gửi lại cho KCS.
 */
export function formatBangKeAuditCopyText(
  data: ScannedBangKeData,
  audit: BangKeAuditResult
): string {
  const headerParts = [
    data.sellerName ? `Khách: ${data.sellerName}` : '',
    data.kcsName ? `KCS: ${data.kcsName}` : '',
    data.dateDisplay ? `Ngày: ${data.dateDisplay}` : '',
  ].filter(Boolean);

  const lines: string[] = [];
  lines.push(`KIỂM TRA PHIẾU KÊ${headerParts.length ? ` (${headerParts.join(' - ')})` : ''}`);

  audit.auditedRows.forEach((r) => {
    const statusLabel =
      r.status === 'mismatch'
        ? `❌ LỆCH ${formatNumberVi(Math.abs(r.effectiveDiff))} đ (trên ảnh: ${formatNumberVi(r.printedAmount)} đ)`
        : r.status === 'rounded_ok'
          ? `✅ OK (tròn đồng, lệch ${formatNumberVi(Math.abs(r.effectiveDiff))} đ)`
          : '✅ Đúng';
    lines.push(
      `- ${r.riceVariety || `Dòng ${r.stt}`}: ${formatNumberVi(r.quantityKg)} kg × ${formatNumberVi(r.unitPrice)} = ${formatNumberVi(r.expectedExact)} đ -> ${statusLabel}`
    );
  });

  lines.push(`- Tổng cộng tính đúng: ${formatNumberVi(audit.expectedTotalFromExact)} đ (trên ảnh: ${formatNumberVi(data.printedTotalAmount)} đ)`);
  if (data.depositAmount > 0) {
    lines.push(`- Trừ cọc${data.depositContractNo ? ` (${data.depositContractNo})` : ''}: ${formatNumberVi(data.depositAmount)} đ`);
  }
  if (data.advanceAmount > 0) {
    lines.push(`- Trừ tạm ứng: ${formatNumberVi(data.advanceAmount)} đ`);
  }
  if (data.bagDeductionAmount > 0) {
    lines.push(`- Trừ bao: ${formatNumberVi(data.bagDeductionAmount)} đ`);
  }

  const fmtRem = (v: number) =>
    v < 0 ? `Tạm ứng dư ${formatNumberVi(Math.abs(v))} đ` : `${formatNumberVi(v)} đ`;

  lines.push(
    `- Còn lại đúng: ${fmtRem(audit.expectedRemainingSigned)} | Trên ảnh: ${fmtRem(audit.printedRemainingSigned)}`
  );

  if (audit.hasError) {
    lines.push('⚠️ PHÁT HIỆN SAI LỆCH >= 1.000 đ:');
    audit.issues.forEach((iss) => {
      lines.push(`  + ${iss.title}: ${iss.detail}`);
    });
  } else {
    lines.push('✅ KẾT LUẬN: Phiếu tính ĐÚNG (sai số làm tròn < 1.000 đ được chấp nhận).');
  }

  return lines.join('\n');
}
