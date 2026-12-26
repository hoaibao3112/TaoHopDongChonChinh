import fs from 'fs';
import path from 'path';
import {
  deletePayrollTabStateFromDb,
  getPayrollTabStateFromDb,
  listSavedMonthsByTabFromDb,
  savePayrollTabStateToDb,
} from '@/lib/db';

export const ALLOWED_PAYROLL_TAB_KEYS = [
  'xuat_cs1',
  'nhap_cs1',
  'cs2_duong',
  'nhap_nsx_tm',
  'xuat_nsx_tm',
  'xuat_nsx_tm_source',
  'chum_lo',
  'lau_dtm',
  'husk_draft',
  'husk_monthly',
  'master_batches',
  'tab_preferences',
] as const;

export type PayrollTabKey = (typeof ALLOWED_PAYROLL_TAB_KEYS)[number];

export interface StoredPayrollState<T = unknown> {
  tabKey: PayrollTabKey;
  monthKey: string;
  payload: T;
  updatedAt: string;
}

export function isValidPayrollTabKey(val: unknown): val is PayrollTabKey {
  return (
    typeof val === 'string' &&
    (ALLOWED_PAYROLL_TAB_KEYS as readonly string[]).includes(val)
  );
}

export function sanitizeMonthKey(raw: string | null | undefined): string {
  const trimmed = (raw || 'global').trim();
  const safe = trimmed.replace(/[^0-9a-zA-Z_-]/g, '_');
  return (safe || 'global').slice(0, 32);
}

export function buildPayrollStateKey(tabKey: PayrollTabKey, monthKey: string): string {
  return `${tabKey}__${sanitizeMonthKey(monthKey)}`.slice(0, 80);
}

function getLocalFilePath(stateKey: string): string {
  try {
    const dir = path.join(process.cwd(), 'data', 'payroll-state');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return path.join(dir, `${stateKey}.json`);
  } catch {
    return `/tmp/payroll-state-${stateKey}.json`;
  }
}

function getRedisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url, token };
}

export async function getPayrollTabState<T = unknown>(
  tabKey: PayrollTabKey,
  monthKey: string
): Promise<StoredPayrollState<T> | null> {
  const cleanMonth = sanitizeMonthKey(monthKey);
  const stateKey = buildPayrollStateKey(tabKey, cleanMonth);

  // 1. PostgreSQL
  try {
    const dbRes = await getPayrollTabStateFromDb(stateKey);
    if (dbRes && dbRes.payload !== null && dbRes.payload !== undefined) {
      const env = dbRes.payload as Partial<StoredPayrollState<T>>;
      if (env && typeof env === 'object' && 'payload' in env && env.payload !== undefined) {
        return {
          tabKey,
          monthKey: cleanMonth,
          payload: env.payload as T,
          updatedAt: typeof env.updatedAt === 'string' ? env.updatedAt : dbRes.updatedAt,
        };
      }
      return {
        tabKey,
        monthKey: cleanMonth,
        payload: dbRes.payload as T,
        updatedAt: dbRes.updatedAt,
      };
    }
  } catch (err) {
    console.warn('[PayrollState] DB read warning:', err);
  }

  // 2. Redis
  const redis = getRedisConfig();
  if (redis) {
    try {
      const res = await fetch(`${redis.url}/get/app:payroll_state:${stateKey}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { result?: string };
        if (data.result && typeof data.result === 'string') {
          const parsed = JSON.parse(data.result) as StoredPayrollState<T>;
          if (parsed && 'payload' in parsed) return parsed;
        }
      }
    } catch (err) {
      console.warn('[PayrollState] Redis read warning:', err);
    }
  }

  // 3. File JSON cục bộ
  try {
    const filePath = getLocalFilePath(stateKey);
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as StoredPayrollState<T>;
      if (parsed && 'payload' in parsed) return parsed;
    }
  } catch (err) {
    console.warn('[PayrollState] File read warning:', err);
  }

  return null;
}

export async function savePayrollTabState<T = unknown>(
  tabKey: PayrollTabKey,
  monthKey: string,
  payload: T,
  clientUpdatedAt?: string
): Promise<StoredPayrollState<T>> {
  const cleanMonth = sanitizeMonthKey(monthKey);
  const stateKey = buildPayrollStateKey(tabKey, cleanMonth);
  const envelope: StoredPayrollState<T> = {
    tabKey,
    monthKey: cleanMonth,
    payload,
    updatedAt:
      typeof clientUpdatedAt === 'string' && clientUpdatedAt
        ? clientUpdatedAt
        : new Date().toISOString(),
  };

  // 1. PostgreSQL
  try {
    await savePayrollTabStateToDb(stateKey, tabKey, cleanMonth, envelope);
  } catch (err) {
    console.warn('[PayrollState] DB write warning:', err);
  }

  // 2. Redis
  const redis = getRedisConfig();
  if (redis) {
    try {
      await fetch(`${redis.url}/set/app:payroll_state:${stateKey}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${redis.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(JSON.stringify(envelope)),
      });
    } catch (err) {
      console.warn('[PayrollState] Redis write warning:', err);
    }
  }

  // 3. File JSON cục bộ
  try {
    const filePath = getLocalFilePath(stateKey);
    fs.writeFileSync(filePath, JSON.stringify(envelope, null, 2), 'utf8');
  } catch (err) {
    console.warn('[PayrollState] File write warning:', err);
  }

  return envelope;
}

export async function deletePayrollTabState(
  tabKey: PayrollTabKey,
  monthKey: string
): Promise<void> {
  const cleanMonth = sanitizeMonthKey(monthKey);
  const stateKey = buildPayrollStateKey(tabKey, cleanMonth);

  try {
    await deletePayrollTabStateFromDb(stateKey);
  } catch (err) {
    console.warn('[PayrollState] DB delete warning:', err);
  }

  const redis = getRedisConfig();
  if (redis) {
    try {
      await fetch(`${redis.url}/del/app:payroll_state:${stateKey}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redis.token}` },
      });
    } catch (err) {
      console.warn('[PayrollState] Redis delete warning:', err);
    }
  }

  try {
    const filePath = getLocalFilePath(stateKey);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (err) {
    console.warn('[PayrollState] File delete warning:', err);
  }
}

export async function listSavedMonthsForTab(tabKey: PayrollTabKey): Promise<string[]> {
  const fromDb = await listSavedMonthsByTabFromDb(tabKey);
  if (fromDb && fromDb.length > 0) {
    return Array.from(
      new Set(
        fromDb.map((m) => (/^\d{2}_\d{4}$/.test(m) ? m.replace('_', '/') : m))
      )
    );
  }

  // Fallback quét file JSON cục bộ
  try {
    const dir = path.join(process.cwd(), 'data', 'payroll-state');
    if (!fs.existsSync(dir)) return [];
    const prefix = `${tabKey}__`;
    const files = fs.readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith('.json'));
    const months: string[] = [];
    for (const f of files) {
      const mk = f.slice(prefix.length, -5);
      if (mk && mk !== 'global') {
        months.push(/^\d{2}_\d{4}$/.test(mk) ? mk.replace('_', '/') : mk);
      }
    }
    return Array.from(new Set(months));
  } catch {
    return [];
  }
}
