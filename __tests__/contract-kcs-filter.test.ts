import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { generateContractReportFromExcelBuffer } from '../lib/clipboard/contractExcelToReport';

const CONTRACT_FILE_PATH = path.resolve(process.cwd(), 'HỢP ĐỒNG LÚA NĂM 2026.xlsx');
const HAS_CONTRACT_FILE = fs.existsSync(CONTRACT_FILE_PATH);

function loadBuffer(): ArrayBuffer {
  const b = fs.readFileSync(CONTRACT_FILE_PATH);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}

const BASE = {
  reportDate: '2026-12-04',
  fromDate: '2026-12-05',
  newlySignedDate: '2026-12-03',
};

describe('Báo cáo theo KCS (kcsFilter)', () => {
  it.skipIf(!HAS_CONTRACT_FILE)('không lọc: giữ nguyên toàn bộ dòng và không có dòng KCS ở đầu', () => {
    const r = generateContractReportFromExcelBuffer(loadBuffer(), BASE);
    expect(r.reportText.startsWith('KCS:')).toBe(false);
    expect(r.totalRows).toBeGreaterThan(0);
  });

  it.skipIf(!HAS_CONTRACT_FILE)('lọc theo KCS: mọi dòng đều đúng KCS và có tiêu đề KCS', () => {
    const full = generateContractReportFromExcelBuffer(loadBuffer(), BASE);
    const kcs = full.filteredRows.map((x) => x.kcs).find((k) => k && k !== '0');
    expect(kcs).toBeTruthy();

    const filtered = generateContractReportFromExcelBuffer(loadBuffer(), { ...BASE, kcsFilter: kcs });
    expect(filtered.reportText.startsWith(`KCS: ${kcs!.toUpperCase()}`)).toBe(true);
    expect(filtered.totalRows).toBeLessThanOrEqual(full.totalRows);
    expect(filtered.totalRows).toBeGreaterThan(0);
    for (const row of filtered.filteredRows) {
      expect(row.kcs.toUpperCase()).toBe(kcs!.toUpperCase());
    }
  });

  it.skipIf(!HAS_CONTRACT_FILE)('KCS không có dòng nào: báo cáo rỗng, không lỗi', () => {
    const r = generateContractReportFromExcelBuffer(loadBuffer(), { ...BASE, kcsFilter: 'KHONG_TON_TAI' });
    expect(r.totalRows).toBe(0);
  });
});
