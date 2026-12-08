import { NextRequest, NextResponse } from 'next/server';
import { getRequestUserRole } from '@/lib/auth';
import {
  parseDispatchFromZaloText,
  parseDispatchImageWithGemini,
} from '@/lib/vehicle-board/dispatch-ocr';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function hasDispatchAccess(req: NextRequest): boolean {
  const role = getRequestUserRole(req);
  return role === 'admin' || role === 'dangtai' || role === 'baocao' || role === 'chingoc';
}

export async function POST(req: NextRequest) {
  if (!hasDispatchAccess(req)) {
    return NextResponse.json(
      { error: 'Không có quyền sử dụng chức năng đọc lệnh điều phối' },
      { status: 403 }
    );
  }

  try {
    const contentType = req.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = (await req.json()) as { text?: string };
      const text = String(body.text || '').trim();
      if (!text) {
        return NextResponse.json({ error: 'Vui lòng nhập nội dung tin nhắn Zalo.' }, { status: 400 });
      }
      return NextResponse.json({
        success: true,
        data: parseDispatchFromZaloText(text),
      });
    }

    const formData = await req.formData();
    const file = formData.get('image');
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: 'Vui lòng chọn hoặc dán ảnh chụp màn hình Zalo.' }, { status: 400 });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const mimeType = file.type || 'image/png';
    const data = await parseDispatchImageWithGemini(buf, mimeType);

    return NextResponse.json({ success: true, data });
  } catch (err: unknown) {
    console.error('[API parse-dispatch-image Error]:', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Không thể phân tích ảnh điều phối.',
      },
      { status: 500 }
    );
  }
}
