'use client';

import React from 'react';
import {
  normalizeContractNoKey,
  normalizeRiceCategoryKey,
  normalizeSupplierKey,
} from '@/lib/contract-deduction/contract-parser';
import type {
  ContractGroup,
  DeductionProposal,
  RiceSlipCandidate,
} from '@/lib/contract-deduction/types';

export type TabKey = 'attention' | 'selected' | 'skipped' | 'all';

export type VerdictKind = 'ok' | 'review' | 'danger' | 'done' | 'unmatched';

export interface Verdict {
  kind: VerdictKind;
  reasons: string[];
}

export const VERDICT_META: Record<
  VerdictKind,
  { icon: string; label: string; pill: string; card: string }
> = {
  ok: {
    icon: '✅',
    label: 'Đúng',
    pill: 'bg-emerald-100 text-emerald-900 ring-emerald-300',
    card: 'ring-1 ring-emerald-200',
  },
  review: {
    icon: '⚠️',
    label: 'Cần xem',
    pill: 'bg-amber-100 text-amber-900 ring-amber-300',
    card: 'ring-2 ring-amber-300',
  },
  danger: {
    icon: '⛔',
    label: 'Nguy hiểm',
    pill: 'bg-rose-600 text-white ring-rose-700',
    card: 'ring-2 ring-rose-400',
  },
  done: {
    icon: '🔒',
    label: 'Đã trừ rồi',
    pill: 'bg-slate-200 text-slate-800 ring-slate-300',
    card: 'ring-1 ring-slate-200',
  },
  unmatched: {
    icon: '❓',
    label: 'Chưa ghép được HĐ',
    pill: 'bg-rose-100 text-rose-900 ring-rose-300',
    card: 'ring-2 ring-rose-300',
  },
};

/** Kết luận ngắn gọn cho từng khoản trừ: đúng / cần xem / nguy hiểm / đã trừ rồi / chưa ghép được. */
export function computeVerdict(
  p: DeductionProposal,
  group: ContractGroup | undefined
): Verdict {
  if (p.slips.length === 0 && (p.blockedByLedgerSlips?.length ?? 0) > 0) {
    return { kind: 'done', reasons: ['Các phiếu này đã được trừ trước đó (có trong sổ).'] };
  }
  if (!p.matchedGroupId || !group) {
    return {
      kind: 'unmatched',
      reasons: [p.matchNote || 'Không tìm thấy hợp đồng mở khớp.'],
    };
  }
  if (p.deductionState === 'full') {
    return {
      kind: 'done',
      reasons: [p.possibleDuplicateWarning || 'Khoản này đã được trừ rồi trong file hợp đồng.'],
    };
  }

  const reasons: string[] = [];
  const push = (msg: string) => {
    if (msg && !reasons.includes(msg)) reasons.push(msg);
  };
  for (const f of p.riskFlags || []) push(f.message);
  for (const r of p.earlyReasons || []) push(r);
  if (p.deductionState === 'partial' && p.possibleDuplicateWarning) {
    push(p.possibleDuplicateWarning);
  }
  if (group.isFullyClosed) push('Hợp đồng này đã ở trạng thái HẾT HĐ.');
  if (p.slips.some((s) => s.phuongTienLoai !== 'GHE')) {
    push('Có chuyến không phải ghe/tàu (thường không trừ hợp đồng).');
  }

  if (p.riskLevel === 'danger') return { kind: 'danger', reasons };
  if (reasons.length > 0) return { kind: 'review', reasons };
  return { kind: 'ok', reasons: [] };
}

function hasContractNumber(soHd: string): boolean {
  const cleaned = (soHd || '').trim().toUpperCase().replace(/\s+/g, '');
  return !(!cleaned || cleaned === '0' || cleaned === '00' || cleaned === 'KHONG' || cleaned === 'KHÔNG');
}

/** Giải thích vì sao một phiếu KHÔNG được trừ hợp đồng. suspicious = nên kiểm tra lại. */
export function outsideReason(slip: RiceSlipCandidate): { text: string; suspicious: boolean } {
  const hasContract = hasContractNumber(slip.soHd);
  if (!hasContract) {
    if (slip.truCoc >= 0.5) {
      return {
        text: 'Không có số HĐ nhưng có trừ cọc — hãy kiểm tra lại file lúa.',
        suspicious: true,
      };
    }
    return { text: 'Mua ngoài / không có hợp đồng.', suspicious: false };
  }
  if (slip.phuongTienLoai === 'XE') {
    return {
      text: 'Là XE nhưng ghi số HĐ — chỉ ghe/tàu mới trừ. Nếu là ghe, sửa tên phương tiện.',
      suspicious: true,
    };
  }
  if (slip.phuongTienLoai === 'UNKNOWN') {
    return {
      text: 'Chưa rõ ghe hay xe nên không tự trừ. Nếu là ghe, hãy trừ bằng tay.',
      suspicious: true,
    };
  }
  return { text: 'Không trừ hợp đồng.', suspicious: false };
}

export interface MatchCheck {
  ok: boolean;
  from: string;
  to: string;
}

export interface MatchChecks {
  name: MatchCheck;
  contractNo: MatchCheck;
  category: MatchCheck;
}

/** So khớp từng yếu tố giữa phiếu cân và hợp đồng được ghép (tên NCC, số HĐ, loại lúa). */
export function computeMatchChecks(p: DeductionProposal, group: ContractGroup): MatchChecks {
  const expectedCat = p.source === 'fresh' ? 'TUOI' : 'KHO';
  const groupCat = normalizeRiceCategoryKey(group.riceCategory);
  return {
    name: {
      ok: normalizeSupplierKey(p.supplierFromRice) === group.supplierNorm,
      from: p.supplierFromRice,
      to: group.supplier,
    },
    contractNo: {
      ok: normalizeContractNoKey(p.contractNoFromRice) === group.contractNoNorm,
      from: p.contractNoFromRice || '(trống)',
      to: group.contractNo || '(trống)',
    },
    category: {
      ok: groupCat === expectedCat,
      from: p.source === 'fresh' ? 'Lúa tươi' : 'Lúa khô',
      to: group.riceCategory || '(không rõ)',
    },
  };
}

export function Pill({
  className,
  children,
}: {
  className: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-bold ring-1 ${className}`}
    >
      {children}
    </span>
  );
}

export function MiniCheck({ label, check }: { label: string; check: MatchCheck }) {
  return (
    <span
      title={`${check.from}  ↔  ${check.to}`}
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold ring-1 ${
        check.ok
          ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
          : 'bg-rose-50 text-rose-800 ring-rose-300'
      }`}
    >
      {check.ok ? '✓' : '✗'} {label}
    </span>
  );
}

function fmt(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Thanh tiến độ: đã có (xám) + trừ lần này (xanh, hoặc đỏ nếu vượt tổng hợp đồng). */
export function UsageBar({
  label,
  existing,
  added,
  total,
  unit,
}: {
  label: string;
  existing: number;
  added: number;
  total: number;
  unit: string;
}) {
  const after = existing + added;
  const existingPct = total > 0 ? Math.min(100, (existing / total) * 100) : 0;
  const addedPct = total > 0 ? Math.min(100 - existingPct, (added / total) * 100) : 0;
  const over = total > 0 && after > total + 0.5;
  const pctAfter = total > 0 ? Math.round((after / total) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[11px]">
        <span className="font-bold text-slate-600">{label}</span>
        <span className={over ? 'font-black text-rose-700' : 'font-bold text-slate-800'}>
          {fmt(after)} / {fmt(total)} {unit} ({pctAfter}%)
        </span>
      </div>
      <div className="mt-1 flex h-2.5 overflow-hidden rounded-full bg-slate-200">
        <div className="bg-slate-500" style={{ width: `${existingPct}%` }} />
        <div className={over ? 'bg-rose-500' : 'bg-emerald-500'} style={{ width: `${addedPct}%` }} />
      </div>
      <div className="mt-0.5 text-[10px] text-slate-500">
        Đã có {fmt(existing)} + trừ lần này {fmt(added)} {unit}
      </div>
    </div>
  );
}

export function StepBadge({ n }: { n: number }) {
  return (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-sm font-black text-white">
      {n}
    </span>
  );
}
