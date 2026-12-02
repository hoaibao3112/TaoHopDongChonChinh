import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  MASTER_CUSTOMERS,
  mergeUniqueCustomers,
  searchMasterCustomers,
} from '../lib/dang-tai/customers';

const dbMocks = vi.hoisted(() => ({
  getCustomersFromDb: vi.fn().mockResolvedValue(null),
  upsertCustomerToDb: vi.fn().mockResolvedValue(true),
  bulkSeedCustomersToDb: vi.fn().mockResolvedValue(false),
  getCustomerAliasesFromDb: vi.fn().mockResolvedValue(null),
  upsertCustomerAliasToDb: vi.fn().mockResolvedValue(true),
  deleteCustomerAliasFromDb: vi.fn().mockResolvedValue(true),
}));

vi.mock('../lib/db', () => dbMocks);

import {
  CONTRACT_SUPPLIERS,
  getAllCustomersAndAliases,
} from '../lib/dang-tai/customerStorage';

describe('2026 Contract Suppliers DB Seeding & Search Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads extracted suppliers from HỢP ĐỒNG LÚA NĂM 2026.xlsx while preserving 119 master customers', () => {
    expect(MASTER_CUSTOMERS.length).toBe(119);
    expect(CONTRACT_SUPPLIERS.length).toBe(262);

    const names = new Set(CONTRACT_SUPPLIERS.map((s) => s.name));
    expect(names.size).toBe(CONTRACT_SUPPLIERS.length);
    expect(names.has('HẢI GIỒNG RIỀNG')).toBe(true);
    expect(names.has('QUANG MỸ TÚ')).toBe(true);
    expect(names.has('LANG GIỒNG RIỀNG')).toBe(true);

    for (const s of CONTRACT_SUPPLIERS) {
      expect(s.name).toBe(s.name.toUpperCase());
      expect(s.nameSearch).toBeTruthy();
      expect(s.count).toBeGreaterThan(0);
    }
  });

  it('merges contract suppliers with MASTER_CUSTOMERS without duplicates and supports unaccented search', () => {
    const merged = mergeUniqueCustomers(CONTRACT_SUPPLIERS, MASTER_CUSTOMERS);
    const uniqueNames = new Set(merged.map((c) => c.name));
    expect(uniqueNames.size).toBe(merged.length);
    expect(merged.length).toBe(301);

    const haiResults = searchMasterCustomers('hai giong rieng', 10, CONTRACT_SUPPLIERS);
    expect(haiResults[0]?.name).toBe('HẢI GIỒNG RIỀNG');

    const langResults = searchMasterCustomers('lang giong rieng', 10, CONTRACT_SUPPLIERS);
    expect(langResults[0]?.name).toBe('LANG GIỒNG RIỀNG');

    const quangResults = searchMasterCustomers('quang my', 10, CONTRACT_SUPPLIERS);
    expect(quangResults.some((c) => c.name === 'QUANG MỸ TÚ')).toBe(true);

    const maiResults = searchMasterCustomers('mai bac nam', 10, CONTRACT_SUPPLIERS);
    expect(maiResults[0]?.name).toBe('MAI BẮC NAM');
  });

  it('triggers bulk DB seed and merges contract suppliers into getAllCustomersAndAliases()', async () => {
    const res = await getAllCustomersAndAliases();
    expect(dbMocks.bulkSeedCustomersToDb).toHaveBeenCalledWith(CONTRACT_SUPPLIERS);
    expect(res.masterCustomers.length).toBe(119);
    expect(res.customCustomers.length).toBeGreaterThanOrEqual(262);
    expect(res.allCustomers.length).toBeGreaterThanOrEqual(301);

    const allNames = new Set(res.allCustomers.map((c) => c.name));
    expect(allNames.size).toBe(res.allCustomers.length);
    expect(allNames.has('HẢI GIỒNG RIỀNG')).toBe(true);
    expect(allNames.has('LANG GIỒNG RIỀNG')).toBe(true);
    expect(allNames.has('MAI BẮC NAM')).toBe(true);
  });
});
