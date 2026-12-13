export type RiceSourceKind = 'fresh' | 'dry';

export type ContractRowStatusValue = 'MỚI' | 'ĐANG NHẬN' | 'HẾT HĐ' | string;

export type VehicleKind = 'GHE' | 'XE' | 'UNKNOWN';

export interface RiceSlipCandidate {
  id: string;
  source: RiceSourceKind;
  rowNumber: number;
  soHd: string;
  ngayCanIso: string;
  ngayCanDmy: string;
  nhanVienThuMua: string;
  nhaCungCap: string;
  phuongTien: string;
  /** Suy ra từ tên phương tiện: GHE/TÀU/SALAN/XUỒNG = GHE; biển số = XE; còn lại = UNKNOWN */
  phuongTienLoai: VehicleKind;
  loaiLua: string;
  soLuongKg: number;
  truCoc: number;
  tamUng: number;
  nganHang: string;
  ghiChu: string;
}

export interface RiceExtractionResult {
  targetDateIso: string;
  contractSlips: RiceSlipCandidate[];
  outsideOrNoContractSlips: RiceSlipCandidate[];
  availableDates: string[];
  freshRowsTotal: number;
  dryRowsTotal: number;
  /** Cảnh báo cho người dùng: nhập nhầm, ghe không HĐ, xe ghi HĐ, phương tiện chưa rõ */
  warnings: string[];
}

export interface ContractSheetRow {
  rowNumber: number;
  kcs: string;
  signDateIso: string;
  contractNo: string;
  priceType: string;
  supplier: string;
  riceCategory: string;
  variety: string;
  expectedDateIso: string;
  contractKg: number;
  unitPrice: number;
  depositTotal: number;
  existingDeductedDeposit: number;
  existingDeductDateIso: string;
  existingVehicles: string;
  existingReceivedKg: number;
  existingRemainingKg: number;
  status: string;
  note: string;
}

export interface ContractGroup {
  groupId: string;
  supplier: string;
  supplierNorm: string;
  contractNo: string;
  contractNoNorm: string;
  signDateIso: string;
  riceCategory: string;
  variety: string;
  rows: ContractSheetRow[];
  totalContractKg: number;
  totalDeposit: number;
  existingDeductedDeposit: number;
  existingReceivedKg: number;
  isFullyClosed: boolean;
}

export interface ContractRowEditableState {
  rowNumber: number;
  originalExpectedDateIso: string;
  newExpectedDateIso: string;
  originalStatus: string;
  newStatus: string;
  contractKg: number;
  depositTotal: number;
  existingDeductedDeposit: number;
  existingReceivedKg: number;
}

export type MatchConfidence = 'exact' | 'fuzzy' | 'manual' | 'unmatched';

export type RiskLevel = 'ok' | 'warn' | 'danger';

export interface RiskFlag {
  code: string;
  level: RiskLevel;
  message: string;
}

export interface LedgerBlockedSlip {
  slip: RiceSlipCandidate;
  fingerprint: string;
  committedDateLabel: string;
}

export interface DeductionProposal {
  id: string;
  source: RiceSourceKind;
  supplierFromRice: string;
  contractNoFromRice: string;
  riceVarietyFromRice: string;
  targetDateIso: string;
  slips: RiceSlipCandidate[];
  totalAddedKg: number;
  totalAddedDeposit: number;
  vehiclesText: string;

  matchedGroupId: string | null;
  matchConfidence: MatchConfidence;
  matchNote: string;

  targetRowNumber: number | null;
  isEarlyDelivery: boolean;
  earlyReasons: string[];

  /** Chỉnh sửa chi tiết cho từng dòng thuộc hợp đồng được ghép */
  rowStates: ContractRowEditableState[];

  /** Cho phép chỉnh tay số trừ vào dòng đích */
  overrideAddedKg?: number;
  overrideAddedDeposit?: number;
  overrideVehiclesText?: string;

  /** Có cảnh báo đã trừ trước đó cùng ngày/phương tiện hay chưa */
  possibleDuplicateWarning: string;
  /** none = not deducted yet; partial = some matches on same date; full = already deducted (skip by default) */
  deductionState: 'none' | 'partial' | 'full';

  /** Mức độ rủi ro khi ghép HĐ / trừ vượt (Phase 2 & 3) */
  riskLevel?: RiskLevel;
  riskFlags?: RiskFlag[];
  candidateGroups?: Array<{
    groupId: string;
    supplier: string;
    contractNo: string;
    riceCategory: string;
  }>;
  /** Các phiếu đã có trong sổ đã trừ trước đó */
  blockedByLedgerSlips?: LedgerBlockedSlip[];

  skip: boolean;
}

export interface CellPatchInstruction {
  rowNumber: number;
  newExpectedDateIso?: string | null; // undefined = giữ nguyên, '' = xóa rỗng, 'YYYY-MM-DD' = ghi ngày mới
  addedKg?: number;
  addedDeposit?: number;
  deductDateIso?: string;
  appendVehiclesText?: string;
  contractKgForRemainingCache?: number;
  newStatus?: string;
}

export interface ContractBackupMetadata {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  sourceNote: string;
  createdBy: string;
  createdAt: string;
}
