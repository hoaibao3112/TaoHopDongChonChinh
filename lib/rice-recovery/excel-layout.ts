/**
 * Tiện ích tính toán độ rộng cột và chiều cao dòng Excel tự động,
 * bảo đảm chữ tiếng Việt in đậm / xuống dòng nhiều đoạn không bao giờ bị che khuất hoặc hiện ###.
 */

export interface AutoColWidthOptions {
  /** Số ký tự đệm thêm mỗi cột để tránh sát viền / hiện ### */
  paddingWch?: number;
  /** Hệ số bù độ rộng ký tự hoa/có dấu tiếng Việt so với ký tự '0' chuẩn */
  fontFactor?: number;
  /** Có đo cả dòng tiêu đề hay không (mặc định: đo một nửa khi tiêu đề được wrap 2 dòng) */
  headerRowIndex?: number;
  /** Cho phép tiêu đề dài tự xuống 2 dòng cân đối thay vì kéo cột quá rộng */
  wrapHeaderMaxLines?: number;
}

export function estimateWrappedLines(
  value: unknown,
  colWidthWch: number,
  fontFactor = 1.18
): number {
  if (value == null) return 1;
  const text = String(value);
  if (!text.trim()) return 1;

  const charsPerLine = Math.max(6, Math.floor((colWidthWch - 2.5) / fontFactor));
  const explicitLines = text.split(/\r?\n/);
  let totalLines = 0;

  for (const line of explicitLines) {
    const trimmedLen = line.trim().length;
    totalLines += Math.max(1, Math.ceil(trimmedLen / charsPerLine));
  }

  return Math.max(1, totalLines);
}

export function computeAutoColumnWidths(
  rows: unknown[][],
  bounds: ReadonlyArray<readonly [number, number]>,
  options: AutoColWidthOptions = {}
): number[] {
  const paddingWch = options.paddingWch ?? 5;
  const fontFactor = options.fontFactor ?? 1.2;
  const headerRowIndex = options.headerRowIndex ?? -1;
  const wrapHeaderMaxLines = options.wrapHeaderMaxLines ?? 2;

  return bounds.map(([minWch, maxWch], colIdx) => {
    let needed = minWch;

    rows.forEach((row, rowIdx) => {
      const rawVal = row?.[colIdx];
      if (rawVal == null || rawVal === '') return;

      const text = String(rawVal);
      const lines = text.split(/\r?\n/);

      for (const line of lines) {
        const len = line.trim().length;
        if (len === 0) continue;

        let effectiveLen = len;
        if (rowIdx === headerRowIndex && wrapHeaderMaxLines > 1) {
          effectiveLen = Math.ceil(len / wrapHeaderMaxLines) + 2;
        }
        const candidate = Math.ceil(effectiveLen * fontFactor) + paddingWch;
        if (candidate > needed) needed = candidate;
      }
    });

    return Math.min(maxWch, Math.max(minWch, needed));
  });
}

export function computeRowHeightPt(
  rowValues: unknown[],
  colWidths: number[],
  options: {
    minHeightPt?: number;
    lineHeightPt?: number;
    verticalPadPt?: number;
    fontFactor?: number;
  } = {}
): number {
  const minHeightPt = options.minHeightPt ?? 26;
  const lineHeightPt = options.lineHeightPt ?? 17;
  const verticalPadPt = options.verticalPadPt ?? 10;
  const fontFactor = options.fontFactor ?? 1.18;

  let maxLines = 1;
  for (let c = 0; c < colWidths.length; c++) {
    const lines = estimateWrappedLines(rowValues?.[c], colWidths[c], fontFactor);
    if (lines > maxLines) maxLines = lines;
  }

  return Math.max(minHeightPt, maxLines * lineHeightPt + verticalPadPt);
}
