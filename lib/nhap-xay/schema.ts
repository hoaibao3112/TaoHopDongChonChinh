import { z } from 'zod';

export const millingTargetSheetSchema = z.enum(['LUC_1', 'LUC_2', 'LUC_NSX']);

export const millingSourceLotSchema = z.object({
  maLo: z.string().max(100),
  vehicle: z.string().max(200),
  supplier: z.string().max(200),
  riceVariety: z.string().max(100),
  weightKg: z.number().finite(),
  dryWeightHintKg: z.number().finite().nullable(),
  ngayCanIso: z.string().max(20).nullable(),
  sourceKind: z.enum(['fresh', 'dry']),
});

export const millingRecordSchema = z.object({
  id: z.string().min(1).max(120),
  targetSheet: millingTargetSheetSchema,
  ngayThang: z.string().max(20),
  maXay: z.string().max(100),
  doiNhap: z.string().max(120),
  thoRang: z.string().max(120),
  tenPhuongTien: z.string().max(1000),
  diemSay: z.string().max(200),
  khachHang: z.string().max(200),
  maHieu: z.string().max(1000),
  loaiLua: z.string().max(120),
  maLo: z.string().max(1000),
  canDauVaoKg: z.number().finite().nonnegative(),
  luaKhoBonKg: z.number().finite().nonnegative(),
  luaKhoGheKg: z.number().finite().nonnegative(),
  soLuongGaoSayKg: z.number().finite().nonnegative(),
  bonChuaGao: z.string().max(200),
  vao: z.string().max(100),
  bonChuyen: z.string().max(100),
  ngayChuyen: z.string().max(20),
  lau: z.string().max(100),
  thanhTien: z.string().max(100),
  doAm: z.string().max(100),
  ngayXay: z.string().max(20),
  bonLua: z.string().max(100),
  maLau: z.string().max(100),
  donGiaTangBo: z.number().finite().nonnegative().nullable(),
  ghiChu: z.string().max(500),
  sourceStatus: z.enum(['manual', 'from_rice', 'from_xay_incomplete']),
  completed: z.boolean(),
  sourceLots: z.array(millingSourceLotSchema).max(200),
  updatedAt: z.string().max(60),
});

export const millingSavePayloadSchema = z.object({
  monthKey: z.string().regex(/^\d{4}-\d{2}$/),
  targetSheet: millingTargetSheetSchema,
  records: z.array(millingRecordSchema).max(500),
});
