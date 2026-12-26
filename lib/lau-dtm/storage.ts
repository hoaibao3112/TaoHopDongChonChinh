import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { ensureTables, getDbPool } from '@/lib/db';
import {
  buildLauDtmSourceBaseKey,
  calculateLauDtmAmounts,
  getMonthKeyFromIsoDate,
  normalizeLauDtmIoType,
  normalizeLauDtmTeam,
  normalizeWorkDateIso,
} from './calculator';
import {
  DEFAULT_APPROVER_NAME,
  DEFAULT_CONT_OTHER_PRICE,
  DEFAULT_CONT_PRICE,
  DEFAULT_CREATOR_NAME,
  DEFAULT_LAU_DTM_COMMODITIES,
  LauDtmCommodityItem,
  LauDtmEntry,
  LauDtmImportResult,
  LauDtmMonthSettings,
} from './types';
import type { CreateLauDtmEntryInput, UpdateLauDtmEntryInput } from './schema';

function sanitizeMonthKey(raw: string): string {
  const clean = (raw || '').trim();
  return /^\d{4}-\d{2}$/.test(clean) ? clean : '';
}

function getFallbackDir(): string {
  try {
    const dir = path.join(process.cwd(), 'data', 'lau-dtm');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  } catch {
    const tmpDir = '/tmp/lau-dtm-data';
    try {
      if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
      }
    } catch {}
    return tmpDir;
  }
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function sortEntries(entries: LauDtmEntry[]): LauDtmEntry[] {
  return [...entries].sort((a, b) => {
    const dCmp = a.workDate.localeCompare(b.workDate);
    if (dCmp !== 0) return dCmp;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

function mapDbRowToEntry(r: Record<string, unknown>): LauDtmEntry {
  return {
    id: String(r.id),
    sourceKey: String(r.source_key || ''),
    monthKey: String(r.month_key || ''),
    workDate: String(r.work_date || ''),
    team: normalizeLauDtmTeam(r.team),
    ioType: normalizeLauDtmIoType(r.io_type),
    jobDescription: String(r.job_description || ''),
    commodity: String(r.commodity || ''),
    bagCount: Number(r.bag_count ?? 0),
    unitWeightKg:
      r.unit_weight_kg === null || r.unit_weight_kg === undefined ? null : Number(r.unit_weight_kg),
    totalKg: Number(r.total_kg ?? 0),
    manualKgOverride: Boolean(r.manual_kg_override),
    truckScaleKg:
      r.truck_scale_kg === null || r.truck_scale_kg === undefined ? null : Number(r.truck_scale_kg),
    vehiclePlate: String(r.vehicle_plate || ''),
    hasCont: Boolean(r.has_cont),
    containerNo: String(r.container_no || ''),
    contPrice: Number(r.cont_price ?? 0),
    contAmount: Number(r.cont_amount ?? 0),
    truckPrice: Number(r.truck_price ?? 0),
    truckAmount: Number(r.truck_amount ?? 0),
    baggingPalletPrice: Number(r.bagging_pallet_price ?? 0),
    baggingPalletAmount: Number(r.bagging_pallet_amount ?? 0),
    otherPrice: Number(r.other_price ?? 0),
    otherAmount: Number(r.other_amount ?? 0),
    totalAmount: Number(r.total_amount ?? 0),
    isPaidAlready: Boolean(r.is_paid_already),
    note: String(r.note || ''),
    userEdited: Boolean(r.user_edited),
    sortOrder: Number(r.sort_order ?? 0),
    createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : undefined,
    updatedAt: r.updated_at ? new Date(String(r.updated_at)).toISOString() : undefined,
  };
}

function defaultMonthSettings(monthKey: string): LauDtmMonthSettings {
  return {
    monthKey,
    evenDayTeam: 'BÌNH',
    defaultContPrice: DEFAULT_CONT_PRICE,
    defaultContOtherPrice: DEFAULT_CONT_OTHER_PRICE,
    creatorName: DEFAULT_CREATOR_NAME,
    approverName: DEFAULT_APPROVER_NAME,
  };
}

// ─── Commodities Catalog (Danh mục Tên Hàng Hóa) ─────────────────────────────

export async function listLauDtmCommodities(): Promise<LauDtmCommodityItem[]> {
  const defaults: LauDtmCommodityItem[] = DEFAULT_LAU_DTM_COMMODITIES.map((name, idx) => ({
    name,
    sortOrder: idx + 1,
    isDefault: true,
  }));

  const db = getDbPool();
  if (db) {
    try {
      await ensureTables();
      // Seed mặc định an toàn nếu chưa có
      await db.query(
        `INSERT INTO lau_dtm_commodities (name, sort_order, is_default)
         SELECT n, ord, TRUE
         FROM UNNEST($1::text[], $2::int[]) AS t(n, ord)
         ON CONFLICT (name) DO NOTHING`,
        [defaults.map((d) => d.name), defaults.map((d) => d.sortOrder)]
      );
      const res = await db.query(
        `SELECT name, sort_order, is_default, created_at
         FROM lau_dtm_commodities
         ORDER BY sort_order ASC, LOWER(name) ASC`
      );
      return res.rows.map((r) => ({
        name: String(r.name),
        sortOrder: Number(r.sort_order ?? 100),
        isDefault: Boolean(r.is_default),
        createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : undefined,
      }));
    } catch (err) {
      console.warn('[LauDTM DB listCommodities Warning]:', err);
    }
  }

  const filePath = path.join(getFallbackDir(), 'commodities.json');
  const existing = readJsonFile<LauDtmCommodityItem[]>(filePath, []);
  if (existing.length === 0) {
    writeJsonFile(filePath, defaults);
    return defaults;
  }
  return existing;
}

export async function addLauDtmCommodity(rawName: string): Promise<LauDtmCommodityItem[]> {
  const name = rawName.trim();
  if (!name) return listLauDtmCommodities();

  const existingList = await listLauDtmCommodities();
  const duplicate = existingList.find((c) => c.name.toLowerCase() === name.toLowerCase());
  if (duplicate) return existingList;

  const nextSort =
    existingList.reduce((max, item) => Math.max(max, item.sortOrder || 0), 0) + 1;

  const db = getDbPool();
  if (db) {
    try {
      await ensureTables();
      await db.query(
        `INSERT INTO lau_dtm_commodities (name, sort_order, is_default)
         VALUES ($1, $2, FALSE)
         ON CONFLICT (name) DO NOTHING`,
        [name, nextSort]
      );
      return listLauDtmCommodities();
    } catch (err) {
      console.warn('[LauDTM DB addCommodity Warning]:', err);
    }
  }

  const filePath = path.join(getFallbackDir(), 'commodities.json');
  const nextList: LauDtmCommodityItem[] = [
    ...existingList,
    { name, sortOrder: nextSort, isDefault: false, createdAt: new Date().toISOString() },
  ];
  writeJsonFile(filePath, nextList);
  return nextList;
}

export async function deleteLauDtmCommodity(rawName: string): Promise<LauDtmCommodityItem[]> {
  const name = rawName.trim();
  if (!name) return listLauDtmCommodities();

  const db = getDbPool();
  if (db) {
    try {
      await ensureTables();
      await db.query(`DELETE FROM lau_dtm_commodities WHERE name = $1`, [name]);
      return listLauDtmCommodities();
    } catch (err) {
      console.warn('[LauDTM DB deleteCommodity Warning]:', err);
    }
  }

  const filePath = path.join(getFallbackDir(), 'commodities.json');
  const current = await listLauDtmCommodities();
  const next = current.filter((c) => c.name.toLowerCase() !== name.toLowerCase());
  writeJsonFile(filePath, next);
  return next;
}

// ─── Month Settings ──────────────────────────────────────────────────────────

export async function getLauDtmMonthSettings(monthKey: string): Promise<LauDtmMonthSettings> {
  const cleanMonth = sanitizeMonthKey(monthKey) || new Date().toISOString().slice(0, 7);
  const fallback = defaultMonthSettings(cleanMonth);

  const db = getDbPool();
  if (db) {
    try {
      await ensureTables();
      const res = await db.query(
        `SELECT month_key, even_day_team, default_cont_price, default_cont_other_price,
                creator_name, approver_name, updated_at
         FROM lau_dtm_month_settings
         WHERE month_key = $1`,
        [cleanMonth]
      );
      if (res.rows.length > 0) {
        const r = res.rows[0];
        return {
          monthKey: cleanMonth,
          evenDayTeam: normalizeLauDtmTeam(r.even_day_team),
          defaultContPrice: Number(r.default_cont_price ?? DEFAULT_CONT_PRICE),
          defaultContOtherPrice: Number(r.default_cont_other_price ?? DEFAULT_CONT_OTHER_PRICE),
          creatorName: String(r.creator_name || DEFAULT_CREATOR_NAME),
          approverName: String(r.approver_name || DEFAULT_APPROVER_NAME),
          updatedAt: r.updated_at ? new Date(String(r.updated_at)).toISOString() : undefined,
        };
      }
      return fallback;
    } catch (err) {
      console.warn('[LauDTM DB getMonthSettings Warning]:', err);
    }
  }

  const filePath = path.join(getFallbackDir(), `settings-${cleanMonth}.json`);
  return readJsonFile<LauDtmMonthSettings>(filePath, fallback);
}

export async function saveLauDtmMonthSettings(
  settings: LauDtmMonthSettings
): Promise<LauDtmMonthSettings> {
  const cleanMonth = sanitizeMonthKey(settings.monthKey);
  if (!cleanMonth) {
    throw new Error('Tháng cấu hình không hợp lệ');
  }
  const normalized: LauDtmMonthSettings = {
    monthKey: cleanMonth,
    evenDayTeam: normalizeLauDtmTeam(settings.evenDayTeam),
    defaultContPrice: Math.max(0, Number(settings.defaultContPrice ?? DEFAULT_CONT_PRICE)),
    defaultContOtherPrice: Math.max(0, Number(settings.defaultContOtherPrice ?? DEFAULT_CONT_OTHER_PRICE)),
    creatorName: (settings.creatorName || DEFAULT_CREATOR_NAME).trim(),
    approverName: (settings.approverName || DEFAULT_APPROVER_NAME).trim(),
    updatedAt: new Date().toISOString(),
  };

  const db = getDbPool();
  if (db) {
    try {
      await ensureTables();
      await db.query(
        `INSERT INTO lau_dtm_month_settings
          (month_key, even_day_team, default_cont_price, default_cont_other_price, creator_name, approver_name, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (month_key) DO UPDATE SET
           even_day_team = EXCLUDED.even_day_team,
           default_cont_price = EXCLUDED.default_cont_price,
           default_cont_other_price = EXCLUDED.default_cont_other_price,
           creator_name = EXCLUDED.creator_name,
           approver_name = EXCLUDED.approver_name,
           updated_at = NOW()`,
        [
          normalized.monthKey,
          normalized.evenDayTeam,
          normalized.defaultContPrice,
          normalized.defaultContOtherPrice,
          normalized.creatorName,
          normalized.approverName,
        ]
      );
      return normalized;
    } catch (err) {
      console.warn('[LauDTM DB saveMonthSettings Warning]:', err);
    }
  }

  const filePath = path.join(getFallbackDir(), `settings-${cleanMonth}.json`);
  writeJsonFile(filePath, normalized);
  return normalized;
}

// ─── Entries CRUD & Listing ──────────────────────────────────────────────────

export async function listLauDtmMonths(): Promise<string[]> {
  const db = getDbPool();
  if (db) {
    try {
      await ensureTables();
      const res = await db.query(
        `SELECT DISTINCT month_key FROM lau_dtm_entries ORDER BY month_key DESC`
      );
      return res.rows.map((r) => String(r.month_key)).filter((m) => /^\d{4}-\d{2}$/.test(m));
    } catch (err) {
      console.warn('[LauDTM DB listMonths Warning]:', err);
    }
  }

  const dir = getFallbackDir();
  try {
    return fs
      .readdirSync(dir)
      .map((f) => {
        const m = f.match(/^entries-(\d{4}-\d{2})\.json$/);
        return m ? m[1] : '';
      })
      .filter(Boolean)
      .sort()
      .reverse();
  } catch {
    return [];
  }
}

export async function listLauDtmEntriesByMonth(monthKey: string): Promise<LauDtmEntry[]> {
  const cleanMonth = sanitizeMonthKey(monthKey);
  if (!cleanMonth) return [];

  const db = getDbPool();
  if (db) {
    try {
      await ensureTables();
      const res = await db.query(
        `SELECT * FROM lau_dtm_entries WHERE month_key = $1 ORDER BY work_date ASC, sort_order ASC, created_at ASC`,
        [cleanMonth]
      );
      return sortEntries(res.rows.map((r) => mapDbRowToEntry(r as Record<string, unknown>)));
    } catch (err) {
      console.warn('[LauDTM DB listEntries Warning]:', err);
    }
  }

  const filePath = path.join(getFallbackDir(), `entries-${cleanMonth}.json`);
  return sortEntries(readJsonFile<LauDtmEntry[]>(filePath, []));
}

async function upsertEntryDb(entry: LauDtmEntry): Promise<void> {
  const db = getDbPool();
  if (db) {
    await ensureTables();
    await db.query(
      `INSERT INTO lau_dtm_entries (
        id, source_key, month_key, work_date, team, io_type, job_description, commodity,
        bag_count, unit_weight_kg, total_kg, manual_kg_override, truck_scale_kg, vehicle_plate,
        has_cont, container_no, cont_price, cont_amount, truck_price, truck_amount,
        bagging_pallet_price, bagging_pallet_amount, other_price, other_amount, total_amount,
        is_paid_already, note, user_edited, sort_order, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, $11, $12, $13, $14,
        $15, $16, $17, $18, $19, $20,
        $21, $22, $23, $24, $25,
        $26, $27, $28, $29, NOW(), NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        source_key = EXCLUDED.source_key,
        month_key = EXCLUDED.month_key,
        work_date = EXCLUDED.work_date,
        team = EXCLUDED.team,
        io_type = EXCLUDED.io_type,
        job_description = EXCLUDED.job_description,
        commodity = EXCLUDED.commodity,
        bag_count = EXCLUDED.bag_count,
        unit_weight_kg = EXCLUDED.unit_weight_kg,
        total_kg = EXCLUDED.total_kg,
        manual_kg_override = EXCLUDED.manual_kg_override,
        truck_scale_kg = EXCLUDED.truck_scale_kg,
        vehicle_plate = EXCLUDED.vehicle_plate,
        has_cont = EXCLUDED.has_cont,
        container_no = EXCLUDED.container_no,
        cont_price = EXCLUDED.cont_price,
        cont_amount = EXCLUDED.cont_amount,
        truck_price = EXCLUDED.truck_price,
        truck_amount = EXCLUDED.truck_amount,
        bagging_pallet_price = EXCLUDED.bagging_pallet_price,
        bagging_pallet_amount = EXCLUDED.bagging_pallet_amount,
        other_price = EXCLUDED.other_price,
        other_amount = EXCLUDED.other_amount,
        total_amount = EXCLUDED.total_amount,
        is_paid_already = EXCLUDED.is_paid_already,
        note = EXCLUDED.note,
        user_edited = EXCLUDED.user_edited,
        sort_order = EXCLUDED.sort_order,
        updated_at = NOW()`,
      [
        entry.id,
        entry.sourceKey,
        entry.monthKey,
        entry.workDate,
        entry.team,
        entry.ioType,
        entry.jobDescription,
        entry.commodity,
        entry.bagCount,
        entry.unitWeightKg,
        entry.totalKg,
        entry.manualKgOverride,
        entry.truckScaleKg,
        entry.vehiclePlate,
        entry.hasCont,
        entry.containerNo,
        entry.contPrice,
        entry.contAmount,
        entry.truckPrice,
        entry.truckAmount,
        entry.baggingPalletPrice,
        entry.baggingPalletAmount,
        entry.otherPrice,
        entry.otherAmount,
        entry.totalAmount,
        entry.isPaidAlready,
        entry.note,
        entry.userEdited,
        entry.sortOrder,
      ]
    );
    return;
  }

  const filePath = path.join(getFallbackDir(), `entries-${entry.monthKey}.json`);
  const list = readJsonFile<LauDtmEntry[]>(filePath, []);
  const idx = list.findIndex((item) => item.id === entry.id);
  const nowIso = new Date().toISOString();
  const nextEntry = { ...entry, updatedAt: nowIso, createdAt: entry.createdAt || nowIso };
  if (idx >= 0) {
    list[idx] = nextEntry;
  } else {
    list.push(nextEntry);
  }
  writeJsonFile(filePath, sortEntries(list));
}

export async function createLauDtmEntry(input: CreateLauDtmEntryInput): Promise<LauDtmEntry> {
  const workDate = normalizeWorkDateIso(input.workDate);
  const monthKey = getMonthKeyFromIsoDate(workDate);
  if (!workDate || !monthKey) {
    throw new Error('Ngày xuất không hợp lệ');
  }

  const calc = calculateLauDtmAmounts(input);
  const existing = await listLauDtmEntriesByMonth(monthKey);
  const maxSort = existing.reduce((m, e) => Math.max(m, e.sortOrder || 0), 0);
  const baseKey = buildLauDtmSourceBaseKey({
    workDate,
    team: input.team,
    jobDescription: input.jobDescription.trim(),
    commodity: input.commodity.trim(),
    bagCount: calc.bagCount,
    unitWeightKg: calc.unitWeightKg,
    vehiclePlate: (input.vehiclePlate || '').trim(),
    containerNo: calc.containerNo,
  });

  const entry: LauDtmEntry = {
    id: input.id?.trim() || `ldtm-${randomUUID().slice(0, 12)}`,
    sourceKey: input.sourceKey?.trim() || `${baseKey}#manual-${Date.now()}`,
    monthKey,
    workDate,
    team: input.team,
    ioType: input.ioType || '',
    jobDescription: input.jobDescription.trim(),
    commodity: input.commodity.trim(),
    vehiclePlate: (input.vehiclePlate || '').trim(),
    ...calc,
    userEdited: true,
    sortOrder: input.sortOrder ?? maxSort + 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await addLauDtmCommodity(entry.commodity);
  await upsertEntryDb(entry);
  return entry;
}

export async function updateLauDtmEntry(
  input: UpdateLauDtmEntryInput
): Promise<LauDtmEntry | null> {
  let existing: LauDtmEntry | null = null;
  const db = getDbPool();
  if (db) {
    await ensureTables();
    const res = await db.query(`SELECT * FROM lau_dtm_entries WHERE id = $1`, [input.id]);
    if (res.rows.length > 0) {
      existing = mapDbRowToEntry(res.rows[0] as Record<string, unknown>);
    }
  } else {
    const months = await listLauDtmMonths();
    for (const m of months) {
      const items = await listLauDtmEntriesByMonth(m);
      const found = items.find((item) => item.id === input.id);
      if (found) {
        existing = found;
        break;
      }
    }
  }

  if (!existing) return null;

  const nextWorkDate =
    input.workDate !== undefined ? normalizeWorkDateIso(input.workDate) || existing.workDate : existing.workDate;
  const nextMonthKey = getMonthKeyFromIsoDate(nextWorkDate) || existing.monthKey;
  const oldMonthKey = existing.monthKey;

  const mergedCalc = calculateLauDtmAmounts({
    bagCount: input.bagCount !== undefined ? input.bagCount : existing.bagCount,
    unitWeightKg:
      input.unitWeightKg !== undefined ? input.unitWeightKg : existing.unitWeightKg,
    totalKg: input.totalKg !== undefined ? input.totalKg : existing.totalKg,
    manualKgOverride:
      input.manualKgOverride !== undefined ? input.manualKgOverride : existing.manualKgOverride,
    truckScaleKg:
      input.truckScaleKg !== undefined ? input.truckScaleKg : existing.truckScaleKg,
    hasCont: input.hasCont !== undefined ? input.hasCont : existing.hasCont,
    containerNo: input.containerNo !== undefined ? input.containerNo : existing.containerNo,
    contPrice: input.contPrice !== undefined ? input.contPrice : existing.contPrice,
    truckPrice: input.truckPrice !== undefined ? input.truckPrice : existing.truckPrice,
    baggingPalletPrice:
      input.baggingPalletPrice !== undefined
        ? input.baggingPalletPrice
        : existing.baggingPalletPrice,
    otherPrice: input.otherPrice !== undefined ? input.otherPrice : existing.otherPrice,
    isPaidAlready:
      input.isPaidAlready !== undefined ? input.isPaidAlready : existing.isPaidAlready,
    note: input.note !== undefined ? input.note : existing.note,
  });

  const updated: LauDtmEntry = {
    ...existing,
    monthKey: nextMonthKey,
    workDate: nextWorkDate,
    team: input.team !== undefined ? input.team : existing.team,
    ioType: input.ioType !== undefined ? input.ioType : existing.ioType,
    jobDescription:
      input.jobDescription !== undefined
        ? input.jobDescription.trim()
        : existing.jobDescription,
    commodity: input.commodity !== undefined ? input.commodity.trim() : existing.commodity,
    vehiclePlate:
      input.vehiclePlate !== undefined ? input.vehiclePlate.trim() : existing.vehiclePlate,
    ...mergedCalc,
    userEdited: true,
    sortOrder: input.sortOrder !== undefined ? input.sortOrder : existing.sortOrder,
    updatedAt: new Date().toISOString(),
  };

  if (updated.commodity) {
    await addLauDtmCommodity(updated.commodity);
  }

  // Nếu fallback JSON và đổi sang tháng khác thì xóa khỏi tháng cũ trước
  if (!db && oldMonthKey !== nextMonthKey) {
    const oldFilePath = path.join(getFallbackDir(), `entries-${oldMonthKey}.json`);
    const oldList = readJsonFile<LauDtmEntry[]>(oldFilePath, []).filter(
      (item) => item.id !== updated.id
    );
    writeJsonFile(oldFilePath, oldList);
  }

  await upsertEntryDb(updated);
  return updated;
}

export async function deleteLauDtmEntry(id: string): Promise<{ deleted: boolean; monthKey?: string }> {
  const cleanId = (id || '').trim();
  if (!cleanId) return { deleted: false };

  const db = getDbPool();
  if (db) {
    try {
      await ensureTables();
      const res = await db.query(
        `DELETE FROM lau_dtm_entries WHERE id = $1 RETURNING month_key`,
        [cleanId]
      );
      if ((res.rowCount ?? 0) > 0) {
        return { deleted: true, monthKey: String(res.rows[0].month_key || '') };
      }
      return { deleted: false };
    } catch (err) {
      console.warn('[LauDTM DB deleteEntry Warning]:', err);
    }
  }

  const months = await listLauDtmMonths();
  for (const m of months) {
    const filePath = path.join(getFallbackDir(), `entries-${m}.json`);
    const items = readJsonFile<LauDtmEntry[]>(filePath, []);
    const filtered = items.filter((item) => item.id !== cleanId);
    if (filtered.length !== items.length) {
      writeJsonFile(filePath, filtered);
      return { deleted: true, monthKey: m };
    }
  }
  return { deleted: false };
}

/**
 * Hợp nhất an toàn dữ liệu nạp từ file Excel YLINH...xlsx:
 * - Bảo toàn 100% dòng đã sửa/nhập tay (`userEdited = true`) và dòng ở các tháng khác.
 * - Chỉ cập nhật dòng chưa từng chỉnh tay khớp theo `sourceKey`, và thêm mới các dòng chưa có.
 */
export async function mergeImportedLauDtmEntries(
  importedEntries: LauDtmEntry[]
): Promise<LauDtmImportResult> {
  if (importedEntries.length === 0) {
    return {
      addedCount: 0,
      updatedCount: 0,
      preservedEditedCount: 0,
      skippedCount: 0,
      importedMonths: [],
      addedCommodities: [],
      message: 'Không tìm thấy dòng công việc hợp lệ trong file Excel.',
    };
  }

  const existingCommodities = await listLauDtmCommodities();
  const existingCommoditySet = new Set(existingCommodities.map((c) => c.name.toLowerCase()));
  const addedCommodities: string[] = [];

  for (const item of importedEntries) {
    const c = item.commodity.trim();
    if (c && !existingCommoditySet.has(c.toLowerCase())) {
      await addLauDtmCommodity(c);
      existingCommoditySet.add(c.toLowerCase());
      addedCommodities.push(c);
    }
  }

  const byMonth = new Map<string, LauDtmEntry[]>();
  for (const item of importedEntries) {
    const list = byMonth.get(item.monthKey) || [];
    list.push(item);
    byMonth.set(item.monthKey, list);
  }

  let addedCount = 0;
  let updatedCount = 0;
  let preservedEditedCount = 0;
  let skippedCount = 0;
  const importedMonths = Array.from(byMonth.keys()).sort().reverse();

  for (const [monthKey, incoming] of byMonth.entries()) {
    const current = await listLauDtmEntriesByMonth(monthKey);
    const bySourceKey = new Map<string, LauDtmEntry>();
    for (const row of current) {
      if (row.sourceKey) bySourceKey.set(row.sourceKey, row);
    }

    const toSave: LauDtmEntry[] = [];
    for (const item of incoming) {
      const existing = bySourceKey.get(item.sourceKey) || current.find((r) => r.id === item.id);
      if (!existing) {
        toSave.push({ ...item, userEdited: false });
        addedCount += 1;
      } else if (existing.userEdited) {
        preservedEditedCount += 1;
      } else {
        // Kiểm tra xem có thay đổi thực sự không
        const changed =
          existing.jobDescription !== item.jobDescription ||
          existing.commodity !== item.commodity ||
          existing.bagCount !== item.bagCount ||
          existing.totalKg !== item.totalKg ||
          existing.totalAmount !== item.totalAmount ||
          existing.note !== item.note ||
          existing.team !== item.team;
        if (changed) {
          toSave.push({
            ...item,
            id: existing.id,
            createdAt: existing.createdAt,
            userEdited: false,
          });
          updatedCount += 1;
        } else {
          skippedCount += 1;
        }
      }
    }

    const db = getDbPool();
    if (db) {
      for (const entry of toSave) {
        await upsertEntryDb(entry);
      }
    } else if (toSave.length > 0) {
      const mergedMap = new Map<string, LauDtmEntry>(current.map((e) => [e.id, e]));
      for (const entry of toSave) {
        mergedMap.set(entry.id, entry);
      }
      const filePath = path.join(getFallbackDir(), `entries-${monthKey}.json`);
      writeJsonFile(filePath, sortEntries(Array.from(mergedMap.values())));
    }
  }

  const msgParts = [`Đã nạp ${addedCount} dòng mới`];
  if (updatedCount > 0) msgParts.push(`cập nhật ${updatedCount} dòng chưa chỉnh`);
  if (preservedEditedCount > 0) msgParts.push(`giữ nguyên ${preservedEditedCount} dòng đã chỉnh tay`);
  if (skippedCount > 0) msgParts.push(`bỏ qua ${skippedCount} dòng trùng không đổi`);

  return {
    addedCount,
    updatedCount,
    preservedEditedCount,
    skippedCount,
    importedMonths,
    addedCommodities,
    message: msgParts.join(' • '),
  };
}

/**
 * Khôi phục trạng thái 1 tháng từ snapshot trong lịch sử (PayrollSaveStatusBadge).
 */
export async function restoreLauDtmMonthSnapshot(
  monthKey: string,
  entries: LauDtmEntry[],
  settings?: LauDtmMonthSettings
): Promise<LauDtmEntry[]> {
  const cleanMonth = sanitizeMonthKey(monthKey);
  if (!cleanMonth) {
    throw new Error('Tháng khôi phục không hợp lệ');
  }

  const sanitizedEntries: LauDtmEntry[] = sortEntries(
    entries.map((raw, idx) => {
      const workDate = normalizeWorkDateIso(raw.workDate) || `${cleanMonth}-01`;
      const calc = calculateLauDtmAmounts(raw);
      return {
        ...raw,
        id: raw.id || `ldtm-restore-${idx}-${randomUUID().slice(0, 6)}`,
        sourceKey: raw.sourceKey || raw.id || `ldtm-restore-${idx}`,
        monthKey: cleanMonth,
        workDate,
        team: normalizeLauDtmTeam(raw.team),
        ioType: normalizeLauDtmIoType(raw.ioType),
        jobDescription: String(raw.jobDescription || '').trim() || 'Công việc khôi phục',
        commodity: String(raw.commodity || '').trim() || 'Gạo',
        vehiclePlate: String(raw.vehiclePlate || '').trim(),
        ...calc,
        userEdited: Boolean(raw.userEdited ?? true),
        sortOrder: Number.isFinite(raw.sortOrder) ? raw.sortOrder : idx + 1,
      };
    })
  );

  const db = getDbPool();
  if (db) {
    await ensureTables();
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(`DELETE FROM lau_dtm_entries WHERE month_key = $1`, [cleanMonth]);
      for (const entry of sanitizedEntries) {
        await client.query(
          `INSERT INTO lau_dtm_entries (
            id, source_key, month_key, work_date, team, io_type, job_description, commodity,
            bag_count, unit_weight_kg, total_kg, manual_kg_override, truck_scale_kg, vehicle_plate,
            has_cont, container_no, cont_price, cont_amount, truck_price, truck_amount,
            bagging_pallet_price, bagging_pallet_amount, other_price, other_amount, total_amount,
            is_paid_already, note, user_edited, sort_order, created_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8,
            $9, $10, $11, $12, $13, $14,
            $15, $16, $17, $18, $19, $20,
            $21, $22, $23, $24, $25,
            $26, $27, $28, $29, NOW(), NOW()
          )`,
          [
            entry.id,
            entry.sourceKey,
            entry.monthKey,
            entry.workDate,
            entry.team,
            entry.ioType,
            entry.jobDescription,
            entry.commodity,
            entry.bagCount,
            entry.unitWeightKg,
            entry.totalKg,
            entry.manualKgOverride,
            entry.truckScaleKg,
            entry.vehiclePlate,
            entry.hasCont,
            entry.containerNo,
            entry.contPrice,
            entry.contAmount,
            entry.truckPrice,
            entry.truckAmount,
            entry.baggingPalletPrice,
            entry.baggingPalletAmount,
            entry.otherPrice,
            entry.otherAmount,
            entry.totalAmount,
            entry.isPaidAlready,
            entry.note,
            entry.userEdited,
            entry.sortOrder,
          ]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  } else {
    const filePath = path.join(getFallbackDir(), `entries-${cleanMonth}.json`);
    writeJsonFile(filePath, sanitizedEntries);
  }

  if (settings) {
    await saveLauDtmMonthSettings({ ...settings, monthKey: cleanMonth });
  }

  return sanitizedEntries;
}
