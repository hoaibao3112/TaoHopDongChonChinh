import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import {
  buildContractRowDedupeKey,
  contractEntryToLichRow,
  parseContractWorkbookForSchedule,
} from '../lib/lich-hop-dong/contract-workbook';

function makeWorkbookBuffer(rows: unknown[][], sheetName = 'CHI TIẾT HĐ 2026'): ArrayBuffer {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

describe('parseContractWorkbookForSchedule', () => {
  it('chỉ lấy HĐ trạng thái MỚI hoặc ĐANG NHẬN, lọc đúng ngày và để trống KCS nhận', () => {
    const buffer = makeWorkbookBuffer([
      [''],
      [
        'KCS KÝ HĐ',
        'NGÀY KÝ',
        'SỐ HĐ',
        'LOẠI HỢP ĐỒNG (GIÁ)',
        'NHÀ CUNG CẤP',
        'LOẠI HỢP ĐỒNG (LÚA)',
        'LOẠI LÚA',
        'NGÀY NHẬN HÀNG DỰ KIẾN',
        'SỐ LƯỢNG HĐ KG',
        'ĐƠN GIÁ',
        'ĐỊA ĐIỂM CÂN',
        'SỐ LƯỢNG THỰC TẾ NHẬN KG',
        'SỐ LƯỢNG CÒN LẠI KG',
        'TRẠNG THÁI HĐ',
        'GHI CHÚ',
      ],
      ['ĐẠT', '01/12/2026', '02/HT', 'CỐ ĐỊNH', 'SANG THẠNH HÓA', 'LÚA TƯƠI', 'OM18', '15/12/2026', 50000, 7000, 'TÂY NINH', 0, 50000, 'MỚI', 'DK'],
      ['MINH', '01/12/2026', '01/ĐX', 'CỐ ĐỊNH', 'LOAN KIÊN GIANG', 'LÚA KHÔ', 'OM18', '15/12/2026', 100000, 8700, 'AN GIANG', 40000, 60000, 'ĐANG NHẬN', ''],
      ['NHÀN', '01/12/2026', '03/HT', 'CỐ ĐỊNH', 'HẢI GIỒNG RIỀNG', 'LÚA KHÔ', 'OM18', '18/12/2026', 200000, 8630, 'CẦN THƠ', 0, 200000, 'ĐANG NHẬN', ''],
      ['NHÀN', '01/12/2026', '04/HT', 'CỐ ĐỊNH', 'ĐÃ XONG', 'LÚA KHÔ', 'OM18', '15/12/2026', 100000, 8500, 'AG', 100000, 0, 'HẾT HĐ', ''],
      ['NHÀN', '01/12/2026', '05/HT', 'CỐ ĐỊNH', 'CHỜ DUYỆT', 'LÚA TƯƠI', 'OM18', '15/12/2026', 100000, 7500, 'AG', 0, 100000, 'CHỜ DUYỆT', ''],
      ['NHÀN', '01/12/2026', '06/HT', 'CỐ ĐỊNH', 'HỦY', 'LÚA TƯƠI', 'OM18', '15/12/2026', 100000, 7500, 'AG', 0, 100000, 'HỦY HĐ', ''],
      ['NHÀN', '01/12/2026', '07/HT', 'CỐ ĐỊNH', 'TRỐNG TRẠNG THÁI', 'LÚA TƯƠI', 'OM18', '15/12/2026', 100000, 7500, 'AG', 0, 100000, '', ''],
      ['NHÀN', '01/12/2026', '08/HT', 'CỐ ĐỊNH', 'HẾT LƯỢNG CÒN LẠI', 'LÚA TƯƠI', 'OM18', '15/12/2026', 100000, 7500, 'AG', 0, 0, 'MỚI', ''],
      ['NHÀN', '01/12/2026', '09/HT', 'CỐ ĐỊNH', 'ĐÃ NHẬN ĐỦ', 'LÚA TƯƠI', 'OM18', '15/12/2026', 100000, 7500, 'AG', 100000, 0, 'ĐANG NHẬN', ''],
    ]);

    const parsed = parseContractWorkbookForSchedule(buffer);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.entries).toHaveLength(3);

    const tomorrowEntries = parsed.entries.filter((e) => e.expectedDate === '2026-12-15');
    expect(tomorrowEntries).toHaveLength(2);
    expect(tomorrowEntries.map((e) => e.supplier)).toEqual([
      'SANG THẠNH HÓA',
      'LOAN KIÊN GIANG',
    ]);

    const row1 = contractEntryToLichRow(tomorrowEntries[0]);
    expect(row1.kcs).toBe('ĐẠT');
    expect(row1.receivingKcs).toBe(''); // KCS nhận để trống cho người dùng tự nhập
    expect(row1.contractNo).toBe('02');
    expect(row1.season).toBe('Vụ Hè Thu');
    expect(row1.riceType).toBe('LÚA TƯƠI OM18');
    expect(row1.quantityKg).toBe(50000);
    expect(row1.pricePerKg).toBe(7000);
    expect(row1.location).toBe('TÂY NINH');

    // Hợp đồng ĐANG NHẬN ưu tiên lấy số lượng còn lại (60.000 kg thay vì 100.000 kg)
    const row2 = contractEntryToLichRow(tomorrowEntries[1]);
    expect(row2.quantityKg).toBe(60000);
    expect(row2.season).toBe('Vụ Đông Xuân');

    // Hợp đồng ngày khác (18/12) vẫn có trong entries để chọn ở combobox
    const otherDay = parsed.entries.find((e) => e.expectedDate === '2026-12-18');
    expect(otherDay?.supplier).toBe('HẢI GIỒNG RIỀNG');
    expect(otherDay?.contractStatus).toBe('ĐANG NHẬN');

    expect(buildContractRowDedupeKey(row1)).toBe('SANG THẠNH HÓA__02__LÚA TƯƠI OM18__50000');
  });
});
