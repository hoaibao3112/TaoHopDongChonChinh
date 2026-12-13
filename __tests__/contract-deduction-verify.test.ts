import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { applyContractDeductionPatchesToWorkbook } from '../lib/contract-deduction/excel-patcher';
import {
  measurePatchedDateTotals,
  reconcileDayTotals,
  verifyPatchedWorkbook,
} from '../lib/contract-deduction/verify-patched';
import type {
  CellPatchInstruction,
  ContractGroup,
  DeductionProposal,
  RiceSlipCandidate,
} from '../lib/contract-deduction/types';

async function buildSampleContractBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('CHI TIẾT HĐ 2026');

  ws.addRow(['BẢNG THEO DÕI HỢP ĐỒNG 2026']); // row 1
  // row 2: headers matching contract-parser.ts
  ws.addRow([
    'KCS KÝ HĐ',
    'NGÀY KÝ',
    'SỐ HĐ',
    'LOẠI HỢP ĐỒNG (GIÁ)',
    'NHÀ CUNG CẤP',
    'LOẠI HỢP ĐỒNG (LÚA)',
    'LOẠI LÚA',
    'NGÀY NHẬN HÀNG DỰ KIẾN',
    'SỐ LƯỢNG HĐ KG',
    'ĐƠN GIÁ',
    'CỌC/KG',
    'THÀNH TIỀN',
    'GHI CHÚ GIÁ',
    'TIỀN CỌC',
    'CHUYỂN KHOẢN',
    'NGÀY CK',
    'TRỪ CỌC',
    'NGÀY TRỪ CỌC',
    'PHƯƠNG TIỆN',
    'CÒN LẠI CỌC',
    'SỐ LƯỢNG THỰC TẾ NHẬN',
    'SỐ LƯỢNG CÒN LẠI',
    'TRẠNG THÁI',
    'GHI CHÚ',
  ]);

  // row 3: contract row to patch
  ws.addRow([
    'ĐẠT',
    new Date('2026-12-01T00:00:00Z'),
    '01/HT',
    'CHỐT GIÁ',
    'THÊM VĨNH ĐẠI',
    'LÚA TƯƠI',
    'OM18',
    new Date('2026-12-11T00:00:00Z'),
    100000,
    5500,
    '',
    '',
    '',
    25000000,
    '',
    '',
    0,
    '',
    '',
    25000000,
    0,
    100000,
    'MỚI',
    '',
  ]);

  // row 4: untouched contract row
  ws.addRow([
    'NHÂN',
    new Date('2026-12-01T00:00:00Z'),
    '02/HT',
    'CHỐT GIÁ',
    'NGUYỄN VĂN A',
    'LÚA KHÔ',
    'ĐÀI THƠM 8',
    new Date('2026-12-15T00:00:00Z'),
    80000,
    6000,
    '',
    '',
    '',
    20000000,
    '',
    '',
    5000000,
    new Date('2026-12-05T00:00:00Z'),
    'GHE A1',
    15000000,
    20000,
    60000,
    'ĐANG NHẬN',
    '',
  ]);

  const ab = await wb.xlsx.writeBuffer();
  return Buffer.from(ab);
}

describe('Phase 4: Xác minh file sau khi vá (verifyPatchedWorkbook)', () => {
  it('vá đúng dòng, đúng kg/cọc, đúng phương tiện & giữ nguyên dòng khác -> ok: true', async () => {
    const origBuf = await buildSampleContractBuffer();
    const instructions: CellPatchInstruction[] = [
      {
        rowNumber: 3,
        addedKg: 50000,
        addedDeposit: 12500000,
        deductDateIso: '2026-12-11',
        appendVehiclesText: 'NGUYEN NGUYEN 02',
        contractKgForRemainingCache: 100000,
        newStatus: 'ĐANG NHẬN',
      },
    ];

    const patchedBytes = applyContractDeductionPatchesToWorkbook(
      origBuf,
      'CHI TIẾT HĐ 2026',
      instructions
    );

    const res = verifyPatchedWorkbook(
      origBuf,
      patchedBytes,
      'CHI TIẾT HĐ 2026',
      instructions
    );

    expect(res.errors).toEqual([]);
    expect(res.ok).toBe(true);
    expect(res.totalActualAddedKg).toBe(50000);
    expect(res.totalActualAddedDeposit).toBe(12500000);
  });

  it('cố tình làm lệch 1 ô trên file đã xuất (hoặc sửa nhầm dòng khác) -> phát hiện lỗi ngay', async () => {
    const origBuf = await buildSampleContractBuffer();
    const instructions: CellPatchInstruction[] = [
      {
        rowNumber: 3,
        addedKg: 50000,
        addedDeposit: 12500000,
        deductDateIso: '2026-12-11',
        appendVehiclesText: 'NGUYEN NGUYEN 02',
        contractKgForRemainingCache: 100000,
        newStatus: 'ĐANG NHẬN',
      },
    ];

    const patchedBytes = applyContractDeductionPatchesToWorkbook(
      origBuf,
      'CHI TIẾT HĐ 2026',
      instructions
    );

    // Cố tình sửa nhầm thêm 1000kg ở dòng 4 (dòng không nằm trong instructions)
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(patchedBytes) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('CHI TIẾT HĐ 2026')!;
    ws.getRow(4).getCell(21).value = 21000; // cũ là 20000
    const tamperedBuf = Buffer.from(await wb.xlsx.writeBuffer());

    const res = verifyPatchedWorkbook(
      origBuf,
      tamperedBuf,
      'CHI TIẾT HĐ 2026',
      instructions
    );

    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.rowNumber === 4 && e.field.includes('kg'))).toBe(true);
    expect(res.errors.some((e) => e.rowNumber === 0 && e.field.includes('Tổng tăng kg'))).toBe(true);
  });

  it('đối chiếu tổng ngày (reconcileDayTotals & measurePatchedDateTotals): khớp 100% khi đủ cả 2 file lúa và báo lệch khi thiếu 1 phiếu', async () => {
    const origBuf = await buildSampleContractBuffer();
    const instructions: CellPatchInstruction[] = [
      {
        rowNumber: 3,
        addedKg: 50000,
        addedDeposit: 12500000,
        deductDateIso: '2026-12-11',
        appendVehiclesText: 'GHE 1\nGHE 2',
        contractKgForRemainingCache: 100000,
        newStatus: 'ĐANG NHẬN',
      },
    ];
    const patchedBytes = applyContractDeductionPatchesToWorkbook(
      origBuf,
      'CHI TIẾT HĐ 2026',
      instructions
    );

    const actualOnDate = measurePatchedDateTotals(patchedBytes, '2026-12-11');
    expect(actualOnDate).toEqual({ totalKg: 50000, totalDeposit: 12500000 });

    const slips: RiceSlipCandidate[] = [
      {
        id: 's1',
        source: 'fresh',
        rowNumber: 1,
        soHd: '01',
        ngayCanIso: '2026-12-11',
        ngayCanDmy: '11/12/2026',
        nhanVienThuMua: '',
        nhaCungCap: 'THÊM VĨNH ĐẠI',
        phuongTien: 'GHE 1',
        phuongTienLoai: 'GHE',
        loaiLua: 'OM18',
        soLuongKg: 30000,
        truCoc: 7500000,
        tamUng: 0,
        nganHang: '',
        ghiChu: '',
      },
      {
        id: 's2',
        source: 'dry',
        rowNumber: 2,
        soHd: '01',
        ngayCanIso: '2026-12-11',
        ngayCanDmy: '11/12/2026',
        nhanVienThuMua: '',
        nhaCungCap: 'THÊM VĨNH ĐẠI',
        phuongTien: 'GHE 2',
        phuongTienLoai: 'GHE',
        loaiLua: 'OM18',
        soLuongKg: 20000,
        truCoc: 5000000,
        tamUng: 0,
        nganHang: '',
        ghiChu: '',
      },
    ];

    const groups: ContractGroup[] = [];
    const matchedProposal = {
      id: 'p1',
      source: 'fresh' as const,
      supplierFromRice: 'THÊM VĨNH ĐẠI',
      contractNoFromRice: '01',
      riceVarietyFromRice: 'OM18',
      targetDateIso: '2026-12-11',
      slips,
      totalAddedKg: 50000,
      totalAddedDeposit: 12500000,
      vehiclesText: 'GHE 1\nGHE 2',
      matchedGroupId: 'g1',
      matchConfidence: 'exact' as const,
      matchNote: '',
      targetRowNumber: 3,
      isEarlyDelivery: false,
      earlyReasons: [],
      rowStates: [],
      possibleDuplicateWarning: '',
      deductionState: 'none' as const,
      skip: false,
    } satisfies DeductionProposal;

    const okRec = reconcileDayTotals({
      targetDateIso: '2026-12-11',
      riceContractSlips: slips,
      contractGroups: groups,
      proposals: [matchedProposal],
    });
    expect(okRec.isMatched).toBe(true);
    expect(okRec.diffKg).toBe(0);
    expect(okRec.diffDeposit).toBe(0);

    const skippedRec = reconcileDayTotals({
      targetDateIso: '2026-12-11',
      riceContractSlips: slips,
      contractGroups: groups,
      proposals: [{ ...matchedProposal, skip: true }],
    });
    expect(skippedRec.isMatched).toBe(false);
    expect(skippedRec.diffKg).toBe(-50000);
    expect(skippedRec.missingItems).toHaveLength(1);
  });
});
