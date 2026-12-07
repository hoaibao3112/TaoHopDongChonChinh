import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthRoles, UserRole } from '@/lib/auth';
import { checkRateLimitAsync, getClientIp } from '@/lib/security/rateLimit';
import { compileNaturalRiceQuery } from '@/lib/rice-query/ai-compiler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const ALLOWED_ROLES: readonly UserRole[] = [
  'admin',
  'dangtai',
  'payroll',
  'contracts',
  'chingoc',
  'baocao',
  'kiemtra',
];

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
  const auth = requireAuthRoles(req, ALLOWED_ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  const rl = await checkRateLimitAsync(getClientIp(req), 'rice-query-parse', 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Quá nhiều yêu cầu AI. Vui lòng thử lại sau ${rl.retryAfterSeconds} giây.` },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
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
