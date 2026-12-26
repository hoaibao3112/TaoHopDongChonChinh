import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles } from '@/lib/auth';
import {
  deletePayrollExportHistory,
  getPayrollExportHistoryById,
  listPayrollExportHistory,
  PayrollHistorySummary,
  savePayrollExportHistory,
} from '@/lib/rice-payroll/history-store';
import { isValidPayrollTabKey, listSavedMonthsForTab } from '@/lib/rice-payroll/state-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
};

const PAYROLL_HISTORY_ROLES = ['admin', 'payroll', 'dangtai', 'husk'] as const;

function isHuskHistoryTabAllowed(tabKey: string): boolean {
  return tabKey === 'husk_draft' || tabKey === 'husk_monthly';
}

export async function GET(req: NextRequest) {
  const auth = requireAuthRoles(req, PAYROLL_HISTORY_ROLES, { headers: NO_STORE_HEADERS });
  if (!auth.ok) return auth.response;

  try {
    const id = req.nextUrl.searchParams.get('id');
    if (id) {
      const record = await getPayrollExportHistoryById(id);
      if (!record) {
        return NextResponse.json(
          { error: 'Không tìm thấy bản ghi lịch sử' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }
      if (auth.role === 'husk' && !isHuskHistoryTabAllowed(record.tabKey)) {
        return NextResponse.json(
          { error: 'Không có quyền xem lịch sử phân hệ khác' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { success: true, item: record },
        { headers: NO_STORE_HEADERS }
      );
    }

    const tab = req.nextUrl.searchParams.get('tab');
    const month = req.nextUrl.searchParams.get('month') || undefined;
    if (!isValidPayrollTabKey(tab)) {
      return NextResponse.json(
        { error: 'tab không hợp lệ' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (auth.role === 'husk' && !isHuskHistoryTabAllowed(tab)) {
      return NextResponse.json(
        { error: 'Không có quyền xem lịch sử phân hệ khác' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const [items, savedMonths] = await Promise.all([
      listPayrollExportHistory(tab, month),
      listSavedMonthsForTab(tab),
    ]);

    return NextResponse.json(
      { success: true, items, savedMonths },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[API PayrollHistory GET Error]:', err);
    return NextResponse.json(
      { error: 'Không thể tải lịch sử xuất bảng lương' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, PAYROLL_HISTORY_ROLES, {
    checkCsrf: true,
    headers: NO_STORE_HEADERS,
  });
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      tabKey?: unknown;
      monthKey?: unknown;
      facilityKey?: unknown;
      fileName?: unknown;
      sourceFileName?: unknown;
      summary?: PayrollHistorySummary;
      stateSnapshot?: unknown;
      exportPayload?: unknown;
    };

    if (!isValidPayrollTabKey(body.tabKey)) {
      return NextResponse.json(
        { error: 'tabKey không hợp lệ' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (auth.role === 'husk' && !isHuskHistoryTabAllowed(body.tabKey)) {
      return NextResponse.json(
        { error: 'Không có quyền lưu lịch sử phân hệ khác' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    if (typeof body.monthKey !== 'string' || !body.monthKey.trim()) {
      return NextResponse.json(
        { error: 'monthKey không được để trống' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (typeof body.fileName !== 'string' || !body.fileName.trim()) {
      return NextResponse.json(
        { error: 'fileName không được để trống' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const role = auth.role;
    const saved = await savePayrollExportHistory({
      tabKey: body.tabKey,
      monthKey: body.monthKey.trim(),
      facilityKey: typeof body.facilityKey === 'string' ? body.facilityKey.trim() : '',
      fileName: body.fileName.trim(),
      sourceFileName: typeof body.sourceFileName === 'string' ? body.sourceFileName.trim() : '',
      summary: body.summary || {},
      stateSnapshot: body.stateSnapshot ?? {},
      exportPayload: body.exportPayload ?? {},
      exportedBy: role,
    });

    return NextResponse.json(
      {
        success: true,
        item: {
          id: saved.id,
          tabKey: saved.tabKey,
          monthKey: saved.monthKey,
          facilityKey: saved.facilityKey,
          fileName: saved.fileName,
          sourceFileName: saved.sourceFileName,
          summary: saved.summary,
          exportedBy: saved.exportedBy,
          createdAt: saved.createdAt,
        },
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[API PayrollHistory POST Error]:', err);
    return NextResponse.json(
      { error: 'Không thể lưu lịch sử xuất Excel' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuthRoles(req, PAYROLL_HISTORY_ROLES, {
    checkCsrf: true,
    headers: NO_STORE_HEADERS,
  });
  if (!auth.ok) return auth.response;

  try {
    const id = req.nextUrl.searchParams.get('id');
    if (!id) {
      return NextResponse.json(
        { error: 'Thiếu id bản ghi lịch sử' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (auth.role === 'husk') {
      const existing = await getPayrollExportHistoryById(id);
      if (existing && !isHuskHistoryTabAllowed(existing.tabKey)) {
        return NextResponse.json(
          { error: 'Không có quyền xóa lịch sử phân hệ khác' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
    }
    await deletePayrollExportHistory(id);
    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[API PayrollHistory DELETE Error]:', err);
    return NextResponse.json(
      { error: 'Không thể xóa bản ghi lịch sử' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
