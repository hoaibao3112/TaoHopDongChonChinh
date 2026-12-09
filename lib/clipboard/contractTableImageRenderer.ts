import { ExcelContractRow, formatIsoToDmy } from './contractExcelToReport';

function formatNumVi(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function formatPriceVi(n: number): string {
  if (!n) return '-';
  return new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n);
}

interface TableColDef {
  header: string;
  width: number;
  align: 'left' | 'center' | 'right';
}

const COLS: TableColDef[] = [
  { header: 'STT', width: 52, align: 'center' },
  { header: 'KCS', width: 78, align: 'center' },
  { header: 'NGÀY KÝ', width: 108, align: 'center' },
  { header: 'SỐ HĐ', width: 82, align: 'center' },
  { header: 'LOẠI HĐ (GIÁ)', width: 145, align: 'center' },
  { header: 'NHÀ CUNG CẤP', width: 220, align: 'left' },
  { header: 'LOẠI HĐ (LÚA)', width: 120, align: 'center' },
  { header: 'LOẠI LÚA', width: 88, align: 'center' },
  { header: 'NGÀY NHẬN DỰ KIẾN', width: 132, align: 'center' },
  { header: 'SL HĐ (KG)', width: 128, align: 'right' },
  { header: 'ĐƠN GIÁ', width: 92, align: 'right' },
  { header: 'THÀNH TIỀN LÚA', width: 165, align: 'right' },
  { header: 'SL CÒN LẠI (KG)', width: 136, align: 'right' },
  { header: 'TRẠNG THÁI HĐ', width: 122, align: 'center' },
];

/**
 * Vẽ bảng hợp đồng đã lọc (đúng chuẩn Báo Cáo Hợp Đồng & Lịch Thu Mua) ra ảnh PNG độ phân giải cao.
 */
export async function renderContractTablePng(params: {
  rows: ExcelContractRow[];
  fromDate: string;
  toDate?: string;
}): Promise<Blob> {
  const { rows, fromDate, toDate } = params;

  const padX = 28;
  const padY = 26;
  const titleH = 54;
  const summaryRowH = 38;
  const headerH = 44;
  const rowH = 34;

  const tableW = COLS.reduce((s, c) => s + c.width, 0);
  const width = tableW + padX * 2;
  const height = padY * 2 + titleH + summaryRowH + headerH + Math.max(1, rows.length) * rowH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ vẽ ảnh Canvas.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Title
  const fromLabel = fromDate ? formatIsoToDmy(fromDate) : '...';
  const lastDate = rows.length > 0 ? rows[rows.length - 1].expectedDate : '';
  const toLabel = toDate ? formatIsoToDmy(toDate) : lastDate ? formatIsoToDmy(lastDate) : '...';
  const totalPlanKg = rows.reduce((s, r) => s + r.planKg, 0);
  const totalContractKg = rows.reduce((s, r) => s + r.quantityKg, 0);
  const totalAmountVnd = rows.reduce((s, r) => s + r.amountVnd, 0);
  const avgPrice = totalPlanKg > 0 ? totalAmountVnd / totalPlanKg : 0;

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 21px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `BẢNG KẾ HOẠCH HỢP ĐỒNG NHẬN LÚA (${fromLabel} → ${toLabel})`,
    padX,
    padY + 16
  );

  ctx.fillStyle = '#475569';
  ctx.font = '600 13px "Segoe UI", Arial, sans-serif';
  ctx.fillText(
    `Tổng ${rows.length} dòng (MỚI / ĐANG NHẬN, đã bỏ phần lẻ < 50% & HẾT HĐ) · Tổng nhận dự kiến: ${formatNumVi(totalPlanKg)} kg (${formatPriceVi(totalPlanKg / 1000)} tấn)`,
    padX,
    padY + 39
  );

  const tableTop = padY + titleH;

  // Compute column X positions
  const colX: number[] = [];
  let curX = padX;
  for (const c of COLS) {
    colX.push(curX);
    curX += c.width;
  }

  // Draw summary row (yellow SL HD, red price & amount, green SL Con Lai)
  const sumY = tableTop;
  const drawCellText = (
    x: number,
    y: number,
    w: number,
    h: number,
    text: string,
    align: 'left' | 'center' | 'right',
    color: string,
    font: string,
    bg?: string
  ) => {
    if (bg) {
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, w, h);
    }
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = color;
    ctx.font = font;
    ctx.textBaseline = 'middle';
    const pad = 8;
    let tx = x + w / 2;
    if (align === 'left') {
      ctx.textAlign = 'left';
      tx = x + pad;
    } else if (align === 'right') {
      ctx.textAlign = 'right';
      tx = x + w - pad;
    } else {
      ctx.textAlign = 'center';
    }
    // Truncate if wider than cell
    let display = text;
    const maxW = w - pad * 2;
    if (ctx.measureText(display).width > maxW) {
      while (display.length > 1 && ctx.measureText(`${display}…`).width > maxW) {
        display = display.slice(0, -1);
      }
      display = `${display}…`;
    }
    ctx.fillText(display, tx, y + h / 2);
  };

  // Summary cells for cols 9..12
  drawCellText(
    colX[9],
    sumY,
    COLS[9].width,
    summaryRowH,
    formatNumVi(totalContractKg),
    'right',
    '#0f172a',
    'bold 14px "Segoe UI", Arial, sans-serif',
    '#fef08a'
  );
  drawCellText(
    colX[10],
    sumY,
    COLS[10].width,
    summaryRowH,
    formatPriceVi(avgPrice),
    'right',
    '#dc2626',
    'bold 14px "Segoe UI", Arial, sans-serif',
    '#fff1f2'
  );
  drawCellText(
    colX[11],
    sumY,
    COLS[11].width,
    summaryRowH,
    formatNumVi(totalAmountVnd),
    'right',
    '#dc2626',
    'bold 14px "Segoe UI", Arial, sans-serif',
    '#fff1f2'
  );
  drawCellText(
    colX[12],
    sumY,
    COLS[12].width,
    summaryRowH,
    formatNumVi(totalPlanKg),
    'right',
    '#052e16',
    'bold 14px "Segoe UI", Arial, sans-serif',
    '#4ade80'
  );

  // Header row
  const hdrY = sumY + summaryRowH;
  COLS.forEach((col, i) => {
    const textColor = i === 12 ? '#dc2626' : '#0f172a';
    drawCellText(
      colX[i],
      hdrY,
      col.width,
      headerH,
      col.header,
      'center',
      textColor,
      'bold 12px "Segoe UI", Arial, sans-serif',
      '#f1f5f9'
    );
  });

  // Data rows
  rows.forEach((r, idx) => {
    const ry = hdrY + headerH + idx * rowH;
    const bg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
    const cells: Array<{ text: string; color?: string; bold?: boolean }> = [
      { text: String(idx + 1) },
      { text: r.kcs || '-' },
      { text: r.signDate ? formatIsoToDmy(r.signDate) : '-' },
      { text: r.contractNo || '-' },
      { text: r.priceType || '-' },
      { text: r.supplier, bold: true },
      { text: r.paddyCategory || '-' },
      { text: r.riceType || '-' },
      { text: formatIsoToDmy(r.expectedDate), bold: true },
      { text: formatNumVi(r.quantityKg) },
      { text: formatPriceVi(r.unitPrice) },
      { text: formatNumVi(r.amountVnd) },
      { text: formatNumVi(r.planKg), color: '#dc2626', bold: true },
      { text: r.contractStatus, bold: true },
    ];

    cells.forEach((c, ci) => {
      const font = `${c.bold ? 'bold ' : ''}12px "Segoe UI", Arial, sans-serif`;
      drawCellText(
        colX[ci],
        ry,
        COLS[ci].width,
        rowH,
        c.text,
        COLS[ci].align,
        c.color || '#0f172a',
        font,
        bg
      );
    });
  });

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Không thể xuất ảnh PNG từ bảng dữ liệu.'));
    }, 'image/png');
  });
}
