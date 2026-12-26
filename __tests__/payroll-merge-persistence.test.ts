import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRiceMasterExcel } from '@/lib/rice-payroll/excel-parser';
import {
  collectProtectedBatchKeys,
  mergeDayRowsFromBatches,
  mergeMasterBatches,
  mergeNSXTMEntries,
} from '@/lib/rice-payroll/merge-engine';
import { parseLuaTuoiWorkbook, parseXayNsxLuaKhoWorkbook } from '@/lib/rice-payroll/nsx-tm-parser';
import type { NSXTMEntry } from '@/lib/rice-payroll/nsx-tm-types';
import {
  buildBatchStableBaseKey,
  buildBatchStableId,
  buildNsxTmSourceKey,
  migrateBatchKeyedMap,
  resolveBatchMapValue,
} from '@/lib/rice-payroll/stable-keys';
import { isValidPayrollTabKey } from '@/lib/rice-payroll/state-store';
import type { RiceBatch } from '@/lib/rice-payroll/types';

vi.mock('@/lib/db', () => ({
  getHuskMonthlyFromDb: vi.fn().mockResolvedValue(null),
  saveHuskMonthlyToDb: vi.fn().mockResolvedValue(false),
  getPayrollTabStateFromDb: vi.fn().mockResolvedValue(null),
  savePayrollTabStateToDb: vi.fn().mockResolvedValue(false),
  deletePayrollTabStateFromDb: vi.fn().mockResolvedValue(false),
  listSavedMonthsByTabFromDb: vi.fn().mockResolvedValue([]),
  insertPayrollExportHistoryToDb: vi.fn().mockResolvedValue(false),
  listPayrollExportHistoryFromDb: vi.fn().mockResolvedValue(null),
  getPayrollExportHistoryByIdFromDb: vi.fn().mockResolvedValue(null),
  deletePayrollExportHistoryFromDb: vi.fn().mockResolvedValue(false),
}));

import {
  getHuskRecordsByMonth,
  updateHuskRecord,
  upsertHuskBatch,
} from '@/lib/husk/monthlyStorage';
import { parseHuskFromPayrollExcel } from '@/lib/husk/payrollHuskParser';

const TEST_HUSK_MONTH_KEY = '99/2099';
const TEST_HUSK_FILE = path.join(process.cwd(), 'data', 'husk', 'monthly-99_2099.json');

afterEach(() => {
  try {
    if (fs.existsSync(TEST_HUSK_FILE)) fs.unlinkSync(TEST_HUSK_FILE);
  } catch {
    // ignore cleanup warnings
  }
});

function buildSampleMasterWorkbook(
  rows: Array<{
    weighDate?: string;
    purchaser?: string;
    customer: string;
    vehicle: string;
    riceType: string;
    batchCode: string;
    dryDate: string;
    facility: string;
    dryWeightKg: number;
    dischargeDate?: string;
    dryVehicle?: string;
  }>
): Buffer {
  const header = new Array(36).fill('');
  header[1] = 'NGÀY CÂN';
  header[2] = 'NHÂN VIÊN THU MUA';
  header[3] = 'KHÁCH HÀNG';
  header[4] = 'PHƯƠNG TIỆN';
  header[5] = 'LOẠI LÚA';
  header[6] = 'MÃ LÔ';
  header[24] = 'NGÀY NHẬP SẤY';
  header[25] = 'CƠ SỞ SẤY';
  header[27] = 'CÂN NHẬP SẤY (KG)';
  header[30] = 'NGÀY XUỐNG LÚA KHÔ';
  header[32] = 'PHƯƠNG TIỆN CHỞ LÚA KHÔ';

  const sheetRows: unknown[][] = [['BẢNG KÊ MẪU NHẬP XUẤT LÚA'], ['DỮ LIỆU TEST'], header];
  for (const r of rows) {
    const row = new Array(36).fill('');
    row[1] = r.weighDate || r.dryDate;
    row[2] = r.purchaser || 'NGUYÊN';
    row[3] = r.customer;
    row[4] = r.vehicle;
    row[5] = r.riceType;
    row[6] = r.batchCode;
    row[24] = r.dryDate;
    row[25] = r.facility;
    row[27] = r.dryWeightKg;
    row[30] = r.dischargeDate || '';
    row[32] = r.dryVehicle || '';
    sheetRows.push(row);
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  XLSX.utils.book_append_sheet(wb, ws, 'LUA TUOI (2)');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('Payroll persistence, stable keys & safe merge across all 7 teams', () => {
  it('supports husk_monthly tab key for Husk CSDL snapshot persistence', () => {
    expect(isValidPayrollTabKey('husk_monthly')).toBe(true);
    expect(isValidPayrollTabKey('nhap_nsx_tm')).toBe(true);
    expect(isValidPayrollTabKey('xuat_cs1')).toBe(true);
  });

  it('keeps RiceBatch IDs identical when rows shift in Excel or dischargeDate is filled later', () => {
    const wb1 = buildSampleMasterWorkbook([
      {
        customer: 'CHỊ BẢY',
        vehicle: 'NN 02',
        riceType: 'OM18',
        batchCode: 'LO-001',
        dryDate: '10/12/2026',
        facility: 'CƠ SỞ I',
        dryWeightKg: 52_700,
      },
    ]);
    const parsed1 = parseRiceMasterExcel(wb1);
    expect(parsed1.batches).toHaveLength(1);
    const firstBatch = parsed1.batches[0];
    expect(firstBatch.id.startsWith('sb-')).toBe(true);
    expect(firstBatch.legacyId).toBe('batch-3-LO-001');

    // File mới chèn thêm 1 dòng ở trên + điền thêm ngày xuống lúa khô cho LO-001
    const wb2 = buildSampleMasterWorkbook([
      {
        customer: 'KHÁCH CHÈN TRÊN',
        vehicle: 'NN 99',
        riceType: 'ĐÀI THƠM 8',
        batchCode: 'LO-000',
        dryDate: '09/12/2026',
        facility: 'CƠ SỞ II',
        dryWeightKg: 40_000,
      },
      {
        customer: 'CHỊ BẢY',
        vehicle: 'NN 02',
        riceType: 'OM18',
        batchCode: 'LO-001',
        dryDate: '10/12/2026',
        facility: 'CƠ SỞ I',
        dryWeightKg: 52_700,
        dischargeDate: '14/12/2026',
        dryVehicle: 'Ghe Tâm',
      },
    ]);
    const parsed2 = parseRiceMasterExcel(wb2);
    expect(parsed2.batches).toHaveLength(2);
    expect(parsed2.batches[1].id).toBe(firstBatch.id);
    expect(parsed2.batches[1].legacyId).toBe('batch-4-LO-001');
  });

  it('migrates legacy row-indexed maps (teamAssignmentMap/customTonsMap/overrides) cleanly without dropping archived keys', () => {
    const baseKey = buildBatchStableBaseKey({
      batchCode: 'L100',
      dryDate: '15/11/2026',
      dryFacility: 'CƠ SỞ I',
      customerName: 'ANH BA',
      vehicleName: 'NN 05',
      riceType: 'ST25',
      dryWeightKg: 61_200,
    });
    const stableId = buildBatchStableId(baseKey, 1);
    const batch: RiceBatch = {
      id: stableId,
      legacyId: 'batch-12-L100',
      batchCode: 'L100',
      customerName: 'ANH BA',
      vehicleName: 'NN 05',
      riceType: 'ST25',
      dryFacility: 'CƠ SỞ I',
      dryDate: '15/11/2026',
      dischargeDate: '',
      dryVehicle: '',
      dryWeightKg: 61_200,
      roundedTons: 61,
    };

    const legacyMap = {
      'batch-12-L100': 'NGUYÊN',
      'archived-oct-key': 'NGHỊ',
    };
    const migrated = migrateBatchKeyedMap(legacyMap, [batch]);
    expect(migrated[stableId]).toBe('NGUYÊN');
    expect(migrated['batch-12-L100']).toBeUndefined();
    expect(migrated['archived-oct-key']).toBe('NGHỊ');
    expect(resolveBatchMapValue(legacyMap, batch)).toBe('NGUYÊN');
  });

  it('mergeMasterBatches preserves archived earlier months and edited removed batches', () => {
    const octBatch: RiceBatch = {
      id: 'sb-oct-1',
      batchCode: 'OCT-1',
      customerName: 'KHÁCH T10',
      vehicleName: 'NN 01',
      riceType: 'OM18',
      dryFacility: 'CƠ SỞ I',
      dryDate: '20/10/2026',
      dischargeDate: '22/10/2026',
      dryVehicle: 'Ghe A',
      dryWeightKg: 50_000,
      roundedTons: 50,
    };
    const decEditedRemoved: RiceBatch = {
      id: 'sb-dec-edited',
      legacyId: 'batch-9-DEC-ED',
      batchCode: 'DEC-ED',
      customerName: 'ĐÃ SỬA',
      vehicleName: 'NN 03',
      riceType: 'OM18',
      dryFacility: 'CƠ SỞ II',
      dryDate: '05/12/2026',
      dischargeDate: '07/12/2026',
      dryVehicle: 'Ghe B',
      dryWeightKg: 35_000,
      roundedTons: 35,
    };
    const decUneditedRemoved: RiceBatch = {
      id: 'sb-dec-gone',
      batchCode: 'DEC-GONE',
      customerName: 'NHẬP NHẦM',
      vehicleName: 'NN 04',
      riceType: 'OM18',
      dryFacility: 'CƠ SỞ II',
      dryDate: '06/12/2026',
      dischargeDate: '',
      dryVehicle: '',
      dryWeightKg: 10_000,
      roundedTons: 10,
    };
    const decNewBatch: RiceBatch = {
      id: 'sb-dec-new',
      batchCode: 'DEC-NEW',
      customerName: 'MẺ MỚI',
      vehicleName: 'NN 07',
      riceType: 'ST25',
      dryFacility: 'CƠ SỞ I',
      dryDate: '12/12/2026',
      dischargeDate: '13/12/2026',
      dryVehicle: 'Ghe C',
      dryWeightKg: 42_800,
      roundedTons: 43,
    };

    const protectedKeys = collectProtectedBatchKeys(
      [octBatch, decEditedRemoved, decUneditedRemoved],
      { 'batch-9-DEC-ED': 36 }
    );
    const merged = mergeMasterBatches(
      [octBatch, decEditedRemoved, decUneditedRemoved],
      [decNewBatch],
      protectedKeys
    );

    const ids = merged.batches.map((b) => b.id);
    expect(ids).toContain('sb-dec-new');
    expect(ids).toContain('sb-oct-1'); // tháng 10 bị cắt khỏi file mới vẫn giữ
    expect(ids).toContain('sb-dec-edited'); // lô T12 đã sửa trên web vẫn giữ dù không còn trong Excel
    expect(ids).not.toContain('sb-dec-gone'); // lô T12 chưa sửa bị xóa khỏi Excel thì dọn sạch
    expect(merged.preservedArchivedCount).toBe(1);
    expect(merged.preservedEditedCount).toBe(1);
    expect(merged.addedCount).toBe(1);
  });

  it('mergeDayRowsFromBatches preserves manually edited CS1 / Xuat NSX TM days and appends new dates only', () => {
    const prevRows = [
      {
        id: 'row-1',
        date: '02/12/2026',
        tonsCoTro: 99,
        priceCoTro: 21_000,
        tonsKhongTro: 5,
        priceKhongTro: 16_000,
        mode: 'caHai' as const,
        isManualEdited: true,
      },
      {
        id: 'row-2',
        date: '03/12/2026',
        tonsCoTro: 40,
        priceCoTro: 20_000,
        tonsKhongTro: 0,
        priceKhongTro: 16_000,
        mode: 'coTro' as const,
        isManualEdited: false,
      },
    ];
    const defaultRows = [
      {
        id: 'def-1',
        date: '02/12/2026',
        tonsCoTro: 50,
        priceCoTro: 20_000,
        tonsKhongTro: 0,
        priceKhongTro: 16_000,
        mode: 'coTro' as const,
      },
      {
        id: 'def-2',
        date: '03/12/2026',
        tonsCoTro: 55,
        priceCoTro: 20_000,
        tonsKhongTro: 0,
        priceKhongTro: 16_000,
        mode: 'coTro' as const,
      },
      {
        id: 'def-3',
        date: '05/12/2026',
        tonsCoTro: 72,
        priceCoTro: 20_000,
        tonsKhongTro: 0,
        priceKhongTro: 16_000,
        mode: 'coTro' as const,
      },
    ];

    const res = mergeDayRowsFromBatches({
      prevRows,
      defaultRows,
      hasMonthDataInExcel: true,
      deletedDates: [],
      defaultPriceCoTro: 20_000,
      defaultPriceKhongTro: 16_000,
    });

    expect(res.rows.map((r) => r.date)).toEqual(['02/12/2026', '03/12/2026', '05/12/2026']);
    expect(res.rows[0].tonsCoTro).toBe(99);
    expect(res.rows[0].priceCoTro).toBe(21_000);
    expect(res.rows[0].isManualEdited).toBe(true);
    expect(res.rows[1].tonsCoTro).toBe(55); // ngày chưa sửa tự cập nhật theo Excel
    expect(res.rows[2].tonsCoTro).toBe(72); // ngày mới tự thêm vào
    expect(res.addedCount).toBe(1);
    expect(res.updatedCount).toBe(1);
    expect(res.preservedEditedCount).toBe(1);

    // Khi file mới cắt hoàn toàn tháng 12/2026 -> giữ nguyên toàn bộ bảng tháng 12
    const trimmedRes = mergeDayRowsFromBatches({
      prevRows,
      defaultRows: [],
      hasMonthDataInExcel: false,
      defaultPriceCoTro: 20_000,
      defaultPriceKhongTro: 16_000,
    });
    expect(trimmedRes.rows).toEqual(prevRows);
  });

  it('mergeNSXTMEntries preserves edited teams, manual entries, archived months, and assigns new rows cleanly', () => {
    const baseEntry = (over: Partial<NSXTMEntry>): NSXTMEntry => ({
      id: over.id || 'e-1',
      source: 'LUA_TUOI',
      entryOrigin: 'FILE_TUOI',
      date: '03/12/2026',
      team: 'ĐỨC',
      customerName: 'KHÁCH A',
      riceType: 'OM18',
      vehicleName: '62H-11111',
      vehicleType: 'XE',
      jobDescription: 'Nhập 1 xe 62H-11111 lúa tươi OM18 của KHÁCH A',
      weightKg: 20_000,
      roundedTons: 20,
      unitPriceSayXe: 25_000,
      unitPriceSayGhe: 0,
      thanhTienSay: 500_000,
      thanhTienLuaKho: 0,
      tongThanhTien: 500_000,
      ...over,
    });

    const editedOld = baseEntry({
      id: 'edited-1',
      sourceKey: buildNsxTmSourceKey({
        entryOrigin: 'FILE_TUOI',
        date: '03/12/2026',
        customerName: 'KHÁCH A',
        vehicleName: '62H-11111',
        riceType: 'OM18',
        weightKg: 20_000,
      }),
      team: 'QUÝ', // người dùng đã đổi từ ĐỨC -> QUÝ
      roundedTons: 22,
      weightKg: 22_000,
      thanhTienSay: 550_000,
      tongThanhTien: 550_000,
      userEdited: true,
    });
    const archivedNov = baseEntry({
      id: 'nov-1',
      date: '15/11/2026',
      team: 'QUÝ',
      sourceKey: 'nsx-nov-1',
    });
    const manualSplit = baseEntry({
      id: 'split-1',
      entryOrigin: 'MANUAL',
      source: 'LUA_KHO',
      isManual: true,
      userEdited: true,
      splitFromId: 'edited-1',
      date: '03/12/2026',
      team: 'QUÝ',
      roundedTons: 5,
    });
    const fileKhoOther = baseEntry({
      id: 'kho-1',
      source: 'LUA_KHO',
      entryOrigin: 'FILE_KHO',
      date: '03/12/2026',
      team: 'ĐỨC',
      sourceKey: 'nsx-kho-1',
    });
    const deletedFromFile = baseEntry({
      id: 'del-1',
      customerName: 'KHÁCH XÓA',
      vehicleName: 'NN 88',
      vehicleType: 'GHE',
      date: '04/12/2026',
      weightKg: 30_000,
      roundedTons: 30,
    });
    const deletedKey = buildNsxTmSourceKey(deletedFromFile, 1);

    // File Lúa Tươi mới tải lên chỉ chứa T12: gồm lại dòng edited-1 gốc, dòng bị xóa del-1, và 2 dòng mới (1 ngày cũ, 1 ngày mới)
    const incomingSameEdited = baseEntry({
      id: 'fresh-copy-of-edited',
      sourceKey: editedOld.sourceKey,
      team: 'ĐỨC',
      weightKg: 20_000,
      roundedTons: 20,
    });
    const incomingDeleted = { ...deletedFromFile, sourceKey: deletedKey };
    const incomingNewSameDay = baseEntry({
      id: 'new-same-day',
      sourceKey: 'nsx-new-day-0312',
      date: '03/12/2026',
      customerName: 'KHÁCH MỚI',
      vehicleName: '63H-22222',
      weightKg: 25_000,
      roundedTons: 25,
      team: 'ĐỨC',
    });
    const incomingNewNextDay = baseEntry({
      id: 'new-next-day',
      sourceKey: 'nsx-new-day-0512',
      date: '05/12/2026',
      customerName: 'KHÁCH MỚI 2',
      vehicleName: 'Ghe Tâm',
      vehicleType: 'GHE',
      weightKg: 50_000,
      roundedTons: 50,
      team: 'ĐỨC',
    });

    const merged = mergeNSXTMEntries({
      prevEntries: [editedOld, archivedNov, manualSplit, fileKhoOther],
      incomingEntries: [incomingSameEdited, incomingDeleted, incomingNewSameDay, incomingNewNextDay],
      uploadedOrigins: ['FILE_TUOI', 'TUOI_CHUYEN_NSX'],
      deletedSourceKeys: [deletedKey],
      sayXePrice: 28_000,
      sayGhePrice: 17_000,
    });

    // Giữ nguyên editedOld (đội QUÝ, tấn 22 -> tự nhân đơn giá xe mới 28.000), archivedNov, manualSplit, fileKhoOther
    const editedRes = merged.entries.find((e) => e.id === 'edited-1')!;
    expect(editedRes).toBeDefined();
    expect(editedRes.team).toBe('QUÝ');
    expect(editedRes.roundedTons).toBe(22);
    expect(editedRes.thanhTienSay).toBe(22 * 28_000);

    expect(merged.entries.some((e) => e.id === 'nov-1')).toBe(true);
    expect(merged.entries.some((e) => e.id === 'split-1')).toBe(true);
    expect(merged.entries.some((e) => e.id === 'kho-1')).toBe(true);
    // Dòng đã xóa không bị hồi sinh
    expect(merged.entries.some((e) => e.customerName === 'KHÁCH XÓA')).toBe(false);
    // 2 dòng mới được thêm và nhân đúng đơn giá hiện tại
    const newDay03 = merged.entries.find((e) => e.sourceKey === 'nsx-new-day-0312')!;
    expect(newDay03).toBeDefined();
    expect(newDay03.team).toBe('QUÝ'); // kế thừa đội hiện có của ngày 03/12/2026
    const newDay05 = merged.entries.find((e) => e.sourceKey === 'nsx-new-day-0512')!;
    expect(newDay05).toBeDefined();
    expect(newDay05.thanhTienSay).toBe(50 * 17_000);

    expect(merged.preservedEditedCount).toBe(1);
    expect(merged.preservedArchivedCount).toBe(1);
    expect(merged.addedCount).toBe(2);
  });

  it('produces deterministic sourceKey in parseLuaTuoiWorkbook & parseXayNsxLuaKhoWorkbook', () => {
    const wb = XLSX.utils.book_new();
    const tuoiHeader = new Array(36).fill('');
    tuoiHeader[3] = 'KHÁCH HÀNG';
    tuoiHeader[4] = 'PHƯƠNG TIỆN';
    tuoiHeader[5] = 'LOẠI LÚA';
    tuoiHeader[6] = 'MÃ LÔ';
    tuoiHeader[24] = 'NGÀY NHẬP SẤY';
    tuoiHeader[25] = 'ĐỊA ĐIỂM SẤY';
    tuoiHeader[27] = 'CÂN NHẬP SẤY (KG)';

    const r1 = new Array(36).fill('');
    r1[3] = 'HÙNG';
    r1[4] = '62H-99999';
    r1[5] = 'OM18';
    r1[6] = 'LOT-9';
    r1[24] = '10/12/2026';
    r1[25] = 'NSX TM';
    r1[27] = 18_400;

    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[], [], tuoiHeader, r1]), 'LUA TUOI');

    const a = parseLuaTuoiWorkbook(wb);
    const b = parseLuaTuoiWorkbook(wb);
    expect(a).toHaveLength(1);
    expect(a[0].sourceKey).toBeTruthy();
    expect(a[0].id).toBe(a[0].sourceKey);
    expect(b[0].id).toBe(a[0].id);

    const xayHeader = new Array(27).fill('');
    xayHeader[1] = 'NGÀY THÁNG';
    xayHeader[3] = 'ĐỘI NHẬP LÚA KHÔ';
    xayHeader[5] = 'TÊN PHƯƠNG TIỆN';
    xayHeader[6] = 'ĐIỂM SẤY';
    xayHeader[8] = 'MÃ HIỆU (CƠ)';
    xayHeader[9] = 'LOẠI LÚA';
    xayHeader[10] = 'MÃ LÔ';
    xayHeader[14] = 'TỔNG LÚA KHÔ';

    const x1 = new Array(27).fill('');
    x1[1] = '11/12/2026';
    x1[3] = 'QUÝ';
    x1[5] = 'Ghe An';
    x1[6] = 'CƠ SỞ I';
    x1[8] = 'CHÚ TƯ';
    x1[9] = 'ST25';
    x1[10] = 'LOT-XAY-1';
    x1[14] = 45_000;

    const wbXay = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wbXay,
      XLSX.utils.aoa_to_sheet([[], [], [], xayHeader, x1]),
      'LỨC NSX'
    );
    const xRes1 = parseXayNsxLuaKhoWorkbook(wbXay);
    const xRes2 = parseXayNsxLuaKhoWorkbook(wbXay);
    expect(xRes1).toHaveLength(1);
    expect(xRes1[0].id).toBe(xRes2[0].id);
    expect(xRes1[0].team).toBe('QUÝ');
    expect(xRes1[0].teamLockedFromSource).toBe(true);
  });

  it('Husk monthly upsert preserves userEdited records and avoids duplicate imports from updated Excel', async () => {
    const header = ['', 'NGÀY NHẬP', 'ĐỘI', 'CÔNG VIỆC', 'KG', 'TẤN', 'ĐƠN GIÁ TRẤU', 'THÀNH TIỀN TRẤU'];
    const row1 = ['', '05/09/2099', 'ĐỨC', 'Xuất một xe trấu 63H 01162 của TRANG BẾN TRE', 12000, 12, 11000, 132000];
    const ws = XLSX.utils.aoa_to_sheet([[], [], [], header, ['', '', '', '', 'KG', 'TẤN'], row1]);
    expect(ws).toBeDefined();

    // Test trực tiếp upsertHuskBatch + updateHuskRecord trên TEST_HUSK_MONTH_KEY
    const firstImport = await upsertHuskBatch([
      {
        id: 'hk-test-1',
        date: '05/99/2099',
        monthKey: TEST_HUSK_MONTH_KEY,
        team: 'ĐỨC',
        customer: 'TRANG BẾN TRE',
        vehicle: '63H 01162',
        type: 'XE',
        weightKg: 12000,
        tons: 12,
        unitPrice: 11000,
        amount: 132000,
        description: 'Xuất một xe trấu 63H 01162 của TRANG BẾN TRE',
      },
    ]);
    expect(firstImport.addedCount).toBe(1);

    // Người dùng chỉnh tay đổi đội thành QUÝ và đổi đơn giá -> gắn userEdited = true
    const patched = await updateHuskRecord(TEST_HUSK_MONTH_KEY, {
      id: 'hk-test-1',
      team: 'QUÝ',
      unitPrice: 12500,
      note: 'Đã chỉnh tay',
    });
    expect(patched.success).toBe(true);
    expect(patched.items[0].userEdited).toBe(true);

    // Re-import từ file Excel (dùng ID cũ dạng payroll-... nhưng trùng nội dung xe/ngày/khách/kg) + 1 dòng mới
    const reimport = await upsertHuskBatch([
      {
        id: 'payroll-old-index-row-5',
        date: '05/99/2099',
        monthKey: TEST_HUSK_MONTH_KEY,
        team: 'ĐỨC',
        customer: 'TRANG BẾN TRE',
        vehicle: '63H 01162',
        type: 'XE',
        weightKg: 12000,
        tons: 12,
        unitPrice: 11000,
        amount: 132000,
      },
      {
        id: 'payroll-old-index-row-6',
        date: '06/99/2099',
        monthKey: TEST_HUSK_MONTH_KEY,
        team: 'ĐỨC',
        customer: 'CÔ LIỄU',
        vehicle: 'Ghe Cô Liễu',
        type: 'GHE',
        weightKg: 25000,
        tons: 25,
        unitPrice: 7000,
        amount: 175000,
      },
    ]);

    expect(reimport.preservedEditedCount).toBe(1);
    expect(reimport.addedCount).toBe(1);

    const stored = await getHuskRecordsByMonth(TEST_HUSK_MONTH_KEY);
    expect(stored).toHaveLength(2);
    expect(stored[0].team).toBe('QUÝ'); // giữ nguyên phần đã chỉnh tay!
    expect(stored[0].unitPrice).toBe(12500);
    expect(stored[0].note).toBe('Đã chỉnh tay');
    expect(stored[1].customer).toBe('CÔ LIỄU');

    // Kiểm tra parseHuskFromPayrollExcel cũng tạo deterministic sourceKey
    const wbPayroll = XLSX.utils.book_new();
    const sheetRows = [
      ['CÔNG TY TNHH XNK CHƠN CHÍNH'],
      ['BẢNG THANH TOÁN TIỀN LƯƠNG XUẤT TRẤU'],
      ['THÁNG 12/2026'],
      [''],
      [''],
      ['STT', 'NGÀY NHẬP', 'ĐỘI', 'NỘI DUNG CÔNG VIỆC', 'SL', '', 'ĐƠN GIÁ TRẤU', 'THÀNH TIỀN TRẤU'],
      ['', '', '', '', 'KG', 'TẤN', '', ''],
      [1, '05/12/2026', 'ĐỨC', 'Xuất một xe trấu 63H 01162 của TRANG BẾN TRE', 12000, 12, 11000, 132000],
    ];
    XLSX.utils.book_append_sheet(wbPayroll, XLSX.utils.aoa_to_sheet(sheetRows), 'ĐỨC');
    const bufPayroll = XLSX.write(wbPayroll, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const huskParsed1 = parseHuskFromPayrollExcel(bufPayroll);
    const huskParsed2 = parseHuskFromPayrollExcel(bufPayroll);
    expect(huskParsed1).toHaveLength(1);
    expect(huskParsed1[0].sourceKey).toBeTruthy();
    expect(huskParsed1[0].id).toBe(huskParsed2[0].id);
  });
});
