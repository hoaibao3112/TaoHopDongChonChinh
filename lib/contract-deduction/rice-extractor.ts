import { removeVietnameseTones } from '../dang-tai/unaccent';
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

export function classifyVehicle(rawName: string): 'GHE' | 'XE' | 'UNKNOWN' {
  const folded = removeVietnameseTones(rawName || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!folded) return 'UNKNOWN';
  if (/\b(GHE|TAU|SALAN|XUONG)\b/.test(folded)) return 'GHE';
  // Ghe của nhóm NGUYÊN NGUYÊN (không có biển số)
  if (/^NGUYEN NGUYEN\b/.test(folded)) return 'GHE';
  if (/\bXE\b/.test(folded)) return 'XE';
  if (/^\d{2}[A-Z]{1,2}\d?[-. ]?\d{4,6}$/.test(folded)) return 'XE';
  return 'UNKNOWN';
}

function hasContractNumber(soHd: string): boolean {
  const cleaned = (soHd || '').trim().toUpperCase().replace(/\s+/g, '');
  return !(!cleaned || cleaned === '0' || cleaned === '00' || cleaned === 'KHONG' || cleaned === 'KHÔNG');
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
    const soLuongKg = toNumber(r[cWeight]);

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
      phuongTienLoai: classifyVehicle(normalizeText(r[cVehicle])),
      loaiLua: normalizeText(r[cVariety]).toUpperCase(),
      soLuongKg,
      truCoc: toNumber(r[cDeposit]),
      tamUng: toNumber(r[cAdvance]),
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

  const warnings: string[] = [];

  for (const slip of forDate) {
    const hasContract = hasContractNumber(slip.soHd);
    if (slip.phuongTienLoai === 'GHE' && hasContract) {
      contractSlips.push(slip);
    } else {
      outsideOrNoContractSlips.push(slip);
    }

    const label = `dòng ${slip.rowNumber} · ${slip.nhaCungCap || '(trống)'} · ${slip.phuongTien || '(trống phương tiện)'} · ${Math.round(slip.soLuongKg).toLocaleString('vi-VN')} kg`;
    if (slip.phuongTienLoai === 'XE' && hasContract) {
      warnings.push(`XE không trừ: ${label} ghi số HĐ "${slip.soHd}". Nếu đây là ghe/tàu, hãy sửa tên phương tiện trong file lúa.`);
    } else if (slip.phuongTienLoai === 'UNKNOWN' && hasContract) {
      warnings.push(`Chưa rõ ghe hay xe nên KHÔNG trừ: ${label} ghi số HĐ "${slip.soHd}". Nếu là ghe/tàu, hãy trừ bằng tay.`);
    } else if (slip.phuongTienLoai === 'GHE' && !hasContract) {
      warnings.push(`Ghe/tàu nhận KHÔNG có hợp đồng: ${label}. Không trừ, chỉ báo để bạn kiểm tra.`);
    }
    if (!hasContract && slip.truCoc >= 0.5) {
      warnings.push(`Có trừ cọc ${Math.round(slip.truCoc).toLocaleString('vi-VN')}đ nhưng số HĐ "${slip.soHd || '(trống)'}" (${label}): không trừ, hãy kiểm tra lại.`);
    }
  }

  return {
    targetDateIso: effectiveTarget,
    contractSlips,
    outsideOrNoContractSlips,
    warnings,
    availableDates,
    freshRowsTotal: freshAll.length,
    dryRowsTotal: dryAll.length,
  };
}
