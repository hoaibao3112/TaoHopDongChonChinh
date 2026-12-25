import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { NextRequest } from 'next/server';
import {
  buildDailyHuskExportReport,
  buildStandaloneHuskReportHtml,
  classifyHuskTeam,
  getAvailableHuskReportDates,
  HuskShipmentRow,
  isCoSoRow,
  isOutsideContractRow,
  parseXuatTrauCtyFromBuffer,
} from '@/lib/nhap-trau/dailyExportReport';
import { proxy } from '@/proxy';
import { signSessionToken, SESSION_COOKIE_NAME } from '@/lib/auth';

describe('Báo Cáo Xuất Trấu Ngày (dailyExportReport)', () => {
  it('Khớp 100% từng dòng và từng kg với báo cáo mẫu ngày 22/12/2026 trên file thật 01. FILE BAO CAO TRAU.xlsx', () => {
    const filePath = path.resolve(process.cwd(), '01. FILE BAO CAO TRAU.xlsx');
    if (!fs.existsSync(filePath)) return;

    const buf = fs.readFileSync(filePath);
    const { sheetName, rows } = parseXuatTrauCtyFromBuffer(buf);
    expect(sheetName).toBe('Xuat Trấu Cty');
    expect(rows.length).toBeGreaterThan(2500);

    const report = buildDailyHuskExportReport(rows, '2026-12-22');

    expect(report.dateDisplay).toBe('22/12/2026');
    expect(report.totalKg).toBe(118673);
    expect(report.hdKg).toBe(97190);
    expect(report.hdXnkKg).toBe(75800);
    expect(report.hdNsxKg).toBe(21390);
    expect(report.csKg).toBe(21483);
    expect(report.csGheCount).toBe(2);
    expect(report.csCustomerCount).toBe(1);
    expect(report.outsideHdKg).toBe(0);
    expect(report.outsideXeCount).toBe(0);
    expect(report.outsideGheCount).toBe(0);
    expect(report.xeCount).toBe(14);
    expect(report.xeXnkCount).toBe(11);
    expect(report.xeNsxCount).toBe(3);
    expect(report.gheCount).toBe(2);
    expect(report.gheXnkCount).toBe(2);
    expect(report.gheNsxCount).toBe(0);
    expect(report.warnings).toHaveLength(0);

    const expectedLines = [
      'Dạ em gửi báo cáo xuất trấu ngày 22/12/2026',
      'Tổng lượng: 118.673 kg',
      'Xuất HĐ: 97.190 kg',
      'Xuất Cơ sở: 21.483 kg',
      'Xuất Ngoài HĐ: Không xuất',
      '1_Xuất xe: 97.190 kg (14 xe)',
      '    + XNK: 75.800 kg (11 xe)',
      '    + NSX: 21.390 kg (03 xe)',
      '2_Xuất ghe: 21.483 kg (02 ghe)_XNK',
      '* Trong đó:',
      '    1_Trang Bến Tre: 19.350 kg (03 xe)',
      '    2_Chị 7: 6.610 kg (01 xe)',
      '    3_Cô Liễu: 36.990 kg (05 xe)',
      '    4_Trâm Anh: 7.060 kg (01 xe)',
      '    5_Phan Tiến: 13.540 kg (02 xe)',
      '    6_Nam HH: 13.640 kg (02 xe)',
      '    7_Ông 5: 21.483 kg (02 ghe)',
    ];
    expect(report.plainText).toBe(expectedLines.join('\n'));

    // Kiểm tra màu sắc và định dạng in đậm HTML/PNG đúng như ảnh mẫu Zalo
    expect(report.styledLines[0].segments).toEqual([
      { text: 'Dạ em gửi báo cáo xuất trấu ngày 22/12/2026', color: 'red', bold: true },
    ]);
    const inWhichStyled = report.styledLines.find((l) => l.segments[0]?.text === '* Trong đó:');
    expect(inWhichStyled?.segments).toEqual([
      { text: '* Trong đó:', color: 'dark', bold: true, italic: true, underline: true },
    ]);
    expect(report.html).toContain('color: rgb(219, 52, 46); font-weight: bold;');
    expect(report.html).toContain('<font color="#db342e"><b>Dạ em gửi báo cáo xuất trấu ngày 22/12/2026</b></font>');
    expect(report.html).toContain('<font color="#db342e"><b>Tổng lượng: </b></font>');
    expect(report.html).toContain('<font color="#db342e"><b>Xuất Ngoài HĐ: </b></font>');
    expect(report.html).toContain('<font color="#15a85f"><b>118.673 kg</b></font>');
    expect(report.html).toContain('<font color="#15a85f"><b>97.190 kg</b></font>');
    expect(report.html).toContain('<font color="#15a85f"><b>21.483 kg</b></font>');
    expect(report.html).toContain('<font color="#15a85f"><b>Không xuất</b></font>');
    expect(report.html).toContain('<font color="#0f172a"><b>1_Xuất xe: 97.190 kg (14 xe)</b></font>');
    expect(report.html).toContain('<font color="#0f172a"><b>2_Xuất ghe: 21.483 kg (02 ghe)_XNK</b></font>');
    expect(report.html).toContain('color: rgb(15, 23, 42); font-weight: bold; font-style: italic; text-decoration: underline;');
    expect(report.html).toContain('<font color="#0f172a"><b><u><i>* Trong đó:</i></u></b></font>');
    expect(report.html).toContain('&nbsp;&nbsp;&nbsp;&nbsp;+ XNK: 75.800 kg (11 xe)');
    expect(report.html).toContain('&nbsp;&nbsp;&nbsp;&nbsp;1_Trang Bến Tre: 19.350 kg (03 xe)');
  });

  it('Xử lý chính xác ngày có cả ghe XNK + ghe NSX và có dòng NGOÀI HĐ trên file thật (16/12/2026 & 20/12/2026)', () => {
    const filePath = path.resolve(process.cwd(), '01. FILE BAO CAO TRAU.xlsx');
    if (!fs.existsSync(filePath)) return;

    const { rows } = parseXuatTrauCtyFromBuffer(fs.readFileSync(filePath));

    // Ngày 16/12/2026 có ghe XNK (HẠNH), ghe NSX (ĐỘI QUÝ) và ghe NGOÀI HĐ - 1.900Đ
    const r16 = buildDailyHuskExportReport(rows, '2026-12-16');
    expect(r16.outsideHdKg).toBe(14534);
    expect(r16.outsideGheCount).toBe(1);
    expect(r16.outsideCustomerCount).toBe(1);
    expect(r16.gheXnkCount).toBe(2);
    expect(r16.gheNsxCount).toBe(1);
    expect(r16.plainText).toContain('Xuất Ngoài HĐ: 14.534 kg');
    expect(r16.plainText).toContain('2_Xuất ghe: 134.702 kg (03 ghe)');
    expect(r16.plainText).toContain('    + XNK: 49.649 kg (02 ghe)');
    expect(r16.plainText).toContain('    + NSX: 85.053 kg (01 ghe)');
    expect(r16.hdKg + r16.csKg + r16.outsideHdKg).toBe(r16.totalKg);

    // Ngày 20/12/2026 có cả xe + ghe XNK (HẠNH) và NSX (ĐỘI QUÝ)
    const r20 = buildDailyHuskExportReport(rows, '2026-12-20');
    expect(r20.totalKg).toBe(205042);
    expect(r20.hdKg).toBe(194125);
    expect(r20.csKg).toBe(10917);
    expect(r20.outsideHdKg).toBe(0);
    expect(r20.plainText).toContain('Xuất Ngoài HĐ: Không xuất');
    expect(r20.gheXnkCount).toBe(2);
    expect(r20.gheNsxCount).toBe(1);
    expect(r20.plainText).toContain('2_Xuất ghe: 133.102 kg (03 ghe)');
    expect(r20.plainText).toContain('    + XNK: 56.002 kg (02 ghe)');
    expect(r20.plainText).toContain('    + NSX: 77.100 kg (01 ghe)');
  });

  it('Phân loại đội xuất, lỗi chính tả Cơ sở, ghe chỉ có NSX, ngày trống và cảnh báo đội lạ', () => {
    expect(classifyHuskTeam('HẠNH')).toEqual({ group: 'XNK', isUnknown: false });
    expect(classifyHuskTeam('GIANG')).toEqual({ group: 'XNK', isUnknown: false });
    expect(classifyHuskTeam('ĐỘI ĐỨC (NSX)')).toEqual({ group: 'NSX', isUnknown: false });
    expect(classifyHuskTeam('ĐỘI QUÝ')).toEqual({ group: 'NSX', isUnknown: false });
    expect(classifyHuskTeam('ĐỘI MỚI')).toEqual({ group: 'XNK', isUnknown: true });

    expect(isCoSoRow('CỞ SỞ 1', 'CHƠN CHÍNH')).toBe(true);
    expect(isCoSoRow('CƠ CỞ 1', '')).toBe(true);
    expect(isOutsideContractRow('NGOÀI HĐ - 1.900Đ')).toBe(true);
    expect(isOutsideContractRow('BÁN LẺ')).toBe(true);

    const syntheticRows: HuskShipmentRow[] = [
      {
        rowNumber: 4,
        dateIso: '2026-12-25',
        dateDisplay: '25/12/2026',
        team: 'ĐỘI QUÝ (NSX)',
        vehicleName: 'GHE TUẤN',
        kgXe: 0,
        kgGhe: 40000,
        customer: 'ĐƯỢC PHƯỜNG',
        note: 'HĐ',
      },
      {
        rowNumber: 5,
        dateIso: '2026-12-25',
        dateDisplay: '25/12/2026',
        team: 'ĐỘI LẠ',
        vehicleName: 'ÔNG 5',
        kgXe: 0,
        kgGhe: 10000,
        customer: 'CHƠN CHÍNH ',
        note: 'CỞ SỞ 1',
      },
    ];

    const dates = getAvailableHuskReportDates(syntheticRows);
    expect(dates).toEqual(['2026-12-25']);

    const rep = buildDailyHuskExportReport(syntheticRows, '2026-12-25');
    expect(rep.plainText).toContain('1_Xuất xe: Không xuất');
    expect(rep.plainText).toContain('2_Xuất ghe: 50.000 kg (02 ghe)');
    expect(rep.plainText).toContain('    1_Được Phường: 40.000 kg (01 ghe)');
    expect(rep.plainText).toContain('    2_Ông 5: 10.000 kg (01 ghe)');
    expect(rep.warnings).toHaveLength(1);
    expect(rep.warnings[0]).toContain('ĐỘI LẠ');

    // Chỉ có ghe NSX
    const nsxOnly = buildDailyHuskExportReport([syntheticRows[0]], '2026-12-25');
    expect(nsxOnly.plainText).toContain('2_Xuất ghe: 40.000 kg (01 ghe)_NSX');

    // Ngày không có dữ liệu vẫn hiển thị đầy đủ 4 dòng chỉ tiêu
    const emptyDay = buildDailyHuskExportReport(syntheticRows, '2026-12-26');
    expect(emptyDay.totalKg).toBe(0);
    expect(emptyDay.plainText).toContain('Xuất HĐ: Không xuất');
    expect(emptyDay.plainText).toContain('Xuất Cơ sở: Không xuất');
    expect(emptyDay.plainText).toContain('Xuất Ngoài HĐ: Không xuất');
    expect(emptyDay.plainText).toContain('1_Xuất xe: Không xuất');
    expect(emptyDay.plainText).toContain('2_Xuất ghe: Không xuất');
  });

  it('Đọc chính xác cột Excel riêng tên "Ngoài HĐ" (kể cả ở cột mở rộng bên phải) mà không cộng trùng tổng lượng', () => {
    const header = new Array(16).fill('');
    header[0] = 'Ngày Tháng';
    header[1] = 'Đội Xuất';
    header[2] = 'Tên Phương Tiện';
    header[3] = 'Xuất Xe (kg)';
    header[4] = 'Xuất Ghe (kg)';
    header[7] = 'Khách Hàng';
    header[8] = 'Ghi Chú';
    header[14] = 'Ngoài HĐ (kg)'; // Cột O — ngoài vùng A..L cũ

    // Dòng 1: Chỉ điền vào cột Ngoài HĐ (Xuất Xe = 0, Xuất Ghe = 0) -> tự nhận Xe từ biển số
    const r1 = new Array(16).fill('');
    r1[0] = '24/12/2026';
    r1[1] = 'HẠNH';
    r1[2] = '63H-12345';
    r1[7] = 'TOÀN VINH';
    r1[14] = 12500;

    // Dòng 2: Điền cả Xuất Ghe lẫn cột Ngoài HĐ bằng nhau -> KHÔNG cộng trùng thành 60.000
    const r2 = new Array(16).fill('');
    r2[0] = '24/12/2026';
    r2[1] = 'ĐỘI QUÝ (NSX)';
    r2[2] = 'GHE CHĂNG';
    r2[4] = 30000;
    r2[7] = 'ĐƯỢC PHƯỜNG';
    r2[8] = 'HĐ';
    r2[14] = 30000;

    // Dòng 3: Tách một phần trên cùng 1 xe (Xuất Xe 10.000 trong đó 4.000 Ngoài HĐ)
    const r3 = new Array(16).fill('');
    r3[0] = '24/12/2026';
    r3[1] = 'HẠNH';
    r3[2] = '62H-99999';
    r3[3] = 10000;
    r3[7] = 'CÔ LIỄU';
    r3[8] = 'HĐ';
    r3[14] = 4000;

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([['BÁO CÁO'], [], header, r1, r2, r3]);
    XLSX.utils.book_append_sheet(wb, ws, 'Xuat Trấu Cty');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const { rows } = parseXuatTrauCtyFromBuffer(buf);
    expect(rows).toHaveLength(3);

    const report = buildDailyHuskExportReport(rows, '2026-12-24');
    expect(report.totalKg).toBe(52500); // 12500 + 30000 + 10000
    expect(report.outsideHdKg).toBe(46500); // 12500 + 30000 + 4000
    expect(report.hdKg).toBe(6000); // Phần còn lại của dòng 3
    expect(report.csKg).toBe(0);
    expect(report.hdKg + report.csKg + report.outsideHdKg).toBe(report.totalKg);
    expect(report.outsideXeCount).toBe(2);
    expect(report.outsideGheCount).toBe(1);
    expect(report.outsideCustomerCount).toBe(3);
    expect(report.plainText).toContain('Tổng lượng: 52.500 kg');
    expect(report.plainText).toContain('Xuất HĐ: 6.000 kg');
    expect(report.plainText).toContain('Xuất Cơ sở: Không xuất');
    expect(report.plainText).toContain('Xuất Ngoài HĐ: 46.500 kg');
    expect(report.plainText).toContain('1_Xuất xe: 22.500 kg (02 xe)');
    expect(report.plainText).toContain('2_Xuất ghe: 30.000 kg (01 ghe)_NSX');
  });

  it('Ném lỗi rõ ràng khi thiếu sheet Xuat Trấu Cty và escape XSS khi xuất standalone HTML', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['A']]), 'SheetKhac');
    const badBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    expect(() => parseXuatTrauCtyFromBuffer(badBuf)).toThrow(/Xuat Trấu Cty/);

    const xssReport = buildDailyHuskExportReport(
      [
        {
          rowNumber: 4,
          dateIso: '2026-12-22',
          dateDisplay: '22/12/2026',
          team: 'HẠNH',
          vehicleName: '63H-11111',
          kgXe: 5000,
          kgGhe: 0,
          customer: '<script>alert(1)</script>',
          note: 'HĐ',
        },
      ],
      '2026-12-22'
    );
    const standalone = buildStandaloneHuskReportHtml(xssReport);
    expect(standalone).toContain('<!DOCTYPE html>');
    expect(standalone).not.toContain('<script>alert(1)</script>');
    expect(standalone).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('Phân quyền proxy cho phép husk/baocao/chingoc/payroll/admin truy cập /bao-cao-xuat-trau và chặn contracts', async () => {
    const makeReq = (role: Parameters<typeof signSessionToken>[0], urlPath: string) => {
      const token = signSessionToken(role);
      return new NextRequest(`http://localhost${urlPath}`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      });
    };

    for (const allowedRole of ['husk', 'baocao', 'chingoc', 'payroll', 'admin', 'dangtai'] as const) {
      const pageRes = await proxy(makeReq(allowedRole, '/bao-cao-xuat-trau'));
      expect(pageRes.status).toBe(200);
      const apiRes = await proxy(makeReq(allowedRole, '/api/bao-cao-xuat-trau/sample'));
      expect(apiRes.status).toBe(200);
    }

    const huskDenied = await proxy(makeReq('husk', '/tao-hop-dong'));
    expect(huskDenied.status).toBe(307);
  });
});
