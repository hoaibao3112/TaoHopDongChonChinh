import ExcelJS from 'exceljs';
import { aggregateDailyReport, aggregateMonthlyReport } from './parser';
import { LucMillingRow, MachineSummary } from './types';

const FONT_FAMILY = 'Segoe UI';

function formatDateVi(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return isoDate;
}

function formatMonthVi(monthKey: string): string {
  const parts = monthKey.split('-');
  if (parts.length === 2) return `${parts[1]}/${parts[0]}`;
  return monthKey;
}

function applyHeaderRow(row: ExcelJS.Row, headers: string[], bgArgb = 'FF1F4E78'): void {
  headers.forEach((h, idx) => {
    const cell = row.getCell(idx + 1);
    cell.value = h;
    cell.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F172A' } },
      bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } },
    };
  });
  row.height = 28;
}

function writeSummaryRow(
  row: ExcelJS.Row,
  summary: MachineSummary,
  isCombined: boolean
): void {
  const gaoPlusTrau = summary.gaoSayKg + summary.trauThuKg;
  row.getCell(1).value = summary.machineLabel;
  row.getCell(2).value = summary.rowCount;
  row.getCell(3).value = Math.round(summary.luaKhoBonKg);
  row.getCell(4).value = Math.round(summary.luaKhoGheKg);
  row.getCell(5).value = Math.round(summary.tongLuaKhoKg);
  row.getCell(6).value = Math.round(summary.gaoSayKg);
  row.getCell(7).value = Math.round(summary.trauThuKg);
  row.getCell(8).value = Math.round(gaoPlusTrau);
  row.getCell(9).value = Math.round(summary.balanceDiffKg);

  for (let c = 2; c <= 9; c++) {
    row.getCell(c).numFmt = c === 9 ? '+#,##0;-#,##0;0' : '#,##0';
  }

  row.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
  row.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };
  for (let c = 3; c <= 9; c++) {
    row.getCell(c).alignment = { horizontal: 'right', vertical: 'middle' };
  }

  for (let c = 1; c <= 9; c++) {
    const cell = row.getCell(c);
    cell.font = {
      name: FONT_FAMILY,
      size: isCombined ? 10.5 : 10,
      bold: isCombined || c === 1 || c === 5 || c === 6,
      color: { argb: isCombined ? 'FF991B1B' : 'FF0F172A' },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isCombined ? 'FFFEF3C7' : 'FFFFFFFF' },
    };
    cell.border = {
      top: { style: isCombined ? 'medium' : 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: isCombined ? 'double' : 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  }
  row.height = isCombined ? 26 : 23;
}

export async function buildLucXayExcelBuffer(params: {
  mode: 'daily' | 'monthly';
  key: string;
  rows: LucMillingRow[];
}): Promise<Uint8Array> {
  const { mode, key, rows } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Công ty TNHH XNK Chơn Chính';
  wb.created = new Date();

  const sheet1 = wb.addWorksheet('Tong_Hop_Luc_Xay', {
    views: [{ showGridLines: true }],
    pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  const periodLabel = mode === 'daily' ? `NGÀY ${formatDateVi(key)}` : `THÁNG ${formatMonthVi(key)}`;
  sheet1.mergeCells('A1:I1');
  const t1 = sheet1.getCell('A1');
  t1.value = 'CÔNG TY TNHH XUẤT NHẬP KHẨU CHƠN CHÍNH';
  t1.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FF1F4E78' } };
  t1.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet1.getRow(1).height = 20;

  sheet1.mergeCells('A2:I2');
  const t2 = sheet1.getCell('A2');
  t2.value = `BÁO CÁO TỔNG HỢP LỨC XAY (LỨC 1, LỨC 2 & LỨC NSX) — ${periodLabel}`;
  t2.font = { name: FONT_FAMILY, size: 14, bold: true, color: { argb: 'FF0F172A' } };
  t2.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet1.getRow(2).height = 26;

  sheet1.mergeCells('A3:I3');
  const t3 = sheet1.getCell('A3');
  t3.value = 'Mốc tính cố định theo cột Ngày Xay  •  Kiểm tra cân đối: Tổng Gạo Sầy + Tổng Trấu = Tổng Lúa Khô';
  t3.font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: 'FF475569' } };
  t3.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet1.getRow(3).height = 18;
  sheet1.getRow(4).height = 8;

  applyHeaderRow(sheet1.getRow(5), [
    'Máy Xay',
    'Số Mẻ',
    'Lúa Khô Bồn (kg)',
    'Lúa Khô Ghe (kg)',
    'Tổng Lúa Khô (kg)',
    'Tổng Gạo Sầy (kg)',
    'Tổng Trấu Thu (kg)',
    'Gạo Sầy + Trấu (kg)',
    'Chênh Lệch (kg)',
  ]);

  let rowIdx = 6;
  let reportRows: LucMillingRow[] = [];
  if (mode === 'daily') {
    const daily = aggregateDailyReport(rows, key);
    writeSummaryRow(sheet1.getRow(rowIdx++), daily.machines.luc_1, false);
    writeSummaryRow(sheet1.getRow(rowIdx++), daily.machines.luc_2, false);
    writeSummaryRow(sheet1.getRow(rowIdx++), daily.machines.luc_nsx, false);
    writeSummaryRow(sheet1.getRow(rowIdx++), daily.combined, true);
    reportRows = daily.rows;
  } else {
    const monthly = aggregateMonthlyReport(rows, key);
    writeSummaryRow(sheet1.getRow(rowIdx++), monthly.machines.luc_1, false);
    writeSummaryRow(sheet1.getRow(rowIdx++), monthly.machines.luc_2, false);
    writeSummaryRow(sheet1.getRow(rowIdx++), monthly.machines.luc_nsx, false);
    writeSummaryRow(sheet1.getRow(rowIdx++), monthly.combined, true);
    reportRows = monthly.rows;

    rowIdx++;
    sheet1.mergeCells(rowIdx, 1, rowIdx, 9);
    const dTitle = sheet1.getCell(rowIdx, 1);
    dTitle.value = `CHI TIẾT TỔNG HỢP THEO TỪNG NGÀY XAY TRONG THÁNG ${formatMonthVi(key)}`;
    dTitle.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FF1F4E78' } };
    dTitle.alignment = { horizontal: 'left', vertical: 'middle' };
    sheet1.getRow(rowIdx++).height = 24;

    applyHeaderRow(sheet1.getRow(rowIdx++), [
      'Ngày Xay',
      'Lức 1 (kg)',
      'Lức 2 (kg)',
      'Lức NSX (kg)',
      'Lúa Khô Bồn (kg)',
      'Lúa Khô Ghe (kg)',
      'Tổng Lúa Khô (kg)',
      'Tổng Gạo Sầy (kg)',
      'Tổng Trấu Thu (kg)',
    ]);

    for (const d of monthly.dailyBreakdown) {
      const r = sheet1.getRow(rowIdx++);
      r.getCell(1).value = formatDateVi(d.date);
      r.getCell(2).value = Math.round(d.luc1Kg);
      r.getCell(3).value = Math.round(d.luc2Kg);
      r.getCell(4).value = Math.round(d.lucNsxKg);
      r.getCell(5).value = Math.round(d.luaKhoBonKg);
      r.getCell(6).value = Math.round(d.luaKhoGheKg);
      r.getCell(7).value = Math.round(d.tongLuaKhoKg);
      r.getCell(8).value = Math.round(d.gaoSayKg);
      r.getCell(9).value = Math.round(d.trauThuKg);
      r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
      for (let c = 2; c <= 9; c++) {
        r.getCell(c).numFmt = '#,##0';
        r.getCell(c).alignment = { horizontal: 'right', vertical: 'middle' };
      }
      for (let c = 1; c <= 9; c++) {
        r.getCell(c).font = { name: FONT_FAMILY, size: 9.5, bold: c === 1 || c === 7 };
        r.getCell(c).border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      }
      r.height = 21;
    }
  }

  [18, 13, 18, 18, 19, 19, 19, 19, 17].forEach((w, idx) => {
    sheet1.getColumn(idx + 1).width = w;
  });

  // Sheet 2: Chi tiết từng mẻ xay
  const sheet2 = wb.addWorksheet('Chi_Tiet_Me_Xay', {
    views: [{ showGridLines: true, state: 'frozen', ySplit: 2 }],
    pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  sheet2.mergeCells('A1:K1');
  const s2Title = sheet2.getCell('A1');
  s2Title.value = `CHI TIẾT CÁC MẺ XAY — ${periodLabel}`;
  s2Title.font = { name: FONT_FAMILY, size: 13, bold: true, color: { argb: 'FF0F172A' } };
  s2Title.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet2.getRow(1).height = 26;

  applyHeaderRow(sheet2.getRow(2), [
    'Máy Xay',
    'Ngày Xay',
    'Mã Xay',
    'Phương Tiện',
    'Loại Lúa',
    'Lúa Khô Bồn (kg)',
    'Lúa Khô Ghe (kg)',
    'Tổng Lúa Khô (kg)',
    'Gạo Sầy (kg)',
    'Trấu Thu (kg)',
    'Chênh Lệch (Gạo+Trấu-Lúa)',
  ]);

  reportRows.forEach((item, idx) => {
    const r = sheet2.getRow(3 + idx);
    r.getCell(1).value = item.machineLabel;
    r.getCell(2).value = formatDateVi(item.ngayXay);
    r.getCell(3).value = item.maXay || '';
    r.getCell(4).value = item.phuongTien || '';
    r.getCell(5).value = item.loaiLua;
    r.getCell(6).value = Math.round(item.luaKhoBonKg);
    r.getCell(7).value = Math.round(item.luaKhoGheKg);
    r.getCell(8).value = Math.round(item.tongLuaKhoKg);
    r.getCell(9).value = Math.round(item.gaoSayKg);
    r.getCell(10).value = Math.round(item.trauThuKg);
    r.getCell(11).value = Math.round(item.balanceDiffKg);

    for (let c = 6; c <= 11; c++) {
      r.getCell(c).numFmt = c === 11 ? '+#,##0;-#,##0;0' : '#,##0';
      r.getCell(c).alignment = { horizontal: 'right', vertical: 'middle' };
    }
    r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    r.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };
    r.getCell(3).alignment = { horizontal: 'left', vertical: 'middle' };
    r.getCell(4).alignment = { horizontal: 'left', vertical: 'middle' };
    r.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' };

    const bg = item.hasBalanceMismatch ? 'FFFEE2E2' : idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    for (let c = 1; c <= 11; c++) {
      r.getCell(c).font = {
        name: FONT_FAMILY,
        size: 9.5,
        bold: item.hasBalanceMismatch && c === 11,
        color: { argb: item.hasBalanceMismatch && c === 11 ? 'FFDC2626' : 'FF0F172A' },
      };
      r.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      r.getCell(c).border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    }
    r.height = 21;
  });

  [12, 13, 18, 22, 16, 17, 17, 18, 17, 16, 22].forEach((w, idx) => {
    sheet2.getColumn(idx + 1).width = w;
  });

  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}
