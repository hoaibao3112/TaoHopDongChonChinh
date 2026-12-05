import * as XLSX from 'xlsx';
import {
  findCol,
  findHeaderRowIndex,
  normalizeAsciiHeader,
  normalizeHeader,
  normalizeText,
  normalizeVarietyName,
  parseExcelDateInfo,
  toNumber,
} from '@/lib/rice-stats/excel-utils';
import { RiceQueryRow } from './types';

function isNonDataSummaryRow(row: unknown[], dateIdx: number, weightIdx: number, supplierIdx: number): boolean {
  const dateInfo = parseExcelDateInfo(row[dateIdx]);
  const weight = toNumber(row[weightIdx]);
  const supplier = normalizeText(row[supplierIdx]).toUpperCase();
  if (!dateInfo && weight <= 0) return true;
  if (supplier.includes('TỔNG CỘNG') || supplier.includes('TONG CONG')) return true;
  return !dateInfo;
}

function normalizeVarietyTag(raw: unknown): string {
  const base = normalizeVarietyName(raw);
  const ascii = normalizeAsciiHeader(raw).toUpperCase();
  if (ascii.includes('DAI THOM') || ascii.includes('DT8')) return 'ĐT8';
  if (ascii.includes('5451')) return '5451';
  if (ascii.includes('NEP')) return 'NẾP';
  return base;
}

function computeIsUnpaid(nganHang: string): boolean {
  const upper = nganHang.toUpperCase();
  const ascii = normalizeAsciiHeader(nganHang).toUpperCase();
  if (!upper) return true;
  if (
    ascii.includes('CHUA TT') ||
    ascii.includes('CHUA THANH TOAN') ||
    ascii.includes('CHO TT')
  ) {
    return true;
  }
  return false;
}

/**
 * Đọc toàn bộ dòng dữ liệu thật từ File Lúa Tươi (sheet LUA TUOI (2) hoặc sheet đầu tiên khớp tiêu đề).
 */
export function parseFreshRiceWorkbook(buffer: ArrayBuffer | Buffer): {
  rows: RiceQueryRow[];
  latestDate: string;
} {
  const wb = XLSX.read(buffer, { type: buffer instanceof Buffer ? 'buffer' : 'array' });
  const sheetName =
    wb.SheetNames.find((s) => normalizeHeader(s).includes('LUA TUOI (2)')) ||
    wb.SheetNames.find((s) => normalizeHeader(s).includes('LUA TUOI')) ||
    wb.SheetNames[0];

  if (!sheetName) return { rows: [], latestDate: '' };

  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
    header: 1,
    defval: '',
  });

  const headerIdx = findHeaderRowIndex(rawRows, ['NGÀY CÂN', 'KHÁCH HÀNG']);
  if (headerIdx === -1) return { rows: [], latestDate: '' };

  const headers = (rawRows[headerIdx] || []).map(normalizeHeader);
  const cContract = findCol(headers, ['SỐ HĐ', 'HĐ'], 0);
  const cDate = findCol(headers, ['NGÀY CÂN'], 1);
  const cBuyer = findCol(headers, ['NHÂN VIÊN THU MUA'], 2);
  const cSupplier = findCol(headers, ['KHÁCH HÀNG'], 3);
  const cVehicle = findCol(headers, ['PHƯƠNG TIỆN'], 4);
  const cVariety = findCol(headers, ['LOẠI LÚA'], 5);
  const cLot = findCol(headers, ['MÃ LÔ'], 6);
  const cWeight = findCol(headers, ['SỐ LƯỢNG (KG)'], 7);
  const cPrice = findCol(headers, ['GIÁ HẾT PHÍ'], 8);
  const cAmount = findCol(headers, ['THÀNH TIỀN LỌT LÒNG'], 10);
  const cDeposit = findCol(headers, ['TRỪ CỌC'], 11);
  const cAdvance = findCol(headers, ['TẠM ỨNG'], 12);
  const cPayable = findCol(headers, ['THANH TOÁN (VNĐ)', 'THANH TOÁN'], 13);
  const cBank = findCol(headers, ['NGÂN HÀNG'], 14);
  const cPayDate = findCol(headers, ['NGÀY THANH TOÁN'], 15);
  const cDryDate = findCol(headers, ['NGÀY NHẬP SẤY'], 24);
  const cFacility = findCol(headers, ['ĐỊA ĐIỂM SẤY'], 25);
  const cScaleNote = findCol(headers, ['GHI CHÚ CÂN NHẬP', 'TÌNH TRẠNG CÂN'], 26);
  const cScaleInput = findCol(headers, ['CÂN NHẬP SẤY'], 27);
  const cLossKg = findCol(headers, ['HAO HỤT (KG)'], 28);
  const cLossPct = findCol(headers, ['HAO HỤT (%)'], 29);
  const cDryOutDate = findCol(headers, ['NGÀY XUỐNG LÚA KHÔ'], 30);
  const cDryOutKg = findCol(headers, ['SỐ LIỆU LÚA KHÔ SAU SẤY'], 31);
  const cMay1 = findCol(headers, ['NGÀY XAY MÁY 1'], 33);
  const cMay2 = findCol(headers, ['NGÀY XAY MÁY 2'], 34);
  const cNsx = findCol(headers, ['NGÀY XAY Ở NSX'], 35);
  const cRegion = findCol(headers, ['ĐỊA ĐIỂM CÂN'], 40);
  const cTeam = findCol(headers, ['ĐỘI NHẬP CTY', 'ĐỘI NHẬP'], 41);
  const cNote = findCol(headers, ['GHI CHÚ'], 42);

  const result: RiceQueryRow[] = [];
  let latestTs = 0;
  let latestDate = '';

  for (let i = headerIdx + 1; i < rawRows.length; i++) {
    const r = rawRows[i] || [];
    if (isNonDataSummaryRow(r, cDate, cWeight, cSupplier)) continue;

    const dateInfo = parseExcelDateInfo(r[cDate]);
    if (!dateInfo) continue;

    const soLuongKg = Math.round(toNumber(r[cWeight]));
    if (soLuongKg <= 0) continue;

    if (dateInfo.timestamp > latestTs) {
      latestTs = dateInfo.timestamp;
      latestDate = dateInfo.dateStr;
    }

    const dryDateInfo = parseExcelDateInfo(r[cDryDate]);
    const payDateInfo = parseExcelDateInfo(r[cPayDate]);
    const m1 = parseExcelDateInfo(r[cMay1]);
    const m2 = parseExcelDateInfo(r[cMay2]);
    const nsx = parseExcelDateInfo(r[cNsx]);
    const milledDate = nsx?.dateStr || m1?.dateStr || m2?.dateStr || '';

    const tinhTrangCan = normalizeText(r[cScaleNote]).toUpperCase();
    const tinhTrangAscii = normalizeAsciiHeader(tinhTrangCan).toUpperCase();
    const canNhapSayKg = Math.round(toNumber(r[cScaleInput]));
    const nganHang = normalizeText(r[cBank]).toUpperCase() || 'CHƯA TT';
    const donGia = toNumber(r[cPrice]);
    const thanhTien = toNumber(r[cAmount]) || (donGia > 0 ? Math.round(soLuongKg * donGia) : 0);
    const truCoc = toNumber(r[cDeposit]);
    const tamUng = toNumber(r[cAdvance]);
    const thanhToan = toNumber(r[cPayable]) || Math.max(0, thanhTien - truCoc - tamUng);
    const luaKhoSauSayKg = Math.round(toNumber(r[cDryOutKg]));
    const dryOutDate = parseExcelDateInfo(r[cDryOutDate])?.dateStr || normalizeText(r[cDryOutDate]);
    const lossKgRaw = canNhapSayKg > 0 && luaKhoSauSayKg > 0 ? toNumber(r[cLossKg]) : 0;
    const lossPctRaw = canNhapSayKg > 0 && luaKhoSauSayKg > 0 ? toNumber(r[cLossPct]) * 100 : 0;

    const isExplicitNoWeigh = tinhTrangAscii.includes('KHONG CAN');
    const isWaitingIntakeDrying = tinhTrangAscii.includes('CHO NHAP');
    const isNotWeighedDrying =
      (canNhapSayKg <= 0 && !isExplicitNoWeigh) || isWaitingIntakeDrying;

    const loaiLua = normalizeText(r[cVariety]).toUpperCase();
    const ghiChuParts = [tinhTrangCan, dryOutDate ? `Xuống khô: ${dryOutDate}` : '', normalizeText(r[cNote])]
      .filter(Boolean);

    result.push({
      id: `fresh-${i + 1}`,
      source: 'fresh',
      rowNumber: i + 1,
      soHd: normalizeText(r[cContract]),
      ngayCan: dateInfo.dateStr,
      dateTs: dateInfo.timestamp,
      monthKey: dateInfo.monthKey,
      nhanVienThuMua: normalizeText(r[cBuyer]).toUpperCase(),
      nhaCungCap: normalizeText(r[cSupplier]).toUpperCase(),
      phuongTien: normalizeText(r[cVehicle]).toUpperCase(),
      loaiLua,
      loaiLuaChuan: normalizeVarietyTag(loaiLua),
      maLo: normalizeText(r[cLot]).toUpperCase(),
      soLuongKg,
      donGia,
      thanhTien,
      truCoc,
      tamUng,
      thanhToan,
      nganHang,
      ngayThanhToan: payDateInfo?.dateStr || normalizeText(r[cPayDate]),
      ngayNhap: dryDateInfo?.dateStr || normalizeText(r[cDryDate]),
      noiNhapHoacKho: normalizeText(r[cFacility]).toUpperCase(),
      trangThai: tinhTrangCan || (canNhapSayKg > 0 ? 'ĐÃ CÂN SẤY' : 'CHƯA CÂN NHẬP SẤY'),
      canThucTeKg: canNhapSayKg,
      haoHutKg: Math.round(lossKgRaw),
      haoHutPct: Number(lossPctRaw.toFixed(2)),
      luaKhoSauSayKg,
      ngayXay: milledDate,
      diaDiemCan: normalizeText(r[cRegion]).toUpperCase(),
      doiNhapCty: normalizeText(r[cTeam]).toUpperCase(),
      ghiChu: ghiChuParts.join(' · '),
      isNotWeighedDrying,
      isWaitingIntakeDrying,
      isPtNotArrived: false,
      isWaitingNsx: false,
      isNotWeighedWarehouse: false,
      isUnpaid: computeIsUnpaid(nganHang),
      isMilled: Boolean(milledDate),
    });
  }

  return { rows: result, latestDate };
}

/**
 * Đọc toàn bộ dòng dữ liệu thật từ File Lúa Khô (sheet LUA KHÔ 2026 hoặc sheet đầu tiên khớp tiêu đề).
 */
export function parseDryRiceWorkbook(buffer: ArrayBuffer | Buffer): {
  rows: RiceQueryRow[];
  latestDate: string;
} {
  const wb = XLSX.read(buffer, { type: buffer instanceof Buffer ? 'buffer' : 'array' });
  const sheetName =
    wb.SheetNames.find((s) => normalizeHeader(s).includes('LUA KHÔ') || normalizeHeader(s).includes('LUA KHO')) ||
    wb.SheetNames[0];

  if (!sheetName) return { rows: [], latestDate: '' };

  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
    header: 1,
    defval: '',
  });

  let headerIdx = findHeaderRowIndex(rawRows, ['NHÀ CUNG CẤP', 'MÃ LÔ']);
  if (headerIdx === -1) headerIdx = findHeaderRowIndex(rawRows, ['KHÁCH HÀNG', 'MÃ LÔ']);
  if (headerIdx === -1) return { rows: [], latestDate: '' };

  const headers = (rawRows[headerIdx] || []).map(normalizeHeader);
  const cContract = findCol(headers, ['HĐ'], 0);
  const cDate = findCol(headers, ['NGÀY CÂN'], 1);
  const cBuyer = findCol(headers, ['NHÂN VIÊN THU MUA'], 2);
  const cSupplier = findCol(headers, ['NHÀ CUNG CẤP', 'KHÁCH HÀNG'], 3);
  const cVehicle = findCol(headers, ['PHƯƠNG TIỆN'], 4);
  const cVariety = findCol(headers, ['LOẠI LÚA'], 5);
  const cLot = findCol(headers, ['MÃ LÔ'], 6);
  const cWeight = findCol(headers, ['SỐ LƯỢNG'], 7);
  const cPrice = findCol(headers, ['GIÁ LÚA'], 8);
  const cAmount = findCol(headers, ['THÀNH TIỀN LÚA'], 9);
  const cAdvance = findCol(headers, ['TẠM ỨNG'], 10);
  const cDeposit = findCol(headers, ['TRỪ CỌC'], 11);
  const cPayable = findCol(headers, ['THANH TOÁN'], 12);
  const cBank = findCol(headers, ['NGÂN HÀNG'], 13);
  const cPayDate = findCol(headers, ['NGÀY THANH TOÁN'], 14);
  const cMillDate = findCol(headers, ['NGÀY XAY'], 19);
  const cRegion = findCol(headers, ['ĐỊA ĐIỂM CÂN'], 23);
  const cNhapCty = findCol(headers, ['NHẬP CTY'], 28);
  const cNhapNsx = findCol(headers, ['NHẬP NSX'], 29);
  const cCanCtyNsx = findCol(headers, ['CÂN CTY'], 30);
  const cHaoHut = findCol(headers, ['HAO HỤT LÚA KHÔ'], 31);
  const cTeam = findCol(headers, ['ĐỘI NHẬP'], 32);
  const cNote = findCol(headers, ['GHI CHÚ'], 33);

  const result: RiceQueryRow[] = [];
  let latestTs = 0;
  let latestDate = '';

  for (let i = headerIdx + 1; i < rawRows.length; i++) {
    const r = rawRows[i] || [];
    if (isNonDataSummaryRow(r, cDate, cWeight, cSupplier)) continue;

    const dateInfo = parseExcelDateInfo(r[cDate]);
    if (!dateInfo) continue;

    const soLuongKg = Math.round(toNumber(r[cWeight]));
    if (soLuongKg <= 0) continue;

    if (dateInfo.timestamp > latestTs) {
      latestTs = dateInfo.timestamp;
      latestDate = dateInfo.dateStr;
    }

    const payDateInfo = parseExcelDateInfo(r[cPayDate]);
    const millDateInfo = parseExcelDateInfo(r[cMillDate]);
    const nhapCtyRaw = normalizeText(r[cNhapCty]).toUpperCase();
    const nhapNsxRaw = normalizeText(r[cNhapNsx]).toUpperCase();
    const nhapCtyAscii = normalizeAsciiHeader(nhapCtyRaw).toUpperCase();
    const nhapNsxAscii = normalizeAsciiHeader(nhapNsxRaw).toUpperCase();

    const nhapCtyDate = parseExcelDateInfo(r[cNhapCty])?.dateStr;
    const nhapNsxDate = parseExcelDateInfo(r[cNhapNsx])?.dateStr;

    const canCtyNsxKg = Math.round(toNumber(r[cCanCtyNsx]));
    const nganHang = normalizeText(r[cBank]).toUpperCase() || 'CHƯA TT';
    const donGia = toNumber(r[cPrice]);
    const thanhTien = toNumber(r[cAmount]) || (donGia > 0 ? Math.round(soLuongKg * donGia) : 0);
    const truCoc = toNumber(r[cDeposit]);
    const tamUng = toNumber(r[cAdvance]);
    const thanhToan = toNumber(r[cPayable]) || Math.max(0, thanhTien - truCoc - tamUng);
    const haoHutKg = canCtyNsxKg > 0 ? Math.round(toNumber(r[cHaoHut])) : 0;
    const haoHutPct = canCtyNsxKg > 0 && soLuongKg > 0 ? Number(((haoHutKg / soLuongKg) * 100).toFixed(2)) : 0;

    const isPtNotArrived =
      nhapCtyAscii.includes('CHUA VE') ||
      nhapNsxAscii.includes('CHUA VE') ||
      (nhapCtyAscii.includes('CHO TT') && canCtyNsxKg <= 0);
    const isWaitingNsx = nhapNsxAscii.includes('CHO NHAP') || nhapCtyAscii.includes('CHO NHAP');
    const isNotWeighedWarehouse = canCtyNsxKg <= 0;

    const noiNhap = nhapNsxDate || isWaitingNsx ? 'NSX TM' : nhapCtyDate || isPtNotArrived ? 'CTY' : '';
    const trangThai = [nhapCtyRaw && !nhapCtyDate ? nhapCtyRaw : '', nhapNsxRaw && !nhapNsxDate ? nhapNsxRaw : '']
      .filter(Boolean)
      .join(' / ') || (canCtyNsxKg > 0 ? 'ĐÃ CÂN KHO' : 'CHƯA CÂN KHO');

    const loaiLua = normalizeText(r[cVariety]).toUpperCase();

    result.push({
      id: `dry-${i + 1}`,
      source: 'dry',
      rowNumber: i + 1,
      soHd: normalizeText(r[cContract]),
      ngayCan: dateInfo.dateStr,
      dateTs: dateInfo.timestamp,
      monthKey: dateInfo.monthKey,
      nhanVienThuMua: normalizeText(r[cBuyer]).toUpperCase(),
      nhaCungCap: normalizeText(r[cSupplier]).toUpperCase(),
      phuongTien: normalizeText(r[cVehicle]).toUpperCase(),
      loaiLua,
      loaiLuaChuan: normalizeVarietyTag(loaiLua),
      maLo: normalizeText(r[cLot]).toUpperCase(),
      soLuongKg,
      donGia,
      thanhTien,
      truCoc,
      tamUng,
      thanhToan,
      nganHang,
      ngayThanhToan: payDateInfo?.dateStr || normalizeText(r[cPayDate]),
      ngayNhap: nhapNsxDate || nhapCtyDate || '',
      noiNhapHoacKho: noiNhap,
      trangThai,
      canThucTeKg: canCtyNsxKg,
      haoHutKg,
      haoHutPct,
      luaKhoSauSayKg: 0,
      ngayXay: millDateInfo?.dateStr || normalizeText(r[cMillDate]),
      diaDiemCan: normalizeText(r[cRegion]).toUpperCase(),
      doiNhapCty: normalizeText(r[cTeam]).toUpperCase(),
      ghiChu: normalizeText(r[cNote]),
      isNotWeighedDrying: false,
      isWaitingIntakeDrying: false,
      isPtNotArrived,
      isWaitingNsx,
      isNotWeighedWarehouse,
      isUnpaid: computeIsUnpaid(nganHang),
      isMilled: Boolean(millDateInfo || normalizeText(r[cMillDate])),
    });
  }

  return { rows: result, latestDate };
}
