import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles } from '@/lib/auth';
import {
  deletePayrollTabState,
  getPayrollTabState,
  isValidPayrollTabKey,
  savePayrollTabState,
} from '@/lib/rice-payroll/state-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
};

const PAYROLL_STATE_ROLES = ['admin', 'payroll', 'dangtai', 'husk'] as const;

function isTabAllowedForRole(role: string, tabKey: string): boolean {
  if (role === 'husk') {
    return (
      tabKey === 'husk_draft' ||
      tabKey === 'husk_monthly' ||
      tabKey === 'tab_preferences'
    );
  }
  return true;
}

export async function GET(req: NextRequest) {
  const auth = requireAuthRoles(req, PAYROLL_STATE_ROLES, { headers: NO_STORE_HEADERS });
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const tabKey = searchParams.get('tab');
  const monthKey = searchParams.get('month') || 'global';

  if (!isValidPayrollTabKey(tabKey)) {
    return NextResponse.json(
      { error: 'Mã tab tính lương không hợp lệ' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!isTabAllowedForRole(auth.role, tabKey)) {
    return NextResponse.json(
      { error: 'Không có quyền truy cập tab này' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const stored = await getPayrollTabState(tabKey, monthKey);
    return NextResponse.json(
      {
        success: true,
        data: stored ? stored.payload : null,
        updatedAt: stored ? stored.updatedAt : null,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: unknown) {
    console.error('[API PayrollState GET Error]:', err);
    return NextResponse.json(
      { error: 'Không thể tải dữ liệu đã lưu' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

async function handleSave(req: NextRequest) {
  const auth = requireAuthRoles(req, PAYROLL_STATE_ROLES, {
    checkCsrf: true,
    headers: NO_STORE_HEADERS,
  });
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      tabKey?: string;
      monthKey?: string;
      payload?: unknown;
      updatedAt?: string;
    };

    if (!isValidPayrollTabKey(body.tabKey)) {
      return NextResponse.json(
        { error: 'Mã tab tính lương không hợp lệ' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!isTabAllowedForRole(auth.role, body.tabKey)) {
      return NextResponse.json(
        { error: 'Không có quyền lưu dữ liệu tab này' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    if (body.payload === undefined) {
      return NextResponse.json(
        { error: 'Thiếu dữ liệu cần lưu' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const monthKey = body.monthKey || 'global';
    const saved = await savePayrollTabState(
      body.tabKey,
      monthKey,
      body.payload,
      body.updatedAt
    );

    return NextResponse.json(
      { success: true, updatedAt: saved.updatedAt },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: unknown) {
    console.error('[API PayrollState SAVE Error]:', err);
    return NextResponse.json(
      { error: 'Không thể lưu dữ liệu tính lương' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(req: NextRequest) {
  return handleSave(req);
}

// Hỗ trợ POST để navigator.sendBeacon / keepalive xả dữ liệu khi chuyển/đóng tab
export async function POST(req: NextRequest) {
  return handleSave(req);
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuthRoles(req, PAYROLL_STATE_ROLES, {
    checkCsrf: true,
    headers: NO_STORE_HEADERS,
  });
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const tabKey = searchParams.get('tab');
  const monthKey = searchParams.get('month') || 'global';

  if (!isValidPayrollTabKey(tabKey)) {
    return NextResponse.json(
      { error: 'Mã tab tính lương không hợp lệ' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!isTabAllowedForRole(auth.role, tabKey)) {
    return NextResponse.json(
      { error: 'Không có quyền xóa dữ liệu tab này' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    await deletePayrollTabState(tabKey, monthKey);
    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    console.error('[API PayrollState DELETE Error]:', err);
    return NextResponse.json(
      { error: 'Không thể xóa dữ liệu đã lưu' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
