import { Pool } from 'pg';
import { XeDangTai } from './dang-tai/types';
import { TaiXeEntry } from './dang-tai/driverTypes';

let pool: Pool | null = null;

export function normalizeConnectionString(raw: string): string {
  let str = raw.trim();
  if ((str.startsWith('"') && str.endsWith('"')) || (str.startsWith("'") && str.endsWith("'"))) {
    str = str.slice(1, -1).trim();
  }
  const protoMatch = str.match(/^(postgres(?:ql)?:\/\/)(.*)$/);
  if (!protoMatch) return str;
  const rest = protoMatch[2];
  const lastAtIdx = rest.lastIndexOf('@');
  if (lastAtIdx === -1) return str;

  const authPart = rest.slice(0, lastAtIdx);
  const hostPart = rest.slice(lastAtIdx + 1);

  const colonIdx = authPart.indexOf(':');
  if (colonIdx === -1) return str;

  const user = authPart.slice(0, colonIdx);
  const pass = authPart.slice(colonIdx + 1);

  let decodedPass = pass;
  try {
    decodedPass = decodeURIComponent(pass);
  } catch { }
  const encodedPass = encodeURIComponent(decodedPass);

  return `${protoMatch[1]}${user}:${encodedPass}@${hostPart}`;
}

export function getDbPool(): Pool | null {
  const rawConnectionString = process.env.DATABASE_URL || process.env.DIRECT_URL;
  if (!rawConnectionString) {
    return null;
  }

  const connectionString = normalizeConnectionString(rawConnectionString);

  if (!pool) {
    pool = new Pool({
      connectionString,
      ssl: {
        rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true',
      },
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });
  }

  return pool;
}

let tablesEnsured = false;
export async function ensureTables(): Promise<void> {
  if (tablesEnsured) return;
  const db = getDbPool();
  if (!db) return;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS dang_tai_records (
        date VARCHAR(20) PRIMARY KEY,
        items JSONB NOT NULL DEFAULT '[]'::jsonb,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS dang_tai_drivers (
        id VARCHAR(100) PRIMARY KEY,
        ten VARCHAR(255) NOT NULL,
        sdt VARCHAR(50) NOT NULL,
        name_search VARCHAR(255) NOT NULL,
        bien_so_thuong_chay VARCHAR(50),
        ghi_chu TEXT,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS dang_tai_customers (
        name VARCHAR(255) PRIMARY KEY,
        count INT DEFAULT 0,
        name_search VARCHAR(255) NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS dang_tai_customer_aliases (
        alias VARCHAR(255) PRIMARY KEY,
        target_name VARCHAR(255) NOT NULL,
        alias_search VARCHAR(255) NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS husk_monthly_records (
        month_key VARCHAR(20) PRIMARY KEY,
        items JSONB NOT NULL DEFAULT '[]'::jsonb,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS app_role_passwords (
        role_key VARCHAR(32) PRIMARY KEY,
        password_value VARCHAR(255) NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS vehicle_board_state (
        board_key VARCHAR(32) PRIMARY KEY,
        state JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS vehicle_daily_plans (
        plan_date VARCHAR(20) PRIMARY KEY,
        plan JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS contract_schedules (
        schedule_key VARCHAR(32) PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS payroll_tab_states (
        state_key VARCHAR(80) PRIMARY KEY,
        tab_key VARCHAR(40) NOT NULL,
        month_key VARCHAR(20) NOT NULL,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS payroll_export_history (
        id VARCHAR(80) PRIMARY KEY,
        tab_key VARCHAR(40) NOT NULL,
        month_key VARCHAR(32) NOT NULL,
        facility_key VARCHAR(20) NOT NULL DEFAULT '',
        file_name VARCHAR(255) NOT NULL,
        source_file_name VARCHAR(255) NOT NULL DEFAULT '',
        summary JSONB NOT NULL DEFAULT '{}'::jsonb,
        state_snapshot JSONB NOT NULL,
        export_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        exported_by VARCHAR(64) NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_payroll_export_history_tab_created
        ON payroll_export_history (tab_key, created_at DESC);
      CREATE TABLE IF NOT EXISTS contract_workbook_backups (
        id VARCHAR(80) PRIMARY KEY,
        file_name VARCHAR(255) NOT NULL,
        file_size_bytes INT NOT NULL,
        sha256 VARCHAR(64) NOT NULL,
        source_note VARCHAR(255) NOT NULL DEFAULT '',
        created_by VARCHAR(64) NOT NULL DEFAULT '',
        file_data BYTEA NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_contract_workbook_backups_created
        ON contract_workbook_backups (created_at DESC);
      CREATE TABLE IF NOT EXISTS active_contract_workbook (
        id VARCHAR(20) PRIMARY KEY,
        file_name VARCHAR(255) NOT NULL,
        file_size_bytes INT NOT NULL,
        sha256 VARCHAR(64) NOT NULL,
        uploaded_by VARCHAR(64) NOT NULL DEFAULT '',
        file_data BYTEA NOT NULL,
        uploaded_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS progress_daily_reports (
        date_iso VARCHAR(20) PRIMARY KEY,
        plan_day JSONB,
        tuoi_rows JSONB NOT NULL DEFAULT '[]'::jsonb,
        kho_rows JSONB NOT NULL DEFAULT '[]'::jsonb,
        carryovers JSONB NOT NULL DEFAULT '[]'::jsonb,
        file_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS contract_deduction_ledger (
        id VARCHAR(80) PRIMARY KEY,
        slip_key TEXT NOT NULL,
        target_date_iso VARCHAR(20) NOT NULL,
        source VARCHAR(20) NOT NULL DEFAULT '',
        supplier VARCHAR(255) NOT NULL DEFAULT '',
        contract_no VARCHAR(80) NOT NULL DEFAULT '',
        matched_group_name VARCHAR(255) NOT NULL DEFAULT '',
        kg NUMERIC NOT NULL DEFAULT 0,
        deposit NUMERIC NOT NULL DEFAULT 0,
        export_batch_id VARCHAR(80) NOT NULL DEFAULT '',
        export_sha256 VARCHAR(64) NOT NULL DEFAULT '',
        committed_by VARCHAR(64) NOT NULL DEFAULT '',
        status VARCHAR(20) NOT NULL DEFAULT 'committed',
        committed_at TIMESTAMPTZ DEFAULT NOW(),
        reverted_at TIMESTAMPTZ,
        reverted_by VARCHAR(64) NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS idx_contract_deduction_ledger_date_status
        ON contract_deduction_ledger (target_date_iso, status);
      CREATE INDEX IF NOT EXISTS idx_contract_deduction_ledger_slip_key
        ON contract_deduction_ledger (slip_key, status);
      CREATE TABLE IF NOT EXISTS ship_checkin_logs (
        id VARCHAR(80) PRIMARY KEY,
        vehicle_id VARCHAR(80) NOT NULL,
        vehicle_name VARCHAR(120) NOT NULL DEFAULT '',
        board_date VARCHAR(20) NOT NULL DEFAULT '',
        status VARCHAR(40) NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_ship_checkin_logs_vehicle_created
        ON ship_checkin_logs (vehicle_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS app_security_settings (
        setting_key VARCHAR(64) PRIMARY KEY,
        setting_value JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS app_ip_access_logs (
        id VARCHAR(80) PRIMARY KEY,
        event_type VARCHAR(24) NOT NULL,
        role_key VARCHAR(32) NOT NULL DEFAULT '',
        role_label VARCHAR(100) NOT NULL DEFAULT '',
        ip VARCHAR(64) NOT NULL,
        geo VARCHAR(120) NOT NULL DEFAULT '',
        device VARCHAR(120) NOT NULL DEFAULT '',
        path VARCHAR(255) NOT NULL DEFAULT '',
        jti VARCHAR(64) NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_app_ip_access_logs_created
        ON app_ip_access_logs (created_at DESC);
      CREATE TABLE IF NOT EXISTS lau_dtm_entries (
        id VARCHAR(80) PRIMARY KEY,
        source_key VARCHAR(120) NOT NULL DEFAULT '',
        month_key VARCHAR(16) NOT NULL,
        work_date VARCHAR(12) NOT NULL,
        team VARCHAR(16) NOT NULL,
        io_type VARCHAR(8) NOT NULL DEFAULT '',
        job_description TEXT NOT NULL,
        commodity VARCHAR(120) NOT NULL DEFAULT '',
        bag_count NUMERIC NOT NULL DEFAULT 0,
        unit_weight_kg NUMERIC,
        total_kg NUMERIC NOT NULL DEFAULT 0,
        manual_kg_override BOOLEAN NOT NULL DEFAULT FALSE,
        truck_scale_kg NUMERIC,
        vehicle_plate VARCHAR(80) NOT NULL DEFAULT '',
        has_cont BOOLEAN NOT NULL DEFAULT FALSE,
        container_no VARCHAR(80) NOT NULL DEFAULT '',
        cont_price NUMERIC NOT NULL DEFAULT 0,
        cont_amount NUMERIC NOT NULL DEFAULT 0,
        truck_price NUMERIC NOT NULL DEFAULT 0,
        truck_amount NUMERIC NOT NULL DEFAULT 0,
        bagging_pallet_price NUMERIC NOT NULL DEFAULT 0,
        bagging_pallet_amount NUMERIC NOT NULL DEFAULT 0,
        other_price NUMERIC NOT NULL DEFAULT 0,
        other_amount NUMERIC NOT NULL DEFAULT 0,
        total_amount NUMERIC NOT NULL DEFAULT 0,
        is_paid_already BOOLEAN NOT NULL DEFAULT FALSE,
        note TEXT NOT NULL DEFAULT '',
        user_edited BOOLEAN NOT NULL DEFAULT TRUE,
        sort_order INT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_lau_dtm_entries_month_date
        ON lau_dtm_entries (month_key, work_date, sort_order);
      CREATE TABLE IF NOT EXISTS lau_dtm_commodities (
        name VARCHAR(120) PRIMARY KEY,
        sort_order INT NOT NULL DEFAULT 100,
        is_default BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS lau_dtm_month_settings (
        month_key VARCHAR(16) PRIMARY KEY,
        even_day_team VARCHAR(16) NOT NULL DEFAULT 'BÌNH',
        default_cont_price NUMERIC NOT NULL DEFAULT 25,
        default_cont_other_price NUMERIC NOT NULL DEFAULT 5,
        creator_name VARCHAR(120) NOT NULL DEFAULT 'Lê Thị Ngọc',
        approver_name VARCHAR(120) NOT NULL DEFAULT 'Huỳnh Anh Phát Thịnh',
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);
    tablesEnsured = true;
  } catch (err) {
    console.warn('[DB ensureTables Warning]:', err);
  }
}

/**
 * Khởi tạo tự động các bảng cần thiết trên Supabase Postgres nếu chưa tồn tại
 */
export async function initSupabaseTables(): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;

  try {
    const client = await db.connect();
    try {
      await client.query(`
        -- Bảng lưu trữ danh sách xe đăng tài theo ngày
        CREATE TABLE IF NOT EXISTS dang_tai_records (
          date VARCHAR(20) PRIMARY KEY,
          items JSONB NOT NULL DEFAULT '[]'::jsonb,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );

        -- Bảng lưu trữ danh bạ tài xế
        CREATE TABLE IF NOT EXISTS dang_tai_drivers (
          id VARCHAR(100) PRIMARY KEY,
          ten VARCHAR(255) NOT NULL,
          sdt VARCHAR(50) NOT NULL,
          name_search VARCHAR(255) NOT NULL,
          bien_so_thuong_chay VARCHAR(50),
          ghi_chu TEXT,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );

        -- Bảng lưu trữ danh mục Nhà Cung Cấp / Nhóm Khách Hàng tự tạo
        CREATE TABLE IF NOT EXISTS dang_tai_customers (
          name VARCHAR(255) PRIMARY KEY,
          count INT DEFAULT 0,
          name_search VARCHAR(255) NOT NULL,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );

        -- Bảng lưu trữ quy tắc ánh xạ bí danh khách hàng (vd: "A KHU B" -> "A KHU E")
        CREATE TABLE IF NOT EXISTS dang_tai_customer_aliases (
          alias VARCHAR(255) PRIMARY KEY,
          target_name VARCHAR(255) NOT NULL,
          alias_search VARCHAR(255) NOT NULL,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );

        -- Bảng lưu trữ số liệu xuất trấu theo tháng (đồng bộ sang Nhập Sấy NSX TM)
        CREATE TABLE IF NOT EXISTS husk_monthly_records (
          month_key VARCHAR(20) PRIMARY KEY,
          items JSONB NOT NULL DEFAULT '[]'::jsonb,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);
      return true;
    } finally {
      client.release();
    }
  } catch (err) {
    console.warn('[Supabase Init Warning]:', err);
    return false;
  }
}

/**
 * Đọc danh sách xe đăng tài từ Supabase Postgres
 */
export async function getDangTaiListFromDb(dateStr: string): Promise<XeDangTai[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query('SELECT items FROM dang_tai_records WHERE date = $1', [dateStr]);
    if (res.rows.length > 0 && Array.isArray(res.rows[0].items)) {
      return res.rows[0].items as XeDangTai[];
    }
    return null;
  } catch (err) {
    console.warn('[DB getDangTaiList Warning]:', err);
    return null;
  }
}

/**
 * Lưu danh sách xe đăng tài lên Supabase Postgres (giữ nguyên thứ tự hàng)
 */
export async function saveDangTaiListToDb(dateStr: string, list: XeDangTai[]): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO dang_tai_records (date, items, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (date) DO UPDATE SET items = $2, updated_at = NOW()`,
      [dateStr, JSON.stringify(list)]
    );
    return true;
  } catch (err) {
    console.warn('[DB saveDangTaiList Warning]:', err);
    return false;
  }
}

export async function getDangTaiMonthCountsFromDb(
  yearMonth: string
): Promise<Record<string, number> | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT date, jsonb_array_length(items) AS cnt
       FROM dang_tai_records
       WHERE date LIKE $1 AND jsonb_typeof(items) = 'array' AND jsonb_array_length(items) > 0`,
      [`${yearMonth}-%`]
    );
    const counts: Record<string, number> = {};
    for (const row of res.rows) {
      const d = String(row.date || '');
      const cnt = Number(row.cnt) || 0;
      if (d && cnt > 0) counts[d] = cnt;
    }
    return counts;
  } catch (err) {
    console.warn('[DB getDangTaiMonthCounts Warning]:', err);
    return null;
  }
}

/**
 * Đọc toàn bộ danh bạ tài xế từ Supabase Postgres
 */
export async function getDriversFromDb(): Promise<TaiXeEntry[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT id, ten, sdt, name_search AS "nameSearch", bien_so_thuong_chay AS "bienSoThuongChay", ghi_chu AS "ghiChu", updated_at AS "updatedAt"
       FROM dang_tai_drivers
       ORDER BY updated_at DESC`
    );
    if (res.rows.length > 0) {
      return res.rows.map((r: { id: string; ten: string; sdt: string; nameSearch?: string; bienSoThuongChay?: string; ghiChu?: string; updatedAt?: string | Date }) => ({
        id: r.id,
        ten: r.ten,
        sdt: r.sdt,
        nameSearch: r.nameSearch || r.ten || '',
        bienSoThuongChay: r.bienSoThuongChay || undefined,
        ghiChu: r.ghiChu || undefined,
        updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : new Date().toISOString(),
      }));
    }
    return null;
  } catch (err) {
    console.warn('[DB getDrivers Warning]:', err);
    return null;
  }
}

/**
 * Thêm hoặc cập nhật 1 tài xế lên Supabase Postgres
 */
export async function upsertDriverToDb(driver: TaiXeEntry): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO dang_tai_drivers (id, ten, sdt, name_search, bien_so_thuong_chay, ghi_chu, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (id) DO UPDATE SET
         ten = $2,
         sdt = $3,
         name_search = $4,
         bien_so_thuong_chay = $5,
         ghi_chu = $6,
         updated_at = NOW()`,
      [
        driver.id,
        driver.ten,
        driver.sdt,
        driver.nameSearch,
        driver.bienSoThuongChay || null,
        driver.ghiChu || null,
      ]
    );
    return true;
  } catch (err) {
    console.warn('[DB upsertDriver Warning]:', err);
    return false;
  }
}

/**
 * Lưu nhiều tài xế lên Supabase Postgres
 */
export async function saveDriversListToDb(drivers: TaiXeEntry[]): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      for (const d of drivers) {
        await client.query(
          `INSERT INTO dang_tai_drivers (id, ten, sdt, name_search, bien_so_thuong_chay, ghi_chu, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (id) DO UPDATE SET
             ten = $2,
             sdt = $3,
             name_search = $4,
             bien_so_thuong_chay = $5,
             ghi_chu = $6,
             updated_at = NOW()`,
          [d.id, d.ten, d.sdt, d.nameSearch, d.bienSoThuongChay || null, d.ghiChu || null]
        );
      }
      await client.query('COMMIT');
      return true;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  } catch (err) {
    console.warn('[DB saveDriversList Warning]:', err);
    return false;
  }
}

/**
 * Đọc danh sách Nhà Cung Cấp tự tạo từ Supabase Postgres
 */
export async function getCustomersFromDb(): Promise<{ name: string; count: number; nameSearch: string }[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query('SELECT name, count, name_search AS "nameSearch" FROM dang_tai_customers ORDER BY count DESC, name ASC');
    return res.rows;
  } catch (err) {
    console.warn('[DB getCustomers Warning]:', err);
    return null;
  }
}

/**
 * Thêm hoặc cập nhật Nhà Cung Cấp vào Supabase Postgres
 */
export async function upsertCustomerToDb(customer: { name: string; count?: number; nameSearch: string }): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO dang_tai_customers (name, count, name_search, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (name) DO UPDATE SET
         count = dang_tai_customers.count + EXCLUDED.count,
         name_search = EXCLUDED.name_search,
         updated_at = NOW()`,
      [customer.name, customer.count || 0, customer.nameSearch]
    );
    return true;
  } catch (err) {
    console.warn('[DB upsertCustomer Warning]:', err);
    return false;
  }
}

/**
 * Seed hàng loạt Nhà Cung Cấp (vd: từ Hợp đồng lúa 2026) vào Supabase Postgres
 */
export async function bulkSeedCustomersToDb(
  customers: { name: string; count?: number; nameSearch: string }[]
): Promise<boolean> {
  if (!customers.length) return true;
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    const names = customers.map((c) => c.name);
    const counts = customers.map((c) => Math.max(0, Math.trunc(c.count || 0)));
    const searches = customers.map((c) => c.nameSearch);
    await db.query(
      `INSERT INTO dang_tai_customers (name, count, name_search, updated_at)
       SELECT n, c, s, NOW()
       FROM UNNEST($1::text[], $2::int[], $3::text[]) AS t(n, c, s)
       ON CONFLICT (name) DO UPDATE SET
         count = GREATEST(dang_tai_customers.count, EXCLUDED.count),
         name_search = EXCLUDED.name_search,
         updated_at = NOW()`,
      [names, counts, searches]
    );
    return true;
  } catch (err) {
    console.warn('[DB bulkSeedCustomers Warning]:', err);
    return false;
  }
}

/**
 * Đọc danh sách ánh xạ bí danh khách hàng (Customer Aliases) từ Supabase Postgres
 */
export async function getCustomerAliasesFromDb(): Promise<{ alias: string; targetName: string; aliasSearch: string; updatedAt?: string }[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query('SELECT alias, target_name AS "targetName", alias_search AS "aliasSearch", updated_at AS "updatedAt" FROM dang_tai_customer_aliases ORDER BY updated_at DESC');
    return res.rows;
  } catch (err) {
    console.warn('[DB getCustomerAliases Warning]:', err);
    return null;
  }
}

/**
 * Thêm hoặc cập nhật quy tắc ánh xạ bí danh khách hàng vào Supabase Postgres
 * vd: alias="A KHU B", targetName="A KHU E"
 */
export async function upsertCustomerAliasToDb(alias: string, targetName: string, aliasSearch: string): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO dang_tai_customer_aliases (alias, target_name, alias_search, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (alias) DO UPDATE SET
         target_name = $2,
         alias_search = $3,
         updated_at = NOW()`,
      [alias, targetName, aliasSearch]
    );
    return true;
  } catch (err) {
    console.warn('[DB upsertCustomerAlias Warning]:', err);
    return false;
  }
}

/**
 * Xóa quy tắc ánh xạ bí danh khách hàng khỏi Supabase Postgres
 */
export async function deleteCustomerAliasFromDb(alias: string): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query('DELETE FROM dang_tai_customer_aliases WHERE alias = $1', [alias]);
    return true;
  } catch (err) {
    console.warn('[DB deleteCustomerAlias Warning]:', err);
    return false;
  }
}

/**
 * Đọc danh sách mẻ trấu theo tháng từ Supabase Postgres
 */
export async function getHuskMonthlyFromDb(monthKey: string): Promise<unknown[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query('SELECT items FROM husk_monthly_records WHERE month_key = $1', [monthKey]);
    if (res.rows.length > 0 && Array.isArray(res.rows[0].items)) {
      return res.rows[0].items;
    }
    return null;
  } catch (err) {
    console.warn('[DB getHuskMonthly Warning]:', err);
    return null;
  }
}

/**
 * Lưu danh sách mẻ trấu theo tháng vào Supabase Postgres
 */
export async function saveHuskMonthlyToDb(monthKey: string, items: unknown[]): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO husk_monthly_records (month_key, items, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (month_key) DO UPDATE SET
         items = EXCLUDED.items,
         updated_at = NOW()`,
      [monthKey, JSON.stringify(items)]
    );
    return true;
  } catch (err) {
    console.warn('[DB saveHuskMonthly Warning]:', err);
    return false;
  }
}

/**
 * Đọc bảng mật khẩu phân quyền từ Supabase Postgres
 */
export async function getRolePasswordsFromDb(): Promise<Record<string, string> | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query('SELECT role_key, password_value FROM app_role_passwords');
    if (!res.rows || res.rows.length === 0) return null;
    const map: Record<string, string> = {};
    for (const row of res.rows) {
      if (row.role_key && row.password_value) {
        map[String(row.role_key)] = String(row.password_value);
      }
    }
    return map;
  } catch (err) {
    console.warn('[DB getRolePasswords Warning]:', err);
    return null;
  }
}

/**
 * Lưu bảng mật khẩu phân quyền vào Supabase Postgres
 */
export async function saveRolePasswordsToDb(passwords: Record<string, string>): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    for (const [roleKey, passwordValue] of Object.entries(passwords)) {
      await db.query(
        `INSERT INTO app_role_passwords (role_key, password_value, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (role_key) DO UPDATE SET
           password_value = EXCLUDED.password_value,
           updated_at = NOW()`,
        [roleKey, passwordValue]
      );
    }
    return true;
  } catch (err) {
    console.warn('[DB saveRolePasswords Warning]:', err);
    return false;
  }
}

export async function getVehicleBoardFromDb(boardKey = 'default'): Promise<unknown | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      'SELECT state FROM vehicle_board_state WHERE board_key = $1 LIMIT 1',
      [boardKey]
    );
    if (!res.rows || res.rows.length === 0) return null;
    return res.rows[0].state ?? null;
  } catch (err) {
    console.warn('[DB getVehicleBoard Warning]:', err);
    return null;
  }
}

export async function getLatestVehicleBoardBeforeDateFromDb(
  targetDate: string
): Promise<{ boardKey: string; state: unknown } | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT board_key, state FROM vehicle_board_state
       WHERE board_key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND board_key < $1
       ORDER BY board_key DESC LIMIT 1`,
      [targetDate]
    );
    if (res.rows && res.rows.length > 0) {
      return { boardKey: String(res.rows[0].board_key), state: res.rows[0].state };
    }
    const defRes = await db.query(
      "SELECT board_key, state FROM vehicle_board_state WHERE board_key = 'default' LIMIT 1"
    );
    if (defRes.rows && defRes.rows.length > 0) {
      return { boardKey: 'default', state: defRes.rows[0].state };
    }
    return null;
  } catch (err) {
    console.warn('[DB getLatestVehicleBoardBeforeDate Warning]:', err);
    return null;
  }
}

export async function getVehicleBoardsAfterDateFromDb(
  afterDate: string
): Promise<{ boardKey: string; state: unknown }[]> {
  const db = getDbPool();
  if (!db) return [];
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT board_key, state FROM vehicle_board_state
       WHERE board_key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND board_key > $1
       ORDER BY board_key ASC`,
      [afterDate]
    );
    return (res.rows || []).map((r) => ({
      boardKey: String(r.board_key),
      state: r.state,
    }));
  } catch (err) {
    console.warn('[DB getVehicleBoardsAfterDate Warning]:', err);
    return [];
  }
}

export async function saveVehicleBoardToDb(state: unknown, boardKey = 'default'): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO vehicle_board_state (board_key, state, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (board_key) DO UPDATE SET
         state = EXCLUDED.state,
         updated_at = NOW()`,
      [boardKey, JSON.stringify(state)]
    );
    return true;
  } catch (err) {
    console.warn('[DB saveVehicleBoard Warning]:', err);
    return false;
  }
}

export async function getDailyPlanFromDb(planDate: string): Promise<unknown | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      'SELECT plan FROM vehicle_daily_plans WHERE plan_date = $1 LIMIT 1',
      [planDate]
    );
    if (!res.rows || res.rows.length === 0) return null;
    return res.rows[0].plan ?? null;
  } catch (err) {
    console.warn('[DB getDailyPlan Warning]:', err);
    return null;
  }
}

export async function getLatestDailyPlanBeforeDateFromDb(
  targetDate: string
): Promise<{ planDate: string; plan: unknown } | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT plan_date, plan FROM vehicle_daily_plans
       WHERE plan_date < $1
       ORDER BY plan_date DESC LIMIT 1`,
      [targetDate]
    );
    if (!res.rows || res.rows.length === 0) return null;
    return { planDate: String(res.rows[0].plan_date), plan: res.rows[0].plan };
  } catch (err) {
    console.warn('[DB getLatestDailyPlanBeforeDate Warning]:', err);
    return null;
  }
}

export async function saveDailyPlanToDb(planDate: string, plan: unknown): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO vehicle_daily_plans (plan_date, plan, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (plan_date) DO UPDATE SET
         plan = EXCLUDED.plan,
         updated_at = NOW()`,
      [planDate, JSON.stringify(plan)]
    );
    return true;
  } catch (err) {
    console.warn('[DB saveDailyPlan Warning]:', err);
    return false;
  }
}

export async function getContractScheduleFromDb(scheduleKey = 'master'): Promise<unknown | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      'SELECT data FROM contract_schedules WHERE schedule_key = $1 LIMIT 1',
      [scheduleKey]
    );
    if (!res.rows || res.rows.length === 0) return null;
    return res.rows[0].data ?? null;
  } catch (err) {
    console.warn('[DB getContractSchedule Warning]:', err);
    return null;
  }
}

export async function saveContractScheduleToDb(
  data: unknown,
  scheduleKey = 'master'
): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO contract_schedules (schedule_key, data, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (schedule_key) DO UPDATE SET
         data = EXCLUDED.data,
         updated_at = NOW()`,
      [scheduleKey, JSON.stringify(data)]
    );
    return true;
  } catch (err) {
    console.warn('[DB saveContractSchedule Warning]:', err);
    return false;
  }
}

export async function getPayrollTabStateFromDb(
  stateKey: string
): Promise<{ payload: unknown; updatedAt: string } | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      'SELECT payload, updated_at FROM payroll_tab_states WHERE state_key = $1 LIMIT 1',
      [stateKey]
    );
    if (!res.rows || res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      payload: row.payload ?? null,
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    };
  } catch (err) {
    console.warn('[DB getPayrollTabState Warning]:', err);
    return null;
  }
}

export async function savePayrollTabStateToDb(
  stateKey: string,
  tabKey: string,
  monthKey: string,
  payload: unknown
): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO payroll_tab_states (state_key, tab_key, month_key, payload, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, NOW())
       ON CONFLICT (state_key) DO UPDATE SET
         tab_key = EXCLUDED.tab_key,
         month_key = EXCLUDED.month_key,
         payload = EXCLUDED.payload,
         updated_at = NOW()`,
      [stateKey, tabKey, monthKey, JSON.stringify(payload)]
    );
    return true;
  } catch (err) {
    console.warn('[DB savePayrollTabState Warning]:', err);
    return false;
  }
}

export async function deletePayrollTabStateFromDb(stateKey: string): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query('DELETE FROM payroll_tab_states WHERE state_key = $1', [stateKey]);
    return true;
  } catch (err) {
    console.warn('[DB deletePayrollTabState Warning]:', err);
    return false;
  }
}

export async function listSavedMonthsByTabFromDb(tabKey: string): Promise<string[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT month_key FROM payroll_tab_states
       WHERE tab_key = $1 AND month_key <> 'global'
       ORDER BY updated_at DESC`,
      [tabKey]
    );
    return (res.rows || [])
      .map((r) => String(r.month_key || '').trim())
      .filter(Boolean);
  } catch (err) {
    console.warn('[DB listSavedMonthsByTab Warning]:', err);
    return null;
  }
}

export interface DbPayrollExportHistoryRow {
  id: string;
  tab_key: string;
  month_key: string;
  facility_key: string;
  file_name: string;
  source_file_name: string;
  summary: Record<string, unknown>;
  state_snapshot?: unknown;
  export_payload?: unknown;
  exported_by: string;
  created_at: string;
}

export async function insertPayrollExportHistoryToDb(record: {
  id: string;
  tabKey: string;
  monthKey: string;
  facilityKey: string;
  fileName: string;
  sourceFileName: string;
  summary: Record<string, unknown>;
  stateSnapshot: unknown;
  exportPayload: unknown;
  exportedBy: string;
}): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO payroll_export_history
        (id, tab_key, month_key, facility_key, file_name, source_file_name, summary, state_snapshot, export_payload, exported_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10, NOW())
       ON CONFLICT (id) DO UPDATE SET
         summary = EXCLUDED.summary,
         state_snapshot = EXCLUDED.state_snapshot,
         export_payload = EXCLUDED.export_payload`,
      [
        record.id,
        record.tabKey,
        record.monthKey,
        record.facilityKey,
        record.fileName,
        record.sourceFileName,
        JSON.stringify(record.summary || {}),
        JSON.stringify(record.stateSnapshot ?? {}),
        JSON.stringify(record.exportPayload ?? {}),
        record.exportedBy || '',
      ]
    );
    return true;
  } catch (err) {
    console.warn('[DB insertPayrollExportHistory Warning]:', err);
    return false;
  }
}

export async function listPayrollExportHistoryFromDb(
  tabKey: string,
  monthKey?: string,
  limit = 40
): Promise<DbPayrollExportHistoryRow[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const params: unknown[] = [tabKey];
    let sql = `
      SELECT id, tab_key, month_key, facility_key, file_name, source_file_name, summary, exported_by, created_at
      FROM payroll_export_history
      WHERE tab_key = $1
    `;
    if (monthKey && monthKey.trim()) {
      params.push(monthKey.trim());
      sql += ` AND month_key = $${params.length}`;
    }
    params.push(Math.min(100, Math.max(1, limit)));
    sql += ` ORDER BY created_at DESC LIMIT $${params.length}`;

    const res = await db.query(sql, params);
    return (res.rows || []).map((r) => ({
      id: String(r.id),
      tab_key: String(r.tab_key),
      month_key: String(r.month_key),
      facility_key: String(r.facility_key || ''),
      file_name: String(r.file_name),
      source_file_name: String(r.source_file_name || ''),
      summary: (r.summary || {}) as Record<string, unknown>,
      exported_by: String(r.exported_by || ''),
      created_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));
  } catch (err) {
    console.warn('[DB listPayrollExportHistory Warning]:', err);
    return null;
  }
}

export async function getPayrollExportHistoryByIdFromDb(
  id: string
): Promise<DbPayrollExportHistoryRow | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT id, tab_key, month_key, facility_key, file_name, source_file_name, summary, state_snapshot, export_payload, exported_by, created_at
       FROM payroll_export_history
       WHERE id = $1
       LIMIT 1`,
      [id]
    );
    if (!res.rows || res.rows.length === 0) return null;
    const r = res.rows[0];
    return {
      id: String(r.id),
      tab_key: String(r.tab_key),
      month_key: String(r.month_key),
      facility_key: String(r.facility_key || ''),
      file_name: String(r.file_name),
      source_file_name: String(r.source_file_name || ''),
      summary: (r.summary || {}) as Record<string, unknown>,
      state_snapshot: r.state_snapshot ?? null,
      export_payload: r.export_payload ?? null,
      exported_by: String(r.exported_by || ''),
      created_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    };
  } catch (err) {
    console.warn('[DB getPayrollExportHistoryById Warning]:', err);
    return null;
  }
}

export async function deletePayrollExportHistoryFromDb(id: string): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query('DELETE FROM payroll_export_history WHERE id = $1', [id]);
    return true;
  } catch (err) {
    console.warn('[DB deletePayrollExportHistory Warning]:', err);
    return false;
  }
}

export interface DbProgressDailyReportRow {
  date_iso: string;
  plan_day: unknown | null;
  tuoi_rows: unknown[];
  kho_rows: unknown[];
  carryovers: unknown[];
  file_meta: Record<string, unknown>;
  updated_at: string;
}

export async function listProgressDailyReportsFromDb(): Promise<DbProgressDailyReportRow[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT date_iso, plan_day, tuoi_rows, kho_rows, carryovers, file_meta, updated_at
       FROM progress_daily_reports
       ORDER BY date_iso DESC`
    );
    return (res.rows || []).map((r) => ({
      date_iso: String(r.date_iso),
      plan_day: r.plan_day ?? null,
      tuoi_rows: Array.isArray(r.tuoi_rows) ? r.tuoi_rows : [],
      kho_rows: Array.isArray(r.kho_rows) ? r.kho_rows : [],
      carryovers: Array.isArray(r.carryovers) ? r.carryovers : [],
      file_meta: (r.file_meta || {}) as Record<string, unknown>,
      updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
    }));
  } catch (err) {
    console.warn('[DB listProgressDailyReports Warning]:', err);
    return null;
  }
}

export async function upsertProgressDailyReportToDb(entry: {
  dateIso: string;
  planDay: unknown | null;
  tuoiRows: unknown[];
  khoRows: unknown[];
  carryovers: unknown[];
  fileMeta: Record<string, unknown>;
}): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO progress_daily_reports
        (date_iso, plan_day, tuoi_rows, kho_rows, carryovers, file_meta, updated_at)
       VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, NOW())
       ON CONFLICT (date_iso) DO UPDATE SET
         plan_day = EXCLUDED.plan_day,
         tuoi_rows = EXCLUDED.tuoi_rows,
         kho_rows = EXCLUDED.kho_rows,
         carryovers = EXCLUDED.carryovers,
         file_meta = EXCLUDED.file_meta,
         updated_at = NOW()`,
      [
        entry.dateIso,
        entry.planDay ? JSON.stringify(entry.planDay) : null,
        JSON.stringify(entry.tuoiRows || []),
        JSON.stringify(entry.khoRows || []),
        JSON.stringify(entry.carryovers || []),
        JSON.stringify(entry.fileMeta || {}),
      ]
    );
    return true;
  } catch (err) {
    console.warn('[DB upsertProgressDailyReport Warning]:', err);
    return false;
  }
}

export async function deleteProgressDailyReportFromDb(dateIso: string): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query('DELETE FROM progress_daily_reports WHERE date_iso = $1', [dateIso]);
    return true;
  } catch (err) {
    console.warn('[DB deleteProgressDailyReport Warning]:', err);
    return false;
  }
}

export interface DbContractBackupRow {
  id: string;
  file_name: string;
  file_size_bytes: number;
  sha256: string;
  source_note: string;
  created_by: string;
  created_at: string;
  file_data?: Buffer;
}

export async function insertContractBackupToDb(record: {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  sourceNote: string;
  createdBy: string;
  fileData: Buffer;
  keepLimit?: number;
}): Promise<DbContractBackupRow | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    // Nếu file mới nhất trùng hệt SHA-256 -> cập nhật thời gian để tránh lưu trùng lặp dung lượng lớn
    const latest = await db.query(
      `SELECT id, file_name, file_size_bytes, sha256, source_note, created_by, created_at
       FROM contract_workbook_backups
       ORDER BY created_at DESC
       LIMIT 1`
    );
    if (latest.rows?.[0] && latest.rows[0].sha256 === record.sha256) {
      const existingId = String(latest.rows[0].id);
      const upd = await db.query(
        `UPDATE contract_workbook_backups
         SET file_name = $2, source_note = $3, created_at = NOW()
         WHERE id = $1
         RETURNING id, file_name, file_size_bytes, sha256, source_note, created_by, created_at`,
        [existingId, record.fileName, record.sourceNote || '']
      );
      const r = upd.rows[0];
      return {
        id: String(r.id),
        file_name: String(r.file_name),
        file_size_bytes: Number(r.file_size_bytes),
        sha256: String(r.sha256),
        source_note: String(r.source_note || ''),
        created_by: String(r.created_by || ''),
        created_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      };
    }

    const ins = await db.query(
      `INSERT INTO contract_workbook_backups
        (id, file_name, file_size_bytes, sha256, source_note, created_by, file_data, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
       RETURNING id, file_name, file_size_bytes, sha256, source_note, created_by, created_at`,
      [
        record.id,
        record.fileName,
        record.fileSizeBytes,
        record.sha256,
        record.sourceNote || '',
        record.createdBy || '',
        record.fileData,
      ]
    );

    const keep = Math.max(5, Math.min(30, record.keepLimit || 15));
    await db.query(
      `DELETE FROM contract_workbook_backups
       WHERE id NOT IN (
         SELECT id FROM contract_workbook_backups ORDER BY created_at DESC LIMIT $1
       )`,
      [keep]
    );

    const r = ins.rows[0];
    return {
      id: String(r.id),
      file_name: String(r.file_name),
      file_size_bytes: Number(r.file_size_bytes),
      sha256: String(r.sha256),
      source_note: String(r.source_note || ''),
      created_by: String(r.created_by || ''),
      created_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    };
  } catch (err) {
    console.warn('[DB insertContractBackup Warning]:', err);
    return null;
  }
}

export async function listContractBackupsFromDb(
  limit = 15
): Promise<DbContractBackupRow[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT id, file_name, file_size_bytes, sha256, source_note, created_by, created_at
       FROM contract_workbook_backups
       ORDER BY created_at DESC
       LIMIT $1`,
      [Math.min(30, Math.max(1, limit))]
    );
    return (res.rows || []).map((r) => ({
      id: String(r.id),
      file_name: String(r.file_name),
      file_size_bytes: Number(r.file_size_bytes),
      sha256: String(r.sha256),
      source_note: String(r.source_note || ''),
      created_by: String(r.created_by || ''),
      created_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));
  } catch (err) {
    console.warn('[DB listContractBackups Warning]:', err);
    return null;
  }
}

export async function getContractBackupByIdFromDb(
  id: string
): Promise<DbContractBackupRow | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT id, file_name, file_size_bytes, sha256, source_note, created_by, created_at, file_data
       FROM contract_workbook_backups
       WHERE id = $1
       LIMIT 1`,
      [id]
    );
    if (!res.rows || res.rows.length === 0) return null;
    const r = res.rows[0];
    return {
      id: String(r.id),
      file_name: String(r.file_name),
      file_size_bytes: Number(r.file_size_bytes),
      sha256: String(r.sha256),
      source_note: String(r.source_note || ''),
      created_by: String(r.created_by || ''),
      created_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      file_data: Buffer.isBuffer(r.file_data) ? r.file_data : Buffer.from(r.file_data),
    };
  } catch (err) {
    console.warn('[DB getContractBackupById Warning]:', err);
    return null;
  }
}

export async function deleteContractBackupFromDb(id: string): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query('DELETE FROM contract_workbook_backups WHERE id = $1', [id]);
    return true;
  } catch (err) {
    console.warn('[DB deleteContractBackup Warning]:', err);
    return false;
  }
}

export interface DbActiveContractWorkbook {
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  uploadedBy: string;
  uploadedAt: string;
  fileData: Buffer;
}

/** File hợp đồng đang dùng chung cho toàn hệ thống (1 bản duy nhất, id = 'current'). */
export async function getActiveContractWorkbookFromDb(): Promise<DbActiveContractWorkbook | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT file_name, file_size_bytes, sha256, uploaded_by, uploaded_at, file_data
       FROM active_contract_workbook WHERE id = 'current'`
    );
    if (res.rows.length === 0) return null;
    const r = res.rows[0];
    return {
      fileName: String(r.file_name),
      fileSizeBytes: Number(r.file_size_bytes),
      sha256: String(r.sha256),
      uploadedBy: String(r.uploaded_by || ''),
      uploadedAt: r.uploaded_at ? new Date(r.uploaded_at).toISOString() : new Date().toISOString(),
      fileData: Buffer.from(r.file_data),
    };
  } catch (err) {
    console.error('Lỗi đọc file hợp đồng đang dùng từ DB:', err);
    return null;
  }
}

/** Ghi đè file đang dùng. Dữ liệu cũ được giữ ở contract_workbook_backups trước khi gọi hàm này. */
export async function upsertActiveContractWorkbookToDb(record: {
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  uploadedBy: string;
  fileData: Buffer;
}): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO active_contract_workbook
        (id, file_name, file_size_bytes, sha256, uploaded_by, file_data, uploaded_at)
       VALUES ('current', $1, $2, $3, $4, $5, NOW())
       ON CONFLICT (id) DO UPDATE SET
         file_name = EXCLUDED.file_name,
         file_size_bytes = EXCLUDED.file_size_bytes,
         sha256 = EXCLUDED.sha256,
         uploaded_by = EXCLUDED.uploaded_by,
         file_data = EXCLUDED.file_data,
         uploaded_at = NOW()`,
      [record.fileName, record.fileSizeBytes, record.sha256, record.uploadedBy, record.fileData]
    );
    return true;
  } catch (err) {
    console.error('Lỗi ghi file hợp đồng đang dùng vào DB:', err);
    return false;
  }
}

export interface DbContractDeductionLedgerRow {
  id: string;
  slip_key: string;
  target_date_iso: string;
  source: string;
  supplier: string;
  contract_no: string;
  matched_group_name: string;
  kg: number;
  deposit: number;
  export_batch_id: string;
  export_sha256: string;
  committed_by: string;
  status: 'committed' | 'reverted' | string;
  committed_at: string;
  reverted_at: string | null;
  reverted_by: string;
}

export async function listCommittedLedgerByDateFromDb(
  targetDateIso: string
): Promise<DbContractDeductionLedgerRow[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT id, slip_key, target_date_iso, source, supplier, contract_no,
              matched_group_name, kg, deposit, export_batch_id, export_sha256,
              committed_by, status, committed_at, reverted_at, reverted_by
       FROM contract_deduction_ledger
       WHERE target_date_iso = $1 AND status = 'committed'
       ORDER BY committed_at DESC`,
      [targetDateIso]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      slip_key: String(r.slip_key),
      target_date_iso: String(r.target_date_iso),
      source: String(r.source || ''),
      supplier: String(r.supplier || ''),
      contract_no: String(r.contract_no || ''),
      matched_group_name: String(r.matched_group_name || ''),
      kg: Number(r.kg || 0),
      deposit: Number(r.deposit || 0),
      export_batch_id: String(r.export_batch_id || ''),
      export_sha256: String(r.export_sha256 || ''),
      committed_by: String(r.committed_by || ''),
      status: String(r.status || 'committed'),
      committed_at: r.committed_at ? new Date(r.committed_at).toISOString() : new Date().toISOString(),
      reverted_at: r.reverted_at ? new Date(r.reverted_at).toISOString() : null,
      reverted_by: String(r.reverted_by || ''),
    }));
  } catch (err) {
    console.warn('[DB listCommittedLedgerByDate Warning]:', err);
    return null;
  }
}

export interface ContractLedgerInsertInput {
  id: string;
  slipKey: string;
  targetDateIso: string;
  source: string;
  supplier: string;
  contractNo: string;
  matchedGroupName: string;
  kg: number;
  deposit: number;
  exportBatchId: string;
  exportSha256: string;
  committedBy: string;
}

export async function insertLedgerEntriesToDb(
  entries: ContractLedgerInsertInput[]
): Promise<number | null> {
  const db = getDbPool();
  if (!db) return null;
  if (entries.length === 0) return 0;
  try {
    await ensureTables();
    let inserted = 0;
    for (const e of entries) {
      const existing = await db.query(
        `SELECT id FROM contract_deduction_ledger
         WHERE slip_key = $1 AND status = 'committed'
         LIMIT 1`,
        [e.slipKey]
      );
      if (existing.rows.length > 0) continue;

      await db.query(
        `INSERT INTO contract_deduction_ledger
          (id, slip_key, target_date_iso, source, supplier, contract_no,
           matched_group_name, kg, deposit, export_batch_id, export_sha256,
           committed_by, status, committed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'committed', NOW())`,
        [
          e.id,
          e.slipKey,
          e.targetDateIso,
          e.source,
          e.supplier,
          e.contractNo,
          e.matchedGroupName,
          e.kg,
          e.deposit,
          e.exportBatchId,
          e.exportSha256,
          e.committedBy,
        ]
      );
      inserted++;
    }
    return inserted;
  } catch (err) {
    console.warn('[DB insertLedgerEntries Warning]:', err);
    return null;
  }
}

export interface DbIpAccessLogInput {
  id: string;
  eventType: string;
  roleKey: string;
  roleLabel: string;
  ip: string;
  geo: string;
  device: string;
  path: string;
  jti: string;
  userAgent: string;
  createdAt?: string;
}

export async function getSecurityConfigFromDb<T>(
  settingKey = 'ip_security_v1'
): Promise<T | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      'SELECT setting_value FROM app_security_settings WHERE setting_key = $1 LIMIT 1',
      [settingKey]
    );
    if (!res.rows || res.rows.length === 0) return null;
    return res.rows[0].setting_value as T;
  } catch (err) {
    console.warn('[DB getSecurityConfig Warning]:', err);
    return null;
  }
}

export async function saveSecurityConfigToDb(
  value: unknown,
  settingKey = 'ip_security_v1'
): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO app_security_settings (setting_key, setting_value, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (setting_key) DO UPDATE SET
         setting_value = EXCLUDED.setting_value,
         updated_at = NOW()`,
      [settingKey, JSON.stringify(value)]
    );
    return true;
  } catch (err) {
    console.warn('[DB saveSecurityConfig Warning]:', err);
    return false;
  }
}

export async function insertIpAccessLogToDb(entry: DbIpAccessLogInput): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    await db.query(
      `INSERT INTO app_ip_access_logs
        (id, event_type, role_key, role_label, ip, geo, device, path, jti, user_agent, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11::timestamptz, NOW()))
       ON CONFLICT (id) DO NOTHING`,
      [
        entry.id,
        entry.eventType,
        entry.roleKey,
        entry.roleLabel,
        entry.ip,
        entry.geo,
        entry.device,
        entry.path,
        entry.jti,
        entry.userAgent,
        entry.createdAt || null,
      ]
    );
    // Dọn dẹp định kỳ, giữ tối đa 500 bản ghi gần nhất
    await db.query(
      `DELETE FROM app_ip_access_logs
       WHERE id IN (
         SELECT id FROM app_ip_access_logs
         ORDER BY created_at DESC
         OFFSET 500
       )`
    );
    return true;
  } catch (err) {
    console.warn('[DB insertIpAccessLog Warning]:', err);
    return false;
  }
}

export type DbIpAccessLogRow = Required<DbIpAccessLogInput>;

export async function listIpAccessLogsFromDb(
  limit = 150
): Promise<DbIpAccessLogRow[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const safeLimit = Math.max(1, Math.min(500, Math.round(limit)));
    const res = await db.query(
      `SELECT id, event_type, role_key, role_label, ip, geo, device, path, jti, user_agent, created_at
       FROM app_ip_access_logs
       ORDER BY created_at DESC
       LIMIT $1`,
      [safeLimit]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      eventType: String(r.event_type || 'LOGIN_SUCCESS'),
      roleKey: String(r.role_key || ''),
      roleLabel: String(r.role_label || ''),
      ip: String(r.ip || 'unknown'),
      geo: String(r.geo || ''),
      device: String(r.device || ''),
      path: String(r.path || ''),
      jti: String(r.jti || ''),
      userAgent: String(r.user_agent || ''),
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));
  } catch (err) {
    console.warn('[DB listIpAccessLogs Warning]:', err);
    return null;
  }
}

export async function revertLedgerEntryInDb(
  idOrSlipKey: string,
  revertedBy: string
): Promise<boolean> {
  const db = getDbPool();
  if (!db) return false;
  try {
    await ensureTables();
    const res = await db.query(
      `UPDATE contract_deduction_ledger
       SET status = 'reverted', reverted_at = NOW(), reverted_by = $2
       WHERE (id = $1 OR slip_key = $1) AND status = 'committed'
       RETURNING id`,
      [idOrSlipKey, revertedBy]
    );
    return (res.rowCount ?? 0) > 0;
  } catch (err) {
    console.warn('[DB revertLedgerEntry Warning]:', err);
    return false;
  }
}

export interface DbShipCheckinRow {
  id: string;
  vehicle_id: string;
  vehicle_name: string;
  board_date: string;
  status: string;
  note: string;
  created_at: string;
}

export async function insertShipCheckinToDb(record: {
  id: string;
  vehicleId: string;
  vehicleName: string;
  boardDate: string;
  status: string;
  note: string;
}): Promise<DbShipCheckinRow | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `INSERT INTO ship_checkin_logs
        (id, vehicle_id, vehicle_name, board_date, status, note, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       RETURNING id, vehicle_id, vehicle_name, board_date, status, note, created_at`,
      [
        record.id,
        record.vehicleId,
        record.vehicleName,
        record.boardDate,
        record.status,
        record.note || '',
      ]
    );
    const r = res.rows[0];
    return {
      id: String(r.id),
      vehicle_id: String(r.vehicle_id),
      vehicle_name: String(r.vehicle_name || ''),
      board_date: String(r.board_date || ''),
      status: String(r.status),
      note: String(r.note || ''),
      created_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    };
  } catch (err) {
    console.warn('[DB insertShipCheckin Warning]:', err);
    return null;
  }
}

export async function listLatestShipCheckinsFromDb(): Promise<DbShipCheckinRow[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const res = await db.query(
      `SELECT DISTINCT ON (vehicle_id)
         id, vehicle_id, vehicle_name, board_date, status, note, created_at
       FROM ship_checkin_logs
       ORDER BY vehicle_id, created_at DESC`
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      vehicle_id: String(r.vehicle_id),
      vehicle_name: String(r.vehicle_name || ''),
      board_date: String(r.board_date || ''),
      status: String(r.status),
      note: String(r.note || ''),
      created_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));
  } catch (err) {
    console.warn('[DB listLatestShipCheckins Warning]:', err);
    return null;
  }
}

export async function listShipCheckinHistoryFromDb(
  vehicleId: string,
  limit = 10
): Promise<DbShipCheckinRow[] | null> {
  const db = getDbPool();
  if (!db) return null;
  try {
    await ensureTables();
    const safeLimit = Math.max(1, Math.min(30, limit));
    const res = await db.query(
      `SELECT id, vehicle_id, vehicle_name, board_date, status, note, created_at
       FROM ship_checkin_logs
       WHERE vehicle_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [vehicleId, safeLimit]
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      vehicle_id: String(r.vehicle_id),
      vehicle_name: String(r.vehicle_name || ''),
      board_date: String(r.board_date || ''),
      status: String(r.status),
      note: String(r.note || ''),
      created_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));
  } catch (err) {
    console.warn('[DB listShipCheckinHistory Warning]:', err);
    return null;
  }
}