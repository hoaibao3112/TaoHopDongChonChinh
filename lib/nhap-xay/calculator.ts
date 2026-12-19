import { removeVietnameseTones } from '../dang-tai/unaccent';
import type {
  MillingRecord,
  MillingTargetSheet,
  PendingRiceLotRow,
  PendingXayIncompleteRow,
} from './types';

export interface MillingComputedMetrics {
  tongLuaKhoKg: number;
  tyLeThuHoiLuaKho: number | null;
  tlThuHoiDauVao: number | null;
  chenhLechKg: number;
  phanTramMatSauSay: number | null;
  thuHoiTrauPer20: number | null;
  tongThuTrauKg: number | null;
  thanhTienTangBo: number | null;
}

/** Tính toàn bộ 6+ chỉ số công thức y hệt Excel của LỨC 1, LỨC 2 và LỨC NSX. */
export function computeMillingMetrics(rec: MillingRecord): MillingComputedMetrics {
  const canDauVao = Number(rec.canDauVaoKg) || 0;
  const lkBon = Number(rec.luaKhoBonKg) || 0;
  const lkGhe = Number(rec.luaKhoGheKg) || 0;
  const tongLuaKhoKg = lkBon + lkGhe;
  const gaoSay = Number(rec.soLuongGaoSayKg) || 0;

  const tyLeThuHoiLuaKho = tongLuaKhoKg > 0 && gaoSay > 0 ? (gaoSay / tongLuaKhoKg) * 20 : null;
  const tlThuHoiDauVao = canDauVao > 0 && gaoSay > 0 ? (gaoSay / canDauVao) * 20 : null;
  const chenhLechKg = tongLuaKhoKg - canDauVao;
  const phanTramMatSauSay =
    canDauVao > 0 ? ((canDauVao - tongLuaKhoKg) / canDauVao) * 100 : null;
  const thuHoiTrauPer20 = tyLeThuHoiLuaKho != null ? 20 - tyLeThuHoiLuaKho : null;

  let tongThuTrauKg: number | null = null;
  if (tongLuaKhoKg > 0 && gaoSay > 0) {
    if (rec.targetSheet === 'LUC_2') {
      tongThuTrauKg = tongLuaKhoKg - gaoSay;
    } else if (thuHoiTrauPer20 != null) {
      tongThuTrauKg = thuHoiTrauPer20 * (tongLuaKhoKg / 20);
    }
  }

  const thanhTienTangBo =
    rec.donGiaTangBo != null && rec.donGiaTangBo > 0 && tongLuaKhoKg > 0
      ? tongLuaKhoKg * rec.donGiaTangBo
      : null;

  return {
    tongLuaKhoKg,
    tyLeThuHoiLuaKho,
    tlThuHoiDauVao,
    chenhLechKg,
    phanTramMatSauSay,
    thuHoiTrauPer20,
    tongThuTrauKg,
    thanhTienTangBo,
  };
}

function varietyCodeForMaXay(loaiLua: string): string {
  const ascii = removeVietnameseTones(loaiLua || '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
  if (!ascii) return 'OM';
  if (ascii.includes('ST24VT') || ascii.includes('STVT')) return 'STVT';
  if (ascii.includes('ST25DL') || ascii.includes('STDL')) return 'STĐL';
  if (ascii.includes('DT8') && ascii.includes('LAN')) return 'ĐTLAN';
  if (ascii.includes('DT8')) return 'ĐT';
  if (ascii.includes('5451')) return '5451';
  if (ascii.includes('OM18')) return 'OM';
  return ascii.slice(0, 6);
}

/** Gợi ý Mã Xay theo đúng quy tắc đặt mã hiện tại của M1 / M2 / NSX. */
export function suggestMaXay(
  targetSheet: MillingTargetSheet,
  loaiLua: string,
  dateIso: string,
  existingRecords: MillingRecord[]
): string {
  const prefix =
    targetSheet === 'LUC_1' ? 'M1' : targetSheet === 'LUC_2' ? 'M2' : 'NSX';
  const varCode = varietyCodeForMaXay(loaiLua);
  const m = (dateIso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const datePart = m ? `${m[3]}${m[2]}${m[1].slice(2)}` : '000000';
  const base = `${prefix}${varCode}${datePart}`;

  let maxSeq = 0;
  for (const r of existingRecords) {
    if (r.maXay.startsWith(base)) {
      const tail = Number(r.maXay.slice(base.length));
      if (Number.isFinite(tail) && tail > maxSeq) maxSeq = tail;
    }
  }
  return `${base}${String(maxSeq + 1).padStart(2, '0')}`;
}

export function uniqueJoinedLines(values: string[]): string {
  return Array.from(
    new Set(
      values
        .flatMap((v) => v.split(/\r?\n/))
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ).join('\n');
}

/** Tạo 1 phiếu MillingRecord từ 1 hoặc nhiều lô File Lúa (tự gom xe thành 1 ô). */
export function buildRecordFromRiceLots(
  lots: PendingRiceLotRow[],
  targetSheet: MillingTargetSheet,
  options: {
    ngayThang: string;
    vehiclePrefix?: string;
    existingRecords?: MillingRecord[];
  }
): MillingRecord {
  const allVehicles = lots.map((l) => l.vehicle.trim()).filter(Boolean);
  const uniqueVehicles = uniqueJoinedLines(allVehicles);
  const isMultiVehicle = lots.length > 1 || lots.some((l) => l.isVehicle);
  const prefix = (options.vehiclePrefix ?? (lots.length > 1 ? 'Vô bồn:' : '')).trim();
  const tenPhuongTien =
    isMultiVehicle && prefix && !uniqueVehicles.toUpperCase().startsWith(prefix.toUpperCase())
      ? `${prefix}\n${uniqueVehicles}`
      : uniqueVehicles;

  const first = lots[0];
  const loaiLua = uniqueJoinedLines(lots.map((l) => l.riceVariety)).split('\n')[0] || '';
  const diemSay =
    uniqueJoinedLines(lots.map((l) => l.diemSay)).split('\n')[0] ||
    (first?.sourceKind === 'dry' ? 'Lúa khô' : '');
  const doiNhap = uniqueJoinedLines(lots.map((l) => l.doiNhap)).split('\n')[0] || '';
  const canDauVaoKg = Math.round(lots.reduce((s, l) => s + l.weightKg, 0));

  const dryHints = lots
    .map((l) => l.dryWeightHintKg)
    .filter((v): v is number => v != null && v > 0);
  const luaKhoGheKg =
    dryHints.length === lots.length && dryHints.length > 0
      ? Math.round(dryHints.reduce((s, v) => s + v, 0))
      : 0;

  const ngayXay = lots.find((l) => l.suggestedXayDateIso)?.suggestedXayDateIso || '';

  const sharedMaLau = Array.from(
    new Set(lots.map((l) => (l.maLau || '').trim()).filter(Boolean))
  );
  const maLau =
    sharedMaLau.length === 1
      ? sharedMaLau[0]
      : canDauVaoKg > 0
        ? String(canDauVaoKg)
        : '';

  return {
    id: `nx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    targetSheet,
    ngayThang: options.ngayThang || first?.ngayCanIso || new Date().toISOString().slice(0, 10),
    maXay: suggestMaXay(
      targetSheet,
      loaiLua,
      options.ngayThang || first?.ngayCanIso || '',
      options.existingRecords ?? []
    ),
    doiNhap,
    thoRang: '',
    tenPhuongTien,
    diemSay,
    khachHang: targetSheet === 'LUC_NSX' ? 'CHƠN CHÍNH' : 'Chơn Chính',
    maHieu: uniqueJoinedLines(lots.map((l) => l.supplier)),
    loaiLua,
    maLo: uniqueJoinedLines(lots.map((l) => l.maLo)),
    canDauVaoKg,
    luaKhoBonKg: 0,
    luaKhoGheKg,
    soLuongGaoSayKg: 0,
    bonChuaGao: '',
    vao: '',
    bonChuyen: '',
    ngayChuyen: '',
    lau: '',
    thanhTien: '',
    doAm: '',
    ngayXay,
    bonLua: '',
    maLau,
    donGiaTangBo: null,
    ghiChu: '',
    sourceStatus: 'from_rice',
    completed: false,
    sourceLots: lots.map((l) => ({
      maLo: l.maLo,
      vehicle: l.vehicle,
      supplier: l.supplier,
      riceVariety: l.riceVariety,
      weightKg: l.weightKg,
      dryWeightHintKg: l.dryWeightHintKg,
      ngayCanIso: l.ngayCanIso,
      sourceKind: l.sourceKind,
    })),
    updatedAt: new Date().toISOString(),
  };
}

export function buildRecordFromIncompleteXay(row: PendingXayIncompleteRow): MillingRecord {
  return {
    id: `nx-${row.targetSheet}-${row.excelRowNumber}-${Date.now().toString(36)}`,
    targetSheet: row.targetSheet,
    ngayThang: row.ngayThang,
    maXay: row.maXay,
    doiNhap: row.doiNhap,
    thoRang: row.thoRang,
    tenPhuongTien: row.tenPhuongTien,
    diemSay: row.diemSay,
    khachHang: row.khachHang || (row.targetSheet === 'LUC_NSX' ? 'CHƠN CHÍNH' : 'Chơn Chính'),
    maHieu: row.maHieu,
    loaiLua: row.loaiLua,
    maLo: row.maLo,
    canDauVaoKg: row.canDauVaoKg,
    luaKhoBonKg: row.luaKhoBonKg,
    luaKhoGheKg: row.luaKhoGheKg || (row.dryWeightHintKg ? Math.round(row.dryWeightHintKg) : 0),
    soLuongGaoSayKg: row.soLuongGaoSayKg,
    bonChuaGao: row.bonChuaGao,
    vao: row.vao,
    bonChuyen: row.bonChuyen,
    ngayChuyen: row.ngayChuyen,
    lau: row.lau,
    thanhTien: row.thanhTien,
    doAm: row.doAm,
    ngayXay: row.ngayXay,
    bonLua: row.bonLua,
    maLau: row.maLau,
    donGiaTangBo: row.donGiaTangBo,
    ghiChu: row.ghiChu,
    sourceStatus: 'from_xay_incomplete',
    completed: false,
    sourceLots: [],
    updatedAt: new Date().toISOString(),
  };
}

/** Đọc đúng quy chuẩn TSV khi ô có ký tự xuống dòng (\n): bọc trong "..." và escape "" bên trong. */
export function formatTsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  const str = String(raw);
  if (str.includes('\n') || str.includes('\r') || str.includes('\t') || str.includes('"')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export interface XayCopyPayloads {
  block1Label: string;
  block1Tsv: string;
  block2Label: string;
  block2Tsv: string;
  block3Label: string;
  block3Tsv: string;
  noteLabel: string;
  noteTsv: string;
}

/**
 * Tạo 3 khối Copy + Ghi chú tách biệt theo đúng cột nhập của từng sheet LỨC 1 / LỨC 2 / LỨC NSX,
 * bảo toàn 100% các cột công thức Excel nằm xen giữa (Tổng Lúa Khô, Tỷ lệ thu hồi, Hao hụt, Trấu).
 */
export function buildXayCopyPayloads(
  records: MillingRecord[],
  targetSheet: MillingTargetSheet
): XayCopyPayloads {
  const toExcelDate = (iso: string) => {
    const m = (iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[1]}-${m[2]}-${m[3]}` : iso;
  };
  const numOrBlank = (n: number | null | undefined) => (n && n > 0 ? Math.round(n) : '');

  const block1Rows = records.map((r) => {
    const base =
      targetSheet === 'LUC_NSX'
        ? [
            toExcelDate(r.ngayThang),
            r.maXay,
            r.doiNhap,
            r.thoRang,
            r.tenPhuongTien,
            r.diemSay,
            r.khachHang,
            r.maHieu,
            r.loaiLua,
            r.maLo,
            numOrBlank(r.canDauVaoKg),
            numOrBlank(r.luaKhoBonKg),
            numOrBlank(r.luaKhoGheKg),
          ]
        : [
            toExcelDate(r.ngayThang),
            r.maXay,
            r.doiNhap,
            r.tenPhuongTien,
            r.diemSay,
            r.khachHang,
            r.maHieu,
            r.loaiLua,
            r.maLo,
            numOrBlank(r.canDauVaoKg),
            numOrBlank(r.luaKhoBonKg),
            numOrBlank(r.luaKhoGheKg),
          ];
    return base.map(formatTsvCell).join('\t');
  });

  const block2Rows = records.map((r) => formatTsvCell(numOrBlank(r.soLuongGaoSayKg)));

  const block3Rows = records.map((r) => {
    let cols: (string | number | null | undefined)[];
    if (targetSheet === 'LUC_2') {
      cols = [
        r.bonChuaGao,
        r.vao,
        r.bonChuyen,
        toExcelDate(r.ngayChuyen),
        r.lau,
        r.thanhTien,
        r.doAm,
        toExcelDate(r.ngayXay),
        r.bonLua,
        r.maLau,
        r.donGiaTangBo != null && r.donGiaTangBo > 0 ? r.donGiaTangBo : '',
      ];
    } else {
      cols = [
        r.bonChuaGao,
        r.vao,
        r.lau,
        r.thanhTien,
        r.doAm,
        toExcelDate(r.ngayXay),
        r.bonLua,
        r.maLau,
        r.donGiaTangBo != null && r.donGiaTangBo > 0 ? r.donGiaTangBo : '',
      ];
    }
    return cols.map(formatTsvCell).join('\t');
  });

  const noteRows = records.map((r) => formatTsvCell(r.ghiChu));

  if (targetSheet === 'LUC_NSX') {
    return {
      block1Label: 'Cột B → N (Ngày Tháng → Lúa Khô Ghe)',
      block1Tsv: block1Rows.join('\n'),
      block2Label: 'Cột P (Số Lượng Gạo Sầy)',
      block2Tsv: block2Rows.join('\n'),
      block3Label: 'Cột U → AC (Bồn Chứa → Đơn giá tăng bo)',
      block3Tsv: block3Rows.join('\n'),
      noteLabel: 'Cột AG (Ghi chú)',
      noteTsv: noteRows.join('\n'),
    };
  }

  return {
    block1Label: 'Cột B → M (Ngày Tháng → Lúa Khô Ghe)',
    block1Tsv: block1Rows.join('\n'),
    block2Label: 'Cột O (Số Lượng Gạo Sầy)',
    block2Tsv: block2Rows.join('\n'),
    block3Label:
      targetSheet === 'LUC_2'
        ? 'Cột T → AE (Bồn Chứa → Đơn giá tăng bo)'
        : 'Cột T → AB (Bồn Chứa → Đơn giá tăng bo)',
    block3Tsv: block3Rows.join('\n'),
    noteLabel: targetSheet === 'LUC_2' ? 'Cột AH (Ghi chú)' : 'Cột AF (Ghi chú)',
    noteTsv: noteRows.join('\n'),
  };
}
