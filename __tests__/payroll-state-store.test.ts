import { afterEach, describe, expect, it } from 'vitest';
import {
  buildPayrollStateKey,
  deletePayrollTabState,
  getPayrollTabState,
  isValidPayrollTabKey,
  sanitizeMonthKey,
  savePayrollTabState,
} from '../lib/rice-payroll/state-store';
import { pickNewerState } from '../hooks/usePayrollAutoSave';

describe('Payroll State Persistence Store & Conflict Resolution', () => {
  afterEach(async () => {
    await deletePayrollTabState('xuat_cs1', 'test_12_2026');
  });

  it('kiểm tra whitelist tabKey và sanitize monthKey an toàn', () => {
    expect(isValidPayrollTabKey('xuat_cs1')).toBe(true);
    expect(isValidPayrollTabKey('nhap_cs1')).toBe(true);
    expect(isValidPayrollTabKey('cs2_duong')).toBe(true);
    expect(isValidPayrollTabKey('nhap_nsx_tm')).toBe(true);
    expect(isValidPayrollTabKey('xuat_nsx_tm')).toBe(true);
    expect(isValidPayrollTabKey('chum_lo')).toBe(true);
    expect(isValidPayrollTabKey('husk_draft')).toBe(true);
    expect(isValidPayrollTabKey('unknown_tab')).toBe(false);

    expect(sanitizeMonthKey('11/2026')).toBe('11_2026');
    expect(sanitizeMonthKey('../etc/passwd')).toBe('___etc_passwd');
    expect(buildPayrollStateKey('xuat_cs1', 'CS1__11/2026')).toBe('xuat_cs1__CS1__11_2026');
  });

  it('lưu, đọc và xóa trạng thái tab tính lương thành công', async () => {
    const sample = { masterPriceCoTro: 21000, rows: [{ date: '01/12/2026', tonsCoTro: 120 }] };
    const saved = await savePayrollTabState(
      'xuat_cs1',
      'test_12_2026',
      sample,
      '2026-12-02T07:00:00.000Z'
    );
    expect(saved.updatedAt).toBe('2026-12-02T07:00:00.000Z');

    const loaded = await getPayrollTabState<typeof sample>('xuat_cs1', 'test_12_2026');
    expect(loaded).not.toBeNull();
    expect(loaded?.payload.masterPriceCoTro).toBe(21000);
    expect(loaded?.payload.rows[0].tonsCoTro).toBe(120);

    await deletePayrollTabState('xuat_cs1', 'test_12_2026');
    const afterDelete = await getPayrollTabState('xuat_cs1', 'test_12_2026');
    expect(afterDelete).toBeNull();
  });

  it('ưu tiên bản localDraft nếu mới hơn server (thoát gấp chưa kịp sync), ngược lại lấy server', () => {
    const olderServer = { v: 1 };
    const newerLocal = { payload: { v: 2 }, updatedAt: '2026-12-02T08:00:05.000Z' };
    const res1 = pickNewerState(olderServer, '2026-12-02T08:00:00.000Z', newerLocal);
    expect(res1.source).toBe('local');
    expect(res1.chosen).toEqual({ v: 2 });
    expect(res1.needsServerSync).toBe(true);

    const newerServer = { v: 3 };
    const olderLocal = { payload: { v: 2 }, updatedAt: '2026-12-02T07:59:00.000Z' };
    const res2 = pickNewerState(newerServer, '2026-12-02T08:00:00.000Z', olderLocal);
    expect(res2.source).toBe('server');
    expect(res2.chosen).toEqual({ v: 3 });
    expect(res2.needsServerSync).toBe(false);
  });
});
