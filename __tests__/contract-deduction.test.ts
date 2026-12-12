import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import PizZip from 'pizzip';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { extractRiceIntakeForDate } from '../lib/contract-deduction/rice-extractor';
import { parseContractWorkbookForDeduction } from '../lib/contract-deduction/contract-parser';
import {
  buildDeductionProposals,
  buildPatchInstructionsFromProposals,
} from '../lib/contract-deduction/matcher';
import { applyContractDeductionPatchesToWorkbook } from '../lib/contract-deduction/excel-patcher';
import { generateContractReportFromExcelBuffer } from '../lib/clipboard/contractExcelToReport';
import { RiceSlipCandidate } from '../lib/contract-deduction/types';

const CONTRACT_PATH = path.join(process.cwd(), 'HỢP ĐỒNG LÚA NĂM 2026.xlsx');
const FRESH_PATH = path.join(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');
const DRY_PATH = path.join(process.cwd(), 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx');

const HAS_DEDUCTION_REAL_FILES =
  fs.existsSync(CONTRACT_PATH) && fs.existsSync(FRESH_PATH) && fs.existsSync(DRY_PATH);

describe('Contract Deduction Engine & Surgical XML Patcher', () => {
  it.skipIf(!HAS_DEDUCTION_REAL_FILES)('trích xuất đúng các chuyến theo đúng 1 ngày từ 2 file Lúa Tươi & Lúa Khô và tách riêng mua ngoài (00)', () => {
    const freshBuf = fs.readFileSync(FRESH_PATH);
    const dryBuf = fs.readFileSync(DRY_PATH);

    const extracted = extractRiceIntakeForDate(freshBuf, dryBuf, '2026-11-24');
    expect(extracted.targetDateIso).toBe('2026-11-24');
    // Ngày 24/11 có QUÂN HƯNG HÀ 02 (3 xe/ghe tươi), VIỄN U MINH THƯỢNG 01 (tươi), SANG THẠNH HÓA 05 (khô), QUỐC THẠNH HÓA 01 (khô)
    expect(extracted.contractSlips.length).toBeGreaterThanOrEqual(5);
    expect(extracted.outsideOrNoContractSlips.some((s) => s.soHd === '00')).toBe(true);
    expect(extracted.contractSlips.every((s) => s.ngayCanIso === '2026-11-24')).toBe(true);
  });

  it.skipIf(!HAS_DEDUCTION_REAL_FILES)('gom nhóm hợp đồng chuẩn xác trong CHI TIẾT HĐ 2026 và phân biệt nhiều HĐ cùng khách', () => {
    const contractBuf = fs.readFileSync(CONTRACT_PATH);
    const parsed = parseContractWorkbookForDeduction(contractBuf);

    expect(parsed.sheetName).toBe('CHI TIẾT HĐ 2026');
    const sangGroups = parsed.groups.filter((g) => g.supplier.includes('SANG THẠNH HÓA') && !g.isFullyClosed);
    // SANG THẠNH HÓA có 3 HĐ mở riêng biệt: 02/HT (OM18 tươi), 04/HT (NẾP TƯƠI), 03/HT (OM18 tươi)
    expect(sangGroups.length).toBeGreaterThanOrEqual(3);
  });

  it.skipIf(!HAS_DEDUCTION_REAL_FILES)('phát hiện NHẬN SỚM, phân biệt hết cọc (HẾT HĐ) vs dở dang (ĐANG NHẬN) và patch XML giữ nguyên công thức & cấu trúc workbook', async () => {
    const contractBuf = fs.readFileSync(CONTRACT_PATH);
    const parsed = parseContractWorkbookForDeduction(contractBuf);

    // Giả lập ngày 06/12/2026 có 3 khoản giao thực tế:
    // 1) THÊM VĨNH ĐẠI 01/HT (Lúa tươi, R2125 có lịch 06/12/2026 -> đúng ngày dự kiến -> ĐANG NHẬN)
    // 2) ĐÀO VỊ THANH 01/HT (Lúa khô, R2193..R2199 lịch 12/12..18/12 -> NHẬN SỚM 1 phần -> ĐANG NHẬN + cảnh báo Nhận sớm)
    // 3) LIÊN CAI LẬY 01/HT (Lúa khô, R2132..R2135 lịch 09/12..12/12, tổng cọc 114tr -> nhận sớm & trừ hết -> HẾT HĐ)
    const slips: RiceSlipCandidate[] = [
      {
        id: 'test-fresh-1',
        source: 'fresh',
        rowNumber: 9001,
        soHd: '01',
        ngayCanIso: '2026-12-06',
        ngayCanDmy: '06/12/2026',
        nhanVienThuMua: 'ĐẠT',
        nhaCungCap: 'THÊM VĨNH ĐẠI',
        phuongTien: 'GHE MINH TÂM',
        phuongTienLoai: 'GHE',
        loaiLua: 'OM18',
        soLuongKg: 128500,
        truCoc: 25000000,
        tamUng: 0,
        nganHang: 'VIETINBANK',
        ghiChu: '',
      },
      {
        id: 'test-dry-dao',
        source: 'dry',
        rowNumber: 9004,
        soHd: '01',
        ngayCanIso: '2026-12-06',
        ngayCanDmy: '06/12/2026',
        nhanVienThuMua: 'NHÂN',
        nhaCungCap: 'ĐÀO VỊ THANH',
        phuongTien: 'NGUYÊN NGUYÊN 05',
        phuongTienLoai: 'GHE',
        loaiLua: 'OM18',
        soLuongKg: 145000,
        truCoc: 30000000,
        tamUng: 0,
        nganHang: 'MBBANK',
        ghiChu: '',
      },
      {
        id: 'test-dry-1',
        source: 'dry',
        rowNumber: 9002,
        soHd: '01',
        ngayCanIso: '2026-12-06',
        ngayCanDmy: '06/12/2026',
        nhanVienThuMua: 'THỨC',
        nhaCungCap: 'LIÊN CAI LẬY',
        phuongTien: 'NGUYÊN NGUYÊN 01',
        phuongTienLoai: 'GHE',
        loaiLua: 'OM18',
        soLuongKg: 300000,
        truCoc: 60000000,
        tamUng: 0,
        nganHang: 'VIETINBANK',
        ghiChu: '',
      },
      {
        id: 'test-dry-2',
        source: 'dry',
        rowNumber: 9003,
        soHd: '01',
        ngayCanIso: '2026-12-06',
        ngayCanDmy: '06/12/2026',
        nhanVienThuMua: 'THỨC',
        nhaCungCap: 'LIÊN CAI LẬY',
        phuongTien: 'NGUYÊN NGUYÊN 08',
        phuongTienLoai: 'GHE',
        loaiLua: 'OM18',
        soLuongKg: 265000,
        truCoc: 54000000,
        tamUng: 0,
        nganHang: 'VIETINBANK',
        ghiChu: '',
      },
    ];

    const proposals = buildDeductionProposals(slips, parsed.groups, '2026-12-06');
    expect(proposals).toHaveLength(3);

    const themProp = proposals.find((p) => p.supplierFromRice === 'THÊM VĨNH ĐẠI')!;
    expect(themProp.matchConfidence).toBe('exact');
    expect(themProp.targetRowNumber).toBe(2125); // Khớp đúng dòng ngày 06/12/2026
    expect(themProp.isEarlyDelivery).toBe(false);
    expect(themProp.rowStates.find((r) => r.rowNumber === 2125)?.newStatus).toBe('ĐANG NHẬN');
    expect(themProp.rowStates.find((r) => r.rowNumber === 2126)?.newStatus).toBe('MỚI');

    const daoProp = proposals.find((p) => p.supplierFromRice === 'ĐÀO VỊ THANH')!;
    expect(daoProp.matchConfidence).toBe('exact');
    expect(daoProp.targetRowNumber).toBe(2193); // Lịch 12/12 nhưng đã nhận ngày 06/12
    expect(daoProp.isEarlyDelivery).toBe(true);
    expect(daoProp.rowStates.find((r) => r.rowNumber === 2193)?.newStatus).toBe('ĐANG NHẬN');
    expect(daoProp.rowStates.find((r) => r.rowNumber === 2194)?.newStatus).toBe('MỚI');

    const lienProp = proposals.find((p) => p.supplierFromRice === 'LIÊN CAI LẬY')!;
    expect(lienProp.matchConfidence).toBe('exact');
    expect(lienProp.totalAddedDeposit).toBe(114000000);
    expect(lienProp.totalAddedKg).toBe(565000);
    expect(lienProp.isEarlyDelivery).toBe(true);
    expect(lienProp.rowStates.every((r) => r.newStatus === 'HẾT HĐ')).toBe(true);

    // Cho người dùng sửa tay NGÀY NHẬN HÀNG DỰ KIẾN dòng 2193 thành 2026-12-06 trước khi xuất
    const r2193State = daoProp.rowStates.find((r) => r.rowNumber === 2193)!;
    r2193State.newExpectedDateIso = '2026-12-06';

    const instructions = buildPatchInstructionsFromProposals(proposals, parsed.groups);
    const patchedBytes = applyContractDeductionPatchesToWorkbook(
      contractBuf,
      parsed.sheetName,
      instructions
    );

    // 1. Kiểm tra bằng PizZip: toàn bộ 7 sheet & sharedFormula ở V2127 vẫn còn nguyên!
    const patchedZip = new PizZip(patchedBytes);
    const origZip = new PizZip(contractBuf);
    expect(Object.keys(patchedZip.files).sort()).toEqual(Object.keys(origZip.files).sort());
    const sheet3Xml = patchedZip.file('xl/worksheets/sheet3.xml')!.asText();
    expect(sheet3Xml).toContain('<f t="shared" ref="V2127:V2189" si="227">I2127-U2127</f>');
    expect(patchedZip.file('xl/workbook.xml')!.asText()).toContain('fullCalcOnLoad="1"');

    // 2. Kiểm tra bằng ExcelJS: đọc lại giá trị các ô vừa ghi có khớp tuyệt đối không
    const verifyWb = new ExcelJS.Workbook();
    await verifyWb.xlsx.load(Buffer.from(patchedBytes));
    expect(verifyWb.worksheets).toHaveLength(7);
    const ws = verifyWb.getWorksheet('CHI TIẾT HĐ 2026')!;

    expect(ws.getRow(2125).getCell('Q').value).toBe(25000000);
    expect(ws.getRow(2125).getCell('U').value).toBe(128500);
    expect(ws.getRow(2125).getCell('S').value).toBe('GHE MINH TÂM');
    expect(ws.getRow(2125).getCell('W').value).toBe('ĐANG NHẬN');
    expect(ws.getRow(2126).getCell('W').value).toBe('MỚI');

    expect(ws.getRow(2193).getCell('Q').value).toBe(30000000);
    expect(ws.getRow(2193).getCell('U').value).toBe(145000);
    expect((ws.getRow(2193).getCell('H').value as Date).toISOString().slice(0, 10)).toBe(
      '2026-12-06'
    );
    expect(ws.getRow(2193).getCell('W').value).toBe('ĐANG NHẬN');

    expect(ws.getRow(2132).getCell('Q').value).toBe(114000000);
    expect(ws.getRow(2132).getCell('U').value).toBe(565000);
    expect(ws.getRow(2132).getCell('S').value).toBe('NGUYÊN NGUYÊN 01\nNGUYÊN NGUYÊN 08');
    expect(ws.getRow(2132).getCell('W').value).toBe('HẾT HĐ');
    expect(ws.getRow(2133).getCell('W').value).toBe('HẾT HĐ');
    expect(ws.getRow(2135).getCell('W').value).toBe('HẾT HĐ');

    // 3. Đối chiếu ngay với hàm tạo Báo Cáo Hợp Đồng: ngày 09/12..12/12 phải tự động trừ bỏ LIÊN CAI LẬY!
    const report = generateContractReportFromExcelBuffer(Buffer.from(patchedBytes), {
      reportDate: '2026-12-07',
      fromDate: '2026-12-09',
      toDate: '2026-12-12',
    });
    const d09 = report.days.find((d) => d.dateIso === '2026-12-09')!;
    // Trước khi trừ: 470.000 kg lúa khô OM18; trừ LIÊN CAI LẬY (150.000 kg) -> còn 320.000 kg! Tổng ngày = 590.000 kg
    expect(d09.items.find((x) => x.label === 'Lúa khô OM18')?.kg).toBe(320000);
    expect(d09.totalKg).toBe(590000);
  });

  it.skipIf(!HAS_DEDUCTION_REAL_FILES)('bảo toàn công thức cộng sẵn (R2075) và không làm hỏng calcChain.xml khi cộng dồn', () => {
    const contractBuf = fs.readFileSync(CONTRACT_PATH);
    const patchedBytes = applyContractDeductionPatchesToWorkbook(
      contractBuf,
      'CHI TIẾT HĐ 2026',
      [
        {
          rowNumber: 2075,
          addedDeposit: 5000000,
          addedKg: 12000,
          appendVehiclesText: 'GHE BỔ SUNG',
          deductDateIso: '2026-12-06',
          contractKgForRemainingCache: 150000,
        },
      ]
    );
    const patchedZip = new PizZip(patchedBytes);
    const s3 = patchedZip.file('xl/worksheets/sheet3.xml')!.asText();
    expect(s3).toContain('<f>10000000+35000000+5000000</f><v>50000000</v>');
    expect(s3).toContain('<f>47506+172159+12000</f><v>231665</v>');
  });

  it.skipIf(!HAS_DEDUCTION_REAL_FILES)('không bị mất hoặc dư vài đồng khi tổng hợp tiền cọc/khối lượng của hợp đồng nhiều dòng có công thức chia lẻ (vd LOAN KIÊN GIANG 200tr, SANG THẠNH HÓA 80tr)', () => {
    const contractBuf = fs.readFileSync(CONTRACT_PATH);
    const parsed = parseContractWorkbookForDeduction(contractBuf);

    // LOAN KIÊN GIANG 01/HT (rows 2155..2165): mỗi dòng = I*M ra 27.272.727,27... / 18.181.818,18... / 9.090.909,09...
    // Cộng từng dòng đã làm tròn sẽ ra 199.999.998 (mất 2đ); cộng gốc trước mới ra đúng 200.000.000đ tròn.
    const loanGroup = parsed.groups.find(
      (g) => g.supplier.includes('LOAN KIÊN GIANG') && g.contractNo.includes('01/HT') && !g.isFullyClosed
    )!;
    expect(loanGroup).toBeDefined();
    expect(loanGroup.totalDeposit).toBe(200000000);
    expect(loanGroup.totalContractKg).toBe(1100000);

    // SANG THẠNH HÓA 03/HT (rows 2052..2056): 80.000.000đ tròn (lỗi cũ làm tròn từng dòng cho ra 80.000.001đ -> trừ đủ 80tr không HẾT HĐ)
    const sang03Group = parsed.groups.find(
      (g) => g.supplier.includes('SANG THẠNH HÓA') && g.contractNo.includes('03/HT') && !g.isFullyClosed
    )!;
    expect(sang03Group).toBeDefined();
    expect(sang03Group.totalDeposit).toBe(80000000);

    const exactFinishProposals = buildDeductionProposals(
      [
        {
          id: 'test-sang-exact',
          source: 'fresh',
          rowNumber: 9100,
          soHd: '03',
          ngayCanIso: '2026-12-06',
          ngayCanDmy: '06/12/2026',
          nhanVienThuMua: 'THỨC',
          nhaCungCap: 'SANG THẠNH HÓA',
          phuongTien: 'GHE TEST 1',
          loaiLua: 'OM18',
          soLuongKg: 135000.4,
          truCoc: 26666666.6667,
          tamUng: 0,
          nganHang: 'VIETINBANK',
          ghiChu: '',
        },
        {
          id: 'test-sang-exact-2',
          source: 'fresh',
          rowNumber: 9101,
          soHd: '03',
          ngayCanIso: '2026-12-06',
          ngayCanDmy: '06/12/2026',
          nhanVienThuMua: 'THỨC',
          nhaCungCap: 'SANG THẠNH HÓA',
          phuongTien: 'GHE TEST 2',
          loaiLua: 'OM18',
          soLuongKg: 134999.6,
          truCoc: 53333333.3333,
          tamUng: 0,
          nganHang: 'VIETINBANK',
          ghiChu: '',
        },
      ],
      parsed.groups,
      '2026-12-06'
    );

    const sangProp = exactFinishProposals.find((p) => p.matchedGroupId === sang03Group.groupId)!;
    expect(sangProp.totalAddedKg).toBe(270000);
    expect(sangProp.totalAddedDeposit).toBe(80000000);
    expect(sangProp.rowStates.every((r) => r.newStatus === 'HẾT HĐ')).toBe(true);

    // Kiểm tra đọc trực tiếp từ buffer Excel có công thức chia lẻ cọc ở file Lúa Tươi -> tổng đúng 100.000.000đ tròn
    const wb = XLSX.utils.book_new();
    const sheetData = [
      ['SỐ HĐ', 'NGÀY CÂN', 'NHÂN VIÊN THU MUA', 'KHÁCH HÀNG', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'SỐ LƯỢNG', 'GIÁ', 'THÀNH TIỀN', 'TRỪ TẠM ỨNG', 'TRỪ CỌC', 'TẠM ỨNG'],
      ['01', '2026-12-06', 'ĐẠT', 'DÂN MỘC HÓA', 'GHE 1', 'OM18', 'L1', 50000.4, 7600, 380003040, 0, 100000000 / 3, 0],
      ['01', '2026-12-06', 'ĐẠT', 'DÂN MỘC HÓA', 'GHE 2', 'OM18', 'L2', 49999.6, 7600, 379996960, 0, (100000000 * 2) / 3, 0],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetData), 'LUA TUOI (2)');
    const freshMiniBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const miniExtract = extractRiceIntakeForDate(freshMiniBuf, null, '2026-12-06');
    const miniProposals = buildDeductionProposals(miniExtract.contractSlips, parsed.groups, '2026-12-06');
    expect(miniProposals).toHaveLength(1);
    expect(miniProposals[0].totalAddedKg).toBe(100000);
    expect(miniProposals[0].totalAddedDeposit).toBe(100000000);
  });

  it('xử lý đầy đủ trích xuất, ghép hợp đồng và tạo kế hoạch trừ cọc trên workbook Excel tổng hợp', () => {
    const freshWb = XLSX.utils.book_new();
    const freshRows = [
      ['SỐ HĐ', 'NGÀY CÂN', 'NHÂN VIÊN THU MUA', 'KHÁCH HÀNG', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'SỐ LƯỢNG', 'GIÁ', 'THÀNH TIỀN', 'TRỪ TẠM ỨNG', 'TRỪ CỌC', 'TẠM ỨNG', 'NGÂN HÀNG', 'GHI CHÚ'],
      ['01', '06/12/2026', 'ĐẠT', 'DÂN MỘC HÓA', 'GHE TEST 01', 'OM18', 'DMH06122601', 120000, 7500, 900000000, 0, 30000000, 0, 'VIETINBANK', ''],
      ['00', '06/12/2026', 'ĐẠT', 'KHÁCH LẺ', 'XE TEST 02', '5451', 'KL06122601', 15000, 7200, 108000000, 0, 0, 0, 'VCB', ''],
    ];
    XLSX.utils.book_append_sheet(freshWb, XLSX.utils.aoa_to_sheet(freshRows), 'LUA TUOI (2)');
    const freshBuf = XLSX.write(freshWb, { type: 'buffer', bookType: 'xlsx' });

    const contractWb = XLSX.utils.book_new();
    const contractRows = [
      [''],
      ['KCS KÝ HĐ', 'NGÀY KÝ', 'SỐ HĐ', 'LOẠI HỢP ĐỒNG (GIÁ)', 'NHÀ CUNG CẤP', 'LOẠI HỢP ĐỒNG (LÚA)', 'LOẠI LÚA', 'NGÀY NHẬN HÀNG DỰ KIẾN', 'SỐ LƯỢNG HĐ KG', 'ĐƠN GIÁ', '', '', '', 'TIỀN CỌC', '', '', 'TRỪ CỌC', 'NGÀY TRỪ CỌC', 'PHƯƠNG TIỆN', '', 'SỐ LƯỢNG THỰC TẾ NHẬN', 'SỐ LƯỢNG CÒN LẠI', 'TRẠNG THÁI HĐ', 'GHI CHÚ'],
      ['ĐẠT', '01/12/2026', '01/HT', 'CỐ ĐỊNH', 'DÂN MỘC HÓA', 'LÚA TƯƠI', 'OM18', '06/12/2026', 120000, 7500, '', '', '', 30000000, '', '', 0, '', '', '', 0, 120000, 'MỚI', ''],
    ];
    XLSX.utils.book_append_sheet(contractWb, XLSX.utils.aoa_to_sheet(contractRows), 'CHI TIẾT HĐ 2026');
    const contractBuf = XLSX.write(contractWb, { type: 'buffer', bookType: 'xlsx' });

    const extracted = extractRiceIntakeForDate(freshBuf, null, '2026-12-06');
    expect(extracted.contractSlips).toHaveLength(1);
    expect(extracted.outsideOrNoContractSlips).toHaveLength(1);

    const parsed = parseContractWorkbookForDeduction(contractBuf);
    expect(parsed.groups).toHaveLength(1);

    const proposals = buildDeductionProposals(extracted.contractSlips, parsed.groups, '2026-12-06');
    expect(proposals).toHaveLength(1);
    expect(proposals[0].totalAddedKg).toBe(120000);
    expect(proposals[0].totalAddedDeposit).toBe(30000000);
    expect(proposals[0].rowStates[0].newStatus).toBe('HẾT HĐ');
  });
});
