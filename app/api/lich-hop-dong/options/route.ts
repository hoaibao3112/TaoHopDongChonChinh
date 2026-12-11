import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles, UserRole } from '@/lib/auth';
import { getCustomersFromDb } from '@/lib/db';
import { LICH_KCS_OPTIONS } from '@/lib/lich-hop-dong/kcs-options';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROLES: UserRole[] = ['admin', 'baocao', 'chingoc', 'contracts', 'dangtai'];

/** GET /api/lich-hop-dong/options — danh sách nhà cung cấp (Supabase) và KCS cho dropdown */
export async function GET(req: NextRequest) {
  const auth = requireAuthRoles(req, ROLES, { checkCsrf: false });
  if (!auth.ok) return auth.response;

  try {
    const customers = (await getCustomersFromDb()) ?? [];
    const suppliers = Array.from(new Set(customers.map((c) => c.name.trim().toUpperCase())))
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'vi'));

    return NextResponse.json(
      { success: true, data: { suppliers, kcs: [...LICH_KCS_OPTIONS] } },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: unknown) {
    console.error('[API LichHopDong Options Error]:', err);
    return NextResponse.json({ error: 'Không tải được danh sách nhà cung cấp' }, { status: 500 });
  }
}
