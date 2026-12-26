import { getMonthKeyFromDate } from './month-utils';
import { NSXTMEntry, NSXTMEntryOrigin, NSXTMTeamKey } from './nsx-tm-types';
import {
  applySayUnitPricesToEntries,
  autoAssignAlternating2Days,
  dedupDryTransferEntries,
  parseDateSortKey,
  parseVnDate,
} from './nsx-tm-utils';
import {
  buildNsxTmLegacySignature,
  buildNsxTmSourceKey,
  getNsxTmEffectiveOrigin,
  migrateBatchKeyedMap,
  normKeyPart,
} from './stable-keys';
import type { RiceBatch } from './types';

function sortVnDatesAscending(dates: Iterable<string>): string[] {
  return Array.from(new Set(Array.from(dates).filter(Boolean))).sort(
    (a, b) => parseVnDate(a) - parseVnDate(b)
  );
}

function collectBatchMonths(b: Pick<RiceBatch, 'dryDate' | 'dischargeDate'>): string[] {
  const res: string[] = [];
  const dryM = getMonthKeyFromDate(b.dryDate);
  if (dryM) res.push(dryM);
  const disM = getMonthKeyFromDate(b.dischargeDate);
  if (disM && disM !== dryM) res.push(disM);
  return res;
}

export interface MergeMasterBatchesResult {
  batches: RiceBatch[];
  dates: string[];
  addedCount: number;
  updatedCount: number;
  preservedEditedCount: number;
  preservedArchivedCount: number;
}

/**
 * Trộn File Lúa Master mới với danh sách lô đang có:
 * - Các tháng KHÔNG có mặt trong file mới (người dùng cắt bớt tháng cũ cho nhẹ file): giữ nguyên 100%.
 * - Các tháng CÓ mặt trong file mới: cập nhật bằng file mới + giữ lại mọi lô đã có chỉnh sửa trên web (`protectedKeys`).
 */
export function mergeMasterBatches(
  prevBatches: RiceBatch[],
  nextBatches: RiceBatch[],
  protectedKeys?: Set<string>
): MergeMasterBatchesResult {
  if (!nextBatches || nextBatches.length === 0) {
    const fallbackDates = new Set<string>();
    prevBatches.forEach((b) => {
      if (b.dischargeDate) fallbackDates.add(b.dischargeDate);
      if (b.dryDate) fallbackDates.add(b.dryDate);
    });
    return {
      batches: prevBatches,
      dates: sortVnDatesAscending(fallbackDates),
      addedCount: 0,
      updatedCount: 0,
      preservedEditedCount: 0,
      preservedArchivedCount: prevBatches.length,
    };
  }

  const coveredMonths = new Set<string>();
  const nextById = new Map<string, RiceBatch>();
  for (const b of nextBatches) {
    nextById.set(b.id, b);
    for (const m of collectBatchMonths(b)) {
      coveredMonths.add(m);
    }
  }

  const prevLookup = new Set<string>();
  for (const p of prevBatches) {
    if (p.id) prevLookup.add(p.id);
    if (p.legacyId) prevLookup.add(p.legacyId);
  }

  let addedCount = 0;
  let updatedCount = 0;
  for (const b of nextBatches) {
    const existed = prevLookup.has(b.id) || Boolean(b.legacyId && prevLookup.has(b.legacyId));
    if (existed) updatedCount++;
    else addedCount++;
  }

  const result: RiceBatch[] = [...nextBatches];
  const seenIds = new Set<string>(nextBatches.map((b) => b.id));
  const seenLegacyIds = new Set<string>(
    nextBatches.map((b) => b.legacyId).filter((v): v is string => Boolean(v))
  );

  let preservedEditedCount = 0;
  let preservedArchivedCount = 0;

  for (const prev of prevBatches) {
    if (seenIds.has(prev.id) || seenLegacyIds.has(prev.id)) continue;
    if (prev.legacyId && seenLegacyIds.has(prev.legacyId)) continue;

    const months = collectBatchMonths(prev);
    const touchesCoveredMonth = months.some((m) => coveredMonths.has(m));
    const isProtected = Boolean(
      protectedKeys &&
        (protectedKeys.has(prev.id) || (prev.legacyId && protectedKeys.has(prev.legacyId)))
    );

    if (!touchesCoveredMonth) {
      result.push(prev);
      seenIds.add(prev.id);
      preservedArchivedCount++;
    } else if (isProtected) {
      result.push(prev);
      seenIds.add(prev.id);
      preservedEditedCount++;
    }
  }

  const dateSet = new Set<string>();
  for (const b of result) {
    if (b.dischargeDate) dateSet.add(b.dischargeDate);
    if (b.dryDate) dateSet.add(b.dryDate);
  }

  return {
    batches: result,
    dates: sortVnDatesAscending(dateSet),
    addedCount,
    updatedCount,
    preservedEditedCount,
    preservedArchivedCount,
  };
}

/**
 * Gom tập key cần bảo vệ khi trộn `master_batches` dựa trên các map chỉnh sửa theo batchId.
 */
export function collectProtectedBatchKeys(
  batches: RiceBatch[],
  ...maps: Array<Record<string, unknown> | undefined | null>
): Set<string> {
  const keys = new Set<string>();
  for (const map of maps) {
    if (!map || typeof map !== 'object') continue;
    const migrated = migrateBatchKeyedMap(map, batches);
    for (const [k, v] of Object.entries(migrated)) {
      if (v !== undefined) keys.add(k);
    }
    for (const k of Object.keys(map)) {
      keys.add(k);
    }
  }
  return keys;
}

export interface MergeableDayRow {
  id: string;
  date: string;
  tonsCoTro: number;
  priceCoTro: number;
  tonsKhongTro: number;
  priceKhongTro: number;
  mode?: 'coTro' | 'khongTro' | 'caHai';
  isManualEdited?: boolean;
}

export interface MergeDayRowsResult<T extends MergeableDayRow> {
  rows: T[];
  addedCount: number;
  updatedCount: number;
  preservedEditedCount: number;
}

/**
 * Trộn bảng ngày công (`DayRow` ở Xuất Lúa CS1 / `XuatNSXTMDayRow` ở Xuất NSX TM)
 * mà không làm mất các dòng đã chỉnh tay (`isManualEdited === true`):
 * - Nếu tháng đang xem không có dữ liệu trong file mới (người dùng cắt bớt tháng cũ): giữ nguyên toàn bộ `prevRows`.
 * - Nếu có dữ liệu mới cho tháng: giữ nguyên dòng đã sửa, cập nhật số tấn cho ngày chưa sửa, thêm ngày mới phát sinh.
 */
export function mergeDayRowsFromBatches<T extends MergeableDayRow>(params: {
  prevRows: T[];
  defaultRows: T[];
  hasMonthDataInExcel: boolean;
  deletedDates?: string[];
  defaultPriceCoTro: number;
  defaultPriceKhongTro: number;
}): MergeDayRowsResult<T> {
  const {
    prevRows,
    defaultRows,
    hasMonthDataInExcel,
    deletedDates = [],
    defaultPriceCoTro,
    defaultPriceKhongTro,
  } = params;

  if (!hasMonthDataInExcel) {
    return {
      rows: prevRows,
      addedCount: 0,
      updatedCount: 0,
      preservedEditedCount: prevRows.filter((r) => r.isManualEdited).length,
    };
  }

  const defaultByDate = new Map<string, T>();
  for (const r of defaultRows) {
    if (r.date) defaultByDate.set(r.date, r);
  }
  const deletedSet = new Set(deletedDates.filter(Boolean));

  const handledDates = new Set<string>();
  const result: T[] = [];
  let addedCount = 0;
  let updatedCount = 0;
  let preservedEditedCount = 0;

  for (const prevRow of prevRows) {
    const isEmptyPlaceholder =
      prevRows.length === 1 &&
      !prevRow.isManualEdited &&
      prevRow.tonsCoTro === 0 &&
      prevRow.tonsKhongTro === 0 &&
      !defaultByDate.has(prevRow.date);

    if (isEmptyPlaceholder && defaultRows.length > 0) {
      continue;
    }

    if (prevRow.isManualEdited) {
      result.push(prevRow);
      if (prevRow.date) handledDates.add(prevRow.date);
      preservedEditedCount++;
      continue;
    }

    const fresh = prevRow.date ? defaultByDate.get(prevRow.date) : undefined;
    if (fresh) {
      result.push({
        ...prevRow,
        tonsCoTro: fresh.tonsCoTro,
        tonsKhongTro: fresh.tonsKhongTro,
        mode: fresh.mode,
      });
      handledDates.add(prevRow.date);
      updatedCount++;
    }
  }

  for (const fresh of defaultRows) {
    if (!fresh.date) continue;
    if (handledDates.has(fresh.date) || deletedSet.has(fresh.date)) continue;
    result.push({
      ...fresh,
      priceCoTro: fresh.priceCoTro || defaultPriceCoTro,
      priceKhongTro: fresh.priceKhongTro || defaultPriceKhongTro,
      isManualEdited: false,
    });
    handledDates.add(fresh.date);
    addedCount++;
  }

  result.sort((a, b) => parseDateSortKey(a.date) - parseDateSortKey(b.date));

  if (result.length === 0) {
    return {
      rows: defaultRows,
      addedCount: defaultRows.length,
      updatedCount: 0,
      preservedEditedCount: 0,
    };
  }

  return {
    rows: result,
    addedCount,
    updatedCount,
    preservedEditedCount,
  };
}

export interface MergeNSXTMResult {
  entries: NSXTMEntry[];
  addedCount: number;
  updatedCount: number;
  preservedEditedCount: number;
  preservedArchivedCount: number;
}

/**
 * Trộn thông minh danh sách Nhập Sấy NSX TM khi người dùng upload lại 1 hoặc nhiều file Excel:
 * - Bảo toàn 100% dòng nhập tay (`isManual`, `splitFromId`), dòng đã sửa trên web (`userEdited`),
 *   dòng thuộc nguồn file khác, và dòng ở các tháng cũ không có mặt trong file vừa tải lên.
 * - Chỉ cập nhật các dòng chưa chỉnh tay thuộc cùng nguồn & cùng tháng có trong file mới.
 * - Dòng mới phát sinh được ghép vào ngày tương ứng (kế thừa đội đã gán của ngày đó nếu đã có,
 *   hoặc chia xen kẽ 2 ngày cho các ngày mới hoàn toàn) mà KHÔNG xáo trộn đội của các ngày cũ.
 */
export function mergeNSXTMEntries(params: {
  prevEntries: NSXTMEntry[];
  incomingEntries: NSXTMEntry[];
  uploadedOrigins: NSXTMEntryOrigin[];
  deletedSourceKeys?: string[];
  extraXayLotCodes?: Set<string>;
  sayXePrice: number;
  sayGhePrice: number;
}): MergeNSXTMResult {
  const {
    prevEntries,
    incomingEntries,
    uploadedOrigins,
    deletedSourceKeys = [],
    extraXayLotCodes,
    sayXePrice,
    sayGhePrice,
  } = params;

  if (!incomingEntries || incomingEntries.length === 0) {
    return {
      entries: prevEntries,
      addedCount: 0,
      updatedCount: 0,
      preservedEditedCount: prevEntries.filter((e) => e.userEdited).length,
      preservedArchivedCount: prevEntries.length,
    };
  }

  const uploadedSet = new Set<NSXTMEntryOrigin>(uploadedOrigins);
  const deletedSet = new Set(deletedSourceKeys.filter(Boolean));
  const coveredMonths = new Set<string>();
  for (const e of incomingEntries) {
    const m = getMonthKeyFromDate(e.date);
    if (m) coveredMonths.add(m);
  }

  const keptDirect: NSXTMEntry[] = [];
  const preservedEdited: NSXTMEntry[] = [];
  const uneditedBySourceKey = new Map<string, NSXTMEntry[]>();
  const uneditedByLegacySig = new Map<string, NSXTMEntry[]>();

  let preservedEditedCount = 0;
  let preservedArchivedCount = 0;

  const pushToQueue = (map: Map<string, NSXTMEntry[]>, key: string, item: NSXTMEntry) => {
    const list = map.get(key) || [];
    list.push(item);
    map.set(key, list);
  };

  for (const prev of prevEntries) {
    const effOrigin = getNsxTmEffectiveOrigin(prev);
    if (!uploadedSet.has(effOrigin)) {
      keptDirect.push(prev);
      continue;
    }

    const entryMonth = getMonthKeyFromDate(prev.date);
    const inCoveredMonth = Boolean(entryMonth && coveredMonths.has(entryMonth));

    if (!inCoveredMonth) {
      keptDirect.push(prev);
      preservedArchivedCount++;
      continue;
    }

    if (prev.userEdited) {
      preservedEdited.push(prev);
      preservedEditedCount++;
      continue;
    }

    const sKey = prev.sourceKey || buildNsxTmSourceKey(prev, 1);
    pushToQueue(uneditedBySourceKey, sKey, prev);
    pushToQueue(uneditedByLegacySig, buildNsxTmLegacySignature(prev), prev);
  }

  const protectedKeys = new Set<string>();
  const protectedLegacySigCounts = new Map<string, number>();
  for (const item of preservedEdited) {
    if (item.sourceKey) {
      protectedKeys.add(item.sourceKey);
    } else {
      const legacySig = buildNsxTmLegacySignature(item);
      protectedLegacySigCounts.set(legacySig, (protectedLegacySigCounts.get(legacySig) || 0) + 1);
    }
  }

  const matchedUpdated: NSXTMEntry[] = [];
  const brandNewEntries: NSXTMEntry[] = [];
  const consumedUneditedIds = new Set<string>();
  let addedCount = 0;
  let updatedCount = 0;

  const takeFromQueue = (map: Map<string, NSXTMEntry[]>, key: string): NSXTMEntry | undefined => {
    const list = map.get(key);
    if (!list) return undefined;
    while (list.length > 0) {
      const candidate = list.shift()!;
      if (!consumedUneditedIds.has(candidate.id)) {
        consumedUneditedIds.add(candidate.id);
        return candidate;
      }
    }
    return undefined;
  };

  for (const inc of incomingEntries) {
    const incKey = inc.sourceKey || buildNsxTmSourceKey(inc, 1);
    const incSig = buildNsxTmLegacySignature(inc);

    if (deletedSet.has(incKey)) continue;
    if (protectedKeys.has(incKey)) continue;

    const legacyProtectedCount = protectedLegacySigCounts.get(incSig) || 0;
    if (legacyProtectedCount > 0) {
      protectedLegacySigCounts.set(incSig, legacyProtectedCount - 1);
      continue;
    }

    const existingUnedited =
      takeFromQueue(uneditedBySourceKey, incKey) ?? takeFromQueue(uneditedByLegacySig, incSig);

    if (existingUnedited) {
      matchedUpdated.push({
        ...inc,
        id: existingUnedited.id,
        sourceKey: incKey,
        team: inc.teamLockedFromSource ? inc.team : existingUnedited.team,
        userEdited: false,
      });
      updatedCount++;
    } else {
      brandNewEntries.push({
        ...inc,
        sourceKey: incKey,
        userEdited: false,
      });
      addedCount++;
    }
  }

  // Gán đội ĐỨC / QUÝ CHỈ cho các dòng mới phát sinh mà không làm xáo trộn bất kỳ dòng cũ nào
  const existingPool = [...keptDirect, ...preservedEdited, ...matchedUpdated];
  const existingDateTeam = new Map<string, NSXTMTeamKey>();
  for (const item of existingPool) {
    if (!item.date || item.teamLockedFromSource) continue;
    if (!existingDateTeam.has(item.date)) {
      existingDateTeam.set(item.date, item.team);
    }
  }

  const newKnownDateItems: NSXTMEntry[] = [];
  const newUnknownDateItems: NSXTMEntry[] = [];
  for (const item of brandNewEntries) {
    if (item.teamLockedFromSource) {
      newKnownDateItems.push(item);
      continue;
    }
    const knownTeam = existingDateTeam.get(item.date);
    if (knownTeam) {
      newKnownDateItems.push({ ...item, team: knownTeam });
    } else {
      newUnknownDateItems.push(item);
    }
  }

  // Nối tiếp nhịp 2 ngày ĐỨC / QUÝ mượt mà cho các ngày hoàn toàn mới
  let assignedNewUnknown: NSXTMEntry[] = [];
  if (newUnknownDateItems.length > 0) {
    const autoAssigned = autoAssignAlternating2Days(newUnknownDateItems);
    // Nếu trước ngày mới đầu tiên đã có ngày cũ trên bảng, kiểm tra pha cuối để nối tiếp nhịp 2 ngày hợp lý
    const sortedExistingDates = sortVnDatesAscending(existingDateTeam.keys());
    const sortedNewDates = sortVnDatesAscending(newUnknownDateItems.map((i) => i.date));
    if (sortedExistingDates.length > 0 && sortedNewDates.length > 0) {
      const lastPrevDate = sortedExistingDates[sortedExistingDates.length - 1];
      if (parseVnDate(sortedNewDates[0]) > parseVnDate(lastPrevDate)) {
        const lastPrevTeam = existingDateTeam.get(lastPrevDate) || 'ĐỨC';
        let sameCount = 0;
        for (let idx = sortedExistingDates.length - 1; idx >= 0; idx--) {
          if (existingDateTeam.get(sortedExistingDates[idx]) === lastPrevTeam) sameCount++;
          else break;
        }
        const offset = sameCount >= 2 ? (lastPrevTeam === 'ĐỨC' ? 2 : 0) : lastPrevTeam === 'ĐỨC' ? 1 : 3;
        const dateTeamMap = new Map<string, NSXTMTeamKey>();
        sortedNewDates.forEach((d, idx) => {
          const cycle = Math.floor((idx + offset) / 2) % 2;
          dateTeamMap.set(d, cycle === 0 ? 'ĐỨC' : 'QUÝ');
        });
        assignedNewUnknown = newUnknownDateItems.map((item) =>
          item.teamLockedFromSource
            ? item
            : { ...item, team: dateTeamMap.get(item.date) || item.team }
        );
      } else {
        assignedNewUnknown = autoAssigned;
      }
    } else {
      assignedNewUnknown = autoAssigned;
    }
  }

  const combined = [...existingPool, ...newKnownDateItems, ...assignedNewUnknown];

  // Áp lại giá Xe / Ghe toàn cục nhưng giữ nguyên các dòng khóa đơn giá riêng (priceLocked)
  const priced = applySayUnitPricesToEntries(combined, sayXePrice, sayGhePrice).map((item) => {
    if (!item.priceLocked) return item;
    const lockedOriginal = combined.find((c) => c.id === item.id);
    return lockedOriginal || item;
  });

  // Lọc trùng Lúa Tươi chuyển NSX với File Xay NSX nhưng tuyệt đối không xóa dòng userEdited/isManual
  const xayLotSet = new Set<string>(
    extraXayLotCodes ? Array.from(extraXayLotCodes).map((c) => normKeyPart(c)) : []
  );
  for (const e of priced) {
    if (e.entryOrigin === 'FILE_XAY_NSX' && Array.isArray(e.lotCodes)) {
      for (const code of e.lotCodes) {
        if (code) xayLotSet.add(normKeyPart(code));
      }
    }
  }
  const deduped = priced.filter((entry) => {
    if (entry.userEdited || entry.isManual) return true;
    return dedupDryTransferEntries([entry], xayLotSet).length > 0;
  });

  return {
    entries: deduped,
    addedCount,
    updatedCount,
    preservedEditedCount,
    preservedArchivedCount,
  };
}
