import {
  normalizeContractNoKey,
  normalizeRiceCategoryKey,
  normalizeSupplierKey,
} from './contract-parser';
import {
  CellPatchInstruction,
  ContractGroup,
  ContractRowEditableState,
  ContractSheetRow,
  DeductionProposal,
  MatchConfidence,
  RiceSlipCandidate,
  RiceSourceKind,
} from './types';

function formatIsoDmy(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  const curr = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function findBestMatchingGroup(
  supplierRaw: string,
  contractNoRaw: string,
  source: RiceSourceKind,
  groups: ContractGroup[]
): {
  group: ContractGroup | null;
  confidence: MatchConfidence;
  note: string;
} {
  // "01+02", "01, 02", "01 và 02": một dòng phiếu cho nhiều hợp đồng -> không tự đoán
  if (/[+,;&]|\s(và|va)\s/i.test(contractNoRaw || '')) {
    return {
      group: null,
      confidence: 'unmatched',
      note: `Số HĐ trên file lúa ghi nhiều hợp đồng ("${contractNoRaw}"). Hãy chọn HĐ đúng bằng tay, hoặc nhập phiếu này thành 2 dòng riêng cho từng HĐ.`,
    };
  }

  const sNorm = normalizeSupplierKey(supplierRaw);
  const cNorm = normalizeContractNoKey(contractNoRaw);
  const expectedCat = source === 'fresh' ? 'TUOI' : 'KHO';

  const openGroups = groups.filter((g) => !g.isFullyClosed);

  const exactOpen = openGroups.filter(
    (g) => g.supplierNorm === sNorm && g.contractNoNorm === cNorm
  );
  if (exactOpen.length > 0) {
    const byCat = exactOpen.find(
      (g) => normalizeRiceCategoryKey(g.riceCategory) === expectedCat
    );
    const chosen = byCat || exactOpen[0];
    return {
      group: chosen,
      confidence: 'exact',
      note:
        exactOpen.length > 1 && !byCat
          ? `Khớp chính xác (${exactOpen.length} HĐ mở cùng số — vui lòng kiểm tra lại đúng HĐ)`
          : 'Khớp chính xác NCC + Số HĐ',
    };
  }

  // Fuzzy nhẹ trên tên NCC (VD: "TRẦN BẠC LIÊU" <-> "TRẬN BẠC LIÊU")
  let bestFuzzy: ContractGroup | null = null;
  let bestDist = Infinity;
  for (const g of openGroups) {
    if (g.contractNoNorm !== cNorm) continue;
    const dist = levenshtein(sNorm, g.supplierNorm);
    const sameCategoryBonus =
      normalizeRiceCategoryKey(g.riceCategory) === expectedCat ? 0 : 0.5;
    if (dist <= 2 && dist + sameCategoryBonus < bestDist) {
      bestDist = dist + sameCategoryBonus;
      bestFuzzy = g;
    }
  }
  if (bestFuzzy) {
    return {
      group: bestFuzzy,
      confidence: 'fuzzy',
      note: `Khớp gần đúng NCC ("${supplierRaw}" ↔ "${bestFuzzy.supplier}") + Số HĐ ${bestFuzzy.contractNo}`,
    };
  }

  // Fallback: chỉ khớp tên NCC (trường hợp ghi nhầm hoặc ghép số HĐ như "01+02")
  const sameSupplierOpen = openGroups.filter((g) => g.supplierNorm === sNorm);
  if (sameSupplierOpen.length === 1) {
    const only = sameSupplierOpen[0];
    return {
      group: only,
      confidence: 'fuzzy',
      note: `Khớp NCC (chỉ có 1 HĐ mở: ${only.contractNo}; số HĐ trên file lúa là "${contractNoRaw}")`,
    };
  }

  // Kiểm tra xem có khớp hợp đồng đã HẾT HĐ không để báo rõ
  const closedMatch = groups.find(
    (g) => g.isFullyClosed && g.supplierNorm === sNorm && g.contractNoNorm === cNorm
  );
  if (closedMatch) {
    return {
      group: closedMatch,
      confidence: 'fuzzy',
      note: `Cảnh báo: HĐ ${closedMatch.supplier} (${closedMatch.contractNo}) trong file Hợp Đồng đã ở trạng thái HẾT HĐ.`,
    };
  }

  return {
    group: null,
    confidence: 'unmatched',
    note: `Không tìm thấy hợp đồng mở khớp "${supplierRaw}" (HĐ ${contractNoRaw}) trong sheet CHI TIẾT HĐ 2026.`,
  };
}

function isRowOpen(row: ContractSheetRow): boolean {
  const st = row.status.toUpperCase();
  return st === 'MỚI' || st === 'ĐANG NHẬN' || st === '';
}

function isZeroAmount(val: number): boolean {
  return Math.abs(val) < 0.01;
}

function chooseTargetRow(
  group: ContractGroup,
  targetDateIso: string
): ContractSheetRow | null {
  const openRows = group.rows.filter(isRowOpen);
  const candidates = openRows.length > 0 ? openRows : group.rows;
  if (candidates.length === 0) return null;

  // 1. Dòng đúng ngày dự kiến và chưa nhận
  const exactDateEmpty = candidates.find(
    (r) =>
      r.expectedDateIso === targetDateIso &&
      isZeroAmount(r.existingReceivedKg) &&
      isZeroAmount(r.existingDeductedDeposit)
  );
  if (exactDateEmpty) return exactDateEmpty;

  // 2. Dòng có ngày dự kiến sớm nhất nhưng chưa nhận (kể cả nhận sớm: targetDate < expectedDate)
  const datedEmpty = candidates
    .filter(
      (r) =>
        r.expectedDateIso !== '' &&
        isZeroAmount(r.existingReceivedKg) &&
        isZeroAmount(r.existingDeductedDeposit)
    )
    .sort((a, b) => a.expectedDateIso.localeCompare(b.expectedDateIso));
  if (datedEmpty.length > 0) return datedEmpty[0];

  // 3. Dòng đúng ngày dự kiến (đã nhận 1 phần cùng ngày)
  const sameDateAny = candidates.find((r) => r.expectedDateIso === targetDateIso);
  if (sameDateAny) return sameDateAny;

  // 4. Dòng cuối tổng hợp / trống ngày dự kiến (như R2114, R2119, R2124)
  const emptyDateEmpty = candidates.find(
    (r) =>
      r.expectedDateIso === '' &&
      isZeroAmount(r.existingReceivedKg) &&
      isZeroAmount(r.existingDeductedDeposit)
  );
  if (emptyDateEmpty) return emptyDateEmpty;

  // 5. Fallback: dòng ĐANG NHẬN cuối cùng hoặc dòng đầu tiên
  return candidates[candidates.length - 1] || candidates[0];
}

export function buildRowStatesForProposal(
  group: ContractGroup,
  targetRowNumber: number | null,
  targetDateIso: string,
  addedKg: number,
  addedDeposit: number
): {
  rowStates: ContractRowEditableState[];
  isEarlyDelivery: boolean;
  earlyReasons: string[];
} {
  const newTotalDepositDeducted = group.existingDeductedDeposit + addedDeposit;
  const newTotalKgReceived = group.existingReceivedKg + addedKg;

  const isFinished =
    group.totalDeposit > 0
      ? newTotalDepositDeducted >= group.totalDeposit
      : group.totalContractKg > 0 && newTotalKgReceived >= group.totalContractKg;

  const targetRow = group.rows.find((r) => r.rowNumber === targetRowNumber) || null;
  const earlyReasons: string[] = [];

  if (
    targetRow &&
    targetRow.expectedDateIso &&
    targetDateIso &&
    targetDateIso < targetRow.expectedDateIso
  ) {
    earlyReasons.push(
      `Dòng #${targetRow.rowNumber} dự kiến nhận ${formatIsoDmy(
        targetRow.expectedDateIso
      )} nhưng thực tế đã nhận sớm ngày ${formatIsoDmy(targetDateIso)}.`
    );
  }

  const futureUnfinishedRows = group.rows.filter(
    (r) =>
      r.expectedDateIso &&
      targetDateIso &&
      r.expectedDateIso > targetDateIso &&
      r.rowNumber !== targetRowNumber
  );

  if (isFinished && futureUnfinishedRows.length > 0) {
    const datesLabel = futureUnfinishedRows
      .map((r) => `${formatIsoDmy(r.expectedDateIso)} (dòng ${r.rowNumber})`)
      .join(', ');
    earlyReasons.push(
      `HĐ đã trừ hết tiền cọc (${newTotalDepositDeducted.toLocaleString('vi-VN')} / ${group.totalDeposit.toLocaleString(
        'vi-VN'
      )}) sớm hơn lịch dự kiến còn lại: ${datesLabel}.`
    );
  }

  const rowStates: ContractRowEditableState[] = group.rows.map((r) => {
    let nextStatus = r.status || 'MỚI';
    if (isFinished) {
      nextStatus = 'HẾT HĐ';
    } else if (
      r.rowNumber === targetRowNumber ||
      !isZeroAmount(r.existingReceivedKg) ||
      !isZeroAmount(r.existingDeductedDeposit)
    ) {
      nextStatus = 'ĐANG NHẬN';
    }

    return {
      rowNumber: r.rowNumber,
      originalExpectedDateIso: r.expectedDateIso,
      newExpectedDateIso: r.expectedDateIso,
      originalStatus: r.status,
      newStatus: nextStatus,
      contractKg: r.contractKg,
      depositTotal: r.depositTotal,
      existingDeductedDeposit: r.existingDeductedDeposit,
      existingReceivedKg: r.existingReceivedKg,
    };
  });

  return {
    rowStates,
    isEarlyDelivery: earlyReasons.length > 0,
    earlyReasons,
  };
}

function normalizeVehicleKey(raw: string): string {
  return (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function parseVehicleKeys(raw: string): string[] {
  return (raw || '')
    .split(/[\n,;|]+/)
    .map(normalizeVehicleKey)
    .filter(Boolean);
}

export interface DuplicateCheck {
  state: DeductionProposal['deductionState'];
  text: string;
}

/**
 * So khớp phiếu đang nhập với dữ liệu ĐÃ TRỪ của chính hợp đồng trong CÙNG NGÀY.
 * - full: mọi xe của phiếu đã có trong dòng cùng ngày VÀ kg/tiền khớp -> đã trừ rồi
 * - partial: chỉ một phần khớp -> cảnh báo, người dùng tự quyết
 * - none: chưa trừ (hoặc trừ ngày khác, không cảnh báo)
 */
export function buildDuplicateCheck(
  group: ContractGroup,
  targetDateIso: string,
  slips: RiceSlipCandidate[],
  addedKg: number,
  addedDeposit: number
): DuplicateCheck {
  const sameDateRows = group.rows.filter(
    (r) =>
      r.existingDeductDateIso === targetDateIso &&
      (!isZeroAmount(r.existingReceivedKg) || !isZeroAmount(r.existingDeductedDeposit))
  );
  if (sameDateRows.length === 0) return { state: 'none', text: '' };

  const existingVehicles = new Set<string>();
  for (const r of sameDateRows) {
    for (const key of parseVehicleKeys(r.existingVehicles)) existingVehicles.add(key);
  }
  const incomingVehicles = Array.from(
    new Set(slips.flatMap((s) => parseVehicleKeys(s.phuongTien)))
  );
  const matchedVehicles = incomingVehicles.filter((v) => existingVehicles.has(v));
  const allVehiclesOnDate =
    incomingVehicles.length > 0 && matchedVehicles.length === incomingVehicles.length;

  const sumKgOnDate = sameDateRows.reduce((s, r) => s + r.existingReceivedKg, 0);
  const sumDepositOnDate = sameDateRows.reduce((s, r) => s + r.existingDeductedDeposit, 0);
  const kgMatches = addedKg > 0 && Math.abs(sumKgOnDate - addedKg) < 1;
  const depositMatches = addedDeposit > 0 && Math.abs(sumDepositOnDate - addedDeposit) < 1;

  const dateLabel = formatIsoDmy(targetDateIso);
  const rowsLabel = sameDateRows.map((r) => `#${r.rowNumber}`).join(', ');

  const full =
    allVehiclesOnDate &&
    (addedKg > 0 ? kgMatches : true) &&
    (addedDeposit > 0 ? depositMatches : true);
  if (full) {
    return {
      state: 'full',
      text: `Dòng ${rowsLabel} đã trừ ngày ${dateLabel} với đúng xe ${matchedVehicles.join(', ')}, ${addedKg.toLocaleString('vi-VN')} kg, ${addedDeposit.toLocaleString('vi-VN')}đ.`,
    };
  }

  const hasAnyMatch = matchedVehicles.length > 0 || kgMatches || depositMatches;
  if (!hasAnyMatch) return { state: 'none', text: '' };

  const parts: string[] = [`Dòng ${rowsLabel} đã có ngày trừ cọc ${dateLabel}`];
  if (matchedVehicles.length > 0) {
    parts.push(`xe ${matchedVehicles.join(', ')} đã có trong ngày này`);
  }
  if (kgMatches) parts.push('số kg đang nhập trùng số kg đã nhập');
  if (depositMatches) parts.push('tiền cọc đang nhập trùng tiền đã trừ');
  return {
    state: 'partial',
    text: `${parts.join(' · ')}. Kiểm tra trước khi xuất.`,
  };
}

/**
 * Chuyển danh sách DeductionProposal từ phiếu lúa thành đề xuất trừ.
 */
export function buildDeductionProposals(
  slips: RiceSlipCandidate[],
  groups: ContractGroup[],
  targetDateIso: string
): DeductionProposal[] {
  // Gom nhóm các chuyến trong ngày theo (nhà cung cấp chuẩn, số HĐ chuẩn, tươi/khô)
  const bucketMap = new Map<string, RiceSlipCandidate[]>();
  for (const slip of slips) {
    const key = `${normalizeSupplierKey(slip.nhaCungCap)}|${normalizeContractNoKey(
      slip.soHd
    )}|${slip.source}`;
    const list = bucketMap.get(key) || [];
    list.push(slip);
    bucketMap.set(key, list);
  }

  const proposals: DeductionProposal[] = [];
  let idx = 1;

  for (const [, bucketSlips] of bucketMap.entries()) {
    const first = bucketSlips[0];
    const totalAddedKg = Math.round(bucketSlips.reduce((s, x) => s + x.soLuongKg, 0));
    const totalAddedDeposit = Math.round(bucketSlips.reduce((s, x) => s + x.truCoc, 0));
    const vehiclesText = bucketSlips
      .map((x) => x.phuongTien.trim())
      .filter(Boolean)
      .join('\n');

    const matched = findBestMatchingGroup(
      first.nhaCungCap,
      first.soHd,
      first.source,
      groups
    );

    let targetRowNumber: number | null = null;
    let rowStates: ContractRowEditableState[] = [];
    let isEarlyDelivery = false;
    let earlyReasons: string[] = [];
    let possibleDuplicateWarning = '';
    let deductionState: DeductionProposal['deductionState'] = 'none';
    const isClosedOnlyMatch = Boolean(matched.group?.isFullyClosed);

    if (matched.group) {
      const chosenRow = chooseTargetRow(matched.group, targetDateIso);
      targetRowNumber = chosenRow ? chosenRow.rowNumber : null;
      const stateInfo = buildRowStatesForProposal(
        matched.group,
        targetRowNumber,
        targetDateIso,
        totalAddedKg,
        totalAddedDeposit
      );
      rowStates = stateInfo.rowStates;
      isEarlyDelivery = stateInfo.isEarlyDelivery;
      earlyReasons = stateInfo.earlyReasons;
      const dup = buildDuplicateCheck(
        matched.group,
        targetDateIso,
        bucketSlips,
        totalAddedKg,
        totalAddedDeposit
      );
      possibleDuplicateWarning = dup.text;
      deductionState = dup.state;
    }

    proposals.push({
      id: `prop-${idx++}-${first.source}`,
      source: first.source,
      supplierFromRice: first.nhaCungCap,
      contractNoFromRice: first.soHd,
      riceVarietyFromRice: Array.from(
        new Set(bucketSlips.map((s) => s.loaiLua).filter(Boolean))
      ).join(', '),
      targetDateIso,
      slips: bucketSlips,
      totalAddedKg,
      totalAddedDeposit,
      vehiclesText,
      matchedGroupId: matched.group ? matched.group.groupId : null,
      matchConfidence: matched.confidence,
      matchNote: matched.note,
      targetRowNumber,
      isEarlyDelivery,
      earlyReasons,
      rowStates,
      possibleDuplicateWarning,
      deductionState,
      // Đã trừ đủ rồi thì mặc định KHÔNG xuất lại; người dùng có thể tích lại bằng tay
      skip:
        !matched.group ||
        isClosedOnlyMatch ||
        deductionState === 'full' ||
        bucketSlips.some((s) => s.phuongTienLoai !== 'GHE'),
    });
  }

  return proposals;
}


/**
 * Chuyển danh sách DeductionProposal đã chỉnh sửa bởi người dùng thành lệnh patch XML từng ô.
 */
export function buildPatchInstructionsFromProposals(
  proposals: DeductionProposal[],
  groups: ContractGroup[]
): CellPatchInstruction[] {
  const groupById = new Map(groups.map((g) => [g.groupId, g]));
  const mapByRow = new Map<number, CellPatchInstruction>();

  const ensureInstr = (rowNumber: number): CellPatchInstruction => {
    const existing = mapByRow.get(rowNumber);
    if (existing) return existing;
    const created: CellPatchInstruction = { rowNumber };
    mapByRow.set(rowNumber, created);
    return created;
  };

  for (const prop of proposals) {
    if (prop.skip || !prop.matchedGroupId) continue;
    const group = groupById.get(prop.matchedGroupId);
    if (!group) continue;

    const addedKg =
      prop.overrideAddedKg !== undefined ? prop.overrideAddedKg : prop.totalAddedKg;
    const addedDeposit =
      prop.overrideAddedDeposit !== undefined
        ? prop.overrideAddedDeposit
        : prop.totalAddedDeposit;
    const vehiclesText =
      prop.overrideVehiclesText !== undefined
        ? prop.overrideVehiclesText
        : prop.vehiclesText;

    // 1. Áp dụng sửa ngày dự kiến (H) & trạng thái (W) từng dòng
    for (const rs of prop.rowStates) {
      const instr = ensureInstr(rs.rowNumber);
      if (rs.newExpectedDateIso !== rs.originalExpectedDateIso) {
        instr.newExpectedDateIso = rs.newExpectedDateIso;
      }
      if (rs.newStatus && rs.newStatus !== rs.originalStatus) {
        instr.newStatus = rs.newStatus;
      }
      instr.contractKgForRemainingCache = rs.contractKg;
    }

    // 2. Ghi cộng dồn lượng nhận (U), tiền trừ cọc (Q), ngày trừ cọc (R), phương tiện (S) vào targetRowNumber
    if (prop.targetRowNumber !== null) {
      const targetRowObj = group.rows.find((r) => r.rowNumber === prop.targetRowNumber);
      const targetInstr = ensureInstr(prop.targetRowNumber);
      targetInstr.addedKg = Math.round((targetInstr.addedKg || 0) + addedKg);
      targetInstr.addedDeposit = Math.round((targetInstr.addedDeposit || 0) + addedDeposit);
      targetInstr.deductDateIso = prop.targetDateIso;
      targetInstr.contractKgForRemainingCache = targetRowObj?.contractKg || 0;
      if (vehiclesText.trim()) {
        targetInstr.appendVehiclesText = targetInstr.appendVehiclesText
          ? `${targetInstr.appendVehiclesText}\n${vehiclesText.trim()}`
          : vehiclesText.trim();
      }
    }
  }

  return Array.from(mapByRow.values()).sort((a, b) => a.rowNumber - b.rowNumber);
}
