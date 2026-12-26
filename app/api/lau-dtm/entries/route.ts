import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles } from '@/lib/auth';
import { insertPayrollExportHistoryToDb } from '@/lib/db';
import {
  createLauDtmEntrySchema,
  lauDtmMonthSettingsSchema,
  updateLauDtmEntrySchema,
} from '@/lib/lau-dtm/schema';
import {
  createLauDtmEntry,
  deleteLauDtmEntry,
  getLauDtmMonthSettings,
  listLauDtmCommodities,
  listLauDtmEntriesByMonth,
  listLauDtmMonths,
  restoreLauDtmMonthSnapshot,
  saveLauDtmMonthSettings,
  updateLauDtmEntry,
} from '@/lib/lau-dtm/storage';
import { LauDtmEntry, LauDtmMonthSettings } from '@/lib/lau-dtm/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export async function GET(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll']);
  if (!auth.ok) return auth.response;

  try {
    const requestedMonth = (req.nextUrl.searchParams.get('monthKey') || '').trim();
    const [months, commodities] = await Promise.all([
      listLauDtmMonths(),
      listLauDtmCommodities(),
    ]);

    const activeMonth = /^\d{4}-\d{2}$/.test(requestedMonth)
      ? requestedMonth
      : months[0] || getCurrentMonthKey();

    const [entries, settings] = await Promise.all([
      listLauDtmEntriesByMonth(activeMonth),
      getLauDtmMonthSettings(activeMonth),
    ]);

    const mergedMonths = Array.from(new Set([activeMonth, ...months])).sort().reverse();

    return NextResponse.json({
      monthKey: activeMonth,
      entries,
      settings,
      months: mergedMonths,
      commodities,
    });
  } catch (err) {
    console.error('[GET /api/lau-dtm/entries Error]:', err);
    return NextResponse.json(
      { error: 'Không thể tải dữ liệu bảng lương Lau Bóng ĐTM' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll'], { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as Record<string, unknown>;

    // 1. Lưu cấu hình tháng (quy tắc chẵn/lẻ, đơn giá mặc định, người ký)
    if (body?.action === 'save_settings') {
      const parsed = lauDtmMonthSettingsSchema.safeParse(body.settings ?? body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || 'Cấu hình tháng không hợp lệ' },
          { status: 400 }
        );
      }
      const saved = await saveLauDtmMonthSettings(parsed.data);
      return NextResponse.json({ settings: saved });
    }

    // 2. Khôi phục snapshot từ lịch sử phiên bản
    if (body?.action === 'restore_snapshot') {
      const monthKey = String(body.monthKey || '').trim();
      if (!/^\d{4}-\d{2}$/.test(monthKey)) {
        return NextResponse.json({ error: 'Tháng khôi phục không hợp lệ' }, { status: 400 });
      }
      const snapshotEntries = Array.isArray(body.entries) ? (body.entries as LauDtmEntry[]) : [];
      const snapshotSettings = body.settings as LauDtmMonthSettings | undefined;

      // Sao lưu hiện trạng trước khi ghi đè khôi phục
      const existingBefore = await listLauDtmEntriesByMonth(monthKey);
      if (existingBefore.length > 0) {
        const currentSettings = await getLauDtmMonthSettings(monthKey);
        await insertPayrollExportHistoryToDb({
          id: `ldtm-pre-restore-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tabKey: 'lau_dtm',
          monthKey,
          facilityKey: 'NSX_DTM',
          fileName: `Dự phòng trước khi khôi phục (${monthKey})`,
          sourceFileName: '',
          summary: {
            entryType: 'pre_upload_backup',
            note: 'Tự động sao lưu trước khi khôi phục phiên bản',
            rowCount: existingBefore.length,
            totalAmount: existingBefore.reduce((s, r) => s + (r.totalAmount || 0), 0),
          },
          stateSnapshot: {
            monthKey,
            entries: existingBefore,
            settings: currentSettings,
          },
          exportPayload: { monthKey, team: 'BÌNH' },
          exportedBy: auth.role,
        });
      }

      const restored = await restoreLauDtmMonthSnapshot(
        monthKey,
        snapshotEntries,
        snapshotSettings
      );
      const [settings, commodities, months] = await Promise.all([
        getLauDtmMonthSettings(monthKey),
        listLauDtmCommodities(),
        listLauDtmMonths(),
      ]);

      return NextResponse.json({
        monthKey,
        entries: restored,
        settings,
        commodities,
        months: Array.from(new Set([monthKey, ...months])).sort().reverse(),
      });
    }

    // 3. Tạo dòng công việc mới
    const parsed = createLauDtmEntrySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Dữ liệu nhập không hợp lệ' },
        { status: 400 }
      );
    }

    const created = await createLauDtmEntry(parsed.data);
    const commodities = await listLauDtmCommodities();

    return NextResponse.json(
      {
        entry: created,
        commodities,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[POST /api/lau-dtm/entries Error]:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi lưu dữ liệu vào CSDL' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll'], { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const parsed = updateLauDtmEntrySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Dữ liệu cập nhật không hợp lệ' },
        { status: 400 }
      );
    }

    const updated = await updateLauDtmEntry(parsed.data);
    if (!updated) {
      return NextResponse.json({ error: 'Không tìm thấy dòng cần cập nhật' }, { status: 404 });
    }

    const commodities = await listLauDtmCommodities();
    return NextResponse.json({ entry: updated, commodities });
  } catch (err) {
    console.error('[PUT /api/lau-dtm/entries Error]:', err);
    return NextResponse.json({ error: 'Lỗi cập nhật dòng công việc' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll'], { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const id = (req.nextUrl.searchParams.get('id') || '').trim();
    if (!id) {
      return NextResponse.json({ error: 'Thiếu ID dòng cần xóa' }, { status: 400 });
    }
    const res = await deleteLauDtmEntry(id);
    if (!res.deleted) {
      return NextResponse.json({ error: 'Không tìm thấy dòng cần xóa' }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id, monthKey: res.monthKey });
  } catch (err) {
    console.error('[DELETE /api/lau-dtm/entries Error]:', err);
    return NextResponse.json({ error: 'Lỗi xóa dòng công việc' }, { status: 500 });
  }
}
