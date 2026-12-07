import { computeBangKe, formatNumberVi } from './calculator';
import { BangKeVoucherDraft, ComputedBangKeResult } from './types';

const PAGE_WIDTH = 1240;
const BASE_PAGE_HEIGHT = 1754;
const MARGIN_X = 96;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 1048
const SERIF_FONT = "'Times New Roman', 'Liberation Serif', 'Noto Serif', Georgia, serif";

const COL_WIDTHS = [76, 292, 154, 162, 148, 216] as const; // sum = 1048
const LEFT_MERGED_WIDTH = COL_WIDTHS[0] + COL_WIDTHS[1] + COL_WIDTHS[2]; // 522
const RIGHT_MERGED_WIDTH = COL_WIDTHS[3] + COL_WIDTHS[4] + COL_WIDTHS[5]; // 526

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = text.trim();
  if (!clean) return [''];

  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      current = '';
    }

    // Break oversized single token char-by-char if needed
    if (ctx.measureText(word).width <= maxWidth) {
      current = word;
    } else {
      let chunk = '';
      for (const ch of word) {
        if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      current = chunk;
    }
  }

  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function drawDottedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number
) {
  if (x2 <= x1) return;
  ctx.save();
  ctx.beginPath();
  ctx.setLineDash([2, 5]);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#334155';
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawCheckbox(
  ctx: CanvasRenderingContext2D,
  x: number,
  yTop: number,
  size: number,
  checked: boolean
) {
  ctx.save();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#111827';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, yTop, size, size);
  ctx.strokeRect(x, yTop, size, size);

  if (checked) {
    ctx.beginPath();
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    ctx.moveTo(x + size * 0.2, yTop + size * 0.52);
    ctx.lineTo(x + size * 0.44, yTop + size * 0.78);
    ctx.lineTo(x + size * 0.84, yTop + size * 0.22);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFittedSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  baseFont: (size: number) => string,
  baseSize: number,
  minSize: number,
  align: CanvasTextAlign = 'left'
) {
  ctx.save();
  let size = baseSize;
  ctx.font = baseFont(size);
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size -= 1;
    ctx.font = baseFont(size);
  }
  ctx.textAlign = align;
  ctx.fillText(text, x, y, maxWidth);
  ctx.restore();
}

function drawDottedFieldLine(
  ctx: CanvasRenderingContext2D,
  label: string,
  value: string,
  xStart: number,
  xEnd: number,
  yBaseline: number,
  labelBold = true
): number {
  ctx.save();
  ctx.fillStyle = '#111827';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `${labelBold ? '700' : '400'} 22px ${SERIF_FONT}`;
  ctx.fillText(label, xStart, yBaseline);

  const labelWidth = ctx.measureText(label).width;
  const dotStart = xStart + labelWidth + 8;

  ctx.font = `400 22px ${SERIF_FONT}`;
  const firstLineAvail = Math.max(80, xEnd - dotStart - 8);
  const cleanVal = value.trim();

  if (!cleanVal) {
    drawDottedLine(ctx, dotStart, xEnd, yBaseline + 4);
    ctx.restore();
    return 1;
  }

  // Split words for first line starting after label, then full-width lines if wrapped
  const words = cleanVal.split(/\s+/);
  const lines: string[] = [];
  let line1 = '';
  let idx = 0;

  while (idx < words.length) {
    const candidate = line1 ? `${line1} ${words[idx]}` : words[idx];
    if (ctx.measureText(candidate).width <= firstLineAvail) {
      line1 = candidate;
      idx++;
    } else {
      break;
    }
  }

  if (!line1 && words.length > 0) {
    line1 = words[0];
    idx = 1;
  }
  lines.push(line1);

  if (idx < words.length) {
    const rest = wrapTextLines(ctx, words.slice(idx).join(' '), xEnd - xStart - 8);
    lines.push(...rest);
  }

  drawDottedLine(ctx, dotStart, xEnd, yBaseline + 4);
  ctx.fillStyle = '#0f172a';
  ctx.fillText(lines[0], dotStart + 6, yBaseline, firstLineAvail);

  for (let i = 1; i < lines.length; i++) {
    const lineY = yBaseline + i * 38;
    drawDottedLine(ctx, xStart, xEnd, lineY + 4);
    ctx.fillText(lines[i], xStart + 6, lineY, xEnd - xStart - 12);
  }

  ctx.restore();
  return lines.length;
}

export function buildBangKeFileName(draft: BangKeVoucherDraft): string {
  const seller = (draft.sellerName || 'BangKe')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);

  const datePart = [
    draft.day.trim() || '00',
    draft.month.trim() || '00',
    draft.year.trim() || '2026',
  ].join('-');

  return `BangKe_${seller || 'MuaHang'}_${datePart}.png`;
}

/**
 * Vẽ Bảng Kê Mua Hàng Kiêm Phiếu Nhập Kho lên HTMLCanvasElement chuẩn tỷ lệ giấy A4 đứng.
 */
export function renderBangKeToCanvas(
  canvas: HTMLCanvasElement,
  draft: BangKeVoucherDraft,
  precomputed?: ComputedBangKeResult,
  scale = 1.5
): { logicalWidth: number; logicalHeight: number } {
  const computed = precomputed || computeBangKe(draft);

  // Đo trước chiều cao động nếu có > 5 dòng hoặc Bằng chữ/Địa chỉ xuống dòng
  const measureCtx = canvas.getContext('2d');
  if (!measureCtx) {
    return { logicalWidth: PAGE_WIDTH, logicalHeight: BASE_PAGE_HEIGHT };
  }

  const extraDetailRows = Math.max(0, computed.rows.length - 5);
  const bagExtraHeight = computed.shouldDisplayBagRow ? 50 : 0;

  measureCtx.font = `400 22px ${SERIF_FONT}`;
  const addressWrapLines = Math.max(
    1,
    wrapTextLines(measureCtx, draft.sellerAddress, CONTENT_WIDTH - 120).length
  );
  const wordsWrapLines = computed.displayAmountInWords
    ? Math.max(
        1,
        wrapTextLines(measureCtx, computed.displayAmountInWords, CONTENT_WIDTH - 140).length
      )
    : 1;

  const extraHeight =
    extraDetailRows * 62 +
    bagExtraHeight +
    (addressWrapLines - 1) * 38 +
    (wordsWrapLines - 1) * 38;

  const logicalHeight = Math.max(BASE_PAGE_HEIGHT, BASE_PAGE_HEIGHT + extraHeight - 10);

  canvas.width = Math.round(PAGE_WIDTH * scale);
  canvas.height = Math.round(logicalHeight * scale);

  const ctx = canvas.getContext('2d');
  if (!ctx) return { logicalWidth: PAGE_WIDTH, logicalHeight };

  ctx.save();
  ctx.scale(scale, scale);

  // 1. Nền giấy trắng tinh
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_WIDTH, logicalHeight);

  const left = MARGIN_X;
  const right = PAGE_WIDTH - MARGIN_X;

  // 2. Tên công ty góc trên bên trái
  ctx.fillStyle = '#111827';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  ctx.font = `700 20px ${SERIF_FONT}`;
  const companyCenterX = left + 225;
  ctx.fillText('CÔNG TY TNHH XUẤT NHẬP KHẨU', companyCenterX, 118);
  ctx.font = `700 21px ${SERIF_FONT}`;
  ctx.fillText('CHƠN CHÍNH', companyCenterX, 148);

  // 3. Dòng Nhân viên KCS & Ngày tháng năm (nghiêng)
  const kcsY = 204;
  ctx.textAlign = 'left';
  ctx.font = `italic 21px ${SERIF_FONT}`;
  ctx.fillText('Nhân viên KCS:', left + 18, kcsY);
  const kcsLabelW = ctx.measureText('Nhân viên KCS:').width;
  const kcsDotStart = left + 18 + kcsLabelW + 6;
  const kcsDotEnd = left + 470;
  drawDottedLine(ctx, kcsDotStart, kcsDotEnd, kcsY + 4);
  if (draft.kcsName.trim()) {
    ctx.save();
    ctx.font = `600 22px ${SERIF_FONT}`;
    ctx.fillStyle = '#0f172a';
    drawFittedSingleLine(
      ctx,
      draft.kcsName.trim(),
      kcsDotStart + 8,
      kcsY,
      kcsDotEnd - kcsDotStart - 16,
      (s) => `600 ${s}px ${SERIF_FONT}`,
      22,
      16,
      'left'
    );
    ctx.restore();
  }

  // Ngày ... tháng ... năm ... bên phải
  ctx.font = `italic 21px ${SERIF_FONT}`;
  ctx.fillStyle = '#111827';
  const dateBaseX = left + 528;
  let curX = dateBaseX;

  const dateParts: Array<{ label: string; value: string; dotWidth: number }> = [
    { label: 'Ngày', value: draft.day.trim(), dotWidth: 74 },
    { label: 'tháng', value: draft.month.trim(), dotWidth: 72 },
    { label: 'năm', value: draft.year.trim(), dotWidth: 96 },
  ];

  for (const part of dateParts) {
    ctx.font = `italic 21px ${SERIF_FONT}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#111827';
    ctx.fillText(part.label, curX, kcsY);
    curX += ctx.measureText(part.label).width + 6;
    drawDottedLine(ctx, curX, curX + part.dotWidth, kcsY + 4);
    if (part.value) {
      ctx.save();
      ctx.font = `600 22px ${SERIF_FONT}`;
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.fillText(part.value, curX + part.dotWidth / 2, kcsY, part.dotWidth - 4);
      ctx.restore();
    }
    curX += part.dotWidth + 10;
  }
  ctx.font = `italic 21px ${SERIF_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('.', curX - 6, kcsY);

  // 4. Tiêu đề chính giữa
  ctx.textAlign = 'center';
  ctx.fillStyle = '#111827';
  ctx.font = `700 34px ${SERIF_FONT}`;
  ctx.fillText('BẢNG KÊ MUA HÀNG KIÊM PHIẾU NHẬP KHO', PAGE_WIDTH / 2, 266);

  // 5. Khối Bên mua / Bên bán
  let infoY = 316;
  ctx.textAlign = 'left';
  ctx.font = `700 22px ${SERIF_FONT}`;
  ctx.fillText('Bên mua: CÔNG TY TNHH XUẤT NHẬP KHẨU CHƠN CHÍNH', left + 8, infoY);

  infoY += 42;
  ctx.fillText('Địa chỉ: Đường ĐT 846, Ấp 5 xã Đốc Binh Kiều, tỉnh Đồng Tháp', left + 8, infoY);

  infoY += 42;
  // Bên bán + SĐT trên cùng dòng
  const sellerRightEdge = left + 635;
  drawDottedFieldLine(ctx, 'Bên bán:', draft.sellerName, left + 8, sellerRightEdge, infoY, true);
  drawDottedFieldLine(ctx, 'SĐT:', draft.sellerPhone, sellerRightEdge + 14, right, infoY, true);

  infoY += 42;
  drawDottedFieldLine(ctx, 'CCCD:', draft.sellerCccd, left + 8, right, infoY, true);

  infoY += 42;
  const addrLines = drawDottedFieldLine(
    ctx,
    'Địa chỉ:',
    draft.sellerAddress,
    left + 8,
    right,
    infoY,
    true
  );

  // 6. Bảng chính 6 cột
  const tableTop = infoY + (addrLines - 1) * 38 + 26;
  const colStarts: number[] = [];
  let accX = left;
  for (const w of COL_WIDTHS) {
    colStarts.push(accX);
    accX += w;
  }

  const headerH = 50;
  const detailRowH = 62;
  const totalRowH = 52;
  const deductRowH = 48;
  const remainingRowH = 50;
  const recoveryRowH = 54;

  // Vẽ header bảng
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(left, tableTop, CONTENT_WIDTH, headerH);

  const headers = ['STT', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'SỐ LƯỢNG', 'ĐƠN GIÁ', 'THÀNH TIỀN'];
  ctx.fillStyle = '#111827';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 20px ${SERIF_FONT}`;

  for (let c = 0; c < headers.length; c++) {
    const cx = colStarts[c];
    const cw = COL_WIDTHS[c];
    if (c > 0) {
      ctx.beginPath();
      ctx.moveTo(cx, tableTop);
      ctx.lineTo(cx, tableTop + headerH);
      ctx.stroke();
    }
    ctx.fillText(headers[c], cx + cw / 2, tableTop + headerH / 2 + 1);
  }

  // Vẽ các dòng chi tiết (tối thiểu 5 dòng)
  let rowY = tableTop + headerH;
  for (const row of computed.rows) {
    ctx.strokeRect(left, rowY, CONTENT_WIDTH, detailRowH);
    for (let c = 1; c < COL_WIDTHS.length; c++) {
      ctx.beginPath();
      ctx.moveTo(colStarts[c], rowY);
      ctx.lineTo(colStarts[c], rowY + detailRowH);
      ctx.stroke();
    }

    const midY = rowY + detailRowH / 2 + 1;

    // STT
    ctx.fillStyle = '#111827';
    ctx.font = `400 21px ${SERIF_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(row.stt), colStarts[0] + COL_WIDTHS[0] / 2, midY);

    // PHƯƠNG TIỆN
    if (row.vehicle) {
      ctx.fillStyle = '#0f172a';
      drawFittedSingleLine(
        ctx,
        row.vehicle,
        colStarts[1] + COL_WIDTHS[1] / 2,
        midY,
        COL_WIDTHS[1] - 18,
        (s) => `500 ${s}px ${SERIF_FONT}`,
        22,
        15,
        'center'
      );
    }

    // LOẠI LÚA
    if (row.riceVariety) {
      ctx.fillStyle = '#0f172a';
      drawFittedSingleLine(
        ctx,
        row.riceVariety,
        colStarts[2] + COL_WIDTHS[2] / 2,
        midY,
        COL_WIDTHS[2] - 14,
        (s) => `500 ${s}px ${SERIF_FONT}`,
        22,
        15,
        'center'
      );
    }

    // SỐ LƯỢNG
    if (row.quantityKg > 0) {
      ctx.fillStyle = '#0f172a';
      drawFittedSingleLine(
        ctx,
        formatNumberVi(row.quantityKg),
        colStarts[3] + COL_WIDTHS[3] / 2,
        midY,
        COL_WIDTHS[3] - 14,
        (s) => `500 ${s}px ${SERIF_FONT}`,
        22,
        16,
        'center'
      );
    }

    // ĐƠN GIÁ
    if (row.unitPrice > 0) {
      ctx.fillStyle = '#0f172a';
      drawFittedSingleLine(
        ctx,
        formatNumberVi(row.unitPrice),
        colStarts[4] + COL_WIDTHS[4] / 2,
        midY,
        COL_WIDTHS[4] - 14,
        (s) => `500 ${s}px ${SERIF_FONT}`,
        22,
        16,
        'center'
      );
    }

    // THÀNH TIỀN
    if (row.finalAmount > 0) {
      ctx.fillStyle = '#0f172a';
      drawFittedSingleLine(
        ctx,
        formatNumberVi(row.finalAmount),
        colStarts[5] + COL_WIDTHS[5] - 12,
        midY,
        COL_WIDTHS[5] - 20,
        (s) => `600 ${s}px ${SERIF_FONT}`,
        22,
        16,
        'right'
      );
    }

    rowY += detailRowH;
  }

  // Dòng TỔNG CỘNG (Cols 1-3 gộp, Col 4 kg, Col 5 trống, Col 6 Thành tiền)
  ctx.strokeRect(left, rowY, CONTENT_WIDTH, totalRowH);
  for (let c = 3; c < COL_WIDTHS.length; c++) {
    ctx.beginPath();
    ctx.moveTo(colStarts[c], rowY);
    ctx.lineTo(colStarts[c], rowY + totalRowH);
    ctx.stroke();
  }

  const totalMidY = rowY + totalRowH / 2 + 1;
  ctx.fillStyle = '#111827';
  ctx.font = `700 21px ${SERIF_FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText('TỔNG CỘNG', left + LEFT_MERGED_WIDTH - 14, totalMidY);

  if (computed.totalKg > 0) {
    ctx.fillStyle = '#0f172a';
    drawFittedSingleLine(
      ctx,
      `${formatNumberVi(computed.totalKg)} kg`,
      colStarts[3] + COL_WIDTHS[3] / 2,
      totalMidY,
      COL_WIDTHS[3] - 12,
      (s) => `700 ${s}px ${SERIF_FONT}`,
      21,
      15,
      'center'
    );
  }

  if (computed.totalAmount > 0) {
    ctx.fillStyle = '#0f172a';
    drawFittedSingleLine(
      ctx,
      formatNumberVi(computed.totalAmount),
      colStarts[5] + COL_WIDTHS[5] - 12,
      totalMidY,
      COL_WIDTHS[5] - 18,
      (s) => `700 ${s}px ${SERIF_FONT}`,
      22,
      16,
      'right'
    );
  }
  rowY += totalRowH;

  // Helper vẽ dòng 2 phần (gộp Col 1-3 bên trái | gộp Col 4-6 bên phải) giống mẫu giấy
  const splitX = left + LEFT_MERGED_WIDTH;
  const drawTwoPartFooterRow = (
    height: number,
    drawLeft: (midY: number) => void,
    rightText: string,
    rightBold = false,
    rightAlign: 'right' | 'left' = 'right'
  ) => {
    ctx.strokeRect(left, rowY, CONTENT_WIDTH, height);
    ctx.beginPath();
    ctx.moveTo(splitX, rowY);
    ctx.lineTo(splitX, rowY + height);
    ctx.stroke();

    const midY = rowY + height / 2 + 1;
    drawLeft(midY);

    if (rightText) {
      ctx.fillStyle = '#0f172a';
      const anchorX = rightAlign === 'right' ? right - 16 : splitX + 16;
      drawFittedSingleLine(
        ctx,
        rightText,
        anchorX,
        midY,
        RIGHT_MERGED_WIDTH - 32,
        (s) => `${rightBold ? '700' : '500'} ${s}px ${SERIF_FONT}`,
        22,
        15,
        rightAlign
      );
    }

    rowY += height;
  };

  // Dòng TRỪ CỌC HĐ SỐ ......
  drawTwoPartFooterRow(
    deductRowH,
    (midY) => {
      const contractNo = draft.depositContractNo.trim();
      const dotW = 148;
      const rightEdge = splitX - 14;
      const dotStart = rightEdge - dotW;

      ctx.fillStyle = '#111827';
      ctx.font = `700 20px ${SERIF_FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText('TRỪ CỌC HĐ SỐ', dotStart - 6, midY);

      drawDottedLine(ctx, dotStart, rightEdge, midY + 9);
      if (contractNo) {
        ctx.fillStyle = '#0f172a';
        drawFittedSingleLine(
          ctx,
          contractNo,
          (dotStart + rightEdge) / 2,
          midY,
          dotW - 8,
          (s) => `600 ${s}px ${SERIF_FONT}`,
          20,
          14,
          'center'
        );
      }
    },
    computed.depositAmount > 0 ? formatNumberVi(computed.depositAmount) : '',
    false,
    'right'
  );

  // Dòng TRỪ TẠM ỨNG
  drawTwoPartFooterRow(
    deductRowH,
    (midY) => {
      ctx.fillStyle = '#111827';
      ctx.font = `700 20px ${SERIF_FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText('TRỪ TẠM ỨNG', splitX - 14, midY);
    },
    computed.advanceAmount > 0 ? formatNumberVi(computed.advanceAmount) : '',
    false,
    'right'
  );

  // Dòng TRỪ BAO (theo yêu cầu người dùng: trừ bao bao nhiêu viết trừ ra ngay trên bảng)
  if (computed.shouldDisplayBagRow) {
    drawTwoPartFooterRow(
      deductRowH,
      (midY) => {
        ctx.fillStyle = '#111827';
        drawFittedSingleLine(
          ctx,
          computed.bagLabel,
          splitX - 14,
          midY,
          LEFT_MERGED_WIDTH - 24,
          (s) => `700 ${s}px ${SERIF_FONT}`,
          20,
          14,
          'right'
        );
      },
      computed.bagAmount > 0 ? formatNumberVi(computed.bagAmount) : '',
      false,
      'right'
    );
  }

  // Dòng CÒN LẠI
  drawTwoPartFooterRow(
    remainingRowH,
    (midY) => {
      ctx.fillStyle = '#111827';
      ctx.font = `700 21px ${SERIF_FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText('CÒN LẠI', splitX - 14, midY);
    },
    computed.shouldDisplayRemainingValue ? formatNumberVi(computed.remainingAmount) : '',
    true,
    'right'
  );

  // Dòng ĐÁNH GIÁ THU HỒI
  drawTwoPartFooterRow(
    recoveryRowH,
    (midY) => {
      ctx.fillStyle = '#111827';
      ctx.font = `700 20px ${SERIF_FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText('ĐÁNH GIÁ THU HỒI', splitX - 14, midY);
    },
    draft.recoveryEvaluation.trim(),
    false,
    'left'
  );

  // 7. Chân phiếu: Bằng chữ, Hình thức thanh toán, STK, Ngân hàng, Chủ tài khoản, Chữ ký
  let footY = rowY + 52;
  ctx.textBaseline = 'alphabetic';

  const wordsLineCount = drawDottedFieldLine(
    ctx,
    'Bằng chữ:',
    computed.displayAmountInWords,
    left + 8,
    right,
    footY,
    false
  );

  footY += (wordsLineCount - 1) * 38 + 44;

  // Hình thức thanh toán:  [ ] Chuyển khoản   [ ] Tiền mặt
  ctx.fillStyle = '#111827';
  ctx.textAlign = 'left';
  ctx.font = `400 22px ${SERIF_FONT}`;
  ctx.fillText('Hình thức thanh toán:', left + 8, footY);

  const cb1X = left + 332;
  drawCheckbox(ctx, cb1X, footY - 19, 22, draft.paymentMethod === 'transfer');
  ctx.fillText('Chuyển khoản', cb1X + 34, footY);

  const cb2X = left + 654;
  drawCheckbox(ctx, cb2X, footY - 19, 22, draft.paymentMethod === 'cash');
  ctx.fillText('Tiền mặt', cb2X + 34, footY);

  footY += 44;
  const stkMidX = left + 532;
  drawDottedFieldLine(ctx, 'STK:', draft.bankAccountNumber, left + 8, stkMidX, footY, false);
  drawDottedFieldLine(ctx, 'Ngân hàng:', draft.bankName, stkMidX + 12, right, footY, false);

  footY += 44;
  drawDottedFieldLine(ctx, 'Chủ tài khoản:', draft.bankAccountHolder, left + 8, right, footY, false);

  // Chữ ký Bên mua / Bên bán
  footY += 58;
  ctx.fillStyle = '#111827';
  ctx.font = `700 22px ${SERIF_FONT}`;
  ctx.textAlign = 'center';
  const leftSignX = left + CONTENT_WIDTH * 0.23;
  const rightSignX = left + CONTENT_WIDTH * 0.77;
  ctx.fillText('Bên mua', leftSignX, footY);
  ctx.fillText('Bên bán', rightSignX, footY);

  if (draft.buyerSignerName.trim()) {
    ctx.font = `600 21px ${SERIF_FONT}`;
    ctx.fillStyle = '#0f172a';
    ctx.fillText(draft.buyerSignerName.trim(), leftSignX, footY + 78, 300);
  }
  if (draft.sellerSignerName.trim()) {
    ctx.font = `600 21px ${SERIF_FONT}`;
    ctx.fillStyle = '#0f172a';
    ctx.fillText(draft.sellerSignerName.trim(), rightSignX, footY + 78, 300);
  }

  ctx.restore();
  return { logicalWidth: PAGE_WIDTH, logicalHeight };
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Không thể tạo file ảnh PNG từ trình duyệt'));
          return;
        }
        resolve(blob);
      },
      'image/png',
      1.0
    );
  });
}
