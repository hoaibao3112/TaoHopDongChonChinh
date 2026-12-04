import { describe, it, expect } from 'vitest';
import {
  normalizeContractPlanSpacing,
  parseContractReportText,
} from '../lib/clipboard/contractPlanReport';

describe('Báo Cáo Hợp Đồng - Tự động chuẩn hóa khoảng cách & tô màu Zalo', () => {
  const userSampleInput = `Dạ em gửi BÁO CÁO ngày 01/12/2026 về kế hoạch nhận lúa theo HỢP ĐỒNG từ ngày 02/12/2026 đến 27/12/2026.Thay đổi kế hoạch nhận từ ngày  03/12/2026 đến ngày 07/12/2026 do phát sinh hợp đồng ký mới ngày 30/11/2026.
👉 Trong đó: 🌾 🌾 🌾

1. Kế hoạch nhận lúa THỨ 4 ngày 02/12/2026 là 585.000 kg
- Lúa tươi OM18: 100.000 kg
-Lúa tươi ST24: 75.000 kg ( LÚA NHÀ )
-Lúa khô OM18: 200.000 Kg
-Lúa khô OM18: 140.000 Kg (dự kiến)
- Nếp khô 4625: 70.000 kg

4. Kế hoạch nhận lúa THỨ 2 ngày 07/12/2026 là 285.000 kg (dự kiến)
- Lúa khô OM18: 285.000 kg
5. Kế hoạch nhận lúa CHỦ NHẬT ngày 13/12/2026 là 100.000 kg (dự kiến)
- Lúa tươi OM18: 100.000 kg

GHI CHÚ:
- Ngày 02/12/2026: lúa khô OM18 140.000 kg là lượng dự kiến, các loại còn lại đã chốt.
- Từ ngày 03/12 đến 17/12/2026: toàn bộ lượng nhận là lượng dự kiến.`;

  it('tự động chèn dòng trống giữa các mục ngày bị dính sát nhau và chuẩn hóa gạch đầu dòng', () => {
    const normalized = normalizeContractPlanSpacing(userSampleInput);

    // Không còn double-space "ngày  03/12/2026"
    expect(normalized[0]).toContain('ngày 03/12/2026');

    // Tự động tách "-Lúa" thành "- Lúa"
    expect(normalized).toContain('- Lúa tươi ST24: 75.000 kg ( LÚA NHÀ )');
    expect(normalized).toContain('- Lúa khô OM18: 200.000 Kg');

    // Chèn dòng trống giữa mục 4 và mục 5 dù input gốc không có dòng trống
    const idx4Detail = normalized.indexOf('- Lúa khô OM18: 285.000 kg');
    expect(normalized[idx4Detail + 1]).toBe('');
    expect(normalized[idx4Detail + 2]).toMatch(/^5\. Kế hoạch/);
  });

  it('tô đúng màu đoạn mở đầu (đỏ BÁO CÁO / HỢP ĐỒNG / ngày phát sinh, xanh lá từ ngày...đến...)', () => {
    const parsed = parseContractReportText(userSampleInput);

    expect(parsed.html).toContain('<font color="#db342e"><b>BÁO CÁO</b></font>');
    expect(parsed.html).toContain('<font color="#db342e"><b>01/12/2026</b></font>');
    expect(parsed.html).toContain('<font color="#db342e"><b>HỢP ĐỒNG</b></font>');
    expect(parsed.html).toContain('<font color="#15a85f"><b>02/12/2026</b></font>');
    expect(parsed.html).toContain('<font color="#15a85f"><b>27/12/2026</b></font>');
    expect(parsed.html).toContain('<font color="#db342e"><b>03/12/2026</b></font>');
    expect(parsed.html).toContain('<font color="#db342e"><b>07/12/2026</b></font>');
    expect(parsed.html).toContain('<font color="#db342e"><b>30/11/2026</b></font>');
  });

  it('tô đúng màu các dòng kế hoạch ngày (Thứ/Chủ nhật đỏ đậm, số kg xanh lá đậm, (dự kiến) đỏ nghiêng)', () => {
    const parsed = parseContractReportText(userSampleInput);

    expect(parsed.html).toContain('<font color="#db342e"><b>THỨ 4</b></font>');
    expect(parsed.html).toContain('<font color="#15a85f"><b>585.000</b></font>');
    expect(parsed.html).toContain('<font color="#db342e"><b>CHỦ NHẬT</b></font>');
    expect(parsed.html).toContain('<font color="#15a85f"><b>100.000</b></font>');
    expect(parsed.html).toContain('<font color="#db342e"><i>(dự kiến)</i></font>');
    expect(parsed.html).toContain('<font color="#db342e"><b><i>( LÚA NHÀ )</i></b></font>');
    expect(parsed.html).toContain('<font color="#db342e"><b><i>GHI CHÚ:</i></b></font>');
  });

  it('hỗ trợ ghi chú trong ngoặc như "(trong đó 170 tấn lượng đã chốt)" và tính tổng số ngày + tổng kg chính xác', () => {
    const input2 = `Dạ em gửi BÁO CÁO ngày 04/12/2026 về kế hoạch nhận lúa theo HỢP ĐỒNG từ ngày 04/12/2026 đến 27/12/2026.
👉 Trong đó: 🌾 🌾 🌾

1. Kế hoạch nhận lúa CHỦ NHẬT ngày 06/12/2026 là 130.000 kg
- Lúa tươi OM18: 130.000 kg

4. Kế hoạch nhận lúa THỨ 4 ngày 09/12/2026 là 740.000 kg (dự kiến)
- Lúa khô OM18: 470.000 kg (trong đó 170 tấn lượng đã chốt)
- Lúa tươi OM18: 270.000 kg`;

    const parsed = parseContractReportText(input2);
    expect(parsed.stats.dayCount).toBe(2);
    expect(parsed.stats.totalKg).toBe(870000);
    expect(parsed.html).toContain('<font color="#db342e"><i>(trong đó 170 tấn lượng đã chốt)</i></font>');
  });
});
