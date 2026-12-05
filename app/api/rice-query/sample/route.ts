import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getRequestUserRole, isRequestAuthenticated, UserRole } from '@/lib/auth';
import { parseDryRiceWorkbook, parseFreshRiceWorkbook } from '@/lib/rice-query/excel-parser';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_FRESH_FILE = 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx';
const DEFAULT_DRY_FILE = 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx';

const ALLOWED_ROLES = new Set<UserRole>([
  'admin',
  'dangtai',
  'payroll',
  'contracts',
  'chingoc',
  'baocao',
  'kiemtra',
]);

export async function POST(req: NextRequest) {
  if (!isRequestAuthenticated(req)) {
    return NextResponse.json({ error: 'Chưa xác thực phiên đăng nhập' }, { status: 401 });
  }

  const role = getRequestUserRole(req);
  if (!role || !ALLOWED_ROLES.has(role)) {
    return NextResponse.json({ error: 'Tài khoản không có quyền nạp file hệ thống' }, { status: 403 });
  }

  try {
    const freshPath = path.join(process.cwd(), DEFAULT_FRESH_FILE);
    const dryPath = path.join(process.cwd(), DEFAULT_DRY_FILE);

    const freshRes = fs.existsSync(freshPath)
      ? parseFreshRiceWorkbook(fs.readFileSync(freshPath))
      : { rows: [], latestDate: '' };
    const dryRes = fs.existsSync(dryPath)
      ? parseDryRiceWorkbook(fs.readFileSync(dryPath))
      : { rows: [], latestDate: '' };

    if (freshRes.rows.length === 0 && dryRes.rows.length === 0) {
      return NextResponse.json(
        { error: 'Không tìm thấy file Excel mẫu trên máy chủ. Vui lòng chọn file trực tiếp từ máy bạn.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      freshRows: freshRes.rows,
      dryRows: dryRes.rows,
      latestFreshDate: freshRes.latestDate,
      latestDryDate: dryRes.latestDate,
      freshFileName: fs.existsSync(freshPath) ? DEFAULT_FRESH_FILE : undefined,
      dryFileName: fs.existsSync(dryPath) ? DEFAULT_DRY_FILE : undefined,
    });
  } catch (err: unknown) {
    console.error('[rice-query/sample] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi đọc file Excel hệ thống' },
      { status: 500 }
    );
  }
}
