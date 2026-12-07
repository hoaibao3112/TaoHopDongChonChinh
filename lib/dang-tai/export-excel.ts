import ExcelJS from 'exceljs';
import { sanitizeExcelCell } from '@/lib/excel/sanitizeCell';
import { calculateDangTaiSummary } from '@/lib/dang-tai/orderValidator';
import { formatGioDangTaiDisplay } from '@/lib/dang-tai/registrationTime';
import { DieuphoiHuongTangBo, XeDangTai } from '@/lib/dang-tai/types';
import { getEffectiveCapacityRange } from '@/lib/vehicle-board/defaults';
import { VehicleItem } from '@/lib/vehicle-board/types';

const FONT_FAMILY = 'Segoe UI';

export interface BuildDangTaiExcelOptions {
  date: string;
  items: XeDangTai[];
  tangBoBoats?: VehicleItem[];
}

function formatDateVi(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
}

function getTruckEffectiveKg(truck: XeDangTai): number {
  return truck.tlHangKg && truck.tlHangKg > 0 ? truck.tlHangKg : truck.soLuongUocTinh || 0;
}

function toTons(kg: number): number {
  return Number((kg / 1000).toFixed(2));
}

function formatDirectionShort(dir?: DieuphoiHuongTangBo): string {
  if (dir === 'cs1') return 'CS1';
  if (dir === 'cs2') return 'CS2';
  return 'NSX TM';
}

function formatDispatchLabel(truck: XeDangTai): {
  text: string;
  bgArgb: string;
  textArgb: string;
} {
  if (truck.dieuPhoiLoai === 'nhap_say_tm') {
    return {
      text: 'Sấy trực tiếp NSX TM',
      bgArgb: 'FFDCFCE7',
      textArgb: 'FF15803D',
    };
  }
  if (truck.dieuPhoiLoai === 'tang_bo_ghe') {
    const ghe = truck.dieuPhoiGheName || 'Chưa chọn ghe';
    const dir = formatDirectionShort(truck.dieuPhoiHuongTangBo);
    return {
      text: `Tăng bo: ${ghe} (${dir})`,
      bgArgb: 'FFCCFBF1',
      textArgb: 'FF0F766E',
    };
  }
  if (truck.dieuPhoiLoai === 'lo_ngoai') {
    const lo = truck.dieuPhoiLoNgoai?.trim() || 'Lò ngoài';
    return {
      text: `Sấy lò ngoài: ${lo}`,
      bgArgb: 'FFFFEDD5',
      textArgb: 'FFC2410C',
    };
  }
  return {
    text: 'Chờ điều phối',
    bgArgb: 'FFFEF9C3',
    textArgb: 'FFA16207',
  };
}

function styleRangeBox(
  sheet: ExcelJS.Worksheet,
  startRow: number,
  endRow: number,
  startCol: number,
  endCol: number,
  bgArgb: string,
  borderArgb: string
): void {
  for (let r = startRow; r <= endRow; r++) {
    for (let c = startCol; c <= endCol; c++) {
      const cell = sheet.getRow(r).getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
      cell.border = {
        top: r === startRow ? { style: 'thin', color: { argb: borderArgb } } : undefined,
        bottom: r === endRow ? { style: 'thin', color: { argb: borderArgb } } : undefined,
        left: c === startCol ? { style: 'thin', color: { argb: borderArgb } } : undefined,
        right: c === endCol ? { style: 'thin', color: { argb: borderArgb } } : undefined,
      };
    }
  }
}

function applyTableHeaderRow(
  row: ExcelJS.Row,
  headers: string[],
  bgArgb = 'FF1E3A8A',
  textArgb = 'FFFFFFFF'
): void {
  headers.forEach((h, idx) => {
    const cell = row.getCell(idx + 1);
    cell.value = h;
    cell.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: textArgb } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF94A3B8' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FF475569' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });
  row.height = 26;
}

function renderTruckGroupRows(
  sheet: ExcelJS.Worksheet,
  startRowIdx: number,
  trucks: XeDangTai[],
  extraNoteFn?: (truck: XeDangTai) => string
): number {
  let rowIdx = startRowIdx;
  if (trucks.length === 0) {
    sheet.mergeCells(rowIdx, 1, rowIdx, 7);
    const cell = sheet.getCell(rowIdx, 1);
    cell.value = 'Chưa có xe nào trong nhóm này';
    cell.font = { name: FONT_FAMILY, size: 10, italic: true, color: { argb: 'FF64748B' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };
    sheet.getRow(rowIdx).height = 22;
    return rowIdx + 1;
  }

  trucks.forEach((item, idx) => {
    const row = sheet.getRow(rowIdx);
    const isApproved = !!item.daChapNhanHopLe;
    const isSaiStt = (item.trangThai === 'sai_stt' || item.canHopLeSTT === false) && !isApproved;
    const isDaCan = item.trangThai === 'da_can' || isApproved;
    const weightKg = getTruckEffectiveKg(item);
    const weightTons = toTons(weightKg);
    const isEstimatedOnly = !(item.tlHangKg && item.tlHangKg > 0);
    const statusText = isSaiStt
      ? 'Sai STT ⚠️'
      : isDaCan
        ? 'Đã cân ✓'
        : 'Chờ cân (Ước tính)';
    const noteParts = [
      extraNoteFn ? extraNoteFn(item) : '',
      item.ghiChu || '',
    ].filter(Boolean);

    row.getCell(1).value = idx + 1;
    row.getCell(2).value = sanitizeExcelCell(item.bienSoXe);
    row.getCell(3).value = sanitizeExcelCell(item.nhaCungCap || item.khachHangCan) || '—';
    row.getCell(4).value = sanitizeExcelCell(item.loaiLua) || '—';
    row.getCell(5).value = weightTons;
    row.getCell(6).value = statusText;
    row.getCell(7).value = sanitizeExcelCell(noteParts.join(' | '));

    row.getCell(5).numFmt = '#,##0.00';

    row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(2).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    row.getCell(3).alignment = { horizontal: 'left', vertical: 'middle' };
    row.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(6).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(7).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    const rowBg = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    for (let c = 1; c <= 7; c++) {
      const cell = row.getCell(c);
      cell.font = { name: FONT_FAMILY, size: 10, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBg } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    }

    row.getCell(2).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF0F172A' } };
    row.getCell(4).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF1E40AF' } };
    row.getCell(5).font = {
      name: FONT_FAMILY,
      size: 10.5,
      bold: true,
      italic: isEstimatedOnly,
      color: { argb: isEstimatedOnly ? 'FF475569' : 'FF047857' },
    };

    if (isSaiStt) {
      row.getCell(6).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FFDC2626' } };
    } else if (isDaCan) {
      row.getCell(6).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF16A34A' } };
    } else {
      row.getCell(6).font = { name: FONT_FAMILY, size: 9.5, bold: false, color: { argb: 'FFD97706' } };
    }

    row.height = 24;
    rowIdx++;
  });

  return rowIdx;
}

/**
 * Sheet 1: Báo Cáo Tổng Quan Điều Phối dành riêng cho Sếp (7 cột gọn vừa 1 trang ngang A4).
 * Nhìn 5 giây thấy ngay: Bao nhiêu xe Sấy Trực Tiếp NSX TM, bao nhiêu xe Tăng Bo (vào ghe nào),
 * bao nhiêu xe Lò Ngoài, bao nhiêu xe Chờ — kèm danh sách xe chi tiết từng nhóm bên dưới.
 */
function buildOverviewSheet(
  workbook: ExcelJS.Workbook,
  date: string,
  items: XeDangTai[],
  tangBoBoats: VehicleItem[]
): void {
  const sheet = workbook.addWorksheet('Tong_Quan_Dieu_Phoi', {
    views: [{ showGridLines: true }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    },
  });

  const summary = calculateDangTaiSummary(items, date);

  // Banner tiêu đề (7 cột A:G)
  sheet.mergeCells('A1:G1');
  const c1 = sheet.getCell('A1');
  c1.value = 'CÔNG TY TNHH XUẤT NHẬP KHẨU CHƠN CHÍNH';
  c1.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FF1E3A8A' } };
  c1.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 20;

  sheet.mergeCells('A2:G2');
  const c2 = sheet.getCell('A2');
  c2.value = `BÁO CÁO ĐIỀU PHỐI XE LÚA NGÀY ${formatDateVi(date)}`;
  c2.font = { name: FONT_FAMILY, size: 16, bold: true, color: { argb: 'FF0F172A' } };
  c2.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 28;

  sheet.mergeCells('A3:G3');
  const c3 = sheet.getCell('A3');
  const exportTime = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  c3.value = `Tổng xe trong ngày: ${summary.tongXe} xe (Đã cân: ${summary.daCan} · Chờ cân: ${summary.choCan})  •  Xuất lúc: ${exportTime}`;
  c3.font = { name: FONT_FAMILY, size: 10, italic: true, color: { argb: 'FF475569' } };
  c3.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(3).height = 20;
  sheet.getRow(4).height = 8;

  // Phân nhóm xe theo 4 hướng điều phối
  const directTmTrucks = items.filter((x) => x.dieuPhoiLoai === 'nhap_say_tm');
  const tangBoTrucks = items.filter((x) => x.dieuPhoiLoai === 'tang_bo_ghe');
  const loNgoaiTrucks = items.filter((x) => x.dieuPhoiLoai === 'lo_ngoai');
  const waitingTrucks = items.filter((x) => !x.dieuPhoiLoai || x.dieuPhoiLoai === 'cho_dieu_phoi');

  // Gom xe tăng bo theo từng ghe
  const trucksByBoatId = new Map<string, XeDangTai[]>();
  tangBoTrucks.forEach((t) => {
    const key = t.dieuPhoiGheId || '__unassigned__';
    const arr = trucksByBoatId.get(key) || [];
    arr.push(t);
    trucksByBoatId.set(key, arr);
  });

  const boatBlocks: {
    id: string;
    name: string;
    capacityTons: number;
    trucks: XeDangTai[];
  }[] = tangBoBoats.map((b) => ({
    id: b.id,
    name: b.name,
    capacityTons: b.capacityTons,
    trucks: trucksByBoatId.get(b.id) || [],
  }));

  const activeBoatIds = new Set(tangBoBoats.map((b) => b.id));
  trucksByBoatId.forEach((trucks, key) => {
    if (!activeBoatIds.has(key)) {
      boatBlocks.push({
        id: key,
        name: trucks[0]?.dieuPhoiGheName || 'Ghe chưa xác định',
        capacityTons: 0,
        trucks,
      });
    }
  });

  // ==========================================
  // PHẦN 1: BẢNG TÓM TẮT 4 HƯỚNG ĐIỀU PHỐI (ĐỌC 5 GIÂY LÀ HIỂU)
  // ==========================================
  let rowIdx = 5;
  sheet.mergeCells(rowIdx, 1, rowIdx, 7);
  const sumBanner = sheet.getCell(rowIdx, 1);
  sumBanner.value = 'TỔNG HỢP NHANH TRONG NGÀY (THEO HƯỚNG ĐIỀU PHỐI)';
  sumBanner.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  sumBanner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  sumBanner.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  sheet.getRow(rowIdx).height = 26;
  rowIdx++;

  // Header bảng tóm tắt
  const sumHeader = sheet.getRow(rowIdx);
  sheet.mergeCells(rowIdx, 1, rowIdx, 3);
  sheet.mergeCells(rowIdx, 6, rowIdx, 7);
  sumHeader.getCell(1).value = 'Hướng Điều Phối';
  sumHeader.getCell(4).value = 'Số Xe';
  sumHeader.getCell(5).value = 'Tổng Tấn';
  sumHeader.getCell(6).value = 'Chi Tiết Phương Tiện / Nơi Nhận';
  [1, 4, 5, 6].forEach((c) => {
    const cell = sumHeader.getCell(c);
    cell.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF1E293B' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.alignment = { horizontal: c === 1 || c === 6 ? 'left' : 'center', vertical: 'middle', indent: c === 1 ? 1 : 0 };
  });
  for (let c = 1; c <= 7; c++) {
    sumHeader.getCell(c).border = {
      top: { style: 'thin', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'medium', color: { argb: 'FF475569' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  }
  sumHeader.height = 24;
  rowIdx++;

  const boatNamesWithTrucks = boatBlocks
    .filter((b) => b.trucks.length > 0)
    .map((b) => `${b.name} (${b.trucks.length} xe)`)
    .join(', ');
  const allActiveBoatNames =
    boatNamesWithTrucks ||
    (boatBlocks.length > 0 ? `Sẵn sàng ${boatBlocks.length} ghe: ${boatBlocks.map((b) => b.name).join(', ')}` : 'Chưa có ghe tăng bo');

  const kilnNames = Array.from(
    new Set(loNgoaiTrucks.map((t) => t.dieuPhoiLoNgoai?.trim()).filter(Boolean))
  ).join(', ');

  const summaryLines = [
    {
      label: '🌾  1. Nhập Sấy Trực Tiếp Nông Sản Xanh (NSX TM)',
      trucks: directTmTrucks,
      detail: directTmTrucks.length > 0 ? 'Chạy thẳng vào lò sấy Nông Sản Xanh TM (không tăng bo)' : 'Chưa có xe',
      bg: 'FFDCFCE7',
      textColor: 'FF166534',
    },
    {
      label: '🚢  2. Tăng Bo Qua Ghe',
      trucks: tangBoTrucks,
      detail: allActiveBoatNames,
      bg: 'FFCCFBF1',
      textColor: 'FF115E59',
    },
    {
      label: '🔥  3. Sấy Lò Ngoài',
      trucks: loNgoaiTrucks,
      detail: kilnNames || (loNgoaiTrucks.length > 0 ? 'Lò ngoài' : 'Chưa có xe'),
      bg: 'FFFFEDD5',
      textColor: 'FF9A3412',
    },
    {
      label: '⏳  4. Xe Chờ Điều Phối',
      trucks: waitingTrucks,
      detail: waitingTrucks.length > 0 ? 'Xe mới về chưa phân bổ hướng xử lý' : 'Không còn xe chờ',
      bg: 'FFFEF9C3',
      textColor: 'FF854D0E',
    },
  ];

  summaryLines.forEach((line) => {
    const r = sheet.getRow(rowIdx);
    const totalKg = line.trucks.reduce((s, x) => s + getTruckEffectiveKg(x), 0);
    sheet.mergeCells(rowIdx, 1, rowIdx, 3);
    sheet.mergeCells(rowIdx, 6, rowIdx, 7);

    r.getCell(1).value = line.label;
    r.getCell(4).value = line.trucks.length;
    r.getCell(5).value = toTons(totalKg);
    r.getCell(6).value = sanitizeExcelCell(line.detail);

    r.getCell(5).numFmt = '#,##0.00';

    r.getCell(1).alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    r.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };
    r.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' };
    r.getCell(6).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    for (let c = 1; c <= 7; c++) {
      const cell = r.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: line.bg } };
      cell.font = { name: FONT_FAMILY, size: 10.5, bold: c <= 5, color: { argb: line.textColor } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    }
    r.height = line.detail.length > 50 ? 34 : 26;
    rowIdx++;
  });

  // Dòng TỔNG CỘNG trong bảng tóm tắt
  const sumTotalRow = sheet.getRow(rowIdx);
  const grandTotalKg = items.reduce((s, x) => s + getTruckEffectiveKg(x), 0);
  sheet.mergeCells(rowIdx, 1, rowIdx, 3);
  sheet.mergeCells(rowIdx, 6, rowIdx, 7);
  sumTotalRow.getCell(1).value = 'TỔNG CỘNG TOÀN BỘ XE TRONG NGÀY';
  sumTotalRow.getCell(4).value = items.length;
  sumTotalRow.getCell(5).value = toTons(grandTotalKg);
  sumTotalRow.getCell(6).value = `Đã cân: ${summary.daCan} xe · Chờ cân: ${summary.choCan} xe`;
  sumTotalRow.getCell(5).numFmt = '#,##0.00';
  sumTotalRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  sumTotalRow.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };
  sumTotalRow.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' };
  sumTotalRow.getCell(6).alignment = { horizontal: 'left', vertical: 'middle' };
  for (let c = 1; c <= 7; c++) {
    const cell = sumTotalRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.font = { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF0F172A' } },
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  }
  sumTotalRow.height = 28;
  rowIdx++;

  sheet.getRow(rowIdx++).height = 14;

  const DETAIL_HEADERS = [
    'STT',
    'Biển Số Xe',
    'Nhà Cung Cấp',
    'Loại Lúa',
    'Sản Lượng (Tấn)',
    'Trạng Thái Cân',
    'Ghi Chú / Chi Tiết',
  ];

  // ==========================================
  // KHỐI A: NHẬP SẤY TRỰC TIẾP NÔNG SẢN XANH (NSX TM)
  // ==========================================
  const tmTons = toTons(directTmTrucks.reduce((s, x) => s + getTruckEffectiveKg(x), 0));
  sheet.mergeCells(rowIdx, 1, rowIdx, 7);
  const tmBanner = sheet.getCell(rowIdx, 1);
  tmBanner.value = `A. NHẬP SẤY TRỰC TIẾP NÔNG SẢN XANH (NSX TM) — ${directTmTrucks.length} XE · ${tmTons.toLocaleString('vi-VN')} TẤN`;
  tmBanner.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  tmBanner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF15803D' } };
  tmBanner.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  sheet.getRow(rowIdx++).height = 26;

  applyTableHeaderRow(sheet.getRow(rowIdx++), DETAIL_HEADERS, 'FFDCFCE7', 'FF166534');
  rowIdx = renderTruckGroupRows(sheet, rowIdx, directTmTrucks);
  sheet.getRow(rowIdx++).height = 12;

  // ==========================================
  // KHỐI B: TĂNG BO QUA GHE (TÁCH RÕ TỪNG GHE ĐỂ SẾP BIẾT GHE NÀO ĐANG NHẬN XE NÀO)
  // ==========================================
  const tangBoTons = toTons(tangBoTrucks.reduce((s, x) => s + getTruckEffectiveKg(x), 0));
  sheet.mergeCells(rowIdx, 1, rowIdx, 7);
  const tbBanner = sheet.getCell(rowIdx, 1);
  tbBanner.value = `B. TĂNG BO QUA GHE — ${tangBoTrucks.length} XE · ${tangBoTons.toLocaleString('vi-VN')} TẤN (${boatBlocks.length} GHE)`;
  tbBanner.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  tbBanner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  tbBanner.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  sheet.getRow(rowIdx++).height = 26;

  if (boatBlocks.length === 0) {
    sheet.mergeCells(rowIdx, 1, rowIdx, 7);
    const noBoat = sheet.getCell(rowIdx, 1);
    noBoat.value = 'Chưa có ghe nào ở cột PT TĂNG BO trong ngày.';
    noBoat.font = { name: FONT_FAMILY, size: 10, italic: true, color: { argb: 'FF64748B' } };
    noBoat.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(rowIdx++).height = 22;
  } else {
    boatBlocks.forEach((b) => {
      const loadedTons = toTons(b.trucks.reduce((s, x) => s + getTruckEffectiveKg(x), 0));
      const range = b.capacityTons > 0 ? getEffectiveCapacityRange(b.capacityTons) : null;
      const maxTarget = range ? range.maxTons : b.capacityTons;
      const pct = maxTarget > 0 ? Math.round((loadedTons / maxTarget) * 100) : 0;
      const dirs = Array.from(
        new Set(b.trucks.map((t) => formatDirectionShort(t.dieuPhoiHuongTangBo)))
      ).join(', ');

      sheet.mergeCells(rowIdx, 1, rowIdx, 7);
      const boatHeader = sheet.getCell(rowIdx, 1);
      const capText = range ? `Sức chở ${range.minTons}–${range.maxTons}T · Đầy ${pct}%` : 'Ghe tăng bo';
      const dirText = dirs ? ` · Tăng bo về: ${dirs}` : '';
      boatHeader.value = `► GHE: ${b.name}   |   ${b.trucks.length} xe · Đã xếp ${loadedTons.toLocaleString('vi-VN')} tấn   |   ${capText}${dirText}`;
      boatHeader.font = { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: 'FF991B1B' } };
      boatHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCCFBF1' } };
      boatHeader.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
      for (let c = 1; c <= 7; c++) {
        sheet.getRow(rowIdx).getCell(c).border = {
          top: { style: 'thin', color: { argb: 'FF5EEAD4' } },
          bottom: { style: 'thin', color: { argb: 'FF5EEAD4' } },
          left: { style: 'thin', color: { argb: 'FF5EEAD4' } },
          right: { style: 'thin', color: { argb: 'FF5EEAD4' } },
        };
      }
      sheet.getRow(rowIdx++).height = 25;

      if (b.trucks.length > 0) {
        applyTableHeaderRow(sheet.getRow(rowIdx++), DETAIL_HEADERS, 'FFF0FDFA', 'FF0F766E');
        rowIdx = renderTruckGroupRows(
          sheet,
          rowIdx,
          b.trucks,
          (t) => `Tăng bo về ${formatDirectionShort(t.dieuPhoiHuongTangBo)}`
        );
      } else {
        sheet.mergeCells(rowIdx, 1, rowIdx, 7);
        const emptyBoat = sheet.getCell(rowIdx, 1);
        emptyBoat.value = '   (Ghe đang trống, chưa xếp xe vào ghe này)';
        emptyBoat.font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: 'FF64748B' } };
        emptyBoat.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
        sheet.getRow(rowIdx++).height = 20;
      }
    });
  }
  sheet.getRow(rowIdx++).height = 12;

  // ==========================================
  // KHỐI C: SẤY LÒ NGOÀI
  // ==========================================
  const loTons = toTons(loNgoaiTrucks.reduce((s, x) => s + getTruckEffectiveKg(x), 0));
  sheet.mergeCells(rowIdx, 1, rowIdx, 7);
  const loBanner = sheet.getCell(rowIdx, 1);
  loBanner.value = `C. SẤY LÒ NGOÀI — ${loNgoaiTrucks.length} XE · ${loTons.toLocaleString('vi-VN')} TẤN`;
  loBanner.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  loBanner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC2410C' } };
  loBanner.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  sheet.getRow(rowIdx++).height = 26;

  applyTableHeaderRow(sheet.getRow(rowIdx++), DETAIL_HEADERS, 'FFFFEDD5', 'FF9A3412');
  rowIdx = renderTruckGroupRows(
    sheet,
    rowIdx,
    loNgoaiTrucks,
    (t) => `Lò: ${t.dieuPhoiLoNgoai?.trim() || 'Lò ngoài'}`
  );
  sheet.getRow(rowIdx++).height = 12;

  // ==========================================
  // KHỐI D: XE CHỜ ĐIỀU PHỐI (CHỈ HIỆN NẾU CÓ XE CHỜ)
  // ==========================================
  if (waitingTrucks.length > 0) {
    const waitTons = toTons(waitingTrucks.reduce((s, x) => s + getTruckEffectiveKg(x), 0));
    sheet.mergeCells(rowIdx, 1, rowIdx, 7);
    const waitBanner = sheet.getCell(rowIdx, 1);
    waitBanner.value = `D. XE CHỜ ĐIỀU PHỐI — ${waitingTrucks.length} XE · ${waitTons.toLocaleString('vi-VN')} TẤN`;
    waitBanner.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FF854D0E' } };
    waitBanner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDE047' } };
    waitBanner.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    sheet.getRow(rowIdx++).height = 26;

    applyTableHeaderRow(sheet.getRow(rowIdx++), DETAIL_HEADERS, 'FFFEF9C3', 'FF854D0E');
    renderTruckGroupRows(sheet, rowIdx, waitingTrucks);
  }

  // Độ rộng 7 cột thoáng đều, vừa khít 1 trang ngang
  const widths = [7, 17, 26, 14, 18, 20, 38];
  widths.forEach((w, i) => {
    sheet.getColumn(i + 1).width = w;
  });
}

function buildDetailSheet(workbook: ExcelJS.Workbook, date: string, items: XeDangTai[]): void {
  const summary = calculateDangTaiSummary(items, date);

  const sheet = workbook.addWorksheet('Chi_Tiet_Xe_Dang_Tai', {
    views: [{ showGridLines: true, state: 'frozen', ySplit: 7 }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    },
  });

  // 1. Banner
  sheet.mergeCells('A1:S1');
  const headerCompany = sheet.getCell('A1');
  headerCompany.value = 'CÔNG TY TNHH XUẤT NHẬP KHẨU CHƠN CHÍNH';
  headerCompany.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FF1E3A8A' } };
  headerCompany.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 20;

  sheet.mergeCells('A2:S2');
  const headerTitle = sheet.getCell('A2');
  headerTitle.value = 'BẢNG KÊ CHI TIẾT ĐĂNG TÀI & CÂN XE LÚA VỀ NHẬP';
  headerTitle.font = { name: FONT_FAMILY, size: 16, bold: true, color: { argb: 'FF0F172A' } };
  headerTitle.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 26;

  sheet.mergeCells('A3:S3');
  const headerSubtitle = sheet.getCell('A3');
  headerSubtitle.value = `Ngày theo dõi (Mốc 24H: 00:00 - 23:59): ${formatDateVi(date)}  •  Đơn vị: Nhà máy Xay xát & Sấy lúa Chơn Chính  •  Xuất lúc: ${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
  headerSubtitle.font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: 'FF64748B' } };
  headerSubtitle.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(3).height = 18;

  // 2. KPI Cards
  sheet.mergeCells('A4:D4');
  sheet.mergeCells('A5:D5');
  sheet.getCell('A4').value = `🚛 TỔNG XE ĐĂNG TÀI: ${summary.tongXe} XE`;
  sheet.getCell('A4').font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF1E40AF' } };
  sheet.getCell('A4').alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getCell('A5').value = `Đã cân: ${summary.daCan}  |  Chờ cân: ${summary.choCan}  |  Lệch STT: ${summary.saiStt}`;
  sheet.getCell('A5').font = { name: FONT_FAMILY, size: 9, bold: true, color: { argb: 'FF3B82F6' } };
  sheet.getCell('A5').alignment = { horizontal: 'center', vertical: 'middle' };

  sheet.mergeCells('E4:I4');
  sheet.mergeCells('E5:I5');
  const uocTinhTan = (summary.tongKgUocTinh / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
  sheet.getCell('E4').value = '🌾 TỔNG ƯỚC TÍNH (TÀI XẾ)';
  sheet.getCell('E4').font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF854D0E' } };
  sheet.getCell('E4').alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getCell('E5').value = `${summary.tongKgUocTinh.toLocaleString('vi-VN')} kg (~${uocTinhTan} tấn)`;
  sheet.getCell('E5').font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FFA16207' } };
  sheet.getCell('E5').alignment = { horizontal: 'center', vertical: 'middle' };

  sheet.mergeCells('J4:N4');
  sheet.mergeCells('J5:N5');
  const thucTeTan = (summary.tongKgThucTe / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
  sheet.getCell('J4').value = '⚖️ TỔNG CÂN THỰC TẾ';
  sheet.getCell('J4').font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF065F46' } };
  sheet.getCell('J4').alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getCell('J5').value = `${summary.tongKgThucTe.toLocaleString('vi-VN')} kg (~${thucTeTan} tấn)`;
  sheet.getCell('J5').font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF047857' } };
  sheet.getCell('J5').alignment = { horizontal: 'center', vertical: 'middle' };

  sheet.mergeCells('O4:S4');
  sheet.mergeCells('O5:S5');
  const chenhLechTan = (summary.tongChenhLechKg / 1000).toLocaleString('vi-VN', {
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
  });
  const chenhLechSign = summary.tongChenhLechKg > 0 ? '+' : '';
  sheet.getCell('O4').value = '📊 CHÊNH LỆCH (THỰC TẾ - ƯỚC TÍNH)';
  sheet.getCell('O4').font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF475569' } };
  sheet.getCell('O4').alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getCell('O5').value = `${chenhLechSign}${summary.tongChenhLechKg.toLocaleString('vi-VN')} kg (${chenhLechSign}${chenhLechTan} tấn)`;
  sheet.getCell('O5').font = {
    name: FONT_FAMILY,
    size: 10,
    bold: true,
    color: { argb: summary.tongChenhLechKg >= 0 ? 'FF0284C7' : 'FFBE123C' },
  };
  sheet.getCell('O5').alignment = { horizontal: 'center', vertical: 'middle' };

  styleRangeBox(sheet, 4, 5, 1, 4, 'FFEFF6FF', 'FFBFDBFE');
  styleRangeBox(sheet, 4, 5, 5, 9, 'FFFEFCE8', 'FFFEF08A');
  styleRangeBox(sheet, 4, 5, 10, 14, 'FFECFDF5', 'FFA7F3D0');
  styleRangeBox(sheet, 4, 5, 15, 19, 'FFF8FAFC', 'FFE2E8F0');
  sheet.getRow(4).height = 18;
  sheet.getRow(5).height = 20;
  sheet.getRow(6).height = 8;

  // 3. Headers (19 cột)
  const headers = [
    'STT',
    'Giờ Đăng Tài (24h)',
    'Biển Số Xe',
    'Nhà Cung Cấp',
    'Loại Lúa',
    'Ước Tính (Kg)',
    'Tài Xế',
    'Số Điện Thoại',
    'Ngày Cân',
    'Giờ Cân (24h)',
    'Số Phiếu',
    'TL Xe+Hàng (Kg)',
    'TL Xe (Kg)',
    'TL Hàng (Kg)',
    'TL Hàng (Tấn)',
    'Chênh Lệch (Kg)',
    'Hướng Điều Phối / Ghe',
    'Trạng Thái',
    'Ghi Chú / Cảnh Báo',
  ];
  applyTableHeaderRow(sheet.getRow(7), headers, 'FF1E3A8A');
  sheet.getRow(7).height = 30;
  sheet.autoFilter = 'A7:S7';

  // 4. Data Rows
  let currentRowIdx = 8;
  let sumUocTinh = 0;
  let sumXeHang = 0;
  let sumXe = 0;
  let sumHang = 0;
  let sumChenhLech = 0;

  items.forEach((item) => {
    const row = sheet.getRow(currentRowIdx);
    const isApproved = !!item.daChapNhanHopLe;
    const isSaiStt = (item.trangThai === 'sai_stt' || item.canHopLeSTT === false) && !isApproved;
    const isDaCan = item.trangThai === 'da_can' || isApproved;

    const trangThaiText = isSaiStt ? 'Cân sai STT ⚠️' : isDaCan ? 'Đã cân ✓' : 'Chờ cân ⏳';
    const canhBaoVaGhiChu = isApproved
      ? item.ghiChu || ''
      : isSaiStt
        ? [item.canhBaoSTT, item.ghiChu].filter(Boolean).join(' | ')
        : item.ghiChu || '';

    const ngayCanVal =
      item.ngayCan ||
      (item.ngayGioCan && item.ngayGioCan.includes(' ')
        ? item.ngayGioCan.split(' ')[0]
        : item.ngayGioCan || '');
    const gioCanVal =
      item.gioCan ||
      (item.ngayGioCan && item.ngayGioCan.includes(' ')
        ? item.ngayGioCan.split(' ')[1]
        : item.ngayGioCan || '');

    const uocTinhNum = typeof item.soLuongUocTinh === 'number' ? item.soLuongUocTinh : 0;
    const tlXeHangNum = typeof item.tlXeHangKg === 'number' ? item.tlXeHangKg : null;
    const tlXeNum = typeof item.tlXeKg === 'number' ? item.tlXeKg : null;
    const tlHangNum = typeof item.tlHangKg === 'number' ? item.tlHangKg : null;
    const chenhLechNum = typeof item.chenhLechKg === 'number' ? item.chenhLechKg : null;

    sumUocTinh += uocTinhNum;
    if (tlXeHangNum !== null) sumXeHang += tlXeHangNum;
    if (tlXeNum !== null) sumXe += tlXeNum;
    if (tlHangNum !== null) sumHang += tlHangNum;
    if (chenhLechNum !== null) sumChenhLech += chenhLechNum;

    const dispatchInfo = formatDispatchLabel(item);
    const gioDangTaiInfo = formatGioDangTaiDisplay(item, date);

    row.getCell(1).value = item.stt;
    row.getCell(2).value = gioDangTaiInfo.fullText || '';
    row.getCell(3).value = sanitizeExcelCell(item.bienSoXe);
    row.getCell(4).value = sanitizeExcelCell(item.nhaCungCap || item.khachHangCan || '');
    row.getCell(5).value = sanitizeExcelCell(item.loaiLua || '5451');
    row.getCell(6).value = uocTinhNum > 0 ? uocTinhNum : '';
    row.getCell(7).value = sanitizeExcelCell(item.tenTaiXe || '');
    row.getCell(8).value = sanitizeExcelCell(item.sdtTaiXe || '');
    row.getCell(9).value = sanitizeExcelCell(ngayCanVal);
    row.getCell(10).value = sanitizeExcelCell(gioCanVal);
    row.getCell(11).value = sanitizeExcelCell(item.soPhieuCan || '');
    row.getCell(12).value = tlXeHangNum !== null ? tlXeHangNum : '';
    row.getCell(13).value = tlXeNum !== null ? tlXeNum : '';
    row.getCell(14).value = tlHangNum !== null ? tlHangNum : '';
    row.getCell(15).value = tlHangNum !== null ? toTons(tlHangNum) : '';
    row.getCell(16).value = chenhLechNum !== null ? chenhLechNum : '';
    row.getCell(17).value = sanitizeExcelCell(dispatchInfo.text);
    row.getCell(18).value = trangThaiText;
    row.getCell(19).value = sanitizeExcelCell(canhBaoVaGhiChu);

    if (uocTinhNum > 0) row.getCell(6).numFmt = '#,##0';
    if (tlXeHangNum !== null) row.getCell(12).numFmt = '#,##0';
    if (tlXeNum !== null) row.getCell(13).numFmt = '#,##0';
    if (tlHangNum !== null) {
      row.getCell(14).numFmt = '#,##0';
      row.getCell(15).numFmt = '#,##0.00';
    }
    if (chenhLechNum !== null) row.getCell(16).numFmt = '+#,##0;-#,##0;0';

    row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(2).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(4).alignment = { horizontal: 'left', vertical: 'middle' };
    row.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(7).alignment = { horizontal: 'left', vertical: 'middle' };
    row.getCell(8).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(9).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(10).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(11).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(12).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(13).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(14).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(15).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(16).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(17).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    row.getCell(18).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(19).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    let rowBg = currentRowIdx % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF';
    let borderColor = 'FFE2E8F0';
    if (isSaiStt) {
      rowBg = 'FFFFF1F2';
      borderColor = 'FFFECDD3';
    } else if (isDaCan) {
      rowBg = 'FFF0FDF4';
      borderColor = 'FFDCFCE7';
    }

    for (let col = 1; col <= 19; col++) {
      const cell = row.getCell(col);
      cell.font = { name: FONT_FAMILY, size: 9.5 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBg } };
      cell.border = {
        top: { style: 'thin', color: { argb: borderColor } },
        left: { style: 'thin', color: { argb: borderColor } },
        bottom: { style: 'thin', color: { argb: borderColor } },
        right: { style: 'thin', color: { argb: borderColor } },
      };
    }

    row.getCell(1).font = { name: FONT_FAMILY, size: 9.5, bold: true };
    if (gioDangTaiInfo.isOvernight) {
      row.getCell(2).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF3730A3' } };
    }
    row.getCell(3).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    row.getCell(5).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF1E40AF' } };
    row.getCell(11).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    row.getCell(14).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF047857' } };
    row.getCell(15).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF047857' } };

    if (chenhLechNum !== null) {
      row.getCell(16).font = {
        name: FONT_FAMILY,
        size: 9.5,
        bold: true,
        color: { argb: chenhLechNum > 0 ? 'FF2563EB' : chenhLechNum < 0 ? 'FFDC2626' : 'FF475569' },
      };
    }

    row.getCell(17).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: dispatchInfo.bgArgb } };
    row.getCell(17).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: dispatchInfo.textArgb } };

    if (isSaiStt) {
      row.getCell(18).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FFDC2626' } };
    } else if (isDaCan) {
      row.getCell(18).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF16A34A' } };
    } else {
      row.getCell(18).font = { name: FONT_FAMILY, size: 9.5, bold: false, color: { argb: 'FFD97706' } };
    }

    row.height = canhBaoVaGhiChu.length > 50 ? 36 : 24;
    currentRowIdx++;
  });

  // 5. Dòng Tổng Cộng
  const totalRow = sheet.getRow(currentRowIdx);
  sheet.mergeCells(`A${currentRowIdx}:E${currentRowIdx}`);
  const totalLabel = totalRow.getCell(1);
  totalLabel.value = `TỔNG CỘNG (${items.length} XE):`;
  totalLabel.font = { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
  totalLabel.alignment = { horizontal: 'right', vertical: 'middle' };

  totalRow.getCell(6).value = sumUocTinh;
  totalRow.getCell(6).font = { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
  totalRow.getCell(6).numFmt = '#,##0';
  totalRow.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };

  if (sumXeHang > 0) {
    totalRow.getCell(12).value = sumXeHang;
    totalRow.getCell(12).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF475569' } };
    totalRow.getCell(12).numFmt = '#,##0';
    totalRow.getCell(12).alignment = { horizontal: 'right', vertical: 'middle' };
  }
  if (sumXe > 0) {
    totalRow.getCell(13).value = sumXe;
    totalRow.getCell(13).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF475569' } };
    totalRow.getCell(13).numFmt = '#,##0';
    totalRow.getCell(13).alignment = { horizontal: 'right', vertical: 'middle' };
  }

  totalRow.getCell(14).value = sumHang;
  totalRow.getCell(14).font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FF047857' } };
  totalRow.getCell(14).numFmt = '#,##0';
  totalRow.getCell(14).alignment = { horizontal: 'right', vertical: 'middle' };

  totalRow.getCell(15).value = toTons(sumHang);
  totalRow.getCell(15).font = { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: 'FF047857' } };
  totalRow.getCell(15).numFmt = '#,##0.00';
  totalRow.getCell(15).alignment = { horizontal: 'right', vertical: 'middle' };

  totalRow.getCell(16).value = sumChenhLech;
  totalRow.getCell(16).font = {
    name: FONT_FAMILY,
    size: 10.5,
    bold: true,
    color: { argb: sumChenhLech >= 0 ? 'FF2563EB' : 'FFDC2626' },
  };
  totalRow.getCell(16).numFmt = '+#,##0;-#,##0;0';
  totalRow.getCell(16).alignment = { horizontal: 'right', vertical: 'middle' };

  for (let col = 1; col <= 19; col++) {
    const cell = totalRow.getCell(col);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF0F172A' } },
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  }
  totalRow.height = 28;

  const colWidths = [7, 20, 16, 24, 13, 16, 22, 15, 13, 12, 11, 15, 13, 15, 14, 15, 28, 16, 40];
  colWidths.forEach((w, idx) => {
    sheet.getColumn(idx + 1).width = w;
  });
}

export async function buildDangTaiExcelBuffer({
  date,
  items,
  tangBoBoats = [],
}: BuildDangTaiExcelOptions): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Công ty TNHH XNK Chơn Chính';
  workbook.created = new Date();

  buildOverviewSheet(workbook, date, items, tangBoBoats);
  buildDetailSheet(workbook, date, items);

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
