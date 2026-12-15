import { GoogleGenAI, Type } from '@google/genai';
import { getAvailableGeminiKeys } from '../ocr/gemini';
import { ScannedWeighingSlipData } from './weighing-slip-audit';

const WEIGHING_SLIP_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    customerName: { type: Type.STRING, description: 'Khách hàng (vd: Đốn Kinh Nhì)' },
    kcsName: { type: Type.STRING, description: 'KCS (vd: Đô)' },
    dateDisplay: { type: Type.STRING, description: 'Ngày tháng năm (DD/MM/YYYY)' },
    riceVariety: { type: Type.STRING, description: 'Loại lúa (vd: OM18 Tươi)' },
    vehicleCode: { type: Type.STRING, description: 'Số ĐKPT (vd: NN 20)' },
    rows: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          stt: { type: Type.INTEGER },
          farmerName: { type: Type.STRING },
          quantityKg: { type: Type.NUMBER, description: 'Số lượng kg viết tay (số nguyên)' },
        },
        required: ['stt', 'farmerName', 'quantityKg'],
      },
    },
    printedTotalKg: { type: Type.NUMBER, description: 'Số ở dòng TỔNG CỘNG (0 nếu bỏ trống)' },
    bagCount: { type: Type.NUMBER },
    bagDeductionKg: { type: Type.NUMBER, description: 'Trừ bao (kg)' },
    impurityDeductionKg: { type: Type.NUMBER, description: 'Trừ tạp chất (kg)' },
    printedRemainingKg: { type: Type.NUMBER, description: 'Số ở dòng CÒN LẠI (vd: 176294)' },
  },
  required: [
    'customerName',
    'kcsName',
    'dateDisplay',
    'riceVariety',
    'vehicleCode',
    'rows',
    'printedTotalKg',
    'bagCount',
    'bagDeductionKg',
    'impurityDeductionKg',
    'printedRemainingKg',
  ],
};

function sanitizeInt(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

/**
 * Dùng Gemini Vision đọc ảnh "PHIẾU CÂN" chi tiết các hộ cân viết tay.
 */
export async function extractWeighingSlipFromImage(
  imageBuffer: Buffer,
  mimeType = 'image/jpeg'
): Promise<ScannedWeighingSlipData> {
  const keys = getAvailableGeminiKeys();
  if (keys.length === 0) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY trên môi trường server.');
  }

  const prompt = `
Bạn là chuyên gia đọc ảnh "PHIẾU CÂN" chi tiết của Công ty TNHH XNK Chơn Chính.
Bảng có 2 cụm cột song song: bên trái STT 1..12, bên phải STT 13..24.
Hãy đọc chính xác từng hộ có ghi số lượng (bỏ qua các dòng trống):

1. Thông tin đầu phiếu:
   - customerName: Khách hàng (vd: "Đốn Kinh Nhì")
   - kcsName: KCS (vd: "Đô")
   - dateDisplay: Ngày tháng năm DD/MM/YYYY (vd: "14/12/2026")
   - riceVariety: Loại lúa (vd: "OM18 Tươi")
   - vehicleCode: Số ĐKPT (vd: "NN 20")

2. Danh sách các hộ cân (đọc cả bên trái STT 1..12 lẫn bên phải STT 13..24):
   - stt: Số thứ tự (1, 2, ..., 13...)
   - farmerName: Tên hộ (vd: "5 Đông", "7 Nhàn", "Loan"...)
   - quantityKg: Số lượng kg viết tay (lưu ý dấu "." hoặc "," là phân cách hàng nghìn, vd "7.584" -> 7584, "68.837" -> 68837). Đọc kỹ từng chữ số viết tay (1/7, 4/9, 5/6, 3/8, 0/6), KHÔNG tự sửa số cho khớp tổng.

3. Tổng & các khoản trừ ở cuối bảng:
   - printedTotalKg: Số ở dòng "TỔNG CỘNG" (nếu để trống -> 0).
   - bagCount: Số bao (nếu trống -> 0).
   - bagDeductionKg: Trừ bao kg (nếu trống -> 0).
   - impurityDeductionKg: Trừ tạp chất kg (nếu trống -> 0).
   - printedRemainingKg: Số ở dòng "CÒN LẠI" (vd "176.294" -> 176294). Đọc đúng con số viết trên giấy!
`.trim();

  const preferredModel = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const candidateModels = Array.from(
    new Set([preferredModel, 'gemini-2.5-flash', 'gemini-3.1-flash-lite'])
  );

  let lastError: unknown = null;

  for (const apiKey of keys) {
    let aiClient: GoogleGenAI;
    try {
      aiClient = new GoogleGenAI({ apiKey });
    } catch (err) {
      lastError = err;
      continue;
    }

    for (const model of candidateModels) {
      try {
        const response = await aiClient.models.generateContent({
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
            responseSchema: WEIGHING_SLIP_SCHEMA,
            temperature: 0.1,
          },
        });

        const rawText = response.text?.trim();
        if (!rawText) throw new Error('Gemini trả về kết quả rỗng.');

        const parsed = JSON.parse(rawText) as Partial<ScannedWeighingSlipData>;
        const rows = Array.isArray(parsed.rows)
          ? parsed.rows
              .map((r, idx) => ({
                stt: Number(r.stt) || idx + 1,
                farmerName: String(r.farmerName ?? '').trim(),
                quantityKg: sanitizeInt(r.quantityKg),
              }))
              .filter((r) => r.quantityKg > 0 || r.farmerName !== '')
          : [];

        return {
          customerName: String(parsed.customerName ?? '').trim(),
          kcsName: String(parsed.kcsName ?? '').trim(),
          dateDisplay: String(parsed.dateDisplay ?? '').trim(),
          riceVariety: String(parsed.riceVariety ?? '').trim(),
          vehicleCode: String(parsed.vehicleCode ?? '').trim(),
          rows,
          printedTotalKg: sanitizeInt(parsed.printedTotalKg),
          bagCount: sanitizeInt(parsed.bagCount),
          bagDeductionKg: sanitizeInt(parsed.bagDeductionKg),
          impurityDeductionKg: sanitizeInt(parsed.impurityDeductionKg),
          printedRemainingKg: sanitizeInt(parsed.printedRemainingKg),
        };
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (/429|RESOURCE_EXHAUSTED|quota|API_KEY_INVALID/i.test(msg)) {
          break;
        }
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Không thể đọc ảnh Phiếu Cân bằng Gemini.');
}
