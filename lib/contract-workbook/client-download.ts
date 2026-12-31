export function extractFilenameFromHeaders(
  headers: Pick<Headers, 'get'>,
  fallbackName = 'HỢP ĐỒNG LÚA NĂM 2026.xlsx'
): string {
  const sampleHeader = headers.get('X-Sample-Filename');
  if (sampleHeader) {
    try {
      const decoded = decodeURIComponent(sampleHeader).trim();
      if (decoded) return decoded;
    } catch {
      // ignore malformed header encoding and fallback to Content-Disposition
    }
  }

  const contentDisposition = headers.get('Content-Disposition');
  if (contentDisposition) {
    const utf8Match = contentDisposition.match(/filename\*\s*=\s*UTF-8''([^;\s]+)/i);
    if (utf8Match?.[1]) {
      try {
        const decoded = decodeURIComponent(utf8Match[1].replace(/^"|"$/g, '')).trim();
        if (decoded) return decoded;
      } catch {
        // ignore malformed UTF-8 filename
      }
    }

    const basicMatch = contentDisposition.match(/filename\s*=\s*"([^"]+)"/i);
    if (basicMatch?.[1]?.trim()) {
      return basicMatch[1].trim();
    }
  }

  return fallbackName;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    window.URL.revokeObjectURL(url);
  }, 1000);
}

export async function fetchWorkbookBinary(
  url: string,
  fallbackName = 'HỢP ĐỒNG LÚA NĂM 2026.xlsx'
): Promise<{ blob: Blob; fileName: string; uploadedAt: string | null }> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(
      errBody?.error || `Không tải được file hợp đồng (HTTP ${res.status}).`
    );
  }

  const blob = await res.blob();
  const fileName = extractFilenameFromHeaders(res.headers, fallbackName);
  const uploadedAt = res.headers.get('X-Sample-Mtime');
  return { blob, fileName, uploadedAt };
}

export async function downloadContractWorkbookFromUrl(
  url: string,
  fallbackName = 'HỢP ĐỒNG LÚA NĂM 2026.xlsx'
): Promise<string> {
  const { blob, fileName } = await fetchWorkbookBinary(url, fallbackName);
  triggerBlobDownload(blob, fileName);
  return fileName;
}

export function formatWorkbookBytes(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatWorkbookTimestampVi(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const time = dt.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const date = dt.toLocaleDateString('vi-VN');
  return `${time} ${date}`;
}
