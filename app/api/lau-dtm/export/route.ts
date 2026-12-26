import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles } from '@/lib/auth';
import { calculateLauDtmAmounts, normalizeLauDtmIoType, normalizeWorkDateIso } from '@/lib/lau-dtm/calculator';
import { buildLauDtmTeamExcelBuffer } from '@/lib/lau-dtm/excel-exporter';
import { lauDtmExportSchema } from '@/lib/lau-dtm/schema';
import { getLauDtmMonthSettings, listLauDtmEntriesByMonth } from '@/lib/lau-dtm/storage';
import { LauDtmEntry } from '@/lib/lau-dtm/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll'], { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const parsed = lauDtmExportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Tham số xuất Excel không hợp lệ' },
        { status: 400 }
      );
    }

    const { monthKey, team, creatorName, approverName, entries: fallbackEntries } = parsed.data;
    const [dbEntries, settings] = await Promise.all([
      listLauDtmEntriesByMonth(monthKey),
      getLauDtmMonthSettings(monthKey),
    ]);

    let sourceEntries: LauDtmEntry[] = dbEntries;
    if (sourceEntries.length === 0 && Array.isArray(fallbackEntries) && fallbackEntries.length > 0) {
      // Nếu tải lại từ lịch sử cũ khi tháng hiện chưa có row trong DB, tính lại toàn bộ số tiền phía server
      sourceEntries = (fallbackEntries as LauDtmEntry[]).map((raw, idx) => {
        const workDate = normalizeWorkDateIso(raw.workDate) || `${monthKey}-01`;
        const calc = calculateLauDtmAmounts(raw);
        return {
          ...raw,
          monthKey,
          workDate,
          team: raw.team === 'TÈO' ? 'TÈO' : 'BÌNH',
          ioType: normalizeLauDtmIoType(raw.ioType),
          jobDescription: String(raw.jobDescription || ''),
          commodity: String(raw.commodity || ''),
          vehiclePlate: String(raw.vehiclePlate || ''),
          ...calc,
          sortOrder: Number.isFinite(raw.sortOrder) ? raw.sortOrder : idx + 1,
        };
      });
    }

    const built = buildLauDtmTeamExcelBuffer({
      team,
      monthKey,
      entries: sourceEntries,
      creatorName: creatorName || settings.creatorName,
      approverName: approverName || settings.approverName,
    });

    return new NextResponse(new Uint8Array(built.buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(built.fileName)}`,
        'X-Export-File-Name': encodeURIComponent(built.fileName),
        'X-Row-Count': String(built.rowCount),
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[POST /api/lau-dtm/export Error]:', err);
    return NextResponse.json({ error: 'Lỗi tạo file Excel lương theo đội' }, { status: 500 });
  }
}
