import {
  normalizeContractNoKey,
  normalizeRiceCategoryKey,
  normalizeSupplierKey,
} from './contract-parser';
import { normalizeVehicleKey } from './slip-fingerprint';
import {
  ContractGroup,
  RiceExtractionResult,
  RiceSlipCandidate,
  RiceSourceKind,
} from './types';

export type ReconcileStatus = 'matched' | 'mismatch' | 'missing_contract' | 'need_close';

export interface ReconcileCheckItem {
  id: string;
  source: RiceSourceKind;
  supplier: string;
  contractNo: string;
  riceVariety: string;
  targetDateIso: string;

  // Dữ liệu từ File Lúa trong ngày kiểm tra
  riceSlipsCount: number;
  riceKg: number;
  riceDeposit: number;
  riceVehicles: string[];

  // Dữ liệu đối chiếu từ File Hợp Đồng
  matchedGroup: ContractGroup | null;
  contractDateKg: number;
  contractDateDeposit: number;
  contractDateVehicles: string;
  contractTotalReceivedKg: number;
  contractTotalKg: number;
  contractTotalDeductedDeposit: number;
  contractTotalDeposit: number;
  contractStatuses: string[];

  // Kết quả kiểm tra chi tiết
  kgMatched: boolean;
  kgNote: string;
  vehicleMatched: boolean;
  missingVehicles: string[];
  extraVehicles: string[];
  vehicleNote: string;
  depositMatched: boolean;
  depositNote: string;
  needsCloseStatus: boolean;
  statusNote: string;
  overallStatus: ReconcileStatus;
}

export interface ContractCloseAlert {
  groupId: string;
  supplier: string;
  contractNo: string;
  riceCategory: string;
  currentStatuses: string[];
  totalDeposit: number;
  deductedDeposit: number;
  totalContractKg: number;
  receivedKg: number;
  reason: string;
}

export interface ReconcileReportResult {
  targetDateIso: string;
  items: ReconcileCheckItem[];
  closeAlerts: ContractCloseAlert[];
  summary: {
    totalItems: number;
    matchedCount: number;
    mismatchCount: number;
    needCloseCount: number;
    totalRiceKg: number;
    totalRiceDeposit: number;
  };
}

function findMatchingGroup(
  supplierRaw: string,
  contractNoRaw: string,
  source: RiceSourceKind,
  groups: ContractGroup[]
): ContractGroup | null {
  const supKey = normalizeSupplierKey(supplierRaw);
  const hdKey = normalizeContractNoKey(contractNoRaw);
  if (!supKey) return null;

  const targetCat = source === 'fresh' ? 'TUOI' : 'KHO';

  const sameSup = groups.filter((g) => g.supplierNorm === supKey);
  if (sameSup.length === 0) return null;

  const sameSupAndHd = hdKey
    ? sameSup.filter((g) => g.contractNoNorm === hdKey)
    : sameSup;
  const pool = sameSupAndHd.length > 0 ? sameSupAndHd : sameSup;

  const sameCat = pool.filter(
    (g) => normalizeRiceCategoryKey(g.riceCategory) === targetCat
  );
  const candidates = sameCat.length > 0 ? sameCat : pool;

  return (
    candidates.find((g) => !g.isFullyClosed) ??
    candidates[candidates.length - 1] ??
    null
  );
}

function extractVehicleTokens(text: string): string[] {
  if (!text) return [];
  return text
    .split(/[\n,;+]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function isSingleVehicleMatch(riceVehicle: string, contractToken: string): boolean {
  const vKey = normalizeVehicleKey(riceVehicle);
  const cKey = normalizeVehicleKey(contractToken);
  if (!vKey || !cKey) return false;
  if (vKey === cKey) return true;
  if (cKey.length >= 5 && vKey.includes(cKey)) return true;
  if (vKey.length >= 5 && cKey.includes(vKey)) return true;
  return false;
}

export function shouldRecommendCloseContract(group: ContractGroup): {
  needed: boolean;
  reason: string;
} {
  if (group.isFullyClosed) {
    return { needed: false, reason: '' };
  }

  const activeStatuses = Array.from(
    new Set(
      group.rows
        .map((r) => (r.status || '').trim().toUpperCase())
        .filter((s) => s === 'MỚI' || s === 'ĐANG NHẬN')
    )
  );
  if (activeStatuses.length === 0) {
    return { needed: false, reason: '' };
  }

  const depositDone =
    group.totalDeposit > 0 && group.existingDeductedDeposit >= group.totalDeposit;
  const kgDone =
    group.totalContractKg > 0 && group.existingReceivedKg >= group.totalContractKg;

  if (depositDone && kgDone) {
    return {
      needed: true,
      reason: 'Đã trừ xong tiền cọc và nhận đủ sản lượng HĐ → cần đổi trạng thái sang HẾT HĐ.',
    };
  }
  if (depositDone) {
    return {
      needed: true,
      reason: 'Đã trừ xong toàn bộ tiền cọc → cần đổi trạng thái sang HẾT HĐ.',
    };
  }
  if (kgDone) {
    return {
      needed: true,
      reason: 'Đã nhận đủ sản lượng hợp đồng → cần đổi trạng thái sang HẾT HĐ.',
    };
  }
  return { needed: false, reason: '' };
}

/**
 * Đối chiếu dữ liệu đã nhập trong File Lúa (Lúa Tươi + Lúa Khô) với File Hợp Đồng
 * để kiểm tra: Lượng (kg), Phương tiện, Tiền cọc, và nhắc đổi trạng thái HẾT HĐ nếu đã trừ xong.
 */
export function buildReconcileReport(
  riceExtraction: RiceExtractionResult,
  contractGroups: ContractGroup[]
): ReconcileReportResult {
  const targetDateIso = riceExtraction.targetDateIso;
  const groupedSlips = new Map<string, RiceSlipCandidate[]>();

  for (const slip of riceExtraction.contractSlips) {
    const key = [
      slip.source,
      normalizeSupplierKey(slip.nhaCungCap),
      normalizeContractNoKey(slip.soHd),
    ].join('|');
    const arr = groupedSlips.get(key) || [];
    arr.push(slip);
    groupedSlips.set(key, arr);
  }

  const items: ReconcileCheckItem[] = [];

  for (const [key, slips] of groupedSlips.entries()) {
    const first = slips[0];
    const riceKg = slips.reduce((s, x) => s + x.soLuongKg, 0);
    const riceDeposit = slips.reduce((s, x) => s + x.truCoc, 0);
    const riceVehicles = Array.from(
      new Set(slips.map((x) => x.phuongTien.trim()).filter(Boolean))
    );

    const matchedGroup = findMatchingGroup(
      first.nhaCungCap,
      first.soHd,
      first.source,
      contractGroups
    );

    if (!matchedGroup) {
      items.push({
        id: `chk-${key}`,
        source: first.source,
        supplier: first.nhaCungCap,
        contractNo: first.soHd,
        riceVariety: first.loaiLua,
        targetDateIso,
        riceSlipsCount: slips.length,
        riceKg,
        riceDeposit,
        riceVehicles,
        matchedGroup: null,
        contractDateKg: 0,
        contractDateDeposit: 0,
        contractDateVehicles: '',
        contractTotalReceivedKg: 0,
        contractTotalKg: 0,
        contractTotalDeductedDeposit: 0,
        contractTotalDeposit: 0,
        contractStatuses: [],
        kgMatched: false,
        kgNote: 'Không tìm thấy hợp đồng tương ứng trong File Hợp Đồng.',
        vehicleMatched: false,
        missingVehicles: riceVehicles,
        extraVehicles: [],
        vehicleNote:
          riceVehicles.length > 0
            ? `Thiếu PT trên HĐ: ${riceVehicles.join(', ')}`
            : 'Không có thông tin PT.',
        depositMatched: riceDeposit === 0,
        depositNote:
          riceDeposit > 0
            ? 'Không tìm thấy hợp đồng để đối chiếu tiền cọc.'
            : 'Không trừ cọc.',
        needsCloseStatus: false,
        statusNote: 'Chưa khớp hợp đồng.',
        overallStatus: 'missing_contract',
      });
      continue;
    }

    const sameDateRows = matchedGroup.rows.filter(
      (r) => r.existingDeductDateIso === targetDateIso
    );
    const contractDateKg = sameDateRows.reduce((s, r) => s + r.existingReceivedKg, 0);
    const contractDateDeposit = sameDateRows.reduce(
      (s, r) => s + r.existingDeductedDeposit,
      0
    );
    const contractDateVehicles = sameDateRows
      .map((r) => r.existingVehicles)
      .filter(Boolean)
      .join(', ');
    const allGroupVehicles = matchedGroup.rows
      .map((r) => r.existingVehicles)
      .filter(Boolean)
      .join(', ');

    // 1. Kiểm tra Lượng (kg)
    let kgMatched = false;
    let kgNote = '';
    if (sameDateRows.length > 0) {
      const diffKg = contractDateKg - riceKg;
      if (Math.abs(diffKg) === 0) {
        kgMatched = true;
        kgNote = `Khớp đúng ${riceKg.toLocaleString('vi-VN')} kg trong ngày.`;
      } else {
        kgNote = `Lệch ${Math.abs(diffKg).toLocaleString('vi-VN')} kg (File Lúa: ${riceKg.toLocaleString('vi-VN')} kg, File HĐ ngày này: ${contractDateKg.toLocaleString('vi-VN')} kg).`;
      }
    } else if (matchedGroup.existingReceivedKg >= riceKg && matchedGroup.existingReceivedKg > 0) {
      kgMatched = true;
      kgNote = `Không ghi ngày trừ ${targetDateIso}, nhưng tổng đã nhận trên HĐ là ${matchedGroup.existingReceivedKg.toLocaleString('vi-VN')} kg (>= ${riceKg.toLocaleString('vi-VN')} kg).`;
    } else {
      kgNote = `Chưa trừ vào File HĐ (File Lúa có ${riceKg.toLocaleString('vi-VN')} kg, File HĐ ngày này: 0 kg).`;
    }

    // 2. Kiểm tra Phương tiện (đối chiếu 2 chiều: thiếu trên HĐ hoặc thừa/lệch trên HĐ)
    const vehiclesToCheck = sameDateRows.length > 0 ? contractDateVehicles : allGroupVehicles;
    const contractVehicleTokens = extractVehicleTokens(vehiclesToCheck);
    const missingVehicles = riceVehicles.filter(
      (v) => !contractVehicleTokens.some((ct) => isSingleVehicleMatch(v, ct))
    );
    const extraVehicles =
      sameDateRows.length > 0
        ? contractVehicleTokens.filter(
            (ct) => !riceVehicles.some((v) => isSingleVehicleMatch(v, ct))
          )
        : [];
    const vehicleMatched = missingVehicles.length === 0 && extraVehicles.length === 0;
    const vehicleParts: string[] = [];
    if (missingVehicles.length > 0) {
      vehicleParts.push(`Thiếu PT trên HĐ: ${missingVehicles.join(', ')}`);
    }
    if (extraVehicles.length > 0) {
      vehicleParts.push(`Thừa/lệch PT trên HĐ: ${extraVehicles.join(', ')}`);
    }
    const vehicleNote = vehicleMatched
      ? riceVehicles.length > 0
        ? `Khớp đủ ${riceVehicles.length} phương tiện`
        : 'Khớp đủ phương tiện'
      : `${vehicleParts.join(' · ')} (File Lúa: ${riceVehicles.length} PT, File HĐ: ${contractVehicleTokens.length} PT)`;

    // 3. Kiểm tra Tiền cọc
    let depositMatched = true;
    let depositNote = 'Không phát sinh trừ cọc.';
    if (riceDeposit > 0) {
      if (sameDateRows.length > 0) {
        const diffDep = contractDateDeposit - riceDeposit;
        if (Math.abs(diffDep) < 1000) {
          depositMatched = true;
          depositNote = `Khớp trừ cọc ${riceDeposit.toLocaleString('vi-VN')} đ.`;
        } else {
          depositMatched = false;
          depositNote = `Lệch tiền cọc: File Lúa trừ ${riceDeposit.toLocaleString('vi-VN')} đ, File HĐ ngày này trừ ${contractDateDeposit.toLocaleString('vi-VN')} đ.`;
        }
      } else if (matchedGroup.existingDeductedDeposit >= riceDeposit) {
        depositMatched = true;
        depositNote = `File HĐ đã trừ lũy kế ${matchedGroup.existingDeductedDeposit.toLocaleString('vi-VN')} đ (>= ${riceDeposit.toLocaleString('vi-VN')} đ).`;
      } else {
        depositMatched = false;
        depositNote = `Chưa trừ cọc ${riceDeposit.toLocaleString('vi-VN')} đ vào File HĐ.`;
      }
    }

    // 4. Kiểm tra Trạng thái HĐ (ĐANG NHẬN -> HẾT HĐ)
    const closeCheck = shouldRecommendCloseContract(matchedGroup);
    const contractStatuses = Array.from(
      new Set(matchedGroup.rows.map((r) => (r.status || '').trim()).filter(Boolean))
    );

    const hasMismatch = !kgMatched || !vehicleMatched || !depositMatched;
    const overallStatus: ReconcileStatus = hasMismatch
      ? 'mismatch'
      : closeCheck.needed
        ? 'need_close'
        : 'matched';

    items.push({
      id: `chk-${key}`,
      source: first.source,
      supplier: first.nhaCungCap,
      contractNo: first.soHd,
      riceVariety: first.loaiLua,
      targetDateIso,
      riceSlipsCount: slips.length,
      riceKg,
      riceDeposit,
      riceVehicles,
      matchedGroup,
      contractDateKg,
      contractDateDeposit,
      contractDateVehicles: vehiclesToCheck,
      contractTotalReceivedKg: matchedGroup.existingReceivedKg,
      contractTotalKg: matchedGroup.totalContractKg,
      contractTotalDeductedDeposit: matchedGroup.existingDeductedDeposit,
      contractTotalDeposit: matchedGroup.totalDeposit,
      contractStatuses,
      kgMatched,
      kgNote,
      vehicleMatched,
      missingVehicles,
      extraVehicles,
      vehicleNote,
      depositMatched,
      depositNote,
      needsCloseStatus: closeCheck.needed,
      statusNote: closeCheck.needed
        ? closeCheck.reason
        : matchedGroup.isFullyClosed
          ? 'HẾT HĐ'
          : contractStatuses.join(', ') || 'ĐANG NHẬN',
      overallStatus,
    });
  }

  // Quét toàn bộ File HĐ để tìm mọi hợp đồng ĐANG NHẬN/MỚI đã trừ hết cọc/lượng nhưng chưa đổi sang HẾT HĐ
  const closeAlerts: ContractCloseAlert[] = [];
  for (const g of contractGroups) {
    const chk = shouldRecommendCloseContract(g);
    if (!chk.needed) continue;
    closeAlerts.push({
      groupId: g.groupId,
      supplier: g.supplier,
      contractNo: g.contractNo,
      riceCategory: g.riceCategory,
      currentStatuses: Array.from(
        new Set(g.rows.map((r) => (r.status || '').trim()).filter(Boolean))
      ),
      totalDeposit: g.totalDeposit,
      deductedDeposit: g.existingDeductedDeposit,
      totalContractKg: g.totalContractKg,
      receivedKg: g.existingReceivedKg,
      reason: chk.reason,
    });
  }

  const matchedCount = items.filter((i) => i.overallStatus === 'matched').length;
  const mismatchCount = items.filter(
    (i) => i.overallStatus === 'mismatch' || i.overallStatus === 'missing_contract'
  ).length;
  const needCloseCount = items.filter((i) => i.needsCloseStatus).length;

  return {
    targetDateIso,
    items,
    closeAlerts,
    summary: {
      totalItems: items.length,
      matchedCount,
      mismatchCount,
      needCloseCount,
      totalRiceKg: items.reduce((s, i) => s + i.riceKg, 0),
      totalRiceDeposit: items.reduce((s, i) => s + i.riceDeposit, 0),
    },
  };
}
