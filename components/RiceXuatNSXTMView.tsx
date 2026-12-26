'use client';

/**
 * RiceXuatNSXTMView — Quản lý & Tính Lương Xuống Lúa / Xuất Lúa NSX Tân Mỹ (Đội Nam)
 * Chuẩn mẫu theo: LƯƠNG_ĐỘI_NAM-XUẤT_NSX_ĐTM_T10_2026_IN_CHUANMAU.xlsx
 *
 * Tính năng chính:
 * 1. Tự động đọc dữ liệu nền từ File Lúa Master (2.902 mẻ lúa 2026) hoặc tải file mới lên.
 * 2. Tự động lọc tất cả mẻ xuất tại Nhà Máy NSX Tân Mỹ (NSX TM / NSX ĐTM / CCĐTM).
 * 3. Hỗ trợ tính lương ĐẦY ĐỦ CHO TẤT CẢ CÁC THÁNG (Tháng 10, Tháng 11, Tháng 12, ...).
 * 4. FORM ĐIỀU CHỈNH ĐƠN GIÁ TRỰC QUAN: Chụm lò lúa (8k), Chụm lò nếp (11k), Vô bồn (3k), Có trở (17k), Không trở (11k).
 *    - Tự động nhảy số thời gian thực trên toàn bộ màn hình và bảng tính.
 *    - Ghi nhớ cấu hình đơn giá theo từng tháng trong trình duyệt.
 *    - Nút 1-click Khôi phục đơn giá mặc định.
 * 5. 2 Chế độ xem:
 *    - Tab 1: 📝 Bảng Lương Ngày • Đội Nam (Gom theo từng ngày có mẻ xuống lúa, chọn Có trở / Không trở / Cả hai).
 *             Sửa số lượng độc lập, không tự xóa và không biến mất ô.
 *    - Tab 2: 🌾 Chi Tiết Mẻ Lúa Từ File (Liệt kê tất cả mẻ trong tháng, toggle Có trở / Không trở, sửa số tấn).
 * 6. Bảng tổng hợp KPI (Sheet 2): Xuất có trở, Xuất không trở, Chụm lò lúa, Chụm lò nếp, Vô bồn, Tổng cộng, Tạm ứng, Còn lại.
 * 7. XUẤT FILE EXCEL 19 CỘT CHUẨN ĐÚNG THEO ẢNH YÊU CẦU:
 *    - Sheet 1: Đúng 19 cột (Ngày cân -> Ghi chú), công thức SUBTOTAL(109,...), màu xanh hải quân và xanh lá cây.
 *    - Sheet 2: Phiếu thanh toán lương Đội Nam chuẩn form in ấn.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { RiceBatch } from '@/lib/rice-payroll/types';
import { isNSXTM } from '@/lib/rice-payroll/facility-filter';
import { roundRiceTons } from '@/lib/rice-payroll/rounding';
import {
  XuatNSXTMEntry,
  XuatNSXTMSummary,
  XuatNSXTMExportPayload,
  NSXTMUnitPrices,
} from '@/lib/rice-payroll/xuat-nsx-tm-types';
import {
  isJaponica,
  isNep,
  batchToXuatNSXTMEntry,
} from '@/lib/rice-payroll/xuat-nsx-tm-parser';
import {
  getMonthKeyFromDate,
  getCurrentMonthKey,
  getSortedMonthKeysFromDates,
} from '@/lib/rice-payroll/month-utils';
import { usePayrollAutoSave } from '@/hooks/usePayrollAutoSave';
import PayrollSaveStatusBadge from '@/components/PayrollSaveStatusBadge';
import {
  loadTabPreference,
  recordPayrollExportHistory,
  recordPayrollSnapshot,
  redownloadExcelPost,
  saveTabPreference,
} from '@/lib/rice-payroll/client-history';
import { collectProtectedBatchKeys, mergeDayRowsFromBatches } from '@/lib/rice-payroll/merge-engine';
import { migrateBatchKeyedMap } from '@/lib/rice-payroll/stable-keys';

function formatVND(val: number | null | undefined): string {
  if (val === null || val === undefined || isNaN(val)) return '0';
  return Math.round(val)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

interface NSXTMDayRow {
  id: string;
  date: string; // "01/10/2026"
  tonsCoTro: number;
  priceCoTro: number;
  tonsKhongTro: number;
  priceKhongTro: number;
  mode?: 'coTro' | 'khongTro' | 'caHai';
  isManualEdited?: boolean;
}

const DEFAULT_UNIT_PRICES: NSXTMUnitPrices = {
  priceCoTro: 17000,
  priceKhongTro: 11000,
  priceChumLua: 8000,
  priceChumNep: 11000,
  priceVoBon: 3000,
};

function newDayRow(date = '', prices: NSXTMUnitPrices = DEFAULT_UNIT_PRICES): NSXTMDayRow {
  return {
    id: Math.random().toString(36).slice(2),
    date,
    tonsCoTro: 0,
    priceCoTro: prices.priceCoTro,
    tonsKhongTro: 0,
    priceKhongTro: prices.priceKhongTro,
    mode: 'coTro',
  };
}

export default function RiceXuatNSXTMView() {
  // ─── Dữ liệu nền từ File Lúa Master ───────────────────────────────────────
  const [isLoadingFile, setIsLoadingFile] = useState(true);
  const [loadedFileName, setLoadedFileName] = useState<string>('');
  const [allBatches, setAllBatches] = useState<RiceBatch[]>([]);
  const [fileError, setFileError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ─── Tháng chọn & Tab xem ────────────────────────────────────────────────
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(getCurrentMonthKey());
  const [activeTab, setActiveTab] = useState<'notebook' | 'batches'>('notebook');

  // ─── Cấu hình Đơn giá (Form điều chỉnh đơn giá) ───────────────────────────
  const [unitPrices, setUnitPrices] = useState<NSXTMUnitPrices>(DEFAULT_UNIT_PRICES);
  const [showPriceCard, setShowPriceCard] = useState<boolean>(true);

  // ─── Danh sách ngày lương (Sổ tay Đội Nam) ────────────────────────────────
  const [rows, setRows] = useState<NSXTMDayRow[]>(() => [newDayRow(`01/${getCurrentMonthKey()}`, DEFAULT_UNIT_PRICES)]);
  const [deletedDates, setDeletedDates] = useState<string[]>([]);

  // Overrides riêng cho từng mẻ lúa (key = batch.id)
  const [batchOverrides, setBatchOverrides] = useState<
    Record<string, { isCoTro: boolean; tons?: number }>
  >({});

  const allBatchesRef = useRef<RiceBatch[]>([]);
  const rowsRef = useRef<NSXTMDayRow[]>(rows);
  const deletedDatesRef = useRef<string[]>([]);
  const batchOverridesRef = useRef<Record<string, { isCoTro: boolean; tons?: number }>>({});
  const unitPricesRef = useRef<NSXTMUnitPrices>(unitPrices);
  const selectedMonthKeyRef = useRef<string>(selectedMonthKey);
  const loadedFileNameRef = useRef<string>('');
  const autoSavePayloadRef = useRef<unknown>(null);

  useEffect(() => {
    allBatchesRef.current = allBatches;
  }, [allBatches]);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  useEffect(() => {
    deletedDatesRef.current = deletedDates;
  }, [deletedDates]);
  useEffect(() => {
    batchOverridesRef.current = batchOverrides;
  }, [batchOverrides]);
  useEffect(() => {
    unitPricesRef.current = unitPrices;
  }, [unitPrices]);
  useEffect(() => {
    selectedMonthKeyRef.current = selectedMonthKey;
  }, [selectedMonthKey]);
  useEffect(() => {
    loadedFileNameRef.current = loadedFileName;
  }, [loadedFileName]);

  // Xem chi tiết mẻ của 1 ngày (Modal)
  const [detailRow, setDetailRow] = useState<NSXTMDayRow | null>(null);

  // Cấu hình chữ ký & Tạm ứng
  const [nguoiLapBang, setNguoiLapBang] = useState<string>('Võ Hoàng Cẩm Tiên');
  const [nguoiXacNhan, setNguoiXacNhan] = useState<string>('Huỳnh Anh Phát Thịnh');
  const [tamUng, setTamUng] = useState<number>(0);
  const [showConfigModal, setShowConfigModal] = useState<boolean>(false);

  // Trạng thái xuất file
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // ─── TỰ ĐỘNG NẠP CÁC NGÀY XUỐNG LÚA TRONG THÁNG TỪ FILE MASTER ───────────
  const buildDefaultMonthRows = useCallback(
    (monthKey: string, batches: RiceBatch[], curPrices = DEFAULT_UNIT_PRICES): NSXTMDayRow[] => {
      const tmBatchesInMonth = batches.filter(
        (b) =>
          isNSXTM(b.dryFacility) &&
          getMonthKeyFromDate(b.dischargeDate || b.dryDate || b.weighDate) === monthKey
      );

      // Danh sách các ngày duy nhất có mẻ xuống lúa
      const validDates: string[] = Array.from(
        new Set(
          tmBatchesInMonth
            .map((b) => b.dischargeDate || b.dryDate || b.weighDate)
            .filter((d): d is string => Boolean(d))
        )
      ).sort((a: string, b: string) => {
        const [d1 = 1, m1 = 1, y1 = 2026] = (a || '').split('/').map(Number);
        const [d2 = 1, m2 = 1, y2 = 2026] = (b || '').split('/').map(Number);
        const dt1 = new Date(y1, m1 - 1, d1).getTime();
        const dt2 = new Date(y2, m2 - 1, d2).getTime();
        return dt1 - dt2;
      });

      if (validDates.length === 0) {
        return [
          {
            ...newDayRow(monthKey ? `01/${monthKey}` : '', curPrices),
            priceCoTro: curPrices.priceCoTro,
            priceKhongTro: curPrices.priceKhongTro,
          },
        ];
      }

      return validDates.map((d) => {
        const dayBatches = tmBatchesInMonth.filter(
          (b) => (b.dischargeDate || b.dryDate || b.weighDate) === d
        );

        let tonsCo = 0;
        let tonsKhong = 0;

        dayBatches.forEach((b) => {
          const t = b.roundedTons || roundRiceTons(b.dryWeightKg);
          const isCo = isJaponica(b.riceType);
          if (isCo) tonsCo += t;
          else tonsKhong += t;
        });

        const initialMode: 'coTro' | 'khongTro' | 'caHai' =
          tonsCo > 0 && tonsKhong > 0
            ? 'caHai'
            : tonsKhong > 0
              ? 'khongTro'
              : 'coTro';

        return {
          ...newDayRow(d, curPrices),
          tonsCoTro: tonsCo,
          tonsKhongTro: tonsKhong,
          mode: initialMode,
          priceCoTro: curPrices.priceCoTro,
          priceKhongTro: curPrices.priceKhongTro,
        };
      });
    },
    []
  );

  const populateMonthDays = useCallback(
    (monthKey: string, batches: RiceBatch[], curPrices = DEFAULT_UNIT_PRICES) => {
      setRows(buildDefaultMonthRows(monthKey, batches, curPrices));
      setDetailRow(null);
    },
    [buildDefaultMonthRows]
  );

  const [masterSourceType, setMasterSourceType] = useState<'db' | 'sample'>('sample');

  // ─── 1. TỰ ĐỘNG NẠP DỮ LIỆU NỀN TỪ MASTER EXCEL FILE ─────────────────────
  useEffect(() => {
    let isMounted = true;
    async function loadMasterData() {
      setIsLoadingFile(true);
      setFileError('');
      try {
        const res = await fetch('/api/rice-payroll/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ useSample: true }),
        });

        if (!res.ok) {
          throw new Error(`Máy chủ phản hồi mã lỗi ${res.status}`);
        }

        const data = await res.json();
        if (!isMounted) return;

        const loadedBatches: RiceBatch[] = data.batches || [];
        setMasterSourceType(data.source === 'db' ? 'db' : 'sample');
        setLoadedFileName(data.fileName || 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026');
        setAllBatches(loadedBatches);

        // Lấy danh sách tháng có mẻ tại NSX TM
        const tmMonths = getSortedMonthKeysFromDates(
          loadedBatches
            .filter((b) => isNSXTM(b.dryFacility) && (b.dischargeDate || b.dryDate || b.weighDate))
            .map((b) => b.dischargeDate || b.dryDate || b.weighDate)
        );

        let savedMonth = '';
        const dbPref = await loadTabPreference<{ monthKey?: string }>('xuat_nsx_tm');
        if (dbPref?.monthKey) {
          savedMonth = dbPref.monthKey;
        } else {
          try {
            savedMonth = localStorage.getItem('xuat_nsx_tm_selected_month') || '';
          } catch {}
        }

        const initialMonth =
          savedMonth && tmMonths.includes(savedMonth)
            ? savedMonth
            : tmMonths.includes('10/2026')
              ? '10/2026'
              : tmMonths[0] || '10/2026';

        setSelectedMonthKey(initialMonth);
      } catch (err: unknown) {
        if (!isMounted) return;
        setFileError((err as Error).message || 'Không thể tải dữ liệu mẻ lúa');
      } finally {
        if (isMounted) setIsLoadingFile(false);
      }
    }

    loadMasterData();
    return () => {
      isMounted = false;
    };
  }, [populateMonthDays]);

  // ─── 2. DANH SÁCH CÁC THÁNG CÓ MẺ XUẤT TẠI NSX TM ────────────────────────
  const availableMonths = useMemo(() => {
    const dates = allBatches
      .filter((b) => isNSXTM(b.dryFacility) && (b.dischargeDate || b.dryDate || b.weighDate))
      .map((b) => b.dischargeDate || b.dryDate || b.weighDate);

    const list = getSortedMonthKeysFromDates(dates);
    if (!list.includes('10/2026')) list.unshift('10/2026');
    return list;
  }, [allBatches]);

  // ─── 3. LỌC TOÀN BỘ MẺ LÚA TRONG THÁNG CHỌN CHO NSX TM ───────────────────
  const monthBatches = useMemo(() => {
    return allBatches.filter((b) => {
      if (!isNSXTM(b.dryFacility)) return false;
      const date = b.dischargeDate || b.dryDate || b.weighDate;
      return getMonthKeyFromDate(date) === selectedMonthKey;
    });
  }, [allBatches, selectedMonthKey]);

  // Chuyển tháng (hook auto-save sẽ tự nạp bản lưu của tháng mới hoặc mặc định từ file)
  const handleSelectMonth = (newMonth: string) => {
    setSelectedMonthKey(newMonth);
    try {
      localStorage.setItem('xuat_nsx_tm_selected_month', newMonth);
    } catch {}
  };

  interface XuatNSXTMSavedPayload {
    unitPrices: NSXTMUnitPrices;
    rows: NSXTMDayRow[];
    batchOverrides: Record<string, { isCoTro: boolean; tons?: number }>;
    nguoiLapBang: string;
    nguoiXacNhan: string;
    tamUng: number;
    deletedDates?: string[];
  }

  const xuatNsxAutoSavePayload = useMemo<XuatNSXTMSavedPayload>(
    () => ({
      unitPrices,
      rows,
      batchOverrides,
      nguoiLapBang,
      nguoiXacNhan,
      tamUng,
      deletedDates,
    }),
    [unitPrices, rows, batchOverrides, nguoiLapBang, nguoiXacNhan, tamUng, deletedDates]
  );

  useEffect(() => {
    autoSavePayloadRef.current = xuatNsxAutoSavePayload;
  }, [xuatNsxAutoSavePayload]);

  const readLegacyXuatNSXTM = useCallback((): XuatNSXTMSavedPayload | null => {
    try {
      const raw = localStorage.getItem(`nsx_tm_prices_${selectedMonthKey}`);
      if (!raw) return null;
      const prices = { ...DEFAULT_UNIT_PRICES, ...JSON.parse(raw) } as NSXTMUnitPrices;
      return {
        unitPrices: prices,
        rows: [],
        batchOverrides: {},
        nguoiLapBang: 'Võ Hoàng Cẩm Tiên',
        nguoiXacNhan: 'Huỳnh Anh Phát Thịnh',
        tamUng: 0,
      };
    } catch {
      return null;
    }
  }, [selectedMonthKey]);

  const handleHydrateXuatNSXTM = useCallback(
    (saved: XuatNSXTMSavedPayload | null) => {
      if (saved) {
        const prices = saved.unitPrices
          ? { ...DEFAULT_UNIT_PRICES, ...saved.unitPrices }
          : DEFAULT_UNIT_PRICES;
        setUnitPrices(prices);
        setBatchOverrides(migrateBatchKeyedMap(saved.batchOverrides || {}, allBatchesRef.current));
        setDeletedDates(Array.isArray(saved.deletedDates) ? saved.deletedDates : []);
        if (typeof saved.nguoiLapBang === 'string') setNguoiLapBang(saved.nguoiLapBang);
        if (typeof saved.nguoiXacNhan === 'string') setNguoiXacNhan(saved.nguoiXacNhan);
        if (typeof saved.tamUng === 'number') setTamUng(saved.tamUng);

        if (Array.isArray(saved.rows) && saved.rows.length > 0) {
          setRows(saved.rows);
        } else {
          populateMonthDays(selectedMonthKey, allBatches, prices);
        }
      } else {
        setBatchOverrides({});
        setDeletedDates([]);
        setUnitPrices(DEFAULT_UNIT_PRICES);
        setNguoiLapBang('Võ Hoàng Cẩm Tiên');
        setNguoiXacNhan('Huỳnh Anh Phát Thịnh');
        setTamUng(0);
        populateMonthDays(selectedMonthKey, allBatches, DEFAULT_UNIT_PRICES);
      }
    },
    [selectedMonthKey, allBatches, populateMonthDays]
  );

  const {
    saveStatus,
    lastSavedAt,
    saveError,
    flushNow,
    retrySave,
    resetSavedState,
  } = usePayrollAutoSave<XuatNSXTMSavedPayload>({
    tabKey: 'xuat_nsx_tm',
    monthKey: selectedMonthKey,
    payload: xuatNsxAutoSavePayload,
    enabled: !isLoadingFile && Boolean(selectedMonthKey),
    legacyLocalStorageReader: readLegacyXuatNSXTM,
    onHydrate: handleHydrateXuatNSXTM,
  });

  useEffect(() => {
    if (isLoadingFile || !selectedMonthKey) return;
    void saveTabPreference('xuat_nsx_tm', { monthKey: selectedMonthKey });
  }, [isLoadingFile, selectedMonthKey]);

  const handleResetToSampleMaster = async () => {
    setIsLoadingFile(true);
    try {
      const res = await fetch('/api/rice-payroll/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetMasterToSample: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể khôi phục file mẫu');
      setMasterSourceType('sample');
      setLoadedFileName(data.fileName || '');
      const loadedBatches: RiceBatch[] = data.batches || [];
      setAllBatches(loadedBatches);
      populateMonthDays(selectedMonthKey, loadedBatches, unitPrices);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Lỗi khôi phục file mẫu');
    } finally {
      setIsLoadingFile(false);
    }
  };

  const handleResetXuatNSXTMMonth = async () => {
    await resetSavedState();
    handleHydrateXuatNSXTM(null);
  };

  // ─── 4. ĐIỀU CHỈNH ĐƠN GIÁ (FORM HANDLERS) ────────────────────────────────
  const handlePriceChange = (field: keyof NSXTMUnitPrices, val: number) => {
    const safeVal = Math.max(0, isNaN(val) ? 0 : val);
    setUnitPrices((prev) => {
      const updated = { ...prev, [field]: safeVal };
      try {
        localStorage.setItem(`nsx_tm_prices_${selectedMonthKey}`, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    if (field === 'priceCoTro' || field === 'priceKhongTro') {
      setRows((prev) =>
        prev.map((r) => ({
          ...r,
          priceCoTro: field === 'priceCoTro' ? safeVal : r.priceCoTro,
          priceKhongTro: field === 'priceKhongTro' ? safeVal : r.priceKhongTro,
        }))
      );
    }
  };

  const handleResetPrices = () => {
    setUnitPrices(DEFAULT_UNIT_PRICES);
    try {
      localStorage.removeItem(`nsx_tm_prices_${selectedMonthKey}`);
    } catch {
      // ignore
    }
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        priceCoTro: DEFAULT_UNIT_PRICES.priceCoTro,
        priceKhongTro: DEFAULT_UNIT_PRICES.priceKhongTro,
      }))
    );
    showToast('Đã khôi phục đơn giá mặc định (Chụm lúa 8k, nếp 11k, vô bồn 3k, có trở 17k, ko trở 11k)!');
  };

  // ─── 5. SỬA SỐ TẤN TRỰC TIẾP TRÊN DÒNG NGÀY (FIX BUG CẢ HAI) ──────────────
  const handleTonsChange = useCallback(
    (rowId: string, field: 'coTro' | 'khongTro', valStr: string) => {
      const val = valStr === '' ? 0 : Math.max(0, Number(valStr));
      const targetRow = rows.find((r) => r.id === rowId);
      if (!targetRow) return;

      // Ưu tiên mode đã lưu trong targetRow.mode (không để bị reset khi sửa số)
      const currentMode: 'coTro' | 'khongTro' | 'caHai' =
        targetRow.mode ??
        (targetRow.tonsCoTro > 0 && targetRow.tonsKhongTro > 0
          ? 'caHai'
          : targetRow.tonsKhongTro > 0 && targetRow.tonsCoTro === 0
            ? 'khongTro'
            : targetRow.tonsCoTro > 0 && targetRow.tonsKhongTro === 0
              ? 'coTro'
              : field === 'coTro'
                ? 'coTro'
                : 'khongTro');

      let newCo = targetRow.tonsCoTro;
      let newKhong = targetRow.tonsKhongTro;

      if (currentMode === 'coTro') {
        newCo = val;
        newKhong = 0;
      } else if (currentMode === 'khongTro') {
        newKhong = val;
        newCo = 0;
      } else {
        // 'caHai': Cho phép người dùng sửa độc lập từng ô, KHÔNG BAO GIỜ xóa ô còn lại!
        if (field === 'coTro') {
          newCo = val;
        } else {
          newKhong = val;
        }
      }

      setRows((prev) =>
        prev.map((r) =>
          r.id === rowId
            ? {
              ...r,
              tonsCoTro: newCo,
              tonsKhongTro: newKhong,
              mode: currentMode,
              isManualEdited: true,
            }
            : r
        )
      );
    },
    [rows]
  );

  // Đổi chế độ xuất của 1 ngày (Có trở / Không trở / Cả hai)
  const handleSetRowMode = (
    rowId: string,
    mode: 'coTro' | 'khongTro' | 'caHai',
    date: string
  ) => {
    const dayBatches = monthBatches.filter(
      (b) => (b.dischargeDate || b.dryDate || b.weighDate) === date
    );
    const totalTons = dayBatches.reduce(
      (s, b) => s + (b.roundedTons || roundRiceTons(b.dryWeightKg)),
      0
    );

    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        if (mode === 'coTro') {
          const curTons = r.tonsCoTro + r.tonsKhongTro || totalTons;
          return { ...r, mode: 'coTro', tonsCoTro: curTons, tonsKhongTro: 0, isManualEdited: true };
        } else if (mode === 'khongTro') {
          const curTons = r.tonsCoTro + r.tonsKhongTro || totalTons;
          return { ...r, mode: 'khongTro', tonsCoTro: 0, tonsKhongTro: curTons, isManualEdited: true };
        } else {
          // 'caHai': nếu cả 2 đang = 0 thì lấy theo phân loại thực tế
          let co = r.tonsCoTro;
          let khong = r.tonsKhongTro;
          if (co === 0 && khong === 0) {
            dayBatches.forEach((b) => {
              const t = b.roundedTons || roundRiceTons(b.dryWeightKg);
              if (isJaponica(b.riceType)) co += t;
              else khong += t;
            });
            if (co === 0 && khong === 0) {
              co = Math.round(totalTons / 2);
              khong = Math.max(0, totalTons - co);
            }
          }
          return { ...r, mode: 'caHai', tonsCoTro: co, tonsKhongTro: khong, isManualEdited: true };
        }
      })
    );
  };

  // Thêm một dòng ngày mới
  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      { ...newDayRow(`01/${selectedMonthKey}`, unitPrices), isManualEdited: true },
    ]);
  };

  // Xóa một dòng ngày
  const handleDeleteRow = (rowId: string) => {
    if (rows.length <= 1) {
      alert('Phải giữ lại ít nhất 1 dòng ngày');
      return;
    }
    const target = rows.find((r) => r.id === rowId);
    if (target?.date) {
      setDeletedDates((prev) => (prev.includes(target.date) ? prev : [...prev, target.date]));
    }
    setRows((prev) => prev.filter((r) => r.id !== rowId));
  };

  // ─── 6. BẬT/TẮT CÓ TRỞ CHO TỪNG MẺ Ở TAB 2 ─────────────────────────────────
  const handleBatchToggleCoTro = (batchId: string, currentIsCo: boolean) => {
    const nextIsCo = !currentIsCo;
    setBatchOverrides((prev) => ({
      ...prev,
      [batchId]: {
        isCoTro: nextIsCo,
        tons: prev[batchId]?.tons,
      },
    }));
  };

  const handleBatchTonsChange = (batchId: string, tonsVal: number) => {
    const safeTons = Math.max(0, tonsVal);
    setBatchOverrides((prev) => ({
      ...prev,
      [batchId]: {
        isCoTro: prev[batchId]?.isCoTro ?? false,
        tons: safeTons,
      },
    }));
  };

  // Tự động gán toàn bộ mẻ theo giống lúa (Japonica có trở, Nếp/Lúa khác không trở)
  const handleAutoClassifyByRiceType = () => {
    if (
      !window.confirm(
        'Tự động phân loại lại toàn bộ mẻ tháng này theo giống lúa và cập nhật lại bảng ngày?'
      )
    ) {
      return;
    }
    const next: Record<string, { isCoTro: boolean; tons?: number }> = {};
    monthBatches.forEach((b) => {
      next[b.id] = {
        isCoTro: isJaponica(b.riceType),
        tons: batchOverrides[b.id]?.tons ?? (b.roundedTons || roundRiceTons(b.dryWeightKg)),
      };
    });
    setBatchOverrides(next);
    populateMonthDays(selectedMonthKey, allBatches, unitPrices);
    showToast('Đã tự động gán toàn bộ mẻ theo giống lúa chuẩn!');
  };

  // ─── 7. CHUYỂN ĐỔI MẺ TRONG THÁNG THÀNH XuatNSXTMEntry ĐẦY ĐỦ ─────────────
  const fullMonthEntries: XuatNSXTMEntry[] = useMemo(() => {
    return monthBatches.map((b) => {
      const ov = batchOverrides[b.id];
      return batchToXuatNSXTMEntry(b, ov, unitPrices);
    });
  }, [monthBatches, batchOverrides, unitPrices]);

  // ─── 8. TÍNH BẢNG TỔNG HỢP KPI KHỚP SHEET 2 (THEO ĐƠN GIÁ ĐIỀU CHỈNH) ─────
  const summary: XuatNSXTMSummary = useMemo(() => {
    let totalTonsCo = 0;
    let totalTonsKhong = 0;

    rows.forEach((r) => {
      totalTonsCo += r.tonsCoTro || 0;
      totalTonsKhong += r.tonsKhongTro || 0;
    });

    let tonsChumLua = 0;
    let tonsChumNep = 0;
    const tonsVoBon = totalTonsCo + totalTonsKhong;

    if (fullMonthEntries.length > 0) {
      fullMonthEntries.forEach((e) => {
        if (isNep(e.loaiLua)) {
          tonsChumNep += e.soLuongTan;
        } else {
          tonsChumLua += e.soLuongTan;
        }
      });
      const batchTotal = fullMonthEntries.reduce((s, e) => s + e.soLuongTan, 0);
      if (batchTotal > 0 && tonsVoBon > 0 && tonsVoBon !== batchTotal) {
        const ratio = tonsVoBon / batchTotal;
        tonsChumLua = Math.round(tonsChumLua * ratio);
        tonsChumNep = Math.max(0, tonsVoBon - tonsChumLua);
      }
    } else {
      tonsChumLua = totalTonsCo;
      tonsChumNep = totalTonsKhong;
    }

    const thanhTienCoTro = totalTonsCo * unitPrices.priceCoTro;
    const thanhTienKhongTro = totalTonsKhong * unitPrices.priceKhongTro;
    const thanhTienChumLua = tonsChumLua * unitPrices.priceChumLua;
    const thanhTienChumNep = tonsChumNep * unitPrices.priceChumNep;
    const thanhTienVoBon = tonsVoBon * unitPrices.priceVoBon;

    const tongCong =
      thanhTienCoTro + thanhTienKhongTro + thanhTienChumLua + thanhTienChumNep + thanhTienVoBon;
    const conLai = tongCong - tamUng;

    const totalKg = fullMonthEntries.reduce((s, e) => s + (e.canNhapSayKg || 0), 0);

    return {
      monthKey: selectedMonthKey,
      totalRows: fullMonthEntries.length,
      totalKg,
      totalTons: tonsVoBon,
      tonsCoTro: totalTonsCo,
      priceCoTro: unitPrices.priceCoTro,
      thanhTienCoTro,
      tonsKhongTro: totalTonsKhong,
      priceKhongTro: unitPrices.priceKhongTro,
      thanhTienKhongTro,
      tonsChumLua,
      priceChumLua: unitPrices.priceChumLua,
      thanhTienChumLua,
      tonsChumNep,
      priceChumNep: unitPrices.priceChumNep,
      thanhTienChumNep,
      tonsVoBon,
      priceVoBon: unitPrices.priceVoBon,
      thanhTienVoBon,
      tongCong,
      tamUng,
      conLai,
    };
  }, [rows, fullMonthEntries, selectedMonthKey, unitPrices, tamUng]);

  // ─── 8B. ĐỒNG BỘ MẺ XUẤT EXCEL THEO SỔ TAY NGÀY (rows) ──────────────────
  const exportEntries: XuatNSXTMEntry[] = useMemo(() => {
    const recalc = (
      base: XuatNSXTMEntry,
      tons: number,
      isCoTro: boolean,
      suffix = ''
    ): XuatNSXTMEntry => {
      const donGiaCoTro = isCoTro ? unitPrices.priceCoTro : 0;
      const donGiaKhongTro = isCoTro ? 0 : unitPrices.priceKhongTro;
      const isNepRow = base.donGiaChumNep > 0 || isNep(base.loaiLua);
      const donGiaChumLua = isNepRow ? 0 : unitPrices.priceChumLua;
      const donGiaChumNep = isNepRow ? unitPrices.priceChumNep : 0;
      const donGiaVoBon = unitPrices.priceVoBon;

      const thanhTienCoTro = tons * donGiaCoTro;
      const thanhTienKhongTro = tons * donGiaKhongTro;
      const thanhTienChum = tons * (donGiaChumLua || donGiaChumNep);
      const thanhTienVoBon = tons * donGiaVoBon;

      return {
        ...base,
        id: suffix ? `${base.id}-${suffix}` : base.id,
        soLuongTan: tons,
        donGiaCoTro,
        thanhTienCoTro,
        donGiaKhongTro,
        thanhTienKhongTro,
        donGiaChumLua,
        donGiaChumNep,
        thanhTienChum,
        donGiaVoBon,
        thanhTienVoBon,
        tongThanhTien: thanhTienCoTro + thanhTienKhongTro + thanhTienChum + thanhTienVoBon,
      };
    };

    const entriesByDate = new Map<string, XuatNSXTMEntry[]>();
    fullMonthEntries.forEach((e) => {
      const d = (e.ngayXuongLuaKho || e.ngayNhapSay || e.ngayCan || '').trim();
      const list = entriesByDate.get(d) || [];
      list.push(e);
      entriesByDate.set(d, list);
    });

    const result: XuatNSXTMEntry[] = [];

    rows.forEach((r) => {
      const dateKey = (r.date || '').trim();
      const targetCo = Math.max(0, r.tonsCoTro || 0);
      const targetKhong = Math.max(0, r.tonsKhongTro || 0);
      const targetTotal = targetCo + targetKhong;
      const dayList = entriesByDate.get(dateKey) || [];

      if (dayList.length === 0) {
        const makeSynthetic = (tons: number, isCoTro: boolean, suffix: string): XuatNSXTMEntry =>
          recalc(
            {
              id: `manual-${r.id}`,
              soHD: '',
              ngayCan: dateKey,
              nhanVienThuMua: '',
              khachHang: 'Nhập tay theo ngày',
              loaiLua: 'Lúa',
              ngayNhapSay: dateKey,
              diaDiemSay: 'NSX TM',
              canNhapSayKg: tons * 1000,
              ngayXuongLuaKho: dateKey,
              phuongTienChoLuaKho: 'VÔ BỒN',
              soLuongTan: tons,
              donGiaCoTro: 0,
              thanhTienCoTro: 0,
              donGiaKhongTro: 0,
              thanhTienKhongTro: 0,
              donGiaChumLua: unitPrices.priceChumLua,
              donGiaChumNep: 0,
              thanhTienChum: 0,
              donGiaVoBon: unitPrices.priceVoBon,
              thanhTienVoBon: 0,
              tongThanhTien: 0,
            },
            tons,
            isCoTro,
            suffix
          );
        if (targetCo > 0) result.push(makeSynthetic(targetCo, true, 'co'));
        if (targetKhong > 0) result.push(makeSynthetic(targetKhong, false, 'khong'));
        return;
      }

      // Điều chỉnh số tấn các mẻ trong ngày cho khớp đúng targetTotal của Sổ tay ngày
      const currentTotal = dayList.reduce((s, e) => s + (e.soLuongTan || 0), 0);
      let adjustedTons: number[];
      if (currentTotal === targetTotal) {
        adjustedTons = dayList.map((e) => e.soLuongTan || 0);
      } else if (targetTotal === 0) {
        adjustedTons = dayList.map(() => 0);
      } else if (currentTotal === 0) {
        adjustedTons = dayList.map((_, idx) => (idx === 0 ? targetTotal : 0));
      } else {
        adjustedTons = dayList.map((e) =>
          Math.max(0, Math.round(((e.soLuongTan || 0) * targetTotal) / currentTotal))
        );
        const scaledSum = adjustedTons.reduce((s, t) => s + t, 0);
        const diff = targetTotal - scaledSum;
        if (diff !== 0) {
          const lastIdx = adjustedTons.length - 1;
          adjustedTons[lastIdx] = Math.max(0, adjustedTons[lastIdx] + diff);
        }
      }

      // Phân bổ Có trở / Không trở theo đúng targetCo & targetKhong của ngày
      if (targetKhong === 0) {
        dayList.forEach((e, idx) => result.push(recalc(e, adjustedTons[idx], true)));
      } else if (targetCo === 0) {
        dayList.forEach((e, idx) => result.push(recalc(e, adjustedTons[idx], false)));
      } else {
        let remCo = targetCo;
        dayList.forEach((e, idx) => {
          const t = adjustedTons[idx];
          if (t <= 0) {
            result.push(recalc(e, 0, false));
          } else if (remCo >= t) {
            result.push(recalc(e, t, true));
            remCo -= t;
          } else if (remCo > 0) {
            result.push(recalc(e, remCo, true, 'co'));
            result.push(recalc(e, t - remCo, false, 'khong'));
            remCo = 0;
          } else {
            result.push(recalc(e, t, false));
          }
        });
      }
    });

    return result;
  }, [fullMonthEntries, rows, unitPrices]);

  // ─── 9. XUẤT FILE EXCEL CHUẨN 2 SHEET ĐÚNG 19 CỘT THEO ẢNH ────────────────
  const handleExportExcel = async () => {
    if (exportEntries.length === 0) {
      alert(`Không có mẻ lúa NSX TM nào trong tháng ${selectedMonthKey} để xuất file`);
      return;
    }

    setIsExporting(true);
    setExportError(null);

    const payload: XuatNSXTMExportPayload = {
      monthKey: selectedMonthKey,
      entries: exportEntries,
      summary,
      nguoiLapBang,
      nguoiXacNhan,
      tamUng,
      unitPrices,
    };

    try {
      await flushNow();
      const res = await fetch('/api/rice-payroll/xuat-nsx-tm-export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Lỗi khi tạo file Excel');
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const [m, y] = selectedMonthKey.split('/');
      const downloadFileName = `LUONG_DOI_NAM-XUAT_NSX_DTM_T${m.padStart(2, '0')}_${y}.xlsx`;
      a.download = downloadFileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      void recordPayrollExportHistory({
        tabKey: 'xuat_nsx_tm',
        monthKey: selectedMonthKey,
        facilityKey: 'NSX_TM',
        fileName: downloadFileName,
        sourceFileName: loadedFileName,
        summary: {
          totalBatches: exportEntries.length,
          totalTons: summary.totalTons,
          totalAmount: summary.tongCong,
          rowCount: rows.length,
        },
        stateSnapshot: xuatNsxAutoSavePayload,
        exportPayload: payload,
      });

      showToast(`Đã xuất file Excel Tháng ${selectedMonthKey} (19 cột chuẩn) thành công!`);
    } catch (err: unknown) {
      console.error(err);
      setExportError((err as Error).message || 'Lỗi xuất file Excel');
    } finally {
      setIsExporting(false);
    }
  };

  // ─── 10. TẢI FILE EXCEL MỚI LÊN (TRỘN AN TOÀN, KHÔNG MẤT DỮ LIỆU ĐÃ SỬA) ──
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsLoadingFile(true);
    setFileError('');

    const curMonth = selectedMonthKeyRef.current;
    if (curMonth && rowsRef.current.length > 0) {
      await recordPayrollSnapshot({
        tabKey: 'xuat_nsx_tm',
        monthKey: curMonth,
        facilityKey: 'NSX_TM',
        sourceFileName: loadedFileNameRef.current,
        entryType: 'pre_upload_backup',
        summary: {
          totalBatches: monthBatches.length,
          totalTons: summary.totalTons,
          totalAmount: summary.tongCong,
          rowCount: rowsRef.current.length,
        },
        stateSnapshot: autoSavePayloadRef.current,
      });
    }

    const formData = new FormData();
    formData.append('file', file);
    const protectedKeys = Array.from(
      collectProtectedBatchKeys(allBatchesRef.current, batchOverridesRef.current)
    );
    if (protectedKeys.length > 0) {
      formData.append('protectedKeys', JSON.stringify(protectedKeys));
    }

    try {
      const res = await fetch('/api/rice-payroll/parse', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Lỗi khi phân tích file');
      }

      const loadedBatches: RiceBatch[] = data.batches || [];
      setMasterSourceType(data.source === 'db' ? 'db' : 'sample');
      setLoadedFileName(data.fileName || file.name);
      setAllBatches(loadedBatches);
      setBatchOverrides((prev) => migrateBatchKeyedMap(prev, loadedBatches));

      const tmMonths = getSortedMonthKeysFromDates(
        loadedBatches
          .filter((b) => isNSXTM(b.dryFacility) && (b.dischargeDate || b.dryDate || b.weighDate))
          .map((b) => b.dischargeDate || b.dryDate || b.weighDate)
      );

      const targetMonth = curMonth || tmMonths[0] || '10/2026';
      if (!curMonth && targetMonth !== selectedMonthKeyRef.current) {
        setSelectedMonthKey(targetMonth);
      } else {
        const hasMonthDataInExcel = loadedBatches.some(
          (b) =>
            isNSXTM(b.dryFacility) &&
            getMonthKeyFromDate(b.dischargeDate || b.dryDate || b.weighDate) === targetMonth
        );
        const defaultRows = buildDefaultMonthRows(targetMonth, loadedBatches, unitPricesRef.current);
        const merged = mergeDayRowsFromBatches({
          prevRows: rowsRef.current,
          defaultRows,
          hasMonthDataInExcel,
          deletedDates: deletedDatesRef.current,
          defaultPriceCoTro: unitPricesRef.current.priceCoTro,
          defaultPriceKhongTro: unitPricesRef.current.priceKhongTro,
        });
        rowsRef.current = merged.rows;
        setRows(merged.rows);
        showToast(
          hasMonthDataInExcel
            ? `Đã trộn file ${file.name}: +${merged.addedCount} ngày mới, cập nhật ${merged.updatedCount} ngày, giữ nguyên ${merged.preservedEditedCount} ngày đã chỉnh!`
            : `Đã nạp ${file.name} (giữ nguyên tháng ${targetMonth} đã lưu và lưu bản dự phòng).`
        );
      }
    } catch (err: unknown) {
      console.error(err);
      setFileError((err as Error).message || 'Lỗi đọc file Excel');
    } finally {
      setIsLoadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6 pb-24">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-50 flex items-center gap-3 rounded-2xl bg-slate-900/95 px-5 py-3 text-sm font-semibold text-white shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-top-3 border border-white/10">
          <span className="text-emerald-400 text-lg">✅</span>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ─── Hero Header & Công Cụ ─────────────────────────────────────────── */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-xl bg-amber-500/10 p-2 text-2xl text-amber-700">🚛</span>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
                Xuống Lúa / Xuất Lúa NSX TM (Đội Nam)
              </h1>
              <span className="rounded-full bg-amber-100 px-3 py-0.5 text-xs font-black text-amber-800 border border-amber-300">
                NSX TM • ĐỘI NAM
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 max-w-3xl">
              Hệ thống theo dõi chi tiết từng mẻ xuống lúa khô, phân loại tự động <strong>Japonica</strong>,{' '}
              <strong>Nếp / Lúa thường</strong>, <strong>Chụm lò</strong> và <strong>Vô bồn</strong>{' '}
              khớp 100% biểu mẫu công ty, tính được mọi tháng trong năm.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <PayrollSaveStatusBadge
              status={saveStatus}
              lastSavedAt={lastSavedAt}
              error={saveError}
              onRetry={retrySave}
              onReset={selectedMonthKey ? handleResetXuatNSXTMMonth : undefined}
              tabKey="xuat_nsx_tm"
              monthKey={selectedMonthKey}
              sourceType={masterSourceType}
              sourceFileName={loadedFileName}
              onResetToSampleMaster={handleResetToSampleMaster}
              onSaveVersion={async (note) => {
                await flushNow();
                const res = await recordPayrollSnapshot({
                  tabKey: 'xuat_nsx_tm',
                  monthKey: selectedMonthKey,
                  facilityKey: 'NSX_TM',
                  sourceFileName: loadedFileName,
                  entryType: 'manual_snapshot',
                  note,
                  summary: {
                    totalBatches: fullMonthEntries.length,
                    totalTons: summary.totalTons,
                    totalAmount: summary.tongCong,
                    rowCount: rows.length,
                  },
                  stateSnapshot: xuatNsxAutoSavePayload,
                });
                return res !== 'error';
              }}
              onRestoreSnapshot={(snap, rec) => {
                if (rec.monthKey) setSelectedMonthKey(rec.monthKey);
                handleHydrateXuatNSXTM((snap as XuatNSXTMSavedPayload) || null);
              }}
              onRedownloadExport={async (payload, rec) => {
                await redownloadExcelPost('/api/rice-payroll/xuat-nsx-tm-export', payload, rec.fileName);
              }}
            />
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept=".xlsx,.xls"
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isLoadingFile}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 transition active:scale-95 cursor-pointer disabled:opacity-50"
            >
              <span>📁</span>
              <span>{isLoadingFile ? 'Đang đọc...' : 'Tải File Excel Mới'}</span>
            </button>

            <button
              type="button"
              onClick={handleAutoClassifyByRiceType}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 transition active:scale-95 cursor-pointer"
              title="Tự động phân loại mẻ theo giống lúa: Japonica -> Có trở, Nếp/Khác -> Không trở"
            >
              <span>⚡</span>
              <span>Tự Động Tính Theo File Lúa</span>
            </button>

            <button
              type="button"
              onClick={() => setShowConfigModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition active:scale-95 cursor-pointer"
            >
              <span>⚙️</span>
              <span>Chữ Ký &amp; Tạm Ứng</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={isExporting || fullMonthEntries.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-bold text-white shadow-md hover:from-emerald-700 hover:to-teal-700 transition active:scale-95 cursor-pointer disabled:opacity-50"
            >
              <span>📥</span>
              <span>{isExporting ? 'Đang xuất...' : `Xuất File Excel T${selectedMonthKey}`}</span>
            </button>
          </div>
        </div>

        {/* Nguồn file & Thanh chọn tháng */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-700">File nguồn:</span>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700 border border-slate-200">
              {loadedFileName || 'Đang tải file mẫu...'}
            </span>
            <span className="text-slate-400">
              • Tổng cộng: {allBatches.length} mẻ • NSX TM: {monthBatches.length} mẻ trong tháng {selectedMonthKey}
            </span>
          </div>

          {/* Month Selector Dropdown */}
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-700">Chọn Tháng:</span>
            <select
              value={selectedMonthKey}
              onChange={(e) => handleSelectMonth(e.target.value)}
              className="rounded-xl border-2 border-amber-500 bg-amber-50/60 px-3 py-1.5 text-xs font-extrabold text-amber-900 focus:outline-hidden cursor-pointer"
            >
              {availableMonths.map((m) => {
                const count = allBatches.filter(
                  (b) =>
                    isNSXTM(b.dryFacility) &&
                    getMonthKeyFromDate(b.dischargeDate || b.dryDate || b.weighDate) === m
                ).length;
                return (
                  <option key={m} value={m}>
                    Tháng {m} ({count} mẻ)
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {fileError && (
          <div className="mt-3 rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-700 border border-rose-200">
            ⚠️ {fileError}
          </div>
        )}
        {exportError && (
          <div className="mt-3 rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-700 border border-rose-200">
            ⚠️ {exportError}
          </div>
        )}
      </div>

      {/* ─── FORM ĐIỀU CHỈNH ĐƠN GIÁ (CHỤM LÒ, VÔ BỒN & XUẤT LÚA) ───────────── */}
      <div className="rounded-3xl border border-amber-200/90 bg-gradient-to-r from-amber-50/70 via-orange-50/40 to-amber-50/70 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-amber-200/80">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-500 text-white shadow-xs text-lg">
              💰
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-extrabold text-amber-950">
                  Form Điều Chỉnh Đơn Giá (Chụm Lò, Vô Bồn &amp; Xuất Lúa)
                </h3>
                <span className="rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[10px] font-black text-amber-900">
                  Tháng {selectedMonthKey}
                </span>
              </div>
              <p className="text-[11px] text-amber-800 font-medium">
                Sửa trực tiếp các đơn giá bên dưới để tính lại lương tức thì và tự động áp dụng vào cả 2 sheet khi xuất Excel
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetPrices}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100/70 transition cursor-pointer shadow-2xs active:scale-95"
              title="Khôi phục lại toàn bộ đơn giá mặc định chuẩn"
            >
              <span>↺</span>
              <span>Khôi phục mặc định</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPriceCard((prev) => !prev)}
              className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100/70 transition cursor-pointer shadow-2xs"
            >
              {showPriceCard ? 'Thu gọn ▲' : 'Mở rộng ▼'}
            </button>
          </div>
        </div>

        {showPriceCard && (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 animate-in fade-in duration-200">
            {/* 1. Chụm lò lúa */}
            <div className="rounded-2xl border border-rose-200 bg-white p-3.5 shadow-2xs hover:shadow-xs transition">
              <div className="flex items-center justify-between">
                <label className="text-xs font-extrabold text-rose-900 flex items-center gap-1.5">
                  <span>🔥</span>
                  <span>Chụm Lò Lúa</span>
                </label>
                <span className="text-[10px] rounded-md bg-rose-100 px-1.5 py-0.5 font-bold text-rose-700">
                  Lúa thường
                </span>
              </div>
              <div className="mt-2.5 flex items-center gap-1">
                <input
                  type="number"
                  step="500"
                  min="0"
                  value={unitPrices.priceChumLua}
                  onChange={(e) => handlePriceChange('priceChumLua', Number(e.target.value))}
                  className="w-full rounded-xl border border-rose-300 bg-rose-50/30 px-3 py-1.5 text-sm font-black text-rose-900 text-right focus:border-rose-500 focus:bg-white focus:outline-hidden"
                />
                <span className="text-xs font-bold text-slate-500 shrink-0">đ/tấn</span>
              </div>
              <p className="mt-1.5 text-[10px] text-slate-500">Mặc định: 8.000 đ/tấn (Lúa)</p>
            </div>

            {/* 2. Chụm lò nếp */}
            <div className="rounded-2xl border border-rose-200 bg-white p-3.5 shadow-2xs hover:shadow-xs transition">
              <div className="flex items-center justify-between">
                <label className="text-xs font-extrabold text-rose-900 flex items-center gap-1.5">
                  <span>🔥</span>
                  <span>Chụm Lò Nếp</span>
                </label>
                <span className="text-[10px] rounded-md bg-rose-100 px-1.5 py-0.5 font-bold text-rose-700">
                  Nếp / CPC
                </span>
              </div>
              <div className="mt-2.5 flex items-center gap-1">
                <input
                  type="number"
                  step="500"
                  min="0"
                  value={unitPrices.priceChumNep}
                  onChange={(e) => handlePriceChange('priceChumNep', Number(e.target.value))}
                  className="w-full rounded-xl border border-rose-300 bg-rose-50/30 px-3 py-1.5 text-sm font-black text-rose-900 text-right focus:border-rose-500 focus:bg-white focus:outline-hidden"
                />
                <span className="text-xs font-bold text-slate-500 shrink-0">đ/tấn</span>
              </div>
              <p className="mt-1.5 text-[10px] text-slate-500">Mặc định: 11.000 đ/tấn (Nếp)</p>
            </div>

            {/* 3. Vô bồn */}
            <div className="rounded-2xl border border-purple-200 bg-white p-3.5 shadow-2xs hover:shadow-xs transition">
              <div className="flex items-center justify-between">
                <label className="text-xs font-extrabold text-purple-900 flex items-center gap-1.5">
                  <span>🏗️</span>
                  <span>Đơn Giá Vô Bồn</span>
                </label>
                <span className="text-[10px] rounded-md bg-purple-100 px-1.5 py-0.5 font-bold text-purple-700">
                  Xuống bồn
                </span>
              </div>
              <div className="mt-2.5 flex items-center gap-1">
                <input
                  type="number"
                  step="500"
                  min="0"
                  value={unitPrices.priceVoBon}
                  onChange={(e) => handlePriceChange('priceVoBon', Number(e.target.value))}
                  className="w-full rounded-xl border border-purple-300 bg-purple-50/30 px-3 py-1.5 text-sm font-black text-purple-900 text-right focus:border-purple-500 focus:bg-white focus:outline-hidden"
                />
                <span className="text-xs font-bold text-slate-500 shrink-0">đ/tấn</span>
              </div>
              <p className="mt-1.5 text-[10px] text-slate-500">Mặc định: 3.000 đ/tấn</p>
            </div>

            {/* 4. Xuất Có trở */}
            <div className="rounded-2xl border border-blue-200 bg-white p-3.5 shadow-2xs hover:shadow-xs transition">
              <div className="flex items-center justify-between">
                <label className="text-xs font-extrabold text-blue-900 flex items-center gap-1.5">
                  <span>🌾</span>
                  <span>Xuất Có Trở</span>
                </label>
                <span className="text-[10px] rounded-md bg-blue-100 px-1.5 py-0.5 font-bold text-blue-700">
                  Japonica
                </span>
              </div>
              <div className="mt-2.5 flex items-center gap-1">
                <input
                  type="number"
                  step="500"
                  min="0"
                  value={unitPrices.priceCoTro}
                  onChange={(e) => handlePriceChange('priceCoTro', Number(e.target.value))}
                  className="w-full rounded-xl border border-blue-300 bg-blue-50/30 px-3 py-1.5 text-sm font-black text-blue-900 text-right focus:border-blue-500 focus:bg-white focus:outline-hidden"
                />
                <span className="text-xs font-bold text-slate-500 shrink-0">đ/tấn</span>
              </div>
              <p className="mt-1.5 text-[10px] text-slate-500">Mặc định: 17.000 đ/tấn</p>
            </div>

            {/* 5. Xuất Không trở */}
            <div className="rounded-2xl border border-amber-200 bg-white p-3.5 shadow-2xs hover:shadow-xs transition">
              <div className="flex items-center justify-between">
                <label className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                  <span>🌾</span>
                  <span>Xuất Không Trở</span>
                </label>
                <span className="text-[10px] rounded-md bg-amber-100 px-1.5 py-0.5 font-bold text-amber-700">
                  Nếp / Khác
                </span>
              </div>
              <div className="mt-2.5 flex items-center gap-1">
                <input
                  type="number"
                  step="500"
                  min="0"
                  value={unitPrices.priceKhongTro}
                  onChange={(e) => handlePriceChange('priceKhongTro', Number(e.target.value))}
                  className="w-full rounded-xl border border-amber-300 bg-amber-50/30 px-3 py-1.5 text-sm font-black text-amber-900 text-right focus:border-amber-500 focus:bg-white focus:outline-hidden"
                />
                <span className="text-xs font-bold text-slate-500 shrink-0">đ/tấn</span>
              </div>
              <p className="mt-1.5 text-[10px] text-slate-500">Mặc định: 11.000 đ/tấn</p>
            </div>
          </div>
        )}
      </div>

      {/* ─── BẢNG TỔNG HỢP KPI (KHỚP SHEET 2 CHI LƯƠNG ĐỘI NAM) ───────────── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {/* Card 1: Tổng tấn */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Tổng Tấn Xuống
          </div>
          <div className="mt-1 text-2xl font-black text-slate-900">
            {formatVND(summary.totalTons)} <span className="text-xs font-bold text-slate-500">tấn</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {formatVND(summary.totalKg)} kg • {summary.totalRows} mẻ
          </div>
        </div>

        {/* Card 2: Xuất có trở (Japonica) */}
        <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 shadow-2xs">
          <div className="text-[11px] font-bold text-blue-700 uppercase tracking-wider">
            Xuất Có Trở ({formatVND(unitPrices.priceCoTro)}đ)
          </div>
          <div className="mt-1 text-2xl font-black text-blue-900">
            {formatVND(summary.tonsCoTro)} <span className="text-xs font-bold text-blue-700">tấn</span>
          </div>
          <div className="mt-1 text-xs font-bold text-blue-700">
            = {formatVND(summary.thanhTienCoTro)} đ
          </div>
        </div>

        {/* Card 3: Xuất không trở (Nếp / Lúa khác) */}
        <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 shadow-2xs">
          <div className="text-[11px] font-bold text-amber-800 uppercase tracking-wider">
            Xuất K.Trở ({formatVND(unitPrices.priceKhongTro)}đ)
          </div>
          <div className="mt-1 text-2xl font-black text-amber-900">
            {formatVND(summary.tonsKhongTro)} <span className="text-xs font-bold text-amber-800">tấn</span>
          </div>
          <div className="mt-1 text-xs font-bold text-amber-800">
            = {formatVND(summary.thanhTienKhongTro)} đ
          </div>
        </div>

        {/* Card 4: Chụm lò (Lúa & Nếp) */}
        <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4 shadow-2xs">
          <div className="text-[11px] font-bold text-rose-800 uppercase tracking-wider">
            Chụm Lò ({formatVND(unitPrices.priceChumLua)}đ &amp; {formatVND(unitPrices.priceChumNep)}đ)
          </div>
          <div className="mt-1 text-lg font-black text-rose-900">
            {formatVND(summary.tonsChumLua)}t <span className="text-xs font-semibold text-rose-600">(Lúa)</span> + {formatVND(summary.tonsChumNep)}t <span className="text-xs font-semibold text-rose-600">(Nếp)</span>
          </div>
          <div className="mt-1 text-xs font-bold text-rose-800">
            = {formatVND(summary.thanhTienChumLua + summary.thanhTienChumNep)} đ
          </div>
        </div>

        {/* Card 5: Vô bồn */}
        <div className="rounded-2xl border border-purple-200 bg-purple-50/50 p-4 shadow-2xs">
          <div className="text-[11px] font-bold text-purple-800 uppercase tracking-wider">
            Vô Bồn ({formatVND(unitPrices.priceVoBon)}đ)
          </div>
          <div className="mt-1 text-2xl font-black text-purple-900">
            {formatVND(summary.tonsVoBon)} <span className="text-xs font-bold text-purple-800">tấn</span>
          </div>
          <div className="mt-1 text-xs font-bold text-purple-800">
            = {formatVND(summary.thanhTienVoBon)} đ
          </div>
        </div>

        {/* Card 6: Tổng cộng tiền lương (Hero) */}
        <div className="rounded-2xl border-2 border-emerald-500 bg-gradient-to-br from-emerald-50 to-teal-50 p-4 shadow-md">
          <div className="text-[11px] font-black text-emerald-800 uppercase tracking-wider flex items-center justify-between">
            <span>TỔNG CỘNG LƯƠNG</span>
            {tamUng > 0 && <span className="text-rose-600 text-[10px]">Đã ứng {formatVND(tamUng)}</span>}
          </div>
          <div className="mt-1 text-2xl font-black text-emerald-900">
            {formatVND(summary.tongCong)} <span className="text-xs font-bold text-emerald-700">đ</span>
          </div>
          <div className="mt-1 text-xs font-bold text-emerald-800 flex items-center justify-between">
            <span>Còn lại:</span>
            <span className="text-sm font-extrabold text-emerald-950 underline">{formatVND(summary.conLai)} đ</span>
          </div>
        </div>
      </div>

      {/* ─── 2 TABS CHUYỂN ĐỔI CHẾ ĐỘ XEM ─────────────────────────────────── */}
      <div className="flex items-center gap-2 rounded-2xl bg-slate-200/70 p-1.5 w-fit border border-slate-300">
        <button
          type="button"
          onClick={() => setActiveTab('notebook')}
          className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-all cursor-pointer ${activeTab === 'notebook'
            ? 'bg-white text-amber-900 shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
            }`}
        >
          <span>📝</span>
          <span>Bảng Lương Ngày • Đội Nam ({rows.length} ngày)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('batches')}
          className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-all cursor-pointer ${activeTab === 'batches'
            ? 'bg-white text-blue-900 shadow-xs'
            : 'text-slate-600 hover:text-slate-900'
            }`}
        >
          <span>🌾</span>
          <span>Chi Tiết Mẻ Lúa Từ File ({monthBatches.length} mẻ • NSX TM)</span>
        </button>
      </div>

      {/* ─── TAB 1: BẢNG LƯƠNG THEO NGÀY (SỔ TAY ĐỘI NAM) ──────────────────── */}
      {activeTab === 'notebook' && (
        <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                📝 Sổ Tay Lương Theo Ngày • Đội Nam (Tháng {selectedMonthKey})
              </h2>
              <p className="text-xs text-slate-500">
                Có thể chọn nhanh Có trở, Không trở hoặc nhập cả 2 số lượng độc lập không bị xóa số.
              </p>
            </div>

            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-amber-400 bg-amber-50 px-3.5 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 transition cursor-pointer"
            >
              <span>➕</span>
              <span>Thêm Ngày Xuống Lúa</span>
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/80 text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  <th className="py-2.5 px-3 text-center w-12">STT</th>
                  <th className="py-2.5 px-3">Ngày Xuống Lúa</th>
                  <th className="py-2.5 px-3 text-center">Số Mẻ &amp; Tấn Gốc</th>
                  <th className="py-2.5 px-3 text-center w-64">Chế Độ Xuất</th>
                  <th className="py-2.5 px-3 text-center bg-amber-50/60 text-amber-900 border-x border-amber-200/60">
                    Tấn Có Trở ({formatVND(unitPrices.priceCoTro)}đ)
                  </th>
                  <th className="py-2.5 px-3 text-center bg-indigo-50/60 text-indigo-900 border-x border-indigo-200/60">
                    Tấn K.Trở ({formatVND(unitPrices.priceKhongTro)}đ)
                  </th>
                  <th className="py-2.5 px-3 text-right bg-amber-50/60 text-amber-950 border-l border-amber-200/60 whitespace-nowrap">
                    Tiền Có Trở
                  </th>
                  <th className="py-2.5 px-3 text-right bg-indigo-50/60 text-indigo-950 border-r border-indigo-200/60 whitespace-nowrap">
                    Tiền K.Trở
                  </th>
                  <th className="py-2.5 px-3 text-right text-rose-900">Chụm Lò</th>
                  <th className="py-2.5 px-3 text-right text-purple-900">Vô Bồn</th>
                  <th className="py-2.5 px-3 text-right font-black text-slate-900 bg-slate-100">Tổng Ngày</th>
                  <th className="py-2.5 px-3 text-center w-24">Chi Tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-12 text-center text-slate-400">
                      Không có ngày nào trong tháng này.
                    </td>
                  </tr>
                ) : (
                  rows.map((row, idx) => {
                    const dayBatches = monthBatches.filter(
                      (b) => (b.dischargeDate || b.dryDate || b.weighDate) === row.date
                    );
                    const originalTons = dayBatches.reduce(
                      (s, b) => s + (b.roundedTons || roundRiceTons(b.dryWeightKg)),
                      0
                    );

                    const rowMode =
                      row.mode ??
                      (row.tonsCoTro > 0 && row.tonsKhongTro > 0
                        ? 'caHai'
                        : row.tonsKhongTro > 0 && row.tonsCoTro === 0
                          ? 'khongTro'
                          : 'coTro');

                    const tienXuat =
                      row.tonsCoTro * unitPrices.priceCoTro + row.tonsKhongTro * unitPrices.priceKhongTro;

                    // Tính Chụm lò ngày
                    let dayChumLua = 0;
                    let dayChumNep = 0;
                    dayBatches.forEach((b) => {
                      const t = b.roundedTons || roundRiceTons(b.dryWeightKg);
                      if (isNep(b.riceType)) dayChumNep += t;
                      else dayChumLua += t;
                    });
                    const totalTonsRow = row.tonsCoTro + row.tonsKhongTro;
                    const tienChum = dayChumLua * unitPrices.priceChumLua + dayChumNep * unitPrices.priceChumNep;
                    const tienVoBon = totalTonsRow * unitPrices.priceVoBon;
                    const tongNgay = tienXuat + tienChum + tienVoBon;

                    return (
                      <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-3 text-center text-slate-400 font-mono text-[11px]">
                          {String(idx + 1).padStart(2, '0')}
                        </td>

                        <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">
                          {row.date || 'Chưa chọn'}
                        </td>

                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                            🌾 {dayBatches.length} mẻ • {originalTons}t gốc
                          </span>
                        </td>

                        {/* 3 Nút Chế độ xuất: Có trở | Không trở | Cả hai */}
                        <td className="py-2 px-3">
                          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200">
                            <button
                              type="button"
                              onClick={() => handleSetRowMode(row.id, 'coTro', row.date)}
                              className={`flex-1 rounded-md py-1 text-[11px] font-bold transition cursor-pointer ${rowMode === 'coTro'
                                ? 'bg-blue-600 text-white shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                              Có trở
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSetRowMode(row.id, 'khongTro', row.date)}
                              className={`flex-1 rounded-md py-1 text-[11px] font-bold transition cursor-pointer ${rowMode === 'khongTro'
                                ? 'bg-indigo-600 text-white shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                              Không trở
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSetRowMode(row.id, 'caHai', row.date)}
                              className={`flex-1 rounded-md py-1 text-[11px] font-bold transition cursor-pointer ${rowMode === 'caHai'
                                ? 'bg-purple-600 text-white shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                              Cả hai
                            </button>
                          </div>
                        </td>

                        {/* Ô nhập Có trở */}
                        <td className="py-2 px-3 text-center bg-amber-50/30 border-x border-amber-100">
                          {rowMode === 'khongTro' ? (
                            <span className="text-slate-300">-</span>
                          ) : (
                            <div className="flex items-center justify-center gap-1">
                              <input
                                type="number"
                                min={0}
                                value={row.tonsCoTro === 0 ? '' : row.tonsCoTro}
                                onChange={(e) =>
                                  handleTonsChange(row.id, 'coTro', e.target.value)
                                }
                                placeholder="0"
                                className="w-16 rounded-md border border-amber-300 bg-white px-2 py-1 text-center font-bold text-amber-900 focus:border-amber-500 focus:outline-hidden"
                              />
                              <span className="text-[10px] text-slate-400">t</span>
                            </div>
                          )}
                        </td>

                        {/* Ô nhập Không trở */}
                        <td className="py-2 px-3 text-center bg-indigo-50/30 border-x border-indigo-100">
                          {rowMode === 'coTro' ? (
                            <span className="text-slate-300">-</span>
                          ) : (
                            <div className="flex items-center justify-center gap-1">
                              <input
                                type="number"
                                min={0}
                                value={row.tonsKhongTro === 0 ? '' : row.tonsKhongTro}
                                onChange={(e) =>
                                  handleTonsChange(row.id, 'khongTro', e.target.value)
                                }
                                placeholder="0"
                                className="w-16 rounded-md border border-indigo-300 bg-white px-2 py-1 text-center font-bold text-indigo-900 focus:border-indigo-500 focus:outline-hidden"
                              />
                              <span className="text-[10px] text-slate-400">t</span>
                            </div>
                          )}
                        </td>

                        {/* Tiền Có Trở */}
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-950 bg-amber-50/20 border-l border-amber-100 whitespace-nowrap">
                          {row.tonsCoTro > 0 ? (
                            `${formatVND(row.tonsCoTro * unitPrices.priceCoTro)} đ`
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>

                        {/* Tiền K.Trở */}
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-indigo-950 bg-indigo-50/20 border-r border-indigo-100 whitespace-nowrap">
                          {row.tonsKhongTro > 0 ? (
                            `${formatVND(row.tonsKhongTro * unitPrices.priceKhongTro)} đ`
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>

                        {/* Thành tiền chụm lò */}
                        <td className="py-2.5 px-3 text-right font-mono text-rose-900 whitespace-nowrap">
                          {formatVND(tienChum)} đ
                        </td>

                        {/* Thành tiền vô bồn */}
                        <td className="py-2.5 px-3 text-right font-mono text-purple-900 whitespace-nowrap">
                          {formatVND(tienVoBon)} đ
                        </td>

                        {/* Tổng ngày */}
                        <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 bg-slate-50 whitespace-nowrap">
                          {formatVND(tongNgay)} đ
                        </td>

                        {/* Nút xem mẻ chi tiết */}
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setDetailRow(row)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                          >
                            👁️ Mẻ
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.id)}
                            className="ml-1 text-slate-300 hover:text-rose-500 p-1 cursor-pointer"
                            title="Xóa ngày này"
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 bg-slate-100/90 text-xs font-black text-slate-900">
                <tr>
                  <td colSpan={4} className="py-3 px-3 text-right uppercase tracking-wider text-slate-600">
                    Tổng Cộng:
                  </td>
                  <td className="py-3 px-3 text-center font-mono text-amber-900 bg-amber-100/50 border-x border-amber-200 whitespace-nowrap">
                    {formatVND(summary.tonsCoTro)} t
                  </td>
                  <td className="py-3 px-3 text-center font-mono text-indigo-900 bg-indigo-100/50 border-x border-indigo-200 whitespace-nowrap">
                    {formatVND(summary.tonsKhongTro)} t
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-amber-950 bg-amber-100/60 border-l border-amber-200 whitespace-nowrap">
                    {formatVND(summary.thanhTienCoTro)} đ
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-indigo-950 bg-indigo-100/60 border-r border-indigo-200 whitespace-nowrap">
                    {formatVND(summary.thanhTienKhongTro)} đ
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-rose-900 whitespace-nowrap">
                    {formatVND(summary.thanhTienChumLua + summary.thanhTienChumNep)} đ
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-purple-900 whitespace-nowrap">
                    {formatVND(summary.thanhTienVoBon)} đ
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-emerald-950 bg-emerald-100/70 text-sm whitespace-nowrap">
                    {formatVND(summary.tongCong)} đ
                  </td>
                  <td className="py-3 px-3"></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* ─── TAB 2: CHI TIẾT TỪNG MẺ LÚA TỪ FILE MASTER ───────────────────── */}
      {activeTab === 'batches' && (
        <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                🌾 Chi Tiết Từng Mẻ Xuống Lúa Tại NSX TM ({fullMonthEntries.length} mẻ • Tháng {selectedMonthKey})
              </h2>
              <p className="text-xs text-slate-500">
                Mỗi mẻ có thể chỉnh số tấn hoặc đổi Có trở / Không trở độc lập để chuẩn hóa dữ liệu xuất file.
              </p>
            </div>

            <button
              type="button"
              onClick={handleAutoClassifyByRiceType}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 transition cursor-pointer"
            >
              <span>⚡</span>
              <span>Tự Động Phân Loại Theo Giống Lúa</span>
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/80 text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  <th className="py-2.5 px-3 text-center w-10">STT</th>
                  <th className="py-2.5 px-3">Mã Lô</th>
                  <th className="py-2.5 px-3">Khách Hàng</th>
                  <th className="py-2.5 px-3">Giống Lúa</th>
                  <th className="py-2.5 px-3 text-right">Cân Nhập (kg)</th>
                  <th className="py-2.5 px-3 text-center">Ngày Xuống Lúa</th>
                  <th className="py-2.5 px-3 text-center">PT Lúa Khô</th>
                  <th className="py-2.5 px-3 text-right bg-emerald-50 text-emerald-900 border-x border-emerald-200">
                    Số Tấn
                  </th>
                  <th className="py-2.5 px-3 text-center">Phân Loại Xuất</th>
                  <th className="py-2.5 px-3 text-right bg-amber-50/60 text-amber-950 border-l border-amber-200/60 whitespace-nowrap">
                    Tiền Có Trở
                  </th>
                  <th className="py-2.5 px-3 text-right bg-indigo-50/60 text-indigo-950 border-r border-indigo-200/60 whitespace-nowrap">
                    Tiền K.Trở
                  </th>
                  <th className="py-2.5 px-3 text-right text-rose-900">Chụm Lò</th>
                  <th className="py-2.5 px-3 text-right text-purple-900">Vô Bồn</th>
                  <th className="py-2.5 px-3 text-right font-black text-slate-900 bg-slate-100">
                    Tổng Mẻ
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {fullMonthEntries.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="py-12 text-center text-slate-400">
                      Không có mẻ lúa NSX TM nào trong tháng này.
                    </td>
                  </tr>
                ) : (
                  fullMonthEntries.map((row, idx) => {
                    const japonica = isJaponica(row.loaiLua);
                    const nep = isNep(row.loaiLua);
                    const isCoTro = row.donGiaCoTro > 0;

                    return (
                      <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-3 text-center text-slate-400 font-mono text-[11px]">
                          {String(idx + 1).padStart(2, '0')}
                        </td>

                        <td className="py-2.5 px-3 font-mono font-bold text-slate-800">
                          {row.maLo || '-'}
                        </td>

                        <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">
                          {row.khachHang}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${japonica
                              ? 'bg-blue-100 text-blue-900 border border-blue-300'
                              : nep
                                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                : 'bg-teal-100 text-teal-900 border border-teal-300'
                              }`}
                          >
                            {row.loaiLua}
                          </span>
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono text-slate-600 whitespace-nowrap">
                          {row.canNhapSayKg ? formatVND(row.canNhapSayKg) : '-'}
                        </td>

                        <td className="py-2.5 px-3 text-center whitespace-nowrap font-bold text-amber-900 bg-amber-50/30 border-x border-amber-100">
                          {row.ngayXuongLuaKho || '-'}
                        </td>

                        <td className="py-2.5 px-3 text-center whitespace-nowrap text-slate-600">
                          {row.phuongTienChoLuaKho || 'VÔ BỒN'}
                        </td>

                        {/* Sửa số tấn mẻ trực tiếp */}
                        <td className="py-1 px-2 text-right bg-emerald-50/30 border-x border-emerald-100">
                          <input
                            type="number"
                            min={0}
                            value={row.soLuongTan}
                            onChange={(e) =>
                              handleBatchTonsChange(row.id, parseFloat(e.target.value) || 0)
                            }
                            className="w-16 rounded-md border border-slate-200 bg-white px-1.5 py-1 text-right font-bold text-emerald-900 focus:border-emerald-500 focus:outline-hidden"
                          />
                        </td>

                        {/* Toggle Có trở / Không trở */}
                        <td className="py-2 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => handleBatchToggleCoTro(row.id, isCoTro)}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${isCoTro
                              ? 'bg-blue-600 text-white shadow-2xs'
                              : 'bg-amber-500 text-white shadow-2xs'
                              }`}
                          >
                            {isCoTro
                              ? `🌾 Có trở (${formatVND(unitPrices.priceCoTro)}đ)`
                              : `🌾 K.trở (${formatVND(unitPrices.priceKhongTro)}đ)`}
                          </button>
                        </td>

                        {/* Tiền Có Trở */}
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-950 bg-amber-50/20 border-l border-amber-100 whitespace-nowrap">
                          {isCoTro && row.thanhTienCoTro > 0 ? (
                            `${formatVND(row.thanhTienCoTro)} đ`
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>

                        {/* Tiền K.Trở */}
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-indigo-950 bg-indigo-50/20 border-r border-indigo-100 whitespace-nowrap">
                          {!isCoTro && row.thanhTienKhongTro > 0 ? (
                            `${formatVND(row.thanhTienKhongTro)} đ`
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono text-rose-900 whitespace-nowrap">
                          {formatVND(row.thanhTienChum)} đ
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono text-purple-900 whitespace-nowrap">
                          {formatVND(row.thanhTienVoBon)} đ
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 bg-slate-50 whitespace-nowrap">
                          {formatVND(row.tongThanhTien)} đ
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 bg-slate-100/90 text-xs font-black text-slate-900">
                <tr>
                  <td colSpan={7} className="py-3 px-3 text-right uppercase tracking-wider text-slate-600">
                    Tổng Cộng ({fullMonthEntries.length} mẻ):
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-emerald-900 bg-emerald-100/50 border-x border-emerald-200 whitespace-nowrap">
                    {formatVND(summary.totalTons)} t
                  </td>
                  <td className="py-3 px-3 text-center text-[11px] text-slate-500 whitespace-nowrap">
                    {formatVND(summary.tonsCoTro)}t Có / {formatVND(summary.tonsKhongTro)}t K.trở
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-amber-950 bg-amber-100/60 border-l border-amber-200 whitespace-nowrap">
                    {formatVND(summary.thanhTienCoTro)} đ
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-indigo-950 bg-indigo-100/60 border-r border-indigo-200 whitespace-nowrap">
                    {formatVND(summary.thanhTienKhongTro)} đ
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-rose-900 whitespace-nowrap">
                    {formatVND(summary.thanhTienChumLua + summary.thanhTienChumNep)} đ
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-purple-900 whitespace-nowrap">
                    {formatVND(summary.thanhTienVoBon)} đ
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-emerald-950 bg-emerald-100/70 text-sm whitespace-nowrap">
                    {formatVND(summary.tongCong)} đ
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* ─── MODAL XEM CHI TIẾT CÁC MẺ TRONG 1 NGÀY ──────────────────────────── */}
      {detailRow && (
        <div
          onClick={() => setDetailRow(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl rounded-3xl bg-white p-6 shadow-2xl border border-slate-200 max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  🌾 Chi Tiết Mẻ Xuống Lúa Ngày {detailRow.date}
                </h3>
                <p className="text-xs text-slate-500">
                  Các mẻ lúa thực tế của ngày này tại Nhà máy NSX TM
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="text-slate-400 hover:text-slate-600 text-base font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 flex-1 overflow-y-auto">
              {monthBatches.filter(
                (b) => (b.dischargeDate || b.dryDate || b.weighDate) === detailRow.date
              ).length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  Không có mẻ nào trong file lúa vào ngày này.
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-700">
                      <th className="py-2 px-3">Mã Lô</th>
                      <th className="py-2 px-3">Khách Hàng</th>
                      <th className="py-2 px-3">Giống Lúa</th>
                      <th className="py-2 px-3 text-right">Cân Nhập (kg)</th>
                      <th className="py-2 px-3 text-right">Số Tấn</th>
                      <th className="py-2 px-3 text-center">Phân Loại</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monthBatches
                      .filter(
                        (b) => (b.dischargeDate || b.dryDate || b.weighDate) === detailRow.date
                      )
                      .map((b) => {
                        const t = b.roundedTons || roundRiceTons(b.dryWeightKg);
                        const isCo = isJaponica(b.riceType);
                        return (
                          <tr key={b.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-mono font-bold text-slate-800">
                              {b.batchCode}
                            </td>
                            <td className="py-2 px-3 font-bold text-slate-900">{b.customerName}</td>
                            <td className="py-2 px-3">{b.riceType}</td>
                            <td className="py-2 px-3 text-right font-mono">
                              {formatVND(b.dryWeightKg)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-emerald-800">
                              {t}t
                            </td>
                            <td className="py-2 px-3 text-center">
                              <span
                                className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${isCo
                                  ? 'bg-blue-100 text-blue-900'
                                  : 'bg-amber-100 text-amber-900'
                                  }`}
                              >
                                {isCo
                                  ? `Có trở (${formatVND(unitPrices.priceCoTro)}đ)`
                                  : `Không trở (${formatVND(unitPrices.priceKhongTro)}đ)`}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              )}
            </div>

            <div className="mt-4 flex justify-end border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 transition cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── MODAL CẤU HÌNH CHỮ KÝ & TẠM ỨNG ──────────────────────────────────── */}
      {showConfigModal && (
        <div
          onClick={() => setShowConfigModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-slate-200"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                ⚙️ Cấu Hình Chữ Ký &amp; Tạm Ứng
              </h3>
              <button
                type="button"
                onClick={() => setShowConfigModal(false)}
                className="text-slate-400 hover:text-slate-600 text-base font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Người lập bảng (Ký cuối Sheet 1):
                </label>
                <input
                  type="text"
                  value={nguoiLapBang}
                  onChange={(e) => setNguoiLapBang(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-medium text-slate-900 focus:border-amber-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Xác nhận / Người duyệt:
                </label>
                <input
                  type="text"
                  value={nguoiXacNhan}
                  onChange={(e) => setNguoiXacNhan(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-medium text-slate-900 focus:border-amber-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Số tiền tạm ứng Đội Nam (VND) (Trừ vào Sheet 2):
                </label>
                <input
                  type="number"
                  value={tamUng}
                  onChange={(e) => setTamUng(parseFloat(e.target.value) || 0)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold text-rose-700 focus:border-amber-500 focus:outline-hidden text-sm"
                />
              </div>

              <div className="rounded-xl bg-slate-50 p-3 text-slate-500 leading-relaxed">
                ℹ️ Thông tin này được ghi trực tiếp vào 2 Sheet của file Excel khi bạn nhấn <strong>Xuất File Excel</strong>.
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowConfigModal(false)}
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 transition cursor-pointer"
              >
                Lưu &amp; Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
