import { describe, expect, it } from 'vitest';
import { classifyVehicle } from '../lib/contract-deduction/rice-extractor';
import { buildDeductionProposals } from '../lib/contract-deduction/matcher';
import type { ContractGroup, ContractSheetRow, RiceSlipCandidate } from '../lib/contract-deduction/types';

const DATE = '2026-12-11';

describe('Phân loại phương tiện: ghe/tàu vs xe vs chưa rõ', () => {
  it('ghe, tàu, salan, xuồng -> GHE', () => {
    expect(classifyVehicle('GHE TUYẾT')).toBe('GHE');
    expect(classifyVehicle('TÀU ĐÔ 49')).toBe('GHE');
    expect(classifyVehicle('SALAN ĐỒNG')).toBe('GHE');
    expect(classifyVehicle('XUỒNG KHANG')).toBe('GHE');
    expect(classifyVehicle('TÂM (GHE NGOÀI)')).toBe('GHE');
  });

  it('biển số -> XE', () => {
    expect(classifyVehicle('94H 00267')).toBe('XE');
    expect(classifyVehicle('69C 01827')).toBe('XE');
    expect(classifyVehicle('51D 49936')).toBe('XE');
  });

  it('tên người hoặc không rõ -> UNKNOWN (không trừ, phải xác nhận)', () => {
    expect(classifyVehicle('NGUYÊN NGUYÊN 02')).toBe('GHE');
    expect(classifyVehicle('NGUYÊN NGUYÊN 14')).toBe('GHE');
    expect(classifyVehicle('PHƯƠNG GẤM')).toBe('UNKNOWN');
    expect(classifyVehicle('THÁI-ĐT-27049')).toBe('UNKNOWN');
    expect(classifyVehicle('')).toBe('UNKNOWN');
  });
});

describe('Chỉ trừ ghe/tàu', () => {
  const group: ContractGroup = {
    groupId: 'g1',
    supplier: 'SALAN',
    supplierNorm: 'salan',
    contractNo: '01',
    contractNoNorm: '1',
    signDateIso: '2026-12-02',
    riceCategory: 'LÚA TƯƠI',
    variety: 'OM18',
    rows: [
      {
        rowNumber: 10, kcs: '', signDateIso: '', contractNo: '01', priceType: '', supplier: 'SALAN',
        riceCategory: 'LÚA TƯƠI', variety: 'OM18', expectedDateIso: '', contractKg: 100000, unitPrice: 0,
        depositTotal: 50000000, existingDeductedDeposit: 0, existingDeductDateIso: '', existingVehicles: '',
        existingReceivedKg: 0, existingRemainingKg: 0, status: 'ĐANG NHẬN', note: '',
      } as ContractSheetRow,
    ],
    totalContractKg: 100000,
    totalDeposit: 50000000,
    existingDeductedDeposit: 0,
    existingReceivedKg: 0,
    isFullyClosed: false,
  };

  function slip(loai: RiceSlipCandidate['phuongTienLoai'], vehicle: string): RiceSlipCandidate {
    return {
      id: `s-${vehicle}`, source: 'fresh', rowNumber: 1, soHd: '01', ngayCanIso: DATE, ngayCanDmy: '11/12/2026',
      nhanVienThuMua: '', nhaCungCap: 'SALAN', phuongTien: vehicle, phuongTienLoai: loai, loaiLua: 'OM18',
      soLuongKg: 40000, truCoc: 0, tamUng: 0, nganHang: '', ghiChu: '',
    };
  }

  it('phiếu ghe/tàu có HĐ -> được trừ (skip = false)', () => {
    const [p] = buildDeductionProposals([slip('GHE', 'GHE TUYẾT')], [group], DATE);
    expect(p.skip).toBe(false);
  });

  it('phiếu xe có HĐ -> không trừ (skip = true)', () => {
    const [p] = buildDeductionProposals([slip('XE', '94H 00267')], [group], DATE);
    expect(p.skip).toBe(true);
  });

  it('phiếu chưa rõ loại -> không trừ mặc định (skip = true)', () => {
    const [p] = buildDeductionProposals([slip('UNKNOWN', 'NGUYÊN NGUYÊN 02')], [group], DATE);
    expect(p.skip).toBe(true);
  });
});
