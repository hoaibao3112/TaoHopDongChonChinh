export const EXCEL_XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Chuẩn hóa tên file trước khi đưa vào HTTP header để tránh ký tự điều khiển / tách header.
 */
export function sanitizeDownloadFilename(fileName: string, fallback = 'HOP_DONG.xlsx'): string {
  const cleaned = String(fileName || '')
    .replace(/[\u0000-\u001f\u007f"\\/]/g, '_')
    .trim();
  return cleaned || fallback;
}

/**
 * Tạo tên file ASCII dự phòng cho thuộc tính `filename="..."` trong Content-Disposition.
 * Chuyển Đ/đ trước khi tách dấu NFD vì Đ không tự tách dấu trong Unicode.
 */
export function buildAsciiFallbackFilename(fileName: string, fallback = 'HOP_DONG.xlsx'): string {
  const safe = sanitizeDownloadFilename(fileName, fallback);
  const ascii = safe
    .replace(/Đ/g, 'D')
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return ascii || fallback;
}

export function isDownloadRequestFlag(value: string | null): boolean {
  const normalized = (value || '').trim().toLowerCase();
  return normalized === '1' || normalized === 'true';
}

export function buildExcelResponseHeaders(params: {
  fileName: string;
  uploadedAt?: string;
  asAttachment?: boolean;
}): Record<string, string> {
  const safeName = sanitizeDownloadFilename(params.fileName);
  const headers: Record<string, string> = {
    'Content-Type': EXCEL_XLSX_MIME,
    'X-Sample-Filename': encodeURIComponent(safeName),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store, max-age=0',
  };

  if (params.uploadedAt) {
    headers['X-Sample-Mtime'] = params.uploadedAt;
  }

  if (params.asAttachment) {
    const asciiFallback = buildAsciiFallbackFilename(safeName);
    headers['Content-Disposition'] =
      `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeName)}`;
  }

  return headers;
}
