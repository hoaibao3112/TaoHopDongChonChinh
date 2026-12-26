import { z } from 'zod';

export const lauDtmTeamSchema = z.enum(['BÌNH', 'TÈO']);
export const lauDtmIoTypeSchema = z.enum(['', 'N', 'X']);

export const lauDtmMonthKeySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}$/, 'Tháng phải đúng định dạng YYYY-MM');

export const lauDtmWorkDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày xuất phải đúng định dạng YYYY-MM-DD');

const lauDtmEntryBaseObject = z.object({
  id: z.string().trim().max(80).optional(),
  sourceKey: z.string().trim().max(120).optional(),
  workDate: lauDtmWorkDateSchema,
  team: lauDtmTeamSchema,
  ioType: lauDtmIoTypeSchema,
  jobDescription: z.string().trim().min(1, 'Vui lòng nhập nội dung công việc').max(500),
  commodity: z.string().trim().min(1, 'Vui lòng chọn hoặc nhập tên hàng hóa').max(120),
  bagCount: z.coerce.number().min(0, 'Số lượng bao phải >= 0').max(1_000_000),
  unitWeightKg: z.coerce.number().min(0, 'Tịnh (kg) phải >= 0').max(10_000).nullable(),
  totalKg: z.coerce.number().min(0, 'Số lượng (kg) phải >= 0').max(100_000_000).nullable(),
  manualKgOverride: z.boolean(),
  truckScaleKg: z.coerce.number().min(0, 'Cân xe phải >= 0').max(100_000_000).nullable(),
  vehiclePlate: z.string().trim().max(80),
  hasCont: z.boolean(),
  containerNo: z.string().trim().max(80),
  contPrice: z.coerce.number().min(0).max(1_000_000),
  truckPrice: z.coerce.number().min(0).max(1_000_000),
  baggingPalletPrice: z.coerce.number().min(0).max(1_000_000),
  otherPrice: z.coerce.number().min(0).max(1_000_000),
  isPaidAlready: z.boolean(),
  note: z.string().trim().max(500),
  sortOrder: z.coerce.number().int().min(0).optional(),
});

export const createLauDtmEntrySchema = lauDtmEntryBaseObject.extend({
  ioType: lauDtmIoTypeSchema.optional().default(''),
  unitWeightKg: z.coerce.number().min(0, 'Tịnh (kg) phải >= 0').max(10_000).nullable().optional(),
  totalKg: z.coerce.number().min(0, 'Số lượng (kg) phải >= 0').max(100_000_000).nullable().optional(),
  manualKgOverride: z.boolean().optional().default(false),
  truckScaleKg: z.coerce.number().min(0, 'Cân xe phải >= 0').max(100_000_000).nullable().optional(),
  vehiclePlate: z.string().trim().max(80).optional().default(''),
  hasCont: z.boolean().optional().default(false),
  containerNo: z.string().trim().max(80).optional().default(''),
  contPrice: z.coerce.number().min(0).max(1_000_000).optional().default(0),
  truckPrice: z.coerce.number().min(0).max(1_000_000).optional().default(0),
  baggingPalletPrice: z.coerce.number().min(0).max(1_000_000).optional().default(0),
  otherPrice: z.coerce.number().min(0).max(1_000_000).optional().default(0),
  isPaidAlready: z.boolean().optional().default(false),
  note: z.string().trim().max(500).optional().default(''),
});

// .partial() trên object KHÔNG có .default() để trường không gửi lên giữ nguyên undefined
export const updateLauDtmEntrySchema = lauDtmEntryBaseObject.partial().extend({
  id: z.string().trim().min(1, 'Thiếu ID dòng cần cập nhật').max(80),
});

export const lauDtmCommoditySchema = z.object({
  name: z.string().trim().min(1, 'Tên hàng hóa không được trống').max(120),
});

export const lauDtmMonthSettingsSchema = z.object({
  monthKey: lauDtmMonthKeySchema,
  evenDayTeam: lauDtmTeamSchema,
  defaultContPrice: z.coerce.number().min(0).max(100_000).default(25),
  defaultContOtherPrice: z.coerce.number().min(0).max(100_000).default(5),
  creatorName: z.string().trim().max(120).optional().default('Lê Thị Ngọc'),
  approverName: z.string().trim().max(120).optional().default('Huỳnh Anh Phát Thịnh'),
});

export const lauDtmExportSchema = z.object({
  monthKey: lauDtmMonthKeySchema,
  team: lauDtmTeamSchema,
  entries: z.array(z.any()).optional(),
  creatorName: z.string().trim().max(120).optional(),
  approverName: z.string().trim().max(120).optional(),
});

export type CreateLauDtmEntryInput = z.infer<typeof createLauDtmEntrySchema>;
export type UpdateLauDtmEntryInput = z.infer<typeof updateLauDtmEntrySchema>;
export type LauDtmMonthSettingsInput = z.infer<typeof lauDtmMonthSettingsSchema>;
