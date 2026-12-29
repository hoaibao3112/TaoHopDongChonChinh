import {
  VisualContractReport,
  VisualVarietySlice,
  formatTonsCompact,
  formatTonsNumber,
} from './contractVisualReport';

const FONT_FAMILY = "'Segoe UI', Arial, sans-serif";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number | [number, number, number, number],
  fill: string,
  stroke?: string,
  lineWidth = 1
) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
  ctx.restore();
}

interface TextSegment {
  text: string;
  font: string;
  color: string;
  width: number;
}

interface TokenLine {
  segments: TextSegment[];
}

function wrapTextPlain(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: string,
  maxWidth: number
): string[] {
  if (!text) return [];
  ctx.font = font;
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && ctx.measureText(next).width > maxWidth) {
      lines.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Đo và xuống dòng danh sách các giống lúa theo ranh giới ` · `, giữ nguyên từng giống trên cùng 1 dòng.
 */
function layoutVarietySliceLines(
  ctx: CanvasRenderingContext2D,
  slices: VisualVarietySlice[],
  maxWidth: number,
  variant: 'confirmed' | 'projected'
): TokenLine[] {
  if (slices.length === 0) return [];

  const fontName = `600 12px ${FONT_FAMILY}`;
  const fontAmount = `800 12px ${FONT_FAMILY}`;
  const fontHome = `800 10.5px ${FONT_FAMILY}`;
  const fontSep = `500 12px ${FONT_FAMILY}`;

  const nameColor = variant === 'confirmed' ? '#27272a' : '#881337';
  const amountColor = variant === 'confirmed' ? '#047857' : '#be123c';
  const sepColor = variant === 'confirmed' ? '#a1a1aa' : '#fda4af';

  ctx.font = fontSep;
  const sepText = ' · ';
  const sepWidth = ctx.measureText(sepText).width;

  const lines: TokenLine[] = [];
  let curSegments: TextSegment[] = [];
  let curWidth = 0;

  for (const slice of slices) {
    const tokenSegs: TextSegment[] = [];
    const nameStr = `${slice.shortLabel}: `;
    ctx.font = fontName;
    tokenSegs.push({
      text: nameStr,
      font: fontName,
      color: nameColor,
      width: ctx.measureText(nameStr).width,
    });

    const amtStr = formatTonsCompact(slice.kg);
    ctx.font = fontAmount;
    tokenSegs.push({
      text: amtStr,
      font: fontAmount,
      color: amountColor,
      width: ctx.measureText(amtStr).width,
    });

    if (slice.isHomePaddy) {
      const homeStr = ' [NHÀ]';
      ctx.font = fontHome;
      tokenSegs.push({
        text: homeStr,
        font: fontHome,
        color: '#b45309',
        width: ctx.measureText(homeStr).width,
      });
    }

    const tokenWidth = tokenSegs.reduce((s, seg) => s + seg.width, 0);

    if (curSegments.length > 0 && curWidth + sepWidth + tokenWidth > maxWidth) {
      lines.push({ segments: curSegments });
      curSegments = [...tokenSegs];
      curWidth = tokenWidth;
    } else {
      if (curSegments.length > 0) {
        curSegments.push({
          text: sepText,
          font: fontSep,
          color: sepColor,
          width: sepWidth,
        });
        curWidth += sepWidth;
      }
      curSegments.push(...tokenSegs);
      curWidth += tokenWidth;
    }
  }

  if (curSegments.length > 0) {
    lines.push({ segments: curSegments });
  }

  return lines;
}

interface MeasuredCellContent {
  subtotalText: string;
  lines: TokenLine[];
  height: number;
}

function measureCellContent(
  ctx: CanvasRenderingContext2D,
  params: {
    slices: VisualVarietySlice[];
    subtotalKg: number;
    showSubtotal: boolean;
    maxWidth: number;
    variant: 'confirmed' | 'projected';
  }
): MeasuredCellContent {
  if (params.slices.length === 0) {
    return { subtotalText: '', lines: [], height: 18 };
  }
  const lines = layoutVarietySliceLines(
    ctx,
    params.slices,
    params.maxWidth,
    params.variant
  );
  const subtotalText = params.showSubtotal
    ? `${formatTonsNumber(params.subtotalKg)} T`
    : '';
  const subtotalH = subtotalText ? 18 : 0;
  const linesH = lines.length * 17;
  return {
    subtotalText,
    lines,
    height: subtotalH + linesH,
  };
}

function drawCellContent(
  ctx: CanvasRenderingContext2D,
  cell: MeasuredCellContent,
  x: number,
  topY: number,
  variant: 'confirmed' | 'projected',
  rowMidY: number
) {
  if (cell.lines.length === 0) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (variant === 'projected') {
      drawRoundedRect(ctx, x, rowMidY - 11, 100, 22, 999, '#ecfdf5', '#a7f3d0', 1);
      ctx.fillStyle = '#047857';
      ctx.font = `700 11px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.fillText('✓ Đã chốt đủ', x + 50, rowMidY + 0.5);
    } else {
      ctx.fillStyle = '#a1a1aa';
      ctx.font = `600 12px ${FONT_FAMILY}`;
      ctx.fillText('—', x, rowMidY);
    }
    return;
  }

  let curY = topY + 12;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  if (cell.subtotalText) {
    ctx.fillStyle = variant === 'confirmed' ? '#047857' : '#be123c';
    ctx.font = `800 12.5px ${FONT_FAMILY}`;
    ctx.fillText(cell.subtotalText, x, curY);
    curY += 18;
  }

  for (const line of cell.lines) {
    let lx = x;
    for (const seg of line.segments) {
      ctx.font = seg.font;
      ctx.fillStyle = seg.color;
      ctx.fillText(seg.text, lx, curY);
      lx += seg.width;
    }
    curY += 17;
  }
}

interface MeasuredScheduleRow {
  id: string;
  primaryLabel: string;
  subLabel: string;
  subIsAccent: boolean;
  hasNewContract: boolean;
  totalKg: number;
  confirmedCell: MeasuredCellContent;
  projectedCell: MeasuredCellContent;
  rowHeight: number;
}

/**
 * Vẽ Báo Cáo Hợp Đồng cấu trúc 2 tầng (7 ngày chi tiết + Các tuần sau gom gọn, tách riêng Đã chốt / Dự kiến) ra PNG 2x Retina.
 */
export async function renderContractVisualReportPng(
  report: VisualContractReport
): Promise<Blob> {
  const outerW = 980;
  const cardX = 20;
  const cardY = 20;
  const cardW = outerW - cardX * 2; // 940
  const padX = 26;
  const contentX = cardX + padX; // 46
  const contentW = cardW - padX * 2; // 888

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) {
    throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');
  }

  // Bề rộng 4 cột chuẩn cho cả Phần 1 (Ngày) và Phần 2 (Tuần)
  const colDateW = 144;
  const colTotalW = 96;
  const colConfW = 340;
  const colProjW = 308; // 144 + 96 + 340 + 308 = 888

  const measureRow = (params: {
    id: string;
    primaryLabel: string;
    subLabel: string;
    subIsAccent: boolean;
    hasNewContract: boolean;
    totalKg: number;
    confirmedKg: number;
    projectedKg: number;
    confirmedItems: VisualVarietySlice[];
    projectedItems: VisualVarietySlice[];
    status: 'confirmed' | 'projected' | 'mixed';
  }): MeasuredScheduleRow => {
    const showSubtotals = params.status === 'mixed';
    const confirmedCell = measureCellContent(mCtx, {
      slices: params.confirmedItems,
      subtotalKg: params.confirmedKg,
      showSubtotal: showSubtotals,
      maxWidth: colConfW - 22,
      variant: 'confirmed',
    });
    const projectedCell = measureCellContent(mCtx, {
      slices: params.projectedItems,
      subtotalKg: params.projectedKg,
      showSubtotal: showSubtotals,
      maxWidth: colProjW - 22,
      variant: 'projected',
    });
    const contentH = Math.max(confirmedCell.height, projectedCell.height);
    const minH = params.hasNewContract ? 54 : 46;
    const rowHeight = Math.max(minH, contentH + 18);
    return {
      id: params.id,
      primaryLabel: params.primaryLabel,
      subLabel: params.subLabel,
      subIsAccent: params.subIsAccent,
      hasNewContract: params.hasNewContract,
      totalKg: params.totalKg,
      confirmedCell,
      projectedCell,
      rowHeight,
    };
  };

  const nearMeasuredRows = report.nearDays.map((d) =>
    measureRow({
      id: d.id,
      primaryLabel: d.shortDateLabel,
      subLabel: d.weekdayLabel,
      subIsAccent: false,
      hasNewContract: d.isChangedByNewContract,
      totalKg: d.totalKg,
      confirmedKg: d.confirmedKg,
      projectedKg: d.projectedKg,
      confirmedItems: d.confirmedItems,
      projectedItems: d.projectedItems,
      status: d.status,
    })
  );

  const weekMeasuredRows = report.futureWeeks.map((w) =>
    measureRow({
      id: w.id,
      primaryLabel: `Tuần ${w.dateRangeLabel}`,
      subLabel: `${w.dayCount} ngày`,
      subIsAccent: true,
      hasNewContract: w.hasNewContractChange,
      totalKg: w.totalKg,
      confirmedKg: w.confirmedKg,
      projectedKg: w.projectedKg,
      confirmedItems: w.confirmedItems,
      projectedItems: w.projectedItems,
      status: w.status,
    })
  );

  // Đo dòng thông báo HĐ mới
  const changeLines = report.changeSummaryText
    ? wrapTextPlain(
        mCtx,
        report.changeSummaryText,
        `600 12px ${FONT_FAMILY}`,
        contentW - 96
      )
    : [];

  // Tính chiều cao các khối
  const headerH = 66;
  const kpiBlockH = 92; // 3 chỉ số + thanh tỷ lệ 2 màu
  const changeBannerH = changeLines.length > 0 ? 16 + changeLines.length * 17 : 0;
  const changeBannerGap = changeLines.length > 0 ? 10 : 0;

  const varietySectionHeaderH = 22;
  const varietyTableHeaderH = 30;
  const varietyRowH = 28;
  const varietyBlockH =
    report.varietySummaries.length > 0
      ? varietySectionHeaderH +
        varietyTableHeaderH +
        report.varietySummaries.length * varietyRowH +
        16
      : 0;

  const sectionHeadingH = 24;
  const tableHeaderH = 32;

  const nearBodyH = nearMeasuredRows.reduce((s, r) => s + r.rowHeight, 0);
  const nearBlockH =
    nearMeasuredRows.length > 0
      ? sectionHeadingH + tableHeaderH + nearBodyH + 16
      : 0;

  const weekBodyH = weekMeasuredRows.reduce((s, r) => s + r.rowHeight, 0);
  const weekBlockH =
    weekMeasuredRows.length > 0
      ? sectionHeadingH + tableHeaderH + weekBodyH + 16
      : 0;

  const footerH = 34;
  const topPad = 24;
  const bottomPad = 18;

  const cardH =
    topPad +
    headerH +
    14 +
    kpiBlockH +
    changeBannerGap +
    changeBannerH +
    16 +
    varietyBlockH +
    nearBlockH +
    weekBlockH +
    footerH +
    bottomPad;
  const outerH = cardY * 2 + cardH;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = outerW * scale;
  canvas.height = outerH * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không khởi tạo được Canvas để vẽ ảnh.');
  }
  ctx.scale(scale, scale);

  // Nền ngoài & khung chính
  ctx.fillStyle = '#f4f4f5';
  ctx.fillRect(0, 0, outerW, outerH);
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20, '#ffffff', '#e4e4e7', 1.2);

  let y = cardY + topPad;

  // ── 1. Header ──
  let textStartX = contentX;
  try {
    const logo = await loadImage('/logo.png');
    const logoH = 44;
    const logoW = Math.round(logoH * (logo.naturalWidth / Math.max(1, logo.naturalHeight)));
    ctx.drawImage(logo, contentX, y + 3, logoW, logoH);
    textStartX = contentX + logoW + 14;
  } catch {
    // Bỏ qua nếu không tải được logo
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#047857';
  ctx.font = `700 11.5px ${FONT_FAMILY}`;
  ctx.fillText('CÔNG TY TNHH XNK CHƠN CHÍNH', textStartX, y + 16);

  ctx.fillStyle = '#09090b';
  ctx.font = `800 19px ${FONT_FAMILY}`;
  ctx.fillText('KẾ HOẠCH NHẬN LÚA THEO HỢP ĐỒNG', textStartX, y + 40);

  const metaParts: string[] = [];
  if (report.reportDateDisplay) metaParts.push(`Báo cáo ${report.reportDateDisplay}`);
  if (report.fromDateDisplay && report.toDateDisplay) {
    metaParts.push(`Nhận ${report.fromDateDisplay} → ${report.toDateDisplay}`);
  }
  ctx.fillStyle = '#52525b';
  ctx.font = `500 12px ${FONT_FAMILY}`;
  ctx.fillText(metaParts.join('   ·   '), textStartX, y + 59);

  const rightPillText = report.kcsLabel
    ? `KCS: ${report.kcsLabel} · ${report.totalDays} ngày`
    : `${report.totalDays} ngày · ${report.displayRowCount} dòng`;
  ctx.font = `700 11.5px ${FONT_FAMILY}`;
  const rpW = Math.ceil(ctx.measureText(rightPillText).width + 22);
  drawRoundedRect(
    ctx,
    contentX + contentW - rpW,
    y + 10,
    rpW,
    28,
    9,
    report.kcsLabel ? '#fff1f2' : '#ecfdf5',
    report.kcsLabel ? '#fecdd3' : '#a7f3d0',
    1
  );
  ctx.fillStyle = report.kcsLabel ? '#be123c' : '#047857';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(rightPillText, contentX + contentW - rpW / 2, y + 24);

  y += headerH + 14;

  // ── 2. Khối Tổng Quan + Thanh Tỷ Lệ + Phân Loại Tươi/Khô/Nếp ──
  drawRoundedRect(ctx, contentX, y, contentW, kpiBlockH, 12, '#fafafa', '#e4e4e7', 1);

  const confirmedPct =
    report.totalKg > 0 ? Math.round((report.confirmedKg / report.totalKg) * 100) : 0;
  const projectedPct = report.totalKg > 0 ? 100 - confirmedPct : 0;

  const categoryParts: string[] = [];
  if (report.categoryTotals.freshKg > 0) {
    categoryParts.push(`Tươi ${formatTonsNumber(report.categoryTotals.freshKg)}T`);
  }
  if (report.categoryTotals.dryKg > 0) {
    categoryParts.push(`Khô ${formatTonsNumber(report.categoryTotals.dryKg)}T`);
  }
  if (report.categoryTotals.glutinousKg > 0) {
    categoryParts.push(`Nếp ${formatTonsNumber(report.categoryTotals.glutinousKg)}T`);
  }
  const totalSubLabel =
    categoryParts.length > 0 ? categoryParts.join(' · ') : `${report.totalDays} ngày`;

  const kpiColW = contentW / 3;
  const kpiItems = [
    {
      label: 'Tổng kế hoạch',
      value: `${formatTonsNumber(report.totalKg)} tấn`,
      sub: totalSubLabel,
      labelColor: '#52525b',
      valueColor: '#09090b',
      subColor: '#52525b',
    },
    {
      label: 'Đã chốt (chắc chắn)',
      value: `${formatTonsNumber(report.confirmedKg)} tấn`,
      sub: `${confirmedPct}% tổng kế hoạch`,
      labelColor: '#047857',
      valueColor: '#065f46',
      subColor: '#059669',
    },
    {
      label: 'Lượng dự kiến',
      value: `${formatTonsNumber(report.projectedKg)} tấn`,
      sub:
        report.projectedKg > 0
          ? `${projectedPct}% tổng kế hoạch`
          : 'Đã chốt toàn bộ',
      labelColor: report.projectedKg > 0 ? '#be123c' : '#047857',
      valueColor: report.projectedKg > 0 ? '#9f1239' : '#065f46',
      subColor: report.projectedKg > 0 ? '#e11d48' : '#059669',
    },
  ];

  kpiItems.forEach((item, idx) => {
    const kx = contentX + idx * kpiColW;
    if (idx > 0) {
      ctx.strokeStyle = '#e4e4e7';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(kx, y + 12);
      ctx.lineTo(kx, y + 66);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = item.labelColor;
    ctx.font = `700 11px ${FONT_FAMILY}`;
    ctx.fillText(item.label, kx + 16, y + 23);

    ctx.fillStyle = item.valueColor;
    ctx.font = `800 20px ${FONT_FAMILY}`;
    ctx.fillText(item.value, kx + 16, y + 48);

    ctx.fillStyle = item.subColor;
    ctx.font = `600 11px ${FONT_FAMILY}`;
    ctx.fillText(item.sub, kx + 16, y + 64);
  });

  // Thanh tỷ lệ 2 màu
  const barX = contentX + 16;
  const barY = y + 75;
  const barW = contentW - 32;
  const barH = 6;
  drawRoundedRect(ctx, barX, barY, barW, barH, 3, '#ffe4e6');
  const confBarW = report.totalKg > 0 ? Math.round((report.confirmedKg / report.totalKg) * barW) : barW;
  if (confBarW > 0) {
    drawRoundedRect(
      ctx,
      barX,
      barY,
      confBarW,
      barH,
      confBarW >= barW ? 3 : [3, 0, 0, 3],
      '#059669'
    );
  }
  if (report.projectedKg > 0 && confBarW < barW) {
    const projW = barW - confBarW;
    drawRoundedRect(
      ctx,
      barX + confBarW,
      barY,
      projW,
      barH,
      confBarW <= 0 ? 3 : [0, 3, 3, 0],
      '#e11d48'
    );
  }

  y += kpiBlockH;

  // Thanh cảnh báo HĐ mới
  if (changeLines.length > 0) {
    y += changeBannerGap;
    drawRoundedRect(ctx, contentX, y, contentW, changeBannerH, 10, '#fffbeb', '#fde68a', 1);
    drawRoundedRect(ctx, contentX + 10, y + 7, 58, 19, 5, '#fef3c7', '#f59e0b', 1);
    ctx.fillStyle = '#92400e';
    ctx.font = `800 10px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HĐ MỚI', contentX + 39, y + 17);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#78350f';
    ctx.font = `600 12px ${FONT_FAMILY}`;
    changeLines.forEach((line, i) => {
      ctx.fillText(line, contentX + 78, y + 20 + i * 17);
    });
    y += changeBannerH;
  }

  y += 16;

  // ── 3. Bảng Mini Cơ Cấu Theo Giống Lúa ──
  if (report.varietySummaries.length > 0) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#27272a';
    ctx.font = `700 12px ${FONT_FAMILY}`;
    ctx.fillText('Cơ cấu theo giống lúa (Tấn)', contentX, y + 13);
    y += varietySectionHeaderH;

    const vTableH =
      varietyTableHeaderH + report.varietySummaries.length * varietyRowH;
    drawRoundedRect(ctx, contentX, y, contentW, vTableH, 10, '#ffffff', '#e4e4e7', 1);

    // Header
    drawRoundedRect(
      ctx,
      contentX,
      y,
      contentW,
      varietyTableHeaderH,
      [10, 10, 0, 0],
      '#f4f4f5'
    );
    ctx.strokeStyle = '#e4e4e7';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(contentX, y + varietyTableHeaderH);
    ctx.lineTo(contentX + contentW, y + varietyTableHeaderH);
    ctx.stroke();

    const vCol1X = contentX; // Giống lúa (260)
    const vCol2X = vCol1X + 260; // Đã chốt (145)
    const vCol3X = vCol2X + 145; // Dự kiến (145)
    const vCol4X = vCol3X + 145; // Tổng (145)
    const vCol5X = vCol4X + 145; // Tỷ trọng (193)

    ctx.fillStyle = '#52525b';
    ctx.font = `600 11px ${FONT_FAMILY}`;
    ctx.textBaseline = 'middle';

    ctx.textAlign = 'left';
    ctx.fillText('Giống lúa', vCol1X + 14, y + varietyTableHeaderH / 2);
    ctx.textAlign = 'right';
    ctx.fillText('Đã chốt', vCol2X + 145 - 12, y + varietyTableHeaderH / 2);
    ctx.fillText('Dự kiến', vCol3X + 145 - 12, y + varietyTableHeaderH / 2);
    ctx.fillText('Tổng', vCol4X + 145 - 12, y + varietyTableHeaderH / 2);
    ctx.fillText('Tỷ trọng', vCol5X + 193 - 14, y + varietyTableHeaderH / 2);

    let vy = y + varietyTableHeaderH;
    report.varietySummaries.forEach((v, idx) => {
      if (idx > 0) {
        ctx.strokeStyle = '#f4f4f5';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(contentX, vy);
        ctx.lineTo(contentX + contentW, vy);
        ctx.stroke();
      }
      if (idx % 2 === 1) {
        drawRoundedRect(
          ctx,
          contentX + 1,
          vy,
          contentW - 2,
          varietyRowH - (idx === report.varietySummaries.length - 1 ? 1 : 0),
          idx === report.varietySummaries.length - 1 ? [0, 0, 9, 9] : 0,
          '#fafafa'
        );
      }

      const midY = vy + varietyRowH / 2 + 0.5;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillStyle = v.isDry ? '#92400e' : '#09090b';
      ctx.font = `700 12px ${FONT_FAMILY}`;
      ctx.fillText(v.shortLabel, vCol1X + 14, midY);

      if (v.hasHomePaddy) {
        const nw = ctx.measureText(v.shortLabel).width;
        drawRoundedRect(ctx, vCol1X + 20 + nw, vy + 6, 40, 16, 4, '#fef3c7', '#fde68a', 1);
        ctx.fillStyle = '#b45309';
        ctx.font = `800 9.5px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText('NHÀ', vCol1X + 40 + nw, midY);
      }

      ctx.textAlign = 'right';
      ctx.font = `700 12px ${FONT_FAMILY}`;
      ctx.fillStyle = v.confirmedKg > 0 ? '#047857' : '#a1a1aa';
      ctx.fillText(
        v.confirmedKg > 0 ? `${formatTonsNumber(v.confirmedKg)} T` : '—',
        vCol2X + 145 - 12,
        midY
      );

      ctx.fillStyle = v.projectedKg > 0 ? '#be123c' : '#a1a1aa';
      ctx.fillText(
        v.projectedKg > 0 ? `${formatTonsNumber(v.projectedKg)} T` : '—',
        vCol3X + 145 - 12,
        midY
      );

      ctx.fillStyle = '#09090b';
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.fillText(`${formatTonsNumber(v.totalKg)} T`, vCol4X + 145 - 12, midY);

      // Mini bar tỷ trọng
      const miniBarX = vCol5X + 24;
      const miniBarW = 104;
      const miniBarY = vy + varietyRowH / 2 - 3;
      drawRoundedRect(ctx, miniBarX, miniBarY, miniBarW, 6, 3, '#f4f4f5');
      const totalShareW = Math.round((v.sharePct / 100) * miniBarW);
      const confShareW =
        v.totalKg > 0 ? Math.round((v.confirmedKg / v.totalKg) * totalShareW) : 0;
      const projShareW = Math.max(0, totalShareW - confShareW);
      if (confShareW > 0) {
        drawRoundedRect(
          ctx,
          miniBarX,
          miniBarY,
          confShareW,
          6,
          projShareW > 0 ? [3, 0, 0, 3] : 3,
          '#10b981'
        );
      }
      if (projShareW > 0) {
        drawRoundedRect(
          ctx,
          miniBarX + confShareW,
          miniBarY,
          projShareW,
          6,
          confShareW > 0 ? [0, 3, 3, 0] : 3,
          '#fb7185'
        );
      }

      ctx.fillStyle = '#52525b';
      ctx.font = `600 11.5px ${FONT_FAMILY}`;
      ctx.fillText(`${v.sharePct}%`, vCol5X + 193 - 14, midY);

      vy += varietyRowH;
    });

    y += vTableH + 16;
  }

  // Helper vẽ bảng lịch trình cho Phần 1 (Ngày) và Phần 2 (Tuần)
  const drawScheduleTable = (
    heading: string,
    col1Header: string,
    measuredRows: MeasuredScheduleRow[]
  ) => {
    if (measuredRows.length === 0) return;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#27272a';
    ctx.font = `700 12px ${FONT_FAMILY}`;
    ctx.fillText(heading, contentX, y + 14);
    y += sectionHeadingH;

    const bodyH = measuredRows.reduce((s, r) => s + r.rowHeight, 0);
    const tblH = tableHeaderH + bodyH;
    drawRoundedRect(ctx, contentX, y, contentW, tblH, 10, '#ffffff', '#e4e4e7', 1);

    drawRoundedRect(ctx, contentX, y, contentW, tableHeaderH, [10, 10, 0, 0], '#f4f4f5');
    ctx.strokeStyle = '#e4e4e7';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(contentX, y + tableHeaderH);
    ctx.lineTo(contentX + contentW, y + tableHeaderH);
    ctx.stroke();

    const c1X = contentX;
    const c2X = c1X + colDateW;
    const c3X = c2X + colTotalW;
    const c4X = c3X + colConfW;

    ctx.fillStyle = '#52525b';
    ctx.font = `600 11px ${FONT_FAMILY}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(col1Header, c1X + 14, y + tableHeaderH / 2);
    ctx.textAlign = 'right';
    ctx.fillText('Tổng', c2X + colTotalW - 12, y + tableHeaderH / 2);
    ctx.textAlign = 'left';
    ctx.fillText('Đã chốt (Tấn)', c3X + 12, y + tableHeaderH / 2);
    ctx.fillText('Dự kiến (Tấn)', c4X + 12, y + tableHeaderH / 2);

    let ry = y + tableHeaderH;
    measuredRows.forEach((mr, idx) => {
      if (idx > 0) {
        ctx.strokeStyle = '#f4f4f5';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(contentX, ry);
        ctx.lineTo(contentX + contentW, ry);
        ctx.stroke();
      }
      if (idx % 2 === 1) {
        drawRoundedRect(
          ctx,
          contentX + 1,
          ry,
          contentW - 2,
          mr.rowHeight - (idx === measuredRows.length - 1 ? 1 : 0),
          idx === measuredRows.length - 1 ? [0, 0, 9, 9] : 0,
          '#fafafa'
        );
      }

      if (mr.hasNewContract) {
        drawRoundedRect(ctx, contentX + 3, ry + 6, 3, mr.rowHeight - 12, 1.5, '#f59e0b');
      }

      const rowMidY = ry + mr.rowHeight / 2;

      // Cột 1: Ngày / Tuần
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#09090b';
      ctx.font = `700 12.5px ${FONT_FAMILY}`;
      ctx.fillText(mr.primaryLabel, c1X + 14, rowMidY - 2);

      ctx.fillStyle = mr.subIsAccent ? '#0369a1' : '#71717a';
      ctx.font = `600 11px ${FONT_FAMILY}`;
      ctx.fillText(mr.subLabel, c1X + 14, rowMidY + 14);

      if (mr.hasNewContract) {
        const subW = ctx.measureText(mr.subLabel).width;
        const bx = c1X + 14 + subW + 6;
        const by = rowMidY + 3.5;
        drawRoundedRect(ctx, bx, by, 44, 14, 4, '#fef3c7', '#fcd34d', 1);
        ctx.fillStyle = '#b45309';
        ctx.font = `800 9px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('HĐ mới', bx + 22, by + 7.3);
      }

      // Cột 2: Tổng
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#09090b';
      ctx.font = `800 13.5px ${FONT_FAMILY}`;
      ctx.fillText(`${formatTonsNumber(mr.totalKg)} T`, c2X + colTotalW - 12, rowMidY);

      // Cột 3: Đã chốt
      const confTopY = ry + (mr.rowHeight - mr.confirmedCell.height) / 2;
      drawCellContent(ctx, mr.confirmedCell, c3X + 12, confTopY, 'confirmed', rowMidY);

      // Cột 4: Dự kiến
      const projTopY = ry + (mr.rowHeight - mr.projectedCell.height) / 2;
      drawCellContent(ctx, mr.projectedCell, c4X + 12, projTopY, 'projected', rowMidY);

      ry += mr.rowHeight;
    });

    y += tblH + 16;
  };

  // ── 4. Phần 1: Chi tiết 7 ngày tới (hoặc toàn bộ nếu viewMode === 'all') ──
  if (nearMeasuredRows.length > 0) {
    const firstNear = report.nearDays[0];
    const lastNear = report.nearDays[report.nearDays.length - 1];
    const nearHeading =
      report.viewMode === 'all' || report.futureWeeks.length === 0
        ? `Chi tiết kế hoạch theo ngày (${firstNear.shortDateLabel} → ${lastNear.shortDateLabel})`
        : `Phần 1 · ${report.nearDays.length} ngày tới — Chi tiết từng ngày (${firstNear.shortDateLabel} → ${lastNear.shortDateLabel})`;
    drawScheduleTable(nearHeading, 'Ngày nhận', nearMeasuredRows);
  }

  // ── 5. Phần 2: Các tuần tiếp theo (gom theo tuần T2–CN) ──
  if (weekMeasuredRows.length > 0) {
    const firstW = report.futureWeeks[0];
    const lastW = report.futureWeeks[report.futureWeeks.length - 1];
    const firstD = firstW.days[0]?.shortDateLabel ?? '';
    const lastD = lastW.days[lastW.days.length - 1]?.shortDateLabel ?? '';
    drawScheduleTable(
      `Phần 2 · Các tuần tiếp theo — Gom theo tuần (${firstD} → ${lastD})`,
      'Tuần (Số ngày)',
      weekMeasuredRows
    );
  }

  // ── 6. Footer ──
  drawRoundedRect(ctx, contentX, y, contentW, footerH, 9, '#f4f4f5', '#e4e4e7', 1);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#52525b';
  ctx.font = `500 11px ${FONT_FAMILY}`;
  ctx.fillText(
    'Đơn vị: Tấn  ·  Số liệu đã tách riêng Đã chốt và Dự kiến  ·  Khô/Nếp ghi rõ nhãn  ·  [NHÀ] = Lúa nhà  ·  HĐ mới = Phát sinh từ HĐ ký mới',
    contentX + contentW / 2,
    y + footerH / 2
  );

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Không thể xuất ảnh PNG từ Canvas.'));
    }, 'image/png');
  });
}

export async function copyPngBlobToClipboard(blob: Blob): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== 'function' ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

export function downloadPngBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
