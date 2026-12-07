import { NextRequest, NextResponse } from 'next/server';
import * as fs from 'fs';
import * as path from 'path';
import { getRequestUserRole } from '@/lib/auth';
import { parseContractWorkbookForDeduction } from '@/lib/contract-deduction/contract-parser';
import {
  DailyIntakeKhoRow,
  DailyIntakeTuoiRow,
  parseDailyIntakeKhoExcel,
  parseDailyIntakeTuoiExcel,
} from '@/lib/rice-payroll/daily-intake-report';
import { parseDailyPlanWorkbook } from '@/lib/rice-progress/daily-plan-parser';
import { DailyPlanDay } from '@/lib/rice-progress/types';
import { ContractGroup, ContractSheetRow } from '@/lib/contract-deduction/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FILE_PLAN = 'KẾ HOẠCH NHẬN HÀNG HẰNG NGÀY.xlsx';
const FILE_CONTRACT = 'HỢP ĐỒNG LÚA NĂM 2026.xlsx';
const FILE_KHO_DATA = 'THINH_LUA_KHO.xlsx';
const FILE_TUOI_DATA = 'THINH_LUA_TUOI.xlsx';
const FILE_KHO_LEGACY = 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx';
const FILE_TUOI_LEGACY = 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx';

function hasProgressAccess(req: NextRequest): boolean {
  const role = getRequestUserRole(req);
  return role === 'admin' || role === 'dangtai' || role === 'baocao' || role === 'chingoc';
}

function resolveFile(cwd: string, primaryInData: string | null, rootName: string): string | null {
  try {
    if (primaryInData) {
      const p1 = path.join(cwd, 'data', primaryInData);
      if (fs.existsSync(p1)) return p1;
    }
    const p2 = path.join(cwd, rootName);
    if (fs.existsSync(p2)) return p2;
  } catch {
    // ignore fs errors
  }
  return null;
}

export async function GET(request: NextRequest) {
  if (!hasProgressAccess(request)) {
    return NextResponse.json(
      { error: 'Không có quyền truy cập Báo Cáo Tiến Độ & Thu Mua' },
      { status: 403 }
    );
  }

  try {
    const cwd = process.cwd();
    const pathPlan = resolveFile(cwd, FILE_PLAN, FILE_PLAN);
    const pathTuoi = resolveFile(cwd, FILE_TUOI_DATA, FILE_TUOI_LEGACY);
    const pathKho = resolveFile(cwd, FILE_KHO_DATA, FILE_KHO_LEGACY);
    const pathContract = resolveFile(cwd, null, FILE_CONTRACT);

    let planDays: DailyPlanDay[] = [];
    let tuoiRows: DailyIntakeTuoiRow[] = [];
    let khoRows: DailyIntakeKhoRow[] = [];
    let contractRows: ContractSheetRow[] = [];
    let contractGroups: ContractGroup[] = [];

    if (pathPlan) {
      const parsed = parseDailyPlanWorkbook(fs.readFileSync(pathPlan));
      planDays = parsed.days;
    }
    if (pathTuoi) {
      tuoiRows = parseDailyIntakeTuoiExcel(fs.readFileSync(pathTuoi));
    }
    if (pathKho) {
      khoRows = parseDailyIntakeKhoExcel(fs.readFileSync(pathKho));
    }
    if (pathContract) {
      const parsedContract = parseContractWorkbookForDeduction(fs.readFileSync(pathContract));
      contractRows = parsedContract.rows;
      contractGroups = parsedContract.groups;
    }

    return NextResponse.json({
      success: true,
      planDays,
      tuoiRows,
      khoRows,
      contractRows,
      contractGroups,
      fileMeta: {
        planName: pathPlan ? path.basename(pathPlan) : null,
        tuoiName: pathTuoi ? path.basename(pathTuoi) : null,
        khoName: pathKho ? path.basename(pathKho) : null,
        contractName: pathContract ? path.basename(pathContract) : null,
      },
    });
  } catch (error: unknown) {
    console.error('Lỗi đọc dữ liệu mẫu Báo Cáo Tiến Độ:', error);
    return NextResponse.json(
      {
        error:
          'Không thể đọc dữ liệu Báo Cáo Tiến Độ: ' +
          (error instanceof Error ? error.message : String(error)),
      },
      { status: 500 }
    );
  }
}
