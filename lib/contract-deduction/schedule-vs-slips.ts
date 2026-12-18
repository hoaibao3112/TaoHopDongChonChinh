import { removeVietnameseTones } from '../dang-tai/unaccent';
import type { ScannedScheduleRow } from '../lich-hop-dong/scan-image';
import { normalizeRiceCategoryKey, normalizeSupplierKey } from './contract-parser';
import type { RiceExtractionResult, RiceSlipCandidate, RiceSourceKind } from './types';

export type ScheduleCheckKind =
  | 'missing_slip'
  | 'unscheduled_slip'
  | 'category_mismatch'
  | 'matched';

export interface ScheduleBucket {
  key: string;
  supplier: string;
  supplierNorm: string;
  source: RiceSourceKind;
  riceTypes: string[];
  contractNos: string[];
  plannedKg: number;
  kcsList: string[];
  plannedVehicles: string[];
  notes: string[];
}

export interface SlipBucket {
  key: string;
  supplier: string;
  supplierNorm: string;
  source: RiceSourceKind;
  slipCount: number;
  contractNos: string[];
  actualKg: number;
  totalDeposit: number;
  vehicles: string[];
  rowNumbers: number[];
}

export interface ScheduleVsSlipsItem {
  ackKey: string;
  kind: ScheduleCheckKind;
  supplier: string;
  source: RiceSourceKind;
  schedule: ScheduleBucket | null;
  actual: SlipBucket | null;
  kgDiff: number | null;
  message: string;
}

export interface ScheduleVsSlipsResult {
  targetDateIso: string;
  scheduleDateIso: string;
  items: ScheduleVsSlipsItem[];
  summary: {
    totalPlanned: number;
    totalActual: number;
    missingCount: number;
    unscheduledCount: number;
    categoryMismatchCount: number;
    matchedCount: number;
  };
}

function normalizeAsciiUpper(raw: string): string {
  return removeVietnameseTones(raw || '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function isNonIntakeScheduleRow(row: ScannedScheduleRow): boolean {
  const sup = normalizeAsciiUpper(row.supplier);
  if (!sup) return true;
  if (
    sup === 'CHOT LUA' ||
    sup === 'TRONG' ||
    sup.includes('TONG CONG') ||
    sup.includes('KE HOACH')
  ) {
    return true;
  }
  return false;
}

function inferSourceKind(riceType: string): RiceSourceKind {
  return normalizeRiceCategoryKey(riceType) === 'KHO' ? 'dry' : 'fresh';
}

function appendUnique(list: string[], value: string) {
  const v = value.trim();
  if (v && !list.includes(v)) list.push(v);
}

function splitVehicleCell(raw: string): string[] {
  return (raw || '')
    .split(/[\n,;]+/)
    .map((s) => s.replace(/^\d+\.\s*/, '').trim())
    .filter(Boolean);
}

/** Gom nhóm các dòng NCC nhận hàng từ ảnh lịch theo (NCC chuẩn hóa, Tươi/Khô). */
export function buildScheduleBuckets(rows: ScannedScheduleRow[]): ScheduleBucket[] {
  const map = new Map<string, ScheduleBucket>();

  for (const row of rows) {
    if (isNonIntakeScheduleRow(row)) continue;
    const supplierNorm = normalizeSupplierKey(row.supplier);
    if (!supplierNorm) continue;

    const source = inferSourceKind(row.riceType);
    const key = `${supplierNorm}|${source}`;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        key,
        supplier: row.supplier.trim().toUpperCase(),
        supplierNorm,
        source,
        riceTypes: [],
        contractNos: [],
        plannedKg: 0,
        kcsList: [],
        plannedVehicles: [],
        notes: [],
      };
      map.set(key, bucket);
    }

    bucket.plannedKg += Number.isFinite(row.quantityKg) ? row.quantityKg : 0;
    appendUnique(bucket.riceTypes, row.riceType.toUpperCase());
    appendUnique(bucket.contractNos, row.contractNo.trim() || '0');
    appendUnique(bucket.kcsList, row.kcs.trim().toUpperCase());
    splitVehicleCell(row.receiveVehicle).forEach((v) => appendUnique(bucket.plannedVehicles, v.toUpperCase()));
    appendUnique(bucket.notes, row.note.trim().toUpperCase());
  }

  return Array.from(map.values());
}

/** Gom tất cả phiếu cân trong ngày (cả có HĐ lẫn phiếu 00 ngoài HĐ) theo (NCC chuẩn hóa, Tươi/Khô). */
export function buildSlipBuckets(slips: RiceSlipCandidate[]): SlipBucket[] {
  const map = new Map<string, SlipBucket>();

  for (const s of slips) {
    const supplierNorm = normalizeSupplierKey(s.nhaCungCap);
    if (!supplierNorm) continue;
    const key = `${supplierNorm}|${s.source}`;

    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        key,
        supplier: s.nhaCungCap,
        supplierNorm,
        source: s.source,
        slipCount: 0,
        contractNos: [],
        actualKg: 0,
        totalDeposit: 0,
        vehicles: [],
        rowNumbers: [],
      };
      map.set(key, bucket);
    }

    bucket.slipCount += 1;
    bucket.actualKg += s.soLuongKg;
    bucket.totalDeposit += s.truCoc;
    appendUnique(bucket.contractNos, (s.soHd || '00').trim());
    appendUnique(bucket.vehicles, s.phuongTien.trim());
    bucket.rowNumbers.push(s.rowNumber);
  }

  return Array.from(map.values());
}

function makeAckKey(
  targetDateIso: string,
  kind: ScheduleCheckKind,
  supplierNorm: string,
  source: RiceSourceKind
): string {
  return `${targetDateIso}|${kind}|${supplierNorm}|${source}`;
}

function sourceLabelVi(source: RiceSourceKind): string {
  return source === 'fresh' ? 'Lúa Tươi' : 'Lúa Khô';
}

/**
 * Đối chiếu 2 chiều giữa Ảnh Lịch Nhận Hàng và tất cả phiếu của ngày kiểm tra trong 2 File Lúa (gồm cả phiếu 00).
 * Ưu tiên xếp cảnh báo chưa khớp (Thiếu phiếu, Ngoài lịch, Lệch file Tươi/Khô) lên trước mục Khớp lịch.
 */
export function reconcileScheduleWithSlips(
  scannedRows: ScannedScheduleRow[],
  riceExtraction: RiceExtractionResult,
  scheduleDateIso = ''
): ScheduleVsSlipsResult {
  const targetDateIso = riceExtraction.targetDateIso;
  const planned = buildScheduleBuckets(scannedRows);
  const allSlips = [
    ...riceExtraction.contractSlips,
    ...riceExtraction.outsideOrNoContractSlips,
  ];
  const actual = buildSlipBuckets(allSlips);

  const actualByKey = new Map(actual.map((a) => [a.key, a]));
  const matchedActualKeys = new Set<string>();
  const matchedPlannedKeys = new Set<string>();
  const items: ScheduleVsSlipsItem[] = [];

  // Bước 1: Khớp chuẩn theo (supplierNorm, source)
  for (const p of planned) {
    const a = actualByKey.get(p.key);
    if (!a) continue;
    matchedPlannedKeys.add(p.key);
    matchedActualKeys.add(a.key);

    const kgDiff = a.actualKg - p.plannedKg;
    const diffText =
      p.plannedKg > 0
        ? ` (lệch ${kgDiff >= 0 ? '+' : ''}${Math.round(kgDiff).toLocaleString('vi-VN')} kg so với lịch)`
        : '';

    items.push({
      ackKey: makeAckKey(targetDateIso, 'matched', p.supplierNorm, p.source),
      kind: 'matched',
      supplier: p.supplier,
      source: p.source,
      schedule: p,
      actual: a,
      kgDiff,
      message: `Đã lên ${a.slipCount} phiếu (${Math.round(a.actualKg).toLocaleString('vi-VN')} kg) ở File ${sourceLabelVi(p.source)}${diffText}.`,
    });
  }

  // Bước 2: Phần dư chưa khớp thử ghép chéo Tươi <-> Khô theo supplierNorm
  const unmatchedPlanned = planned.filter((p) => !matchedPlannedKeys.has(p.key));
  const unmatchedActualBySup = new Map<string, SlipBucket[]>();
  for (const a of actual) {
    if (matchedActualKeys.has(a.key)) continue;
    const arr = unmatchedActualBySup.get(a.supplierNorm) ?? [];
    arr.push(a);
    unmatchedActualBySup.set(a.supplierNorm, arr);
  }

  for (const p of unmatchedPlanned) {
    const crossList = unmatchedActualBySup.get(p.supplierNorm);
    const cross = crossList?.find((a) => !matchedActualKeys.has(a.key));
    if (cross) {
      matchedPlannedKeys.add(p.key);
      matchedActualKeys.add(cross.key);
      items.push({
        ackKey: makeAckKey(targetDateIso, 'category_mismatch', p.supplierNorm, p.source),
        kind: 'category_mismatch',
        supplier: p.supplier,
        source: p.source,
        schedule: p,
        actual: cross,
        kgDiff: cross.actualKg - p.plannedKg,
        message: `Lịch ghi ${sourceLabelVi(p.source)} (${p.riceTypes.join(', ')}), nhưng phiếu lại nhập ở File ${sourceLabelVi(cross.source)} (dòng ${cross.rowNumbers.join(', ')}).`,
      });
      continue;
    }

    items.push({
      ackKey: makeAckKey(targetDateIso, 'missing_slip', p.supplierNorm, p.source),
      kind: 'missing_slip',
      supplier: p.supplier,
      source: p.source,
      schedule: p,
      actual: null,
      kgDiff: null,
      message: `Có trong Ảnh Lịch Nhận Hàng (${sourceLabelVi(p.source)} · ${Math.round(p.plannedKg).toLocaleString('vi-VN')} kg) nhưng CHƯA thấy phiếu trong 2 File Lúa ngày này.`,
    });
  }

  // Bước 3: Phiếu có trong File Lúa nhưng không có trong Ảnh Lịch
  for (const a of actual) {
    if (matchedActualKeys.has(a.key)) continue;
    items.push({
      ackKey: makeAckKey(targetDateIso, 'unscheduled_slip', a.supplierNorm, a.source),
      kind: 'unscheduled_slip',
      supplier: a.supplier,
      source: a.source,
      schedule: null,
      actual: a,
      kgDiff: null,
      message: `Có ${a.slipCount} phiếu (${Math.round(a.actualKg).toLocaleString('vi-VN')} kg, HĐ: ${a.contractNos.join(', ')}) ở File ${sourceLabelVi(a.source)} (dòng ${a.rowNumbers.join(', ')}) nhưng KHÔNG thấy trong Ảnh Lịch Nhận Hàng.`,
    });
  }

  const order: Record<ScheduleCheckKind, number> = {
    missing_slip: 0,
    unscheduled_slip: 1,
    category_mismatch: 2,
    matched: 3,
  };
  items.sort((a, b) => order[a.kind] - order[b.kind] || a.supplier.localeCompare(b.supplier, 'vi'));

  return {
    targetDateIso,
    scheduleDateIso,
    items,
    summary: {
      totalPlanned: planned.length,
      totalActual: actual.length,
      missingCount: items.filter((i) => i.kind === 'missing_slip').length,
      unscheduledCount: items.filter((i) => i.kind === 'unscheduled_slip').length,
      categoryMismatchCount: items.filter((i) => i.kind === 'category_mismatch').length,
      matchedCount: items.filter((i) => i.kind === 'matched').length,
    },
  };
}
