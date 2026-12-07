import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  SESSION_COOKIE_NAME,
  computePasswordVersion,
  isSameOrigin,
  setAuthCookie,
  verifyAdminSessionFromToken,
} from '@/lib/auth';
import {
  DEFAULT_ROLE_PASSWORDS,
  ROLE_PASSWORD_METADATA,
  getRolePasswords,
  saveRolePasswords,
  ConfigurableRoleKey,
} from '@/lib/passwordStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
};

const putPasswordsSchema = z.object({
  resetAll: z.boolean().optional(),
  passwords: z
    .object({
      contracts: z.string().min(1).optional(),
      payroll: z.string().min(1).optional(),
      husk: z.string().min(1).optional(),
      baocao: z.string().min(1).optional(),
      dangtai: z.string().min(1).optional(),
      chingoc: z.string().min(1).optional(),
      kiemtra: z.string().min(1).optional(),
    })
    .optional(),
});

export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const auth = await verifyAdminSessionFromToken(token);
  if (!auth.ok) {
    return NextResponse.json(
      { error: 'Không có quyền truy cập trang quản lý mật khẩu (yêu cầu mật khẩu hoaibao hoặc admin)' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const passwords = await getRolePasswords();
    const items = ROLE_PASSWORD_METADATA.map((meta) => ({
      ...meta,
      password: passwords[meta.key] || meta.defaultPassword,
    }));

    return NextResponse.json({ success: true, items, passwords }, { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    console.error('[API Admin Passwords GET Error]:', err);
    return NextResponse.json(
      { error: 'Lỗi tải danh sách mật khẩu' },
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

  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const auth = await verifyAdminSessionFromToken(token);
  if (!auth.ok || !auth.role) {
    return NextResponse.json(
      { error: 'Không có quyền thay đổi mật khẩu (yêu cầu mật khẩu hoaibao hoặc admin)' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body: unknown = await req.json();
    const parsed = putPasswordsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Dữ liệu cập nhật mật khẩu không hợp lệ' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (parsed.data.resetAll) {
      const resetMap = await saveRolePasswords(DEFAULT_ROLE_PASSWORDS);
      const res = NextResponse.json(
        {
          success: true,
          message: 'Đã khôi phục toàn bộ mật khẩu về mặc định ban đầu!',
          passwords: resetMap,
        },
        { headers: NO_STORE_HEADERS }
      );
      if (auth.role === 'admin') {
        setAuthCookie(res, 'admin', req, computePasswordVersion(resetMap.payroll));
      }
      return res;
    }

    const updates: Partial<Record<ConfigurableRoleKey, string>> = parsed.data.passwords || {};
    const updated = await saveRolePasswords(updates);

    const res = NextResponse.json(
      {
        success: true,
        message: 'Đã cập nhật và lưu mật khẩu mới thành công! Người dùng đăng nhập lần sau sẽ phải nhập mật khẩu mới.',
        passwords: updated,
      },
      { headers: NO_STORE_HEADERS }
    );

    if (auth.role === 'admin') {
      setAuthCookie(res, 'admin', req, computePasswordVersion(updated.payroll));
    }

    return res;
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi cập nhật mật khẩu' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
}
