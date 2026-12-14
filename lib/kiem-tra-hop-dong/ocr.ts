import { GoogleGenAI, Type } from '@google/genai';
import { getAvailableGeminiKeys } from '../ocr/gemini';
import {
  ContractAuditResult,
  STANDARD_FRESH_PADDY_CONTRACT_TEXT,
} from './template';

const CONTRACT_AUDIT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isMatched: {
      type: Type.BOOLEAN,
      description:
        'true nếu các điều khoản cố định khớp với mẫu chuẩn (chỉ khác phần điền thông tin cá nhân/số liệu/ngày giao); false nếu có điều khoản bị sửa, gạch bỏ, thiếu hoặc viết thêm làm thay đổi nghĩa.',
    },
    contractTitle: { type: Type.STRING },
    sellerName: { type: Type.STRING },
    contractNumber: { type: Type.STRING },
    contractDate: { type: Type.STRING },
    depositInfo: {
      type: Type.STRING,
      description: 'Tóm tắt số lượng, đơn giá, tiền cọc nếu đọc được trên hợp đồng',
    },
    summary: { type: Type.STRING },
    differences: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          section: { type: Type.STRING, description: 'Ví dụ: Điều 1, Điều 2.1, Điều 5...' },
          severity: { type: Type.STRING, description: 'critical hoặc warning' },
          contractText: { type: Type.STRING, description: 'Nội dung thực tế trên ảnh/file KCS' },
          standardText: { type: Type.STRING, description: 'Nội dung tương ứng trong mẫu chuẩn' },
          explanation: { type: Type.STRING, description: 'Giải thích ngắn gọn điểm khác biệt' },
        },
        required: ['section', 'severity', 'contractText', 'standardText', 'explanation'],
      },
    },
    handwrittenNotes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Các ghi chú viết tay thêm bên lề hoặc ngoài khung mẫu (nếu có)',
    },
    matchedClauses: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Danh sách các mục/điều khoản đã đối chiếu và khớp chuẩn',
    },
  },
  required: [
    'isMatched',
    'contractTitle',
    'sellerName',
    'contractNumber',
    'contractDate',
    'depositInfo',
    'summary',
    'differences',
    'handwrittenNotes',
    'matchedClauses',
  ],
};

export interface ContractImageInput {
  buffer: Buffer;
  mimeType: string;
}

/**
 * Dùng Gemini Vision kiểm tra 1 hoặc nhiều ảnh trang hợp đồng (hoặc văn bản)
 * xem có khớp với mẫu chuẩn `Hop dong lua tuoi_Mới.doc` hay không.
 */
export async function auditContractWithGemini(params: {
  images?: ContractImageInput[];
  pastedText?: string;
}): Promise<ContractAuditResult> {
  const keys = getAvailableGeminiKeys();
  if (keys.length === 0) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY trên môi trường server.');
  }

  const images = params.images ?? [];
  const pastedText = (params.pastedText ?? '').trim();
  if (images.length === 0 && !pastedText) {
    throw new Error('Vui lòng dán ảnh hợp đồng hoặc nhập nội dung hợp đồng.');
  }

  const prompt = `
Bạn là chuyên viên pháp chế / kiểm soát hợp đồng thu mua lúa của Công ty TNHH XNK Chơn Chính.
Nhiệm vụ của bạn là đối chiếu HỢP ĐỒNG KCS ĐƯA LÊN với MẪU HỢP ĐỒNG CHUẨN dưới đây xem có bị sửa đổi, gạch xóa, thiếu điều khoản hay viết thêm điều khoản bất lợi nào không.

=== MẪU HỢP ĐỒNG CHUẨN (Hop dong lua tuoi_Mới.doc) ===
${STANDARD_FRESH_PADDY_CONTRACT_TEXT}
=== HẾT MẪU CHUẨN ===

QUY TẮC ĐỐI CHIẾU QUAN TRỌNG:
1. KHÔNG coi là sai lệch đối với các ô thông tin biến động được điền vào chỗ trống (Tên Bên A/Bên B, CCCD, SĐT, Địa chỉ, Số tài khoản, Số HĐ, Ngày ký, Bảng số lượng/ngày nhận/đơn giá/địa điểm, kích thước rộng/cao/sâu của phương tiện, số tiền cọc, hình thức thanh toán, chữ ký).
2. PHẢI BÁO LỖI NGAY (isMatched = false, đưa vào differences) nếu phát hiện bất kỳ điều nào sau đây:
   - Sửa đổi số liệu/quy định cố định trong điều khoản (vd: sửa biến động giá 200đ thành số khác, sửa 1-3 ngày, 3 ngày báo trước, 7-10 ngày HTX, 3% lẫn loại, 5 hạt xanh/1kg, cấm thuốc RA3, quá 2 đêm, bồi thường gấp 02 lần tiền cọc, Tòa án nhân dân Tỉnh Đồng Tháp, lập 02 bản...).
   - Gạch bỏ, xóa, che mờ hoặc thiếu hẳn một điều khoản / ý quan trọng so với mẫu chuẩn (lưu ý nếu chỉ gửi 1 trang thì chỉ đối chiếu các điều khoản xuất hiện trên trang đó, không báo thiếu các điều nằm ở trang sau trừ khi trang đó bị cắt/bỏ giữa chừng).
   - Viết tay chèn thêm thỏa thuận mới làm thay đổi nghĩa vụ thanh toán, trừ cọc, phạt cọc, hoặc chất lượng lúa.
3. Lỗi nhỏ về chính tả/đánh máy không làm đổi nghĩa thì có thể bỏ qua hoặc chỉ ghi severity = "warning" nếu cần lưu ý. Mọi thay đổi về số tiền phạt, tỷ lệ, thời gian, trách nhiệm, tòa án, chất lượng -> severity = "critical".
${pastedText ? `\n=== NỘI DUNG VĂN BẢN KCS ĐƯA LÊN ===\n${pastedText}\n` : ''}
`.trim();

  const preferredModel = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const candidateModels = Array.from(
    new Set([preferredModel, 'gemini-2.5-flash', 'gemini-3.1-flash-lite'])
  );

  const parts: Array<
    { inlineData: { data: string; mimeType: string } } | { text: string }
  > = images.map((img) => ({
    inlineData: {
      data: img.buffer.toString('base64'),
      mimeType: img.mimeType,
    },
  }));
  parts.push({ text: prompt });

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
          contents: [{ role: 'user', parts }],
          config: {
            responseMimeType: 'application/json',
            responseSchema: CONTRACT_AUDIT_SCHEMA,
            temperature: 0.1,
          },
        });

        const rawText = response.text?.trim();
        if (!rawText) {
          throw new Error('Gemini trả về kết quả rỗng.');
        }

        const parsed = JSON.parse(rawText) as Partial<ContractAuditResult>;
        const differences = Array.isArray(parsed.differences)
          ? parsed.differences.map((d) => ({
              section: String(d.section ?? '').trim(),
              severity: (d.severity === 'warning' ? 'warning' : 'critical') as
                | 'critical'
                | 'warning',
              contractText: String(d.contractText ?? '').trim(),
              standardText: String(d.standardText ?? '').trim(),
              explanation: String(d.explanation ?? '').trim(),
            }))
          : [];

        return {
          isMatched: Boolean(parsed.isMatched) && differences.length === 0,
          contractTitle: String(parsed.contractTitle ?? 'HỢP ĐỒNG MUA BÁN LÚA TƯƠI').trim(),
          sellerName: String(parsed.sellerName ?? '').trim(),
          contractNumber: String(parsed.contractNumber ?? '').trim(),
          contractDate: String(parsed.contractDate ?? '').trim(),
          depositInfo: String(parsed.depositInfo ?? '').trim(),
          summary: String(parsed.summary ?? '').trim(),
          differences,
          handwrittenNotes: Array.isArray(parsed.handwrittenNotes)
            ? parsed.handwrittenNotes.map((s) => String(s).trim()).filter(Boolean)
            : [],
          matchedClauses: Array.isArray(parsed.matchedClauses)
            ? parsed.matchedClauses.map((s) => String(s).trim()).filter(Boolean)
            : [],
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
    : new Error('Không thể đối chiếu hợp đồng bằng Gemini.');
}
