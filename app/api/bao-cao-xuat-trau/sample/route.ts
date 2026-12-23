import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import { requireAuthRoles, UserRole } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SAMPLE_FILE_NAME = '01. FILE BAO CAO TRAU.xlsx';
const ALLOWED_ROLES: readonly UserRole[] = [
  'admin',
  'husk',
  'payroll',
  'baocao',
  'chingoc',
  'dangtai',
];

export async function GET(req: NextRequest) {
  const auth = requireAuthRoles(req, ALLOWED_ROLES);
  if (!auth.ok) return auth.response;

  try {
    const filePath = path.join(process.cwd(), SAMPLE_FILE_NAME);
    const stat = await fs.stat(filePath).catch(() => null);
    if (!stat || !stat.isFile()) {
      return NextResponse.json(
        {
          error: `Không tìm thấy file ${SAMPLE_FILE_NAME} trên máy chủ. Anh vui lòng kéo thả hoặc chọn file Excel từ máy tính.`,
        },
        { status: 404 }
      );
    }

    const buffer = await fs.readFile(filePath);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'X-Sample-Filename': encodeURIComponent(SAMPLE_FILE_NAME),
        'X-Sample-Mtime': stat.mtime.toISOString(),
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (err) {
    console.error('[API BaoCaoXuatTrau Sample Error]:', err);
    return NextResponse.json(
      { error: 'Không thể đọc file Excel báo cáo trấu trên máy chủ.' },
      { status: 500 }
    );
  }
}
