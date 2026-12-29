import { formatDmyVi, formatLongDateVi, formatNumberVi, weekdayLabelVi } from './date-utils';
import { LichHopDongRow } from './types';

export const SCHEDULE_FOOTER_NOTE =
  '* LƯU Ý: Tất cả các KCS tổng hợp công nợ cần THANH TOÁN GẤP vào NHÓM NHẬN HÀNG trước 9h sáng hằng ngày';

const COLOR_GREEN = '#00703C';
const COLOR_RED = '#C00000';
const COLOR_YELLOW_TOTAL = '#FFF2CC';
const COLOR_BLACK = '#111111';
const FONT_FAMILY = '"Times New Roman", "Noto Serif", Times, Georgia, serif';

export interface NoteSegment {
  text: string;
  isHighlightRed: boolean;
}

interface ColumnDef {
  key: string;
  headerLines: string[];
  width: number;
  align: 'left' | 'center' | 'right';
}

const SCHEDULE_COLUMNS: ColumnDef[] = [
  { key: 'stt', headerLines: ['STT'], width: 44, align: 'center' },
  { key: 'kcs', headerLines: ['KCS'], width: 70, align: 'center' },
  { key: 'supplier', headerLines: ['NHÀ CUNG CẤP'], width: 168, align: 'left' },
  { key: 'contract', headerLines: ['SỐ HĐ'], width: 88, align: 'center' },
  { key: 'riceType', headerLines: ['LOẠI LÚA'], width: 98, align: 'center' },
  { key: 'quantityKg', headerLines: ['SỐ LƯỢNG', '(KG)'], width: 96, align: 'right' },
  { key: 'pricePerKg', headerLines: ['GIÁ HẾT', 'PHÍ'], width: 76, align: 'right' },
  { key: 'amount', headerLines: ['THÀNH TIỀN'], width: 116, align: 'right' },
  { key: 'location', headerLines: ['ĐỊA ĐIỂM'], width: 184, align: 'center' },
  { key: 'note', headerLines: ['GHI CHÚ'], width: 178, align: 'center' },
  { key: 'receiveVehicle', headerLines: ['PHƯƠNG TIỆN NHẬN HÀNG'], width: 184, align: 'center' },
];

const TABLE_WIDTH = SCHEDULE_COLUMNS.reduce((sum, col) => sum + col.width, 0);
const PADDING_X = 24;
const PADDING_TOP = 22;
const PADDING_BOTTOM = 22;
const CANVAS_WIDTH = TABLE_WIDTH + PADDING_X * 2;
const RETINA_SCALE = 2;

const RICE_PREFIXES = ['LÚA TƯƠI', 'LÚA KHÔ', 'NẾP TƯƠI', 'NẾP KHÔ', 'LÚA', 'NẾP', 'GẠO'];

/**
 * Tách LOẠI LÚA thành 2 dòng rõ nét giống ảnh Excel mẫu:
 * "LÚA TƯƠI OM18" -> ["LÚA TƯƠI", "OM18"]
 */
export function splitRiceTypeDisplayLines(riceType: string): string[] {
  const clean = (riceType || '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!clean) return [];

  for (const prefix of RICE_PREFIXES) {
    if (clean.startsWith(`${prefix} `) && clean.length > prefix.length + 1) {
      return [prefix, clean.slice(prefix.length + 1).trim()];
    }
  }
  return [clean];
}

/**
 * Tách GHI CHÚ thành từng phần để bôi đỏ đoạn trong ngoặc "(KHẢO SÁT ...)" giống dòng 12 của ảnh mẫu.
 */
export function splitScheduleNoteSegments(note: string): NoteSegment[] {
  const trimmed = (note || '').trim();
  if (!trimmed) return [];

  // Đẩy phần trong ngoặc (...) sang dòng mới nếu đang viết liền sau chữ (vd "CHỐT LÚA (KHẢO SÁT ...)")
  const normalized = trimmed.replace(/\s+(\([^)]+\))/g, '\n$1');

  return normalized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((text) => ({
      text: text.toUpperCase(),
      isHighlightRed: text.startsWith('(') && text.endsWith(')'),
    }));
}

function wrapTextByWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const trimmed = (text || '').trim();
  if (!trimmed) return [];

  const paragraphs = trimmed.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const cleanPara = para.trim();
    if (!cleanPara) continue;
    const words = cleanPara.split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth || !currentLine) {
        currentLine = candidate;
      } else {
        lines.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) lines.push(currentLine);
  }

  return lines;
}

interface CellStyledLine {
  text: string;
  color: string;
  bold: boolean;
}

interface PreparedRow {
  height: number;
  cells: {
    lines: CellStyledLine[];
  }[];
}

function prepareRowCells(
  ctx: CanvasRenderingContext2D,
  row: LichHopDongRow,
  index: number
): PreparedRow {
  const cellFontRegular = `400 13px ${FONT_FAMILY}`;
  const cellFontBold = `700 13px ${FONT_FAMILY}`;
  const lineHeight = 17;
  const cellPadX = 6;
  const cellPadY = 8;

  const kcsDisplay = (row.kcs || row.receivingKcs || '').trim().toUpperCase();
  const supplierDisplay = (row.supplier || '').trim().toUpperCase();
  const contractLines = [row.contractNo?.trim(), row.season?.trim()].filter(
    (item): item is string => Boolean(item)
  );
  const riceLinesRaw = splitRiceTypeDisplayLines(row.riceType);
  const qty = Number(row.quantityKg) || 0;
  const price = Number(row.pricePerKg) || 0;
  const amount = qty * price;
  const locationDisplay = (row.location || '').trim().toUpperCase();
  const noteSegments = splitScheduleNoteSegments(row.note);
  const vehicleDisplay = (row.receiveVehicle || '').trim().toUpperCase();

  const rawColumnInputs: {
    lines: { text: string; color: string; bold: boolean }[];
  }[] = [
    { lines: [{ text: String(index + 1), color: COLOR_BLACK, bold: false }] },
    { lines: kcsDisplay ? [{ text: kcsDisplay, color: COLOR_BLACK, bold: false }] : [] },
    {
      lines: supplierDisplay
        ? [{ text: supplierDisplay, color: COLOR_BLACK, bold: true }]
        : [],
    },
    {
      lines: contractLines.map((t) => ({ text: t, color: COLOR_BLACK, bold: false })),
    },
    {
      lines: riceLinesRaw.map((t) => ({ text: t, color: COLOR_BLACK, bold: false })),
    },
    {
      lines:
        qty > 0
          ? [{ text: formatNumberVi(qty), color: COLOR_RED, bold: true }]
          : [],
    },
    {
      lines:
        price > 0
          ? [{ text: formatNumberVi(price), color: COLOR_BLACK, bold: false }]
          : [],
    },
    {
      lines:
        amount > 0
          ? [{ text: formatNumberVi(amount), color: COLOR_BLACK, bold: false }]
          : [],
    },
    {
      lines: locationDisplay
        ? [{ text: locationDisplay, color: COLOR_BLACK, bold: false }]
        : [],
    },
    {
      lines: noteSegments.map((seg) => ({
        text: seg.text,
        color: seg.isHighlightRed ? COLOR_RED : COLOR_BLACK,
        bold: true,
      })),
    },
    {
      lines: vehicleDisplay
        ? vehicleDisplay.split('\n').map((t) => ({
            text: t.trim(),
            color: COLOR_BLACK,
            bold: true,
          }))
        : [],
    },
  ];

  const wrappedCells = rawColumnInputs.map((colInput, colIdx) => {
    const colDef = SCHEDULE_COLUMNS[colIdx];
    const maxWidth = colDef.width - cellPadX * 2;
    const styledLines: CellStyledLine[] = [];

    for (const item of colInput.lines) {
      ctx.font = item.bold ? cellFontBold : cellFontRegular;
      const wrapped = wrapTextByWidth(ctx, item.text, maxWidth);
      for (const wLine of wrapped) {
        styledLines.push({
          text: wLine,
          color: item.color,
          bold: item.bold,
        });
      }
    }

    return { lines: styledLines };
  });

  const maxLines = Math.max(1, ...wrappedCells.map((cell) => cell.lines.length));
  const rowHeight = Math.max(40, maxLines * lineHeight + cellPadY * 2);

  return {
    height: rowHeight,
    cells: wrappedCells,
  };
}

/**
 * Vẽ bảng Kế hoạch nhận hàng lên Canvas chuẩn bố cục & màu sắc ảnh Excel mẫu.
 */
export function renderScheduleCanvas(date: string, rows: LichHopDongRow[]): HTMLCanvasElement {
  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');
  if (!measureCtx) {
    throw new Error('Không khởi tạo được Canvas 2D');
  }

  const titleHeight = 28;
  const subtitleHeight = 26;
  const headerGap = 8;
  const tableHeaderHeight = 42;
  const totalRowHeight = 36;
  const footerGap = 10;
  const footerHeight = 24;

  const preparedRows = rows.map((row, idx) => prepareRowCells(measureCtx, row, idx));
  const bodyHeight =
    preparedRows.length > 0
      ? preparedRows.reduce((sum, r) => sum + r.height, 0)
      : 54;

  const totalHeight =
    PADDING_TOP +
    titleHeight +
    subtitleHeight +
    headerGap +
    tableHeaderHeight +
    bodyHeight +
    totalRowHeight +
    footerGap +
    footerHeight +
    PADDING_BOTTOM;

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH * RETINA_SCALE;
  canvas.height = totalHeight * RETINA_SCALE;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không khởi tạo được Canvas 2D');
  }

  ctx.scale(RETINA_SCALE, RETINA_SCALE);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, CANVAS_WIDTH, totalHeight);

  // 1) Tiêu đề KẾ HOẠCH NHẬN HÀNG THỨ ... + NGÀY ...
  const centerX = CANVAS_WIDTH / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = COLOR_GREEN;
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText(`KẾ HOẠCH NHẬN HÀNG ${weekdayLabelVi(date)}`, centerX, PADDING_TOP + 13);

  ctx.fillStyle = COLOR_RED;
  ctx.font = `700 17px ${FONT_FAMILY}`;
  ctx.fillText(formatLongDateVi(date), centerX, PADDING_TOP + titleHeight + 13);

  const tableTop = PADDING_TOP + titleHeight + subtitleHeight + headerGap;
  const tableLeft = PADDING_X;

  // 2) Header bảng màu xanh lá #00703C
  ctx.fillStyle = COLOR_GREEN;
  ctx.fillRect(tableLeft, tableTop, TABLE_WIDTH, tableHeaderHeight);

  let curX = tableLeft;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 12.5px ${FONT_FAMILY}`;
  ctx.textAlign = 'center';

  for (const col of SCHEDULE_COLUMNS) {
    const lines = col.headerLines;
    const lineH = 16;
    const blockH = lines.length * lineH;
    const startY = tableTop + (tableHeaderHeight - blockH) / 2 + lineH / 2;
    for (let li = 0; li < lines.length; li += 1) {
      ctx.fillText(lines[li], curX + col.width / 2, startY + li * lineH, col.width - 8);
    }
    curX += col.width;
  }

  // 3) Các dòng dữ liệu
  let curY = tableTop + tableHeaderHeight;
  const dataLineH = 17;

  if (preparedRows.length === 0) {
    ctx.fillStyle = '#6B7280';
    ctx.font = `italic 14px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      `Chưa có dòng kế hoạch nào cho ngày ${formatDmyVi(date)}`,
      centerX,
      curY + bodyHeight / 2
    );
    curY += bodyHeight;
  } else {
    for (const pRow of preparedRows) {
      let colX = tableLeft;
      for (let ci = 0; ci < SCHEDULE_COLUMNS.length; ci += 1) {
        const colDef = SCHEDULE_COLUMNS[ci];
        const cell = pRow.cells[ci];
        const lines = cell.lines;

        if (lines.length > 0) {
          const blockH = lines.length * dataLineH;
          const startY = curY + (pRow.height - blockH) / 2 + dataLineH / 2;

          for (let li = 0; li < lines.length; li += 1) {
            const line = lines[li];
            ctx.fillStyle = line.color;
            ctx.font = `${line.bold ? 700 : 400} 13px ${FONT_FAMILY}`;

            if (colDef.align === 'left') {
              ctx.textAlign = 'left';
              ctx.fillText(line.text, colX + 6, startY + li * dataLineH, colDef.width - 12);
            } else if (colDef.align === 'right') {
              ctx.textAlign = 'right';
              ctx.fillText(
                line.text,
                colX + colDef.width - 6,
                startY + li * dataLineH,
                colDef.width - 12
              );
            } else {
              ctx.textAlign = 'center';
              ctx.fillText(
                line.text,
                colX + colDef.width / 2,
                startY + li * dataLineH,
                colDef.width - 10
              );
            }
          }
        }
        colX += colDef.width;
      }
      curY += pRow.height;
    }
  }

  // 4) Dòng TỔNG CỘNG nền vàng #FFF2CC chữ đỏ đậm
  const totalKg = rows.reduce((sum, r) => sum + (Number(r.quantityKg) || 0), 0);
  const totalAmount = rows.reduce(
    (sum, r) => sum + (Number(r.quantityKg) || 0) * (Number(r.pricePerKg) || 0),
    0
  );

  ctx.fillStyle = COLOR_YELLOW_TOTAL;
  ctx.fillRect(tableLeft, curY, TABLE_WIDTH, totalRowHeight);

  const mergedLeftWidth = SCHEDULE_COLUMNS.slice(0, 5).reduce((s, c) => s + c.width, 0);
  const col5Left = tableLeft + mergedLeftWidth;
  const col5Width = SCHEDULE_COLUMNS[5].width;
  const col6Width = SCHEDULE_COLUMNS[6].width;
  const col7Left = col5Left + col5Width + col6Width;
  const col7Width = SCHEDULE_COLUMNS[7].width;

  ctx.fillStyle = COLOR_RED;
  ctx.font = `700 14px ${FONT_FAMILY}`;

  ctx.textAlign = 'center';
  ctx.fillText('TỔNG CỘNG', tableLeft + mergedLeftWidth / 2, curY + totalRowHeight / 2);

  if (totalKg > 0) {
    ctx.textAlign = 'right';
    ctx.fillText(
      formatNumberVi(totalKg),
      col5Left + col5Width - 6,
      curY + totalRowHeight / 2
    );
  }

  if (totalAmount > 0) {
    ctx.textAlign = 'right';
    ctx.fillText(
      formatNumberVi(totalAmount),
      col7Left + col7Width - 6,
      curY + totalRowHeight / 2
    );
  }

  // 5) Viền đen bảng 1px rõ nét
  const tableBottom = curY + totalRowHeight;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 1;

  // Khung ngoài
  ctx.strokeRect(tableLeft + 0.5, tableTop + 0.5, TABLE_WIDTH, tableBottom - tableTop);

  // Kẻ ngang giữa các hàng
  let rowLineY = tableTop + tableHeaderHeight;
  ctx.beginPath();
  ctx.moveTo(tableLeft, rowLineY + 0.5);
  ctx.lineTo(tableLeft + TABLE_WIDTH, rowLineY + 0.5);
  if (preparedRows.length === 0) {
    rowLineY += bodyHeight;
    ctx.moveTo(tableLeft, rowLineY + 0.5);
    ctx.lineTo(tableLeft + TABLE_WIDTH, rowLineY + 0.5);
  } else {
    for (const pRow of preparedRows) {
      rowLineY += pRow.height;
      ctx.moveTo(tableLeft, rowLineY + 0.5);
      ctx.lineTo(tableLeft + TABLE_WIDTH, rowLineY + 0.5);
    }
  }
  ctx.stroke();

  // Kẻ dọc giữa các cột (lưu ý dòng TỔNG CỘNG gộp cột 1..5 nên chỉ kẻ đến hết phần dữ liệu ở các vạch 1..4)
  let colEdgeX = tableLeft;
  ctx.beginPath();
  for (let ci = 0; ci < SCHEDULE_COLUMNS.length - 1; ci += 1) {
    colEdgeX += SCHEDULE_COLUMNS[ci].width;
    const stopY = ci < 4 ? curY : tableBottom;
    ctx.moveTo(colEdgeX + 0.5, tableTop);
    ctx.lineTo(colEdgeX + 0.5, stopY);
  }
  ctx.stroke();

  // 6) Dòng * LƯU Ý đỏ đậm nghiêng dưới bảng
  ctx.fillStyle = COLOR_RED;
  ctx.font = `italic 700 14px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.fillText(SCHEDULE_FOOTER_NOTE, tableLeft + 2, tableBottom + footerGap + 11);

  return canvas;
}

export async function renderSchedulePngBlob(
  date: string,
  rows: LichHopDongRow[]
): Promise<{ blob: Blob; width: number; height: number }> {
  const canvas = renderScheduleCanvas(date, rows);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Không tạo được file ảnh PNG'));
    }, 'image/png');
  });

  return {
    blob,
    width: canvas.width,
    height: canvas.height,
  };
}

export async function copySchedulePngToClipboard(blob: Blob): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error('Trình duyệt không hỗ trợ copy ảnh trực tiếp.');
  }
  await navigator.clipboard.write([
    new ClipboardItem({
      'image/png': blob,
    }),
  ]);
}

export function downloadSchedulePngBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Trên điện thoại hỗ trợ Web Share Files (chia sẻ thẳng sang Zalo), mở bảng Share;
 * nếu người dùng bấm hủy Share hoặc thiết bị không hỗ trợ Share file thì tự tải ảnh PNG.
 */
export async function shareOrDownloadSchedulePng(
  blob: Blob,
  filename: string,
  date: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: 'image/png' });
      const canShareFiles =
        typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] });
      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title: `Kế hoạch nhận hàng ${formatDmyVi(date)}`,
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fallback sang tải file nếu share thất bại vì hạn chế hệ thống
    }
  }

  downloadSchedulePngBlob(blob, filename);
  return 'downloaded';
}
