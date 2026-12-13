import { NextRequest, NextResponse } from 'next/server';
import { gunzipSync } from 'zlib';
import { requireAuthRoles, UserRole } from '@/lib/auth';
import { buildRecoveryReport } from '@/lib/rice-recovery/engine';
import { buildRecoveryReportWorkbookBuffer } from '@/lib/rice-recovery/export-excel';
import type { SheetAoaMap } from '@/lib/rice-recovery/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ALLOWED_ROLES: readonly UserRole[] = [
  'admin',
  'dangtai',
  'payroll',
  'contracts',
  'chingoc',
  'baocao',
  'kiemtra',
];

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Nhận dữ liệu JSON đã rút gọn từ trình duyệt (các sheet cần thiết, ngày đã ở dạng yyyy-mm-dd):
 *   { targetDate, format, khoSheets?, tuoiSheets?, xayLucSheets?, xayNsxSheets? }
 * Trả về:
 *   - format=json (mặc định): bảng đã lọc + dòng tổng hợp, để hiển thị xem trước.
 *   - format=xlsx: file Excel đã định dạng màu sắc sẵn sàng tải về.
 */
export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ALLOWED_ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    const parsed = await readJsonBody(req);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not object');
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Dữ liệu gửi lên không hợp lệ (cần JSON).' }, { status: 400 });
  }

  const targetDateKey = typeof body.targetDate === 'string' ? body.targetDate.trim() : '';
  if (!DATE_KEY_RE.test(targetDateKey)) {
    return NextResponse.json(
      { error: 'Ngày cần lọc (targetDate) không hợp lệ, yêu cầu định dạng yyyy-mm-dd' },
      { status: 400 }
    );
  }

  const format = body.format === 'xlsx' ? 'xlsx' : body.format === 'json' || body.format === undefined ? 'json' : null;
  if (format === null) {
    return NextResponse.json({ error: 'Tham số format phải là "json" hoặc "xlsx"' }, { status: 400 });
  }

  const khoSheets = asSheetMap(body.khoSheets);
  const tuoiSheets = asSheetMap(body.tuoiSheets);
  const xayLucSheets = asSheetMap(body.xayLucSheets);
  const xayNsxSheets = asSheetMap(body.xayNsxSheets);

  if (!xayLucSheets && !xayNsxSheets) {
    return NextResponse.json(
      {
        error:
          'Cần tải lên ít nhất 1 trong 2 file Xay ("1_FILE_XAY_LUC_1_2" hoặc "1_XAY_NONG_SAN_XANH") để có dữ liệu lọc.',
      },
      { status: 400 }
    );
  }

  if (!khoSheets && !tuoiSheets) {
    return NextResponse.json(
      {
        error:
          'Cần tải lên ít nhất 1 trong 2 file Lúa Khô / Lúa Tươi vì ngày xay của từng lô nằm trong 2 file này.',
      },
      { status: 400 }
    );
  }

  try {
    const result = buildRecoveryReport({ khoSheets, tuoiSheets, xayLucSheets, xayNsxSheets, targetDateKey });

    if (format === 'xlsx') {
      const buf = buildRecoveryReportWorkbookBuffer(result);
      const fileName = `BaoCaoThuHoiLuaKho_${targetDateKey}.xlsx`;
      return new NextResponse(Buffer.from(buf), {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${fileName}"`,
        },
      });
    }

    return NextResponse.json(result);
  } catch (err: unknown) {
    console.error('[rice-recovery/parse] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Không xử lý được dữ liệu các file đã tải lên' },
      { status: 500 }
    );
  }
}

/** Kiểm tra payload có đúng dạng { tênSheet: mảng 2 chiều } không; nếu không thì coi như không có file. */
function asSheetMap(value: unknown): SheetAoaMap | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return null;
  for (const [, rows] of entries) {
    if (!Array.isArray(rows)) return null;
  }
  return value as SheetAoaMap;
}

/**
 * Trình duyệt nén gzip payload (header X-Body-Encoding: gzip) để lọt giới hạn body ~4.5MB của Vercel.
 * Không nén thì đọc JSON như bình thường.
 */
async function readJsonBody(req: NextRequest): Promise<unknown> {
  if (req.headers.get('x-body-encoding') === 'gzip') {
    const raw = Buffer.from(await req.arrayBuffer());
    return JSON.parse(gunzipSync(raw).toString('utf8'));
  }
  return req.json();
}