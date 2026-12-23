import { NextRequest, NextResponse } from 'next/server';
import { isRequestAuthenticated, getRequestUserRole } from '@/lib/auth';

const PUBLIC_ROUTES = ['/login', '/api/auth/login'];

export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;

  // Bỏ qua các đường dẫn công khai (bao gồm gate riêng cho trang quản lý mật khẩu nếu chưa đăng nhập)
  if (
    PUBLIC_ROUTES.some((route) => pathname.startsWith(route)) ||
    (pathname === '/admin-mat-khau' && !isRequestAuthenticated(request))
  ) {
    return NextResponse.next();
  }

  // Bỏ qua static assets
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    pathname.includes('.')
  ) {
    return NextResponse.next();
  }

  // Kiểm tra xác thực JWT từ cookie HttpOnly
  const role = getRequestUserRole(request);
  if (!role) {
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
      pathname.startsWith('/api/admin') ||
      pathname.startsWith('/tinh-luong') ||
      pathname.startsWith('/nhap-say') ||
      pathname.startsWith('/nhap-say-cs1') ||
      pathname.startsWith('/chum-lo') ||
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

  // 4. Phân quyền Quản trị viên ('admin'): Toàn quyền truy cập tất cả phân hệ
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
