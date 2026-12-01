import fs from 'fs';
import path from 'path';
import { getContractScheduleFromDb, saveContractScheduleToDb } from '@/lib/db';
import { ContractScheduleItem, ContractScheduleState } from './contract-schedule-types';

const REDIS_KEY = 'app:dang_tai_contract_schedule';

function getScheduleFilePath(): string {
  try {
    const dir = path.join(process.cwd(), 'data', 'dang-tai');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return path.join(dir, 'contract-schedule.json');
  } catch {
    return '/tmp/dang-tai-contract-schedule.json';
  }
}

function getRedisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url, token };
}

function sanitizeState(raw: unknown): ContractScheduleState {
  if (!raw || typeof raw !== 'object') {
    return { items: [], updatedAt: new Date().toISOString() };
  }
  const obj = raw as Partial<ContractScheduleState>;
  const items: ContractScheduleItem[] = Array.isArray(obj.items)
    ? obj.items.filter((x): x is ContractScheduleItem => Boolean(x && typeof x === 'object' && x.id))
    : [];
  return {
    items,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  };
}

export async function getContractSchedule(): Promise<ContractScheduleState> {
  // 1. PostgreSQL
  try {
    const dbRaw = await getContractScheduleFromDb('master');
    if (dbRaw) {
      return sanitizeState(dbRaw);
    }
  } catch (err) {
    console.warn('[ContractSchedule] DB read warning:', err);
  }

  // 2. Redis
  const redis = getRedisConfig();
  if (redis) {
    try {
      const res = await fetch(`${redis.url}/get/${REDIS_KEY}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { result?: string };
        if (data.result && typeof data.result === 'string') {
          return sanitizeState(JSON.parse(data.result));
        }
      }
    } catch (err) {
      console.warn('[ContractSchedule] Redis read warning:', err);
    }
  }

  // 3. File JSON cục bộ
  try {
    const filePath = getScheduleFilePath();
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      return sanitizeState(JSON.parse(raw));
    }
  } catch (err) {
    console.warn('[ContractSchedule] File read warning:', err);
  }

  return { items: [], updatedAt: new Date().toISOString() };
}

export async function saveContractSchedule(items: ContractScheduleItem[]): Promise<ContractScheduleState> {
  const clean: ContractScheduleState = {
    items: Array.isArray(items) ? items : [],
    updatedAt: new Date().toISOString(),
  };

  // 1. PostgreSQL
  try {
    await saveContractScheduleToDb(clean, 'master');
  } catch (err) {
    console.warn('[ContractSchedule] DB write warning:', err);
  }

  // 2. Redis
  const redis = getRedisConfig();
  if (redis) {
    try {
      await fetch(`${redis.url}/set/${REDIS_KEY}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${redis.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(JSON.stringify(clean)),
      });
    } catch (err) {
      console.warn('[ContractSchedule] Redis write warning:', err);
    }
  }

  // 3. File JSON cục bộ
  try {
    const filePath = getScheduleFilePath();
    fs.writeFileSync(filePath, JSON.stringify(clean, null, 2), 'utf8');
  } catch (err) {
    console.warn('[ContractSchedule] File write warning:', err);
  }

  return clean;
}
