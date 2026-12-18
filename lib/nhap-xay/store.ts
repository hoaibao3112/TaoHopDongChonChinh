import fs from 'fs';
import path from 'path';
import { getContractScheduleFromDb, saveContractScheduleToDb } from '@/lib/db';
import type { MillingDayBucket, MillingRecord, MillingTargetSheet } from './types';

const KEY_PREFIX = 'nhap_xay:';

export function isValidMonthKey(val: string): boolean {
  return /^\d{4}-\d{2}$/.test((val || '').trim());
}

export function isValidTargetSheet(val: string): val is MillingTargetSheet {
  return val === 'LUC_1' || val === 'LUC_2' || val === 'LUC_NSX';
}

function dbKeyFor(monthKey: string, targetSheet: MillingTargetSheet): string {
  return `${KEY_PREFIX}${targetSheet}:${monthKey}`;
}

function filePathFor(monthKey: string, targetSheet: MillingTargetSheet): string {
  return path.join(process.cwd(), 'data', 'nhap-xay', `${targetSheet}-${monthKey}.json`);
}

function sanitizeBucket(
  raw: unknown,
  monthKey: string,
  targetSheet: MillingTargetSheet
): MillingDayBucket {
  if (!raw || typeof raw !== 'object') {
    return { monthKey, targetSheet, records: [], updatedAt: new Date().toISOString() };
  }
  const obj = raw as Partial<MillingDayBucket>;
  return {
    monthKey,
    targetSheet,
    records: Array.isArray(obj.records) ? (obj.records as MillingRecord[]) : [],
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  };
}

export async function getMillingBucket(
  monthKey: string,
  targetSheet: MillingTargetSheet
): Promise<MillingDayBucket> {
  try {
    const fromDb = await getContractScheduleFromDb(dbKeyFor(monthKey, targetSheet));
    if (fromDb) return sanitizeBucket(fromDb, monthKey, targetSheet);
  } catch (err) {
    console.warn('[NhapXay] DB read warning:', err);
  }

  try {
    const fp = filePathFor(monthKey, targetSheet);
    if (fs.existsSync(fp)) {
      return sanitizeBucket(JSON.parse(fs.readFileSync(fp, 'utf8')), monthKey, targetSheet);
    }
  } catch (err) {
    console.warn('[NhapXay] File read warning:', err);
  }

  return { monthKey, targetSheet, records: [], updatedAt: new Date().toISOString() };
}

export async function saveMillingBucket(
  monthKey: string,
  targetSheet: MillingTargetSheet,
  records: MillingRecord[]
): Promise<MillingDayBucket> {
  const bucket: MillingDayBucket = {
    monthKey,
    targetSheet,
    records,
    updatedAt: new Date().toISOString(),
  };

  const savedToDb = await saveContractScheduleToDb(bucket, dbKeyFor(monthKey, targetSheet));

  let savedToFile = false;
  try {
    const fp = filePathFor(monthKey, targetSheet);
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify(bucket, null, 2), 'utf8');
    savedToFile = true;
  } catch (err) {
    console.warn('[NhapXay] File write warning:', err);
  }

  if (!savedToDb && !savedToFile) {
    throw new Error('Không lưu được dữ liệu Nhập File Xay (DB và file đều lỗi).');
  }

  return bucket;
}
