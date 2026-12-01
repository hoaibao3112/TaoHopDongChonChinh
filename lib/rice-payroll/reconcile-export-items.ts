import { RiceBatch } from './types';
import { getDefaultClassification, getDefaultTons } from './sample-classification';

export interface ExportBatchPayload {
  weighDate: string;
  purchaser: string;
  customer: string;
  vehicle: string;
  riceType: string;
  freshWeightKg: number | null;
  freshBoVehicle: string;
  dryDate: string;
  dryFacility: string;
  dryWeightKg: number;
  roundedTons: number;
  dischargeDate: string;
  dryVehicle: string;
  isCoTro: boolean;
  unitPrice: number;
}

export interface DayRowSummary {
  date: string;
  tonsCoTro: number;
  tonsKhongTro: number;
  priceCoTro: number;
  priceKhongTro: number;
}

export type BatchOverrideMap = Record<string, { isCoTro?: boolean; tons?: number }>;

function findSubsetIndicesForTarget(tonsList: number[], target: number): Set<number> | null {
  if (target === 0) return new Set();
  if (target < 0) return null;
  const n = tonsList.length;
  // DP map: sum -> array of indices
  const dp = new Map<number, number[]>();
  dp.set(0, []);

  for (let i = 0; i < n; i++) {
    const t = Math.round(tonsList[i]);
    if (t <= 0) continue;
    const entries = Array.from(dp.entries());
    for (const [sum, idxs] of entries) {
      const next = sum + t;
      if (next <= target && !dp.has(next)) {
        dp.set(next, [...idxs, i]);
        if (next === target) {
          return new Set(dp.get(target)!);
        }
      }
    }
  }
  return dp.has(target) ? new Set(dp.get(target)!) : null;
}

function toPayload(
  b: RiceBatch,
  roundedTons: number,
  isCoTro: boolean,
  unitPrice: number,
  defaultFacility: string
): ExportBatchPayload {
  return {
    weighDate: b.weighDate || b.dryDate || '',
    purchaser: b.purchaser || '',
    customer: b.customerName || '',
    vehicle: b.vehicleName || '',
    riceType: b.riceType || 'OM18',
    freshWeightKg: b.freshWeightKg || null,
    freshBoVehicle: b.freshBoVehicle || '',
    dryDate: b.dryDate || '',
    dryFacility: b.dryFacility || defaultFacility,
    dryWeightKg: b.dryWeightKg,
    roundedTons,
    dischargeDate: b.dischargeDate || '',
    dryVehicle: b.dryVehicle || '',
    isCoTro,
    unitPrice,
  };
}

/**
 * Đảm bảo danh sách mẻ lúa xuất Excel (items) KHỚP 100% số tấn Có Trở / Không Trở
 * và Tổng Tiền với bảng lương đang hiển thị trên màn hình (rows).
 */
export function buildReconciledExportItems(
  monthBatches: RiceBatch[],
  rows: DayRowSummary[],
  batchOverrides: BatchOverrideMap,
  selectedFacilityKey: 'CS1' | 'CS2',
  masterPriceCoTro: number,
  masterPriceKhongTro: number
): ExportBatchPayload[] {
  const defaultFacility = selectedFacilityKey === 'CS2' ? 'CƠ SỞ II' : 'CƠ SỞ I';
  const rowByDate = new Map(rows.map((r) => [r.date.trim(), r]));
  const batchesByDate = new Map<string, RiceBatch[]>();

  for (const b of monthBatches) {
    const d = (b.dischargeDate || '').trim();
    const list = batchesByDate.get(d) || [];
    list.push(b);
    batchesByDate.set(d, list);
  }

  const result: ExportBatchPayload[] = [];

  for (const [date, dayBatches] of batchesByDate.entries()) {
    const dayRow = rowByDate.get(date);
    const priceCo = dayRow?.priceCoTro ?? masterPriceCoTro;
    const priceKhong = dayRow?.priceKhongTro ?? masterPriceKhongTro;

    const baseList = dayBatches.map((b) => {
      const isCo =
        batchOverrides[b.id]?.isCoTro !== undefined
          ? Boolean(batchOverrides[b.id].isCoTro)
          : getDefaultClassification(b);
      const tons =
        batchOverrides[b.id]?.tons !== undefined
          ? batchOverrides[b.id].tons!
          : getDefaultTons(b);
      return { batch: b, isCo, tons };
    });

    if (!dayRow || (dayRow.tonsCoTro === 0 && dayRow.tonsKhongTro === 0)) {
      for (const item of baseList) {
        result.push(
          toPayload(
            item.batch,
            item.tons,
            item.isCo,
            item.isCo ? priceCo : priceKhong,
            defaultFacility
          )
        );
      }
      continue;
    }

    const curCo = baseList.filter((x) => x.isCo).reduce((s, x) => s + x.tons, 0);
    const curKhong = baseList.filter((x) => !x.isCo).reduce((s, x) => s + x.tons, 0);

    // Nếu batchOverrides đã khớp sẵn với số tấn trên bảng lương thì giữ nguyên
    if (curCo === dayRow.tonsCoTro && curKhong === dayRow.tonsKhongTro) {
      for (const item of baseList) {
        result.push(
          toPayload(
            item.batch,
            item.tons,
            item.isCo,
            item.isCo ? priceCo : priceKhong,
            defaultFacility
          )
        );
      }
      continue;
    }

    // Nếu 1 trong 2 cột bằng 0 -> gán toàn bộ mẻ trong ngày theo cột còn lại
    if (dayRow.tonsKhongTro === 0) {
      for (const item of baseList) {
        result.push(toPayload(item.batch, item.tons, true, priceCo, defaultFacility));
      }
      continue;
    }
    if (dayRow.tonsCoTro === 0) {
      for (const item of baseList) {
        result.push(toPayload(item.batch, item.tons, false, priceKhong, defaultFacility));
      }
      continue;
    }

    // Trường hợp cả Có Trở & Không Trở > 0: tìm tập con khớp đúng dayRow.tonsCoTro
    const tonsArr = baseList.map((x) => x.tons);
    const subsetCo = findSubsetIndicesForTarget(tonsArr, Math.round(dayRow.tonsCoTro));
    if (subsetCo) {
      baseList.forEach((item, idx) => {
        const isCo = subsetCo.has(idx);
        result.push(
          toPayload(item.batch, item.tons, isCo, isCo ? priceCo : priceKhong, defaultFacility)
        );
      });
      continue;
    }

    // Fallback nếu không có tập con nguyên khớp chính xác: phân bổ tuần tự và tách mẻ ranh giới
    let remainCo = dayRow.tonsCoTro;
    for (const item of baseList) {
      if (remainCo >= item.tons) {
        result.push(toPayload(item.batch, item.tons, true, priceCo, defaultFacility));
        remainCo -= item.tons;
      } else if (remainCo > 0) {
        result.push(toPayload(item.batch, remainCo, true, priceCo, defaultFacility));
        result.push(
          toPayload(item.batch, item.tons - remainCo, false, priceKhong, defaultFacility)
        );
        remainCo = 0;
      } else {
        result.push(toPayload(item.batch, item.tons, false, priceKhong, defaultFacility));
      }
    }
  }

  return result;
}
