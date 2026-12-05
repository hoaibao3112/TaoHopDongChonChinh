import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getRequestUserRole, isRequestAuthenticated, UserRole } from '@/lib/auth';
import { compileNaturalRiceQuery } from '@/lib/rice-query/ai-compiler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const ALLOWED_ROLES = new Set<UserRole>([
  'admin',
  'dangtai',
  'payroll',
  'contracts',
  'chingoc',
  'baocao',
  'kiemtra',
]);

const RequestBodySchema = z.object({
  query: z.string().trim().min(1, 'Vui lòng nhập yêu cầu lọc').max(500),
  defaultDataset: z.enum(['fresh', 'dry', 'both']).default('both'),
  todayDmy: z.string().trim().min(8).max(16),
  latestFreshDate: z.string().optional(),
  latestDryDate: z.string().optional(),
  knownSuppliers: z.array(z.string()).max(300).optional(),
  knownBuyers: z.array(z.string()).max(100).optional(),
  knownFacilities: z.array(z.string()).max(100).optional(),
});

export async function POST(req: NextRequest) {
  if (!isRequestAuthenticated(req)) {
    return NextResponse.json({ error: 'Chưa xác thực phiên đăng nhập' }, { status: 401 });
  }

  const role = getRequestUserRole(req);
  if (!role || !ALLOWED_ROLES.has(role)) {
    return NextResponse.json({ error: 'Tài khoản không có quyền sử dụng chức năng này' }, { status: 403 });
  }

  try {
    const rawBody = await req.json().catch(() => null);
    const parsed = RequestBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Dữ liệu yêu cầu không hợp lệ' },
        { status: 400 }
      );
    }

    const result = await compileNaturalRiceQuery(parsed.data);
    return NextResponse.json(result);
  } catch (err: unknown) {
    console.error('[rice-query/parse] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Không phân tích được yêu cầu lọc' },
      { status: 500 }
    );
  }
}
