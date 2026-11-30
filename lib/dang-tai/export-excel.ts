import ExcelJS from 'exceljs';
import { calculateDangTaiSummary } from '@/lib/dang-tai/orderValidator';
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

function applyTableHeaderRow(row: ExcelJS.Row, headers: string[], bgArgb = 'FF1E3A8A'): void {
  headers.forEach((h, idx) => {
    const cell = row.getCell(idx + 1);
    cell.value = h;
    cell.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } },
    };
  });
  row.height = 28;
}

function applySectionBanner(
  sheet: ExcelJS.Worksheet,
  rowIdx: number,
  colSpan: number,
  title: string,
  bgArgb = 'FFF1F5F9',
  textArgb = 'FF0F172A'
): void {
  sheet.mergeCells(rowIdx, 1, rowIdx, colSpan);
  const cell = sheet.getCell(rowIdx, 1);
  cell.value = title;
  cell.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: textArgb } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
  cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  sheet.getRow(rowIdx).height = 24;
}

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

  // Banner
  sheet.mergeCells('A1:H1');
  const c1 = sheet.getCell('A1');
  c1.value = 'CÔNG TY TNHH XUẤT NHẬP KHẨU CHƠN CHÍNH';
  c1.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FF1E3A8A' } };
  c1.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 20;

  sheet.mergeCells('A2:H2');
  const c2 = sheet.getCell('A2');
  c2.value = 'BÁO CÁO TỔNG QUAN ĐIỀU PHỐI XE & GHE TĂNG BO';
  c2.font = { name: FONT_FAMILY, size: 15, bold: true, color: { argb: 'FF0F172A' } };
  c2.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 26;

  sheet.mergeCells('A3:H3');
  const c3 = sheet.getCell('A3');
  const exportTime = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  c3.value = `Ngày theo dõi: ${formatDateVi(date)}  •  Tổng xe: ${summary.tongXe} (Đã cân: ${summary.daCan} | Chờ cân: ${summary.choCan})  •  Xuất lúc: ${exportTime}`;
  c3.font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: 'FF64748B' } };
  c3.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(3).height = 18;
  sheet.getRow(4).height = 8;

  // 4 Thẻ KPI Hướng Điều Phối (Row 5-6)
  const groups = {
    waiting: items.filter((x) => !x.dieuPhoiLoai || x.dieuPhoiLoai === 'cho_dieu_phoi'),
    tm: items.filter((x) => x.dieuPhoiLoai === 'nhap_say_tm'),
    tangBo: items.filter((x) => x.dieuPhoiLoai === 'tang_bo_ghe'),
    loNgoai: items.filter((x) => x.dieuPhoiLoai === 'lo_ngoai'),
  };

  const kpiCards = [
    {
      cols: [1, 2] as const,
      title: '⏳ CHỜ ĐIỀU PHỐI',
      list: groups.waiting,
      bg: 'FFFEF9C3',
      border: 'FFFDE047',
      titleColor: 'FF854D0E',
      subColor: 'FFA16207',
    },
    {
      cols: [3, 4] as const,
      title: '🌾 SẤY TRỰC TIẾP NSX TM',
      list: groups.tm,
      bg: 'FFDCFCE7',
      border: 'FF86EFAC',
      titleColor: 'FF166534',
      subColor: 'FF15803D',
    },
    {
      cols: [5, 6] as const,
      title: '🚢 TĂNG BO QUA GHE',
      list: groups.tangBo,
      bg: 'FFCCFBF1',
      border: 'FF5EEAD4',
      titleColor: 'FF115E59',
      subColor: 'FF0F766E',
    },
    {
      cols: [7, 8] as const,
      title: '🔥 SẤY LÒ NGOÀI',
      list: groups.loNgoai,
      bg: 'FFFFEDD5',
      border: 'FFFDBA74',
      titleColor: 'FF9A3412',
      subColor: 'FFC2410C',
    },
  ];

  kpiCards.forEach((card) => {
    sheet.mergeCells(5, card.cols[0], 5, card.cols[1]);
    sheet.mergeCells(6, card.cols[0], 6, card.cols[1]);
    const totalTons = card.list.reduce((s, x) => s + getTruckEffectiveKg(x), 0) / 1000;
    const tCell = sheet.getCell(5, card.cols[0]);
    tCell.value = card.title;
    tCell.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: card.titleColor } };
    tCell.alignment = { horizontal: 'center', vertical: 'middle' };

    const sCell = sheet.getCell(6, card.cols[0]);
    sCell.value = `${card.list.length} xe  •  ${totalTons.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tấn`;
    sCell.font = { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: card.subColor } };
    sCell.alignment = { horizontal: 'center', vertical: 'middle' };

    styleRangeBox(sheet, 5, 6, card.cols[0], card.cols[1], card.bg, card.border);
  });
  sheet.getRow(5).height = 20;
  sheet.getRow(6).height = 22;
  sheet.getRow(7).height = 10;

  // ==========================================
  // BẢNG 1: THEO DÕI GHE TĂNG BO
  // ==========================================
  let rowIdx = 8;
  applySectionBanner(
    sheet,
    rowIdx++,
    8,
    '1. THEO DÕI TẢI TRỌNG GHE TĂNG BO (ĐỒNG BỘ TỪ ĐIỀU PHỐI PT)',
    'FFCCFBF1',
    'FF0F766E'
  );
  applyTableHeaderRow(
    sheet.getRow(rowIdx++),
    [
      'STT',
      'Tên Ghe Tăng Bo',
      'Sức Chở (80–85%)',
      'Đã Xếp (Tấn)',
      'Còn Nhận (Tấn)',
      '% Đầy Tải',
      'Hướng Tăng Bo',
      'Danh Sách Xe Đổ Vào Ghe',
    ],
    'FF0F766E'
  );

  const trucksByBoatId = new Map<string, XeDangTai[]>();
  groups.tangBo.forEach((t) => {
    const key = t.dieuPhoiGheId || '__unassigned__';
    const arr = trucksByBoatId.get(key) || [];
    arr.push(t);
    trucksByBoatId.set(key, arr);
  });

  const boatRows: {
    name: string;
    capacityTons: number;
    trucks: XeDangTai[];
  }[] = tangBoBoats.map((b) => ({
    name: b.name,
    capacityTons: b.capacityTons,
    trucks: trucksByBoatId.get(b.id) || [],
  }));

  const activeBoatIds = new Set(tangBoBoats.map((b) => b.id));
  trucksByBoatId.forEach((trucks, key) => {
    if (!activeBoatIds.has(key)) {
      boatRows.push({
        name: trucks[0]?.dieuPhoiGheName || 'Ghe chưa xác định',
        capacityTons: 0,
        trucks,
      });
    }
  });

  if (boatRows.length === 0) {
    sheet.mergeCells(rowIdx, 1, rowIdx, 8);
    const emptyCell = sheet.getCell(rowIdx, 1);
    emptyCell.value = 'Chưa có ghe nào ở cột PT TĂNG BO trong ngày.';
    emptyCell.font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: 'FF64748B' } };
    emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(rowIdx).height = 22;
    rowIdx++;
  } else {
    boatRows.forEach((b, idx) => {
      const row = sheet.getRow(rowIdx);
      const loadedTons = b.trucks.reduce((s, x) => s + getTruckEffectiveKg(x), 0) / 1000;
      const range = b.capacityTons > 0 ? getEffectiveCapacityRange(b.capacityTons) : null;
      const maxTarget = range ? range.maxTons : b.capacityTons;
      const remainingTons = maxTarget > 0 ? Math.max(0, maxTarget - loadedTons) : 0;
      const pct = maxTarget > 0 ? Math.round((loadedTons / maxTarget) * 100) : 0;

      const dirs = Array.from(
        new Set(b.trucks.map((t) => formatDirectionShort(t.dieuPhoiHuongTangBo)))
      ).join(', ');
      const truckText =
        b.trucks.length > 0
          ? b.trucks
              .map((t) => `${t.bienSoXe} (${(getTruckEffectiveKg(t) / 1000).toFixed(1)}T - ${t.loaiLua})`)
              .join(' | ')
          : 'Chưa xếp xe';

      row.getCell(1).value = idx + 1;
      row.getCell(2).value = b.name;
      row.getCell(3).value = range ? `${b.capacityTons}T (${range.minTons}–${range.maxTons}T)` : '—';
      row.getCell(4).value = Number(loadedTons.toFixed(2));
      row.getCell(5).value = maxTarget > 0 ? Number(remainingTons.toFixed(2)) : '—';
      row.getCell(6).value = maxTarget > 0 ? `${pct}%` : '—';
      row.getCell(7).value = dirs || '—';
      row.getCell(8).value = truckText;

      row.getCell(4).numFmt = '#,##0.00';
      if (maxTarget > 0) row.getCell(5).numFmt = '#,##0.00';

      row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle' };
      row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(4).alignment = { horizontal: 'right', vertical: 'middle' };
      row.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' };
      row.getCell(6).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(7).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(8).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

      for (let c = 1; c <= 8; c++) {
        row.getCell(c).font = { name: FONT_FAMILY, size: 9.5 };
        row.getCell(c).border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      }
      row.getCell(2).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF991B1B' } };
      row.getCell(4).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF0F766E' } };

      if (maxTarget > 0) {
        const pctCell = row.getCell(6);
        if (pct > 100) {
          pctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
          pctCell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FFDC2626' } };
        } else if (pct >= 80) {
          pctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
          pctCell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FFD97706' } };
        } else {
          pctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
          pctCell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF15803D' } };
        }
      }

      row.height = truckText.length > 55 ? 34 : 22;
      rowIdx++;
    });
  }

  sheet.getRow(rowIdx++).height = 10;

  // ==========================================
  // BẢNG 2: TỔNG HỢP THEO LOẠI LÚA
  // ==========================================
  applySectionBanner(
    sheet,
    rowIdx++,
    8,
    '2. TỔNG HỢP SẢN LƯỢNG THEO LOẠI LÚA',
    'FFEFF6FF',
    'FF1E3A8A'
  );
  applyTableHeaderRow(
    sheet.getRow(rowIdx++),
    ['STT', 'Loại Lúa', 'Tổng Xe', 'Đã Cân', 'Ước Tính (Tấn)', 'Thực Cân (Tấn)', 'Chênh Lệch (Tấn)', 'Ghi Chú'],
    'FF1E3A8A'
  );

  const byRice = new Map<
    string,
    { count: number; weighed: number; estKg: number; actualKg: number; diffKg: number }
  >();
  items.forEach((x) => {
    const key = (x.loaiLua || 'Khác').trim().toUpperCase();
    const cur = byRice.get(key) || { count: 0, weighed: 0, estKg: 0, actualKg: 0, diffKg: 0 };
    cur.count += 1;
    if (x.trangThai === 'da_can' || x.daChapNhanHopLe || x.trangThai === 'sai_stt') cur.weighed += 1;
    cur.estKg += x.soLuongUocTinh || 0;
    if (typeof x.tlHangKg === 'number') cur.actualKg += x.tlHangKg;
    if (typeof x.chenhLechKg === 'number') cur.diffKg += x.chenhLechKg;
    byRice.set(key, cur);
  });

  if (byRice.size === 0) {
    sheet.mergeCells(rowIdx, 1, rowIdx, 8);
    const emptyCell = sheet.getCell(rowIdx, 1);
    emptyCell.value = 'Chưa có dữ liệu xe đăng tài trong ngày.';
    emptyCell.font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: 'FF64748B' } };
    emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(rowIdx).height = 22;
    rowIdx++;
  } else {
    let idx = 1;
    byRice.forEach((val, riceName) => {
      const row = sheet.getRow(rowIdx++);
      row.getCell(1).value = idx++;
      row.getCell(2).value = riceName;
      row.getCell(3).value = val.count;
      row.getCell(4).value = `${val.weighed}/${val.count}`;
      row.getCell(5).value = Number((val.estKg / 1000).toFixed(2));
      row.getCell(6).value = Number((val.actualKg / 1000).toFixed(2));
      row.getCell(7).value = Number((val.diffKg / 1000).toFixed(2));
      row.getCell(8).value = '';

      row.getCell(5).numFmt = '#,##0.00';
      row.getCell(6).numFmt = '#,##0.00';
      row.getCell(7).numFmt = '+#,##0.00;-#,##0.00;0.00';

      row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle' };
      row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' };
      row.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };
      row.getCell(7).alignment = { horizontal: 'right', vertical: 'middle' };

      for (let c = 1; c <= 8; c++) {
        row.getCell(c).font = { name: FONT_FAMILY, size: 9.5 };
        row.getCell(c).border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      }
      row.getCell(2).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF1E3A8A' } };
      row.getCell(6).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF047857' } };
      row.height = 22;
    });
  }

  sheet.getRow(rowIdx++).height = 10;

  // ==========================================
  // BẢNG 3: TỔNG HỢP THEO NHÀ CUNG CẤP
  // ==========================================
  applySectionBanner(
    sheet,
    rowIdx++,
    8,
    '3. TỔNG HỢP THEO NHÀ CUNG CẤP',
    'FFFEFCE8',
    'FF854D0E'
  );
  applyTableHeaderRow(
    sheet.getRow(rowIdx++),
    ['STT', 'Nhà Cung Cấp', 'Tổng Xe', 'Loại Lúa', 'Ước Tính (Tấn)', 'Thực Cân (Tấn)', 'Chênh Lệch (Tấn)', 'Hướng Điều Phối'],
    'FF334155'
  );

  const bySupplier = new Map<
    string,
    { count: number; rices: Set<string>; dirs: Set<string>; estKg: number; actualKg: number; diffKg: number }
  >();
  items.forEach((x) => {
    const key = (x.nhaCungCap || x.khachHangCan || 'Chưa ghi NCC').trim();
    const cur = bySupplier.get(key) || {
      count: 0,
      rices: new Set<string>(),
      dirs: new Set<string>(),
      estKg: 0,
      actualKg: 0,
      diffKg: 0,
    };
    cur.count += 1;
    if (x.loaiLua) cur.rices.add(x.loaiLua);
    cur.dirs.add(formatDispatchLabel(x).text);
    cur.estKg += x.soLuongUocTinh || 0;
    if (typeof x.tlHangKg === 'number') cur.actualKg += x.tlHangKg;
    if (typeof x.chenhLechKg === 'number') cur.diffKg += x.chenhLechKg;
    bySupplier.set(key, cur);
  });

  if (bySupplier.size > 0) {
    let idx = 1;
    bySupplier.forEach((val, supplierName) => {
      const row = sheet.getRow(rowIdx++);
      row.getCell(1).value = idx++;
      row.getCell(2).value = supplierName;
      row.getCell(3).value = val.count;
      row.getCell(4).value = Array.from(val.rices).join(', ');
      row.getCell(5).value = Number((val.estKg / 1000).toFixed(2));
      row.getCell(6).value = Number((val.actualKg / 1000).toFixed(2));
      row.getCell(7).value = Number((val.diffKg / 1000).toFixed(2));
      row.getCell(8).value = Array.from(val.dirs).join(' | ');

      row.getCell(5).numFmt = '#,##0.00';
      row.getCell(6).numFmt = '#,##0.00';
      row.getCell(7).numFmt = '+#,##0.00;-#,##0.00;0.00';

      row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle' };
      row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(4).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' };
      row.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };
      row.getCell(7).alignment = { horizontal: 'right', vertical: 'middle' };
      row.getCell(8).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

      for (let c = 1; c <= 8; c++) {
        row.getCell(c).font = { name: FONT_FAMILY, size: 9.5 };
        row.getCell(c).border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      }
      row.getCell(2).font = { name: FONT_FAMILY, size: 9.5, bold: true };
      row.getCell(6).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF047857' } };
      row.height = 24;
    });
  }

  const widths = [7, 26, 18, 16, 16, 14, 18, 46];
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
  headerTitle.value = 'BẢNG THEO DÕI ĐĂNG TÀI & CÂN XE LÚA VỀ NHẬP';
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

    row.getCell(1).value = item.stt;
    row.getCell(2).value = item.gioDangTai || '';
    row.getCell(3).value = item.bienSoXe;
    row.getCell(4).value = item.nhaCungCap || item.khachHangCan || '';
    row.getCell(5).value = item.loaiLua || '5451';
    row.getCell(6).value = uocTinhNum > 0 ? uocTinhNum : '';
    row.getCell(7).value = item.tenTaiXe || '';
    row.getCell(8).value = item.sdtTaiXe || '';
    row.getCell(9).value = ngayCanVal;
    row.getCell(10).value = gioCanVal;
    row.getCell(11).value = item.soPhieuCan || '';
    row.getCell(12).value = tlXeHangNum !== null ? tlXeHangNum : '';
    row.getCell(13).value = tlXeNum !== null ? tlXeNum : '';
    row.getCell(14).value = tlHangNum !== null ? tlHangNum : '';
    row.getCell(15).value = tlHangNum !== null ? Number((tlHangNum / 1000).toFixed(2)) : '';
    row.getCell(16).value = chenhLechNum !== null ? chenhLechNum : '';
    row.getCell(17).value = dispatchInfo.text;
    row.getCell(18).value = trangThaiText;
    row.getCell(19).value = canhBaoVaGhiChu;

    if (uocTinhNum > 0) row.getCell(6).numFmt = '#,##0';
    if (tlXeHangNum !== null) row.getCell(12).numFmt = '#,##0';
    if (tlXeNum !== null) row.getCell(13).numFmt = '#,##0';
    if (tlHangNum !== null) {
      row.getCell(14).numFmt = '#,##0';
      row.getCell(15).numFmt = '#,##0.00';
    }
    if (chenhLechNum !== null) row.getCell(16).numFmt = '+#,##0;-#,##0;0';

    row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };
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

    // Tô màu riêng ô Hướng Điều Phối / Ghe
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

  totalRow.getCell(15).value = Number((sumHang / 1000).toFixed(2));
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

  const colWidths = [7, 14, 16, 24, 13, 16, 22, 15, 13, 12, 11, 15, 13, 15, 14, 15, 28, 16, 40];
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
