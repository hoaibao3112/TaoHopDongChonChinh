import XLSX from 'xlsx-js-style';
import { finalizeWorkbookWithPrintSetup } from '@/lib/excel/excelPrintHelper';
import { sanitizeExcelCell } from '@/lib/excel/sanitizeCell';
import { formatIsoDateVN } from './calculator';
import {
  DEFAULT_APPROVER_NAME,
  DEFAULT_CREATOR_NAME,
  LauDtmEntry,
  LauDtmTeam,
} from './types';

const FONT_NAME = 'Times New Roman';
const FMT_INT = '#,##0;\\-#,##0;"-"';
const FMT_DEC_KG = '#,##0.##;\\-#,##0.##;"-"';

const BORDER_THIN: XLSX.CellStyle['border'] = {
  top: { style: 'thin', color: { rgb: '000000' } },
  bottom: { style: 'thin', color: { rgb: '000000' } },
  left: { style: 'thin', color: { rgb: '000000' } },
  right: { style: 'thin', color: { rgb: '000000' } },
};

const BORDER_HEADER: XLSX.CellStyle['border'] = {
  top: { style: 'thin', color: { rgb: '000000' } },
  bottom: { style: 'medium', color: { rgb: '000000' } },
  left: { style: 'thin', color: { rgb: '000000' } },
  right: { style: 'thin', color: { rgb: '000000' } },
};

function makeHeaderStyle(rgbFill: string): XLSX.CellStyle {
  return {
    font: { name: FONT_NAME, bold: true, sz: 10, color: { rgb: '000000' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    fill: { fgColor: { rgb: rgbFill }, patternType: 'solid' },
    border: BORDER_HEADER,
  };
}

function makeTotalStyle(rgbFill = 'FFF2CC', isMoney = true): XLSX.CellStyle {
  return {
    font: { name: FONT_NAME, bold: true, sz: 10, color: { rgb: '9C0006' } },
    alignment: { horizontal: 'right', vertical: 'center' },
    fill: { fgColor: { rgb: rgbFill }, patternType: 'solid' },
    border: BORDER_THIN,
    ...(isMoney ? { numFmt: FMT_INT } : {}),
  };
}

function makeCellStyle(
  align: 'left' | 'center' | 'right',
  options?: {
    bold?: boolean;
    fill?: string;
    numFmt?: string;
  }
): XLSX.CellStyle {
  return {
    font: { name: FONT_NAME, bold: Boolean(options?.bold), sz: 10, color: { rgb: '000000' } },
    alignment: { horizontal: align, vertical: 'center', wrapText: true },
    fill: { fgColor: { rgb: options?.fill || 'FFFFFF' }, patternType: 'solid' },
    border: BORDER_THIN,
    ...(options?.numFmt ? { numFmt: options.numFmt } : {}),
  };
}

export interface BuildTeamWorkbookOptions {
  team: LauDtmTeam;
  monthKey: string;
  entries: LauDtmEntry[];
  creatorName?: string;
  approverName?: string;
}

/**
 * Tạo workbook Excel 22 cột (A..V) cho RIÊNG 1 đội (ĐỘI BÌNH hoặc ĐỘI TÈO).
 * Công thức động khớp 100% file mẫu YLINH. NHẬP LAU-NSX ĐTM-ĐỘI BÌNH+TÈO 2026.xlsx.
 */
export function buildLauDtmTeamExcelBuffer(options: BuildTeamWorkbookOptions): {
  buffer: Buffer;
  fileName: string;
  sheetName: string;
  rowCount: number;
} {
  const {
    team,
    monthKey,
    entries,
    creatorName = DEFAULT_CREATOR_NAME,
    approverName = DEFAULT_APPROVER_NAME,
  } = options;

  const [yearStr = '2026', monthStr = '12'] = monthKey.split('-');
  const teamEntries = [...entries]
    .filter((e) => e.team === team)
    .sort((a, b) => {
      const dCmp = a.workDate.localeCompare(b.workDate);
      if (dCmp !== 0) return dCmp;
      return a.sortOrder - b.sortOrder;
    });

  const sheetName = team === 'BÌNH' ? 'ĐỘI BÌNH-LAU' : 'ĐỘI TÈO (ÂN)-LAU';
  const fileTeamSlug = team === 'BÌNH' ? 'DOI_BINH' : 'DOI_TEO';
  const fileName = `BANG_LUONG_${fileTeamSlug}_LAU_NSX_DTM_T${monthStr}_${yearStr}.xlsx`;

  const ws: XLSX.WorkSheet = {};
  const dataStartRow = 5;
  const lastDataRow = Math.max(dataStartRow, dataStartRow + teamEntries.length - 1);
  const footerStartRow = lastDataRow + 2;

  // Row 1: Tiêu đề bảng kê
  ws['B1'] = {
    t: 's',
    v: sanitizeExcelCell(
      `BẢNG KÊ TÍNH LƯƠNG ĐỘI ${team} - LAU NSX ĐTM (THÁNG ${monthStr}/${yearStr})`
    ),
    s: {
      font: { name: FONT_NAME, bold: true, sz: 14, color: { rgb: '1F3864' } },
      alignment: { horizontal: 'center', vertical: 'center' },
    },
  };

  // Row 3: TỔNG CỘNG (SUBTOTAL 109 khớp mẫu gốc)
  ws['B3'] = {
    t: 's',
    v: 'TỔNG CỘNG:',
    s: {
      font: { name: FONT_NAME, bold: true, sz: 11, color: { rgb: '1F3864' } },
      alignment: { horizontal: 'left', vertical: 'center' },
      fill: { fgColor: { rgb: 'FFF2CC' }, patternType: 'solid' },
      border: BORDER_THIN,
    },
  };
  const totalCols = ['G', 'I', 'J', 'N', 'P', 'R', 'T', 'U'] as const;
  for (const col of totalCols) {
    ws[`${col}3`] = {
      t: 'n',
      f: `SUBTOTAL(109,${col}${dataStartRow}:${col}${lastDataRow})`,
      v: 0,
      s: makeTotalStyle(col === 'U' ? 'FFFF99' : 'FFF2CC', true),
    };
  }
  ws['V3'] = {
    t: 'n',
    f: 'U3-(N3+P3+R3+T3)',
    v: 0,
    s: makeTotalStyle('DDD9C3', true),
  };

  // Row 4: Header 22 cột (A..V) — màu đúng theo ảnh & file mẫu
  const headers: Array<{ col: string; label: string; fill: string }> = [
    { col: 'A', label: 'STT', fill: 'D9E1F2' },
    { col: 'B', label: 'NGÀY XUẤT', fill: 'D9E1F2' },
    { col: 'C', label: 'ĐỘI', fill: 'D9E1F2' },
    { col: 'D', label: 'xuất nhập', fill: 'D9E1F2' },
    { col: 'E', label: 'CÔNG VIỆC', fill: 'D9E1F2' },
    { col: 'F', label: 'TÊN\nHÀNG HÓA', fill: 'D9E1F2' },
    { col: 'G', label: 'SỐ LƯỢNG (BAO)', fill: 'D9E1F2' },
    { col: 'H', label: 'TỊNH (KG)', fill: 'D9E1F2' },
    { col: 'I', label: 'SỐ LƯỢNG (KG)', fill: 'D9E1F2' },
    { col: 'J', label: 'SỐ LƯỢNG CÂN XE (KG)', fill: 'D9E1F2' },
    { col: 'K', label: 'PHƯƠNG TIỆN\n(BIỂN SỐ XE)', fill: 'D9E1F2' },
    { col: 'L', label: 'SỐ CONT', fill: 'D9E1F2' },
    { col: 'M', label: 'ĐƠN GIÁ ĐÓNG CONT (XE)', fill: 'FFC000' },
    { col: 'N', label: 'THÀNH TIỀN ĐÓNG CONT (XE)', fill: 'FFC000' },
    { col: 'O', label: 'ĐƠN GIÁ\nXUẤT/XUỐNG XE', fill: 'D7E4BD' },
    { col: 'P', label: 'THÀNH TIỀN\nXUẤT/XUỐNG XE', fill: 'D7E4BD' },
    { col: 'Q', label: 'ĐƠN GIÁ MAY\nTÚI + CHẤT\nPALET', fill: 'B3A2C7' },
    { col: 'R', label: 'THÀNH TIỀN\nMAY TÚI + CHẤT\nPALET', fill: 'B3A2C7' },
    { col: 'S', label: 'ĐƠN GIÁ CPHÍ KHÁC\n(BỒI DƯỠNG)', fill: '93CDDD' },
    { col: 'T', label: 'THÀNH TIỀN CPHÍ KHÁC\n(BỒI DƯỠNG)', fill: '93CDDD' },
    { col: 'U', label: 'TỔNG TIỀN', fill: '00FFFF' },
    { col: 'V', label: 'GHI CHÚ', fill: 'D9E1F2' },
  ];

  for (const h of headers) {
    ws[`${h.col}4`] = {
      t: 's',
      v: h.label,
      s: makeHeaderStyle(h.fill),
    };
  }

  // Fill rows (if 0 entries, create 1 empty placeholder row 5 so SUBTOTAL doesn't error)
  if (teamEntries.length === 0) {
    for (const h of headers) {
      ws[`${h.col}5`] = { t: 's', v: '', s: makeCellStyle('center') };
    }
  } else {
    teamEntries.forEach((item, idx) => {
      const r = dataStartRow + idx;
      const rowFill = item.isPaidAlready ? 'FFFF00' : 'FFFFFF';

      ws[`A${r}`] = { t: 'n', v: idx + 1, s: makeCellStyle('center', { fill: rowFill }) };
      ws[`B${r}`] = {
        t: 's',
        v: sanitizeExcelCell(formatIsoDateVN(item.workDate)),
        s: makeCellStyle('center', { fill: rowFill }),
      };
      ws[`C${r}`] = {
        t: 's',
        v: sanitizeExcelCell(item.team),
        s: makeCellStyle('center', { bold: true, fill: rowFill }),
      };
      ws[`D${r}`] = {
        t: 's',
        v: sanitizeExcelCell(item.ioType || ''),
        s: makeCellStyle('center', { bold: Boolean(item.ioType), fill: rowFill }),
      };
      ws[`E${r}`] = {
        t: 's',
        v: sanitizeExcelCell(item.jobDescription),
        s: makeCellStyle('left', { fill: rowFill }),
      };
      ws[`F${r}`] = {
        t: 's',
        v: sanitizeExcelCell(item.commodity),
        s: makeCellStyle('center', { fill: rowFill }),
      };
      ws[`G${r}`] = {
        t: 'n',
        v: item.bagCount || 0,
        s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }),
      };
      ws[`H${r}`] =
        item.unitWeightKg !== null && item.unitWeightKg > 0
          ? {
              t: 'n',
              v: item.unitWeightKg,
              s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_DEC_KG }),
            }
          : { t: 's', v: '', s: makeCellStyle('right', { fill: rowFill }) };

      if (item.manualKgOverride || item.unitWeightKg === null || item.unitWeightKg <= 0) {
        ws[`I${r}`] = {
          t: 'n',
          v: item.totalKg || 0,
          s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_DEC_KG }),
        };
      } else {
        ws[`I${r}`] = {
          t: 'n',
          f: `G${r}*H${r}`,
          v: item.totalKg || 0,
          s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_DEC_KG }),
        };
      }

      ws[`J${r}`] =
        item.truckScaleKg !== null && item.truckScaleKg > 0
          ? {
              t: 'n',
              v: item.truckScaleKg,
              s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }),
            }
          : { t: 's', v: '', s: makeCellStyle('right', { fill: rowFill }) };

      ws[`K${r}`] = {
        t: 's',
        v: sanitizeExcelCell(item.vehiclePlate || ''),
        s: makeCellStyle('center', { fill: rowFill }),
      };
      ws[`L${r}`] = {
        t: 's',
        v: sanitizeExcelCell(item.hasCont ? item.containerNo || '' : ''),
        s: makeCellStyle('center', { fill: rowFill }),
      };

      // M & N: Đóng Cont (KG * M)
      ws[`M${r}`] = item.isPaidAlready
        ? { t: 's', v: '', s: makeCellStyle('right', { fill: rowFill }) }
        : {
            t: 'n',
            v: item.contPrice || 0,
            s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }),
          };
      ws[`N${r}`] = item.isPaidAlready
        ? { t: 'n', v: 0, s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }) }
        : {
            t: 'n',
            f: `I${r}*M${r}`,
            v: item.contAmount || 0,
            s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }),
          };

      // O & P: Xuất/Xuống xe (Bao * O)
      ws[`O${r}`] = item.isPaidAlready
        ? { t: 's', v: '', s: makeCellStyle('right', { fill: rowFill }) }
        : {
            t: 'n',
            v: item.truckPrice || 0,
            s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }),
          };
      ws[`P${r}`] = item.isPaidAlready
        ? { t: 'n', v: 0, s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }) }
        : {
            t: 'n',
            f: `G${r}*O${r}`,
            v: item.truckAmount || 0,
            s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }),
          };

      // Q & R: May túi + Chất palet (Bao * Q)
      ws[`Q${r}`] = item.isPaidAlready
        ? { t: 's', v: '', s: makeCellStyle('right', { fill: rowFill }) }
        : {
            t: 'n',
            v: item.baggingPalletPrice || 0,
            s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }),
          };
      ws[`R${r}`] = item.isPaidAlready
        ? { t: 'n', v: 0, s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }) }
        : {
            t: 'n',
            f: `G${r}*Q${r}`,
            v: item.baggingPalletAmount || 0,
            s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }),
          };

      // S & T: CPhí khác / Bồi dưỡng (KG * S)
      ws[`S${r}`] = item.isPaidAlready
        ? { t: 's', v: '', s: makeCellStyle('right', { fill: rowFill }) }
        : {
            t: 'n',
            v: item.otherPrice || 0,
            s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }),
          };
      ws[`T${r}`] = item.isPaidAlready
        ? { t: 'n', v: 0, s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }) }
        : {
            t: 'n',
            f: `I${r}*S${r}`,
            v: item.otherAmount || 0,
            s: makeCellStyle('right', { fill: rowFill, numFmt: FMT_INT }),
          };

      // U: Tổng tiền
      ws[`U${r}`] = item.isPaidAlready
        ? {
            t: 'n',
            v: 0,
            s: makeCellStyle('right', { bold: true, fill: rowFill, numFmt: FMT_INT }),
          }
        : {
            t: 'n',
            f: `N${r}+P${r}+R${r}+T${r}`,
            v: item.totalAmount || 0,
            s: makeCellStyle('right', { bold: true, fill: rowFill, numFmt: FMT_INT }),
          };

      // V: Ghi chú
      ws[`V${r}`] = {
        t: 's',
        v: sanitizeExcelCell(item.note || ''),
        s: makeCellStyle('left', { fill: rowFill }),
      };
    });
  }

  // Footer chữ ký giống mẫu thật (Người lập bảng / Xác nhận)
  const signNameRow = footerStartRow + 5;
  ws[`B${footerStartRow}`] = {
    t: 's',
    v: 'Người lập bảng',
    s: {
      font: { name: FONT_NAME, bold: true, sz: 11 },
      alignment: { horizontal: 'center', vertical: 'center' },
    },
  };
  ws[`P${footerStartRow}`] = {
    t: 's',
    v: 'Xác nhận',
    s: {
      font: { name: FONT_NAME, bold: true, sz: 11 },
      alignment: { horizontal: 'center', vertical: 'center' },
    },
  };
  ws[`B${signNameRow}`] = {
    t: 's',
    v: sanitizeExcelCell(creatorName),
    s: {
      font: { name: FONT_NAME, bold: true, sz: 11 },
      alignment: { horizontal: 'center', vertical: 'center' },
    },
  };
  ws[`P${signNameRow}`] = {
    t: 's',
    v: sanitizeExcelCell(approverName),
    s: {
      font: { name: FONT_NAME, bold: true, sz: 11 },
      alignment: { horizontal: 'center', vertical: 'center' },
    },
  };

  ws['!ref'] = `A1:V${signNameRow}`;
  ws['!merges'] = [
    { s: { r: 0, c: 1 }, e: { r: 0, c: 21 } }, // B1:V1
    { s: { r: footerStartRow - 1, c: 1 }, e: { r: footerStartRow - 1, c: 4 } },
    { s: { r: footerStartRow - 1, c: 15 }, e: { r: footerStartRow - 1, c: 19 } },
    { s: { r: signNameRow - 1, c: 1 }, e: { r: signNameRow - 1, c: 4 } },
    { s: { r: signNameRow - 1, c: 15 }, e: { r: signNameRow - 1, c: 19 } },
  ];

  ws['!cols'] = [
    { wch: 6 },  // A: STT
    { wch: 13 }, // B: NGÀY XUẤT
    { wch: 8 },  // C: ĐỘI
    { wch: 9 },  // D: X/N
    { wch: 38 }, // E: CÔNG VIỆC
    { wch: 16 }, // F: TÊN HÀNG HÓA
    { wch: 14 }, // G: BAO
    { wch: 10 }, // H: TỊNH
    { wch: 15 }, // I: KG
    { wch: 15 }, // J: CÂN XE
    { wch: 16 }, // K: PHƯƠNG TIỆN
    { wch: 18 }, // L: SỐ CONT
    { wch: 13 }, // M: ĐG CONT
    { wch: 16 }, // N: TT CONT
    { wch: 15 }, // O: ĐG XE
    { wch: 16 }, // P: TT XE
    { wch: 16 }, // Q: ĐG MAY TÚI
    { wch: 18 }, // R: TT MAY TÚI
    { wch: 15 }, // S: ĐG BỒI DƯỠNG
    { wch: 16 }, // T: TT BỒI DƯỠNG
    { wch: 18 }, // U: TỔNG TIỀN
    { wch: 24 }, // V: GHI CHÚ
  ];

  const rowsMeta: XLSX.RowInfo[] = [];
  rowsMeta[0] = { hpt: 28 };
  rowsMeta[2] = { hpt: 22 };
  rowsMeta[3] = { hpt: 44 };
  ws['!rows'] = rowsMeta;

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);

  const buffer = finalizeWorkbookWithPrintSetup(wb, {
    [sheetName]: {
      orientation: 'landscape',
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
      horizontalCentered: true,
    },
  });

  return {
    buffer,
    fileName,
    sheetName,
    rowCount: teamEntries.length,
  };
}
