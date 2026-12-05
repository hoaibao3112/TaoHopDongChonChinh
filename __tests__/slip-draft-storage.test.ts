import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearSlipDraftState,
  DEFAULT_SLIP_DRAFT_SETTINGS,
  loadSlipDraftState,
  saveSlipDraftState,
  SLIP_DRAFT_STORAGE_KEY,
} from '../lib/rice-intake/slip-draft-storage';
import { SlipExcelRow } from '../lib/rice-intake/slip-to-excel-row';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('slip-draft-storage persistence', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('luu va khoi phuc dung cac phieu da quet va cai dat sau khi tai lai trang (bo qua previewUrl tam)', () => {
    const localStorage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage });

    const rows: Array<SlipExcelRow & { previewUrl?: string }> = [
      {
        id: 'row-1',
        fileName: 'phieu-1.jpg',
        soPhieu: '9',
        gioCan: '09:57:03',
        xuatNhap: 'Nhập',
        soHd: '00',
        ngayCan: '05/12/2026',
        nhanVienThuMua: 'KHÁNH',
        khachHang: 'ÚT BẮC HÒA',
        phuongTien: '63C-15877',
        loaiLua: 'ĐT8',
        maLo: 'UBH05122601',
        soLuongKg: 37210,
        giaLua: '7500',
        previewUrl: 'blob:http://localhost/temp-preview',
      },
    ];

    const savedOk = saveSlipDraftState(rows, {
      ...DEFAULT_SLIP_DRAFT_SETTINGS,
      defaultBuyer: 'KHÁNH',
      lotStartSeq: 2,
    });
    expect(savedOk).toBe(true);

    const restored = loadSlipDraftState();
    expect(restored).not.toBeNull();
    expect(restored?.rows).toHaveLength(1);
    expect(restored?.rows[0].khachHang).toBe('ÚT BẮC HÒA');
    expect(restored?.rows[0].maLo).toBe('UBH05122601');
    expect(restored?.rows[0].nganHang).toBe('CHƯA TT');
    expect(restored?.rows[0].maLau).toBe(37210);
    expect((restored?.rows[0] as { previewUrl?: string }).previewUrl).toBeUndefined();
    expect(restored?.settings.defaultBuyer).toBe('KHÁNH');
    expect(restored?.settings.lotStartSeq).toBe(2);

    clearSlipDraftState();
    expect(loadSlipDraftState()).toBeNull();
  });

  it('xu ly an toan khi du lieu localStorage bi hong hoac sai dinh dang', () => {
    const localStorage = createMemoryStorage();
    localStorage.setItem(SLIP_DRAFT_STORAGE_KEY, '{broken-json');
    vi.stubGlobal('window', { localStorage });

    expect(loadSlipDraftState()).toBeNull();

    localStorage.setItem(
      SLIP_DRAFT_STORAGE_KEY,
      JSON.stringify({
        rows: [{ invalid: true }, { id: 'ok', soHd: '00', ngayCan: '05/12/2026' }],
        settings: { datePasteFormat: 'invalid-fmt', lotStartSeq: 999 },
      })
    );

    const restored = loadSlipDraftState();
    expect(restored?.rows).toHaveLength(1);
    expect(restored?.rows[0].id).toBe('ok');
    expect(restored?.settings.datePasteFormat).toBe('iso');
    expect(restored?.settings.lotStartSeq).toBe(99);
  });
});
