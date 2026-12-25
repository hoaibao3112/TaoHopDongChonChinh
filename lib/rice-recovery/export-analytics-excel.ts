import ExcelJS from 'exceljs';
import { sanitizeExcelCell } from '@/lib/excel/sanitizeCell';
import {
  computeAutoColumnWidths,
  computeRowHeightPt,
  estimateWrappedLines,
} from './excel-layout';
import { GroupStatsRow, KcsRecoveryAnalyticsResult } from './kcs-analytics';
import { formatDmy } from './vn-text';

const GROUP_COL_BOUNDS: ReadonlyArray<readonly [number, number]> = [
  [6, 8],
  [24, 42],
  [10, 12],
  [18, 22],
  [18, 22],
  [16, 20],
  [20, 24],
  [18, 22],
  [15, 19],
  [28, 44],
];

const LOT_COL_BOUNDS: ReadonlyArray<readonly [number, number]> = [
  [6, 8],
  [14, 16],
  [12, 16],
  [14, 24],
  [24, 40],
  [24, 42],
  [14, 22],
  [20, 32],
  [18, 22],
  [18, 22],
  [14, 18],
  [15, 18],
  [34, 56],
];

function styleHeaderRow(row: ExcelJS.Row, colWidths: number[], headers: string[]) {
  const maxLines = headers.reduce(
    (max, h, idx) => Math.max(max, estimateWrappedLines(h, colWidths[idx] ?? 18, 1.18)),
    1
  );
  row.height = Math.max(36, maxLines * 17 + 12);
  row.eachCell((cell) => {
    cell.font = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });
}

function addGroupSheet(
  wb: ExcelJS.Workbook,
  sheetName: string,
  title: string,
  col1Label: string,
  groups: GroupStatsRow[]
) {
  const ws = wb.addWorksheet(sheetName);
  ws.addRow([title]);
  ws.mergeCells('A1:J1');
  ws.getRow(1).font = { name: 'Times New Roman', size: 14, bold: true, color: { argb: 'FF0F766E' } };
  ws.getRow(1).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  ws.getRow(1).height = 34;
  ws.addRow([]);

  const headers = [
    'STT',
    col1Label,
    'Số lô',
    'Tổng lúa khô (kg)',
    'Cân đầu vào (kg)',
    'Chênh lệch (kg)',
    'TB Thu hồi lúa khô (%)',
    'Chuẩn kỳ vọng (%)',
    'Lệch chuẩn (%)',
    'Đánh giá (Đỏ / Vàng / Đạt)',
  ];
  const dataRows = groups.map((g, idx) => {
    const statusText =
      g.status === 'bad'
        ? `Thấp hơn chuẩn (${g.badCount} lô đỏ)`
        : g.status === 'warn'
          ? `Theo dõi (${g.warnCount} vàng, ${g.badCount} đỏ)`
          : 'Đạt chuẩn';

    return [
      idx + 1,
      sanitizeExcelCell(g.groupKey),
      g.lotCount,
      Math.round(g.totalLuaKhoKg),
      Math.round(g.totalDauVaoKg),
      Math.round(g.totalChenhLechKg),
      g.avgTyLeLuaKho != null ? Number(g.avgTyLeLuaKho.toFixed(2)) : null,
      g.avgBenchmark != null ? Number(g.avgBenchmark.toFixed(2)) : null,
      g.diffFromBenchmark != null ? Number(g.diffFromBenchmark.toFixed(2)) : null,
      sanitizeExcelCell(statusText),
    ];
  });

  const colWidths = computeAutoColumnWidths([headers, ...dataRows], GROUP_COL_BOUNDS, {
    headerRowIndex: 0,
    paddingWch: 5,
    fontFactor: 1.2,
  });

  const hdr = ws.addRow(headers);
  styleHeaderRow(hdr, colWidths, headers);

  dataRows.forEach((vals, idx) => {
    const g = groups[idx];
    const r = ws.addRow(vals);
    r.height = computeRowHeightPt(vals, colWidths, { minHeightPt: 25, lineHeightPt: 17, verticalPadPt: 9 });
    const rowFill = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    r.eachCell((cell, colNumber) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowFill } };
      cell.font = {
        name: 'Times New Roman',
        size: 11,
        bold: g.status === 'bad' && (colNumber === 2 || colNumber === 7 || colNumber === 9),
        color:
          g.status === 'bad' && colNumber >= 7
            ? { argb: 'FFB91C1C' }
            : g.status === 'warn' && colNumber >= 7
              ? { argb: 'FFB45309' }
              : { argb: 'FF0F172A' },
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 1 || colNumber === 3 ? 'center' : colNumber >= 4 && colNumber <= 9 ? 'right' : 'left',
        wrapText: true,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
      if (colNumber === 4 || colNumber === 5 || colNumber === 6) {
        cell.numFmt = '#,##0';
      } else if (colNumber >= 7 && colNumber <= 9) {
        cell.numFmt = '0.00';
      }
    });
  });

  ws.columns = colWidths.map((width) => ({ width }));
  ws.views = [{ state: 'frozen', ySplit: 3 }];
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

/** Tạo file Excel báo cáo đánh giá thu hồi & hao hụt theo KCS, NCC, Vùng, Giống và Chi tiết Lô. */
export async function buildAnalyticsExcelBuffer(
  analytics: KcsRecoveryAnalyticsResult,
  periodLabel: string
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();

  addGroupSheet(wb, 'Theo KCS', `ĐÁNH GIÁ THU HỒI THEO KCS (${periodLabel})`, 'KCS', analytics.byKcs);
  addGroupSheet(wb, 'Theo NCC', `ĐÁNH GIÁ THU HỒI THEO NHÀ CUNG CẤP (${periodLabel})`, 'Nhà cung cấp', analytics.bySupplier);
  addGroupSheet(wb, 'Theo Vùng', `ĐÁNH GIÁ THU HỒI THEO VÙNG / ĐỊA ĐIỂM (${periodLabel})`, 'Vùng / Địa điểm cân', analytics.byRegion);
  addGroupSheet(wb, 'Theo Giống Lúa', `ĐÁNH GIÁ THU HỒI THEO GIỐNG LÚA (${periodLabel})`, 'Giống lúa', analytics.byVariety);

  const wsLots = wb.addWorksheet('Chi Tiết Mã Lô');
  wsLots.addRow([`CHI TIẾT TỪNG MÃ LÔ (${periodLabel})`]);
  wsLots.mergeCells('A1:M1');
  wsLots.getRow(1).font = { name: 'Times New Roman', size: 14, bold: true, color: { argb: 'FF0F766E' } };
  wsLots.getRow(1).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  wsLots.getRow(1).height = 34;
  wsLots.addRow([]);

  const lotHeaders = [
    'STT',
    'Ngày xay',
    'Nguồn',
    'KCS',
    'Nhà cung cấp',
    'Vùng / Địa điểm',
    'Giống lúa',
    'Mã lô',
    'Tổng lúa khô (kg)',
    'Thu hồi lúa khô (%)',
    'Chuẩn (%)',
    'Lệch chuẩn (%)',
    'Cảnh báo',
  ];

  const lotDataRows = analytics.rows.map((row, idx) => [
    idx + 1,
    row.xayDate ? formatDmy(row.xayDate) : '',
    sanitizeExcelCell(row.sheetSource),
    sanitizeExcelCell(row.effectiveKcs),
    sanitizeExcelCell(row.effectiveSupplier),
    sanitizeExcelCell(row.effectiveRegion),
    sanitizeExcelCell(row.effectiveVariety),
    sanitizeExcelCell(row.maLo.replace(/\r?\n/g, ', ')),
    row.tongLuaKhoForWeight != null ? Math.round(row.tongLuaKhoForWeight) : null,
    row.tyLeThuHoiLuaKho != null ? Number(row.tyLeThuHoiLuaKho.toFixed(2)) : null,
    Number(row.expectedThreshold.toFixed(2)),
    row.diffFromThreshold != null ? Number(row.diffFromThreshold.toFixed(2)) : null,
    sanitizeExcelCell(row.alertReasons.join(' | ') || 'Đạt chuẩn'),
  ]);

  const lotColWidths = computeAutoColumnWidths([lotHeaders, ...lotDataRows], LOT_COL_BOUNDS, {
    headerRowIndex: 0,
    paddingWch: 5,
    fontFactor: 1.2,
  });

  const hdrLots = wsLots.addRow(lotHeaders);
  styleHeaderRow(hdrLots, lotColWidths, lotHeaders);

  lotDataRows.forEach((vals, idx) => {
    const row = analytics.rows[idx];
    const r = wsLots.addRow(vals);
    r.height = computeRowHeightPt(vals, lotColWidths, { minHeightPt: 25, lineHeightPt: 17, verticalPadPt: 9 });
    const rowFill = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    r.eachCell((cell, colNumber) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowFill } };
      cell.font = {
        name: 'Times New Roman',
        size: 11,
        color:
          row.status === 'bad'
            ? { argb: 'FFB91C1C' }
            : row.status === 'warn'
              ? { argb: 'FFB45309' }
              : { argb: 'FF0F172A' },
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal:
          colNumber === 1 || colNumber === 2 || colNumber === 3 || colNumber === 7
            ? 'center'
            : colNumber >= 9 && colNumber <= 12
              ? 'right'
              : 'left',
        wrapText: true,
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
      if (colNumber === 9) cell.numFmt = '#,##0';
      if (colNumber >= 10 && colNumber <= 12) cell.numFmt = '0.00';
    });
  });

  wsLots.columns = lotColWidths.map((width) => ({ width }));
  wsLots.views = [{ state: 'frozen', ySplit: 3 }];
  wsLots.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  const buffer = await wb.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
}
