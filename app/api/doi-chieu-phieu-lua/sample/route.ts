import fs from 'fs';
import path from 'path';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles, UserRole } from '@/lib/auth';
import { CustomerAlias, MasterCustomer } from '@/lib/dang-tai/customers';
import { getAllCustomersAndAliases } from '@/lib/dang-tai/customerStorage';
import { parseFreshRiceSheetForReconcile } from '@/lib/rice-audit/bang-ke-reconcile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_ROLES: readonly UserRole[] = [
  'admin',
  'contracts',
  'dangtai',
  'payroll',
  'chingoc',
  'baocao',
  'kiemtra',
];

const DEFAULT_FRESH_FILE = 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx';

async function loadCustomerDictionaries(): Promise<{
  customAliases: CustomerAlias[];
  customCustomers: MasterCustomer[];
}> {
  try {
    const custData = await getAllCustomersAndAliases();
    return {
      customAliases: custData.aliases || [],
      customCustomers: custData.customCustomers || [],
    };
  } catch {
    return { customAliases: [], customCustomers: [] };
  }
}

export async function GET(req: NextRequest) {
  const auth = requireAuthRoles(req, ALLOWED_ROLES);
  if (!auth.ok) return auth.response;

  const dicts = await loadCustomerDictionaries();
  return NextResponse.json({ success: true, data: dicts });
}

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ALLOWED_ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {
    const filePath = path.join(process.cwd(), DEFAULT_FRESH_FILE);
    if (!fs.existsSync(filePath)) {
      return NextResponse.json(
        {
          error:
            'Không tìm thấy file Lúa Tươi mẫu trên máy chủ. Vui lòng chọn file Excel trực tiếp từ máy của bạn.',
        },
        { status: 404 }
      );
    }

    const buffer = fs.readFileSync(filePath);
    const dicts = await loadCustomerDictionaries();
    const parsed = parseFreshRiceSheetForReconcile(buffer, dicts);

    return NextResponse.json({
      success: true,
      data: {
        fileName: DEFAULT_FRESH_FILE,
        sheetName: parsed.sheetName,
        rows: parsed.rows,
        ...dicts,
      },
    });
  } catch (err) {
    console.error('[doi-chieu-phieu-lua/sample] Error:', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Không thể đọc file Excel Lúa Tươi mẫu.',
      },
      { status: 500 }
    );
  }
}
