import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { addDaysIso, isEditableDate, weekdayLabelVi } from '@/lib/lich-hop-dong/date-utils';
import { buildLichHopDongExcelBuffer } from '@/lib/lich-hop-dong/export-excel';
import { LichHopDongRow } from '@/lib/lich-hop-dong/types';

const sampleRows: LichHopDongRow[] = [
  {
    id: 'a',
    kcs: 'THUẬN',
    supplier: 'TẤN VINH',
    contractNo: '02',
    season: 'Vụ Hè Thu',
    riceType: 'LÚA KHÔ OM18',
    quantityKg: 150000,
    pricePerKg: 8600,
    location: 'KHO HẬU, CẦU CHÁY, ĐỒNG THÁP',
    note: 'LÚA ĐANG BỊ VÀNG CẦN DUYỆT',
    receiveVehicle: '',
  },
  {
    id: 'b',
    kcs: 'NHƠN',
    supplier: 'BÉ BA CẦN THƠ',
    contractNo: '01',
    season: 'Vụ Hè Thu',
    riceType: 'LÚA KHÔ OM18',
    quantityKg: 100000,
    pricePerKg: 8570,
    location: 'KÊNH 7000, XUÂN TRƯỜNG, CẦN THƠ',
    note: '',
    receiveVehicle: 'TÀU 16',
  },
];

describe('quy tắc ngày của lịch hợp đồng', () => {
  it('chỉ cho sửa hôm nay trở đi, ngày đã qua bị khóa', () => {
    expect(isEditableDate('2026-12-10', '2026-12-11')).toBe(false);
    expect(isEditableDate('2026-12-11', '2026-12-11')).toBe(true);
    expect(isEditableDate('2026-12-12', '2026-12-11')).toBe(true);
  });

  it('từ chối chuỗi ngày sai định dạng', () => {
    expect(isEditableDate('12/12/2026', '2026-12-11')).toBe(false);
  });

  it('tính đúng thứ trong tuần và qua được tháng', () => {
    expect(weekdayLabelVi('2026-12-12')).toBe('THỨ 7');
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('buildLichHopDongExcelBuffer', () => {
  it('xuất đúng tiêu đề, công thức THÀNH TIỀN và dòng TỔNG CỘNG', async () => {
    const buf = await buildLichHopDongExcelBuffer({ date: '2026-12-12', rows: sampleRows });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.worksheets[0];

    expect(String(ws.getCell('A1').value)).toBe('KẾ HOẠCH NHẬN HÀNG THỨ 7');
    expect(String(ws.getCell('A2').value)).toBe('NGÀY 12 THÁNG 12 NĂM 2026');
    expect(ws.getCell('A4').value).toBe(1);
    expect(ws.getCell('C5').value).toBe('BÉ BA CẦN THƠ');

    const amountFormula = ws.getCell('H4').value as { formula: string };
    expect(amountFormula.formula).toBe('F4*G4');

    // Dòng tổng nằm sau 2 dòng dữ liệu → hàng 6
    const totalFormula = ws.getCell('F6').value as { formula: string };
    expect(totalFormula.formula).toBe('SUM(F4:F5)');
  });

  it('vẫn xuất được file khi chưa có dòng nào', async () => {
    const buf = await buildLichHopDongExcelBuffer({ date: '2026-12-12', rows: [] });
    expect(buf.length).toBeGreaterThan(0);
  });
});
