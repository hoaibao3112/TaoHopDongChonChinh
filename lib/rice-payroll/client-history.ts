'use client';

import type { PayrollTabKey } from './state-store';
import type { PayrollHistorySummary } from './history-store';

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

export async function recordPayrollExportHistory(
  input: SaveExportHistoryInput
): Promise<boolean> {
  try {
    const res = await fetch('/api/rice-payroll/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    return res.ok;
  } catch {
    return false;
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
