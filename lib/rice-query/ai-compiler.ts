import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_RICE_FILTER_PLAN,
  parseRiceQueryRuleBased,
  RiceFilterPlanSchema,
} from './filter-engine';
import { RiceDatasetScope, RiceFilterPlan } from './types';

function getGeminiApiKeys(): string[] {
  const keys: string[] = [];
  if (process.env.GEMINI_API_KEYS) {
    keys.push(...process.env.GEMINI_API_KEYS.split(/[,;\s]+/).filter(Boolean));
  }
  if (process.env.GEMINI_API_KEY) keys.push(process.env.GEMINI_API_KEY.trim());
  if (process.env.GEMINI_API_KEY_2) keys.push(process.env.GEMINI_API_KEY_2.trim());
  if (process.env.GEMINI_API_KEY_3) keys.push(process.env.GEMINI_API_KEY_3.trim());
  if (process.env.GEMINI_API_KEY_4) keys.push(process.env.GEMINI_API_KEY_4.trim());
  return Array.from(new Set(keys.filter((k) => Boolean(k) && k.length > 10)));
}

export interface CompileRiceQueryInput {
  query: string;
  defaultDataset: RiceDatasetScope;
  todayDmy: string;
  latestFreshDate?: string;
  latestDryDate?: string;
  knownSuppliers?: string[];
  knownBuyers?: string[];
  knownFacilities?: string[];
}

export interface CompileRiceQueryResult {
  plan: RiceFilterPlan;
  usedAi: boolean;
}

/**
 * Chuyển câu hỏi tiếng Việt tự nhiên thành kế hoạch lọc JSON chuẩn RiceFilterPlan.
 * Ưu tiên Gemini AI để hiểu mọi cách hỏi phức tạp, tự fallback sang bộ phân tích quy tắc nếu lỗi mạng/hết quota.
 */
export async function compileNaturalRiceQuery(
  input: CompileRiceQueryInput
): Promise<CompileRiceQueryResult> {
  const fallbackPlan = parseRiceQueryRuleBased(input.query, {
    defaultDataset: input.defaultDataset,
    todayDmy: input.todayDmy,
    knownSuppliers: input.knownSuppliers,
    knownBuyers: input.knownBuyers,
  });

  const keys = getGeminiApiKeys();
  if (keys.length === 0) {
    return { plan: fallbackPlan, usedAi: false };
  }

  const suppliersHint = (input.knownSuppliers || []).slice(0, 80).join(', ');
  const buyersHint = (input.knownBuyers || []).slice(0, 30).join(', ');
  const facilitiesHint = (input.knownFacilities || []).slice(0, 30).join(', ');

  const prompt = `Bạn là bộ chuyển đổi câu hỏi tiếng Việt thành bộ lọc Excel JSON chính xác cho Công ty XNK Chơn Chính.
Không trả lời văn xuôi, CHỈ TRẢ VỀ 1 JSON DUY NHẤT khớp đúng schema sau:

NGỮ CẢNH HỆ THỐNG:
- Ngày hôm nay: ${input.todayDmy}
- Ngày mới nhất trong file Lúa Tươi: ${input.latestFreshDate || 'Không rõ'}
- Ngày mới nhất trong file Lúa Khô: ${input.latestDryDate || 'Không rõ'}
- Nguồn mặc định đang chọn: ${input.defaultDataset}
- Danh sách Nhà cung cấp có trong file: ${suppliersHint || 'ÚT BẮC HÒA, VŨ TẤN HỒNG, QUÂN HƯNG HÀ, ...'}
- Danh sách Nhân viên thu mua có trong file: ${buyersHint || 'KHÁNH, NHƠN, THỨC, MINH, ĐẠT, THUẬN, NHÂN, TẤN'}
- Cơ sở sấy có trong file: ${facilitiesHint || 'CƠ SỞ I, CƠ SỞ II, TOÀN VINH, NSX TM, THUẬN THÀNH'}

QUY TẮC ÁNH XẠ NGHIỆP VỤ QUAN TRỌNG:
1. "dataset":
   - "fresh" nếu hỏi về lúa tươi, cân nhập sấy, lò sấy, xuống lúa khô, ĐT8/OM18 tươi...
   - "dry" nếu hỏi về lúa khô, PT chưa về chờ TT, chờ nhập NSX, cân CTY/NSX...
   - "both" nếu câu hỏi áp dụng chung hoặc không nêu rõ.
2. "dryingStatus" (cho File Lúa Tươi):
   - "not_weighed_drying": "chưa cân nhập sấy", "chưa được cân sấy", "chưa vô lò", "mã nào chưa cân sấy"
   - "waiting_intake": "đang chờ nhập", "chờ nhập sấy"
   - "weighed_drying": "đã cân nhập sấy"
   - "no_dry_output": "chưa xuống lúa khô"
   - "unmilled": "chưa xay", "tồn chưa xay"
   - "milled": "đã xay"
   - "all": nếu không lọc theo trạng thái sấy/xay.
3. "dryStatus" (cho File Lúa Khô):
   - "not_arrived_or_waiting_tt": "PT chưa về chờ TT", "chờ nhập NSX"
   - "waiting_nsx": riêng "chờ nhập NSX"
   - "not_weighed_warehouse": "ghe nào chưa về hoặc đang về hoặc chờ TT", "chưa cân CTY/NSX", "đang về"
   - "weighed_warehouse": "đã cân kho CTY/NSX"
   - "unmilled" / "milled" / "all".
   Chú ý: Nếu hỏi "lúa khô ghe nào chờ TT hoặc đang về", đặt dryStatus="not_weighed_warehouse" và paymentStatus="all" (trừ khi nói rõ "chưa thanh toán tiền").
4. "paymentStatus":
   - "unpaid": "chưa TT", "chưa thanh toán", "còn nợ"
   - "paid": "đã TT", "đã thanh toán", "MBBANK", "VIETINBANK"
   - "advance_only": "tạm ứng"
   - "all": không lọc thanh toán.
5. "dateMode":
   - "today" ("hôm nay"), "yesterday" ("hôm qua"), "this_week" ("tuần này"), "this_month" ("tháng này"), "latest_in_file" ("mới nhất", "ngày gần nhất"),
   - "exact_date" (kèm dateValue "DD/MM/YYYY", mặc định năm ${input.todayDmy.slice(-4)}),
   - "month" (kèm monthValue "MM/YYYY"),
   - "last_n_days" (kèm lastNDays số nguyên),
   - "date_range" (kèm dateValue và dateEndValue "DD/MM/YYYY"),
   - "all" nếu không giới hạn ngày.
6. "intentType":
   - "availability" nếu người dùng hỏi kiểu kiểm tra có hàng về hay không & tổng bao nhiêu tấn (vd: "OM18 hôm nay có về không, bao nhiêu tấn?", "tuần này Nếp có về không?", "ST25 có về chưa?"). Chú ý: các câu hỏi dạng này KHÔNG đặt dryStatus="not_weighed_warehouse" trừ khi họ nói rõ "chưa về/đang về".
   - "filter" cho các yêu cầu lọc danh sách khác.
7. Lọc theo NGÀY XAY (khác ngày cân!) & Tổng hợp đa chiều:
   - Nếu hỏi "chưa xay tính đến ngày DD/MM/YYYY" hoặc "chưa xay hôm nay/hôm qua" -> đặt millAsOfDmy="DD/MM/YYYY", dateMode="all", dryingStatus="all", dryStatus="all".
   - Nếu hỏi "đã xay ngày DD/MM/YYYY" hoặc "xay hôm nay" -> đặt millOnDmy="DD/MM/YYYY", dateMode="all", dryingStatus="all", dryStatus="all".
   - "showBuyerSummary": true nếu hỏi "KCS nào nhận hàng / ai nhận hàng / theo KCS".
   - "showSupplierSummary": true nếu hỏi "NCC nào giao hàng / công nợ NCC / theo nhà cung cấp".
   - "summaryTab": "variety" | "supplier" | "buyer" | "facility" | "date" | "bank" | null.
8. Các trường lọc văn bản, số liệu & cảnh báo khác (để null hoặc false nếu không có):
   - supplierQuery, buyerQuery, varietyQuery (1 giống), varieties (mảng nhiều giống nếu hỏi >= 2 giống, vd ["OM18","ĐT8"]), vehicleQuery, lotCodeQuery, contractNoQuery, facilityQuery, teamQuery, textQuery.
   - missingPriceOnly (boolean), missingWeighOnly (boolean: true nếu hỏi chung "chưa cân" không rõ sấy hay kho).
   - minWeightKg (number|null: đổi tấn -> kg, vd 30 tấn -> 30000), maxWeightKg (number|null), minHaoHutPct (number|null: vd "hao hụt trên 2%" -> 2).
   - anomalyMode: "none" | "missing_price" | "stale_unweighed_fresh" | "dry_not_arrived" | "high_loss" | "duplicate_candidate".
   - sortBy ("date_desc" | "date_asc" | "weight_desc" | "amount_desc" | "supplier_asc").

CÂU YÊU CẦU CẦN CHUYỂN THÀNH JSON:
"${input.query.replace(/"/g, '\\"')}"

CHỈ TRẢ VỀ JSON ĐÚNG CẤU TRÚC, KHÔNG GIẢI THÍCH THÊM.`;

  const candidateModels = [
    process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
    'gemini-3.5-flash',
    'gemini-3.8-flash',
  ];

  for (const apiKey of keys) {
    let ai: GoogleGenAI;
    try {
      ai = new GoogleGenAI({ apiKey });
    } catch {
      continue;
    }

    for (const model of candidateModels) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
        });
        const text = res.text || '';
        const match = text.match(/\{[\s\S]*\}/);
        if (!match) continue;

        const parsedRaw = JSON.parse(match[0]);
        const validated = RiceFilterPlanSchema.safeParse({
          ...DEFAULT_RICE_FILTER_PLAN,
          ...parsedRaw,
        });
        if (validated.success) {
          const mergedVarieties = Array.from(
            new Set([
              ...(validated.data.varietyQuery ? [validated.data.varietyQuery] : []),
              ...(validated.data.varieties || []),
            ].filter(Boolean))
          );
          const merged: RiceFilterPlan = {
            ...validated.data,
            varietyQuery: mergedVarieties.length === 1 ? mergedVarieties[0] : null,
            varieties: mergedVarieties.length > 1 ? mergedVarieties : null,
            // Giữ các điều kiện ngày xay & tổng hợp đã nhận diện chắc chắn theo quy tắc nếu AI bỏ sót
            millAsOfDmy: validated.data.millAsOfDmy || fallbackPlan.millAsOfDmy || null,
            millOnDmy: validated.data.millOnDmy || fallbackPlan.millOnDmy || null,
            showBuyerSummary:
              Boolean(validated.data.showBuyerSummary || fallbackPlan.showBuyerSummary),
            showSupplierSummary:
              Boolean(validated.data.showSupplierSummary || fallbackPlan.showSupplierSummary),
            summaryTab: validated.data.summaryTab || fallbackPlan.summaryTab || null,
          };
          if (merged.millAsOfDmy || merged.millOnDmy) {
            merged.dateMode = 'all';
            merged.dateValue = null;
          }
          return { plan: merged, usedAi: true };
        }
      } catch {
        continue;
      }
    }
  }

  return { plan: fallbackPlan, usedAi: false };
}
