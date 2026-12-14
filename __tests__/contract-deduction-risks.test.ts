import { describe, expect, it } from 'vitest';
import { buildDeductionProposals } from '../lib/contract-deduction/matcher';
import { evaluateProposalRiskFlags } from '../lib/contract-deduction/risk-checks';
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
    contractKg: 100000,
    unitPrice: 0,
    depositTotal: 20000000,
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

function makeGroup(partial: Partial<ContractGroup> = {}): ContractGroup {
  const rows = partial.rows || [makeRow({ rowNumber: 10 })];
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
    totalContractKg: 100000,
    totalDeposit: 20000000, // 200 đ/kg
    existingDeductedDeposit: 0,
    existingReceivedKg: 0,
    isFullyClosed: false,
    ...partial,
  };
}

function makeSlip(partial: Partial<RiceSlipCandidate> = {}): RiceSlipCandidate {
  return {
    id: 's1',
    source: 'fresh',
    rowNumber: 5,
    soHd: '01',
    ngayCanIso: DATE,
    ngayCanDmy: '11/12/2026',
    nhanVienThuMua: '',
    nhaCungCap: 'THÊM VĨNH ĐẠI',
    phuongTien: 'NGUYEN NGUYEN 02',
    phuongTienLoai: 'GHE',
    loaiLua: 'OM18',
    soLuongKg: 50000,
    truCoc: 10000000, // 200 đ/kg
    tamUng: 0,
    nganHang: '',
    ghiChu: '',
    ...partial,
  };
}

describe('Phase 2: Ghép hợp đồng chặt hơn', () => {
  it('1. Khớp tên + số HĐ + đúng loại tươi/khô, chỉ 1 ứng viên -> ok, tự trừ (skip: false)', () => {
    const [p] = buildDeductionProposals([makeSlip()], [makeGroup()], DATE);
    expect(p.matchedGroupId).toBe('g1');
    expect(p.riskLevel).toBe('ok');
    expect(p.riskFlags).toEqual([]);
    expect(p.skip).toBe(false);
  });

  it('2. Khớp tên + số HĐ nhưng có nhiều HĐ mở trùng -> warn, bỏ tích, hiện danh sách ứng viên', () => {
    const g1 = makeGroup({ groupId: 'g1', rows: [makeRow({ rowNumber: 10 })] });
    const g2 = makeGroup({ groupId: 'g2', rows: [makeRow({ rowNumber: 20 })] });
    const [p] = buildDeductionProposals([makeSlip()], [g1, g2], DATE);
    expect(p.riskLevel).toBe('warn');
    expect(p.skip).toBe(true);
    expect(p.candidateGroups).toHaveLength(2);
    expect(p.riskFlags?.some((f) => f.code === 'MULTIPLE_OPEN_CONTRACTS')).toBe(true);
  });

  it('3. Đúng số HĐ nhưng sai loại tươi/khô -> warn, bỏ tích', () => {
    const dryGroup = makeGroup({ groupId: 'g-dry', riceCategory: 'LÚA KHÔ' });
    const [p] = buildDeductionProposals([makeSlip({ source: 'fresh' })], [dryGroup], DATE);
    expect(p.riskLevel).toBe('warn');
    expect(p.skip).toBe(true);
    expect(p.riskFlags?.some((f) => f.code === 'CATEGORY_MISMATCH')).toBe(true);
  });

  it('4a. Tên người lệch 1 ký tự (NGUYỄN VĂN A vs NGUYỄN VĂN B) -> không được ghép tự động', () => {
    const gA = makeGroup({
      groupId: 'g-a',
      supplier: 'NGUYỄN VĂN A',
      supplierNorm: 'nguyen van a',
    });
    const [p] = buildDeductionProposals(
      [makeSlip({ nhaCungCap: 'NGUYỄN VĂN B' })],
      [gA],
      DATE
    );
    expect(p.skip).toBe(true);
    expect(p.riskLevel).not.toBe('ok');
  });

  it('4b. Khớp gần đúng tên dài (lệch <= 8% độ dài) -> luôn warn và bỏ tích', () => {
    const gLong = makeGroup({
      groupId: 'g-long',
      supplier: 'TRẦN BẠC LIÊU',
      supplierNorm: 'tran bac lieu', // 13 chars -> 8% = 1
    });
    const [p] = buildDeductionProposals(
      [makeSlip({ nhaCungCap: 'TRẦN BẠC LIEU' })], // norm: tran bac lieu -> wait, use typo: tran bac liau (dist 1)
      [gLong],
      DATE
    );
    // Test with actual 1-char typo
    const [pTypo] = buildDeductionProposals(
      [makeSlip({ nhaCungCap: 'TRẦN BẠC LIÂU' })],
      [gLong],
      DATE
    );
    expect(p.riskLevel).toBe('ok'); // exact unaccented match
    expect(pTypo.matchedGroupId).toBe('g-long');
    expect(pTypo.riskLevel).toBe('warn');
    expect(pTypo.skip).toBe(true);
    expect(pTypo.riskFlags?.some((f) => f.code === 'FUZZY_SUPPLIER')).toBe(true);
  });

  it('5. Chỉ khớp tên, số HĐ khác -> warn, bỏ tích, ghi rõ số HĐ phiếu ≠ hợp đồng', () => {
    const g = makeGroup({ contractNo: '02/HT', contractNoNorm: '2' });
    const [p] = buildDeductionProposals([makeSlip({ soHd: '01' })], [g], DATE);
    expect(p.riskLevel).toBe('warn');
    expect(p.skip).toBe(true);
    expect(p.riskFlags?.some((f) => f.code === 'CONTRACT_NO_MISMATCH')).toBe(true);
    expect(p.matchNote).toContain('01');
    expect(p.matchNote).toContain('02/HT');
  });

  it('6. Hợp đồng đã HẾT HĐ -> giữ nguyên bỏ tích', () => {
    const g = makeGroup({ isFullyClosed: true });
    const [p] = buildDeductionProposals([makeSlip()], [g], DATE);
    expect(p.skip).toBe(true);
    expect(p.riskFlags?.some((f) => f.code === 'CONTRACT_CLOSED')).toBe(true);
  });
});

describe('Phase 3: Kiểm tra chéo và chặn trừ vượt', () => {
  it('trừ vượt kg > 3% -> danger, bỏ tích mặc định', () => {
    const g = makeGroup({ totalContractKg: 100000, existingReceivedKg: 60000 });
    const [p] = buildDeductionProposals(
      [makeSlip({ soLuongKg: 45000, truCoc: 9000000 })], // 105,000 -> +5% > 3%
      [g],
      DATE
    );
    expect(p.riskLevel).toBe('danger');
    expect(p.skip).toBe(true);
    expect(p.riskFlags?.some((f) => f.code === 'OVER_KG')).toBe(true);
  });

  it('trừ vượt tổng cọc > 1đ -> danger', () => {
    const g = makeGroup({ totalDeposit: 20000000, existingDeductedDeposit: 15000000 });
    const flags = evaluateProposalRiskFlags(g, {
      totalAddedKg: 25000,
      totalAddedDeposit: 5000002,
      riceVarietyFromRice: 'OM18',
    });
    expect(flags.some((f) => f.code === 'OVER_DEPOSIT' && f.level === 'danger')).toBe(true);
  });

  it('lệch tỷ lệ cọc/kg > 10% -> warn', () => {
    const g = makeGroup({ totalContractKg: 100000, totalDeposit: 20000000 }); // 200 đ/kg
    const flags = evaluateProposalRiskFlags(g, {
      totalAddedKg: 50000,
      totalAddedDeposit: 15000000, // 300 đ/kg -> lệch 50%
      riceVarietyFromRice: 'OM18',
    });
    expect(flags.some((f) => f.code === 'DEPOSIT_RATIO_MISMATCH' && f.level === 'warn')).toBe(true);
  });

  it('lệch giống lúa -> warn', () => {
    const g = makeGroup({ variety: 'OM18' });
    const flags = evaluateProposalRiskFlags(g, {
      totalAddedKg: 50000,
      totalAddedDeposit: 10000000,
      riceVarietyFromRice: 'ĐÀI THƠM 8',
    });
    expect(flags.some((f) => f.code === 'VARIETY_MISMATCH' && f.level === 'warn')).toBe(true);
  });
});
