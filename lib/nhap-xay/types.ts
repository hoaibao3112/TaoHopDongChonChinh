export type MillingTargetSheet = 'LUC_1' | 'LUC_2' | 'LUC_NSX';

export interface MillingSourceLot {
  maLo: string;
  vehicle: string;
  supplier: string;
  riceVariety: string;
  weightKg: number;
  dryWeightHintKg: number | null;
  ngayCanIso: string | null;
  sourceKind: 'fresh' | 'dry';
}

export interface MillingRecord {
  id: string;
  targetSheet: MillingTargetSheet;
  ngayThang: string; // YYYY-MM-DD
  maXay: string;
  doiNhap: string;
  thoRang: string; // Dùng cho LỨC NSX
  tenPhuongTien: string;
  diemSay: string;
  khachHang: string;
  maHieu: string; // Nhà cung cấp
  loaiLua: string;
  maLo: string;
  canDauVaoKg: number;
  luaKhoBonKg: number;
  luaKhoGheKg: number;
  soLuongGaoSayKg: number;
  bonChuaGao: string;
  vao: string;
  bonChuyen: string; // Dùng cho LỨC 2
  ngayChuyen: string; // Dùng cho LỨC 2
  lau: string;
  thanhTien: string;
  doAm: string;
  ngayXay: string; // YYYY-MM-DD hoặc ''
  bonLua: string;
  maLau: string;
  donGiaTangBo: number | null;
  ghiChu: string;
  sourceStatus: 'manual' | 'from_rice' | 'from_xay_incomplete';
  completed: boolean;
  sourceLots: MillingSourceLot[];
  updatedAt: string;
}

export interface MillingDayBucket {
  monthKey: string; // YYYY-MM
  targetSheet: MillingTargetSheet;
  records: MillingRecord[];
  updatedAt: string;
}

export interface PendingXayIncompleteRow {
  uid: string;
  targetSheet: MillingTargetSheet;
  excelRowNumber: number;
  ngayThang: string;
  maXay: string;
  doiNhap: string;
  thoRang: string;
  tenPhuongTien: string;
  diemSay: string;
  khachHang: string;
  maHieu: string;
  loaiLua: string;
  maLo: string;
  canDauVaoKg: number;
  luaKhoBonKg: number;
  luaKhoGheKg: number;
  soLuongGaoSayKg: number;
  bonChuaGao: string;
  vao: string;
  bonChuyen: string;
  ngayChuyen: string;
  lau: string;
  thanhTien: string;
  doAm: string;
  ngayXay: string;
  bonLua: string;
  maLau: string;
  donGiaTangBo: number | null;
  ghiChu: string;
  dryWeightHintKg: number | null;
  missingFields: string[];
}

export interface PendingRiceLotRow {
  uid: string;
  sourceKind: 'fresh' | 'dry';
  excelRowNumber: number;
  ngayCanIso: string | null;
  supplier: string;
  vehicle: string;
  isVehicle: boolean;
  riceVariety: string;
  maLo: string;
  maLau?: string;
  maLauMonthKey?: string;
  weightKg: number;
  dryWeightHintKg: number | null;
  diemSay: string;
  doiNhap: string;
  suggestedTargetSheet: MillingTargetSheet;
  suggestedXayDateIso: string | null;
  xayStatus: 'not_in_xay' | 'incomplete_in_xay' | 'done_in_xay';
}

export interface MillingImportSummary {
  incompleteXayRows: PendingXayIncompleteRow[];
  riceLots: PendingRiceLotRow[];
  doneLotCodes: string[];
  warnings: string[];
}
