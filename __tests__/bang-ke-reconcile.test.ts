import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import * as XLSX from 'xlsx';
import { SESSION_COOKIE_NAME, signSessionToken } from '@/lib/auth';
import { ScannedBangKeData } from '@/lib/bang-ke/audit';
import {
  buildReconcileReportWorkbookBuffer,
  computeVehicleSimilarity,
  formatReconcileCopyText,
  normalizeVehicleKey,
  parseFreshRiceSheetForReconcile,
  parseRecoveryEvaluation,
  reconcileBangKeBatchWithFreshRice,
  ReconcileVoucherInput,
} from '@/lib/rice-audit/bang-ke-reconcile';
import { POST as scanPost } from '@/app/api/doi-chieu-phieu-lua/scan/route';
import { GET as sampleGet, POST as samplePost } from '@/app/api/doi-chieu-phieu-lua/sample/route';

const REAL_FRESH_PATH = path.join(
  process.cwd(),
  'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx'
);
const HAS_REAL_FRESH = fs.existsSync(REAL_FRESH_PATH);

function makeSyntheticWorkbookBuffer(dataRows: (string | number)[][]): Uint8Array {
  const wb = XLSX.utils.book_new();
  const headers = [
    'SỐ HĐ',
    'NGÀY CÂN',
    'NHÂN VIÊN THU MUA',
    'KHÁCH HÀNG',
    'PHƯƠNG TIỆN',
    'LOẠI LÚA',
    'MÃ LÔ',
    'SỐ LƯỢNG (KG)',
    'GIÁ HẾT PHÍ',
    'SANG LÚA',
    'THÀNH TIỀN LỌT LÒNG PHƯƠNG TIỆN',
    'TRỪ CỌC (VNĐ)',
    'TẠM ỨNG (VNĐ)',
    'THANH TOÁN (VNĐ)',
    'NGÂN HÀNG',
    'NGÀY THANH TOÁN',
    ...Array.from({ length: 20 }, () => ''),
    'MÃ LAU',
    'KCS ĐÁNH GIÁ (MẤT %)',
    'KCS ĐÁNH GIÁ TỔNG THU (KG)',
    'KCS ĐÁNH GIÁ ĐẦU GẠO (KG)',
    'ĐỊA ĐIỂM CÂN',
  ];

  const sheetRows: (string | number)[][] = [
    ['', 'TỔNG HỢP NHẬP LÚA TƯƠI NĂM 2026'],
    [],
    headers,
    ...dataRows,
  ];
  const ws = XLSX.utils.aoa_to_sheet(sheetRows);

  // Gắn công thức thật cho K (=H*I+J) và N (=K-L-M) giống file Excel sản xuất
  dataRows.forEach((_, idx) => {
    const r = idx + 4;
    if (ws[`K${r}`]) ws[`K${r}`].f = `H${r}*I${r}+J${r}`;
    if (ws[`N${r}`]) ws[`N${r}`].f = `K${r}-L${r}-M${r}`;
  });

  XLSX.utils.book_append_sheet(wb, ws, 'LUA TUOI (2)');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Uint8Array;
}

function makeVoucher(
  id: string,
  overrides: Partial<ScannedBangKeData> = {}
): ReconcileVoucherInput {
  const base: ScannedBangKeData = {
    kcsName: 'KHÁNH',
    dateDisplay: '20/12/2026',
    sellerName: 'SANG THẠNH HÓA',
    sellerAddress: 'XÃ THẠNH PHƯỚC, TÂY NINH',
    rows: [
      {
        stt: 1,
        vehicle: 'NGUYÊN NGUYÊN 11',
        riceVariety: 'LT OM18',
        quantityKg: 103659,
        unitPrice: 7100,
        printedAmount: 735978000, // 103659 * 7100 = 735.978.900 -> làm tròn 900đ
      },
    ],
    printedTotalAmount: 735978000,
    depositContractNo: '03',
    depositAmount: 30000000,
    advanceAmount: 750000000,
    bagDeductionAmount: 0,
    printedRemainingAmount: 44021000,
    isAdvanceSurplus: true,
    amountInWords: '',
    recoveryEvaluation: '15% - 13,5 - 8,4kg',
  };
  return {
    id,
    fileName: `${id}.jpg`,
    data: { ...base, ...overrides },
  };
}

describe('bang-ke-reconcile helpers', () => {
  it('parseRecoveryEvaluation đọc đúng đủ dạng đánh giá thu hồi KCS', () => {
    expect(parseRecoveryEvaluation('15% - 13,5 - 8,4kg')).toEqual({
      raw: '15% - 13,5 - 8,4kg',
      lossText: '15',
      lossMin: 15,
      lossMax: 15,
      totalYieldKg: 13.5,
      headRiceKg: 8.4,
    });

    expect(parseRecoveryEvaluation('17% TT 13,2kg 8kg')).toMatchObject({
      lossText: '17',
      totalYieldKg: 13.2,
      headRiceKg: 8,
    });

    expect(parseRecoveryEvaluation('13-14% - 13,5 - 8,6')).toMatchObject({
      lossText: '13-14',
      lossMin: 13,
      lossMax: 14,
      totalYieldKg: 13.5,
      headRiceKg: 8.6,
    });

    expect(parseRecoveryEvaluation('15 - 13,5 - 8,4')).toMatchObject({
      lossText: '15',
      totalYieldKg: 13.5,
      headRiceKg: 8.4,
    });

    expect(parseRecoveryEvaluation('15/13,5/8,5')).toMatchObject({
      lossText: '15',
      totalYieldKg: 13.5,
      headRiceKg: 8.5,
    });

    expect(parseRecoveryEvaluation('13-14/13,5/8,6')).toMatchObject({
      lossText: '13-14',
      totalYieldKg: 13.5,
      headRiceKg: 8.6,
    });
  });

  it('normalizeVehicleKey và computeVehicleSimilarity khớp NN 11 <-> NGUYÊN NGUYÊN 11, Sà lan Đô 46 <-> SALAN ĐÔ và biển số xe', () => {
    expect(normalizeVehicleKey('NN 11')).toBe('NGUYEN NGUYEN 11');
    expect(normalizeVehicleKey('Sà lan NN-11')).toBe('NGUYEN NGUYEN 11');
    expect(computeVehicleSimilarity('NN 11', 'NGUYÊN NGUYÊN 11')).toBe(1);
    expect(computeVehicleSimilarity('NGUYÊN NGUYÊN 11', 'NGUYÊN NGUYÊN 14')).toBeLessThan(0.2);
    expect(computeVehicleSimilarity('69H-00247', '69H 00247')).toBe(1);
    expect(computeVehicleSimilarity('Ghe Đời Tỉa', 'ĐỜI TỈA')).toBe(1);
    expect(computeVehicleSimilarity('Sà lan Đô 46', 'SALAN ĐÔ')).toBe(0.85);
    expect(computeVehicleSimilarity('Ghe Hảo 50', 'GHE HẢO')).toBe(0.85);
  });
});

describe('reconcileBangKeBatchWithFreshRice', () => {
  it('khớp chuẩn 100% phiếu Sang Thạnh Hóa (làm tròn 900đ, Nợ lại cty) và bắt đúng các lỗi thiếu cột / lệch số', () => {
    const fullRow = [
      '03',
      '20/12/2026',
      'KHÁNH',
      'SANG THẠNH HÓA',
      'NGUYÊN NGUYÊN 11',
      'OM18',
      'SATH20122601',
      103659,
      7100,
      0,
      735978900,
      30000000,
      750000000,
      -44021100,
      'CHƯA TT-NỢ LẠI CTY',
      '',
      ...Array.from({ length: 20 }, () => ''),
      103659,
      15,
      13.5,
      8.4,
      'THẠNH PHƯỚC',
    ];

    const buf = makeSyntheticWorkbookBuffer([fullRow]);
    const parsed = parseFreshRiceSheetForReconcile(buf);
    expect(parsed.rows).toHaveLength(1);

    const res = reconcileBangKeBatchWithFreshRice([makeVoucher('v-ok')], parsed.rows);
    expect(res.summary.matchedOkCount).toBe(1);
    expect(res.summary.totalIssues).toBe(0);
    expect(res.vouchers[0].status).toBe('ok');
    expect(res.vouchers[0].bangKeAudit.hasError).toBe(false);
    expect(res.vouchers[0].bangKeAudit.hasRoundingNote).toBe(true);
  });

  it('chấp nhận làm tròn vài trăm đồng (300đ) trên Bảng Kê nhưng báo lỗi khi lệch >= 1.000đ', () => {
    const buf = makeSyntheticWorkbookBuffer([
      [
        '01',
        '20/12/2026',
        'ĐẠT',
        'ÚT BẮC HÒA',
        'SALAN ĐỒNG',
        'OM18',
        'UBH20122601',
        10001,
        7300,
        0,
        73007300,
        0,
        0,
        73007300,
        'CHƯA TT',
        '',
        ...Array.from({ length: 20 }, () => ''),
        10001,
        15,
        13.5,
        8.5,
        'TÂY NINH',
      ],
    ]);
    const { rows } = parseFreshRiceSheetForReconcile(buf);

    // 10001 * 7300 = 73.007.300 -> KCS bỏ 300đ còn 73.007.000 => CHẤP NHẬN
    const roundedOk = makeVoucher('v-300', {
      kcsName: 'ĐẠT',
      sellerName: 'Út Bắc Hòa',
      depositContractNo: '01',
      depositAmount: 0,
      advanceAmount: 0,
      isAdvanceSurplus: false,
      printedTotalAmount: 73007000,
      printedRemainingAmount: 73007000,
      recoveryEvaluation: '15% - 13,5 - 8,5kg',
      rows: [
        {
          stt: 1,
          vehicle: 'SALAN ĐỒNG',
          riceVariety: 'OM18',
          quantityKg: 10001,
          unitPrice: 7300,
          printedAmount: 73007000,
        },
      ],
    });

    const okRes = reconcileBangKeBatchWithFreshRice([roundedOk], rows);
    expect(okRes.vouchers[0].bangKeAudit.hasError).toBe(false);
    expect(okRes.vouchers[0].status).toBe('ok');

    // Lệch 1.300đ -> BÁO ĐỎ bang_ke_error
    const badMath = makeVoucher('v-bad', {
      ...roundedOk.data,
      printedTotalAmount: 73006000,
      printedRemainingAmount: 73006000,
      rows: [{ ...roundedOk.data.rows[0], printedAmount: 73006000 }],
    });
    const badRes = reconcileBangKeBatchWithFreshRice([badMath], rows);
    expect(badRes.vouchers[0].bangKeAudit.hasError).toBe(true);
    expect(badRes.vouchers[0].status).toBe('bang_ke_error');
    expect(
      badRes.vouchers[0].voucherIssues.some((i) => i.code === 'BANG_KE_INTERNAL_ERROR')
    ).toBe(true);
  });

  it('cộng tổng Trừ cọc và Tạm ứng cho nhóm nhiều xe/ghe (nhập dồn dòng 1 hoặc chia đều nhiều dòng)', () => {
    const row1 = [
      '01',
      '20/12/2026',
      'MINH',
      'TRƯỜNG CÀ MAU',
      '69H 00247',
      'ST24 VT',
      'TCM20122601',
      25690,
      9200,
      0,
      236348000,
      78000000,
      200000000,
      -41652000,
      'CHƯA TT',
      '',
      ...Array.from({ length: 20 }, () => ''),
      25690,
      14,
      12.8,
      7.7,
      'CÀ MAU',
    ];
    const row2 = [
      '01',
      '20/12/2026',
      'MINH',
      'TRƯỜNG CÀ MAU',
      '94C 02549',
      'ST24 VT',
      'TCM20122602',
      17970,
      9200,
      0,
      165324000,
      0,
      300000000,
      -134676000,
      'CHƯA TT',
      '',
      ...Array.from({ length: 20 }, () => ''),
      17970,
      14,
      12.8,
      7.7,
      'CÀ MAU',
    ];

    const buf = makeSyntheticWorkbookBuffer([row1, row2]);
    const { rows } = parseFreshRiceSheetForReconcile(buf);

    const multiTruckVoucher = makeVoucher('v-tcm', {
      kcsName: 'MINH',
      sellerName: 'Trường Cà Mau',
      sellerAddress: 'Cà Mau',
      depositContractNo: '01',
      depositAmount: 78000000,
      advanceAmount: 500000000, // 200M + 300M
      printedTotalAmount: 401672000,
      printedRemainingAmount: 176328000,
      isAdvanceSurplus: true,
      recoveryEvaluation: '14% - 12,8 - 7,7kg',
      rows: [
        {
          stt: 1,
          vehicle: '69H-00247',
          riceVariety: 'ST24',
          quantityKg: 25690,
          unitPrice: 9200,
          printedAmount: 236348000,
        },
        {
          stt: 2,
          vehicle: '94C-02549',
          riceVariety: 'ST24',
          quantityKg: 17970,
          unitPrice: 9200,
          printedAmount: 165324000,
        },
      ],
    });

    const res = reconcileBangKeBatchWithFreshRice([multiTruckVoucher], rows);
    expect(res.vouchers[0].status).toBe('ok');
    expect(res.vouchers[0].totals.excelDepositSum).toBe(78000000);
    expect(res.vouchers[0].totals.excelAdvanceSum).toBe(500000000);
  });

  it('cảnh báo đầy đủ: thiếu phiếu, thiếu xe, thiếu cột chưa điền, lệch Số lượng, Trừ cọc, Tạm ứng, Giá, Loại lúa và dòng Excel dư', () => {
    const rowIncomplete = [
      '00', // Lệch Số HĐ so với phiếu ghi HĐ 03
      '20/12/2026',
      'KHÁNH',
      'SANG THẠNH HÓA',
      'NN 11',
      '5451', // Lệch loại lúa (phiếu là OM18)
      '', // Thiếu Mã Lô (G)
      103600, // Lệch 59 kg so với 103.659
      7500, // Lệch giá lớn (phiếu 7100)
      0,
      777000000,
      0, // Quên Trừ cọc 30tr
      700000000, // Sai Tạm ứng (thiếu 50tr)
      77000000,
      '', // Thiếu Ngân hàng (O)
      '',
      ...Array.from({ length: 20 }, () => ''),
      '', // Thiếu Mã lau (AK)
      16, // Lệch AL (phiếu 15%)
      '', // Thiếu AM
      '', // Thiếu AN
      '', // Thiếu AO
    ];
    const rowExtraInExcel = [
      '00',
      '20/12/2026',
      'NHƠN',
      'VŨ TUYÊN BÌNH',
      'NGUYÊN NGUYÊN 20',
      'OM18',
      'VTB20122601',
      167596,
      7100,
      0,
      1189931600,
      0,
      1100000000,
      89931600,
      'CHƯA TT',
      '',
      ...Array.from({ length: 20 }, () => ''),
      167596,
      14,
      13.6,
      8.7,
      'TÂY NINH',
    ];

    const buf = makeSyntheticWorkbookBuffer([rowIncomplete, rowExtraInExcel]);
    const { rows } = parseFreshRiceSheetForReconcile(buf);

    const vMismatch = makeVoucher('v-1');
    const vMissing = makeVoucher('v-missing', {
      sellerName: '=EVIL_FORMULA(A1)', // Test luôn sanitize CWE-1236 khi xuất Excel
      dateDisplay: '20/12/2026',
      depositContractNo: '01',
      depositAmount: 15000000,
      advanceAmount: 0,
      isAdvanceSurplus: false,
      printedTotalAmount: 472001000,
      printedRemainingAmount: 457001000,
      rows: [
        {
          stt: 1,
          vehicle: 'ĐỜI TỈA',
          riceVariety: 'ST24',
          quantityKg: 53943,
          unitPrice: 8750,
          printedAmount: 472001000,
        },
      ],
    });

    const res = reconcileBangKeBatchWithFreshRice([vMismatch, vMissing], rows);

    const codes1 = res.vouchers[0].voucherIssues.map((i) => i.code);
    expect(codes1).toContain('MISSING_REQUIRED_COLUMN');
    expect(codes1).toContain('MISSING_KCS_COLUMN');
    expect(codes1).toContain('QTY_MISMATCH');
    expect(codes1).toContain('DEPOSIT_MISMATCH');
    expect(codes1).toContain('ADVANCE_MISMATCH');
    expect(codes1).toContain('CONTRACT_NO_MISMATCH');
    expect(codes1).toContain('PRICE_MISMATCH');
    expect(codes1).toContain('VARIETY_MISMATCH');
    expect(codes1).toContain('RECOVERY_MISMATCH');

    expect(res.vouchers[1].status).toBe('missing_in_excel');
    expect(res.vouchers[1].voucherIssues[0].code).toBe('MISSING_VOUCHER_IN_EXCEL');

    // Dòng VŨ TUYÊN BÌNH ngày 20/12/2026 chưa có phiếu
    expect(res.extraExcelRows).toHaveLength(1);
    expect(res.extraExcelRows[0].excelRow.customerRaw).toBe('VŨ TUYÊN BÌNH');

    // Copy text & xuất Excel
    const copyText = formatReconcileCopyText(res);
    expect(copyText).toContain('SANG THẠNH HÓA');
    expect(copyText).toContain('VŨ TUYÊN BÌNH');

    const exportedBuf = buildReconcileReportWorkbookBuffer(res);
    const exportedWb = XLSX.read(exportedBuf, { type: 'buffer' });
    expect(exportedWb.SheetNames).toEqual(['TongQuan', 'DanhSachLoi', 'ExcelChuaCoPhieu']);
    const issueSheet = XLSX.utils.sheet_to_json<unknown[]>(exportedWb.Sheets['DanhSachLoi'], {
      header: 1,
    });
    // CWE-1236: '=EVIL_FORMULA(A1)' phải được prefix bằng dấu nháy đơn
    const missingRow = issueSheet.find((r) => String(r[1] || '').includes('EVIL_FORMULA'));
    expect(String(missingRow?.[1])).toBe("'=EVIL_FORMULA(A1)");
  });

  it('gợi ý DATE_OFFSET_CANDIDATE khi phiếu và Excel lệch nhau đúng 1 ngày', () => {
    const buf = makeSyntheticWorkbookBuffer([
      [
        '01',
        '21/12/2026', // Lệch 1 ngày so với phiếu 20/12/2026
        'KHÁNH',
        'SANG THẠNH HÓA',
        'NGUYÊN NGUYÊN 11',
        'OM18',
        'SATH21122601',
        103659,
        7100,
        0,
        735978900,
        30000000,
        750000000,
        -44021100,
        'CHƯA TT-NỢ LẠI CTY',
      ],
    ]);
    const { rows } = parseFreshRiceSheetForReconcile(buf);
    const res = reconcileBangKeBatchWithFreshRice([makeVoucher('v-offset')], rows);
    expect(res.vouchers[0].voucherIssues.some((i) => i.code === 'DATE_OFFSET_CANDIDATE')).toBe(
      true
    );
  });

  it.skipIf(!HAS_REAL_FRESH)(
    'đối chiếu thực tế ảnh mẫu Sang Thạnh Hóa với file THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx (dòng 3179)',
    () => {
      const buf = fs.readFileSync(REAL_FRESH_PATH);
      const parsed = parseFreshRiceSheetForReconcile(buf);
      expect(parsed.sheetName).toBe('LUA TUOI (2)');
      expect(parsed.rows.length).toBeGreaterThan(2500);

      const sangThanhHoa = makeVoucher('real-3179');
      const res = reconcileBangKeBatchWithFreshRice([sangThanhHoa], parsed.rows);
      expect(res.vouchers).toHaveLength(1);
      expect(res.vouchers[0].matchedExcelRows[0]?.rowNumber).toBe(3179);
      expect(res.vouchers[0].status).toBe('ok');
      expect(res.vouchers[0].voucherIssues).toHaveLength(0);

      // Các dòng khác cùng ngày 20/12/2026 (Trường Cà Mau, Vũ Tuyên Bình, Út Bắc Hòa, Dốn Kênh Nhì, Hằng Kiên Giang) phải hiện trong extraExcelRows
      expect(res.extraExcelRows.length).toBeGreaterThanOrEqual(10);
      expect(
        res.extraExcelRows.some((e) => e.excelRow.rowNumber === 3175 && e.excelRow.customerRaw === 'ÚT BẮC HÒA')
      ).toBe(true);
    }
  );

  it('tính đúng đơn giá bình quân gia quyền theo trọng số SL (Sà lan Đô 46: 72.268×7.250 + 23.401×7.000) và bắt lỗi chia trung bình đơn giản / làm tròn', () => {
    const utBacHoaVoucher = makeVoucher('v-weighted', {
      kcsName: 'Đô',
      dateDisplay: '19/12/2026',
      sellerName: 'ÚT BẮC HOÀ',
      sellerAddress: 'Bắc hoà - tây ninh',
      depositContractNo: '01',
      depositAmount: 60000000,
      advanceAmount: 1000000000,
      isAdvanceSurplus: false,
      printedTotalAmount: 1603367000,
      printedRemainingAmount: 543367000,
      recoveryEvaluation: '15/13,5/8,5',
      rows: [
        { stt: 1, vehicle: 'Sà lan Đô 46', riceVariety: 'Om18', quantityKg: 72268, unitPrice: 7250, printedAmount: 523943000 },
        { stt: 2, vehicle: '', riceVariety: 'Lúa ngộp', quantityKg: 23401, unitPrice: 7000, printedAmount: 163807000 },
        { stt: 3, vehicle: 'Ghe Hảo 50', riceVariety: 'Om18', quantityKg: 126292, unitPrice: 7250, printedAmount: 915617000 },
      ],
    });

    const exactWeightedPrice = 687750000 / 95669;
    const makeRowSalanDo = (price: number, total: number): (string | number)[] => [
      '01', '19/12/2026', 'ĐÔ', 'ÚT BẮC HÒA', 'SALAN ĐÔ', 'OM18', 'UBH19122601',
      95669, price, 0, total, 0, 500000000, total - 500000000, 'CHƯA TT', '',
      ...Array.from({ length: 20 }, () => ''),
      95669, 15, 13.5, 8.5, 'HẬU THẠNH, TÂY NINH',
    ];
    const rowGheHao: (string | number)[] = [
      '01', '19/12/2026', 'ĐÔ', 'ÚT BẮC HÒA', 'GHE HẢO', 'OM18', 'UBH19122602',
      126292, 7250, 0, 915617000, 60000000, 500000000, 355617000, 'CHƯA TT', '',
      ...Array.from({ length: 20 }, () => ''),
      126292, 15, 13.5, 8.5, 'HẬU THẠNH, TÂY NINH',
    ];

    // 1. Chia đúng trọng số =687750000/95669 -> KHỚP 100%
    const okBuf = makeSyntheticWorkbookBuffer([
      makeRowSalanDo(exactWeightedPrice, 687750000),
      rowGheHao,
    ]);
    const okRes = reconcileBangKeBatchWithFreshRice(
      [utBacHoaVoucher],
      parseFreshRiceSheetForReconcile(okBuf).rows
    );
    expect(okRes.vouchers[0].status).toBe('ok');
    expect(okRes.vouchers[0].vehicleGroups[0].isMultiPrice).toBe(true);
    expect(okRes.vouchers[0].vehicleGroups[0].excelPriceFormula).toBe('=687750000/95669');
    expect(okRes.vouchers[0].voucherIssues).toHaveLength(0);

    // 2. Chia sai sang trung bình cộng đơn giản (7250 + 7000)/2 = 7125 -> BÁO ĐỎ
    const simpleAvgTotal = Math.round(95669 * 7125);
    const simpleBuf = makeSyntheticWorkbookBuffer([
      makeRowSalanDo(7125, simpleAvgTotal),
      rowGheHao,
    ]);
    const simpleRes = reconcileBangKeBatchWithFreshRice(
      [utBacHoaVoucher],
      parseFreshRiceSheetForReconcile(simpleBuf).rows
    );
    expect(simpleRes.vouchers[0].status).toBe('mismatch');
    expect(
      simpleRes.vouchers[0].voucherIssues.some(
        (i) => i.code === 'PRICE_MISMATCH' && i.title.includes('trung bình cộng đơn giản')
      )
    ).toBe(true);

    // 3. Làm tròn đơn giá BQ sang số nguyên 7189 -> CẢNH BÁO lệch +14.441đ & gợi ý công thức
    const roundedTotal = 95669 * 7189;
    const roundBuf = makeSyntheticWorkbookBuffer([
      makeRowSalanDo(7189, roundedTotal),
      rowGheHao,
    ]);
    const roundRes = reconcileBangKeBatchWithFreshRice(
      [utBacHoaVoucher],
      parseFreshRiceSheetForReconcile(roundBuf).rows
    );
    expect(
      roundRes.vouchers[0].voucherIssues.some(
        (i) => i.code === 'PRICE_MISMATCH' && i.suggestion.includes('=687750000/95669')
      )
    ).toBe(true);
  });

  it.skipIf(!HAS_REAL_FRESH)(
    'đối chiếu thực tế ảnh mẫu Út Bắc Hòa 19/12/2026 (Sà lan Đô 46 nhiều giá + Ghe Hảo 50) với dòng 3165–3166 file thật',
    () => {
      const buf = fs.readFileSync(REAL_FRESH_PATH);
      const parsed = parseFreshRiceSheetForReconcile(buf);

      const utBacHoaReal = makeVoucher('real-3165-3166', {
        kcsName: 'Đô',
        dateDisplay: '19/12/2026',
        sellerName: 'ÚT BẮC HOÀ',
        sellerAddress: 'Bắc hoà - tây ninh',
        depositContractNo: '01',
        depositAmount: 60000000,
        advanceAmount: 1000000000,
        isAdvanceSurplus: false,
        printedTotalAmount: 1603367000,
        printedRemainingAmount: 543367000,
        recoveryEvaluation: '15/13,5/8,5',
        rows: [
          { stt: 1, vehicle: 'Sà lan Đô 46', riceVariety: 'Om18', quantityKg: 72268, unitPrice: 7250, printedAmount: 523943000 },
          { stt: 2, vehicle: '', riceVariety: 'Lúa ngộp', quantityKg: 23401, unitPrice: 7000, printedAmount: 163807000 },
          { stt: 3, vehicle: '', riceVariety: '', quantityKg: 95669, unitPrice: 0, printedAmount: 687750000 },
          { stt: 4, vehicle: 'Ghe Hảo 50', riceVariety: 'Om18', quantityKg: 126292, unitPrice: 7250, printedAmount: 915617000 },
          { stt: 5, vehicle: '', riceVariety: '', quantityKg: 221961, unitPrice: 0, printedAmount: 1603367000 },
        ],
      });

      const res = reconcileBangKeBatchWithFreshRice([utBacHoaReal], parsed.rows);
      expect(res.vouchers).toHaveLength(1);
      expect(res.vouchers[0].matchedExcelRows.map((r) => r.rowNumber)).toEqual([3165, 3166]);
      expect(res.vouchers[0].totals.voucherTotalKg).toBe(221961);
      expect(res.vouchers[0].totals.excelTotalKg).toBe(221961);
      expect(res.vouchers[0].totals.excelDepositSum).toBe(60000000);
      expect(res.vouchers[0].totals.excelAdvanceSum).toBe(1000000000);
      // Bắt đúng lỗi gõ nhầm 678.750.000đ thay vì 687.750.000đ (lệch 9.000.000đ) ở dòng 3165!
      expect(
        res.vouchers[0].voucherIssues.some(
          (i) => i.code === 'PRICE_MISMATCH' && i.excelRowNumber === 3165 && i.title.includes('9.000.000')
        )
      ).toBe(true);
    }
  );
});

describe('API /api/doi-chieu-phieu-lua auth & validation', () => {
  it('trả về 401 khi chưa đăng nhập', async () => {
    const reqScan = new NextRequest('http://localhost/api/doi-chieu-phieu-lua/scan', {
      method: 'POST',
    });
    const resScan = await scanPost(reqScan);
    expect(resScan.status).toBe(401);

    const reqSample = new NextRequest('http://localhost/api/doi-chieu-phieu-lua/sample', {
      method: 'GET',
    });
    const resSample = await sampleGet(reqSample);
    expect(resSample.status).toBe(401);
  });

  it('trả về 403 khi role không được phép (husk) hoặc sai CSRF origin', async () => {
    const huskJwt = signSessionToken('husk');
    const reqForbidden = new NextRequest('http://localhost/api/doi-chieu-phieu-lua/scan', {
      method: 'POST',
      headers: { cookie: `${SESSION_COOKIE_NAME}=${huskJwt}` },
    });
    const resForbidden = await scanPost(reqForbidden);
    expect(resForbidden.status).toBe(403);

    const kiemtraJwt = signSessionToken('kiemtra');
    const reqCsrf = new NextRequest('http://localhost/api/doi-chieu-phieu-lua/sample', {
      method: 'POST',
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${kiemtraJwt}`,
        host: 'app.chonchinh.vn',
        origin: 'https://evil.example.com',
      },
    });
    const resCsrf = await samplePost(reqCsrf);
    expect(resCsrf.status).toBe(403);
  });

  it('trả về 400 khi thiếu ảnh hoặc file không phải định dạng ảnh hợp lệ', async () => {
    const adminJwt = signSessionToken('admin');
    const form = new FormData();
    form.append('image', new File([Buffer.from('not-an-image-content-1234')], 'fake.jpg', { type: 'image/jpeg' }));

    const req = new NextRequest('http://localhost/api/doi-chieu-phieu-lua/scan', {
      method: 'POST',
      body: form,
      headers: { cookie: `${SESSION_COOKIE_NAME}=${adminJwt}` },
    });
    const res = await scanPost(req);
    expect(res.status).toBe(400);
  });
});
