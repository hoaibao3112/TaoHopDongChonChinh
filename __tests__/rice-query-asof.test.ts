import { describe, expect, it } from 'vitest';
import { executeRiceFilterPlan, parseRiceQueryRuleBased } from '../lib/rice-query/filter-engine';
import type { RiceQueryRow } from '../lib/rice-query/types';

const TODAY = '12/12/2026';

function row(id: string, over: Partial<RiceQueryRow>): RiceQueryRow {
  return {
    id, source: 'fresh', rowNumber: Number(id.replace(/\D/g, '')) || 1,
    soHd: '', ngayCan: '11/12/2026', dateTs: 0, monthKey: '2026-12',
    nhanVienThuMua: '', nhaCungCap: 'NCC', phuongTien: 'PT', loaiLua: 'OM18', loaiLuaChuan: 'OM18',
    maLo: id, soLuongKg: 1000, donGia: 0, thanhTien: 0, truCoc: 0, tamUng: 0, thanhToan: 0,
    nganHang: '', ngayThanhToan: '', ngayNhap: '', noiNhapHoacKho: '', trangThai: '',
    canThucTeKg: 0, haoHutKg: 0, haoHutPct: 0, luaKhoSauSayKg: 0, ngayXay: '', diaDiemCan: '',
    doiNhapCty: '', ghiChu: '', isNotWeighedDrying: false, isWaitingIntakeDrying: false,
    isPtNotArrived: false, isWaitingNsx: false, isNotWeighedWarehouse: false, isUnpaid: false,
    isMilled: false, ...over,
  } as RiceQueryRow;
}

const opts = { defaultDataset: 'both' as const, todayDmy: TODAY, knownBuyers: ['NHƠN', 'ĐẠT'] };

describe('Phân tích câu hỏi: chưa xay theo ngày, KCS nhận hàng', () => {
  it('"chưa xay ngày 11/12" -> tính đến 11/12/2026, không lọc theo ngày cân', () => {
    const p = parseRiceQueryRuleBased('các lô chưa xay ngày 11/12', opts);
    expect(p.millAsOfDmy).toBe('11/12/2026');
    expect(p.dateMode).toBe('all');
  });

  it('"chưa xay hôm nay" -> ngày hôm nay; "chưa xay hôm qua" -> ngày hôm qua', () => {
    expect(parseRiceQueryRuleBased('chưa xay hôm nay', opts).millAsOfDmy).toBe('12/12/2026');
    expect(parseRiceQueryRuleBased('chưa xay hôm qua', opts).millAsOfDmy).toBe('11/12/2026');
  });

  it('"KCS nào nhận hàng hôm nay" -> bật tổng hợp KCS, lọc ngày cân hôm nay', () => {
    const p = parseRiceQueryRuleBased('KCS nào nhận hàng hôm nay', opts);
    expect(p.showBuyerSummary).toBe(true);
    expect(p.dateMode).toBe('today');
    expect(p.millAsOfDmy ?? null).toBeNull();
  });
});

describe('Lọc theo ngày xay (tính đến ngày)', () => {
  const rows = [
    row('a1', { ngayXay: '' }),                 // chưa xay -> giữ
    row('a2', { ngayXay: '10/12/2026' }),       // đã xay trước -> bỏ
    row('a3', { ngayXay: '11/12/2026' }),       // đã xay đúng ngày -> bỏ
    row('a4', { ngayXay: '12/12/2026' }),       // xay sau ngày -> giữ
  ];

  it('giữ lô chưa xay hoặc xay sau 11/12, bỏ lô đã xay đến 11/12', () => {
    const plan = parseRiceQueryRuleBased('chưa xay ngày 11/12', opts);
    const res = executeRiceFilterPlan(rows, [], plan, TODAY);
    expect(res.rows.map((r) => r.id).sort()).toEqual(['a1', 'a4']);
  });
});

describe('Tổng hợp theo KCS nhận hàng', () => {
  it('nhóm theo nhân viên thu mua, cộng kg và số phiếu', () => {
    const rows = [
      row('b1', { nhanVienThuMua: 'NHƠN', soLuongKg: 1000 }),
      row('b2', { nhanVienThuMua: 'NHƠN', soLuongKg: 2000 }),
      row('b3', { nhanVienThuMua: 'ĐẠT', soLuongKg: 500 }),
    ];
    const plan = parseRiceQueryRuleBased('KCS nào nhận hàng hôm nay', opts);
    const res = executeRiceFilterPlan(rows, [], { ...plan, dateMode: 'all' }, TODAY);
    expect(res.buyerSummary).toBeDefined();
    const nhon = res.buyerSummary!.find((b) => b.buyer === 'NHƠN')!;
    expect(nhon.count).toBe(2);
    expect(nhon.kg).toBe(3000);
    expect(nhon.tons).toBe(3);
  });
});

describe('Câu hỏi bổ sung: xay đúng ngày, NCC giao hàng', () => {
  it('"xay hôm nay" và "đã xay ngày 11/12" -> lô xay đúng ngày đó', () => {
    expect(parseRiceQueryRuleBased('xay hôm nay', opts).millOnDmy).toBe('12/12/2026');
    const p = parseRiceQueryRuleBased('đã xay ngày 11/12', opts);
    expect(p.millOnDmy).toBe('11/12/2026');
    expect(p.dateMode).toBe('all');
  });

  it('xay đúng ngày: chỉ giữ lô có ngày xay bằng đúng ngày đó', () => {
    const rows = [
      row('c1', { ngayXay: '11/12/2026' }),
      row('c2', { ngayXay: '10/12/2026' }),
      row('c3', { ngayXay: '' }),
      row('c4', { ngayXay: '12/12/2026' }),
    ];
    const plan = parseRiceQueryRuleBased('đã xay ngày 11/12', opts);
    const res = executeRiceFilterPlan(rows, [], plan, TODAY);
    expect(res.rows.map((r) => r.id)).toEqual(['c1']);
  });

  it('"chưa xay" vẫn tính đến ngày, không bị nhầm thành xay đúng ngày', () => {
    const p = parseRiceQueryRuleBased('chưa xay ngày 11/12', opts);
    expect(p.millAsOfDmy).toBe('11/12/2026');
    expect(p.millOnDmy ?? null).toBeNull();
  });

  it('"NCC nào giao hôm nay" -> tổng hợp theo nhà cung cấp', () => {
    const rows = [
      row('d1', { nhaCungCap: 'BÉ BA', soLuongKg: 1000 }),
      row('d2', { nhaCungCap: 'BÉ BA', soLuongKg: 3000 }),
      row('d3', { nhaCungCap: 'ĐÀO VỊ THANH', soLuongKg: 500 }),
    ];
    const plan = parseRiceQueryRuleBased('NCC nào giao hôm nay', opts);
    expect(plan.showSupplierSummary).toBe(true);
    const res = executeRiceFilterPlan(rows, [], { ...plan, dateMode: 'all' }, TODAY);
    const ba = res.supplierSummary!.find((s) => s.buyer === 'BÉ BA')!;
    expect(ba.count).toBe(2);
    expect(ba.kg).toBe(4000);
  });
});
