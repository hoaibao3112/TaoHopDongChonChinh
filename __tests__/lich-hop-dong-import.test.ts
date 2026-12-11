import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseLichNhanHangFile } from '@/lib/lich-hop-dong/import-excel';
import { sortByPaddyType } from '@/lib/lich-hop-dong/row-order';
import { LichHopDongRow } from '@/lib/lich-hop-dong/types';

async function buildSampleWorkbook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('11-12.12');
  ws.addRow(['LỊCH NHẬN HÀNG DỰ KIẾN – THỨ 6 11/12/2026']);
  ws.addRow([
    'STT', 'Ngày nhận', 'KCS chốt hợp đồng', 'KCS nhận hàng', 'Nhà cung cấp', 'Số HĐ',
    'Loại hàng', 'Địa điểm cân', 'Số lượng (tấn)', 'Đơn giá (đ/kg)', 'Thành tiền (đ)',
    'Phương tiện nhận hàng', 'Ghi chú',
  ]);
  ws.addRow(['THỨ 6 – 11/12/2026']);
  ws.addRow([
    1, new Date(Date.UTC(2026, 11, 11)), 'NHƠN', 'THUẬN', 'TẤN VINH', '02/HT',
    'LÚA KHÔ OM18', 'KHO HẬU, CẦU CHÁY', 150, 8600, 1290000000, null, 'Hợp đồng mới',
  ]);
  ws.addRow([
    2, new Date(Date.UTC(2026, 11, 11)), 'ĐẠT', 'ĐẠT', 'DỐN KÊNH NHÌ', '02/HT',
    'LÚA TƯƠI OM18', 'GẠCH THẢ ỐNG', 140, 7600, 1064000000, null, 'ĐANG NHẬN DỞ',
  ]);
  ws.addRow(['TỔNG CỘNG', null, null, null, null, null, null, null, 290]);
  ws.addRow([
    1, new Date(Date.UTC(2026, 11, 12)), 'NHÂN', null, 'ĐÀO VỊ THANH', '01/HT',
    'LÚA KHÔ OM18', 'KÊNH SÁNG HẬU', 300, 8540, 2562000000, null, '',
  ]);
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

describe('đọc file lịch nhận hàng 8 ngày', () => {
  it('tách theo ngày, đổi tấn sang kg, bỏ dòng tiêu đề và TỔNG CỘNG', async () => {
    const parsed = await parseLichNhanHangFile(await buildSampleWorkbook());

    expect(parsed.days.map((d) => d.date)).toEqual(['2026-12-11', '2026-12-12']);
    expect(parsed.days[0].rows).toHaveLength(2);
    expect(parsed.days[1].rows).toHaveLength(1);

    const first = parsed.days[0].rows[0];
    expect(first.quantityKg).toBe(150000);
    expect(first.pricePerKg).toBe(8600);
    expect(first.kcs).toBe('NHƠN');
    expect(first.receivingKcs).toBe('THUẬN');
    expect(first.supplier).toBe('TẤN VINH');
    expect(first.contractNo).toBe('02');
    expect(first.season).toBe('Vụ Hè Thu');
    expect(first.riceType).toBe('LÚA KHÔ OM18');
  });
});

describe('sắp xếp lúa khô trước lúa tươi', () => {
  it('lúa khô lên trước, lúa tươi sau, giữ thứ tự trong cùng nhóm', () => {
    const base = (id: string, riceType: string): LichHopDongRow => ({
      id, kcs: '', supplier: '', contractNo: '', season: '', riceType,
      quantityKg: 0, pricePerKg: 0, location: '', note: '', receiveVehicle: '',
    });
    const sorted = sortByPaddyType([
      base('a', 'LÚA TƯƠI OM18'),
      base('b', 'LÚA KHÔ OM18'),
      base('c', 'LÚA TƯƠI ST24'),
      base('d', 'LÚA KHÔ OM18'),
    ]);
    expect(sorted.map((r) => r.id)).toEqual(['b', 'd', 'a', 'c']);
  });
});
