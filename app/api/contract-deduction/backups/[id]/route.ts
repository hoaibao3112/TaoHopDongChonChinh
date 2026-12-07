import { NextRequest, NextResponse } from 'next/server';
import { getRequestUserRole, UserRole } from '@/lib/auth';
import {
  getContractWorkbookBackupFile,
  removeContractWorkbookBackup,
} from '@/lib/contract-deduction/backup-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_ROLES: readonly UserRole[] = [
  'admin',
  'contracts',
  'dangtai',
  'payroll',
  'chingoc',
  'baocao',
];

function authorizeRequest(req: NextRequest): UserRole | NextResponse {
  const role = getRequestUserRole(req);
  if (!role) {
    return NextResponse.json({ error: 'Vui lòng đăng nhập để tiếp tục' }, { status: 401 });
  }
  if (!ALLOWED_ROLES.includes(role)) {
    return NextResponse.json({ error: 'Không có quyền truy cập bản sao lưu hợp đồng' }, { status: 403 });
  }
  return role;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = authorizeRequest(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const found = await getContractWorkbookBackupFile(id);
    if (!found) {
      return NextResponse.json({ error: 'Không tìm thấy bản sao lưu hợp đồng' }, { status: 404 });
    }

    const fallbackAscii = found.meta.fileName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_');

    return new NextResponse(new Uint8Array(found.fileData), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${fallbackAscii}"; filename*=UTF-8''${encodeURIComponent(
          found.meta.fileName
        )}`,
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (err) {
    console.error('[Contract Backup Download GET Error]:', err);
    return NextResponse.json({ error: 'Lỗi tải bản sao lưu hợp đồng' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const auth = authorizeRequest(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const ok = await removeContractWorkbookBackup(id);
    return NextResponse.json({ success: ok });
  } catch (err) {
    console.error('[Contract Backup DELETE Error]:', err);
    return NextResponse.json({ error: 'Không thể xóa bản sao lưu' }, { status: 500 });
  }
}
