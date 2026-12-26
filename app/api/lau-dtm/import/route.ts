import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles } from '@/lib/auth';
import { insertPayrollExportHistoryToDb } from '@/lib/db';
import { parseLauDtmWorkbook } from '@/lib/lau-dtm/excel-parser';
import {
  getLauDtmMonthSettings,
  listLauDtmCommodities,
  listLauDtmEntriesByMonth,
  listLauDtmMonths,
  mergeImportedLauDtmEntries,
} from '@/lib/lau-dtm/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll'], { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    if (!file) {
      return NextResponse.json({ error: 'Vui lòng chọn file Excel cần nạp' }, { status: 400 });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const parsedEntries = parseLauDtmWorkbook(buf);

    if (parsedEntries.length === 0) {
      return NextResponse.json(
        {
          error:
            'Không đọc được dòng dữ liệu hợp lệ. Vui lòng kiểm tra file có sheet ĐỘI BÌNH-LAU / ĐỘI TÈO (ÂN)-LAU với các cột NGÀY XUẤT, CÔNG VIỆC.',
        },
        { status: 400 }
      );
    }

    // Tự động sao lưu trước khi merge cho các tháng đã có dữ liệu trong DB
    const uniqueMonths = Array.from(new Set(parsedEntries.map((e) => e.monthKey)));
    for (const mKey of uniqueMonths) {
      const existing = await listLauDtmEntriesByMonth(mKey);
      if (existing.length > 0) {
        const currentSettings = await getLauDtmMonthSettings(mKey);
        await insertPayrollExportHistoryToDb({
          id: `ldtm-pre-up-${mKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          tabKey: 'lau_dtm',
          monthKey: mKey,
          facilityKey: 'NSX_DTM',
          fileName: `Dự phòng trước nạp Excel (${mKey})`,
          sourceFileName: file.name,
          summary: {
            entryType: 'pre_upload_backup',
            note: `Tự động sao lưu trước khi nạp ${file.name}`,
            rowCount: existing.length,
            totalAmount: existing.reduce((s, r) => s + (r.totalAmount || 0), 0),
          },
          stateSnapshot: {
            monthKey: mKey,
            entries: existing,
            settings: currentSettings,
          },
          exportPayload: { monthKey: mKey, team: 'BÌNH' },
          exportedBy: auth.role,
        });
      }
    }

    const result = await mergeImportedLauDtmEntries(parsedEntries);
    const preferredMonth =
      (formData.get('activeMonthKey') as string | null)?.trim() ||
      result.importedMonths[0] ||
      '';
    const [allMonths, commodities] = await Promise.all([
      listLauDtmMonths(),
      listLauDtmCommodities(),
    ]);
    const activeMonthKey =
      preferredMonth && /^\d{4}-\d{2}$/.test(preferredMonth)
        ? preferredMonth
        : allMonths[0] || '';
    const [entries, settings] = activeMonthKey
      ? await Promise.all([
          listLauDtmEntriesByMonth(activeMonthKey),
          getLauDtmMonthSettings(activeMonthKey),
        ])
      : [[], null];

    return NextResponse.json({
      ...result,
      fileName: file.name,
      activeMonthKey,
      entries,
      settings,
      months: allMonths,
      commodities,
    });
  } catch (err) {
    console.error('[POST /api/lau-dtm/import Error]:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi đọc và nạp file Excel' },
      { status: 500 }
    );
  }
}
