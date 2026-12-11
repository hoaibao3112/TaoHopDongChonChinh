import fs from 'fs';
import path from 'path';
import { getContractScheduleFromDb, saveContractScheduleToDb } from '@/lib/db';
import { LichHopDongDay, LichHopDongRow } from './types';

/**
 * Mỗi ngày là một bản ghi riêng (key = lich_hop_dong:YYYY-MM-DD),
 * nên lưu ngày mai không bao giờ ghi đè lịch của các ngày đã qua.
 */
const KEY_PREFIX = 'lich_hop_dong:';

function dbKeyFor(date: string): string {
  return `${KEY_PREFIX}${date}`;
}

function filePathFor(date: string): string {
  return path.join(process.cwd(), 'data', 'lich-hop-dong', `${date}.json`);
}

function nowIso(): string {
  return new Date().toISOString();
}

function isRow(value: unknown): value is LichHopDongRow {
  return Boolean(value && typeof value === 'object' && typeof (value as LichHopDongRow).id === 'string');
}

function sanitizeDay(raw: unknown, date: string): LichHopDongDay {
  if (!raw || typeof raw !== 'object') {
    return { date, rows: [], updatedAt: nowIso() };
  }
  const obj = raw as Partial<LichHopDongDay>;
  return {
    date,
    rows: Array.isArray(obj.rows) ? obj.rows.filter(isRow) : [],
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : nowIso(),
  };
}

export async function getLichHopDong(date: string): Promise<LichHopDongDay> {
  try {
    const fromDb = await getContractScheduleFromDb(dbKeyFor(date));
    if (fromDb) return sanitizeDay(fromDb, date);
  } catch (err) {
    console.warn('[LichHopDong] DB read warning:', err);
  }

  try {
    const filePath = filePathFor(date);
    if (fs.existsSync(filePath)) {
      return sanitizeDay(JSON.parse(fs.readFileSync(filePath, 'utf8')), date);
    }
  } catch (err) {
    console.warn('[LichHopDong] File read warning:', err);
  }

  return { date, rows: [], updatedAt: nowIso() };
}

export async function saveLichHopDong(date: string, rows: LichHopDongRow[]): Promise<LichHopDongDay> {
  const day: LichHopDongDay = { date, rows, updatedAt: nowIso() };

  const savedToDb = await saveContractScheduleToDb(day, dbKeyFor(date));

  let savedToFile = false;
  try {
    const filePath = filePathFor(date);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(day, null, 2), 'utf8');
    savedToFile = true;
  } catch (err) {
    // Trên Vercel hệ thống file chỉ đọc; khi đó DB là nguồn lưu chính.
    console.warn('[LichHopDong] File write warning:', err);
  }

  if (!savedToDb && !savedToFile) {
    throw new Error('Không lưu được lịch hợp đồng (DB và file đều lỗi)');
  }
  return day;
}
