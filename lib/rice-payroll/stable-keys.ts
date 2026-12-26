import type { HuskMonthlyRecord } from '@/lib/husk/monthlyTypes';
import type { NSXTMEntry, NSXTMEntryOrigin } from './nsx-tm-types';
import type { RiceBatch } from './types';

/**
 * Chuẩn hóa từng thành phần khóa để so khớp ổn định, bất kể khoảng trắng thừa hay hoa/thường.
 */
export function normKeyPart(val: unknown): string {
  return String(val ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Băm chuỗi ASCII/UTF-8 tất định bằng FNV-1a (trả về hex 8 ký tự gọn nhẹ).
 */
export function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Chuẩn hóa chuỗi ngày về DD/MM/YYYY để khóa khớp ổn định giữa các nguồn.
 */
export function normalizeDateKeyPart(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    return `${iso[3].padStart(2, '0')}/${iso[2].padStart(2, '0')}/${iso[1]}`;
  }
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) {
    return `${dmy[1].padStart(2, '0')}/${dmy[2].padStart(2, '0')}/${dmy[3]}`;
  }
  return normKeyPart(s);
}

/**
 * Tạo chuỗi cơ sở nhận diện 1 mẻ trong File Lúa Master.
 * Cố tình KHÔNG đưa `dischargeDate` (Cột AE) và `dryVehicle` (Cột AG) vào khóa:
 * khi lô lúa mới sấy xong rồi mấy ngày sau mới điền ngày xuống lúa khô trên Excel, ID vẫn giữ nguyên 100%.
 */
export function buildBatchStableBaseKey(batch: {
  batchCode?: string;
  dryDate?: string;
  weighDate?: string;
  dryFacility?: string;
  customerName?: string;
  vehicleName?: string;
  riceType?: string;
  dryWeightKg?: number;
}): string {
  return [
    normKeyPart(batch.batchCode),
    normalizeDateKeyPart(batch.dryDate || batch.weighDate || ''),
    normKeyPart(batch.dryFacility),
    normKeyPart(batch.customerName),
    normKeyPart(batch.vehicleName),
    normKeyPart(batch.riceType),
    String(Math.round(batch.dryWeightKg || 0)),
  ].join('|');
}

export function buildBatchStableId(baseKey: string, occurrence = 1): string {
  const hash = fnv1aHex(baseKey);
  return occurrence > 1 ? `sb-${hash}-${occurrence}` : `sb-${hash}`;
}

/**
 * Chuyển đổi an toàn mọi map chỉnh sửa theo `batchId` (teamAssignmentMap, customTonsMap,
 * batchOverrides, xuatTroOverrides, customBatchPrices...) từ khóa cũ `batch-${r}-${batchCode}`
 * sang khóa ổn định `sb-...` mà vẫn giữ nguyên các khóa chưa gặp (ví dụ tháng lưu trữ).
 */
export function migrateBatchKeyedMap<V>(
  existingMap: Record<string, V> | undefined | null,
  batches: Pick<RiceBatch, 'id' | 'legacyId'>[]
): Record<string, V> {
  if (!existingMap || typeof existingMap !== 'object') return {};
  const result: Record<string, V> = { ...existingMap };

  for (const batch of batches) {
    if (!batch?.id) continue;
    if (result[batch.id] !== undefined) continue;
    if (batch.legacyId && result[batch.legacyId] !== undefined) {
      result[batch.id] = result[batch.legacyId];
      if (batch.legacyId !== batch.id) {
        delete result[batch.legacyId];
      }
    }
  }
  return result;
}

/**
 * Tra cứu giá trị từ map hỗ trợ đồng thời cả ID ổn định mới lẫn ID cũ `legacyId`.
 */
export function resolveBatchMapValue<V>(
  map: Record<string, V> | undefined | null,
  batch: Pick<RiceBatch, 'id' | 'legacyId'>
): V | undefined {
  if (!map) return undefined;
  if (batch.id && map[batch.id] !== undefined) return map[batch.id];
  if (batch.legacyId && map[batch.legacyId] !== undefined) return map[batch.legacyId];
  return undefined;
}

export function getNsxTmEffectiveOrigin(
  entry: Pick<NSXTMEntry, 'entryOrigin' | 'source' | 'isManual' | 'splitFromId'>
): NSXTMEntryOrigin {
  if (entry.isManual || entry.splitFromId) return 'MANUAL';
  if (entry.entryOrigin) return entry.entryOrigin;
  if (entry.source === 'LUA_KHO') return 'FILE_KHO';
  if (entry.source === 'LUA_TUOI') return 'FILE_TUOI';
  return 'MANUAL';
}

/**
 * Tạo `sourceKey` ổn định cho dòng Nhập Sấy NSX TM đọc từ File Lúa Tươi / Lúa Khô / File Xay NSX.
 */
export function buildNsxTmSourceBaseKey(entry: {
  entryOrigin?: NSXTMEntryOrigin;
  source?: string;
  date?: string;
  lotCodes?: string[];
  customerName?: string;
  vehicleName?: string;
  riceType?: string;
  weightKg?: number;
}): string {
  const origin = entry.entryOrigin || (entry.source === 'LUA_KHO' ? 'FILE_KHO' : 'FILE_TUOI');
  const lots = Array.isArray(entry.lotCodes)
    ? Array.from(new Set(entry.lotCodes.map((c) => normKeyPart(c)).filter(Boolean)))
        .sort()
        .join(',')
    : '';
  return [
    normKeyPart(origin),
    normalizeDateKeyPart(entry.date),
    lots,
    normKeyPart(entry.customerName),
    normKeyPart(entry.vehicleName),
    normKeyPart(entry.riceType),
    String(Math.round(entry.weightKg || 0)),
  ].join('|');
}

export function buildNsxTmSourceKey(
  entry: Parameters<typeof buildNsxTmSourceBaseKey>[0],
  occurrence = 1
): string {
  const hash = fnv1aHex(buildNsxTmSourceBaseKey(entry));
  return occurrence > 1 ? `nsx-${hash}-${occurrence}` : `nsx-${hash}`;
}

/**
 * Gán đồng bộ `sourceKey` (và `id` ổn định theo khóa đó) cho danh sách dòng mới parse từ Excel,
 * tự tăng hậu tố `#2`, `#3` nếu có nhiều chuyến giống hệt nhau trong cùng một file.
 */
export function assignSequentialNsxTmSourceKeys(entries: NSXTMEntry[]): NSXTMEntry[] {
  const occMap = new Map<string, number>();
  return entries.map((entry) => {
    const baseKey = buildNsxTmSourceBaseKey(entry);
    const occ = (occMap.get(baseKey) || 0) + 1;
    occMap.set(baseKey, occ);
    const sourceKey = buildNsxTmSourceKey(entry, occ);
    return {
      ...entry,
      id: sourceKey,
      sourceKey,
    };
  });
}

/**
 * Chữ ký dự phòng để nhận diện các dòng NSX TM đã lưu trước khi có `sourceKey`.
 */
export function buildNsxTmLegacySignature(
  entry: Pick<
    NSXTMEntry,
    'entryOrigin' | 'source' | 'date' | 'roundedTons' | 'customerName' | 'vehicleName'
  >
): string {
  const origin = entry.entryOrigin || (entry.source === 'LUA_KHO' ? 'FILE_KHO' : 'FILE_TUOI');
  return [
    normKeyPart(origin),
    normalizeDateKeyPart(entry.date),
    String(entry.roundedTons || 0),
    normKeyPart(entry.customerName),
    normKeyPart(entry.vehicleName),
  ].join('|');
}

/**
 * Tạo `sourceKey` ổn định cho bản ghi Xuất Trấu theo tháng khi bóc tách hoặc nhập liệu.
 */
export function buildHuskSourceBaseKey(
  record: Pick<HuskMonthlyRecord, 'date' | 'type' | 'vehicle' | 'customer' | 'weightKg'>
): string {
  return [
    normalizeDateKeyPart(record.date),
    normKeyPart(record.type),
    normKeyPart(record.vehicle),
    normKeyPart(record.customer),
    String(Math.round(record.weightKg || 0)),
  ].join('|');
}

export function buildHuskSourceKey(
  record: Parameters<typeof buildHuskSourceBaseKey>[0],
  occurrence = 1
): string {
  const hash = fnv1aHex(buildHuskSourceBaseKey(record));
  return occurrence > 1 ? `hk-${hash}-${occurrence}` : `hk-${hash}`;
}
