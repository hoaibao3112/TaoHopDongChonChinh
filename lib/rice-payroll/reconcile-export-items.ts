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

function findSubsetIndicesForTarget(tonsList: number[], targetTons: number): Set<number> | null {
  const targetScaled = Math.round(targetTons * 1000);
  if (targetScaled === 0) return new Set();
  if (targetScaled < 0) return null;
  const n = tonsList.length;
  // DP map: sum (scaled by 1000) -> array of indices
  const dp = new Map<number, number[]>();
  dp.set(0, []);

  for (let i = 0; i < n; i++) {
    const t = Math.round(tonsList[i] * 1000);
    if (t <= 0) continue;
    const entries = Array.from(dp.entries());
    for (const [sum, idxs] of entries) {
      const next = sum + t;
      if (next <= targetScaled && !dp.has(next)) {
        dp.set(next, [...idxs, i]);
        if (next === targetScaled) {
          return new Set(dp.get(targetScaled)!);
        }
      }
    }
  }
  return dp.has(targetScaled) ? new Set(dp.get(targetScaled)!) : null;
}

function makeManualPayload(
  date: string,
  roundedTons: number,
  isCoTro: boolean,
  unitPrice: number,
  defaultFacility: string,
  customerLabel = 'SỔ TAY CÔNG NHẬT'
): ExportBatchPayload {
  return {
    weighDate: date,
    purchaser: '',
    customer: customerLabel,
    vehicle: '',
    riceType: '',
    freshWeightKg: null,
    freshBoVehicle: '',
    dryDate: date,
    dryFacility: defaultFacility,
    dryWeightKg: Math.round(roundedTons * 1000),
    roundedTons,
    dischargeDate: date,
    dryVehicle: '',
    isCoTro,
    unitPrice,
  };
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

  // Hợp nhất tất cả các ngày từ batches lẫn bảng lương rows (tránh mất ngày chỉ nhập tay)
  const allDates = new Set<string>();
  for (const d of batchesByDate.keys()) {
    if (d) allDates.add(d);
  }
  for (const r of rows) {
    const d = (r.date || '').trim();
    if (d && (r.tonsCoTro > 0 || r.tonsKhongTro > 0)) {
      allDates.add(d);
    }
  }

  for (const date of allDates) {
    const dayBatches = batchesByDate.get(date) || [];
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

    // Ngày chưa nhập số trên bảng lương (hoặc cả 2 = 0): xuất nguyên trạng từ batches nếu có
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

    // Ngày chỉ nhập tay trên bảng lương mà không có mẻ nào trong File Lúa Master
    if (baseList.length === 0) {
      if (dayRow.tonsCoTro > 0) {
        result.push(makeManualPayload(date, dayRow.tonsCoTro, true, priceCo, defaultFacility));
      }
      if (dayRow.tonsKhongTro > 0) {
        result.push(makeManualPayload(date, dayRow.tonsKhongTro, false, priceKhong, defaultFacility));
      }
      continue;
    }

    const curCo = baseList.filter((x) => x.isCo).reduce((s, x) => s + x.tons, 0);
    const curKhong = baseList.filter((x) => !x.isCo).reduce((s, x) => s + x.tons, 0);

    // Nếu batchOverrides đã khớp sẵn với số tấn trên bảng lương thì giữ nguyên
    if (
      Math.abs(curCo - dayRow.tonsCoTro) < 1e-6 &&
      Math.abs(curKhong - dayRow.tonsKhongTro) < 1e-6
    ) {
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

    const totalBatchTons = curCo + curKhong;
    const totalRowTons = dayRow.tonsCoTro + dayRow.tonsKhongTro;

    // Nếu tổng tấn các mẻ trong ngày khớp với tổng tấn bảng lương -> thử tìm tập con chính xác cho Có Trở
    if (Math.abs(totalBatchTons - totalRowTons) < 1e-6) {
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

      const tonsArr = baseList.map((x) => x.tons);
      const subsetCo = findSubsetIndicesForTarget(tonsArr, dayRow.tonsCoTro);
      if (subsetCo) {
        baseList.forEach((item, idx) => {
          const isCo = subsetCo.has(idx);
          result.push(
            toPayload(item.batch, item.tons, isCo, isCo ? priceCo : priceKhong, defaultFacility)
          );
        });
        continue;
      }
    }

    // Trường hợp tổng tấn khác nhau hoặc không có tập con nguyên:
    // Phân bổ tuần tự chính xác đúng dayRow.tonsCoTro + dayRow.tonsKhongTro, bù hoặc cắt để KHỚP 100% tiền
    let remainCo = dayRow.tonsCoTro;
    let remainKhong = dayRow.tonsKhongTro;

    for (const item of baseList) {
      let rem = item.tons;
      if (rem > 0 && remainCo > 0) {
        const take = Math.min(rem, remainCo);
        result.push(toPayload(item.batch, take, true, priceCo, defaultFacility));
        remainCo = Math.round((remainCo - take) * 1000) / 1000;
        rem = Math.round((rem - take) * 1000) / 1000;
      }
      if (rem > 0 && remainKhong > 0) {
        const take = Math.min(rem, remainKhong);
        result.push(toPayload(item.batch, take, false, priceKhong, defaultFacility));
        remainKhong = Math.round((remainKhong - take) * 1000) / 1000;
      }
    }

    // Nếu số tấn nhập trên bảng lương nhiều hơn tổng các mẻ -> bù thêm dòng SỔ TAY
    if (remainCo > 1e-6) {
      result.push(
        makeManualPayload(date, remainCo, true, priceCo, defaultFacility, 'SỔ TAY CÔNG NHẬT (BÙ)')
      );
    }
    if (remainKhong > 1e-6) {
      result.push(
        makeManualPayload(date, remainKhong, false, priceKhong, defaultFacility, 'SỔ TAY CÔNG NHẬT (BÙ)')
      );
    }
  }

  return result;
}
