import {
  VisualContractReport,
  VisualContractRow,
  VisualVarietyItem,
  formatTonsCompact,
  formatTonsNumber,
  getVarietyColorStyle,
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
  r: number,
  fill: string,
  stroke?: string,
  lineWidth = 1,
  dashed = false
) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    if (dashed) ctx.setLineDash([4, 3]);
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
  ctx.restore();
}

interface PillSegment {
  text: string;
  color: string;
  font: string;
  width: number;
}

interface MeasuredPill {
  width: number;
  height: number;
  bg: string;
  border: string;
  dashed: boolean;
  dotColor?: string;
  segments: PillSegment[];
}

interface PlacedPill extends MeasuredPill {
  x: number;
  y: number;
}

function layoutWrappedPills(
  pills: MeasuredPill[],
  maxWidth: number,
  gapX: number,
  gapY: number
): { placed: PlacedPill[]; totalHeight: number } {
  const placed: PlacedPill[] = [];
  let cursorX = 0;
  let cursorY = 0;
  let rowH = 0;

  for (const pill of pills) {
    const pillW = Math.min(pill.width, maxWidth);
    if (cursorX > 0 && cursorX + pillW > maxWidth) {
      cursorX = 0;
      cursorY += rowH + gapY;
      rowH = 0;
    }
    placed.push({ ...pill, width: pillW, x: cursorX, y: cursorY });
    cursorX += pillW + gapX;
    rowH = Math.max(rowH, pill.height);
  }

  return {
    placed,
    totalHeight: pills.length > 0 ? cursorY + rowH : 0,
  };
}

function drawPlacedPills(
  ctx: CanvasRenderingContext2D,
  placed: PlacedPill[],
  originX: number,
  originY: number
) {
  for (const p of placed) {
    const px = originX + p.x;
    const py = originY + p.y;
    drawRoundedRect(ctx, px, py, p.width, p.height, 8, p.bg, p.border, 1.2, p.dashed);

    let tx = px + 9;
    const midY = py + p.height / 2;

    if (p.dotColor) {
      ctx.save();
      ctx.fillStyle = p.dotColor;
      ctx.beginPath();
      ctx.arc(tx + 3, midY, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      tx += 12;
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const seg of p.segments) {
      ctx.font = seg.font;
      ctx.fillStyle = seg.color;
      ctx.fillText(seg.text, tx, midY + 0.5);
      tx += seg.width;
    }
  }
}

function measureRowVarietyPill(
  ctx: CanvasRenderingContext2D,
  item: VisualVarietyItem
): MeasuredPill {
  const palette = getVarietyColorStyle(item.shortLabel, item.isDry);
  const fullyProjected = item.projectedKg > 0 && item.confirmedKg === 0;
  const partiallyProjected = item.projectedKg > 0 && item.confirmedKg > 0;

  const fontBold = `700 12.5px ${FONT_FAMILY}`;
  const fontSub = `700 11px ${FONT_FAMILY}`;

  const segments: PillSegment[] = [];
  const mainLabel = `${item.shortLabel}: ${formatTonsCompact(item.totalKg)}`;
  ctx.font = fontBold;
  segments.push({
    text: mainLabel,
    color: fullyProjected ? '#be123c' : palette.text,
    font: fontBold,
    width: ctx.measureText(mainLabel).width,
  });

  if (item.isHomePaddy) {
    const homeTxt = ' · LÚA NHÀ';
    ctx.font = fontSub;
    segments.push({
      text: homeTxt,
      color: '#b45309',
      font: fontSub,
      width: ctx.measureText(homeTxt).width,
    });
  }

  if (partiallyProjected) {
    const projTxt = ` (${formatTonsCompact(item.projectedKg)} dk)`;
    ctx.font = fontSub;
    segments.push({
      text: projTxt,
      color: '#be123c',
      font: fontSub,
      width: ctx.measureText(projTxt).width,
    });
  } else if (fullyProjected) {
    const projTxt = ' (dk)';
    ctx.font = fontSub;
    segments.push({
      text: projTxt,
      color: '#be123c',
      font: fontSub,
      width: ctx.measureText(projTxt).width,
    });
  }

  const textWidth = segments.reduce((s, seg) => s + seg.width, 0);
  return {
    width: Math.ceil(textWidth + 18),
    height: 26,
    bg: fullyProjected ? '#fff1f2' : palette.bg,
    border: fullyProjected ? '#fda4af' : partiallyProjected ? '#fb7185' : palette.border,
    dashed: fullyProjected || partiallyProjected,
    segments,
  };
}

function getStatusBadgeSpec(status: VisualContractRow['status']): {
  label: string;
  bg: string;
  border: string;
  text: string;
} {
  if (status === 'confirmed') {
    return { label: 'Đã chốt', bg: '#dcfce7', border: '#86efac', text: '#166534' };
  }
  if (status === 'projected') {
    return { label: 'Dự kiến', bg: '#ffe4e6', border: '#fda4af', text: '#be123c' };
  }
  return { label: 'Có phần DK', bg: '#fef3c7', border: '#fcd34d', text: '#92400e' };
}

/**
 * Vẽ Báo Cáo Hợp Đồng Rút Gọn ra ảnh PNG 2x Retina (chiều rộng tối ưu cho Zalo mobile & PC).
 */
export async function renderContractVisualReportPng(
  report: VisualContractReport
): Promise<Blob> {
  const outerW = 980;
  const cardX = 20;
  const cardY = 20;
  const cardW = outerW - cardX * 2; // 940
  const padX = 28;
  const contentX = cardX + padX; // 48
  const contentW = cardW - padX * 2; // 884

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) {
    throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');
  }

  // 1. Đo trước phần Cơ cấu giống lúa
  const summaryPills: MeasuredPill[] = report.varietySummaries.map((v) => {
    const palette = getVarietyColorStyle(v.shortLabel, v.isDry);
    const fontName = `700 12.5px ${FONT_FAMILY}`;
    const fontProj = `700 11px ${FONT_FAMILY}`;
    const segs: PillSegment[] = [];
    const mainTxt = `${v.shortLabel}: ${formatTonsCompact(v.totalKg)}`;
    mCtx.font = fontName;
    segs.push({
      text: mainTxt,
      color: '#0f172a',
      font: fontName,
      width: mCtx.measureText(mainTxt).width,
    });
    if (v.projectedKg > 0) {
      const pTxt =
        v.projectedKg >= v.totalKg
          ? ' (dự kiến)'
          : ` (${formatTonsCompact(v.projectedKg)} dk)`;
      mCtx.font = fontProj;
      segs.push({
        text: pTxt,
        color: '#be123c',
        font: fontProj,
        width: mCtx.measureText(pTxt).width,
      });
    }
    const textW = segs.reduce((s, seg) => s + seg.width, 0);
    return {
      width: Math.ceil(textW + 30),
      height: 28,
      bg: palette.bg,
      border: palette.border,
      dashed: false,
      dotColor: palette.accent,
      segments: segs,
    };
  });

  const summaryLayout = layoutWrappedPills(summaryPills, contentW, 8, 8);

  // 2. Đo trước từng dòng trong Bảng Rút Gọn
  const colDateW = 148;
  const colTotalW = 124;
  const colDetailW = 488; // 148 + 124 + 488 + 124 = 884
  const colStatusW = 124;
  const detailInnerW = colDetailW - 18;

  interface MeasuredTableRow {
    row: VisualContractRow;
    pillsLayout: { placed: PlacedPill[]; totalHeight: number };
    rowHeight: number;
  }

  const measuredRows: MeasuredTableRow[] = report.rows.map((row) => {
    const rowPills = row.items.map((item) => measureRowVarietyPill(mCtx, item));
    const pillsLayout = layoutWrappedPills(rowPills, detailInnerW, 6, 6);
    const minRowH = row.dayCount > 1 || row.isChangedByNewContract ? 56 : 48;
    const rowHeight = Math.max(minRowH, pillsLayout.totalHeight + 18);
    return { row, pillsLayout, rowHeight };
  });

  // 3. Đo & tính chiều cao dòng thông báo thay đổi (tự xuống dòng nếu quá dài)
  const changeBannerLines: string[] = [];
  if (report.changeSummaryText) {
    mCtx.font = `700 12.5px ${FONT_FAMILY}`;
    const fullBanner = `🔔 ${report.changeSummaryText}`;
    const maxBannerW = contentW - 28;
    const words = fullBanner.split(/\s+/);
    let curLine = '';
    for (const w of words) {
      const candidate = curLine ? `${curLine} ${w}` : w;
      if (curLine && mCtx.measureText(candidate).width > maxBannerW) {
        changeBannerLines.push(curLine);
        curLine = w;
      } else {
        curLine = candidate;
      }
    }
    if (curLine) changeBannerLines.push(curLine);
  }

  // 4. Tính tổng chiều cao Canvas
  const headerH = 74;
  const changeBannerH =
    changeBannerLines.length > 0 ? 18 + changeBannerLines.length * 18 : 0;
  const changeBannerGap = changeBannerLines.length > 0 ? 12 : 0;
  const kpiH = 74;
  const varietyHeadingH = report.varietySummaries.length > 0 ? 22 : 0;
  const varietyBlockH =
    report.varietySummaries.length > 0
      ? varietyHeadingH + summaryLayout.totalHeight + 16
      : 0;
  const tableHeaderH = 34;
  const tableBodyH = measuredRows.reduce((s, r) => s + r.rowHeight, 0);
  const footerH = 38;

  const cardInnerTopPad = 24;
  const cardInnerBottomPad = 18;
  const cardH =
    cardInnerTopPad +
    headerH +
    changeBannerGap +
    changeBannerH +
    14 +
    kpiH +
    16 +
    varietyBlockH +
    tableHeaderH +
    tableBodyH +
    14 +
    footerH +
    cardInnerBottomPad;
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

  // Nền ngoài
  ctx.fillStyle = '#f4f4f5';
  ctx.fillRect(0, 0, outerW, outerH);

  // Khung card chính
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20, '#ffffff', '#e4e4e7', 1.5);

  let y = cardY + cardInnerTopPad;

  // ── Header ──
  let textStartX = contentX;
  try {
    const logo = await loadImage('/logo.png');
    const logoH = 48;
    const logoW = Math.round(logoH * (logo.naturalWidth / Math.max(1, logo.naturalHeight)));
    ctx.drawImage(logo, contentX, y + 4, logoW, logoH);
    textStartX = contentX + logoW + 14;
  } catch {
    // Bỏ qua nếu logo không nạp được
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#047857';
  ctx.font = `800 12px ${FONT_FAMILY}`;
  ctx.fillText('CÔNG TY TNHH XNK CHƠN CHÍNH', textStartX, y + 18);

  ctx.fillStyle = '#09090b';
  ctx.font = `900 20px ${FONT_FAMILY}`;
  ctx.fillText('KẾ HOẠCH NHẬN LÚA THEO HỢP ĐỒNG', textStartX, y + 44);

  const subMetaParts: string[] = [];
  if (report.reportDateDisplay) subMetaParts.push(`Báo cáo ngày ${report.reportDateDisplay}`);
  if (report.fromDateDisplay && report.toDateDisplay) {
    subMetaParts.push(`Từ ${report.fromDateDisplay} → ${report.toDateDisplay}`);
  }
  ctx.fillStyle = '#52525b';
  ctx.font = `600 12.5px ${FONT_FAMILY}`;
  ctx.fillText(subMetaParts.join('   ·   '), textStartX, y + 64);

  // Pill KCS hoặc Số ngày bên phải Header
  const rightPillText = report.kcsLabel
    ? `KCS: ${report.kcsLabel}`
    : `${report.totalDays} ngày → ${report.compressedRowCount} dòng`;
  ctx.font = `800 12px ${FONT_FAMILY}`;
  const rpW = Math.ceil(ctx.measureText(rightPillText).width + 24);
  drawRoundedRect(
    ctx,
    contentX + contentW - rpW,
    y + 12,
    rpW,
    30,
    10,
    report.kcsLabel ? '#fef2f2' : '#ecfdf5',
    report.kcsLabel ? '#fecaca' : '#a7f3d0',
    1.2
  );
  ctx.fillStyle = report.kcsLabel ? '#be123c' : '#047857';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(rightPillText, contentX + contentW - rpW / 2, y + 27);

  y += headerH;

  // ── Change Banner ──
  if (changeBannerLines.length > 0) {
    y += changeBannerGap;
    drawRoundedRect(ctx, contentX, y, contentW, changeBannerH, 10, '#fff1f2', '#fecdd3', 1.2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#be123c';
    ctx.font = `700 12.5px ${FONT_FAMILY}`;
    changeBannerLines.forEach((bLine, lineIdx) => {
      ctx.fillText(bLine, contentX + 14, y + 18 + lineIdx * 18);
    });
    y += changeBannerH;
  }

  y += 14;

  // ── 3 KPI Cards ──
  const kpiGap = 12;
  const kpiW = (contentW - kpiGap * 2) / 3;
  const confirmedPct =
    report.totalKg > 0 ? Math.round((report.confirmedKg / report.totalKg) * 100) : 0;
  const projectedPct = report.totalKg > 0 ? 100 - confirmedPct : 0;

  const kpiCards = [
    {
      label: 'TỔNG KẾ HOẠCH',
      value: `${formatTonsNumber(report.totalKg)} tấn`,
      sub: `${report.totalDays} ngày (${report.compressedRowCount} dòng)`,
      bg: '#f8fafc',
      border: '#cbd5e1',
      labelColor: '#475569',
      valueColor: '#0f172a',
      subColor: '#64748b',
    },
    {
      label: 'ĐÃ CHỐT',
      value: `${formatTonsNumber(report.confirmedKg)} tấn`,
      sub: `${confirmedPct}% tổng kế hoạch`,
      bg: '#ecfdf5',
      border: '#a7f3d0',
      labelColor: '#047857',
      valueColor: '#065f46',
      subColor: '#059669',
    },
    {
      label: 'LƯỢNG DỰ KIẾN',
      value: `${formatTonsNumber(report.projectedKg)} tấn`,
      sub: `${projectedPct}% tổng kế hoạch`,
      bg: '#fff1f2',
      border: '#fecdd3',
      labelColor: '#be123c',
      valueColor: '#9f1239',
      subColor: '#e11d48',
    },
  ];

  kpiCards.forEach((kpi, idx) => {
    const kx = contentX + idx * (kpiW + kpiGap);
    drawRoundedRect(ctx, kx, y, kpiW, kpiH, 12, kpi.bg, kpi.border, 1.2);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = kpi.labelColor;
    ctx.font = `800 10.5px ${FONT_FAMILY}`;
    ctx.fillText(kpi.label, kx + 14, y + 20);

    ctx.fillStyle = kpi.valueColor;
    ctx.font = `900 22px ${FONT_FAMILY}`;
    ctx.fillText(kpi.value, kx + 14, y + 47);

    ctx.fillStyle = kpi.subColor;
    ctx.font = `600 11.5px ${FONT_FAMILY}`;
    ctx.fillText(kpi.sub, kx + 14, y + 64);
  });

  y += kpiH + 16;

  // ── Cơ Cấu Theo Giống Lúa ──
  if (report.varietySummaries.length > 0) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#52525b';
    ctx.font = `800 11px ${FONT_FAMILY}`;
    ctx.fillText('CƠ CẤU THEO GIỐNG LÚA (TẤN)', contentX, y + 12);
    y += varietyHeadingH;

    drawPlacedPills(ctx, summaryLayout.placed, contentX, y);
    y += summaryLayout.totalHeight + 16;
  }

  // ── Bảng Thẻ Ngang Rút Gọn ──
  const tableTop = y;
  const tableTotalH = tableHeaderH + tableBodyH;
  drawRoundedRect(ctx, contentX, tableTop, contentW, tableTotalH, 12, '#ffffff', '#e2e8f0', 1.2);

  // Header bar của bảng
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(contentX, tableTop, contentW, tableHeaderH, [12, 12, 0, 0]);
  ctx.fillStyle = '#f1f5f9';
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(contentX, tableTop + tableHeaderH);
  ctx.lineTo(contentX + contentW, tableTop + tableHeaderH);
  ctx.stroke();

  const col1X = contentX;
  const col2X = col1X + colDateW;
  const col3X = col2X + colTotalW;
  const col4X = col3X + colDetailW;

  ctx.fillStyle = '#334155';
  ctx.font = `800 11px ${FONT_FAMILY}`;
  ctx.textBaseline = 'middle';

  ctx.textAlign = 'left';
  ctx.fillText('Ngày nhận', col1X + 14, tableTop + tableHeaderH / 2);

  ctx.textAlign = 'right';
  ctx.fillText('Tổng (Tấn)', col2X + colTotalW - 14, tableTop + tableHeaderH / 2);

  ctx.textAlign = 'left';
  ctx.fillText('Chi tiết giống lúa', col3X + 10, tableTop + tableHeaderH / 2);

  ctx.textAlign = 'center';
  ctx.fillText('Trạng thái', col4X + colStatusW / 2, tableTop + tableHeaderH / 2);

  // Các hàng dữ liệu
  let rowY = tableTop + tableHeaderH;
  measuredRows.forEach((mr, idx) => {
    const { row, pillsLayout, rowHeight } = mr;

    if (idx > 0) {
      ctx.strokeStyle = '#f1f5f9';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(contentX, rowY);
      ctx.lineTo(contentX + contentW, rowY);
      ctx.stroke();
    }

    if (idx % 2 === 1) {
      ctx.save();
      if (idx === measuredRows.length - 1) {
        ctx.beginPath();
        ctx.roundRect(contentX + 1, rowY, contentW - 2, rowHeight - 1, [0, 0, 11, 11]);
        ctx.fillStyle = '#fafafa';
        ctx.fill();
      } else {
        ctx.fillStyle = '#fafafa';
        ctx.fillRect(contentX + 1, rowY, contentW - 2, rowHeight);
      }
      ctx.restore();
    }

    // Vạch cam bên trái nếu có thay đổi từ HĐ mới
    if (row.isChangedByNewContract) {
      drawRoundedRect(ctx, contentX + 3, rowY + 6, 3.5, rowHeight - 12, 2, '#f59e0b');
    }

    const rowMidY = rowY + rowHeight / 2;

    // Cột 1: Ngày
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#0f172a';
    ctx.font = `800 13.5px ${FONT_FAMILY}`;
    ctx.fillText(row.dateRangeLabel, col1X + 14, rowMidY - 2);

    ctx.fillStyle = row.dayCount > 1 ? '#0369a1' : '#64748b';
    ctx.font = `700 11px ${FONT_FAMILY}`;
    ctx.fillText(row.subDateLabel, col1X + 14, rowMidY + 15);

    if (row.isChangedByNewContract) {
      const subW = ctx.measureText(row.subDateLabel).width;
      const badgeX = col1X + 14 + subW + 6;
      const badgeY = rowMidY + 4;
      drawRoundedRect(ctx, badgeX, badgeY, 46, 15, 4, '#fef3c7', '#fcd34d', 1);
      ctx.fillStyle = '#b45309';
      ctx.font = `800 9.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('HĐ mới', badgeX + 23, badgeY + 7.8);
    }

    // Cột 2: Tổng (Tấn)
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    if (row.dayCount > 1) {
      ctx.fillStyle = '#0f172a';
      ctx.font = `900 13.5px ${FONT_FAMILY}`;
      ctx.fillText(`${formatTonsNumber(row.perDayKg)} T/ng`, col2X + colTotalW - 14, rowMidY - 2);

      ctx.fillStyle = '#047857';
      ctx.font = `700 11px ${FONT_FAMILY}`;
      ctx.fillText(`Tổng ${formatTonsNumber(row.totalKg)} T`, col2X + colTotalW - 14, rowMidY + 15);
    } else {
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0f172a';
      ctx.font = `900 15px ${FONT_FAMILY}`;
      ctx.fillText(`${formatTonsNumber(row.totalKg)} T`, col2X + colTotalW - 14, rowMidY);
    }

    // Cột 3: Chi tiết giống lúa
    const pillsTop = rowY + (rowHeight - pillsLayout.totalHeight) / 2;
    drawPlacedPills(ctx, pillsLayout.placed, col3X + 9, pillsTop);

    // Cột 4: Trạng thái
    const st = getStatusBadgeSpec(row.status);
    const stW = 94;
    const stH = 24;
    const stX = col4X + (colStatusW - stW) / 2;
    const stY = rowMidY - stH / 2;
    drawRoundedRect(ctx, stX, stY, stW, stH, 999, st.bg, st.border, 1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = st.text;
    ctx.font = `800 11px ${FONT_FAMILY}`;
    ctx.fillText(st.label, stX + stW / 2, stY + stH / 2 + 0.5);

    rowY += rowHeight;
  });

  y = tableTop + tableTotalH + 14;

  // ── Footer Chú thích ──
  drawRoundedRect(ctx, contentX, y, contentW, footerH, 10, '#f8fafc', '#e2e8f0', 1);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#475569';
  ctx.font = `600 11.5px ${FONT_FAMILY}`;
  ctx.fillText(
    'Ghi chú:  dk = Lượng dự kiến   ·   Các giống còn lại đã chốt   ·   HĐ mới = Thay đổi do phát sinh hợp đồng ký mới   ·   Đơn vị: Tấn',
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
