import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  IP_PANEL_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  type SessionJwtPayload,
  isSameOrigin,
  verifyIpPanelSessionFromToken,
  verifySessionJwt,
} from '@/lib/auth';
import {
  extractClientIp,
  extractGeoLabel,
  getRoleDisplayLabel,
  isValidIpOrCidr,
  matchesIpOrCidr,
  normalizeIp,
  parseUserAgentSummary,
} from '@/lib/security/ipUtils';
import {
  buildIpDirectory,
  getSecurityConfig,
  listRecentIpAccessLogs,
  recordIpAccessLog,
  saveSecurityConfig,
} from '@/lib/security/accessControl';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
};

const securityActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('set_scope'),
    blockScope: z.enum(['ALL', 'SENSITIVE_ONLY']),
  }),
  z.object({
    action: z.literal('label_ip'),
    ip: z.string().min(1).max(64),
    label: z.string().trim().min(1, 'Vui lòng nhập tên gợi nhớ cho IP').max(100),
  }),
  z.object({
    action: z.literal('remove_label'),
    ip: z.string().min(1).max(64),
  }),
  z.object({
    action: z.literal('block_ip'),
    ipOrCidr: z.string().min(1).max(64),
    reason: z.string().max(200).optional(),
  }),
  z.object({
    action: z.literal('unblock_ip'),
    ipOrCidr: z.string().min(1).max(64),
  }),
  z.object({
    action: z.literal('revoke_session'),
    jti: z.string().min(1).max(100),
  }),
  z.object({
    action: z.literal('revoke_role'),
    roleKey: z.enum([
      'payroll',
      'dangtai',
      'contracts',
      'husk',
      'baocao',
      'chingoc',
      'kiemtra',
    ]),
  }),
]);

async function buildSnapshotResponse(
  req: NextRequest,
  extra?: Record<string, unknown>,
  status = 200
) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const payload = token ? verifySessionJwt(token) : null;
  const currentIp = extractClientIp(req);
  const currentJti = payload?.jti || '';
  const [config, recentLogs] = await Promise.all([
    getSecurityConfig({ bypassCache: true }),
    listRecentIpAccessLogs(200),
  ]);
  const directory = buildIpDirectory(recentLogs, config, currentIp, currentJti);

  return NextResponse.json(
    {
      success: true,
      currentIp,
      currentJti,
      config,
      directory,
      recentLogs,
      ...extra,
    },
    { status, headers: NO_STORE_HEADERS }
  );
}

type IpPanelAccessResult =
  | { ok: true; payload: SessionJwtPayload }
  | { ok: false; status: 403; code: 'FORBIDDEN' | 'IP_PANEL_LOCKED'; error: string };

function verifyIpPanelAccess(req: NextRequest): IpPanelAccessResult {
  const sessionToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const payload = sessionToken ? verifySessionJwt(sessionToken) : null;
  if (!payload || (payload.role !== 'admin' && payload.role !== 'ip_viewer')) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      error: 'Không có quyền truy cập khu vực quản lý IP',
    };
  }

  const ipPanelToken = req.cookies.get(IP_PANEL_COOKIE_NAME)?.value;
  const ipPanelAuth = verifyIpPanelSessionFromToken(ipPanelToken);
  if (!ipPanelAuth.ok) {
    return {
      ok: false,
      status: 403,
      code: 'IP_PANEL_LOCKED',
      error: 'Vui lòng nhập mật khẩu Quản lý IP để xem và thao tác',
    };
  }

  return { ok: true, payload };
}

export async function GET(req: NextRequest) {
  const access = verifyIpPanelAccess(req);
  if (!access.ok) {
    return NextResponse.json(
      { error: access.error, code: access.code },
      { status: access.status, headers: NO_STORE_HEADERS }
    );
  }

  try {
    return await buildSnapshotResponse(req);
  } catch (err) {
    console.error('[API Admin Security GET Error]:', err);
    return NextResponse.json(
      { error: 'Không thể tải dữ liệu bảo mật IP' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      { error: 'Yêu cầu không hợp lệ (CSRF check failed)' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const access = verifyIpPanelAccess(req);
  if (!access.ok) {
    return NextResponse.json(
      { error: access.error, code: access.code },
      { status: access.status, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body: unknown = await req.json();
    const parsed = securityActionSchema.safeParse(body);
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message || 'Dữ liệu yêu cầu không hợp lệ';
      return NextResponse.json(
        { error: msg },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const data = parsed.data;
    const currentIp = extractClientIp(req);
    const currentJti = access.payload.jti || '';
    const nowSec = Math.floor(Date.now() / 1000);
    const nowIso = new Date().toISOString();

    if (data.action === 'set_scope') {
      await saveSecurityConfig((cur) => ({
        ...cur,
        blockScope: data.blockScope,
      }));
      return await buildSnapshotResponse(req, {
        message:
          data.blockScope === 'ALL'
            ? 'Đã bật chế độ chặn IP trên toàn bộ website.'
            : 'Đã chuyển sang chỉ siết IP chặn ở các mật khẩu chính (hoaibao, chonchinh, hopdong).',
      });
    }

    if (data.action === 'label_ip') {
      const cleanIp = normalizeIp(data.ip);
      if (!isValidIpOrCidr(cleanIp)) {
        return NextResponse.json(
          { error: 'Địa chỉ IP hoặc dải CIDR không hợp lệ (hỗ trợ IP lẻ hoặc dải /16 đến /32).' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const cleanLabel = data.label.normalize('NFC').trim();
      await saveSecurityConfig((cur) => ({
        ...cur,
        labeledIps: [
          { ip: cleanIp, label: cleanLabel, updatedAt: nowIso },
          ...cur.labeledIps.filter((l) => l.ip !== cleanIp),
        ],
      }));
      return await buildSnapshotResponse(req, {
        message: `Đã lưu tên "${cleanLabel}" cho IP ${cleanIp}.`,
      });
    }

    if (data.action === 'remove_label') {
      const cleanIp = normalizeIp(data.ip);
      await saveSecurityConfig((cur) => ({
        ...cur,
        labeledIps: cur.labeledIps.filter((l) => l.ip !== cleanIp),
      }));
      return await buildSnapshotResponse(req, {
        message: `Đã xóa nhãn của IP ${cleanIp}.`,
      });
    }

    if (data.action === 'block_ip') {
      const cleanRule = normalizeIp(data.ipOrCidr);
      if (!isValidIpOrCidr(cleanRule)) {
        return NextResponse.json(
          { error: 'IP hoặc dải CIDR không hợp lệ (VD đúng: 14.241.10.22 hoặc 14.241.10.0/24).' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      if (currentIp !== 'unknown' && matchesIpOrCidr(currentIp, cleanRule)) {
        return NextResponse.json(
          {
            error: `Không thể tự chặn chính IP Admin hiện tại của bạn (${currentIp}) để tránh tự khóa mình khỏi trang quản trị.`,
          },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const reason = (data.reason || '').normalize('NFC').trim();
      const recentLogs = await listRecentIpAccessLogs(200);
      const jtisOnIp = Array.from(
        new Set(
          recentLogs
            .filter((l) => l.jti && l.jti !== currentJti && matchesIpOrCidr(l.ip, cleanRule))
            .map((l) => l.jti)
        )
      );

      await saveSecurityConfig((cur) => {
        const nextRevoked = { ...cur.revokedSessionIds };
        for (const j of jtisOnIp) {
          nextRevoked[j] = nowSec;
        }
        return {
          ...cur,
          blockedIps: [
            {
              ipOrCidr: cleanRule,
              reason,
              blockedAt: nowIso,
              blockedBy: currentIp,
            },
            ...cur.blockedIps.filter((b) => b.ipOrCidr !== cleanRule),
          ],
          revokedSessionIds: nextRevoked,
        };
      });

      return await buildSnapshotResponse(req, {
        message: `Đã chặn IP ${cleanRule}${jtisOnIp.length > 0 ? ` và đá ${jtisOnIp.length} phiên đang mở` : ''}.`,
      });
    }

    if (data.action === 'unblock_ip') {
      const cleanRule = normalizeIp(data.ipOrCidr);
      await saveSecurityConfig((cur) => ({
        ...cur,
        blockedIps: cur.blockedIps.filter((b) => b.ipOrCidr !== cleanRule),
      }));
      return await buildSnapshotResponse(req, {
        message: `Đã gỡ chặn cho IP ${cleanRule}.`,
      });
    }

    if (data.action === 'revoke_session') {
      if (currentJti && data.jti === currentJti) {
        return NextResponse.json(
          { error: 'Không thể tự đá phiên Admin hiện tại của chính bạn.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const recentLogs = await listRecentIpAccessLogs(200);
      const matchedLog = recentLogs.find((l) => l.jti === data.jti);

      await saveSecurityConfig((cur) => ({
        ...cur,
        revokedSessionIds: {
          ...cur.revokedSessionIds,
          [data.jti]: nowSec,
        },
      }));

      await recordIpAccessLog({
        eventType: 'SESSION_REVOKED',
        roleKey: matchedLog?.roleKey || '',
        roleLabel: matchedLog?.roleLabel || 'Thu hồi phiên',
        ip: matchedLog?.ip || currentIp,
        geo: matchedLog?.geo || extractGeoLabel(req),
        device: matchedLog?.device || parseUserAgentSummary(req.headers.get('user-agent')),
        path: '/api/admin/security',
        jti: data.jti,
        userAgent: `Admin (${currentIp}) đá phiên từ xa`,
      });

      return await buildSnapshotResponse(req, {
        message: 'Đã thu hồi (đá) phiên đăng nhập thành công. Máy đó sẽ bị thoát về màn hình đăng nhập ở lần tải trang/API tiếp theo.',
      });
    }

    if (data.action === 'revoke_role') {
      if (data.roleKey === 'payroll') {
        return NextResponse.json(
          {
            error:
              'Không hỗ trợ đá hàng loạt chính quyền hoaibao đang đăng nhập. Hãy đá từng phiên máy lạ ở danh sách hoặc đổi mật khẩu.',
          },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      await saveSecurityConfig((cur) => ({
        ...cur,
        roleRevokedBefore: {
          ...cur.roleRevokedBefore,
          [data.roleKey]: nowSec,
        },
      }));

      const roleDisplay = getRoleDisplayLabel(data.roleKey, data.roleKey);
      await recordIpAccessLog({
        eventType: 'SESSION_REVOKED',
        roleKey: data.roleKey,
        roleLabel: roleDisplay,
        ip: currentIp,
        geo: extractGeoLabel(req),
        device: parseUserAgentSummary(req.headers.get('user-agent')),
        path: '/api/admin/security',
        jti: '',
        userAgent: `Admin đá toàn bộ phiên quyền ${data.roleKey}`,
      });

      return await buildSnapshotResponse(req, {
        message: `Đã đá toàn bộ các máy đang đăng nhập bằng "${roleDisplay}". Mọi máy dùng mật khẩu này sẽ phải đăng nhập lại.`,
      });
    }

    return NextResponse.json(
      { error: 'Thao tác không được hỗ trợ' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[API Admin Security POST Error]:', err);
    return NextResponse.json(
      { error: 'Lỗi xử lý thao tác bảo mật IP' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
