import fs from 'fs';
import path from 'path';
import {
  getSecurityConfigFromDb,
  insertIpAccessLogToDb,
  listIpAccessLogsFromDb,
  saveSecurityConfigToDb,
} from '@/lib/db';
import {
  IpRestrictionScope,
  getRoleDisplayLabel,
  isSensitiveRole,
  isValidIpOrCidr,
  matchesIpOrCidr,
  normalizeIp,
} from './ipUtils';

export type IpAccessEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGIN_BLOCKED'
  | 'SESSION_ACTIVITY'
  | 'SESSION_REVOKED';

export interface BlockedIpRule {
  ipOrCidr: string;
  reason: string;
  blockedAt: string;
  blockedBy: string;
}

export interface LabeledIpEntry {
  ip: string;
  label: string;
  updatedAt: string;
}

export interface IpSecurityConfig {
  blockScope: IpRestrictionScope;
  blockedIps: BlockedIpRule[];
  labeledIps: LabeledIpEntry[];
  revokedSessionIds: Record<string, number>;
  roleRevokedBefore: Record<string, number>;
}

export interface IpAccessLogEntry {
  id: string;
  eventType: IpAccessEventType;
  roleKey: string;
  roleLabel: string;
  ip: string;
  geo: string;
  device: string;
  path: string;
  jti: string;
  userAgent: string;
  createdAt: string;
}

export interface ActiveSessionItem {
  jti: string;
  roleKey: string;
  roleLabel: string;
  device: string;
  lastSeenAt: string;
  lastPath: string;
  isRevoked: boolean;
  isCurrentAdminSession: boolean;
}

export interface IpDirectoryItem {
  ip: string;
  label: string;
  isLabeled: boolean;
  geo: string;
  device: string;
  lastEventType: IpAccessEventType;
  lastRoleKey: string;
  lastRoleLabel: string;
  lastPath: string;
  lastSeenAt: string;
  hitCount: number;
  failedCount: number;
  activeSessions: ActiveSessionItem[];
  isBlocked: boolean;
  blockReason: string;
  isCurrentAdminIp: boolean;
}

export interface AccessEvaluationInput {
  ip: string;
  config: IpSecurityConfig;
  role?: string | null;
  roleKey?: string | null;
  jti?: string | null;
  iat?: number | null;
}

export interface AccessEvaluationResult {
  allowed: boolean;
  reason?: 'IP_BLOCKED' | 'SESSION_REVOKED';
  matchedRule?: BlockedIpRule;
}

const CONFIG_REDIS_KEY = 'app:security_config_v1';
const LOGS_REDIS_KEY = 'app:ip_access_logs_v1';
const DB_SETTING_KEY = 'ip_security_v1';
const CONFIG_CACHE_TTL_MS = 5_000;
const ACTIVITY_DEBOUNCE_MS = 120_000;
const REVOKED_SESSION_TTL_SEC = 14 * 3600;
const MAX_STORED_LOGS = 200;

export const DEFAULT_SECURITY_CONFIG: IpSecurityConfig = {
  blockScope: 'SENSITIVE_ONLY',
  blockedIps: [],
  labeledIps: [],
  revokedSessionIds: {},
  roleRevokedBefore: {},
};

let configCache: { value: IpSecurityConfig; expiresAt: number } | null = null;
let fallbackMemoryConfig: IpSecurityConfig | null = null;
let fallbackMemoryLogs: IpAccessLogEntry[] = [];
const heartbeatDebounceMap = new Map<string, number>();

function isTestEnv(): boolean {
  return process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
}

function getRedisConfig(): { url: string; token: string } | null {
  if (isTestEnv()) return null;
  const url = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url, token };
}

function getLocalSecurityFilePath(): string {
  const dir = path.join(process.cwd(), 'data', 'auth');
  if (!fs.existsSync(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      return '/tmp/security-config.json';
    }
  }
  return path.join(dir, 'security-config.json');
}

function getLocalLogsFilePath(): string {
  const dir = path.join(process.cwd(), 'data', 'auth');
  if (!fs.existsSync(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      return '/tmp/ip-access-logs.json';
    }
  }
  return path.join(dir, 'ip-access-logs.json');
}

export function sanitizeSecurityConfig(raw: unknown): IpSecurityConfig {
  const nowSec = Math.floor(Date.now() / 1000);
  const base: IpSecurityConfig = {
    blockScope: 'SENSITIVE_ONLY',
    blockedIps: [],
    labeledIps: [],
    revokedSessionIds: {},
    roleRevokedBefore: {},
  };

  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  if (obj.blockScope === 'ALL' || obj.blockScope === 'SENSITIVE_ONLY') {
    base.blockScope = obj.blockScope;
  }

  if (Array.isArray(obj.blockedIps)) {
    const seen = new Set<string>();
    for (const item of obj.blockedIps) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const ipOrCidr = normalizeIp(String(rec.ipOrCidr ?? ''));
      if (!isValidIpOrCidr(ipOrCidr) || seen.has(ipOrCidr)) continue;
      seen.add(ipOrCidr);
      base.blockedIps.push({
        ipOrCidr,
        reason: String(rec.reason ?? '').trim().slice(0, 200),
        blockedAt: String(rec.blockedAt || new Date().toISOString()),
        blockedBy: String(rec.blockedBy || 'admin').slice(0, 64),
      });
    }
  }

  if (Array.isArray(obj.labeledIps)) {
    const seen = new Set<string>();
    for (const item of obj.labeledIps) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const ip = normalizeIp(String(rec.ip ?? ''));
      const label = String(rec.label ?? '').normalize('NFC').trim().slice(0, 100);
      if (!isValidIpOrCidr(ip) || !label || seen.has(ip)) continue;
      seen.add(ip);
      base.labeledIps.push({
        ip,
        label,
        updatedAt: String(rec.updatedAt || new Date().toISOString()),
      });
    }
  }

  if (obj.revokedSessionIds && typeof obj.revokedSessionIds === 'object') {
    for (const [jti, tsRaw] of Object.entries(obj.revokedSessionIds as Record<string, unknown>)) {
      const ts = Number(tsRaw);
      if (jti && Number.isFinite(ts) && nowSec - ts < REVOKED_SESSION_TTL_SEC) {
        base.revokedSessionIds[jti] = Math.round(ts);
      }
    }
  }

  if (obj.roleRevokedBefore && typeof obj.roleRevokedBefore === 'object') {
    for (const [rk, tsRaw] of Object.entries(obj.roleRevokedBefore as Record<string, unknown>)) {
      const ts = Number(tsRaw);
      if (rk && Number.isFinite(ts) && ts > 0) {
        base.roleRevokedBefore[rk] = Math.round(ts);
      }
    }
  }

  return base;
}

export function __resetSecurityCachesForTests(): void {
  configCache = null;
  fallbackMemoryConfig = null;
  fallbackMemoryLogs = [];
  heartbeatDebounceMap.clear();
}

export function __setSecurityConfigForTests(cfg: Partial<IpSecurityConfig>): IpSecurityConfig {
  const sanitized = sanitizeSecurityConfig({ ...DEFAULT_SECURITY_CONFIG, ...cfg });
  fallbackMemoryConfig = sanitized;
  configCache = { value: sanitized, expiresAt: Date.now() + 60_000 };
  return sanitized;
}

/**
 * Đọc cấu hình bảo mật IP & phiên (ưu tiên RAM cache 5s -> Upstash Redis REST -> Postgres -> File local).
 */
export async function getSecurityConfig(options?: {
  bypassCache?: boolean;
  skipDbRead?: boolean;
}): Promise<IpSecurityConfig> {
  const now = Date.now();
  if (!options?.bypassCache && configCache && configCache.expiresAt > now) {
    return configCache.value;
  }

  if (isTestEnv()) {
    const val = fallbackMemoryConfig ?? sanitizeSecurityConfig(DEFAULT_SECURITY_CONFIG);
    configCache = { value: val, expiresAt: now + CONFIG_CACHE_TTL_MS };
    return val;
  }

  // 1. Ưu tiên Upstash Redis REST (nhanh cho Edge/Serverless proxy)
  const redis = getRedisConfig();
  if (redis) {
    try {
      const res = await fetch(`${redis.url}/get/${CONFIG_REDIS_KEY}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { result?: unknown };
        if (typeof data.result === 'string' && data.result.trim()) {
          const parsed = sanitizeSecurityConfig(JSON.parse(data.result));
          configCache = { value: parsed, expiresAt: now + CONFIG_CACHE_TTL_MS };
          return parsed;
        }
      }
    } catch (err) {
      console.warn('[SecurityConfig] Redis read warning:', err);
    }
  }

  // 2. Fallback sang Postgres (bền vững lâu dài)
  if (!options?.skipDbRead) {
    try {
      const fromDb = await getSecurityConfigFromDb<unknown>(DB_SETTING_KEY);
      if (fromDb) {
        const parsed = sanitizeSecurityConfig(fromDb);
        configCache = { value: parsed, expiresAt: now + CONFIG_CACHE_TTL_MS };
        // Nạp lại lên Redis nếu Redis đang trống
        if (redis) {
          void syncConfigToRedis(redis, parsed);
        }
        return parsed;
      }
    } catch (err) {
      console.warn('[SecurityConfig] DB read warning:', err);
    }
  }

  // 3. Fallback sang file local (dev / môi trường không có DB & Redis)
  try {
    const filePath = getLocalSecurityFilePath();
    if (fs.existsSync(filePath)) {
      const parsed = sanitizeSecurityConfig(JSON.parse(fs.readFileSync(filePath, 'utf-8')));
      configCache = { value: parsed, expiresAt: now + CONFIG_CACHE_TTL_MS };
      return parsed;
    }
  } catch (err) {
    console.warn('[SecurityConfig] File read warning:', err);
  }

  const fallback = fallbackMemoryConfig ?? sanitizeSecurityConfig(DEFAULT_SECURITY_CONFIG);
  configCache = { value: fallback, expiresAt: now + CONFIG_CACHE_TTL_MS };
  return fallback;
}

async function syncConfigToRedis(
  redis: { url: string; token: string },
  cfg: IpSecurityConfig
): Promise<void> {
  try {
    await fetch(`${redis.url}/set/${CONFIG_REDIS_KEY}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${redis.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(JSON.stringify(cfg)),
    });
  } catch (err) {
    console.warn('[SecurityConfig] Redis sync warning:', err);
  }
}

/**
 * Lưu cấu hình bảo mật đồng bộ sang RAM cache, Upstash Redis, Postgres và file local.
 */
export async function saveSecurityConfig(
  updater:
    | IpSecurityConfig
    | ((current: IpSecurityConfig) => IpSecurityConfig)
): Promise<IpSecurityConfig> {
  const current = await getSecurityConfig({ bypassCache: true });
  const rawNext = typeof updater === 'function' ? updater(current) : updater;
  const next = sanitizeSecurityConfig(rawNext);

  configCache = { value: next, expiresAt: Date.now() + CONFIG_CACHE_TTL_MS };
  if (isTestEnv()) {
    fallbackMemoryConfig = next;
    return next;
  }

  const redis = getRedisConfig();
  await Promise.all([
    saveSecurityConfigToDb(next, DB_SETTING_KEY),
    redis ? syncConfigToRedis(redis, next) : Promise.resolve(),
    Promise.resolve().then(() => {
      try {
        fs.writeFileSync(getLocalSecurityFilePath(), JSON.stringify(next, null, 2), 'utf-8');
      } catch {
        // Bỏ qua trên Vercel read-only filesystem
      }
    }),
  ]);

  return next;
}

/**
 * Đánh giá xem IP + Phiên JWT có được phép truy cập hay không.
 */
export function evaluateIpAndSessionAccess(
  input: AccessEvaluationInput
): AccessEvaluationResult {
  const { ip, config, role, roleKey, jti, iat } = input;

  // 1. Kiểm tra phiên cụ thể bị Admin đá ra (revoked jti)
  if (jti && config.revokedSessionIds[jti]) {
    return { allowed: false, reason: 'SESSION_REVOKED' };
  }

  // 2. Kiểm tra đá toàn bộ phiên theo roleKey / role (roleRevokedBefore)
  if (typeof iat === 'number' && iat > 0) {
    const keysToCheck = [roleKey, role].filter(Boolean) as string[];
    for (const k of keysToCheck) {
      const revokedBefore = config.roleRevokedBefore[k];
      if (revokedBefore && iat <= revokedBefore) {
        return { allowed: false, reason: 'SESSION_REVOKED' };
      }
    }
  }

  // 3. Kiểm tra danh sách IP bị chặn (Blacklist)
  const matchedRule = config.blockedIps.find((rule) => matchesIpOrCidr(ip, rule.ipOrCidr));
  if (matchedRule) {
    if (config.blockScope === 'ALL') {
      return { allowed: false, reason: 'IP_BLOCKED', matchedRule };
    }
    if ((role || roleKey) && isSensitiveRole(roleKey, role)) {
      return { allowed: false, reason: 'IP_BLOCKED', matchedRule };
    }
  }

  return { allowed: true };
}

/**
 * Tìm nhãn tên máy/người đã gắn cho IP (khớp chính xác hoặc theo CIDR).
 */
export function findIpLabel(ipRaw: string, config: IpSecurityConfig): string {
  const ip = normalizeIp(ipRaw);
  if (!ip) return '';
  const exact = config.labeledIps.find((l) => l.ip === ip);
  if (exact) return exact.label;
  const cidr = config.labeledIps.find((l) => matchesIpOrCidr(ip, l.ip));
  return cidr?.label || '';
}

/**
 * Ghi 1 dòng nhật ký đăng nhập / truy cập IP vào Redis + Postgres (+ local dev fallback).
 */
export async function recordIpAccessLog(
  params: Omit<IpAccessLogEntry, 'id' | 'createdAt' | 'roleLabel'> & {
    id?: string;
    createdAt?: string;
    roleLabel?: string;
  }
): Promise<IpAccessLogEntry> {
  const entry: IpAccessLogEntry = {
    id:
      params.id ||
      `iplog-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    eventType: params.eventType,
    roleKey: params.roleKey || '',
    roleLabel: params.roleLabel || getRoleDisplayLabel(params.roleKey, params.roleKey),
    ip: normalizeIp(params.ip) || 'unknown',
    geo: params.geo || '',
    device: params.device || '',
    path: params.path || '',
    jti: params.jti || '',
    userAgent: (params.userAgent || '').slice(0, 300),
    createdAt: params.createdAt || new Date().toISOString(),
  };

  if (isTestEnv()) {
    fallbackMemoryLogs = [entry, ...fallbackMemoryLogs].slice(0, MAX_STORED_LOGS);
    return entry;
  }

  const redis = getRedisConfig();
  await Promise.all([
    insertIpAccessLogToDb(entry),
    redis
      ? fetch(`${redis.url}/pipeline`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${redis.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([
            ['LPUSH', LOGS_REDIS_KEY, JSON.stringify(entry)],
            ['LTRIM', LOGS_REDIS_KEY, '0', String(MAX_STORED_LOGS - 1)],
          ]),
          cache: 'no-store',
        }).catch(() => {})
      : Promise.resolve(),
    !redis
      ? Promise.resolve().then(() => {
          try {
            const p = getLocalLogsFilePath();
            let existing: IpAccessLogEntry[] = [];
            if (fs.existsSync(p)) {
              const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
              if (Array.isArray(parsed)) existing = parsed as IpAccessLogEntry[];
            }
            const next = [entry, ...existing].slice(0, MAX_STORED_LOGS);
            fs.writeFileSync(p, JSON.stringify(next, null, 2), 'utf-8');
          } catch {
            // Bỏ qua trên filesystem chỉ đọc
          }
        })
      : Promise.resolve(),
  ]);

  return entry;
}

/**
 * Ghi nhật ký hoạt động nền khi người dùng đang mở web (chống trùng theo jti + ip mỗi 2 phút).
 * Phát hiện ngay nếu người dùng chuyển sang IP / Wi-Fi / 4G khác giữa ngày.
 */
export async function recordSessionHeartbeatDebounced(params: {
  ip: string;
  geo: string;
  device: string;
  userAgent: string;
  path: string;
  roleKey: string;
  roleLabel?: string;
  jti: string;
}): Promise<void> {
  const ip = normalizeIp(params.ip) || 'unknown';
  if (!ip || ip === 'unknown') return;

  const key = `${params.jti || params.roleKey}:${ip}`;
  const now = Date.now();
  const lastAt = heartbeatDebounceMap.get(key) || 0;
  if (now - lastAt < ACTIVITY_DEBOUNCE_MS) {
    return;
  }

  if (heartbeatDebounceMap.size > 5_000) {
    for (const [k, ts] of heartbeatDebounceMap.entries()) {
      if (now - ts > ACTIVITY_DEBOUNCE_MS) heartbeatDebounceMap.delete(k);
    }
  }
  heartbeatDebounceMap.set(key, now);

  await recordIpAccessLog({
    eventType: 'SESSION_ACTIVITY',
    roleKey: params.roleKey,
    roleLabel: params.roleLabel,
    ip,
    geo: params.geo,
    device: params.device,
    userAgent: params.userAgent,
    path: params.path,
    jti: params.jti,
  });
}

/**
 * Đọc danh sách nhật ký IP gần nhất (Postgres -> Upstash Redis -> File local).
 */
export async function listRecentIpAccessLogs(limit = 150): Promise<IpAccessLogEntry[]> {
  if (isTestEnv()) {
    return fallbackMemoryLogs.slice(0, limit);
  }

  // 1. Thử Postgres trước
  const fromDb = await listIpAccessLogsFromDb(limit);
  if (fromDb && fromDb.length > 0) {
    return fromDb.map((r) => ({
      ...r,
      createdAt: r.createdAt || new Date().toISOString(),
      eventType: (r.eventType as IpAccessEventType) || 'LOGIN_SUCCESS',
    }));
  }

  // 2. Thử Redis list
  const redis = getRedisConfig();
  if (redis) {
    try {
      const res = await fetch(`${redis.url}/lrange/${LOGS_REDIS_KEY}/0/${limit - 1}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { result?: unknown[] };
        if (Array.isArray(data.result)) {
          const parsed: IpAccessLogEntry[] = [];
          for (const rawItem of data.result) {
            if (typeof rawItem === 'string') {
              try {
                parsed.push(JSON.parse(rawItem) as IpAccessLogEntry);
              } catch {
                // skip malformed entry
              }
            }
          }
          if (parsed.length > 0) return parsed;
        }
      }
    } catch (err) {
      console.warn('[IpAccessLogs] Redis read warning:', err);
    }
  }

  // 3. Fallback local JSON
  try {
    const p = getLocalLogsFilePath();
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
      if (Array.isArray(parsed)) {
        return (parsed as IpAccessLogEntry[]).slice(0, limit);
      }
    }
  } catch {
    // ignore
  }

  return [];
}

/**
 * Gom nhóm nhật ký theo từng IP để Admin nhìn 1 bảng biết ngay "IP này của ai",
 * IP lạ chưa đặt tên, các phiên đang hoạt động trên IP đó, và trạng thái chặn.
 */
export function buildIpDirectory(
  logs: IpAccessLogEntry[],
  config: IpSecurityConfig,
  currentAdminIp: string,
  currentAdminJti?: string | null
): IpDirectoryItem[] {
  const normAdminIp = normalizeIp(currentAdminIp);
  const byIp = new Map<
    string,
    {
      ip: string;
      geo: string;
      device: string;
      lastEventType: IpAccessEventType;
      lastRoleKey: string;
      lastRoleLabel: string;
      lastPath: string;
      lastSeenAt: string;
      hitCount: number;
      failedCount: number;
      sessions: Map<string, ActiveSessionItem>;
    }
  >();

  // Đảm bảo logs được duyệt từ mới đến cũ
  const sorted = [...logs].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  for (const log of sorted) {
    const ip = normalizeIp(log.ip) || 'unknown';
    let group = byIp.get(ip);
    if (!group) {
      group = {
        ip,
        geo: log.geo || '',
        device: log.device || '',
        lastEventType: log.eventType,
        lastRoleKey: log.roleKey || '',
        lastRoleLabel: log.roleLabel || getRoleDisplayLabel(log.roleKey, log.roleKey),
        lastPath: log.path || '',
        lastSeenAt: log.createdAt,
        hitCount: 0,
        failedCount: 0,
        sessions: new Map(),
      };
      byIp.set(ip, group);
    }

    group.hitCount++;
    if (log.eventType === 'LOGIN_FAILED') {
      group.failedCount++;
    }
    if (!group.geo && log.geo) group.geo = log.geo;
    if (!group.device && log.device) group.device = log.device;

    if (log.jti && !group.sessions.has(log.jti)) {
      const revokedByJti = Boolean(config.revokedSessionIds[log.jti]);
      const logSec = Math.floor(new Date(log.createdAt).getTime() / 1000);
      const revokedByRole = Boolean(
        log.roleKey &&
          config.roleRevokedBefore[log.roleKey] &&
          logSec <= config.roleRevokedBefore[log.roleKey]
      );
      group.sessions.set(log.jti, {
        jti: log.jti,
        roleKey: log.roleKey,
        roleLabel: log.roleLabel || getRoleDisplayLabel(log.roleKey, log.roleKey),
        device: log.device || '',
        lastSeenAt: log.createdAt,
        lastPath: log.path || '',
        isRevoked: revokedByJti || revokedByRole,
        isCurrentAdminSession: Boolean(currentAdminJti && log.jti === currentAdminJti),
      });
    }
  }

  const directory: IpDirectoryItem[] = [];
  for (const group of byIp.values()) {
    const label = findIpLabel(group.ip, config);
    const matchedRule = config.blockedIps.find((r) => matchesIpOrCidr(group.ip, r.ipOrCidr));
    directory.push({
      ip: group.ip,
      label,
      isLabeled: Boolean(label),
      geo: group.geo,
      device: group.device,
      lastEventType: group.lastEventType,
      lastRoleKey: group.lastRoleKey,
      lastRoleLabel: group.lastRoleLabel,
      lastPath: group.lastPath,
      lastSeenAt: group.lastSeenAt,
      hitCount: group.hitCount,
      failedCount: group.failedCount,
      activeSessions: Array.from(group.sessions.values()).filter((s) => !s.isRevoked),
      isBlocked: Boolean(matchedRule),
      blockReason: matchedRule?.reason || '',
      isCurrentAdminIp: Boolean(normAdminIp && group.ip === normAdminIp),
    });
  }

  // Đưa các IP chưa đặt tên (IP lạ) lên ưu tiên chú ý hoặc sắp theo hoạt động mới nhất
  directory.sort((a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime());
  return directory;
}
