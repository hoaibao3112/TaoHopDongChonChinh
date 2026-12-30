import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles } from '@/lib/auth';
import { checkRateLimitAsync, getClientIp } from '@/lib/security/rateLimit';
import { extractDriverRegistrationSlip } from '@/lib/dang-tai/ocr';
import { buildDriverSlipPreviewRows } from '@/lib/dang-tai/driverSlipMatcher';
import { getDangTaiList } from '@/lib/dang-tai/storage';
import { getAllCustomersAndAliases } from '@/lib/dang-tai/customerStorage';
import { XeDangTai } from '@/lib/dang-tai/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function getTodayString(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(req, ['admin', 'dangtai'], { checkCsrf: true });
  if (!auth.ok) return auth.response;

  const rl = await checkRateLimitAsync(getClientIp(req), 'dang-tai-scan-driver-info', 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Quá nhiều yêu cầu quét AI. Vui lòng thử lại sau ${rl.retryAfterSeconds} giây.` },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
  }

  try {
    const formData = await req.formData();
    const date = (formData.get('date') as string) || getTodayString();

    const clientItemsRaw = formData.get('currentItems') as string | null;
    let currentList: XeDangTai[] = [];
    if (clientItemsRaw) {
      try {
        const parsed = JSON.parse(clientItemsRaw);
        if (Array.isArray(parsed)) {
          currentList = parsed;
        }
      } catch {
        // Fallback to DB/storage
      }
    }
    if (currentList.length === 0) {
      currentList = await getDangTaiList(date);
    }

    const imageFiles: File[] = [];
    formData.forEach((value, key) => {
      if ((key === 'images' || key === 'image') && value instanceof File) {
        imageFiles.push(value);
      }
    });

    if (imageFiles.length === 0) {
      return NextResponse.json(
        { error: 'Vui lòng chọn ít nhất 1 ảnh Phiếu Thông Tin Giao / Nhận Hàng Hóa' },
        { status: 400 }
      );
    }

    const ocrOutputs = await Promise.all(
      imageFiles.map(async (file) => {
        const buffer = Buffer.from(await file.arrayBuffer());
        const mimeType = file.type || 'image/jpeg';
        const previewImage = `data:${mimeType};base64,${buffer.toString('base64')}`;

        try {
          const ocr = await extractDriverRegistrationSlip(buffer, mimeType);
          return { file, previewImage, ocr, error: null };
        } catch (err: unknown) {
          console.error(`[Scan Driver Info Error] File ${file.name}:`, err);
          return {
            file,
            previewImage,
            ocr: null,
            error: err instanceof Error ? err.message : 'Không đọc được phiếu thông tin xe',
          };
        }
      })
    );

    let customAliases = undefined;
    let customCustomers = undefined;
    try {
      const custData = await getAllCustomersAndAliases();
      customAliases = custData.aliases;
      customCustomers = custData.customCustomers;
    } catch {}

    const successOutputs = ocrOutputs
      .filter((o): o is typeof o & { ocr: NonNullable<typeof o.ocr> } => Boolean(o.ocr))
      .map((o) => ({
        fileName: o.file.name,
        previewImage: o.previewImage,
        ocr: o.ocr,
      }));

    const failedFiles = ocrOutputs
      .filter((o) => !o.ocr)
      .map((o) => ({
        fileName: o.file.name,
        error: o.error || 'Lỗi OCR',
      }));

    const previewRows = buildDriverSlipPreviewRows(successOutputs, currentList, date, {
      customAliases,
      customCustomers,
    });

    return NextResponse.json({
      success: true,
      message: `Đã đọc ${successOutputs.length}/${imageFiles.length} phiếu thông tin xe`,
      previewRows,
      failedFiles,
    });
  } catch (err: unknown) {
    console.error('[API DangTai Scan Driver Info Error]:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Lỗi hệ thống khi quét phiếu thông tin xe' },
      { status: 500 }
    );
  }
}
