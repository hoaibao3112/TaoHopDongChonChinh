import { DatePasteFormat, formatVehicleForExcel, SlipExcelRow } from './slip-to-excel-row';

export const SLIP_DRAFT_STORAGE_KEY = 'chonchinh_slip_to_excel_draft_v1';
const IMAGE_DB_NAME = 'chonchinh_slip_images_db';
const IMAGE_STORE_NAME = 'slip_images';
const IMAGE_DB_VERSION = 1;

export interface SlipDraftSettings {
  defaultContractNo: string;
  defaultBuyer: string;
  datePasteFormat: DatePasteFormat;
  includeHeaders: boolean;
  autoLotCode: boolean;
  lotStartSeq: number;
}

export interface SlipDraftPersistedState {
  rows: SlipExcelRow[];
  settings: SlipDraftSettings;
  savedAt: string;
}

export const DEFAULT_SLIP_DRAFT_SETTINGS: SlipDraftSettings = {
  defaultContractNo: '00',
  defaultBuyer: '',
  datePasteFormat: 'iso',
  includeHeaders: false,
  autoLotCode: true,
  lotStartSeq: 1,
};

function isValidRowShape(item: unknown): item is SlipExcelRow {
  if (!item || typeof item !== 'object') return false;
  const obj = item as Record<string, unknown>;
  return typeof obj.id === 'string' && typeof obj.soHd === 'string' && typeof obj.ngayCan === 'string';
}

function sanitizeRows(rawRows: unknown): SlipExcelRow[] {
  if (!Array.isArray(rawRows)) return [];
  return rawRows.filter(isValidRowShape).map((r) => ({
    id: r.id,
    fileName: typeof r.fileName === 'string' ? r.fileName : 'Phiếu cân',
    soPhieu: typeof r.soPhieu === 'string' ? r.soPhieu : null,
    gioCan: typeof r.gioCan === 'string' ? r.gioCan : null,
    xuatNhap: typeof r.xuatNhap === 'string' ? r.xuatNhap : null,
    soHd: r.soHd || '00',
    ngayCan: r.ngayCan || '',
    nhanVienThuMua: typeof r.nhanVienThuMua === 'string' ? r.nhanVienThuMua : '',
    khachHang: typeof r.khachHang === 'string' ? r.khachHang : '',
    phuongTien: formatVehicleForExcel(typeof r.phuongTien === 'string' ? r.phuongTien : ''),
    loaiLua: typeof r.loaiLua === 'string' ? r.loaiLua : '',
    maLo: typeof r.maLo === 'string' ? r.maLo : '',
    soLuongKg: typeof r.soLuongKg === 'number' && Number.isFinite(r.soLuongKg) ? r.soLuongKg : '',
    giaLua: typeof r.giaLua === 'string' ? r.giaLua : '',
    nganHang: typeof r.nganHang === 'string' && r.nganHang.trim() ? r.nganHang : 'CHƯA TT',
    maLau:
      typeof r.maLau === 'number' && Number.isFinite(r.maLau)
        ? r.maLau
        : typeof r.soLuongKg === 'number' && Number.isFinite(r.soLuongKg)
        ? r.soLuongKg
        : '',
    ...(typeof r.ghiChuOcr === 'string' ? { ghiChuOcr: r.ghiChuOcr } : {}),
  }));
}

function sanitizeSettings(raw: unknown): SlipDraftSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SLIP_DRAFT_SETTINGS };
  const s = raw as Record<string, unknown>;
  const validFormats: DatePasteFormat[] = ['iso', 'dmy', 'dmy-text', 'mdy'];
  const datePasteFormat = validFormats.includes(s.datePasteFormat as DatePasteFormat)
    ? (s.datePasteFormat as DatePasteFormat)
    : 'iso';
  const lotStartSeq =
    typeof s.lotStartSeq === 'number' && Number.isFinite(s.lotStartSeq)
      ? Math.max(1, Math.min(99, Math.floor(s.lotStartSeq)))
      : 1;

  return {
    defaultContractNo:
      typeof s.defaultContractNo === 'string' && s.defaultContractNo.trim()
        ? s.defaultContractNo
        : '00',
    defaultBuyer: typeof s.defaultBuyer === 'string' ? s.defaultBuyer : '',
    datePasteFormat,
    includeHeaders: Boolean(s.includeHeaders),
    autoLotCode: typeof s.autoLotCode === 'boolean' ? s.autoLotCode : true,
    lotStartSeq,
  };
}

/**
 * Đọc lại danh sách phiếu và cài đặt đã lưu trong localStorage khi load/refresh trang.
 */
export function loadSlipDraftState(): SlipDraftPersistedState | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(SLIP_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      rows: sanitizeRows(parsed.rows),
      settings: sanitizeSettings(parsed.settings),
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

/**
 * Lưu danh sách phiếu (bỏ qua previewUrl tạm thời) và cài đặt vào localStorage.
 */
export function saveSlipDraftState(
  rows: Array<SlipExcelRow & { previewUrl?: string }>,
  settings: SlipDraftSettings
): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    const cleanRows: SlipExcelRow[] = rows.map((row) => {
      const rest = { ...row };
      delete rest.previewUrl;
      return rest;
    });
    const payload: SlipDraftPersistedState = {
      rows: cleanRows,
      settings,
      savedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(SLIP_DRAFT_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function clearSlipDraftState(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(SLIP_DRAFT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function openSlipImagesDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(IMAGE_DB_NAME, IMAGE_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IMAGE_STORE_NAME)) {
          db.createObjectStore(IMAGE_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveSlipImageBlob(id: string, blob: Blob): Promise<void> {
  const db = await openSlipImagesDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readwrite');
      tx.objectStore(IMAGE_STORE_NAME).put(blob, id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadSlipImageBlobs(ids: string[]): Promise<Record<string, Blob>> {
  if (ids.length === 0) return {};
  const db = await openSlipImagesDb();
  if (!db) return {};

  return new Promise((resolve) => {
    const result: Record<string, Blob> = {};
    try {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readonly');
      const store = tx.objectStore(IMAGE_STORE_NAME);
      ids.forEach((id) => {
        const req = store.get(id);
        req.onsuccess = () => {
          if (req.result instanceof Blob) {
            result[id] = req.result;
          }
        };
      });
      tx.oncomplete = () => {
        db.close();
        resolve(result);
      };
      tx.onerror = () => {
        db.close();
        resolve(result);
      };
    } catch {
      db.close();
      resolve(result);
    }
  });
}

export async function deleteSlipImageBlob(id: string): Promise<void> {
  const db = await openSlipImagesDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readwrite');
      tx.objectStore(IMAGE_STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function clearAllSlipImageBlobs(): Promise<void> {
  const db = await openSlipImagesDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readwrite');
      tx.objectStore(IMAGE_STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
