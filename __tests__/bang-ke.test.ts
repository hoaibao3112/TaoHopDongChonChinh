import { describe, expect, it } from 'vitest';
import {
  computeBangKe,
  computeLineAmount,
  createInitialBangKeDraft,
  formatNumberVi,
  parseViInteger,
} from '../lib/bang-ke/calculator';
import { buildBangKeFileName } from '../lib/bang-ke/canvas-renderer';

describe('BangKe Calculator — tính đúng 100% theo 4 mẫu giấy & quy tắc Trừ bao', () => {
  it('parseViInteger & formatNumberVi xử lý chuẩn số có dấu chấm/phẩy', () => {
    expect(parseViInteger('72.964')).toBe(72964);
    expect(parseViInteger('554.526.000')).toBe(554526000);
    expect(parseViInteger('7600')).toBe(7600);
    expect(parseViInteger('')).toBe(0);
    expect(formatNumberVi(895638000)).toBe('895.638.000');
  });

  it('Mẫu 1 (VINH MỸ ĐÔNG): 72.964 x 7.600 = 554.526.400 -> làm tròn xuống 554.526.000', () => {
    expect(computeLineAmount(72964, 7600, true)).toBe(554526000);
    expect(computeLineAmount(72964, 7600, false)).toBe(554526400);
  });

  it('Mẫu 2 (VŨ TÂN HỒNG): 2 xe (30.080 + 16.200) x 7.500 = 46.280 kg & 347.100.000', () => {
    const draft = createInitialBangKeDraft();
    draft.sellerName = 'Vũ Tân Hồng';
    draft.rows[0] = {
      id: '1',
      vehicle: '63C 10934',
      riceVariety: 'OM18',
      quantityKg: '30.080',
      unitPrice: '7500',
    };
    draft.rows[1] = {
      id: '2',
      vehicle: '63C 08932',
      riceVariety: 'OM18',
      quantityKg: '16.200',
      unitPrice: '7500',
    };

    const res = computeBangKe(draft);
    expect(res.totalKg).toBe(46280);
    expect(res.totalAmount).toBe(347100000);
    expect(res.remainingAmount).toBe(347100000);
    expect(res.shouldDisplayRemainingValue).toBe(false);
    expect(res.autoAmountInWords).toBe('Ba trăm bốn mươi bảy triệu một trăm nghìn đồng');
  });

  it('Mẫu 3 (ÚT BẮC HÒA): 4 xe tổng 105.310 kg & 800.356.000', () => {
    const draft = createInitialBangKeDraft();
    const vehicles = [
      ['63C 15877', '37210'],
      ['63H 01664', '15690'],
      ['93C 18190', '16640'],
      ['63C 07737', '35770'],
    ];
    vehicles.forEach(([vehicle, kg], i) => {
      draft.rows[i] = {
        id: String(i + 1),
        vehicle,
        riceVariety: 'OM18',
        quantityKg: kg,
        unitPrice: '7600',
      };
    });

    const res = computeBangKe(draft);
    expect(res.totalKg).toBe(105310);
    expect(res.totalAmount).toBe(800356000);
    expect(res.autoAmountInWords).toBe('Tám trăm triệu ba trăm năm mươi sáu nghìn đồng');
  });

  it('Mẫu 4 (TRẦN BẠC LIÊU): 66.302 + 42.660 LK OM18 giá 8.440 & Trừ cọc HĐ 01 (24.000.000)', () => {
    const draft = createInitialBangKeDraft();
    draft.rows[0] = {
      id: '1',
      vehicle: 'GHE NHÂN',
      riceVariety: 'LK OM18',
      quantityKg: '66.302',
      unitPrice: '8440',
    };
    draft.rows[1] = {
      id: '2',
      vehicle: 'GHE TUYẾT',
      riceVariety: 'LK OM18',
      quantityKg: '42.660',
      unitPrice: '8440',
    };
    draft.depositContractNo = '01';
    draft.depositAmount = '24.000.000';

    const res = computeBangKe(draft);
    expect(res.rows[0].finalAmount).toBe(559588000);
    expect(res.rows[1].finalAmount).toBe(360050000);
    expect(res.totalKg).toBe(108962);
    expect(res.totalAmount).toBe(919638000);
    expect(res.remainingAmount).toBe(895638000);
    expect(res.shouldDisplayRemainingValue).toBe(true);
    expect(res.autoAmountInWords).toBe(
      'Tám trăm chín mươi lăm triệu sáu trăm ba mươi tám nghìn đồng'
    );
  });

  it('Tự động trừ TRỪ CỌC + TRỪ TẠM ỨNG + TRỪ BAO (cả nhập thẳng tiền & nhập Số bao × Giá bao)', () => {
    const draft = createInitialBangKeDraft();
    draft.rows[0] = {
      id: '1',
      vehicle: 'GHE A',
      riceVariety: 'OM18',
      quantityKg: '50.000',
      unitPrice: '7600',
    };
    draft.depositAmount = '20.000.000';
    draft.advanceAmount = '10.000.000';
    draft.bagInputMode = 'count_x_price';
    draft.bagCount = '1200';
    draft.bagUnitPrice = '3000';

    const res = computeBangKe(draft);
    expect(res.totalAmount).toBe(380000000);
    expect(res.bagAmount).toBe(3600000);
    expect(res.bagLabel).toBe('TRỪ BAO (1.200 bao × 3.000)');
    expect(res.totalDeductions).toBe(33600000);
    expect(res.remainingAmount).toBe(346400000);
    expect(res.hasDeduction).toBe(true);
    expect(res.shouldDisplayRemainingValue).toBe(true);
  });

  it('Hỗ trợ chế độ nhập thẳng tiền TRỪ BAO kèm ghi chú và override bằng tay Thành tiền dòng', () => {
    const draft = createInitialBangKeDraft();
    draft.rows[0] = {
      id: '1',
      vehicle: 'GHE B',
      riceVariety: 'ĐT8',
      quantityKg: '10.000',
      unitPrice: '7000',
      manualTotalAmount: '70.500.000',
    };
    draft.bagInputMode = 'amount';
    draft.bagDeductionAmount = '1.500.000';
    draft.bagNote = '300 bao';

    const res = computeBangKe(draft);
    expect(res.rows[0].finalAmount).toBe(70500000);
    expect(res.rows[0].isManualOverride).toBe(true);
    expect(res.bagAmount).toBe(1500000);
    expect(res.bagLabel).toBe('TRỪ BAO (300 bao)');
    expect(res.remainingAmount).toBe(69000000);
  });

  it('Hỗ trợ > 5 dòng xe/ghe, xử lý khấu trừ vượt tổng tiền và tạo tên file PNG không dấu', () => {
    const draft = createInitialBangKeDraft();
    draft.sellerName = 'Võ Văn Đạt - Mỹ Tho';
    draft.day = '07';
    draft.month = '12';
    draft.year = '2026';
    draft.rows = Array.from({ length: 7 }, (_, i) => ({
      id: `r-${i + 1}`,
      vehicle: `63C 0000${i + 1}`,
      riceVariety: 'OM18',
      quantityKg: '10.000',
      unitPrice: '7.000',
    }));
    draft.depositAmount = '500.000.000';

    const res = computeBangKe(draft);
    expect(res.rows).toHaveLength(7);
    expect(res.totalKg).toBe(70000);
    expect(res.totalAmount).toBe(490000000);
    expect(res.remainingAmount).toBe(-10000000);
    expect(res.autoAmountInWords).toBe('Âm mười triệu đồng');
    expect(buildBangKeFileName(draft)).toBe('BangKe_Vo_Van_Dat_My_Tho_07-12-2026.png');
  });
});
