import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import fs from 'fs';
import path from 'path';
import { requireAuthRoles } from '@/lib/auth';
import {
  parseLuaTuoiWorkbook,
  parseLuaKhoWorkbook,
  findXayNsxWorksheet,
  parseXayNsxLuaKhoWorkbook,
  parseLuaTuoiChuyenNsxEntries,
  extractXayNsxAllLotCodes,
  dedupDryTransferEntries,
} from '@/lib/rice-payroll/nsx-tm-parser';
import { autoAssignAlternating2Days } from '@/lib/rice-payroll/nsx-tm-utils';
import { NSXTMEntry } from '@/lib/rice-payroll/nsx-tm-types';

export const runtime = 'nodejs';

const XLSX_READ_OPTIONS: XLSX.ParsingOptions = {
  type: 'buffer',
  dense: true,
  cellFormula: false,
  cellHTML: false,
  cellText: false,
};

function parseLotCodesInput(raw: FormDataEntryValue | null): Set<string> {
  const result = new Set<string>();
  if (typeof raw !== 'string' || !raw.trim()) return result;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        const clean = String(item ?? '').trim().toUpperCase();
        if (clean) result.add(clean);
      }
    }
  } catch {
    // Ignore malformed optional lot code filter list
  }
  return result;
}

/**
 * Đọc dữ liệu mẫu từ các file có sẵn trên máy (chạy trên Node.js server)
 */
function loadLocalSampleData(): { entries: NSXTMEntry[]; xayLotCodes: string[] } {
  const filePathTuoi = path.join(process.cwd(), 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx');
  const filePathKho = path.join(process.cwd(), 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx');
  const filePathXayNsx = path.join(process.cwd(), '1. XAY NONG SAN XANH_2026.xlsx');

  const entries: NSXTMEntry[] = [];
  const xayLotCodes = new Set<string>();

  if (fs.existsSync(filePathXayNsx)) {
    try {
      const buf = fs.readFileSync(filePathXayNsx);
      const wbXay = XLSX.read(buf, XLSX_READ_OPTIONS);
      for (const code of extractXayNsxAllLotCodes(wbXay)) {
        xayLotCodes.add(code);
      }
      entries.push(...parseXayNsxLuaKhoWorkbook(wbXay));
    } catch (e) {
      console.warn('Lỗi đọc file xay NSX mẫu:', e);
    }
  }

  if (fs.existsSync(filePathTuoi)) {
    try {
      const buf = fs.readFileSync(filePathTuoi);
      const wbTuoi = XLSX.read(buf, XLSX_READ_OPTIONS);
      entries.push(...parseLuaTuoiWorkbook(wbTuoi));
      entries.push(...parseLuaTuoiChuyenNsxEntries(wbTuoi, xayLotCodes));
    } catch (e) {
      console.warn('Lỗi đọc file lúa tươi mẫu:', e);
    }
  }

  if (fs.existsSync(filePathKho)) {
    try {
      const buf = fs.readFileSync(filePathKho);
      const wbKho = XLSX.read(buf, XLSX_READ_OPTIONS);
      entries.push(...parseLuaKhoWorkbook(wbKho));
    } catch (e) {
      console.warn('Lỗi đọc file lúa khô mẫu:', e);
    }
  }

  const deduped = dedupDryTransferEntries(entries, xayLotCodes);
  return {
    entries: autoAssignAlternating2Days(deduped),
    xayLotCodes: Array.from(xayLotCodes),
  };
}

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll', 'dangtai'], { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const contentType = req.headers.get('content-type') || '';

    // 1. Trường hợp nạp dữ liệu mẫu có sẵn trên server
    if (contentType.includes('application/json')) {
      const body = await req.json().catch(() => ({}));
      if (body.useSample) {
        const { entries, xayLotCodes } = loadLocalSampleData();
        return NextResponse.json({
          success: true,
          entries,
          total: entries.length,
          xayLotCodes,
        });
      }
    }

    // 2. Trường hợp upload FormData (file lúa tươi, file lúa khô và/hoặc file xay NSX)
    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const fileTuoi = formData.get('fileTuoi') as File | null;
      const fileKho = formData.get('fileKho') as File | null;
      const fileXayNsx = formData.get('fileXayNsx') as File | null;

      if (!fileTuoi && !fileKho && !fileXayNsx) {
        return NextResponse.json(
          { error: 'Vui lòng chọn ít nhất 1 file Excel (Lúa Tươi, Lúa Khô hoặc File Xay NSX)' },
          { status: 400 }
        );
      }

      const allEntries: NSXTMEntry[] = [];
      const xayLotCodes = parseLotCodesInput(formData.get('existingXayLotCodes'));

      // Đọc File Xay NSX trước để gom đầy đủ Mã Lô chống trùng cho File Lúa Tươi
      if (fileXayNsx) {
        const buf = Buffer.from(await fileXayNsx.arrayBuffer());
        const wbXay = XLSX.read(buf, XLSX_READ_OPTIONS);
        if (!findXayNsxWorksheet(wbXay)) {
          return NextResponse.json(
            {
              error:
                'File Xay NSX không chứa sheet "LỨC NSX" (lưu ý chỉ tải file 1. XAY NONG SAN XANH_2026.xlsx, không dùng file XAY_LUC 1 2).',
            },
            { status: 400 }
          );
        }
        for (const code of extractXayNsxAllLotCodes(wbXay)) {
          xayLotCodes.add(code);
        }
        allEntries.push(...parseXayNsxLuaKhoWorkbook(wbXay));
      }

      if (fileTuoi) {
        const buf = Buffer.from(await fileTuoi.arrayBuffer());
        const wbTuoi = XLSX.read(buf, XLSX_READ_OPTIONS);
        allEntries.push(...parseLuaTuoiWorkbook(wbTuoi));
        allEntries.push(...parseLuaTuoiChuyenNsxEntries(wbTuoi, xayLotCodes));
      }

      if (fileKho) {
        const buf = Buffer.from(await fileKho.arrayBuffer());
        const wbKho = XLSX.read(buf, XLSX_READ_OPTIONS);
        allEntries.push(...parseLuaKhoWorkbook(wbKho));
      }

      const deduped = dedupDryTransferEntries(allEntries, xayLotCodes);
      const assigned = autoAssignAlternating2Days(deduped);

      return NextResponse.json({
        success: true,
        entries: assigned,
        total: assigned.length,
        xayLotCodes: Array.from(xayLotCodes),
      });
    }

    return NextResponse.json(
      { error: 'Định dạng yêu cầu không hợp lệ' },
      { status: 400 }
    );
  } catch (err: unknown) {
    console.error('Lỗi khi phân tích file nhập sấy NSX TM:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Không thể đọc file Excel. Vui lòng kiểm tra lại định dạng file.' },
      { status: 500 }
    );
  }
}
