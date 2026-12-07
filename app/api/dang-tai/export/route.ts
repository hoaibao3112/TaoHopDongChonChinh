import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles } from '@/lib/auth';
import { buildDangTaiExcelBuffer } from '@/lib/dang-tai/export-excel';
import { getDangTaiList } from '@/lib/dang-tai/storage';
import { getVehicleBoardState } from '@/lib/vehicle-board/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'dangtai']);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const date = searchParams.get('date') || new Date().toISOString().slice(0, 10);

  try {
    const [items, board] = await Promise.all([
      getDangTaiList(date),
      getVehicleBoardState(date).catch(() => null),
    ]);

    const tangBoBoats = (board?.vehicles || [])
      .filter((v) => v.columnId === 'pt_tang_bo')
      .sort((a, b) => a.order - b.order);

    const buffer = await buildDangTaiExcelBuffer({
      date,
      items,
      tangBoBoats,
    });

    return new NextResponse(Buffer.from(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="Bang_Dang_Tai_Dieu_Phoi_${date}.xlsx"`,
      },
    });
  } catch (err: unknown) {
    console.error('[Export Excel Error]:', err);
    return NextResponse.json({ error: 'Lỗi xuất file Excel' }, { status: 500 });
  }
}
