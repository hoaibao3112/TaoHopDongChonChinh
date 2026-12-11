import * as XLSX from 'xlsx';
import { findColumn, findHeaderRowIndex, normalizeHeader } from './vn-text';
import type { SheetAoaMap } from './types';

// Chỉ giữ các sheet mà engine thực sự đọc: Lức 1 / Lức 2 / Lức NSX và các sheet Lúa khô / Lúa tươi.
const KEEP_EXACT = new Set(['LUC 1', 'LUC 2', 'LUC NSX']);

// Với sheet nguồn (Lúa khô / Lúa tươi) chỉ cần các cột tra cứu: Mã Lô, KSC, Nhà cung cấp/Khách hàng, Địa điểm cân, Ngày cân.
const MASTER_KEEP_TOKENS: string[][] = [
  ['MA', 'LO'],
  ['NHAN', 'VIEN'],
  ['KHACH', 'HANG'],
  ['NHA', 'CUNG', 'CAP'],
  ['DIA', 'DIEM', 'CAN'],
  ['NGAY', 'CAN'],
];

export function shouldKeepSheet(name: string): boolean {
  const norm = normalizeHeader(name);
  return KEEP_EXACT.has(norm) || norm.startsWith('LUA');
}

/** Ngày từ SheetJS là UTC-based (serial Excel), nên lấy theo UTC để ra đúng ngày gốc trong file. */
function toCellValue(v: unknown): unknown {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const y = v.getUTCFullYear();
    const m = String(v.getUTCMonth() + 1).padStart(2, '0');
    const d = String(v.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return v;
}

/** Bỏ dòng trống và cột trống ở cuối mỗi dòng để payload nhỏ nhất có thể. */
function compactRows(rows: unknown[][]): unknown[][] {
  return rows
    .map((r) => {
      const a = r.slice();
      while (a.length && (a[a.length - 1] === null || a[a.length - 1] === '')) a.pop();
      return a;
    })
    .filter((r) => r.length > 0);
}

/** Sheet nguồn: cắt từ dòng tiêu đề và chỉ giữ các cột tra cứu. Engine tự dò tiêu đề nên không cần giữ dòng trên. */
function projectMasterSheet(rows: unknown[][]): unknown[][] {
  const headerIdx = findHeaderRowIndex(rows, [['MA', 'LO'], ['NGAY']], 10);
  if (headerIdx === -1) return compactRows(rows);
  const header = rows[headerIdx];
  const keepIdx: number[] = [];
  header.forEach((cell, i) => {
    const n = normalizeHeader(cell);
    if (n && MASTER_KEEP_TOKENS.some((toks) => toks.every((t) => n.includes(t)))) keepIdx.push(i);
  });
  if (keepIdx.length === 0) return compactRows(rows.slice(headerIdx));
  const projected = rows.slice(headerIdx).map((r) => keepIdx.map((i) => (r[i] ?? null)));
  return compactRows(projected);
}

/**
 * Đọc file Excel ngay trên trình duyệt và chỉ trả về phần cần thiết dưới dạng mảng 2 chiều.
 * Lý do: gửi nguyên file lên Vercel vượt giới hạn body ~4.5MB của serverless function.
 */
export async function extractNeededSheets(file: File): Promise<SheetAoaMap> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const out: SheetAoaMap = {};
  for (const name of wb.SheetNames) {
    if (!shouldKeepSheet(name)) continue;
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null }) as unknown[][];
    const isMaster = normalizeHeader(name).startsWith('LUA');
    const converted = rows.map((r) => r.map(toCellValue));
    out[name] = isMaster ? projectMasterSheet(converted) : compactRows(converted);
  }
  return out;
}