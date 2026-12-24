import { describe, it, expect } from 'vitest';
import XLSX from 'xlsx';
import { NextRequest } from 'next/server';
import { NSXTMEntry } from '@/lib/rice-payroll/nsx-tm-types';
import {
  applySayUnitPricesToEntries,
  applyTrauGheUnitPriceToEntries,
  computeNSXTMEntryTotal,
  DEFAULT_NSX_TM_LUA_KHO_PRICE,
  DEFAULT_NSX_TM_SAY_GHE_PRICE,
  DEFAULT_NSX_TM_SAY_XE_PRICE,
  isLuaTuoiSayEntry,
  isTrauGheEntry,
  resolveExportSayUnitPrices,
} from '@/lib/rice-payroll/nsx-tm-utils';
import { SESSION_COOKIE_NAME, signSessionToken } from '@/lib/auth';

function createMixedSampleEntries(): NSXTMEntry[] {
  return [
    {
      id: 'tuoi-xe-1',
      source: 'LUA_TUOI',
      date: '03/12/2026',
      team: 'ĐỨC',
      customerName: 'ANH BA',
      riceType: 'OM18',
      vehicleName: '62H 00596',
      vehicleType: 'XE',
      jobDescription: 'Nhập 1 xe 62H 00596 lúa tươi OM18 của ANH BA',
      weightKg: 35200,
      roundedTons: 35,
      unitPriceSayXe: DEFAULT_NSX_TM_SAY_XE_PRICE,
      unitPriceSayGhe: 0,
      thanhTienSay: 35 * DEFAULT_NSX_TM_SAY_XE_PRICE,
      thanhTienLuaKho: 0,
      tongThanhTien: 35 * DEFAULT_NSX_TM_SAY_XE_PRICE,
    },
    {
      id: 'tuoi-ghe-1',
      source: 'LUA_TUOI',
      date: '03/12/2026',
      team: 'QUÝ',
      customerName: 'TRẤU PHƯỢNG',
      riceType: 'STCPC',
      vehicleName: 'NGUYÊN NGUYÊN 15',
      vehicleType: 'GHE',
      jobDescription: 'Nhập ghe NGUYÊN NGUYÊN 15 lúa tươi STCPC của TRẤU PHƯỢNG',
      weightKg: 132940,
      roundedTons: 133,
      unitPriceSayXe: 0,
      unitPriceSayGhe: DEFAULT_NSX_TM_SAY_GHE_PRICE,
      thanhTienSay: 133 * DEFAULT_NSX_TM_SAY_GHE_PRICE,
      thanhTienLuaKho: 0,
      tongThanhTien: 133 * DEFAULT_NSX_TM_SAY_GHE_PRICE,
    },
    {
      id: 'kho-ghe-1',
      source: 'LUA_KHO',
      date: '03/12/2026',
      team: 'ĐỨC',
      customerName: 'HÀNG MỸ PHƯỚC TÂY',
      riceType: 'OM18',
      vehicleName: 'NGUYÊN NGUYÊN 13',
      vehicleType: 'GHE',
      jobDescription: 'Nhập ghe NGUYÊN NGUYÊN 13 lúa khô OM18 của HÀNG MỸ PHƯỚC TÂY',
      weightKg: 116629,
      roundedTons: 117,
      unitPriceLuaKho: DEFAULT_NSX_TM_LUA_KHO_PRICE,
      thanhTienSay: 0,
      thanhTienLuaKho: 117 * DEFAULT_NSX_TM_LUA_KHO_PRICE,
      tongThanhTien: 117 * DEFAULT_NSX_TM_LUA_KHO_PRICE,
    },
    {
      id: 'kho-xe-1',
      source: 'LUA_KHO',
      date: '04/12/2026',
      team: 'QUÝ',
      customerName: 'HÀNG MỸ PHƯỚC TÂY',
      riceType: 'OM18',
      vehicleName: '63H 01234',
      vehicleType: 'XE',
      jobDescription: 'Nhập 1 xe 63H 01234 lúa khô OM18 của HÀNG MỸ PHƯỚC TÂY',
      weightKg: 25000,
      roundedTons: 25,
      unitPriceLuaKho: DEFAULT_NSX_TM_LUA_KHO_PRICE,
      thanhTienSay: 0,
      thanhTienLuaKho: 25 * DEFAULT_NSX_TM_LUA_KHO_PRICE,
      tongThanhTien: 25 * DEFAULT_NSX_TM_LUA_KHO_PRICE,
    },
    {
      id: 'husk-db-ghe-1',
      source: 'MANUAL',
      date: '05/12/2026',
      team: 'QUÝ',
      customerName: 'ĐƯỢC PHƯỜNG',
      riceType: 'Trấu',
      vehicleName: 'Ghe Được Phường',
      vehicleType: 'GHE',
      jobDescription: 'Xuất trấu ghe ĐƯỢC PHƯỜNG',
      weightKg: 40000,
      roundedTons: 40,
      unitPriceXuatTrau: 11000,
      thanhTienXuatTrau: 440000,
      thanhTienSay: 0,
      thanhTienLuaKho: 0,
      tongThanhTien: 440000,
    },
    {
      id: 'husk-db-xe-1',
      source: 'MANUAL',
      date: '05/12/2026',
      team: 'ĐỨC',
      customerName: 'CÔ LIỄU',
      riceType: 'Trấu',
      vehicleName: '67C-12345',
      vehicleType: 'XE',
      jobDescription: 'Xuất một xe trấu 67C-12345 của CÔ LIỄU',
      weightKg: 20000,
      roundedTons: 20,
      unitPriceXuatTrau: 11000,
      thanhTienXuatTrau: 220000,
      thanhTienSay: 0,
      thanhTienLuaKho: 0,
      tongThanhTien: 220000,
    },
    {
      id: 'manual-vobon-1',
      source: 'MANUAL',
      date: '06/12/2026',
      team: 'ĐỨC',
      customerName: 'NỘI BỘ',
      riceType: '',
      vehicleName: '',
      vehicleType: 'GHE',
      jobDescription: 'Lúa nền vô bồn',
      weightKg: 10000,
      roundedTons: 10,
      unitPriceVoBon: 50000,
      thanhTienVoBon: 500000,
      thanhTienSay: 0,
      thanhTienLuaKho: 0,
      tongThanhTien: 500000,
    },
  ];
}

describe('Nhập Sấy NSX TM — Giá Xe & Giá Ghe Lúa Tươi tách biệt, không chồng chéo', () => {
  it('tự động cập nhật toàn bộ dòng Lúa Tươi Xe & Ghe và tính lại tiền lương chính xác', () => {
    const entries = createMixedSampleEntries();
    const updated = applySayUnitPricesToEntries(entries, 28000, 17500);

    const tuoiXe = updated.find((e) => e.id === 'tuoi-xe-1')!;
    expect(tuoiXe.unitPriceSayXe).toBe(28000);
    expect(tuoiXe.unitPriceSayGhe).toBe(0);
    expect(tuoiXe.thanhTienSay).toBe(35 * 28000);
    expect(tuoiXe.tongThanhTien).toBe(980000);

    const tuoiGhe = updated.find((e) => e.id === 'tuoi-ghe-1')!;
    expect(tuoiGhe.unitPriceSayGhe).toBe(17500);
    expect(tuoiGhe.unitPriceSayXe).toBe(0);
    expect(tuoiGhe.thanhTienSay).toBe(133 * 17500);
    expect(tuoiGhe.tongThanhTien).toBe(2327500);
  });

  it('tuyệt đối không làm thay đổi hay chồng chéo sang Lúa Khô, Trấu Ghe, Trấu Xe và Vô bồn', () => {
    const entries = createMixedSampleEntries();
    const updated = applySayUnitPricesToEntries(entries, 30000, 19000);

    // Lúa Khô Ghe & Xe vẫn giữ nguyên 20.000 đ/tấn và nguyên object reference
    const khoGhe = updated.find((e) => e.id === 'kho-ghe-1')!;
    expect(khoGhe).toBe(entries[2]);
    expect(khoGhe.unitPriceLuaKho).toBe(20000);
    expect(khoGhe.unitPriceSayGhe).toBeUndefined();
    expect(khoGhe.thanhTienSay).toBe(0);
    expect(khoGhe.thanhTienLuaKho).toBe(117 * 20000);
    expect(khoGhe.tongThanhTien).toBe(2340000);

    const khoXe = updated.find((e) => e.id === 'kho-xe-1')!;
    expect(khoXe).toBe(entries[3]);
    expect(khoXe.unitPriceLuaKho).toBe(20000);
    expect(khoXe.tongThanhTien).toBe(500000);

    // Trấu Ghe, Trấu Xe và Vô bồn giữ nguyên
    expect(updated.find((e) => e.id === 'husk-db-ghe-1')).toBe(entries[4]);
    expect(updated.find((e) => e.id === 'husk-db-xe-1')).toBe(entries[5]);
    expect(updated.find((e) => e.id === 'manual-vobon-1')).toBe(entries[6]);
  });

  it('chỉnh Giá Trấu Ghe không ảnh hưởng Lúa Tươi ngay cả khi tên khách có chữ "Trấu"', () => {
    const entries = createMixedSampleEntries();
    // Row tuoi-ghe-1 có khách hàng là "TRẤU PHƯỢNG" (chứa chữ "Trấu" trong jobDescription)
    expect(isTrauGheEntry(entries[1])).toBe(false);
    expect(isLuaTuoiSayEntry(entries[1])).toBe(true);
    expect(isTrauGheEntry(entries[4])).toBe(true);
    expect(isTrauGheEntry(entries[5])).toBe(false);

    const afterTrauUpdate = applyTrauGheUnitPriceToEntries(entries, 12500);
    // Lúa tươi ghe khách TRẤU PHƯỢNG giữ nguyên 15.000
    expect(afterTrauUpdate[1]).toBe(entries[1]);
    expect(afterTrauUpdate[1].thanhTienSay).toBe(133 * 15000);

    // Chỉ Trấu Ghe được đổi sang 12.500
    expect(afterTrauUpdate[4].unitPriceXuatTrau).toBe(12500);
    expect(afterTrauUpdate[4].thanhTienXuatTrau).toBe(40 * 12500);
    expect(afterTrauUpdate[4].tongThanhTien).toBe(500000);
    // Trấu Xe giữ nguyên 11.000
    expect(afterTrauUpdate[5]).toBe(entries[5]);
  });

  it('hỗ trợ giá tạm thời bằng 0 và khôi phục lại giá mới không làm mất phân loại Xe/Ghe', () => {
    const entries = createMixedSampleEntries();
    const zeroed = applySayUnitPricesToEntries(entries, 0, 0);
    expect(zeroed[0].unitPriceSayXe).toBe(0);
    expect(zeroed[0].thanhTienSay).toBe(0);
    expect(zeroed[1].unitPriceSayGhe).toBe(0);
    expect(zeroed[1].thanhTienSay).toBe(0);

    const restored = applySayUnitPricesToEntries(zeroed, 26000, 16000);
    expect(restored[0].vehicleType).toBe('XE');
    expect(restored[0].unitPriceSayXe).toBe(26000);
    expect(restored[0].tongThanhTien).toBe(35 * 26000);
    expect(restored[1].vehicleType).toBe('GHE');
    expect(restored[1].unitPriceSayGhe).toBe(16000);
    expect(restored[1].tongThanhTien).toBe(133 * 16000);
  });

  it('tính tổng hợp và suy ra đơn giá export chuẩn khi payload không truyền trực tiếp', () => {
    const entries = applySayUnitPricesToEntries(createMixedSampleEntries(), 27000, 18000);
    const resolved = resolveExportSayUnitPrices(entries);
    expect(resolved).toEqual({ sayXePrice: 27000, sayGhePrice: 18000 });
    expect(computeNSXTMEntryTotal(entries[0])).toBe(35 * 27000);
  });

  it('xuất 2 file Excel Đội Đức & Đội Quý đồng bộ đúng đơn giá Xe & Ghe mới trên header và từng dòng', async () => {
    const { POST } = await import('@/app/api/rice-payroll/nsx-tm-export/route');
    const customEntries = applySayUnitPricesToEntries(
      createMixedSampleEntries(),
      28000,
      17500
    );

    const makeExportReq = (targetTeam: 'ĐỨC' | 'QUÝ') =>
      new NextRequest('http://localhost:3000/api/rice-payroll/nsx-tm-export', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=${signSessionToken('payroll')}`,
        },
        body: JSON.stringify({
          month: 12,
          year: 2026,
          targetTeam,
          entries: customEntries,
          sayXeUnitPrice: 28000,
          sayGheUnitPrice: 17500,
        }),
      });

    // 1. Kiểm tra file Đội Đức
    const resDuc = await POST(makeExportReq('ĐỨC'));
    expect(resDuc.status).toBe(200);
    const wbDuc = XLSX.read(Buffer.from(await resDuc.arrayBuffer()), { type: 'buffer' });
    const wsDuc = wbDuc.Sheets['ĐỨC'];
    expect(wsDuc).toBeDefined();
    expect(wsDuc['K7']?.v).toBe('XE\n(28.000Đ/TẤN)');
    expect(wsDuc['L7']?.v).toBe('GHE\n(17.500Đ/TẤN)');
    // Dòng 8: Lúa Tươi Xe 35 tấn * 28.000 = 980.000
    expect(wsDuc['K8']?.v).toBe(28000);
    expect(wsDuc['L8']?.v).toBe(0);
    expect(wsDuc['M8']?.v).toBe(980000);
    // Dòng 9: Lúa Khô Ghe 117 tấn * 20.000 = 2.340.000 (không bị ghi đè!)
    expect(wsDuc['K9']?.v).toBe(0);
    expect(wsDuc['L9']?.v).toBe(0);
    expect(wsDuc['N9']?.v).toBe(20000);
    expect(wsDuc['O9']?.v).toBe(2340000);

    // 2. Kiểm tra file Đội Quý
    const resQuy = await POST(makeExportReq('QUÝ'));
    expect(resQuy.status).toBe(200);
    const wbQuy = XLSX.read(Buffer.from(await resQuy.arrayBuffer()), { type: 'buffer' });
    const wsQuy = wbQuy.Sheets['QUÝ'];
    expect(wsQuy).toBeDefined();
    expect(wsQuy['H7']?.v).toBe('XE\n(28.000Đ/TẤN)');
    expect(wsQuy['I7']?.v).toBe('GHE\n(17.500Đ/TẤN)');
    // Dòng 8: Lúa Tươi Ghe 133 tấn * 17.500 = 2.327.500
    expect(wsQuy['H8']?.v).toBe(0);
    expect(wsQuy['I8']?.v).toBe(17500);
    expect(wsQuy['J8']?.v).toBe(2327500);
    // Dòng 9: Lúa Khô Xe 25 tấn * 20.000 = 500.000
    expect(wsQuy['K9']?.v).toBe(20000);
    expect(wsQuy['L9']?.v).toBe(500000);
    // Dòng 10: Trấu Ghe 40 tấn * 11.000 = 440.000
    expect(wsQuy['Q10']?.v).toBe(11000);
    expect(wsQuy['R10']?.v).toBe(440000);
  });
});
