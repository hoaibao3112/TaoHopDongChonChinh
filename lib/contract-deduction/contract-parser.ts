import * as XLSX from 'xlsx';
import { removeVietnameseTones } from '../dang-tai/unaccent';
import {
  normalizeHeader,
  normalizeText,
  parseExcelDateInfo,
  toNumber,
} from '../rice-stats/excel-utils';
import { ContractGroup, ContractSheetRow } from './types';

function dmyToIso(dmy: string): string {
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return '';
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export function normalizeSupplierKey(raw: string): string {
  return removeVietnameseTones(raw || '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeContractNoKey(raw: string): string {
  const clean = normalizeText(raw)
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!clean) return '';
  // "01/HT" -> "1", "02/ĐX" -> "2", "01" -> "1"
  const headMatch = clean.match(/^0*(\d+)(?:\/.*)?$/);
  if (headMatch) return headMatch[1];
  return clean.replace(/^0+/, '');
}

/** Tách chuỗi nhiều số HĐ như "01+02", "01, 02", "01 & 02" thành từng số HĐ chuẩn hóa. */
export function parseContractNoTokens(raw: string): { rawToken: string; key: string }[] {
  const parts = normalizeText(raw)
    .toUpperCase()
    .split(/[+,&;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const out: { rawToken: string; key: string }[] = [];
  for (const part of parts) {
    const key = normalizeContractNoKey(part);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ rawToken: part, key });
  }
  return out;
}

export function normalizeRiceCategoryKey(raw: string): 'TUOI' | 'KHO' | 'OTHER' {
  const ascii = removeVietnameseTones(raw || '').toUpperCase();
  if (ascii.includes('TUOI')) return 'TUOI';
  if (ascii.includes('KHO')) return 'KHO';
  return 'OTHER';
}

/**
 * Đọc toàn bộ sheet `CHI TIẾT HĐ 2026` từ File Hợp Đồng và gom nhóm từng hợp đồng.
 */
export function parseContractWorkbookForDeduction(
  contractBuffer: ArrayBuffer | Uint8Array | Buffer
): {
  sheetName: string;
  rows: ContractSheetRow[];
  groups: ContractGroup[];
} {
  const wb = XLSX.read(contractBuffer, { type: 'array' });
  const sheetName =
    wb.SheetNames.find((s) => normalizeHeader(s).includes('CHI TIẾT HĐ 2026')) ||
    wb.SheetNames.find((s) => normalizeHeader(s).includes('CHI TIẾT HĐ')) ||
    wb.SheetNames[0];

  if (!sheetName) {
    return { sheetName: '', rows: [], groups: [] };
  }

  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
    header: 1,
    defval: '',
  });

  let headerIdx = -1;
  for (let i = 0; i < Math.min(10, rawRows.length); i++) {
    const joined = (rawRows[i] || []).map(normalizeHeader).join(' | ');
    if (joined.includes('SỐ HĐ') && joined.includes('NHÀ CUNG CẤP')) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) headerIdx = 1; // R2 mặc định

  const headers = (rawRows[headerIdx] || []).map(normalizeHeader);
  const findCol = (patterns: string[], fallback: number): number => {
    for (const p of patterns) {
      const idx = headers.findIndex((h) => h.includes(p));
      if (idx !== -1) return idx;
    }
    return fallback;
  };

  const cKcs = findCol(['KCS KÝ HĐ', 'KCS'], 0);
  const cSignDate = findCol(['NGÀY KÝ'], 1);
  const cContractNo = findCol(['SỐ HĐ'], 2);
  const cPriceType = findCol(['LOẠI HỢP ĐỒNG (GIÁ)', 'LOẠI HỢP ĐỒNG'], 3);
  const cSupplier = findCol(['NHÀ CUNG CẤP'], 4);
  const cRiceCat = findCol(['LOẠI HỢP ĐỒNG (LÚA)'], 5);
  const cVariety = findCol(['LOẠI LÚA'], 6);
  const cExpected = findCol(['NGÀY NHẬN HÀNG DỰ KIẾN', 'NGÀY NHẬN HÀNG'], 7);
  const cContractKg = findCol(['SỐ LƯỢNG HĐ KG', 'SỐ LƯỢNG HĐ'], 8);
  const cUnitPrice = findCol(['ĐƠN GIÁ'], 9);
  const cDeposit = findCol(['TIỀN CỌC'], 13);
  const cDeductDeposit = findCol(['TRỪ CỌC'], 16);
  const cDeductDate = findCol(['NGÀY TRỪ CỌC'], 17);
  const cVehicles = findCol(['PHƯƠNG TIỆN'], 18);
  const cReceivedKg = findCol(['SỐ LƯỢNG THỰC TẾ NHẬN'], 20);
  const cRemainingKg = findCol(['SỐ LƯỢNG CÒN LẠI'], 21);
  const cStatus = findCol(['TRẠNG THÁI HĐ'], 22);
  const cNote = 23;

  const parsedRows: ContractSheetRow[] = [];

  for (let i = headerIdx + 1; i < rawRows.length; i++) {
    const r = rawRows[i] || [];
    const supplier = normalizeText(r[cSupplier]).toUpperCase();
    const contractNo = normalizeText(r[cContractNo]).toUpperCase();
    const kcs = normalizeText(r[cKcs]).toUpperCase();
    const status = normalizeText(r[cStatus]).toUpperCase();
    const contractKg = toNumber(r[cContractKg]);
    const depositTotal = toNumber(r[cDeposit]);
    const signInfo = parseExcelDateInfo(r[cSignDate]);
    const expectedInfo = parseExcelDateInfo(r[cExpected]);

    // Dòng rỗng hoàn toàn ở cuối sheet (chỉ có công thức V=I-U & chữ MỚI mặc định)
    if (!supplier && !contractNo && contractKg <= 0 && depositTotal <= 0 && !signInfo) {
      continue;
    }

    const deductDateInfo = parseExcelDateInfo(r[cDeductDate]);
    const existingReceivedKg = toNumber(r[cReceivedKg]);
    const rawRem = toNumber(r[cRemainingKg]);
    const existingRemainingKg =
      rawRem !== 0 || r[cRemainingKg] !== ''
        ? rawRem
        : Math.max(0, contractKg - existingReceivedKg);

    parsedRows.push({
      rowNumber: i + 1,
      kcs,
      signDateIso: signInfo ? dmyToIso(signInfo.dateStr) : '',
      contractNo,
      priceType: normalizeText(r[cPriceType]).toUpperCase(),
      supplier,
      riceCategory: normalizeText(r[cRiceCat]).toUpperCase(),
      variety: normalizeText(r[cVariety]).toUpperCase(),
      expectedDateIso: expectedInfo ? dmyToIso(expectedInfo.dateStr) : '',
      contractKg,
      unitPrice: toNumber(r[cUnitPrice]),
      depositTotal,
      existingDeductedDeposit: toNumber(r[cDeductDeposit]),
      existingDeductDateIso: deductDateInfo ? dmyToIso(deductDateInfo.dateStr) : '',
      existingVehicles: String(r[cVehicles] ?? '').trim(),
      existingReceivedKg,
      existingRemainingKg,
      status,
      note: normalizeText(r[cNote]),
    });
  }

  // Gom nhóm các dòng liên tiếp cùng 1 hợp đồng: (supplierNorm, contractNoNorm, signDateIso, riceCategoryKey)
  const groups: ContractGroup[] = [];
  let currentGroup: ContractGroup | null = null;
  let currentKey = '';

  for (const row of parsedRows) {
    const supplierNorm = normalizeSupplierKey(row.supplier);
    const contractNoNorm = normalizeContractNoKey(row.contractNo);
    const catKey = normalizeRiceCategoryKey(row.riceCategory);
    const key = `${supplierNorm}|${contractNoNorm}|${row.signDateIso}|${catKey}`;

    if (currentGroup && key === currentKey && supplierNorm) {
      currentGroup.rows.push(row);
      continue;
    }

    const nextGroup: ContractGroup = {
      groupId: `grp-${row.rowNumber}`,
      supplier: row.supplier,
      supplierNorm,
      contractNo: row.contractNo,
      contractNoNorm,
      signDateIso: row.signDateIso,
      riceCategory: row.riceCategory,
      variety: row.variety,
      rows: [row],
      totalContractKg: 0,
      totalDeposit: 0,
      existingDeductedDeposit: 0,
      existingReceivedKg: 0,
      isFullyClosed: false,
    };
    groups.push(nextGroup);
    currentGroup = nextGroup;
    currentKey = key;
  }

  for (const g of groups) {
    // Cộng tổng theo giá trị gốc trước khi làm tròn để tránh sai lệch vài đồng khi từng dòng chia cọc/kg bị lẻ thập phân
    g.totalContractKg = Math.round(g.rows.reduce((s, r) => s + r.contractKg, 0));
    g.totalDeposit = Math.round(g.rows.reduce((s, r) => s + r.depositTotal, 0));
    g.existingDeductedDeposit = Math.round(
      g.rows.reduce((s, r) => s + r.existingDeductedDeposit, 0)
    );
    g.existingReceivedKg = Math.round(g.rows.reduce((s, r) => s + r.existingReceivedKg, 0));

    const openStatuses = new Set(['MỚI', 'ĐANG NHẬN']);
    g.isFullyClosed = g.rows.every((r) => r.status && !openStatuses.has(r.status));
  }

  return { sheetName, rows: parsedRows, groups };
}
