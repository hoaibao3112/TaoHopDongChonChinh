export type IpRestrictionScope = 'ALL' | 'SENSITIVE_ONLY';

const ROLE_KEY_LABELS: Record<string, string> = {
  payroll: 'Quản trị Admin (Toàn quyền)',
  dangtai: 'Tài khoản Chính (Dùng chung)',
  contracts: 'Tổ Hợp Đồng',
  husk: 'Tổ Xuất Trấu (Xe & Ghe)',
  baocao: 'Tổ Báo Cáo',
  chingoc: 'Tài khoản Chị Ngọc',
  kiemtra: 'Tổ Kiểm Tra Lúa',
  ip_viewer: 'Xem Quản Lý IP',
  env_admin: 'Quản trị hệ thống (ENV)',
  dev_admin: 'Quản trị Dev',
  admin: 'Quản trị (admin)',
};

const SENSITIVE_ROLE_KEYS = new Set([
  'payroll',
  'dangtai',
  'contracts',
  'ip_viewer',
  'env_admin',
  'dev_admin',
  'admin',
]);

const SENSITIVE_ROLES = new Set(['admin', 'payroll', 'contracts', 'dangtai', 'ip_viewer']);

export interface HeaderReadable {
  get: (key: string) => string | null;
}

/**
 * Chuẩn hóa chuỗi địa chỉ IP (loại tiền tố IPv6-mapped IPv4 `::ffff:`, bỏ ngoặc/port).
 */
export function normalizeIp(raw: string | null | undefined): string {
  if (!raw) return '';
  let ip = raw.trim();
  if (!ip) return '';

  // Bỏ ngoặc IPv6 có kèm port: [2001:db8::1]:443
  const bracketMatch = ip.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketMatch) {
    ip = bracketMatch[1];
  } else {
    // IPv4 kèm port: 14.241.10.22:12345 (chỉ có 1 dấu ':' và có dấu '.')
    const colonCount = (ip.match(/:/g) || []).length;
    if (colonCount === 1 && ip.includes('.')) {
      ip = ip.split(':')[0];
    }
  }

  // IPv4-mapped IPv6 từ Node/Windows localhost: ::ffff:127.0.0.1
  if (ip.toLowerCase().startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (isValidIpv4(mapped)) {
      return mapped;
    }
  }

  return ip.toLowerCase();
}

/**
 * Trích xuất IP thực của client từ header Vercel / Proxy.
 */
export function extractClientIp(source: { headers: HeaderReadable } | HeaderReadable): string {
  const headers = 'headers' in source ? source.headers : source;
  const vercelFwd = headers.get('x-vercel-forwarded-for');
  if (vercelFwd) {
    const first = normalizeIp(vercelFwd.split(',')[0]);
    if (first) return first;
  }

  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = normalizeIp(forwarded.split(',')[0]);
    if (first) return first;
  }

  const cfIp = normalizeIp(headers.get('cf-connecting-ip'));
  if (cfIp) return cfIp;

  const realIp = normalizeIp(headers.get('x-real-ip'));
  if (realIp) return realIp;

  return 'unknown';
}

function safeDecodeGeo(raw: string | null): string {
  if (!raw) return '';
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

/**
 * Đọc khu vực ước lượng từ header Vercel (`x-vercel-ip-city`, `x-vercel-ip-country`).
 */
export function extractGeoLabel(source: { headers: HeaderReadable } | HeaderReadable): string {
  const headers = 'headers' in source ? source.headers : source;
  const city = safeDecodeGeo(headers.get('x-vercel-ip-city'));
  const country = safeDecodeGeo(headers.get('x-vercel-ip-country'));
  if (city && country) return `${city}, ${country}`;
  return city || country || '';
}

/**
 * Rút gọn User-Agent thành nhãn thiết bị + trình duyệt dễ đọc.
 */
export function parseUserAgentSummary(userAgent: string | null | undefined): string {
  const ua = (userAgent || '').trim();
  if (!ua) return 'Không rõ thiết bị';

  let os = 'Thiết bị khác';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = '';
  if (/Zalo/i.test(ua)) browser = 'Zalo';
  else if (/Edg(?:A|iOS)?\//i.test(ua)) browser = 'Edge';
  else if (/CriOS|Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/FxiOS|Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome|Chromium/i.test(ua)) browser = 'Safari';
  else if (/curl|python|node|undici/i.test(ua)) browser = 'API/Script';

  return browser ? `${os} • ${browser}` : os;
}

export function isValidIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (!/^\d{1,3}$/.test(p)) return false;
    if (p.length > 1 && p.startsWith('0')) return false;
    const n = Number(p);
    return n >= 0 && n <= 255;
  });
}

function ipv4ToInt(ip: string): number | null {
  if (!isValidIpv4(ip)) return null;
  const parts = ip.split('.').map(Number);
  return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

function isSimpleIpv6(ip: string): boolean {
  return ip.includes(':') && /^[0-9a-f:]+$/i.test(ip) && !ip.includes(':::');
}

/**
 * Kiểm tra IP đơn (IPv4/IPv6) hoặc dải IPv4 CIDR (giới hạn /16 .. /32 để tránh chặn nhầm quá rộng).
 */
export function isValidIpOrCidr(rawInput: string): boolean {
  const val = normalizeIp(rawInput);
  if (!val || val === 'unknown') return false;

  if (val.includes('/')) {
    const [baseIp, prefixStr, ...rest] = val.split('/');
    if (rest.length > 0 || !isValidIpv4(baseIp) || !/^\d{1,2}$/.test(prefixStr)) {
      return false;
    }
    const prefix = Number(prefixStr);
    return prefix >= 16 && prefix <= 32;
  }

  return isValidIpv4(val) || isSimpleIpv6(val);
}

/**
 * So khớp IP người dùng với quy tắc IP đơn hoặc dải IPv4 CIDR.
 */
export function matchesIpOrCidr(clientIpRaw: string, ruleRaw: string): boolean {
  const clientIp = normalizeIp(clientIpRaw);
  const rule = normalizeIp(ruleRaw);
  if (!clientIp || clientIp === 'unknown' || !rule) return false;

  if (rule.includes('/')) {
    const [baseIp, prefixStr] = rule.split('/');
    const clientInt = ipv4ToInt(clientIp);
    const baseInt = ipv4ToInt(baseIp);
    const prefix = Number(prefixStr);
    if (clientInt === null || baseInt === null || !Number.isInteger(prefix) || prefix < 16 || prefix > 32) {
      return false;
    }
    const mask = prefix === 32 ? 0xffffffff : ((0xffffffff << (32 - prefix)) >>> 0);
    return (clientInt & mask) === (baseInt & mask);
  }

  return clientIp === rule;
}

export function isSensitiveRole(roleKey?: string | null, role?: string | null): boolean {
  if (roleKey) {
    return SENSITIVE_ROLE_KEYS.has(roleKey);
  }
  if (role) {
    return SENSITIVE_ROLES.has(role);
  }
  return false;
}

export function getRoleDisplayLabel(roleKey?: string | null, role?: string | null): string {
  if (roleKey && ROLE_KEY_LABELS[roleKey]) {
    return ROLE_KEY_LABELS[roleKey];
  }
  if (role && ROLE_KEY_LABELS[role]) {
    return ROLE_KEY_LABELS[role];
  }
  return roleKey || role || 'Không rõ';
}
