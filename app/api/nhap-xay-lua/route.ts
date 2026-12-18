import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles, UserRole } from '@/lib/auth';
import { millingSavePayloadSchema } from '@/lib/nhap-xay/schema';
import {
  getMillingBucket,
  isValidMonthKey,
  isValidTargetSheet,
  saveMillingBucket,
} from '@/lib/nhap-xay/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROLES: UserRole[] = [
  'admin',
  'baocao',
  'chingoc',
  'contracts',
  'dangtai',
  'payroll',
];

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
};

/** GET /api/nhap-xay-lua?monthKey=YYYY-MM&targetSheet=LUC_1 */
export async function GET(req: NextRequest) {
  const auth = requireAuthRoles(req, ROLES, { checkCsrf: false });
  if (!auth.ok) return auth.response;

  const monthKey = req.nextUrl.searchParams.get('monthKey') ?? '';
  const targetSheet = req.nextUrl.searchParams.get('targetSheet') ?? '';

  if (!isValidMonthKey(monthKey) || !isValidTargetSheet(targetSheet)) {
    return NextResponse.json(
      { error: 'Tham số monthKey (YYYY-MM) hoặc targetSheet không hợp lệ' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const bucket = await getMillingBucket(monthKey, targetSheet);
    return NextResponse.json({ success: true, data: bucket }, { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    console.error('[API NhapXayLua GET Error]:', err);
    return NextResponse.json(
      { error: 'Không thể tải dữ liệu Nhập File Xay' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

/** PUT /api/nhap-xay-lua — Lưu danh sách phiếu xay vào DB phần mềm */
export async function PUT(req: NextRequest) {
  const auth = requireAuthRoles(req, ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  const parsed = millingSavePayloadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Dữ liệu phiếu xay không hợp lệ' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const saved = await saveMillingBucket(
      parsed.data.monthKey,
      parsed.data.targetSheet,
      parsed.data.records
    );
    return NextResponse.json({ success: true, data: saved }, { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    console.error('[API NhapXayLua PUT Error]:', err);
    const msg = err instanceof Error ? err.message : 'Không thể lưu dữ liệu Nhập File Xay';
    return NextResponse.json({ error: msg }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
