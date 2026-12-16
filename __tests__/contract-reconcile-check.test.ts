import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { extractRiceIntakeForDate } from '../lib/contract-deduction/rice-extractor';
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

  it('vẫn lấy lúa xe vào đối chiếu hợp đồng khi có số hợp đồng (ví dụ TRƯỜNG CÀ MAU HĐ 01)', () => {
    const wb = XLSX.utils.book_new();
    const sheetData = [
      ['SỐ HĐ', 'NGÀY CÂN', 'NHÂN VIÊN THU MUA', 'KHÁCH HÀNG', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'SỐ LƯỢNG', 'GIÁ', 'THÀNH TIỀN', 'TRỪ TẠM ỨNG', 'TRỪ CỌC', 'TẠM ỨNG'],
      ['01', '15/12/2026', 'KHA', 'TRƯỜNG CÀ MAU', 'LÚA XE 69C-12345', 'ST24 VT', 'TCM15122601', 120000, 9200, 1104000000, 0, 20000000, 0],
      ['00', '15/12/2026', 'KHA', 'KHÁCH NGOÀI', 'XE 69C-99999', 'OM18', 'KN15122601', 15000, 7000, 105000000, 0, 0, 0],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetData), 'LUA TUOI (2)');
    const freshBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    const extracted = extractRiceIntakeForDate(freshBuf, null, '2026-12-15');
    expect(extracted.contractSlips).toHaveLength(1);
    expect(extracted.contractSlips[0].nhaCungCap).toBe('TRƯỜNG CÀ MAU');
    expect(extracted.contractSlips[0].soHd).toBe('01');
    expect(extracted.contractSlips[0].phuongTienLoai).toBe('XE');
    expect(extracted.outsideOrNoContractSlips).toHaveLength(1);

    const group = makeGroup({
      groupId: 'g-tcm',
      supplier: 'TRƯỜNG CÀ MAU',
      supplierNorm: 'truong ca mau',
      contractNo: '01/TD',
      contractNoNorm: '1',
      totalContractKg: 120000,
      totalDeposit: 20000000,
      existingDeductedDeposit: 20000000,
      existingReceivedKg: 120000,
      rows: [
        {
          rowNumber: 30,
          kcs: 'KHA',
          signDateIso: '2026-12-01',
          contractNo: '01/TD',
          priceType: 'CỐ ĐỊNH',
          supplier: 'TRƯỜNG CÀ MAU',
          riceCategory: 'LÚA TƯƠI',
          variety: 'ST24 VT',
          expectedDateIso: '2026-12-15',
          contractKg: 120000,
          unitPrice: 9200,
          depositTotal: 20000000,
          existingDeductedDeposit: 20000000,
          existingDeductDateIso: '2026-12-15',
          existingVehicles: 'LÚA XE 69C-12345',
          existingReceivedKg: 120000,
          existingRemainingKg: 0,
          status: 'ĐANG NHẬN',
          note: '',
        },
      ],
    });

    const report = buildReconcileReport(extracted, [group]);
    expect(report.items).toHaveLength(1);
    expect(report.items[0].supplier).toBe('TRƯỜNG CÀ MAU');
    expect(report.items[0].kgMatched).toBe(true);
    expect(report.items[0].vehicleMatched).toBe(true);
    expect(report.items[0].depositMatched).toBe(true);
  });

  it('báo lỗi khi File Lúa có 5 phương tiện xe nhưng File Hợp Đồng chỉ ghi 4 phương tiện', () => {
    const wb = XLSX.utils.book_new();
    const sheetData = [
      ['SỐ HĐ', 'NGÀY CÂN', 'NHÂN VIÊN THU MUA', 'KHÁCH HÀNG', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'SỐ LƯỢNG', 'GIÁ', 'THÀNH TIỀN', 'TRỪ TẠM ỨNG', 'TRỪ CỌC', 'TẠM ỨNG'],
      ['01', '15/12/2026', 'KHA', 'TRƯỜNG CÀ MAU', '69H 03570', 'ST24 VT', 'TCM1', 25000, 9200, 230000000, 0, 0, 0],
      ['01', '15/12/2026', 'KHA', 'TRƯỜNG CÀ MAU', '94H 00267', 'ST24 VT', 'TCM2', 25000, 9200, 230000000, 0, 0, 0],
      ['01', '15/12/2026', 'KHA', 'TRƯỜNG CÀ MAU', '94C 02549', 'ST24 VT', 'TCM3', 25000, 9200, 230000000, 0, 0, 0],
      ['01', '15/12/2026', 'KHA', 'TRƯỜNG CÀ MAU', '69H 04552', 'ST24 VT', 'TCM4', 25000, 9200, 230000000, 0, 0, 0],
      ['01', '15/12/2026', 'KHA', 'TRƯỜNG CÀ MAU', '68H 06872', 'ST24 VT', 'TCM5', 20000, 9200, 184000000, 0, 0, 0],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetData), 'LUA TUOI (2)');
    const freshBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const extracted = extractRiceIntakeForDate(freshBuf, null, '2026-12-15');

    const group = makeGroup({
      groupId: 'g-tcm-5',
      supplier: 'TRƯỜNG CÀ MAU',
      supplierNorm: 'truong ca mau',
      contractNo: '01/TD',
      contractNoNorm: '1',
      totalContractKg: 120000,
      totalDeposit: 0,
      existingDeductedDeposit: 0,
      existingReceivedKg: 120000,
      rows: [
        {
          rowNumber: 31,
          kcs: 'KHA',
          signDateIso: '2026-12-01',
          contractNo: '01/TD',
          priceType: 'CỐ ĐỊNH',
          supplier: 'TRƯỜNG CÀ MAU',
          riceCategory: 'LÚA TƯƠI',
          variety: 'ST24 VT',
          expectedDateIso: '2026-12-15',
          contractKg: 120000,
          unitPrice: 9200,
          depositTotal: 0,
          existingDeductedDeposit: 0,
          existingDeductDateIso: '2026-12-15',
          existingVehicles: '69H 03570\n94H 00267\n94C 02549\n69H 04552',
          existingReceivedKg: 120000,
          existingRemainingKg: 0,
          status: 'ĐANG NHẬN',
          note: '',
        },
      ],
    });

    const report = buildReconcileReport(extracted, [group]);
    expect(report.items).toHaveLength(1);
    const item = report.items[0];
    expect(item.vehicleMatched).toBe(false);
    expect(item.missingVehicles).toEqual(['68H 06872']);
    expect(item.vehicleNote).toContain('File Lúa: 5 PT, File HĐ: 4 PT');
    expect(item.overallStatus).toBe('mismatch');
  });
});
