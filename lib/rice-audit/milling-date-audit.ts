import * as XLSX from 'xlsx';
import { normalizeHeader, parseExcelDateInfo } from '../rice-stats/excel-utils';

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
}

export interface RiceLotRecord {
  source: RiceBookSource;
  sheetName: string;
  rowNumber: number;
  lotCode: string;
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

export interface MillingCheckItem {
  id: string;
  milling: MillingLotEntry;
  riceMatch: RiceLotRecord | null;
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
    const cDate = findColIdx(headers, ['NGÀY XAY', 'NGÀY THÁNG']);
    const cCode = findColIdx(headers, ['MÃ XAY']);
    const cVehicle = findColIdx(headers, ['TÊN PHƯƠNG TIỆN', 'PHƯƠNG TIỆN']);
    const cDrying = findColIdx(headers, ['ĐIỂM SẤY', 'ĐIỂM SẤY']);
    const cCustomer = findColIdx(headers, ['KHÁCH HÀNG']);
    const cBroker = findColIdx(headers, ['MÃ HIỆU']);
    const cVariety = findColIdx(headers, ['LOẠI LÚA']);
    const cLot = findColIdx(headers, ['MÃ LÔ']);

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
  const cLot = findColIdx(headers, ['MÃ LÔ']);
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

/**
 * Đối chiếu các lô đã nhập trong 2 file Xay (Lứt 1-2 & NSX TM) với cột Ngày xay
 * trong File Lúa Khô & File Lúa Tươi.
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

  // Gom RiceLotRecord theo lotCode
  const riceByLot = new Map<string, RiceLotRecord[]>();
  for (const rec of riceRecords) {
    const arr = riceByLot.get(rec.lotCode) || [];
    arr.push(rec);
    riceByLot.set(rec.lotCode, arr);
  }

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
    let bestItem: MillingCheckItem | null = null;

    for (const rice of candidates) {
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

      let status: MillingCheckStatus;
      let message: string;
      const locLabel = `File ${rice.source === 'KHO' ? 'Lúa Khô' : 'Lúa Tươi'} dòng ${rice.rowNumber}`;

      if (actualDateIso === m.millingDateIso) {
        status = 'matched';
        message = `Đã cập nhật đúng ngày ${m.millingDateDmy} tại ${locLabel}.`;
      } else if (wrongColInfo) {
        status = 'wrong_column';
        message = `${locLabel}: điền nhầm sang cột "${wrongColInfo}" thay vì "${expectedColumnLabel}".`;
      } else if (!actualDateIso) {
        status = 'missing_date';
        message = `${locLabel}: chưa điền "${expectedColumnLabel}" (cần điền ${m.millingDateDmy}).`;
      } else {
        status = 'wrong_date';
        message = `${locLabel}: đang ghi ${isoToDmy(actualDateIso)}, lệch với file Xay (${m.millingDateDmy}).`;
      }

      const candidateItem: MillingCheckItem = {
        id: `${m.source}-${m.rowNumber}-${m.lotCode}-${rice.source}-${rice.rowNumber}`,
        milling: m,
        riceMatch: rice,
        status,
        expectedColumnLabel,
        actualDateInExpectedColDmy: actualDateIso ? isoToDmy(actualDateIso) : '(Trống)',
        message,
      };

      if (status === 'matched') {
        bestItem = candidateItem;
        break;
      }
      if (!bestItem) bestItem = candidateItem;
    }

    if (bestItem) items.push(bestItem);
  }

  // Kiểm tra ngược: lô trong File Lúa có ghi ngày xay thuộc ngày đang lọc nhưng chưa thấy trong File Xay
  const millingKeySet = new Set<string>();
  const millingDatesByLot = new Map<string, string[]>();
  for (const m of millingEntries) {
    millingKeySet.add(`${m.lotCode}|${m.millingDateIso}|${m.source}`);
    millingKeySet.add(`${m.lotCode}|${m.millingDateIso}|ANY`);
    const list = millingDatesByLot.get(m.lotCode) || [];
    list.push(`${getSourceLabel(m.source)} ngày ${m.millingDateDmy}`);
    millingDatesByLot.set(m.lotCode, list);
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
