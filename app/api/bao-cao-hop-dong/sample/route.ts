import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getRequestUserRole } from '@/lib/auth';
import { getActiveContractWorkbook } from '@/lib/contract-workbook/active-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_CONTRACT_FILE = 'HỢP ĐỒNG LÚA NĂM 2026.xlsx';

function hasContractReportAccess(req: NextRequest): boolean {
  const role = getRequestUserRole(req);
  return (
    role === 'admin' ||
    role === 'baocao' ||
    role === 'chingoc' ||
    role === 'contracts' ||
    role === 'dangtai'
  );
}

export async function GET(req: NextRequest) {
  if (!hasContractReportAccess(req)) {
    return NextResponse.json(
      { error: 'Không có quyền truy cập Báo Cáo Hợp Đồng' },
      { status: 403 }
    );
  }

  // Ưu tiên file người dùng đã nạp lên hệ thống; chưa có thì dùng file mẫu trên máy chủ
  const active = await getActiveContractWorkbook();
  if (active) {
    return new NextResponse(new Uint8Array(active.fileData), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'X-Sample-Filename': encodeURIComponent(active.fileName),
        'X-Sample-Mtime': active.uploadedAt,
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  }

  try {
    const filePath = path.join(process.cwd(), DEFAULT_CONTRACT_FILE);
    if (!fs.existsSync(filePath)) {
      return NextResponse.json(
        { error: `Không tìm thấy file mẫu ${DEFAULT_CONTRACT_FILE} trên máy chủ` },
        { status: 404 }
      );
    }

    const buffer = fs.readFileSync(filePath);
    const stat = fs.statSync(filePath);
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'X-Sample-Filename': encodeURIComponent(DEFAULT_CONTRACT_FILE),
        'X-Sample-Mtime': stat.mtime.toISOString(),
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (err) {
    console.error('Lỗi đọc file mẫu hợp đồng:', err);
    return NextResponse.json(
      { error: 'Lỗi đọc file Excel hợp đồng mẫu' },
      { status: 500 }
    );
  }
}
