import fs from 'fs';
import path from 'path';
import XLSX from 'xlsx-js-style';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mockRequireAuthRoles = vi.fn();

vi.mock('@/lib/db', () => ({
  getDbPool: vi.fn().mockReturnValue(null),
  ensureTables: vi.fn().mockResolvedValue(undefined),
  insertPayrollExportHistoryToDb: vi.fn().mockResolvedValue(false),
  listPayrollExportHistoryFromDb: vi.fn().mockResolvedValue(null),
  getPayrollExportHistoryByIdFromDb: vi.fn().mockResolvedValue(null),
  deletePayrollExportHistoryFromDb: vi.fn().mockResolvedValue(false),
  getPayrollTabStateFromDb: vi.fn().mockResolvedValue(null),
  savePayrollTabStateToDb: vi.fn().mockResolvedValue(false),
  deletePayrollTabStateFromDb: vi.fn().mockResolvedValue(false),
  listSavedMonthsByTabFromDb: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/lib/auth', () => ({
  requireAuthRoles: (...args: unknown[]) => mockRequireAuthRoles(...args),
}));

import {
  calculateLauDtmAmounts,
  resolveDefaultTeamByDate,
} from '@/lib/lau-dtm/calculator';
import { buildLauDtmTeamExcelBuffer } from '@/lib/lau-dtm/excel-exporter';
import { parseLauDtmWorkbook } from '@/lib/lau-dtm/excel-parser';
import {
  addLauDtmCommodity,
  createLauDtmEntry,
  deleteLauDtmCommodity,
  deleteLauDtmEntry,
  listLauDtmCommodities,
  listLauDtmEntriesByMonth,
  mergeImportedLauDtmEntries,
  restoreLauDtmMonthSnapshot,
  updateLauDtmEntry,
} from '@/lib/lau-dtm/storage';
import { isValidPayrollTabKey } from '@/lib/rice-payroll/state-store';
import {
  GET as getEntriesRoute,
  POST as postEntriesRoute,
  PUT as putEntriesRoute,
} from '@/app/api/lau-dtm/entries/route';
import { POST as postExportRoute } from '@/app/api/lau-dtm/export/route';
import { POST as postImportRoute } from '@/app/api/lau-dtm/import/route';

const TEST_MONTH = '2099-08';
const TEST_ENTRIES_FILE = path.join(process.cwd(), 'data', 'lau-dtm', `entries-${TEST_MONTH}.json`);
const TEST_SETTINGS_FILE = path.join(process.cwd(), 'data', 'lau-dtm', `settings-${TEST_MONTH}.json`);
const TEST_COMMODITY_TEMP = 'HÀNG TEST TẠM 2099';

afterEach(async () => {
  try {
    if (fs.existsSync(TEST_ENTRIES_FILE)) fs.unlinkSync(TEST_ENTRIES_FILE);
    if (fs.existsSync(TEST_SETTINGS_FILE)) fs.unlinkSync(TEST_SETTINGS_FILE);
    await deleteLauDtmCommodity(TEST_COMMODITY_TEMP);
  } catch {
    // ignore cleanup issues
  }
  vi.clearAllMocks();
});

describe('Lau Bóng NSX ĐTM (Đội Bình + Đội Tèo)', () => {
  it('đăng ký tabKey lau_dtm hợp lệ cho lưu phiên bản & lịch sử', () => {
    expect(isValidPayrollTabKey('lau_dtm')).toBe(true);
  });

  it('tính chính xác 4 nhóm tiền: Đóng Cont (KG×25), Bồi dưỡng (KG×5), Xuất xe (Bao×ĐG), May túi+Palet (Bao×ĐG)', () => {
    // Case 1: Đóng cont bao 25kg giống Sheet 1 Row 7 (1,040 bao * 25 = 26,000 kg; ĐG Cont 25, Bồi dưỡng 5, May túi 570)
    const contCase = calculateLauDtmAmounts({
      bagCount: 1040,
      unitWeightKg: 25,
      hasCont: true,
      containerNo: 'HPCU 290387_6',
      contPrice: 25,
      baggingPalletPrice: 570,
      otherPrice: 5,
    });
    expect(contCase.totalKg).toBe(26000);
    expect(contCase.contAmount).toBe(650000);
    expect(contCase.otherAmount).toBe(130000);
    expect(contCase.baggingPalletAmount).toBe(592800);
    expect(contCase.truckAmount).toBe(0);
    expect(contCase.totalAmount).toBe(1372800);

    // Case 2: Tắt đóng Cont -> ẩn Số Cont & đưa ĐG Cont về 0
    const noContCase = calculateLauDtmAmounts({
      bagCount: 800,
      unitWeightKg: 50,
      hasCont: false,
      containerNo: 'SHOULD_BE_CLEARED',
      contPrice: 25,
      truckPrice: 1000,
      baggingPalletPrice: 850,
      otherPrice: 0,
    });
    expect(noContCase.containerNo).toBe('');
    expect(noContCase.contPrice).toBe(0);
    expect(noContCase.contAmount).toBe(0);
    expect(noContCase.truckAmount).toBe(800000);
    expect(noContCase.baggingPalletAmount).toBe(680000);
    expect(noContCase.totalAmount).toBe(1480000);

    // Case 3: Hàng không ghi Tịnh (KG = 0), vẫn tính tiền theo Số lượng Bao (vd Sheet 2 Row 485)
    const emptyUnitWeight = calculateLauDtmAmounts({
      bagCount: 1950,
      unitWeightKg: null,
      baggingPalletPrice: 500,
    });
    expect(emptyUnitWeight.totalKg).toBe(0);
    expect(emptyUnitWeight.baggingPalletAmount).toBe(975000);
    expect(emptyUnitWeight.totalAmount).toBe(975000);

    // Case 4: Tịnh trống + nhập KG tay (vd Sheet 1 Row 78: 1076 bao, 52,730 kg, bồi dưỡng 40/kg)
    const manualKgCase = calculateLauDtmAmounts({
      bagCount: 1076,
      unitWeightKg: null,
      manualKgOverride: true,
      totalKg: 52730,
      otherPrice: 40,
    });
    expect(manualKgCase.totalKg).toBe(52730);
    expect(manualKgCase.otherAmount).toBe(2109200);
    expect(manualKgCase.totalAmount).toBe(2109200);

    // Case 5: Đã nhận tiền rồi -> 0đ & mặc định ghi chú NHẬN TIỀN RỒI
    const paidCase = calculateLauDtmAmounts({
      bagCount: 758,
      unitWeightKg: 50,
      truckPrice: 1000,
      isPaidAlready: true,
    });
    expect(paidCase.totalAmount).toBe(0);
    expect(paidCase.truckAmount).toBe(0);
    expect(paidCase.note).toBe('NHẬN TIỀN RỒI');
  });

  it('chia đội ngày chẵn / ngày lẻ chuẩn xác và hỗ trợ đổi ca theo tháng', () => {
    expect(resolveDefaultTeamByDate('2026-12-02', 'BÌNH')).toBe('BÌNH');
    expect(resolveDefaultTeamByDate('2026-12-03', 'BÌNH')).toBe('TÈO');
    expect(resolveDefaultTeamByDate('2026-09-03', 'TÈO')).toBe('BÌNH');
    expect(resolveDefaultTeamByDate('2026-09-04', 'TÈO')).toBe('TÈO');
  });

  it('đọc chuẩn xác file Excel thật YLINH. NHẬP LAU-NSX ĐTM-ĐỘI BÌNH+TÈO 2026.xlsx và tạo sourceKey ổn định', () => {
    const samplePath = path.resolve(
      process.cwd(),
      'YLINH. NHẬP LAU-NSX ĐTM-ĐỘI BÌNH+TÈO 2026.xlsx'
    );
    expect(fs.existsSync(samplePath)).toBe(true);
    const buf = fs.readFileSync(samplePath);

    const parsed1 = parseLauDtmWorkbook(buf);
    const parsed2 = parseLauDtmWorkbook(buf);

    expect(parsed1.length).toBeGreaterThan(600);
    expect(parsed1.some((e) => e.team === 'BÌNH')).toBe(true);
    expect(parsed1.some((e) => e.team === 'TÈO')).toBe(true);
    expect(parsed1.some((e) => e.isPaidAlready)).toBe(true);
    expect(parsed1.some((e) => e.hasCont && e.contPrice === 25 && e.otherPrice === 5)).toBe(true);

    // SourceKey ổn định tuyệt đối giữa các lần đọc lại file
    expect(parsed1[0].sourceKey).toBe(parsed2[0].sourceKey);
    expect(parsed1[100].sourceKey).toBe(parsed2[100].sourceKey);
  });

  it('xuất mỗi đội 1 file Excel riêng chuẩn 22 cột A..V với công thức động không trộn dữ liệu chéo', () => {
    const sampleEntries = [
      {
        id: 'e1',
        sourceKey: 's1',
        monthKey: TEST_MONTH,
        workDate: `${TEST_MONTH}-02`,
        team: 'BÌNH' as const,
        ioType: 'X' as const,
        jobDescription: 'Đóng cont gạo bao 25kg',
        commodity: 'Gạo',
        vehiclePlate: '50H 07645',
        ...calculateLauDtmAmounts({
          bagCount: 1080,
          unitWeightKg: 25,
          hasCont: true,
          containerNo: 'ONEU 2673560',
          contPrice: 25,
          otherPrice: 5,
          note: 'Cont số 1',
        }),
        userEdited: true,
        sortOrder: 1,
      },
      {
        id: 'e2',
        sourceKey: 's2',
        monthKey: TEST_MONTH,
        workDate: `${TEST_MONTH}-03`,
        team: 'TÈO' as const,
        ioType: 'N' as const,
        jobDescription: 'Cám chất palet',
        commodity: 'Cám',
        vehiclePlate: '',
        ...calculateLauDtmAmounts({
          bagCount: 640,
          unitWeightKg: 50,
          hasCont: false,
          baggingPalletPrice: 2700,
        }),
        userEdited: true,
        sortOrder: 2,
      },
    ];

    const binhOut = buildLauDtmTeamExcelBuffer({
      team: 'BÌNH',
      monthKey: TEST_MONTH,
      entries: sampleEntries,
    });
    const teoOut = buildLauDtmTeamExcelBuffer({
      team: 'TÈO',
      monthKey: TEST_MONTH,
      entries: sampleEntries,
    });

    expect(binhOut.rowCount).toBe(1);
    expect(teoOut.rowCount).toBe(1);
    expect(binhOut.fileName).toContain('DOI_BINH');
    expect(teoOut.fileName).toContain('DOI_TEO');

    const wbBinh = XLSX.read(binhOut.buffer, { type: 'buffer' });
    const wsBinh = wbBinh.Sheets['ĐỘI BÌNH-LAU'];
    expect(wsBinh).toBeDefined();
    expect(wsBinh['C5'].v).toBe('BÌNH');
    expect(wsBinh['F5'].v).toBe('Gạo');
    expect(wsBinh['L5'].v).toBe('ONEU 2673560');
    expect(wsBinh['I5'].f).toBe('G5*H5');
    expect(wsBinh['N5'].f).toBe('I5*M5');
    expect(wsBinh['P5'].f).toBe('G5*O5');
    expect(wsBinh['R5'].f).toBe('G5*Q5');
    expect(wsBinh['T5'].f).toBe('I5*S5');
    expect(wsBinh['U5'].f).toBe('N5+P5+R5+T5');
    expect(wsBinh['V5'].v).toBe('Cont số 1');
    expect(wsBinh['U3'].f).toBe('SUBTOTAL(109,U5:U5)');

    const wbTeo = XLSX.read(teoOut.buffer, { type: 'buffer' });
    const wsTeo = wbTeo.Sheets['ĐỘI TÈO (ÂN)-LAU'];
    expect(wsTeo).toBeDefined();
    expect(wsTeo['C5'].v).toBe('TÈO');
    expect(wsTeo['F5'].v).toBe('Cám');
    expect(wsTeo['L5'].v).toBe('');
  });

  it('lưu CSDL hàng hóa, CRUD bảng kê, khôi phục phiên bản & merge Excel an toàn không mất dòng đã sửa', async () => {
    const beforeCommodities = await listLauDtmCommodities();
    expect(beforeCommodities.some((c) => c.name === 'Tấm 1')).toBe(true);
    expect(beforeCommodities.some((c) => c.name === 'Gạo dơ')).toBe(true);

    const afterAdd = await addLauDtmCommodity(TEST_COMMODITY_TEMP);
    expect(afterAdd.some((c) => c.name === TEST_COMMODITY_TEMP)).toBe(true);

    const created = await createLauDtmEntry({
      workDate: `${TEST_MONTH}-02`,
      team: 'BÌNH',
      ioType: 'X',
      jobDescription: 'Xuất tấm 1 lên xe',
      commodity: TEST_COMMODITY_TEMP,
      bagCount: 500,
      unitWeightKg: 50,
      manualKgOverride: false,
      truckScaleKg: null,
      vehiclePlate: '62C 03251',
      hasCont: false,
      containerNo: '',
      contPrice: 0,
      truckPrice: 1000,
      baggingPalletPrice: 0,
      otherPrice: 0,
      isPaidAlready: false,
      note: 'Ghi chú ban đầu',
    });
    expect(created.totalAmount).toBe(500000);

    const updated = await updateLauDtmEntry({
      id: created.id,
      baggingPalletPrice: 850,
      note: 'Đã chỉnh tay trên web',
    });
    expect(updated?.totalAmount).toBe(925000);

    // Chụp snapshot rồi xóa, sau đó khôi phục lại đúng snapshot
    const snapBeforeDelete = await listLauDtmEntriesByMonth(TEST_MONTH);
    expect(snapBeforeDelete).toHaveLength(1);
    await deleteLauDtmEntry(created.id);
    expect(await listLauDtmEntriesByMonth(TEST_MONTH)).toHaveLength(0);

    await restoreLauDtmMonthSnapshot(TEST_MONTH, snapBeforeDelete);
    const restored = await listLauDtmEntriesByMonth(TEST_MONTH);
    expect(restored).toHaveLength(1);
    expect(restored[0].note).toBe('Đã chỉnh tay trên web');

    // Re-import một bản ghi trùng sourceKey: dòng đã userEdited=true phải được bảo toàn!
    const importedDup = {
      ...restored[0],
      id: 'import-overwrite-attempt',
      note: 'Ghi chú cũ từ Excel',
      baggingPalletPrice: 0,
      baggingPalletAmount: 0,
      totalAmount: 500000,
      userEdited: false,
    };
    const mergeRes = await mergeImportedLauDtmEntries([importedDup]);
    expect(mergeRes.preservedEditedCount).toBe(1);
    expect((await listLauDtmEntriesByMonth(TEST_MONTH))[0].note).toBe('Đã chỉnh tay trên web');
  });

  it('API /api/lau-dtm/entries & /export kiểm tra phân quyền, chặn client sửa tổng tiền và xuất Excel chuẩn', async () => {
    // 401 khi chưa đăng nhập
    mockRequireAuthRoles.mockReturnValueOnce({
      ok: false,
      response: new Response(JSON.stringify({ error: 'Chưa xác thực' }), { status: 401 }),
    });
    const unauthRes = await getEntriesRoute(
      new NextRequest(`http://localhost/api/lau-dtm/entries?monthKey=${TEST_MONTH}`)
    );
    expect(unauthRes.status).toBe(401);

    // Auth hợp lệ
    mockRequireAuthRoles.mockReturnValue({ ok: true, role: 'payroll' });

    // POST cố tình gửi totalAmount giả từ client -> server phải tự tính lại chuẩn xác
    const postReq = new NextRequest('http://localhost/api/lau-dtm/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workDate: `${TEST_MONTH}-04`,
        team: 'BÌNH',
        ioType: 'X',
        jobDescription: 'Đóng cont gạo bao 25kg',
        commodity: 'Gạo',
        bagCount: 1000,
        unitWeightKg: 25,
        hasCont: true,
        containerNo: 'TESTU 123456',
        contPrice: 25,
        otherPrice: 5,
        totalAmount: 1, // giá giả mạo từ client
        note: 'Kiểm tra server recompute',
      }),
    });
    const postRes = await postEntriesRoute(postReq);
    expect(postRes.status).toBe(201);
    const postBody = await postRes.json();
    expect(postBody.entry.totalKg).toBe(25000);
    expect(postBody.entry.contAmount).toBe(625000);
    expect(postBody.entry.otherAmount).toBe(125000);
    expect(postBody.entry.totalAmount).toBe(750000);

    // PUT đổi sang đội TÈO
    const putReq = new NextRequest('http://localhost/api/lau-dtm/entries', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: postBody.entry.id, team: 'TÈO' }),
    });
    const putRes = await putEntriesRoute(putReq);
    expect(putRes.status).toBe(200);
    const putBody = await putRes.json();
    expect(putBody.entry.team).toBe('TÈO');
    expect(putBody.entry.hasCont).toBe(true);
    expect(putBody.entry.containerNo).toBe('TESTU 123456');
    expect(putBody.entry.totalAmount).toBe(750000);

    // POST /export xuất file riêng Đội Tèo
    const expReq = new NextRequest('http://localhost/api/lau-dtm/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ monthKey: TEST_MONTH, team: 'TÈO' }),
    });
    const expRes = await postExportRoute(expReq);
    expect(expRes.status).toBe(200);
    expect(expRes.headers.get('X-Row-Count')).toBe('1');
    const arrayBuf = await expRes.arrayBuffer();
    const wb = XLSX.read(Buffer.from(arrayBuf), { type: 'buffer' });
    expect(wb.SheetNames).toEqual(['ĐỘI TÈO (ÂN)-LAU']);
    expect(wb.Sheets['ĐỘI TÈO (ÂN)-LAU']['L5'].v).toBe('TESTU 123456');

    // Tái nhập lại chính file Excel vừa xuất qua POST /api/lau-dtm/import (FormData upload)
    const fd = new FormData();
    const blob = new Blob([arrayBuf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    fd.append('file', blob, 'luong-teo-test.xlsx');
    fd.append('activeMonthKey', '2099-01');
    const impReq = new NextRequest('http://localhost/api/lau-dtm/import', {
      method: 'POST',
      body: fd,
    });
    const impRes = await postImportRoute(impReq);
    expect(impRes.status).toBe(200);
    const impBody = await impRes.json();
    expect(impBody.activeMonthKey).toBe(TEST_MONTH);
    expect(impBody.importedMonths).toContain(TEST_MONTH);
    expect(impBody.addedCount).toBe(1);
    expect(Array.isArray(impBody.entries)).toBe(true);
    expect(impBody.entries).toHaveLength(2);
    expect(impBody.entries.every((e: { totalAmount: number }) => e.totalAmount === 750000)).toBe(true);

    // Tái nhập lại lần 2 cùng file Excel đó -> phải chống trùng (addedCount === 0, vẫn 2 dòng)
    const fd2 = new FormData();
    fd2.append('file', blob, 'luong-teo-test.xlsx');
    fd2.append('activeMonthKey', TEST_MONTH);
    const impRes2 = await postImportRoute(
      new NextRequest('http://localhost/api/lau-dtm/import', {
        method: 'POST',
        body: fd2,
      })
    );
    expect(impRes2.status).toBe(200);
    const impBody2 = await impRes2.json();
    expect(impBody2.addedCount).toBe(0);
    expect(impBody2.entries).toHaveLength(2);
  });

  it('parseLauDtmWorkbook hỗ trợ sheet tổng hợp không ghi tên đội và header NGÀY NHẬP linh hoạt', () => {
    const aoa: unknown[][] = [
      ['NGÀY NHẬP', 'ĐỘI', 'XUẤT NHẬP', 'CÔNG VIỆC', 'HÀNG HÓA', 'SỐ LƯỢNG (BAO)', 'TỊNH', 'SỐ LƯỢNG (KG)', 'ĐƠN GIÁ XUẤT/XUỐNG XE'],
      [`10/08/2099`, '', 'N', 'Xuống xe tấm', 'Tấm 1', 100, 50, 5000, 1000],
      [`11/08/2099`, '', 'X', 'Lên xe gạo', 'Gạo', 50, 50, 2500, 1200],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'TONG HOP');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const parsed = parseLauDtmWorkbook(buf);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].team).toBe('BÌNH'); // ngày chẵn 10
    expect(parsed[1].team).toBe('TÈO');  // ngày lẻ 11
    expect(parsed[0].totalAmount).toBe(100000);
    expect(parsed[1].totalAmount).toBe(60000);
  });
});
