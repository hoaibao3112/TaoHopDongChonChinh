import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  buildRecordFromIncompleteXay,
  buildRecordFromRiceLots,
  buildXayCopyPayloads,
  computeMillingMetrics,
  formatTsvCell,
} from '../lib/nhap-xay/calculator';
import {
  buildMillingImportSummary,
  readMillingWorkbookSheets,
} from '../lib/nhap-xay/workbook-importer';
import { buildNhapXayExcelBuffer } from '../lib/nhap-xay/export-excel';
import type { MillingRecord, PendingRiceLotRow } from '../lib/nhap-xay/types';

function makeLot(overrides: Partial<PendingRiceLotRow> = {}): PendingRiceLotRow {
  return {
    uid: 'lot-1',
    sourceKind: 'fresh',
    excelRowNumber: 100,
    ngayCanIso: '2026-12-16',
    supplier: 'TRƯỜNG CÀ MAU',
    vehicle: '69H 03570',
    isVehicle: true,
    riceVariety: 'ST24 VT',
    maLo: 'TCM16122601',
    weightKg: 35000,
    dryWeightHintKg: null,
    diemSay: 'CƠ SỞ I',
    doiNhap: 'Giang',
    suggestedTargetSheet: 'LUC_1',
    suggestedXayDateIso: null,
    xayStatus: 'not_in_xay',
    ...overrides,
  };
}

describe('Nhap File Xay (LỨC 1 · LỨC 2 · LỨC NSX)', () => {
  it('gộp nhiều xe Lúa Xe thành 1 phiếu gọn, tự nối biển số/mã lô/NCC và cộng tổng kg', () => {
    const lots: PendingRiceLotRow[] = [
      makeLot({ uid: 'l1', vehicle: '63H 01777', maLo: 'UBH16122601', supplier: 'ÚT BẮC HÒA', weightKg: 30000 }),
      makeLot({ uid: 'l2', vehicle: '63C 06245', maLo: 'UBH16122602', supplier: 'ÚT BẮC HÒA', weightKg: 25500 }),
      makeLot({ uid: 'l3', vehicle: '93C 18190', maLo: 'TAV16122601', supplier: 'TẤN VINH', weightKg: 19500 }),
    ];

    const rec = buildRecordFromRiceLots(lots, 'LUC_NSX', {
      ngayThang: '2026-12-16',
      vehiclePrefix: 'Vô bồn:',
    });

    expect(rec.canDauVaoKg).toBe(75000);
    expect(rec.sourceLots).toHaveLength(3);
    expect(rec.tenPhuongTien).toBe('Vô bồn:\n63H 01777\n63C 06245\n93C 18190');
    expect(rec.maHieu).toBe('ÚT BẮC HÒA\nTẤN VINH');
    expect(rec.maLo).toBe('UBH16122601\nUBH16122602\nTAV16122601');
    expect(rec.khachHang).toBe('CHƠN CHÍNH');
    expect(rec.maXay).toMatch(/^NSX/);
  });

  it('tính đúng 6 chỉ số công thức cho LUC_1, LUC_2 và LUC_NSX', () => {
    const base: MillingRecord = {
      id: 'rec-1',
      targetSheet: 'LUC_1',
      ngayThang: '2026-12-16',
      maXay: 'M1OM16122601',
      doiNhap: 'Giang',
      thoRang: '',
      tenPhuongTien: 'ĐỜI TỈA',
      diemSay: 'CƠ SỞ I',
      khachHang: 'Chơn Chính',
      maHieu: 'TÂM AN GIANG',
      loaiLua: 'ST24 VT',
      maLo: 'TAG13122601',
      canDauVaoKg: 47560,
      luaKhoBonKg: 0,
      luaKhoGheKg: 40654,
      soLuongGaoSayKg: 30285,
      bonChuaGao: '20',
      vao: '',
      bonChuyen: '',
      ngayChuyen: '',
      lau: '',
      thanhTien: '',
      doAm: '',
      ngayXay: '2026-12-16',
      bonLua: '26',
      maLau: '40654',
      donGiaTangBo: null,
      ghiChu: '',
      sourceStatus: 'manual',
      completed: true,
      sourceLots: [],
      updatedAt: '',
    };

    const m1 = computeMillingMetrics(base);
    expect(m1.tongLuaKhoKg).toBe(40654);
    expect(m1.tyLeThuHoiLuaKho).toBeCloseTo(14.8989, 3);
    expect(m1.tlThuHoiDauVao).toBeCloseTo(12.7355, 3);
    expect(m1.chenhLechKg).toBe(-6906);
    expect(m1.phanTramMatSauSay).toBeCloseTo(14.52, 2);
    expect(m1.thuHoiTrauPer20).toBeCloseTo(5.1011, 3);
    expect(m1.tongThuTrauKg).toBeCloseTo(10369, 0);

    // LUC_2 dùng công thức tổng thu trấu = Tổng Lúa Khô - Gạo Sầy
    const m2 = computeMillingMetrics({ ...base, targetSheet: 'LUC_2' });
    expect(m2.tongThuTrauKg).toBe(40654 - 30285);
  });

  it('xuất đúng TSV 3 khối không đè công thức và escape chuỗi xuống dòng trong ngoặc kép', () => {
    expect(formatTsvCell('Vô bồn:\n63H 01777')).toBe('"Vô bồn:\n63H 01777"');

    const rec = buildRecordFromRiceLots(
      [
        makeLot({ uid: 'a', vehicle: '63H 01777', maLo: 'L1', weightKg: 20000 }),
        makeLot({ uid: 'b', vehicle: '63C 06245', maLo: 'L2', weightKg: 30000 }),
      ],
      'LUC_NSX',
      { ngayThang: '2026-12-16', vehiclePrefix: 'Vô bồn:' }
    );
    rec.thoRang = 'PHÙNG';
    rec.luaKhoGheKg = 45000;
    rec.soLuongGaoSayKg = 35000;
    rec.bonChuaGao = '7';
    rec.ngayXay = '2026-12-17';

    const copy = buildXayCopyPayloads([rec], 'LUC_NSX');
    // LUC_NSX Khối 1 có 13 cột (B -> N): Ngày Tháng, Mã Xay, Đội, Thợ rằng, PT, Điểm sấy, KH, Mã hiệu, Loại, Mã lô, Đầu vào, LK Bồn, LK Ghe
    expect(copy.block1Label).toContain('B → N');
    expect(copy.block1Tsv).toContain('"Vô bồn:\n63H 01777\n63C 06245"');
    expect(copy.block2Tsv).toBe('35000');
    expect(copy.block3Label).toContain('U → AC');
    expect(copy.block3Tsv).toContain('2026-12-17');
  });

  it('đọc thật 4 file Excel trong workspace: phát hiện dòng đang dở ở File Xay và lô chưa vào Xay từ File Lúa', async () => {
    const fTuoi = path.resolve(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');
    const fKho = path.resolve(process.cwd(), 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx');
    const fLuc = path.resolve(process.cwd(), '1. FILE XAY_LUC 1 2_ 2026.xlsx');
    const fNsx = path.resolve(process.cwd(), '1. XAY NONG SAN XANH_2026.xlsx');
    if (!fs.existsSync(fTuoi) || !fs.existsSync(fKho) || !fs.existsSync(fLuc) || !fs.existsSync(fNsx)) {
      return;
    }

    const toBuf = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const [tuoiSheets, khoSheets, xayLucSheets, xayNsxSheets] = await Promise.all([
      readMillingWorkbookSheets(toBuf(fs.readFileSync(fTuoi))),
      readMillingWorkbookSheets(toBuf(fs.readFileSync(fKho))),
      readMillingWorkbookSheets(toBuf(fs.readFileSync(fLuc))),
      readMillingWorkbookSheets(toBuf(fs.readFileSync(fNsx))),
    ]);

    const summary = buildMillingImportSummary({ tuoiSheets, khoSheets, xayLucSheets, xayNsxSheets });
    expect(summary.incompleteXayRows.length).toBeGreaterThanOrEqual(2);
    const pick =
      summary.incompleteXayRows.find((r) => r.maLo.includes('STH15122602')) ||
      summary.incompleteXayRows[0];
    expect(pick).toBeDefined();
    const converted = buildRecordFromIncompleteXay(pick);
    expect(converted.canDauVaoKg).toBeGreaterThan(0);

    // Các lô Lúa Xe cùng Mã Lau trong tháng 12 (gom lên 1 dòng bên NSX) phải được đánh dấu đã vào File Xay
    expect(summary.doneLotCodes).toContain('TCM13122601');
    expect(summary.doneLotCodes).toContain('TCM13122602');
    expect(summary.doneLotCodes).toContain('TCM16122603');
    expect(summary.doneLotCodes).toContain('TCM17122603');

    const xlsBuf = await buildNhapXayExcelBuffer({ luc1: [converted], luc2: [], lucNsx: [] });
    expect(xlsBuf.byteLength).toBeGreaterThan(2000);
  });

  it('lan truyền trạng thái đã xay qua MÃ LAU cùng tháng nhưng không lan sang tháng khác', () => {
    const tuoiSheets = {
      'LUA TUOI (2)': [
        ['NGÀY CÂN', 'KHÁCH HÀNG', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'SỐ LƯỢNG (KG)', 'MÃ LAU', 'NGÀY XAY Ở NSX'],
        ['2026-11-16', 'TRƯỜNG CÀ MAU', '69H 00001', 'ST24 VT', 'TCM16112601', 15000, 109950, ''], // tháng 11 -> giữ nguyên not_in_xay
        ['2026-12-16', 'TRƯỜNG CÀ MAU', '69H 01812', 'ST24 VT', 'TCM16122603', 18820, 109950, '2026-12-18'],
        ['2026-12-17', 'TRƯỜNG CÀ MAU', '94C 01959', 'ST24 VT', 'TCM17122601', 16140, 109950, '2026-12-18'], // cùng Mã Lau tháng 12 -> done
      ],
    };
    const xayNsxSheets = {
      'LỨC NSX': [
        ['Ngày Tháng', 'Mã Xay', 'Tên Phương Tiện', 'Điểm Sấy', 'Khách Hàng', 'Mã Hiệu (Cò)', 'Loại Lúa', 'Mã Lô', 'Cân Đầu Vào (kg)', 'Tổng Lúa Khô (kg)', 'Số Lượng Gạo Sầy (kg)', 'Ngày Xay', 'Mã Lau'],
        ['2026-12-16', 'NSX01', 'Vô bồn:\n69H 01812\n94C 01959', 'NSX TM', 'CHƠN CHÍNH', 'TRƯỜNG CÀ MAU', 'ST24 VT', 'TCM16122603', 109950, 98769, 75000, '2026-12-18', 109950],
      ],
    };

    const sum = buildMillingImportSummary({ tuoiSheets, xayNsxSheets });
    const novLot = sum.riceLots.find((r) => r.maLo === 'TCM16112601');
    const decAnchor = sum.riceLots.find((r) => r.maLo === 'TCM16122603');
    const decSib = sum.riceLots.find((r) => r.maLo === 'TCM17122601');

    expect(novLot?.xayStatus).toBe('not_in_xay');
    expect(decAnchor?.xayStatus).toBe('done_in_xay');
    expect(decSib?.xayStatus).toBe('done_in_xay');
  });
});
