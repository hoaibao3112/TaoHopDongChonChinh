import { removeVietnameseTones } from '../dang-tai/unaccent';
import { normalizeContractNoKey, normalizeSupplierKey } from './contract-parser';
import { RiceSlipCandidate } from './types';

export function normalizeVehicleKey(raw: string): string {
  return removeVietnameseTones(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .trim();
}

export function computeSlipBaseKey(
  slip: Pick<
    RiceSlipCandidate,
    'source' | 'ngayCanIso' | 'nhaCungCap' | 'soHd' | 'phuongTien' | 'soLuongKg' | 'truCoc'
  >
): string {
  const source = slip.source;
  const dateIso = (slip.ngayCanIso || '').trim();
  const supplier = normalizeSupplierKey(slip.nhaCungCap || '');
  const contractNo = normalizeContractNoKey(slip.soHd || '');
  const vehicle = normalizeVehicleKey(slip.phuongTien || '');
  const kg = Math.round(Number(slip.soLuongKg) || 0);
  const deposit = Math.round(Number(slip.truCoc) || 0);

  return `${source}|${dateIso}|${supplier}|${contractNo}|${vehicle}|${kg}|${deposit}`;
}

export interface SlipWithFingerprint {
  slip: RiceSlipCandidate;
  baseKey: string;
  seq: number;
  fingerprint: string;
}

/**
 * Tạo mã định danh duy nhất cho từng phiếu cân trong ngày.
 * Dùng số thứ tự (#1, #2...) theo baseKey để 2 chuyến giống hệt nhau
 * trong cùng ngày không bị coi là trùng, đồng thời không phụ thuộc rowNumber.
 */
export function computeSlipFingerprints(
  slips: RiceSlipCandidate[]
): SlipWithFingerprint[] {
  const counts = new Map<string, number>();
  return slips.map((slip) => {
    const baseKey = computeSlipBaseKey(slip);
    const seq = (counts.get(baseKey) || 0) + 1;
    counts.set(baseKey, seq);
    return {
      slip,
      baseKey,
      seq,
      fingerprint: `${baseKey}#${seq}`,
    };
  });
}

export function buildSlipFingerprintMap(
  slips: RiceSlipCandidate[]
): Map<string, string> {
  const map = new Map<string, string>();
  for (const item of computeSlipFingerprints(slips)) {
    map.set(item.slip.id, item.fingerprint);
  }
  return map;
}
