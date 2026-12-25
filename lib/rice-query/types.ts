export type RiceDatasetSource = 'fresh' | 'dry';
export type RiceDatasetScope = 'fresh' | 'dry' | 'both';

export type QueryDateMode =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'latest_in_file'
  | 'exact_date'
  | 'month'
  | 'last_n_days'
  | 'date_range';

export type RiceQueryIntentType = 'filter' | 'availability';

export type RiceAnomalyMode =
  | 'none'
  | 'missing_price'
  | 'stale_unweighed_fresh'
  | 'dry_not_arrived'
  | 'high_loss'
  | 'duplicate_candidate';

export type RicePivotDimension = 'variety' | 'supplier' | 'buyer' | 'facility' | 'date' | 'bank';

export type FreshDryingFilter =
  | 'all'
  | 'not_weighed_drying'
  | 'waiting_intake'
  | 'weighed_drying'
  | 'no_dry_output'
  | 'unmilled'
  | 'milled';

export type DryWarehouseFilter =
  | 'all'
  | 'not_arrived_or_waiting_tt'
  | 'waiting_nsx'
  | 'not_weighed_warehouse'
  | 'weighed_warehouse'
  | 'unmilled'
  | 'milled';

export type PaymentStatusFilter = 'all' | 'unpaid' | 'paid' | 'advance_only';

export type QuerySortMode =
  | 'date_desc'
  | 'date_asc'
  | 'weight_desc'
  | 'amount_desc'
  | 'supplier_asc';

export interface RiceQueryRow {
  id: string;
  source: RiceDatasetSource;
  rowNumber: number;
  soHd: string;
  ngayCan: string;
  dateTs: number;
  monthKey: string;
  nhanVienThuMua: string;
  nhaCungCap: string;
  phuongTien: string;
  loaiLua: string;
  loaiLuaChuan: string;
  maLo: string;
  soLuongKg: number;
  donGia: number;
  thanhTien: number;
  truCoc: number;
  tamUng: number;
  thanhToan: number;
  nganHang: string;
  ngayThanhToan: string;
  /** File Lúa Tươi: ngày nhập sấy / File Lúa Khô: ngày nhập kho CTY hoặc NSX */
  ngayNhap: string;
  /** Địa điểm sấy (Lúa Tươi) hoặc Kho nhập / Cân CTY-NSX (Lúa Khô) */
  noiNhapHoacKho: string;
  /** Trạng thái vận hành: ĐANG CHỜ NHẬP, PT CHƯA VỀ CHỜ TT, CHỜ NHẬP NSX, ... */
  trangThai: string;
  /** Cân nhập sấy (Lúa Tươi) hoặc Cân CTY/NSX (Lúa Khô) */
  canThucTeKg: number;
  haoHutKg: number;
  haoHutPct: number;
  /** Lúa khô sau sấy (Lúa Tươi) */
  luaKhoSauSayKg: number;
  /** Ngày xay (chung cả Tươi & Khô) */
  ngayXay: string;
  diaDiemCan: string;
  doiNhapCty: string;
  ghiChu: string;
  /** Cờ trạng thái chuẩn hóa */
  isNotWeighedDrying: boolean;
  isWaitingIntakeDrying: boolean;
  isPtNotArrived: boolean;
  isWaitingNsx: boolean;
  isNotWeighedWarehouse: boolean;
  isUnpaid: boolean;
  isMilled: boolean;
}

export interface RiceDatasetSummaryMeta {
  freshCount: number;
  dryCount: number;
  latestFreshDate: string;
  latestDryDate: string;
  freshFileName?: string;
  dryFileName?: string;
}

export interface RiceFilterPlan {
  dataset: RiceDatasetScope;
  dateMode: QueryDateMode;
  dateValue?: string | null;
  dateEndValue?: string | null;
  monthValue?: string | null;
  lastNDays?: number | null;
  dryingStatus: FreshDryingFilter;
  dryStatus: DryWarehouseFilter;
  paymentStatus: PaymentStatusFilter;
  supplierQuery?: string | null;
  buyerQuery?: string | null;
  varietyQuery?: string | null;
  vehicleQuery?: string | null;
  lotCodeQuery?: string | null;
  contractNoQuery?: string | null;
  facilityQuery?: string | null;
  teamQuery?: string | null;
  textQuery?: string | null;
  missingPriceOnly: boolean;
  minWeightKg?: number | null;
  sortBy: QuerySortMode;
  intentType?: RiceQueryIntentType;
  /** Chưa xay TÍNH ĐẾN ngày này (dd/mm/yyyy): ngày xay trống hoặc sau ngày này */
  millAsOfDmy?: string | null;
  /** Hiển thị bảng tổng hợp theo KCS / người thu mua nhận hàng */
  showBuyerSummary?: boolean;
  /** Lô xay ĐÚNG ngày này (dd/mm/yyyy) */
  millOnDmy?: string | null;
  /** Hiển thị bảng tổng hợp theo nhà cung cấp giao hàng */
  showSupplierSummary?: boolean;
  /** Lọc nhiều giống lúa cùng lúc (VD: ['OM18', 'ĐT8']) */
  varieties?: string[] | null;
  /** Ngưỡng tỷ lệ hao hụt tối thiểu (%) */
  minHaoHutPct?: number | null;
  /** Trọng lượng tối đa (kg) */
  maxWeightKg?: number | null;
  /** Chỉ lấy các lô chưa cân sấy (Lúa Tươi) hoặc chưa cân kho (Lúa Khô) */
  missingWeighOnly?: boolean;
  /** Chế độ lọc nhanh theo cảnh báo bất thường */
  anomalyMode?: RiceAnomalyMode;
  /** Tab tổng hợp đa chiều ưu tiên mở */
  summaryTab?: RicePivotDimension | null;
}

export interface RiceFilterTotals {
  rowCount: number;
  freshCount: number;
  dryCount: number;
  totalSoLuongKg: number;
  totalThanhTien: number;
  totalTruCoc: number;
  totalTamUng: number;
  totalThanhToan: number;
  totalCanThucTeKg: number;
  totalHaoHutKg: number;
  totalLuaKhoSauSayKg: number;
  unpaidCount: number;
  missingPriceCount: number;
}

export interface AppliedFilterChip {
  key: keyof RiceFilterPlan | 'date';
  label: string;
}

export interface RiceAvailabilityBreakdownItem {
  name: string;
  count: number;
  kg: number;
  tons: number;
}

export interface RiceAvailabilitySummary {
  isAvailabilityCheck: boolean;
  hasStock: boolean;
  totalKg: number;
  totalTons: number;
  freshTons: number;
  dryTons: number;
  byVariety: RiceAvailabilityBreakdownItem[];
  lastMatchingDate: {
    date: string;
    count: number;
    totalKg: number;
    totalTons: number;
  } | null;
}

export interface RiceBuyerSummaryItem {
  buyer: string;
  count: number;
  kg: number;
  tons: number;
}

export interface RiceDimensionSummaryItem {
  key: string;
  count: number;
  freshCount: number;
  dryCount: number;
  totalKg: number;
  tons: number;
  totalAmount: number;
  unpaidAmount: number;
  unpaidCount: number;
  avgHaoHutPct: number;
  missingPriceCount: number;
}

export interface RiceSummaryBreakdown {
  byVariety: RiceDimensionSummaryItem[];
  bySupplier: RiceDimensionSummaryItem[];
  byBuyer: RiceDimensionSummaryItem[];
  byFacility: RiceDimensionSummaryItem[];
  byDate: RiceDimensionSummaryItem[];
  byBank: RiceDimensionSummaryItem[];
}

export interface RiceAnomalySummary {
  missingPriceCount: number;
  staleUnweighedFreshCount: number;
  dryNotArrivedCount: number;
  highLossCount: number;
  duplicateCount: number;
  duplicateIds: string[];
  staleCutoffDmy: string;
}

export interface RiceFilterExecutionResult {
  rows: RiceQueryRow[];
  totals: RiceFilterTotals;
  appliedChips: AppliedFilterChip[];
  fallbackLatestDateHint?: string | null;
  availabilitySummary: RiceAvailabilitySummary;
  buyerSummary?: RiceBuyerSummaryItem[];
  supplierSummary?: RiceBuyerSummaryItem[];
  summaries: RiceSummaryBreakdown;
  anomalies: RiceAnomalySummary;
  planExplanation: string;
}
