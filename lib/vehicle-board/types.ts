export type VehicleColumnId =
  | 'pt_trong'
  | 'pt_cho'
  | 'pt_nhan_lua_kho'
  | 'pt_nhan_lua_tuoi'
  | 'pt_tang_bo'
  | 'pt_nhan_gao';

export type VehicleGroup = 'nguyen_nguyen' | 'external';

export interface VehicleColumnMeta {
  id: VehicleColumnId;
  label: string;
  shortLabel: string;
  description: string;
}

// Thông tin công việc hiện tại của phương tiện (gắn theo cột)
export interface VehicleJobInfo {
  khachHangs?: string[];        // Danh sách khách hàng (hỗ trợ nhiều KH: tăng bo, nhận gạo)
  loaiLua?: 'tuoi' | 'kho';    // Chỉ dùng cho cột nhận lúa
  khoiLuongTan?: number;        // Khối lượng (tấn)
  ghiChu?: string;              // Ghi chú thêm
  nhapKhoXong?: boolean;        // Đánh dấu đã nhập lúa khô xong (cho phép điều chuyến mới)
}

export interface VehicleItem {
  id: string;
  name: string;
  group: VehicleGroup;
  columnId: VehicleColumnId;
  order: number;
  capacityTons: number; // Khối lượng chở tối đa của tàu (tấn)
  regNumber?: string;   // Số đăng ký (vd: ĐT-21714)
  codeNumber?: string;  // Số hiệu (vd: 52)
  note?: string;
  jobInfo?: VehicleJobInfo; // Thông tin công việc hiện tại (chờ ai, nhận của ai, tăng bo ai...)
}

export interface VehicleBoardState {
  date?: string; // YYYY-MM-DD
  inheritedFromDate?: string; // Ngày nguồn nếu vừa kế thừa từ ngày trước
  vehicles: VehicleItem[];
  updatedAt: string;
}

export interface DailyPlanRow {
  id: string;
  kcs: string;
  supplier: string;
  contractNo: string;
  riceType: string;
  quantityKg: number;
  pricePerKg: number;
  location: string;
  note: string;
  vehicleIds: string[]; // Danh sách ID phương tiện được gán (mỗi phương tiện chỉ gán 1 nơi trong ngày)
  receiveNote?: string; // Ghi chú nhận hàng (điền tay)
}

export interface DailyIntakePlan {
  date: string; // YYYY-MM-DD
  rows: DailyPlanRow[];
  updatedAt: string;
}

export interface DispatchOrder {
  id: string;
  vehicleCode: string; // vd: NN05, NN25
  vehicleId?: string; // ID trên VehicleBoardView nếu khớp
  dispatchDateIso: string; // Ngày điều lệnh (YYYY-MM-DD)
  targetDateIso?: string; // Ngày dự kiến nhận (YYYY-MM-DD)
  kcs: string;
  customerGroup: string;
  riceForm: 'tuoi' | 'kho' | 'unknown';
  note: string;
  sourceText?: string;
  manualDone?: boolean;
  createdAt: string;
}

export interface IntakeSlipBrief {
  source: 'fresh' | 'dry';
  ngayCanIso: string;
  ngayCanDmy: string;
  phuongTien: string;
  nhaCungCap: string;
  loaiLua: string;
  soLuongKg: number;
  soHd: string;
}

export interface DispatchMatchResult {
  order: DispatchOrder;
  status: 'matched' | 'overdue' | 'pending' | 'manual_done';
  daysElapsed: number;
  matchedSlips: IntakeSlipBrief[];
  totalMatchedKg: number;
  firstMatchDateDmy: string;
  warningMessage: string;
}

export interface ParsedDispatchFromImage {
  vehicles: string[];
  kcs: string;
  customerGroup: string;
  riceForm: 'tuoi' | 'kho' | 'unknown';
  note: string;
  rawText: string;
  /** Nếu ảnh chụp có nhiều khung tin nhắn điều tàu riêng biệt, trả về từng cụm */
  groups?: Array<{
    vehicles: string[];
    kcs: string;
    customerGroup: string;
    riceForm: 'tuoi' | 'kho' | 'unknown';
    note: string;
  }>;
}

export interface DispatchImageRecord {
  id: string;
  dateIso: string; // YYYY-MM-DD
  dataUrl: string; // compressed base64 data URL
  vehicles: string[];
  kcs: string;
  customerGroup: string;
  createdAt: string;
}
