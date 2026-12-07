import { NextRequest, NextResponse } from 'next/server';
import { getRequestUserRole, UserRole } from '@/lib/auth';
import {
  listContractWorkbookBackups,
  saveContractWorkbookBackup,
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
    return NextResponse.json({ error: 'Tài khoản không có quyền truy cập mục Trừ Hợp Đồng' }, { status: 403 });
  }
  return role;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = authorizeRequest(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const backups = await listContractWorkbookBackups();
    return NextResponse.json({ success: true, backups });
  } catch (err) {
    console.error('[Contract Backups GET Error]:', err);
    return NextResponse.json({ error: 'Không thể tải danh sách bản sao lưu' }, { status: 500 });
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = authorizeRequest(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    const sourceNote = String(formData.get('sourceNote') || '').trim().slice(0, 200);

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Thiếu file Excel hợp đồng cần lưu dự phòng' }, { status: 400 });
    }

    const fileName = file.name || 'HOP_DONG_BACKUP.xlsx';
    if (!/\.(xlsx|xlsm|xls)$/i.test(fileName)) {
      return NextResponse.json({ error: 'Chỉ hỗ trợ sao lưu file Excel (.xlsx/.xls)' }, { status: 400 });
    }

    const arrayBuf = await file.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > 4_400_000) {
      return NextResponse.json(
        { error: 'Dung lượng file không hợp lệ (trống hoặc vượt quá 4.4 MB)' },
        { status: 400 }
      );
    }

    const saved = await saveContractWorkbookBackup({
      fileName,
      fileData: Buffer.from(arrayBuf),
      sourceNote: sourceNote || 'Lưu tự động khi mở file đối chiếu trừ hợp đồng',
      createdBy: auth,
    });

    const backups = await listContractWorkbookBackups();
    return NextResponse.json({ success: true, backup: saved, backups }, { status: 201 });
  } catch (err) {
    console.error('[Contract Backups POST Error]:', err);
    return NextResponse.json({ error: 'Lỗi khi lưu bản sao lưu file hợp đồng' }, { status: 500 });
  }
}
