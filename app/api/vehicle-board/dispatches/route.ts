import { NextRequest, NextResponse } from 'next/server';
import * as fs from 'fs';
import * as path from 'path';
import { z } from 'zod';
import { getRequestUserRole } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DispatchOrderSchema = z.object({
  id: z.string().min(1),
  vehicleCode: z.string().min(1),
  vehicleId: z.string().optional(),
  dispatchDateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  targetDateIso: z.string().optional(),
  kcs: z.string(),
  customerGroup: z.string(),
  riceForm: z.enum(['tuoi', 'kho', 'unknown']),
  note: z.string(),
  sourceText: z.string().optional(),
  manualDone: z.boolean().optional(),
  createdAt: z.string(),
});

const PayloadSchema = z.object({
  orders: z.array(DispatchOrderSchema),
});

function hasDispatchAccess(req: NextRequest): boolean {
  const role = getRequestUserRole(req);
  return role === 'admin' || role === 'dangtai' || role === 'baocao' || role === 'chingoc';
}

function getStorePath(): string {
  return path.join(process.cwd(), 'data', 'vehicle-board', 'dispatches.json');
}

function getRedisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url, token };
}

const REDIS_KEY = 'app:vehicle_board_dispatches';

export async function GET(req: NextRequest) {
  if (!hasDispatchAccess(req)) {
    return NextResponse.json({ error: 'Không có quyền truy cập' }, { status: 403 });
  }

  try {
    const redis = getRedisConfig();
    if (redis) {
      try {
        const res = await fetch(`${redis.url}/get/${REDIS_KEY}`, {
          headers: { Authorization: `Bearer ${redis.token}` },
          cache: 'no-store',
        });
        if (res.ok) {
          const data = (await res.json()) as { result?: string };
          if (data.result) {
            const parsed = PayloadSchema.safeParse(JSON.parse(data.result));
            if (parsed.success) {
              return NextResponse.json({ success: true, orders: parsed.data.orders });
            }
          }
        }
      } catch {
        // fallback to local file
      }
    }

    const filePath = getStorePath();
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ success: true, orders: [] });
    }
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    const parsed = PayloadSchema.safeParse(raw);
    return NextResponse.json({
      success: true,
      orders: parsed.success ? parsed.data.orders : [],
    });
  } catch {
    return NextResponse.json({ success: true, orders: [] });
  }
}

export async function PUT(req: NextRequest) {
  if (!hasDispatchAccess(req)) {
    return NextResponse.json({ error: 'Không có quyền cập nhật' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const parsed = PayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Dữ liệu lệnh điều không hợp lệ' }, { status: 400 });
    }

    let persisted = false;
    const redis = getRedisConfig();
    if (redis) {
      try {
        await fetch(`${redis.url}/set/${REDIS_KEY}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${redis.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(JSON.stringify({ orders: parsed.data.orders })),
        });
        persisted = true;
      } catch {
        // fallback to file
      }
    }

    try {
      const filePath = getStorePath();
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        filePath,
        JSON.stringify({ orders: parsed.data.orders }, null, 2),
        'utf-8'
      );
      persisted = true;
    } catch {
      // read-only fs on Vercel
    }

    return NextResponse.json({
      success: true,
      persisted,
      count: parsed.data.orders.length,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi lưu lệnh điều' },
      { status: 500 }
    );
  }
}
