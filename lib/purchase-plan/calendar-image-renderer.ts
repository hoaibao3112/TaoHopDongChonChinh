import {
  formatThresholdLabels,
  getThresholdColorLevel,
  PlanColorLevel,
  PurchasePlanMonthSummary,
  RiceThresholds,
} from './calendar-parser';

const WEEKDAYS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ Nhật'];

function formatMoneyVN(vnd: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(vnd)) + ' đ';
}

function formatTonsVN(tons: number): string {
  return new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(tons));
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
  lineWidth = 2
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function getFrameColors(level: PlanColorLevel): {
  bg: string;
  border: string;
  text: string;
  subText: string;
} {
  if (level === 'green') {
    return { bg: '#4d8b11', border: '#3f750b', text: '#ffffff', subText: '#ecfccb' };
  }
  if (level === 'yellow') {
    return { bg: '#f1d55d', border: '#dfc03e', text: '#0f172a', subText: '#334155' };
  }
  if (level === 'red') {
    return { bg: '#eb5d59', border: '#d64541', text: '#ffffff', subText: '#fee2e2' };
  }
  return { bg: '#f8fafc', border: '#e2e8f0', text: '#94a3b8', subText: '#94a3b8' };
}

function loadLogoImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Logo load failed'));
    img.src = src;
  });
}
function getLeadingEmptyCells(monthKey: string): number {
  const [mStr, yStr] = monthKey.split('/');
  const m = Number(mStr);
  const y = Number(yStr);
  if (!m || !y) return 0;
  const firstDay = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return (firstDay + 6) % 7;
}

/**
 * Vẽ toàn bộ Lịch Kế Hoạch Thu Mua ra ảnh PNG độ phân giải cao (2520px rộng).
 * Những ngày nằm trong `hiddenDates` sẽ bị ẩn hoàn toàn (để trống sạch sẽ).
 */
export async function renderPurchasePlanCalendarPng(params: {
  monthSummary: PurchasePlanMonthSummary;
  thresholds: RiceThresholds;
  hiddenDates: Set<string>;
  visibleTotals: {
    dryTons: number;
    dryVnd: number;
    freshTons: number;
    freshVnd: number;
    totalTons: number;
    totalVnd: number;
  };
}): Promise<Blob> {
  const { monthSummary, thresholds, hiddenDates, visibleTotals } = params;
  const leadingEmpty = getLeadingEmptyCells(monthSummary.monthKey);
  const totalSlots = leadingEmpty + monthSummary.days.length;
  const numRows = Math.ceil(totalSlots / 7);

  const width = 2520;
  const padX = 56;
  const padY = 48;
  const headerH = 220;
  const weekdayH = 64;
  const gap = 20;
  const cellW = (width - padX * 2 - gap * 6) / 7;
  const cellH = 310;
  const height = padY * 2 + headerH + weekdayH + gap + numRows * (cellH + gap);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không khởi tạo được canvas để chụp ảnh.');
  }

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Header Title
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f766e';
  ctx.font = 'bold 26px "Segoe UI", Arial, sans-serif';
  ctx.fillText('CÔNG TY TNHH XUẤT NHẬP KHẨU CHƠN CHÍNH', width / 2, padY + 34);

  ctx.fillStyle = '#0f172a';
  ctx.font = '900 48px "Segoe UI", Arial, sans-serif';
  ctx.fillText(`KẾ HOẠCH THU MUA THÁNG ${monthSummary.monthKey}`, width / 2, padY + 94);

  // Logo ben trai khoi ten cong ty + tieu de (loi logo khong lam hong anh xuat)
  try {
    const logo = await loadLogoImage('/logo.png');
    ctx.save();
    ctx.font = '900 48px "Segoe UI", Arial, sans-serif';
    const titleW = ctx.measureText(
      'K\u1EBE HO\u1EA0CH THU MUA TH\u00C1NG ' + monthSummary.monthKey
    ).width;
    const logoH = 112;
    const logoW = logoH * (logo.naturalWidth / logo.naturalHeight);
    const logoX = width / 2 - titleW / 2 - logoW - 40;
    const logoY = padY + 2;
    ctx.drawImage(logo, logoX, logoY, logoW, logoH);
    ctx.restore();
  } catch {
    // bo qua neu khong nap duoc logo
  }
  // Totals line
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 26px "Segoe UI", Arial, sans-serif';
  ctx.fillText(
    `Tổng tháng: ${formatTonsVN(visibleTotals.totalTons)} tấn (${formatMoneyVN(visibleTotals.totalVnd)})   |   ☀️ Lúa Khô: ${formatTonsVN(visibleTotals.dryTons)} tấn   |   🌾 Lúa Tươi: ${formatTonsVN(visibleTotals.freshTons)} tấn`,
    width / 2,
    padY + 144
  );

  // Legend line
  const dryLabels = formatThresholdLabels(thresholds.dryGreenMaxTons, thresholds.dryYellowMaxTons);
  const freshLabels = formatThresholdLabels(
    thresholds.freshGreenMaxTons,
    thresholds.freshYellowMaxTons
  );
  ctx.fillStyle = '#475569';
  ctx.font = '600 22px "Segoe UI", Arial, sans-serif';
  ctx.fillText(
    `☀️ Khô: ${dryLabels.greenRange} Xanh · ${dryLabels.yellowRange} Vàng · ${dryLabels.redRange} Đỏ     |     🌾 Tươi: ${freshLabels.greenRange} Xanh · ${freshLabels.yellowRange} Vàng · ${freshLabels.redRange} Đỏ`,
    width / 2,
    padY + 186
  );

  // Weekday headers
  const gridTop = padY + headerH;
  for (let c = 0; c < 7; c++) {
    const cx = padX + c * (cellW + gap);
    drawRoundedRect(ctx, cx, gridTop, cellW, weekdayH, 16, '#e0f2fe', '#bae6fd', 2);
    ctx.fillStyle = '#0c4a6e';
    ctx.font = '900 24px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(WEEKDAYS[c], cx + cellW / 2, gridTop + 40);
  }

  // Day cells
  const cellsTop = gridTop + weekdayH + gap;
  for (let i = 0; i < monthSummary.days.length; i++) {
    const day = monthSummary.days[i];
    if (hiddenDates.has(day.dateIso)) {
      // Ngày đã ẩn -> không vẽ gì để ẩn hoàn toàn khỏi ảnh chụp
      continue;
    }

    const slot = leadingEmpty + i;
    const row = Math.floor(slot / 7);
    const col = slot % 7;
    const x = padX + col * (cellW + gap);
    const y = cellsTop + row * (cellH + gap);

    const hasAny = day.totalKg > 0;
    drawRoundedRect(
      ctx,
      x,
      y,
      cellW,
      cellH,
      20,
      hasAny ? '#ffffff' : '#f8fafc',
      hasAny ? '#cbd5e1' : '#e2e8f0',
      2
    );

    // Day number & total tons
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 26px "Segoe UI", Arial, sans-serif';
    ctx.fillText(String(day.dayNumber), x + 16, y + 36);

    if (hasAny) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#475569';
      ctx.font = '800 21px "Segoe UI", Arial, sans-serif';
      ctx.fillText(`${formatTonsVN(day.totalTons)}T`, x + cellW - 16, y + 35);
    }

    const innerX = x + 14;
    const innerW = cellW - 28;
    const frameH = 114;
    const dryY = y + 52;
    const freshY = dryY + frameH + 12;

    const frames = [
      {
        fy: dryY,
        label: '☀️ LÚA KHÔ',
        pillBg: '#fef3c7',
        pillBorder: '#fcd34d',
        pillText: '#78350f',
        bucket: day.dry,
        level: getThresholdColorLevel(
          day.dry.totalTons,
          thresholds.dryGreenMaxTons,
          thresholds.dryYellowMaxTons
        ),
      },
      {
        fy: freshY,
        label: '🌾 LÚA TƯƠI',
        pillBg: '#d1fae5',
        pillBorder: '#6ee7b7',
        pillText: '#064e3b',
        bucket: day.fresh,
        level: getThresholdColorLevel(
          day.fresh.totalTons,
          thresholds.freshGreenMaxTons,
          thresholds.freshYellowMaxTons
        ),
      },
    ];

    for (const f of frames) {
      const colors = getFrameColors(f.level);
      drawRoundedRect(ctx, innerX, f.fy, innerW, frameH, 14, colors.bg, colors.border, 2);

      // Pill label
      drawRoundedRect(ctx, innerX + 12, f.fy + 10, 126, 30, 8, f.pillBg, f.pillBorder, 1.5);
      ctx.textAlign = 'center';
      ctx.fillStyle = f.pillText;
      ctx.font = '900 17px "Segoe UI", Arial, sans-serif';
      ctx.fillText(f.label, innerX + 12 + 63, f.fy + 31);

      // Contract count
      ctx.textAlign = 'right';
      ctx.fillStyle = colors.text;
      ctx.font = 'bold 18px "Segoe UI", Arial, sans-serif';
      ctx.fillText(
        f.bucket.contractsCount > 0 ? `${f.bucket.contractsCount} HĐ` : '-',
        innerX + innerW - 12,
        f.fy + 31
      );

      if (f.bucket.totalTons > 0) {
        ctx.textAlign = 'left';
        ctx.fillStyle = colors.text;
        ctx.font = '900 28px "Segoe UI", Arial, sans-serif';
        ctx.fillText(`${formatTonsVN(f.bucket.totalTons)} tấn`, innerX + 12, f.fy + 70);

        ctx.fillStyle = colors.subText;
        ctx.font = 'bold 19px "Segoe UI", Arial, sans-serif';
        ctx.fillText(formatMoneyVN(f.bucket.totalAmountVnd), innerX + 12, f.fy + 98);
      } else {
        ctx.textAlign = 'left';
        ctx.fillStyle = colors.subText;
        ctx.font = '600 19px "Segoe UI", Arial, sans-serif';
        ctx.fillText('0 tấn', innerX + 12, f.fy + 78);
      }
    }
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Không thể xuất ảnh PNG.'));
    }, 'image/png');
  });
}
