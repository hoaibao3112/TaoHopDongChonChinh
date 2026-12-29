import { describe, expect, it } from 'vitest';
import {
  applyVehicleChatToSchedule,
  formatVehicleNumberedLines,
  normalizeScheduleVehicleName,
  parseVehicleChatInput,
} from '@/lib/lich-hop-dong/chat-vehicle-parser';
import { ContractWorkbookEntry } from '@/lib/lich-hop-dong/contract-workbook';
import {
  splitRiceTypeDisplayLines,
  splitScheduleNoteSegments,
} from '@/lib/lich-hop-dong/schedule-image-renderer';
import { LichHopDongRow } from '@/lib/lich-hop-dong/types';

const sampleEntries: ContractWorkbookEntry[] = [
  {
    entryId: 'e-sang',
    expectedDate: '2026-12-29',
    expectedDateDisplay: '29/12/2026',
    contractStatus: 'MỚI',
    kcs: 'KHÁNH',
    supplier: 'SANG THẠNH HÓA',
    contractNo: '04',
    season: 'Vụ Thu Đông',
    riceType: 'NẾP TƯƠI L4641',
    quantityKg: 100000,
    pricePerKg: 6295,
    location: 'XÃ THẠNH PHƯỚC, TÂY NINH',
    note: '',
    receiveVehicle: '',
  },
  {
    entryId: 'e-hang-old',
    expectedDate: '2026-12-28',
    expectedDateDisplay: '28/12/2026',
    contractStatus: 'MỚI',
    kcs: 'NHƠN',
    supplier: 'HẰNG KIÊN GIANG',
    contractNo: '01',
    season: 'Vụ Thu Đông',
    riceType: 'LÚA TƯƠI ST24 VT',
    quantityKg: 50000,
    pricePerKg: 8500,
    location: 'AN GIANG',
    note: '',
    receiveVehicle: '',
  },
  {
    entryId: 'e-hang-target',
    expectedDate: '2026-12-29',
    expectedDateDisplay: '29/12/2026',
    contractStatus: 'ĐANG NHẬN',
    kcs: 'NHƠN',
    supplier: 'HẰNG KIÊN GIANG',
    contractNo: '02',
    season: 'Vụ Thu Đông',
    riceType: 'LÚA TƯƠI ST24 VT',
    quantityKg: 60000,
    pricePerKg: 8600,
    location: 'XÃ PHONG MỸ, AN GIANG',
    note: '',
    receiveVehicle: '',
  },
];

describe('normalizeScheduleVehicleName & formatVehicleNumberedLines', () => {
  it('chuẩn hóa các dạng viết tắt NN và giữ nguyên tên ghe tàu thực tế', () => {
    expect(normalizeScheduleVehicleName('nn1')).toBe('NGUYÊN NGUYÊN 01');
    expect(normalizeScheduleVehicleName('NN 15')).toBe('NGUYÊN NGUYÊN 15');
    expect(normalizeScheduleVehicleName('1. Ghe Trình')).toBe('GHE TRÌNH');
    expect(normalizeScheduleVehicleName('Cù Nguyên Nguyên 13')).toBe('CÙ NGUYÊN NGUYÊN 13');
  });

  it('đánh số thứ tự từng dòng và khử trùng lặp', () => {
    expect(
      formatVehicleNumberedLines(['Tàu Tới', 'Ghe Bé 5', 'TÀU TỚI'])
    ).toBe('1. TÀU TỚI\n2. GHE BÉ 5');
  });
});

describe('parseVehicleChatInput', () => {
  it('đọc đúng tin nhắn Zalo @tag có khoảng trắng trong tên, KCS và nhóm', () => {
    const res = parseVehicleChatInput(
      '@Nguyễn Đông-NN25 @Minhh Trườngg-NN05 liên hệ Kcs nhân Nhận nhóm hải giồng riềng'
    );
    expect(res.unparsedSegments).toEqual([]);
    expect(res.statements).toHaveLength(1);
    expect(res.statements[0].kcs).toBe('NHÂN');
    expect(res.statements[0].supplierQuery).toBe('hải giồng riềng');
    expect(res.statements[0].formattedVehicle).toBe(
      '1. NGUYÊN NGUYÊN 25\n2. NGUYÊN NGUYÊN 05'
    );
  });

  it('gom đúng @tag nhiều dòng trước dòng nhận nhóm', () => {
    const res = parseVehicleChatInput(
      `@Đông-NN01\n@Trường-NN15\nliên hệ KCS Khánh nhận nhóm Sang Thạnh Hóa`
    );
    expect(res.statements).toHaveLength(1);
    expect(res.statements[0].kcs).toBe('KHÁNH');
    expect(res.statements[0].supplierQuery).toBe('Sang Thạnh Hóa');
    expect(res.statements[0].formattedVehicle).toBe(
      '1. NGUYÊN NGUYÊN 01\n2. NGUYÊN NGUYÊN 15'
    );
  });

  it('đọc được các dạng viết ngắn trên điện thoại (colon, gạch ngang, xuống dòng)', () => {
    const input = `
      14:22
      Út Bắc Hòa: Ghe Trình
      Xuân Tân Ninh - NN15
      KCS Đô - Dân Mộc Hóa - Ghe Kha
      Hằng Kiên Giang:
      1. Tàu Tới
      2. Ghe Bé 5
    `;
    const res = parseVehicleChatInput(input);
    expect(res.unparsedSegments).toEqual([]);
    expect(res.statements).toHaveLength(4);

    expect(res.statements[0]).toMatchObject({
      supplierQuery: 'Út Bắc Hòa',
      formattedVehicle: '1. GHE TRÌNH',
    });
    expect(res.statements[1]).toMatchObject({
      supplierQuery: 'Xuân Tân Ninh',
      formattedVehicle: '1. NGUYÊN NGUYÊN 15',
    });
    expect(res.statements[2]).toMatchObject({
      kcs: 'ĐÔ',
      supplierQuery: 'Dân Mộc Hóa',
      formattedVehicle: '1. GHE KHA',
    });
    expect(res.statements[3]).toMatchObject({
      supplierQuery: 'Hằng Kiên Giang',
      formattedVehicle: '1. TÀU TỚI\n2. GHE BÉ 5',
    });
  });

  it('hỗ trợ @tag kèm tên ghe ngoài (không phải mã NN)', () => {
    const res = parseVehicleChatInput('@Tài-Ghe Trình nhận nhóm Út Bắc Hòa');
    expect(res.statements).toHaveLength(1);
    expect(res.statements[0].supplierQuery).toBe('Út Bắc Hòa');
    expect(res.statements[0].formattedVehicle).toBe('1. GHE TRÌNH');
  });
});

describe('applyVehicleChatToSchedule (Hướng A)', () => {
  it('cập nhật dòng đang có trên lịch và tự kéo từ file HĐ nếu chưa có trên lịch', () => {
    const currentRows: LichHopDongRow[] = [
      {
        id: 'row-ut',
        kcs: '',
        receivingKcs: 'ĐÔ', // dữ liệu cũ tách 2 KCS -> gộp về 1 KCS
        supplier: 'ÚT BẮC HÒA',
        contractNo: '01',
        season: 'Vụ Thu Đông',
        riceType: 'LÚA TƯƠI OM18',
        quantityKg: 100000,
        pricePerKg: 7200,
        location: 'BẮC HÒA+GÒ ỚT, TÂY NINH',
        note: '',
        receiveVehicle: '',
      },
    ];

    const chat = [
      'ut bac hoa: Ghe Trinh',
      '@Đông-NN01 liên hệ KCS Khánh nhận nhóm sang thanh hoa',
      'Hang Kien Giang: Tau Toi, Ghe Be 5',
      'Nhóm không tồn tại: Ghe X',
    ].join('\n');

    const applied = applyVehicleChatToSchedule(chat, currentRows, sampleEntries, '2026-12-29');
    expect(applied.updatedCount).toBe(1);
    expect(applied.addedCount).toBe(2);
    expect(applied.unmatchedLines).toEqual(['Nhóm không tồn tại: Ghe X']);

    // Dòng đã có được giữ KCS gộp về `kcs` và gắn phương tiện mới
    const utRow = applied.nextRows[0];
    expect(utRow.kcs).toBe('ĐÔ');
    expect(utRow.receivingKcs).toBe('');
    expect(utRow.receiveVehicle).toBe('1. GHE TRINH');

    // Sang Thạnh Hóa tự kéo từ HĐ
    const sangRow = applied.nextRows[1];
    expect(sangRow.supplier).toBe('SANG THẠNH HÓA');
    expect(sangRow.riceType).toBe('NẾP TƯƠI L4641');
    expect(sangRow.quantityKg).toBe(100000);
    expect(sangRow.receiveVehicle).toBe('1. NGUYÊN NGUYÊN 01');

    // Hằng Kiên Giang ưu tiên đúng HĐ ngày 29/12 và ĐANG NHẬN (60.000 kg)
    const hangRow = applied.nextRows[2];
    expect(hangRow.contractNo).toBe('02');
    expect(hangRow.quantityKg).toBe(60000);
    expect(hangRow.receiveVehicle).toBe('1. TAU TOI\n2. GHE BE 5');
  });
});

describe('schedule-image-renderer formatting helpers', () => {
  it('tách LOẠI LÚA thành 2 dòng rõ ràng như ảnh mẫu', () => {
    expect(splitRiceTypeDisplayLines('LÚA TƯƠI OM18')).toEqual(['LÚA TƯƠI', 'OM18']);
    expect(splitRiceTypeDisplayLines('NẾP TƯƠI L4641')).toEqual(['NẾP TƯƠI', 'L4641']);
    expect(splitRiceTypeDisplayLines('LÚA TƯƠI ST24 VT')).toEqual(['LÚA TƯƠI', 'ST24 VT']);
  });

  it('tách GHI CHÚ trong ngoặc tròn để tô đỏ', () => {
    expect(splitScheduleNoteSegments('CHỐT LÚA (KHẢO SÁT THỐNG SÓC TRĂNG)')).toEqual([
      { text: 'CHỐT LÚA', isHighlightRed: false },
      { text: '(KHẢO SÁT THỐNG SÓC TRĂNG)', isHighlightRed: true },
    ]);
    expect(splitScheduleNoteSegments('LÚA XE')).toEqual([
      { text: 'LÚA XE', isHighlightRed: false },
    ]);
  });
});
