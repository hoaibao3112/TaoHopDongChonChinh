import { removeVietnameseTones } from '../dang-tai/unaccent';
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
  /** Nội dung dòng ĐÁNH GIÁ THU HỒI trên phiếu (vd: "15% - 13,5 - 8,4kg") */
  recoveryEvaluation?: string;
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
  remainingSource: 'cell' | 'words' | 'total_cell' | 'inferred_no_deduction';
  totalDiff: number;
  remainingDiff: number;
  hasError: boolean;
  hasRoundingNote: boolean;
  issues: BangKeAuditIssue[];
}

function isWithinTolerance(diff: number): boolean {
  return Math.abs(diff) < AUDIT_TOLERANCE_VND;
}

const VI_DIGITS: Record<string, number> = {
  khong: 0,
  mot: 1,
  tu: 4,
  hai: 2,
  ba: 3,
  bon: 4,
  nam: 5,
  lam: 5,
  nham: 5,
  sau: 6,
  bay: 7,
  tam: 8,
  chin: 9,
};

const VI_SCALES: Record<string, number> = {
  ty: 1_000_000_000,
  trieu: 1_000_000,
  ngan: 1_000,
  nghin: 1_000,
};

const VI_IGNORE_WORDS = new Set(['dong', 'chan', 'viet', 'nam', 'vnd', 'd', 'va']);

/**
 * Chuyển dòng "Bằng chữ" tiếng Việt sang số tiền VNĐ (vd "Bảy trăm bảy mươi lăm triệu hai trăm chín mươi ngàn" -> 775290000).
 * Trả về null nếu chuỗi trống hoặc không phân tích chắc chắn được.
 */
export function parseVietnameseWordsToVnd(raw: string): number | null {
  const ascii = removeVietnameseTones(raw || '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!ascii) return null;

  const tokens = ascii.split(' ');
  let grandTotal = 0;
  let currentGroup = 0;
  let pendingDigit: number | null = null;
  let matchedAnyNumberWord = false;

  const flushPending = () => {
    if (pendingDigit !== null) {
      currentGroup += pendingDigit;
      pendingDigit = null;
    }
  };

  for (const rawTok of tokens) {
    // Chuẩn hóa vài lỗi chính tả hay gặp trên phiếu viết tay: "chính" -> "chín" nếu không phải "lẻ"
    const tok = rawTok === 'chinh' ? 'chin' : rawTok;

    if (tok in VI_SCALES) {
      flushPending();
      const scale = VI_SCALES[tok];
      if (currentGroup === 0 && scale === 1_000 && grandTotal === 0) {
        return null;
      }
      grandTotal += currentGroup * scale;
      currentGroup = 0;
      matchedAnyNumberWord = true;
      continue;
    }

    if (tok === 'tram') {
      const hundreds = pendingDigit ?? 0;
      currentGroup += hundreds * 100;
      pendingDigit = null;
      matchedAnyNumberWord = true;
      continue;
    }

    if (tok === 'muoi') {
      if (pendingDigit !== null && pendingDigit >= 2) {
        currentGroup += pendingDigit * 10;
        pendingDigit = null;
      } else {
        flushPending();
        currentGroup += 10;
      }
      matchedAnyNumberWord = true;
      continue;
    }

    if (tok === 'le' || tok === 'linh') {
      flushPending();
      continue;
    }

    if (tok in VI_DIGITS) {
      flushPending();
      pendingDigit = VI_DIGITS[tok];
      matchedAnyNumberWord = true;
      continue;
    }

    if (VI_IGNORE_WORDS.has(tok)) {
      continue;
    }

    // Gặp từ lạ không rõ nghĩa -> tránh suy đoán bừa
    return null;
  }

  flushPending();
  grandTotal += currentGroup;
  return matchedAnyNumberWord && grandTotal > 0 ? grandTotal : null;
}

/**
 * Loại bỏ các dòng cộng tạm giữa bảng (cộng riêng 1 phương tiện có nhiều mức giá)
 * hoặc dòng tổng cộng ở cuối bảng nếu OCR đọc nhầm vào danh sách rows.
 */
function stripSubtotalRows(
  rows: ScannedBangKeRow[],
  printedTotalAmount: number
): { itemRows: ScannedBangKeRow[]; effectivePrintedTotal: number } {
  const itemRows: ScannedBangKeRow[] = [];
  let segmentAmountSum = 0;
  let segmentQtySum = 0;
  let allAmountSum = 0;
  let allQtySum = 0;
  let detectedGrandTotal = 0;

  for (const row of rows) {
    const looksLikeSubtotal =
      itemRows.length >= 1 &&
      row.unitPrice === 0 &&
      !row.riceVariety.trim() &&
      row.printedAmount > 0;

    if (looksLikeSubtotal) {
      const matchesAll =
        isWithinTolerance(row.printedAmount - allAmountSum) &&
        (row.quantityKg === 0 || row.quantityKg === allQtySum);
      const matchesSegment =
        segmentAmountSum > 0 &&
        isWithinTolerance(row.printedAmount - segmentAmountSum) &&
        (row.quantityKg === 0 || row.quantityKg === segmentQtySum);

      if (matchesAll) {
        detectedGrandTotal = row.printedAmount;
        segmentAmountSum = 0;
        segmentQtySum = 0;
        continue;
      }

      if (matchesSegment) {
        segmentAmountSum = 0;
        segmentQtySum = 0;
        continue;
      }
    }

    itemRows.push(row);
    segmentAmountSum += row.printedAmount;
    segmentQtySum += row.quantityKg;
    allAmountSum += row.printedAmount;
    allQtySum += row.quantityKg;
  }

  return {
    itemRows,
    effectivePrintedTotal: printedTotalAmount > 0 ? printedTotalAmount : detectedGrandTotal,
  };
}

/**
 * Kiểm tra toàn bộ phép tính của một phiếu bảng kê được quét từ ảnh:
 * - Sai lệch < 1.000đ (làm tròn đồng lẻ / tròn nghìn) -> chấp nhận được.
 * - Chấp nhận linh hoạt khi KCS ghi tổng cộng / còn lại ở ô khác hoặc dòng Bằng chữ (vd bỏ trống ô TỔNG CỘNG hay ô CÒN LẠI), miễn là kết quả tiền khớp đúng!
 * - Sai lệch >= 1.000đ ở bất kỳ dòng hàng, tổng cộng hoặc còn lại -> cảnh báo lỗi.
 */
export function auditBangKeData(data: ScannedBangKeData): BangKeAuditResult {
  const issues: BangKeAuditIssue[] = [];
  let hasRoundingNote = false;

  const { itemRows, effectivePrintedTotal } = stripSubtotalRows(
    data.rows,
    data.printedTotalAmount
  );

  const auditedRows: AuditedBangKeRow[] = itemRows.map((row, idx) => {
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
  const totalDeductions =
    (data.depositAmount || 0) + (data.advanceAmount || 0) + (data.bagDeductionAmount || 0);
  const wordsAmount = parseVietnameseWordsToVnd(data.amountInWords);

  // Trường hợp KCS bỏ trống ô TỔNG CỘNG nhưng đã ghi số tiền đúng ở CÒN LẠI / Bằng chữ / phiếu 1 dòng
  const isBlankTotalAccepted =
    effectivePrintedTotal === 0 &&
    (auditedRows.length <= 1 ||
      data.printedRemainingAmount > 0 ||
      (wordsAmount !== null && wordsAmount > 0));

  // Trường hợp KCS trừ cọc/tạm ứng rồi ghi luôn số tiền CÒN LẠI vào ô TỔNG CỘNG và để trống ô CÒN LẠI
  const isTotalActuallyRemaining =
    totalDeductions > 0 &&
    data.printedRemainingAmount === 0 &&
    !data.isAdvanceSurplus &&
    effectivePrintedTotal > 0 &&
    (isWithinTolerance(effectivePrintedTotal - (expectedTotalFromLines - totalDeductions)) ||
      isWithinTolerance(effectivePrintedTotal - (expectedTotalFromExact - totalDeductions)));

  const diffTotalVsLines = effectivePrintedTotal - expectedTotalFromLines;
  const diffTotalVsExact = effectivePrintedTotal - expectedTotalFromExact;
  const totalDiff =
    isBlankTotalAccepted || isTotalActuallyRemaining
      ? 0
      : Math.abs(diffTotalVsLines) < Math.abs(diffTotalVsExact)
        ? diffTotalVsLines
        : diffTotalVsExact;

  const isTotalMatched =
    isBlankTotalAccepted ||
    isTotalActuallyRemaining ||
    isWithinTolerance(diffTotalVsLines) ||
    isWithinTolerance(diffTotalVsExact);

  if (!isTotalMatched) {
    issues.push({
      code: 'TOTAL_AMOUNT',
      severity: 'error',
      title: 'Sai TỔNG CỘNG',
      detail: `Tổng đúng là ${formatNumberVi(expectedTotalFromLines)} đ, trên ảnh ghi ${formatNumberVi(effectivePrintedTotal)} đ (lệch ${formatNumberVi(Math.abs(totalDiff))} đ).`,
      printedValue: effectivePrintedTotal,
      expectedValue: expectedTotalFromLines,
      diff: totalDiff,
    });
  } else if (totalDiff !== 0) {
    hasRoundingNote = true;
  }

  const baseTotal =
    !isBlankTotalAccepted &&
    !isTotalActuallyRemaining &&
    isWithinTolerance(diffTotalVsExact) &&
    effectivePrintedTotal > 0
      ? effectivePrintedTotal
      : expectedTotalFromLines > 0
        ? expectedTotalFromLines
        : expectedTotalFromExact;
  const expectedRemainingSigned = baseTotal - totalDeductions;
  const expectedRemainingExactSigned = expectedTotalFromExact - totalDeductions;

  let printedRemainingSigned = 0;
  let remainingSource: BangKeAuditResult['remainingSource'] = 'cell';

  if (data.printedRemainingAmount > 0 || data.isAdvanceSurplus) {
    printedRemainingSigned = data.isAdvanceSurplus
      ? -Math.abs(data.printedRemainingAmount)
      : data.printedRemainingAmount;
    remainingSource = 'cell';
  } else if (wordsAmount !== null && wordsAmount > 0) {
    // Ô CÒN LẠI để trống nhưng dòng Bằng chữ ghi rõ số tiền cuối cùng
    printedRemainingSigned = wordsAmount;
    remainingSource = 'words';
  } else if (isTotalActuallyRemaining) {
    printedRemainingSigned = effectivePrintedTotal;
    remainingSource = 'total_cell';
  } else if (totalDeductions === 0 && (effectivePrintedTotal > 0 || auditedRows.length <= 1)) {
    // Không phát sinh trừ cọc/tạm ứng/bao và đã có tổng cộng (hoặc phiếu 1 dòng) nhưng KCS không ghi lại vào ô CÒN LẠI
    printedRemainingSigned =
      effectivePrintedTotal > 0 ? effectivePrintedTotal : expectedTotalFromLines;
    remainingSource = 'inferred_no_deduction';
  }

  const remDiffBase = printedRemainingSigned - expectedRemainingSigned;
  const remDiffExact = printedRemainingSigned - expectedRemainingExactSigned;
  const remainingDiff =
    Math.abs(remDiffBase) < Math.abs(remDiffExact) ? remDiffBase : remDiffExact;

  if (!isWithinTolerance(remDiffBase) && !isWithinTolerance(remDiffExact)) {
    const formatSigned = (val: number) =>
      val < 0 ? `Tạm ứng dư ${formatNumberVi(Math.abs(val))} đ` : `${formatNumberVi(val)} đ`;

    const sourceHint =
      remainingSource === 'words'
        ? `trên Bằng chữ ghi ${formatSigned(printedRemainingSigned)}`
        : `trên ảnh ghi ${formatSigned(printedRemainingSigned)}`;

    issues.push({
      code: 'REMAINING_AMOUNT',
      severity: 'error',
      title: 'Sai số tiền CÒN LẠI sau khi trừ',
      detail: `Đúng phải là ${formatSigned(expectedRemainingExactSigned)}, ${sourceHint} (lệch ${formatNumberVi(Math.abs(remainingDiff))} đ).`,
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
    remainingSource,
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

  const remNote =
    audit.remainingSource === 'words'
      ? ' (đọc theo Bằng chữ do ô Còn lại để trống)'
      : audit.remainingSource === 'inferred_no_deduction'
        ? ' (theo Tổng cộng, không trừ cọc/tạm ứng)'
        : audit.remainingSource === 'total_cell'
          ? ' (ghi ở dòng Tổng cộng)'
          : '';

  lines.push(
    `- Còn lại đúng: ${fmtRem(audit.expectedRemainingSigned)} | Trên ảnh: ${fmtRem(audit.printedRemainingSigned)}${remNote}`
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
