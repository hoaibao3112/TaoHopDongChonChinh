import { NextRequest, NextResponse } from 'next/server';
import { getRequestUserRole, isRequestAuthenticated } from '@/lib/auth';
import {
  getContractSchedule,
  saveContractSchedule,
} from '@/lib/dang-tai/contract-schedule-store';
import { ContractScheduleItem } from '@/lib/dang-tai/contract-schedule-types';
import { getDailyIntakePlan, saveDailyIntakePlan } from '@/lib/vehicle-board/store';
import { DailyPlanRow } from '@/lib/vehicle-board/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
};

function hasScheduleAccess(req: NextRequest): boolean {
  if (isRequestAuthenticated(req)) return true;
  const role = getRequestUserRole(req);
  return role === 'dangtai' || role === 'admin' || role === 'contracts' || role === 'payroll';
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

function buildRiceTypeLabel(item: ContractScheduleItem): string {
  const parts = [item.riceType?.trim(), item.paddyCategory?.trim()].filter(Boolean);
  if (item.isTangBo) parts.push('TĂNG BO');
  return parts.join(' - ');
}

function toDailyPlanRow(item: ContractScheduleItem, idx: number, targetDate: string): DailyPlanRow {
  const qty = item.remainingKg > 0 ? item.remainingKg : item.quantityKg;
  const noteParts = [
    item.note?.trim(),
    item.priceType ? `HĐ ${item.priceType}` : '',
    item.vehicleIds.length === 0 && item.vehicleText ? `PT dự kiến: ${item.vehicleText}` : '',
  ].filter(Boolean);

  return {
    id: `plan-${targetDate}-hd-${item.id}-${idx + 1}`,
    kcs: item.kcs || '',
    supplier: item.supplier || '',
    contractNo: item.contractNo || '',
    riceType: buildRiceTypeLabel(item),
    quantityKg: qty > 0 ? qty : 0,
    pricePerKg: item.pricePerKg || 0,
    location: item.location || '',
    note: noteParts.join(' | '),
    vehicleIds: Array.isArray(item.vehicleIds) ? [...item.vehicleIds] : [],
    receiveNote: item.isTangBo ? 'Ưu tiên tăng bo' : '',
  };
}

export async function GET(req: NextRequest) {
  if (!hasScheduleAccess(req)) {
    return NextResponse.json(
      { error: 'Chưa xác thực phiên đăng nhập' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const state = await getContractSchedule();
    return NextResponse.json({ success: true, data: state }, { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    console.error('[API ContractSchedule GET Error]:', err);
    return NextResponse.json(
      { error: 'Không thể tải lịch nhận hợp đồng' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      { error: 'Yêu cầu không hợp lệ (CSRF check failed)' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!hasScheduleAccess(req)) {
    return NextResponse.json(
      { error: 'Không có quyền cập nhật lịch nhận hợp đồng' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = (await req.json()) as { items?: ContractScheduleItem[] };
    if (!Array.isArray(body.items)) {
      return NextResponse.json(
        { error: 'Dữ liệu danh sách hợp đồng không hợp lệ' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const saved = await saveContractSchedule(body.items);
    return NextResponse.json({ success: true, data: saved }, { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    console.error('[API ContractSchedule PUT Error]:', err);
    return NextResponse.json(
      { error: 'Không thể lưu lịch nhận hợp đồng' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      { error: 'Yêu cầu không hợp lệ (CSRF check failed)' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!hasScheduleAccess(req)) {
    return NextResponse.json(
      { error: 'Không có quyền thực hiện thao tác này' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = (await req.json()) as {
      action?: string;
      date?: string;
      mode?: 'merge' | 'replace';
      itemIds?: string[];
    };

    if (body.action !== 'push_to_daily_plan') {
      return NextResponse.json(
        { error: 'Action không được hỗ trợ' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const targetDate = body.date || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      return NextResponse.json(
        { error: 'Ngày đẩy kế hoạch không hợp lệ (YYYY-MM-DD)' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const mode = body.mode === 'replace' ? 'replace' : 'merge';
    const state = await getContractSchedule();
    const idFilter = Array.isArray(body.itemIds) && body.itemIds.length > 0 ? new Set(body.itemIds) : null;

    const matchingItems = state.items.filter((item) => {
      if (idFilter) return idFilter.has(item.id);
      return item.expectedDate === targetDate;
    });

    if (matchingItems.length === 0) {
      return NextResponse.json(
        { error: `Không có dòng hợp đồng nào có ngày nhận dự kiến ${targetDate}` },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const incomingRows = matchingItems.map((item, idx) => toDailyPlanRow(item, idx, targetDate));
    const existingPlanRes = await getDailyIntakePlan(targetDate);
    const existingRows = mode === 'replace' ? [] : existingPlanRes.plan.rows;

    // Tránh trùng lặp theo (supplier + contractNo + riceType + quantityKg) khi merge
    const existingKeys = new Set(
      existingRows.map(
        (r) =>
          `${r.supplier.trim().toUpperCase()}|${r.contractNo.trim().toUpperCase()}|${r.riceType.trim().toUpperCase()}|${r.quantityKg}`
      )
    );
    const uniqueIncoming = incomingRows.filter((r) => {
      const key = `${r.supplier.trim().toUpperCase()}|${r.contractNo.trim().toUpperCase()}|${r.riceType.trim().toUpperCase()}|${r.quantityKg}`;
      if (existingKeys.has(key)) return false;
      existingKeys.add(key);
      return true;
    });

    // Đảm bảo mỗi PT không bị gán trùng ở 2 dòng trong cùng ngày khi đẩy sang Kế hoạch ngày
    const usedVehicleIds = new Set<string>();
    if (mode === 'merge') {
      for (const r of existingRows) {
        for (const vid of r.vehicleIds) usedVehicleIds.add(vid);
      }
    }
    const finalIncoming = uniqueIncoming.map((r) => {
      const dedupedVids = r.vehicleIds.filter((vid) => {
        if (usedVehicleIds.has(vid)) return false;
        usedVehicleIds.add(vid);
        return true;
      });
      return { ...r, vehicleIds: dedupedVids };
    });

    const savedPlan = await saveDailyIntakePlan({
      date: targetDate,
      rows: [...existingRows, ...finalIncoming],
      updatedAt: new Date().toISOString(),
    });

    // Đánh dấu đã đẩy sang kế hoạch ngày
    const pushedSet = new Set(matchingItems.map((m) => m.id));
    const updatedItems = state.items.map((item) =>
      pushedSet.has(item.id) ? { ...item, pushedToPlanDate: targetDate } : item
    );
    const savedSchedule = await saveContractSchedule(updatedItems);

    return NextResponse.json(
      {
        success: true,
        pushedCount: finalIncoming.length,
        totalPlanRows: savedPlan.rows.length,
        data: savedSchedule,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: unknown) {
    console.error('[API ContractSchedule POST Error]:', err);
    return NextResponse.json(
      { error: 'Không thể đẩy dữ liệu sang Kế Hoạch Nhận Hàng Ngày' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
