import XLSX from 'xlsx-js-style';
import { sanitizeExcelCell } from '@/lib/excel/sanitizeCell';
import { ProgressReportResult } from './types';

function styleHeaderRow(ws: XLSX.WorkSheet, rowIdx: number, colCount: number) {
  for (let c = 0; c < colCount; c++) {
    const addr = XLSX.utils.encode_cell({ r: rowIdx, c });
    if (!ws[addr]) continue;
    ws[addr].s = {
      font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 11 },
      fill: { fgColor: { rgb: '0F766E' } },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      border: {
        top: { style: 'thin', color: { rgb: 'CBD5E1' } },
        bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
        left: { style: 'thin', color: { rgb: 'CBD5E1' } },
        right: { style: 'thin', color: { rgb: 'CBD5E1' } },
      },
    };
  }
}

function styleTotalRow(ws: XLSX.WorkSheet, rowIdx: number, colCount: number) {
  for (let c = 0; c < colCount; c++) {
    const addr = XLSX.utils.encode_cell({ r: rowIdx, c });
    if (!ws[addr]) continue;
    ws[addr].s = {
      font: { bold: true, color: { rgb: '0F172A' }, sz: 11 },
      fill: { fgColor: { rgb: 'CCFBF1' } },
      border: {
        top: { style: 'medium', color: { rgb: '0F766E' } },
        bottom: { style: 'medium', color: { rgb: '0F766E' } },
        left: { style: 'thin', color: { rgb: 'CBD5E1' } },
        right: { style: 'thin', color: { rgb: 'CBD5E1' } },
      },
    };
  }
}

export function buildProgressExcelBuffer(report: ProgressReportResult): Uint8Array {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Tiến độ theo ngày (hoặc theo tháng nếu đang xem năm)
  if (report.mode === 'year' && report.monthlyRows.length > 0) {
    const headers = [
      'Tháng',
      'Số ngày có KH',
      'Số ngày có cân',
      'KH Tổng (kg)',
      'KH Trong HĐ (kg)',
      'KH Ngoài HĐ (kg)',
      'Thực nhận Tổng (kg)',
      'Thực nhận HĐ (kg)',
      'Thực nhận Ngoài HĐ (kg)',
      'Chênh lệch (kg)',
      'Đạt Tổng (%)',
      'Đạt HĐ (%)',
      'Đạt Ngoài (%)',
    ];
    const aoa: unknown[][] = [
      [`BÁO CÁO TIẾN ĐỘ & THU MUA ${report.periodLabel.toUpperCase()}`],
      [],
      headers,
      ...report.monthlyRows.map((m) => [
        m.monthLabel,
        m.daysWithPlan,
        m.daysWithActual,
        Math.round(m.planTotalKg),
        Math.round(m.planContractKg),
        Math.round(m.planOutsideKg),
        Math.round(m.actualTotalKg),
        Math.round(m.actualContractKg),
        Math.round(m.actualOutsideKg),
        Math.round(m.diffTotalKg),
        m.pctTotal !== null ? `${m.pctTotal}%` : '-',
        m.pctContract !== null ? `${m.pctContract}%` : '-',
        m.pctOutside !== null ? `${m.pctOutside}%` : '-',
      ]),
      [
        'TỔNG CỘNG',
        report.monthlyRows.reduce((s, r) => s + r.daysWithPlan, 0),
        report.monthlyRows.reduce((s, r) => s + r.daysWithActual, 0),
        Math.round(report.totals.planTotalKg),
        Math.round(report.totals.planContractKg),
        Math.round(report.totals.planOutsideKg),
        Math.round(report.totals.actualTotalKg),
        Math.round(report.totals.actualContractKg),
        Math.round(report.totals.actualOutsideKg),
        Math.round(report.totals.diffTotalKg),
        report.totals.pctTotal !== null ? `${report.totals.pctTotal}%` : '-',
        report.totals.pctContract !== null ? `${report.totals.pctContract}%` : '-',
        report.totals.pctOutside !== null ? `${report.totals.pctOutside}%` : '-',
      ],
    ];
    const wsMonth = XLSX.utils.aoa_to_sheet(aoa);
    wsMonth['!cols'] = headers.map((_, idx) => ({ wch: idx === 0 ? 18 : 18 }));
    styleHeaderRow(wsMonth, 2, headers.length);
    styleTotalRow(wsMonth, aoa.length - 1, headers.length);
    XLSX.utils.book_append_sheet(wb, wsMonth, 'TONG HOP THANG');
  }

  // Sheet chi tiết từng ngày
  const dayHeaders = [
    'Ngày',
    'Có tab KH',
    'KH Tổng (kg)',
    'KH Trong HĐ (kg)',
    'KH Ngoài HĐ (kg)',
    'Thực nhận Tổng (kg)',
    'Thực nhận HĐ (kg)',
    'Thực nhận Ngoài HĐ (kg)',
    'Lúa Tươi (kg)',
    'Lúa Khô (kg)',
    'Chênh lệch Tổng (kg)',
    'Đạt Tổng (%)',
    'Đạt HĐ (%)',
    'Đạt Ngoài (%)',
    'KH File HĐ (kg)',
    'Thực nhận File HĐ (kg)',
  ];
  const dayAoa: unknown[][] = [
    [`CHI TIẾT TIẾN ĐỘ & THU MUA THEO NGÀY (${report.periodLabel.toUpperCase()})`],
    [],
    dayHeaders,
    ...report.dailyRows.map((r) => [
      r.dateDmy,
      r.hasPlanSheet ? 'Có' : 'Thiếu tab',
      Math.round(r.planTotalKg),
      Math.round(r.planContractKg),
      Math.round(r.planOutsideKg),
      Math.round(r.actualTotalKg),
      Math.round(r.actualContractKg),
      Math.round(r.actualOutsideKg),
      Math.round(r.actualTuoiKg),
      Math.round(r.actualKhoKg),
      Math.round(r.diffTotalKg),
      r.pctTotal !== null ? `${r.pctTotal}%` : '-',
      r.pctContract !== null ? `${r.pctContract}%` : '-',
      r.pctOutside !== null ? `${r.pctOutside}%` : '-',
      Math.round(r.contractFilePlanKg),
      Math.round(r.contractFileReceivedKg),
    ]),
    [
      'TỔNG CỘNG',
      '',
      Math.round(report.totals.planTotalKg),
      Math.round(report.totals.planContractKg),
      Math.round(report.totals.planOutsideKg),
      Math.round(report.totals.actualTotalKg),
      Math.round(report.totals.actualContractKg),
      Math.round(report.totals.actualOutsideKg),
      Math.round(report.totals.actualTuoiKg),
      Math.round(report.totals.actualKhoKg),
      Math.round(report.totals.diffTotalKg),
      report.totals.pctTotal !== null ? `${report.totals.pctTotal}%` : '-',
      report.totals.pctContract !== null ? `${report.totals.pctContract}%` : '-',
      report.totals.pctOutside !== null ? `${report.totals.pctOutside}%` : '-',
      Math.round(report.totals.contractFilePlanKg),
      Math.round(report.totals.contractFileReceivedKg),
    ],
  ];
  const wsDay = XLSX.utils.aoa_to_sheet(dayAoa);
  wsDay['!cols'] = dayHeaders.map((_, idx) => ({ wch: idx === 0 ? 14 : 18 }));
  styleHeaderRow(wsDay, 2, dayHeaders.length);
  styleTotalRow(wsDay, dayAoa.length - 1, dayHeaders.length);
  XLSX.utils.book_append_sheet(wb, wsDay, 'TIEN DO NGAY');

  // Sheet KCS
  if (report.byKcs.length > 0) {
    const kcsHeaders = ['KCS', 'Số chuyến/lô', 'KH Tổng (kg)', 'KH Trong HĐ (kg)', 'KH Ngoài HĐ (kg)'];
    const kcsAoa: unknown[][] = [
      kcsHeaders,
      ...report.byKcs.map((k) => [
        sanitizeExcelCell(k.kcs),
        k.tripCount,
        Math.round(k.planTotalKg),
        Math.round(k.planContractKg),
        Math.round(k.planOutsideKg),
      ]),
    ];
    const wsKcs = XLSX.utils.aoa_to_sheet(kcsAoa);
    wsKcs['!cols'] = kcsHeaders.map(() => ({ wch: 20 }));
    styleHeaderRow(wsKcs, 0, kcsHeaders.length);
    XLSX.utils.book_append_sheet(wb, wsKcs, 'THEO KCS');
  }

  // Sheet Loại Lúa
  if (report.byVariety.length > 0) {
    const varHeaders = ['Loại Lúa', 'Kế hoạch (kg)', 'Thực nhận (kg)', 'Chênh lệch (kg)', 'Đạt (%)'];
    const varAoa: unknown[][] = [
      varHeaders,
      ...report.byVariety.map((v) => [
        sanitizeExcelCell(v.variety),
        Math.round(v.planKg),
        Math.round(v.actualKg),
        Math.round(v.diffKg),
        v.pct !== null ? `${v.pct}%` : '-',
      ]),
    ];
    const wsVar = XLSX.utils.aoa_to_sheet(varAoa);
    wsVar['!cols'] = varHeaders.map((_, idx) => ({ wch: idx === 0 ? 24 : 18 }));
    styleHeaderRow(wsVar, 0, varHeaders.length);
    XLSX.utils.book_append_sheet(wb, wsVar, 'LOAI LUA');
  }

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}
