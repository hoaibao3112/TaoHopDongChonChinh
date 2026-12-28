import fs from 'fs';
import path from 'path';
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

const SAMPLE_FILE_NAME = 'YLINH. NHẬP LAU-NSX ĐTM-ĐỘI BÌNH+TÈO 2026.xlsx';

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll'], { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const contentType = req.headers.get('content-type') || '';
    let fileName = '';
    let buf: Buffer;
    let preferredMonth = '';

    if (contentType.includes('application/json')) {
      const body = (await req.json()) as { useSample?: boolean; activeMonthKey?: string };
      if (!body?.useSample) {
        return NextResponse.json({ error: 'Yêu cầu nạp dữ liệu không hợp lệ' }, { status: 400 });
      }
      const samplePath = path.join(process.cwd(), SAMPLE_FILE_NAME);
      if (!fs.existsSync(samplePath)) {
        return NextResponse.json(
          { error: `Không tìm thấy file mẫu ${SAMPLE_FILE_NAME} trên máy chủ` },
          { status: 404 }
        );
      }
      fileName = SAMPLE_FILE_NAME;
      buf = fs.readFileSync(samplePath);
      preferredMonth = (body.activeMonthKey || '').trim();
    } else {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;
      if (!file) {
        return NextResponse.json({ error: 'Vui lòng chọn file Excel cần nạp' }, { status: 400 });
      }
      fileName = file.name;
      buf = Buffer.from(await file.arrayBuffer());
      preferredMonth = ((formData.get('activeMonthKey') as string | null) || '').trim();
    }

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
          sourceFileName: fileName,
          summary: {
            entryType: 'pre_upload_backup',
            note: `Tự động sao lưu trước khi nạp ${fileName}`,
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
    const [allMonths, commodities] = await Promise.all([
      listLauDtmMonths(),
      listLauDtmCommodities(),
    ]);

    // Nếu tháng đang xem không nằm trong file vừa nạp, tự chuyển ngay sang tháng mới nhất trong file Excel
    const validPreferred = /^\d{4}-\d{2}$/.test(preferredMonth) ? preferredMonth : '';
    const activeMonthKey =
      validPreferred && result.importedMonths.includes(validPreferred)
        ? validPreferred
        : result.importedMonths[0] || validPreferred || allMonths[0] || '';

    const [entries, settings] = activeMonthKey
      ? await Promise.all([
        listLauDtmEntriesByMonth(activeMonthKey),
        getLauDtmMonthSettings(activeMonthKey),
      ])
      : [[], null];

    return NextResponse.json({
      ...result,
      fileName,
      activeMonthKey,
      entries,
      settings,
      months: Array.from(new Set([...result.importedMonths, ...allMonths])).sort().reverse(),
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
