import { NextRequest, NextResponse } from 'next/server';
import { requireAuthRoles, UserRole } from '@/lib/auth';
import { checkRateLimitAsync, getClientIp } from '@/lib/security/rateLimit';
import { preprocessSlipImage } from '@/lib/ocr/preprocess';
import { extractScheduleFromImage } from '@/lib/lich-hop-dong/scan-image';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ROLES: UserRole[] = ['admin', 'baocao', 'chingoc', 'contracts', 'dangtai', 'payroll'];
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
  const auth = requireAuthRoles(req, ROLES, { checkCsrf: true });
  if (!auth.ok) return auth.response;

  const ip = getClientIp(req);
  const rateLimit = await checkRateLimitAsync(
    ip,
    'lich-hop-dong-scan-image',
    MAX_SCAN_REQUESTS,
    WINDOW_MS
  );
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error: `Quá nhiều lượt quét ảnh. Vui lòng thử lại sau ${rateLimit.retryAfterSeconds} giây.`,
      },
      { status: 429 }
    );
  }

  try {
    const formData = await req.formData();
    const imageFile = formData.get('image');
    if (!(imageFile instanceof File)) {
      return NextResponse.json(
        { error: 'Vui lòng dán hoặc chọn ảnh bảng kế hoạch nhận hàng.' },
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
    const result = await extractScheduleFromImage(
      preprocessed.processedBuffer,
      preprocessed.mimeType
    );

    if (result.rows.length === 0) {
      return NextResponse.json(
        { error: 'Không đọc được dòng dữ liệu nào từ ảnh. Vui lòng chụp rõ hơn.' },
        { status: 422 }
      );
    }

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (err) {
    console.error('[lich-hop-dong/scan-image] Error:', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Không thể trích xuất dữ liệu từ ảnh.',
      },
      { status: 500 }
    );
  }
}
