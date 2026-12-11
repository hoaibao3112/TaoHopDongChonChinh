import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles, UserRole } from '@/lib/auth';
import { getTodayVietnamIso, isEditableDate, isValidIsoDate } from '@/lib/lich-hop-dong/date-utils';
import { lichHopDongPayloadSchema } from '@/lib/lich-hop-dong/schema';
import { getLichHopDong, saveLichHopDong } from '@/lib/lich-hop-dong/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROLES: UserRole[] = ['admin', 'baocao', 'chingoc', 'contracts', 'dangtai'];

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
};

/** GET /api/lich-hop-dong?date=YYYY-MM-DD */
export async function GET(req: NextRequest) {
  const auth = requireAuthRoles(req, ROLES, { checkCsrf: false });
  if (!auth.ok) return auth.response;

  const date = req.nextUrl.searchParams.get('date') ?? '';
  if (!isValidIsoDate(date)) {
    return NextResponse.json(
      { error: 'Ngày không hợp lệ (YYYY-MM-DD)' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const day = await getLichHopDong(date);
    return NextResponse.json({ success: true, data: day }, { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    console.error('[API LichHopDong GET Error]:', err);
    return NextResponse.json(
      { error: 'Không thể tải lịch hợp đồng' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

/** PUT /api/lich-hop-dong — chỉ cho lưu hôm nay và các ngày sau */
export async function PUT(req: NextRequest) {
  const auth = requireAuthRoles(req, ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  const parsed = lichHopDongPayloadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Dữ liệu lịch hợp đồng không hợp lệ' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { date, rows } = parsed.data;
  if (!isEditableDate(date, getTodayVietnamIso())) {
    return NextResponse.json(
      { error: 'Lịch của ngày đã qua đã được lưu lại và không thể chỉnh sửa' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const saved = await saveLichHopDong(date, rows);
    return NextResponse.json({ success: true, data: saved }, { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    console.error('[API LichHopDong PUT Error]:', err);
    const message = err instanceof Error ? err.message : 'Không thể lưu lịch hợp đồng';
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
