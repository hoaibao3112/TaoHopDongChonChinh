import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { requireAuthRoles } from '@/lib/auth';
import { parseXuatNSXTMWorkbook } from '@/lib/rice-payroll/xuat-nsx-tm-parser';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'payroll', 'dangtai'], { checkCsrf: true });
  if (!auth.ok) return auth.response;

  try {

    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    if (!file) {
      return NextResponse.json({ error: 'Chưa đính kèm file Excel' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const wb = XLSX.read(buffer, { type: 'buffer' });

    const entries = parseXuatNSXTMWorkbook(wb);

    return NextResponse.json({
      success: true,
      fileName: file.name,
      totalEntries: entries.length,
      entries,
    });
  } catch (error: unknown) {
    console.error('Lỗi parse file Xuất NSX TM:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Lỗi đọc file Excel' },
      { status: 500 }
    );
  }
}

