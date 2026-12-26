import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles } from '@/lib/auth';
import { lauDtmCommoditySchema } from '@/lib/lau-dtm/schema';
import {
  addLauDtmCommodity,
  deleteLauDtmCommodity,
  listLauDtmCommodities,
} from '@/lib/lau-dtm/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll']);
  if (!auth.ok) return auth.response;

  try {
    const commodities = await listLauDtmCommodities();
    return NextResponse.json({ commodities });
  } catch (err) {
    console.error('[GET /api/lau-dtm/commodities Error]:', err);
    return NextResponse.json({ error: 'Lỗi tải danh mục hàng hóa' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll'], { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const parsed = lauDtmCommoditySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Tên hàng hóa không hợp lệ' },
        { status: 400 }
      );
    }

    const commodities = await addLauDtmCommodity(parsed.data.name);
    return NextResponse.json({ commodities }, { status: 201 });
  } catch (err) {
    console.error('[POST /api/lau-dtm/commodities Error]:', err);
    return NextResponse.json({ error: 'Lỗi thêm tên hàng hóa vào CSDL' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll'], { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const name = (req.nextUrl.searchParams.get('name') || '').trim();
    if (!name) {
      return NextResponse.json({ error: 'Thiếu tên hàng hóa cần xóa' }, { status: 400 });
    }
    const commodities = await deleteLauDtmCommodity(name);
    return NextResponse.json({ commodities });
  } catch (err) {
    console.error('[DELETE /api/lau-dtm/commodities Error]:', err);
    return NextResponse.json({ error: 'Lỗi xóa tên hàng hóa' }, { status: 500 });
  }
}
