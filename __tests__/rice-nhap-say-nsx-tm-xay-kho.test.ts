import { describe, it, expect } from 'vitest';
import XLSX from 'xlsx';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { NSXTMEntry } from '@/lib/rice-payroll/nsx-tm-types';
import {
  applySayUnitPricesToEntries,
  applyTrauGheUnitPriceToEntries,
  autoAssignAlternating2Days,
  buildDryTransferJobDescription,
  dedupDryTransferEntries,
  extractLotCodes,
  isLuaTuoiSayEntry,
  isNonNsxDryFacility,
  isTrauGheEntry,
  normalizeTeamFromCell,
  parseStrictVnDateStr,
  stripVietnameseDiacritics,
} from '@/lib/rice-payroll/nsx-tm-utils';
import {
  extractXayNsxAllLotCodes,
  parseLuaKhoWorkbook,
  parseLuaTuoiChuyenNsxEntries,
  parseLuaTuoiWorkbook,
  parseXayNsxLuaKhoWorkbook,
} from '@/lib/rice-payroll/nsx-tm-parser';
import { SESSION_COOKIE_NAME, signSessionToken } from '@/lib/auth';

const XLSX_READ_OPTIONS: XLSX.ParsingOptions = {
  type: 'buffer',
  dense: true,
  cellFormula: false,
  cellHTML: false,
  cellText: false,
};

function buildSyntheticWorkbookBuffer(sheets: Record<string, unknown[][]>): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('Nhập Lúa Khô chuyển CS1/CS2/Ngoài xuống NSX TM — Utils & Guards', () => {
  it('chuẩn hóa chuỗi tiếng Việt NFD/NFC, lọc Điểm Sấy và trích xuất Mã Lô chính xác', () => {
    // Chuỗi NFD tổ hợp giống trong sheet LỨC NSX thật ("Điểm Sấy")
    const nfdHeader = 'Đi\u00ea\u0309m S\u00e2\u0301y';
    expect(stripVietnameseDiacritics(nfdHeader).toUpperCase()).toBe('DIEM SAY');

    expect(isNonNsxDryFacility('CƠ SỞ I')).toBe(true);
    expect(isNonNsxDryFacility('CƠ SỞ II')).toBe(true);
    expect(isNonNsxDryFacility('LỢI CHẲNG')).toBe(true);
    expect(isNonNsxDryFacility('LỘC TRỜI THOẠI SƠN')).toBe(true);
    expect(isNonNsxDryFacility('TOÀN VINH')).toBe(true);

    // Loại trừ NSX TM, NSX ĐTM, mixed NSX, Lúa khô mua ngoài, rỗng
    expect(isNonNsxDryFacility('')).toBe(false);
    expect(isNonNsxDryFacility('NSX TM')).toBe(false);
    expect(isNonNsxDryFacility('NSX ĐTM')).toBe(false);
    expect(isNonNsxDryFacility('NSX ĐTM+LỢI CHẲNG')).toBe(false);
    expect(isNonNsxDryFacility('CCĐTM')).toBe(false);
    expect(isNonNsxDryFacility('Lúa khô')).toBe(false);

    expect(extractLotCodes('dl-01\ndl-02, DL-01;  cs1-03')).toEqual([
      'DL-01',
      'DL-02',
      'CS1-03',
    ]);
    expect(normalizeTeamFromCell('quý')).toBe('QUÝ');
    expect(normalizeTeamFromCell(' ĐỨC ')).toBe('ĐỨC');
    expect(normalizeTeamFromCell('   ')).toBeNull();
    expect(normalizeTeamFromCell('ĐỘI KHÁC')).toBeNull();
  });

  it('parseStrictVnDateStr loại bỏ text tự do và số nhỏ không phải ngày Excel', () => {
    expect(parseStrictVnDateStr('CHƯA XAY')).toBe('');
    expect(parseStrictVnDateStr(500)).toBe('');
    expect(parseStrictVnDateStr('03/12/2026')).toBe('03/12/2026');
    expect(parseStrictVnDateStr('2026-10-15')).toBe('15/10/2026');
    expect(parseStrictVnDateStr(46359)).toMatch(/^\d{2}\/\d{2}\/2026$/);
  });

  it('autoAssignAlternating2Days bảo toàn đội đã khóa từ nguồn và không làm lệch chu kỳ của các dòng khác', () => {
    const base: NSXTMEntry[] = [
      {
        id: 'u1',
        source: 'LUA_TUOI',
        date: '01/10/2026',
        team: 'ĐỨC',
        customerName: 'A',
        riceType: 'OM18',
        vehicleName: 'NN01',
        vehicleType: 'GHE',
        jobDescription: 'Tuoi 01/10',
        weightKg: 10000,
        roundedTons: 10,
        thanhTienSay: 150000,
        thanhTienLuaKho: 0,
        tongThanhTien: 150000,
      },
      {
        id: 'locked-mid',
        source: 'LUA_KHO',
        entryOrigin: 'FILE_XAY_NSX',
        teamLockedFromSource: true,
        date: '02/10/2026',
        team: 'QUÝ',
        customerName: 'B',
        riceType: 'ST25',
        vehicleName: 'NN04',
        vehicleType: 'GHE',
        jobDescription: 'Kho 02/10',
        weightKg: 20000,
        roundedTons: 20,
        unitPriceLuaKho: 20000,
        thanhTienSay: 0,
        thanhTienLuaKho: 400000,
        tongThanhTien: 400000,
      },
      {
        id: 'u2',
        source: 'LUA_TUOI',
        date: '03/10/2026',
        team: 'ĐỨC',
        customerName: 'C',
        riceType: 'OM18',
        vehicleName: 'NN02',
        vehicleType: 'GHE',
        jobDescription: 'Tuoi 03/10',
        weightKg: 10000,
        roundedTons: 10,
        thanhTienSay: 150000,
        thanhTienLuaKho: 0,
        tongThanhTien: 150000,
      },
      {
        id: 'u3',
        source: 'LUA_TUOI',
        date: '04/10/2026',
        team: 'ĐỨC',
        customerName: 'D',
        riceType: 'OM18',
        vehicleName: 'NN03',
        vehicleType: 'GHE',
        jobDescription: 'Tuoi 04/10',
        weightKg: 10000,
        roundedTons: 10,
        thanhTienSay: 150000,
        thanhTienLuaKho: 0,
        tongThanhTien: 150000,
      },
    ];

    const assigned = autoAssignAlternating2Days(base);
    // Dòng đã khóa từ LỨC NSX giữ nguyên QUÝ
    expect(assigned.find((e) => e.id === 'locked-mid')?.team).toBe('QUÝ');
    // 2 ngày không khóa đầu (01/10, 03/10) -> ĐỨC; ngày thứ 3 không khóa (04/10) -> QUÝ
    expect(assigned.find((e) => e.id === 'u1')?.team).toBe('ĐỨC');
    expect(assigned.find((e) => e.id === 'u2')?.team).toBe('ĐỨC');
    expect(assigned.find((e) => e.id === 'u3')?.team).toBe('QUÝ');
  });

  it('tạo mô tả chuẩn cho cả ghe và xe lúa khô nhập tay chuyển từ CS1/CS2', () => {
    expect(
      buildDryTransferJobDescription({
        vehicleName: 'NGUYÊN NGUYÊN 04',
        vehicleType: 'GHE',
        riceType: 'Lúa JAPO',
        customerName: 'Đạt + Diễm',
      })
    ).toBe('Nhập ghe NGUYÊN NGUYÊN 04 lúa khô JAPO của Đạt + Diễm');

    expect(
      buildDryTransferJobDescription({
        vehicleName: '62H-01234',
        vehicleType: 'XE',
        riceType: 'OM18',
        customerName: 'CS1',
      })
    ).toBe('Nhập 1 xe 62H-01234 lúa khô OM18 của CS1');
  });
});

describe('Đối chiếu dữ liệu thật trên các file Excel năm 2026 của công ty', () => {
  const pathXayNsx = path.join(process.cwd(), '1. XAY NONG SAN XANH_2026.xlsx');
  const pathTuoi = path.join(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');
  const pathKho = path.join(process.cwd(), 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx');

  it('parseXayNsxLuaKhoWorkbook trích đúng chuyến CS1/CS2/Lò ngoài trong 1. XAY NONG SAN XANH_2026.xlsx và 0 trùng Lúa Khô mua ngoài', () => {
    expect(fs.existsSync(pathXayNsx)).toBe(true);
    expect(fs.existsSync(pathKho)).toBe(true);

    const wbXay = XLSX.read(fs.readFileSync(pathXayNsx), XLSX_READ_OPTIONS);
    const wbKho = XLSX.read(fs.readFileSync(pathKho), XLSX_READ_OPTIONS);

    const xayEntries = parseXayNsxLuaKhoWorkbook(wbXay);
    const khoEntries = parseLuaKhoWorkbook(wbKho);

    expect(xayEntries.length).toBeGreaterThan(20);
    for (const entry of xayEntries) {
      expect(entry.source).toBe('LUA_KHO');
      expect(entry.entryOrigin).toBe('FILE_XAY_NSX');
      expect(entry.unitPriceLuaKho).toBe(20000);
      expect(entry.weightKg).toBeGreaterThan(0);
      expect(entry.tongThanhTien).toBe(entry.roundedTons * 20000);
      expect(entry.sourceFacility).toBeTruthy();
      expect(stripVietnameseDiacritics(entry.sourceFacility || '').toUpperCase()).not.toContain('NSX');
      expect(stripVietnameseDiacritics(entry.sourceFacility || '').toUpperCase()).not.toBe('LUA KHO');
    }

    // Kiểm tra các chuyến tháng 10/2026 khớp LƯƠNG ĐỘI QUÝ-T10.2026.xlsx đều mang đội QUÝ khóa cứng
    const octXay = xayEntries.filter((e) => e.date.endsWith('/10/2026'));
    expect(octXay.length).toBeGreaterThan(0);
    for (const octRow of octXay) {
      expect(octRow.team).toBe('QUÝ');
      expect(octRow.teamLockedFromSource).toBe(true);
    }

    // Tháng 12/2026 cũng có chuyến chuyển xuống
    const decXay = xayEntries.filter((e) => e.date.endsWith('/12/2026'));
    expect(decXay.length).toBeGreaterThanOrEqual(4);

    // Không có dòng nào trùng hoàn toàn (date + kg) với File Lúa Khô mua ngoài
    const khoKeySet = new Set(khoEntries.map((k) => `${k.date}__${Math.round(k.weightKg)}`));
    const exactOverlap = xayEntries.filter((x) =>
      khoKeySet.has(`${x.date}__${Math.round(x.weightKg)}`)
    );
    expect(exactOverlap).toHaveLength(0);
  });

  it('parseLuaTuoiChuyenNsxEntries loại bỏ toàn bộ Mã Lô đã có trong LỨC NSX và chỉ giữ phần còn thiếu chưa ghi', () => {
    expect(fs.existsSync(pathXayNsx)).toBe(true);
    expect(fs.existsSync(pathTuoi)).toBe(true);

    const wbXay = XLSX.read(fs.readFileSync(pathXayNsx), XLSX_READ_OPTIONS);
    const wbTuoi = XLSX.read(fs.readFileSync(pathTuoi), XLSX_READ_OPTIONS);

    const allXayLots = extractXayNsxAllLotCodes(wbXay);
    const extraFromTuoi = parseLuaTuoiChuyenNsxEntries(wbTuoi, allXayLots);
    const freshTuoi = parseLuaTuoiWorkbook(wbTuoi);

    expect(allXayLots.size).toBeGreaterThan(50);
    expect(freshTuoi.length).toBeGreaterThan(50);

    // Bảo đảm không có bất kỳ Mã Lô nào của extraFromTuoi bị trùng với LỨC NSX
    for (const item of extraFromTuoi) {
      expect(item.entryOrigin).toBe('TUOI_CHUYEN_NSX');
      expect(item.source).toBe('LUA_KHO');
      expect(item.unitPriceLuaKho).toBe(20000);
      for (const code of item.lotCodes || []) {
        expect(allXayLots.has(code)).toBe(false);
      }
      if (item.weightKg === 0) {
        expect(item.note).toContain('Chưa có SL lúa khô sau sấy');
      }
    }

    // Nếu không truyền allXayLots, số lượng dòng chuyển từ Lúa Tươi nhiều hơn rõ rệt -> chứng minh bước dedup đã hoạt động thực sự
    const withoutDedup = parseLuaTuoiChuyenNsxEntries(wbTuoi);
    expect(withoutDedup.length).toBeGreaterThan(extraFromTuoi.length);
  });

  it('loại trừ an toàn file 1. FILE XAY_LUC 1 2_ 2026.xlsx (không đọc LỨC 1/2 vào lương NSX TM)', async () => {
    const pathLuc12 = path.join(process.cwd(), '1. FILE XAY_LUC 1 2_ 2026.xlsx');
    expect(fs.existsSync(pathLuc12)).toBe(true);

    const bufLuc12 = fs.readFileSync(pathLuc12);
    const wbLuc12 = XLSX.read(bufLuc12, XLSX_READ_OPTIONS);
    expect(parseXayNsxLuaKhoWorkbook(wbLuc12)).toHaveLength(0);

    const { POST: parsePost } = await import('@/app/api/rice-payroll/nsx-tm-parse/route');
    const cookieHeader = `${SESSION_COOKIE_NAME}=${signSessionToken('payroll')}`;
    const form = new FormData();
    form.append(
      'fileXayNsx',
      new File([new Uint8Array(bufLuc12)], '1. FILE XAY_LUC 1 2_ 2026.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    );
    const res = await parsePost(
      new NextRequest('http://localhost:3000/api/rice-payroll/nsx-tm-parse', {
        method: 'POST',
        headers: { Cookie: cookieHeader },
        body: form,
      })
    );
    expect(res.status).toBe(400);
  });
});

describe('Cô lập đơn giá, Deduplicate khi upload từng file & Tích hợp API Route', () => {
  it('chỉnh Giá Xe/Ghe Lúa Tươi & Giá Trấu Ghe không làm đổi giá các dòng chuyển lúa khô CS1/CS2 & nhập tay', () => {
    const manualKhoEntry: NSXTMEntry = {
      id: 'manual-kho-chuyen-1',
      source: 'LUA_KHO',
      entryOrigin: 'MANUAL',
      sourceFacility: 'CƠ SỞ I',
      isManual: true,
      date: '15/12/2026',
      team: 'ĐỨC',
      customerName: 'ĐẠT + DIỄM',
      riceType: 'ST25',
      vehicleName: 'NGUYÊN NGUYÊN 04',
      vehicleType: 'GHE',
      jobDescription: 'Nhập ghe NGUYÊN NGUYÊN 04 lúa khô ST25 của ĐẠT + DIỄM',
      weightKg: 82450,
      roundedTons: 82,
      unitPriceLuaKho: 20000,
      thanhTienSay: 0,
      thanhTienLuaKho: 1640000,
      tongThanhTien: 1640000,
    };

    const xayEntry: NSXTMEntry = {
      id: 'xay-nsx-1',
      source: 'LUA_KHO',
      entryOrigin: 'FILE_XAY_NSX',
      sourceFacility: 'CƠ SỞ II',
      lotCodes: ['CS2-101'],
      teamLockedFromSource: true,
      date: '16/12/2026',
      team: 'QUÝ',
      customerName: 'LÊ VĂN A',
      riceType: 'OM18',
      vehicleName: '62H-00999',
      vehicleType: 'XE',
      jobDescription: 'Nhập 1 xe 62H-00999 lúa khô OM18 của LÊ VĂN A',
      weightKg: 35000,
      roundedTons: 35,
      unitPriceLuaKho: 20000,
      thanhTienSay: 0,
      thanhTienLuaKho: 700000,
      tongThanhTien: 700000,
    };

    expect(isLuaTuoiSayEntry(manualKhoEntry)).toBe(false);
    expect(isLuaTuoiSayEntry(xayEntry)).toBe(false);
    expect(isTrauGheEntry(manualKhoEntry)).toBe(false);
    expect(isTrauGheEntry(xayEntry)).toBe(false);

    const afterSayPrice = applySayUnitPricesToEntries([manualKhoEntry, xayEntry], 32000, 19500);
    expect(afterSayPrice[0]).toBe(manualKhoEntry);
    expect(afterSayPrice[1]).toBe(xayEntry);

    const afterTrauPrice = applyTrauGheUnitPriceToEntries(afterSayPrice, 14000);
    expect(afterTrauPrice[0]).toBe(manualKhoEntry);
    expect(afterTrauPrice[1]).toBe(xayEntry);
  });

  it('POST /api/rice-payroll/nsx-tm-parse xử lý fileXayNsx + fileTuoi, dedup qua existingXayLotCodes, và export ra đúng cột Lúa Khô 20.000', async () => {
    // Tạo File Lúa Tươi giả lập gồm: 1 mẻ sấy tại NSX TM + 2 mẻ sấy tại CS1/CS2 có NGÀY XAY Ở NSX
    const tuoiHeader = new Array(36).fill('');
    tuoiHeader[3] = 'KHÁCH HÀNG';
    tuoiHeader[4] = 'PHƯƠNG TIỆN';
    tuoiHeader[5] = 'LOẠI LÚA';
    tuoiHeader[6] = 'MÃ LÔ';
    tuoiHeader[24] = 'NGÀY NHẬP SẤY';
    tuoiHeader[25] = 'ĐỊA ĐIỂM SẤY';
    tuoiHeader[27] = 'CÂN NHẬP SẤY (KG)';
    tuoiHeader[30] = 'NGÀY XUỐNG LÚA KHÔ';
    tuoiHeader[31] = 'SỐ LIỆU LÚA KHÔ SAU SẤY';
    tuoiHeader[32] = 'PHƯƠNG TIỆN CHỞ LÚA KHÔ';
    tuoiHeader[35] = 'NGÀY XAY Ở NSX';

    const rTuoiNsx = new Array(36).fill('');
    rTuoiNsx[3] = 'KHÁCH NSX';
    rTuoiNsx[4] = 'NN15';
    rTuoiNsx[5] = 'OM18';
    rTuoiNsx[6] = 'NSX-01';
    rTuoiNsx[24] = '10/12/2026';
    rTuoiNsx[25] = 'NSX TM';
    rTuoiNsx[27] = 50000;

    const rTuoiCs1Matched = new Array(36).fill('');
    rTuoiCs1Matched[3] = 'KHÁCH CS1 TRÙNG';
    rTuoiCs1Matched[4] = 'XE 62H';
    rTuoiCs1Matched[5] = 'ST25';
    rTuoiCs1Matched[6] = 'LOT-DUP-01';
    rTuoiCs1Matched[24] = '08/12/2026';
    rTuoiCs1Matched[25] = 'CƠ SỞ I';
    rTuoiCs1Matched[27] = 40000;
    rTuoiCs1Matched[30] = '11/12/2026';
    rTuoiCs1Matched[31] = 33000;
    rTuoiCs1Matched[32] = 'GHE NN04';
    rTuoiCs1Matched[35] = '12/12/2026';

    const rTuoiCs2Extra = new Array(36).fill('');
    rTuoiCs2Extra[3] = 'KHÁCH CS2 THIẾU';
    rTuoiCs2Extra[4] = 'XE 66C';
    rTuoiCs2Extra[5] = 'NẾP';
    rTuoiCs2Extra[6] = 'LOT-EXTRA-02';
    rTuoiCs2Extra[24] = '09/12/2026';
    rTuoiCs2Extra[25] = 'CƠ SỞ II';
    rTuoiCs2Extra[27] = 30000;
    rTuoiCs2Extra[30] = '13/12/2026';
    rTuoiCs2Extra[31] = 24800;
    rTuoiCs2Extra[32] = 'GHE 99';
    rTuoiCs2Extra[35] = '14/12/2026';

    const bufTuoi = buildSyntheticWorkbookBuffer({
      'LUA TUOI (2)': [['BẢNG THEO DÕI LÚA TƯƠI'], ['2026'], tuoiHeader, rTuoiNsx, rTuoiCs1Matched, rTuoiCs2Extra],
    });

    // Tạo File Xay NSX giả lập gồm dòng LỨC NSX chứa LOT-DUP-01 (Đội QUÝ)
    const xayHeader = new Array(26).fill('');
    xayHeader[1] = 'Ngày Tháng';
    xayHeader[3] = 'Đội nhập lúa khô';
    xayHeader[5] = 'Tên Phương Tiện';
    xayHeader[6] = 'Đi\u00ea\u0309m S\u00e2\u0301y';
    xayHeader[8] = 'Mã Hiệu (Cò)';
    xayHeader[9] = 'Loại Lúa';
    xayHeader[10] = 'Mã Lô';
    xayHeader[12] = 'Lúa Khô Bồn (kg)';
    xayHeader[13] = 'Lúa Khô Ghe (kg)';
    xayHeader[14] = 'Tổng Lúa Khô (kg)';
    xayHeader[25] = 'Ngày Xay';

    const xayRowCs1 = new Array(26).fill('');
    xayRowCs1[1] = '12/12/2026';
    xayRowCs1[3] = 'QUÝ';
    xayRowCs1[5] = 'NGUYÊN NGUYÊN 04';
    xayRowCs1[6] = 'CƠ SỞ I';
    xayRowCs1[8] = 'ANH A';
    xayRowCs1[9] = 'ST25';
    xayRowCs1[10] = 'LOT-DUP-01';
    xayRowCs1[13] = 33400; // Cố ý để Tổng LK trống, đọc fallback từ Lúa Khô Ghe
    xayRowCs1[25] = '12/12/2026';

    const xayRowNsx = new Array(26).fill('');
    xayRowNsx[1] = '12/12/2026';
    xayRowNsx[3] = 'ĐỨC';
    xayRowNsx[5] = 'NN15';
    xayRowNsx[6] = 'NSX TM';
    xayRowNsx[8] = 'KHÁCH NSX';
    xayRowNsx[9] = 'OM18';
    xayRowNsx[10] = 'NSX-01';
    xayRowNsx[14] = 42000;

    const bufXay = buildSyntheticWorkbookBuffer({
      'LỨC NSX': [[], [], [], xayHeader, xayRowCs1, xayRowNsx],
    });

    const { POST: parsePost } = await import('@/app/api/rice-payroll/nsx-tm-parse/route');
    const cookieHeader = `${SESSION_COOKIE_NAME}=${signSessionToken('payroll')}`;

    const formData = new FormData();
    formData.append(
      'fileTuoi',
      new File([new Uint8Array(bufTuoi)], 'tuoi.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    );
    formData.append(
      'fileXayNsx',
      new File([new Uint8Array(bufXay)], 'xay-nsx.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    );

    const parseReq = new NextRequest('http://localhost:3000/api/rice-payroll/nsx-tm-parse', {
      method: 'POST',
      headers: { Cookie: cookieHeader },
      body: formData,
    });

    const parseRes = await parsePost(parseReq);
    expect(parseRes.status).toBe(200);
    const parsedJson = await parseRes.json();
    const entries: NSXTMEntry[] = parsedJson.entries;

    // Gồm đúng 3 dòng: 1 FILE_TUOI (NSX TM), 1 FILE_XAY_NSX (LOT-DUP-01), 1 TUOI_CHUYEN_NSX (LOT-EXTRA-02)
    expect(entries).toHaveLength(3);

    const xayItem = entries.find((e) => e.entryOrigin === 'FILE_XAY_NSX')!;
    expect(xayItem.team).toBe('QUÝ');
    expect(xayItem.teamLockedFromSource).toBe(true);
    expect(xayItem.weightKg).toBe(33400);
    expect(xayItem.roundedTons).toBe(33);
    expect(xayItem.tongThanhTien).toBe(33 * 20000);
    expect(xayItem.lotCodes).toEqual(['LOT-DUP-01']);

    const extraItem = entries.find((e) => e.entryOrigin === 'TUOI_CHUYEN_NSX')!;
    expect(extraItem.lotCodes).toEqual(['LOT-EXTRA-02']);
    expect(extraItem.roundedTons).toBe(25); // 24800kg -> 25 tấn
    expect(extraItem.tongThanhTien).toBe(25 * 20000);

    // Kiểm tra lại hàm dedup khi người dùng tải File Xay NSX sau khi đã có sẵn TUOI_CHUYEN_NSX trên client
    const simulatedManualPlusExtra = dedupDryTransferEntries(
      [...entries, { ...extraItem, id: 'dup-check', lotCodes: ['LOT-DUP-01'] }],
      new Set(['LOT-DUP-01'])
    );
    expect(simulatedManualPlusExtra.some((e) => e.id === 'dup-check')).toBe(false);

    // Re-upload riêng fileTuoi nhưng gửi existingXayLotCodes -> LOT-DUP-01 vẫn bị loại
    const tuoiOnlyForm = new FormData();
    tuoiOnlyForm.append(
      'fileTuoi',
      new File([new Uint8Array(bufTuoi)], 'tuoi.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    );
    tuoiOnlyForm.append('existingXayLotCodes', JSON.stringify(parsedJson.xayLotCodes));
    const reuploadRes = await parsePost(
      new NextRequest('http://localhost:3000/api/rice-payroll/nsx-tm-parse', {
        method: 'POST',
        headers: { Cookie: cookieHeader },
        body: tuoiOnlyForm,
      })
    );
    expect(reuploadRes.status).toBe(200);
    const reuploadJson = await reuploadRes.json();
    const reuploadLots = (reuploadJson.entries as NSXTMEntry[])
      .filter((e) => e.entryOrigin === 'TUOI_CHUYEN_NSX')
      .flatMap((e) => e.lotCodes || []);
    expect(reuploadLots).toEqual(['LOT-EXTRA-02']);

    // Xuất Excel Đội Quý kiểm tra dòng FILE_XAY_NSX vào đúng cột Lúa Khô 20.000
    const { POST: exportPost } = await import('@/app/api/rice-payroll/nsx-tm-export/route');
    const exportRes = await exportPost(
      new NextRequest('http://localhost:3000/api/rice-payroll/nsx-tm-export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
        body: JSON.stringify({
          month: 12,
          year: 2026,
          targetTeam: 'QUÝ',
          entries,
        }),
      })
    );
    expect(exportRes.status).toBe(200);
    const wbOut = XLSX.read(Buffer.from(await exportRes.arrayBuffer()), { type: 'buffer' });
    const wsQuy = wbOut.Sheets['QUÝ'];
    expect(wsQuy).toBeDefined();
    expect(wsQuy['K8']?.v).toBe(20000);
    expect(wsQuy['L8']?.v).toBe(660000);
  });
});
