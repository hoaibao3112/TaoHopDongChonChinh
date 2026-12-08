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
Hãy đọc ảnh chụp màn hình tin nhắn Zalo điều tàu.
CHÚ Ý QUAN TRỌNG:
- Trong tên @tag như "@Huy Trần-NN12" hoặc "@NOAN-NN 14", mã tàu là phần "NN + số" ở phía sau (vd: "NN12", "NN14", "NN07", "NN10"). Luôn chuẩn hóa thành NN + 2 chữ số (vd "NN 14" -> "NN14").
- Nếu trong 1 ảnh có NHIỀU khung tin nhắn điều tàu riêng (mỗi khung có KCS và khách hàng riêng), hãy tách từng khung thành từng phần tử trong mảng "groups"!

Trả về JSON theo schema:
- groups: mảng các khung tin nhắn điều tàu, mỗi phần tử gồm:
  1. vehicles: Mảng mã tàu trong khung đó (vd: ["NN07", "NN10", "NN14"]).
  2. kcs: Tên KCS phụ trách (viết HOA, bỏ chữ "Kcs", vd: "ĐẠT", "THỨC").
  3. customerGroup: Tên khách hàng / nhóm nhận (viết HOA, bỏ chữ "Nhận" / "Nhóm" nếu là tiền tố, vd: "DỐN KÊNH NHÌ", "LOAN KIÊN GIANG").
  4. riceForm: "tuoi" | "kho" | "unknown".
  5. note: Ghi chú thêm nếu có.
- rawText: Toàn bộ nội dung chữ đọc được trong ảnh.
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
                groups: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      vehicles: { type: Type.ARRAY, items: { type: Type.STRING } },
                      kcs: { type: Type.STRING },
                      customerGroup: { type: Type.STRING },
                      riceForm: { type: Type.STRING },
                      note: { type: Type.STRING },
                    },
                    required: ['vehicles', 'kcs', 'customerGroup', 'riceForm', 'note'],
                  },
                },
                rawText: { type: Type.STRING },
              },
              required: ['groups', 'rawText'],
            },
          },
        });

        const text = res.text?.trim() || '{}';
        const parsed = JSON.parse(text) as {
          groups?: Array<{
            vehicles?: string[];
            kcs?: string;
            customerGroup?: string;
            riceForm?: string;
            note?: string;
          }>;
          rawText?: string;
        };

        const groups = (Array.isArray(parsed.groups) ? parsed.groups : []).map((g) => ({
          vehicles: Array.from(
            new Set((g.vehicles || []).map((v) => normalizeVehicleCode(v)).filter(Boolean))
          ),
          kcs: String(g.kcs || '').trim().toUpperCase(),
          customerGroup: String(g.customerGroup || '').trim().toUpperCase(),
          riceForm: (g.riceForm === 'tuoi' || g.riceForm === 'kho'
            ? g.riceForm
            : 'unknown') as 'tuoi' | 'kho' | 'unknown',
          note: String(g.note || '').trim(),
        }));

        const first = groups[0];
        return {
          vehicles: Array.from(new Set(groups.flatMap((g) => g.vehicles))),
          kcs: first?.kcs || '',
          customerGroup: first?.customerGroup || '',
          riceForm: first?.riceForm || 'unknown',
          note: first?.note || '',
          rawText: String(parsed.rawText || '').trim(),
          groups,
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
