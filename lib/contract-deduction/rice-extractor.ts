import * as XLSX from 'xlsx';
import {
  findCol,
  findHeaderRowIndex,
  normalizeHeader,
  normalizeText,
  parseExcelDateInfo,
  toNumber,
} from '../rice-stats/excel-utils';
import { RiceExtractionResult, RiceSlipCandidate, RiceSourceKind } from './types';

function dmyToIso(dmy: string): string {
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return '';
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export function getYesterdayVietnamIso(now = new Date()): string {
  try {
    const vnToday = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const [y, m, d] = vnToday.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d - 1));
    return dt.toISOString().slice(0, 10);
  } catch {
    const dt = new Date(now.getTime() - 86400 * 1000);
    return dt.toISOString().slice(0, 10);
  }
}

function isContractRelatedSlip(soHd: string, truCoc: number): boolean {
  const cleaned = soHd.trim().toUpperCase();
  if (truCoc > 0) return true;
  if (!cleaned || cleaned === '0' || cleaned === '00' || cleaned === 'KHONG' || cleaned === 'KHÔNG') {
    return false;
  }
  return true;
}

function parseSingleRiceWorkbook(
  buffer: ArrayBuffer | Uint8Array | Buffer | null | undefined,
  source: RiceSourceKind
): RiceSlipCandidate[] {
  if (!buffer) return [];
  const wb = XLSX.read(buffer, {
    type: buffer instanceof Uint8Array ? 'array' : 'array',
  });

  const targetSheetName =
    source === 'fresh'
      ? wb.SheetNames.find((s) => normalizeHeader(s).includes('LUA TUOI (2)')) ||
        wb.SheetNames.find((s) => normalizeHeader(s).includes('LUA TUOI')) ||
        wb.SheetNames[0]
      : wb.SheetNames.find(
          (s) => normalizeHeader(s).includes('LUA KHÔ') || normalizeHeader(s).includes('LUA KHO')
        ) || wb.SheetNames[0];

  if (!targetSheetName) return [];

  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[targetSheetName], {
    header: 1,
    defval: '',
  });

  const headerIdx =
    source === 'fresh'
      ? findHeaderRowIndex(rawRows, ['NGÀY CÂN', 'KHÁCH HÀNG'])
      : (() => {
          const idx1 = findHeaderRowIndex(rawRows, ['NHÀ CUNG CẤP', 'MÃ LÔ']);
          if (idx1 !== -1) return idx1;
          const idx2 = findHeaderRowIndex(rawRows, ['KHÁCH HÀNG', 'MÃ LÔ']);
          if (idx2 !== -1) return idx2;
          return findHeaderRowIndex(rawRows, ['NGÀY CÂN', 'SỐ LƯỢNG']);
        })();

  if (headerIdx === -1) return [];

  const headers = (rawRows[headerIdx] || []).map(normalizeHeader);
  const cContract = findCol(headers, ['SỐ HĐ', 'HĐ'], 0);
  const cDate = findCol(headers, ['NGÀY CÂN'], 1);
  const cBuyer = findCol(headers, ['NHÂN VIÊN THU MUA'], 2);
  const cSupplier = findCol(headers, ['NHÀ CUNG CẤP', 'KHÁCH HÀNG'], 3);
  const cVehicle = findCol(headers, ['PHƯƠNG TIỆN'], 4);
  const cVariety = findCol(headers, ['LOẠI LÚA'], 5);
  const cWeight = findCol(headers, ['SỐ LƯỢNG (KG)', 'SỐ LƯỢNG'], 7);
  const cDeposit = findCol(headers, ['TRỪ CỌC'], source === 'fresh' ? 11 : 11);
  const cAdvance = findCol(headers, ['TẠM ỨNG'], source === 'fresh' ? 12 : 10);
  const cBank = findCol(headers, ['NGÂN HÀNG'], source === 'fresh' ? 14 : 13);
  const cNote = findCol(headers, ['GHI CHÚ'], source === 'fresh' ? 42 : 33);

  const out: RiceSlipCandidate[] = [];

  for (let i = headerIdx + 1; i < rawRows.length; i++) {
    const r = rawRows[i] || [];
    const dateInfo = parseExcelDateInfo(r[cDate]);
    const supplier = normalizeText(r[cSupplier]).toUpperCase();
    const soLuongKg = Math.round(toNumber(r[cWeight]));

    if (!dateInfo || soLuongKg <= 0) continue;
    if (supplier.includes('TỔNG CỘNG') || supplier.includes('TONG CONG')) continue;

    const ngayCanIso = dmyToIso(dateInfo.dateStr);
    if (!ngayCanIso) continue;

    out.push({
      id: `${source}-${i + 1}`,
      source,
      rowNumber: i + 1,
      soHd: normalizeText(r[cContract]),
      ngayCanIso,
      ngayCanDmy: dateInfo.dateStr,
      nhanVienThuMua: normalizeText(r[cBuyer]).toUpperCase(),
      nhaCungCap: supplier,
      phuongTien: normalizeText(r[cVehicle]).toUpperCase(),
      loaiLua: normalizeText(r[cVariety]).toUpperCase(),
      soLuongKg,
      truCoc: Math.round(toNumber(r[cDeposit])),
      tamUng: Math.round(toNumber(r[cAdvance])),
      nganHang: normalizeText(r[cBank]).toUpperCase() || 'CHƯA TT',
      ghiChu: normalizeText(r[cNote]),
    });
  }

  return out;
}

export function extractRiceIntakeForDate(
  freshBuffer: ArrayBuffer | Uint8Array | Buffer | null | undefined,
  dryBuffer: ArrayBuffer | Uint8Array | Buffer | null | undefined,
  targetDateIso: string
): RiceExtractionResult {
  const freshAll = parseSingleRiceWorkbook(freshBuffer, 'fresh');
  const dryAll = parseSingleRiceWorkbook(dryBuffer, 'dry');
  const combined = [...freshAll, ...dryAll];

  const dateSet = new Set<string>();
  for (const r of combined) {
    if (r.ngayCanIso) dateSet.add(r.ngayCanIso);
  }
  const availableDates = Array.from(dateSet).sort((a, b) => b.localeCompare(a));

  const effectiveTarget = targetDateIso || availableDates[0] || '';
  const forDate = combined.filter((r) => r.ngayCanIso === effectiveTarget);

  const contractSlips: RiceSlipCandidate[] = [];
  const outsideOrNoContractSlips: RiceSlipCandidate[] = [];

  for (const slip of forDate) {
    if (isContractRelatedSlip(slip.soHd, slip.truCoc)) {
      contractSlips.push(slip);
    } else {
      outsideOrNoContractSlips.push(slip);
    }
  }

  return {
    targetDateIso: effectiveTarget,
    contractSlips,
    outsideOrNoContractSlips,
    availableDates,
    freshRowsTotal: freshAll.length,
    dryRowsTotal: dryAll.length,
  };
}
