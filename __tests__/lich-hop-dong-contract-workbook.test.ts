import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import {
  autoFillRowOnSupplierSelect,
  autoFillRowsFromContracts,
  buildContractRowDedupeKey,
  contractEntryToLichRow,
  createMissingKcsRows,
  findBestContractMatchForRow,
  parseContractWorkbookForSchedule,
} from '../lib/lich-hop-dong/contract-workbook';
import { scannedScheduleToLichRows } from '../lib/lich-hop-dong/scan-image';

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

  it('thêm đủ các KCS còn thiếu trong 8 KCS nhận cố định', () => {
    const existing = [
      {
        id: '1',
        kcs: 'ĐẠT',
        receivingKcs: 'ĐẠT',
        supplier: 'NCC A',
        contractNo: '01',
        season: 'Vụ Hè Thu',
        riceType: 'LÚA TƯƠI OM18',
        quantityKg: 50000,
        pricePerKg: 7000,
        location: 'AG',
        note: '',
        receiveVehicle: '',
      },
      {
        id: '2',
        kcs: 'NHÂN',
        receivingKcs: 'NHÂN',
        supplier: 'NCC B',
        contractNo: '02',
        season: 'Vụ Hè Thu',
        riceType: 'LÚA KHÔ OM18',
        quantityKg: 100000,
        pricePerKg: 8500,
        location: 'AG',
        note: '',
        receiveVehicle: '',
      },
    ];

    const missing = createMissingKcsRows(existing);
    expect(missing.map((m) => m.receivingKcs)).toEqual([
      'MINH',
      'ĐÔ',
      'THUẬN',
      'NHƠN',
      'KHÁNH',
      'HÌNH',
    ]);
    expect(missing.every((m) => m.supplier === '' && m.quantityKg === 0 && m.note === '')).toBe(true);
  });

  it('tự động điền Giá, Địa điểm cân và KCS chốt theo NCC (ưu tiên NCC + Số HĐ + Loại lúa, không ghi đè KCS nhận)', () => {
    const entries = [
      {
        entryId: 'e1',
        expectedDate: '2026-12-15',
        expectedDateDisplay: '15/12/2026',
        contractStatus: 'MỚI' as const,
        kcs: 'ĐẠT',
        supplier: 'THÊM VĨNH ĐẠI',
        contractNo: '01',
        season: 'Vụ Hè Thu',
        riceType: 'LÚA TƯƠI OM18',
        quantityKg: 150000,
        pricePerKg: 7600,
        location: 'VĨNH ĐẠI, LONG AN',
        note: '',
        receiveVehicle: '',
      },
      {
        entryId: 'e2',
        expectedDate: '2026-12-16',
        expectedDateDisplay: '16/12/2026',
        contractStatus: 'ĐANG NHẬN' as const,
        kcs: 'NHÂN',
        supplier: 'HẢI GIỒNG RIỀNG',
        contractNo: '02',
        season: 'Vụ Hè Thu',
        riceType: 'LÚA KHÔ OM18',
        quantityKg: 200000,
        pricePerKg: 8630,
        location: 'THỐT NỐT, CẦN THƠ',
        note: '',
        receiveVehicle: '',
      },
    ];

    const rows = [
      {
        id: 'r6',
        kcs: '',
        receivingKcs: 'MINH',
        supplier: 'THÊM VĨNH ĐẠI',
        contractNo: '01',
        season: 'Vụ Hè Thu',
        riceType: 'LÚA TƯƠI OM18',
        quantityKg: 150000,
        pricePerKg: 0,
        location: '',
        note: '',
        receiveVehicle: '',
      },
      {
        id: 'r7',
        kcs: 'NHÂN',
        receivingKcs: '',
        supplier: 'HẢI GIỒNG RIỀNG',
        contractNo: '02',
        season: 'Vụ Hè Thu',
        riceType: 'LÚA KHÔ OM18',
        quantityKg: 200000,
        pricePerKg: 9000, // đã có giá -> không ghi đè khi overwriteExisting = false
        location: 'ĐỊA ĐIỂM CŨ',
        note: '',
        receiveVehicle: '',
      },
    ];

    expect(findBestContractMatchForRow(rows[0], entries)?.entryId).toBe('e1');

    const resSingle = autoFillRowsFromContracts(rows, entries, {
      onlySupplier: 'THÊM VĨNH ĐẠI',
    });
    expect(resSingle.updatedCount).toBe(1);
    expect(resSingle.nextRows[0].pricePerKg).toBe(7600);
    expect(resSingle.nextRows[0].location).toBe('VĨNH ĐẠI, LONG AN');
    expect(resSingle.nextRows[0].kcs).toBe('ĐẠT');
    expect(resSingle.nextRows[0].receivingKcs).toBe('MINH'); // không đụng KCS nhận
    expect(resSingle.nextRows[1].pricePerKg).toBe(9000); // chưa chạm dòng khác

    const resAllNoOverwrite = autoFillRowsFromContracts(rows, entries);
    expect(resAllNoOverwrite.updatedCount).toBe(1);
    expect(resAllNoOverwrite.nextRows[1].pricePerKg).toBe(9000);

    const resAllOverwrite = autoFillRowsFromContracts(rows, entries, {
      overwriteExisting: true,
    });
    expect(resAllOverwrite.updatedCount).toBe(2);
    expect(resAllOverwrite.nextRows[1].pricePerKg).toBe(8630);
    expect(resAllOverwrite.nextRows[1].location).toBe('THỐT NỐT, CẦN THƠ');

    // Khi chọn NCC trên một dòng trống (vd dòng của 8 KCS), tự điền đầy đủ HĐ, loại lúa, lượng, giá, địa điểm
    const emptyKcsRow = {
      id: 'kcs-1',
      kcs: '',
      receivingKcs: 'MINH',
      supplier: '',
      contractNo: '',
      season: '',
      riceType: '',
      quantityKg: 0,
      pricePerKg: 0,
      location: '',
      note: '',
      receiveVehicle: '',
    };
    const autoFilled = autoFillRowOnSupplierSelect(emptyKcsRow, 'THÊM VĨNH ĐẠI', entries);
    expect(autoFilled.receivingKcs).toBe('MINH');
    expect(autoFilled.kcs).toBe('ĐẠT');
    expect(autoFilled.contractNo).toBe('01');
    expect(autoFilled.season).toBe('Vụ Hè Thu');
    expect(autoFilled.riceType).toBe('LÚA TƯƠI OM18');
    expect(autoFilled.quantityKg).toBe(150000);
    expect(autoFilled.pricePerKg).toBe(7600);
    expect(autoFilled.location).toBe('VĨNH ĐẠI, LONG AN');
  });

  it('chuyển đổi dữ liệu quét từ ảnh bảng Kế hoạch nhận hàng sang các dòng của Lên Lịch Hợp Đồng', () => {
    const entries = [
      {
        entryId: 'e1',
        expectedDate: '2026-12-15',
        expectedDateDisplay: '15/12/2026',
        contractStatus: 'MỚI' as const,
        kcs: 'NHÂN',
        supplier: 'HẢI GIỒNG RIỀNG',
        contractNo: '02',
        season: 'Vụ Hè Thu',
        riceType: 'LÚA KHÔ OM18',
        quantityKg: 200000,
        pricePerKg: 8630,
        location: 'KÊNH SÁNG, THỐT NỐT, THẠNH HƯNG, AN GIANG',
        note: '',
        receiveVehicle: '',
      },
    ];

    const scanned = [
      {
        kcs: 'NHƠN',
        supplier: 'HẢI GIỒNG RIỀNG',
        contractNo: '02',
        season: 'Vụ Hè Thu',
        riceType: 'LÚA KHÔ OM18',
        quantityKg: 200000,
        pricePerKg: 8630,
        location: 'KÊNH SÁNG, THỐT NỐT, THẠNH HƯNG, AN GIANG',
        note: '',
        receiveVehicle: '1. CÙ NGUYÊN NGUYÊN 13\n2. NGUYÊN NGUYÊN 12',
      },
      {
        kcs: 'ĐẠT',
        supplier: '',
        contractNo: '',
        season: '',
        riceType: '',
        quantityKg: 0,
        pricePerKg: 0,
        location: '',
        note: 'CHỐT LÚA',
        receiveVehicle: '',
      },
    ];

    const rows = scannedScheduleToLichRows(scanned, entries);
    expect(rows).toHaveLength(2);
    expect(rows[0].receivingKcs).toBe('NHƠN');
    expect(rows[0].kcs).toBe('NHÂN'); // tự đối chiếu KCS chốt từ file HĐ
    expect(rows[0].supplier).toBe('HẢI GIỒNG RIỀNG');
    expect(rows[0].quantityKg).toBe(200000);
    expect(rows[0].pricePerKg).toBe(8630);
    expect(rows[0].receiveVehicle).toContain('CÙ NGUYÊN NGUYÊN 13');
    expect(rows[1].receivingKcs).toBe('ĐẠT');
    expect(rows[1].note).toBe('CHỐT LÚA');
    expect(rows[1].quantityKg).toBe(0);
  });
});
