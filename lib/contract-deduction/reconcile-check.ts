import {
  normalizeContractNoKey,
  normalizeRiceCategoryKey,
  normalizeSupplierKey,
  parseContractNoTokens,
} from './contract-parser';
import { normalizeVehicleKey } from './slip-fingerprint';
import {
  ContractGroup,
  RiceExtractionResult,
  RiceSlipCandidate,
  RiceSourceKind,
} from './types';

export type ReconcileStatus = 'matched' | 'mismatch' | 'missing_contract' | 'need_close';

export interface ContractDateBreakdown {
  groupId: string;
  contractNo: string;
  signDateIso: string;
  riceCategory: string;
  dateKg: number;
  dateDeposit: number;
  dateVehicles: string;
  totalReceivedKg: number;
  totalContractKg: number;
  totalDeductedDeposit: number;
  totalDeposit: number;
  statuses: string[];
  isFullyClosed: boolean;
}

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

  // Dữ liệu đối chiếu từ File Hợp Đồng (hỗ trợ cả 1 HĐ lẫn nhiều HĐ ghép như "01+02")
  matchedGroup: ContractGroup | null;
  matchedGroups: ContractGroup[];
  contractBreakdowns: ContractDateBreakdown[];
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
  matchedGroups: ContractGroup[];
  contractMatched: boolean;
  contractNote: string;
}

function pickBestCandidate(
  candidates: ContractGroup[],
  targetCat: 'TUOI' | 'KHO'
): ContractGroup | null {
  if (candidates.length === 0) return null;
  const isSameCat = (g: ContractGroup) => {
    const cat = normalizeRiceCategoryKey(g.riceCategory);
    return cat === targetCat || cat === 'OTHER';
  };
  const sameCat = sortLatestSignFirst(candidates.filter(isSameCat));
  if (sameCat.length > 0) return sameCat[0];
  return sortLatestSignFirst(candidates)[0];
}

/**
 * Tìm hợp đồng cho trường hợp ghi NHIỀU số HĐ trong 1 dòng File Lúa (vd: "01+02", "01, 02").
 * Mỗi mã HĐ sẽ ghép với HĐ tương ứng của cùng NCC (ưu tiên HĐ có trừ đúng ngày -> đang mở -> cũ).
 */
function findMultiContractMatch(
  tokens: { rawToken: string; key: string }[],
  sameSup: ContractGroup[],
  source: RiceSourceKind,
  targetDateIso: string
): ContractMatchOutcome {
  const targetCat = source === 'fresh' ? 'TUOI' : 'KHO';
  const targetCatLabel = source === 'fresh' ? 'LÚA TƯƠI' : 'LÚA KHÔ';
  const dateDmy = isoToDmy(targetDateIso);

  const resolved: ContractGroup[] = [];
  const seenGroupIds = new Set<string>();
  const issues: string[] = [];

  for (const tok of tokens) {
    const sameHd = sameSup.filter((g) => g.contractNoNorm === tok.key);
    if (sameHd.length === 0) {
      issues.push(`Không tìm thấy HĐ "${tok.rawToken}" của khách này trong File HĐ`);
      continue;
    }
    const chosen =
      pickBestCandidate(sameHd.filter((g) => hasDeductionOnDate(g, targetDateIso)), targetCat) ??
      pickBestCandidate(sameHd.filter((g) => !g.isFullyClosed), targetCat) ??
      pickBestCandidate(sameHd, targetCat);

    if (!chosen) continue;
    if (!seenGroupIds.has(chosen.groupId)) {
      seenGroupIds.add(chosen.groupId);
      resolved.push(chosen);
    }

    const signDmy = isoToDmy(chosen.signDateIso);
    const chosenCat = normalizeRiceCategoryKey(chosen.riceCategory);
    if (chosenCat !== 'OTHER' && chosenCat !== targetCat) {
      issues.push(
        `HĐ "${chosen.contractNo}" (ký ${signDmy}) là ${chosen.riceCategory}, khác với ${targetCatLabel} ở File Lúa`
      );
    }
    // Chỉ coi là trỏ nhầm HĐ cũ nếu CHÍNH HĐ đó đã HẾT HĐ trước đó (không có trừ ngày hôm nay)
    if (!hasDeductionOnDate(chosen, targetDateIso) && chosen.isFullyClosed) {
      issues.push(
        `HĐ "${chosen.contractNo}" (ký ${signDmy}) đã HẾT HĐ từ trước`
      );
    }
  }

  if (resolved.length === 0) {
    return {
      matchedGroup: null,
      matchedGroups: [],
      contractMatched: false,
      contractNote: issues.join(' · ') || 'Không tìm thấy các HĐ tương ứng trong File Hợp Đồng.',
    };
  }

  // Đặt HĐ có trừ ngày targetDateIso lên đầu làm matchedGroup chính
  resolved.sort((a, b) => {
    const da = hasDeductionOnDate(a, targetDateIso) ? 1 : 0;
    const db = hasDeductionOnDate(b, targetDateIso) ? 1 : 0;
    if (da !== db) return db - da;
    return (b.signDateIso || '').localeCompare(a.signDateIso || '');
  });

  const hdLabels = resolved
    .map((g) => `${g.contractNo} (ký ${isoToDmy(g.signDateIso)})`)
    .join(' + ');

  if (issues.length > 0) {
    return {
      matchedGroup: resolved[0],
      matchedGroups: resolved,
      contractMatched: false,
      contractNote: `${issues.join(' · ')} (File HĐ đối chiếu: ${hdLabels})`,
    };
  }

  return {
    matchedGroup: resolved[0],
    matchedGroups: resolved,
    contractMatched: true,
    contractNote: `Đúng HĐ ghép: ${hdLabels}.`,
  };
}

/**
 * Tìm hợp đồng khớp nhất cho ngày kiểm tra (hỗ trợ cả 1 HĐ lẫn nhiều HĐ ghép như "01+02"):
 * - Luôn coi File Hợp Đồng là chuẩn.
 * - Nếu 1 HĐ sai số/loại/HẾT HĐ → báo rõ File Lúa điền nhầm số HĐ và chỉ rõ HĐ + ngày ký đúng.
 */
function findBestContractMatch(
  supplierRaw: string,
  contractNoRaw: string,
  source: RiceSourceKind,
  groups: ContractGroup[],
  targetDateIso: string
): ContractMatchOutcome {
  const supKey = normalizeSupplierKey(supplierRaw);
  if (!supKey) {
    return {
      matchedGroup: null,
      matchedGroups: [],
      contractMatched: false,
      contractNote: 'Thiếu tên nhà cung cấp trong File Lúa.',
    };
  }

  const sameSup = groups.filter((g) => g.supplierNorm === supKey);
  if (sameSup.length === 0) {
    return {
      matchedGroup: null,
      matchedGroups: [],
      contractMatched: false,
      contractNote: `Không tìm thấy nhà cung cấp "${supplierRaw}" trong File Hợp Đồng.`,
    };
  }

  const tokens = parseContractNoTokens(contractNoRaw);
  if (tokens.length > 1) {
    return findMultiContractMatch(tokens, sameSup, source, targetDateIso);
  }

  const hdKey = tokens[0]?.key ?? normalizeContractNoKey(contractNoRaw);
  const targetCat = source === 'fresh' ? 'TUOI' : 'KHO';
  const targetCatLabel = source === 'fresh' ? 'LÚA TƯƠI' : 'LÚA KHÔ';
  const dateDmy = isoToDmy(targetDateIso);

  const sameHd = hdKey ? sameSup.filter((g) => g.contractNoNorm === hdKey) : sameSup;

  const exactDateMatch = pickBestCandidate(
    sameHd.filter((g) => hasDeductionOnDate(g, targetDateIso)),
    targetCat
  );
  const exactOpenMatch = pickBestCandidate(
    sameHd.filter((g) => !g.isFullyClosed),
    targetCat
  );
  const otherDateMatch = pickBestCandidate(
    sameSup.filter((g) => hasDeductionOnDate(g, targetDateIso)),
    targetCat
  );
  const otherOpenMatch = pickBestCandidate(
    sameSup.filter((g) => !g.isFullyClosed),
    targetCat
  );
  const closedExact = pickBestCandidate(sameHd, targetCat);

  const chosen =
    exactDateMatch ??
    exactOpenMatch ??
    otherDateMatch ??
    otherOpenMatch ??
    closedExact ??
    sortLatestSignFirst(sameSup)[0];

  if (!chosen) {
    return {
      matchedGroup: null,
      matchedGroups: [],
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
      matchedGroups: [chosen],
      contractMatched: false,
      contractNote: issues.join(' · '),
    };
  }

  return {
    matchedGroup: chosen,
    matchedGroups: [chosen],
    contractMatched: true,
    contractNote: `Đúng HĐ ${chosen.contractNo} (ngày ký ${signDmy}).`,
  };
}

function extractVehicleTokens(text: string): string[] {
  if (!text) return [];
  const raw = text
    .split(/[\n,;+]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw) {
    const k = normalizeVehicleKey(t);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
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

function groupSlipsKey(slip: RiceSlipCandidate): string {
  const tokens = parseContractNoTokens(slip.soHd);
  const hdKey =
    tokens.length > 0 ? tokens.map((t) => t.key).join('+') : normalizeContractNoKey(slip.soHd);
  return [slip.source, normalizeSupplierKey(slip.nhaCungCap), hdKey].join('|');
}

/**
 * Đối chiếu CHỈ TRÊN ĐÚNG NGÀY ĐƯỢC CHỌN (targetDateIso, mặc định hôm qua) giữa File Lúa và File Hợp Đồng:
 * - Hỗ trợ cả 1 HĐ ("01") lẫn nhiều HĐ ghép chung chuyến ("01+02").
 * - Kiểm tra đã cập nhật đúng ngày trừ cọc (targetDateIso) chưa, đúng HĐ (ngày ký) chưa, khớp Lượng/PT/Cọc chưa.
 */
export function buildReconcileReport(
  riceExtraction: RiceExtractionResult,
  contractGroups: ContractGroup[]
): ReconcileReportResult {
  const targetDateIso = riceExtraction.targetDateIso;
  const dateDmy = isoToDmy(targetDateIso);
  const groupedSlips = new Map<string, RiceSlipCandidate[]>();

  for (const slip of riceExtraction.contractSlips) {
    const key = groupSlipsKey(slip);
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
    const matchedGroups = matchOutcome.matchedGroups;

    if (!matchedGroup || matchedGroups.length === 0) {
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
        matchedGroups: [],
        contractBreakdowns: [],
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

    matchedGroups.forEach((g) => matchedGroupIds.add(g.groupId));

    const contractBreakdowns: ContractDateBreakdown[] = matchedGroups.map((g) => {
      const dRows = g.rows.filter((r) => r.existingDeductDateIso === targetDateIso);
      const dVehicles = extractVehicleTokens(
        dRows.map((r) => r.existingVehicles).filter(Boolean).join(', ')
      ).join(', ');
      return {
        groupId: g.groupId,
        contractNo: g.contractNo,
        signDateIso: g.signDateIso,
        riceCategory: g.riceCategory,
        dateKg: dRows.reduce((s, r) => s + r.existingReceivedKg, 0),
        dateDeposit: dRows.reduce((s, r) => s + r.existingDeductedDeposit, 0),
        dateVehicles: dVehicles,
        totalReceivedKg: g.existingReceivedKg,
        totalContractKg: g.totalContractKg,
        totalDeductedDeposit: g.existingDeductedDeposit,
        totalDeposit: g.totalDeposit,
        statuses: Array.from(new Set(g.rows.map((r) => (r.status || '').trim()).filter(Boolean))),
        isFullyClosed: g.isFullyClosed,
      };
    });

    const sameDateRows = matchedGroups.flatMap((g) =>
      g.rows.filter((r) => r.existingDeductDateIso === targetDateIso)
    );
    const contractDateKg = contractBreakdowns.reduce((s, b) => s + b.dateKg, 0);
    const contractDateDeposit = contractBreakdowns.reduce((s, b) => s + b.dateDeposit, 0);
    const contractVehicleTokens = extractVehicleTokens(
      sameDateRows.map((r) => r.existingVehicles).filter(Boolean).join(', ')
    );
    const contractDateVehicles = contractVehicleTokens.join(', ');

    const isMulti = matchedGroups.length > 1;
    const signDmy = isoToDmy(matchedGroup.signDateIso);
    const hdLabel = isMulti
      ? matchedGroups.map((g) => `${g.contractNo} (ký ${isoToDmy(g.signDateIso)})`).join(' + ')
      : `HĐ ${matchedGroup.contractNo} (ký ${signDmy})`;

    const deductedGroups = contractBreakdowns.filter((b) => b.dateKg > 0 || b.dateDeposit > 0);
    const untouchedGroups = contractBreakdowns.filter((b) => b.dateKg === 0 && b.dateDeposit === 0);

    // 1. Kiểm tra Lượng (kg) CHỈ trên ngày targetDateIso
    let kgMatched = false;
    let kgNote = '';
    if (sameDateRows.length > 0) {
      const diffKg = contractDateKg - riceKg;
      if (Math.abs(diffKg) === 0) {
        kgMatched = true;
        if (isMulti) {
          const detail = contractBreakdowns
            .filter((b) => b.dateKg > 0)
            .map((b) => `${b.contractNo}: ${b.dateKg.toLocaleString('vi-VN')} kg`)
            .join(' + ');
          kgNote = `Khớp tổng ${riceKg.toLocaleString('vi-VN')} kg ngày ${dateDmy} (${detail}).`;
        } else {
          kgNote = `Khớp đúng ${riceKg.toLocaleString('vi-VN')} kg ngày ${dateDmy}.`;
        }
      } else if (isMulti && diffKg < 0 && untouchedGroups.length > 0) {
        const deductedTxt = deductedGroups
          .map((b) => `${b.contractNo} (ký ${isoToDmy(b.signDateIso)}): ${b.dateKg.toLocaleString('vi-VN')} kg`)
          .join(', ');
        const untouchedTxt = untouchedGroups
          .map((b) => `${b.contractNo} (ký ${isoToDmy(b.signDateIso)})`)
          .join(', ');
        kgNote = `Còn thiếu ${Math.abs(diffKg).toLocaleString('vi-VN')} kg ngày ${dateDmy}: File Lúa ${riceKg.toLocaleString('vi-VN')} kg, mới trừ vào ${deductedTxt} → phần còn lại chưa trừ vào HĐ ${untouchedTxt}.`;
      } else {
        kgNote = `Sai lượng ngày ${dateDmy} ở ${hdLabel}: lệch ${Math.abs(diffKg).toLocaleString('vi-VN')} kg (File Lúa: ${riceKg.toLocaleString('vi-VN')} kg, File HĐ ngày này: ${contractDateKg.toLocaleString('vi-VN')} kg).`;
      }
    } else {
      kgNote = `Chưa trừ ngày ${dateDmy} trên ${hdLabel} (File Lúa: ${riceKg.toLocaleString('vi-VN')} kg, File HĐ ngày này: 0 kg).`;
    }

    // 2. Kiểm tra Phương tiện CHỈ trên ngày targetDateIso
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

    // 3. Kiểm tra Tiền cọc CHỈ trên ngày targetDateIso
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
        if (isMulti) {
          const detail = contractBreakdowns
            .filter((b) => b.dateDeposit > 0)
            .map((b) => `${b.contractNo}: ${b.dateDeposit.toLocaleString('vi-VN')} đ`)
            .join(' + ');
          depositNote = `Khớp tổng trừ cọc ${riceDeposit.toLocaleString('vi-VN')} đ ngày ${dateDmy} (${detail}).`;
        } else {
          depositNote = `Khớp trừ cọc ${riceDeposit.toLocaleString('vi-VN')} đ ngày ${dateDmy}.`;
        }
      } else if (isMulti && diffDep < 0 && untouchedGroups.length > 0) {
        const deductedTxt = deductedGroups
          .map((b) => `${b.contractNo}: ${b.dateDeposit.toLocaleString('vi-VN')} đ`)
          .join(', ');
        const untouchedTxt = untouchedGroups
          .map((b) => `${b.contractNo} (ký ${isoToDmy(b.signDateIso)})`)
          .join(', ');
        depositMatched = false;
        depositNote = `Còn thiếu cọc ${Math.abs(diffDep).toLocaleString('vi-VN')} đ ngày ${dateDmy}: File Lúa ${riceDeposit.toLocaleString('vi-VN')} đ, mới trừ ${deductedTxt} → phần còn lại chưa trừ vào HĐ ${untouchedTxt}.`;
      } else {
        depositMatched = false;
        depositNote = `Sai tiền cọc ngày ${dateDmy} ở ${hdLabel}: File Lúa trừ ${riceDeposit.toLocaleString('vi-VN')} đ, File HĐ ngày này trừ ${contractDateDeposit.toLocaleString('vi-VN')} đ.`;
      }
    } else if (contractDateDeposit >= 1000) {
      depositMatched = false;
      depositNote = `Sai tiền cọc ngày ${dateDmy} ở ${hdLabel}: File Lúa trừ 0 đ, nhưng File HĐ ngày này lại trừ ${contractDateDeposit.toLocaleString('vi-VN')} đ.`;
    }

    // 4. Kiểm tra Trạng thái HĐ (ĐANG NHẬN -> HẾT HĐ) trên tất cả HĐ đã ghép
    const closeChecks = matchedGroups
      .map((g) => ({ group: g, chk: shouldRecommendCloseContract(g) }))
      .filter((x) => x.chk.needed);
    const needsCloseStatus = closeChecks.length > 0;
    const contractStatuses = Array.from(
      new Set(
        matchedGroups.flatMap((g) =>
          g.rows.map((r) => (r.status || '').trim()).filter(Boolean)
        )
      )
    );

    const slipRowsHint = `cột A ${first.source === 'fresh' ? 'File Lúa Tươi' : 'File Lúa Khô'} dòng ${slips.map((s) => s.rowNumber).join(', ')}`;
    const contractNoteFinal = matchOutcome.contractMatched
      ? matchOutcome.contractNote
      : `${matchOutcome.contractNote} (${slipRowsHint})`;

    const hasMismatch =
      !matchOutcome.contractMatched || !kgMatched || !vehicleMatched || !depositMatched;
    const overallStatus: ReconcileStatus = hasMismatch
      ? 'mismatch'
      : needsCloseStatus
        ? 'need_close'
        : 'matched';

    const statusNote = needsCloseStatus
      ? closeChecks
          .map((c) => `${c.group.contractNo}: ${c.chk.reason}`)
          .join(' | ')
      : matchedGroups.every((g) => g.isFullyClosed)
        ? 'HẾT HĐ'
        : contractStatuses.join(', ') || 'ĐANG NHẬN';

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
      matchedGroups,
      contractBreakdowns,
      matchedSignDateIso: matchedGroup.signDateIso,
      contractDateKg,
      contractDateDeposit,
      contractDateVehicles,
      contractTotalReceivedKg: contractBreakdowns.reduce((s, b) => s + b.totalReceivedKg, 0),
      contractTotalKg: contractBreakdowns.reduce((s, b) => s + b.totalContractKg, 0),
      contractTotalDeductedDeposit: contractBreakdowns.reduce(
        (s, b) => s + b.totalDeductedDeposit,
        0
      ),
      contractTotalDeposit: contractBreakdowns.reduce((s, b) => s + b.totalDeposit, 0),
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
      needsCloseStatus,
      statusNote,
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
