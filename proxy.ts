import { NextFetchEvent, NextRequest, NextResponse } from 'next/server';
import {
  clearAuthCookie,
  SESSION_COOKIE_NAME,
  verifySessionJwt,
} from '@/lib/auth';
import {
  extractClientIp,
  extractGeoLabel,
  getRoleDisplayLabel,
  parseUserAgentSummary,
} from '@/lib/security/ipUtils';
import {
  evaluateIpAndSessionAccess,
  getSecurityConfig,
  recordSessionHeartbeatDebounced,
} from '@/lib/security/accessControl';

const PUBLIC_ROUTES = ['/login', '/api/auth/login', '/tau', '/api/ship-checkin'];

function buildBlockedResponse(
  request: NextRequest,
  pathname: string,
  reason: 'IP_BLOCKED' | 'SESSION_REVOKED'
): NextResponse {
  if (pathname.startsWith('/api/')) {
    const res = NextResponse.json(
      {
        error:
          reason === 'IP_BLOCKED'
            ? 'Địa chỉ IP hiện tại đã bị Quản trị viên tạm chặn truy cập.'
            : 'Phiên đăng nhập đã bị Quản trị viên thu hồi từ xa. Vui lòng đăng nhập lại.',
      },
      { status: reason === 'IP_BLOCKED' ? 403 : 401 }
    );
    clearAuthCookie(res, request);
    return res;
  }

  const loginUrl = new URL('/login', request.url);
  loginUrl.searchParams.set(
    'reason',
    reason === 'IP_BLOCKED' ? 'ip_blocked' : 'session_revoked'
  );
  const res = NextResponse.redirect(loginUrl);
  clearAuthCookie(res, request);
  return res;
}

export async function proxy(
  request: NextRequest,
  event?: NextFetchEvent
): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  // Bỏ qua static assets
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    pathname.includes('.')
  ) {
    return NextResponse.next();
  }

  const ip = extractClientIp(request);
  const securityConfig = await getSecurityConfig();

  // Kiểm tra chặn IP ở phạm vi toàn website (trừ /login để tránh vòng lặp redirect; /api/auth/login sẽ trả 403)
  if (securityConfig.blockScope === 'ALL') {
    const globalCheck = evaluateIpAndSessionAccess({ ip, config: securityConfig });
    if (!globalCheck.allowed && globalCheck.reason === 'IP_BLOCKED') {
      if (pathname.startsWith('/login')) {
        return NextResponse.next();
      }
      return buildBlockedResponse(request, pathname, 'IP_BLOCKED');
    }
  }

  // Giải mã JWT từ cookie HttpOnly (nếu có)
  const rawToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const jwtPayload = rawToken ? verifySessionJwt(rawToken) : null;

  // Bỏ qua các đường dẫn công khai (bao gồm gate riêng cho /admin-mat-khau và /quan-ly-ip nếu chưa có phiên hợp lệ)
  if (
    PUBLIC_ROUTES.some((route) => pathname.startsWith(route)) ||
    ((pathname === '/admin-mat-khau' ||
      pathname === '/quan-ly-ip' ||
      pathname === '/api/admin/security/unlock') &&
      !jwtPayload)
  ) {
    return NextResponse.next();
  }

  if (!jwtPayload) {
    // Nếu là API route -> trả JSON 401
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Vui lòng đăng nhập để tiếp tục' },
        { status: 401 }
      );
    }

    // Nếu là trang web -> redirect đến /login
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(loginUrl);
  }

  const role = jwtPayload.role;
  const effectiveRoleKey = jwtPayload.rk || role;

  // Kiểm tra đá phiên từ xa (jti / roleRevokedBefore) & chặn IP theo vai trò nhạy cảm (SENSITIVE_ONLY)
  const sessionCheck = evaluateIpAndSessionAccess({
    ip,
    config: securityConfig,
    role,
    roleKey: effectiveRoleKey,
    jti: jwtPayload.jti,
    iat: jwtPayload.iat,
  });

  if (!sessionCheck.allowed && sessionCheck.reason) {
    return buildBlockedResponse(request, pathname, sessionCheck.reason);
  }

  // Ghi nhận IP & thiết bị hoạt động ở chế độ nền (debounce 2 phút theo phiên + IP)
  if (!pathname.startsWith('/api/admin/security')) {
    const userAgent = request.headers.get('user-agent') || '';
    const hbPromise = recordSessionHeartbeatDebounced({
      ip,
      geo: extractGeoLabel(request),
      device: parseUserAgentSummary(userAgent),
      userAgent,
      path: pathname,
      roleKey: effectiveRoleKey,
      roleLabel: getRoleDisplayLabel(effectiveRoleKey, role),
      jti: jwtPayload.jti,
    }).catch(() => {});

    if (event && typeof event.waitUntil === 'function') {
      event.waitUntil(hbPromise);
    }
  }

  // 1. Phân quyền cho Hoài Bảo ('payroll'): Chỉ vào Tính Lương Nông Sản (không vào Báo cáo chưa xay)
  if (role === 'payroll') {
    // Nếu cố vào trang chủ / hoặc các trang contracts hoặc bao-cao-chua-xay -> redirect về /tinh-luong
    if (
      pathname === '/' ||
      pathname.startsWith('/contracts') ||
      pathname.startsWith('/bao-cao-chua-xay') ||
      pathname.startsWith('/bao-cao-nhap-ngay') ||
      pathname.startsWith('/bao-cao-hop-dong') ||
      pathname.startsWith('/admin-mat-khau')
    ) {
      return NextResponse.redirect(new URL('/tinh-luong', request.url));
    }
  }

  // 2. Phân quyền cho Hợp Đồng ('contracts'): Chỉ vào Hợp đồng & Thống kê/Kiểm tra, chặn Admin mật khẩu & các phân hệ khác
  if (role === 'contracts') {
    if (
      pathname.startsWith('/admin-mat-khau') ||
      pathname.startsWith('/quan-ly-ip') ||
      pathname.startsWith('/api/admin') ||
      pathname.startsWith('/tinh-luong') ||
      pathname.startsWith('/nhap-say') ||
      pathname.startsWith('/nhap-say-cs1') ||
      pathname.startsWith('/chum-lo') ||
      pathname.startsWith('/lau-bong-dtm') ||
      pathname.startsWith('/api/lau-dtm') ||
      pathname.startsWith('/xuat-trau') ||
      pathname.startsWith('/bao-cao-chua-xay') ||
      pathname.startsWith('/bao-cao-nhap-ngay') ||
      pathname.startsWith('/dang-tai') ||
      pathname.startsWith('/dieu-phoi-pt')
    ) {
      return NextResponse.redirect(new URL('/tao-hop-dong', request.url));
    }
  }

  // 3. Phân quyền cho Đội Trấu ('husk') với mật khẩu teamlua: Vào Xuất Trấu (/xuat-trau) và Báo Cáo Xuất Trấu (/bao-cao-xuat-trau)
  if (role === 'husk') {
    if (
      !pathname.startsWith('/xuat-trau') &&
      !pathname.startsWith('/bao-cao-xuat-trau') &&
      !pathname.startsWith('/api/husk') &&
      !pathname.startsWith('/api/bao-cao-xuat-trau')
    ) {
      return NextResponse.redirect(new URL('/xuat-trau', request.url));
    }
  }

  // 4. Phân quyền cho Báo Cáo ('baocao') với mật khẩu baocao: Chỉ vào /bao-cao-chua-xay, /bao-cao-luc-xay, /bao-cao-xuat-trau, /thong-ke-lua, /nhap-phieu-can, /loc-file-lua, /bang-ke và /tru-hop-dong
  if (role === 'baocao') {
    if (
      !pathname.startsWith('/bao-cao-chua-xay') &&
      !pathname.startsWith('/bao-cao-luc-xay') &&
      !pathname.startsWith('/bao-cao-xuat-trau') &&
      !pathname.startsWith('/bao-cao-hop-dong') &&
      !pathname.startsWith('/bao-cao-tien-do') &&
      !pathname.startsWith('/ke-hoach-thu-mua') &&
      !pathname.startsWith('/thong-ke-lua') &&
      !pathname.startsWith('/nhap-phieu-can') &&
      !pathname.startsWith('/loc-file-lua') &&
      !pathname.startsWith('/bang-ke') &&
      !pathname.startsWith('/doi-chieu-phieu-lua') &&
      !pathname.startsWith('/tru-hop-dong') &&
      !pathname.startsWith('/api/')
    ) {
      return NextResponse.redirect(new URL('/bao-cao-chua-xay', request.url));
    }
  }

  // 5. Phân quyền cho Chị Ngọc ('chingoc') với mật khẩu chingoc: Vào /bao-cao-nhap-ngay, /bao-cao-xuat-trau, /bao-cao-hop-dong, /nhap-phieu-can, /loc-file-lua, /bang-ke và /tru-hop-dong
  if (role === 'chingoc') {
    if (
      !pathname.startsWith('/bao-cao-nhap-ngay') &&
      !pathname.startsWith('/bao-cao-xuat-trau') &&
      !pathname.startsWith('/bao-cao-hop-dong') &&
      !pathname.startsWith('/bao-cao-tien-do') &&
      !pathname.startsWith('/ke-hoach-thu-mua') &&
      !pathname.startsWith('/nhap-phieu-can') &&
      !pathname.startsWith('/loc-file-lua') &&
      !pathname.startsWith('/bang-ke') &&
      !pathname.startsWith('/doi-chieu-phieu-lua') &&
      !pathname.startsWith('/tru-hop-dong') &&
      !pathname.startsWith('/api/')
    ) {
      return NextResponse.redirect(new URL('/bao-cao-nhap-ngay', request.url));
    }
  }

  // 6. Phân quyền cho Phương Tiện & Hợp Đồng ('dangtai') với mật khẩu chonchinh: Toàn quyền truy cập (đây là mật khẩu chính)
  if (role === 'dangtai') {
    // dangtai = mật khẩu chính chonchinh, có quyền truy cập tất cả
    return NextResponse.next();
  }

  // 7. Phân quyền cho Kiểm Tra Lỗi Lúa ('kiemtra') với mật khẩu KIEMTRA: Vào /kiem-tra-lua, /doi-chieu-phieu-lua và /loc-file-lua
  if (role === 'kiemtra') {
    if (
      !pathname.startsWith('/kiem-tra-lua') &&
      !pathname.startsWith('/doi-chieu-phieu-lua') &&
      !pathname.startsWith('/loc-file-lua') &&
      !pathname.startsWith('/api/')
    ) {
      return NextResponse.redirect(new URL('/kiem-tra-lua', request.url));
    }
  }

  // 8. Phân quyền riêng cho Xem Quản Lý IP ('ip_viewer') với mật khẩu mở trang IP:
  // Chỉ được vào /quan-ly-ip, /api/admin/security(/unlock), /api/auth/logout; chặn mọi trang và API khác.
  if (role === 'ip_viewer') {
    const allowedApi =
      pathname === '/api/admin/security' ||
      pathname === '/api/admin/security/unlock' ||
      pathname === '/api/auth/logout';

    if (pathname.startsWith('/api/')) {
      if (!allowedApi) {
        return NextResponse.json(
          { error: 'Tài khoản Quản lý IP chỉ được phép truy cập khu vực IP' },
          { status: 403 }
        );
      }
      return NextResponse.next();
    }

    if (pathname !== '/quan-ly-ip' && !pathname.startsWith('/quan-ly-ip/')) {
      return NextResponse.redirect(new URL('/quan-ly-ip', request.url));
    }

    return NextResponse.next();
  }

  // 4. Phân quyền Quản trị viên ('admin'): Toàn quyền truy cập tất cả phân hệ
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
