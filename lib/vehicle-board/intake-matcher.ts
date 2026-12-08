import * as XLSX from 'xlsx';
import { removeVietnameseTones } from '../dang-tai/unaccent';
import { DailyPlanDay } from '../rice-progress/types';
import {
  findCol,
  findHeaderRowIndex,
  normalizeHeader,
  normalizeText,
  parseExcelDateInfo,
  toNumber,
} from '../rice-stats/excel-utils';
import { DispatchMatchResult, DispatchOrder, IntakeSlipBrief, VehicleItem } from './types';

function dmyToIso(dmy: string): string {
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return '';
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function isoToDmy(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00Z`).getTime();
  const b = new Date(`${toIso}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
}

/**
 * Chuẩn hóa tên phương tiện:
 * "NN 05", "NN-5", "NGUYÊN NGUYÊN 05" -> "NN05"
 * "ĐT-21714" -> "DT21714"
 */
export function normalizeVehicleCode(raw: string): string {
  const ascii = removeVietnameseTones(raw || '')
    .toUpperCase()
    .replace(/NGUYEN\s*NGUYEN/g, 'NN')
    .replace(/[^A-Z0-9]/g, '');

  const nnMatch = ascii.match(/^NN0*(\d+)$/);
  if (nnMatch) {
    return `NN${nnMatch[1].padStart(2, '0')}`;
  }
  return ascii;
}

/**
 * Trích xuất các phiếu cân từ File Lúa Tươi hoặc File Lúa Khô phục vụ đối chiếu phương tiện.
 */
export function parseIntakeSlipsForDispatch(
  buffer: ArrayBuffer | Uint8Array | Buffer | null | undefined,
  source: 'fresh' | 'dry'
): IntakeSlipBrief[] {
  if (!buffer) return [];
  const wb = XLSX.read(buffer, { type: 'array' });

  const sheetName =
    source === 'fresh'
      ? wb.SheetNames.find((s) => normalizeHeader(s).includes('LUA TUOI (2)')) ||
        wb.SheetNames.find((s) => normalizeHeader(s).includes('LUA TUOI')) ||
        wb.SheetNames[0]
      : wb.SheetNames.find(
          (s) => normalizeHeader(s).includes('LUA KHÔ') || normalizeHeader(s).includes('LUA KHO')
        ) || wb.SheetNames[0];

  if (!sheetName) return [];

  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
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
  const cSupplier = findCol(headers, ['NHÀ CUNG CẤP', 'KHÁCH HÀNG'], 3);
  const cVehicle = findCol(headers, ['PHƯƠNG TIỆN'], 4);
  const cVariety = findCol(headers, ['LOẠI LÚA'], 5);
  const cWeight = findCol(headers, ['SỐ LƯỢNG (KG)', 'SỐ LƯỢNG'], 7);

  const out: IntakeSlipBrief[] = [];

  for (let i = headerIdx + 1; i < rawRows.length; i++) {
    const r = rawRows[i] || [];
    const dateInfo = parseExcelDateInfo(r[cDate]);
    const supplier = normalizeText(r[cSupplier]).toUpperCase();
    const soLuongKg = toNumber(r[cWeight]);
    if (!dateInfo || soLuongKg <= 0) continue;
    if (supplier.includes('TỔNG CỘNG') || supplier.includes('TONG CONG')) continue;

    const ngayCanIso = dmyToIso(dateInfo.dateStr);
    if (!ngayCanIso) continue;

    const phuongTien = normalizeText(r[cVehicle]).toUpperCase();
    if (!phuongTien) continue;

    out.push({
      source,
      ngayCanIso,
      ngayCanDmy: dateInfo.dateStr,
      phuongTien,
      nhaCungCap: supplier,
      loaiLua: normalizeText(r[cVariety]).toUpperCase(),
      soLuongKg,
      soHd: normalizeText(r[cContract]).toUpperCase(),
    });
  }

  return out;
}

function buildVehicleAliasMap(vehicles: VehicleItem[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const v of vehicles) {
    const aliases = new Set<string>();
    const main = normalizeVehicleCode(v.name);
    if (main) aliases.add(main);
    if (v.regNumber) {
      const reg = normalizeVehicleCode(v.regNumber);
      if (reg) aliases.add(reg);
    }
    if (v.codeNumber) {
      const code = normalizeVehicleCode(`NN${v.codeNumber}`);
      if (code) aliases.add(code);
    }
    for (const al of aliases) {
      map.set(al, aliases);
    }
  }
  return map;
}

function slipMatchesVehicle(
  slipVehicleRaw: string,
  orderVehicleNorm: string,
  aliases: Set<string> | undefined
): boolean {
  const slipNorm = normalizeVehicleCode(slipVehicleRaw);
  if (!slipNorm || !orderVehicleNorm) return false;
  if (slipNorm === orderVehicleNorm) return true;
  if (aliases && aliases.has(slipNorm)) return true;
  // Hỗ trợ trường hợp ô phương tiện ghi ghép như "NN05 + NN25" hoặc "GHE NN05"
  if (slipNorm.includes(orderVehicleNorm)) return true;
  if (aliases) {
    for (const al of aliases) {
      if (al.length >= 4 && slipNorm.includes(al)) return true;
    }
  }
  return false;
}

export function matchDispatchesWithIntake(
  orders: DispatchOrder[],
  slips: IntakeSlipBrief[],
  vehicles: VehicleItem[],
  referenceDateIso: string,
  overdueThresholdDays = 2
): DispatchMatchResult[] {
  const aliasMap = buildVehicleAliasMap(vehicles);

  return orders.map((order) => {
    const orderNorm = normalizeVehicleCode(order.vehicleCode);
    const aliases = aliasMap.get(orderNorm);
    const daysElapsed = Math.max(0, diffDaysIso(order.dispatchDateIso, referenceDateIso));

    if (order.manualDone) {
      return {
        order,
        status: 'manual_done',
        daysElapsed,
        matchedSlips: [],
        totalMatchedKg: 0,
        firstMatchDateDmy: '',
        warningMessage: 'Đã đánh dấu hoàn tất thủ công.',
      };
    }

    const matchedSlips = slips
      .filter(
        (s) =>
          s.ngayCanIso >= order.dispatchDateIso &&
          slipMatchesVehicle(s.phuongTien, orderNorm, aliases)
      )
      .sort((a, b) => a.ngayCanIso.localeCompare(b.ngayCanIso));

    if (matchedSlips.length > 0) {
      const totalMatchedKg = matchedSlips.reduce((sum, s) => sum + s.soLuongKg, 0);
      return {
        order,
        status: 'matched',
        daysElapsed,
        matchedSlips,
        totalMatchedKg,
        firstMatchDateDmy: matchedSlips[0].ngayCanDmy,
        warningMessage: '',
      };
    }

    if (daysElapsed >= overdueThresholdDays) {
      return {
        order,
        status: 'overdue',
        daysElapsed,
        matchedSlips: [],
        totalMatchedKg: 0,
        firstMatchDateDmy: '',
        warningMessage: `${order.vehicleCode} điều ngày ${isoToDmy(order.dispatchDateIso)} (${order.customerGroup || 'chưa rõ KH'}, KCS ${order.kcs || '-'}) đã ${daysElapsed} ngày nhưng chưa có phiếu cân trong File Lúa!`,
      };
    }

    return {
      order,
      status: 'pending',
      daysElapsed,
      matchedSlips: [],
      totalMatchedKg: 0,
      firstMatchDateDmy: '',
      warningMessage:
        daysElapsed === 1
          ? `${order.vehicleCode} điều ngày ${isoToDmy(order.dispatchDateIso)} (${order.customerGroup || 'chưa rõ KH'}) — hôm nay chưa thấy phiếu cân (kiểm tra xem đã nhập phiếu chưa hoặc nhận xong chưa).`
          : `Mới điều ${daysElapsed} ngày, đang chờ phiếu cân.`,
    };
  });
}

export interface MissingPlanSlipAlert {
  dateIso: string;
  dateDmy: string;
  daysAgo: number;
  supplier: string;
  kcs: string;
  contractNo: string;
  plannedKg: number;
  message: string;
}

function normSupplierForMatch(raw: string): string {
  return removeVietnameseTones(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Kiểm tra các nhóm có trong lịch kế hoạch (1..lookbackDays ngày trước) nhưng chưa thấy bất kỳ
 * phiếu cân nào của nhóm đó trong File Lúa Tươi & Lúa Khô (tránh trường hợp quên nhập phiếu).
 */
export function checkMissingPlanSlips(
  planDays: DailyPlanDay[],
  slips: IntakeSlipBrief[],
  referenceDateIso: string,
  lookbackDays = 3
): MissingPlanSlipAlert[] {
  if (planDays.length === 0 || slips.length === 0) return [];
  const alerts: MissingPlanSlipAlert[] = [];

  for (const day of planDays) {
    const daysAgo = diffDaysIso(day.dateIso, referenceDateIso);
    if (daysAgo < 1 || daysAgo > lookbackDays) continue;

    // Gom theo nhà cung cấp trong ngày đó
    const bySup = new Map<string, { supplier: string; kcs: string; contractNo: string; kg: number }>();
    for (const it of day.items) {
      const key = normSupplierForMatch(it.supplier);
      if (!key) continue;
      const cur = bySup.get(key) || {
        supplier: it.supplier,
        kcs: it.kcs,
        contractNo: it.contractNo,
        kg: 0,
      };
      cur.kg += it.quantityKg;
      bySup.set(key, cur);
    }

    for (const [supKey, info] of bySup.entries()) {
      const hasSlip = slips.some((s) => {
        if (s.ngayCanIso < day.dateIso) return false;
        const slipSup = normSupplierForMatch(s.nhaCungCap);
        return slipSup && (slipSup.includes(supKey) || supKey.includes(slipSup));
      });

      if (!hasSlip) {
        alerts.push({
          dateIso: day.dateIso,
          dateDmy: day.dateDmy,
          daysAgo,
          supplier: info.supplier,
          kcs: info.kcs,
          contractNo: info.contractNo,
          plannedKg: info.kg,
          message: `Nhóm ${info.supplier} (${info.contractNo || '00'}, KCS ${info.kcs || '-'}) có lịch ngày ${day.dateDmy} nhưng ${daysAgo === 1 ? 'hôm nay' : `đã ${daysAgo} ngày`} chưa thấy phiếu cân — kiểm tra xem đã nhập phiếu chưa hoặc nhận lúa xong chưa!`,
        });
      }
    }
  }

  return alerts.sort((a, b) => b.daysAgo - a.daysAgo);
}
