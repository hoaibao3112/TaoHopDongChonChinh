import { describe, expect, it } from 'vitest';
import {
  assignLotCodesByRowOrder,
  formatDateToDdmmyy,
  getSupplierLotPrefix,
  moveRowInList,
  reorderRowInList,
} from '../lib/rice-intake/lot-code';
import { SlipExcelRow } from '../lib/rice-intake/slip-to-excel-row';

function makeRow(
  id: string,
  khachHang: string,
  phuongTien: string,
  ngayCan = '05/12/2026'
): SlipExcelRow {
  return {
    id,
    fileName: `${id}.jpg`,
    soPhieu: id,
    gioCan: null,
    xuatNhap: 'Nhập',
    soHd: '00',
    ngayCan,
    nhanVienThuMua: 'KHÁNH',
    khachHang,
    phuongTien,
    loaiLua: 'ĐT8',
    maLo: '',
    soLuongKg: 10000,
    giaLua: '',
  };
}

describe('lot-code helpers', () => {
  it('tra dung ma viet tat NCC theo file Excel thuc te va fallback nha cung cap moi', () => {
    expect(getSupplierLotPrefix('ÚT BẮC HÒA')).toBe('UBH');
    expect(getSupplierLotPrefix('VŨ TẤN HỒNG')).toBe('VUTH');
    expect(getSupplierLotPrefix('QUÂN HƯNG HÀ')).toBe('QHH');
    expect(getSupplierLotPrefix('ĐẤT NHÀ TAM NÔNG')).toBe('ĐNTN');
    expect(getSupplierLotPrefix('THT TÂN THIẾT')).toBe('THTTT');
    expect(getSupplierLotPrefix('HTX THÀNH LẬP')).toBe('HTXTL');
    expect(getSupplierLotPrefix('ut bac hoa')).toBe('UBH');
    expect(getSupplierLotPrefix('ĐỨC ĐỒNG THÁP')).toBe('ĐĐT');
    expect(getSupplierLotPrefix('')).toBe('');
  });

  it('chuyen ngay DD/MM/YYYY sang DDMMYY chuan cho Ma Lo', () => {
    expect(formatDateToDdmmyy('05/12/2026')).toBe('051226');
    expect(formatDateToDdmmyy('2/12/2026')).toBe('021226');
    expect(formatDateToDdmmyy('invalid')).toBe('');
  });

  it('tu dong danh Ma Lo theo tung NCC va ngay xuat hien truoc sau', () => {
    const rows = [
      makeRow('1', 'ÚT BẮC HÒA', '63C-15877'),
      makeRow('2', 'VŨ TẤN HỒNG', '63C-08932'),
      makeRow('3', 'VŨ TẤN HỒNG', '66H-09306'),
      makeRow('4', 'ÚT BẮC HÒA', '63H-01664'),
      makeRow('5', 'ÚT BẮC HÒA', '93C-18190'),
    ];

    const assigned = assignLotCodesByRowOrder(rows);
    expect(assigned.map((r) => r.maLo)).toEqual([
      'UBH05122601',
      'VUTH05122601',
      'VUTH05122602',
      'UBH05122602',
      'UBH05122603',
    ]);
  });

  it('reset STT Ma Lo rieng theo tung ngay va ho tro startSeq tuy chon', () => {
    const rows = [
      makeRow('1', 'ÚT BẮC HÒA', '63C-15877', '04/12/2026'),
      makeRow('2', 'ÚT BẮC HÒA', '63H-01664', '05/12/2026'),
      makeRow('3', 'ÚT BẮC HÒA', '93C-18190', '05/12/2026'),
    ];

    const assignedDefault = assignLotCodesByRowOrder(rows);
    expect(assignedDefault.map((r) => r.maLo)).toEqual([
      'UBH04122601',
      'UBH05122601',
      'UBH05122602',
    ]);

    const assignedFrom2 = assignLotCodesByRowOrder(rows, { startSeq: 2 });
    expect(assignedFrom2.map((r) => r.maLo)).toEqual([
      'UBH04122602',
      'UBH05122602',
      'UBH05122603',
    ]);
  });

  it('chuyen doi thu tu dong len/xuong va keo-tha tu dong cap nhat lai STT Ma Lo', () => {
    const initial = [
      makeRow('1', 'ÚT BẮC HÒA', '63C-15877'),
      makeRow('2', 'VŨ TẤN HỒNG', '63C-08932'),
      makeRow('3', 'ÚT BẮC HÒA', '63H-01664'),
    ];

    // Đưa dòng 3 (63H-01664) lên trước dòng 1 (63C-15877)
    const reordered = reorderRowInList(initial, 2, 0);
    const assigned = assignLotCodesByRowOrder(reordered);

    expect(assigned.map((r) => `${r.phuongTien}:${r.maLo}`)).toEqual([
      '63H-01664:UBH05122601',
      '63C-15877:UBH05122602',
      '63C-08932:VUTH05122601',
    ]);

    const movedDown = moveRowInList(assigned, 0, 'down');
    expect(movedDown.map((r) => r.id)).toEqual(['1', '3', '2']);
    expect(moveRowInList(assigned, 0, 'up')).toBe(assigned);
  });

  it('bo trong Ma Lo neu dong thieu nha cung cap hoac ngay can khong hop le', () => {
    const rows = [
      makeRow('1', '', '63C-15877', '05/12/2026'),
      makeRow('2', 'ÚT BẮC HÒA', '63H-01664', ''),
    ];
    const assigned = assignLotCodesByRowOrder(rows);
    expect(assigned.map((r) => r.maLo)).toEqual(['', '']);
  });
});
