import { z } from 'zod';
import { LICH_DATE_REGEX } from './date-utils';

export const lichHopDongRowSchema = z.object({
  id: z.string().min(1).max(64),
  kcs: z.string().max(50),
  receivingKcs: z.string().max(50).optional(),
  supplier: z.string().max(200),
  contractNo: z.string().max(50),
  season: z.string().max(50),
  riceType: z.string().max(100),
  quantityKg: z.number().nonnegative().max(1_000_000_000),
  pricePerKg: z.number().nonnegative().max(10_000_000),
  location: z.string().max(500),
  note: z.string().max(500),
  receiveVehicle: z.string().max(200),
});

export const lichHopDongPayloadSchema = z.object({
  date: z.string().regex(LICH_DATE_REGEX, 'Ngày phải theo định dạng YYYY-MM-DD'),
  rows: z.array(lichHopDongRowSchema).max(300),
});

export type LichHopDongPayload = z.infer<typeof lichHopDongPayloadSchema>;
