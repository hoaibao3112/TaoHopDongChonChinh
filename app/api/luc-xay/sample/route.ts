import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getRequestUserRole } from '@/lib/auth';
import { parseLucXayWorkbooks } from '@/lib/luc-xay/parser';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_LUC12_FILE = '1. FILE XAY_LUC 1 2_ 2026.xlsx';
const DEFAULT_NSX_FILE = '1. XAY NONG SAN XANH_2026.xlsx';

function hasLucXayAccess(req: NextRequest): boolean {
  const role = getRequestUserRole(req);
  return (
    role === 'admin' ||
    role === 'payroll' ||
    role === 'baocao' ||
    role === 'contracts' ||
    role === 'dangtai'
  );
}

export async function POST(req: NextRequest) {
  if (!hasLucXayAccess(req)) {
    return NextResponse.json(
      { error: 'Không có quyền truy cập Báo Cáo Lức Xay' },
      { status: 403 }
    );
  }

  try {
    const f1Path = path.join(process.cwd(), DEFAULT_LUC12_FILE);
    const f2Path = path.join(process.cwd(), DEFAULT_NSX_FILE);

    const luc12Buffer = fs.existsSync(f1Path) ? fs.readFileSync(f1Path) : null;
    const nsxBuffer = fs.existsSync(f2Path) ? fs.readFileSync(f2Path) : null;

    if (!luc12Buffer && !nsxBuffer) {
      return NextResponse.json(
        { error: 'Không tìm thấy 2 file Excel Lức Xay trên máy chủ. Vui lòng chọn file trực tiếp từ máy của bạn.' },
        { status: 404 }
      );
    }

    const parsed = parseLucXayWorkbooks({ luc12Buffer, nsxBuffer });
    return NextResponse.json({ success: true, data: parsed });
  } catch (err: unknown) {
    console.error('[API LucXay Sample Error]:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi đọc file Excel mẫu' },
      { status: 500 }
    );
  }
}
