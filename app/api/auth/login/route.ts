import { NextRequest, NextResponse } from 'next/server';
import {
  checkPasswordAsync,
  computePasswordVersion,
  setAuthCookie,
  setIpPanelAuthCookie,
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
import { z } from 'zod';

const loginSchema = z.object({
  password: z.string().min(1, 'Vui lòng nhập mật khẩu'),
});

export const runtime = 'nodejs';

// ✅ Rate limit: Tối đa 10 lần thử / 15 phút / IP
const LOGIN_MAX_ATTEMPTS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 phút

export async function POST(request: NextRequest): Promise<NextResponse> {
  const ip = extractClientIp(request);
  const geo = extractGeoLabel(request);
  const userAgent = request.headers.get('user-agent') || '';
  const device = parseUserAgentSummary(userAgent);

  // ✅ Kiểm tra chặn IP toàn hệ thống trước khi cho phép đăng nhập
  const securityConfig = await getSecurityConfig();
  const preCheck = evaluateIpAndSessionAccess({ ip, config: securityConfig });
  if (!preCheck.allowed && preCheck.reason === 'IP_BLOCKED') {
    await recordIpAccessLog({
      eventType: 'LOGIN_BLOCKED',
      roleKey: '',
      roleLabel: 'Chặn theo IP',
      ip,
      geo,
      device,
      path: '/api/auth/login',
      jti: '',
      userAgent,
    });
    return NextResponse.json(
      {
        error:
          'Địa chỉ IP này hiện đang bị Quản trị viên tạm chặn truy cập. Vui lòng liên hệ Admin nếu cần mở lại.',
      },
      { status: 403 }
    );
  }

  // ✅ Bảo mật: Rate limiting phân tán (Upstash Redis -> fallback in-memory) chống brute-force
  const rateLimit = await checkRateLimitAsync(ip, 'login', LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS);

  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: `Quá nhiều lần thử đăng nhập. Vui lòng thử lại sau ${rateLimit.retryAfterSeconds} giây.`,
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(rateLimit.retryAfterSeconds),
          'X-RateLimit-Limit': String(LOGIN_MAX_ATTEMPTS),
          'X-RateLimit-Remaining': '0',
          'X-RateLimit-Reset': String(Math.ceil(rateLimit.resetAt / 1000)),
        },
      }
    );
  }

  try {
    const body: unknown = await request.json();
    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Dữ liệu yêu cầu không hợp lệ' },
        { status: 400 }
      );
    }

    const { password } = parsed.data;
    const authResult = await checkPasswordAsync(password);

    if (!authResult.isAuthenticated || !authResult.role) {
      await recordIpAccessLog({
        eventType: 'LOGIN_FAILED',
        roleKey: '',
        roleLabel: 'Sai mật khẩu',
        ip,
        geo,
        device,
        path: '/api/auth/login',
        jti: '',
        userAgent,
      });
      return NextResponse.json(
        { error: 'Mật khẩu không chính xác' },
        { status: 401 }
      );
    }

    // Kiểm tra chặn IP theo chế độ SENSITIVE_ONLY (siết các mật khẩu chính hoaibao/chonchinh/hopdong)
    const roleCheck = evaluateIpAndSessionAccess({
      ip,
      config: securityConfig,
      role: authResult.role,
      roleKey: authResult.roleKey,
    });
    if (!roleCheck.allowed && roleCheck.reason === 'IP_BLOCKED') {
      await recordIpAccessLog({
        eventType: 'LOGIN_BLOCKED',
        roleKey: authResult.roleKey || authResult.role,
        roleLabel: getRoleDisplayLabel(authResult.roleKey, authResult.role),
        ip,
        geo,
        device,
        path: '/api/auth/login',
        jti: '',
        userAgent,
      });
      return NextResponse.json(
        {
          error:
            'IP hiện tại đang bị chặn sử dụng mật khẩu chính/quản trị. Vui lòng dùng IP được phép hoặc liên hệ Admin.',
        },
        { status: 403 }
      );
    }

    const response = NextResponse.json(
      {
        success: true,
        message: 'Đăng nhập thành công',
        role: authResult.role,
        redirectUrl: authResult.redirectUrl,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
          Pragma: 'no-cache',
        },
      }
    );

    const pwVersion = computePasswordVersion(password.trim());
    const jwtPayload = setAuthCookie(
      response,
      authResult.role,
      request,
      pwVersion,
      authResult.roleKey
    );
    if (authResult.role === 'ip_viewer') {
      setIpPanelAuthCookie(response, request);
    }

    await recordIpAccessLog({
      eventType: 'LOGIN_SUCCESS',
      roleKey: authResult.roleKey || authResult.role,
      roleLabel: getRoleDisplayLabel(authResult.roleKey, authResult.role),
      ip,
      geo,
      device,
      path: '/api/auth/login',
      jti: jwtPayload?.jti || '',
      userAgent,
    });

    return response;
  } catch (err) {
    console.error('[API Login Error]:', err);
    return NextResponse.json(
      { error: 'Hệ thống gặp sự cố, vui lòng thử lại sau' },
      { status: 500 }
    );
  }
}
