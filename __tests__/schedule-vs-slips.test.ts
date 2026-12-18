import { describe, expect, it } from 'vitest';
import type { ScannedScheduleRow } from '../lib/lich-hop-dong/scan-image';
import { reconcileScheduleWithSlips } from '../lib/contract-deduction/schedule-vs-slips';
import type { RiceExtractionResult, RiceSlipCandidate } from '../lib/contract-deduction/types';

function makeScheduleRow(overrides: Partial<ScannedScheduleRow> = {}): ScannedScheduleRow {
  return {
    kcs: 'NHƠN',
    supplier: 'DÂN MỘC HÓA',
    contractNo: '02',
    season: 'Vụ Thu Đông',
    riceType: 'LÚA TƯƠI OM18',
    quantityKg: 140000,
    pricePerKg: 7600,
    location: 'N2 BÌNH HÒA',
    note: '',
    receiveVehicle: '1. PHƯƠNG GẤM\n2. NGUYÊN NGUYÊN 15',
    ...overrides,
  };
}

function makeSlip(overrides: Partial<RiceSlipCandidate> = {}): RiceSlipCandidate {
  return {
    id: 's1',
    source: 'fresh',
    rowNumber: 100,
    soHd: '02',
    ngayCanIso: '2026-12-18',
    ngayCanDmy: '18/12/2026',
    nhanVienThuMua: 'NHƠN',
    nhaCungCap: 'DÂN MỘC HÓA',
    phuongTien: 'PHƯƠNG GẤM',
    phuongTienLoai: 'GHE',
    loaiLua: 'OM18',
    soLuongKg: 140000,
    truCoc: 30000000,
    tamUng: 0,
    nganHang: '',
    ghiChu: '',
    ...overrides,
  };
}

function makeExtraction(
  contractSlips: RiceSlipCandidate[],
  outsideOrNoContractSlips: RiceSlipCandidate[] = []
): RiceExtractionResult {
  return {
    targetDateIso: '2026-12-18',
    availableDates: ['2026-12-18'],
    freshRowsTotal: contractSlips.length + outsideOrNoContractSlips.length,
    dryRowsTotal: 0,
    contractSlips,
    outsideOrNoContractSlips,
    warnings: [],
  };
}

describe('reconcileScheduleWithSlips', () => {
  it('bỏ qua dòng CHỐT LÚA/trống NCC, gộp nhiều dòng cùng NCC (TRƯỜNG CÀ MAU) và khớp luôn phiếu 00', () => {
    const schedule: ScannedScheduleRow[] = [
      makeScheduleRow({ supplier: 'SẼ TÂN HƯNG', contractNo: '01', riceType: 'LÚA KHÔ OM18', quantityKg: 150000 }),
      makeScheduleRow({ supplier: 'HẠ TÂN PHƯỚC', contractNo: '0', riceType: 'LÚA TƯƠI 5451', quantityKg: 280000 }),
      makeScheduleRow({ supplier: 'TRƯỜNG CÀ MAU', contractNo: '01', riceType: 'LÚA TƯƠI ST24 VT', quantityKg: 75000, note: 'LÚA XE' }),
      makeScheduleRow({ supplier: 'TRƯỜNG CÀ MAU', contractNo: '01', riceType: 'LÚA TƯƠI ST24 ORGRIC', quantityKg: 25000, note: 'LÚA XE' }),
      makeScheduleRow({ kcs: 'THUẬN', supplier: '', contractNo: '', riceType: '', quantityKg: 0, note: 'CHỐT LÚA' }),
      makeScheduleRow({ kcs: 'NHÂN', supplier: 'CHỐT LÚA', contractNo: '', riceType: '', quantityKg: 0, note: 'CHỐT LÚA' }),
    ];

    const extraction = makeExtraction(
      [
        makeSlip({ id: 's-sth', source: 'dry', rowNumber: 50, soHd: '01', nhaCungCap: 'SẼ TÂN HƯNG', soLuongKg: 148000 }),
        makeSlip({ id: 's-tcm-1', source: 'fresh', rowNumber: 51, soHd: '01', nhaCungCap: 'TRƯỜNG CÀ MAU', phuongTien: '69H-12345', phuongTienLoai: 'XE', soLuongKg: 52000 }),
        makeSlip({ id: 's-tcm-2', source: 'fresh', rowNumber: 52, soHd: '01', nhaCungCap: 'TRƯỜNG CÀ MAU', phuongTien: '69H-67890', phuongTienLoai: 'XE', soLuongKg: 48000 }),
      ],
      [
        makeSlip({ id: 's-htp', source: 'fresh', rowNumber: 53, soHd: '00', nhaCungCap: 'HẠ TÂN PHƯỚC', phuongTien: 'NGUYÊN NGUYÊN 08', soLuongKg: 279000, truCoc: 0 }),
      ]
    );

    const res = reconcileScheduleWithSlips(schedule, extraction, '2026-12-18');
    expect(res.summary.totalPlanned).toBe(3); // CHỐT LÚA bị loại, 2 dòng TRƯỜNG CÀ MAU gộp còn 1
    expect(res.summary.matchedCount).toBe(3);
    expect(res.summary.missingCount).toBe(0);
    expect(res.summary.unscheduledCount).toBe(0);

    const tcm = res.items.find((i) => i.supplier === 'TRƯỜNG CÀ MAU');
    expect(tcm?.schedule?.plannedKg).toBe(100000);
    expect(tcm?.actual?.actualKg).toBe(100000);
    expect(tcm?.actual?.slipCount).toBe(2);

    const htp = res.items.find((i) => i.supplier === 'HẠ TÂN PHƯỚC');
    expect(htp?.kind).toBe('matched');
    expect(htp?.actual?.contractNos).toEqual(['00']);
  });

  it('cảnh báo missing_slip khi có lịch nhưng chưa nhập File Lúa và unscheduled_slip khi phiếu 00/HĐ không có trong lịch', () => {
    const schedule: ScannedScheduleRow[] = [
      makeScheduleRow({ supplier: 'NGHĨA MỘC HÓA', contractNo: '01', riceType: 'LÚA TƯƠI OM18', quantityKg: 180000 }),
    ];

    const extraction = makeExtraction(
      [],
      [
        makeSlip({ id: 's-extra', source: 'fresh', rowNumber: 90, soHd: '00', nhaCungCap: 'KHÉO DINH BÀ', soLuongKg: 130000, truCoc: 0 }),
      ]
    );

    const res = reconcileScheduleWithSlips(schedule, extraction, '2026-12-18');
    expect(res.summary.missingCount).toBe(1);
    expect(res.summary.unscheduledCount).toBe(1);
    expect(res.items[0].kind).toBe('missing_slip');
    expect(res.items[0].supplier).toBe('NGHĨA MỘC HÓA');
    expect(res.items[1].kind).toBe('unscheduled_slip');
    expect(res.items[1].supplier).toBe('KHÉO DINH BÀ');
    expect(res.items[0].ackKey).not.toBe(res.items[1].ackKey);
  });

  it('phát hiện lệch file Tươi/Khô khi ảnh ghi Lúa Khô nhưng phiếu nhập nhầm vào File Lúa Tươi', () => {
    const schedule: ScannedScheduleRow[] = [
      makeScheduleRow({ supplier: 'SẼ TÂN HƯNG', contractNo: '01', riceType: 'LÚA KHÔ OM18', quantityKg: 150000 }),
    ];

    const extraction = makeExtraction([
      makeSlip({ id: 's-wrong-cat', source: 'fresh', rowNumber: 120, soHd: '01', nhaCungCap: 'SẼ TÂN HƯNG', soLuongKg: 150000 }),
    ]);

    const res = reconcileScheduleWithSlips(schedule, extraction, '2026-12-18');
    expect(res.summary.categoryMismatchCount).toBe(1);
    expect(res.summary.missingCount).toBe(0);
    expect(res.items[0].kind).toBe('category_mismatch');
    expect(res.items[0].message).toContain('Lúa Khô');
    expect(res.items[0].message).toContain('Lúa Tươi');
  });
});
