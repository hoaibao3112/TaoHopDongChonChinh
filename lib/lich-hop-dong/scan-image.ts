import { GoogleGenAI, Type } from '@google/genai';
import { getAvailableGeminiKeys } from '../ocr/gemini';
import {
  ContractWorkbookEntry,
  findBestContractMatchForRow,
} from './contract-workbook';
import { LichHopDongRow } from './types';

export interface ScannedScheduleRow {
  kcs: string;
  supplier: string;
  contractNo: string;
  season: string;
  riceType: string;
  quantityKg: number;
  pricePerKg: number;
  location: string;
  note: string;
  receiveVehicle: string;
}

export interface ScannedScheduleResult {
  dateIso: string;
  rows: ScannedScheduleRow[];
}

const SCHEDULE_IMAGE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    dateIso: {
      type: Type.STRING,
      description: 'Ngày trên tiêu đề bảng theo định dạng YYYY-MM-DD (vd 2026-12-15), hoặc chuỗi rỗng nếu không thấy',
    },
    rows: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          kcs: { type: Type.STRING, description: 'Cột KCS (vd: NHƠN, KHÁNH, ĐẠT, MINH...)' },
          supplier: { type: Type.STRING, description: 'Cột NHÀ CUNG CẤP (trống nếu dòng đó chỉ có KCS + GHI CHÚ)' },
          contractNo: { type: Type.STRING, description: 'Số hợp đồng (vd: 02, 01; bỏ dấu "-" nếu trống)' },
          season: { type: Type.STRING, description: 'Tên vụ bên dưới số HĐ (vd: Vụ Hè Thu, Vụ Thu Đông)' },
          riceType: { type: Type.STRING, description: 'Cột LOẠI LÚA (vd: LÚA KHÔ OM18, LÚA TƯƠI ST24 VT)' },
          quantityKg: { type: Type.NUMBER, description: 'Số lượng kg (số nguyên, bỏ dấu chấm nghìn, trống -> 0)' },
          pricePerKg: { type: Type.NUMBER, description: 'Giá hết phí (số nguyên, bỏ dấu chấm nghìn, trống -> 0)' },
          location: { type: Type.STRING, description: 'Cột ĐỊA ĐIỂM' },
          note: { type: Type.STRING, description: 'Cột GHI CHÚ (vd: LÚA XE, CHỐT LÚA)' },
          receiveVehicle: {
            type: Type.STRING,
            description: 'Cột PHƯƠNG TIỆN NHẬN HÀNG (giữ nguyên các dòng đánh số, nối bằng dấu xuống dòng hoặc khoảng trắng)',
          },
        },
        required: [
          'kcs',
          'supplier',
          'contractNo',
          'season',
          'riceType',
          'quantityKg',
          'pricePerKg',
          'location',
          'note',
          'receiveVehicle',
        ],
      },
    },
  },
  required: ['dateIso', 'rows'],
};

function sanitizeInt(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

/**
 * Dùng Gemini Vision đọc ảnh bảng "KẾ HOẠCH NHẬN HÀNG" thành danh sách các dòng có cấu trúc.
 */
export async function extractScheduleFromImage(
  imageBuffer: Buffer,
  mimeType = 'image/jpeg'
): Promise<ScannedScheduleResult> {
  const keys = getAvailableGeminiKeys();
  if (keys.length === 0) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY trên môi trường server.');
  }

  const prompt = `
Bạn là chuyên gia đọc ảnh bảng "KẾ HOẠCH NHẬN HÀNG" của Công ty TNHH XNK Chơn Chính.
Hãy đọc chính xác từng dòng dữ liệu trong bảng (bỏ qua dòng tiêu đề cột và dòng TỔNG CỘNG màu vàng ở cuối):

1. dateIso: Đọc ngày trên tiêu đề (vd "NGÀY 15 THÁNG 12 NĂM 2026" -> "2026-12-15").
2. Với mỗi dòng từ STT 1 đến hết:
   - kcs: Tên KCS ở cột KCS (viết HOA, vd "NHƠN", "KHÁNH", "ĐẠT", "MINH", "NHÂN", "THỨC", "THUẬN").
   - supplier: Tên ở cột NHÀ CUNG CẤP (viết HOA, bỏ trống nếu ô trống).
   - contractNo: Số HĐ ở dòng trên trong ô SỐ HĐ (vd "02", "01"; nếu chỉ có dấu "-" thì để trống "").
   - season: Tên vụ ở dòng dưới trong ô SỐ HĐ (vd "Vụ Hè Thu", "Vụ Thu Đông", "Vụ Đông Xuân"; trống thì "").
   - riceType: Tên ở cột LOẠI LÚA (viết HOA, vd "LÚA KHÔ OM18").
   - quantityKg: Số nguyên kg ở cột SỐ LƯỢNG (KG) (vd "200.000" -> 200000, trống -> 0).
   - pricePerKg: Số nguyên đ/kg ở cột GIÁ HẾT PHÍ (vd "8.630" -> 8630, trống -> 0).
   - location: Nội dung cột ĐỊA ĐIỂM (viết HOA).
   - note: Nội dung cột GHI CHÚ (viết HOA, vd "LÚA XE", "CHỐT LÚA").
   - receiveVehicle: Nội dung cột PHƯƠNG TIỆN NHẬN HÀNG (giữ nguyên các dòng, nối bằng "; " hoặc xuống dòng "\n").

Lưu ý: Những dòng cuối chỉ có KCS và GHI CHÚ (vd: "4 | ĐẠT | ... | CHỐT LÚA") VẪN PHẢI LẤY ĐẦY ĐỦ, các ô trống để "" và số để 0.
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
            responseSchema: SCHEDULE_IMAGE_SCHEMA,
            temperature: 0.1,
          },
        });

        const rawText = response.text?.trim();
        if (!rawText) throw new Error('Gemini trả về kết quả rỗng.');

        const parsed = JSON.parse(rawText) as Partial<ScannedScheduleResult>;
        const rows: ScannedScheduleRow[] = Array.isArray(parsed.rows)
          ? parsed.rows
              .map((r) => {
                const rawHd = String(r.contractNo ?? '').trim();
                return {
                  kcs: String(r.kcs ?? '').trim().toUpperCase(),
                  supplier: String(r.supplier ?? '').trim().toUpperCase(),
                  contractNo: rawHd === '-' ? '' : rawHd,
                  season: String(r.season ?? '').trim(),
                  riceType: String(r.riceType ?? '').trim().toUpperCase(),
                  quantityKg: sanitizeInt(r.quantityKg),
                  pricePerKg: sanitizeInt(r.pricePerKg),
                  location: String(r.location ?? '').trim().toUpperCase(),
                  note: String(r.note ?? '').trim().toUpperCase(),
                  receiveVehicle: String(r.receiveVehicle ?? '').trim(),
                };
              })
              .filter(
                (r) =>
                  r.kcs !== '' ||
                  r.supplier !== '' ||
                  r.quantityKg > 0 ||
                  r.note !== ''
              )
          : [];

        return {
          dateIso: String(parsed.dateIso ?? '').trim(),
          rows,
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
    : new Error('Không thể đọc bảng kế hoạch từ ảnh.');
}

/**
 * Chuyển các dòng trích xuất từ ảnh sang định dạng LichHopDongRow của bảng Lên Lịch Hợp Đồng.
 * Cột `KCS` trên ảnh được điền vào `receivingKcs` (KCS nhận), đồng thời tự tra `kcs` (KCS chốt) từ file HĐ nếu có.
 */
export function scannedScheduleToLichRows(
  scannedRows: ScannedScheduleRow[],
  contractEntries: ContractWorkbookEntry[] = []
): LichHopDongRow[] {
  return scannedRows.map((sr, idx) => {
    const matched =
      sr.supplier && contractEntries.length > 0
        ? findBestContractMatchForRow(
            {
              supplier: sr.supplier,
              contractNo: sr.contractNo,
              riceType: sr.riceType,
            },
            contractEntries
          )
        : null;

    return {
      id: `r-img-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      kcs: matched?.kcs ?? '',
      receivingKcs: sr.kcs,
      supplier: sr.supplier,
      contractNo: sr.contractNo,
      season: sr.season,
      riceType: sr.riceType,
      quantityKg: sr.quantityKg,
      pricePerKg: sr.pricePerKg,
      location: sr.location,
      note: sr.note,
      receiveVehicle: sr.receiveVehicle,
    };
  });
}
