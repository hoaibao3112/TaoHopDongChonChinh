import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getRequestUserRole, UserRole } from '@/lib/auth';
import {
  insertLedgerEntriesToDb,
  listCommittedLedgerByDateFromDb,
  revertLedgerEntryInDb,
} from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_ROLES: readonly UserRole[] = [
  'admin',
  'contracts',
  'dangtai',
  'payroll',
  'chingoc',
  'baocao',
];

function authorizeRequest(req: NextRequest): UserRole | NextResponse {
  const role = getRequestUserRole(req);
  if (!role) {
    return NextResponse.json({ error: 'Vui lòng đăng nhập để tiếp tục' }, { status: 401 });
  }
  if (!ALLOWED_ROLES.includes(role)) {
    return NextResponse.json(
      { error: 'Tài khoản không có quyền truy cập mục Trừ Hợp Đồng' },
      { status: 403 }
    );
  }
  return role;
}

const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không hợp lệ (YYYY-MM-DD)');

const LedgerPostSchema = z.object({
  targetDateIso: IsoDateSchema,
  exportBatchId: z.string().min(1).max(80).optional(),
  exportSha256: z.string().max(64).optional(),
  entries: z
    .array(
      z.object({
        slipKey: z.string().min(1).max(500),
        source: z.string().max(20).default(''),
        supplier: z.string().max(255).default(''),
        contractNo: z.string().max(80).default(''),
        matchedGroupName: z.string().max(255).default(''),
        kg: z.number().finite().nonnegative(),
        deposit: z.number().finite().nonnegative(),
      })
    )
    .min(1)
    .max(500),
});

export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = authorizeRequest(req);
  if (auth instanceof NextResponse) return auth;

  const dateParam = req.nextUrl.searchParams.get('date') || '';
  const parsed = IsoDateSchema.safeParse(dateParam);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Thiếu hoặc sai định dạng tham số ?date=YYYY-MM-DD' },
      { status: 400 }
    );
  }

  const rows = await listCommittedLedgerByDateFromDb(parsed.data);
  if (rows === null) {
    return NextResponse.json(
      { error: 'Không thể đọc sổ phiếu đã trừ từ CSDL' },
      { status: 503 }
    );
  }

  return NextResponse.json({
    success: true,
    date: parsed.data,
    entries: rows,
    slipKeys: rows.map((r) => r.slip_key),
  });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = authorizeRequest(req);
  if (auth instanceof NextResponse) return auth;

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: 'Dữ liệu JSON không hợp lệ' }, { status: 400 });
  }

  const parsed = LedgerPostSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Dữ liệu ghi sổ không hợp lệ', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const batchId =
    parsed.data.exportBatchId || `batch-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const sha256 = parsed.data.exportSha256 || '';

  const inserted = await insertLedgerEntriesToDb(
    parsed.data.entries.map((e) => ({
      id: `ldg-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      slipKey: e.slipKey,
      targetDateIso: parsed.data.targetDateIso,
      source: e.source,
      supplier: e.supplier,
      contractNo: e.contractNo,
      matchedGroupName: e.matchedGroupName,
      kg: e.kg,
      deposit: e.deposit,
      exportBatchId: batchId,
      exportSha256: sha256,
      committedBy: auth,
    }))
  );

  if (inserted === null) {
    return NextResponse.json(
      { error: 'Không thể ghi sổ phiếu đã trừ vào CSDL' },
      { status: 503 }
    );
  }

  return NextResponse.json(
    {
      success: true,
      exportBatchId: batchId,
      insertedCount: inserted,
    },
    { status: 201 }
  );
}

export async function DELETE(req: NextRequest): Promise<NextResponse> {
  const auth = authorizeRequest(req);
  if (auth instanceof NextResponse) return auth;

  if (auth !== 'admin') {
    return NextResponse.json(
      { error: 'Chỉ tài khoản Quản Trị (admin) mới được phép gỡ phiếu khỏi sổ' },
      { status: 403 }
    );
  }

  let targetKey = req.nextUrl.searchParams.get('id') || req.nextUrl.searchParams.get('slipKey') || '';
  if (!targetKey) {
    try {
      const body = (await req.json()) as { id?: string; slipKey?: string };
      targetKey = String(body?.id || body?.slipKey || '').trim();
    } catch {
      // ignore empty body
    }
  }

  if (!targetKey) {
    return NextResponse.json(
      { error: 'Thiếu mã phiếu (id hoặc slipKey) cần gỡ khỏi sổ' },
      { status: 400 }
    );
  }

  const ok = await revertLedgerEntryInDb(targetKey, auth);
  if (!ok) {
    return NextResponse.json(
      { error: 'Không tìm thấy phiếu đang ở trạng thái committed để gỡ' },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: true });
}
