import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { parseDailyPlanWorkbook } from '../lib/rice-progress/daily-plan-parser';
import { buildProgressExcelBuffer } from '../lib/rice-progress/export-excel';
import { buildProgressReport } from '../lib/rice-progress/progress-aggregator';
import { DailyIntakeKhoRow, DailyIntakeTuoiRow } from '../lib/rice-payroll/daily-intake-report';
import { ContractGroup } from '../lib/contract-deduction/types';
import { PlanCarryoverAdjustment } from '../lib/rice-progress/types';

function makeSyntheticPlanWorkbookBuffer(): ArrayBuffer {
  const wb = XLSX.utils.book_new();

  // Sheet 1: 01.12.2026 (có cả Trong HĐ và Ngoài HĐ, kèm dòng sub-row không STT và dòng TỔNG CỘNG)
  const wsDec1 = XLSX.utils.aoa_to_sheet([
    ['', 'CÔNG TY TNHH XUẤT NHẬP KHẨU CHƠN CHÍNH'],
    ['', '', 'KẾ HOẠCH NHẬN HÀNG NGÀY 01 THÁNG 12 NĂM 2026'],
    [],
    ['STT', 'KCS', 'NHÀ CUNG CẤP', 'SỐ HĐ', 'LOẠI LÚA', 'SỐ LƯỢNG (KG)', 'GIÁ HẾT PHÍ', 'THÀNH TIỀN', 'ĐỊA ĐIỂM', 'GHI CHÚ'],
    [1, 'THUẬN', 'CÔNG LONG ĐỊNH', '01/HT', 'OM18 KHÔ', 200000, 7000, 1400000000, 'LONG ĐỊNH', ''],
    ['', 'THUẬN', 'LÁI NGOÀI A', '00', 'OM18 TƯƠI', 100000, 6500, 650000000, 'TẠI CTY', ''],
    [2, 'ĐÔ', 'CHỐT LÚA', '', '', '', '', '', '', ''],
    ['TỔNG CỘNG:', '', '', '', '', 300000, '', 2050000000, '', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, wsDec1, '01.12.2026 ');

  // Sheet 2: 02.12.2026
  const wsDec2 = XLSX.utils.aoa_to_sheet([
    ['', 'CÔNG TY TNHH XUẤT NHẬP KHẨU CHƠN CHÍNH'],
    [],
    [],
    ['STT', 'KCS', 'NHÀ CUNG CẤP', 'SỐ HĐ', 'LOẠI LÚA', 'SỐ LƯỢNG (KG)', 'GIÁ', 'THÀNH TIỀN', 'ĐỊA ĐIỂM', 'GHI CHÚ'],
    [1, 'ĐÔ', 'AN GÒ QUAO', '01/HT', 'OM18 KHÔ', 150000, 7100, 1065000000, '', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, wsDec2, '02.12.2026');

  // Sheet rác phải bỏ qua
  const wsTrash = XLSX.utils.aoa_to_sheet([['NHÁP', 'KHÔNG ĐỌC']]);
  XLSX.utils.book_append_sheet(wb, wsTrash, 'Sheet1');

  // Sheet tháng khác (01.11.2026) để test chế độ năm
  const wsNov = XLSX.utils.aoa_to_sheet([
    [],
    [],
    [],
    ['STT', 'KCS', 'NHÀ CUNG CẤP', 'SỐ HĐ', 'LOẠI LÚA', 'SỐ LƯỢNG (KG)'],
    [1, 'NHÂN', 'SANG THẠNH HÓA', '02/HT', 'NẾP 4625 TƯƠI', 80000],
  ]);
  XLSX.utils.book_append_sheet(wb, wsNov, '01.11.2026');

  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

describe('rice-progress parser and aggregator', () => {
  it('parses valid DD.MM.YYYY sheets (including trailing spaces) and skips non-date sheets', () => {
    const buf = makeSyntheticPlanWorkbookBuffer();
    const parsed = parseDailyPlanWorkbook(buf);

    expect(parsed.totalSheetsScanned).toBe(4);
    expect(parsed.validDateSheetsCount).toBe(3);
    expect(parsed.skippedSheets).toContain('Sheet1');

    const dec1 = parsed.days.find((d) => d.dateIso === '2026-12-01');
    expect(dec1).toBeDefined();
    expect(dec1?.contractKg).toBe(200000);
    expect(dec1?.outsideKg).toBe(100000);
    expect(dec1?.totalKg).toBe(300000);
    expect(dec1?.items).toHaveLength(2);
  });

  it('aggregates range, month, and year modes with missing-tab & anomaly detection', () => {
    const parsed = parseDailyPlanWorkbook(makeSyntheticPlanWorkbookBuffer());

    const tuoiRows: DailyIntakeTuoiRow[] = [
      {
        id: 't1',
        hd: '00',
        ngayCan: '01/12/2026',
        loaiLua: 'OM18',
        slKg: 80000,
        diaDiemSay: 'CS1',
      },
      {
        id: 't2',
        hd: '01/HT',
        ngayCan: '05/12/2026', // thiếu tab kế hoạch 05.12.2026
        loaiLua: 'OM18',
        slKg: 50000,
        diaDiemSay: 'CS2',
      },
    ];

    const khoRows: DailyIntakeKhoRow[] = [
      {
        id: 'k1',
        hd: '01/HT',
        ngayCan: '01/12/2026',
        loaiLua: 'OM18',
        slKg: 180000,
        phuongTien: 'AG-1234',
        isPendingVehicle: false,
      },
      {
        id: 'k2',
        hd: '01/HT',
        ngayCan: '02/12/2026',
        loaiLua: 'OM18',
        slKg: 150000,
        phuongTien: 'KG-5678',
        isPendingVehicle: true,
      },
    ];

    const contractGroups: ContractGroup[] = [
      {
        groupId: 'g1',
        supplier: 'CÔNG LONG ĐỊNH',
        supplierNorm: 'cong long dinh',
        contractNo: '01/HT',
        contractNoNorm: '1',
        signDateIso: '2026-11-23',
        riceCategory: 'LÚA KHÔ',
        variety: 'OM18',
        totalContractKg: 200000,
        totalDeposit: 50000000,
        existingDeductedDeposit: 50000000,
        existingReceivedKg: 200000,
        isFullyClosed: true,
        rows: [
          {
            rowNumber: 2101,
            kcs: 'THUẬN',
            signDateIso: '2026-11-23',
            contractNo: '01/HT',
            priceType: 'CỐ ĐỊNH',
            supplier: 'CÔNG LONG ĐỊNH',
            riceCategory: 'LÚA KHÔ',
            variety: 'OM18',
            expectedDateIso: '2026-12-01',
            contractKg: 200000,
            unitPrice: 7000,
            depositTotal: 50000000,
            existingDeductedDeposit: 27000000,
            existingDeductDateIso: '2026-12-01',
            existingVehicles: 'AG-1234',
            existingReceivedKg: 135030,
            existingRemainingKg: 64970,
            status: 'HẾT HĐ',
            note: '',
          },
          {
            rowNumber: 2104,
            kcs: 'THUẬN',
            signDateIso: '2026-11-23',
            contractNo: '01/HT',
            priceType: 'CỐ ĐỊNH',
            supplier: 'CÔNG LONG ĐỊNH',
            riceCategory: 'LÚA KHÔ',
            variety: 'OM18',
            expectedDateIso: '',
            contractKg: 0,
            unitPrice: 7000,
            depositTotal: 0,
            existingDeductedDeposit: 24000000,
            existingDeductDateIso: '2026-12-04',
            existingVehicles: '',
            existingReceivedKg: 129030,
            existingRemainingKg: 0,
            status: 'HẾT HĐ',
            note: '',
          },
        ],
      },
    ];

    const monthReport = buildProgressReport({
      planDays: parsed.days,
      tuoiRows,
      khoRows,
      contractRows: contractGroups.flatMap((g) => g.rows),
      contractGroups,
      mode: 'month',
      monthKey: '12/2026',
    });

    expect(monthReport.totals.planTotalKg).toBe(450000);
    expect(monthReport.totals.planContractKg).toBe(350000);
    expect(monthReport.totals.planOutsideKg).toBe(100000);
    expect(monthReport.totals.actualTotalKg).toBe(460000);
    expect(monthReport.totals.actualContractKg).toBe(380000);
    expect(monthReport.totals.actualOutsideKg).toBe(80000);
    expect(monthReport.missingPlanDatesDmy).toEqual(['05/12/2026']);
    expect(monthReport.pendingVehiclesCount).toBe(1);
    expect(monthReport.anomalies.some((a) => a.kind === 'unscheduled_actual' && a.rowNumber === 2104)).toBe(true);

    // Kiểm tra quy ước: cọc trừ hết là HẾT HĐ dù quên đổi trạng thái
    const forgotStatusGroup: ContractGroup = {
      ...contractGroups[0],
      groupId: 'g2',
      contractNo: '02/HT',
      isFullyClosed: false, // quên sửa trạng thái vẫn để ĐANG NHẬN
      totalDeposit: 30000000,
      existingDeductedDeposit: 30000000,
      rows: [
        {
          ...contractGroups[0].rows[0],
          rowNumber: 2201,
          contractNo: '02/HT',
          expectedDateIso: '2026-12-01',
          contractKg: 100000,
          existingReceivedKg: 95000,
          status: 'ĐANG NHẬN',
        },
        {
          ...contractGroups[0].rows[0],
          rowNumber: 2202,
          contractNo: '02/HT',
          expectedDateIso: '2026-12-02',
          contractKg: 50000,
          existingReceivedKg: 0,
          status: 'ĐANG NHẬN',
        },
      ],
    };
    const forgotStatusReport = buildProgressReport({
      planDays: parsed.days,
      tuoiRows,
      khoRows,
      contractRows: forgotStatusGroup.rows,
      contractGroups: [forgotStatusGroup],
      mode: 'month',
      monthKey: '12/2026',
    });
    expect(
      forgotStatusReport.anomalies.some(
        (a) => a.kind === 'closed_early_zero_row' && a.rowNumber === 2202 && a.status === 'HẾT CỌC'
      )
    ).toBe(true);

    // Kiểm tra cảnh báo nhận sớm: lịch ngày 02/12 có AN GÒ QUAO (01/HT), nhưng File HĐ dự kiến tận 05/12
    const earlyPlanGroup: ContractGroup = {
      ...contractGroups[0],
      groupId: 'g3',
      supplier: 'AN GÒ QUAO',
      supplierNorm: 'an go quao',
      contractNo: '01/HT',
      contractNoNorm: '1',
      isFullyClosed: false,
      totalDeposit: 30000000,
      existingDeductedDeposit: 0,
      existingReceivedKg: 0,
      rows: [
        {
          ...contractGroups[0].rows[0],
          rowNumber: 2301,
          supplier: 'AN GÒ QUAO',
          contractNo: '01/HT',
          expectedDateIso: '2026-12-05',
          contractKg: 150000,
          existingReceivedKg: 0,
          existingDeductedDeposit: 0,
          existingDeductDateIso: '',
          status: 'MỚI',
        },
      ],
    };
    const earlyReport = buildProgressReport({
      planDays: parsed.days,
      tuoiRows,
      khoRows,
      contractRows: earlyPlanGroup.rows,
      contractGroups: [earlyPlanGroup],
      mode: 'month',
      monthKey: '12/2026',
    });
    expect(
      earlyReport.anomalies.some(
        (a) => a.kind === 'plan_earlier_than_contract' && a.supplier === 'AN GÒ QUAO'
      )
    ).toBe(true);

    // Kiểm tra điều chỉnh xe cù lại / mưa dở dang: dời 70 tấn từ 01/12 (LÁI NGOÀI A 100 tấn) sang 02/12
    const dec1Item = parsed.days.find((d) => d.dateIso === '2026-12-01')?.items[1];
    expect(dec1Item).toBeDefined();
    const carryovers: PlanCarryoverAdjustment[] = [
      {
        id: 'c1',
        fromDateIso: '2026-12-01',
        toDateIso: '2026-12-02',
        itemId: dec1Item!.id,
        supplier: dec1Item!.supplier,
        contractNo: dec1Item!.contractNo,
        isOutsideContract: dec1Item!.isOutsideContract,
        kcs: dec1Item!.kcs,
        variety: dec1Item!.variety,
        originalKg: 100000,
        movedKg: 70000,
        deductOnly: false,
        note: 'Mưa nhận 30 tấn, còn 70 tấn mai nhận tiếp',
        createdAt: '2026-12-07T08:00:00Z',
      },
    ];
    const carryReport = buildProgressReport({
      planDays: parsed.days,
      tuoiRows,
      khoRows,
      carryovers,
      mode: 'month',
      monthKey: '12/2026',
    });
    const d1 = carryReport.dailyRows.find((r) => r.dateIso === '2026-12-01');
    const d2 = carryReport.dailyRows.find((r) => r.dateIso === '2026-12-02');
    expect(d1?.planOutsideKg).toBe(30000);
    expect(d2?.planOutsideKg).toBe(70000);
    expect(carryReport.totals.planTotalKg).toBe(450000);
    expect(carryReport.zaloShortText).toContain('* Ghi chú:');
    expect(carryReport.zaloShortText).toContain('cù lại 70 tấn');
    expect(carryReport.zaloShortText).toContain('02/12/2026');
    expect(carryReport.zaloDetailText).toContain('* Ghi chú:');
    expect(carryReport.zaloDetailText).toContain('cù lại 70 tấn');

    const carryDayReport = buildProgressReport({
      planDays: parsed.days,
      tuoiRows,
      khoRows,
      carryovers,
      mode: 'day',
      dateIso: '2026-12-01',
    });
    expect(carryDayReport.zaloShortText).toContain('Dạ em gửi, TỔNG HỢP TIẾN ĐỘ NHẬN HÀNG ngày 01/12/2026:');
    expect(carryDayReport.zaloShortText).toContain('- Kế hoạch nhận dự kiến: 230 tấn');
    expect(carryDayReport.zaloShortText).toContain('  + Theo HĐ: 200 tấn | Ngoài HĐ: 30 tấn');
    expect(carryDayReport.zaloShortText).toContain('- Thực tế nhận tổng lượng:');
    expect(carryDayReport.zaloShortText).toContain('  + Theo HĐ:');
    expect(carryDayReport.zaloShortText).toContain('  + Ngoài HĐ:');
    expect(carryDayReport.zaloShortText).toContain(
      `* Ghi chú: Kế hoạch nhận hàng gốc 300 tấn, còn 230 tấn do cù lại 70 tấn của ${dec1Item!.supplier} sang ngày 02/12/2026.`
    );
    expect(carryDayReport.zaloDetailText).toContain(
      `* Ghi chú: Kế hoạch nhận hàng gốc 300 tấn, còn 230 tấn do cù lại 70 tấn của ${dec1Item!.supplier} sang ngày 02/12/2026.`
    );

    const yearReport = buildProgressReport({
      planDays: parsed.days,
      tuoiRows,
      khoRows,
      mode: 'year',
      year: '2026',
    });
    expect(yearReport.monthlyRows.map((m) => m.monthKey)).toEqual(['11/2026', '12/2026']);
    expect(yearReport.totals.planTotalKg).toBe(530000);

    const xlsxBytes = buildProgressExcelBuffer(yearReport);
    expect(xlsxBytes.byteLength).toBeGreaterThan(1000);
    expect(xlsxBytes[0]).toBe(0x50); // 'P'
    expect(xlsxBytes[1]).toBe(0x4b); // 'K'
  });

  it('parses the real KẾ HOẠCH NHẬN HÀNG HẰNG NGÀY.xlsx workbook if present', () => {
    const realPath = path.join(process.cwd(), 'KẾ HOẠCH NHẬN HÀNG HẰNG NGÀY.xlsx');
    if (!fs.existsSync(realPath)) return;

    const parsed = parseDailyPlanWorkbook(fs.readFileSync(realPath));
    expect(parsed.validDateSheetsCount).toBeGreaterThan(100);
    const dec1 = parsed.days.find((d) => d.dateIso === '2026-12-01');
    expect(dec1).toBeDefined();
    expect(dec1?.contractKg).toBe(580000);
    expect(dec1?.outsideKg).toBe(320000);
    expect(dec1?.totalKg).toBe(900000);
  });

  it('excludes rows marked KHÔNG NHẬN / K NHẬN in GHI CHÚ or GHI CHÚ PT NHẬN', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['', 'KẾ HOẠCH NHẬN HÀNG THỨ 3 NGÀY 08 THÁNG 12 NĂM 2026'],
      [
        'STT',
        'KCS',
        'NHÀ CUNG CẤP',
        'SỐ HĐ',
        'LOẠI LÚA',
        'SỐ LƯỢNG (KG)',
        'GIÁ HẾT PHÍ',
        'THÀNH TIỀN',
        'ĐỊA ĐIỂM',
        'GHI CHÚ',
        'PHƯƠNG TIỆN NHẬN HÀNG',
        'GHI CHÚ PT NHẬN',
      ],
      [1, 'THỨC', 'LOAN KIÊN GIANG', '01', 'OM18 KHÔ', 180000, 8700, 1566000000, 'AN GIANG', '', '1. NGUYỄN NGUYÊN 15', ''],
      [3, 'ĐẠT', 'THÈM VĨNH ĐẠI', '01', 'OM18 TƯƠI', 140000, 7500, 1050000000, 'TÂY NINH', '', '1. NGUYỄN NGUYÊN 18', 'KHÔNG NHẬN'],
      [4, 'NHƠN', 'LIÊN CAI LẬY', '01', 'OM18 KHÔ', 200000, 8620, 1724000000, 'ĐỒNG THÁP', '', '1. CÙ NGUYÊN NGUYÊN 08', ''],
      [5, 'MINH', 'VŨ TẤN HỒNG', '00', 'ĐT8 TƯƠI', 35000, 7600, 266000000, 'CÔNG TY', 'NHẬN LÚA XE', '', ''],
      [6, 'MINH', 'LÁI BỊ HỦY', '00', 'ĐT8 TƯƠI', 50000, 7600, 380000000, 'CÔNG TY', 'k nhận', '', ''],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, '08.12.2026');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const parsed = parseDailyPlanWorkbook(buf);
    const dec8 = parsed.days.find((d) => d.dateIso === '2026-12-08');
    expect(dec8).toBeDefined();
    expect(dec8?.items.map((it) => it.supplier)).toEqual([
      'LOAN KIÊN GIANG',
      'LIÊN CAI LẬY',
      'VŨ TẤN HỒNG',
    ]);
    expect(dec8?.contractKg).toBe(380000);
    expect(dec8?.outsideKg).toBe(35000);
    expect(dec8?.totalKg).toBe(415000);
  });

  it('tính và xuất báo cáo Trong HĐ / Ngoài HĐ sạch đẹp khi không nạp File Kế Hoạch Ngày', () => {
    const noPlanReport = buildProgressReport({
      planDays: [],
      tuoiRows: [
        {
          rowIndex: 1,
          ngayCan: '13/12/2026',
          kcs: 'ĐẠT',
          khachHang: 'ANH A',
          loaiLua: 'OM18',
          hd: '01/HT',
          slKg: 120000,
          gia: 7000,
          tien: 840000000,
          isHomePaddy: false,
        },
        {
          rowIndex: 2,
          ngayCan: '13/12/2026',
          kcs: 'MINH',
          khachHang: 'MUA NGOÀI B',
          loaiLua: 'ĐT8',
          hd: '00',
          slKg: 50000,
          gia: 7000,
          tien: 350000000,
          isHomePaddy: false,
        },
      ],
      khoRows: [
        {
          rowIndex: 1,
          ngayCan: '13/12/2026',
          kcs: 'NHÂN',
          khachHang: 'ANH C',
          phuongTien: 'GHE 1',
          loaiLua: 'OM18',
          hd: '02/HT',
          slKg: 80000,
          gia: 8500,
          tien: 680000000,
          isPendingVehicle: false,
          isHomePaddy: false,
        },
      ],
      mode: 'day',
      dateIso: '2026-12-13',
    });

    expect(noPlanReport.totals.actualTotalKg).toBe(250000);
    expect(noPlanReport.totals.actualContractKg).toBe(200000);
    expect(noPlanReport.totals.actualOutsideKg).toBe(50000);
    expect(noPlanReport.zaloShortText).toContain('TỔNG HỢP LƯỢNG LÚA THỰC NHẬN ngày 13/12/2026:');
    expect(noPlanReport.zaloShortText).toContain('- Tổng thực nhận: 250 tấn');
    expect(noPlanReport.zaloShortText).toContain('+ Trong hợp đồng: 200 tấn');
    expect(noPlanReport.zaloShortText).toContain('+ Ngoài hợp đồng: 50 tấn');
    expect(noPlanReport.zaloShortText).not.toContain('Kế hoạch nhận dự kiến: 0 tấn');
    expect(noPlanReport.zaloShortText).not.toContain('chưa có tab kế hoạch');
    expect(noPlanReport.zaloDetailText).toContain('Trong hợp đồng: 200.000 kg (200 tấn)');
    expect(noPlanReport.zaloDetailText).toContain("Ngoài hợp đồng ('00): 50.000 kg (50 tấn)");

    // Khi nhập tay kế hoạch dự kiến (Trong HĐ 250 tấn, Ngoài HĐ 100 tấn) -> tính đúng % Đạt
    const manualPlanReport = buildProgressReport({
      planDays: [],
      tuoiRows: [
        {
          rowIndex: 1,
          ngayCan: '13/12/2026',
          kcs: 'ĐẠT',
          khachHang: 'ANH A',
          loaiLua: 'OM18',
          hd: '01/HT',
          slKg: 200000,
          gia: 7000,
          tien: 1400000000,
          isHomePaddy: false,
        },
        {
          rowIndex: 2,
          ngayCan: '13/12/2026',
          kcs: 'MINH',
          khachHang: 'MUA NGOÀI B',
          loaiLua: 'ĐT8',
          hd: '00',
          slKg: 50000,
          gia: 7000,
          tien: 350000000,
          isHomePaddy: false,
        },
      ],
      khoRows: [],
      mode: 'day',
      dateIso: '2026-12-13',
      manualPlan: {
        contractKg: 250000,
        outsideKg: 100000,
      },
    });

    expect(manualPlanReport.totals.planTotalKg).toBe(350000);
    expect(manualPlanReport.totals.pctContract).toBe(80);
    expect(manualPlanReport.totals.pctOutside).toBe(50);
    expect(manualPlanReport.zaloShortText).toContain('Kế hoạch nhận dự kiến: 350 tấn');
    expect(manualPlanReport.zaloShortText).toContain('Theo HĐ: 200 tấn => Đạt 80,0%');
    expect(manualPlanReport.zaloShortText).toContain('Ngoài HĐ: 50 tấn => Đạt 50,0%');
  });

  it('đếm và hiển thị phương tiện lúa tươi (và kết hợp lúa khô) chưa về chờ thanh toán trong Báo Cáo Tiến Độ', () => {
    const freshOnly = buildProgressReport({
      planDays: [],
      tuoiRows: [
        {
          id: 't-p1',
          hd: '01',
          ngayCan: '27/12/2026',
          loaiLua: 'OM18',
          slKg: 50000,
          diaDiemSay: '',
          phuongTien: 'GHE TUYẾT',
          isPendingVehicle: true,
        },
      ],
      khoRows: [],
      mode: 'day',
      dateIso: '2026-12-27',
    });

    expect(freshOnly.pendingVehiclesCount).toBe(1);
    expect(freshOnly.pendingTuoiVehiclesCount).toBe(1);
    expect(freshOnly.pendingKhoVehiclesCount).toBe(0);
    expect(freshOnly.zaloDetailText).toContain(
      '* Ghi chú: hiện còn 01 phương tiện lúa tươi chưa về, chờ thanh toán.'
    );

    const both = buildProgressReport({
      planDays: [],
      tuoiRows: [
        {
          id: 't-p1',
          hd: '01',
          ngayCan: '27/12/2026',
          loaiLua: 'OM18',
          slKg: 50000,
          diaDiemSay: '',
          phuongTien: 'GHE TUYẾT',
          isPendingVehicle: true,
        },
      ],
      khoRows: [
        {
          id: 'k-p1',
          hd: '01',
          ngayCan: '27/12/2026',
          loaiLua: 'OM18',
          slKg: 80000,
          phuongTien: 'NGUYÊN NGUYÊN 01',
          isPendingVehicle: true,
        },
      ],
      mode: 'day',
      dateIso: '2026-12-27',
    });

    expect(both.pendingVehiclesCount).toBe(2);
    expect(both.zaloDetailText).toContain(
      '* Ghi chú: hiện còn 02 phương tiện chưa về, chờ thanh toán (01 lúa tươi, 01 lúa khô).'
    );
  });
});
