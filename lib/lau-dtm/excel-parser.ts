import XLSX from 'xlsx-js-style';
import {
  buildLauDtmSourceBaseKey,
  calculateLauDtmAmounts,
  getMonthKeyFromIsoDate,
  normalizeLauDtmIoType,
  normalizeLauDtmTeam,
  normalizeWorkDateIso,
  resolveDefaultTeamByDate,
} from './calculator';
import { LauDtmEntry, LauDtmTeam } from './types';

function parseCellNumber(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const cleaned = val.replace(/[,\s]/g, '').trim();
    if (!cleaned || cleaned === '-' || cleaned === '—') return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parseExcelDateCell(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null || cell.v === '') return '';

  if (cell.v instanceof Date && !Number.isNaN(cell.v.getTime())) {
    const y = cell.v.getUTCFullYear();
    const m = String(cell.v.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cell.v.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  if (typeof cell.v === 'number' && cell.v > 20000 && cell.v < 90000) {
    const parsed = XLSX.SSF.parse_date_code(cell.v);
    if (parsed && parsed.y >= 2000 && parsed.m >= 1 && parsed.d >= 1) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }

  const rawText = String(cell.w || cell.v || '').trim();
  const isoMatch = rawText.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) return normalizeWorkDateIso(rawText);

  const slashMatch = rawText.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slashMatch) {
    const p1 = parseInt(slashMatch[1], 10);
    const p2 = parseInt(slashMatch[2], 10);
    const yrRaw = slashMatch[3];
    const year = yrRaw.length === 2 ? `20${yrRaw}` : yrRaw;
    // File Excel của công ty thường định dạng ô B là M/D/YYYY (p2 > 12 -> M/D/Y)
    if (p2 > 12 && p1 <= 12) {
      return `${year}-${String(p1).padStart(2, '0')}-${String(p2).padStart(2, '0')}`;
    }
    if (p1 > 12 && p2 <= 12) {
      return `${year}-${String(p2).padStart(2, '0')}-${String(p1).padStart(2, '0')}`;
    }
    // Nếu định dạng format ô có chữ M/D ở trước D
    const numFmt = String(cell.z || '').toLowerCase();
    if (numFmt.startsWith('m/d') || numFmt.startsWith('m-d')) {
      return `${year}-${String(p1).padStart(2, '0')}-${String(p2).padStart(2, '0')}`;
    }
    return `${year}-${String(p2).padStart(2, '0')}-${String(p1).padStart(2, '0')}`;
  }

  return '';
}

function getCellText(ws: XLSX.WorkSheet, r: number, c: number): string {
  const addr = XLSX.utils.encode_cell({ r, c });
  const cell = ws[addr] as XLSX.CellObject | undefined;
  if (!cell) return '';
  if (cell.v === undefined || cell.v === null) return String(cell.w || '').trim();
  return String(cell.v).trim();
}

function getCellNum(ws: XLSX.WorkSheet, r: number, c: number): number | null {
  const addr = XLSX.utils.encode_cell({ r, c });
  const cell = ws[addr] as XLSX.CellObject | undefined;
  if (!cell) return null;
  return parseCellNumber(cell.v);
}

interface ColumnLayout {
  headerRowIdx: number;
  dateCol: number;
  teamCol: number;
  ioCol: number;
  jobCol: number;
  commodityCol: number;
  bagsCol: number;
  unitKgCol: number;
  totalKgCol: number;
  truckScaleCol: number;
  vehicleCol: number;
  contCol: number;
  contPriceCol: number;
  truckPriceCol: number;
  baggingPriceCol: number;
  otherPriceCol: number;
  totalAmountCol: number;
  noteCol: number;
}

function detectColumnLayout(ws: XLSX.WorkSheet, maxRow: number): ColumnLayout | null {
  for (let r = 0; r <= Math.min(10, maxRow); r++) {
    const texts: string[] = [];
    for (let c = 0; c <= 23; c++) {
      texts.push(getCellText(ws, r, c).toUpperCase().replace(/\s+/g, ' '));
    }
    const dateCol = texts.findIndex(
      (t) =>
        t.includes('NGÀY XUẤT') ||
        t.includes('NGAY XUAT') ||
        t.includes('NGÀY NHẬP') ||
        t.includes('NGAY NHAP') ||
        t.includes('NGÀY LÀM') ||
        t.includes('NGAY LAM') ||
        t === 'NGÀY' ||
        t === 'NGAY'
    );
    const jobCol = texts.findIndex((t) => t.includes('CÔNG VIỆC') || t.includes('CONG VIEC'));
    if (dateCol >= 0 && jobCol >= 0) {
      const findCol = (pred: (s: string) => boolean, fallback: number) => {
        const idx = texts.findIndex(pred);
        return idx >= 0 ? idx : fallback;
      };
      return {
        headerRowIdx: r,
        dateCol,
        teamCol: findCol((t) => t === 'ĐỘI' || t === 'DOI', 2),
        ioCol: findCol((t) => t.includes('XUẤT NHẬP') || t.includes('XUAT NHAP'), 3),
        jobCol,
        commodityCol: findCol((t) => t.includes('HÀNG HÓA') || t.includes('HANG HOA'), 5),
        bagsCol: findCol((t) => t.includes('(BAO)'), 6),
        unitKgCol: findCol((t) => t.includes('TỊNH'), 7),
        totalKgCol: findCol((t) => t === 'SỐ LƯỢNG (KG)' || t.includes('LƯỢNG (KG)'), 8),
        truckScaleCol: findCol((t) => t.includes('CÂN XE'), 9),
        vehicleCol: findCol((t) => t.includes('PHƯƠNG TIỆN') || t.includes('BIỂN SỐ'), 10),
        contCol: findCol((t) => t.includes('SỐ CONT'), 11),
        contPriceCol: findCol((t) => t.includes('ĐƠN GIÁ ĐÓNG CONT'), 12),
        truckPriceCol: findCol((t) => t.includes('ĐƠN GIÁ XUẤT/XUỐNG'), 14),
        baggingPriceCol: findCol((t) => t.includes('ĐƠN GIÁ MAY TÚI'), 16),
        otherPriceCol: findCol((t) => t.includes('ĐƠN GIÁ CPHÍ KHÁC') || t.includes('BỒI DƯỠNG'), 18),
        totalAmountCol: findCol((t) => t === 'TỔNG TIỀN' || t.includes('TỔNG TIỀN'), 20),
        noteCol: findCol((t) => t.includes('GHI CHÚ') || t.includes('GHI CHU'), 21),
      };
    }
  }
  return null;
}

/**
 * Đọc workbook Excel mẫu `YLINH. NHẬP LAU-NSX ĐTM-ĐỘI BÌNH+TÈO 2026.xlsx`
 * (hoặc file từng đội xuất ra từ hệ thống) thành danh sách LauDtmEntry với sourceKey ổn định.
 */
export function parseLauDtmWorkbook(buffer: Buffer | ArrayBuffer): LauDtmEntry[] {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  const occurrenceByBaseKey = new Map<string, number>();
  const results: LauDtmEntry[] = [];

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws || !ws['!ref']) continue;

    const range = XLSX.utils.decode_range(ws['!ref']);
    const layout = detectColumnLayout(ws, range.e.r);
    if (!layout) continue;

    const sheetDefaultTeam: LauDtmTeam = normalizeLauDtmTeam(sheetName);
    const sheetUpper = sheetName.toUpperCase();
    const hasExplicitSheetTeam =
      sheetUpper.includes('BÌNH') ||
      sheetUpper.includes('BINH') ||
      sheetUpper.includes('TÈO') ||
      sheetUpper.includes('TEO');
    let seqInSheet = 0;

    for (let r = layout.headerRowIdx + 1; r <= range.e.r; r++) {
      const dateAddr = XLSX.utils.encode_cell({ r, c: layout.dateCol });
      const dateCell = ws[dateAddr] as XLSX.CellObject | undefined;
      const workDate = parseExcelDateCell(dateCell);
      const jobDescription = getCellText(ws, r, layout.jobCol);

      if (!workDate || !jobDescription) continue;
      if (
        jobDescription.toLowerCase().includes('người lập bảng') ||
        jobDescription.toLowerCase().includes('xác nhận')
      ) {
        continue;
      }

      const monthKey = getMonthKeyFromIsoDate(workDate);
      if (!monthKey) continue;

      const rawTeam = getCellText(ws, r, layout.teamCol);
      const team: LauDtmTeam = rawTeam
        ? normalizeLauDtmTeam(rawTeam)
        : hasExplicitSheetTeam
          ? sheetDefaultTeam
          : resolveDefaultTeamByDate(workDate, 'BÌNH');
      const ioType = normalizeLauDtmIoType(getCellText(ws, r, layout.ioCol));
      const commodityRaw = getCellText(ws, r, layout.commodityCol);
      const commodity = commodityRaw || 'Gạo';

      const bagCount = getCellNum(ws, r, layout.bagsCol) ?? 0;
      const unitWeightKg = getCellNum(ws, r, layout.unitKgCol);
      const rawTotalKg = getCellNum(ws, r, layout.totalKgCol);
      const truckScaleKg = getCellNum(ws, r, layout.truckScaleCol);
      const vehiclePlate = getCellText(ws, r, layout.vehicleCol);
      const containerNo = getCellText(ws, r, layout.contCol);

      const contPrice = getCellNum(ws, r, layout.contPriceCol) ?? 0;
      const truckPrice = getCellNum(ws, r, layout.truckPriceCol) ?? 0;
      const baggingPalletPrice = getCellNum(ws, r, layout.baggingPriceCol) ?? 0;
      const otherPrice = getCellNum(ws, r, layout.otherPriceCol) ?? 0;
      const rawTotalAmount = getCellNum(ws, r, layout.totalAmountCol) ?? 0;
      const note = getCellText(ws, r, layout.noteCol);

      const formulaKg = unitWeightKg !== null && unitWeightKg > 0 ? bagCount * unitWeightKg : 0;
      const manualKgOverride =
        rawTotalKg !== null &&
        rawTotalKg > 0 &&
        (unitWeightKg === null || Math.abs(rawTotalKg - formulaKg) > 0.5);

      const isPaidAlready =
        note.toUpperCase().includes('NHẬN TIỀN') &&
        rawTotalAmount === 0 &&
        contPrice === 0 &&
        truckPrice === 0 &&
        baggingPalletPrice === 0 &&
        otherPrice === 0;

      const hasCont = Boolean(containerNo) || contPrice > 0;

      const calc = calculateLauDtmAmounts({
        bagCount,
        unitWeightKg,
        totalKg: manualKgOverride ? rawTotalKg : undefined,
        manualKgOverride,
        truckScaleKg,
        hasCont,
        containerNo,
        contPrice,
        truckPrice,
        baggingPalletPrice,
        otherPrice,
        isPaidAlready,
        note,
      });

      const baseKey = buildLauDtmSourceBaseKey({
        workDate,
        team,
        jobDescription,
        commodity,
        bagCount: calc.bagCount,
        unitWeightKg: calc.unitWeightKg,
        vehiclePlate,
        containerNo: calc.containerNo,
      });
      const occ = (occurrenceByBaseKey.get(baseKey) || 0) + 1;
      occurrenceByBaseKey.set(baseKey, occ);
      const sourceKey = `${baseKey}#${occ}`;

      seqInSheet += 1;
      results.push({
        id: sourceKey,
        sourceKey,
        monthKey,
        workDate,
        team,
        ioType,
        jobDescription,
        commodity,
        vehiclePlate,
        ...calc,
        userEdited: false,
        sortOrder: seqInSheet,
      });
    }
  }

  return results;
}
