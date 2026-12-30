import {
  CustomerAlias,
  MASTER_CUSTOMERS,
  MasterCustomer,
  mergeUniqueCustomers,
  stripVietnameseHonorifics,
} from './customers';
import { normalizeVietnamesePhone } from './ocr';
import {
  arePlatesMatching,
  formatPlateDisplay,
  isValidPlateFormat,
  plateEditDistance,
} from './plate';
import {
  isOvernightRegistration,
  normalizeToIsoDate,
  shiftIsoDate,
} from './registrationTime';
import {
  DriverSlipPreviewRow,
  DriverSlipSuggestedMatch,
  OcrPhieuThongTinXeResult,
  XeDangTai,
} from './types';
import { removeVietnameseTones } from './unaccent';

export interface DriverSlipBatchInput {
  fileName: string;
  previewImage?: string;
  ocr: OcrPhieuThongTinXeResult;
}

export interface DriverToSync {
  ten: string;
  sdt: string;
  bienSo?: string;
}

/**
 * Chuẩn hóa tên Đơn vị giao nhận trên Phiếu Thông Tin Xe:
 * - Ưu tiên khớp Alias trong CSDL (vd: "A KHU B" -> "A KHU E").
 * - Chỉ ghép Master nếu khớp chính xác toàn bộ (hoặc sau khi bỏ danh xưng),
 *   KHÔNG ghép substring 1 từ ngắn (tránh biến "Anh Thông" thành "THỐNG CÀ MAU").
 */
export function normalizeSlipSupplierName(
  raw: string | undefined | null,
  customAliases: CustomerAlias[] = [],
  customCustomers: MasterCustomer[] = []
): string {
  if (!raw) return '';
  const cleanUpper = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!cleanUpper) return '';

  const cleanUnaccent = removeVietnameseTones(cleanUpper);
  const stripped = stripVietnameseHonorifics(raw) || raw;
  const strippedUpper = stripped.trim().toUpperCase().replace(/\s+/g, ' ');
  const strippedUnaccent = removeVietnameseTones(strippedUpper);

  if (customAliases.length > 0) {
    const matchedAlias = customAliases.find((a) => {
      const aUpper = a.alias.trim().toUpperCase();
      const aSearch = a.aliasSearch || removeVietnameseTones(a.alias);
      const aStripped = stripVietnameseHonorifics(a.alias) || a.alias;
      const aStrippedSearch = removeVietnameseTones(aStripped);
      const aStrippedUpper = aStripped.trim().toUpperCase().replace(/\s+/g, ' ');

      return (
        aUpper === cleanUpper ||
        aUpper === strippedUpper ||
        aStrippedUpper === cleanUpper ||
        aStrippedUpper === strippedUpper ||
        aSearch === cleanUnaccent ||
        aSearch === strippedUnaccent ||
        aStrippedSearch === cleanUnaccent ||
        aStrippedSearch === strippedUnaccent
      );
    });
    if (matchedAlias) {
      return matchedAlias.targetName.trim().toUpperCase();
    }
  }

  const allCustomers = mergeUniqueCustomers(customCustomers, MASTER_CUSTOMERS);
  const exactMatch = allCustomers.find(
    (c) =>
      c.name === cleanUpper ||
      c.name === strippedUpper ||
      c.nameSearch === cleanUnaccent ||
      c.nameSearch === strippedUnaccent
  );
  if (exactMatch) {
    return exactMatch.name;
  }

  return cleanUpper;
}

/**
 * Tạo danh sách dòng xem trước từ kết quả đọc ảnh Phiếu Thông Tin Giao / Nhận Hàng Hóa.
 * - Khớp biển số với xe đã có trong bảng -> action = 'update' (cập nhật Tài xế, SĐT & điền bổ sung ô trống).
 * - Chưa có trong bảng -> action = 'add' (tạo mới xe ở trạng thái Chờ cân, kèm gợi ý xe gần giống).
 */
export function buildDriverSlipPreviewRows(
  inputs: DriverSlipBatchInput[],
  currentItems: XeDangTai[],
  sheetDate: string,
  options?: {
    customAliases?: CustomerAlias[];
    customCustomers?: MasterCustomer[];
  }
): DriverSlipPreviewRow[] {
  const sheetIso = normalizeToIsoDate(sheetDate);
  const usedStts = new Set<number>(
    currentItems.map((x) => x.stt).filter((n) => typeof n === 'number' && n > 0)
  );
  let nextAutoStt = currentItems.reduce((m, x) => Math.max(m, x.stt || 0), 0);

  return inputs.map((entry, idx) => {
    const { ocr, fileName, previewImage } = entry;
    const rawPlate = (ocr.bienSoXe || '').trim();
    const formattedPlate = rawPlate ? formatPlateDisplay(rawPlate) : '';
    const slipPhone = normalizeVietnamesePhone(ocr.sdtTaiXe);
    const slipDriver = (ocr.tenTaiXe || '').trim();
    const slipSupplier = normalizeSlipSupplierName(
      ocr.donViGiaoNhan,
      options?.customAliases,
      options?.customCustomers
    );
    const slipRice = (ocr.loaiHangHoa || '').trim().toUpperCase();
    const slipWeight = typeof ocr.soLuongUocTinhKg === 'number' && ocr.soLuongUocTinhKg > 0 ? ocr.soLuongUocTinhKg : 0;
    const slipTime = (ocr.gioDangTai || '').trim();
    const slipDateRaw = (ocr.ngayDangTai || '').trim();
    const slipDateIso = normalizeToIsoDate(slipDateRaw);
    const slipIsOvernight = Boolean(slipDateIso && sheetIso && slipDateIso < sheetIso);

    const matched = formattedPlate
      ? currentItems.find((xe) => arePlatesMatching(xe.bienSoXe, formattedPlate))
      : undefined;

    if (matched) {
      const existingSupplier = (matched.nhaCungCap || matched.khachHangCan || '').trim();
      const existingNote = (matched.ghiChu || '').trim();
      const slipNote = (ocr.ghiChu || '').trim();
      const combinedNote =
        existingNote && slipNote && !existingNote.includes(slipNote)
          ? `${existingNote} | ${slipNote}`
          : existingNote || slipNote;

      return {
        tempId: `drv_slip_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        fileName,
        previewImage,
        action: 'update',
        targetTruckId: matched.id,
        targetTruckStt: matched.stt,
        existingBienSoXe: matched.bienSoXe,
        existingTenTaiXe: matched.tenTaiXe,
        existingSdtTaiXe: matched.sdtTaiXe,
        stt: matched.stt,
        gioDangTai: matched.gioDangTai || slipTime || '07:00',
        ngayDangTai: slipDateRaw || matched.ngayDangTai || sheetDate,
        dangTaiDemQua: isOvernightRegistration(matched, sheetDate) || slipIsOvernight,
        bienSoXe: matched.bienSoXe,
        isValidPlate: isValidPlateFormat(matched.bienSoXe),
        nhaCungCap: existingSupplier || slipSupplier,
        loaiLua: (matched.loaiLua || '').trim() || slipRice || '5451',
        soLuongUocTinh: matched.soLuongUocTinh > 0 ? matched.soLuongUocTinh : slipWeight,
        tenTaiXe: slipDriver || matched.tenTaiXe || '',
        sdtTaiXe: slipPhone || matched.sdtTaiXe || '',
        ghiChu: combinedNote,
        uncertainFields: Array.isArray(ocr.uncertainFields) ? [...ocr.uncertainFields] : [],
        canhBao: ocr.canhBao,
      };
    }

    let stt = nextAutoStt + 1;
    if (typeof ocr.stt === 'number' && ocr.stt > 0 && !usedStts.has(ocr.stt)) {
      stt = ocr.stt;
    }
    usedStts.add(stt);
    nextAutoStt = Math.max(nextAutoStt, stt);

    const suggestedMatches: DriverSlipSuggestedMatch[] = formattedPlate
      ? currentItems
          .map((xe) => ({
            id: xe.id,
            stt: xe.stt,
            bienSoXe: xe.bienSoXe,
            nhaCungCap: xe.nhaCungCap || xe.khachHangCan,
            tenTaiXe: xe.tenTaiXe,
            distance: plateEditDistance(xe.bienSoXe, formattedPlate),
          }))
          .filter((m) => m.distance <= 2)
          .sort((a, b) => a.distance - b.distance || a.stt - b.stt)
          .slice(0, 3)
      : [];

    const uncertain = Array.isArray(ocr.uncertainFields) ? [...ocr.uncertainFields] : [];
    const validPlate = isValidPlateFormat(formattedPlate);
    if (!validPlate && !uncertain.includes('bienSoXe')) {
      uncertain.push('bienSoXe');
    }

    return {
      tempId: `drv_slip_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      fileName,
      previewImage,
      action: 'add',
      stt,
      gioDangTai: slipTime || '07:00',
      ngayDangTai: slipDateRaw || sheetDate,
      dangTaiDemQua: slipIsOvernight,
      bienSoXe: formattedPlate,
      isValidPlate: validPlate,
      nhaCungCap: slipSupplier,
      loaiLua: slipRice || '5451',
      soLuongUocTinh: slipWeight,
      tenTaiXe: slipDriver,
      sdtTaiXe: slipPhone,
      ghiChu: (ocr.ghiChu || '').trim(),
      uncertainFields: uncertain,
      canhBao: ocr.canhBao,
      suggestedMatches,
    };
  });
}

/**
 * Áp dụng các dòng đã kiểm tra vào danh sách xe đăng tài trong ngày.
 * - Xe đã có: cập nhật Tài xế, SĐT & thông tin bổ sung, bảo toàn toàn bộ số liệu cân đã có.
 * - Xe mới: thêm dòng mới trạng thái 'cho_can'.
 * - Đồng thời trích xuất danh sách tài xế cần lưu/cập nhật vào Danh bạ tài xế.
 */
export function applyDriverSlipPreviewRows(
  previewRows: DriverSlipPreviewRow[],
  currentItems: XeDangTai[],
  sheetDate: string
): {
  updatedList: XeDangTai[];
  updatedCount: number;
  addedCount: number;
  driversToSync: DriverToSync[];
} {
  const nextList = [...currentItems];
  const prevDateIso = shiftIsoDate(sheetDate, -1) || sheetDate;
  const nowIso = new Date().toISOString();

  let updatedCount = 0;
  let addedCount = 0;
  const driverMap = new Map<string, DriverToSync>();

  previewRows.forEach((row, idx) => {
    const cleanPlate = formatPlateDisplay(row.bienSoXe);
    const cleanDriver = row.tenTaiXe.trim();
    const cleanPhone = normalizeVietnamesePhone(row.sdtTaiXe) || row.sdtTaiXe.trim();
    const cleanSupplier = row.nhaCungCap.trim().toUpperCase();
    const cleanRice = row.loaiLua.trim().toUpperCase() || '5451';
    const cleanWeight = Math.max(0, Math.round(row.soLuongUocTinh || 0));
    const cleanTime = row.gioDangTai.trim() || '07:00';
    const cleanNote = row.ghiChu.trim();

    if (cleanDriver) {
      const driverKey = removeVietnameseTones(cleanDriver);
      driverMap.set(driverKey, {
        ten: cleanDriver,
        sdt: cleanPhone,
        bienSo: cleanPlate || undefined,
      });
    }

    let targetIdx = -1;
    if (row.action === 'update' && row.targetTruckId) {
      targetIdx = nextList.findIndex((x) => x.id === row.targetTruckId);
    }
    if (targetIdx === -1 && cleanPlate) {
      targetIdx = nextList.findIndex((x) => arePlatesMatching(x.bienSoXe, cleanPlate));
    }

    if (targetIdx !== -1) {
      const existing = nextList[targetIdx];
      const nextWeight = cleanWeight > 0 ? cleanWeight : existing.soLuongUocTinh || 0;
      const nextChenhLech =
        typeof existing.tlHangKg === 'number' ? existing.tlHangKg - nextWeight : existing.chenhLechKg;
      const nextSupplier = cleanSupplier || existing.nhaCungCap || existing.khachHangCan;

      nextList[targetIdx] = {
        ...existing,
        bienSoXe: cleanPlate || existing.bienSoXe,
        tenTaiXe: cleanDriver || existing.tenTaiXe,
        sdtTaiXe: cleanPhone || existing.sdtTaiXe,
        nhaCungCap: nextSupplier || undefined,
        khachHangCan: existing.khachHangCan || nextSupplier || undefined,
        loaiLua: cleanRice || existing.loaiLua || '5451',
        soLuongUocTinh: nextWeight,
        chenhLechKg: nextChenhLech,
        gioDangTai: existing.gioDangTai || cleanTime,
        ngayDangTai: row.dangTaiDemQua
          ? prevDateIso
          : existing.ngayDangTai || sheetDate,
        ...(row.dangTaiDemQua || existing.dangTaiDemQua ? { dangTaiDemQua: true } : {}),
        ghiChu: cleanNote || existing.ghiChu,
        updatedAt: nowIso,
      };
      updatedCount++;
    } else {
      const newTruck: XeDangTai = {
        id: `truck_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        stt: row.stt > 0 ? row.stt : nextList.reduce((m, x) => Math.max(m, x.stt || 0), 0) + 1,
        ngayDangTai: row.dangTaiDemQua ? prevDateIso : sheetDate,
        gioDangTai: cleanTime,
        ...(row.dangTaiDemQua ? { dangTaiDemQua: true } : {}),
        bienSoXe: cleanPlate,
        nhaCungCap: cleanSupplier || undefined,
        khachHangCan: cleanSupplier || undefined,
        loaiLua: cleanRice,
        soLuongUocTinh: cleanWeight,
        tenTaiXe: cleanDriver || undefined,
        sdtTaiXe: cleanPhone || undefined,
        ghiChu: cleanNote || undefined,
        trangThai: 'cho_can',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextList.push(newTruck);
      addedCount++;
    }
  });

  return {
    updatedList: nextList,
    updatedCount,
    addedCount,
    driversToSync: Array.from(driverMap.values()),
  };
}
