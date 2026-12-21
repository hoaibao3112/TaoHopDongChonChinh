import { GoogleGenAI, Type } from '@google/genai';
import { getAvailableGeminiKeys } from '../ocr/gemini';
import { ScannedBangKeData } from './audit';

const BANG_KE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    kcsName: { type: Type.STRING, description: 'Tên nhân viên KCS (vd: Thuận, Minh)' },
    dateDisplay: { type: Type.STRING, description: 'Ngày tháng năm trên phiếu (DD/MM/YYYY)' },
    sellerName: { type: Type.STRING, description: 'Tên bên bán (vd: Tâm)' },
    sellerAddress: { type: Type.STRING, description: 'Địa chỉ bên bán' },
    rows: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          stt: { type: Type.INTEGER },
          vehicle: { type: Type.STRING },
          riceVariety: { type: Type.STRING },
          quantityKg: { type: Type.NUMBER, description: 'Số lượng kg (số nguyên, bỏ dấu chấm phân cách nghìn)' },
          unitPrice: { type: Type.NUMBER, description: 'Đơn giá đ/kg (số nguyên)' },
          printedAmount: { type: Type.NUMBER, description: 'Thành tiền ghi trên ảnh (số nguyên)' },
        },
        required: ['stt', 'vehicle', 'riceVariety', 'quantityKg', 'unitPrice', 'printedAmount'],
      },
    },
    printedTotalAmount: { type: Type.NUMBER, description: 'Số tiền TỔNG CỘNG ghi trên ảnh' },
    depositContractNo: { type: Type.STRING, description: 'Số HĐ trừ cọc hoặc ghi chú ở dòng TRỪ CỌC HĐ SỐ' },
    depositAmount: { type: Type.NUMBER, description: 'Số tiền TRỪ CỌC (0 nếu ghi Không cọc hoặc trống)' },
    advanceAmount: { type: Type.NUMBER, description: 'Số tiền TRỪ TẠM ỨNG (0 nếu trống)' },
    bagDeductionAmount: { type: Type.NUMBER, description: 'Số tiền TRỪ BAO (0 nếu không có)' },
    printedRemainingAmount: { type: Type.NUMBER, description: 'Số tiền tuyệt đối ở dòng CÒN LẠI trên ảnh' },
    isAdvanceSurplus: {
      type: Type.BOOLEAN,
      description: 'true nếu dòng CÒN LẠI ghi "Tạm ứng dư", "Dư tạm ứng", "Nợ lại cty", "Nợ cty", "Khách nợ", hoặc có dấu âm (-)',
    },
    amountInWords: { type: Type.STRING, description: 'Dòng Bằng chữ trên ảnh' },
    recoveryEvaluation: {
      type: Type.STRING,
      description: 'Nội dung dòng ĐÁNH GIÁ THU HỒI (vd: "15% - 13,5 - 8,4kg", "17% TT 13,2kg 8kg")',
    },
  },
  required: [
    'kcsName',
    'dateDisplay',
    'sellerName',
    'rows',
    'printedTotalAmount',
    'depositAmount',
    'advanceAmount',
    'bagDeductionAmount',
    'printedRemainingAmount',
    'isAdvanceSurplus',
  ],
};

function sanitizeNonNegativeInt(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

/**
 * Dùng Gemini Vision đọc ảnh "BẢNG KÊ MUA HÀNG KIÊM PHIẾU NHẬP KHO" thành dữ liệu có cấu trúc.
 */
export async function extractBangKeFromImage(
  imageBuffer: Buffer,
  mimeType = 'image/jpeg'
): Promise<ScannedBangKeData> {
  const keys = getAvailableGeminiKeys();
  if (keys.length === 0) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY trên môi trường server.');
  }

  const prompt = `
Bạn là chuyên gia đọc ảnh "BẢNG KÊ MUA HÀNG KIÊM PHIẾU NHẬP KHO" của Công ty TNHH XNK Chơn Chính.
Hãy đọc chính xác từng con số và chữ viết trên ảnh (cả chữ in và chữ chèn thêm/viết tay):

1. Thông tin đầu phiếu:
   - kcsName: Nhân viên KCS (vd: "Thuận", "Đạt", "Minh")
   - dateDisplay: Ngày tháng năm theo định dạng DD/MM/YYYY (vd: "13/12/2026")
   - sellerName: Tên Bên Bán (vd: "Tâm")
   - sellerAddress: Địa chỉ Bên Bán (vd: "An Giang")

2. Bảng chi tiết hàng hóa (chỉ lấy các dòng hàng hóa thực sự có đơn giá/loại lúa, bỏ qua dòng trống và MỌI dòng cộng tạm):
   - stt: Số thứ tự (1, 2, 3...)
   - vehicle: Phương tiện (vd: "Ghe tỉa đời", "Sà lan Đô 46"). Nếu 1 phương tiện có 2 dòng nối tiếp khác giá/loại lúa mà dòng dưới để trống cột Phương tiện (vd dòng 2 "Lúa ngộp"), hãy để vehicle là "" (rỗng) hoặc lặp lại đúng tên phương tiện dòng trên.
   - riceVariety: Loại lúa (vd: "ST vuông", "OM18", "Lúa ngộp")
   - quantityKg: Số lượng kg (lưu ý dấu "." hoặc "," đều có thể là phân cách hàng nghìn, vd "47.560" hay "91,350" -> 47560 hay 91350)
   - unitPrice: Đơn giá (vd "9.000" -> 9000)
   - printedAmount: Thành tiền đúng như số ghi trên ảnh (vd "428.040.000" -> 428040000). TUYỆT ĐỐI KHÔNG tự nhân lại, phải đọc đúng con số thực tế hiển thị trên ảnh!
   - CHÚ Ý DÒNG CỘNG TẠM & DÒNG TỔNG TRONG BẢNG:
     + Đôi khi KCS chèn dòng cộng phụ ngay giữa bảng cho 1 phương tiện có nhiều loại giá (tô màu xanh/đậm, không có loại lúa, không có đơn giá, vd dòng 3 ghi "95,669 | | 687,750,000"). KHÔNG đưa dòng cộng phụ này vào danh sách rows!
     + Đôi khi KCS ghi luôn dòng tổng cộng toàn bộ bảng ở cuối bảng (không có tên loại lúa, không có đơn giá, vd dòng 5 ghi "221,961 | | 1,603,367,000") và bỏ trống ô TỔNG CỘNG bên dưới. KHÔNG đưa dòng tổng cộng này vào danh sách rows mà hãy ghi giá trị tiền đó vào printedTotalAmount!

3. Phần tổng hợp & trừ tiền:
   - printedTotalAmount: Số tiền tổng cộng ghi trên ảnh (ở dòng "TỔNG CỘNG" HOẶC dòng cộng tổng viết ngay dưới các dòng hàng trong bảng). Nếu hoàn toàn không ghi tổng cộng ở đâu -> 0.
   - depositContractNo: Ghi chú/Số HĐ ở dòng "TRỪ CỌC HĐ SỐ" (vd "Không cọc" hoặc "01/HT").
   - depositAmount: Số tiền ở cột tiền dòng "TRỪ CỌC HĐ SỐ" (nếu "Không cọc" hoặc trống -> 0).
   - advanceAmount: Số tiền ở dòng "TRỪ TẠM ỨNG" (vd "450.000.000" -> 450000000, trống -> 0).
   - bagDeductionAmount: Số tiền ở dòng "TRỪ BAO" nếu có (không có -> 0).
   - printedRemainingAmount: Số tiền tuyệt đối ghi ở dòng "CÒN LẠI" trên ảnh (hoặc số tiền cuối cùng thực trả KCS viết tay ở khu vực dưới nếu đặt lệch ô). Nếu ô CÒN LẠI để trống hẳn -> trả về 0 (TUYỆT ĐỐI không tự bịa số).
   - isAdvanceSurplus: true nếu dòng "CÒN LẠI" có ghi "Tạm ứng dư", "Dư tạm ứng", "Nợ lại cty", "Nợ cty", "Khách nợ", "Trả lại cty", hoặc số âm (-); ngược lại false.
   - amountInWords: Nội dung dòng "Bằng chữ".
   - recoveryEvaluation: Nội dung ở dòng "ĐÁNH GIÁ THU HỒI" (vd "15% - 13,5 - 8,4kg", "17% TT 13,2kg 8kg"; để trống nếu không có).

LƯU Ý ĐỌC CHỮ VIẾT TAY:
- Phiếu có thể viết tay hoàn toàn bằng bút bi. Hãy đọc thật kỹ từng chữ số (phân biệt rõ 1/7, 4/9, 5/6, 3/8, 0/6).
- Có thể đối chiếu nét viết số ở dòng "CÒN LẠI" với dòng "Bằng chữ" bên dưới để đọc chính xác hơn con số đang viết trên giấy (nhưng KHÔNG tự tính lại từ Số lượng × Đơn giá nếu KCS viết sai phép tính).
- Bỏ qua các ghi chú nháp viết thêm ở góc dưới phần chữ ký (vd: "HĐ: 01 - 1.300.000kg...").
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
            responseSchema: BANG_KE_RESPONSE_SCHEMA,
            temperature: 0.1,
          },
        });

        const rawText = response.text?.trim();
        if (!rawText) {
          throw new Error('Gemini trả về kết quả rỗng.');
        }

        const parsed = JSON.parse(rawText) as Partial<ScannedBangKeData>;
        const rows = Array.isArray(parsed.rows)
          ? parsed.rows
              .map((r, i) => ({
                stt: Number(r.stt) || i + 1,
                vehicle: String(r.vehicle ?? '').trim(),
                riceVariety: String(r.riceVariety ?? '').trim(),
                quantityKg: sanitizeNonNegativeInt(r.quantityKg),
                unitPrice: sanitizeNonNegativeInt(r.unitPrice),
                printedAmount: sanitizeNonNegativeInt(r.printedAmount),
              }))
              .filter(
                (r) =>
                  r.quantityKg > 0 ||
                  r.unitPrice > 0 ||
                  r.printedAmount > 0 ||
                  r.riceVariety !== ''
              )
          : [];

        return {
          kcsName: String(parsed.kcsName ?? '').trim(),
          dateDisplay: String(parsed.dateDisplay ?? '').trim(),
          sellerName: String(parsed.sellerName ?? '').trim(),
          sellerAddress: String(parsed.sellerAddress ?? '').trim(),
          rows,
          printedTotalAmount: sanitizeNonNegativeInt(parsed.printedTotalAmount),
          depositContractNo: String(parsed.depositContractNo ?? '').trim(),
          depositAmount: sanitizeNonNegativeInt(parsed.depositAmount),
          advanceAmount: sanitizeNonNegativeInt(parsed.advanceAmount),
          bagDeductionAmount: sanitizeNonNegativeInt(parsed.bagDeductionAmount),
          printedRemainingAmount: sanitizeNonNegativeInt(parsed.printedRemainingAmount),
          isAdvanceSurplus: Boolean(parsed.isAdvanceSurplus),
          amountInWords: String(parsed.amountInWords ?? '').trim(),
          recoveryEvaluation: String(parsed.recoveryEvaluation ?? '').trim(),
        };
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        // Nếu hết quota key này -> chuyển ngay sang key tiếp theo
        if (/429|RESOURCE_EXHAUSTED|quota|API_KEY_INVALID/i.test(msg)) {
          break;
        }
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Không thể quét ảnh phiếu kê bằng Gemini.');
}
