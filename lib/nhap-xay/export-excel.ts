import ExcelJS from 'exceljs';
import { computeMillingMetrics } from './calculator';
import type { MillingRecord, MillingTargetSheet } from './types';

function formatDmy(iso: string): string {
  const m = (iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function addMillingSheet(
  wb: ExcelJS.Workbook,
  sheetTitle: string,
  targetSheet: MillingTargetSheet,
  records: MillingRecord[]
) {
  const ws = wb.addWorksheet(sheetTitle);
  const isNsx = targetSheet === 'LUC_NSX';
  const isLuc2 = targetSheet === 'LUC_2';

  const headers = isNsx
    ? [
        'STT',
        'Ngày Tháng',
        'Mã Xay',
        'Đội nhập lúa khô',
        'Thợ rằng',
        'Tên Phương Tiện',
        'Điểm Sấy',
        'Khách Hàng',
        'Mã Hiệu (Cò)',
        'Loại Lúa',
        'Mã Lô',
        'Cân Đầu Vào (kg)',
        'Lúa Khô Bồn (kg)',
        'Lúa Khô Ghe (kg)',
        'Tổng Lúa Khô (kg)',
        'Số Lượng Gạo Sầy (kg)',
        'Tỷ Lệ Thu Hồi Lúa Khô (kg)',
        'TL Thu Hồi Đầu Vào (Kg)',
        'Chênh Lệch (LK- ĐV)',
        'Tỷ Lệ Hao Hụt Lúa Khô (%)',
        'Bồn Chứa GẠO',
        'Vào',
        'Lau',
        'Thành Tiền (vnđ)',
        'Độ Ẩm',
        'Ngày Xay',
        'Bồn lúa',
        'Mã Lau',
        'Đơn giá tăng bo',
        'Thành Tiền Tăng Bo',
        'Thu hồi trấu kg/20',
        'Tổng thu trấu kg',
        'GHI CHÚ',
      ]
    : [
        'STT',
        'Ngày Tháng',
        'Mã Xay',
        'Đội Nhập',
        'Tên Phương Tiện',
        'Điểm Sấy',
        'Khách Hàng',
        'Mã Hiệu (Cò)',
        'Loại Lúa',
        'Mã Lô',
        'Cân Đầu Vào (kg)',
        'Lúa Khô Bồn (kg)',
        'Lúa Khô Ghe (kg)',
        'Tổng Lúa Khô (kg)',
        'Số Lượng Gạo Sầy (kg)',
        'Tỷ Lệ Thu Hồi Lúa Khô (kg)',
        'TL Thu Hồi Đầu Vào (Kg)',
        'Chênh Lệch (LK- ĐV)',
        'Tỷ Lệ Hao Hụt Lúa Khô (%)',
        'Bồn Chứa GẠO',
        'Vào',
        ...(isLuc2 ? ['Bồn chuyển', 'Ngày chuyển'] : []),
        'Lau',
        'Thành Tiền (vnđ)',
        'Độ Ẩm',
        'Ngày Xay',
        'Bồn lúa',
        'Mã Lau',
        'Đơn giá tăng bo',
        ...(isLuc2 ? [] : ['Thành Tiền Tăng Bo']),
        'Thu hồi trấu kg/20',
        'Tổng thu trấu kg',
        'GHI CHÚ',
      ];

  const titleRow = ws.addRow([`DANH SÁCH NHẬP XAY — ${sheetTitle}`]);
  titleRow.font = { name: 'Times New Roman', size: 14, bold: true, color: { argb: 'FF0F766E' } };
  ws.addRow([]);

  const hdr = ws.addRow(headers);
  hdr.height = 30;
  hdr.eachCell((cell) => {
    cell.font = { name: 'Times New Roman', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });

  records.forEach((r, idx) => {
    const m = computeMillingMetrics(r);
    const excelRowIdx = idx + 4;
    const rowValues: unknown[] = isNsx
      ? [
          idx + 1,
          formatDmy(r.ngayThang),
          r.maXay,
          r.doiNhap,
          r.thoRang,
          r.tenPhuongTien,
          r.diemSay,
          r.khachHang,
          r.maHieu,
          r.loaiLua,
          r.maLo,
          r.canDauVaoKg || null,
          r.luaKhoBonKg || null,
          r.luaKhoGheKg || null,
          { formula: `M${excelRowIdx}+N${excelRowIdx}`, result: m.tongLuaKhoKg },
          r.soLuongGaoSayKg || null,
          { formula: `IF(O${excelRowIdx}>0,P${excelRowIdx}/O${excelRowIdx}*20,0)`, result: m.tyLeThuHoiLuaKho ?? 0 },
          { formula: `IF(L${excelRowIdx}>0,P${excelRowIdx}/L${excelRowIdx}*20,0)`, result: m.tlThuHoiDauVao ?? 0 },
          { formula: `O${excelRowIdx}-L${excelRowIdx}`, result: m.chenhLechKg },
          { formula: `IF(L${excelRowIdx}>0,(L${excelRowIdx}-O${excelRowIdx})/L${excelRowIdx},0)`, result: (m.phanTramMatSauSay ?? 0) / 100 },
          r.bonChuaGao,
          r.vao,
          r.lau,
          r.thanhTien,
          r.doAm,
          formatDmy(r.ngayXay),
          r.bonLua,
          r.maLau,
          r.donGiaTangBo ?? null,
          { formula: `O${excelRowIdx}*AC${excelRowIdx}`, result: m.thanhTienTangBo ?? 0 },
          { formula: `20-Q${excelRowIdx}`, result: m.thuHoiTrauPer20 ?? 0 },
          { formula: `AE${excelRowIdx}*(O${excelRowIdx}/20)`, result: m.tongThuTrauKg ?? 0 },
          r.ghiChu,
        ]
      : [
          idx + 1,
          formatDmy(r.ngayThang),
          r.maXay,
          r.doiNhap,
          r.tenPhuongTien,
          r.diemSay,
          r.khachHang,
          r.maHieu,
          r.loaiLua,
          r.maLo,
          r.canDauVaoKg || null,
          r.luaKhoBonKg || null,
          r.luaKhoGheKg || null,
          { formula: `L${excelRowIdx}+M${excelRowIdx}`, result: m.tongLuaKhoKg },
          r.soLuongGaoSayKg || null,
          { formula: `IF(N${excelRowIdx}>0,O${excelRowIdx}/N${excelRowIdx}*20,0)`, result: m.tyLeThuHoiLuaKho ?? 0 },
          { formula: `IF(K${excelRowIdx}>0,O${excelRowIdx}/K${excelRowIdx}*20,0)`, result: m.tlThuHoiDauVao ?? 0 },
          { formula: `N${excelRowIdx}-K${excelRowIdx}`, result: m.chenhLechKg },
          { formula: `IF(K${excelRowIdx}>0,(K${excelRowIdx}-N${excelRowIdx})/K${excelRowIdx},0)`, result: (m.phanTramMatSauSay ?? 0) / 100 },
          r.bonChuaGao,
          r.vao,
          ...(isLuc2 ? [r.bonChuyen, formatDmy(r.ngayChuyen)] : []),
          r.lau,
          r.thanhTien,
          r.doAm,
          formatDmy(r.ngayXay),
          r.bonLua,
          r.maLau,
          r.donGiaTangBo ?? null,
          ...(isLuc2 ? [] : [{ formula: `N${excelRowIdx}*AB${excelRowIdx}`, result: m.thanhTienTangBo ?? 0 }]),
          { formula: `20-P${excelRowIdx}`, result: m.thuHoiTrauPer20 ?? 0 },
          isLuc2
            ? { formula: `N${excelRowIdx}-O${excelRowIdx}`, result: m.tongThuTrauKg ?? 0 }
            : { formula: `AD${excelRowIdx}*(N${excelRowIdx}/20)`, result: m.tongThuTrauKg ?? 0 },
          r.ghiChu,
        ];

    const row = ws.addRow(rowValues);
    row.eachCell((cell) => {
      cell.font = { name: 'Times New Roman', size: 10.5 };
      cell.alignment = { vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  });

  ws.columns.forEach((col, i) => {
    col.width = i === 0 ? 6 : i === 4 || i === 5 || i === 8 || i === 9 || i === 10 ? 22 : 14;
  });
}

export async function buildNhapXayExcelBuffer(params: {
  luc1: MillingRecord[];
  luc2: MillingRecord[];
  lucNsx: MillingRecord[];
}): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  addMillingSheet(wb, 'LỨC 1', 'LUC_1', params.luc1);
  addMillingSheet(wb, 'LỨC 2', 'LUC_2', params.luc2);
  addMillingSheet(wb, 'LỨC NSX', 'LUC_NSX', params.lucNsx);
  const buffer = await wb.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
}
