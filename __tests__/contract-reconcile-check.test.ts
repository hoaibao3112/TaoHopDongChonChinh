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

  it('không lấy lũy kế ngày trước để báo Đạt khi ngày hôm qua chưa trừ cọc/lượng', () => {
    const rice: RiceExtractionResult = {
      targetDateIso: '2026-12-16',
      availableDates: ['2026-12-16'],
      freshRowsTotal: 0,
      dryRowsTotal: 2,
      outsideOrNoContractSlips: [],
      warnings: [],
      contractSlips: [
        {
          id: 's-sth-1',
          source: 'dry',
          rowNumber: 10,
          soHd: '01',
          ngayCanIso: '2026-12-16',
          ngayCanDmy: '16/12/2026',
          nhanVienThuMua: 'KHÁNH',
          nhaCungCap: 'SẼ TÂN HƯNG',
          phuongTien: 'GHE NHÂN',
          phuongTienLoai: 'GHE',
          loaiLua: 'OM18',
          soLuongKg: 60000,
          truCoc: 8000000,
          tamUng: 0,
          nganHang: '',
          ghiChu: '',
        },
        {
          id: 's-sth-2',
          source: 'dry',
          rowNumber: 11,
          soHd: '01',
          ngayCanIso: '2026-12-16',
          ngayCanDmy: '16/12/2026',
          nhanVienThuMua: 'KHÁNH',
          nhaCungCap: 'SẼ TÂN HƯNG',
          phuongTien: 'GHE TUYẾT',
          phuongTienLoai: 'GHE',
          loaiLua: 'OM18',
          soLuongKg: 62485,
          truCoc: 8000000,
          tamUng: 0,
          nganHang: '',
          ghiChu: '',
        },
      ],
    };

    const group = makeGroup({
      groupId: 'g-sth',
      supplier: 'SẼ TÂN HƯNG',
      supplierNorm: 'se tan hung',
      contractNo: '01/HT',
      contractNoNorm: '1',
      signDateIso: '2026-12-11',
      riceCategory: 'LÚA KHÔ',
      totalContractKg: 720000,
      totalDeposit: 100000000,
      existingDeductedDeposit: 48000000,
      existingReceivedKg: 328427,
      rows: [
        {
          rowNumber: 2263,
          kcs: 'KHÁNH',
          signDateIso: '2026-12-11',
          contractNo: '01/HT',
          priceType: 'CỐ ĐỊNH',
          supplier: 'SẼ TÂN HƯNG',
          riceCategory: 'LÚA KHÔ',
          variety: 'OM18',
          expectedDateIso: '2026-12-15',
          contractKg: 120000,
          unitPrice: 8550,
          depositTotal: 20000000,
          existingDeductedDeposit: 48000000,
          existingDeductDateIso: '2026-12-15', // Ngày hôm kia chứ không phải 16/12
          existingVehicles: 'SALAN ĐỒNG, NGUYÊN NGUYÊN 08',
          existingReceivedKg: 328427,
          existingRemainingKg: 391573,
          status: 'ĐANG NHẬN',
          note: '',
        },
      ],
    });

    const report = buildReconcileReport(rice, [group]);
    expect(report.items).toHaveLength(1);
    const item = report.items[0];
    expect(item.contractMatched).toBe(true);
    expect(item.matchedSignDateIso).toBe('2026-12-11');
    expect(item.kgMatched).toBe(false);
    expect(item.vehicleMatched).toBe(false);
    expect(item.depositMatched).toBe(false);
    expect(item.kgNote).toContain('Chưa trừ ngày 16/12/2026');
    expect(item.kgNote).toContain('11/12/2026');
    expect(item.depositNote).toContain('Chưa trừ cọc');
    expect(item.overallStatus).toBe('mismatch');
  });

  it('báo rõ ngày ký HĐ và điểm sai khi File Lúa ghi nhầm số HĐ cũ (01/HT) thay vì HĐ đang trừ/đang mở (03/TĐ)', () => {
    const rice: RiceExtractionResult = {
      targetDateIso: '2026-12-16',
      availableDates: ['2026-12-16'],
      freshRowsTotal: 1,
      dryRowsTotal: 0,
      outsideOrNoContractSlips: [],
      warnings: [],
      contractSlips: [
        {
          id: 's-tvd-1',
          source: 'fresh',
          rowNumber: 15,
          soHd: '01',
          ngayCanIso: '2026-12-16',
          ngayCanDmy: '16/12/2026',
          nhanVienThuMua: 'ĐẠT',
          nhaCungCap: 'THÊM VĨNH ĐẠI',
          phuongTien: 'NGUYÊN NGUYÊN 04',
          phuongTienLoai: 'GHE',
          loaiLua: 'OM18',
          soLuongKg: 167347,
          truCoc: 30000000,
          tamUng: 0,
          nganHang: '',
          ghiChu: '',
        },
      ],
    };

    const closedOld = makeGroup({
      groupId: 'g-tvd-old',
      supplier: 'THÊM VĨNH ĐẠI',
      supplierNorm: 'them vinh dai',
      contractNo: '01/HT',
      contractNoNorm: '1',
      signDateIso: '2026-07-20',
      riceCategory: 'LÚA TƯƠI',
      isFullyClosed: true,
      rows: [
        {
          rowNumber: 1285,
          kcs: 'ĐẠT',
          signDateIso: '2026-07-20',
          contractNo: '01/HT',
          priceType: 'CỐ ĐỊNH',
          supplier: 'THÊM VĨNH ĐẠI',
          riceCategory: 'LÚA TƯƠI',
          variety: 'OM18',
          expectedDateIso: '2026-08-05',
          contractKg: 600000,
          unitPrice: 7000,
          depositTotal: 180000000,
          existingDeductedDeposit: 180000000,
          existingDeductDateIso: '2026-08-09',
          existingVehicles: 'GHE TẤN',
          existingReceivedKg: 595309,
          existingRemainingKg: 4691,
          status: 'HẾT HĐ',
          note: '',
        },
      ],
    });

    const activeNew = makeGroup({
      groupId: 'g-tvd-new',
      supplier: 'THÊM VĨNH ĐẠI',
      supplierNorm: 'them vinh dai',
      contractNo: '03/TĐ',
      contractNoNorm: '3',
      signDateIso: '2026-12-02',
      riceCategory: 'LÚA TƯƠI',
      isFullyClosed: false,
      rows: [
        {
          rowNumber: 2127,
          kcs: 'ĐẠT',
          signDateIso: '2026-12-02',
          contractNo: '03/TĐ',
          priceType: 'CỐ ĐỊNH',
          supplier: 'THÊM VĨNH ĐẠI',
          riceCategory: 'LÚA TƯƠI',
          variety: 'OM18',
          expectedDateIso: '2026-12-16',
          contractKg: 170000,
          unitPrice: 7200,
          depositTotal: 30000000,
          existingDeductedDeposit: 30000000,
          existingDeductDateIso: '2026-12-16',
          existingVehicles: 'NGUYÊN NGUYÊN 04',
          existingReceivedKg: 167347,
          existingRemainingKg: 2653,
          status: 'ĐANG NHẬN',
          note: '',
        },
      ],
    });

    const report = buildReconcileReport(rice, [closedOld, activeNew]);
    expect(report.items).toHaveLength(1);
    const item = report.items[0];
    expect(item.matchedGroup?.contractNo).toBe('03/TĐ');
    expect(item.matchedSignDateIso).toBe('2026-12-02');
    expect(item.contractMatched).toBe(false);
    expect(item.contractNote).toContain('File Lúa điền nhầm Số HĐ "01"');
    expect(item.contractNote).toContain('03/TĐ');
    expect(item.contractNote).toContain('02/12/2026');
    expect(item.contractNote).toContain('dòng 15');
    expect(item.kgMatched).toBe(true);
    expect(item.vehicleMatched).toBe(true);
    expect(item.depositMatched).toBe(true);
    expect(item.overallStatus).toBe('mismatch');
  });

  it('hỗ trợ HĐ ghép "01+02" (DÂN MỘC HÓA): khớp đủ khi chia 2 HĐ hoặc dồn 1 HĐ, và báo rõ phần dư chưa trừ sang HĐ còn lại', () => {
    const rice: RiceExtractionResult = {
      targetDateIso: '2026-12-17',
      availableDates: ['2026-12-17'],
      freshRowsTotal: 1,
      dryRowsTotal: 0,
      outsideOrNoContractSlips: [],
      warnings: [],
      contractSlips: [
        {
          id: 's-dmh-1',
          source: 'fresh',
          rowNumber: 3133,
          soHd: '01+02',
          ngayCanIso: '2026-12-17',
          ngayCanDmy: '17/12/2026',
          nhanVienThuMua: 'ĐẠT',
          nhaCungCap: 'DÂN MỘC HÓA',
          phuongTien: 'NGUYÊN NGUYÊN 10',
          phuongTienLoai: 'GHE',
          loaiLua: 'OM18',
          soLuongKg: 128732,
          truCoc: 39000000,
          tamUng: 0,
          nganHang: '',
          ghiChu: '',
        },
      ],
    };

    const g1Full = makeGroup({
      groupId: 'g-dmh-1',
      supplier: 'DÂN MỘC HÓA',
      supplierNorm: 'dan moc hoa',
      contractNo: '01/TĐ',
      contractNoNorm: '1',
      signDateIso: '2026-12-04',
      riceCategory: 'LÚA TƯƠI',
      totalContractKg: 115000,
      totalDeposit: 34000000,
      existingDeductedDeposit: 3000000,
      existingReceivedKg: 8732,
      isFullyClosed: false,
      rows: [
        {
          rowNumber: 2167,
          kcs: 'ĐẠT',
          signDateIso: '2026-12-04',
          contractNo: '01/TĐ',
          priceType: 'CỐ ĐỊNH',
          supplier: 'DÂN MỘC HÓA',
          riceCategory: 'LÚA TƯƠI',
          variety: 'OM18',
          expectedDateIso: '2026-12-17',
          contractKg: 85000,
          unitPrice: 7600,
          depositTotal: 25130435,
          existingDeductedDeposit: 3000000,
          existingDeductDateIso: '2026-12-17',
          existingVehicles: 'NGUYÊN NGUYÊN 10',
          existingReceivedKg: 8732,
          existingRemainingKg: 76268,
          status: 'ĐANG NHẬN',
          note: '',
        },
      ],
    });

    const g2Full = makeGroup({
      groupId: 'g-dmh-2',
      supplier: 'DÂN MỘC HÓA',
      supplierNorm: 'dan moc hoa',
      contractNo: '02/TĐ',
      contractNoNorm: '2',
      signDateIso: '2026-12-05',
      riceCategory: 'LÚA TƯƠI',
      totalContractKg: 120000,
      totalDeposit: 36000000,
      existingDeductedDeposit: 36000000,
      existingReceivedKg: 120000,
      isFullyClosed: true,
      rows: [
        {
          rowNumber: 2183,
          kcs: 'ĐẠT',
          signDateIso: '2026-12-05',
          contractNo: '02/TĐ',
          priceType: 'CỐ ĐỊNH',
          supplier: 'DÂN MỘC HÓA',
          riceCategory: 'LÚA TƯƠI',
          variety: 'OM18',
          expectedDateIso: '2026-12-17',
          contractKg: 120000,
          unitPrice: 7600,
          depositTotal: 36000000,
          existingDeductedDeposit: 36000000,
          existingDeductDateIso: '2026-12-17',
          existingVehicles: 'NGUYÊN NGUYÊN 10',
          existingReceivedKg: 120000,
          existingRemainingKg: 0,
          status: 'HẾT HĐ',
          note: '',
        },
      ],
    });

    // TH1: Đã trừ 02/TĐ (120.000 kg / 36tr) + 01/TĐ (8.732 kg / 3tr) -> khớp 100%, không báo unmatched
    const repBoth = buildReconcileReport(rice, [g1Full, g2Full]);
    expect(repBoth.items).toHaveLength(1);
    expect(repBoth.items[0].contractMatched).toBe(true);
    expect(repBoth.items[0].kgMatched).toBe(true);
    expect(repBoth.items[0].vehicleMatched).toBe(true);
    expect(repBoth.items[0].depositMatched).toBe(true);
    expect(repBoth.items[0].matchedGroups).toHaveLength(2);
    expect(repBoth.unmatchedContractDeductions).toHaveLength(0);

    // TH2: Chỉ trừ 02/TĐ (120.000 kg / 36tr), còn 01/TĐ chưa trừ (0 kg / 0 đ) -> KHÔNG báo lỗi sai số HĐ 01+02, chỉ rõ 8.732 kg / 3tr chưa trừ sang 01/TĐ
    const g1Empty = makeGroup({
      ...g1Full,
      existingDeductedDeposit: 0,
      existingReceivedKg: 0,
      rows: [
        {
          ...g1Full.rows[0],
          existingDeductedDeposit: 0,
          existingDeductDateIso: '',
          existingVehicles: '',
          existingReceivedKg: 0,
          existingRemainingKg: 85000,
          status: 'MỚI',
        },
      ],
    });
    const repPartial = buildReconcileReport(rice, [g1Empty, g2Full]);
    expect(repPartial.items).toHaveLength(1);
    expect(repPartial.items[0].contractMatched).toBe(true);
    expect(repPartial.items[0].contractNote).toContain('01/TĐ');
    expect(repPartial.items[0].contractNote).toContain('02/TĐ');
    expect(repPartial.items[0].kgMatched).toBe(false);
    expect(repPartial.items[0].kgNote).toContain('01/TĐ');
    expect(repPartial.items[0].depositMatched).toBe(false);
    expect(repPartial.items[0].depositNote).toContain('01/TĐ');
    expect(repPartial.items[0].vehicleMatched).toBe(true);
  });
});
