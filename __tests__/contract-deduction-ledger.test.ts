import { describe, expect, it } from 'vitest';
import { buildDeductionProposals } from '../lib/contract-deduction/matcher';
import {
  buildSlipFingerprintMap,
  computeSlipFingerprints,
} from '../lib/contract-deduction/slip-fingerprint';
import type {
  ContractGroup,
  ContractSheetRow,
  RiceSlipCandidate,
} from '../lib/contract-deduction/types';

const DATE = '2026-12-11';

function makeRow(partial: Partial<ContractSheetRow> & { rowNumber: number }): ContractSheetRow {
  return {
    kcs: '',
    signDateIso: '2026-12-02',
    contractNo: '01/HT',
    priceType: '',
    supplier: 'THÊM VĨNH ĐẠI',
    riceCategory: 'LÚA TƯƠI',
    variety: 'OM18',
    expectedDateIso: '',
    contractKg: 130000,
    unitPrice: 0,
    depositTotal: 25000000,
    existingDeductedDeposit: 0,
    existingDeductDateIso: '',
    existingVehicles: '',
    existingReceivedKg: 0,
    existingRemainingKg: 0,
    status: 'ĐANG NHẬN',
    note: '',
    ...partial,
  };
}

function makeGroup(rows: ContractSheetRow[]): ContractGroup {
  return {
    groupId: 'g1',
    supplier: 'THÊM VĨNH ĐẠI',
    supplierNorm: 'them vinh dai',
    contractNo: '01/HT',
    contractNoNorm: '1',
    signDateIso: '2026-12-02',
    riceCategory: 'LÚA TƯƠI',
    variety: 'OM18',
    rows,
    totalContractKg: 130000 * rows.length,
    totalDeposit: 26000000 * rows.length, // 200 đ/kg khớp phiếu mẫu
    existingDeductedDeposit: 0,
    existingReceivedKg: 0,
    isFullyClosed: false,
  };
}

function makeSlip(
  id: string,
  partial: Partial<RiceSlipCandidate> = {}
): RiceSlipCandidate {
  return {
    id,
    source: 'fresh',
    rowNumber: 10,
    soHd: '01',
    ngayCanIso: DATE,
    ngayCanDmy: '11/12/2026',
    nhanVienThuMua: '',
    nhaCungCap: 'THÊM VĨNH ĐẠI',
    phuongTien: 'NGUYEN NGUYEN 02',
    phuongTienLoai: 'GHE',
    loaiLua: 'OM18',
    soLuongKg: 50000,
    truCoc: 10000000,
    tamUng: 0,
    nganHang: '',
    ghiChu: '',
    ...partial,
  };
}

describe('Phase 1: Sổ phiếu đã trừ (slip-fingerprint & ledger)', () => {
  it('cùng 1 phiếu chạy lại khi đã có trong sổ -> bị loại khỏi đề xuất và tự bỏ tích', () => {
    const s1 = makeSlip('s1');
    const fpMap = buildSlipFingerprintMap([s1]);
    const ledgerKeys = new Set<string>([fpMap.get('s1')!]);

    const [p] = buildDeductionProposals([s1], [makeGroup([makeRow({ rowNumber: 100 })])], DATE, ledgerKeys);
    expect(p.slips).toHaveLength(0);
    expect(p.totalAddedKg).toBe(0);
    expect(p.totalAddedDeposit).toBe(0);
    expect(p.blockedByLedgerSlips).toHaveLength(1);
    expect(p.blockedByLedgerSlips?.[0].committedDateLabel).toBe('11/12');
    expect(p.skip).toBe(true);
  });

  it('2 chuyến giống hệt nhau trong ngày -> có seq #1 và #2, chỉ #1 trong sổ thì #2 không bị chặn nhầm', () => {
    const s1 = makeSlip('s1', { rowNumber: 10 });
    const s2 = makeSlip('s2', { rowNumber: 11 });
    const fps = computeSlipFingerprints([s1, s2]);

    expect(fps[0].seq).toBe(1);
    expect(fps[1].seq).toBe(2);
    expect(fps[0].fingerprint).not.toBe(fps[1].fingerprint);

    const ledgerKeys = new Set<string>([fps[0].fingerprint]);
    const [p] = buildDeductionProposals(
      [s1, s2],
      [makeGroup([makeRow({ rowNumber: 100 })])],
      DATE,
      ledgerKeys
    );

    expect(p.blockedByLedgerSlips).toHaveLength(1);
    expect(p.slips).toHaveLength(1);
    expect(p.slips[0].id).toBe('s2');
    expect(p.totalAddedKg).toBe(50000);
    expect(p.skip).toBe(false);
  });

  it('phiếu nhập tay trùng thông tin (khác rowNumber, khác viết hoa/dấu) -> cùng fingerprint và bị chặn', () => {
    const original = makeSlip('s-file', { rowNumber: 15, nhaCungCap: 'THÊM VĨNH ĐẠI', soHd: '01/HT' });
    const manual = makeSlip('s-manual', { rowNumber: 999, nhaCungCap: 'thêm vĩnh đại', soHd: '01' });

    const fpOriginal = buildSlipFingerprintMap([original]).get('s-file')!;
    const fpManual = buildSlipFingerprintMap([manual]).get('s-manual')!;
    expect(fpManual).toBe(fpOriginal);

    const [p] = buildDeductionProposals(
      [manual],
      [makeGroup([makeRow({ rowNumber: 100 })])],
      DATE,
      new Set([fpOriginal])
    );
    expect(p.blockedByLedgerSlips).toHaveLength(1);
    expect(p.skip).toBe(true);
  });

  it('khi phiếu đã gỡ khỏi sổ (không còn trong ledgerKeys) -> trừ lại bình thường', () => {
    const s1 = makeSlip('s1');
    const emptyLedger = new Set<string>();
    const [p] = buildDeductionProposals([s1], [makeGroup([makeRow({ rowNumber: 100 })])], DATE, emptyLedger);
    expect(p.slips).toHaveLength(1);
    expect(p.blockedByLedgerSlips).toBeUndefined();
    expect(p.skip).toBe(false);
  });
});
