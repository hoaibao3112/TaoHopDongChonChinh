import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  IP_PANEL_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  checkIpPanelPassword,
  clearIpPanelAuthCookie,
  computePasswordVersion,
  isSameOrigin,
  setAuthCookie,
  setIpPanelAuthCookie,
  verifyIpPanelSessionFromToken,
  verifySessionJwt,
} from '@/lib/auth';
import { checkRateLimitAsync } from '@/lib/security/rateLimit';
import {
  extractClientIp,
  extractGeoLabel,
  getRoleDisplayLabel,
  parseUserAgentSummary,
} from '@/lib/security/ipUtils';
import {
  evaluateIpAndSessionAccess,
  getSecurityConfig,
  recordIpAccessLog,
} from '@/lib/security/accessControl';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UNLOCK_MAX_ATTEMPTS = 10;
const UNLOCK_WINDOW_MS = 15 * 60 * 1000;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
};

const unlockSchema = z.object({
  password: z.string().min(1, 'Vui lòng nhập mật khẩu Quản lý IP'),
});

export async function GET(req: NextRequest) {
  const token = req.cookies.get(IP_PANEL_COOKIE_NAME)?.value;
  const auth = verifyIpPanelSessionFromToken(token);
  return NextResponse.json({ unlocked: auth.ok }, { headers: NO_STORE_HEADERS });
}

export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      { error: 'Yêu cầu không hợp lệ (CSRF check failed)' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const ip = extractClientIp(req);
  const geo = extractGeoLabel(req);
  const userAgent = req.headers.get('user-agent') || '';
  const device = parseUserAgentSummary(userAgent);

  try {
    const securityConfig = await getSecurityConfig();
    const sessionToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const jwtPayload = sessionToken ? verifySessionJwt(sessionToken) : null;

    if (jwtPayload && jwtPayload.role !== 'admin' && jwtPayload.role !== 'ip_viewer') {
      return NextResponse.json(
        { error: 'Tài khoản hiện tại không có quyền mở trang Quản lý IP. Vui lòng đăng xuất trước.' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const accessCheck = evaluateIpAndSessionAccess({
      ip,
      roleKey: jwtPayload?.rk || 'ip_viewer',
      role: jwtPayload?.role || 'ip_viewer',
      iat: jwtPayload?.iat,
      jti: jwtPayload?.jti,
      config: securityConfig,
    });
    if (!accessCheck.allowed) {
      return NextResponse.json(
        {
          error:
            accessCheck.reason === 'IP_BLOCKED'
              ? 'IP hiện tại đang bị chặn truy cập khu vực Quản lý IP.'
              : 'Phiên đăng nhập hiện tại đã bị thu hồi.',
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const rateLimit = await checkRateLimitAsync(
      ip,
      'ip_panel_unlock',
      UNLOCK_MAX_ATTEMPTS,
      UNLOCK_WINDOW_MS
    );
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Quá nhiều lần nhập sai mật khẩu IP. Vui lòng thử lại sau ${rateLimit.retryAfterSeconds} giây.`,
        },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            'Retry-After': String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Dữ liệu yêu cầu không hợp lệ' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const parsed = unlockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Vui lòng nhập mật khẩu Quản lý IP' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const passwordClean = parsed.data.password.trim();
    if (!checkIpPanelPassword(passwordClean)) {
      await recordIpAccessLog({
        eventType: 'LOGIN_FAILED',
        roleKey: 'ip_viewer',
        roleLabel: getRoleDisplayLabel('ip_viewer', 'ip_viewer'),
        ip,
        geo,
        device,
        path: '/api/admin/security/unlock',
        jti: jwtPayload?.jti || '',
        userAgent,
      });

      return NextResponse.json(
        {
          error: 'Mật khẩu mở Quản lý IP không đúng',
          remainingAttempts: rateLimit.remaining,
        },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const response = NextResponse.json(
      {
        success: true,
        unlocked: true,
        message: 'Đã mở khóa trang Quản lý IP',
      },
      { headers: NO_STORE_HEADERS }
    );

    setIpPanelAuthCookie(response, req);

    if (!jwtPayload) {
      const pwVersion = computePasswordVersion(passwordClean);
      const createdJwt = setAuthCookie(response, 'ip_viewer', req, pwVersion, 'ip_viewer');
      await recordIpAccessLog({
        eventType: 'LOGIN_SUCCESS',
        roleKey: 'ip_viewer',
        roleLabel: getRoleDisplayLabel('ip_viewer', 'ip_viewer'),
        ip,
        geo,
        device,
        path: '/api/admin/security/unlock',
        jti: createdJwt?.jti || '',
        userAgent,
      });
    }

    return response;
  } catch (err) {
    console.error('[API Admin Security Unlock Error]:', err);
    return NextResponse.json(
      { error: 'Không thể xác thực mật khẩu Quản lý IP' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      { error: 'Yêu cầu không hợp lệ (CSRF check failed)' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const response = NextResponse.json(
    { success: true, unlocked: false, message: 'Đã khóa lại mục Quản lý IP' },
    { headers: NO_STORE_HEADERS }
  );
  clearIpPanelAuthCookie(response, req);
  return response;
}
