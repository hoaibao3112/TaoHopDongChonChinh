import { describe, it, expect } from 'vitest';
import XLSX from 'xlsx-js-style';
import sampleOctoberDataRaw from '@/lib/rice-payroll/sample-october-xuat-nsx-tm.json';
import { XuatNSXTMEntry, NSXTMUnitPrices } from '@/lib/rice-payroll/xuat-nsx-tm-types';
import { calculateXuatNSXTMTotal } from '@/lib/rice-payroll/xuat-nsx-tm-parser';

const sampleOctoberData = sampleOctoberDataRaw as XuatNSXTMEntry[];

describe('Xuất NSX TM - Kiểm tra định dạng 20 Cột chuẩn (A..T)', () => {
  it('File xuất gồm 20 cột từ A đến T khớp bảng kê + Tổng Cộng Lương + Ghi Chú', async () => {
    // Giả lập logic sinh Sheet 1 trong export route
    const customPrices: NSXTMUnitPrices = {
      priceCoTro: 17000,
      priceKhongTro: 11000,
      priceChumLua: 8500,  // test giá chỉnh
      priceChumNep: 11500, // test giá chỉnh
      priceVoBon: 3500,    // test giá chỉnh
    };

    const summary = calculateXuatNSXTMTotal(sampleOctoberData, '10/2026', 1000000);

    // Call POST function from route
    const { POST } = await import('@/app/api/rice-payroll/xuat-nsx-tm-export/route');
    const { SESSION_COOKIE_NAME, signSessionToken } = await import('@/lib/auth');
    const { NextRequest } = await import('next/server');

    const req = new NextRequest('http://localhost:3000/api/rice-payroll/xuat-nsx-tm-export', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE_NAME}=${signSessionToken('payroll')}`,
      },
      body: JSON.stringify({
        monthKey: '10/2026',
        entries: sampleOctoberData,
        summary,
        unitPrices: customPrices,
        tamUng: 1000000,
        nguoiLapBang: 'Võ Hoàng Cẩm Tiên',
        nguoiXacNhan: 'Huỳnh Anh Phát Thịnh',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const arrayBuffer = await res.arrayBuffer();
    const wb = XLSX.read(Buffer.from(arrayBuffer), { type: 'buffer', cellStyles: true });

    expect(wb.SheetNames.length).toBe(2);
    const sheet1Name = wb.SheetNames[0];
    expect(sheet1Name).toBe('BK XUẤT ĐỌI NAM-T10.2026');

    const ws1 = wb.Sheets[sheet1Name];

    // Kiểm tra hàng 3: Đúng 20 cột
    const expectedHeaders = [
      'NGÀY\r\nCÂN',                                          // A
      'KHÁCH HÀNG',                                           // B
      'LOẠI LÚA',                                             // C
      'NGÀY\r\nNHẬP SẤY',                                     // D
      'ĐỊA ĐIỂM SẤY\r\n(CƠ SỞ SẤY)',                          // E
      'CÂN NHẬP SẤY\r\n(KG)',                                 // F
      'NGÀY XUỐNG LÚA KHÔ\r\n(NHẬN XUẤT TRẢ)',                // G
      'PHƯƠNG TIỆN CHỞ LÚA KHÔ\r\n(TĂNG BO SAU SẤY)',         // H
      'SỐ LƯỢNG LÚA TƯƠI\r\n(TẤN)',                           // I
      'ĐƠN GIÁ\r\nXUẤT CÓ TRỞ\r\n(17.000Đ/Tấn)',              // J
      'THÀNH TIỀN\r\nGIÁ XUẤT\r\nCÓ TRỞ',                     // K
      'ĐƠN GIÁ\r\nXUẤT KHÔNG TRỞ\r\n(11.000Đ/Tấn)',           // L
      'THÀNH TIỀN\r\nXUẤT KHÔNG TRỞ',                         // M
      'ĐƠN GIÁ CHỤM LÒ\r\n8.500Đ/Tấn\r\n(Áp dụng cho Lúa Trong Tháng 10/2026)', // N (đã nhận 8.500)
      'ĐƠN GIÁ CHỤM LÒ\r\n11.500Đ/Tấn\r\n(Áp dụng cho Nếp Trong Tháng 10/2026)', // O (đã nhận 11.500)
      'THÀNH TIỀN\r\nCHỤM LÒ',                                // P
      'ĐƠN GIÁ\r\nVÔ BỒN\r\n(3.500Đ/Tấn)',                    // Q (đã nhận 3.500)
      'THÀNH TIỀN\r\nVÔ BỒN',                                 // R
      'TỔNG CỘNG\r\nLƯƠNG',                                   // S
      'GHI CHÚ',                                              // T
    ];

    expectedHeaders.forEach((hdr, idx) => {
      const colLetter = XLSX.utils.encode_col(idx);
      expect(ws1[`${colLetter}3`]?.v).toBe(hdr);
    });

    // Cột U (cột thứ 21) không tồn tại vì chỉ có 20 cột A-T
    expect(ws1['U3']).toBeUndefined();

    // Hàng 2: TỔNG CỘNG và các công thức SUBTOTAL
    expect(ws1['A2']?.v).toBe('TỔNG CỘNG:');
    expect(ws1['F2']?.f).toBe('SUBTOTAL(109,F4:F35)');
    expect(ws1['I2']?.f).toBe('SUBTOTAL(109,I4:I35)');
    expect(ws1['K2']?.f).toBe('SUBTOTAL(109,K4:K35)');
    expect(ws1['M2']?.f).toBe('SUBTOTAL(109,M4:M35)');
    expect(ws1['P2']?.f).toBe('SUBTOTAL(109,P4:P35)');
    expect(ws1['R2']?.f).toBe('SUBTOTAL(109,R4:R35)');

    // Kiểm tra công thức an toàn IF(ISNUMBER) chống triệt để lỗi #VALUE!
    expect(ws1['K4']?.f).toBe('IF(ISNUMBER(J4),I4*J4,0)');
    expect(ws1['M4']?.f).toBe('IF(ISNUMBER(L4),I4*L4,0)');
    expect(ws1['P4']?.f).toBe('(IF(ISNUMBER(N4),I4*N4,0)+IF(ISNUMBER(O4),I4*O4,0))');
    expect(ws1['R4']?.f).toBe('IF(ISNUMBER(Q4),I4*Q4,0)');

    // Các ô không có đơn giá phải là số 0 (hiển thị '-') chứ không phải chuỗi rỗng gây lỗi #VALUE!
    expect(typeof ws1['L4']?.v).toBe('number');
    expect(ws1['L4']?.v).toBe(0);
    expect(typeof ws1['J5']?.v).toBe('number');
    expect(ws1['J5']?.v).toBe(0);

    // Kiểm tra Sheet 2: Phiếu thanh toán
    const sheet2Name = wb.SheetNames[1];
    expect(sheet2Name).toBe('CHI LƯƠNG ĐỘI NAM-XUẤT T10.2026');
    const ws2 = wb.Sheets[sheet2Name];

    // Đơn giá trong Sheet 2 phải đúng đơn giá điều chỉnh
    expect(ws2['D9']?.v).toBe(8500);  // Chụm lò lúa
    expect(ws2['D10']?.v).toBe(11500); // Chụm lò nếp
    expect(ws2['D11']?.v).toBe(3500);  // Vô bồn
  });
});
