import { removeVietnameseTones } from '../dang-tai/unaccent';
import { ContractGroup, DeductionProposal, RiskFlag, RiskLevel } from './types';

export const OVER_KG_THRESHOLD_RATIO = 0.03; // 3%
export const DEPOSIT_RATIO_DIFF_THRESHOLD = 0.10; // 10%

function normalizeVarietyKey(raw: string): string {
  return removeVietnameseTones(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .trim();
}

function formatNum(n: number): string {
  return Math.round(n).toLocaleString('vi-VN');
}

export function computeHighestRiskLevel(flags: RiskFlag[]): RiskLevel {
  if (flags.some((f) => f.level === 'danger')) return 'danger';
  if (flags.some((f) => f.level === 'warn')) return 'warn';
  return 'ok';
}

/**
 * Kiểm tra chéo giữa đề xuất trừ và hợp đồng được ghép:
 * - Trừ vượt kg (> 3% tổng kg HĐ) -> danger
 * - Trừ vượt tổng tiền cọc (> tổng cọc + 1đ) -> danger
 * - Lệch tỷ lệ cọc/kg (> 10%) -> warn
 * - Lệch giống lúa -> warn
 */
export function evaluateProposalRiskFlags(
  group: ContractGroup,
  proposal: Pick<
    DeductionProposal,
    | 'totalAddedKg'
    | 'totalAddedDeposit'
    | 'overrideAddedKg'
    | 'overrideAddedDeposit'
    | 'riceVarietyFromRice'
  >
): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const addedKg =
    proposal.overrideAddedKg !== undefined
      ? proposal.overrideAddedKg
      : proposal.totalAddedKg;
  const addedDeposit =
    proposal.overrideAddedDeposit !== undefined
      ? proposal.overrideAddedDeposit
      : proposal.totalAddedDeposit;

  // 1. Trừ vượt kg (> 3%)
  if (group.totalContractKg > 0 && addedKg > 0) {
    const afterKg = group.existingReceivedKg + addedKg;
    const overRatio = (afterKg - group.totalContractKg) / group.totalContractKg;
    if (overRatio > OVER_KG_THRESHOLD_RATIO) {
      const pct = (overRatio * 100).toFixed(1);
      flags.push({
        code: 'OVER_KG',
        level: 'danger',
        message: `Trừ vượt sản lượng HĐ ${pct}% (sau trừ ${formatNum(afterKg)} / ${formatNum(group.totalContractKg)} kg)`,
      });
    }
  }

  // 2. Trừ vượt tổng tiền cọc (cho phép sai số 1đ)
  if (group.totalDeposit > 0 && addedDeposit > 0) {
    const afterDeposit = group.existingDeductedDeposit + addedDeposit;
    if (afterDeposit > group.totalDeposit + 1) {
      flags.push({
        code: 'OVER_DEPOSIT',
        level: 'danger',
        message: `Trừ vượt tổng cọc HĐ (sau trừ ${formatNum(afterDeposit)}đ / ${formatNum(group.totalDeposit)}đ)`,
      });
    }
  }

  // 3. Lệch tỷ lệ cọc/kg (> 10%)
  if (
    group.totalContractKg > 0 &&
    group.totalDeposit > 0 &&
    addedKg > 0 &&
    addedDeposit > 0
  ) {
    const contractRate = group.totalDeposit / group.totalContractKg;
    const slipRate = addedDeposit / addedKg;
    if (contractRate > 0) {
      const diffRatio = Math.abs(slipRate - contractRate) / contractRate;
      if (diffRatio > DEPOSIT_RATIO_DIFF_THRESHOLD) {
        const pct = (diffRatio * 100).toFixed(0);
        flags.push({
          code: 'DEPOSIT_RATIO_MISMATCH',
          level: 'warn',
          message: `Lệch tỷ lệ cọc ${pct}% (${formatNum(slipRate)} đ/kg so với HĐ ${formatNum(contractRate)} đ/kg)`,
        });
      }
    }
  }

  // 4. Lệch giống lúa
  const slipVarRaw = (proposal.riceVarietyFromRice || '').trim();
  const groupVarRaw = (group.variety || '').trim();
  if (slipVarRaw && groupVarRaw) {
    const slipParts = slipVarRaw
      .split(/[,;/]+/)
      .map(normalizeVarietyKey)
      .filter(Boolean);
    const groupVar = normalizeVarietyKey(groupVarRaw);
    if (groupVar && slipParts.length > 0) {
      const anyCompatible = slipParts.some(
        (sv) => sv === groupVar || sv.includes(groupVar) || groupVar.includes(sv)
      );
      if (!anyCompatible) {
        flags.push({
          code: 'VARIETY_MISMATCH',
          level: 'warn',
          message: `Lệch giống lúa (phiếu "${slipVarRaw}" ≠ HĐ "${groupVarRaw}")`,
        });
      }
    }
  }

  return flags;
}
