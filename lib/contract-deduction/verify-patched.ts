import { parseContractWorkbookForDeduction } from './contract-parser';
import {
  CellPatchInstruction,
  ContractGroup,
  DeductionProposal,
  RiceSlipCandidate,
} from './types';

export interface VerifyPatchedError {
  rowNumber: number;
  field: string;
  expected: string;
  actual: string;
}

export interface VerifyPatchedResult {
  ok: boolean;
  errors: VerifyPatchedError[];
  totalExpectedAddedKg: number;
  totalActualAddedKg: number;
  totalExpectedAddedDeposit: number;
  totalActualAddedDeposit: number;
}

function approxEqual(a: number, b: number, tol = 1): boolean {
  return Math.abs(a - b) <= tol;
}

/**
 * Đọc lại file Excel sau khi vá XML và đối chiếu từng dòng với danh sách lệnh patch.
 * Phát hiện kịp thời nếu vá nhầm dòng, cộng sai số kg/cọc, hoặc làm lệch tổng sheet.
 */
export function verifyPatchedWorkbook(
  originalBuf: ArrayBuffer | Uint8Array | Buffer,
  patchedBuf: ArrayBuffer | Uint8Array | Buffer,
  sheetName: string,
  instructions: CellPatchInstruction[]
): VerifyPatchedResult {
  const errors: VerifyPatchedError[] = [];

  const origParsed = parseContractWorkbookForDeduction(originalBuf);
  const patchedParsed = parseContractWorkbookForDeduction(patchedBuf);

  if (!patchedParsed.sheetName) {
    errors.push({
      rowNumber: 0,
      field: 'sheet',
      expected: sheetName || 'CHI TIẾT HĐ 2026',
      actual: '(không tìm thấy sheet)',
    });
    return {
      ok: false,
      errors,
      totalExpectedAddedKg: 0,
      totalActualAddedKg: 0,
      totalExpectedAddedDeposit: 0,
      totalActualAddedDeposit: 0,
    };
  }

  const origByRow = new Map(origParsed.rows.map((r) => [r.rowNumber, r]));
  const patchedByRow = new Map(patchedParsed.rows.map((r) => [r.rowNumber, r]));
  const instrByRow = new Map(instructions.map((i) => [i.rowNumber, i]));

  for (const instr of instructions) {
    const origRow = origByRow.get(instr.rowNumber);
    const newRow = patchedByRow.get(instr.rowNumber);
    if (!origRow || !newRow) {
      errors.push({
        rowNumber: instr.rowNumber,
        field: 'row',
        expected: 'Tồn tại ở cả file gốc và file xuất',
        actual: !origRow ? 'Thiếu ở file gốc' : 'Thiếu ở file xuất',
      });
      continue;
    }

    const expKg = origRow.existingReceivedKg + (instr.addedKg || 0);
    if (!approxEqual(newRow.existingReceivedKg, expKg)) {
      errors.push({
        rowNumber: instr.rowNumber,
        field: 'Số kg thực tế nhận (U)',
        expected: String(expKg),
        actual: String(newRow.existingReceivedKg),
      });
    }

    const expDeposit = origRow.existingDeductedDeposit + (instr.addedDeposit || 0);
    if (!approxEqual(newRow.existingDeductedDeposit, expDeposit)) {
      errors.push({
        rowNumber: instr.rowNumber,
        field: 'Tiền trừ cọc (Q)',
        expected: String(expDeposit),
        actual: String(newRow.existingDeductedDeposit),
      });
    }

    if (instr.appendVehiclesText && instr.appendVehiclesText.trim()) {
      const appendedLines = instr.appendVehiclesText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const line of appendedLines) {
        if (!newRow.existingVehicles.includes(line)) {
          errors.push({
            rowNumber: instr.rowNumber,
            field: 'Phương tiện (S)',
            expected: `Chứa "${line}"`,
            actual: newRow.existingVehicles || '(trống)',
          });
        }
      }
      if (
        origRow.existingVehicles.trim() &&
        !newRow.existingVehicles.includes(origRow.existingVehicles.trim())
      ) {
        errors.push({
          rowNumber: instr.rowNumber,
          field: 'Phương tiện cũ (S)',
          expected: `Giữ lại "${origRow.existingVehicles.trim()}"`,
          actual: newRow.existingVehicles || '(trống)',
        });
      }
    }

    if (
      instr.deductDateIso &&
      ((instr.addedKg || 0) !== 0 || (instr.addedDeposit || 0) !== 0) &&
      newRow.existingDeductDateIso !== instr.deductDateIso
    ) {
      errors.push({
        rowNumber: instr.rowNumber,
        field: 'Ngày trừ cọc (R)',
        expected: instr.deductDateIso,
        actual: newRow.existingDeductDateIso || '(trống)',
      });
    }

    if (
      instr.newStatus !== undefined &&
      newRow.status.trim().toUpperCase() !== instr.newStatus.trim().toUpperCase()
    ) {
      errors.push({
        rowNumber: instr.rowNumber,
        field: 'Trạng thái (W)',
        expected: instr.newStatus,
        actual: newRow.status || '(trống)',
      });
    }

    if (
      instr.newExpectedDateIso !== undefined &&
      instr.newExpectedDateIso !== null &&
      newRow.expectedDateIso !== instr.newExpectedDateIso
    ) {
      errors.push({
        rowNumber: instr.rowNumber,
        field: 'Ngày nhận dự kiến (H)',
        expected: instr.newExpectedDateIso || '(trống)',
        actual: newRow.expectedDateIso || '(trống)',
      });
    }
  }

  // Kiểm tra mọi dòng KHÔNG nằm trong instructions không được thay đổi
  for (const origRow of origParsed.rows) {
    if (instrByRow.has(origRow.rowNumber)) continue;
    const newRow = patchedByRow.get(origRow.rowNumber);
    if (!newRow) {
      errors.push({
        rowNumber: origRow.rowNumber,
        field: 'row',
        expected: 'Dòng không sửa vẫn phải tồn tại',
        actual: 'Bị mất dòng',
      });
      continue;
    }

    if (!approxEqual(newRow.existingReceivedKg, origRow.existingReceivedKg)) {
      errors.push({
        rowNumber: origRow.rowNumber,
        field: 'Số kg dòng không sửa (U)',
        expected: String(origRow.existingReceivedKg),
        actual: String(newRow.existingReceivedKg),
      });
    }
    if (!approxEqual(newRow.existingDeductedDeposit, origRow.existingDeductedDeposit)) {
      errors.push({
        rowNumber: origRow.rowNumber,
        field: 'Tiền cọc dòng không sửa (Q)',
        expected: String(origRow.existingDeductedDeposit),
        actual: String(newRow.existingDeductedDeposit),
      });
    }
    if (newRow.existingVehicles !== origRow.existingVehicles) {
      errors.push({
        rowNumber: origRow.rowNumber,
        field: 'Phương tiện dòng không sửa (S)',
        expected: origRow.existingVehicles,
        actual: newRow.existingVehicles,
      });
    }
    if (newRow.existingDeductDateIso !== origRow.existingDeductDateIso) {
      errors.push({
        rowNumber: origRow.rowNumber,
        field: 'Ngày trừ dòng không sửa (R)',
        expected: origRow.existingDeductDateIso,
        actual: newRow.existingDeductDateIso,
      });
    }
    if (newRow.status !== origRow.status) {
      errors.push({
        rowNumber: origRow.rowNumber,
        field: 'Trạng thái dòng không sửa (W)',
        expected: origRow.status,
        actual: newRow.status,
      });
    }
    if (newRow.expectedDateIso !== origRow.expectedDateIso) {
      errors.push({
        rowNumber: origRow.rowNumber,
        field: 'Ngày dự kiến dòng không sửa (H)',
        expected: origRow.expectedDateIso,
        actual: newRow.expectedDateIso,
      });
    }
  }

  const totalOrigKg = origParsed.rows.reduce((s, r) => s + r.existingReceivedKg, 0);
  const totalPatchedKg = patchedParsed.rows.reduce((s, r) => s + r.existingReceivedKg, 0);
  const totalActualAddedKg = Math.round(totalPatchedKg - totalOrigKg);
  const totalExpectedAddedKg = Math.round(
    instructions.reduce((s, i) => s + (i.addedKg || 0), 0)
  );

  const totalOrigDep = origParsed.rows.reduce((s, r) => s + r.existingDeductedDeposit, 0);
  const totalPatchedDep = patchedParsed.rows.reduce((s, r) => s + r.existingDeductedDeposit, 0);
  const totalActualAddedDeposit = Math.round(totalPatchedDep - totalOrigDep);
  const totalExpectedAddedDeposit = Math.round(
    instructions.reduce((s, i) => s + (i.addedDeposit || 0), 0)
  );

  if (!approxEqual(totalActualAddedKg, totalExpectedAddedKg)) {
    errors.push({
      rowNumber: 0,
      field: 'Tổng tăng kg toàn sheet',
      expected: String(totalExpectedAddedKg),
      actual: String(totalActualAddedKg),
    });
  }

  if (!approxEqual(totalActualAddedDeposit, totalExpectedAddedDeposit)) {
    errors.push({
      rowNumber: 0,
      field: 'Tổng tăng tiền cọc toàn sheet',
      expected: String(totalExpectedAddedDeposit),
      actual: String(totalActualAddedDeposit),
    });
  }

  return {
    ok: errors.length === 0,
    errors,
    totalExpectedAddedKg,
    totalActualAddedKg,
    totalExpectedAddedDeposit,
    totalActualAddedDeposit,
  };
}

export interface DayReconciliationItem {
  proposalId: string;
  supplier: string;
  contractNo: string;
  source: 'fresh' | 'dry';
  kg: number;
  deposit: number;
  reason: string;
}

export interface DayReconciliationResult {
  targetDateIso: string;
  riceFreshKg: number;
  riceFreshDeposit: number;
  riceDryKg: number;
  riceDryDeposit: number;
  riceTotalKg: number;
  riceTotalDeposit: number;
  contractExistingOnDateKg: number;
  contractExistingOnDateDeposit: number;
  addingKg: number;
  addingDeposit: number;
  contractAfterExportKg: number;
  contractAfterExportDeposit: number;
  diffKg: number;
  diffDeposit: number;
  isMatched: boolean;
  missingItems: DayReconciliationItem[];
}

/**
 * Đối chiếu tổng lượng kg & tiền trừ cọc của ngày đang chọn giữa:
 * (A) 2 file Lúa Tươi + Lúa Khô (cộng phiếu nhập tay nếu có)
 * (B) File Hợp Đồng (đã trừ sẵn trong ngày + phần sẽ điền thêm lần này)
 */
export function reconcileDayTotals(params: {
  targetDateIso: string;
  riceContractSlips: RiceSlipCandidate[];
  contractGroups: ContractGroup[];
  proposals: DeductionProposal[];
}): DayReconciliationResult {
  const { targetDateIso, riceContractSlips, contractGroups, proposals } = params;

  const freshSlips = riceContractSlips.filter((s) => s.source === 'fresh');
  const drySlips = riceContractSlips.filter((s) => s.source === 'dry');

  const riceFreshKg = Math.round(freshSlips.reduce((s, x) => s + x.soLuongKg, 0));
  const riceFreshDeposit = Math.round(freshSlips.reduce((s, x) => s + x.truCoc, 0));
  const riceDryKg = Math.round(drySlips.reduce((s, x) => s + x.soLuongKg, 0));
  const riceDryDeposit = Math.round(drySlips.reduce((s, x) => s + x.truCoc, 0));
  const riceTotalKg = riceFreshKg + riceDryKg;
  const riceTotalDeposit = riceFreshDeposit + riceDryDeposit;

  // Tổng đã có sẵn trong File Hợp Đồng ở đúng ngày targetDateIso
  let contractExistingOnDateKg = 0;
  let contractExistingOnDateDeposit = 0;
  for (const g of contractGroups) {
    for (const r of g.rows) {
      if (r.existingDeductDateIso === targetDateIso) {
        contractExistingOnDateKg += r.existingReceivedKg;
        contractExistingOnDateDeposit += r.existingDeductedDeposit;
      }
    }
  }
  contractExistingOnDateKg = Math.round(contractExistingOnDateKg);
  contractExistingOnDateDeposit = Math.round(contractExistingOnDateDeposit);

  const active = proposals.filter((p) => !p.skip && p.matchedGroupId);
  const addingKg = Math.round(
    active.reduce((s, p) => s + (p.overrideAddedKg ?? p.totalAddedKg), 0)
  );
  const addingDeposit = Math.round(
    active.reduce((s, p) => s + (p.overrideAddedDeposit ?? p.totalAddedDeposit), 0)
  );

  const contractAfterExportKg = contractExistingOnDateKg + addingKg;
  const contractAfterExportDeposit = contractExistingOnDateDeposit + addingDeposit;

  const diffKg = contractAfterExportKg - riceTotalKg;
  const diffDeposit = contractAfterExportDeposit - riceTotalDeposit;
  const isMatched = Math.abs(diffKg) <= 1 && Math.abs(diffDeposit) <= 1;

  // Liệt kê các nhóm chưa được chọn (bỏ tích hoặc chưa khớp HĐ) nhưng chưa phải đã trừ đủ
  const missingItems: DayReconciliationItem[] = [];
  for (const p of proposals) {
    if (!p.skip && p.matchedGroupId) continue;
    if (p.deductionState === 'full') continue;
    const kg = Math.round(p.overrideAddedKg ?? p.totalAddedKg);
    const dep = Math.round(p.overrideAddedDeposit ?? p.totalAddedDeposit);
    if (kg === 0 && dep === 0) continue;
    missingItems.push({
      proposalId: p.id,
      supplier: p.supplierFromRice,
      contractNo: p.contractNoFromRice,
      source: p.source,
      kg,
      deposit: dep,
      reason: !p.matchedGroupId
        ? 'Chưa khớp hợp đồng'
        : p.riskFlags?.[0]?.message || 'Đang bỏ tích',
    });
  }

  return {
    targetDateIso,
    riceFreshKg,
    riceFreshDeposit,
    riceDryKg,
    riceDryDeposit,
    riceTotalKg,
    riceTotalDeposit,
    contractExistingOnDateKg,
    contractExistingOnDateDeposit,
    addingKg,
    addingDeposit,
    contractAfterExportKg,
    contractAfterExportDeposit,
    diffKg,
    diffDeposit,
    isMatched,
    missingItems,
  };
}

/**
 * Đọc lại file Excel đã vá và tính tổng kg / tiền trừ cọc thực tế ghi nhận cho ngày targetDateIso.
 */
export function measurePatchedDateTotals(
  patchedBuf: ArrayBuffer | Uint8Array | Buffer,
  targetDateIso: string
): { totalKg: number; totalDeposit: number } {
  const parsed = parseContractWorkbookForDeduction(patchedBuf);
  let totalKg = 0;
  let totalDeposit = 0;
  for (const r of parsed.rows) {
    if (r.existingDeductDateIso === targetDateIso) {
      totalKg += r.existingReceivedKg;
      totalDeposit += r.existingDeductedDeposit;
    }
  }
  return {
    totalKg: Math.round(totalKg),
    totalDeposit: Math.round(totalDeposit),
  };
}
