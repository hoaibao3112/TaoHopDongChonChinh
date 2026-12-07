import { NextRequest, NextResponse } from 'next/server';
import * as fs from 'fs';
import * as path from 'path';
import { z } from 'zod';
import { getRequestUserRole } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CarryoverSchema = z
  .object({
    id: z.string().min(1),
    fromDateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    toDateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    itemId: z.string().min(1),
    supplier: z.string(),
    contractNo: z.string(),
    isOutsideContract: z.boolean(),
    kcs: z.string(),
    variety: z.string(),
    originalKg: z.number().nonnegative(),
    movedKg: z.number().positive(),
    deductOnly: z.boolean(),
    note: z.string(),
    createdAt: z.string(),
  })
  .refine((d) => d.movedKg <= d.originalKg, {
    message: 'Số kg cù lại không được vượt quá số lượng gốc',
  });

const PayloadSchema = z.object({
  carryovers: z.array(CarryoverSchema),
});

function hasProgressAccess(req: NextRequest): boolean {
  const role = getRequestUserRole(req);
  return role === 'admin' || role === 'dangtai' || role === 'baocao' || role === 'chingoc';
}

function getStorePath(): string {
  return path.join(process.cwd(), 'data', 'rice-progress-carryovers.json');
}

export async function GET(request: NextRequest) {
  if (!hasProgressAccess(request)) {
    return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
  }

  try {
    const filePath = getStorePath();
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ success: true, carryovers: [] });
    }
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    const parsed = PayloadSchema.safeParse(raw);
    return NextResponse.json({
      success: true,
      carryovers: parsed.success ? parsed.data.carryovers : [],
    });
  } catch {
    return NextResponse.json({ success: true, carryovers: [] });
  }
}

export async function PUT(request: NextRequest) {
  if (!hasProgressAccess(request)) {
    return NextResponse.json({ error: 'Không có quyền cập nhật' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = PayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Dữ liệu điều chỉnh không hợp lệ' },
        { status: 400 }
      );
    }

    let persistedToServer = false;
    try {
      const filePath = getStorePath();
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify({ carryovers: parsed.data.carryovers }, null, 2), 'utf-8');
      persistedToServer = true;
    } catch {
      // Trên môi trường serverless read-only (Vercel), client vẫn lưu vào localStorage
    }

    return NextResponse.json({
      success: true,
      persistedToServer,
      count: parsed.data.carryovers.length,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi lưu điều chỉnh xe cù lại' },
      { status: 500 }
    );
  }
}
