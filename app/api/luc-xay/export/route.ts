import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getRequestUserRole } from '@/lib/auth';
import { buildLucXayExcelBuffer } from '@/lib/luc-xay/export-excel';
import { LucMillingRow } from '@/lib/luc-xay/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const exportSchema = z.object({
  mode: z.enum(['daily', 'monthly']),
  key: z.string().min(4),
  rows: z.array(z.custom<LucMillingRow>()),
});

export async function POST(req: NextRequest) {
  const role = getRequestUserRole(req);
  if (!role) {
    return NextResponse.json({ error: 'Chưa xác thực phiên đăng nhập' }, { status: 401 });
  }

  try {
    const body: unknown = await req.json();
    const parsed = exportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Dữ liệu xuất Excel không hợp lệ' }, { status: 400 });
    }

    const { mode, key, rows } = parsed.data;
    const buffer = await buildLucXayExcelBuffer({ mode, key, rows });
    const safeKey = key.replace(/[^0-9-]/g, '');

    return new NextResponse(Buffer.from(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="Bao_Cao_Luc_Xay_${mode}_${safeKey}.xlsx"`,
      },
    });
  } catch (err: unknown) {
    console.error('[API LucXay Export Error]:', err);
    return NextResponse.json({ error: 'Lỗi xuất file Excel Báo Cáo Lức Xay' }, { status: 500 });
  }
}
