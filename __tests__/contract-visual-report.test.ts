import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { generateContractReportFromExcelBuffer } from '../lib/clipboard/contractExcelToReport';
import {
  buildVisualContractReportFromExcel,
  buildVisualContractReportFromText,
  formatTonsCompact,
  formatTonsNumber,
} from '../lib/clipboard/contractVisualReport';

const USER_29_DAY_REPORT = `Dạ em gửi BÁO CÁO ngày 28/12/2026 về kế hoạch nhận lúa theo HỢP ĐỒNG từ ngày 29/12/2026 đến 26/01/2027.Thay đổi kế hoạch nhận từ ngày 03/01/2027 đến ngày 11/01/2027 và từ ngày 15/01/2027 đến ngày 26/01/2027 do phát sinh hợp đồng ký mới ngày 27/12/2026.
👉 Trong đó: 🌾 🌾 🌾

1. Kế hoạch nhận lúa THỨ 3 ngày 29/12/2026 là 940.000 kg
- Lúa tươi ĐT8: 200.000 kg
- Lúa tươi OM18: 380.000 kg
- Lúa tươi ST24: 60.000 kg
- Lúa tươi ST24 VT: 100.000 kg
- Lúa tươi ST24 VT: 100.000 kg (dự kiến)
- Lúa tươi ST25: 100.000 kg

2. Kế hoạch nhận lúa THỨ 4 ngày 30/12/2026 là 1.461.000 kg
- Lúa tươi ĐT8: 200.000 kg
- Lúa tươi OM18: 260.000 kg
- Lúa tươi OM18: 490.000 kg (dự kiến)
- Lúa tươi ST24: 60.000 kg
- Lúa tươi ST24 VT: 151.000 kg
- Lúa tươi ST24 VT: 200.000 kg (dự kiến)
- Lúa tươi ST25: 100.000 kg

3. Kế hoạch nhận lúa THỨ 5 ngày 31/12/2026 là 1.430.000 kg
- Lúa tươi ĐT8: 100.000 kg
- Lúa tươi OM18: 110.000 kg
- Lúa tươi OM18: 760.000 kg (dự kiến)
- Lúa tươi ST24: 60.000 kg
- Lúa tươi ST24 VT: 100.000 kg
- Lúa tươi ST24 VT: 200.000 kg (dự kiến)
- Lúa tươi ST25: 100.000 kg

4. Kế hoạch nhận lúa THỨ 6 ngày 01/01/2027 là 200.000 kg
- Lúa tươi ĐT8: 200.000 kg

5. Kế hoạch nhận lúa THỨ 7 ngày 02/01/2027 là 400.000 kg
- Lúa tươi ĐT8: 200.000 kg
- Lúa tươi ST24 VT: 200.000 kg (dự kiến)

6. Kế hoạch nhận lúa CHỦ NHẬT ngày 03/01/2027 là 410.000 kg
- Lúa tươi ĐT8: 150.000 kg
- Lúa tươi ST24: 60.000 kg
- Lúa tươi ST24 VT: 200.000 kg (dự kiến)

7. Kế hoạch nhận lúa THỨ 2 ngày 04/01/2027 là 830.000 kg
- Lúa tươi ĐT8: 250.000 kg
- Lúa tươi NÀNG HOA: 60.000 kg
- Lúa tươi ST24: 120.000 kg
- Lúa tươi ST24 VT: 200.000 kg (dự kiến)
- Lúa tươi ST25: 200.000 kg

8. Kế hoạch nhận lúa THỨ 3 ngày 05/01/2027 là 720.000 kg
- Lúa tươi ĐT8: 100.000 kg
- Lúa tươi NÀNG HOA: 60.000 kg
- Lúa tươi OM18: 100.000 kg
- Lúa tươi ST24: 60.000 kg
- Lúa tươi ST24 VT: 200.000 kg (dự kiến)
- Lúa tươi ST25: 200.000 kg

9. Kế hoạch nhận lúa THỨ 4 ngày 06/01/2027 là 800.000 kg
- Lúa tươi ĐT8: 100.000 kg
- Lúa tươi NÀNG HOA: 60.000 kg
- Lúa tươi OM18: 180.000 kg
- Lúa tươi ST24: 60.000 kg
- Lúa tươi ST24 VT: 200.000 kg (dự kiến)
- Lúa tươi ST25: 200.000 kg

10. Kế hoạch nhận lúa THỨ 5 ngày 07/01/2027 là 995.000 kg
- Lúa tươi ĐT8: 100.000 kg
- Lúa tươi NÀNG HOA: 60.000 kg
- Lúa tươi OM18: 375.000 kg
- Lúa tươi ST24: 60.000 kg
- Lúa tươi ST24 VT: 200.000 kg (dự kiến)
- Lúa tươi ST25: 200.000 kg

11. Kế hoạch nhận lúa THỨ 6 ngày 08/01/2027 là 895.000 kg
- Lúa tươi ĐT8: 100.000 kg
- Lúa tươi NÀNG HOA: 60.000 kg
- Lúa tươi OM18: 275.000 kg
- Lúa tươi ST24: 60.000 kg
- Lúa tươi ST24 VT: 200.000 kg (dự kiến)
- Lúa tươi ST25: 200.000 kg

12. Kế hoạch nhận lúa THỨ 7 ngày 09/01/2027 là 950.000 kg
- Lúa tươi ĐT8: 150.000 kg
- Lúa tươi NÀNG HOA: 60.000 kg
- Lúa tươi OM18: 280.000 kg
- Lúa tươi ST24: 60.000 kg
- Lúa tươi ST24 VT: 200.000 kg (dự kiến)
- Lúa tươi ST25: 200.000 kg

13. Kế hoạch nhận lúa CHỦ NHẬT ngày 10/01/2027 là 970.000 kg
- Lúa tươi ĐT8: 150.000 kg
- Lúa tươi NÀNG HOA: 60.000 kg
- Lúa tươi OM18: 180.000 kg
- Lúa tươi ST24: 80.000 kg
- Lúa tươi ST24 VT: 300.000 kg (dự kiến)
- Lúa tươi ST25: 200.000 kg

14. Kế hoạch nhận lúa THỨ 2 ngày 11/01/2027 là 570.000 kg
- Lúa tươi ĐT8: 150.000 kg
- Lúa tươi NÀNG HOA: 80.000 kg
- Lúa tươi OM18: 140.000 kg
- Lúa tươi ST25: 200.000 kg

15. Kế hoạch nhận lúa THỨ 3 ngày 12/01/2027 là 500.000 kg
- Lúa tươi ĐT8: 150.000 kg
- Lúa tươi OM18: 150.000 kg
- Lúa tươi ST25: 200.000 kg

16. Kế hoạch nhận lúa THỨ 4 ngày 13/01/2027 là 350.000 kg
- Lúa tươi ĐT8: 150.000 kg
- Lúa tươi ST25: 200.000 kg

17. Kế hoạch nhận lúa THỨ 5 ngày 14/01/2027 là 350.000 kg
- Lúa tươi ĐT8: 150.000 kg
- Lúa tươi ST25: 200.000 kg

18. Kế hoạch nhận lúa THỨ 6 ngày 15/01/2027 là 500.000 kg
- Lúa tươi ĐT8: 200.000 kg
- Lúa tươi OM18: 100.000 kg
- Lúa tươi ST25: 200.000 kg

19. Kế hoạch nhận lúa THỨ 7 ngày 16/01/2027 là 500.000 kg
- Lúa tươi ĐT8: 200.000 kg
- Lúa tươi OM18: 100.000 kg
- Lúa tươi ST25: 200.000 kg

20. Kế hoạch nhận lúa CHỦ NHẬT ngày 17/01/2027 là 500.000 kg
- Lúa tươi ĐT8: 200.000 kg
- Lúa tươi OM18: 100.000 kg
- Lúa tươi ST25: 200.000 kg

21. Kế hoạch nhận lúa THỨ 2 ngày 18/01/2027 là 300.000 kg
- Lúa tươi ĐT8: 100.000 kg
- Lúa tươi ST25: 200.000 kg

22. Kế hoạch nhận lúa THỨ 3 ngày 19/01/2027 là 200.000 kg
- Lúa tươi ĐT8: 200.000 kg

23. Kế hoạch nhận lúa THỨ 4 ngày 20/01/2027 là 200.000 kg
- Lúa tươi ĐT8: 200.000 kg

24. Kế hoạch nhận lúa THỨ 5 ngày 21/01/2027 là 200.000 kg
- Lúa tươi ĐT8: 200.000 kg

25. Kế hoạch nhận lúa THỨ 6 ngày 22/01/2027 là 200.000 kg
- Lúa tươi ĐT8: 200.000 kg

26. Kế hoạch nhận lúa THỨ 7 ngày 23/01/2027 là 200.000 kg
- Lúa tươi ĐT8: 200.000 kg

27. Kế hoạch nhận lúa CHỦ NHẬT ngày 24/01/2027 là 200.000 kg
- Lúa tươi ĐT8: 200.000 kg

28. Kế hoạch nhận lúa THỨ 2 ngày 25/01/2027 là 200.000 kg
- Lúa tươi ĐT8: 200.000 kg

29. Kế hoạch nhận lúa THỨ 3 ngày 26/01/2027 là 200.000 kg
- Lúa tươi ĐT8: 200.000 kg

GHI CHÚ:
- Ngày 01/01, 11-26/01/2027: lượng nhận đã chốt.
- Lượng dự kiến riêng (các loại còn lại đã chốt):
+ 29/12: lúa tươi st24 vt (100 tấn)
+ 30/12: lúa tươi om18 (490 tấn), lúa tươi st24 vt (200 tấn)
+ 31/12: lúa tươi om18 (760 tấn), lúa tươi st24 vt (200 tấn)
+ 02-09/01: lúa tươi st24 vt (200 tấn)
+ 10/01: lúa tươi st24 vt (300 tấn)`;

describe('contractVisualReport - Báo cáo hợp đồng 2 tầng (7 ngày + tuần) & tách Chốt/Dự kiến', () => {
  it('phân tầng 29 ngày thành 7 ngày tới chi tiết + các tuần T2-CN, tách rạch ròi confirmedItems và projectedItems', () => {
    const visual = buildVisualContractReportFromText(USER_29_DAY_REPORT);

    expect(visual.reportDateDisplay).toBe('28/12/2026');
    expect(visual.fromDateDisplay).toBe('29/12/2026');
    expect(visual.toDateDisplay).toBe('26/01/2027');
    expect(visual.newlySignedDateDisplay).toBe('27/12/2026');
    expect(visual.changeSummaryText).toBe(
      'Thay đổi 03-11/01, 15-26/01 (HĐ ký mới 27/12/2026)'
    );

    expect(visual.totalDays).toBe(29);
    // 7 ngày đầu (29/12..04/01) + 4 tuần sau (05-10/01, 11-17/01, 18-24/01, 25-26/01) = 11 dòng
    expect(visual.nearDays).toHaveLength(7);
    expect(visual.futureWeeks).toHaveLength(4);
    expect(visual.allWeeks).toHaveLength(5);
    expect(visual.allWeeks[0].dateRangeLabel).toBe('29/12–03/01');
    expect(visual.allWeeks[0].dayCount).toBe(6);
    expect(visual.allWeeks[4].dateRangeLabel).toBe('25–26/01');
    expect(visual.displayRowCount).toBe(11);
    expect(visual.allDays).toHaveLength(29);

    expect(visual.totalKg).toBe(16171000);
    expect(visual.confirmedKg).toBe(12521000);
    expect(visual.projectedKg).toBe(3650000);
    expect(visual.categoryTotals).toEqual({
      freshKg: 16171000,
      dryKg: 0,
      glutinousKg: 0,
    });

    // Kiểm tra tổng hợp cơ cấu giống lúa kèm tỷ trọng
    const byName = Object.fromEntries(
      visual.varietySummaries.map((v) => [v.shortLabel, v])
    );
    expect(byName['ĐT8']?.totalKg).toBe(4900000);
    expect(byName['ĐT8']?.confirmedKg).toBe(4900000);
    expect(byName['ĐT8']?.projectedKg).toBe(0);
    expect(byName['ĐT8']?.sharePct).toBe(30);
    expect(byName['OM18']?.confirmedKg).toBe(2730000);
    expect(byName['OM18']?.projectedKg).toBe(1250000);
    expect(byName['ST24 VT']?.confirmedKg).toBe(351000);
    expect(byName['ST24 VT']?.projectedKg).toBe(2400000);

    // Ngày 30/12 (index 1): tổng 1.461T tách thành 771T đã chốt và 690T dự kiến
    const dec30 = visual.nearDays[1];
    expect(dec30.shortDateLabel).toBe('30/12');
    expect(dec30.weekdayLabel).toBe('Thứ 4');
    expect(dec30.totalKg).toBe(1461000);
    expect(dec30.confirmedKg).toBe(771000);
    expect(dec30.projectedKg).toBe(690000);
    expect(dec30.status).toBe('mixed');
    expect(dec30.confirmedItems.find((i) => i.shortLabel === 'OM18')?.kg).toBe(260000);
    expect(dec30.projectedItems.find((i) => i.shortLabel === 'OM18')?.kg).toBe(490000);
    expect(dec30.confirmedItems.find((i) => i.shortLabel === 'ST24 VT')?.kg).toBe(151000);
    expect(dec30.projectedItems.find((i) => i.shortLabel === 'ST24 VT')?.kg).toBe(200000);

    // Kiểm tra các tuần phía sau (gom T2–CN)
    const week1 = visual.futureWeeks[0]; // 05/01 (T3) -> 10/01 (CN) = 6 ngày
    expect(week1.dateRangeLabel).toBe('05–10/01');
    expect(week1.dayCount).toBe(6);
    expect(week1.hasNewContractChange).toBe(true);
    expect(week1.totalKg).toBe(5330000);
    expect(week1.projectedKg).toBe(1300000);
    expect(week1.confirmedKg).toBe(4030000);
    expect(week1.days).toHaveLength(6);

    const week2 = visual.futureWeeks[1]; // 11/01 (T2) -> 17/01 (CN) = 7 ngày
    expect(week2.dateRangeLabel).toBe('11–17/01');
    expect(week2.dayCount).toBe(7);
    expect(week2.projectedKg).toBe(0);
    expect(week2.status).toBe('confirmed');
    expect(week2.hasNewContractChange).toBe(true);

    const week4 = visual.futureWeeks[3]; // 25/01 (T2) -> 26/01 (T3) = 2 ngày
    expect(week4.dateRangeLabel).toBe('25–26/01');
    expect(week4.dayCount).toBe(2);
    expect(week4.totalKg).toBe(400000);

    // Chế độ Đầy đủ (viewMode: 'all') hiện đủ 29 ngày và không có futureWeeks
    const fullView = buildVisualContractReportFromText(USER_29_DAY_REPORT, {
      viewMode: 'all',
    });
    expect(fullView.nearDays).toHaveLength(29);
    expect(fullView.futureWeeks).toHaveLength(0);
    expect(fullView.displayRowCount).toBe(29);
  });

  it('hỗ trợ dòng ghi chú "(trong đó 170 tấn lượng đã chốt)" khi header có "(dự kiến)"', () => {
    const partialText = `Dạ em gửi BÁO CÁO ngày 04/12/2026 về kế hoạch nhận lúa theo HỢP ĐỒNG từ ngày 09/12/2026 đến 09/12/2026.

1. Kế hoạch nhận lúa THỨ 4 ngày 09/12/2026 là 740.000 kg (dự kiến)
- Lúa khô OM18: 470.000 kg (trong đó 170 tấn lượng đã chốt)
- Lúa tươi OM18: 270.000 kg`;

    const visual = buildVisualContractReportFromText(partialText);
    expect(visual.totalKg).toBe(740000);
    expect(visual.confirmedKg).toBe(170000);
    expect(visual.projectedKg).toBe(570000);
    expect(visual.categoryTotals).toEqual({
      freshKg: 270000,
      dryKg: 470000,
      glutinousKg: 0,
    });

    const dec09 = visual.nearDays[0];
    expect(dec09.confirmedItems).toHaveLength(1);
    expect(dec09.confirmedItems[0].shortLabel).toBe('Khô OM18');
    expect(dec09.confirmedItems[0].kg).toBe(170000);
    expect(dec09.projectedItems).toHaveLength(2);
    expect(dec09.projectedItems.find((i) => i.shortLabel === 'Khô OM18')?.kg).toBe(300000);
    expect(dec09.projectedItems.find((i) => i.shortLabel === 'OM18')?.kg).toBe(270000);
  });

  it('chuyển đổi trực tiếp từ Excel gồm Tươi/Khô/Nếp, LÚA NHÀ, và tóm tắt sản lượng HĐ ký mới', () => {
    const aoa: unknown[][] = [
      [''],
      [
        'KCS KÝ HĐ',
        'NGÀY KÝ',
        'SỐ HĐ',
        'LOẠI HỢP ĐỒNG (GIÁ)',
        'NHÀ CUNG CẤP',
        'LOẠI HỢP ĐỒNG (LÚA)',
        'LOẠI LÚA',
        'NGÀY NHẬN HÀNG DỰ KIẾN',
        'SỐ LƯỢNG HĐ KG',
        'SỐ LƯỢNG THỰC TẾ NHẬN KG',
        'SỐ LƯỢNG CÒN LẠI KG',
        'TRẠNG THÁI HĐ',
        'GHI CHÚ',
      ],
      ['ĐẠT', '20/12/2026', '01/HT', 'CỐ ĐỊNH', 'ANH A', 'LÚA TƯƠI', 'ST24 VT', '29/12/2026', 100000, 0, 100000, 'MỚI', ''],
      ['ĐẠT', '20/12/2026', '02/HT', 'CỐ ĐỊNH', 'CHỊ B', 'LÚA TƯƠI', 'ST24 VT', '29/12/2026', 100000, 0, 100000, 'MỚI', 'LƯỢNG DỰ KIẾN'],
      ['ĐẠT', '20/12/2026', '03/HT', 'CỐ ĐỊNH', 'ĐẤT NHÀ TAM NÔNG', 'LÚA TƯƠI', 'ĐT8', '29/12/2026', 60000, 0, 60000, 'ĐANG NHẬN', ''],
      ['ĐẠT', '20/12/2026', '04/HT', 'CỐ ĐỊNH', 'CHÚ C', 'NẾP TƯƠI', '4625', '30/12/2026', 200000, 0, 200000, 'MỚI', ''],
      ['ĐẠT', '27/12/2026', '05/HT', 'CỐ ĐỊNH', 'CHÚ D', 'NẾP TƯƠI', '4625', '31/12/2026', 200000, 0, 200000, 'MỚI', ''],
      ['ĐẠT', '27/12/2026', '06/HT', 'CỐ ĐỊNH', 'CHÚ E', 'LÚA KHÔ', 'OM18', '01/01/2027', 150000, 0, 150000, 'MỚI', ''],
      ['ĐẠT', '27/12/2026', '07/HT', 'CỐ ĐỊNH', 'CHÚ F', 'LÚA KHÔ', 'OM18', '02/01/2027', 150000, 0, 150000, 'MỚI', ''],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'CHI TIẾT HĐ 2026');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const excelReport = generateContractReportFromExcelBuffer(buf, {
      reportDate: '2026-12-28',
      fromDate: '2026-12-29',
      newlySignedDate: '2026-12-27',
      kcsFilter: 'ĐẠT',
    });

    const visual = buildVisualContractReportFromExcel(excelReport, {
      reportDateIso: '2026-12-28',
      fromDateIso: '2026-12-29',
      newlySignedDateIso: '2026-12-27',
      kcsFilter: 'ĐẠT',
    });

    expect(visual.kcsLabel).toBe('ĐẠT');
    expect(visual.totalDays).toBe(5);
    expect(visual.nearDays).toHaveLength(5);
    expect(visual.futureWeeks).toHaveLength(0);
    expect(visual.totalKg).toBe(960000);
    expect(visual.confirmedKg).toBe(860000);
    expect(visual.projectedKg).toBe(100000);
    expect(visual.categoryTotals).toEqual({
      freshKg: 260000,
      dryKg: 300000,
      glutinousKg: 400000,
    });
    expect(visual.changeSummaryText).toBe(
      'HĐ ký mới 27/12/2026 (+500 tấn: Khô OM18, Nếp tươi) · Tác động 31/12/2026-02/01/2027'
    );

    expect(
      visual.nearDays[0].confirmedItems.some(
        (i) => i.shortLabel === 'ĐT8' && i.isHomePaddy
      )
    ).toBe(true);
    expect(visual.nearDays[1].isChangedByNewContract).toBe(false);
    expect(visual.nearDays[2].isChangedByNewContract).toBe(true);
    expect(visual.nearDays[3].confirmedItems[0].shortLabel).toBe('Khô OM18');
  });

  it('xử lý an toàn văn bản rỗng hoặc không hợp lệ và định dạng số tấn chuẩn VN', () => {
    expect(buildVisualContractReportFromText('').allDays).toHaveLength(0);
    expect(
      buildVisualContractReportFromText('Nội dung linh tinh không có ngày').allDays
    ).toHaveLength(0);

    expect(formatTonsNumber(16171000)).toBe('16.171');
    expect(formatTonsCompact(200000)).toBe('200T');
    expect(formatTonsCompact(75500)).toBe('75,5T');
  });
});
