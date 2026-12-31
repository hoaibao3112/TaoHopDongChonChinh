import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_COOKIE_NAME, signSessionToken } from '@/lib/auth';
import {
  buildAsciiFallbackFilename,
  buildExcelResponseHeaders,
  isDownloadRequestFlag,
  sanitizeDownloadFilename,
} from '@/lib/contract-workbook/download-headers';
import {
  extractFilenameFromHeaders,
  formatWorkbookBytes,
  formatWorkbookTimestampVi,
} from '@/lib/contract-workbook/client-download';

const mockGetActiveContractWorkbook = vi.fn();
const mockGetContractWorkbookBackupFile = vi.fn();
const mockRemoveContractWorkbookBackup = vi.fn();

vi.mock('@/lib/contract-workbook/active-store', () => ({
  getActiveContractWorkbook: (...args: unknown[]) =>
    mockGetActiveContractWorkbook(...args),
}));

vi.mock('@/lib/contract-deduction/backup-store', () => ({
  getContractWorkbookBackupFile: (...args: unknown[]) =>
    mockGetContractWorkbookBackupFile(...args),
  removeContractWorkbookBackup: (...args: unknown[]) =>
    mockRemoveContractWorkbookBackup(...args),
}));

import { GET as sampleGet } from '@/app/api/bao-cao-hop-dong/sample/route';
import { GET as backupDownloadGet } from '@/app/api/contract-deduction/backups/[id]/route';

function makeAuthReq(url: string, role?: Parameters<typeof signSessionToken>[0]) {
  const headers: Record<string, string> = {};
  if (role) {
    const token = signSessionToken(role);
    headers.cookie = `${SESSION_COOKIE_NAME}=${token}`;
  }
  return new NextRequest(url, { headers });
}

describe('Contract workbook download headers & client helpers', () => {
  it('chuyển đúng Đ/đ và dấu tiếng Việt cho ASCII fallback, chống header injection', () => {
    expect(buildAsciiFallbackFilename('HỢP ĐỒNG LÚA NĂM 2026.xlsx')).toBe(
      'HOP_DONG_LUA_NAM_2026.xlsx'
    );
    expect(sanitizeDownloadFilename('a\r\nb"c/d\\e.xlsx')).toBe('a__b_c_d_e.xlsx');
    expect(isDownloadRequestFlag('1')).toBe(true);
    expect(isDownloadRequestFlag('TRUE')).toBe(true);
    expect(isDownloadRequestFlag('0')).toBe(false);
    expect(isDownloadRequestFlag(null)).toBe(false);
  });

  it('tạo header Excel đúng chuẩn khi xem trước và khi tải attachment', () => {
    const previewHeaders = buildExcelResponseHeaders({
      fileName: 'HỢP ĐỒNG LÚA NĂM 2026.xlsx',
      uploadedAt: '2026-12-30T02:05:00.000Z',
      asAttachment: false,
    });
    expect(previewHeaders['Content-Disposition']).toBeUndefined();
    expect(previewHeaders['X-Sample-Filename']).toBe(
      encodeURIComponent('HỢP ĐỒNG LÚA NĂM 2026.xlsx')
    );
    expect(previewHeaders['X-Sample-Mtime']).toBe('2026-12-30T02:05:00.000Z');

    const dlHeaders = buildExcelResponseHeaders({
      fileName: 'HỢP ĐỒNG LÚA NĂM 2026.xlsx',
      uploadedAt: '2026-12-30T02:05:00.000Z',
      asAttachment: true,
    });
    expect(dlHeaders['Content-Disposition']).toContain(
      'attachment; filename="HOP_DONG_LUA_NAM_2026.xlsx";'
    );
    expect(dlHeaders['Content-Disposition']).toContain(
      `filename*=UTF-8''${encodeURIComponent('HỢP ĐỒNG LÚA NĂM 2026.xlsx')}`
    );
    expect(dlHeaders['X-Content-Type-Options']).toBe('nosniff');
  });

  it('trích xuất đúng tên file tiếng Việt từ X-Sample-Filename và Content-Disposition', () => {
    const h1 = new Headers({
      'X-Sample-Filename': encodeURIComponent('HỢP ĐỒNG LÚA NĂM 2026.xlsx'),
    });
    expect(extractFilenameFromHeaders(h1)).toBe('HỢP ĐỒNG LÚA NĂM 2026.xlsx');

    const h2 = new Headers({
      'Content-Disposition': `attachment; filename="HOP_DONG.xlsx"; filename*=UTF-8''${encodeURIComponent(
        'HỢP ĐỒNG 30-12.xlsx'
      )}`,
    });
    expect(extractFilenameFromHeaders(h2)).toBe('HỢP ĐỒNG 30-12.xlsx');

    const h3 = new Headers({
      'X-Sample-Filename': '%E0%A4%A', // malformed URI sequence
      'Content-Disposition': 'attachment; filename="HOP_DONG_FALLBACK.xlsx"',
    });
    expect(extractFilenameFromHeaders(h3)).toBe('HOP_DONG_FALLBACK.xlsx');

    expect(formatWorkbookBytes(512)).toBe('512 B');
    expect(formatWorkbookBytes(153600)).toBe('150 KB');
    expect(formatWorkbookBytes(1_572_864)).toBe('1.5 MB');
    expect(formatWorkbookTimestampVi('invalid-date')).toBe('invalid-date');
  });
});

describe('API tải file hợp đồng (/api/bao-cao-hop-dong/sample & /api/contract-deduction/backups/[id])', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('chặn người dùng chưa đăng nhập hoặc sai vai trò khi gọi /api/bao-cao-hop-dong/sample', async () => {
    const unauthRes = await sampleGet(
      makeAuthReq('https://example.com/api/bao-cao-hop-dong/sample?download=1')
    );
    expect(unauthRes.status).toBe(403);

    const payrollRes = await sampleGet(
      makeAuthReq('https://example.com/api/bao-cao-hop-dong/sample?download=1', 'payroll')
    );
    expect(payrollRes.status).toBe(403);
  });

  it('trả về nguyên vẹn bytes file hệ thống và gắn Content-Disposition khi ?download=1', async () => {
    const sampleBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
    mockGetActiveContractWorkbook.mockResolvedValue({
      fileName: 'HỢP ĐỒNG LÚA NĂM 2026.xlsx',
      fileSizeBytes: sampleBytes.length,
      sha256: 'abc',
      uploadedBy: 'admin',
      uploadedAt: '2026-12-30T02:05:00.000Z',
      fileData: sampleBytes,
    });

    const previewRes = await sampleGet(
      makeAuthReq('https://example.com/api/bao-cao-hop-dong/sample', 'admin')
    );
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get('Content-Disposition')).toBeNull();
    expect(Buffer.from(await previewRes.arrayBuffer())).toEqual(sampleBytes);

    const downloadRes = await sampleGet(
      makeAuthReq('https://example.com/api/bao-cao-hop-dong/sample?download=1', 'contracts')
    );
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers.get('Content-Disposition')).toContain(
      'attachment; filename="HOP_DONG_LUA_NAM_2026.xlsx"'
    );
    expect(downloadRes.headers.get('X-Sample-Mtime')).toBe('2026-12-30T02:05:00.000Z');
    expect(Buffer.from(await downloadRes.arrayBuffer())).toEqual(sampleBytes);
  });

  it('trả về 404 JSON nếu hệ thống chưa có file active và không có file mẫu trên đĩa', async () => {
    mockGetActiveContractWorkbook.mockResolvedValue(null);
    const res = await sampleGet(
      makeAuthReq('https://example.com/api/bao-cao-hop-dong/sample?download=1', 'admin')
    );
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain('Không tìm thấy file mẫu');
  });

  it('tải bản sao lưu theo id giữ nguyên tên file tiếng Việt và kiểm tra quyền', async () => {
    const backupBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 9, 8, 7]);
    mockGetContractWorkbookBackupFile.mockResolvedValue({
      meta: {
        id: 'ct_123',
        fileName: 'HỢP ĐỒNG LÚA NĂM 2026.xlsx',
        fileSizeBytes: backupBytes.length,
        sha256: 'def',
        sourceNote: 'Bản trước khi nạp file mới',
        createdBy: 'admin',
        createdAt: '2026-12-29T10:00:00.000Z',
      },
      fileData: backupBytes,
    });

    const unauth = await backupDownloadGet(
      makeAuthReq('https://example.com/api/contract-deduction/backups/ct_123'),
      { params: Promise.resolve({ id: 'ct_123' }) }
    );
    expect(unauth.status).toBe(401);

    const forbidden = await backupDownloadGet(
      makeAuthReq('https://example.com/api/contract-deduction/backups/ct_123', 'husk'),
      { params: Promise.resolve({ id: 'ct_123' }) }
    );
    expect(forbidden.status).toBe(403);

    const okRes = await backupDownloadGet(
      makeAuthReq('https://example.com/api/contract-deduction/backups/ct_123', 'admin'),
      { params: Promise.resolve({ id: 'ct_123' }) }
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Content-Disposition')).toContain(
      'attachment; filename="HOP_DONG_LUA_NAM_2026.xlsx"'
    );
    expect(Buffer.from(await okRes.arrayBuffer())).toEqual(backupBytes);

    mockGetContractWorkbookBackupFile.mockResolvedValue(null);
    const missingRes = await backupDownloadGet(
      makeAuthReq('https://example.com/api/contract-deduction/backups/missing', 'admin'),
      { params: Promise.resolve({ id: 'missing' }) }
    );
    expect(missingRes.status).toBe(404);
  });
});
