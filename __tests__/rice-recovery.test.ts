import fs from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { describe, it, expect } from 'vitest';
import { extractNeededSheets } from '../lib/rice-recovery/slim-upload';
import { buildRecoveryReport, extractRecoveryRowsInRange } from '../lib/rice-recovery/engine';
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

  it('giữ đủ cả 2 Nhà cung cấp khi 1 dòng xay ghép 2 Mã Lô và xuất file Excel thành công (không che khuất chữ)', async () => {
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
    expect(String(aoa[1][0])).toContain('TRUNG BÌNH / TỔNG CỘNG (1 LÔ)');

    // Kiểm tra độ rộng cột & chiều cao dòng tự động mở rộng theo dữ liệu dài, không bị che khuất
    const styledWb = new ExcelJS.Workbook();
    await styledWb.xlsx.load(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const ws = styledWb.getWorksheet('ThuHoi')!;
    expect(ws.getColumn(3).width).toBeGreaterThanOrEqual(14); // Ngày Tháng không bị ###
    expect(ws.getColumn(6).width).toBeGreaterThanOrEqual(26); // Nhà cung cấp rộng rãi
    expect(ws.getColumn(12).width).toBeGreaterThanOrEqual(30); // Địa điểm cân rộng rãi
    expect(ws.getRow(1).height).toBeGreaterThanOrEqual(34);
    expect(ws.getRow(3).height).toBeGreaterThanOrEqual(42);
    // Dòng có 2 nhà cung cấp (xuống 2 dòng) phải có chiều cao >= 40pt
    expect(ws.getRow(4).height).toBeGreaterThanOrEqual(40);

    // Kiểm tra chuỗi Địa điểm cân dài 1 dòng tự wrap sang 2+ dòng vẫn tự tăng chiều cao không cắt chữ
    const longResult = buildRecoveryReport({
      khoSheets: {
        'LUA KHÔ 2026': [
          ...khoSheet().slice(0, 6),
          (() => {
            const r = blank(25);
            r[1] = '2026-12-08';
            r[2] = 'THỨC';
            r[3] = 'CÔNG TY TNHH LƯƠNG THỰC ĐỒNG THÁP CHI NHÁNH CAO LÃNH';
            r[6] = 'LKG08122601';
            r[19] = '2026-12-10';
            r[23] = 'ẤP BÌNH THẠNH, XÃ BÌNH THÀNH, HUYỆN LẤP VÒ, TỈNH ĐỒNG THÁP (KHU VỰC KÊNH XẺO LỘP)';
            return r;
          })(),
        ],
      },
      xayLucSheets: { 'LỨC 1': [...header3(), xayRow('2026-12-10', 'LKG08122601', 'NGUYÊN NGUYÊN 15')] },
      targetDateKey: '2026-12-10',
    });
    const longBuf = buildRecoveryReportWorkbookBuffer(longResult);
    const longWb = new ExcelJS.Workbook();
    await longWb.xlsx.load(longBuf.buffer.slice(longBuf.byteOffset, longBuf.byteOffset + longBuf.byteLength));
    const longWs = longWb.getWorksheet('ThuHoi')!;
    expect(longWs.getColumn(12).width).toBeGreaterThanOrEqual(45);
    expect(longWs.getRow(4).height).toBeGreaterThanOrEqual(44);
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

  it('bỏ qua dòng chưa xay (trống Ngày Xay và Số Lượng Gạo Sầy / Tỷ lệ = 0) kể cả khi trùng Mã Lô đã xay trong ngày', () => {
    const tuoiHeader = blank(41);
    tuoiHeader[1] = 'NGÀY \nCÂN';
    tuoiHeader[2] = 'NHÂN VIÊN \nTHU MUA';
    tuoiHeader[3] = 'KHÁCH HÀNG';
    tuoiHeader[4] = 'PHƯƠNG TIỆN';
    tuoiHeader[6] = 'MÃ LÔ';
    tuoiHeader[32] = 'PHƯƠNG TIỆN CHỞ LÚA KHÔ\n(TĂNG BO SAU SẤY)';
    tuoiHeader[33] = 'NGÀY XAY MÁY 1';
    tuoiHeader[36] = 'MÃ LAU';
    tuoiHeader[40] = 'ĐỊA ĐIỂM CÂN';

    const rowNN08 = blank(41);
    rowNN08[1] = '2026-12-17'; rowNN08[2] = 'THỨC'; rowNN08[3] = 'HẰNG KIÊN GIANG';
    rowNN08[4] = 'ĐỜI TỈA'; rowNN08[6] = 'HKG17122601'; rowNN08[32] = 'NGUYÊN NGUYÊN 08';
    rowNN08[33] = '2026-12-20'; rowNN08[36] = 58929; rowNN08[40] = 'KÊNH XẺO LỘP, VĨNH PHONG, AN GIANG';

    const rowNN01 = blank(41);
    rowNN01[1] = '2026-12-18'; rowNN01[2] = 'THỨC'; rowNN01[3] = 'HẰNG KIÊN GIANG';
    rowNN01[4] = 'TÀU TỚI'; rowNN01[6] = 'HKG17122601'; rowNN01[32] = 'NGUYÊN NGUYÊN 01';
    rowNN01[36] = 64273; rowNN01[40] = 'KÊNH XẺO LỘP, VĨNH PHONG, AN GIANG';

    const fullXayHeader = [
      'STT', 'Ngày Tháng', 'Mã Xay', 'Đội Nhập', 'Tên Phương Tiện', 'Điểm Sấy',
      'Khách Hàng', 'Mã Hiệu (Cò)', 'Loại Lúa', 'Mã Lô', 'Cân Đầu Vào (kg)',
      'Tổng Lúa Khô (kg)', 'Số Lượng Gạo Sầy (kg)', 'Tỷ Lệ Thu Hồi Lúa Khô (kg)',
      'TL Thu Hồi Đầu Vào (Kg)', 'Chênh Lệch (LK- ĐV)', 'Tỷ Lệ Hao Hụt Lúa Khô (%)', 'Ngày Xay',
    ];
    const milledNN08 = [
      '', '2026-12-20', 'M1STVT20122601', 'Hạnh', 'NGUYÊN NGUYÊN 08', 'CƠ SỞ I',
      'Chơn Chính', 'HẰNG KIÊN GIANG', 'ST24 VT', 'HKG17122601', 58929,
      53157, 39530, 14.87, 13.42, -5772, 0.0979, '2026-12-20',
    ];
    // Dòng mới cân về bồn chưa xay: trống Mã Xay, Số Lượng Gạo Sầy, Ngày Xay; công thức ra 0
    const unmilledNN01 = [
      '', '2026-12-20', '', 'Hạnh', 'NGUYÊN NGUYÊN 01', 'CƠ SỞ I',
      'Chơn Chính', 'HẰNG KIÊN GIANG', 'ST24 VT', 'HKG17122601', 64273,
      57569, '', 0, 0, -6704, 0.1043, '',
    ];

    const res = buildRecoveryReport({
      tuoiSheets: { 'LUA TUOI (2)': [tuoiHeader, rowNN08, rowNN01] },
      xayLucSheets: { 'LỨC 1': [fullXayHeader, milledNN08, unmilledNN01] },
      targetDateKey: '2026-12-20',
    });

    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].tenPhuongTien).toBe('NGUYÊN NGUYÊN 08');
    expect(res.summary.avgTyLeThuHoiLuaKho).toBeCloseTo(14.87, 2);
    expect(res.summary.avgTlThuHoiDauVao).toBeCloseTo(13.42, 2);

    const ranged = extractRecoveryRowsInRange({
      tuoiSheets: { 'LUA TUOI (2)': [tuoiHeader, rowNN08, rowNN01] },
      xayLucSheets: { 'LỨC 1': [fullXayHeader, milledNN08, unmilledNN01] },
    });
    expect(ranged.rows).toHaveLength(1);
  });

  it('phân biệt đúng chuyến theo Tên Phương Tiện khi trùng Mã Lô (đã có gạo sầy nhưng thiếu Ngày Xay bên file Xay) và không lây ngày qua Mã Lau', async () => {
    const wb = XLSX.utils.book_new();
    const tuoiHeader = blank(41);
    tuoiHeader[1] = 'NGÀY \nCÂN';
    tuoiHeader[2] = 'NHÂN VIÊN \nTHU MUA';
    tuoiHeader[3] = 'KHÁCH HÀNG';
    tuoiHeader[4] = 'PHƯƠNG TIỆN';
    tuoiHeader[6] = 'MÃ LÔ';
    tuoiHeader[32] = 'PHƯƠNG TIỆN CHỞ LÚA KHÔ\n(TĂNG BO SAU SẤY)';
    tuoiHeader[33] = 'NGÀY XAY MÁY 1';
    tuoiHeader[36] = 'MÃ LAU';
    tuoiHeader[40] = 'ĐỊA ĐIỂM CÂN';

    const mkTuoi = (ptKho: string, maLo: string, maLau: number, ngayXay: string | null) => {
      const r = blank(41);
      r[1] = '2026-12-18'; r[2] = 'THỨC'; r[3] = 'HẰNG KIÊN GIANG';
      r[4] = 'TÀU'; r[6] = maLo; r[32] = ptKho; r[33] = ngayXay; r[36] = maLau; r[40] = 'AN GIANG';
      return r;
    };

    const tuoiAoa = [
      tuoiHeader,
      mkTuoi('NGUYÊN NGUYÊN 08', 'HKG17122601', 64273, '2026-12-20'),
      mkTuoi('NGUYÊN NGUYÊN 01', 'HKG17122601', 64273, '2026-12-21'),
      // Lô khác hoàn toàn nhưng trùng số kg ở cột Mã Lau = 64273 và chưa xay
      mkTuoi('NGUYÊN NGUYÊN 09', 'OTR18122601', 64273, null),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(tuoiAoa), 'LUA TUOI (2)');
    const tuoiBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const tuoiSheets = await extractNeededSheets(tuoiBuf);

    const fullXayHeader = [
      'STT', 'Ngày Tháng', 'Mã Xay', 'Tên Phương Tiện', 'Điểm Sấy',
      'Mã Hiệu (Cò)', 'Loại Lúa', 'Mã Lô', 'Cân Đầu Vào (kg)',
      'Tổng Lúa Khô (kg)', 'Số Lượng Gạo Sầy (kg)', 'Tỷ Lệ Thu Hồi Lúa Khô (kg)',
      'TL Thu Hồi Đầu Vào (Kg)', 'Tỷ Lệ Hao Hụt Lúa Khô (%)', 'Ngày Xay',
    ];
    const mkXay = (pt: string, maLo: string, kg: number) => [
      '', '2026-12-20', 'M1ST201226', pt, 'CƠ SỞ I', 'HẰNG KIÊN GIANG', 'ST24 VT',
      maLo, kg, kg - 5000, 40000, 15.0, 13.5, 0.1, '',
    ];

    const xayLucSheets = {
      'LỨC 1': [
        fullXayHeader,
        mkXay('NGUYÊN NGUYÊN 08', 'HKG17122601', 58929),
        mkXay('NGUYÊN NGUYÊN 01', 'HKG17122601', 64273),
        mkXay('NGUYÊN NGUYÊN 09', 'OTR18122601', 64273),
      ],
    };

    const res20 = buildRecoveryReport({ tuoiSheets, xayLucSheets, targetDateKey: '2026-12-20' });
    expect(res20.rows.map((r) => r.tenPhuongTien)).toEqual(['NGUYÊN NGUYÊN 08']);

    const res21 = buildRecoveryReport({ tuoiSheets, xayLucSheets, targetDateKey: '2026-12-21' });
    expect(res21.rows.map((r) => r.tenPhuongTien)).toEqual(['NGUYÊN NGUYÊN 01']);
  });

  it('kiểm tra 4 file Excel thật các ngày 2026-12-20..2026-12-22 không đưa dòng chưa xay (trống gạo sầy & ngày xay) vào báo cáo', async () => {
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

    for (const dateKey of ['2026-12-20', '2026-12-21', '2026-12-22']) {
      const res = buildRecoveryReport({
        khoSheets,
        tuoiSheets,
        xayLucSheets,
        xayNsxSheets,
        targetDateKey: dateKey,
      });
      // Không bao giờ được lọt dòng chưa xay có tỷ lệ = 0 & làm tụt trung bình
      expect(res.rows.every((r) => (r.tyLeThuHoiLuaKho ?? 0) > 0 && (r.tlThuHoiDauVao ?? 0) > 0)).toBe(true);
    }

    // Mọi dòng trong LỨC 1 chưa xay (trống Ngày Xay, Số Lượng Gạo Sầy & tỷ lệ <= 0) tuyệt đối không được xuất hiện
    const luc1 = xayLucSheets['LỨC 1'] ?? [];
    const header = (luc1[3] ?? []) as unknown[];
    const colPt = header.findIndex((c) => String(c).toUpperCase().includes('PHƯƠNG TIỆN'));
    const colLo = header.findIndex((c) => String(c).toUpperCase().includes('MÃ LÔ'));
    const colGao = header.findIndex((c) => String(c).toUpperCase().includes('GẠO'));
    const colTl1 = header.findIndex((c) => String(c).toUpperCase().includes('TỶ LỆ THU HỒI'));
    const colTl2 = header.findIndex((c) => {
      const u = String(c).toUpperCase();
      return u.includes('THU HỒI') && u.includes('ĐẦU VÀO');
    });
    const colNgayXay = header.findIndex((c) => String(c).toUpperCase().includes('NGÀY XAY'));

    let expectedMilledCount = 0;
    const milledPairs = new Set<string>();
    const unmilledOnlyCandidates: string[] = [];

    for (const r of luc1.slice(4)) {
      const lo = String(r[colLo] ?? '').trim();
      if (!lo) continue;
      const key = `${String(r[colPt] ?? '').trim()}|${lo}`;
      const hasMilled =
        (Number(r[colGao]) || 0) > 0 ||
        (Number(r[colTl1]) || 0) > 0 ||
        (Number(r[colTl2]) || 0) > 0 ||
        Boolean(String(r[colNgayXay] ?? '').trim());
      if (hasMilled) {
        expectedMilledCount += 1;
        milledPairs.add(key);
      } else {
        unmilledOnlyCandidates.push(key);
      }
    }

    const unmilledOnlyPairs = unmilledOnlyCandidates.filter((k) => !milledPairs.has(k));
    const allExtracted = extractRecoveryRowsInRange({
      khoSheets,
      tuoiSheets,
      xayLucSheets,
      xayNsxSheets,
    });
    const luc1Extracted = allExtracted.rows.filter((r) => r.sheetSource === 'LỨC 1');
    expect(luc1Extracted).toHaveLength(expectedMilledCount);

    const extractedPairs = new Set(
      luc1Extracted.map((r) => `${r.tenPhuongTien.trim()}|${r.maLo.trim()}`)
    );
    expect(unmilledOnlyPairs.length).toBeGreaterThan(0);
    for (const pair of unmilledOnlyPairs) {
      expect(extractedPairs.has(pair)).toBe(false);
    }
  });
});