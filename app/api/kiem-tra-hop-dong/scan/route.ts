import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles } from '@/lib/auth';
import { checkRateLimitAsync, getClientIp } from '@/lib/security/rateLimit';
import { preprocessSlipImage } from '@/lib/ocr/preprocess';
import { auditContractWithGemini, ContractImageInput } from '@/lib/kiem-tra-hop-dong/ocr';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_SCAN_REQUESTS = 10;
const WINDOW_MS = 60 * 1000;

function isValidImageBuffer(buffer: Buffer): boolean {
  if (buffer.length < 12) return false;
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isWebp =
    buffer.slice(0, 4).toString('ascii') === 'RIFF' &&
    buffer.slice(8, 12).toString('ascii') === 'WEBP';
  const isHeic = buffer.slice(4, 8).toString('ascii') === 'ftyp';
  return isJpeg || isPng || isWebp || isHeic;
}

export async function POST(req: NextRequest) {
  const auth = requireAuthRoles(
    req,
    ['admin', 'contracts', 'dangtai', 'payroll', 'chingoc', 'baocao'],
    { checkCsrf: true }
  );
  if (!auth.ok) return auth.response;

  const ip = getClientIp(req);
  const rateLimit = await checkRateLimitAsync(
    ip,
    'kiem-tra-hop-dong-scan',
    MAX_SCAN_REQUESTS,
    WINDOW_MS
  );
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: `Quá nhiều lượt kiểm tra. Vui lòng thử lại sau ${rateLimit.retryAfterSeconds} giây.`,
      },
      { status: 429 }
    );
  }

  try {
    const formData = await req.formData();
    const pastedText = String(formData.get('text') || '').trim();
    const imageFiles: File[] = [];

    formData.forEach((value, key) => {
      if ((key === 'images' || key === 'image') && value instanceof File) {
        imageFiles.push(value);
      }
    });

    if (imageFiles.length === 0 && !pastedText) {
      return NextResponse.json(
        { error: 'Vui lòng dán ảnh hợp đồng (Ctrl+V) hoặc nhập nội dung cần kiểm tra.' },
        { status: 400 }
      );
    }

    if (imageFiles.length > 6) {
      return NextResponse.json(
        { error: 'Tối đa 6 trang ảnh hợp đồng cho mỗi lượt kiểm tra.' },
        { status: 400 }
      );
    }

    const processedImages: ContractImageInput[] = [];
    for (const file of imageFiles) {
      if (file.size > 10 * 1024 * 1024) {
        return NextResponse.json(
          { error: `Ảnh "${file.name}" vượt quá kích thước tối đa 10MB.` },
          { status: 400 }
        );
      }
      const rawBuf = Buffer.from(await file.arrayBuffer());
      if (!isValidImageBuffer(rawBuf)) {
        return NextResponse.json(
          { error: `File "${file.name}" không phải ảnh hợp lệ.` },
          { status: 400 }
        );
      }
      const preprocessed = await preprocessSlipImage(rawBuf);
      processedImages.push({
        buffer: preprocessed.processedBuffer,
        mimeType: preprocessed.mimeType,
      });
    }

    const result = await auditContractWithGemini({
      images: processedImages,
      pastedText,
    });

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (err) {
    console.error('[kiem-tra-hop-dong/scan] Error:', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Không thể kiểm tra hợp đồng. Vui lòng thử lại.',
      },
      { status: 500 }
    );
  }
}
