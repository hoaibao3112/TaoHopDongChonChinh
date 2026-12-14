import { describe, expect, it } from 'vitest';
import {
  auditBangKeData,
  formatBangKeAuditCopyText,
  ScannedBangKeData,
} from '../lib/bang-ke/audit';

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
});
