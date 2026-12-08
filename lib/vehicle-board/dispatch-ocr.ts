import { GoogleGenAI, Type } from '@google/genai';
import { normalizeVehicleCode } from './intake-matcher';
import { ParsedDispatchFromImage } from './types';

function getAvailableGeminiKeys(): string[] {
  const keys: string[] = [];
  if (process.env.GEMINI_API_KEYS) {
    keys.push(...process.env.GEMINI_API_KEYS.split(/[,;\s]+/).filter(Boolean));
  }
  for (const k of [
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    process.env.GEMINI_API_KEY_4,
  ]) {
    if (k && k.trim()) keys.push(k.trim());
  }
  return Array.from(new Set(keys.filter((k) => k.length > 10)));
}

/**
 * Fallback/instant parser khi người dùng dán trực tiếp tin nhắn text Zalo.
 */
export function parseDispatchFromZaloText(rawText: string): ParsedDispatchFromImage {
  const clean = (rawText || '').trim();
  const vehicleSet = new Set<string>();

  const nnMatches = clean.matchAll(/\bNN[\s\-_]*0*(\d{1,2})\b/gi);
  for (const m of nnMatches) {
    vehicleSet.add(normalizeVehicleCode(`NN${m[1]}`));
  }

  let kcs = '';
  const kcsMatch = clean.match(/\bKCS\s*[:\-]?\s*([^\n,;]+)/i);
  if (kcsMatch) {
    kcs = kcsMatch[1]
      .replace(/\b(nhận|liên hệ|nhóm)\b.*$/i, '')
      .trim()
      .toUpperCase();
  }

  let customerGroup = '';
  const groupMatch = clean.match(/\b(?:nhận\s+nhóm|nhóm|nhận\s+hàng|nhận)\s+([^\n]+)/i);
  if (groupMatch) {
    customerGroup = groupMatch[1].trim().toUpperCase();
  }

  const upper = clean.toUpperCase();
  const riceForm: ParsedDispatchFromImage['riceForm'] = upper.includes('KHÔ') || upper.includes('KHO')
    ? 'kho'
    : upper.includes('TƯƠI') || upper.includes('TUOI')
      ? 'tuoi'
      : 'unknown';

  return {
    vehicles: Array.from(vehicleSet),
    kcs,
    customerGroup,
    riceForm,
    note: '',
    rawText: clean,
  };
}

/**
 * Dùng Gemini Vision đọc ảnh chụp màn hình tin nhắn Zalo điều tàu (vd: @Nguyễn Đông-NN25 @Minhh Trườngg-NN05 liên hệ Kcs nhân Nhận nhóm hải giồng riềng).
 */
export async function parseDispatchImageWithGemini(
  imageBuffer: Buffer,
  mimeType = 'image/png'
): Promise<ParsedDispatchFromImage> {
  const apiKeys = getAvailableGeminiKeys();
  if (apiKeys.length === 0) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY để đọc ảnh.');
  }

  const prompt = `
Bạn là trợ lý điều phối phương tiện tại công ty lúa gạo XNK Chơn Chính.
Hãy đọc ảnh chụp màn hình tin nhắn Zalo điều tàu và trích xuất đúng thông tin JSON:
1. vehicles: Mảng mã phương tiện được điều (vd: ["NN25", "NN05"] — chuẩn hóa thành NN + 2 chữ số nếu là tàu Nguyên Nguyên, hoặc biển số/tên ghe ngoài nếu không phải NN).
2. kcs: Tên nhân viên KCS phụ trách (viết HOA, chỉ lấy tên, bỏ chữ "Kcs", vd: "NHÂN").
3. customerGroup: Tên khách hàng hoặc nhóm nhận hàng (viết HOA, bỏ chữ "Nhận" / "Nhóm" ở đầu nếu không cần, vd: "HẢI GIỒNG RIỀNG").
4. riceForm: "tuoi" nếu có nhắc lúa tươi/sấy, "kho" nếu nhắc lúa khô, còn không rõ thì "unknown".
5. note: Ghi chú thêm nếu có (vd: giờ điều hoặc dặn dò khác).
6. rawText: Toàn bộ nội dung chữ đọc được trong tin nhắn điều tàu.

Chỉ trả về JSON hợp lệ theo schema. Không tự bịa mã tàu nếu không thấy trong ảnh.
`;

  const candidateModels = Array.from(
    new Set([
      process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
    ])
  );

  let lastErr: unknown = null;

  for (const key of apiKeys) {
    const ai = new GoogleGenAI({ apiKey: key });
    for (const model of candidateModels) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  inlineData: {
                    data: imageBuffer.toString('base64'),
                    mimeType,
                  },
                },
                { text: prompt },
              ],
            },
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                vehicles: { type: Type.ARRAY, items: { type: Type.STRING } },
                kcs: { type: Type.STRING },
                customerGroup: { type: Type.STRING },
                riceForm: { type: Type.STRING },
                note: { type: Type.STRING },
                rawText: { type: Type.STRING },
              },
              required: ['vehicles', 'kcs', 'customerGroup', 'riceForm', 'note', 'rawText'],
            },
          },
        });

        const text = res.text?.trim() || '{}';
        const parsed = JSON.parse(text) as Partial<ParsedDispatchFromImage>;
        const vehicles = Array.isArray(parsed.vehicles)
          ? Array.from(new Set(parsed.vehicles.map((v) => normalizeVehicleCode(v)).filter(Boolean)))
          : [];
        const rf =
          parsed.riceForm === 'tuoi' || parsed.riceForm === 'kho' ? parsed.riceForm : 'unknown';

        return {
          vehicles,
          kcs: String(parsed.kcs || '').trim().toUpperCase(),
          customerGroup: String(parsed.customerGroup || '').trim().toUpperCase(),
          riceForm: rf,
          note: String(parsed.note || '').trim(),
          rawText: String(parsed.rawText || '').trim(),
        };
      } catch (err) {
        lastErr = err;
      }
    }
  }

  throw new Error(
    'Không thể đọc ảnh Zalo điều tàu bằng Gemini OCR: ' +
      (lastErr instanceof Error ? lastErr.message : String(lastErr))
  );
}
