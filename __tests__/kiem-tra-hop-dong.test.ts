import { describe, expect, it } from 'vitest';
import {
  ContractAuditResult,
  formatContractAuditCopyText,
  STANDARD_FRESH_PADDY_CONTRACT_TEXT,
} from '../lib/kiem-tra-hop-dong/template';

describe('Kiểm Tra Hợp Đồng - Mẫu chuẩn & Định dạng báo cáo', () => {
  it('mẫu chuẩn chứa đầy đủ các điều khoản trọng tâm từ Hop dong lua tuoi_Mới.doc', () => {
    expect(STANDARD_FRESH_PADDY_CONTRACT_TEXT).toContain('36/2005/QH');
    expect(STANDARD_FRESH_PADDY_CONTRACT_TEXT).toContain('200đ');
    expect(STANDARD_FRESH_PADDY_CONTRACT_TEXT).toContain('3%');
    expect(STANDARD_FRESH_PADDY_CONTRACT_TEXT).toContain('5 hạt/1kg');
    expect(STANDARD_FRESH_PADDY_CONTRACT_TEXT).toContain('RA3');
    expect(STANDARD_FRESH_PADDY_CONTRACT_TEXT).toContain('2 đêm');
    expect(STANDARD_FRESH_PADDY_CONTRACT_TEXT).toContain('02 (hai) lần tiền cọc');
    expect(STANDARD_FRESH_PADDY_CONTRACT_TEXT).toContain('Tòa án nhân dân Tỉnh Đồng Tháp');
  });

  it('tạo nội dung copy rõ ràng khi hợp đồng khớp chuẩn và khi có điểm sai lệch', () => {
    const matched: ContractAuditResult = {
      isMatched: true,
      contractTitle: 'HỢP ĐỒNG MUA BÁN LÚA TƯƠI',
      sellerName: 'Nguyễn Văn A',
      contractNumber: '01/HT',
      contractDate: '14/12/2026',
      depositInfo: '100.000 kg - 7.500 đ/kg - Cọc 50tr',
      summary: 'Các điều khoản khớp mẫu chuẩn.',
      differences: [],
      handwrittenNotes: [],
      matchedClauses: ['Điều 1', 'Điều 2', 'Điều 3', 'Điều 4', 'Điều 5', 'Điều 6'],
    };

    const okText = formatContractAuditCopyText(matched);
    expect(okText).toContain('Nguyễn Văn A');
    expect(okText).toContain('KHỚP với mẫu hợp đồng chuẩn');

    const mismatched: ContractAuditResult = {
      ...matched,
      isMatched: false,
      differences: [
        {
          section: 'Điều 5',
          severity: 'critical',
          contractText: 'bồi thường gấp 01 lần tiền cọc',
          standardText: 'bồi thường gấp 02 (hai) lần tiền cọc',
          explanation: 'Sửa mức bồi thường từ 2 lần xuống 1 lần tiền cọc.',
        },
      ],
    };

    const errText = formatContractAuditCopyText(mismatched);
    expect(errText).toContain('PHÁT HIỆN 1 ĐIỂM KHÁC / SỬA ĐỔI');
    expect(errText).toContain('[Điều 5]');
    expect(errText).toContain('bồi thường gấp 01 lần tiền cọc');
  });
});
