import { describe, expect, it } from 'vitest';
import { buildReconcileReport } from '../lib/contract-deduction/reconcile-check';
import { ContractGroup, RiceExtractionResult } from '../lib/contract-deduction/types';

function makeGroup(overrides: Partial<ContractGroup> = {}): ContractGroup {
  return {
    groupId: 'g-1',
    supplier: 'SANG THẠNH HÓA',
    supplierNorm: 'sang thanh hoa',
    contractNo: '02/HT',
    contractNoNorm: '2',
    signDateIso: '2026-12-01',
    riceCategory: 'LÚA TƯƠI',
    variety: 'OM18',
    rows: [
      {
        rowNumber: 10,
        kcs: 'ĐẠT',
        signDateIso: '2026-12-01',
        contractNo: '02/HT',
        priceType: 'CỐ ĐỊNH',
        supplier: 'SANG THẠNH HÓA',
        riceCategory: 'LÚA TƯƠI',
        variety: 'OM18',
        expectedDateIso: '2026-12-14',
        contractKg: 100000,
        unitPrice: 7000,
        depositTotal: 30000000,
        existingDeductedDeposit: 30000000,
        existingDeductDateIso: '2026-12-14',
        existingVehicles: 'NN 15, GHE ĐÔ',
        existingReceivedKg: 100000,
        existingRemainingKg: 0,
        status: 'ĐANG NHẬN',
        note: '',
      },
    ],
    totalContractKg: 100000,
    totalDeposit: 30000000,
    existingDeductedDeposit: 30000000,
    existingReceivedKg: 100000,
    isFullyClosed: false,
    ...overrides,
  };
}

describe('buildReconcileReport', () => {
  it('xác nhận khớp đủ lượng, phương tiện, tiền cọc và nhắc đổi ĐANG NHẬN -> HẾT HĐ khi trừ xong cọc', () => {
    const rice: RiceExtractionResult = {
      targetDateIso: '2026-12-14',
      availableDates: ['2026-12-14'],
      freshRowsTotal: 2,
      dryRowsTotal: 0,
      outsideOrNoContractSlips: [],
      warnings: [],
      contractSlips: [
        {
          id: 's1',
          source: 'fresh',
          rowNumber: 5,
          soHd: '02',
          ngayCanIso: '2026-12-14',
          ngayCanDmy: '14/12/2026',
          nhanVienThuMua: 'ĐẠT',
          nhaCungCap: 'SANG THẠNH HÓA',
          phuongTien: 'NN 15',
          phuongTienLoai: 'GHE',
          loaiLua: 'OM18',
          soLuongKg: 60000,
          truCoc: 18000000,
          tamUng: 0,
          nganHang: '',
          ghiChu: '',
        },
        {
          id: 's2',
          source: 'fresh',
          rowNumber: 6,
          soHd: '02',
          ngayCanIso: '2026-12-14',
          ngayCanDmy: '14/12/2026',
          nhanVienThuMua: 'ĐẠT',
          nhaCungCap: 'SANG THẠNH HÓA',
          phuongTien: 'GHE ĐÔ',
          phuongTienLoai: 'GHE',
          loaiLua: 'OM18',
          soLuongKg: 40000,
          truCoc: 12000000,
          tamUng: 0,
          nganHang: '',
          ghiChu: '',
        },
      ],
    };

    const report = buildReconcileReport(rice, [makeGroup()]);
    expect(report.items).toHaveLength(1);
    const item = report.items[0];
    expect(item.kgMatched).toBe(true);
    expect(item.vehicleMatched).toBe(true);
    expect(item.depositMatched).toBe(true);
    expect(item.needsCloseStatus).toBe(true);
    expect(item.overallStatus).toBe('need_close');
    expect(report.closeAlerts).toHaveLength(1);
    expect(report.closeAlerts[0].reason).toContain('HẾT HĐ');
  });

  it('phát hiện chưa trừ hoặc thiếu phương tiện / lệch tiền cọc', () => {
    const rice: RiceExtractionResult = {
      targetDateIso: '2026-12-14',
      availableDates: ['2026-12-14'],
      freshRowsTotal: 1,
      dryRowsTotal: 0,
      outsideOrNoContractSlips: [],
      warnings: [],
      contractSlips: [
        {
          id: 's1',
          source: 'fresh',
          rowNumber: 7,
          soHd: '01',
          ngayCanIso: '2026-12-14',
          ngayCanDmy: '14/12/2026',
          nhanVienThuMua: 'MINH',
          nhaCungCap: 'HẢI GIỒNG RIỀNG',
          phuongTien: 'NN 18',
          phuongTienLoai: 'GHE',
          loaiLua: 'OM18',
          soLuongKg: 50000,
          truCoc: 15000000,
          tamUng: 0,
          nganHang: '',
          ghiChu: '',
        },
      ],
    };

    const group = makeGroup({
      groupId: 'g-2',
      supplier: 'HẢI GIỒNG RIỀNG',
      supplierNorm: 'hai giong rieng',
      contractNo: '01/HT',
      contractNoNorm: '1',
      totalContractKg: 200000,
      totalDeposit: 60000000,
      existingDeductedDeposit: 0,
      existingReceivedKg: 0,
      rows: [
        {
          rowNumber: 20,
          kcs: 'NHÂN',
          signDateIso: '2026-12-01',
          contractNo: '01/HT',
          priceType: 'CỐ ĐỊNH',
          supplier: 'HẢI GIỒNG RIỀNG',
          riceCategory: 'LÚA TƯƠI',
          variety: 'OM18',
          expectedDateIso: '2026-12-14',
          contractKg: 200000,
          unitPrice: 7000,
          depositTotal: 60000000,
          existingDeductedDeposit: 0,
          existingDeductDateIso: '',
          existingVehicles: '',
          existingReceivedKg: 0,
          existingRemainingKg: 200000,
          status: 'ĐANG NHẬN',
          note: '',
        },
      ],
    });

    const report = buildReconcileReport(rice, [group]);
    expect(report.items).toHaveLength(1);
    const item = report.items[0];
    expect(item.kgMatched).toBe(false);
    expect(item.vehicleMatched).toBe(false);
    expect(item.missingVehicles).toEqual(['NN 18']);
    expect(item.depositMatched).toBe(false);
    expect(item.overallStatus).toBe('mismatch');
    expect(report.closeAlerts).toHaveLength(0);
  });
});
