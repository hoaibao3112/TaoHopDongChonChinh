import { NextRequest, NextResponse } from 'next/server';
import { getRequestUserRole } from '@/lib/auth';
import {
  deleteProgressDailyReport,
  getProgressContractMaster,
  listAllProgressDailyReports,
  saveProgressContractMaster,
  saveProgressDailyReport,
  StoredProgressDayEntry,
} from '@/lib/rice-progress/db-store';
import { ContractGroup, ContractSheetRow } from '@/lib/contract-deduction/types';
import { DailyIntakeKhoRow, DailyIntakeTuoiRow } from '@/lib/rice-payroll/daily-intake-report';
import { DailyPlanDay, PlanCarryoverAdjustment } from '@/lib/rice-progress/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
};

function hasProgressAccess(req: NextRequest): boolean {
  const role = getRequestUserRole(req);
  return role === 'admin' || role === 'dangtai' || role === 'baocao' || role === 'chingoc';
}

function isSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const requestHost = req.headers.get('x-forwarded-host') || req.headers.get('host');
    if (!requestHost) return true;
    return originHost === requestHost;
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  if (!hasProgressAccess(req)) {
    return NextResponse.json(
      { error: 'Không có quyền truy cập Báo Cáo Tiến Độ & Thu Mua' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const [entries, contractMaster] = await Promise.all([
      listAllProgressDailyReports(),
      getProgressContractMaster(),
    ]);

    const planDays: DailyPlanDay[] = [];
    const tuoiRows: DailyIntakeTuoiRow[] = [];
    const khoRows: DailyIntakeKhoRow[] = [];
    const carryovers: PlanCarryoverAdjustment[] = [];
    const savedDatesIso: string[] = [];

    let latestFileMeta: StoredProgressDayEntry['fileMeta'] = {};
    for (const entry of entries) {
      savedDatesIso.push(entry.dateIso);
      if (entry.planDay) planDays.push(entry.planDay);
      if (Array.isArray(entry.tuoiRows)) tuoiRows.push(...entry.tuoiRows);
      if (Array.isArray(entry.khoRows)) khoRows.push(...entry.khoRows);
      if (Array.isArray(entry.carryovers)) carryovers.push(...entry.carryovers);
      if (!latestFileMeta.planName && entry.fileMeta) {
        latestFileMeta = entry.fileMeta;
      }
    }

    return NextResponse.json(
      {
        success: true,
        savedDatesIso,
        planDays,
        tuoiRows,
        khoRows,
        carryovers,
        contractRows: contractMaster?.contractRows || [],
        contractGroups: contractMaster?.contractGroups || [],
        fileMeta: {
          ...latestFileMeta,
          contractName: contractMaster?.contractName ?? latestFileMeta.contractName ?? null,
        },
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[API Progress DB GET Error]:', err);
    return NextResponse.json(
      { error: 'Không thể tải dữ liệu Báo Cáo Tiến Độ từ DB' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      { error: 'Yêu cầu không hợp lệ' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }
  if (!hasProgressAccess(req)) {
    return NextResponse.json(
      { error: 'Không có quyền nạp dữ liệu Báo Cáo Tiến Độ' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = (await req.json()) as {
      days?: Array<{
        dateIso: string;
        planDay: DailyPlanDay | null;
        tuoiRows: DailyIntakeTuoiRow[];
        khoRows: DailyIntakeKhoRow[];
        carryovers: PlanCarryoverAdjustment[];
        fileMeta?: StoredProgressDayEntry['fileMeta'];
      }>;
      contractRows?: ContractSheetRow[];
      contractGroups?: ContractGroup[];
      contractName?: string | null;
    };

    const days = Array.isArray(body.days) ? body.days : [];
    const validDays = days.filter((d) => typeof d.dateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.dateIso));

    if (validDays.length === 0) {
      return NextResponse.json(
        { error: 'Không có ngày hợp lệ để nạp vào DB' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const savedDates: string[] = [];
    for (const d of validDays) {
      await saveProgressDailyReport({
        dateIso: d.dateIso,
        planDay: d.planDay ?? null,
        tuoiRows: Array.isArray(d.tuoiRows) ? d.tuoiRows : [],
        khoRows: Array.isArray(d.khoRows) ? d.khoRows : [],
        carryovers: Array.isArray(d.carryovers) ? d.carryovers : [],
        fileMeta: d.fileMeta || {},
      });
      savedDates.push(d.dateIso);
    }

    if (Array.isArray(body.contractRows) && body.contractRows.length > 0) {
      await saveProgressContractMaster({
        contractRows: body.contractRows,
        contractGroups: Array.isArray(body.contractGroups) ? body.contractGroups : [],
        contractName: body.contractName ?? null,
      });
    }

    return NextResponse.json(
      {
        success: true,
        savedCount: savedDates.length,
        savedDates,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[API Progress DB POST Error]:', err);
    return NextResponse.json(
      { error: 'Không thể lưu dữ liệu Báo Cáo Tiến Độ vào DB' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      { error: 'Yêu cầu không hợp lệ' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }
  if (!hasProgressAccess(req)) {
    return NextResponse.json(
      { error: 'Không có quyền xóa dữ liệu Báo Cáo Tiến Độ' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const dateIso = req.nextUrl.searchParams.get('date');
    if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
      return NextResponse.json(
        { error: 'Thiếu hoặc sai định dạng ngày YYYY-MM-DD' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    await deleteProgressDailyReport(dateIso);
    return NextResponse.json({ success: true, dateIso }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[API Progress DB DELETE Error]:', err);
    return NextResponse.json(
      { error: 'Không thể xóa ngày đã nạp trong DB' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
