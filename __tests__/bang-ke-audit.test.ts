import { describe, expect, it } from 'vitest';
import {
  auditBangKeData,
  formatBangKeAuditCopyText,
  parseVietnameseWordsToVnd,
  ScannedBangKeData,
} from '../lib/bang-ke/audit';
import {
  auditWeighingSlip,
  crossCheckBangKeWithWeighingSlips,
  ScannedWeighingSlipData,
} from '../lib/bang-ke/weighing-slip-audit';

describe('auditBangKeData', () => {
  it('phát hiện chính xác lỗi tính tiền tạm ứng dư trên ảnh mẫu (428.040.000 - 450.000.000 = -21.960.000 nhưng KCS ghi 21.926.000)', () => {
    const sample: ScannedBangKeData = {
      kcsName: 'Thuận',
      dateDisplay: '13/12/2026',
      sellerName: 'Tâm',
      sellerAddress: 'AN Giang',
      rows: [
        {
          stt: 1,
          vehicle: 'Ghe tỉa đời',
          riceVariety: 'ST vuông',
          quantityKg: 47560,
          unitPrice: 9000,
          printedAmount: 428040000,
        },
      ],
      printedTotalAmount: 428040000,
      depositContractNo: 'Không cọc',
      depositAmount: 0,
      advanceAmount: 450000000,
      bagDeductionAmount: 0,
      printedRemainingAmount: 21926000,
      isAdvanceSurplus: true,
      amountInWords: 'Hai mươi mốt triệu chính hai mươi sáu nghìn',
    };

    const audit = auditBangKeData(sample);
    expect(audit.auditedRows[0].status).toBe('ok');
    expect(audit.hasError).toBe(true);
    expect(audit.issues).toHaveLength(1);
    expect(audit.issues[0].code).toBe('REMAINING_AMOUNT');
    expect(audit.expectedRemainingSigned).toBe(-21960000);
    expect(audit.printedRemainingSigned).toBe(-21926000);
    expect(Math.abs(audit.remainingDiff)).toBe(34000);

    const copyText = formatBangKeAuditCopyText(sample, audit);
    expect(copyText).toContain('21.960.000 đ');
    expect(copyText).toContain('21.926.000 đ');
    expect(copyText).toContain('PHÁT HIỆN SAI LỆCH >= 1.000 đ');
  });

  it('chấp nhận sai số làm tròn dưới 1.000đ (tròn đồng / tròn nghìn ở cuối)', () => {
    const rounded: ScannedBangKeData = {
      kcsName: 'Đạt',
      dateDisplay: '14/12/2026',
      sellerName: 'Anh Ba',
      sellerAddress: 'Long An',
      rows: [
        {
          stt: 1,
          vehicle: 'Ghe 1',
          riceVariety: 'OM18',
          quantityKg: 47563,
          unitPrice: 7350, // 47563 * 7350 = 349.588.050 -> KCS làm tròn 349.588.000 (lệch 50đ)
          printedAmount: 349588000,
        },
      ],
      printedTotalAmount: 349588000,
      depositContractNo: '01/HT',
      depositAmount: 50000000,
      advanceAmount: 0,
      bagDeductionAmount: 0,
      printedRemainingAmount: 299588000,
      isAdvanceSurplus: false,
      amountInWords: '',
    };

    const audit = auditBangKeData(rounded);
    expect(audit.auditedRows[0].status).toBe('rounded_ok');
    expect(audit.hasError).toBe(false);
    expect(audit.hasRoundingNote).toBe(true);
    expect(audit.issues).toHaveLength(0);
  });

  it('cảnh báo lỗi khi dòng hàng bị tính sai từ 1.000đ trở lên', () => {
    const lineError: ScannedBangKeData = {
      kcsName: 'Minh',
      dateDisplay: '14/12/2026',
      sellerName: 'Chú Tư',
      sellerAddress: 'Đồng Tháp',
      rows: [
        {
          stt: 1,
          vehicle: 'Xe tải',
          riceVariety: 'ĐT8',
          quantityKg: 10000,
          unitPrice: 7000,
          printedAmount: 71000000, // sai 1.000.000đ
        },
      ],
      printedTotalAmount: 71000000,
      depositContractNo: '',
      depositAmount: 0,
      advanceAmount: 0,
      bagDeductionAmount: 0,
      printedRemainingAmount: 71000000,
      isAdvanceSurplus: false,
      amountInWords: '',
    };

    const audit = auditBangKeData(lineError);
    expect(audit.auditedRows[0].status).toBe('mismatch');
    expect(audit.hasError).toBe(true);
    expect(audit.issues.some((i) => i.code === 'LINE_AMOUNT')).toBe(true);
  });

  it('xử lý đúng phiếu viết tay 1 dòng bỏ trống ô TỔNG CỘNG và làm tròn nghìn (181.095 × 8.630 -> 1.562.849.000)', () => {
    const handwritten: ScannedBangKeData = {
      kcsName: 'KHÁNH + NHÂN',
      dateDisplay: '11/12/2026',
      sellerName: 'HẢI',
      sellerAddress: 'HƯNG THẠNH - AN GIANG',
      rows: [
        {
          stt: 1,
          vehicle: 'SÀ LAN - NN - 25 (ĐÔNG)',
          riceVariety: 'OM18 KHÔ',
          quantityKg: 181095,
          unitPrice: 8630,
          printedAmount: 1562849000, // 181.095 * 8630 = 1.562.849.850 -> làm tròn xuống nghìn
        },
      ],
      printedTotalAmount: 0, // KCS bỏ trống ô Tổng cộng trên phiếu viết tay 1 dòng
      depositContractNo: '01',
      depositAmount: 54000000,
      advanceAmount: 0,
      bagDeductionAmount: 0,
      printedRemainingAmount: 1508849000,
      isAdvanceSurplus: false,
      amountInWords: 'MỘT TỶ NĂM TRĂM LẺ TÁM TRIỆU TÁM TRĂM BỐN MƯƠI CHÍN NGÀN ĐỒNG',
    };

    const audit = auditBangKeData(handwritten);
    expect(audit.auditedRows[0].status).toBe('rounded_ok');
    expect(audit.hasError).toBe(false);
    expect(audit.issues).toHaveLength(0);
  });

  it('cộng đúng 13 hộ trên Phiếu Cân (176.294 kg) và phát hiện nếu lệch số lượng so với Bảng Kê', () => {
    const slip: ScannedWeighingSlipData = {
      customerName: 'Đốn Kinh Nhì',
      kcsName: 'Đô',
      dateDisplay: '14/12/2026',
      riceVariety: 'OM18 Tươi',
      vehicleCode: 'NN 20',
      rows: [
        { stt: 1, farmerName: '5 Đông', quantityKg: 7584 },
        { stt: 2, farmerName: '7 Nhàn', quantityKg: 14315 },
        { stt: 3, farmerName: '2 Kĩ', quantityKg: 5781 },
        { stt: 4, farmerName: 'Út Hùng', quantityKg: 6134 },
        { stt: 5, farmerName: '6 Tí', quantityKg: 21898 },
        { stt: 6, farmerName: 'Ông 10', quantityKg: 1940 },
        { stt: 7, farmerName: 'Nhí Anh', quantityKg: 5969 },
        { stt: 8, farmerName: '9 Lũi', quantityKg: 8615 },
        { stt: 9, farmerName: 'Út Nghiệp', quantityKg: 11518 },
        { stt: 10, farmerName: 'Anh Bình', quantityKg: 68837 },
        { stt: 11, farmerName: 'Bông', quantityKg: 13787 },
        { stt: 12, farmerName: 'Lành', quantityKg: 2129 },
        { stt: 13, farmerName: 'Loan', quantityKg: 7787 },
      ],
      printedTotalKg: 0,
      bagCount: 0,
      bagDeductionKg: 0,
      impurityDeductionKg: 0,
      printedRemainingKg: 176294,
    };

    const slipAudit = auditWeighingSlip(slip);
    expect(slipAudit.sumRowsKg).toBe(176294);
    expect(slipAudit.expectedRemainingKg).toBe(176294);
    expect(slipAudit.hasError).toBe(false);

    const bangKeOk: ScannedBangKeData = {
      kcsName: 'Đô',
      dateDisplay: '14/12/2026',
      sellerName: 'Đốn Kinh Nhì',
      sellerAddress: '',
      rows: [
        {
          stt: 1,
          vehicle: 'NN 20',
          riceVariety: 'OM18 Tươi',
          quantityKg: 176294,
          unitPrice: 7000,
          printedAmount: 1234058000,
        },
      ],
      printedTotalAmount: 1234058000,
      depositContractNo: '',
      depositAmount: 0,
      advanceAmount: 0,
      bagDeductionAmount: 0,
      printedRemainingAmount: 1234058000,
      isAdvanceSurplus: false,
      amountInWords: '',
    };

    const matchRes = crossCheckBangKeWithWeighingSlips(bangKeOk, [slip]);
    expect(matchRes.isMatched).toBe(true);
    expect(matchRes.diffKg).toBe(0);

    const bangKeMismatch: ScannedBangKeData = {
      ...bangKeOk,
      rows: [{ ...bangKeOk.rows[0], quantityKg: 176394 }], // lệch 100 kg
    };
    const mismatchRes = crossCheckBangKeWithWeighingSlips(bangKeMismatch, [slip]);
    expect(mismatchRes.isMatched).toBe(false);
    expect(mismatchRes.diffKg).toBe(100);
    expect(mismatchRes.summaryMessage).toContain('LỆCH SỐ LƯỢNG 100 kg');
  });

  it('chấp nhận phiếu ghi Tổng cộng ở dòng phụ/ô Tổng và bỏ trống ô CÒN LẠI (như HẠ TÂN PHƯỚC + Bằng chữ)', () => {
    expect(parseVietnameseWordsToVnd('Bảy trăm bảy mươi lăm triệu hai trăm chín mươi ngàn')).toBe(
      775290000
    );

    const haTanPhuoc: ScannedBangKeData = {
      kcsName: 'Đô',
      dateDisplay: '18/12/2026',
      sellerName: 'HẠ TÂN PHƯỚC',
      sellerAddress: 'Tân hội cơ - đồng tháp',
      rows: [
        {
          stt: 1,
          vehicle: 'NN8 - Thất',
          riceVariety: '5451',
          quantityKg: 91350,
          unitPrice: 6800,
          printedAmount: 621180000,
        },
        {
          stt: 2,
          vehicle: '',
          riceVariety: '',
          quantityKg: 23350,
          unitPrice: 6600,
          printedAmount: 154110000,
        },
      ],
      printedTotalAmount: 775290000,
      depositContractNo: '',
      depositAmount: 0,
      advanceAmount: 0,
      bagDeductionAmount: 0,
      printedRemainingAmount: 0, // Ô CÒN LẠI để trống
      isAdvanceSurplus: false,
      amountInWords: 'Bảy trăm bảy mươi lăm triệu hai trăm chín mươi ngàn',
    };

    const resWithWords = auditBangKeData(haTanPhuoc);
    expect(resWithWords.hasError).toBe(false);
    expect(resWithWords.remainingSource).toBe('words');
    expect(resWithWords.printedRemainingSigned).toBe(775290000);

    // Kể cả không đọc được Bằng chữ nhưng Tổng cộng đúng và không trừ cọc/tạm ứng -> vẫn chấp nhận
    const resNoWords = auditBangKeData({ ...haTanPhuoc, amountInWords: '' });
    expect(resNoWords.hasError).toBe(false);
    expect(resNoWords.remainingSource).toBe('inferred_no_deduction');

    // Nếu Bằng chữ ghi SAI tiền (>= 1.000đ) -> vẫn phải báo lỗi!
    const resWrongWords = auditBangKeData({
      ...haTanPhuoc,
      amountInWords: 'Bảy trăm bảy mươi tư triệu hai trăm chín mươi ngàn',
    });
    expect(resWrongWords.hasError).toBe(true);
    expect(resWrongWords.issues.some((i) => i.code === 'REMAINING_AMOUNT')).toBe(true);
  });

  it('bỏ qua dòng cộng tạm ở cuối bảng và chấp nhận khi KCS chỉ ghi tổng ở CÒN LẠI', () => {
    const sample: ScannedBangKeData = {
      kcsName: 'Nhơn',
      dateDisplay: '18/12/2026',
      sellerName: 'Khách B',
      sellerAddress: '',
      rows: [
        { stt: 1, vehicle: 'Ghe 1', riceVariety: 'OM18', quantityKg: 50000, unitPrice: 7000, printedAmount: 350000000 },
        { stt: 2, vehicle: '', riceVariety: 'OM18', quantityKg: 50000, unitPrice: 7000, printedAmount: 350000000 },
        { stt: 3, vehicle: '', riceVariety: '', quantityKg: 100000, unitPrice: 0, printedAmount: 700000000 },
      ],
      printedTotalAmount: 0,
      depositContractNo: '',
      depositAmount: 50000000,
      advanceAmount: 0,
      bagDeductionAmount: 0,
      printedRemainingAmount: 650000000,
      isAdvanceSurplus: false,
      amountInWords: '',
    };

    const audit = auditBangKeData(sample);
    expect(audit.auditedRows).toHaveLength(2);
    expect(audit.hasError).toBe(false);
  });

  it('loại bỏ đúng dòng cộng phụ giữa bảng (Sà lan Đô 46) và dòng tổng cuối bảng khi ô TỔNG CỘNG trống', () => {
    const utBacHoa: ScannedBangKeData = {
      kcsName: 'Đô',
      dateDisplay: '19/12/2026',
      sellerName: 'ÚT BẮC HOÀ',
      sellerAddress: 'Bắc hoà - tây ninh',
      rows: [
        { stt: 1, vehicle: 'Sà lan Đô 46', riceVariety: 'Om18', quantityKg: 72268, unitPrice: 7250, printedAmount: 523943000 },
        { stt: 2, vehicle: '', riceVariety: 'Lúa ngộp', quantityKg: 23401, unitPrice: 7000, printedAmount: 163807000 },
        { stt: 3, vehicle: '', riceVariety: '', quantityKg: 95669, unitPrice: 0, printedAmount: 687750000 },
        { stt: 4, vehicle: 'Ghe Hảo 50', riceVariety: 'Om18', quantityKg: 126292, unitPrice: 7250, printedAmount: 915617000 },
        { stt: 5, vehicle: '', riceVariety: '', quantityKg: 221961, unitPrice: 0, printedAmount: 1603367000 },
      ],
      printedTotalAmount: 0,
      depositContractNo: '01',
      depositAmount: 60000000,
      advanceAmount: 1000000000,
      bagDeductionAmount: 0,
      printedRemainingAmount: 543367000,
      isAdvanceSurplus: false,
      amountInWords: 'Năm trăm bốn mươi ba triệu ba trăm sáu mươi bảy ngàn',
    };

    const audit = auditBangKeData(utBacHoa);
    expect(audit.auditedRows).toHaveLength(3);
    expect(audit.expectedTotalFromExact).toBe(1603367000);
    expect(audit.expectedRemainingSigned).toBe(543367000);
    expect(audit.hasError).toBe(false);
  });
});
