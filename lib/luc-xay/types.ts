export type LucMachineId = 'luc_1' | 'luc_2' | 'luc_nsx';

export interface LucMillingRow {
  machineId: LucMachineId;
  machineLabel: string;
  rowIndex: number;
  ngayXay: string; // YYYY-MM-DD (mốc cố định)
  monthKey: string; // YYYY-MM
  ngayNhap?: string;
  maXay?: string;
  phuongTien?: string;
  diemSay?: string;
  loaiLua: string;
  luaKhoBonKg: number;
  luaKhoGheKg: number;
  tongLuaKhoKg: number;
  gaoSayKg: number;
  trauThuKg: number;
  balanceDiffKg: number; // (gaoSayKg + trauThuKg) - tongLuaKhoKg
  hasBalanceMismatch: boolean;
  ghiChu?: string;
}

export interface RiceTypeBreakdown {
  loaiLua: string;
  count: number;
  luaKhoBonKg: number;
  luaKhoGheKg: number;
  tongLuaKhoKg: number;
  gaoSayKg: number;
  trauThuKg: number;
  balanceDiffKg: number;
}

export interface MachineSummary {
  machineId: LucMachineId | 'combined';
  machineLabel: string;
  rowCount: number;
  luaKhoBonKg: number;
  luaKhoGheKg: number;
  tongLuaKhoKg: number;
  gaoSayKg: number;
  trauThuKg: number;
  balanceDiffKg: number;
  mismatchCount: number;
  byRiceType: RiceTypeBreakdown[];
}

export interface DailyMillingReport {
  date: string;
  machines: Record<LucMachineId, MachineSummary>;
  combined: MachineSummary;
  rows: LucMillingRow[];
}

export interface DailyBreakdownRow {
  date: string;
  luc1Kg: number;
  luc2Kg: number;
  lucNsxKg: number;
  luaKhoBonKg: number;
  luaKhoGheKg: number;
  tongLuaKhoKg: number;
  gaoSayKg: number;
  trauThuKg: number;
  balanceDiffKg: number;
  mismatchCount: number;
}

export interface MonthlyMillingReport {
  monthKey: string;
  machines: Record<LucMachineId, MachineSummary>;
  combined: MachineSummary;
  dailyBreakdown: DailyBreakdownRow[];
  rows: LucMillingRow[];
}

export interface LucXayParsedResult {
  rows: LucMillingRow[];
  availableMonths: string[];
  availableDates: string[];
  fileSummary: {
    luc1Rows: number;
    luc2Rows: number;
    lucNsxRows: number;
  };
}
