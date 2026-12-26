export type LauDtmTeam = 'BÌNH' | 'TÈO';
export type LauDtmIoType = '' | 'N' | 'X';

export const DEFAULT_LAU_DTM_COMMODITIES = [
  'Tấm 1',
  'Tấm 2',
  'Gạo',
  'Gạo dơ',
  'Phế xấu',
  'Phế đục',
  'Nếp',
  'Cám',
] as const;

export const DEFAULT_LAU_DTM_JOB_PRESETS = [
  'Đóng cont gạo bao 25kg',
  'Đóng cont gạo bao 50kg',
  'Đóng cont nếp bao 25kg',
  'Đóng cont cám',
  'Xả bồn gạo TP chất palet',
  'Xả bồn cám chất palet',
  'Cám chất palet',
  'Xả nếp chất palet',
  'Xuất cám lên xe',
  'Xả gạo phế đục chất palet',
  'Xả gạo phế xấu chất palet',
  'Xổ gạo dơ lau lại',
] as const;

export const DEFAULT_CONT_PRICE = 25;
export const DEFAULT_CONT_OTHER_PRICE = 5;
export const DEFAULT_CREATOR_NAME = 'Lê Thị Ngọc';
export const DEFAULT_APPROVER_NAME = 'Huỳnh Anh Phát Thịnh';

export interface LauDtmEntry {
  id: string;
  sourceKey: string;
  monthKey: string; // YYYY-MM
  workDate: string; // YYYY-MM-DD
  team: LauDtmTeam;
  ioType: LauDtmIoType;
  jobDescription: string;
  commodity: string;
  bagCount: number;
  unitWeightKg: number | null;
  totalKg: number;
  manualKgOverride: boolean;
  truckScaleKg: number | null;
  vehiclePlate: string;
  hasCont: boolean;
  containerNo: string;
  contPrice: number;
  contAmount: number;
  truckPrice: number;
  truckAmount: number;
  baggingPalletPrice: number;
  baggingPalletAmount: number;
  otherPrice: number;
  otherAmount: number;
  totalAmount: number;
  isPaidAlready: boolean;
  note: string;
  userEdited: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface LauDtmMonthSettings {
  monthKey: string;
  evenDayTeam: LauDtmTeam;
  defaultContPrice: number;
  defaultContOtherPrice: number;
  creatorName: string;
  approverName: string;
  updatedAt?: string;
}

export interface LauDtmCommodityItem {
  name: string;
  sortOrder: number;
  isDefault: boolean;
  createdAt?: string;
}

export interface LauDtmImportResult {
  addedCount: number;
  updatedCount: number;
  preservedEditedCount: number;
  skippedCount: number;
  importedMonths: string[];
  addedCommodities: string[];
  message: string;
}

export interface LauDtmTeamSummary {
  team: LauDtmTeam;
  rowCount: number;
  bagCount: number;
  totalKg: number;
  truckScaleKg: number;
  contAmount: number;
  truckAmount: number;
  baggingPalletAmount: number;
  otherAmount: number;
  totalAmount: number;
}
