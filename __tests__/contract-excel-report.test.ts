import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import {
  buildAdjustmentRowKey,
  formatVietnameseDateRanges,
  generateContractReportFromExcelBuffer,
  isProjectedNoteText,
} from '../lib/clipboard/contractExcelToReport';
import { parseContractReportText } from '../lib/clipboard/contractPlanReport';

const CONTRACT_FILE_PATH = path.resolve(process.cwd(), 'HỢP ĐỒNG LÚA NĂM 2026.xlsx');
const HAS_CONTRACT_FILE = fs.existsSync(CONTRACT_FILE_PATH);

describe('contractExcelToReport', () => {
  it('detects projected vs confirmed note keywords accurately', () => {
    expect(isProjectedNoteText('')).toBe(false);
    expect(isProjectedNoteText('Chưa có HĐ giấy')).toBe(false);
    expect(isProjectedNoteText('CHƯA CHỐT LƯỢNG CỤ THỂ')).toBe(true);
    expect(isProjectedNoteText('LƯỢNG DỰ KIẾN')).toBe(true);
    expect(isProjectedNoteText('dự kiến')).toBe(true);
  });

  it('formats affected date lists into natural Vietnamese ranges', () => {
    expect(
      formatVietnameseDateRanges([
        '2026-12-06',
        '2026-12-07',
        '2026-12-08',
        '2026-12-09',
        '2026-12-10',
        '2026-12-11',
        '2026-12-12',
        '2026-12-18',
      ])
    ).toBe('từ ngày 06/12/2026 đến ngày 12/12/2026 và ngày 18/12/2026');

    expect(formatVietnameseDateRanges(['2026-12-09'])).toBe('ngày 09/12/2026');
  });

  it.skipIf(!HAS_CONTRACT_FILE)('parses HỢP ĐỒNG LÚA NĂM 2026.xlsx for 03/12/2026 snapshot (maxSignDate 02/12)', () => {
    const filePath = path.resolve(process.cwd(), 'HỢP ĐỒNG LÚA NĂM 2026.xlsx');
    const fileBuf = fs.readFileSync(filePath);
    const arrayBuffer = fileBuf.buffer.slice(
      fileBuf.byteOffset,
      fileBuf.byteOffset + fileBuf.byteLength
    );

    const res = generateContractReportFromExcelBuffer(arrayBuffer, {
      reportDate: '2026-12-03',
      fromDate: '2026-12-04',
      newlySignedDate: '2026-12-02',
      maxSignDate: '2026-12-02',
    });

    expect(res.sheetName).toBe('CHI TIẾT HĐ 2026');
    expect(res.days.length).toBe(22);

    const lines = res.reportText.split('\n');
    expect(lines[0]).toBe(
      'Dạ em gửi BÁO CÁO ngày 03/12/2026 về kế hoạch nhận lúa theo HỢP ĐỒNG từ ngày 04/12/2026 đến 27/12/2026.' +
        'Thay đổi kế hoạch nhận từ ngày 06/12/2026 đến ngày 12/12/2026 và ngày 18/12/2026 do phát sinh hợp đồng ký mới ngày 02/12/2026.'
    );
    expect(lines[1]).toBe('👉 Trong đó: 🌾 🌾 🌾');

    // Day 04/12: Hải Giồng Riềng 140.000 kg (no projected note -> confirmed)
    expect(res.days[0].dateDisplay).toBe('04/12/2026');
    expect(res.days[0].totalKg).toBe(140000);
    expect(res.days[0].status).toBe('confirmed');

    // Day 09/12 with signDate <= 02/12: 470k lúa khô + 130k lúa tươi = 600k
    const dec09 = res.days.find((d) => d.dateIso === '2026-12-09');
    expect(dec09?.totalKg).toBe(600000);
    expect(dec09?.items.find((i) => i.label === 'Lúa khô OM18')?.kg).toBe(470000);
    expect(dec09?.items.find((i) => i.label === 'Lúa tươi OM18')?.kg).toBe(130000);

    // Feeds cleanly into Zalo formatter
    const styled = parseContractReportText(res.reportText);
    expect(styled.stats.dayCount).toBe(22);
    expect(styled.html).toContain('<b>');
    expect(styled.html).toContain('#db342e');
    expect(styled.html).toContain('#15a85f');
  });

  it.skipIf(!HAS_CONTRACT_FILE)('parses full active schedule from HỢP ĐỒNG LÚA NĂM 2026.xlsx for 04/12/2026', () => {
    const filePath = path.resolve(process.cwd(), 'HỢP ĐỒNG LÚA NĂM 2026.xlsx');
    const fileBuf = fs.readFileSync(filePath);
    const arrayBuffer = fileBuf.buffer.slice(
      fileBuf.byteOffset,
      fileBuf.byteOffset + fileBuf.byteLength
    );

    const res = generateContractReportFromExcelBuffer(arrayBuffer, {
      reportDate: '2026-12-04',
      fromDate: '2026-12-04',
      newlySignedDate: '2026-12-03',
    });

    // 09/12 includes Dốn Kênh Nhì signed 03/12 (+140k => 740k)
    const dec09 = res.days.find((d) => d.dateIso === '2026-12-09');
    expect(dec09?.totalKg).toBe(740000);
    expect(res.reportText).toContain(
      'do phát sinh hợp đồng ký mới ngày 03/12/2026.'
    );

    // 17/12 has CHƯA CHỐT LƯỢNG CỤ THỂ on all items => projected
    const dec17 = res.days.find((d) => d.dateIso === '2026-12-17');
    expect(dec17?.status).toBe('projected');

    // 18/12 mixes Sang Thạnh Hóa (projected) and Vui Mộc Hóa (confirmed)
    const dec18 = res.days.find((d) => d.dateIso === '2026-12-18');
    expect(dec18?.status).toBe('mixed');
    expect(dec18?.totalKg).toBe(220000);
  });

  it('handles LÚA NHÀ separation, mixed projected notes, and closed contracts on synthetic Excel', () => {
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
      ['ĐẠT', '01/12/2026', '01/HT', 'CỐ ĐỊNH', 'ANH A', 'LÚA TƯƠI', 'OM18', '05/12/2026', 100000, 0, 100000, 'MỚI', ''],
      ['ĐẠT', '01/12/2026', '02/HT', 'CỐ ĐỊNH', 'ĐẤT NHÀ TAM NÔNG', 'LÚA TƯƠI', 'OM18', '05/12/2026', 36000, 0, 36000, 'ĐANG NHẬN', ''],
      ['ĐẠT', '04/12/2026', '03/HT', 'CỐ ĐỊNH', 'CHỊ B', 'LÚA KHÔ', 'OM18', '05/12/2026', 140000, 0, 140000, 'MỚI', 'LƯỢNG DỰ KIẾN'],
      ['ĐẠT', '01/12/2026', '04/HT', 'CỐ ĐỊNH', 'ĐÃ XONG', 'LÚA KHÔ', 'OM18', '05/12/2026', 999000, 999000, 0, 'HẾT HĐ', ''],
      ['ĐẠT', '01/12/2026', '06/HT', 'CỐ ĐỊNH', 'TRỐNG TRẠNG THÁI', 'LÚA KHÔ', 'OM18', '05/12/2026', 888000, 0, 888000, '', ''],
      ['ĐẠT', '01/12/2026', '07/HT', 'CỐ ĐỊNH', 'CHỜ DUYỆT', 'LÚA KHÔ', 'OM18', '05/12/2026', 777000, 0, 777000, 'CHỜ DUYỆT', ''],
      ['ĐẠT', '04/12/2026', '05/HT', 'CỐ ĐỊNH', 'CHỊ C', 'NẾP TƯƠI', '4625', '06/12/2026', 50000, 0, 50000, 'MỚI', 'CHƯA CHỐT LƯỢNG'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'CHI TIẾT HĐ 2026');
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const res = generateContractReportFromExcelBuffer(out, {
      reportDate: '2026-12-04',
      fromDate: '2026-12-05',
      newlySignedDate: '2026-12-04',
    });

    expect(res.days.length).toBe(2);
    expect(res.totalKg).toBe(326000);
    expect(res.reportText).toContain('- Lúa tươi OM18: 100.000 kg');
    expect(res.reportText).toContain('- Lúa tươi OM18: 36.000 kg ( LÚA NHÀ )');
    expect(res.reportText).toContain('- Lúa khô OM18: 140.000 kg (dự kiến)');
    expect(res.reportText).toContain('2. Kế hoạch nhận lúa CHỦ NHẬT ngày 06/12/2026 là 50.000 kg (dự kiến)');
    expect(res.reportText).toContain('- Nếp tươi: 50.000 kg');
    expect(res.reportText).toContain('chỉ lúa khô om18 (140 tấn) là lượng dự kiến');
    expect(res.reportText).not.toContain('4625');
    expect(res.reportText).not.toContain('999.000');
    expect(res.reportText).not.toContain('888.000');
    expect(res.reportText).not.toContain('777.000');
  });

  it('compacts GHI CHÚ by grouping same-status and same-projected-item days across the schedule', () => {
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
      // 15, 16, 28 confirmed
      ['ĐẠT', '01/12/2026', '01/HT', 'CỐ ĐỊNH', 'NCC', 'LÚA TƯƠI', 'OM18', '15/12/2026', 50000, 0, 50000, 'MỚI', ''],
      ['ĐẠT', '01/12/2026', '02/HT', 'CỐ ĐỊNH', 'NCC', 'LÚA TƯƠI', 'OM18', '16/12/2026', 50000, 0, 50000, 'MỚI', ''],
      ['ĐẠT', '01/12/2026', '03/HT', 'CỐ ĐỊNH', 'NCC', 'LÚA TƯƠI', 'OM18', '28/12/2026', 50000, 0, 50000, 'MỚI', ''],
      // 18, 19, 21 mixed: nếp tươi (50 tấn) dự kiến + lúa tươi om18 đã chốt
      ['ĐẠT', '01/12/2026', '04/HT', 'CỐ ĐỊNH', 'NCC', 'NẾP TƯƠI', '4625', '18/12/2026', 50000, 0, 50000, 'MỚI', 'LƯỢNG DỰ KIẾN'],
      ['ĐẠT', '01/12/2026', '05/HT', 'CỐ ĐỊNH', 'NCC', 'LÚA TƯƠI', 'OM18', '18/12/2026', 50000, 0, 50000, 'MỚI', ''],
      ['ĐẠT', '01/12/2026', '06/HT', 'CỐ ĐỊNH', 'NCC', 'NẾP TƯƠI', '4625', '19/12/2026', 50000, 0, 50000, 'MỚI', 'LƯỢNG DỰ KIẾN'],
      ['ĐẠT', '01/12/2026', '07/HT', 'CỐ ĐỊNH', 'NCC', 'LÚA TƯƠI', 'OM18', '19/12/2026', 50000, 0, 50000, 'MỚI', ''],
      ['ĐẠT', '01/12/2026', '08/HT', 'CỐ ĐỊNH', 'NCC', 'NẾP TƯƠI', '4625', '21/12/2026', 50000, 0, 50000, 'MỚI', 'LƯỢNG DỰ KIẾN'],
      ['ĐẠT', '01/12/2026', '09/HT', 'CỐ ĐỊNH', 'NCC', 'LÚA TƯƠI', 'OM18', '21/12/2026', 50000, 0, 50000, 'MỚI', ''],
      // 20 mixed: lúa tươi om18 (50 tấn) dự kiến + nếp tươi đã chốt
      ['ĐẠT', '01/12/2026', '10/HT', 'CỐ ĐỊNH', 'NCC', 'NẾP TƯƠI', '4625', '20/12/2026', 50000, 0, 50000, 'MỚI', ''],
      ['ĐẠT', '01/12/2026', '11/HT', 'CỐ ĐỊNH', 'NCC', 'LÚA TƯƠI', 'OM18', '20/12/2026', 50000, 0, 50000, 'MỚI', 'LƯỢNG DỰ KIẾN'],
      // 31 projected
      ['ĐẠT', '01/12/2026', '12/HT', 'CỐ ĐỊNH', 'NCC', 'LÚA TƯƠI', 'OM18', '31/12/2026', 100000, 0, 100000, 'MỚI', 'LƯỢNG DỰ KIẾN'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'CHI TIẾT HĐ 2026');
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const res = generateContractReportFromExcelBuffer(out, {
      reportDate: '2026-12-14',
      fromDate: '2026-12-15',
    });

    const noteIdx = res.reportText.indexOf('GHI CHÚ:');
    const noteSection = res.reportText.slice(noteIdx);
    expect(noteSection).toBe(
      [
        'GHI CHÚ:',
        '- Ngày 15-16/12, 28/12/2026: lượng nhận đã chốt.',
        '- Ngày 31/12/2026: toàn bộ lượng nhận là lượng dự kiến.',
        '- Lượng dự kiến riêng (các loại còn lại đã chốt):',
        '+ 18-19/12, 21/12: nếp tươi (50 tấn)',
        '+ 20/12: lúa tươi om18 (50 tấn)',
      ].join('\n')
    );

    const parsed = parseContractReportText(res.reportText);
    expect(parsed.html).toContain('<font color="#0f172a"><b>+ 18-19/12, 21/12:</b></font>');
    expect(parsed.html).toContain('<font color="#db342e"><b><i>50 tấn</i></b></font>');
  });

  it('handles early receipt on day 28 for day 29 schedule, excess carry-over, and web row adjustments', () => {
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
        'NGÀY TRỪ CỌC',
        'SỐ LƯỢNG THỰC TẾ NHẬN KG',
        'SỐ LƯỢNG CÒN LẠI KG',
        'TRẠNG THÁI HĐ',
        'GHI CHÚ',
      ],
      // Row 3: HĐ 01/TĐ (NCC ANH A, OM18) ngày 28/12 nhận dư +130T (-130.000 còn lại)
      ['ĐẠT', '20/12/2026', '01/TĐ', 'CỐ ĐỊNH', 'ANH A', 'LÚA TƯƠI', 'OM18', '28/12/2026', 100000, '28/12/2026', 230000, -130000, 'ĐANG NHẬN', ''],
      // Row 4: Cùng HĐ 01/TĐ (NCC ANH A, OM18) ngày 29/12: 100T -> tự cấn trừ hết còn 0 kg (dư 30T qua 30/12)
      ['ĐẠT', '20/12/2026', '01/TĐ', 'CỐ ĐỊNH', 'ANH A', 'LÚA TƯƠI', 'OM18', '29/12/2026', 100000, '', 0, 100000, 'ĐANG NHẬN', ''],
      // Row 5: Cùng HĐ 01/TĐ (NCC ANH A, OM18) ngày 30/12: 100T -> trừ 30T dư = 70.000 kg
      ['ĐẠT', '20/12/2026', '01/TĐ', 'CỐ ĐỊNH', 'ANH A', 'LÚA TƯƠI', 'OM18', '30/12/2026', 100000, '', 0, 100000, 'ĐANG NHẬN', ''],
      // Row 6: HĐ 02/TĐ (NCC CHỊ B, ST24) ngày 29/12: nhận sớm 1 phần ngày 28/12 (40T/100T), còn 60.000 kg (không bị cấn trừ nhầm từ ANH A)
      ['ĐẠT', '20/12/2026', '02/TĐ', 'CỐ ĐỊNH', 'CHỊ B', 'LÚA TƯƠI', 'ST24', '29/12/2026', 100000, '28/12/2026', 40000, 60000, 'ĐANG NHẬN', ''],
      // Row 7: HĐ 03/TĐ (NCC CHÚ C, OM18) ngày 29/12: nhận vượt sớm 120T/100T ở ngày 28/12 -> bỏ 29/12 & dư 20T trừ qua 30/12
      ['ĐẠT', '20/12/2026', '03/TĐ', 'CỐ ĐỊNH', 'CHÚ C', 'LÚA TƯƠI', 'OM18', '29/12/2026', 100000, '28/12/2026', 120000, -20000, 'ĐANG NHẬN', ''],
      // Row 8: HĐ 03/TĐ (NCC CHÚ C, OM18) ngày 30/12: 100T -> còn 80.000 kg
      ['ĐẠT', '20/12/2026', '03/TĐ', 'CỐ ĐỊNH', 'CHÚ C', 'LÚA TƯƠI', 'OM18', '30/12/2026', 100000, '', 0, 100000, 'ĐANG NHẬN', ''],
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'CHI TIẾT HĐ 2026');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    // 1. Mặc định: tự cấn trừ phần dư ngày 28/12 và nhận vượt sớm ở 29/12 sang 30/12
    const autoRes = generateContractReportFromExcelBuffer(buf, {
      reportDate: '2026-12-28',
      fromDate: '2026-12-29',
    });

    expect(autoRes.offsetDetails).toHaveLength(3);
    const dec29 = autoRes.days.find((d) => d.dateIso === '2026-12-29');
    const dec30 = autoRes.days.find((d) => d.dateIso === '2026-12-30');
    expect(dec29?.totalKg).toBe(60000); // chỉ còn CHỊ B 60T; ANH A (trừ dư = 0) và CHÚ C (vượt sớm = 0) đều không tính trùng
    expect(dec30?.totalKg).toBe(150000); // ANH A còn 70T + CHÚ C còn 80T = 150T
    expect(autoRes.adjustableRows.some((r) => r.rowIndex === 4 && r.planKg === 0)).toBe(true);

    const chiBRow = autoRes.adjustableRows.find((r) => r.rowIndex === 6);
    expect(chiBRow?.isEarlyReceipt).toBe(true);
    expect(chiBRow?.deductDate).toBe('2026-12-28');
    expect(chiBRow?.planKg).toBe(60000);

    // 2. Điều chỉnh trên web: trừ thêm 25.000 kg cho CHỊ B ở ngày 29/12 -> còn 35.000 kg
    const chiBKey = buildAdjustmentRowKey(6, '2026-12-29');
    const reducedRes = generateContractReportFromExcelBuffer(buf, {
      reportDate: '2026-12-28',
      fromDate: '2026-12-29',
      rowAdjustments: {
        [chiBKey]: { earlyReceivedKg: 25000 },
      },
    });
    expect(reducedRes.days.find((d) => d.dateIso === '2026-12-29')?.totalKg).toBe(35000);

    // 3. Tích bỏ hẳn dòng CHỊ B (nhận đủ sớm) -> ngày 29/12 biến mất khỏi báo cáo nhưng vẫn nằm trong adjustableRows để bỏ tích lại
    const excludedRes = generateContractReportFromExcelBuffer(buf, {
      reportDate: '2026-12-28',
      fromDate: '2026-12-29',
      rowAdjustments: {
        [chiBKey]: { excluded: true },
      },
    });
    expect(excludedRes.days.find((d) => d.dateIso === '2026-12-29')).toBeUndefined();
    expect(excludedRes.adjustableRows.some((r) => r.rowIndex === 6 && r.manualExcluded && r.planKg === 0)).toBe(true);

    // 4. Tắt tự cấn trừ -> khôi phục nguyên số liệu từng dòng độc lập
    const noOffsetRes = generateContractReportFromExcelBuffer(buf, {
      reportDate: '2026-12-28',
      fromDate: '2026-12-29',
      autoOffsetExcess: false,
    });
    expect(noOffsetRes.days.find((d) => d.dateIso === '2026-12-29')?.totalKg).toBe(160000);
    expect(noOffsetRes.days.find((d) => d.dateIso === '2026-12-30')?.totalKg).toBe(200000);

    // 5. Làm tròn số tấn ở mục GHI CHÚ không để số thập phân (50.600 kg -> 51 tấn)
    const roundAoa: unknown[][] = [
      ['KCS KÝ HĐ', 'NGÀY KÝ', 'SỐ HĐ', 'LOẠI HỢP ĐỒNG (GIÁ)', 'NHÀ CUNG CẤP', 'LOẠI HỢP ĐỒNG (LÚA)', 'LOẠI LÚA', 'NGÀY NHẬN HÀNG DỰ KIẾN', 'SỐ LƯỢNG HĐ KG', 'SỐ LƯỢNG THỰC TẾ NHẬN KG', 'SỐ LƯỢNG CÒN LẠI KG', 'TRẠNG THÁI HĐ', 'GHI CHÚ'],
      ['ĐẠT', '20/12/2026', '01/HT', 'CỐ ĐỊNH', 'NCC A', 'LÚA TƯƠI', 'OM18', '29/12/2026', 50600, 0, 50600, 'MỚI', 'LƯỢNG DỰ KIẾN'],
      ['ĐẠT', '20/12/2026', '02/HT', 'CỐ ĐỊNH', 'NCC B', 'NẾP TƯƠI', '4625', '29/12/2026', 100000, 0, 100000, 'MỚI', ''],
    ];
    const rws = XLSX.utils.aoa_to_sheet(roundAoa);
    const rwb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(rwb, rws, 'CHI TIẾT HĐ 2026');
    const rbuf = XLSX.write(rwb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const roundRes = generateContractReportFromExcelBuffer(rbuf, {
      reportDate: '2026-12-28',
      fromDate: '2026-12-29',
    });
    expect(roundRes.days[0].totalKg).toBe(151000);
    expect(roundRes.reportText).toContain('- Lúa tươi OM18: 51.000 kg (dự kiến)');
    expect(roundRes.reportText).toContain('chỉ lúa tươi om18 (51 tấn) là lượng dự kiến');
    expect(roundRes.reportText).not.toContain('50,6');
    expect(roundRes.reportText).not.toContain('50.600');
  });
});
