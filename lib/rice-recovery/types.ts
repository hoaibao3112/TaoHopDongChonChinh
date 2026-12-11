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
  chenhLech: number | null;
  diaDiemCan: string;
  sheetSource: 'LỨC 1' | 'LỨC 2' | 'LỨC NSX';
  // Chỉ dùng nội bộ để tính trung bình trọng số ở dòng tổng hợp đầu trang, không xuất ra bảng.
  tongLuaKhoForWeight: number | null;
  canDauVaoForWeight: number | null;
}

export interface RecoverySummary {
  avgTyLeThuHoiLuaKho: number | null;
  avgTlThuHoiDauVao: number | null;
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

export interface RecoveryReportInputBuffers {
  khoBuf?: Buffer | null;
  tuoiBuf?: Buffer | null;
  xayLucBuf?: Buffer | null;
  xayNsxBuf?: Buffer | null;
  targetDateKey: string;
}
