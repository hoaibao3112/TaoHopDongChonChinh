import ExcelJS from 'exceljs';
import { GroupStatsRow, KcsRecoveryAnalyticsResult } from './kcs-analytics';
import { formatDmy } from './vn-text';

function styleHeaderRow(row: ExcelJS.Row) {
  row.height = 26;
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
  ws.getRow(1).height = 28;
  ws.addRow([]);

  const hdr = ws.addRow([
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
  ]);
  styleHeaderRow(hdr);

  groups.forEach((g, idx) => {
    const statusText =
      g.status === 'bad'
        ? `Thấp hơn chuẩn (${g.badCount} lô đỏ)`
        : g.status === 'warn'
          ? `Theo dõi (${g.warnCount} vàng, ${g.badCount} đỏ)`
          : 'Đạt chuẩn';

    const r = ws.addRow([
      idx + 1,
      g.groupKey,
      g.lotCount,
      Math.round(g.totalLuaKhoKg),
      Math.round(g.totalDauVaoKg),
      Math.round(g.totalChenhLechKg),
      g.avgTyLeLuaKho != null ? Number(g.avgTyLeLuaKho.toFixed(2)) : null,
      g.avgBenchmark != null ? Number(g.avgBenchmark.toFixed(2)) : null,
      g.diffFromBenchmark != null ? Number(g.diffFromBenchmark.toFixed(2)) : null,
      statusText,
    ]);
    r.eachCell((cell, colNumber) => {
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
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
      if (colNumber === 4 || colNumber === 5 || colNumber === 6) {
        cell.numFmt = '#,##0';
      } else if (colNumber >= 7 && colNumber <= 9) {
        cell.numFmt = '0.00';
      }
    });
  });

  ws.columns = [
    { width: 6 },
    { width: 32 },
    { width: 10 },
    { width: 18 },
    { width: 18 },
    { width: 16 },
    { width: 20 },
    { width: 18 },
    { width: 15 },
    { width: 28 },
  ];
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
  wsLots.getRow(1).height = 28;
  wsLots.addRow([]);

  const hdrLots = wsLots.addRow([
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
  ]);
  styleHeaderRow(hdrLots);

  analytics.rows.forEach((row, idx) => {
    const r = wsLots.addRow([
      idx + 1,
      row.xayDate ? formatDmy(row.xayDate) : '',
      row.sheetSource,
      row.effectiveKcs,
      row.effectiveSupplier,
      row.effectiveRegion,
      row.effectiveVariety,
      row.maLo.replace(/\r?\n/g, ', '),
      row.tongLuaKhoForWeight != null ? Math.round(row.tongLuaKhoForWeight) : null,
      row.tyLeThuHoiLuaKho != null ? Number(row.tyLeThuHoiLuaKho.toFixed(2)) : null,
      Number(row.expectedThreshold.toFixed(2)),
      row.diffFromThreshold != null ? Number(row.diffFromThreshold.toFixed(2)) : null,
      row.alertReasons.join(' | ') || 'Đạt chuẩn',
    ]);
    r.eachCell((cell, colNumber) => {
      cell.font = {
        name: 'Times New Roman',
        size: 10.5,
        color:
          row.status === 'bad'
            ? { argb: 'FFB91C1C' }
            : row.status === 'warn'
              ? { argb: 'FFB45309' }
              : { argb: 'FF0F172A' },
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
      if (colNumber === 9) cell.numFmt = '#,##0';
      if (colNumber >= 10 && colNumber <= 12) cell.numFmt = '0.00';
    });
  });

  wsLots.columns = [
    { width: 6 },
    { width: 13 },
    { width: 11 },
    { width: 14 },
    { width: 26 },
    { width: 26 },
    { width: 15 },
    { width: 22 },
    { width: 16 },
    { width: 16 },
    { width: 12 },
    { width: 14 },
    { width: 40 },
  ];

  const buffer = await wb.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
}
