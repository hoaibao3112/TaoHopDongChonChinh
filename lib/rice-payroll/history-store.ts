import fs from 'fs';
import path from 'path';
import {
  deletePayrollExportHistoryFromDb,
  getPayrollExportHistoryByIdFromDb,
  insertPayrollExportHistoryToDb,
  listPayrollExportHistoryFromDb,
} from '@/lib/db';
import { PayrollTabKey } from './state-store';

export type PayrollHistoryEntryType = 'export' | 'manual_snapshot' | 'pre_upload_backup';

export interface PayrollHistorySummary {
  entryType?: PayrollHistoryEntryType;
  note?: string;
  totalBatches?: number;
  totalTons?: number;
  totalAmount?: number;
  rowCount?: number;
  extraLabel?: string;
}

export interface PayrollExportRecord {
  id: string;
  tabKey: PayrollTabKey;
  monthKey: string;
  facilityKey: string;
  fileName: string;
  sourceFileName: string;
  summary: PayrollHistorySummary;
  stateSnapshot?: unknown;
  exportPayload?: unknown;
  exportedBy: string;
  createdAt: string;
}

function getLocalHistoryDir(): string {
  try {
    const dir = path.join(process.cwd(), 'data', 'payroll-history');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  } catch {
    return '/tmp';
  }
}

function getLocalHistoryFilePath(id: string): string {
  const safeId = id.replace(/[^0-9a-zA-Z_-]/g, '_');
  return path.join(getLocalHistoryDir(), `${safeId}.json`);
}

function getRedisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url, token };
}

export async function savePayrollExportHistory(
  input: Omit<PayrollExportRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
): Promise<PayrollExportRecord> {
  const id =
    input.id ||
    `${input.tabKey}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`.slice(0, 80);
  const createdAt = input.createdAt || new Date().toISOString();

  const record: PayrollExportRecord = {
    id,
    tabKey: input.tabKey,
    monthKey: input.monthKey,
    facilityKey: input.facilityKey || '',
    fileName: input.fileName,
    sourceFileName: input.sourceFileName || '',
    summary: input.summary || {},
    stateSnapshot: input.stateSnapshot ?? {},
    exportPayload: input.exportPayload ?? {},
    exportedBy: input.exportedBy || '',
    createdAt,
  };

  // 1. PostgreSQL
  try {
    await insertPayrollExportHistoryToDb({
      id: record.id,
      tabKey: record.tabKey,
      monthKey: record.monthKey,
      facilityKey: record.facilityKey,
      fileName: record.fileName,
      sourceFileName: record.sourceFileName,
      summary: record.summary as Record<string, unknown>,
      stateSnapshot: record.stateSnapshot,
      exportPayload: record.exportPayload,
      exportedBy: record.exportedBy,
    });
  } catch (err) {
    console.warn('[PayrollHistory] DB write warning:', err);
  }

  // 2. Redis
  const redis = getRedisConfig();
  if (redis) {
    try {
      await fetch(`${redis.url}/set/app:payroll_history:${record.id}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${redis.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(JSON.stringify(record)),
      });
      await fetch(`${redis.url}/lpush/app:payroll_history_idx:${record.tabKey}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${redis.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(record.id),
      });
    } catch (err) {
      console.warn('[PayrollHistory] Redis write warning:', err);
    }
  }

  // 3. File JSON cục bộ
  try {
    const filePath = getLocalHistoryFilePath(record.id);
    fs.writeFileSync(filePath, JSON.stringify(record, null, 2), 'utf8');
  } catch (err) {
    console.warn('[PayrollHistory] File write warning:', err);
  }

  return record;
}

export async function listPayrollExportHistory(
  tabKey: PayrollTabKey,
  monthKey?: string,
  limit = 60
): Promise<PayrollExportRecord[]> {
  // 1. PostgreSQL
  try {
    const dbRows = await listPayrollExportHistoryFromDb(tabKey, monthKey, limit);
    if (dbRows !== null) {
      return dbRows.map((r) => ({
        id: r.id,
        tabKey: r.tab_key as PayrollTabKey,
        monthKey: r.month_key,
        facilityKey: r.facility_key,
        fileName: r.file_name,
        sourceFileName: r.source_file_name,
        summary: r.summary as PayrollHistorySummary,
        exportedBy: r.exported_by,
        createdAt: r.created_at,
      }));
    }
  } catch (err) {
    console.warn('[PayrollHistory] DB list warning:', err);
  }

  // 2. Redis
  const redis = getRedisConfig();
  if (redis) {
    try {
      const idxRes = await fetch(
        `${redis.url}/lrange/app:payroll_history_idx:${tabKey}/0/${limit - 1}`,
        {
          headers: { Authorization: `Bearer ${redis.token}` },
          cache: 'no-store',
        }
      );
      if (idxRes.ok) {
        const idxJson = (await idxRes.json()) as { result?: string[] };
        const ids = Array.isArray(idxJson.result) ? idxJson.result : [];
        const items: PayrollExportRecord[] = [];
        for (const id of ids) {
          const itemRes = await fetch(`${redis.url}/get/app:payroll_history:${id}`, {
            headers: { Authorization: `Bearer ${redis.token}` },
            cache: 'no-store',
          });
          if (!itemRes.ok) continue;
          const itemJson = (await itemRes.json()) as { result?: string };
          if (!itemJson.result) continue;
          const parsed = JSON.parse(itemJson.result) as PayrollExportRecord;
          if (monthKey && parsed.monthKey !== monthKey) continue;
          items.push({
            id: parsed.id,
            tabKey: parsed.tabKey,
            monthKey: parsed.monthKey,
            facilityKey: parsed.facilityKey,
            fileName: parsed.fileName,
            sourceFileName: parsed.sourceFileName,
            summary: parsed.summary,
            exportedBy: parsed.exportedBy,
            createdAt: parsed.createdAt,
          });
        }
        if (items.length > 0) return items;
      }
    } catch (err) {
      console.warn('[PayrollHistory] Redis list warning:', err);
    }
  }

  // 3. File JSON cục bộ
  try {
    const dir = getLocalHistoryDir();
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'));
    const list: PayrollExportRecord[] = [];
    for (const f of files) {
      try {
        const raw = fs.readFileSync(path.join(dir, f), 'utf8');
        const parsed = JSON.parse(raw) as PayrollExportRecord;
        if (parsed.tabKey !== tabKey) continue;
        if (monthKey && parsed.monthKey !== monthKey) continue;
        list.push({
          id: parsed.id,
          tabKey: parsed.tabKey,
          monthKey: parsed.monthKey,
          facilityKey: parsed.facilityKey,
          fileName: parsed.fileName,
          sourceFileName: parsed.sourceFileName,
          summary: parsed.summary,
          exportedBy: parsed.exportedBy,
          createdAt: parsed.createdAt,
        });
      } catch {}
    }
    list.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    return list.slice(0, limit);
  } catch {
    return [];
  }
}

export async function getPayrollExportHistoryById(
  id: string
): Promise<PayrollExportRecord | null> {
  // 1. PostgreSQL
  try {
    const row = await getPayrollExportHistoryByIdFromDb(id);
    if (row) {
      return {
        id: row.id,
        tabKey: row.tab_key as PayrollTabKey,
        monthKey: row.month_key,
        facilityKey: row.facility_key,
        fileName: row.file_name,
        sourceFileName: row.source_file_name,
        summary: row.summary as PayrollHistorySummary,
        stateSnapshot: row.state_snapshot,
        exportPayload: row.export_payload,
        exportedBy: row.exported_by,
        createdAt: row.created_at,
      };
    }
  } catch (err) {
    console.warn('[PayrollHistory] DB getById warning:', err);
  }

  // 2. Redis
  const redis = getRedisConfig();
  if (redis) {
    try {
      const res = await fetch(`${redis.url}/get/app:payroll_history:${id}`, {
        headers: { Authorization: `Bearer ${redis.token}` },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as { result?: string };
        if (data.result) {
          return JSON.parse(data.result) as PayrollExportRecord;
        }
      }
    } catch (err) {
      console.warn('[PayrollHistory] Redis getById warning:', err);
    }
  }

  // 3. File JSON cục bộ
  try {
    const filePath = getLocalHistoryFilePath(id);
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      return JSON.parse(raw) as PayrollExportRecord;
    }
  } catch {}

  return null;
}

export async function deletePayrollExportHistory(id: string): Promise<void> {
  try {
    await deletePayrollExportHistoryFromDb(id);
  } catch (err) {
    console.warn('[PayrollHistory] DB delete warning:', err);
  }

  const redis = getRedisConfig();
  if (redis) {
    try {
      await fetch(`${redis.url}/del/app:payroll_history:${id}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redis.token}` },
      });
    } catch {}
  }

  try {
    const filePath = getLocalHistoryFilePath(id);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}
