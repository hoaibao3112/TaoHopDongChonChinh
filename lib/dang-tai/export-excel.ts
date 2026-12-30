import ExcelJS from 'exceljs';
import { sanitizeExcelCell } from '@/lib/excel/sanitizeCell';
import { calculateDangTaiSummary } from '@/lib/dang-tai/orderValidator';
import { formatGioDangTaiDisplay } from '@/lib/dang-tai/registrationTime';
import { DieuphoiHuongTangBo, XeDangTai } from '@/lib/dang-tai/types';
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

function formatDispatchInline(truck: XeDangTai): string {
  if (truck.dieuPhoiLoai === 'nhap_say_tm') {
    return 'Sấy trực tiếp NSX TM';
  }
  if (truck.dieuPhoiLoai === 'tang_bo_ghe') {
    const ghe = truck.dieuPhoiGheName || 'Chưa chọn ghe';
    const dir = formatDirectionShort(truck.dieuPhoiHuongTangBo);
    return `Tăng bo: ${ghe} (${dir})`;
  }
  if (truck.dieuPhoiLoai === 'lo_ngoai') {
    const lo = truck.dieuPhoiLoNgoai?.trim() || 'Lò ngoài';
    return `Sấy lò ngoài: ${lo}`;
  }
  return '';
}

function formatShortWeighDateTime(item: XeDangTai): string {
  const rawNgay =
    item.ngayCan ||
    (item.ngayGioCan && item.ngayGioCan.includes(' ')
      ? item.ngayGioCan.split(' ')[0]
      : item.ngayGioCan && (item.ngayGioCan.includes('/') || item.ngayGioCan.includes('-'))
        ? item.ngayGioCan
        : '');
  const rawGio =
    item.gioCan ||
    (item.ngayGioCan && item.ngayGioCan.includes(' ')
      ? item.ngayGioCan.split(' ')[1]
      : item.ngayGioCan && item.ngayGioCan.includes(':')
        ? item.ngayGioCan
        : '');

  let shortDate = rawNgay.trim();
  const dmyMatch = shortDate.match(/^(\d{1,2})\/(\d{1,2})\/\d{4}$/);
  if (dmyMatch) {
    shortDate = `${dmyMatch[1].padStart(2, '0')}/${dmyMatch[2].padStart(2, '0')}`;
  }

  let shortTime = rawGio.trim();
  const timeMatch = shortTime.match(/^(\d{1,2}:\d{2})/);
  if (timeMatch) {
    shortTime = timeMatch[1];
  }

  return [shortDate, shortTime].filter(Boolean).join(' ');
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
      top: { style: 'thin', color: { argb: 'FF1E293B' } },
      left: { style: 'thin', color: { argb: 'FF3B82F6' } },
      bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
      right: { style: 'thin', color: { argb: 'FF3B82F6' } },
    };
  });
  row.height = 30;
}

/**
 * Xuất file Excel Đăng Tài 1 Sheet duy nhất (`Bang_Dang_Tai`), chuẩn in A4 ngang,
 * giao diện rõ đẹp và luôn đưa đầy đủ cả xe đã cân lẫn xe mới đăng tài chưa cân.
 */
export async function buildDangTaiExcelBuffer({
  date,
  items,
}: BuildDangTaiExcelOptions): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Công ty TNHH XNK Chơn Chính';
  workbook.created = new Date();

  const summary = calculateDangTaiSummary(items, date);
  const totalEffectiveKg = items.reduce((sum, item) => sum + getTruckEffectiveKg(item), 0);

  const sheet = workbook.addWorksheet('Bang_Dang_Tai', {
    views: [{ showGridLines: true, state: 'frozen', ySplit: 7 }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 },
    },
  });

  // 1. Banner tiêu đề (15 cột A:O)
  sheet.mergeCells('A1:O1');
  const headerCompany = sheet.getCell('A1');
  headerCompany.value = 'CÔNG TY TNHH XUẤT NHẬP KHẨU CHƠN CHÍNH';
  headerCompany.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FF1E3A8A' } };
  headerCompany.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 20;

  sheet.mergeCells('A2:O2');
  const headerTitle = sheet.getCell('A2');
  headerTitle.value = `BẢNG KÊ ĐĂNG TÀI & CÂN XE LÚA NGÀY ${formatDateVi(date)}`;
  headerTitle.font = { name: FONT_FAMILY, size: 16, bold: true, color: { argb: 'FF0F172A' } };
  headerTitle.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 28;

  sheet.mergeCells('A3:O3');
  const headerSubtitle = sheet.getCell('A3');
  const exportTime = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  headerSubtitle.value = `Mốc theo dõi 24H (00:00 - 23:59)  •  Tổng số xe: ${summary.tongXe} xe (Đã cân: ${summary.daCan} · Chưa cân: ${summary.choCan})  •  Xuất lúc: ${exportTime}`;
  headerSubtitle.font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: 'FF475569' } };
  headerSubtitle.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(3).height = 19;

  // 2. 4 Thẻ KPI Tổng Hợp Gọn Đẹp
  sheet.mergeCells('A4:C4');
  sheet.mergeCells('A5:C5');
  sheet.getCell('A4').value = `🚛 TỔNG XE ĐĂNG TÀI: ${summary.tongXe} XE`;
  sheet.getCell('A4').font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF1E40AF' } };
  sheet.getCell('A4').alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getCell('A5').value = `Đã cân: ${summary.daCan}  |  Chờ cân: ${summary.choCan}${
    summary.saiStt > 0 ? `  |  Lệch STT: ${summary.saiStt}` : ''
  }`;
  sheet.getCell('A5').font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF2563EB' } };
  sheet.getCell('A5').alignment = { horizontal: 'center', vertical: 'middle' };

  sheet.mergeCells('D4:G4');
  sheet.mergeCells('D5:G5');
  const uocTinhTanStr = toTons(summary.tongKgUocTinh).toLocaleString('vi-VN', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  });
  sheet.getCell('D4').value = '📋 TỔNG ƯỚC TÍNH (KỂ CẢ CHƯA CÂN)';
  sheet.getCell('D4').font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF92400E' } };
  sheet.getCell('D4').alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getCell('D5').value = `${summary.tongKgUocTinh.toLocaleString('vi-VN')} kg (~${uocTinhTanStr} tấn)`;
  sheet.getCell('D5').font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FFB45309' } };
  sheet.getCell('D5').alignment = { horizontal: 'center', vertical: 'middle' };

  sheet.mergeCells('H4:K4');
  sheet.mergeCells('H5:K5');
  const thucTeTanStr = toTons(summary.tongKgThucTe).toLocaleString('vi-VN', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  });
  sheet.getCell('H4').value = `⚖️ ĐÃ CÂN THỰC TẾ (${summary.daCan} XE)`;
  sheet.getCell('H4').font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF065F46' } };
  sheet.getCell('H4').alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getCell('H5').value = `${summary.tongKgThucTe.toLocaleString('vi-VN')} kg (~${thucTeTanStr} tấn)`;
  sheet.getCell('H5').font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF047857' } };
  sheet.getCell('H5').alignment = { horizontal: 'center', vertical: 'middle' };

  sheet.mergeCells('L4:O4');
  sheet.mergeCells('L5:O5');
  const duKienTanStr = toTons(totalEffectiveKg).toLocaleString('vi-VN', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  });
  const chenhLechSign = summary.tongChenhLechKg > 0 ? '+' : '';
  sheet.getCell('L4').value = '🌾 TỔNG SẢN LƯỢNG TOÀN NGÀY (THỰC CÂN + CHƯA CÂN)';
  sheet.getCell('L4').font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF3730A3' } };
  sheet.getCell('L4').alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getCell('L5').value = `${totalEffectiveKg.toLocaleString('vi-VN')} kg (~${duKienTanStr} tấn) · Chênh lệch đã cân: ${chenhLechSign}${summary.tongChenhLechKg.toLocaleString('vi-VN')} kg`;
  sheet.getCell('L5').font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF4338CA' } };
  sheet.getCell('L5').alignment = { horizontal: 'center', vertical: 'middle' };

  styleRangeBox(sheet, 4, 5, 1, 3, 'FFEFF6FF', 'FF93C5FD');
  styleRangeBox(sheet, 4, 5, 4, 7, 'FFFEFCE8', 'FFFDE047');
  styleRangeBox(sheet, 4, 5, 8, 11, 'FFECFDF5', 'FF6EE7B7');
  styleRangeBox(sheet, 4, 5, 12, 15, 'FFEEF2FF', 'FFA5B4FC');
  sheet.getRow(4).height = 20;
  sheet.getRow(5).height = 22;
  sheet.getRow(6).height = 8;

  // 3. Header bảng chính (15 cột vừa khít trang A4 ngang)
  const headers = [
    'STT',
    'Giờ ĐT (24h)',
    'Biển Số Xe',
    'Nhà Cung Cấp',
    'Loại Lúa',
    'Ước Tính (Kg)',
    'Tài Xế',
    'Số Điện Thoại',
    'Số Phiếu',
    'Ngày / Giờ Cân',
    'Thực Cân (Kg)',
    'Sản Lượng (Tấn)',
    'Chênh Lệch (Kg)',
    'Trạng Thái',
    'Ghi Chú / Điều Phối',
  ];
  applyTableHeaderRow(sheet.getRow(7), headers, 'FF1E3A8A');
  sheet.autoFilter = 'A7:O7';

  // 4. Dòng dữ liệu (luôn đưa đầy đủ cả xe đã cân lẫn xe mới đăng tài chưa cân)
  let currentRowIdx = 8;
  let sumUocTinh = 0;
  let sumThucCan = 0;
  let sumEffectiveKg = 0;
  let sumChenhLech = 0;

  if (items.length === 0) {
    sheet.mergeCells('A8:O8');
    const emptyCell = sheet.getCell('A8');
    emptyCell.value = 'Chưa có phương tiện nào trong danh sách đăng tài ngày này.';
    emptyCell.font = { name: FONT_FAMILY, size: 10, italic: true, color: { argb: 'FF64748B' } };
    emptyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    emptyCell.border = {
      top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };
    sheet.getRow(8).height = 28;
    currentRowIdx = 9;
  } else {
    items.forEach((item, idx) => {
      const row = sheet.getRow(currentRowIdx);
      const isApproved = !!item.daChapNhanHopLe;
      const isSaiStt = (item.trangThai === 'sai_stt' || item.canHopLeSTT === false) && !isApproved;
      const isDaCan = item.trangThai === 'da_can' || isApproved || isSaiStt;
      const hasActualWeight = typeof item.tlHangKg === 'number' && item.tlHangKg > 0;

      const uocTinhNum = typeof item.soLuongUocTinh === 'number' ? item.soLuongUocTinh : 0;
      const tlHangNum = hasActualWeight ? (item.tlHangKg as number) : null;
      const effectiveKg = getTruckEffectiveKg(item);
      const effectiveTons = toTons(effectiveKg);
      const chenhLechNum = typeof item.chenhLechKg === 'number' ? item.chenhLechKg : null;

      sumUocTinh += uocTinhNum;
      if (tlHangNum !== null) sumThucCan += tlHangNum;
      sumEffectiveKg += effectiveKg;
      if (chenhLechNum !== null) sumChenhLech += chenhLechNum;

      const gioDangTaiInfo = formatGioDangTaiDisplay(item, date);
      const weighDateTime = formatShortWeighDateTime(item);
      const dispatchNote = formatDispatchInline(item);
      const noteParts = isApproved
        ? [dispatchNote, item.ghiChu || '']
        : isSaiStt
          ? [dispatchNote, item.canhBaoSTT || '', item.ghiChu || '']
          : [dispatchNote, item.ghiChu || ''];
      const noteText = noteParts.map((s) => s.trim()).filter(Boolean).join(' | ');

      const trangThaiText = isSaiStt
        ? 'Lệch STT ⚠️'
        : isDaCan
          ? 'Đã cân ✓'
          : 'Chờ cân ⏳';

      row.getCell(1).value = item.stt;
      row.getCell(2).value = gioDangTaiInfo.fullText || '—';
      row.getCell(3).value = sanitizeExcelCell(item.bienSoXe);
      row.getCell(4).value = sanitizeExcelCell(item.nhaCungCap || item.khachHangCan || '') || '—';
      row.getCell(5).value = sanitizeExcelCell(item.loaiLua || '5451');
      row.getCell(6).value = uocTinhNum > 0 ? uocTinhNum : '';
      row.getCell(7).value = sanitizeExcelCell(item.tenTaiXe || '') || '—';
      row.getCell(8).value = sanitizeExcelCell(item.sdtTaiXe || '') || '—';
      row.getCell(9).value = item.soPhieuCan ? `#${sanitizeExcelCell(item.soPhieuCan)}` : '—';
      row.getCell(10).value = weighDateTime || 'Chưa cân';
      row.getCell(11).value = tlHangNum !== null ? tlHangNum : 'Chưa cân';
      row.getCell(12).value = effectiveTons;
      row.getCell(13).value = chenhLechNum !== null ? chenhLechNum : '—';
      row.getCell(14).value = trangThaiText;
      row.getCell(15).value = sanitizeExcelCell(noteText);

      if (uocTinhNum > 0) row.getCell(6).numFmt = '#,##0';
      if (tlHangNum !== null) row.getCell(11).numFmt = '#,##0';
      row.getCell(12).numFmt = '#,##0.00';
      if (chenhLechNum !== null) row.getCell(13).numFmt = '+#,##0;-#,##0;0';

      row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(2).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(4).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      row.getCell(5).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };
      row.getCell(7).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      row.getCell(8).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(9).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(10).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(11).alignment = { horizontal: tlHangNum !== null ? 'right' : 'center', vertical: 'middle' };
      row.getCell(12).alignment = { horizontal: 'right', vertical: 'middle' };
      row.getCell(13).alignment = { horizontal: chenhLechNum !== null ? 'right' : 'center', vertical: 'middle' };
      row.getCell(14).alignment = { horizontal: 'center', vertical: 'middle' };
      row.getCell(15).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

      // Màu nền dòng nhẹ nhàng, phân biệt rõ xe chờ cân vs đã cân vs lệch STT
      let rowBg = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
      let borderColor = 'FFE2E8F0';
      if (isSaiStt) {
        rowBg = 'FFFFF1F2';
        borderColor = 'FFFECDD3';
      } else if (!isDaCan) {
        rowBg = 'FFFFFBEB';
        borderColor = 'FFFDE68A';
      }

      for (let col = 1; col <= 15; col++) {
        const cell = row.getCell(col);
        cell.font = { name: FONT_FAMILY, size: 10, color: { argb: 'FF0F172A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBg } };
        cell.border = {
          top: { style: 'thin', color: { argb: borderColor } },
          left: { style: 'thin', color: { argb: borderColor } },
          bottom: { style: 'thin', color: { argb: borderColor } },
          right: { style: 'thin', color: { argb: borderColor } },
        };
      }

      // Nhấn mạnh các cột quan trọng
      row.getCell(1).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF0F172A' } };
      if (gioDangTaiInfo.isOvernight) {
        row.getCell(2).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF3730A3' } };
      }
      row.getCell(3).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF0F172A' } };
      row.getCell(5).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF1E40AF' } };
      if (item.tenTaiXe) {
        row.getCell(7).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF0F172A' } };
      }
      if (item.sdtTaiXe) {
        row.getCell(8).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF1D4ED8' } };
      }

      if (tlHangNum !== null) {
        row.getCell(11).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF047857' } };
        row.getCell(12).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF047857' } };
      } else {
        row.getCell(10).font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: 'FF94A3B8' } };
        row.getCell(11).font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: 'FFB45309' } };
        row.getCell(12).font = { name: FONT_FAMILY, size: 10, bold: true, italic: true, color: { argb: 'FFB45309' } };
      }

      if (chenhLechNum !== null) {
        row.getCell(13).font = {
          name: FONT_FAMILY,
          size: 10,
          bold: true,
          color: { argb: chenhLechNum > 0 ? 'FF2563EB' : chenhLechNum < 0 ? 'FFDC2626' : 'FF475569' },
        };
      } else {
        row.getCell(13).font = { name: FONT_FAMILY, size: 10, color: { argb: 'FF94A3B8' } };
      }

      // Badge Trạng thái
      if (isSaiStt) {
        row.getCell(14).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        row.getCell(14).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FFDC2626' } };
      } else if (isDaCan) {
        row.getCell(14).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        row.getCell(14).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FF15803D' } };
      } else {
        row.getCell(14).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        row.getCell(14).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: 'FFB45309' } };
      }

      row.height = noteText.length > 42 || gioDangTaiInfo.isOvernight ? 32 : 24;
      currentRowIdx++;
    });
  }

  // 5. Dòng TỔNG CỘNG
  const totalRow = sheet.getRow(currentRowIdx);
  sheet.mergeCells(`A${currentRowIdx}:E${currentRowIdx}`);
  const totalLabel = totalRow.getCell(1);
  totalLabel.value = `TỔNG CỘNG (${items.length} XE · ĐÃ CÂN: ${summary.daCan} · CHỜ CÂN: ${summary.choCan}):`;
  totalLabel.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: 'FF0F172A' } };
  totalLabel.alignment = { horizontal: 'right', vertical: 'middle' };

  totalRow.getCell(6).value = sumUocTinh;
  totalRow.getCell(6).numFmt = '#,##0';
  totalRow.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };

  totalRow.getCell(11).value = sumThucCan;
  totalRow.getCell(11).numFmt = '#,##0';
  totalRow.getCell(11).alignment = { horizontal: 'right', vertical: 'middle' };

  totalRow.getCell(12).value = toTons(sumEffectiveKg);
  totalRow.getCell(12).numFmt = '#,##0.00';
  totalRow.getCell(12).alignment = { horizontal: 'right', vertical: 'middle' };

  totalRow.getCell(13).value = sumChenhLech;
  totalRow.getCell(13).numFmt = '+#,##0;-#,##0;0';
  totalRow.getCell(13).alignment = { horizontal: 'right', vertical: 'middle' };

  for (let col = 1; col <= 15; col++) {
    const cell = totalRow.getCell(col);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.font = { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF0F172A' } },
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  }
  totalRow.getCell(6).font = { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: 'FFB45309' } };
  totalRow.getCell(11).font = { name: FONT_FAMILY, size: 10.5, bold: true, color: { argb: 'FF047857' } };
  totalRow.getCell(12).font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: 'FF1E3A8A' } };
  totalRow.getCell(13).font = {
    name: FONT_FAMILY,
    size: 10.5,
    bold: true,
    color: { argb: sumChenhLech >= 0 ? 'FF2563EB' : 'FFDC2626' },
  };
  totalRow.height = 28;
  currentRowIdx++;

  // 6. Chú thích rõ ràng ở chân bảng
  sheet.mergeCells(`A${currentRowIdx}:O${currentRowIdx}`);
  const footnoteCell = sheet.getCell(`A${currentRowIdx}`);
  footnoteCell.value =
    '* Lưu ý: Xe mới đăng tài chưa cân vẫn được đưa đầy đủ vào bảng. Cột "Sản Lượng (Tấn)" lấy Thực cân đối với xe đã cân (chữ xanh đậm) và lấy Ước tính đối với xe chờ cân (chữ nâu nghiêng) để tổng hợp sản lượng toàn ngày.';
  footnoteCell.font = { name: FONT_FAMILY, size: 9, italic: true, color: { argb: 'FF475569' } };
  footnoteCell.alignment = { horizontal: 'left', vertical: 'middle' };
  sheet.getRow(currentRowIdx).height = 22;

  const colWidths = [6, 15, 14, 21, 12, 13, 18, 13, 9, 15, 14, 14, 13, 16, 29];
  colWidths.forEach((w, idx) => {
    sheet.getColumn(idx + 1).width = w;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
