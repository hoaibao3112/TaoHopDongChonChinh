import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { getRequestUserRole, isRequestAuthenticated, UserRole } from '@/lib/auth';
import { extractDangTaiSlipData } from '@/lib/dang-tai/ocr';
import { normalizeCustomerName, MasterCustomer, CustomerAlias } from '@/lib/dang-tai/customers';
import { getAllCustomersAndAliases } from '@/lib/dang-tai/customerStorage';
import { buildSlipExcelRow, SlipExcelRow } from '@/lib/rice-intake/slip-to-excel-row';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ALLOWED_ROLES = new Set<UserRole>([
  'admin',
  'dangtai',
  'payroll',
  'contracts',
  'chingoc',
  'baocao',
]);

const MAX_IMAGES_PER_REQUEST = 25;
const MAX_SINGLE_FILE_BYTES = 10 * 1024 * 1024; // 10MB

export interface ScanSlipItemResponse {
  fileName: string;
  success: boolean;
  row?: SlipExcelRow;
  error?: string;
}

export async function POST(req: NextRequest) {
  if (!isRequestAuthenticated(req)) {
    return NextResponse.json({ error: 'Chưa xác thực phiên đăng nhập' }, { status: 401 });
  }

  const role = getRequestUserRole(req);
  if (!role || !ALLOWED_ROLES.has(role)) {
    return NextResponse.json({ error: 'Tài khoản không có quyền sử dụng chức năng này' }, { status: 403 });
  }

  try {
    const formData = await req.formData();
    const defaultContractNo = String(formData.get('defaultContractNo') ?? '00').trim() || '00';
    const defaultBuyer = String(formData.get('defaultBuyer') ?? '').trim().toUpperCase();

    const imageFiles: File[] = [];
    formData.forEach((value, key) => {
      if (key === 'images' && value instanceof File && value.size > 0) {
        imageFiles.push(value);
      }
    });

    if (imageFiles.length === 0) {
      return NextResponse.json({ error: 'Vui lòng chọn ít nhất 1 ảnh phiếu cân' }, { status: 400 });
    }

    if (imageFiles.length > MAX_IMAGES_PER_REQUEST) {
      return NextResponse.json(
        { error: `Chỉ hỗ trợ quét tối đa ${MAX_IMAGES_PER_REQUEST} phiếu cân mỗi lần` },
        { status: 400 }
      );
    }

    for (const file of imageFiles) {
      if (file.type && !file.type.startsWith('image/')) {
        return NextResponse.json(
          { error: `Tệp "${file.name}" không phải định dạng ảnh hợp lệ` },
          { status: 400 }
        );
      }
      if (file.size > MAX_SINGLE_FILE_BYTES) {
        return NextResponse.json(
          { error: `Ảnh "${file.name}" vượt quá dung lượng tối đa 10MB` },
          { status: 400 }
        );
      }
    }

    let customAliases: CustomerAlias[] = [];
    let customCustomers: MasterCustomer[] = [];
    try {
      const custData = await getAllCustomersAndAliases();
      customAliases = custData.aliases || [];
      customCustomers = custData.customCustomers || [];
    } catch (custErr) {
      console.warn('[scan-slips] Không tải được danh sách custom customers:', custErr);
    }

    const ocrOutputs = await Promise.all(
      imageFiles.map(async (file): Promise<ScanSlipItemResponse> => {
        try {
          const buffer = Buffer.from(await file.arrayBuffer());
          const mimeType = file.type || 'image/jpeg';
          const ocrData = await extractDangTaiSlipData(buffer, mimeType);
          const normalizedCustomer = normalizeCustomerName(
            ocrData.khachHang,
            customAliases,
            customCustomers
          );

          const row = buildSlipExcelRow({
            id: randomUUID(),
            fileName: file.name,
            ocrData,
            normalizedCustomerName: normalizedCustomer,
            defaultContractNo,
            defaultBuyer,
          });

          return {
            fileName: file.name,
            success: true,
            row,
          };
        } catch (err: unknown) {
          console.error(`[scan-slips] Lỗi OCR file ${file.name}:`, err);
          return {
            fileName: file.name,
            success: false,
            error: err instanceof Error ? err.message : 'Không đọc được phiếu cân',
          };
        }
      })
    );

    const successCount = ocrOutputs.filter((item) => item.success).length;
    const errorCount = ocrOutputs.length - successCount;

    return NextResponse.json({
      results: ocrOutputs,
      stats: {
        total: ocrOutputs.length,
        successCount,
        errorCount,
      },
    });
  } catch (err: unknown) {
    console.error('[scan-slips] Request error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi máy chủ khi xử lý phiếu cân' },
      { status: 500 }
    );
  }
}
