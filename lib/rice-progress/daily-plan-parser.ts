import * as XLSX from 'xlsx';
import { isOutsideContract } from '../rice-payroll/daily-intake-report';
import { normalizeHeader, normalizeText, toNumber } from '../rice-stats/excel-utils';
import { DailyPlanDay, DailyPlanItem, DailyPlanParseResult, RiceFormKind } from './types';

function parseSheetDateInfo(sheetName: string): {
  dateIso: string;
  dateDmy: string;
  monthKey: string;
  year: string;
} | null {
  const clean = sheetName.trim();
  const m = clean.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yyyy = Number(m[3]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 2020 || yyyy > 2100) {
    return null;
  }
  const ddStr = String(dd).padStart(2, '0');
  const mmStr = String(mm).padStart(2, '0');
  const yyyyStr = String(yyyy);
  return {
    dateIso: `${yyyyStr}-${mmStr}-${ddStr}`,
    dateDmy: `${ddStr}/${mmStr}/${yyyyStr}`,
    monthKey: `${mmStr}/${yyyyStr}`,
    year: yyyyStr,
  };
}

function inferRiceForm(varietyRaw: string): RiceFormKind {
  const up = normalizeHeader(varietyRaw);
  if (up.includes('TƯƠI') || up.includes('TUOI')) return 'TUOI';
  if (up.includes('KHÔ') || up.includes('KHO')) return 'KHO';
  return 'OTHER';
}

function findPlanHeaderRowIndex(rows: unknown[][]): number {
  for (let i = 0; i < Math.min(12, rows.length); i++) {
    const joined = (rows[i] || []).map(normalizeHeader).join(' | ');
    if (joined.includes('KCS') && (joined.includes('NHÀ CUNG CẤP') || joined.includes('SỐ LƯỢNG'))) {
      return i;
    }
  }
  return -1;
}

function findPlanCol(headers: string[], patterns: string[], fallback: number): number {
  for (const p of patterns) {
    const idx = headers.findIndex((h) => h.includes(p));
    if (idx !== -1) return idx;
  }
  return fallback;
}

/**
 * Kiểm tra ghi chú có đánh dấu hủy / không nhận hàng hay không
 * (ví dụ: "KHÔNG NHẬN", "K NHẬN", "KO NHẬN", không phân biệt hoa thường/dấu).
 */
function isNotReceivingNote(raw: unknown): boolean {
  const text = normalizeText(raw);
  if (!text) return false;
  const asciiUpper = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
  return /(?:^|[\s,;:|/-])(KHONG\s*NHAN|K\.?\s*NHAN|KO\.?\s*NHAN)(?:$|[\s,;:|/-])/.test(asciiUpper);
}

/**
 * Đọc file `KẾ HOẠCH NHẬN HÀNG HẰNG NGÀY.xlsx` theo từng sheet tab ngày `DD.MM.YYYY`.
 * Tự động bỏ qua các sheet nháp/rác (Sheet1, Sheet2, 1...) và tách rõ Trong HĐ vs Ngoài HĐ (`00`).
 */
export function parseDailyPlanWorkbook(
  fileData: ArrayBuffer | Uint8Array | Buffer
): DailyPlanParseResult {
  const wb = XLSX.read(fileData, {
    type: fileData instanceof Uint8Array ? 'array' : 'array',
    cellFormula: false,
    cellHTML: false,
    cellText: false,
  });

  const dayMap = new Map<string, DailyPlanDay>();
  const skippedSheets: string[] = [];

  for (const sheetName of wb.SheetNames) {
    const dateInfo = parseSheetDateInfo(sheetName);
    if (!dateInfo) {
      skippedSheets.push(sheetName);
      continue;
    }

    const ws = wb.Sheets[sheetName];
    if (!ws) continue;

    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    const headerIdx = findPlanHeaderRowIndex(rows);
    if (headerIdx === -1) {
      skippedSheets.push(sheetName);
      continue;
    }

    const headers = (rows[headerIdx] || []).map(normalizeHeader);
    const cStt = findPlanCol(headers, ['STT'], 0);
    const cKcs = findPlanCol(headers, ['KCS'], 1);
    const cSupplier = findPlanCol(headers, ['NHÀ CUNG CẤP', 'KHÁCH HÀNG'], 2);
    const cContractNo = findPlanCol(headers, ['SỐ HĐ', 'HĐ'], 3);
    const cVariety = findPlanCol(headers, ['LOẠI LÚA'], 4);
    const cWeight = findPlanCol(headers, ['SỐ LƯỢNG'], 5);
    const cPrice = findPlanCol(headers, ['GIÁ'], 6);
    const cAmount = findPlanCol(headers, ['THÀNH TIỀN'], 7);
    const cLocation = findPlanCol(headers, ['ĐỊA ĐIỂM'], 8);
    const cNote = findPlanCol(headers, ['GHI CHÚ'], 9);
    const cVehicleNote = findPlanCol(headers, ['GHI CHÚ PT NHẬN', 'GHI CHÚ PT'], -1);

    const items: DailyPlanItem[] = [];
    let lastKcs = '';

    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const sttNorm = normalizeHeader(r[cStt]);
      const kcsRaw = normalizeText(r[cKcs]).toUpperCase();
      const supRaw = normalizeText(r[cSupplier]).toUpperCase();

      if (
        sttNorm.includes('TỔNG') ||
        sttNorm.includes('TONG') ||
        kcsRaw.includes('TỔNG CỘNG') ||
        supRaw.includes('TỔNG CỘNG')
      ) {
        break;
      }

      const sttText = normalizeText(r[cStt]);
      if (kcsRaw) {
        lastKcs = kcsRaw;
      } else if (sttText) {
        // Dòng mới có STT nhưng để trống KCS -> không kế thừa KCS của STT trước
        lastKcs = '';
      }

      const quantityKg = toNumber(r[cWeight]);
      if (quantityKg <= 0) continue;

      const noteText = normalizeText(r[cNote]);
      const vehicleNoteText = cVehicleNote !== -1 ? normalizeText(r[cVehicleNote]) : '';
      if (isNotReceivingNote(noteText) || isNotReceivingNote(vehicleNoteText)) {
        continue;
      }

      const contractNo = normalizeText(r[cContractNo]).toUpperCase();
      const outside = isOutsideContract(contractNo);
      const variety = normalizeText(r[cVariety]).toUpperCase() || 'CHƯA RÕ';
      const location = normalizeText(r[cLocation]).toUpperCase();
      const effectiveKcs =
        kcsRaw || lastKcs || (location.includes('NHẬN LÚA XE') ? 'NHẬN LÚA XE' : 'CHƯA RÕ');

      items.push({
        id: `${dateInfo.dateIso}-${i + 1}`,
        dateIso: dateInfo.dateIso,
        dateDmy: dateInfo.dateDmy,
        sheetName: sheetName.trim(),
        rowNumber: i + 1,
        kcs: effectiveKcs,
        supplier: supRaw || 'CHƯA RÕ',
        contractNo: contractNo || (outside ? '00' : ''),
        isOutsideContract: outside,
        variety,
        riceForm: inferRiceForm(variety),
        quantityKg,
        unitPrice: toNumber(r[cPrice]),
        amountVnd: toNumber(r[cAmount]),
        location,
        note: noteText,
      });
    }

    const existing = dayMap.get(dateInfo.dateIso);
    const dayContractKg = items.reduce((s, it) => s + (it.isOutsideContract ? 0 : it.quantityKg), 0);
    const dayOutsideKg = items.reduce((s, it) => s + (it.isOutsideContract ? it.quantityKg : 0), 0);
    const dayTotalKg = dayContractKg + dayOutsideKg;

    if (existing) {
      existing.items.push(...items);
      existing.contractKg += dayContractKg;
      existing.outsideKg += dayOutsideKg;
      existing.totalKg += dayTotalKg;
    } else {
      dayMap.set(dateInfo.dateIso, {
        dateIso: dateInfo.dateIso,
        dateDmy: dateInfo.dateDmy,
        monthKey: dateInfo.monthKey,
        year: dateInfo.year,
        sheetName: sheetName.trim(),
        totalKg: dayTotalKg,
        contractKg: dayContractKg,
        outsideKg: dayOutsideKg,
        items,
      });
    }
  }

  const days = Array.from(dayMap.values()).sort((a, b) => a.dateIso.localeCompare(b.dateIso));

  return {
    days,
    totalSheetsScanned: wb.SheetNames.length,
    validDateSheetsCount: days.length,
    skippedSheets,
  };
}
