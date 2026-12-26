'use client';

import type { PayrollTabKey } from './state-store';
import type { PayrollHistoryEntryType, PayrollHistorySummary } from './history-store';
import { fnv1aHex } from './stable-keys';

export interface SaveExportHistoryInput {
  tabKey: PayrollTabKey;
  monthKey: string;
  facilityKey?: string;
  fileName: string;
  sourceFileName?: string;
  summary: PayrollHistorySummary;
  stateSnapshot: unknown;
  exportPayload: unknown;
}

export interface SaveSnapshotInput {
  tabKey: PayrollTabKey;
  monthKey: string;
  facilityKey?: string;
  sourceFileName?: string;
  entryType: Exclude<PayrollHistoryEntryType, 'export'>;
  note?: string;
  summary?: Omit<PayrollHistorySummary, 'entryType' | 'note'>;
  stateSnapshot: unknown;
}

const lastBackupHashByScope = new Map<string, string>();

function formatShortDateTimeVN(): string {
  try {
    return new Date().toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date().toISOString();
  }
}

export async function recordPayrollExportHistory(
  input: SaveExportHistoryInput
): Promise<boolean> {
  try {
    const payload: SaveExportHistoryInput = {
      ...input,
      summary: {
        ...input.summary,
        entryType: input.summary?.entryType ?? 'export',
      },
    };
    const res = await fetch('/api/rice-payroll/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Lưu 1 bản chụp phiên bản chủ động hoặc dự phòng trước khi upload file Excel mới.
 * Với `pre_upload_backup`, tự động bỏ qua nếu dữ liệu chưa đổi so với bản dự phòng liền trước.
 */
export async function recordPayrollSnapshot(
  input: SaveSnapshotInput
): Promise<'saved' | 'skipped' | 'error'> {
  if (!input.monthKey) return 'skipped';

  try {
    const serialized = JSON.stringify(input.stateSnapshot ?? {});
    const sig = fnv1aHex(serialized);
    const scopeKey = `${input.tabKey}__${input.facilityKey || ''}__${input.monthKey}`;

    if (input.entryType === 'pre_upload_backup') {
      if (lastBackupHashByScope.get(scopeKey) === sig) {
        return 'skipped';
      }
    }

    const timeLabel = formatShortDateTimeVN();
    const cleanNote = (input.note || '').trim();
    const fileName =
      input.entryType === 'manual_snapshot'
        ? cleanNote
          ? `Phiên bản: ${cleanNote}`
          : `Chốt phiên bản (${timeLabel})`
        : cleanNote
          ? `Dự phòng: ${cleanNote}`
          : `Dự phòng trước nạp file (${timeLabel})`;

    const res = await fetch('/api/rice-payroll/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tabKey: input.tabKey,
        monthKey: input.monthKey,
        facilityKey: input.facilityKey || '',
        fileName,
        sourceFileName: input.sourceFileName || '',
        summary: {
          ...input.summary,
          entryType: input.entryType,
          note: cleanNote || undefined,
        },
        stateSnapshot: input.stateSnapshot ?? {},
        exportPayload: {},
      }),
    });

    if (!res.ok) return 'error';
    lastBackupHashByScope.set(scopeKey, sig);
    return 'saved';
  } catch {
    return 'error';
  }
}

export async function redownloadExcelPost(
  endpoint: string,
  payload: unknown,
  fileName: string
): Promise<void> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Không thể tải lại file Excel');
  }
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

export async function loadTabPreference<T = Record<string, unknown>>(
  prefKey: string
): Promise<T | null> {
  try {
    const res = await fetch(
      `/api/rice-payroll/state?tab=tab_preferences&month=${encodeURIComponent(prefKey)}`,
      { cache: 'no-store' }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { payload?: T } | null };
    return json.data?.payload ?? null;
  } catch {
    return null;
  }
}

export async function saveTabPreference<T = Record<string, unknown>>(
  prefKey: string,
  payload: T
): Promise<void> {
  try {
    await fetch('/api/rice-payroll/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tabKey: 'tab_preferences',
        monthKey: prefKey,
        payload,
        updatedAt: new Date().toISOString(),
      }),
    });
  } catch {
    // ignore preference sync error
  }
}
