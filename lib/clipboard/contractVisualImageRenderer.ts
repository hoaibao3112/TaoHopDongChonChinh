import {
  VisualContractReport,
  VisualVarietySummary,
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

function computeNiceYAxis(maxTons: number): { yMax: number; ticks: number[] } {
  const safeMax = Math.max(10, maxTons);
  const candidates = [10, 25, 50, 100, 200, 250, 500, 1000, 1500, 2000, 2500, 5000];
  let chosenStep = 500;
  for (const s of candidates) {
    if (Math.ceil(safeMax / s) <= 4) {
      chosenStep = s;
      break;
    }
  }
  const tickCount = Math.max(2, Math.ceil(safeMax / chosenStep));
  const yMax = tickCount * chosenStep;
  const ticks: number[] = [];
  for (let i = 0; i <= tickCount; i++) {
    ticks.push(i * chosenStep);
  }
  return { yMax, ticks };
}

function selectNonOverlappingBarLabels(
  ctx: CanvasRenderingContext2D,
  bars: Array<{ cx: number; topY: number; tons: number; label: string }>,
  slotW: number
): Set<number> {
  const chosen = new Set<number>();
  if (bars.length === 0) return chosen;
  if (bars.length <= 14 && slotW >= 46) {
    for (let i = 0; i < bars.length; i++) chosen.add(i);
    return chosen;
  }

  let maxVal = -1;
  let maxIdx = 0;
  for (let i = 0; i < bars.length; i++) {
    if (bars[i].tons > maxVal) {
      maxVal = bars[i].tons;
      maxIdx = i;
    }
  }

  const priority: number[] = [maxIdx, 0, bars.length - 1];
  for (let i = 1; i < bars.length - 1; i++) {
    const prev = bars[i - 1].tons;
    const cur = bars[i].tons;
    const next = bars[i + 1].tons;
    const isPeak = (cur >= prev && cur > next) || (cur > prev && cur >= next);
    const isStepChange = Math.abs(cur - prev) >= maxVal * 0.12;
    if (isPeak || isStepChange) priority.push(i);
  }
  for (let i = 0; i < bars.length; i++) priority.push(i);

  const placedBoxes: Array<{ x1: number; x2: number; y: number }> = [];
  ctx.font = `700 10px ${FONT_FAMILY}`;

  const seen = new Set<number>();
  for (const idx of priority) {
    if (seen.has(idx)) continue;
    seen.add(idx);

    const b = bars[idx];
    if (b.tons <= 0) continue;
    const w = ctx.measureText(b.label).width;
    const x1 = b.cx - w / 2 - 4;
    const x2 = b.cx + w / 2 + 4;
    const y = b.topY - 6;

    const collides = placedBoxes.some(
      (box) => !(x2 < box.x1 || x1 > box.x2) && Math.abs(y - box.y) < 13
    );
    if (!collides) {
      chosen.add(idx);
      placedBoxes.push({ x1, x2, y });
    }
  }

  return chosen;
}

function groupVarietiesForChart(
  summaries: VisualVarietySummary[],
  maxRows = 7
): VisualVarietySummary[] {
  if (summaries.length <= maxRows) return summaries;
  const head = summaries.slice(0, maxRows - 1);
  const rest = summaries.slice(maxRows - 1);
  const totalKg = rest.reduce((s, r) => s + r.totalKg, 0);
  const confirmedKg = rest.reduce((s, r) => s + r.confirmedKg, 0);
  const projectedKg = rest.reduce((s, r) => s + r.projectedKg, 0);
  const sharePct = rest.reduce((s, r) => s + r.sharePct, 0);
  return [
    ...head,
    {
      key: '__OTHER__',
      label: `${rest.length} giống khác`,
      shortLabel: `${rest.length} giống khác`,
      isDry: false,
      paddyGroup: 'fresh',
      hasHomePaddy: rest.some((r) => r.hasHomePaddy),
      totalKg,
      confirmedKg,
      projectedKg,
      sharePct,
    },
  ];
}

/**
 * Vẽ 1 ảnh Biểu Đồ Tổng Quan (Executive Dashboard) 2x Retina gửi Sếp trên Zalo:
 * Header + 3 KPI + Donut Chart + Thanh Ngang Giống Lúa + Biểu Đồ Cột Theo Ngày + Thẻ Tuần.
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

  const changeLines = report.changeSummaryText
    ? wrapTextPlain(
        mCtx,
        report.changeSummaryText,
        `600 11.5px ${FONT_FAMILY}`,
        contentW - 96
      )
    : [];

  const chartVarieties = groupVarietiesForChart(report.varietySummaries, 7);
  const varietyBarRowH = 26;
  const rightChartInnerH = 54 + Math.max(4, chartVarieties.length) * varietyBarRowH;
  const midRowH = Math.max(222, rightChartInnerH);

  const headerH = 62;
  const kpiH = 82;
  const changeBannerH = changeLines.length > 0 ? 16 + changeLines.length * 16 : 0;
  const changeBannerGap = changeLines.length > 0 ? 10 : 0;
  const dailyChartH = 248;

  const weeks = report.allWeeks;
  const weekCols = weeks.length <= 5 ? Math.max(1, weeks.length) : 4;
  const weekRowsCount = weeks.length > 0 ? Math.ceil(weeks.length / weekCols) : 0;
  const weekCardH = 74;
  const weekRowGap = 10;
  const weekSectionH =
    weekRowsCount > 0
      ? 24 + weekRowsCount * weekCardH + Math.max(0, weekRowsCount - 1) * weekRowGap
      : 0;
  const weekSectionGap = weekSectionH > 0 ? 14 : 0;

  const footerH = 30;
  const topPad = 22;
  const bottomPad = 18;

  const cardH =
    topPad +
    headerH +
    12 +
    kpiH +
    changeBannerGap +
    changeBannerH +
    14 +
    midRowH +
    14 +
    dailyChartH +
    weekSectionGap +
    weekSectionH +
    14 +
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
    ctx.drawImage(logo, contentX, y + 2, logoW, logoH);
    textStartX = contentX + logoW + 14;
  } catch {
    // Bỏ qua nếu không tải được logo
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#047857';
  ctx.font = `700 11px ${FONT_FAMILY}`;
  ctx.fillText('CÔNG TY TNHH XNK CHƠN CHÍNH', textStartX, y + 14);

  ctx.fillStyle = '#09090b';
  ctx.font = `800 19px ${FONT_FAMILY}`;
  ctx.fillText('KẾ HOẠCH NHẬN LÚA THEO HỢP ĐỒNG', textStartX, y + 38);

  const metaParts: string[] = [];
  if (report.reportDateDisplay) metaParts.push(`Báo cáo ${report.reportDateDisplay}`);
  if (report.fromDateDisplay && report.toDateDisplay) {
    metaParts.push(`Từ ${report.fromDateDisplay} → ${report.toDateDisplay}`);
  }
  ctx.fillStyle = '#52525b';
  ctx.font = `500 12px ${FONT_FAMILY}`;
  ctx.fillText(metaParts.join('   ·   '), textStartX, y + 56);

  const pillText = report.kcsLabel
    ? `KCS: ${report.kcsLabel} · ${report.totalDays} ngày`
    : `${report.totalDays} ngày`;
  ctx.font = `700 11.5px ${FONT_FAMILY}`;
  const rpW = Math.ceil(ctx.measureText(pillText).width + 24);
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
  ctx.fillText(pillText, contentX + contentW - rpW / 2, y + 24);

  y += headerH + 12;

  // ── 2. 3 KPI Tổng Quan ──
  drawRoundedRect(ctx, contentX, y, contentW, kpiH, 12, '#fafafa', '#e4e4e7', 1);

  const confirmedPct =
    report.totalKg > 0 ? Math.round((report.confirmedKg / report.totalKg) * 100) : 0;
  const projectedPct = report.totalKg > 0 ? 100 - confirmedPct : 0;

  const catParts: string[] = [];
  if (report.categoryTotals.freshKg > 0) {
    catParts.push(`Tươi ${formatTonsNumber(report.categoryTotals.freshKg)}T`);
  }
  if (report.categoryTotals.dryKg > 0) {
    catParts.push(`Khô ${formatTonsNumber(report.categoryTotals.dryKg)}T`);
  }
  if (report.categoryTotals.glutinousKg > 0) {
    catParts.push(`Nếp ${formatTonsNumber(report.categoryTotals.glutinousKg)}T`);
  }

  const kpiColW = contentW / 3;
  const kpiItems = [
    {
      label: 'Tổng kế hoạch',
      value: `${formatTonsNumber(report.totalKg)} tấn`,
      sub: catParts.length > 0 ? catParts.join(' · ') : `${report.totalDays} ngày`,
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
      ctx.moveTo(kx, y + 14);
      ctx.lineTo(kx, y + kpiH - 14);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = item.labelColor;
    ctx.font = `700 11px ${FONT_FAMILY}`;
    ctx.fillText(item.label, kx + 18, y + 23);

    ctx.fillStyle = item.valueColor;
    ctx.font = `800 21px ${FONT_FAMILY}`;
    ctx.fillText(item.value, kx + 18, y + 49);

    ctx.fillStyle = item.subColor;
    ctx.font = `600 11px ${FONT_FAMILY}`;
    ctx.fillText(item.sub, kx + 18, y + 68);
  });

  y += kpiH;

  if (changeLines.length > 0) {
    y += changeBannerGap;
    drawRoundedRect(ctx, contentX, y, contentW, changeBannerH, 10, '#fffbeb', '#fde68a', 1);
    drawRoundedRect(ctx, contentX + 10, y + 7, 58, 18, 5, '#fef3c7', '#f59e0b', 1);
    ctx.fillStyle = '#92400e';
    ctx.font = `800 10px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HĐ MỚI', contentX + 39, y + 16);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#78350f';
    ctx.font = `600 11.5px ${FONT_FAMILY}`;
    changeLines.forEach((line, i) => {
      ctx.fillText(line, contentX + 78, y + 19 + i * 16);
    });
    y += changeBannerH;
  }

  y += 14;

  // ── 3. Hàng Biểu Đồ Giữa: Donut Chart (Trái) + Horizontal Stacked Bars (Phải) ──
  const midGap = 14;
  const leftW = 316;
  const rightW = contentW - leftW - midGap; // 558
  const leftX = contentX;
  const rightX = contentX + leftW + midGap;

  // 3A. Donut Chart Card
  drawRoundedRect(ctx, leftX, y, leftW, midRowH, 14, '#ffffff', '#e4e4e7', 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#18181b';
  ctx.font = `700 12.5px ${FONT_FAMILY}`;
  ctx.fillText('Tỷ lệ chốt kế hoạch', leftX + 18, y + 26);

  const donutCx = leftX + 92;
  const donutCy = y + midRowH / 2 + 12;
  const donutR = 54;
  const donutWidth = 18;

  // Track vòng nền
  ctx.save();
  ctx.beginPath();
  ctx.arc(donutCx, donutCy, donutR, 0, Math.PI * 2);
  ctx.strokeStyle = '#f4f4f5';
  ctx.lineWidth = donutWidth;
  ctx.stroke();

  const startAngle = -Math.PI / 2;
  const confRatio = report.totalKg > 0 ? report.confirmedKg / report.totalKg : 0;
  const projRatio = report.totalKg > 0 ? report.projectedKg / report.totalKg : 0;
  const gapAngle = confRatio > 0 && projRatio > 0 ? 0.035 : 0;

  if (confRatio > 0) {
    const endConf = startAngle + confRatio * Math.PI * 2 - gapAngle / 2;
    ctx.beginPath();
    ctx.arc(donutCx, donutCy, donutR, startAngle, Math.max(startAngle, endConf));
    ctx.strokeStyle = '#059669';
    ctx.lineWidth = donutWidth;
    ctx.lineCap = 'butt';
    ctx.stroke();
  }
  if (projRatio > 0) {
    const startProj = startAngle + confRatio * Math.PI * 2 + gapAngle / 2;
    const endProj = startAngle + Math.PI * 2 - gapAngle / 2;
    if (endProj > startProj) {
      ctx.beginPath();
      ctx.arc(donutCx, donutCy, donutR, startProj, endProj);
      ctx.strokeStyle = '#e11d48';
      ctx.lineWidth = donutWidth;
      ctx.lineCap = 'butt';
      ctx.stroke();
    }
  }
  ctx.restore();

  // Text giữa vòng tròn Donut
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#09090b';
  ctx.font = `800 21px ${FONT_FAMILY}`;
  ctx.fillText(`${confirmedPct}%`, donutCx, donutCy - 6);
  ctx.fillStyle = '#52525b';
  ctx.font = `600 10.5px ${FONT_FAMILY}`;
  ctx.fillText('Đã chốt', donutCx, donutCy + 13);

  // Chú thích bên phải Donut
  const legX = leftX + 172;
  const legTopY = donutCy - 38;
  drawRoundedRect(ctx, legX, legTopY + 2, 10, 10, 3, '#059669');
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#52525b';
  ctx.font = `600 11px ${FONT_FAMILY}`;
  ctx.fillText('Đã chốt', legX + 16, legTopY + 11);
  ctx.fillStyle = '#065f46';
  ctx.font = `800 14px ${FONT_FAMILY}`;
  ctx.fillText(`${formatTonsNumber(report.confirmedKg)} T`, legX + 16, legTopY + 28);

  const leg2Y = legTopY + 46;
  drawRoundedRect(ctx, legX, leg2Y + 2, 10, 10, 3, '#e11d48');
  ctx.fillStyle = '#52525b';
  ctx.font = `600 11px ${FONT_FAMILY}`;
  ctx.fillText('Dự kiến', legX + 16, leg2Y + 11);
  ctx.fillStyle = report.projectedKg > 0 ? '#be123c' : '#71717a';
  ctx.font = `800 14px ${FONT_FAMILY}`;
  ctx.fillText(`${formatTonsNumber(report.projectedKg)} T`, legX + 16, leg2Y + 28);

  // 3B. Horizontal Stacked Bar Chart Card (Giống lúa)
  drawRoundedRect(ctx, rightX, y, rightW, midRowH, 14, '#ffffff', '#e4e4e7', 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#18181b';
  ctx.font = `700 12.5px ${FONT_FAMILY}`;
  ctx.fillText('Cơ cấu theo giống lúa', rightX + 18, y + 26);

  // Legend nhỏ góc phải
  ctx.font = `600 10.5px ${FONT_FAMILY}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#52525b';
  drawRoundedRect(ctx, rightX + rightW - 140, y + 17, 9, 9, 2, '#059669');
  ctx.fillText('Chốt', rightX + rightW - 96, y + 25);
  drawRoundedRect(ctx, rightX + rightW - 82, y + 17, 9, 9, 2, '#e11d48');
  ctx.fillText('Dự kiến', rightX + rightW - 18, y + 25);

  const maxVarietyKg = Math.max(
    1,
    ...chartVarieties.map((v) => v.totalKg)
  );
  const labelColW = 104;
  const valColW = 112;
  const trackX = rightX + 18 + labelColW;
  const trackW = rightW - 36 - labelColW - valColW;
  const barsTopY = y + 46;

  chartVarieties.forEach((v, idx) => {
    const rowY = barsTopY + idx * varietyBarRowH;
    const midY = rowY + 10;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = v.isDry ? '#92400e' : '#18181b';
    ctx.font = `700 11.5px ${FONT_FAMILY}`;
    ctx.fillText(v.shortLabel, rightX + 18, midY);

    // Track nền
    drawRoundedRect(ctx, trackX, rowY + 3, trackW, 14, 7, '#f4f4f5');

    const totalW = Math.max(
      v.totalKg > 0 ? 6 : 0,
      Math.round((v.totalKg / maxVarietyKg) * trackW)
    );
    const confW =
      v.totalKg > 0 ? Math.round((v.confirmedKg / v.totalKg) * totalW) : 0;
    const projW = Math.max(0, totalW - confW);

    if (confW > 0) {
      drawRoundedRect(
        ctx,
        trackX,
        rowY + 3,
        confW,
        14,
        projW > 0 ? [7, 0, 0, 7] : 7,
        '#059669'
      );
    }
    if (projW > 0) {
      drawRoundedRect(
        ctx,
        trackX + confW,
        rowY + 3,
        projW,
        14,
        confW > 0 ? [0, 7, 7, 0] : 7,
        '#e11d48'
      );
    }

    // Tổng tấn + %
    const rightTextX = rightX + rightW - 18;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#71717a';
    ctx.font = `600 10.5px ${FONT_FAMILY}`;
    const pctStr = ` · ${v.sharePct}%`;
    const pctW = ctx.measureText(pctStr).width;
    ctx.fillText(pctStr, rightTextX, midY);

    ctx.fillStyle = '#09090b';
    ctx.font = `700 11.5px ${FONT_FAMILY}`;
    ctx.fillText(`${formatTonsNumber(v.totalKg)} T`, rightTextX - pctW, midY);
  });

  y += midRowH + 14;

  // ── 4. Biểu Đồ Cột Theo Ngày (Daily Stacked Bar Chart) ──
  drawRoundedRect(ctx, contentX, y, contentW, dailyChartH, 14, '#ffffff', '#e4e4e7', 1);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#18181b';
  ctx.font = `700 12.5px ${FONT_FAMILY}`;
  ctx.fillText('Nhịp độ nhận lúa theo ngày (Tấn)', contentX + 18, y + 26);

  // Legend góc phải biểu đồ cột
  ctx.font = `600 10.5px ${FONT_FAMILY}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#52525b';
  const hasAnyChanged = report.allDays.some((d) => d.isChangedByNewContract);
  let lxCursor = contentX + contentW - 18;
  if (hasAnyChanged) {
    ctx.fillText('HĐ mới', lxCursor, y + 25);
    const w = ctx.measureText('HĐ mới').width;
    ctx.save();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(lxCursor - w - 8, y + 21, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    lxCursor -= w + 26;
  }
  ctx.fillStyle = '#52525b';
  ctx.fillText('Dự kiến', lxCursor, y + 25);
  const projLegW = ctx.measureText('Dự kiến').width;
  drawRoundedRect(ctx, lxCursor - projLegW - 14, y + 17, 9, 9, 2, '#e11d48');
  lxCursor -= projLegW + 28;
  ctx.fillText('Đã chốt', lxCursor, y + 25);
  const confLegW = ctx.measureText('Đã chốt').width;
  drawRoundedRect(ctx, lxCursor - confLegW - 14, y + 17, 9, 9, 2, '#059669');

  const plotX = contentX + 56;
  const plotY = y + 54;
  const plotW = contentW - 76; // 812
  const plotH = 152;
  const plotBottomY = plotY + plotH;

  const maxDayTons = Math.max(
    1,
    ...report.allDays.map((d) => Math.round(d.totalKg / 1000))
  );
  const { yMax, ticks } = computeNiceYAxis(maxDayTons);

  // Lưới ngang Y-axis
  ctx.save();
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = `500 10px ${FONT_FAMILY}`;
  for (const t of ticks) {
    const ty = plotBottomY - (t / yMax) * plotH;
    ctx.strokeStyle = t === 0 ? '#d4d4d8' : '#f4f4f5';
    ctx.setLineDash(t === 0 ? [] : [3, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotX, ty);
    ctx.lineTo(plotX + plotW, ty);
    ctx.stroke();

    ctx.fillStyle = '#71717a';
    ctx.fillText(t === 0 ? '0' : formatTonsNumber(t * 1000), plotX - 8, ty);
  }
  ctx.restore();

  if (report.allDays.length > 0) {
    const slotW = plotW / report.allDays.length;
    const barW = Math.max(6, Math.min(34, Math.floor(slotW * 0.64)));

    const barMeta = report.allDays.map((d, idx) => {
      const totalTons = d.totalKg / 1000;
      const barTotalH = Math.max(
        d.totalKg > 0 ? 3 : 0,
        (totalTons / yMax) * plotH
      );
      const confH =
        d.totalKg > 0 ? (d.confirmedKg / d.totalKg) * barTotalH : 0;
      const projH = Math.max(0, barTotalH - confH);
      const cx = plotX + idx * slotW + slotW / 2;
      const bx = Math.round(cx - barW / 2);
      const topY = plotBottomY - barTotalH;
      return {
        day: d,
        idx,
        cx,
        bx,
        barW,
        confH,
        projH,
        topY,
        tons: Math.round(totalTons),
        label: formatTonsNumber(d.totalKg),
      };
    });

    // Vẽ từng cột xếp chồng
    for (const bm of barMeta) {
      if (bm.confH > 0) {
        drawRoundedRect(
          ctx,
          bm.bx,
          plotBottomY - bm.confH,
          bm.barW,
          bm.confH,
          bm.projH > 0 ? 0 : [3, 3, 0, 0],
          '#059669'
        );
      }
      if (bm.projH > 0) {
        drawRoundedRect(
          ctx,
          bm.bx,
          bm.topY,
          bm.barW,
          bm.projH,
          [3, 3, 0, 0],
          '#e11d48'
        );
      }
    }

    // Nhãn giá trị không đè chữ + chấm vàng HĐ mới
    const labelSet = selectNonOverlappingBarLabels(
      ctx,
      barMeta.map((b) => ({
        cx: b.cx,
        topY: b.topY,
        tons: b.tons,
        label: b.label,
      })),
      slotW
    );

    for (const bm of barMeta) {
      const hasLabel = labelSet.has(bm.idx);
      if (hasLabel) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = bm.day.projectedKg > 0 && bm.day.confirmedKg === 0 ? '#be123c' : '#18181b';
        ctx.font = `700 10px ${FONT_FAMILY}`;
        ctx.fillText(bm.label, bm.cx, bm.topY - 5);
      }
      if (bm.day.isChangedByNewContract) {
        const dotY = hasLabel ? bm.topY - 19 : bm.topY - 7;
        ctx.save();
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(bm.cx, Math.max(plotY - 12, dotY), 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Nhãn ngày trục X
    const dateStep = slotW >= 38 ? 1 : slotW >= 24 ? 2 : 3;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `600 9.5px ${FONT_FAMILY}`;
    let lastDateRight = -999;
    for (let i = 0; i < barMeta.length; i++) {
      const isFirst = i === 0;
      const isLast = i === barMeta.length - 1;
      if (!isFirst && !isLast && i % dateStep !== 0) continue;
      const bm = barMeta[i];
      const txt = bm.day.shortDateLabel;
      const tw = ctx.measureText(txt).width;
      const x1 = bm.cx - tw / 2 - 3;
      if (x1 < lastDateRight && !isLast) continue;
      if (isLast && x1 < lastDateRight) continue;
      ctx.fillStyle = bm.day.isChangedByNewContract ? '#b45309' : '#52525b';
      ctx.fillText(txt, bm.cx, plotBottomY + 16);
      lastDateRight = bm.cx + tw / 2 + 3;
    }
  }

  y += dailyChartH;

  // ── 5. Thẻ Tóm Tắt Theo Tuần (Siêu gọn) ──
  if (weeks.length > 0) {
    y += weekSectionGap;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#27272a';
    ctx.font = `700 12px ${FONT_FAMILY}`;
    ctx.fillText('Tóm tắt theo tuần', contentX, y + 14);
    y += 24;

    const cardGap = 10;
    const cardItemW = (contentW - cardGap * (weekCols - 1)) / weekCols;

    weeks.forEach((w, idx) => {
      const r = Math.floor(idx / weekCols);
      const c = idx % weekCols;
      const wx = contentX + c * (cardItemW + cardGap);
      const wy = y + r * (weekCardH + weekRowGap);

      drawRoundedRect(ctx, wx, wy, cardItemW, weekCardH, 10, '#fafafa', '#e4e4e7', 1);

      // Dòng 1: Khoảng ngày + chấm HĐ mới
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#52525b';
      ctx.font = `600 11px ${FONT_FAMILY}`;
      ctx.fillText(w.dateRangeLabel, wx + 12, wy + 19);

      if (w.hasNewContractChange) {
        ctx.save();
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(wx + cardItemW - 14, wy + 15, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Dòng 2: Tổng tấn lớn
      ctx.fillStyle = '#09090b';
      ctx.font = `800 16px ${FONT_FAMILY}`;
      ctx.fillText(`${formatTonsNumber(w.totalKg)} T`, wx + 12, wy + 40);

      // Dòng 3: Thanh tiến độ xanh/đỏ 4px
      const wbX = wx + 12;
      const wbY = wy + 48;
      const wbW = cardItemW - 24;
      drawRoundedRect(ctx, wbX, wbY, wbW, 4, 2, '#ffe4e6');
      const wConfRatio = w.totalKg > 0 ? w.confirmedKg / w.totalKg : 1;
      const wConfW = Math.round(wConfRatio * wbW);
      if (wConfW > 0) {
        drawRoundedRect(
          ctx,
          wbX,
          wbY,
          wConfW,
          4,
          wConfW >= wbW ? 2 : [2, 0, 0, 2],
          '#059669'
        );
      }
      if (wConfW < wbW) {
        drawRoundedRect(
          ctx,
          wbX + wConfW,
          wbY,
          wbW - wConfW,
          4,
          wConfW <= 0 ? 2 : [0, 2, 2, 0],
          '#e11d48'
        );
      }

      // Dòng 4: Số ngày + % chốt
      const wConfPct = w.totalKg > 0 ? Math.round((w.confirmedKg / w.totalKg) * 100) : 100;
      ctx.fillStyle = wConfPct === 100 ? '#047857' : '#52525b';
      ctx.font = `600 10.5px ${FONT_FAMILY}`;
      ctx.fillText(
        `${w.dayCount} ngày · ${wConfPct}% chốt`,
        wx + 12,
        wy + 66
      );
    });

    y += weekRowsCount * weekCardH + Math.max(0, weekRowsCount - 1) * weekRowGap;
  }

  y += 14;

  // ── 6. Footer ──
  drawRoundedRect(ctx, contentX, y, contentW, footerH, 9, '#f4f4f5', '#e4e4e7', 1);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#52525b';
  ctx.font = `500 11px ${FONT_FAMILY}`;
  ctx.fillText(
    'Đơn vị: Tấn  ·  Xanh = Đã chốt chắc chắn  ·  Đỏ = Lượng dự kiến  ·  Chấm cam = Có phát sinh HĐ ký mới',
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
