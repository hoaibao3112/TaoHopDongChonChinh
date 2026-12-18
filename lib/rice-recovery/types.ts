// Kiểu dữ liệu cho báo cáo thu hồi lúa tươi/khô.

export interface RecoveryRow {
  ksc: string;
  ngayThang: string | null; // 'yyyy-mm-dd'
  tenPhuongTien: string;
  diemSay: string;
  nhaCungCap: string;
  loaiLua: string;
  maLo: string;
  tyLeThuHoiLuaKho: number | null;
  tlThuHoiDauVao: number | null;
  tyLeNgotSauSay: number | null; // Giá trị % (vd 14.52 nghĩa là 14.52%)
  chenhLech: number | null;
  diaDiemCan: string;
  sheetSource: 'LỨC 1' | 'LỨC 2' | 'LỨC NSX';
  // Chỉ dùng nội bộ để tính trung bình trọng số ở dòng tổng hợp, không xuất ra bảng.
  tongLuaKhoForWeight: number | null;
  canDauVaoForWeight: number | null;
}

export interface RecoverySummary {
  avgTyLeThuHoiLuaKho: number | null;
  avgTlThuHoiDauVao: number | null;
  avgTyLeNgotSauSay: number | null; // Trung bình trọng số % ngót sau sấy (vd 14.52 = 14.52%)
  totalChenhLech: number | null;
  rowCount: number;
  targetDateKey: string;
  targetDateDmy: string;
  notFoundLotCodes: string[];
  missingFiles: string[];
}

export interface RecoveryReportResult {
  rows: RecoveryRow[];
  summary: RecoverySummary;
}

/** Tên sheet -> mảng 2 chiều (AOA) các ô giá trị. Ngày đã được chuyển thành 'yyyy-mm-dd'. */
export type SheetAoaMap = Record<string, unknown[][]>;

export interface RecoveryReportInputSheets {
  khoSheets?: SheetAoaMap | null;
  tuoiSheets?: SheetAoaMap | null;
  xayLucSheets?: SheetAoaMap | null;
  xayNsxSheets?: SheetAoaMap | null;
  targetDateKey: string;
}