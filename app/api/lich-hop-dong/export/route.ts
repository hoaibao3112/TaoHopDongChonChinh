import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles, UserRole } from '@/lib/auth';
import { buildLichHopDongExcelBuffer } from '@/lib/lich-hop-dong/export-excel';
import { lichHopDongPayloadSchema } from '@/lib/lich-hop-dong/schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROLES: UserRole[] = ['admin', 'baocao', 'chingoc', 'contracts', 'dangtai'];

/**
 * POST /api/lich-hop-dong/export
 * Xuất đúng những gì đang hiện trên màn hình (kể cả chưa lưu), nên không cần lưu trước khi xuất.
 */
export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  const parsed = lichHopDongPayloadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Dữ liệu xuất Excel không hợp lệ' }, { status: 400 });
  }

  try {
    const { date, rows } = parsed.data;
    const buffer = await buildLichHopDongExcelBuffer({ date, rows });
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="Lich_Hop_Dong_${date}.xlsx"`,
      },
    });
  } catch (err: unknown) {
    console.error('[API LichHopDong Export Error]:', err);
    return NextResponse.json({ error: 'Lỗi xuất file Excel lịch hợp đồng' }, { status: 500 });
  }
}
