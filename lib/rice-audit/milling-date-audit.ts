import * as XLSX from 'xlsx';
import {
  normalizeAsciiHeader,
  normalizeHeader,
  parseExcelDateInfo,
} from '../rice-stats/excel-utils';
import {
  normalizeMaLau,
  resolveRiceMonthKey,
} from '../rice-recovery/vn-text';

export type MillingSource = 'LUC_1' | 'LUC_2' | 'LUC_NSX';
export type RiceBookSource = 'KHO' | 'TUOI';

export interface MillingLotEntry {
  source: MillingSource;
  sheetName: string;
  rowNumber: number;
  millingDateIso: string;
  millingDateDmy: string;
  millingCode: string;
  lotCode: string;
  supplier: string;
  vehicle: string;
  variety: string;
  dryingPoint: string;
  maLau?: string;
}

export interface RiceLotRecord {
  source: RiceBookSource;
  sheetName: string;
  rowNumber: number;
  lotCode: string;
  ngayCanIso?: string;
  maLau?: string;
  supplier: string;
  vehicle: string;
  variety: string;
  /** File Lúa Khô: cột Ngày xay chung */
  millingDateIsoKho: string;
  /** File Lúa Tươi: 3 cột riêng */
  millingDateIsoM1: string;
  millingDateIsoM2: string;
  millingDateIsoNsx: string;
}

export type MillingCheckStatus =
  | 'matched'
  | 'missing_date'
  | 'wrong_date'
  | 'wrong_column'
  | 'not_found_in_rice';

export interface MillingMaLauGroupInfo {
  maLau: string;
  monthLabel: string;
  totalLots: number;
  siblingLotCodes: string[];
}

export interface MillingCheckItem {
  id: string;
  milling: MillingLotEntry;
  riceMatch: RiceLotRecord | null;
  maLauGroup?: MillingMaLauGroupInfo;
  status: MillingCheckStatus;
  expectedColumnLabel: string;
  actualDateInExpectedColDmy: string;
  message: string;
}

export interface ReverseMillingAlert {
  rice: RiceLotRecord;
  columnLabel: string;
  millingDateIso: string;
  millingDateDmy: string;
  message: string;
}

export interface MillingAuditReport {
  availableDatesIso: string[];
  selectedDateIso: string; // 'ALL' hoặc YYYY-MM-DD
  items: MillingCheckItem[];
  reverseAlerts: ReverseMillingAlert[];
  summary: {
    totalChecked: number;
    matchedCount: number;
    missingDateCount: number;
    wrongDateOrColCount: number;
    notFoundCount: number;
  };
}

function isoToDmy(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function monthToMmyyyy(ym: string): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  return m ? `${m[2]}/${m[1]}` : ym;
}

function getRiceGroupMonth(rec: RiceLotRecord): string {
  return resolveRiceMonthKey(rec.ngayCanIso, rec.lotCode);
}

function normalizeLotCode(raw: string): string {
  return raw.trim().replace(/\s+/g, '').toUpperCase();
}

function splitLotCodes(rawCell: unknown): string[] {
  const str = String(rawCell ?? '').trim();
  if (!str) return [];
  return Array.from(
    new Set(
      str
        .split(/[\r\n,;+]+/)
        .map(normalizeLotCode)
        .filter((code) => code.length >= 4 && !/^TỔNG/i.test(code))
    )
  );
}

function parseDateIso(val: unknown): string {
  const info = parseExcelDateInfo(val);
  if (!info?.dateStr) return '';
  const m = info.dateStr.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

function findHeaderRow(rows: unknown[][], requiredTokens: string[]): number {
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const joined = (rows[i] || []).map(normalizeHeader).join(' | ');
    if (requiredTokens.every((t) => joined.includes(t))) {
      return i;
    }
  }
  return -1;
}

function findColIdx(headers: string[], patterns: string[]): number {
  for (const p of patterns) {
    const idx = headers.findIndex((h) => h.includes(p));
    if (idx !== -1) return idx;
  }
  return -1;
}

/**
 * Đọc các sheet xay (`LỨC 1`, `LỨC 2` hoặc `LỨC NSX`) từ buffer file Excel Xay.
 */
export function parseMillingWorkbook(
  buffer: ArrayBuffer | Uint8Array | Buffer,
  kind: 'luc12' | 'nsx'
): MillingLotEntry[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const targets: Array<{ sheetMatch: string; source: MillingSource }> =
    kind === 'luc12'
      ? [
          { sheetMatch: 'LỨC 1', source: 'LUC_1' },
          { sheetMatch: 'LỨC 2', source: 'LUC_2' },
        ]
      : [{ sheetMatch: 'LỨC NSX', source: 'LUC_NSX' }];

  const entries: MillingLotEntry[] = [];

  for (const t of targets) {
    const sheetName =
      wb.SheetNames.find(
        (n) => normalizeHeader(n) === normalizeHeader(t.sheetMatch)
      ) ||
      wb.SheetNames.find((n) =>
        normalizeHeader(n).includes(normalizeHeader(t.sheetMatch))
      );
    if (!sheetName) continue;

    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
      header: 1,
      defval: null,
    });
    const headerIdx = findHeaderRow(rows, ['MÃ LÔ', 'NGÀY XAY']);
    if (headerIdx === -1) continue;

    const headers = (rows[headerIdx] || []).map(normalizeHeader);
    const asciiHeaders = (rows[headerIdx] || []).map(normalizeAsciiHeader);
    const cDate = findColIdx(headers, ['NGÀY XAY', 'NGÀY THÁNG']);
    const cCode = findColIdx(headers, ['MÃ XAY']);
    const cVehicle = findColIdx(headers, ['TÊN PHƯƠNG TIỆN', 'PHƯƠNG TIỆN']);
    const cDrying = findColIdx(headers, ['ĐIỂM SẤY', 'ĐIỂM SẤY']);
    const cCustomer = findColIdx(headers, ['KHÁCH HÀNG']);
    const cBroker = findColIdx(headers, ['MÃ HIỆU']);
    const cVariety = findColIdx(headers, ['LOẠI LÚA']);
    const cLot = findColIdx(headers, ['MÃ LÔ']);
    const cMaLau = findColIdx(asciiHeaders, ['ma lau']);

    if (cDate === -1 || cLot === -1) continue;

    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const millingDateIso = parseDateIso(r[cDate]);
      if (!millingDateIso) continue;

      const lotCodes = splitLotCodes(r[cLot]);
      if (lotCodes.length === 0) continue;

      const cust = cCustomer >= 0 ? String(r[cCustomer] ?? '').trim() : '';
      const broker = cBroker >= 0 ? String(r[cBroker] ?? '').trim() : '';
      const supplier =
        broker && (!cust || cust.toUpperCase().includes('CHƠN CHÍNH'))
          ? broker
          : cust || broker;

      const millingCode = cCode >= 0 ? String(r[cCode] ?? '').trim() : '';
      const vehicle = cVehicle >= 0 ? String(r[cVehicle] ?? '').trim() : '';
      const variety = cVariety >= 0 ? String(r[cVariety] ?? '').trim() : '';
      const dryingPoint = cDrying >= 0 ? String(r[cDrying] ?? '').trim() : '';
      const maLau = cMaLau >= 0 ? normalizeMaLau(r[cMaLau]) : '';

      for (const lotCode of lotCodes) {
        entries.push({
          source: t.source,
          sheetName,
          rowNumber: i + 1,
          millingDateIso,
          millingDateDmy: isoToDmy(millingDateIso),
          millingCode,
          lotCode,
          supplier: supplier.toUpperCase(),
          vehicle: vehicle.toUpperCase(),
          variety: variety.toUpperCase(),
          dryingPoint: dryingPoint.toUpperCase(),
          maLau,
        });
      }
    }
  }

  return entries;
}

/**
 * Đọc `MÃ LÔ` và các cột `Ngày xay` từ File Lúa Khô hoặc File Lúa Tươi.
 */
export function parseRiceLotsFromWorkbook(
  buffer: ArrayBuffer | Uint8Array | Buffer,
  bookSource: RiceBookSource
): RiceLotRecord[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName =
    bookSource === 'KHO'
      ? wb.SheetNames.find((n) => normalizeHeader(n).includes('LUA KHÔ')) ||
        wb.SheetNames[0]
      : wb.SheetNames.find((n) => normalizeHeader(n).includes('LUA TUOI')) ||
        wb.SheetNames[0];

  if (!sheetName) return [];

  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
    header: 1,
    defval: null,
  });

  const headerIdx = findHeaderRow(rows, ['MÃ LÔ']);
  if (headerIdx === -1) return [];

  const headers = (rows[headerIdx] || []).map(normalizeHeader);
  const asciiHeaders = (rows[headerIdx] || []).map(normalizeAsciiHeader);
  const cLot = findColIdx(headers, ['MÃ LÔ']);
  const cNgayCan = findColIdx(asciiHeaders, ['ngay can', 'ngay nhap']);
  const cMaLau = findColIdx(asciiHeaders, ['ma lau']);
  const cSupplier = findColIdx(headers, ['NHÀ CUNG CẤP', 'KHÁCH HÀNG']);
  const cVehicle = findColIdx(headers, ['PHƯƠNG TIỆN']);
  const cVariety = findColIdx(headers, ['LOẠI LÚA']);

  const cKhoDate = findColIdx(headers, ['NGÀY XAY']);
  const cM1Date = findColIdx(headers, ['NGÀY XAY MÁY 1']);
  const cM2Date = findColIdx(headers, ['NGÀY XAY MÁY 2']);
  const cNsxDate = findColIdx(headers, ['NGÀY XAY Ở NSX', 'NGÀY XAY NSX']);

  if (cLot === -1) return [];

  const records: RiceLotRecord[] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const lotCodes = splitLotCodes(r[cLot]);
    if (lotCodes.length === 0) continue;

    const ngayCanIso = cNgayCan >= 0 ? parseDateIso(r[cNgayCan]) : '';
    const maLau = cMaLau >= 0 ? normalizeMaLau(r[cMaLau]) : '';
    const supplier =
      cSupplier >= 0 ? String(r[cSupplier] ?? '').trim().toUpperCase() : '';
    const vehicle =
      cVehicle >= 0 ? String(r[cVehicle] ?? '').trim().toUpperCase() : '';
    const variety =
      cVariety >= 0 ? String(r[cVariety] ?? '').trim().toUpperCase() : '';

    const millingDateIsoKho =
      bookSource === 'KHO' && cKhoDate >= 0 ? parseDateIso(r[cKhoDate]) : '';
    const millingDateIsoM1 =
      bookSource === 'TUOI' && cM1Date >= 0 ? parseDateIso(r[cM1Date]) : '';
    const millingDateIsoM2 =
      bookSource === 'TUOI' && cM2Date >= 0 ? parseDateIso(r[cM2Date]) : '';
    const millingDateIsoNsx =
      bookSource === 'TUOI' && cNsxDate >= 0 ? parseDateIso(r[cNsxDate]) : '';

    for (const lotCode of lotCodes) {
      records.push({
        source: bookSource,
        sheetName,
        rowNumber: i + 1,
        lotCode,
        ngayCanIso,
        maLau,
        supplier,
        vehicle,
        variety,
        millingDateIsoKho,
        millingDateIsoM1,
        millingDateIsoM2,
        millingDateIsoNsx,
      });
    }
  }

  return records;
}

export function getSourceLabel(source: MillingSource): string {
  if (source === 'LUC_1') return 'LỨT 1 (Máy 1)';
  if (source === 'LUC_2') return 'LỨT 2 (Máy 2)';
  return 'NSX TM';
}

interface SingleRiceEvaluation {
  rice: RiceLotRecord;
  expectedColumnLabel: string;
  actualDateIso: string;
  wrongColInfo: string;
  status: Exclude<MillingCheckStatus, 'not_found_in_rice'>;
  locLabel: string;
  singleMessage: string;
}

function evaluateSingleRiceRecord(
  rice: RiceLotRecord,
  m: MillingLotEntry
): SingleRiceEvaluation {
  let expectedColumnLabel = '';
  let actualDateIso = '';
  let wrongColInfo = '';

  if (rice.source === 'KHO') {
    expectedColumnLabel = 'Ngày xay (Lúa Khô)';
    actualDateIso = rice.millingDateIsoKho;
  } else {
    if (m.source === 'LUC_1') {
      expectedColumnLabel = 'NGÀY XAY MÁY 1 (Lúa Tươi)';
      actualDateIso = rice.millingDateIsoM1;
      if (!actualDateIso) {
        if (rice.millingDateIsoM2 === m.millingDateIso) {
          wrongColInfo = 'NGÀY XAY MÁY 2';
        } else if (rice.millingDateIsoNsx === m.millingDateIso) {
          wrongColInfo = 'NGÀY XAY Ở NSX';
        }
      }
    } else if (m.source === 'LUC_2') {
      expectedColumnLabel = 'NGÀY XAY MÁY 2 (Lúa Tươi)';
      actualDateIso = rice.millingDateIsoM2;
      if (!actualDateIso) {
        if (rice.millingDateIsoM1 === m.millingDateIso) {
          wrongColInfo = 'NGÀY XAY MÁY 1';
        } else if (rice.millingDateIsoNsx === m.millingDateIso) {
          wrongColInfo = 'NGÀY XAY Ở NSX';
        }
      }
    } else {
      expectedColumnLabel = 'NGÀY XAY Ở NSX (Lúa Tươi)';
      actualDateIso = rice.millingDateIsoNsx;
      if (!actualDateIso) {
        if (rice.millingDateIsoM1 === m.millingDateIso) {
          wrongColInfo = 'NGÀY XAY MÁY 1';
        } else if (rice.millingDateIsoM2 === m.millingDateIso) {
          wrongColInfo = 'NGÀY XAY MÁY 2';
        }
      }
    }
  }

  let status: Exclude<MillingCheckStatus, 'not_found_in_rice'>;
  let singleMessage: string;
  const locLabel = `File ${rice.source === 'KHO' ? 'Lúa Khô' : 'Lúa Tươi'} dòng ${rice.rowNumber}`;

  if (actualDateIso === m.millingDateIso) {
    status = 'matched';
    singleMessage = `Đã cập nhật đúng ngày ${m.millingDateDmy} tại ${locLabel}.`;
  } else if (wrongColInfo) {
    status = 'wrong_column';
    singleMessage = `${locLabel}: điền nhầm sang cột "${wrongColInfo}" thay vì "${expectedColumnLabel}".`;
  } else if (!actualDateIso) {
    status = 'missing_date';
    singleMessage = `${locLabel}: chưa điền "${expectedColumnLabel}" (cần điền ${m.millingDateDmy}).`;
  } else {
    status = 'wrong_date';
    singleMessage = `${locLabel}: đang ghi ${isoToDmy(actualDateIso)}, lệch với file Xay (${m.millingDateDmy}).`;
  }

  return {
    rice,
    expectedColumnLabel,
    actualDateIso,
    wrongColInfo,
    status,
    locLabel,
    singleMessage,
  };
}

function buildRiceMaLauGroupMap(
  riceRecords: RiceLotRecord[]
): Map<string, RiceLotRecord[]> {
  const byGroup = new Map<string, RiceLotRecord[]>();
  const seenKey = new Set<string>();
  for (const rec of riceRecords) {
    const maLau = normalizeMaLau(rec.maLau);
    const month = getRiceGroupMonth(rec);
    if (!maLau || !month) continue;
    const key = `${rec.source}|${maLau}|${month}`;
    const dedup = `${key}|${rec.rowNumber}|${rec.lotCode}`;
    if (seenKey.has(dedup)) continue;
    seenKey.add(dedup);
    const arr = byGroup.get(key) || [];
    arr.push(rec);
    byGroup.set(key, arr);
  }
  return byGroup;
}

/**
 * Đối chiếu các lô đã nhập trong 2 file Xay (Lứt 1-2 & NSX TM) với cột Ngày xay
 * trong File Lúa Khô & File Lúa Tươi (hỗ trợ gom cùng Mã Lau trong cùng tháng).
 */
export function auditMillingDates(params: {
  millingEntries: MillingLotEntry[];
  riceRecords: RiceLotRecord[];
  selectedDateIso?: string;
}): MillingAuditReport {
  const { millingEntries, riceRecords } = params;

  const availableDatesIso = Array.from(
    new Set(millingEntries.map((e) => e.millingDateIso).filter(Boolean))
  ).sort((a, b) => b.localeCompare(a));

  const selectedDateIso =
    params.selectedDateIso && params.selectedDateIso !== ''
      ? params.selectedDateIso
      : availableDatesIso[0] || 'ALL';

  const filteredMilling =
    selectedDateIso === 'ALL'
      ? millingEntries
      : millingEntries.filter((e) => e.millingDateIso === selectedDateIso);

  // Gom RiceLotRecord theo lotCode và theo (source, maLau, YYYY-MM)
  const riceByLot = new Map<string, RiceLotRecord[]>();
  for (const rec of riceRecords) {
    const arr = riceByLot.get(rec.lotCode) || [];
    arr.push(rec);
    riceByLot.set(rec.lotCode, arr);
  }
  const riceByMaLauGroup = buildRiceMaLauGroupMap(riceRecords);

  // Track các Mã Lô đã có dòng riêng trong File Xay cùng (source, millingDateIso)
  const explicitMillingLotKeys = new Set<string>();
  for (const entry of millingEntries) {
    explicitMillingLotKeys.add(
      `${entry.source}|${entry.millingDateIso}|${entry.lotCode}`
    );
  }
  const checkedUnlistedGroupKeys = new Set<string>();

  const items: MillingCheckItem[] = [];

  for (const m of filteredMilling) {
    const candidates = riceByLot.get(m.lotCode) || [];
    if (candidates.length === 0) {
      items.push({
        id: `${m.source}-${m.rowNumber}-${m.lotCode}`,
        milling: m,
        riceMatch: null,
        status: 'not_found_in_rice',
        expectedColumnLabel: '-',
        actualDateInExpectedColDmy: '-',
        message: `Không tìm thấy Mã Lô "${m.lotCode}" trong File Lúa Khô / Lúa Tươi.`,
      });
      continue;
    }

    // Ưu tiên bản ghi khớp ngày hoặc đúng nguồn nếu có nhiều dòng
    let bestEval: SingleRiceEvaluation | null = null;
    for (const rice of candidates) {
      const ev = evaluateSingleRiceRecord(rice, m);
      if (ev.status === 'matched') {
        bestEval = ev;
        break;
      }
      if (!bestEval) bestEval = ev;
    }
    if (!bestEval) continue;

    const anchor = bestEval.rice;
    const anchorMaLau = normalizeMaLau(anchor.maLau);
    const anchorMonth = getRiceGroupMonth(anchor);
    const groupKey =
      anchorMaLau && anchorMonth
        ? `${anchor.source}|${anchorMaLau}|${anchorMonth}`
        : '';
    const groupMembers = groupKey
      ? riceByMaLauGroup.get(groupKey) || [anchor]
      : [anchor];

    let maLauGroupInfo: MillingMaLauGroupInfo | undefined;
    if (groupKey && groupMembers.length > 1) {
      maLauGroupInfo = {
        maLau: anchorMaLau,
        monthLabel: monthToMmyyyy(anchorMonth),
        totalLots: groupMembers.length,
        siblingLotCodes: groupMembers.map((r) => r.lotCode),
      };
    }

    // Các lô cùng Mã Lau (cùng tháng) chưa có dòng riêng trong File Xay sẽ được kiểm tra kèm ở lô đại diện đầu tiên
    const batchAssignKey = groupKey ? `${m.source}|${m.millingDateIso}|${groupKey}` : '';
    const unlistedSiblings: RiceLotRecord[] = [];
    if (batchAssignKey && !checkedUnlistedGroupKeys.has(batchAssignKey)) {
      checkedUnlistedGroupKeys.add(batchAssignKey);
      for (const sib of groupMembers) {
        if (
          sib.source === anchor.source &&
          sib.rowNumber === anchor.rowNumber &&
          sib.lotCode === anchor.lotCode
        ) {
          continue;
        }
        const isExplicitInMilling = explicitMillingLotKeys.has(
          `${m.source}|${m.millingDateIso}|${sib.lotCode}`
        );
        if (!isExplicitInMilling) {
          unlistedSiblings.push(sib);
        }
      }
    }

    const evalTargets: SingleRiceEvaluation[] = [
      bestEval,
      ...unlistedSiblings.map((sib) => evaluateSingleRiceRecord(sib, m)),
    ];

    const failingTargets = evalTargets.filter((ev) => ev.status !== 'matched');

    let finalStatus = bestEval.status;
    let finalMessage = bestEval.singleMessage;
    let finalActualDmy = bestEval.actualDateIso
      ? isoToDmy(bestEval.actualDateIso)
      : '(Trống)';

    if (evalTargets.length > 1) {
      const matchedCount = evalTargets.length - failingTargets.length;
      if (failingTargets.length === 0) {
        finalStatus = 'matched';
        const rowList = evalTargets
          .map((ev) => `dòng ${ev.rice.rowNumber} (${ev.rice.lotCode})`)
          .join(', ');
        finalMessage = `Đã cập nhật đủ ${evalTargets.length}/${groupMembers.length} lô cùng Mã Lau ${anchorMaLau} (tháng ${monthToMmyyyy(anchorMonth)}) ngày ${m.millingDateDmy}: ${rowList}.`;
      } else {
        finalStatus =
          bestEval.status !== 'matched'
            ? bestEval.status
            : failingTargets[0].status;
        const failDetails = failingTargets
          .map((ev) => {
            if (ev.status === 'missing_date') {
              return `dòng ${ev.rice.rowNumber} (${ev.rice.lotCode}: chưa điền)`;
            }
            if (ev.status === 'wrong_column') {
              return `dòng ${ev.rice.rowNumber} (${ev.rice.lotCode}: nhầm cột ${ev.wrongColInfo})`;
            }
            return `dòng ${ev.rice.rowNumber} (${ev.rice.lotCode}: ghi ${isoToDmy(ev.actualDateIso)})`;
          })
          .join('; ');
        finalMessage = `Mã Lau ${anchorMaLau} (tháng ${monthToMmyyyy(anchorMonth)}) mới khớp ${matchedCount}/${evalTargets.length} lô ngày ${m.millingDateDmy}. Cần kiểm tra: ${failDetails}.`;
        finalActualDmy = `${matchedCount}/${evalTargets.length} lô (${finalActualDmy})`;
      }
    } else if (maLauGroupInfo) {
      if (finalStatus === 'matched') {
        finalMessage = `${bestEval.singleMessage} (Cùng Mã Lau ${anchorMaLau} · tháng ${maLauGroupInfo.monthLabel} · ${maLauGroupInfo.totalLots} lô).`;
      } else {
        finalMessage = `${bestEval.singleMessage} [Mã Lau ${anchorMaLau} · tháng ${maLauGroupInfo.monthLabel}]`;
      }
    }

    items.push({
      id: `${m.source}-${m.rowNumber}-${m.lotCode}-${anchor.source}-${anchor.rowNumber}`,
      milling: m,
      riceMatch: anchor,
      maLauGroup: maLauGroupInfo,
      status: finalStatus,
      expectedColumnLabel: bestEval.expectedColumnLabel,
      actualDateInExpectedColDmy: finalActualDmy,
      message: finalMessage,
    });
  }

  // Kiểm tra ngược: lô trong File Lúa có ghi ngày xay thuộc ngày đang lọc nhưng chưa thấy trong File Xay
  const millingKeySet = new Set<string>();
  const millingDatesByLot = new Map<string, string[]>();
  const pushMillingDateNote = (lotCode: string, note: string) => {
    const list = millingDatesByLot.get(lotCode) || [];
    if (!list.includes(note)) list.push(note);
    millingDatesByLot.set(lotCode, list);
  };

  for (const m of millingEntries) {
    millingKeySet.add(`${m.lotCode}|${m.millingDateIso}|${m.source}`);
    millingKeySet.add(`${m.lotCode}|${m.millingDateIso}|ANY`);
    pushMillingDateNote(
      m.lotCode,
      `${getSourceLabel(m.source)} ngày ${m.millingDateDmy}`
    );

    // Mở rộng nhận diện các lô cùng Mã Lau trong CÙNG THÁNG (cả lúa xe và lúa ghe)
    const anchors = riceByLot.get(m.lotCode) || [];
    for (const anchor of anchors) {
      const maLau = normalizeMaLau(anchor.maLau);
      const month = getRiceGroupMonth(anchor);
      if (!maLau || !month) continue;
      const siblings = riceByMaLauGroup.get(`${anchor.source}|${maLau}|${month}`) || [];
      for (const sib of siblings) {
        millingKeySet.add(`${sib.lotCode}|${m.millingDateIso}|${m.source}`);
        millingKeySet.add(`${sib.lotCode}|${m.millingDateIso}|ANY`);
        if (sib.lotCode !== m.lotCode) {
          pushMillingDateNote(
            sib.lotCode,
            `${getSourceLabel(m.source)} ngày ${m.millingDateDmy} (cùng Mã Lau ${maLau} tháng ${monthToMmyyyy(month)})`
          );
        }
      }
    }
  }

  const reverseAlerts: ReverseMillingAlert[] = [];
  if (selectedDateIso !== 'ALL') {
    for (const r of riceRecords) {
      const checks: Array<{ iso: string; src: MillingSource | 'ANY'; label: string }> =
        r.source === 'KHO'
          ? [{ iso: r.millingDateIsoKho, src: 'ANY', label: 'Ngày xay (Lúa Khô)' }]
          : [
              { iso: r.millingDateIsoM1, src: 'LUC_1', label: 'NGÀY XAY MÁY 1' },
              { iso: r.millingDateIsoM2, src: 'LUC_2', label: 'NGÀY XAY MÁY 2' },
              { iso: r.millingDateIsoNsx, src: 'LUC_NSX', label: 'NGÀY XAY Ở NSX' },
            ];

      for (const chk of checks) {
        if (chk.iso !== selectedDateIso) continue;
        const key = `${r.lotCode}|${chk.iso}|${chk.src}`;
        if (!millingKeySet.has(key)) {
          const otherDates = Array.from(new Set(millingDatesByLot.get(r.lotCode) || []));
          const detail =
            otherDates.length > 0
              ? `bên File Xay đang ghi: ${otherDates.join(', ')} (lệch ngày).`
              : 'chưa thấy bên File Xay (hoặc chưa nạp đủ File Xay Lứt 1-2 / NSX).';
          reverseAlerts.push({
            rice: r,
            columnLabel: chk.label,
            millingDateIso: chk.iso,
            millingDateDmy: isoToDmy(chk.iso),
            message: `File ${r.source === 'KHO' ? 'Lúa Khô' : 'Lúa Tươi'} dòng ${r.rowNumber} (${r.lotCode}) ghi ${chk.label} = ${isoToDmy(chk.iso)} nhưng ${detail}`,
          });
        }
      }
    }
  }

  return {
    availableDatesIso,
    selectedDateIso,
    items,
    reverseAlerts,
    summary: {
      totalChecked: items.length,
      matchedCount: items.filter((i) => i.status === 'matched').length,
      missingDateCount: items.filter((i) => i.status === 'missing_date').length,
      wrongDateOrColCount: items.filter(
        (i) => i.status === 'wrong_date' || i.status === 'wrong_column'
      ).length,
      notFoundCount: items.filter((i) => i.status === 'not_found_in_rice').length,
    },
  };
}
