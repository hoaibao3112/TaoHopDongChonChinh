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

  // Dữ liệu đối chiếu từ File Hợp Đồng (CHỈ tính trên targetDateIso)
  matchedGroup: ContractGroup | null;
  matchedSignDateIso: string;
  contractDateKg: number;
  contractDateDeposit: number;
  contractDateVehicles: string;
  contractTotalReceivedKg: number;
  contractTotalKg: number;
  contractTotalDeductedDeposit: number;
  contractTotalDeposit: number;
  contractStatuses: string[];

  // Kết quả kiểm tra chi tiết
  contractMatched: boolean;
  contractNote: string;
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
  signDateIso: string;
  riceCategory: string;
  currentStatuses: string[];
  totalDeposit: number;
  deductedDeposit: number;
  totalContractKg: number;
  receivedKg: number;
  reason: string;
}

export interface UnmatchedContractDeduction {
  groupId: string;
  supplier: string;
  contractNo: string;
  signDateIso: string;
  riceCategory: string;
  dateKg: number;
  dateDeposit: number;
  dateVehicles: string;
  reason: string;
}

export interface ReconcileReportResult {
  targetDateIso: string;
  items: ReconcileCheckItem[];
  closeAlerts: ContractCloseAlert[];
  unmatchedContractDeductions: UnmatchedContractDeduction[];
  summary: {
    totalItems: number;
    matchedCount: number;
    mismatchCount: number;
    needCloseCount: number;
    totalRiceKg: number;
    totalRiceDeposit: number;
  };
}

function isoToDmy(iso: string): string {
  const m = (iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '(chưa rõ ngày ký)';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function hasDeductionOnDate(group: ContractGroup, targetDateIso: string): boolean {
  return group.rows.some((r) => r.existingDeductDateIso === targetDateIso);
}

function sortLatestSignFirst(list: ContractGroup[]): ContractGroup[] {
  return list.slice().sort((a, b) => (b.signDateIso || '').localeCompare(a.signDateIso || ''));
}

interface ContractMatchOutcome {
  matchedGroup: ContractGroup | null;
  contractMatched: boolean;
  contractNote: string;
}

/**
 * Tìm hợp đồng khớp nhất cho ngày kiểm tra:
 * 1) Ưu tiên hợp đồng khớp Số HĐ có phát sinh trừ đúng targetDateIso (kể cả vừa đóng HẾT HĐ).
 * 2) Sau đó ưu tiên hợp đồng khớp Số HĐ đang mở (MỚI / ĐANG NHẬN), cùng loại lúa.
 * 3) Nếu không khớp số HĐ cũ (đã HẾT HĐ), tìm xem khách có hợp đồng nào ĐANG TRỪ ngày targetDateIso
 *    hoặc đang mở khác không, rồi báo rõ HĐ nào, ngày ký ngày mấy, và sai ở đâu.
 */
function findBestContractMatch(
  supplierRaw: string,
  contractNoRaw: string,
  source: RiceSourceKind,
  groups: ContractGroup[],
  targetDateIso: string
): ContractMatchOutcome {
  const supKey = normalizeSupplierKey(supplierRaw);
  const hdKey = normalizeContractNoKey(contractNoRaw);
  if (!supKey) {
    return {
      matchedGroup: null,
      contractMatched: false,
      contractNote: 'Thiếu tên nhà cung cấp trong File Lúa.',
    };
  }

  const targetCat = source === 'fresh' ? 'TUOI' : 'KHO';
  const targetCatLabel = source === 'fresh' ? 'LÚA TƯƠI' : 'LÚA KHÔ';
  const dateDmy = isoToDmy(targetDateIso);

  const sameSup = groups.filter((g) => g.supplierNorm === supKey);
  if (sameSup.length === 0) {
    return {
      matchedGroup: null,
      contractMatched: false,
      contractNote: `Không tìm thấy nhà cung cấp "${supplierRaw}" trong File Hợp Đồng.`,
    };
  }

  const isSameCat = (g: ContractGroup) => {
    const cat = normalizeRiceCategoryKey(g.riceCategory);
    return cat === targetCat || cat === 'OTHER';
  };

  const sameHd = hdKey ? sameSup.filter((g) => g.contractNoNorm === hdKey) : sameSup;

  const pickBest = (candidates: ContractGroup[]): ContractGroup | null => {
    if (candidates.length === 0) return null;
    const sameCat = sortLatestSignFirst(candidates.filter(isSameCat));
    if (sameCat.length > 0) return sameCat[0];
    return sortLatestSignFirst(candidates)[0];
  };

  // Ưu tiên 1: Khớp đúng Số HĐ và có trừ đúng targetDateIso
  const exactDateMatch = pickBest(sameHd.filter((g) => hasDeductionOnDate(g, targetDateIso)));
  // Ưu tiên 2: Khớp đúng Số HĐ và đang mở (MỚI / ĐANG NHẬN)
  const exactOpenMatch = pickBest(sameHd.filter((g) => !g.isFullyClosed));
  // Ưu tiên 3: Khác Số HĐ nhưng khách có trừ đúng vào targetDateIso trên File HĐ
  const otherDateMatch = pickBest(sameSup.filter((g) => hasDeductionOnDate(g, targetDateIso)));
  // Ưu tiên 4: Khác Số HĐ nhưng khách đang có HĐ mở (cùng loại lúa ưu tiên)
  const otherOpenMatch = pickBest(sameSup.filter((g) => !g.isFullyClosed));
  // Ưu tiên 5: HĐ cũ khớp số HĐ đã HẾT HĐ từ trước
  const closedExact = pickBest(sameHd);

  const chosen =
    exactDateMatch ?? exactOpenMatch ?? otherDateMatch ?? otherOpenMatch ?? closedExact ?? sortLatestSignFirst(sameSup)[0];

  if (!chosen) {
    return {
      matchedGroup: null,
      contractMatched: false,
      contractNote: 'Không tìm thấy hợp đồng phù hợp.',
    };
  }

  const signDmy = isoToDmy(chosen.signDateIso);
  const chosenCat = normalizeRiceCategoryKey(chosen.riceCategory);
  const categoryMismatch = chosenCat !== 'OTHER' && chosenCat !== targetCat;
  const hdMismatch = Boolean(hdKey && chosen.contractNoNorm !== hdKey);
  const deductedToday = hasDeductionOnDate(chosen, targetDateIso);

  const issues: string[] = [];

  if (hdMismatch) {
    if (deductedToday) {
      issues.push(
        `File Lúa điền nhầm Số HĐ "${contractNoRaw}" → cần sửa File Lúa thành HĐ "${chosen.contractNo}" (ngày ký ${signDmy}), vì ngày ${dateDmy} trên File HĐ đang trừ vào HĐ này`
      );
    } else if (closedExact && closedExact.isFullyClosed) {
      issues.push(
        `File Lúa điền nhầm Số HĐ "${contractNoRaw}" (HĐ cũ "${closedExact.contractNo}" ký ${isoToDmy(closedExact.signDateIso)} đã HẾT HĐ) → cần sửa File Lúa thành HĐ đang mở "${chosen.contractNo}" (ngày ký ${signDmy})`
      );
    } else {
      issues.push(
        `File Lúa điền nhầm Số HĐ "${contractNoRaw}" → HĐ đang mở đúng trong File HĐ là "${chosen.contractNo}" (ngày ký ${signDmy})`
      );
    }
  } else if (!deductedToday && chosen.isFullyClosed) {
    issues.push(
      `File Lúa điền nhầm vào HĐ cũ đã HẾT HĐ "${chosen.contractNo}" (ngày ký ${signDmy}) — chưa có dòng trừ ngày ${dateDmy} và chưa có HĐ mới mở`
    );
  }

  if (categoryMismatch) {
    issues.push(
      `File Lúa nhập nhầm bên ${targetCatLabel} (hoặc sai Số HĐ): HĐ "${chosen.contractNo}" (ngày ký ${signDmy}) là ${chosen.riceCategory}`
    );
  }

  if (issues.length > 0) {
    return {
      matchedGroup: chosen,
      contractMatched: false,
      contractNote: issues.join(' · '),
    };
  }

  return {
    matchedGroup: chosen,
    contractMatched: true,
    contractNote: `Đúng HĐ ${chosen.contractNo} (ngày ký ${signDmy}).`,
  };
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
 * Đối chiếu CHỈ TRÊN ĐÚNG NGÀY ĐƯỢC CHỌN (targetDateIso, mặc định hôm qua) giữa File Lúa và File Hợp Đồng:
 * - Đã cập nhật đúng ngày trừ cọc (targetDateIso) chưa
 * - Đúng Hợp Đồng (số HĐ, ngày ký, loại lúa) chưa — nếu sai báo rõ HĐ ngày ký ngày mấy và sai ở đâu
 * - Khớp Lượng (kg), Phương tiện (đủ số lượng & đúng biển/tên ghe), và Tiền cọc của đúng ngày đó
 * - Nhắc đổi trạng thái HẾT HĐ nếu đã trừ xong cọc/lượng
 */
export function buildReconcileReport(
  riceExtraction: RiceExtractionResult,
  contractGroups: ContractGroup[]
): ReconcileReportResult {
  const targetDateIso = riceExtraction.targetDateIso;
  const dateDmy = isoToDmy(targetDateIso);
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
  const matchedGroupIds = new Set<string>();

  for (const [key, slips] of groupedSlips.entries()) {
    const first = slips[0];
    const riceKg = slips.reduce((s, x) => s + x.soLuongKg, 0);
    const riceDeposit = slips.reduce((s, x) => s + x.truCoc, 0);
    const riceVehicles = Array.from(
      new Set(slips.map((x) => x.phuongTien.trim()).filter(Boolean))
    );

    const matchOutcome = findBestContractMatch(
      first.nhaCungCap,
      first.soHd,
      first.source,
      contractGroups,
      targetDateIso
    );
    const matchedGroup = matchOutcome.matchedGroup;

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
        matchedSignDateIso: '',
        contractDateKg: 0,
        contractDateDeposit: 0,
        contractDateVehicles: '',
        contractTotalReceivedKg: 0,
        contractTotalKg: 0,
        contractTotalDeductedDeposit: 0,
        contractTotalDeposit: 0,
        contractStatuses: [],
        contractMatched: false,
        contractNote: matchOutcome.contractNote,
        kgMatched: false,
        kgNote: `Không có HĐ để kiểm tra lượng ngày ${dateDmy}.`,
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

    matchedGroupIds.add(matchedGroup.groupId);
    const signDmy = isoToDmy(matchedGroup.signDateIso);
    const hdLabel = `HĐ ${matchedGroup.contractNo} (ký ${signDmy})`;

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

    // 1. Kiểm tra Lượng (kg) CHỈ trên ngày targetDateIso — không fallback cộng dồn ngày khác
    let kgMatched = false;
    let kgNote = '';
    if (sameDateRows.length > 0) {
      const diffKg = contractDateKg - riceKg;
      if (Math.abs(diffKg) === 0) {
        kgMatched = true;
        kgNote = `Khớp đúng ${riceKg.toLocaleString('vi-VN')} kg ngày ${dateDmy}.`;
      } else {
        kgNote = `Sai lượng ngày ${dateDmy} ở ${hdLabel}: lệch ${Math.abs(diffKg).toLocaleString('vi-VN')} kg (File Lúa: ${riceKg.toLocaleString('vi-VN')} kg, File HĐ ngày này: ${contractDateKg.toLocaleString('vi-VN')} kg).`;
      }
    } else {
      kgNote = `Chưa trừ ngày ${dateDmy} trên ${hdLabel} (File Lúa: ${riceKg.toLocaleString('vi-VN')} kg, File HĐ ngày này: 0 kg).`;
    }

    // 2. Kiểm tra Phương tiện CHỈ trên ngày targetDateIso (2 chiều: thiếu hoặc thừa)
    const contractVehicleTokens = extractVehicleTokens(contractDateVehicles);
    const missingVehicles = riceVehicles.filter(
      (v) => !contractVehicleTokens.some((ct) => isSingleVehicleMatch(v, ct))
    );
    const extraVehicles =
      sameDateRows.length > 0
        ? contractVehicleTokens.filter(
            (ct) => !riceVehicles.some((v) => isSingleVehicleMatch(v, ct))
          )
        : [];
    const vehicleMatched =
      sameDateRows.length > 0 &&
      missingVehicles.length === 0 &&
      extraVehicles.length === 0;

    let vehicleNote = '';
    if (sameDateRows.length === 0) {
      vehicleNote =
        riceVehicles.length > 0
          ? `Chưa cập nhật PT ngày ${dateDmy} trên ${hdLabel}: thiếu ${riceVehicles.join(', ')}`
          : `Chưa có dòng trừ ngày ${dateDmy} trên ${hdLabel}`;
    } else if (vehicleMatched) {
      vehicleNote =
        riceVehicles.length > 0
          ? `Khớp đủ ${riceVehicles.length} PT ngày ${dateDmy}`
          : `Khớp đủ phương tiện ngày ${dateDmy}`;
    } else {
      const vehicleParts: string[] = [];
      if (missingVehicles.length > 0) {
        vehicleParts.push(`Thiếu PT: ${missingVehicles.join(', ')}`);
      }
      if (extraVehicles.length > 0) {
        vehicleParts.push(`Thừa/lệch PT trên HĐ: ${extraVehicles.join(', ')}`);
      }
      vehicleNote = `Sai PT ngày ${dateDmy} ở ${hdLabel}: ${vehicleParts.join(' · ')} (File Lúa: ${riceVehicles.length} PT, File HĐ: ${contractVehicleTokens.length} PT)`;
    }

    // 3. Kiểm tra Tiền cọc CHỈ trên ngày targetDateIso — không fallback lũy kế ngày khác
    let depositMatched = true;
    let depositNote = `Không phát sinh trừ cọc ngày ${dateDmy}.`;
    if (sameDateRows.length === 0) {
      if (riceDeposit > 0) {
        depositMatched = false;
        depositNote = `Chưa trừ cọc ${riceDeposit.toLocaleString('vi-VN')} đ ngày ${dateDmy} trên ${hdLabel}.`;
      }
    } else if (riceDeposit > 0) {
      const diffDep = contractDateDeposit - riceDeposit;
      if (Math.abs(diffDep) < 1000) {
        depositMatched = true;
        depositNote = `Khớp trừ cọc ${riceDeposit.toLocaleString('vi-VN')} đ ngày ${dateDmy}.`;
      } else {
        depositMatched = false;
        depositNote = `Sai tiền cọc ngày ${dateDmy} ở ${hdLabel}: File Lúa trừ ${riceDeposit.toLocaleString('vi-VN')} đ, File HĐ ngày này trừ ${contractDateDeposit.toLocaleString('vi-VN')} đ.`;
      }
    } else if (contractDateDeposit >= 1000) {
      depositMatched = false;
      depositNote = `Sai tiền cọc ngày ${dateDmy} ở ${hdLabel}: File Lúa trừ 0 đ, nhưng File HĐ ngày này lại trừ ${contractDateDeposit.toLocaleString('vi-VN')} đ.`;
    }

    // 4. Kiểm tra Trạng thái HĐ (ĐANG NHẬN -> HẾT HĐ)
    const closeCheck = shouldRecommendCloseContract(matchedGroup);
    const contractStatuses = Array.from(
      new Set(matchedGroup.rows.map((r) => (r.status || '').trim()).filter(Boolean))
    );

    const slipRowsHint = `cột A ${first.source === 'fresh' ? 'File Lúa Tươi' : 'File Lúa Khô'} dòng ${slips.map((s) => s.rowNumber).join(', ')}`;
    const contractNoteFinal = matchOutcome.contractMatched
      ? matchOutcome.contractNote
      : `${matchOutcome.contractNote} (${slipRowsHint})`;

    const hasMismatch =
      !matchOutcome.contractMatched || !kgMatched || !vehicleMatched || !depositMatched;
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
      matchedSignDateIso: matchedGroup.signDateIso,
      contractDateKg,
      contractDateDeposit,
      contractDateVehicles,
      contractTotalReceivedKg: matchedGroup.existingReceivedKg,
      contractTotalKg: matchedGroup.totalContractKg,
      contractTotalDeductedDeposit: matchedGroup.existingDeductedDeposit,
      contractTotalDeposit: matchedGroup.totalDeposit,
      contractStatuses,
      contractMatched: matchOutcome.contractMatched,
      contractNote: contractNoteFinal,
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

  // Quét chiều ngược lại: HĐ nào trên File HĐ CÓ ghi ngày trừ = targetDateIso nhưng lại KHÔNG khớp với dòng nào trong File Lúa
  const unmatchedContractDeductions: UnmatchedContractDeduction[] = [];
  for (const g of contractGroups) {
    if (matchedGroupIds.has(g.groupId)) continue;
    const dateRows = g.rows.filter((r) => r.existingDeductDateIso === targetDateIso);
    if (dateRows.length === 0) continue;
    const dateKg = dateRows.reduce((s, r) => s + r.existingReceivedKg, 0);
    const dateDeposit = dateRows.reduce((s, r) => s + r.existingDeductedDeposit, 0);
    const dateVehicles = dateRows.map((r) => r.existingVehicles).filter(Boolean).join(', ');
    unmatchedContractDeductions.push({
      groupId: g.groupId,
      supplier: g.supplier,
      contractNo: g.contractNo,
      signDateIso: g.signDateIso,
      riceCategory: g.riceCategory,
      dateKg,
      dateDeposit,
      dateVehicles,
      reason: `File HĐ có trừ ngày ${dateDmy} (${dateKg.toLocaleString('vi-VN')} kg) ở HĐ ${g.contractNo} (ngày ký ${isoToDmy(g.signDateIso)}), nhưng không thấy chuyến hợp đồng tương ứng trong File Lúa ngày này (kiểm tra lại cột Số HĐ = 00 hoặc tên NCC).`,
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
      signDateIso: g.signDateIso,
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
    unmatchedContractDeductions,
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
