import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getRequestUserRole } from '@/lib/auth';
import { analyzeRiceMonthlyStats } from '@/lib/rice-stats/monthly-stats-parser';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEFAULT_FRESH_FILE = 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx';
const DEFAULT_DRY_FILE = 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx';
const DEFAULT_CONTRACT_FILE = 'HỢP ĐỒNG LÚA NĂM 2026.xlsx';
const DEFAULT_LUC12_FILE = '1. FILE XAY_LUC 1 2_ 2026.xlsx';
const DEFAULT_LUC_NSX_FILE = '1. XAY NONG SAN XANH_2026.xlsx';

function hasStatsAccess(req: NextRequest): boolean {
  const role = getRequestUserRole(req);
  return role === 'admin' || role === 'payroll' || role === 'baocao' || role === 'contracts';
}

async function resolveExcelBuffer(
  entry: FormDataEntryValue | null,
  useLocalSample: boolean,
  defaultFileName: string
): Promise<Buffer | null> {
  if (entry instanceof File && entry.size > 0) {
    return Buffer.from(await entry.arrayBuffer());
  }
  if (useLocalSample) {
    const localPath = path.join(process.cwd(), defaultFileName);
    if (fs.existsSync(localPath)) {
      return fs.readFileSync(localPath);
    }
  }
  return null;
}

export async function POST(req: NextRequest) {
  if (!hasStatsAccess(req)) {
    return NextResponse.json(
      { error: 'Không có quyền truy cập phân hệ Thống Kê Lúa' },
      { status: 403 }
    );
  }

  try {
    const formData = await req.formData();
    const monthKey = String(formData.get('monthKey') || '').trim();
    const useLocalSample = String(formData.get('useLocalSample') || '') === 'true';

    const [freshBuffer, dryBuffer, contractBuffer, luc12Buffer, lucNsxBuffer] = await Promise.all([
      resolveExcelBuffer(formData.get('freshFile'), useLocalSample, DEFAULT_FRESH_FILE),
      resolveExcelBuffer(formData.get('dryFile'), useLocalSample, DEFAULT_DRY_FILE),
      resolveExcelBuffer(formData.get('contractFile'), useLocalSample, DEFAULT_CONTRACT_FILE),
      resolveExcelBuffer(formData.get('luc12File'), useLocalSample, DEFAULT_LUC12_FILE),
      resolveExcelBuffer(formData.get('lucNsxFile'), useLocalSample, DEFAULT_LUC_NSX_FILE),
    ]);

    if (!freshBuffer && !dryBuffer && !contractBuffer && !luc12Buffer && !lucNsxBuffer) {
      return NextResponse.json(
        { error: 'Vui lòng tải lên ít nhất 1 file Excel Lúa Tươi, Lúa Khô, Hợp Đồng hoặc Lức Xay.' },
        { status: 400 }
      );
    }

    const result = analyzeRiceMonthlyStats({
      freshBuffer,
      dryBuffer,
      contractBuffer,
      luc12Buffer,
      lucNsxBuffer,
      monthKey: monthKey || undefined,
    });

    return NextResponse.json({ success: true, data: result });
  } catch (err: unknown) {
    console.error('[API Rice Stats Analyze Error]:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi phân tích file Excel lúa' },
      { status: 500 }
    );
  }
}
