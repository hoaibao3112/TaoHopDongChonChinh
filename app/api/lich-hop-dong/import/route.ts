import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles, UserRole } from '@/lib/auth';
import { getTodayVietnamIso, isEditableDate } from '@/lib/lich-hop-dong/date-utils';
import { parseLichNhanHangFile } from '@/lib/lich-hop-dong/import-excel';
import { saveLichHopDong } from '@/lib/lich-hop-dong/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROLES: UserRole[] = ['admin', 'baocao', 'chingoc', 'contracts', 'dangtai'];
const MAX_FILE_BYTES = 5 * 1024 * 1024;

/**
 * POST /api/lich-hop-dong/import (multipart, field "file" = .xlsx lịch 8 ngày)
 * Mỗi ngày trong file thay thế lịch đã có của ngày đó. Ngày đã qua bị bỏ qua.
 */
export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Chưa chọn file lịch' }, { status: 400 });
  }
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    return NextResponse.json({ error: 'Chỉ đọc file .xlsx' }, { status: 400 });
  }
  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json({ error: 'File quá lớn (tối đa 5MB)' }, { status: 400 });
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = await parseLichNhanHangFile(buffer);
    if (parsed.days.length === 0) {
      return NextResponse.json(
        { error: 'Không tìm thấy dòng lịch nào trong file (cần cột STT, Ngày nhận, Nhà cung cấp, Số lượng)' },
        { status: 400 }
      );
    }

    const today = getTodayVietnamIso();
    const saved: Array<{ date: string; count: number }> = [];
    const skippedPast: string[] = [];

    for (const day of parsed.days) {
      if (!isEditableDate(day.date, today)) {
        skippedPast.push(day.date);
        continue;
      }
      await saveLichHopDong(day.date, day.rows);
      saved.push({ date: day.date, count: day.rows.length });
    }

    return NextResponse.json({
      success: true,
      data: { saved, skippedPast, warnings: parsed.warnings },
    });
  } catch (err: unknown) {
    console.error('[API LichHopDong Import Error]:', err);
    const message = err instanceof Error ? err.message : 'Lỗi đọc file lịch';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
