import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles } from '@/lib/auth';
import {
  getHuskRecordsByMonth,
  saveHuskRecordsByMonth,
  upsertHuskBatch,
  convertHuskRecordsToNSXTM,
  deleteHuskRecord,
  updateHuskRecord,
  clearHuskRecordsByMonth,
  HuskMonthlyRecord,
} from '@/lib/husk/monthlyStorage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HUSK_ROLES = ['admin', 'payroll', 'husk'] as const;

export async function GET(req: NextRequest) {
  const auth = requireAuthRoles(req, HUSK_ROLES);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const month = searchParams.get('month') || '10/2026';
    const cleanMonth = month.trim();

    const items = await getHuskRecordsByMonth(cleanMonth);
    const nsxEntries = convertHuskRecordsToNSXTM(items);

    return NextResponse.json({
      success: true,
      monthKey: cleanMonth,
      count: items.length,
      items,
      nsxEntries,
    });
  } catch (err: unknown) {
    console.error('[API Husk Monthly GET Error]:', err);
    return NextResponse.json({ error: 'Lỗi tải dữ liệu xuất trấu theo tháng' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, HUSK_ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const items: HuskMonthlyRecord[] = Array.isArray(body.items) ? body.items : [];
    const directMonthKey = body.monthKey ? String(body.monthKey).trim() : '';

    if (items.length === 0) {
      return NextResponse.json({ error: 'Danh sách mẻ trấu rỗng' }, { status: 400 });
    }

    if (directMonthKey) {
      // Lưu toàn bộ danh sách cho đúng 1 tháng chỉ định
      const itemsWithMonth = items.map((it) => ({
        ...it,
        monthKey: directMonthKey,
        updatedAt: new Date().toISOString(),
      }));
      await saveHuskRecordsByMonth(directMonthKey, itemsWithMonth);

      return NextResponse.json({
        success: true,
        message: `Đã lưu ${itemsWithMonth.length} mẻ trấu vào CSDL Tháng ${directMonthKey}!`,
        savedMonths: [directMonthKey],
        count: itemsWithMonth.length,
      });
    }

    // Tự động phân loại theo từng tháng dựa trên ngày của từng dòng
    const result = await upsertHuskBatch(items);

    return NextResponse.json({
      success: true,
      message: `Đã lưu thành công ${result.count} mẻ trấu vào CSDL (các tháng: ${result.savedMonths.join(', ')})!`,
      savedMonths: result.savedMonths,
      count: result.count,
      addedCount: result.addedCount,
      updatedCount: result.updatedCount,
      preservedEditedCount: result.preservedEditedCount,
    });
  } catch (err: unknown) {
    console.error('[API Husk Monthly POST Error]:', err);
    return NextResponse.json({ error: 'Lỗi lưu số liệu xuất trấu vào CSDL' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuthRoles(req, HUSK_ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const month = searchParams.get('month') || '';
    const id = searchParams.get('id') || '';
    const clearAll = searchParams.get('all') === 'true';

    if (!month) {
      return NextResponse.json({ error: 'Thiếu tháng cần xóa (month)' }, { status: 400 });
    }

    if (clearAll) {
      await clearHuskRecordsByMonth(month);
      return NextResponse.json({
        success: true,
        message: `Đã xóa toàn bộ số liệu xuất trấu của Tháng ${month}!`,
        items: [],
      });
    }

    if (!id) {
      return NextResponse.json({ error: 'Thiếu mã mẻ trấu cần xóa (id)' }, { status: 400 });
    }

    const result = await deleteHuskRecord(month, id);
    if (!result.success) {
      return NextResponse.json({ error: 'Không tìm thấy mẻ trấu để xóa' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: 'Đã xóa mẻ trấu thành công!',
      items: result.items,
    });
  } catch (err: unknown) {
    console.error('[API Husk Monthly DELETE Error]:', err);
    return NextResponse.json({ error: 'Lỗi khi xóa mẻ trấu' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = requireAuthRoles(req, HUSK_ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const monthKey = body.monthKey ? String(body.monthKey).trim() : '';
    const updated = body.item;

    if (!monthKey || !updated || !updated.id) {
      return NextResponse.json({ error: 'Thiếu thông tin cập nhật mẻ trấu (monthKey, item.id)' }, { status: 400 });
    }

    const result = await updateHuskRecord(monthKey, updated);
    if (!result.success) {
      return NextResponse.json({ error: 'Không tìm thấy mẻ trấu cần sửa' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: 'Đã cập nhật thông tin mẻ trấu thành công!',
      items: result.items,
    });
  } catch (err: unknown) {
    console.error('[API Husk Monthly PATCH Error]:', err);
    return NextResponse.json({ error: 'Lỗi khi cập nhật mẻ trấu' }, { status: 500 });
  }
}
