import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { describe, it, expect } from 'vitest';
import { extractNeededSheets } from '../lib/rice-recovery/slim-upload';
import { buildRecoveryReport } from '../lib/rice-recovery/engine';
import { buildRecoveryReportWorkbookBuffer } from '../lib/rice-recovery/export-excel';

const blank = (n: number) => new Array(n).fill(null);

// Dạng dữ liệu sau khi slim-upload: ngày đã là chuỗi yyyy-mm-dd.
function khoSheet(): unknown[][] {
  const header = blank(25);
  header[1] = 'NGÀY \nCÂN'; header[2] = 'NHÂN VIÊN \nTHU MUA'; header[3] = 'NHÀ \nCUNG CẤP';
  header[6] = 'MÃ LÔ'; header[19] = 'Ngày xay'; header[23] = 'Địa điểm \nCân';
  const mk = (maLo: string, ksc: string, ncc: string, xay: string, dd: string) => {
    const r = blank(25);
    r[1] = '2026-12-08'; r[2] = ksc; r[3] = ncc; r[6] = maLo; r[19] = xay; r[23] = dd;
    return r;
  };
  return [
    blank(25), blank(25), blank(25), blank(25), blank(25), header,
    mk('LKG08122601', 'THỨC', 'LOAN KIÊN GIANG', '2026-12-10', 'HÒA HƯNG, AN GIANG'),
    mk('HGR08122601', 'NHÂN', 'HẢI GIỒNG RIỀNG', '2026-12-09', 'GIỒNG RIỀNG, AN GIANG'),
  ];
}

function tuoiSheet(): unknown[][] {
  const header = blank(41);
  header[1] = 'NGÀY \nCÂN'; header[2] = 'NHÂN VIÊN \nTHU MUA'; header[3] = 'KHÁCH HÀNG';
  header[6] = 'MÃ LÔ'; header[33] = 'NGÀY XAY MÁY 1'; header[34] = 'NGÀY XAY MÁY 2'; header[35] = 'NGÀY XAY Ở NSX';
  header[40] = 'ĐỊA ĐIỂM CÂN';
  const row = blank(41);
  row[1] = '2026-12-08'; row[2] = 'MINH'; row[3] = 'VŨ TÂN HỒNG';
  row[6] = 'VUTH08122601'; row[35] = '2026-12-10'; row[40] = 'GÒ CÔNG, ĐỒNG THÁP';
  return [blank(41), blank(41), header, row];
}

function xayHeader(): unknown[] {
  return ['STT', 'Ngày Tháng', 'Mã Xay', 'Đội Nhập', 'Tên Phương Tiện', 'Điểm Sấy', 'Khách Hàng',
    'Mã Hiệu (Cò)', 'Loại Lúa', 'Mã Lô', 'Cân Đầu Vào (kg)', 'Tổng Lúa Khô (kg)', 'Tỷ Lệ Thu Hồi Lúa Khô',
    'TL Thu Hồi Đầu Vào', 'Chênh Lệch (LK- ĐV)', 'Tỷ Lệ Hao Hụt Lúa Khô (%)'];
}

function xayRow(ngay: string, maLo: string, ten: string, diemSay = 'CS 2'): unknown[] {
  const r = blank(16);
  r[1] = ngay; r[4] = ten; r[5] = diemSay; r[7] = 'THÁI EASUP'; r[8] = 'OM18';
  r[9] = maLo; r[10] = 64760; r[11] = 55182; r[12] = 15.5; r[13] = 12.6; r[14] = -9578; r[15] = 0.1479;
  return r;
}

const header3 = () => [blank(16), blank(16), blank(16), xayHeader()];

describe('Báo cáo thu hồi lúa: lọc theo Ngày xay (Lúa Khô / Lúa Tươi) và ghép KSC / NCC / địa điểm cân', () => {
  it('chỉ lấy lô có Ngày xay = ngày lọc, kể cả khi Ngày Tháng của file xay là ngày trước đó', () => {
    const result = buildRecoveryReport({
      khoSheets: { 'LUA KHÔ 2026': khoSheet() },
      tuoiSheets: { 'LUA TUOI (2)': tuoiSheet() },
      xayLucSheets: {
        'LỨC 1': [
          ...header3(),
          xayRow('2026-12-09', 'LKG08122601', 'NGUYÊN NGUYÊN 15'), // xay 10/12 -> lấy (Ngày Tháng 9/12)
          xayRow('2026-12-09', 'HGR08122601', 'NGUYÊN NGUYÊN 24'), // xay 9/12  -> bỏ
        ],
      },
      targetDateKey: '2026-12-10',
    });

    expect(result.summary.rowCount).toBe(1);
    expect(result.summary.targetDateDmy).toBe('10/12/2026');
    const r = result.rows[0];
    expect(r.maLo).toBe('LKG08122601');
    expect(r.ngayThang).toBe('2026-12-09');
    expect(r.sheetSource).toBe('LỨC 1');
    expect(r.ksc).toBe('THỨC');
    expect(r.nhaCungCap).toBe('LOAN KIÊN GIANG');
    expect(r.diaDiemCan).toBe('HÒA HƯNG, AN GIANG');
    expect(r.chenhLech).toBe(-9578);
    expect(r.tyLeNgotSauSay).toBeCloseTo(14.79, 2);
  });

  it('lô Lúa Tươi dùng cột "Ngày xay ở NSX"; dòng NSX nhiều lô chỉ cần 1 lô khớp ngày xay', () => {
    const nsxRow = xayRow('2026-12-08', 'ABC00000000\nVUTH08122601', 'Vô bồn: 63H 01777', 'NSX TM');
    const result = buildRecoveryReport({
      khoSheets: { 'LUA KHÔ 2026': khoSheet() },
      tuoiSheets: { 'LUA TUOI (2)': tuoiSheet() },
      xayNsxSheets: { 'LỨC NSX': [...header3(), nsxRow] },
      targetDateKey: '2026-12-10',
    });

    expect(result.summary.rowCount).toBe(1);
    const r = result.rows[0];
    expect(r.sheetSource).toBe('LỨC NSX');
    expect(r.ksc).toBe('MINH');
    expect(r.nhaCungCap).toBe('VŨ TÂN HỒNG');
    expect(r.diaDiemCan).toBe('GÒ CÔNG, ĐỒNG THÁP');
    // lô ABC00000000 không có trong Lúa Khô/Lúa Tươi -> được báo cáo là không tra được
    expect(result.summary.notFoundLotCodes).toContain('ABC00000000');
  });

  it('giữ đúng thứ tự LỨC 1 -> LỨC 2 -> LỨC NSX và tính dòng tổng hợp có trọng số', () => {
    const result = buildRecoveryReport({
      khoSheets: { 'LUA KHÔ 2026': khoSheet() },
      tuoiSheets: { 'LUA TUOI (2)': tuoiSheet() },
      xayLucSheets: { 'LỨC 1': [...header3(), xayRow('2026-12-10', 'LKG08122601', 'A')] },
      xayNsxSheets: { 'LỨC NSX': [...header3(), xayRow('2026-12-08', 'VUTH08122601', 'B', 'NSX TM')] },
      targetDateKey: '2026-12-10',
    });

    expect(result.rows.map((r) => r.sheetSource)).toEqual(['LỨC 1', 'LỨC NSX']);
    expect(result.summary.totalChenhLech).toBe(-19156);
    expect(result.summary.avgTyLeThuHoiLuaKho).toBeCloseTo(15.5, 5);
    expect(result.summary.avgTlThuHoiDauVao).toBeCloseTo(12.6, 5);
    expect(result.summary.avgTyLeNgotSauSay).toBeCloseTo(14.79, 2);
  });

  it('báo thiếu file khi không có file xay / Lúa Khô / Lúa Tươi', () => {
    const result = buildRecoveryReport({ targetDateKey: '2026-12-10' });
    expect(result.summary.rowCount).toBe(0);
    expect(result.summary.missingFiles.length).toBe(3);
  });

  it('không có file Lúa Khô/Lúa Tươi thì không lọc được dòng nào (không có ngày xay)', () => {
    const result = buildRecoveryReport({
      xayLucSheets: { 'LỨC 1': [...header3(), xayRow('2026-12-10', 'LKG08122601', 'A')] },
      targetDateKey: '2026-12-10',
    });
    expect(result.summary.rowCount).toBe(0);
  });

  it('giữ đủ cả 2 Nhà cung cấp khi 1 dòng xay ghép 2 Mã Lô và xuất file Excel thành công', () => {
    const result = buildRecoveryReport({
      khoSheets: { 'LUA KHÔ 2026': khoSheet() },
      tuoiSheets: { 'LUA TUOI (2)': tuoiSheet() },
      xayLucSheets: {
        'LỨC 1': [
          ...header3(),
          xayRow('2026-12-10', 'LKG08122601\nVUTH08122601', 'LOAN KIÊN GIANG\nVŨ TẤN HỒNG'),
        ],
      },
      targetDateKey: '2026-12-10',
    });

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].nhaCungCap).toContain('LOAN KIÊN GIANG');
    expect(result.rows[0].nhaCungCap).toContain('VŨ TÂN HỒNG');

    const buf = buildRecoveryReportWorkbookBuffer(result);
    expect(buf).toBeInstanceOf(Uint8Array);
    expect(buf.byteLength).toBeGreaterThan(2000);
    expect(buf[0]).toBe(0x50); // 'P'
    expect(buf[1]).toBe(0x4b); // 'K'

    const exportedWb = XLSX.read(buf, { type: 'array' });
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(exportedWb.Sheets['ThuHoi'], { header: 1 });
    expect(aoa[2]).toContain('Phần Trăm Mất Sau Sấy (%)');
    expect(aoa[2]).not.toContain('Chênh Lệch (LK- ĐV)');
  });

  it('kiểm tra 4 file Excel thật cho ngày 2026-12-15 (phải có NGUYÊN NGUYÊN 05 ở LỨC NSX)', async () => {
    const fKho = path.resolve(process.cwd(), 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx');
    const fTuoi = path.resolve(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');
    const fLuc = path.resolve(process.cwd(), '1. FILE XAY_LUC 1 2_ 2026.xlsx');
    const fNsx = path.resolve(process.cwd(), '1. XAY NONG SAN XANH_2026.xlsx');
    if (!fs.existsSync(fKho) || !fs.existsSync(fTuoi) || !fs.existsSync(fLuc) || !fs.existsSync(fNsx)) {
      return;
    }

    const toArrBuf = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const [khoSheets, tuoiSheets, xayLucSheets, xayNsxSheets] = await Promise.all([
      extractNeededSheets(toArrBuf(fs.readFileSync(fKho))),
      extractNeededSheets(toArrBuf(fs.readFileSync(fTuoi))),
      extractNeededSheets(toArrBuf(fs.readFileSync(fLuc))),
      extractNeededSheets(toArrBuf(fs.readFileSync(fNsx))),
    ]);

    const result = buildRecoveryReport({
      khoSheets,
      tuoiSheets,
      xayLucSheets,
      xayNsxSheets,
      targetDateKey: '2026-12-15',
    });

    console.log('15/12 rows:', result.rows.map((r) => `${r.sheetSource} | ${r.tenPhuongTien} | ${r.maLo} | ${r.nhaCungCap} | ngot=${r.tyLeNgotSauSay?.toFixed(2)}%`));
    expect(result.rows.some((r) => r.sheetSource === 'LỨC NSX' && r.tenPhuongTien.includes('NGUYÊN NGUYÊN 05'))).toBe(true);
    expect(result.rows.every((r) => r.tyLeNgotSauSay != null)).toBe(true);
    expect(result.summary.avgTyLeNgotSauSay).not.toBeNull();
  });

  it('gộp đủ KCS / NCC / Địa điểm cân cho các lô cùng MÃ LAU trong tháng và không lẫn tháng khác', () => {
    const header = blank(41);
    header[1] = 'NGÀY \nCÂN'; header[2] = 'NHÂN VIÊN \nTHU MUA'; header[3] = 'KHÁCH HÀNG';
    header[6] = 'MÃ LÔ'; header[35] = 'NGÀY XAY Ở NSX'; header[36] = 'MÃ LAU'; header[40] = 'ĐỊA ĐIỂM CÂN';
    const mk = (ngayCan: string, ksc: string, ncc: string, maLo: string, maLau: number, dd: string) => {
      const r = blank(41);
      r[1] = ngayCan; r[2] = ksc; r[3] = ncc; r[6] = maLo; r[35] = '2026-12-18'; r[36] = maLau; r[40] = dd;
      return r;
    };
    const tuoi = [
      blank(41), blank(41), header,
      mk('2026-11-15', 'MINH', 'KHÁC THÁNG', 'TCM15112601', 66200, 'VĨNH LỘC'),
      mk('2026-12-08', 'KHA', 'VŨ TÂN HỒNG', 'VUTH08122601', 66200, 'TÂN HỒNG'),
      mk('2026-12-08', 'ĐẠT', 'ÚT BẮC HÒA', 'UBH08122601', 66200, 'BẮC HÒA'),
    ];
    const result = buildRecoveryReport({
      tuoiSheets: { 'LUA TUOI (2)': tuoi },
      xayNsxSheets: { 'LỨC NSX': [...header3(), xayRow('2026-12-18', 'VUTH08122601', 'Vô bồn: 63H + 63C', 'NSX TM')] },
      targetDateKey: '2026-12-18',
    });

    expect(result.rows).toHaveLength(1);
    const row = result.rows[0];
    expect(row.nhaCungCap).toContain('VŨ TÂN HỒNG');
    expect(row.nhaCungCap).toContain('ÚT BẮC HÒA');
    expect(row.nhaCungCap).not.toContain('KHÁC THÁNG');
    expect(row.ksc).toContain('KHA');
    expect(row.ksc).toContain('ĐẠT');
    expect(row.ksc).not.toContain('MINH');
    expect(row.diaDiemCan).toContain('BẮC HÒA');
  });

  it('lọc đủ dòng đã ghi Ngày Xay bên File Xay kể cả khi File Lúa Tươi chưa cập nhật Ngày Xay (vd TVĐ16122601 ngày 18/12)', async () => {
    const fKho = path.resolve(process.cwd(), 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx');
    const fTuoi = path.resolve(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');
    const fLuc = path.resolve(process.cwd(), '1. FILE XAY_LUC 1 2_ 2026.xlsx');
    const fNsx = path.resolve(process.cwd(), '1. XAY NONG SAN XANH_2026.xlsx');
    if (!fs.existsSync(fKho) || !fs.existsSync(fTuoi) || !fs.existsSync(fLuc) || !fs.existsSync(fNsx)) {
      return;
    }

    const toArrBuf = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const [khoSheets, tuoiSheets, xayLucSheets, xayNsxSheets] = await Promise.all([
      extractNeededSheets(toArrBuf(fs.readFileSync(fKho))),
      extractNeededSheets(toArrBuf(fs.readFileSync(fTuoi))),
      extractNeededSheets(toArrBuf(fs.readFileSync(fLuc))),
      extractNeededSheets(toArrBuf(fs.readFileSync(fNsx))),
    ]);

    const result18 = buildRecoveryReport({
      khoSheets,
      tuoiSheets,
      xayLucSheets,
      xayNsxSheets,
      targetDateKey: '2026-12-18',
    });

    // Ngày 18/12/2026 phải đủ 5 dòng (2 LỨC 1 + 1 LỨC 2 + 2 LỨC NSX gồm TCM16122603 và NGUYÊN NGUYÊN 16 / TVĐ16122601)
    expect(result18.rows).toHaveLength(5);
    const tvdRow = result18.rows.find((r) => r.maLo.includes('TVĐ16122601'));
    expect(tvdRow).toBeDefined();
    expect(tvdRow?.sheetSource).toBe('LỨC NSX');
    expect(tvdRow?.tenPhuongTien).toContain('NGUYÊN NGUYÊN 16');
    expect(tvdRow?.ksc).toBe('NHƠN');
    expect(tvdRow?.nhaCungCap).toBe('THÊM VĨNH ĐẠI');
  });
});