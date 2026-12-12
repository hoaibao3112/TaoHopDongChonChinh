import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { getRequestUserRole, requireAuthRoles, UserRole } from '@/lib/auth';
import {
  getActiveContractWorkbook,
  setActiveContractWorkbook,
} from '@/lib/contract-workbook/active-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const READ_ROLES: UserRole[] = ['admin', 'baocao', 'chingoc', 'contracts', 'dangtai'];
const UPLOAD_ROLES: UserRole[] = ['admin', 'contracts'];
const MAX_FILE_BYTES = 20 * 1024 * 1024;

/** GET: thông tin file đang dùng (để hiển thị "dữ liệu hiện tại"). */
export async function GET(req: NextRequest) {
  const role = getRequestUserRole(req);
  if (!role || !READ_ROLES.includes(role)) {
    return NextResponse.json({ error: 'Không có quyền xem' }, { status: 403 });
  }
  const active = await getActiveContractWorkbook();
  return NextResponse.json({
    success: true,
    data: {
      hasActiveFile: Boolean(active),
      fileName: active?.fileName ?? null,
      fileSizeBytes: active?.fileSizeBytes ?? null,
      uploadedAt: active?.uploadedAt ?? null,
      uploadedBy: active?.uploadedBy ?? null,
      canUpload: UPLOAD_ROLES.includes(role),
    },
  });
}

/** POST (multipart, field "file" = .xlsx hợp đồng): đặt làm file đang dùng cho toàn hệ thống. */
export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, UPLOAD_ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Chưa chọn file hợp đồng' }, { status: 400 });
  }
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    return NextResponse.json({ error: 'Chỉ nhận file .xlsx' }, { status: 400 });
  }
  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json({ error: 'File quá lớn (tối đa 20MB)' }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  try {
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const hasSheet = wb.SheetNames.some((n) => n.toUpperCase().includes('CHI TIẾT HĐ'));
    if (!hasSheet) {
      return NextResponse.json(
        { error: 'File không có sheet "CHI TIẾT HĐ". Hãy nạp đúng file hợp đồng.' },
        { status: 400 }
      );
    }
  } catch {
    return NextResponse.json({ error: 'Không đọc được file Excel' }, { status: 400 });
  }

  try {
    const saved = await setActiveContractWorkbook({
      fileName: file.name,
      fileData: buffer,
      uploadedBy: auth.role,
    });
    return NextResponse.json({
      success: true,
      data: {
        hasActiveFile: true,
        fileName: saved.fileName,
        fileSizeBytes: saved.fileSizeBytes,
        uploadedAt: saved.uploadedAt,
        uploadedBy: saved.uploadedBy,
        canUpload: true,
      },
    });
  } catch (err) {
    console.error('Lỗi nạp file hợp đồng:', err);
    const message = err instanceof Error ? err.message : 'Lỗi không xác định';
    return NextResponse.json({ error: `Nạp file thất bại: ${message}` }, { status: 500 });
  }
}