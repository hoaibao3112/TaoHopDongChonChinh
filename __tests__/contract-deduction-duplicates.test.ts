import { describe, expect, it } from 'vitest';
import { buildDeductionProposals } from '../lib/contract-deduction/matcher';
import type { ContractGroup, ContractSheetRow, RiceSlipCandidate } from '../lib/contract-deduction/types';

const DATE = '2026-12-11';

function row(partial: Partial<ContractSheetRow> & { rowNumber: number }): ContractSheetRow {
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

function group(rows: ContractSheetRow[]): ContractGroup {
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
    totalDeposit: 100000000,
    existingDeductedDeposit: rows.reduce((s, r) => s + r.existingDeductedDeposit, 0),
    existingReceivedKg: rows.reduce((s, r) => s + r.existingReceivedKg, 0),
    isFullyClosed: false,
  };
}

function slip(id: string, soHd: string, vehicle: string, kg: number, dep: number): RiceSlipCandidate {
  return {
    id,
    source: 'fresh',
    rowNumber: 1,
    soHd,
    ngayCanIso: DATE,
    ngayCanDmy: '11/12/2026',
    nhanVienThuMua: '',
    nhaCungCap: 'THÊM VĨNH ĐẠI',
    phuongTien: vehicle,
    loaiLua: 'OM18',
    soLuongKg: kg,
    truCoc: dep,
    tamUng: 0,
    nganHang: '',
    ghiChu: '',
    phuongTienLoai: 'GHE',
  };
}

describe('Phát hiện đã trừ / trừ sai (trùng lặp)', () => {
  it('phiếu đã trừ đủ đúng xe, kg, tiền cùng ngày -> full, mặc định bỏ tích', () => {
    const g = group([
      row({
        rowNumber: 2126,
        existingReceivedKg: 132234,
        existingDeductedDeposit: 40000000,
        existingDeductDateIso: DATE,
        existingVehicles: 'NGUYEN NGUYEN 02',
      }),
    ]);
    const [p] = buildDeductionProposals(
      [slip('s1', '01', 'NGUYEN NGUYEN 02', 132234, 40000000)],
      [g],
      DATE
    );
    expect(p.deductionState).toBe('full');
    expect(p.skip).toBe(true);
  });

  it('2 xe cùng NCC nhập 2 dòng -> gộp 1 phiếu, tổng kg = tổng 2 xe, không báo trùng', () => {
    const g = group([row({ rowNumber: 2125 })]);
    const props = buildDeductionProposals(
      [
        slip('s1', '01', '65C-11111', 40000, 0),
        slip('s2', '01', '65C-22222', 50000, 0),
      ],
      [g],
      DATE
    );
    expect(props).toHaveLength(1);
    expect(props[0].totalAddedKg).toBe(90000);
    expect(props[0].vehiclesText.split('\n')).toHaveLength(2);
    expect(props[0].deductionState).toBe('none');
    expect(props[0].skip).toBe(false);
  });

  it('số HĐ "01+02" không tự ghép, phải chọn tay', () => {
    const g = group([row({ rowNumber: 2125 })]);
    const [p] = buildDeductionProposals(
      [slip('s1', '01+02', '65C-11111', 40000, 0)],
      [g],
      DATE
    );
    expect(p.matchedGroupId).toBeNull();
    expect(p.matchNote).toContain('nhiều hợp đồng');
    expect(p.skip).toBe(true);
  });

  it('xe trùng biển nhưng khác ngày -> không báo trùng (không dương tính giả)', () => {
    const g = group([
      row({
        rowNumber: 2125,
        existingReceivedKg: 40000,
        existingDeductedDeposit: 0,
        existingDeductDateIso: '2026-12-05',
        existingVehicles: '65C-11111',
      }),
    ]);
    const [p] = buildDeductionProposals(
      [slip('s1', '01', '65C-11111', 40000, 0)],
      [g],
      DATE
    );
    expect(p.deductionState).toBe('none');
    expect(p.possibleDuplicateWarning).toBe('');
  });

  it('biển số ngắn không khớp chuỗi con biển số dài (65C-12345 vs 65C-123456)', () => {
    const g = group([
      row({
        rowNumber: 2125,
        existingReceivedKg: 30000,
        existingDeductDateIso: DATE,
        existingVehicles: '65C-123456',
      }),
    ]);
    const [p] = buildDeductionProposals(
      [slip('s1', '01', '65C-12345', 40000, 0)],
      [g],
      DATE
    );
    expect(p.deductionState).toBe('none');
  });

  it('đã trừ một phần (cùng xe, kg khác) -> partial, vẫn tích để người dùng quyết', () => {
    const g = group([
      row({
        rowNumber: 2125,
        existingReceivedKg: 30000,
        existingDeductedDeposit: 10000000,
        existingDeductDateIso: DATE,
        existingVehicles: '65C-11111',
      }),
    ]);
    const [p] = buildDeductionProposals(
      [slip('s1', '01', '65C-11111', 40000, 10000000)],
      [g],
      DATE
    );
    expect(p.deductionState).toBe('partial');
    expect(p.skip).toBe(false);
  });
});
