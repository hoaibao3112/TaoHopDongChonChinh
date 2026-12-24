import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { getRolePasswords } from '@/lib/passwordStore';

export const SESSION_COOKIE_NAME = 'auth_contract_session';
export const ROLE_COOKIE_NAME = 'auth_user_role';
export const IP_PANEL_COOKIE_NAME = 'auth_ip_panel_session';
export const SESSION_COOKIE_MAX_AGE = 60 * 60 * 12; // 12 giờ

const JWT_ISSUER = 'chonchinh-internal';
const JWT_AUDIENCE = 'chonchinh-web';
const JWT_SUBJECT = 'session';
const IP_PANEL_SUBJECT = 'ip_panel';
const DEFAULT_IP_PANEL_PASSWORD = 'kimloan123';

export type UserRole =
  | 'payroll'
  | 'contracts'
  | 'admin'
  | 'husk'
  | 'baocao'
  | 'dangtai'
  | 'chingoc'
  | 'kiemtra'
  | 'ip_viewer';

const VALID_ROLES: readonly UserRole[] = [
  'payroll',
  'contracts',
  'admin',
  'husk',
  'baocao',
  'dangtai',
  'chingoc',
  'kiemtra',
  'ip_viewer',
] as const;

export interface AuthCheckResult {
  isAuthenticated: boolean;
  role?: UserRole;
  roleKey?: string;
  redirectUrl?: string;
}

export interface SessionJwtPayload {
  sub: string;
  role: UserRole;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
  jti: string;
  pv?: string;
  rk?: string;
}

export interface IpPanelJwtPayload {
  sub: string;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
  jti: string;
  pv: string;
}

/**
 * Lấy khóa bí mật 256-bit để ký JWT HS256.
 * Ưu tiên JWT_SECRET / SESSION_SECRET từ biến môi trường.
 */
function getJwtSigningKey(): Buffer {
  const explicitSecret = process.env.JWT_SECRET || process.env.SESSION_SECRET;
  const derivedEnv = [
    process.env.APP_PASSWORD,
    process.env.DATABASE_URL,
    process.env.DIRECT_URL,
    process.env.UPSTASH_REDIS_REST_TOKEN,
    process.env.GEMINI_API_KEY,
  ]
    .filter(Boolean)
    .join(':');

  const rawSecret =
    explicitSecret ||
    (derivedEnv ? `env-derived:${derivedEnv}` : null) ||
    (process.env.NODE_ENV !== 'production'
      ? 'chonchinh_dev_local_secret_not_for_production'
      : (() => {
          console.error('[AUTH CRITICAL] Thiếu JWT_SECRET/SESSION_SECRET trên môi trường production!');
          return 'emergency-ephemeral-missing-secret-set-JWT_SECRET';
        })());

  return createHash('sha256')
    .update(`chonchinh-jwt-hs256-v1:${rawSecret}`, 'utf8')
    .digest();
}

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64url');
}

function fromBase64Url(input: string): Buffer {
  return Buffer.from(input, 'base64url');
}

/**
 * Tạo dấu vân tay ngắn (không thể đảo ngược) của mật khẩu hiện tại để vô hiệu hóa phiên cũ khi đổi mật khẩu.
 */
export function computePasswordVersion(password: string): string {
  return createHmac('sha256', getJwtSigningKey())
    .update(`pw-ver:${password}`, 'utf8')
    .digest('hex')
    .slice(0, 16);
}

function signHs256Jwt(payload: object): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const encodedHeader = toBase64Url(JSON.stringify(header));
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signature = createHmac('sha256', getJwtSigningKey())
    .update(signingInput, 'utf8')
    .digest();

  return `${signingInput}.${toBase64Url(signature)}`;
}

function verifyHs256Jwt<
  T extends { iss?: unknown; aud?: unknown; sub?: unknown; iat?: unknown; exp?: unknown }
>(token: string, expectedSub: string): T | null {
  try {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [encodedHeader, encodedPayload, encodedSig] = parts;
    if (!encodedHeader || !encodedPayload || !encodedSig) return null;

    // 1. Kiểm tra Header chống tấn công alg=none hoặc đổi thuật toán
    const headerRaw = fromBase64Url(encodedHeader).toString('utf8');
    const header = JSON.parse(headerRaw) as { alg?: unknown; typ?: unknown };
    if (header.alg !== 'HS256' || header.typ !== 'JWT') return null;

    // 2. Kiểm tra chữ ký HMAC-SHA256 bằng timingSafeEqual
    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const expectedSig = createHmac('sha256', getJwtSigningKey())
      .update(signingInput, 'utf8')
      .digest();
    const actualSig = fromBase64Url(encodedSig);

    if (actualSig.length !== expectedSig.length) return null;
    if (!timingSafeEqual(actualSig, expectedSig)) return null;

    // 3. Kiểm tra Payload & các trường chuẩn JWT
    const payloadRaw = fromBase64Url(encodedPayload).toString('utf8');
    const payload = JSON.parse(payloadRaw) as Partial<T>;

    if (payload.iss !== JWT_ISSUER) return null;
    if (payload.aud !== JWT_AUDIENCE) return null;
    if (payload.sub !== expectedSub) return null;
    if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number') return null;

    const now = Math.floor(Date.now() / 1000);
    if (payload.exp <= now) return null;
    if (payload.iat > now + 60) return null; // Chặn token phát hành từ tương lai

    return payload as T;
  } catch {
    return null;
  }
}

/**
 * Tạo chuẩn JSON Web Token (JWT) ký bằng HMAC-SHA256 (HS256) với iat, exp, jti, iss, aud.
 */
export function signSessionToken(
  role: UserRole,
  passwordVersion?: string,
  roleKey?: string
): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionJwtPayload = {
    sub: JWT_SUBJECT,
    role,
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    iat: now,
    exp: now + SESSION_COOKIE_MAX_AGE,
    jti: randomBytes(16).toString('hex'),
    ...(passwordVersion ? { pv: passwordVersion } : {}),
    ...(roleKey ? { rk: roleKey } : {}),
  };

  return signHs256Jwt(payload);
}

/**
 * Xác thực JWT (HS256): kiểm tra cấu trúc 3 phần, header alg=HS256, chữ ký timing-safe, iss/aud/sub và hạn dùng exp.
 */
export function verifySessionJwt(token: string): SessionJwtPayload | null {
  const payload = verifyHs256Jwt<SessionJwtPayload>(token, JWT_SUBJECT);
  if (!payload) return null;
  if (!payload.role || !VALID_ROLES.includes(payload.role)) return null;
  return payload;
}

/**
 * Lấy mật khẩu mở trang Quản lý IP phía server (mặc định cấu hình hoặc biến môi trường IP_PANEL_PASSWORD).
 */
export function getExpectedIpPanelPassword(): string {
  return (process.env.IP_PANEL_PASSWORD || DEFAULT_IP_PANEL_PASSWORD).trim();
}

/**
 * Kiểm tra mật khẩu mở khóa trang Quản lý IP bằng so sánh timing-safe.
 */
export function checkIpPanelPassword(password: string): boolean {
  const clean = password.trim();
  const expected = getExpectedIpPanelPassword();
  if (!clean || !expected) return false;
  return safeEqual(clean, expected);
}

/**
 * Ký JWT riêng cho phiên mở khóa trang Quản lý IP.
 */
export function signIpPanelToken(): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: IpPanelJwtPayload = {
    sub: IP_PANEL_SUBJECT,
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    iat: now,
    exp: now + SESSION_COOKIE_MAX_AGE,
    jti: randomBytes(16).toString('hex'),
    pv: computePasswordVersion(getExpectedIpPanelPassword()),
  };
  return signHs256Jwt(payload);
}

/**
 * Giải mã & kiểm tra chữ ký JWT của cookie mở khóa trang IP.
 */
export function verifyIpPanelJwt(token: string): IpPanelJwtPayload | null {
  const payload = verifyHs256Jwt<IpPanelJwtPayload>(token, IP_PANEL_SUBJECT);
  if (!payload || typeof payload.pv !== 'string' || !payload.pv) return null;
  return payload;
}

/**
 * Xác thực cookie mở khóa trang IP có khớp mật khẩu hiện tại hay không.
 */
export function verifyIpPanelSessionFromToken(
  token: string | undefined | null
): { ok: boolean } {
  if (!token) return { ok: false };
  const payload = verifyIpPanelJwt(token);
  if (!payload) return { ok: false };
  const expectedPv = computePasswordVersion(getExpectedIpPanelPassword());
  return { ok: safeEqual(payload.pv, expectedPv) };
}

/**
 * Xác thực JWT và trả về vai trò UserRole (hoặc null nếu không hợp lệ / hết hạn).
 */
export function verifySessionToken(token: string): UserRole | null {
  const payload = verifySessionJwt(token);
  return payload ? payload.role : null;
}

/**
 * So sánh an toàn hai chuỗi chống timing attack
 */
function safeEqual(a: string, b: string): boolean {
  try {
    const aBuf = Buffer.from(a, 'utf8');
    const bBuf = Buffer.from(b, 'utf8');
    if (aBuf.length !== bBuf.length) return false;
    return timingSafeEqual(aBuf, bBuf);
  } catch {
    return false;
  }
}

/**
 * Kiểm tra mật khẩu phân quyền đồng bộ (dùng cho test tương thích ngược)
 */
export function checkPassword(password: string): AuthCheckResult {
  const clean = password.trim();

  if (safeEqual(clean, 'hoaibao')) {
    return { isAuthenticated: true, role: 'admin', roleKey: 'payroll', redirectUrl: '/' };
  }
  if (safeEqual(clean, 'baocao')) {
    return { isAuthenticated: true, role: 'baocao', roleKey: 'baocao', redirectUrl: '/bao-cao-chua-xay' };
  }
  if (safeEqual(clean, 'hopdong')) {
    return { isAuthenticated: true, role: 'contracts', roleKey: 'contracts', redirectUrl: '/' };
  }
  if (safeEqual(clean, 'teamlua')) {
    return { isAuthenticated: true, role: 'husk', roleKey: 'husk', redirectUrl: '/xuat-trau' };
  }
  if (safeEqual(clean, 'chonchinh')) {
    return { isAuthenticated: true, role: 'admin', roleKey: 'dangtai', redirectUrl: '/' };
  }
  if (safeEqual(clean, 'chingoc')) {
    return { isAuthenticated: true, role: 'chingoc', roleKey: 'chingoc', redirectUrl: '/bao-cao-nhap-ngay' };
  }
  if (safeEqual(clean, 'KIEMTRA')) {
    return { isAuthenticated: true, role: 'kiemtra', roleKey: 'kiemtra', redirectUrl: '/kiem-tra-lua' };
  }

  const adminPw = process.env.APP_PASSWORD;
  if (adminPw && safeEqual(clean, adminPw)) {
    return { isAuthenticated: true, role: 'admin', roleKey: 'env_admin', redirectUrl: '/' };
  }

  if (process.env.NODE_ENV !== 'production' && safeEqual(clean, 'matkhau123')) {
    return { isAuthenticated: true, role: 'admin', roleKey: 'dev_admin', redirectUrl: '/' };
  }

  if (checkIpPanelPassword(clean)) {
    return { isAuthenticated: true, role: 'ip_viewer', roleKey: 'ip_viewer', redirectUrl: '/quan-ly-ip' };
  }

  return { isAuthenticated: false };
}

/**
 * Kiểm tra mật khẩu phân quyền động (đọc từ DB / Redis / File JSON đã cấu hình ở trang Admin)
 */
export async function checkPasswordAsync(password: string): Promise<AuthCheckResult> {
  const clean = password.trim();
  if (!clean) return { isAuthenticated: false };

  const map = await getRolePasswords();

  if (safeEqual(clean, map.payroll)) {
    return { isAuthenticated: true, role: 'admin', roleKey: 'payroll', redirectUrl: '/' };
  }
  if (safeEqual(clean, map.baocao)) {
    return { isAuthenticated: true, role: 'baocao', roleKey: 'baocao', redirectUrl: '/bao-cao-chua-xay' };
  }
  if (safeEqual(clean, map.contracts)) {
    return { isAuthenticated: true, role: 'contracts', roleKey: 'contracts', redirectUrl: '/' };
  }
  if (safeEqual(clean, map.husk)) {
    return { isAuthenticated: true, role: 'husk', roleKey: 'husk', redirectUrl: '/xuat-trau' };
  }
  if (safeEqual(clean, map.dangtai)) {
    return { isAuthenticated: true, role: 'admin', roleKey: 'dangtai', redirectUrl: '/' };
  }
  if (safeEqual(clean, map.chingoc)) {
    return { isAuthenticated: true, role: 'chingoc', roleKey: 'chingoc', redirectUrl: '/bao-cao-nhap-ngay' };
  }
  if (safeEqual(clean, map.kiemtra)) {
    return { isAuthenticated: true, role: 'kiemtra', roleKey: 'kiemtra', redirectUrl: '/kiem-tra-lua' };
  }

  const adminPw = process.env.APP_PASSWORD;
  if (adminPw && safeEqual(clean, adminPw)) {
    return { isAuthenticated: true, role: 'admin', roleKey: 'env_admin', redirectUrl: '/' };
  }

  if (process.env.NODE_ENV !== 'production' && safeEqual(clean, 'matkhau123')) {
    return { isAuthenticated: true, role: 'admin', roleKey: 'dev_admin', redirectUrl: '/' };
  }

  if (checkIpPanelPassword(clean)) {
    return { isAuthenticated: true, role: 'ip_viewer', roleKey: 'ip_viewer', redirectUrl: '/quan-ly-ip' };
  }

  return { isAuthenticated: false };
}

/**
 * Xác định có bật cờ Secure (chỉ gửi cookie qua HTTPS) hay không.
 * Luôn bật trên HTTPS / production domain; chỉ tắt trên localhost HTTP để dev thử nghiệm.
 */
export function shouldUseSecureCookie(request?: NextRequest): boolean {
  if (process.env.FORCE_HTTPS_COOKIES === 'true') return true;
  if (request) {
    const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
    if (forwardedProto === 'https' || request.nextUrl.protocol === 'https:') {
      return true;
    }
    const host = (request.headers.get('host') || request.nextUrl.hostname || '').toLowerCase();
    const isLocal =
      host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('[::1]');
    if (process.env.NODE_ENV === 'production' && !isLocal) {
      return true;
    }
    return false;
  }
  return process.env.NODE_ENV === 'production';
}

/**
 * Thiết lập cookie phiên đăng nhập HttpOnly + Secure (HTTPS) + SameSite=Lax chứa JWT đã ký HS256
 */
export function setAuthCookie(
  response: NextResponse,
  role: UserRole = 'admin',
  request?: NextRequest,
  passwordVersion?: string,
  roleKey?: string
): SessionJwtPayload | null {
  const signedJwt = signSessionToken(role, passwordVersion, roleKey);
  const isSecure = shouldUseSecureCookie(request);

  response.cookies.set(SESSION_COOKIE_NAME, signedJwt, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'lax',
    maxAge: SESSION_COOKIE_MAX_AGE,
    path: '/',
  });

  // Cookie vai trò chỉ dùng để hiển thị menu UI phía client; server KHÔNG bao giờ tin cookie này để phân quyền
  response.cookies.set(ROLE_COOKIE_NAME, role, {
    httpOnly: false,
    secure: isSecure,
    sameSite: 'lax',
    maxAge: SESSION_COOKIE_MAX_AGE,
    path: '/',
  });

  return verifySessionJwt(signedJwt);
}

/**
 * Thiết lập cookie mở khóa trang Quản lý IP (HttpOnly + Secure + SameSite=Lax).
 */
export function setIpPanelAuthCookie(response: NextResponse, request?: NextRequest): void {
  const signedJwt = signIpPanelToken();
  const isSecure = shouldUseSecureCookie(request);

  response.cookies.set(IP_PANEL_COOKIE_NAME, signedJwt, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'lax',
    maxAge: SESSION_COOKIE_MAX_AGE,
    path: '/',
  });
}

/**
 * Xóa cookie mở khóa trang Quản lý IP.
 */
export function clearIpPanelAuthCookie(response: NextResponse, request?: NextRequest): void {
  const isSecure = shouldUseSecureCookie(request);

  response.cookies.set(IP_PANEL_COOKIE_NAME, '', {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'lax',
    maxAge: 0,
    path: '/',
    expires: new Date(0),
  });
  response.cookies.delete(IP_PANEL_COOKIE_NAME);
}

/**
 * Xóa cookie phiên khi đăng xuất
 */
export function clearAuthCookie(response: NextResponse, request?: NextRequest): void {
  const isSecure = shouldUseSecureCookie(request);

  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'lax',
    maxAge: 0,
    path: '/',
    expires: new Date(0),
  });
  response.cookies.set(ROLE_COOKIE_NAME, '', {
    httpOnly: false,
    secure: isSecure,
    sameSite: 'lax',
    maxAge: 0,
    path: '/',
    expires: new Date(0),
  });
  response.cookies.delete(SESSION_COOKIE_NAME);
  response.cookies.delete(ROLE_COOKIE_NAME);
  clearIpPanelAuthCookie(response, request);
}

/**
 * Kiểm tra xem request có JWT hợp lệ trong cookie HttpOnly hay không.
 */
export function isRequestAuthenticated(request: NextRequest): boolean {
  const cookie = request.cookies.get(SESSION_COOKIE_NAME);
  if (!cookie?.value) return false;
  return verifySessionToken(cookie.value) !== null;
}

/**
 * Lấy vai trò của người dùng CHỈ từ JWT đã được xác thực chữ ký trong cookie HttpOnly.
 * Tuyệt đối không tin cookie ROLE_COOKIE_NAME từ client và không fallback về 'admin'.
 */
export function getRequestUserRole(request: NextRequest): UserRole | null {
  const sessionCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionCookie) return null;
  return verifySessionToken(sessionCookie);
}

/**
 * Kiểm tra phiên trong Server Components bằng JWT HttpOnly
 */
export async function isServerComponentAuthenticated(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return false;
  return verifySessionToken(token) !== null;
}

/**
 * Lấy vai trò người dùng trong Server Components CHỈ từ JWT đã xác thực chữ ký
 */
export async function getServerComponentUserRole(): Promise<UserRole | null> {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionCookie) return null;
  return verifySessionToken(sessionCookie);
}

/**
 * Kiểm tra yêu cầu cùng nguồn (Same-Origin CSRF check)
 */
export function isSameOrigin(req: NextRequest): boolean {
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

/**
 * Xác thực quyền Admin (dành riêng cho trang Quản lý mật khẩu / Chuyển quyền):
 * Bắt buộc JWT role === 'admin' VÀ token phải có passwordVersion khớp với mật khẩu admin/hoaibao hoặc APP_PASSWORD.
 */
export async function verifyAdminSessionFromToken(
  token: string | undefined | null
): Promise<{ ok: boolean; role?: UserRole }> {
  if (!token) return { ok: false };
  const payload = verifySessionJwt(token);
  if (!payload || payload.role !== 'admin' || !payload.pv) {
    return { ok: false };
  }

  const currentMap = await getRolePasswords();
  const adminEnv = process.env.APP_PASSWORD;
  const isEnvAdmin = Boolean(adminEnv && payload.pv === computePasswordVersion(adminEnv));
  const isDevAdmin =
    process.env.NODE_ENV !== 'production' && payload.pv === computePasswordVersion('matkhau123');
  const isPayrollAdmin = payload.pv === computePasswordVersion(currentMap.payroll);
  if (!isEnvAdmin && !isDevAdmin && !isPayrollAdmin) {
    return { ok: false };
  }

  return { ok: true, role: payload.role };
}

/**
 * Helper kiểm tra đăng nhập + phân quyền role (+ tùy chọn kiểm tra CSRF Same-Origin) cho API Routes.
 */
export function requireAuthRoles(
  req: NextRequest,
  allowedRoles?: readonly UserRole[],
  options?: { checkCsrf?: boolean; headers?: Record<string, string> }
): { ok: true; role: UserRole } | { ok: false; response: NextResponse } {
  const hdrs = options?.headers;
  if (options?.checkCsrf && !isSameOrigin(req)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Yêu cầu không hợp lệ (CSRF check failed)' },
        { status: 403, ...(hdrs ? { headers: hdrs } : {}) }
      ),
    };
  }

  const role = getRequestUserRole(req);
  if (!role) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Chưa xác thực phiên đăng nhập' },
        { status: 401, ...(hdrs ? { headers: hdrs } : {}) }
      ),
    };
  }

  if (allowedRoles && !allowedRoles.includes(role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Tài khoản hiện tại không có quyền thực hiện thao tác này' },
        { status: 403, ...(hdrs ? { headers: hdrs } : {}) }
      ),
    };
  }

  return { ok: true, role };
}
