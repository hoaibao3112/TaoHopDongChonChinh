import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getRequestUserRole } from '@/lib/auth';
import {
  DbShipCheckinRow,
  insertShipCheckinToDb,
  listLatestShipCheckinsFromDb,
  listShipCheckinHistoryFromDb,
} from '@/lib/db';
import { VEHICLE_COLUMNS } from '@/lib/vehicle-board/defaults';
import { getTodayVNDateString } from '@/lib/vehicle-board/future-sync';
import {
  computeShipCheckinToken,
  verifyShipCheckinToken,
} from '@/lib/vehicle-board/ship-token';
import { getVehicleBoardState } from '@/lib/vehicle-board/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
};

function hasBoardAccess(req: NextRequest): boolean {
  const role = getRequestUserRole(req);
  return role === 'dangtai' || role === 'admin' || role === 'contracts' || role === 'payroll';
}

const CheckinPostSchema = z.object({
  vehicleId: z.string().min(1).max(80),
  t: z.string().min(1).max(64),
  status: z.enum(['received_order', 'loading_rice', 'transshipping', 'completed']),
  note: z.string().max(300).optional().default(''),
});

export async function GET(req: NextRequest): Promise<NextResponse> {
  const mode = req.nextUrl.searchParams.get('mode');

  // Chế độ người điều phối: lấy trạng thái mới nhất của tất cả tàu + token tạo link Zalo
  if (mode === 'all') {
    if (!hasBoardAccess(req)) {
      return NextResponse.json(
        { error: 'Không có quyền xem trạng thái xác nhận tàu' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const dateParam = req.nextUrl.searchParams.get('date') || undefined;
    const [board, latestRows] = await Promise.all([
      getVehicleBoardState(dateParam),
      listLatestShipCheckinsFromDb(),
    ]);

    const latestByVehicle: Record<string, DbShipCheckinRow> = {};
    if (latestRows) {
      for (const r of latestRows) {
        latestByVehicle[r.vehicle_id] = r;
      }
    }

    const tokensByVehicleId: Record<string, string> = {};
    for (const v of board.vehicles) {
      tokensByVehicleId[v.id] = computeShipCheckinToken(v.id);
    }

    return NextResponse.json(
      {
        success: true,
        dbAvailable: latestRows !== null,
        latestByVehicle,
        tokensByVehicleId,
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  // Chế độ công khai cho tài công mở link từ Zalo
  const vehicleId = (req.nextUrl.searchParams.get('vehicleId') || '').trim();
  const token = (req.nextUrl.searchParams.get('t') || '').trim();
  if (!vehicleId || !verifyShipCheckinToken(vehicleId, token)) {
    return NextResponse.json(
      { error: 'Đường link không hợp lệ hoặc đã hết hạn. Vui lòng xin lại link từ điều phối.' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const todayIso = getTodayVNDateString();
  const [board, history] = await Promise.all([
    getVehicleBoardState(todayIso),
    listShipCheckinHistoryFromDb(vehicleId, 8),
  ]);

  const vehicle = board.vehicles.find((v) => v.id === vehicleId) || null;
  if (!vehicle) {
    return NextResponse.json(
      { error: 'Không tìm thấy thông tin tàu trong danh sách' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const colMeta = VEHICLE_COLUMNS.find((c) => c.id === vehicle.columnId);

  return NextResponse.json(
    {
      success: true,
      boardDate: board.date || todayIso,
      vehicle: {
        id: vehicle.id,
        name: vehicle.name,
        regNumber: vehicle.regNumber || '',
        capacityTons: vehicle.capacityTons,
        columnId: vehicle.columnId,
        columnLabel: colMeta?.shortLabel || 'Điều tàu',
        jobInfo: vehicle.jobInfo || null,
        note: vehicle.note || '',
      },
      latest: history && history.length > 0 ? history[0] : null,
      history: history || [],
    },
    { headers: NO_STORE_HEADERS }
  );
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Dữ liệu gửi lên không hợp lệ' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = CheckinPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Thiếu thông tin xác nhận' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { vehicleId, t, status, note } = parsed.data;
  if (!verifyShipCheckinToken(vehicleId, t)) {
    return NextResponse.json(
      { error: 'Đường link không hợp lệ. Vui lòng xin lại link từ điều phối.' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const todayIso = getTodayVNDateString();
  const board = await getVehicleBoardState(todayIso);
  const vehicle = board.vehicles.find((v) => v.id === vehicleId);

  const saved = await insertShipCheckinToDb({
    id: `chk-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    vehicleId,
    vehicleName: vehicle?.name || vehicleId,
    boardDate: board.date || todayIso,
    status,
    note: note.trim(),
  });

  if (!saved) {
    return NextResponse.json(
      { error: 'Không thể lưu xác nhận vào hệ thống lúc này. Vui lòng bấm thử lại.' },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      success: true,
      checkin: saved,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}
