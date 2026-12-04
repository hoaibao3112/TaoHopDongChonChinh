import { afterEach, describe, expect, it } from 'vitest';
import {
  deletePayrollTabState,
  getPayrollTabState,
  isValidPayrollTabKey,
  listSavedMonthsForTab,
  savePayrollTabState,
} from '../lib/rice-payroll/state-store';
import {
  deletePayrollExportHistory,
  getPayrollExportHistoryById,
  listPayrollExportHistory,
  savePayrollExportHistory,
} from '../lib/rice-payroll/history-store';

describe('payroll DB persistence stores (state-store + history-store)', () => {
  const createdStateKeys: Array<{ tab: 'master_batches' | 'tab_preferences' | 'husk_draft'; month: string }> = [];
  const createdHistoryIds: string[] = [];

  afterEach(async () => {
    for (const item of createdStateKeys.splice(0)) {
      await deletePayrollTabState(item.tab, item.month);
    }
    for (const id of createdHistoryIds.splice(0)) {
      await deletePayrollExportHistory(id);
    }
  });

  it('chấp nhận master_batches, tab_preferences, xuat_nsx_tm_source và husk_draft trong ALLOWED_PAYROLL_TAB_KEYS', () => {
    expect(isValidPayrollTabKey('master_batches')).toBe(true);
    expect(isValidPayrollTabKey('tab_preferences')).toBe(true);
    expect(isValidPayrollTabKey('xuat_nsx_tm_source')).toBe(true);
    expect(isValidPayrollTabKey('husk_draft')).toBe(true);
    expect(isValidPayrollTabKey('invalid_tab')).toBe(false);
  });

  it('lưu và đọc lại master_batches, tab_preferences, husk_draft từ fallback store', async () => {
    const masterPayload = {
      fileName: 'TEST_LUA_2026.xlsx',
      batches: [{ id: 'b1', dryWeightKg: 10000 }],
      dates: ['24/11/2026'],
      uploadedAt: '2026-12-04T12:00:00.000Z',
    };
    await savePayrollTabState('master_batches', 'global', masterPayload);
    createdStateKeys.push({ tab: 'master_batches', month: 'global' });

    const loadedMaster = await getPayrollTabState<typeof masterPayload>('master_batches', 'global');
    expect(loadedMaster?.payload.fileName).toBe('TEST_LUA_2026.xlsx');
    expect(loadedMaster?.payload.batches).toHaveLength(1);

    await savePayrollTabState('tab_preferences', 'test_pref', { monthKey: '11/2026' });
    createdStateKeys.push({ tab: 'tab_preferences', month: 'test_pref' });
    const loadedPref = await getPayrollTabState<{ monthKey: string }>('tab_preferences', 'test_pref');
    expect(loadedPref?.payload.monthKey).toBe('11/2026');

    await savePayrollTabState('husk_draft', '11/2026', { reportDate: '2026-11-25', entries: [] });
    createdStateKeys.push({ tab: 'husk_draft', month: '11/2026' });
    const months = await listSavedMonthsForTab('husk_draft');
    expect(months).toContain('11/2026');
  });

  it('lưu, liệt kê, đọc chi tiết và xóa lịch sử xuất Excel trong history-store', async () => {
    const record = await savePayrollExportHistory({
      id: `test_hist_${Date.now()}`,
      tabKey: 'xuat_cs1',
      monthKey: '11/2026',
      facilityKey: 'CS1',
      fileName: 'TEST_XUAT_CS1_T11_2026.xlsx',
      sourceFileName: 'MASTER_T11.xlsx',
      summary: { totalBatches: 12, totalTons: 450, totalAmount: 8500000 },
      stateSnapshot: { masterPriceCoTro: 20000, rows: [{ date: '24/11/2026', tonsCoTro: 100 }] },
      exportPayload: { month: 11, year: 2026, facility: 'CS1' },
      exportedBy: 'admin',
    });
    createdHistoryIds.push(record.id);

    const list = await listPayrollExportHistory('xuat_cs1', '11/2026');
    expect(list.some((item) => item.id === record.id)).toBe(true);

    const detail = await getPayrollExportHistoryById(record.id);
    expect(detail).not.toBeNull();
    expect(detail?.fileName).toBe('TEST_XUAT_CS1_T11_2026.xlsx');
    expect(detail?.stateSnapshot).toEqual({
      masterPriceCoTro: 20000,
      rows: [{ date: '24/11/2026', tonsCoTro: 100 }],
    });
    expect(detail?.exportPayload).toEqual({ month: 11, year: 2026, facility: 'CS1' });

    await deletePayrollExportHistory(record.id);
    const afterDelete = await getPayrollExportHistoryById(record.id);
    expect(afterDelete).toBeNull();
  });
});
