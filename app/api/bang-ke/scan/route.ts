import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles } from '@/lib/auth';
import { checkRateLimitAsync, getClientIp } from '@/lib/security/rateLimit';
import { preprocessSlipImage } from '@/lib/ocr/preprocess';
import { auditBangKeData } from '@/lib/bang-ke/audit';
import { extractBangKeFromImage } from '@/lib/bang-ke/ocr';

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
    'bang-ke-scan',
    MAX_SCAN_REQUESTS,
    WINDOW_MS
  );
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: `Quá nhiều lượt quét. Vui lòng thử lại sau ${rateLimit.retryAfterSeconds} giây.`,
      },
      { status: 429 }
    );
  }

  try {
    const formData = await req.formData();
    const imageFile = formData.get('image');
    if (!(imageFile instanceof File)) {
      return NextResponse.json(
        { error: 'Vui lòng chọn hoặc dán một ảnh phiếu kê.' },
        { status: 400 }
      );
    }

    if (imageFile.size > 10 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Ảnh vượt quá kích thước tối đa 10MB.' },
        { status: 400 }
      );
    }

    const rawBuf = Buffer.from(await imageFile.arrayBuffer());
    if (!isValidImageBuffer(rawBuf)) {
      return NextResponse.json(
        { error: 'Định dạng ảnh không hợp lệ (chỉ hỗ trợ JPEG, PNG, WEBP, HEIC).' },
        { status: 400 }
      );
    }

    const preprocessed = await preprocessSlipImage(rawBuf);
    const extracted = await extractBangKeFromImage(
      preprocessed.processedBuffer,
      preprocessed.mimeType
    );
    const audit = auditBangKeData(extracted);

    return NextResponse.json({
      success: true,
      data: {
        extracted,
        audit,
      },
    });
  } catch (err) {
    console.error('[bang-ke/scan] Error:', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Không thể quét ảnh phiếu kê. Vui lòng thử lại.',
      },
      { status: 500 }
    );
  }
}
