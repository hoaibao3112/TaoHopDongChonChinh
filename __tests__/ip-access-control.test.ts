import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  extractClientIp,
  extractGeoLabel,
  getRoleDisplayLabel,
  isSensitiveRole,
  isValidIpOrCidr,
  matchesIpOrCidr,
  normalizeIp,
  parseUserAgentSummary,
} from '@/lib/security/ipUtils';
import {
  __resetSecurityCachesForTests,
  __setSecurityConfigForTests,
  buildIpDirectory,
  evaluateIpAndSessionAccess,
  listRecentIpAccessLogs,
  recordIpAccessLog,
} from '@/lib/security/accessControl';
import {
  IP_PANEL_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  checkPassword,
  checkPasswordAsync,
  computePasswordVersion,
  signIpPanelToken,
  signSessionToken,
  verifyIpPanelSessionFromToken,
  verifySessionJwt,
} from '@/lib/auth';
import { getRolePasswords } from '@/lib/passwordStore';
import { proxy } from '@/proxy';

describe('IP Access Control — ipUtils & CIDR matching', () => {
  it('chuẩn hóa địa chỉ IPv4, IPv6-mapped IPv4 (::ffff:) và tách IP thực từ headers', () => {
    expect(normalizeIp('::ffff:14.241.10.22')).toBe('14.241.10.22');
    expect(normalizeIp('14.241.10.22:54321')).toBe('14.241.10.22');
    expect(normalizeIp('[2001:db8::1]:443')).toBe('2001:db8::1');

    const headers = new Headers({
      'x-vercel-forwarded-for': '113.161.88.19, 10.0.0.1',
      'x-forwarded-for': '172.16.0.5',
    });
    expect(extractClientIp(headers)).toBe('113.161.88.19');

    const fallbackHeaders = new Headers({
      'x-forwarded-for': '::ffff:27.72.100.5, 192.168.1.1',
    });
    expect(extractClientIp(fallbackHeaders)).toBe('27.72.100.5');
    expect(extractClientIp(new Headers())).toBe('unknown');
  });

  it('validate & khớp IP đơn và dải IPv4 CIDR (/16 .. /32) chính xác, chặn prefix quá rộng', () => {
    expect(isValidIpOrCidr('14.241.10.22')).toBe(true);
    expect(isValidIpOrCidr('14.241.10.0/24')).toBe(true);
    expect(isValidIpOrCidr('14.241.0.0/16')).toBe(true);
    expect(isValidIpOrCidr('0.0.0.0/0')).toBe(false);
    expect(isValidIpOrCidr('10.0.0.0/8')).toBe(false);
    expect(isValidIpOrCidr('999.1.1.1')).toBe(false);

    expect(matchesIpOrCidr('::ffff:14.241.10.99', '14.241.10.0/24')).toBe(true);
    expect(matchesIpOrCidr('14.241.11.99', '14.241.10.0/24')).toBe(false);
    expect(matchesIpOrCidr('14.241.10.99', '14.241.10.99')).toBe(true);
    expect(matchesIpOrCidr('unknown', '14.241.10.0/24')).toBe(false);
  });

  it('nhận diện thiết bị, vị trí Vercel và phân loại vai trò nhạy cảm', () => {
    expect(
      parseUserAgentSummary(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1 Zalo'
      )
    ).toBe('iPhone • Zalo');
    expect(
      parseUserAgentSummary(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'
      )
    ).toBe('Windows • Chrome');

    const geoHeaders = new Headers({
      'x-vercel-ip-city': 'Ho%20Chi%20Minh',
      'x-vercel-ip-country': 'VN',
    });
    expect(extractGeoLabel(geoHeaders)).toBe('Ho Chi Minh, VN');

    expect(isSensitiveRole('dangtai', 'admin')).toBe(true);
    expect(isSensitiveRole('payroll', 'admin')).toBe(true);
    expect(isSensitiveRole('contracts', 'contracts')).toBe(true);
    expect(isSensitiveRole('husk', 'husk')).toBe(false);
    expect(isSensitiveRole('chingoc', 'chingoc')).toBe(false);
    expect(getRoleDisplayLabel('dangtai')).toContain('Tài khoản Chính');
  });
});

describe('IP Access Control — Policy Evaluation, Logging & API Integration', () => {
  beforeEach(() => {
    __resetSecurityCachesForTests();
  });

  it('evaluateIpAndSessionAccess xử lý đúng 2 phạm vi SENSITIVE_ONLY vs ALL và đá phiên (jti / roleRevokedBefore)', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const sensitiveCfg = __setSecurityConfigForTests({
      blockScope: 'SENSITIVE_ONLY',
      blockedIps: [
        { ipOrCidr: '14.241.55.0/24', reason: 'IP lạ', blockedAt: '2026-12-24T00:00:00Z', blockedBy: '1.1.1.1' },
      ],
      revokedSessionIds: { 'jti-kicked': nowSec },
      roleRevokedBefore: { dangtai: nowSec - 10 },
    });

    // SENSITIVE_ONLY: IP bị chặn vẫn cho tổ trấu (husk) đi qua, nhưng chặn chonchinh (dangtai)
    expect(
      evaluateIpAndSessionAccess({
        ip: '14.241.55.88',
        config: sensitiveCfg,
        role: 'husk',
        roleKey: 'husk',
        jti: 'jti-ok',
        iat: nowSec,
      }).allowed
    ).toBe(true);

    expect(
      evaluateIpAndSessionAccess({
        ip: '14.241.55.88',
        config: sensitiveCfg,
        role: 'admin',
        roleKey: 'dangtai',
        jti: 'jti-ok',
        iat: nowSec,
      })
    ).toMatchObject({ allowed: false, reason: 'IP_BLOCKED' });

    // Đá theo jti cụ thể trên IP bình thường
    expect(
      evaluateIpAndSessionAccess({
        ip: '113.161.10.1',
        config: sensitiveCfg,
        role: 'admin',
        roleKey: 'dangtai',
        jti: 'jti-kicked',
        iat: nowSec,
      })
    ).toMatchObject({ allowed: false, reason: 'SESSION_REVOKED' });

    // Đá theo roleRevokedBefore chỉ đá các token cấp <= nowSec - 10 của dangtai, không đá token mới hơn hoặc payroll
    expect(
      evaluateIpAndSessionAccess({
        ip: '113.161.10.1',
        config: sensitiveCfg,
        role: 'admin',
        roleKey: 'dangtai',
        jti: 'jti-old-chonchinh',
        iat: nowSec - 20,
      })
    ).toMatchObject({ allowed: false, reason: 'SESSION_REVOKED' });

    expect(
      evaluateIpAndSessionAccess({
        ip: '113.161.10.1',
        config: sensitiveCfg,
        role: 'admin',
        roleKey: 'payroll',
        jti: 'jti-admin-safe',
        iat: nowSec - 20,
      }).allowed
    ).toBe(true);

    // ALL scope: chặn cả request chưa đăng nhập và tổ khác
    const allCfg = __setSecurityConfigForTests({
      blockScope: 'ALL',
      blockedIps: sensitiveCfg.blockedIps,
    });
    expect(evaluateIpAndSessionAccess({ ip: '14.241.55.88', config: allCfg })).toMatchObject({
      allowed: false,
      reason: 'IP_BLOCKED',
    });
  });

  it('POST /api/auth/login ghi nhật ký không lưu mật khẩu thô, phân biệt hoaibao vs chonchinh và chặn IP đúng phạm vi', async () => {
    const { POST: loginPost } = await import('@/app/api/auth/login/route');
    const passwords = await getRolePasswords();

    // 1. Sai mật khẩu -> 401 & log LOGIN_FAILED
    const failRes = await loginPost(
      new NextRequest('https://app.chonchinh.vn/api/auth/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '113.161.20.11',
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0',
        },
        body: JSON.stringify({ password: 'wrong-secret-password' }),
      })
    );
    expect(failRes.status).toBe(401);

    // 2. Đăng nhập thành công với chonchinh -> 200 & lưu log roleKey='dangtai'
    const okRes = await loginPost(
      new NextRequest('https://app.chonchinh.vn/api/auth/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '113.161.20.11',
          'x-vercel-ip-city': 'Long%20An',
          'x-vercel-ip-country': 'VN',
          'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1',
        },
        body: JSON.stringify({ password: passwords.dangtai }),
      })
    );
    expect(okRes.status).toBe(200);

    const logs = await listRecentIpAccessLogs(20);
    expect(logs[0]).toMatchObject({
      eventType: 'LOGIN_SUCCESS',
      ip: '113.161.20.11',
      geo: 'Long An, VN',
      roleKey: 'dangtai',
    });
    expect(logs[1].eventType).toBe('LOGIN_FAILED');
    // Tuyệt đối không chứa mật khẩu thô trong log
    expect(JSON.stringify(logs)).not.toContain('wrong-secret-password');
    expect(JSON.stringify(logs)).not.toContain(passwords.dangtai);

    // 3. Khi chặn IP 14.241.88.9 ở chế độ SENSITIVE_ONLY -> chonchinh bị 403, teamlua vẫn 200
    __setSecurityConfigForTests({
      blockScope: 'SENSITIVE_ONLY',
      blockedIps: [
        { ipOrCidr: '14.241.88.9', reason: 'Test', blockedAt: new Date().toISOString(), blockedBy: 'admin' },
      ],
    });

    const blockedChonchinh = await loginPost(
      new NextRequest('https://app.chonchinh.vn/api/auth/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '14.241.88.9',
        },
        body: JSON.stringify({ password: passwords.dangtai }),
      })
    );
    expect(blockedChonchinh.status).toBe(403);

    const allowedHusk = await loginPost(
      new NextRequest('https://app.chonchinh.vn/api/auth/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '14.241.88.9',
        },
        body: JSON.stringify({ password: passwords.husk }),
      })
    );
    expect(allowedHusk.status).toBe(200);
  });

  it('proxy đá phiên bị thu hồi (clear cookie) & chặn IP ở phạm vi ALL mà không tạo vòng lặp redirect tại /login', async () => {
    const token = signSessionToken('admin', 'pv1', 'dangtai');
    const payload = verifySessionJwt(token)!;

    __setSecurityConfigForTests({
      blockScope: 'ALL',
      blockedIps: [
        { ipOrCidr: '203.0.113.50', reason: 'Blocked', blockedAt: new Date().toISOString(), blockedBy: 'admin' },
      ],
      revokedSessionIds: { [payload.jti]: Math.floor(Date.now() / 1000) },
    });

    // Request từ IP sạch nhưng phiên jti đã bị đá -> redirect về /login?reason=session_revoked và xóa cookie
    const kickedPageRes = await proxy(
      new NextRequest('https://app.chonchinh.vn/nhap-say-tm', {
        headers: {
          'x-forwarded-for': '113.161.10.1',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
      })
    );
    expect(kickedPageRes.status).toBe(307);
    expect(kickedPageRes.headers.get('location')).toContain('/login?reason=session_revoked');
    expect(kickedPageRes.cookies.get(SESSION_COOKIE_NAME)?.value).toBe('');

    // Request API từ IP bị chặn ALL -> 403 JSON
    const blockedApiRes = await proxy(
      new NextRequest('https://app.chonchinh.vn/api/husk/monthly', {
        headers: { 'x-forwarded-for': '203.0.113.50' },
      })
    );
    expect(blockedApiRes.status).toBe(403);

    // Request trang /login từ IP bị chặn ALL -> trả NextResponse.next() (status 200) tránh ERR_TOO_MANY_REDIRECTS
    const loginPageRes = await proxy(
      new NextRequest('https://app.chonchinh.vn/login?reason=ip_blocked', {
        headers: { 'x-forwarded-for': '203.0.113.50' },
      })
    );
    expect(loginPageRes.status).toBe(200);
  });

  it('API /api/admin/security yêu cầu mở khóa bằng mật khẩu IP (kimloan123), lưu nhãn "IP của ai", chặn tự khóa Admin & đá phiên IP bị chặn', async () => {
    const { GET: secGet, POST: secPost } = await import('@/app/api/admin/security/route');
    const passwords = await getRolePasswords();

    const adminToken = signSessionToken(
      'admin',
      computePasswordVersion(passwords.payroll),
      'payroll'
    );
    const adminPayload = verifySessionJwt(adminToken)!;
    const chonchinhToken = signSessionToken(
      'admin',
      computePasswordVersion(passwords.dangtai),
      'dangtai'
    );
    const contractsToken = signSessionToken(
      'contracts',
      computePasswordVersion(passwords.contracts),
      'contracts'
    );
    const ipPanelToken = signIpPanelToken();
    const attackerToken = signSessionToken(
      'admin',
      computePasswordVersion(passwords.dangtai),
      'dangtai'
    );
    const attackerPayload = verifySessionJwt(attackerToken)!;

    // Role thường (contracts) bị chặn FORBIDDEN dù có hay không cookie IP
    const forbiddenRoleRes = await secGet(
      new NextRequest('https://app.chonchinh.vn/api/admin/security', {
        headers: {
          cookie: `${SESSION_COOKIE_NAME}=${contractsToken}; ${IP_PANEL_COOKIE_NAME}=${ipPanelToken}`,
        },
      })
    );
    expect(forbiddenRoleRes.status).toBe(403);
    const forbiddenRoleJson = await forbiddenRoleRes.json();
    expect(forbiddenRoleJson.code).toBe('FORBIDDEN');

    // hoaibao & chonchinh chưa nhập kimloan123 -> 403 IP_PANEL_LOCKED
    const lockedAdminRes = await secGet(
      new NextRequest('https://app.chonchinh.vn/api/admin/security', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
      })
    );
    expect(lockedAdminRes.status).toBe(403);
    expect((await lockedAdminRes.json()).code).toBe('IP_PANEL_LOCKED');

    const lockedChonchinhRes = await secGet(
      new NextRequest('https://app.chonchinh.vn/api/admin/security', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${chonchinhToken}` },
      })
    );
    expect(lockedChonchinhRes.status).toBe(403);
    expect((await lockedChonchinhRes.json()).code).toBe('IP_PANEL_LOCKED');

    // Ghi 1 log giả lập từ máy cần quản lý
    await recordIpAccessLog({
      eventType: 'LOGIN_SUCCESS',
      roleKey: 'dangtai',
      ip: '14.241.99.77',
      geo: 'Dong Thap, VN',
      device: 'Windows • Edge',
      path: '/api/auth/login',
      jti: attackerPayload.jti,
      userAgent: 'Edge',
    });

    // Admin đã mở khóa bằng mật khẩu IP -> đặt tên cho IP 14.241.99.77 ("Máy Cân Chị Ngọc CS1")
    const unlockedAdminCookies = `${SESSION_COOKIE_NAME}=${adminToken}; ${IP_PANEL_COOKIE_NAME}=${ipPanelToken}`;
    const labelRes = await secPost(
      new NextRequest('https://app.chonchinh.vn/api/admin/security', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '113.161.1.10',
          host: 'app.chonchinh.vn',
          origin: 'https://app.chonchinh.vn',
          cookie: unlockedAdminCookies,
        },
        body: JSON.stringify({
          action: 'label_ip',
          ip: '14.241.99.77',
          label: 'Máy Cân Chị Ngọc CS1',
        }),
      })
    );
    expect(labelRes.status).toBe(200);
    const labelJson = await labelRes.json();
    expect(labelJson.directory[0].label).toBe('Máy Cân Chị Ngọc CS1');
    expect(labelJson.directory[0].isLabeled).toBe(true);

    // Bảo vệ Admin: từ chối tự chặn chính IP Admin hiện tại
    const selfBlockRes = await secPost(
      new NextRequest('https://app.chonchinh.vn/api/admin/security', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '113.161.1.10',
          host: 'app.chonchinh.vn',
          origin: 'https://app.chonchinh.vn',
          cookie: unlockedAdminCookies,
        },
        body: JSON.stringify({
          action: 'block_ip',
          ipOrCidr: '113.161.1.10',
        }),
      })
    );
    expect(selfBlockRes.status).toBe(400);

    // Bảo vệ Admin: từ chối tự đá phiên của chính Admin
    const selfRevokeRes = await secPost(
      new NextRequest('https://app.chonchinh.vn/api/admin/security', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '113.161.1.10',
          host: 'app.chonchinh.vn',
          origin: 'https://app.chonchinh.vn',
          cookie: unlockedAdminCookies,
        },
        body: JSON.stringify({
          action: 'revoke_session',
          jti: adminPayload.jti,
        }),
      })
    );
    expect(selfRevokeRes.status).toBe(400);

    // Admin chặn IP 14.241.99.77 -> tự động thêm vào blockedIps VÀ đá luôn attackerPayload.jti
    const blockRes = await secPost(
      new NextRequest('https://app.chonchinh.vn/api/admin/security', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '113.161.1.10',
          host: 'app.chonchinh.vn',
          origin: 'https://app.chonchinh.vn',
          cookie: unlockedAdminCookies,
        },
        body: JSON.stringify({
          action: 'block_ip',
          ipOrCidr: '14.241.99.77',
          reason: 'Ngưng cấp quyền máy này',
        }),
      })
    );
    expect(blockRes.status).toBe(200);
    const blockJson = await blockRes.json();
    expect(blockJson.config.blockedIps).toHaveLength(1);
    expect(blockJson.config.revokedSessionIds[attackerPayload.jti]).toBeDefined();

    // buildIpDirectory cập nhật đúng trạng thái isBlocked
    const dir = buildIpDirectory(blockJson.recentLogs, blockJson.config, '113.161.1.10', adminPayload.jti);
    const targetRow = dir.find((d) => d.ip === '14.241.99.77')!;
    expect(targetRow.isBlocked).toBe(true);
    expect(targetRow.activeSessions).toHaveLength(0);
  });

  it('Mật khẩu riêng trang IP (kimloan123): unlock, login, cô lập quyền ip_viewer khỏi tab nghiệp vụ và khóa lại khi DELETE', async () => {
    const {
      GET: unlockGet,
      POST: unlockPost,
      DELETE: unlockDelete,
    } = await import('@/app/api/admin/security/unlock/route');
    const { POST: loginPost } = await import('@/app/api/auth/login/route');
    const { GET: secGet } = await import('@/app/api/admin/security/route');

    // 1. checkPassword & checkPasswordAsync nhận diện kimloan123 -> ip_viewer -> /quan-ly-ip
    expect(checkPassword('kimloan123')).toEqual({
      isAuthenticated: true,
      role: 'ip_viewer',
      roleKey: 'ip_viewer',
      redirectUrl: '/quan-ly-ip',
    });
    expect(await checkPasswordAsync('kimloan123')).toEqual({
      isAuthenticated: true,
      role: 'ip_viewer',
      roleKey: 'ip_viewer',
      redirectUrl: '/quan-ly-ip',
    });

    // 2. Đăng nhập qua /api/auth/login bằng kimloan123 -> set cả SESSION_COOKIE và IP_PANEL_COOKIE
    const loginRes = await loginPost(
      new NextRequest('https://app.chonchinh.vn/api/auth/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '113.161.44.55',
        },
        body: JSON.stringify({ password: 'kimloan123' }),
      })
    );
    expect(loginRes.status).toBe(200);
    const loginJson = await loginRes.json();
    expect(loginJson.role).toBe('ip_viewer');
    expect(loginJson.redirectUrl).toBe('/quan-ly-ip');
    const loginSessionCookie = loginRes.cookies.get(SESSION_COOKIE_NAME)?.value;
    const loginIpCookie = loginRes.cookies.get(IP_PANEL_COOKIE_NAME)?.value;
    expect(loginSessionCookie).toBeTruthy();
    expect(verifyIpPanelSessionFromToken(loginIpCookie).ok).toBe(true);

    // 3. /api/admin/security/unlock từ chối sai mật khẩu (401), mở khóa đúng bằng kimloan123 (200)
    const wrongUnlockRes = await unlockPost(
      new NextRequest('https://app.chonchinh.vn/api/admin/security/unlock', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '113.161.44.66',
          host: 'app.chonchinh.vn',
          origin: 'https://app.chonchinh.vn',
        },
        body: JSON.stringify({ password: 'sai-mat-khau' }),
      })
    );
    expect(wrongUnlockRes.status).toBe(401);

    const okUnlockRes = await unlockPost(
      new NextRequest('https://app.chonchinh.vn/api/admin/security/unlock', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '113.161.44.66',
          host: 'app.chonchinh.vn',
          origin: 'https://app.chonchinh.vn',
        },
        body: JSON.stringify({ password: 'kimloan123' }),
      })
    );
    expect(okUnlockRes.status).toBe(200);
    const unlockedSession = okUnlockRes.cookies.get(SESSION_COOKIE_NAME)?.value;
    const unlockedIpToken = okUnlockRes.cookies.get(IP_PANEL_COOKIE_NAME)?.value;
    expect(verifySessionJwt(unlockedSession!)?.role).toBe('ip_viewer');
    expect(verifyIpPanelSessionFromToken(unlockedIpToken).ok).toBe(true);

    // GET /api/admin/security/unlock xác nhận trạng thái đã mở khóa
    const statusOk = await unlockGet(
      new NextRequest('https://app.chonchinh.vn/api/admin/security/unlock', {
        headers: { cookie: `${IP_PANEL_COOKIE_NAME}=${unlockedIpToken}` },
      })
    );
    expect((await statusOk.json()).unlocked).toBe(true);

    // ip_viewer đã mở khóa -> GET /api/admin/security trả 200
    const ipViewerSecRes = await secGet(
      new NextRequest('https://app.chonchinh.vn/api/admin/security', {
        headers: {
          cookie: `${SESSION_COOKIE_NAME}=${unlockedSession}; ${IP_PANEL_COOKIE_NAME}=${unlockedIpToken}`,
        },
      })
    );
    expect(ipViewerSecRes.status).toBe(200);

    // 4. proxy.ts cô lập nghiêm ngặt ip_viewer khỏi toàn bộ tab/API nghiệp vụ và /admin-mat-khau
    const allowPage = await proxy(
      new NextRequest('https://app.chonchinh.vn/quan-ly-ip', {
        headers: {
          'x-forwarded-for': '113.161.44.66',
          cookie: `${SESSION_COOKIE_NAME}=${unlockedSession}`,
        },
      })
    );
    expect(allowPage.status).toBe(200);

    const denyAdminPage = await proxy(
      new NextRequest('https://app.chonchinh.vn/admin-mat-khau', {
        headers: {
          'x-forwarded-for': '113.161.44.66',
          cookie: `${SESSION_COOKIE_NAME}=${unlockedSession}`,
        },
      })
    );
    expect(denyAdminPage.status).toBe(307);
    expect(denyAdminPage.headers.get('location')).toContain('/quan-ly-ip');

    const denyHomePage = await proxy(
      new NextRequest('https://app.chonchinh.vn/', {
        headers: {
          'x-forwarded-for': '113.161.44.66',
          cookie: `${SESSION_COOKIE_NAME}=${unlockedSession}`,
        },
      })
    );
    expect(denyHomePage.status).toBe(307);
    expect(denyHomePage.headers.get('location')).toContain('/quan-ly-ip');

    const denyPasswordsApi = await proxy(
      new NextRequest('https://app.chonchinh.vn/api/admin/passwords', {
        headers: {
          'x-forwarded-for': '113.161.44.66',
          cookie: `${SESSION_COOKIE_NAME}=${unlockedSession}`,
        },
      })
    );
    expect(denyPasswordsApi.status).toBe(403);

    const allowSecurityApi = await proxy(
      new NextRequest('https://app.chonchinh.vn/api/admin/security', {
        headers: {
          'x-forwarded-for': '113.161.44.66',
          cookie: `${SESSION_COOKIE_NAME}=${unlockedSession}`,
        },
      })
    );
    expect(allowSecurityApi.status).toBe(200);

    // Chưa đăng nhập vẫn mở được gate /quan-ly-ip
    const unauthGateRes = await proxy(
      new NextRequest('https://app.chonchinh.vn/quan-ly-ip', {
        headers: { 'x-forwarded-for': '113.161.44.66' },
      })
    );
    expect(unauthGateRes.status).toBe(200);

    // 5. DELETE /api/admin/security/unlock xóa IP_PANEL_COOKIE_NAME để khóa lại
    const lockRes = await unlockDelete(
      new NextRequest('https://app.chonchinh.vn/api/admin/security/unlock', {
        method: 'DELETE',
        headers: {
          host: 'app.chonchinh.vn',
          origin: 'https://app.chonchinh.vn',
          cookie: `${IP_PANEL_COOKIE_NAME}=${unlockedIpToken}`,
        },
      })
    );
    expect(lockRes.status).toBe(200);
    expect(lockRes.cookies.get(IP_PANEL_COOKIE_NAME)?.value).toBe('');
  });
});
