import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { buildRecoveryReport } from '../lib/rice-recovery/engine';

function toBuf(sheets: Record<string, unknown[][]>): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);
  }
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

const blank = (n: number) => new Array(n).fill(null);

function khoBuf(): Buffer {
  const header = blank(24);
  header[1] = 'NGÀY \nCÂN'; header[2] = 'NHÂN VIÊN \nTHU MUA'; header[3] = 'NHÀ \nCUNG CẤP';
  header[6] = 'MÃ LÔ'; header[23] = 'Địa điểm \nCân';
  const row = blank(24);
  row[1] = new Date(2026, 11, 9); row[2] = 'THỨC'; row[3] = 'LOAN KIÊN GIANG';
  row[6] = 'LKG08122601'; row[23] = 'HÒA HƯNG, AN GIANG';
  return toBuf({ 'LUA KHÔ 2026': [blank(24), blank(24), blank(24), blank(24), blank(24), header, row] });
}

function tuoiBuf(): Buffer {
  const header = blank(41);
  header[1] = 'NGÀY \nCÂN'; header[2] = 'NHÂN VIÊN \nTHU MUA'; header[3] = 'KHÁCH HÀNG';
  header[6] = 'MÃ LÔ'; header[40] = 'ĐỊA ĐIỂM CÂN';
  const row = blank(41);
  row[1] = new Date(2026, 11, 8); row[2] = 'MINH'; row[3] = 'VŨ TÂN HỒNG';
  row[6] = 'VUTH08122601'; row[40] = 'GÒ CÔNG, ĐỒNG THÁP';
  return toBuf({ 'LUA TUOI (2)': [blank(41), blank(41), header, row] });
}

function xayHeader(): unknown[] {
  return ['STT', 'Ngày Tháng', 'Mã Xay', 'Đội Nhập', 'Tên Phương Tiện', 'Điểm Sấy', 'Khách Hàng',
    'Mã Hiệu (Cò)', 'Loại Lúa', 'Mã Lô', 'Cân Đầu Vào (kg)', 'Tổng Lúa Khô (kg)', 'Tỷ Lệ Thu Hồi Lúa Khô',
    'TL Thu Hồi Đầu Vào', 'Chênh Lệch (LK- ĐV)'];
}

describe('Báo cáo thu hồi lúa: lọc theo Ngày Tháng và ghép KSC / NCC / địa điểm cân', () => {
  it('chỉ lấy dòng đúng ngày, ghép thông tin theo Mã Lô', () => {
    const lucRow = (d: Date, maLo: string, ten: string) => {
      const r = blank(15);
      r[1] = d; r[4] = ten; r[5] = 'CS 2'; r[7] = 'THÁI EASUP'; r[8] = 'ST 25 ĐL';
      r[9] = maLo; r[10] = 64760; r[11] = 55182; r[12] = 55182; r[12] = 15.5; r[13] = 12.6; r[14] = -9578;
      return r;
    };
    const lucBuf = toBuf({
      'LỨC 1': [blank(15), blank(15), blank(15), xayHeader(),
        lucRow(new Date(2026, 11, 9), 'LKG08122601', 'QUI ĐÔ (10)'),
        lucRow(new Date(2026, 11, 10), 'LKG08122601', 'NGÀY MAI')],
    });
    const nsxRow = blank(15);
    nsxRow[1] = new Date(2026, 11, 9); nsxRow[4] = 'NGUYÊN NGUYÊN 03'; nsxRow[5] = 'NSX TM';
    nsxRow[9] = 'TDB25082601\nRC2608'; nsxRow[10] = 1093470; nsxRow[11] = 905395; nsxRow[12] = 905395;
    nsxRow[12] = 15.6; nsxRow[13] = 11.2; nsxRow[14] = -188075;
    const nsxBuf = toBuf({ 'LỨC NSX': [blank(15), blank(15), blank(15), xayHeader(), nsxRow] });

    const result = buildRecoveryReport({
      khoBuf: khoBuf(),
      tuoiBuf: tuoiBuf(),
      xayLucBuf: lucBuf,
      xayNsxBuf: nsxBuf,
      targetDateKey: '2026-12-09',
    });

    expect(result.summary.rowCount).toBe(2);
    expect(result.summary.targetDateDmy).toBe('09/12/2026');

    const luc = result.rows.find((r) => r.maLo === 'LKG08122601')!;
    expect(luc.sheetSource).toBe('LỨC 1');
    expect(luc.ksc).toBe('THỨC');
    expect(luc.nhaCungCap).toBe('LOAN KIÊN GIANG');
    expect(luc.diaDiemCan).toBe('HÒA HƯNG, AN GIANG');

    const nsx = result.rows.find((r) => r.sheetSource === 'LỨC NSX')!;
    expect(nsx.maLo).toBe('TDB25082601\nRC2608');
    expect(nsx.chenhLech).toBe(-188075);
    expect(nsx.ksc).toBe('');
    expect(result.summary.notFoundLotCodes).toContain('TDB25082601');
  });

  it('báo thiếu file khi không có file xay', () => {
    const result = buildRecoveryReport({ targetDateKey: '2026-12-09' });
    expect(result.summary.rowCount).toBe(0);
    expect(result.summary.missingFiles.length).toBeGreaterThan(0);
  });
});