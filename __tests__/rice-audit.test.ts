import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { checkPassword } from '../lib/auth';
import { analyzeRiceAudit } from '../lib/rice-audit/audit-engine';
import { buildAuditReportWorkbookBuffer } from '../lib/rice-audit/export-excel';

const AUDIT_FRESH_PATH = path.join(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');
const AUDIT_DRY_PATH = path.join(process.cwd(), 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx');
const AUDIT_CONTRACT_PATH = path.join(process.cwd(), 'HỢP ĐỒNG LÚA NĂM 2026.xlsx');
const HAS_AUDIT_REAL_FILES =
  fs.existsSync(AUDIT_FRESH_PATH) && fs.existsSync(AUDIT_DRY_PATH) && fs.existsSync(AUDIT_CONTRACT_PATH);

describe('Rice Audit Tab & Engine', () => {
  it('authenticates KIEMTRA password into kiemtra role', () => {
    const res = checkPassword('KIEMTRA');
    expect(res.isAuthenticated).toBe(true);
    expect(res.role).toBe('kiemtra');
    expect(res.redirectUrl).toBe('/kiem-tra-lua');

    const bad = checkPassword('kiemtra');
    expect(bad.isAuthenticated).toBe(false);
  });

  it('analyzes synthetic fresh & dry rice Excel workbooks and exports report', () => {
    const freshWb = XLSX.utils.book_new();
    const freshRows = [
      ['SỐ HĐ', 'NGÀY CÂN', 'NHÂN VIÊN THU MUA', 'KHÁCH HÀNG', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'SỐ LƯỢNG (KG)', 'GIÁ HẾT PHÍ', 'SANG LÚA', 'THÀNH TIỀN LỌT LÒNG', 'TRỪ CỌC', 'TẠM ỨNG', 'THANH TOÁN'],
      ['01', '01/12/2026', 'ĐẠT', 'TRƯỜNG CÀ MAU', 'GHE 01', 'OM18', 'WRONGPREFIX01', 100000, 7500, 0, 750000000, 0, 0, 750000000],
      ['01', '02/12/2026', 'ĐẠT', 'TRƯỜNG CÀ MAU', 'GHE 02', 'OM18', 'TCM02122601', 100000, 7500, 0, 750000000, 0, 0, 750000000],
      ['01', '03/12/2026', 'ĐẠT', 'TRƯỜNG CÀ MAU', 'GHE 03', 'OM18', 'TCM03122601', 100000, 7500, 0, 750000000, 0, 0, 750000000],
    ];
    XLSX.utils.book_append_sheet(freshWb, XLSX.utils.aoa_to_sheet(freshRows), 'LUA TUOI (2)');
    const freshBuffer = XLSX.write(freshWb, { type: 'buffer', bookType: 'xlsx' });

    const dryWb = XLSX.utils.book_new();
    const dryRows = [
      ['SỐ HĐ', 'NGÀY CÂN', 'NHÂN VIÊN THU MUA', 'NHÀ CUNG CẤP', 'PHƯƠNG TIỆN', 'LOẠI LÚA', 'MÃ LÔ', 'SỐ LƯỢNG', 'GIÁ LÚA', 'THÀNH TIỀN LÚA', 'TẠM ỨNG', 'TRỪ CỌC', 'THANH TOÁN'],
      ['01', '04/12/2026', 'NHÂN', 'TRƯỜNG CÀ MAU', 'XE 01', 'OM18', 'TCM04122601', 50000, 8800, 440000000, 0, 0, 440000000],
    ];
    XLSX.utils.book_append_sheet(dryWb, XLSX.utils.aoa_to_sheet(dryRows), 'LUA KHÔ 2026');
    const dryBuffer = XLSX.write(dryWb, { type: 'buffer', bookType: 'xlsx' });

    const result = analyzeRiceAudit({ freshBuffer, dryBuffer, priceDeviationPct: 6 });
    expect(result.summary.totalFreshRows).toBe(3);
    expect(result.summary.totalDryRows).toBe(1);
    const exported = buildAuditReportWorkbookBuffer(result, result.issues, 'Tháng 12/2026');
    expect(exported.byteLength).toBeGreaterThan(1000);
  });

  it.skipIf(!HAS_AUDIT_REAL_FILES)('analyzes real fresh and dry rice Excel files and exports report', () => {
    const freshBuffer = fs.readFileSync(AUDIT_FRESH_PATH);
    const dryBuffer = fs.readFileSync(AUDIT_DRY_PATH);
    const contractBuffer = fs.readFileSync(AUDIT_CONTRACT_PATH);

    const result = analyzeRiceAudit({
      freshBuffer,
      dryBuffer,
      contractBuffer,
      priceDeviationPct: 6,
    });

    expect(result.summary.totalFreshRows).toBe(3043);
    expect(result.summary.totalDryRows).toBe(423);
    expect(result.summary.totalContractRows).toBeGreaterThan(2000);
    expect(result.summary.totalIssues).toBeGreaterThan(0);
    expect(result.summary.byCategory.lot_code).toBeGreaterThan(0);
    expect(result.summary.byCategory.customer).toBeGreaterThan(0);
    expect(result.summary.byCategory.contract).toBeGreaterThan(0);
    expect(result.availableMonths.length).toBeGreaterThan(0);
    expect(result.availableMonths[0].key).toMatch(/^\d{4}-\d{2}$/);
    expect(result.issues.some((i) => i.monthKey === result.availableMonths[0].key)).toBe(true);

    const exported = buildAuditReportWorkbookBuffer(result, result.issues, result.availableMonths[0].label);
    expect(exported.byteLength).toBeGreaterThan(1000);
  });
});
