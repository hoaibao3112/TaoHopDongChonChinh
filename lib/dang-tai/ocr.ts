import { GoogleGenAI, Type } from '@google/genai';
import {
  OcrBangDangTaiItem,
  OcrPhieuCanResult,
  OcrPhieuThongTinXeResult,
} from './types';
import {
  formatPlateDisplay,
  isValidPlateFormat,
  normalizeEstimatedWeight,
} from './plate';

export function normalizeVietnamesePhone(raw: string | undefined | null): string {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (digits.startsWith('84') && digits.length >= 11) {
    digits = `0${digits.slice(2)}`;
  }
  return digits;
}

export function parseSlipTimeAndDate(
  rawTime?: string | null,
  rawDate?: string | null
): { time: string; dateDmy: string } {
  const timeInput = String(rawTime || '').trim();
  const dateInput = String(rawDate || '').trim();

  let time = '';
  const timeMatch = timeInput.match(/(\d{1,2})\s*[hH:]\s*(\d{1,2})?/);
  if (timeMatch) {
    const hh = Math.min(23, Math.max(0, Number(timeMatch[1]) || 0));
    const mm = Math.min(59, Math.max(0, Number(timeMatch[2]) || 0));
    time = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  const combinedDateSource = `${dateInput} ${timeInput}`;
  let dateDmy = '';
  const dmyMatch = combinedDateSource.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (dmyMatch) {
    const dd = dmyMatch[1].padStart(2, '0');
    const mm = dmyMatch[2].padStart(2, '0');
    const yyRaw = dmyMatch[3];
    const yyyy = yyRaw.length === 2 ? `20${yyRaw}` : yyRaw;
    dateDmy = `${dd}/${mm}/${yyyy}`;
  }

  return { time, dateDmy };
}

function getGeminiApiKeys(): string[] {
  const keys: string[] = [];
  if (process.env.GEMINI_API_KEYS) {
    keys.push(...process.env.GEMINI_API_KEYS.split(/[,;\s]+/).filter(Boolean));
  }
  if (process.env.GEMINI_API_KEY) {
    keys.push(process.env.GEMINI_API_KEY.trim());
  }
  if (process.env.GEMINI_API_KEY_2) {
    keys.push(process.env.GEMINI_API_KEY_2.trim());
  }
  if (process.env.GEMINI_API_KEY_3) {
    keys.push(process.env.GEMINI_API_KEY_3.trim());
  }
  if (process.env.GEMINI_API_KEY_4) {
    keys.push(process.env.GEMINI_API_KEY_4.trim());
  }
  return Array.from(new Set(keys.filter((k) => Boolean(k) && k.trim().length > 10)));
}

export async function extractDangTaiSlipData(
  imageBuffer: Buffer,
  mimeType: string = 'image/jpeg'
): Promise<OcrPhieuCanResult> {
  const keys = getGeminiApiKeys();
  if (keys.length === 0) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY trong hệ thống');
  }

  const prompt = `
Bạn là chuyên gia bóc tách dữ liệu từ Phiếu Cân điện tử xe tải nhập lúa gạo của Công ty TNHH XNK Chơn Chính.
Hãy đọc cẩn thận hình ảnh phiếu cân được cung cấp và trích xuất chính xác các thông tin sau dưới dạng JSON duy nhất:

{
  "soPhieu": "Số phiếu in trên phiếu cân (ví dụ: '5', '05')",
  "soXe": "Biển số xe (ví dụ: '70H-03268', '66C-12345')",
  "khachHang": "Tên khách hàng hoặc đối tác (ví dụ: 'A LAM TAY NINH')",
  "loaiHang": "Loại hàng hóa/loại lúa (ví dụ: 'LUA TUOI 5451', '5451', 'OM18')",
  "xuatNhap": "Nhập hoặc Xuất (thường là 'Nhập')",
  "ngayCan": "Ngày cân in ở HÀNG NGÀY CÂN BÊN DƯỚI (hàng Ngày/Giờ ra hoặc lần cân thứ 2 khi xe đã cân xong, định dạng 'DD/MM/YYYY', ví dụ: '20/11/2026')",
  "gioCan": "Giờ cân in ở HÀNG NGÀY CÂN BÊN DƯỚI (giờ mà xe hoàn tất cân xong ra phiếu, định dạng 'HH:mm:ss' hoặc 'HH:mm', ví dụ: '11:41:23' hoặc '11:41')",
  "ngayGioCan": "Ngày và giờ cân ở hàng ngày cân bên dưới theo định dạng 'DD/MM/YYYY HH:mm:ss' (ví dụ: '20/11/2026 11:41:23')",
  "tlXeHangKg": 47710,
  "tlXeKg": 14800,
  "tlHangKg": 32910,
  "ghiChu": "Tất cả các ghi chú viết tay hoặc đóng dấu ở các góc phiếu (ví dụ: 'Kcs nhơn, Bên nsx đtm, Salan triệu tăng bo vô cs1', 'Nhập ĐTM', '2')"
}

QUY TẮC BẮT BUỘC:
1. Các trường trọng lượng (tlXeHangKg, tlXeKg, tlHangKg) là SỐ NGUYÊN (kg). Lưu ý dấu chấm "." trên phiếu là phân cách hàng nghìn (ví dụ 47.710 Kg là 47710, 14.800 Kg là 14800, 32.910 Kg là 32910).
2. Kiểm tra toán học: Trọng lượng hàng = Trọng lượng xe và hàng - Trọng lượng xe.
3. Biển số xe cần lấy đúng từng ký tự (gồm cả mã tỉnh và chữ cái, ví dụ 70H-03268).
4. QUAN TRỌNG VỀ NGÀY VÀ GIỜ CÂN: BẮT BUỘC lấy ở HÀNG NGÀY CÂN BÊN DƯỚI (hàng Ngày/Giờ ra hoặc lần cân thứ 2 khi xe đã xả hàng xong ra phiếu, ví dụ '20/11/2026 11:41:23' thì ngayCan='20/11/2026' và gioCan='11:41:23'), tuyệt đối không lấy hàng giờ vào ở bên trên.
5. Chỉ trả về JSON duy nhất, không thêm markdown hay bất kỳ lời giải thích nào khác.
`;

  const candidateModels = Array.from(
    new Set([
      process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
    ])
  );

  let lastError: unknown = null;

  for (const currentKey of keys) {
    let aiClient: GoogleGenAI;
    try {
      aiClient = new GoogleGenAI({ apiKey: currentKey });
    } catch (e) {
      lastError = e;
      continue;
    }

    for (const modelName of candidateModels) {
      try {
        const response = await aiClient.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType,
                    data: imageBuffer.toString('base64'),
                  },
                },
              ],
            },
          ],
        });

        const rawText = response.text || '';
        // Trích xuất JSON từ phản hồi
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          return {
            soPhieu: parsed.soPhieu ? String(parsed.soPhieu).trim() : undefined,
            soXe: parsed.soXe ? String(parsed.soXe).trim().toUpperCase() : undefined,
            khachHang: parsed.khachHang ? String(parsed.khachHang).trim() : undefined,
            loaiHang: parsed.loaiHang ? String(parsed.loaiHang).trim() : undefined,
            xuatNhap: parsed.xuatNhap ? String(parsed.xuatNhap).trim() : 'Nhập',
            ngayCan: parsed.ngayCan
              ? String(parsed.ngayCan).trim()
              : parsed.ngayGioCan && String(parsed.ngayGioCan).includes(' ')
                ? String(parsed.ngayGioCan).trim().split(' ')[0]
                : undefined,
            gioCan: parsed.gioCan
              ? String(parsed.gioCan).trim()
              : parsed.ngayGioCan && String(parsed.ngayGioCan).includes(' ')
                ? String(parsed.ngayGioCan).trim().split(' ')[1]
                : undefined,
            ngayGioCan: parsed.ngayGioCan ? String(parsed.ngayGioCan).trim() : undefined,
            tlXeHangKg: Number(parsed.tlXeHangKg) || undefined,
            tlXeKg: Number(parsed.tlXeKg) || undefined,
            tlHangKg: Number(parsed.tlHangKg) || undefined,
            ghiChu: parsed.ghiChu ? String(parsed.ghiChu).trim() : undefined,
            rawText,
          };
        }
      } catch (err: unknown) {
        lastError = err;
        console.warn(`[DangTai OCR] Lỗi với model ${modelName}:`, err);
        // Thử model tiếp theo hoặc key tiếp theo
      }
    }
  }

  throw new Error(`Không thể nhận diện phiếu cân: ${lastError instanceof Error ? lastError.message : 'Lỗi OCR'}`);
}

/**
 * Trích xuất dữ liệu từ Sổ/Bảng Đăng Tài Viết Tay
 * Có phân tích độ tin cậy và cảnh báo các chữ số dễ nhầm (1/7, 0/6, 3/8, 4/9)
 */
export async function extractBangDangTaiLogData(
  imageBuffer: Buffer,
  mimeType: string = 'image/jpeg'
): Promise<OcrBangDangTaiItem[]> {
  const keys = getGeminiApiKeys();
  if (keys.length === 0) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY trong hệ thống');
  }

  const prompt = `
Bạn là chuyên gia thẩm định và bóc tách chữ viết tay từ Sổ Đăng Tài Xe Lúa của nhà máy xay xát lúa gạo Chơn Chính.
Hình ảnh cung cấp là Sổ/Bảng kê viết tay ghi danh sách xe đăng tài về nhập.

CẢNH BÁO RỦI RO CHỮ VIẾT TAY ĐẶC BIỆT:
- Các chữ số viết tay tiếng Việt rất hay bị nhầm lẫn:
  + Số 1 và số 7 (1/7)
  + Số 0 và số 6 (0/6)
  + Số 3 và số 8 (3/8)
  + Số 4 và số 9 (4/9)
- Biển số xe là KHÓA CHÍNH quan trọng nhất để đối soát phiếu cân sau này. Nếu bất kỳ ký tự nào trong biển số bị mờ, nét đứt, hoặc phân vân giữa các cặp số trên, BẮT BUỘC phải đánh dấu vào "uncertainFields" và ghi rõ vào "canhBao".
- Khối lượng ước tính thường ghi dạng: "34T", "34 tấn", "32t", "30"... Hãy chuẩn hóa thành số nguyên kilogram (ví dụ 34T -> 34000).

Hãy phân tích từng dòng và trả về JSON DUY NHẤT theo định dạng sau:
{
  "danhSach": [
    {
      "stt": 1,
      "gioDangTai": "07:30",
      "bienSoXe": "70H-03268",
      "nhaCungCap": "A Lâm Tây Ninh",
      "loaiLua": "5451",
      "soLuongUocTinh": 32000,
      "tenTaiXe": "Anh Nam",
      "sdtTaiXe": "0987778797",
      "ghiChu": "Viết tay ghi chú nếu có",
      "confidence": "high", // "high" nếu chữ rõ ràng; "medium" nếu có 1-2 nét phân vân; "low" nếu mờ hoặc khó đọc
      "uncertainFields": [], // mảng các trường nghi ngờ, ví dụ: ["bienSoXe"] nếu phân vân 1/7, 0/6, 3/8, 4/9
      "canhBao": "Nêu rõ điểm nghi ngờ nếu có (ví dụ: Chữ số thứ 4 nghi ngờ giữa 1 và 7)"
    }
  ]
}

QUY TẮC BẮT BUỘC:
1. Đọc đúng số thứ tự STT từng dòng theo thứ tự từ trên xuống dưới.
2. Nếu dòng nào chỉ ghi đuôi số xe (ví dụ chỉ ghi 00463 hay 03773 thiếu mã tỉnh), hãy ghi đúng ký tự nhìn thấy và đánh dấu vào "uncertainFields": ["bienSoXe"] để người dùng bổ sung tỉnh.
3. Không tự chế thông tin không có trên sổ.
4. Chỉ trả về JSON duy nhất, không có markdown phụ nào khác.
`;

  const candidateModels = Array.from(
    new Set([
      process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
    ])
  );

  let lastError: unknown = null;

  for (const currentKey of keys) {
    let aiClient: GoogleGenAI;
    try {
      aiClient = new GoogleGenAI({ apiKey: currentKey });
    } catch (e) {
      lastError = e;
      continue;
    }

    for (const modelName of candidateModels) {
      try {
        const response = await aiClient.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType,
                    data: imageBuffer.toString('base64'),
                  },
                },
              ],
            },
          ],
        });

        const rawText = response.text || '';
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          const rawItems = (Array.isArray(parsed.danhSach) ? parsed.danhSach : []) as Array<
            Record<string, unknown>
          >;

          const items: OcrBangDangTaiItem[] = rawItems.map((item, idx: number) => {
            const plateStr = String(item.bienSoXe || '').trim().toUpperCase();
            const isValidPlate = isValidPlateFormat(plateStr);
            const uocTinhKg = normalizeEstimatedWeight(
              typeof item.soLuongUocTinh === 'string' || typeof item.soLuongUocTinh === 'number'
                ? item.soLuongUocTinh
                : undefined
            );

            const uncertainFields = Array.isArray(item.uncertainFields)
              ? item.uncertainFields.map((f) => String(f))
              : [];
            if (!isValidPlate && !uncertainFields.includes('bienSoXe')) {
              uncertainFields.push('bienSoXe');
            }

            const rawCanhBao = typeof item.canhBao === 'string' ? item.canhBao : undefined;

            return {
              tempId: `temp_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
              stt: Number(item.stt) || idx + 1,
              gioDangTai: item.gioDangTai ? String(item.gioDangTai).trim() : '07:00',
              bienSoXe: formatPlateDisplay(plateStr),
              nhaCungCap: item.nhaCungCap ? String(item.nhaCungCap).trim() : undefined,
              loaiLua: item.loaiLua ? String(item.loaiLua).trim().toUpperCase() : '5451',
              soLuongUocTinh: uocTinhKg,
              tenTaiXe: item.tenTaiXe ? String(item.tenTaiXe).trim() : undefined,
              sdtTaiXe: item.sdtTaiXe ? String(item.sdtTaiXe).trim() : undefined,
              ghiChu: item.ghiChu ? String(item.ghiChu).trim() : undefined,
              confidence: item.confidence === 'low' ? 'low' : item.confidence === 'medium' ? 'medium' : 'high',
              uncertainFields,
              canhBao: rawCanhBao || (!isValidPlate ? 'Biển số chưa đúng định dạng chuẩn xe VN' : undefined),
              isValidPlate,
            };
          });

          return items;
        }
      } catch (err: unknown) {
        lastError = err;
        console.warn(`[BangDangTai OCR] Lỗi với model ${modelName}:`, err);
      }
    }
  }

  throw new Error(`Không thể nhận diện sổ đăng tài: ${lastError instanceof Error ? lastError.message : 'Lỗi OCR'}`);
}

const DRIVER_SLIP_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    stt: { type: Type.INTEGER },
    tenTaiXe: { type: Type.STRING },
    sdtTaiXe: { type: Type.STRING },
    bienSoXe: { type: Type.STRING },
    loaiHangHoa: { type: Type.STRING },
    soLuongGiaoNhan: { type: Type.STRING },
    donViGiaoNhan: { type: Type.STRING },
    gioDangTai: { type: Type.STRING },
    ngayDangTai: { type: Type.STRING },
    ghiChu: { type: Type.STRING },
    uncertainFields: { type: Type.ARRAY, items: { type: Type.STRING } },
    canhBao: { type: Type.STRING },
  },
  required: [
    'tenTaiXe',
    'sdtTaiXe',
    'bienSoXe',
    'loaiHangHoa',
    'soLuongGiaoNhan',
    'donViGiaoNhan',
    'gioDangTai',
    'ngayDangTai',
    'uncertainFields',
  ],
};

/**
 * Đọc ảnh "PHIẾU THÔNG TIN GIAO / NHẬN HÀNG HÓA" (giấy in + viết tay của tài xế)
 * Trích xuất STT, Họ và tên tài xế, SĐT, Biển số xe, Loại hàng hóa, Số lượng, Đơn vị giao nhận, Giờ đăng tài.
 */
export async function extractDriverRegistrationSlip(
  imageBuffer: Buffer,
  mimeType: string = 'image/jpeg'
): Promise<OcrPhieuThongTinXeResult> {
  const keys = getGeminiApiKeys();
  if (keys.length === 0) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY trong hệ thống');
  }

  const prompt = `
Bạn là chuyên gia bóc tách chữ viết tay tiếng Việt từ "PHIẾU THÔNG TIN GIAO / NHẬN HÀNG HÓA" của Công ty TNHH XNK Chơn Chính.
Hãy đọc thật kỹ từng dòng trên phiếu giấy trong ảnh (ảnh có thể bị nghiêng hoặc chụp ngang) và trích xuất chính xác:

1. stt: Số thứ tự viết tay ở góc trên (ví dụ số "1" màu xanh -> 1). Nếu không thấy ghi thì để 0.
2. tenTaiXe: Giá trị dòng "Họ và tên tài xế" (ví dụ: "Ng. Đình Văn" hoặc "Nguyễn Văn A"). Đọc đúng dấu tiếng Việt.
3. sdtTaiXe: Giá trị dòng "Số điện thoại" (ví dụ: "0932964468"). CHÚ Ý ĐỌC KỸ TỪNG CHỮ SỐ viết tay, cẩn thận các số dễ nhầm: 1/7, 0/6, 3/8, 4/9.
4. bienSoXe: Giá trị dòng "Biển số xe" (ví dụ: "65H 02000" -> trả về "65H-02000").
5. loaiHangHoa: Giá trị dòng "Loại hàng hóa" (ví dụ: "Lúa ST", "OM18", "5451").
6. soLuongGiaoNhan: Giá trị dòng "Số lượng giao nhận" (ví dụ: "19 tấn", "32T", "30000").
7. donViGiaoNhan: Giá trị dòng "Đơn vị giao nhận" (ví dụ: "Anh Thông", "Chú Út").
8. gioDangTai: Giờ ở dòng "Giờ đăng tài" theo chuẩn 24h HH:mm (ví dụ "5h00 (30/12/26)" -> gioDangTai là "05:00", "14h30" -> "14:30").
9. ngayDangTai: Ngày ở dòng "Giờ đăng tài" nếu có ghi trong ngoặc hoặc bên cạnh theo định dạng DD/MM/YYYY (ví dụ "(30/12/26)" -> "30/12/2026"). Nếu không thấy ngày thì để "".
10. ghiChu: Ghi chú khác nếu có viết thêm ngoài các mục trên, không có thì "".
11. uncertainFields: Mảng tên các trường bị mờ hoặc nghi ngờ nét chữ (ví dụ: ["sdtTaiXe"] hoặc ["bienSoXe"]). Nếu rõ hết thì [].
12. canhBao: Mô tả ngắn nếu có chữ số nghi ngờ, rõ hết thì "".

QUY TẮC: Không tự bịa thông tin không có trên phiếu. Trả về JSON đúng schema.
`.trim();

  const preferredModel = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
  const candidateModels = Array.from(
    new Set([preferredModel, 'gemini-3.1-flash-lite', 'gemini-2.5-flash'])
  );

  let lastError: unknown = null;

  for (const currentKey of keys) {
    let aiClient: GoogleGenAI;
    try {
      aiClient = new GoogleGenAI({ apiKey: currentKey });
    } catch (e) {
      lastError = e;
      continue;
    }

    for (const modelName of candidateModels) {
      try {
        const response = await aiClient.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: imageBuffer.toString('base64'),
                  },
                },
                { text: prompt },
              ],
            },
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: DRIVER_SLIP_SCHEMA,
            temperature: 0.1,
          },
        });

        const rawText = response.text?.trim() || '';
        if (!rawText) throw new Error('Gemini trả về kết quả rỗng.');

        const parsed = JSON.parse(rawText) as {
          stt?: number;
          tenTaiXe?: string;
          sdtTaiXe?: string;
          bienSoXe?: string;
          loaiHangHoa?: string;
          soLuongGiaoNhan?: string;
          donViGiaoNhan?: string;
          gioDangTai?: string;
          ngayDangTai?: string;
          ghiChu?: string;
          uncertainFields?: string[];
          canhBao?: string;
        };

        const rawPlate = String(parsed.bienSoXe || '').trim().toUpperCase();
        const bienSoXe = rawPlate ? formatPlateDisplay(rawPlate) : undefined;
        const sdtTaiXe = normalizeVietnamesePhone(parsed.sdtTaiXe) || undefined;
        const soLuongUocTinhKg = normalizeEstimatedWeight(parsed.soLuongGiaoNhan);
        const { time, dateDmy } = parseSlipTimeAndDate(parsed.gioDangTai, parsed.ngayDangTai);

        const uncertainFields = Array.isArray(parsed.uncertainFields)
          ? parsed.uncertainFields.map((f) => String(f))
          : [];
        if (!isValidPlateFormat(bienSoXe) && !uncertainFields.includes('bienSoXe')) {
          uncertainFields.push('bienSoXe');
        }
        if (sdtTaiXe && (sdtTaiXe.length < 9 || sdtTaiXe.length > 11) && !uncertainFields.includes('sdtTaiXe')) {
          uncertainFields.push('sdtTaiXe');
        }

        return {
          stt: typeof parsed.stt === 'number' && parsed.stt > 0 ? Math.round(parsed.stt) : undefined,
          tenTaiXe: parsed.tenTaiXe ? String(parsed.tenTaiXe).trim() : undefined,
          sdtTaiXe,
          bienSoXe,
          loaiHangHoa: parsed.loaiHangHoa ? String(parsed.loaiHangHoa).trim().toUpperCase() : undefined,
          soLuongUocTinhKg: soLuongUocTinhKg > 0 ? soLuongUocTinhKg : undefined,
          donViGiaoNhan: parsed.donViGiaoNhan ? String(parsed.donViGiaoNhan).trim() : undefined,
          gioDangTai: time || undefined,
          ngayDangTai: dateDmy || undefined,
          ghiChu: parsed.ghiChu ? String(parsed.ghiChu).trim() : undefined,
          uncertainFields,
          canhBao: parsed.canhBao ? String(parsed.canhBao).trim() : undefined,
          rawText,
        };
      } catch (err: unknown) {
        lastError = err;
        console.warn(`[DriverSlip OCR] Lỗi với model ${modelName}:`, err);
      }
    }
  }

  throw new Error(
    `Không thể đọc phiếu thông tin xe: ${lastError instanceof Error ? lastError.message : 'Lỗi OCR'}`
  );
}


