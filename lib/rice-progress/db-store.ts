import fs from 'fs';
import path from 'path';
import {
  deleteProgressDailyReportFromDb,
  getPayrollTabStateFromDb,
  listProgressDailyReportsFromDb,
  savePayrollTabStateToDb,
  upsertProgressDailyReportToDb,
} from '@/lib/db';
import { ContractGroup, ContractSheetRow } from '@/lib/contract-deduction/types';
import { DailyIntakeKhoRow, DailyIntakeTuoiRow } from '@/lib/rice-payroll/daily-intake-report';
import { DailyPlanDay, PlanCarryoverAdjustment } from './types';

export interface StoredProgressDayEntry {
  dateIso: string;
  planDay: DailyPlanDay | null;
  tuoiRows: DailyIntakeTuoiRow[];
  khoRows: DailyIntakeKhoRow[];
  carryovers: PlanCarryoverAdjustment[];
  fileMeta: {
    planName?: string | null;
    tuoiName?: string | null;
    khoName?: string | null;
    contractName?: string | null;
  };
  updatedAt: string;
}

export interface ProgressContractMaster {
  contractRows: ContractSheetRow[];
  contractGroups: ContractGroup[];
  contractName?: string | null;
  updatedAt: string;
}

const CONTRACT_STATE_KEY = 'progress_contract_master__global';

function getLocalProgressDir(): string {
  try {
    const dir = path.join(process.cwd(), 'data', 'progress-daily');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  } catch {
    return '/tmp';
  }
}

function getLocalDayFilePath(dateIso: string): string {
  const safe = dateIso.replace(/[^0-9-]/g, '');
  return path.join(getLocalProgressDir(), `${safe}.json`);
}

function getLocalContractFilePath(): string {
  return path.join(getLocalProgressDir(), `_contract_master.json`);
}

export async function listAllProgressDailyReports(): Promise<StoredProgressDayEntry[]> {
  // 1. PostgreSQL
  try {
    const dbRows = await listProgressDailyReportsFromDb();
    if (dbRows !== null) {
      return dbRows.map((r) => ({
        dateIso: r.date_iso,
        planDay: (r.plan_day as DailyPlanDay | null) ?? null,
        tuoiRows: (r.tuoi_rows as DailyIntakeTuoiRow[]) || [],
        khoRows: (r.kho_rows as DailyIntakeKhoRow[]) || [],
        carryovers: (r.carryovers as PlanCarryoverAdjustment[]) || [],
        fileMeta: (r.file_meta as StoredProgressDayEntry['fileMeta']) || {},
        updatedAt: r.updated_at,
      }));
    }
  } catch (err) {
    console.warn('[ProgressDB] Read warning:', err);
  }

  // 2. Fallback file cục bộ
  try {
    const dir = getLocalProgressDir();
    const files = fs
      .readdirSync(dir)
      .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
    const list: StoredProgressDayEntry[] = [];
    for (const f of files) {
      try {
        const raw = fs.readFileSync(path.join(dir, f), 'utf8');
        const parsed = JSON.parse(raw) as StoredProgressDayEntry;
        if (parsed && parsed.dateIso) list.push(parsed);
      } catch {}
    }
    list.sort((a, b) => b.dateIso.localeCompare(a.dateIso));
    return list;
  } catch {
    return [];
  }
}

export async function saveProgressDailyReport(
  entry: Omit<StoredProgressDayEntry, 'updatedAt'>
): Promise<StoredProgressDayEntry> {
  const saved: StoredProgressDayEntry = {
    ...entry,
    updatedAt: new Date().toISOString(),
  };

  try {
    await upsertProgressDailyReportToDb({
      dateIso: saved.dateIso,
      planDay: saved.planDay,
      tuoiRows: saved.tuoiRows,
      khoRows: saved.khoRows,
      carryovers: saved.carryovers,
      fileMeta: saved.fileMeta as Record<string, unknown>,
    });
  } catch (err) {
    console.warn('[ProgressDB] Write warning:', err);
  }

  try {
    fs.writeFileSync(getLocalDayFilePath(saved.dateIso), JSON.stringify(saved, null, 2), 'utf8');
  } catch {}

  return saved;
}

export async function deleteProgressDailyReport(dateIso: string): Promise<void> {
  try {
    await deleteProgressDailyReportFromDb(dateIso);
  } catch (err) {
    console.warn('[ProgressDB] Delete warning:', err);
  }
  try {
    const fp = getLocalDayFilePath(dateIso);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
  } catch {}
}

export async function getProgressContractMaster(): Promise<ProgressContractMaster | null> {
  try {
    const dbRes = await getPayrollTabStateFromDb(CONTRACT_STATE_KEY);
    if (dbRes && dbRes.payload && typeof dbRes.payload === 'object') {
      return dbRes.payload as ProgressContractMaster;
    }
  } catch {}

  try {
    const fp = getLocalContractFilePath();
    if (fs.existsSync(fp)) {
      return JSON.parse(fs.readFileSync(fp, 'utf8')) as ProgressContractMaster;
    }
  } catch {}

  return null;
}

export async function saveProgressContractMaster(
  data: Omit<ProgressContractMaster, 'updatedAt'>
): Promise<void> {
  const payload: ProgressContractMaster = {
    ...data,
    updatedAt: new Date().toISOString(),
  };
  try {
    await savePayrollTabStateToDb(
      CONTRACT_STATE_KEY,
      'progress_contract',
      'global',
      payload
    );
  } catch {}
  try {
    fs.writeFileSync(getLocalContractFilePath(), JSON.stringify(payload, null, 2), 'utf8');
  } catch {}
}
