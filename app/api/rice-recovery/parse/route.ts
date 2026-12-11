import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles, UserRole } from '@/lib/auth';
import { buildRecoveryReport } from '@/lib/rice-recovery/engine';
import { buildRecoveryReportWorkbookBuffer } from '@/lib/rice-recovery/export-excel';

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
const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB / file
const FILE_FIELDS = ['khoFile', 'tuoiFile', 'xayLucFile', 'xayNsxFile'] as const;

async function fileFieldToBuffer(value: FormDataEntryValue | null): Promise<Buffer | null> {
  if (!value || typeof value === 'string') return null;
  const arrayBuffer = await value.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Nhận 4 file Excel (Lúa Khô, Lúa Tươi, Xay Lúa 1&2, Xay Nông Sản Xanh) dạng multipart/form-data
 * cùng ngày cần lọc (mặc định client truyền ngày hôm qua), trả về:
 *   - format=json (mặc định): bảng dữ liệu đã lọc + dòng tổng hợp, để hiển thị xem trước.
 *   - format=xlsx: file Excel đã định dạng màu sắc sẵn sàng tải về.
 */
export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ALLOWED_ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { error: 'Không đọc được dữ liệu tải lên (form-data không hợp lệ)' },
      { status: 400 }
    );
  }

  const targetDateKey = String(form.get('targetDate') || '').trim();
  if (!DATE_KEY_RE.test(targetDateKey)) {
    return NextResponse.json(
      { error: 'Ngày cần lọc (targetDate) không hợp lệ, yêu cầu định dạng yyyy-mm-dd' },
      { status: 400 }
    );
  }

  const format = String(form.get('format') || 'json').trim();
  if (format !== 'json' && format !== 'xlsx') {
    return NextResponse.json({ error: 'Tham số format phải là "json" hoặc "xlsx"' }, { status: 400 });
  }

  for (const field of FILE_FIELDS) {
    const f = form.get(field);
    if (f && typeof f !== 'string' && f.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: `File "${field}" vượt quá dung lượng cho phép (25MB)` }, { status: 413 });
    }
  }

  try {
    const [khoBuf, tuoiBuf, xayLucBuf, xayNsxBuf] = await Promise.all([
      fileFieldToBuffer(form.get('khoFile')),
      fileFieldToBuffer(form.get('tuoiFile')),
      fileFieldToBuffer(form.get('xayLucFile')),
      fileFieldToBuffer(form.get('xayNsxFile')),
    ]);

    if (!xayLucBuf && !xayNsxBuf) {
      return NextResponse.json(
        {
          error:
            'Cần tải lên ít nhất 1 trong 2 file Xay ("1_FILE_XAY_LUC_1_2" hoặc "1_XAY_NONG_SAN_XANH") để có dữ liệu lọc.',
        },
        { status: 400 }
      );
    }

    const result = buildRecoveryReport({ khoBuf, tuoiBuf, xayLucBuf, xayNsxBuf, targetDateKey });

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
