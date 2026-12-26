'use client';

/**
 * RiceNhapNSXTMView — Quản lý & Tính Lương Nhập Sấy NSX TM (Đội Đức & Đội Quý)
 *
 * Tính năng chính:
 * 1. Nhận 2 file input: File Lúa Tươi + File Lúa Khô.
 * 2. Tự động lọc các mẻ sấy tại NSX TM (Nhà Máy Xay Tân Mỹ / ĐTM).
 * 3. Tự sinh nội dung câu Công việc chuẩn:
 *    - Lúa tươi: Nhập {1 xe / ghe} {phương tiện} {loại lúa} của {khách hàng} (Xe: 25k, Ghe: 15k)
 *    - Lúa khô: Nhập {ghe} {phương tiện} Lúa khô {loại lúa} của {khách hàng} (20k)
 * 4. Phân chia 2 đội linh hoạt:
 *    - Gán tự động xen kẽ 2 ngày (2 ngày ĐỨC, 2 ngày QUÝ)
 *    - Gán xen kẽ ngày chẵn/lẻ
 *    - Gán cả ngày 1-Click
 *    - Toggle đổi đội từng dòng 1-Click
 * 5. Xuất 2 file Excel đầu ra chuẩn mẫu công ty:
 *    - File 1: LƯƠNG ĐỘI ĐỨC-T{mm}.{yyyy}.xlsx
 *    - File 2: LƯƠNG ĐỘI QUÝ-T{mm}.{yyyy}.xlsx
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  NSXTMEntry,
  NSXTMEntryOrigin,
  NSXTMTeamKey,
  NSXTMVehicleType,
  NSXTMViewMode,
} from '@/lib/rice-payroll/nsx-tm-types';
import { mergeNSXTMEntries } from '@/lib/rice-payroll/merge-engine';
import { buildNsxTmSourceKey } from '@/lib/rice-payroll/stable-keys';
import {
  autoAssignAlternating2Days,
  autoAssignAlternating1Day,
  DEFAULT_NSX_TM_SAY_XE_PRICE,
  DEFAULT_NSX_TM_SAY_GHE_PRICE,
  DEFAULT_NSX_TM_LUA_KHO_PRICE,
  DEFAULT_NSX_TM_TRAU_GHE_PRICE,
  applySayUnitPricesToEntries,
  applyTrauGheUnitPriceToEntries,
  buildDryTransferJobDescription,
  computeNSXTMEntryTotal,
  dedupDryTransferEntries,
  isTrauGheEntry,
  normalizeNonNegativePrice,
} from '@/lib/rice-payroll/nsx-tm-utils';
import { roundRiceTons } from '@/lib/rice-payroll/rounding';
import { getCurrentMonthKey } from '@/lib/rice-payroll/month-utils';
import { usePayrollAutoSave } from '@/hooks/usePayrollAutoSave';
import PayrollSaveStatusBadge from '@/components/PayrollSaveStatusBadge';
import {
  recordPayrollExportHistory,
  recordPayrollSnapshot,
  redownloadExcelPost,
} from '@/lib/rice-payroll/client-history';

function formatMoney(num: number): string {
  if (num === 0 || isNaN(num) || !num) return '0';
  return Math.round(num).toLocaleString('vi-VN');
}

const TRAU_GHE_PRICE_STORAGE_KEY = 'nsx_tm_trau_ghe_unit_price';
const SAY_XE_PRICE_STORAGE_KEY = 'nsx_tm_say_xe_unit_price';
const SAY_GHE_PRICE_STORAGE_KEY = 'nsx_tm_say_ghe_unit_price';

function readStoredPrice(storageKey: string, fallback: number): number {
  if (typeof window === 'undefined') return fallback;
  try {
    const saved = localStorage.getItem(storageKey);
    return saved !== null ? normalizeNonNegativePrice(saved, fallback) : fallback;
  } catch {
    return fallback;
  }
}

function writeStoredPrice(storageKey: string, price: number): void {
  try {
    localStorage.setItem(storageKey, String(price));
  } catch {
    // ignore storage errors
  }
}

export default function RiceNhapNSXTMView() {
  const [allEntries, setAllEntries] = useState<NSXTMEntry[]>([]);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(getCurrentMonthKey());
  const [viewMode, setViewMode] = useState<NSXTMViewMode>('ALL');

  // Input file refs
  const fileTuoiRef = useRef<HTMLInputElement>(null);
  const fileKhoRef = useRef<HTMLInputElement>(null);
  const fileXayNsxRef = useRef<HTMLInputElement>(null);
  const [fileTuoiName, setFileTuoiName] = useState<string>('');
  const [fileKhoName, setFileKhoName] = useState<string>('');
  const [fileXayNsxName, setFileXayNsxName] = useState<string>('');

  // Trạng thái xử lý
  const [isParsing, setIsParsing] = useState(false);
  const [parsingType, setParsingType] = useState<'TUOI' | 'KHO' | 'XAY_NSX' | 'SAMPLE' | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [mergeFeedback, setMergeFeedback] = useState<string | null>(null);
  const [deletedSourceKeys, setDeletedSourceKeys] = useState<string[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [exportStatusText, setExportStatusText] = useState<string>('');
  const [exportError, setExportError] = useState<string | null>(null);

  // Form thêm công việc thủ công (chuyển lúa khô CS1/CS2, xuất trấu, xuất gạo, lúa nền...)
  const [showAddManual, setShowAddManual] = useState(false);
  const [manualDate, setManualDate] = useState(() => `01/${getCurrentMonthKey()}`);
  const [manualTeam, setManualTeam] = useState<NSXTMTeamKey>('ĐỨC');
  const [manualDesc, setManualDesc] = useState('');
  const [manualDescDirty, setManualDescDirty] = useState(false);
  const [manualKg, setManualKg] = useState('');
  const [manualType, setManualType] = useState<'KHO_CHUYEN' | 'TRAU' | 'GAO' | 'VO_BON' | 'SAY'>('KHO_CHUYEN');
  const [manualSourceFacility, setManualSourceFacility] = useState('CƠ SỞ I');
  const [manualVehicleType, setManualVehicleType] = useState<NSXTMVehicleType>('GHE');
  const [manualVehicleName, setManualVehicleName] = useState('');
  const [manualCustomer, setManualCustomer] = useState('');
  const [manualRiceType, setManualRiceType] = useState('');
  const [manualTonsOverride, setManualTonsOverride] = useState('');
  const [manualUnitPrice, setManualUnitPrice] = useState(String(DEFAULT_NSX_TM_LUA_KHO_PRICE));
  const [manualFeedback, setManualFeedback] = useState<string | null>(null);

  // Đơn giá Trấu Ghe toàn bảng (mặc định 11.000 đ/tấn, chỉnh 1 chỗ áp dụng cho toàn bộ Trấu Ghe)
  const [trauGheUnitPrice, setTrauGheUnitPrice] = useState<number>(() =>
    readStoredPrice(TRAU_GHE_PRICE_STORAGE_KEY, DEFAULT_NSX_TM_TRAU_GHE_PRICE)
  );
  const trauGheUnitPriceRef = useRef<number>(trauGheUnitPrice);
  useEffect(() => {
    trauGheUnitPriceRef.current = trauGheUnitPrice;
  }, [trauGheUnitPrice]);

  // Đơn giá Sấy Lúa Tươi theo Xe (25.000 đ/tấn) & Ghe (15.000 đ/tấn) — tách biệt hoàn toàn với Lúa Khô & Trấu
  const [sayXeUnitPrice, setSayXeUnitPrice] = useState<number>(() =>
    readStoredPrice(SAY_XE_PRICE_STORAGE_KEY, DEFAULT_NSX_TM_SAY_XE_PRICE)
  );
  const [sayGheUnitPrice, setSayGheUnitPrice] = useState<number>(() =>
    readStoredPrice(SAY_GHE_PRICE_STORAGE_KEY, DEFAULT_NSX_TM_SAY_GHE_PRICE)
  );
  const [sayXePriceText, setSayXePriceText] = useState<string>(() =>
    String(readStoredPrice(SAY_XE_PRICE_STORAGE_KEY, DEFAULT_NSX_TM_SAY_XE_PRICE))
  );
  const [sayGhePriceText, setSayGhePriceText] = useState<string>(() =>
    String(readStoredPrice(SAY_GHE_PRICE_STORAGE_KEY, DEFAULT_NSX_TM_SAY_GHE_PRICE))
  );
  const sayXeUnitPriceRef = useRef<number>(sayXeUnitPrice);
  const sayGheUnitPriceRef = useRef<number>(sayGheUnitPrice);
  useEffect(() => {
    sayXeUnitPriceRef.current = sayXeUnitPrice;
  }, [sayXeUnitPrice]);
  useEffect(() => {
    sayGheUnitPriceRef.current = sayGheUnitPrice;
  }, [sayGheUnitPrice]);

  const applyFreshRicePrices = useCallback((nextXe: number, nextGhe: number) => {
    const safeXe = normalizeNonNegativePrice(nextXe, DEFAULT_NSX_TM_SAY_XE_PRICE);
    const safeGhe = normalizeNonNegativePrice(nextGhe, DEFAULT_NSX_TM_SAY_GHE_PRICE);
    setSayXeUnitPrice(safeXe);
    setSayGheUnitPrice(safeGhe);
    sayXeUnitPriceRef.current = safeXe;
    sayGheUnitPriceRef.current = safeGhe;
    writeStoredPrice(SAY_XE_PRICE_STORAGE_KEY, safeXe);
    writeStoredPrice(SAY_GHE_PRICE_STORAGE_KEY, safeGhe);
    setAllEntries((prev) => applySayUnitPricesToEntries(prev, safeXe, safeGhe));
  }, []);

  const handleChangeSayXePrice = (rawValue: string) => {
    setSayXePriceText(rawValue);
    if (rawValue.trim() === '') {
      applyFreshRicePrices(0, sayGheUnitPriceRef.current);
      return;
    }
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    applyFreshRicePrices(Math.round(parsed), sayGheUnitPriceRef.current);
  };

  const handleChangeSayGhePrice = (rawValue: string) => {
    setSayGhePriceText(rawValue);
    if (rawValue.trim() === '') {
      applyFreshRicePrices(sayXeUnitPriceRef.current, 0);
      return;
    }
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    applyFreshRicePrices(sayXeUnitPriceRef.current, Math.round(parsed));
  };

  const handleBlurSayXePrice = () => {
    setSayXePriceText(String(sayXeUnitPriceRef.current));
  };

  const handleBlurSayGhePrice = () => {
    setSayGhePriceText(String(sayGheUnitPriceRef.current));
  };

  const handleResetSayPrices = () => {
    setSayXePriceText(String(DEFAULT_NSX_TM_SAY_XE_PRICE));
    setSayGhePriceText(String(DEFAULT_NSX_TM_SAY_GHE_PRICE));
    applyFreshRicePrices(DEFAULT_NSX_TM_SAY_XE_PRICE, DEFAULT_NSX_TM_SAY_GHE_PRICE);
  };

  const handleUpdateTrauGhePrice = (rawValue: string) => {
    const parsed = Number(rawValue);
    const nextPrice = Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 0;
    setTrauGheUnitPrice(nextPrice);
    trauGheUnitPriceRef.current = nextPrice;
    writeStoredPrice(TRAU_GHE_PRICE_STORAGE_KEY, nextPrice);
    setAllEntries((prev) => applyTrauGheUnitPriceToEntries(prev, nextPrice));
  };

  // ── State: Modal Tách Mẻ / Thêm Thông Tin Mẻ Sấy (NSX TM) ───────────────
  const [splitModal, setSplitModal] = useState<{
    isOpen: boolean;
    mode: 'SPLIT' | 'ADD_NEW';
    sourceEntry?: NSXTMEntry;
    date: string;
    team: NSXTMTeamKey;
    customerName: string;
    riceType: string;
    vehicleName: string;
    vehicleType: 'XE' | 'GHE';
    sourceType: 'LUA_TUOI' | 'LUA_KHO';
    sourceFacility: string;
    tons: string;
    kg: string;
    unitPrice: string;
    jobDescription: string;
    note: string;
    autoDeductOrigin: boolean;
  }>({
    isOpen: false,
    mode: 'SPLIT',
    date: '',
    team: 'QUÝ',
    customerName: '',
    riceType: 'OM18',
    vehicleName: '',
    vehicleType: 'XE',
    sourceType: 'LUA_TUOI',
    sourceFacility: '',
    tons: '',
    kg: '',
    unitPrice: '25000',
    jobDescription: '',
    note: '',
    autoDeductOrigin: true,
  });

  // ── State: Sổ tay ghi chú nhanh NSX TM (Góc dưới cùng bên phải) ───────────
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const [quickNoteText, setQuickNoteText] = useState('');
  const [quickNoteSavedAt, setQuickNoteSavedAt] = useState<string>('');
  const [quickNoteSyncing, setQuickNoteSyncing] = useState<boolean>(false);
  const quickNoteTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Tải ghi chú NSX TM từ Cloud (Upstash Redis)
  const fetchCloudNoteNSXTM = useCallback(async () => {
    try {
      const res = await fetch('/api/quick-notes?scope=nsx_tm', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.text !== undefined && data.text !== null) {
          setQuickNoteText(data.text);
          if (data.updatedAt) setQuickNoteSavedAt(data.updatedAt);
          try {
            localStorage.setItem('nsx_tm_quick_notes', data.text);
            if (data.updatedAt) localStorage.setItem('nsx_tm_quick_notes_time', data.updatedAt);
          } catch {}
        }
      }
    } catch (e) {
      console.warn('Lỗi đọc ghi chú NSX TM từ Cloud:', e);
    }
  }, []);

  // Đọc từ cache localStorage trước, sau đó đồng bộ ngay từ Cloud
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const savedNote = localStorage.getItem('nsx_tm_quick_notes');
        if (savedNote !== null) setQuickNoteText(savedNote);
        const savedTime = localStorage.getItem('nsx_tm_quick_notes_time');
        if (savedTime) setQuickNoteSavedAt(savedTime);
      } catch {}
      void fetchCloudNoteNSXTM();
    });

    // Tự động tải lại khi quay lại tab trình duyệt
    const onFocus = () => fetchCloudNoteNSXTM();
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, [fetchCloudNoteNSXTM]);

  const handleUpdateQuickNote = (text: string) => {
    setQuickNoteText(text);
    setQuickNoteSyncing(true);

    try {
      localStorage.setItem('nsx_tm_quick_notes', text);
    } catch {}

    if (quickNoteTimerRef.current) {
      clearTimeout(quickNoteTimerRef.current);
    }

    quickNoteTimerRef.current = setTimeout(async () => {
      try {
        const res = await fetch('/api/quick-notes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scope: 'nsx_tm', text }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.updatedAt) {
            setQuickNoteSavedAt(data.updatedAt);
            try {
              localStorage.setItem('nsx_tm_quick_notes_time', data.updatedAt);
            } catch {}
          }
        }
      } catch (e) {
        console.error('Lỗi đồng bộ ghi chú NSX TM lên Cloud:', e);
      } finally {
        setQuickNoteSyncing(false);
      }
    }, 700);
  };

  // Nhận dữ liệu phiếu cân chuyển từ tab "Quét Phiếu Cân AI"
  const [transferredSlips, setTransferredSlips] = useState<NSXTMEntry[]>([]);
  const [transferredToast, setTransferredToast] = useState<string | null>(null);

  // ─── TỰ ĐỘNG ĐỒNG BỘ MẺ XUẤT TRẤU TỪ CSDL CỦA THÁNG ĐANG CHỌN ──────────────
  const [huskMonthlySyncInfo, setHuskMonthlySyncInfo] = useState<{
    count: number;
    ducCount: number;
    quyCount: number;
    monthKey: string;
  } | null>(null);
  const [isSyncingHusk, setIsSyncingHusk] = useState(false);

  const syncHuskForMonth = useCallback(async (monthKey: string) => {
    if (!monthKey) return;
    try {
      setIsSyncingHusk(true);
      const res = await fetch(`/api/husk/monthly?month=${encodeURIComponent(monthKey)}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.nsxEntries && Array.isArray(data.nsxEntries) && data.nsxEntries.length > 0) {
        const ghePrice = trauGheUnitPriceRef.current;
        const huskEntries: NSXTMEntry[] = (data.nsxEntries as NSXTMEntry[]).map((entry) => {
          if (!isTrauGheEntry(entry)) return entry;
          const amount = Math.round((entry.roundedTons || 0) * ghePrice);
          return {
            ...entry,
            unitPriceXuatTrau: ghePrice,
            thanhTienXuatTrau: amount,
            tongThanhTien: amount,
          };
        });

        setAllEntries((prev) => {
          const existingMap = new Map(
            prev.filter((e) => e.id.startsWith('husk-db-')).map((e) => [e.id, e])
          );
          const mergedHusk = huskEntries.map((entry) => {
            const old = existingMap.get(entry.id);
            if (!old) return entry;
            const tons = old.roundedTons ?? entry.roundedTons;
            const price = isTrauGheEntry(entry)
              ? ghePrice
              : (old.unitPriceXuatTrau ?? entry.unitPriceXuatTrau ?? 11000);
            const amount = Math.round((tons || 0) * price);
            return {
              ...entry,
              team: old.team,
              roundedTons: tons,
              jobDescription: old.jobDescription || entry.jobDescription,
              unitPriceXuatTrau: price,
              thanhTienXuatTrau: amount,
              tongThanhTien: amount,
            };
          });
          // Xóa các mẻ trấu DB cũ (nếu có) rồi gộp lại mà vẫn giữ nguyên đội/tấn user đã chỉnh
          const withoutDbHusk = prev.filter((e) => !e.id.startsWith('husk-db-'));
          return [...withoutDbHusk, ...mergedHusk];
        });

        const ducCount = huskEntries.filter((e) => e.team === 'ĐỨC').length;
        const quyCount = huskEntries.filter((e) => e.team === 'QUÝ').length;

        setHuskMonthlySyncInfo({
          count: huskEntries.length,
          ducCount,
          quyCount,
          monthKey,
        });
      } else {
        setAllEntries((prev) => prev.filter((e) => !e.id.startsWith('husk-db-')));
        setHuskMonthlySyncInfo(null);
      }
    } catch (err) {
      console.warn('Lỗi đồng bộ mẻ trấu từ CSDL:', err);
    } finally {
      setIsSyncingHusk(false);
    }
  }, []);

  const [nsxDbReady, setNsxDbReady] = useState(false);

  // Tự động đồng bộ trấu từ CSDL sau khi đã nạp xong dữ liệu đã lưu
  useEffect(() => {
    if (!nsxDbReady || !selectedMonthKey) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void syncHuskForMonth(selectedMonthKey);
    });
    return () => {
      cancelled = true;
    };
  }, [nsxDbReady, selectedMonthKey, syncHuskForMonth]);

  // Lắng nghe dữ liệu chuyển từ tab Quét Phiếu Cân AI (Xuất trấu)
  useEffect(() => {
    const checkTransferred = () => {
      try {
        const raw = localStorage.getItem('nsx_tm_transferred_entries');
        if (raw) {
          const list: NSXTMEntry[] = JSON.parse(raw);
          if (Array.isArray(list) && list.length > 0) {
            setTransferredSlips(list);
          } else {
            setTransferredSlips([]);
          }
        } else {
          setTransferredSlips([]);
        }
      } catch (e) {
        console.error('Lỗi đọc nsx_tm_transferred_entries:', e);
      }
    };

    checkTransferred();
    window.addEventListener('storage', checkTransferred);
    window.addEventListener('focus', checkTransferred);
    return () => {
      window.removeEventListener('storage', checkTransferred);
      window.removeEventListener('focus', checkTransferred);
    };
  }, []);

  // Nạp các phiếu cân đã chuyển vào bảng kê
  const handleAcceptTransferredSlips = () => {
    if (transferredSlips.length === 0) return;
    setAllEntries((prev) => {
      // Giữ nguyên đội mà người dùng đã chỉ định khi phân đội ở tab Quét Phiếu Cân AI
      return [...transferredSlips, ...prev];
    });
    const count = transferredSlips.length;
    const ducC = transferredSlips.filter((s) => s.team === 'ĐỨC').length;
    const quyC = transferredSlips.filter((s) => s.team === 'QUÝ').length;
    localStorage.removeItem('nsx_tm_transferred_entries');
    setTransferredToast(`✅ Đã nạp thành công ${count} phiếu cân vào bảng kê (Đội Đức: ${ducC} mẻ, Đội Quý: ${quyC} mẻ)!`);
    setTransferredSlips([]);
    setTimeout(() => setTransferredToast(null), 5000);
  };

  // Bỏ qua / xóa các phiếu đã chuyển
  const handleDismissTransferredSlips = () => {
    localStorage.removeItem('nsx_tm_transferred_entries');
    setTransferredSlips([]);
  };

  interface NhapNSXTMSavedPayload {
    allEntries: NSXTMEntry[];
    selectedMonthKey: string;
    viewMode: NSXTMViewMode;
    fileTuoiName: string;
    fileKhoName: string;
    fileXayNsxName?: string;
    trauGheUnitPrice: number;
    sayXeUnitPrice?: number;
    sayGheUnitPrice?: number;
    deletedSourceKeys?: string[];
  }

  const nsxAutoSavePayload = useMemo<NhapNSXTMSavedPayload>(
    () => ({
      allEntries,
      selectedMonthKey,
      viewMode,
      fileTuoiName,
      fileKhoName,
      fileXayNsxName,
      trauGheUnitPrice,
      sayXeUnitPrice,
      sayGheUnitPrice,
      deletedSourceKeys,
    }),
    [
      allEntries,
      selectedMonthKey,
      viewMode,
      fileTuoiName,
      fileKhoName,
      fileXayNsxName,
      trauGheUnitPrice,
      sayXeUnitPrice,
      sayGheUnitPrice,
      deletedSourceKeys,
    ]
  );

  const allEntriesRef = useRef<NSXTMEntry[]>(allEntries);
  const deletedSourceKeysRef = useRef<string[]>(deletedSourceKeys);
  const nsxAutoSavePayloadRef = useRef<NhapNSXTMSavedPayload>(nsxAutoSavePayload);
  useEffect(() => {
    allEntriesRef.current = allEntries;
  }, [allEntries]);
  useEffect(() => {
    deletedSourceKeysRef.current = deletedSourceKeys;
  }, [deletedSourceKeys]);
  useEffect(() => {
    nsxAutoSavePayloadRef.current = nsxAutoSavePayload;
  }, [nsxAutoSavePayload]);

  const readLegacyNhapNSXTM = useCallback((): NhapNSXTMSavedPayload | null => {
    try {
      const saved = localStorage.getItem('nsx_tm_payroll_entries');
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed) || parsed.length === 0) return null;
      const savedMonth = localStorage.getItem('nsx_tm_selected_month') || getCurrentMonthKey();
      const savedMode = localStorage.getItem('nsx_tm_view_mode');
      const mode: NSXTMViewMode =
        savedMode === 'ALL' || savedMode === 'ĐỨC' || savedMode === 'QUÝ' ? savedMode : 'ALL';
      return {
        allEntries: parsed as NSXTMEntry[],
        selectedMonthKey: savedMonth,
        viewMode: mode,
        fileTuoiName: localStorage.getItem('nsx_tm_file_tuoi_name') || '',
        fileKhoName: localStorage.getItem('nsx_tm_file_kho_name') || '',
        fileXayNsxName: localStorage.getItem('nsx_tm_file_xay_nsx_name') || '',
        trauGheUnitPrice: readStoredPrice(TRAU_GHE_PRICE_STORAGE_KEY, DEFAULT_NSX_TM_TRAU_GHE_PRICE),
        sayXeUnitPrice: readStoredPrice(SAY_XE_PRICE_STORAGE_KEY, DEFAULT_NSX_TM_SAY_XE_PRICE),
        sayGheUnitPrice: readStoredPrice(SAY_GHE_PRICE_STORAGE_KEY, DEFAULT_NSX_TM_SAY_GHE_PRICE),
      };
    } catch {
      return null;
    }
  }, []);

  const handleHydrateNhapNSXTM = useCallback((saved: NhapNSXTMSavedPayload | null) => {
    if (saved) {
      const hasSavedXe =
        typeof saved.sayXeUnitPrice === 'number' &&
        Number.isFinite(saved.sayXeUnitPrice) &&
        saved.sayXeUnitPrice >= 0;
      const hasSavedGhe =
        typeof saved.sayGheUnitPrice === 'number' &&
        Number.isFinite(saved.sayGheUnitPrice) &&
        saved.sayGheUnitPrice >= 0;

      const nextXe = hasSavedXe
        ? Math.round(saved.sayXeUnitPrice!)
        : readStoredPrice(SAY_XE_PRICE_STORAGE_KEY, DEFAULT_NSX_TM_SAY_XE_PRICE);
      const nextGhe = hasSavedGhe
        ? Math.round(saved.sayGheUnitPrice!)
        : readStoredPrice(SAY_GHE_PRICE_STORAGE_KEY, DEFAULT_NSX_TM_SAY_GHE_PRICE);

      setSayXeUnitPrice(nextXe);
      setSayGheUnitPrice(nextGhe);
      setSayXePriceText(String(nextXe));
      setSayGhePriceText(String(nextGhe));
      sayXeUnitPriceRef.current = nextXe;
      sayGheUnitPriceRef.current = nextGhe;
      writeStoredPrice(SAY_XE_PRICE_STORAGE_KEY, nextXe);
      writeStoredPrice(SAY_GHE_PRICE_STORAGE_KEY, nextGhe);

      if (Array.isArray(saved.allEntries)) {
        const hydratedEntries =
          hasSavedXe || hasSavedGhe
            ? applySayUnitPricesToEntries(saved.allEntries, nextXe, nextGhe)
            : saved.allEntries;
        setAllEntries(hydratedEntries);
      }
      if (saved.selectedMonthKey) setSelectedMonthKey(saved.selectedMonthKey);
      if (saved.viewMode === 'ALL' || saved.viewMode === 'ĐỨC' || saved.viewMode === 'QUÝ') {
        setViewMode(saved.viewMode);
      }
      if (typeof saved.fileTuoiName === 'string') setFileTuoiName(saved.fileTuoiName);
      if (typeof saved.fileKhoName === 'string') setFileKhoName(saved.fileKhoName);
      if (typeof saved.fileXayNsxName === 'string') setFileXayNsxName(saved.fileXayNsxName);
      if (Array.isArray(saved.deletedSourceKeys)) setDeletedSourceKeys(saved.deletedSourceKeys);
      if (
        typeof saved.trauGheUnitPrice === 'number' &&
        Number.isFinite(saved.trauGheUnitPrice) &&
        saved.trauGheUnitPrice >= 0
      ) {
        const nextTrau = Math.round(saved.trauGheUnitPrice);
        setTrauGheUnitPrice(nextTrau);
        trauGheUnitPriceRef.current = nextTrau;
        writeStoredPrice(TRAU_GHE_PRICE_STORAGE_KEY, nextTrau);
      }
    }
    setNsxDbReady(true);
  }, []);

  const {
    saveStatus,
    lastSavedAt,
    saveError,
    flushNow,
    retrySave,
    resetSavedState,
  } = usePayrollAutoSave<NhapNSXTMSavedPayload>({
    tabKey: 'nhap_nsx_tm',
    monthKey: 'global',
    payload: nsxAutoSavePayload,
    enabled: true,
    legacyLocalStorageReader: readLegacyNhapNSXTM,
    onHydrate: handleHydrateNhapNSXTM,
  });

  // ─── Tự động lưu bảng kê vào localStorage mỗi khi có thay đổi (mirror) ──
  useEffect(() => {
    try {
      if (allEntries.length > 0) {
        localStorage.setItem('nsx_tm_payroll_entries', JSON.stringify(allEntries));
      }
    } catch (e) {
      console.error('Lỗi lưu nsx_tm_payroll_entries:', e);
    }
  }, [allEntries]);

  useEffect(() => {
    if (selectedMonthKey) {
      try {
        localStorage.setItem('nsx_tm_selected_month', selectedMonthKey);
      } catch {}
    }
  }, [selectedMonthKey]);

  useEffect(() => {
    if (viewMode) {
      try {
        localStorage.setItem('nsx_tm_view_mode', viewMode);
      } catch {}
    }
  }, [viewMode]);

  useEffect(() => {
    if (fileTuoiName) {
      try {
        localStorage.setItem('nsx_tm_file_tuoi_name', fileTuoiName);
      } catch {}
    }
  }, [fileTuoiName]);

  useEffect(() => {
    if (fileKhoName) {
      try {
        localStorage.setItem('nsx_tm_file_kho_name', fileKhoName);
      } catch {}
    }
  }, [fileKhoName]);

  useEffect(() => {
    if (fileXayNsxName) {
      try {
        localStorage.setItem('nsx_tm_file_xay_nsx_name', fileXayNsxName);
      } catch {}
    }
  }, [fileXayNsxName]);

  // Xóa toàn bộ dữ liệu bảng kê để nạp file mới từ đầu
  const handleClearAllEntries = async () => {
    if (window.confirm('Bạn có chắc muốn xóa sạch toàn bộ bảng kê hiện tại để bắt đầu nạp lại file mới không?')) {
      setAllEntries([]);
      setDeletedSourceKeys([]);
      setFileTuoiName('');
      setFileKhoName('');
      setFileXayNsxName('');
      localStorage.removeItem('nsx_tm_payroll_entries');
      localStorage.removeItem('nsx_tm_file_tuoi_name');
      localStorage.removeItem('nsx_tm_file_kho_name');
      localStorage.removeItem('nsx_tm_file_xay_nsx_name');
      await resetSavedState();
    }
  };

  // ─── Danh sách các tháng có dữ liệu ─────────────────────────────────────
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    allEntries.forEach((e) => {
      const parts = (e.date || '').split('/');
      if (parts.length === 3) {
        set.add(`${parts[1]}/${parts[2]}`);
      }
    });
    const arr = Array.from(set);
    arr.sort((a, b) => {
      const [m1, y1] = a.split('/').map(Number);
      const [m2, y2] = b.split('/').map(Number);
      return new Date(y2, m2 - 1).getTime() - new Date(y1, m1 - 1).getTime();
    });
    return arr.length > 0 ? arr : ['10/2026'];
  }, [allEntries]);

  const [prevMonthsKey, setPrevMonthsKey] = useState<string>('');
  const monthsKey = availableMonths.join(',');
  if (monthsKey !== prevMonthsKey) {
    setPrevMonthsKey(monthsKey);
    if (availableMonths.length > 0 && !availableMonths.includes(selectedMonthKey)) {
      setSelectedMonthKey(availableMonths[0]);
    }
  }

  // ─── Lọc theo tháng sấy đã chọn và SẮP XẾP TỪ NGÀY 1 ĐẾN 30/31 ─────────
  const monthEntries = useMemo(() => {
    if (!selectedMonthKey) return allEntries;
    const filtered = allEntries.filter((e) => {
      const parts = (e.date || '').split('/');
      if (parts.length !== 3) return false;
      return `${parts[1]}/${parts[2]}` === selectedMonthKey;
    });

    const parseDateKey = (dateStr?: string) => {
      if (!dateStr) return 0;
      const parts = dateStr.trim().split('/');
      if (parts.length >= 3) {
        const d = parseInt(parts[0], 10) || 0;
        const m = parseInt(parts[1], 10) || 0;
        let y = parseInt(parts[2], 10) || 0;
        if (y < 100) y += 2000;
        return y * 10000 + m * 100 + d;
      }
      return 0;
    };

    return filtered.sort((a, b) => parseDateKey(a.date) - parseDateKey(b.date));
  }, [allEntries, selectedMonthKey]);

  // Lọc theo chế độ xem (ALL / ĐỨC / QUÝ)
  const currentEntries = useMemo(() => {
    if (viewMode === 'ALL') return monthEntries;
    return monthEntries.filter((e) => e.team === viewMode);
  }, [monthEntries, viewMode]);

  // Số lượng theo từng đội trong tháng
  const entriesDuc = useMemo(() => monthEntries.filter((e) => e.team === 'ĐỨC'), [monthEntries]);
  const entriesQuy = useMemo(() => monthEntries.filter((e) => e.team === 'QUÝ'), [monthEntries]);

  // ─── Gom nhóm mẻ theo Ngày Nhập/Xuất ────────────────────────────────────
  const groupedByDate = useMemo(() => {
    const map = new Map<string, NSXTMEntry[]>();
    currentEntries.forEach((e) => {
      const d = e.date || 'Chưa có ngày';
      const arr = map.get(d) || [];
      arr.push(e);
      map.set(d, arr);
    });
    return Array.from(map.entries()).sort((a, b) => {
      const [d1, m1, y1] = a[0].split('/').map(Number);
      const [d2, m2, y2] = b[0].split('/').map(Number);
      return new Date(y1, m1 - 1, d1).getTime() - new Date(y2, m2 - 1, d2).getTime();
    });
  }, [currentEntries]);

  // ─── Thống kê KPI (hàm dùng chung cho Toàn bộ / Đội Đức / Đội Quý) ──────
  const computeStats = (list: NSXTMEntry[]) => {
    let totalKg = 0;
    let totalTons = 0;
    let sayKg = 0;
    let sayTons = 0;
    let sayMoney = 0;
    let khoKg = 0;
    let khoTons = 0;
    let khoMoney = 0;
    let grandMoney = 0;

    list.forEach((e) => {
      totalKg += e.weightKg || 0;
      totalTons += e.roundedTons || 0;
      grandMoney += e.tongThanhTien || 0;

      if (e.source === 'LUA_TUOI') {
        sayKg += e.weightKg || 0;
        sayTons += e.roundedTons || 0;
        sayMoney += e.thanhTienSay || 0;
      } else if (e.source === 'LUA_KHO') {
        khoKg += e.weightKg || 0;
        khoTons += e.roundedTons || 0;
        khoMoney += e.thanhTienLuaKho || 0;
      }
    });

    const otherTons = Math.max(0, totalTons - sayTons - khoTons);
    const otherMoney = Math.max(0, grandMoney - sayMoney - khoMoney);

    return {
      totalEntries: list.length,
      totalKg,
      totalTons,
      sayKg,
      sayTons,
      sayMoney,
      khoKg,
      khoTons,
      khoMoney,
      otherTons,
      otherMoney,
      grandMoney,
    };
  };

  const stats = useMemo(() => computeStats(currentEntries), [currentEntries]);
  const ducStats = useMemo(() => computeStats(entriesDuc), [entriesDuc]);
  const quyStats = useMemo(() => computeStats(entriesQuy), [entriesQuy]);

  // ─── Xử lý Gán Đội ──────────────────────────────────────────────────────
  // 1. Toggle 1 dòng đơn lẻ
  const handleToggleTeam = (id: string) => {
    setAllEntries((prev) =>
      prev.map((e) => {
        if (e.id !== id) return e;
        const nextTeam: NSXTMTeamKey = e.team === 'ĐỨC' ? 'QUÝ' : 'ĐỨC';
        return { ...e, team: nextTeam, userEdited: true };
      })
    );
  };

  // 2. Gán cả ngày cho 1 đội
  const handleAssignDayTeam = (dateStr: string, team: NSXTMTeamKey) => {
    setAllEntries((prev) =>
      prev.map((e) => {
        if (e.date !== dateStr) return e;
        return { ...e, team, userEdited: true };
      })
    );
  };

  // 3. Gán tự động xen kẽ 2 ngày (2 ngày ĐỨC, 2 ngày QUÝ)
  const handleAssignAlternating2Days = () => {
    setAllEntries((prev) => autoAssignAlternating2Days(prev));
  };

  // 4. Gán tự động xen kẽ 1 ngày (chẵn/lẻ)
  const handleAssignAlternating1Day = () => {
    setAllEntries((prev) => autoAssignAlternating1Day(prev));
  };

  // 5. Cập nhật câu mô tả công việc hoặc số lượng
  const handleUpdateEntryField = <K extends keyof NSXTMEntry>(
    id: string,
    field: K,
    val: K extends 'weightKg' | 'roundedTons' ? number | string : NSXTMEntry[K]
  ) => {
    setAllEntries((prev) =>
      prev.map((e) => {
        if (e.id !== id) return e;
        const updated: NSXTMEntry =
          field === 'weightKg' || field === 'roundedTons'
            ? { ...e, userEdited: true }
            : ({ ...e, [field]: val, userEdited: true } as NSXTMEntry);

        // Nếu sửa số kg hoặc tấn -> tính lại thành tiền cho mọi loại nguồn (Tươi, Khô, Trấu, Vô bồn, Gạo, Thủ công)
        if (field === 'weightKg' || field === 'roundedTons') {
          const parsedVal = Number(val);
          const safeVal = Number.isFinite(parsedVal) ? parsedVal : 0;
          const tons =
            field === 'roundedTons' ? safeVal : roundRiceTons(safeVal);
          if (field === 'weightKg') {
            updated.weightKg = safeVal;
          }
          updated.roundedTons = tons;

          if (updated.source === 'LUA_TUOI') {
            const vType = updated.vehicleType === 'XE' ? 'XE' : 'GHE';
            const unitPrice =
              vType === 'XE'
                ? (updated.unitPriceSayXe ?? sayXeUnitPriceRef.current)
                : (updated.unitPriceSayGhe ?? sayGheUnitPriceRef.current);
            updated.unitPriceSayXe = vType === 'XE' ? unitPrice : 0;
            updated.unitPriceSayGhe = vType === 'GHE' ? unitPrice : 0;
            updated.thanhTienSay = Math.round(tons * unitPrice);
            updated.tongThanhTien = computeNSXTMEntryTotal(updated);
          } else if (updated.source === 'LUA_KHO') {
            const unitPrice = updated.unitPriceLuaKho ?? DEFAULT_NSX_TM_LUA_KHO_PRICE;
            updated.thanhTienLuaKho = Math.round(tons * unitPrice);
            updated.tongThanhTien = computeNSXTMEntryTotal(updated);
          } else if ((updated.unitPriceXuatTrau ?? 0) > 0 || isTrauGheEntry(updated)) {
            const unitPrice = updated.unitPriceXuatTrau ?? trauGheUnitPriceRef.current;
            updated.thanhTienXuatTrau = Math.round(tons * unitPrice);
            updated.tongThanhTien = computeNSXTMEntryTotal(updated);
          } else if (updated.unitPriceVoBon) {
            updated.thanhTienVoBon = Math.round(tons * updated.unitPriceVoBon);
            updated.tongThanhTien = computeNSXTMEntryTotal(updated);
          } else if (updated.unitPriceXuatGao) {
            const bao =
              field === 'weightKg'
                ? Math.round(safeVal / 50) || Math.round(tons * 20)
                : Math.round(tons * 20);
            updated.bagCount = bao;
            updated.thanhTienXuatGao = Math.round(
              bao * updated.unitPriceXuatGao
            );
            updated.tongThanhTien = computeNSXTMEntryTotal(updated);
          } else if (updated.unitPriceLuaKho) {
            updated.thanhTienLuaKho = Math.round(
              tons * updated.unitPriceLuaKho
            );
            updated.tongThanhTien = computeNSXTMEntryTotal(updated);
          } else if (updated.unitPriceSayXe || updated.unitPriceSayGhe) {
            const unitPrice =
              updated.vehicleType === 'XE'
                ? (updated.unitPriceSayXe ?? sayXeUnitPriceRef.current)
                : (updated.unitPriceSayGhe ?? sayGheUnitPriceRef.current);
            updated.thanhTienSay = Math.round(tons * unitPrice);
            updated.tongThanhTien = computeNSXTMEntryTotal(updated);
          }
        }

        return updated;
      })
    );
  };

  // 6. Xóa 1 dòng (đánh dấu sourceKey đã xóa để không bị nạp lại khi upload Excel mới)
  const handleRemoveEntry = (id: string) => {
    const removed = allEntries.find((e) => e.id === id);
    if (removed && !removed.isManual && !removed.splitFromId) {
      const removedKey = removed.sourceKey || buildNsxTmSourceKey(removed, 1);
      setDeletedSourceKeys((prev) => (prev.includes(removedKey) ? prev : [...prev, removedKey]));
    }
    setAllEntries((prev) => prev.filter((e) => e.id !== id));
  };

  // ─── Thêm công việc thủ công ───────────────────────────────────────────
  const syncManualKhoDescription = (
    nextVehicle: string,
    nextVehicleType: NSXTMVehicleType,
    nextRice: string,
    nextCustomer: string,
    dirtyFlag = manualDescDirty
  ) => {
    if (manualType === 'KHO_CHUYEN' && !dirtyFlag) {
      setManualDesc(
        buildDryTransferJobDescription({
          vehicleName: nextVehicle,
          vehicleType: nextVehicleType,
          riceType: nextRice,
          customerName: nextCustomer,
        })
      );
    }
  };

  const handleManualTypeChange = (nextType: 'KHO_CHUYEN' | 'TRAU' | 'GAO' | 'VO_BON' | 'SAY') => {
    setManualType(nextType);
    setManualFeedback(null);
    if (nextType === 'KHO_CHUYEN') {
      setManualUnitPrice(String(DEFAULT_NSX_TM_LUA_KHO_PRICE));
      setManualDescDirty(false);
      setManualDesc(
        buildDryTransferJobDescription({
          vehicleName: manualVehicleName,
          vehicleType: manualVehicleType,
          riceType: manualRiceType,
          customerName: manualCustomer,
        })
      );
    } else {
      setManualDescDirty(false);
      setManualDesc('');
    }
  };

  const submitManualEntry = (keepOpen: boolean) => {
    setManualFeedback(null);
    const kg = parseFloat(manualKg) || 0;
    const customTons = parseFloat(manualTonsOverride.replace(/[^\d.]/g, ''));
    const tons =
      manualType === 'KHO_CHUYEN' && manualTonsOverride.trim() !== '' && Number.isFinite(customTons)
        ? customTons
        : roundRiceTons(kg);

    const computedDesc =
      manualDesc.trim() ||
      (manualType === 'KHO_CHUYEN'
        ? buildDryTransferJobDescription({
            vehicleName: manualVehicleName,
            vehicleType: manualVehicleType,
            riceType: manualRiceType,
            customerName: manualCustomer,
          })
        : '');

    if (!computedDesc) {
      setManualFeedback('Vui lòng nhập nội dung công việc hoặc thông tin phương tiện / loại lúa.');
      return;
    }

    if (manualType === 'KHO_CHUYEN' && tons <= 0) {
      setManualFeedback('Vui lòng nhập Số lượng (Kg) hoặc Số tấn quy đổi > 0.');
      return;
    }

    const unitPriceXe = 0;
    let unitPriceGhe = 0;
    let unitPriceKho = 0;
    let sayMoney = 0;
    let khoMoney = 0;
    let voBonMoney = 0;
    let gaoMoney = 0;
    let trauMoney = 0;
    let manualBagCount = 0;
    let total = 0;

    if (manualType === 'KHO_CHUYEN') {
      unitPriceKho = normalizeNonNegativePrice(manualUnitPrice, DEFAULT_NSX_TM_LUA_KHO_PRICE);
      khoMoney = Math.round(tons * unitPriceKho);
      total = khoMoney;
    } else if (manualType === 'TRAU') {
      trauMoney = Math.round(tons * trauGheUnitPrice);
      total = trauMoney;
    } else if (manualType === 'GAO') {
      manualBagCount = Math.round(kg / 50) || tons * 20;
      gaoMoney = manualBagCount * 1650;
      total = gaoMoney;
    } else if (manualType === 'VO_BON') {
      voBonMoney = tons * 50000;
      total = voBonMoney;
    } else {
      sayMoney = tons * 15000;
      unitPriceGhe = 15000;
      total = sayMoney;
    }

    const facilityClean =
      manualType === 'KHO_CHUYEN'
        ? manualSourceFacility.trim().toUpperCase() || 'CƠ SỞ I'
        : 'NSX TÂN MỸ';

    const newEntry: NSXTMEntry = {
      id: `manual-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      source: manualType === 'KHO_CHUYEN' ? 'LUA_KHO' : 'MANUAL',
      entryOrigin: 'MANUAL',
      sourceFacility: manualType === 'KHO_CHUYEN' ? facilityClean : undefined,
      isManual: true,
      date: manualDate || `01/${getCurrentMonthKey()}`,
      team: manualTeam,
      customerName: manualType === 'KHO_CHUYEN' ? manualCustomer.trim() : '',
      riceType:
        manualType === 'TRAU'
          ? 'Trấu'
          : manualType === 'GAO'
          ? 'Gạo lứt'
          : manualType === 'KHO_CHUYEN'
          ? manualRiceType.trim()
          : '',
      vehicleName: manualType === 'KHO_CHUYEN' ? manualVehicleName.trim() : '',
      vehicleType: manualType === 'KHO_CHUYEN' ? manualVehicleType : 'GHE',
      jobDescription: computedDesc,
      weightKg: kg > 0 ? kg : Math.round(tons * 1000),
      roundedTons: tons,
      bagCount: manualBagCount,
      unitPriceSayXe: unitPriceXe,
      unitPriceSayGhe: unitPriceGhe,
      thanhTienSay: sayMoney,
      unitPriceLuaKho: unitPriceKho,
      thanhTienLuaKho: khoMoney,
      unitPriceVoBon: manualType === 'VO_BON' ? 50000 : 0,
      thanhTienVoBon: voBonMoney,
      unitPriceXuatGao: manualType === 'GAO' ? 1650 : 0,
      thanhTienXuatGao: gaoMoney,
      unitPriceXuatTrau: manualType === 'TRAU' ? trauGheUnitPrice : 0,
      thanhTienXuatTrau: trauMoney,
      tongThanhTien: total,
      facility: facilityClean,
      note:
        manualType === 'KHO_CHUYEN'
          ? `Nhập tay từ ${facilityClean} chuyển xuống NSX TM`
          : undefined,
    };

    setAllEntries((prev) => [newEntry, ...prev]);

    if (keepOpen) {
      setManualVehicleName('');
      setManualCustomer('');
      setManualRiceType('');
      setManualKg('');
      setManualTonsOverride('');
      setManualDesc('');
      setManualDescDirty(false);
      setManualFeedback(
        `✅ Đã thêm "${computedDesc}" (${tons} tấn). Tiếp tục nhập chuyến tiếp theo bên dưới.`
      );
    } else {
      setManualVehicleName('');
      setManualCustomer('');
      setManualRiceType('');
      setManualDesc('');
      setManualDescDirty(false);
      setManualKg('');
      setManualTonsOverride('');
      setShowAddManual(false);
    }
  };

  const handleAddManualEntry = (e: React.FormEvent) => {
    e.preventDefault();
    submitManualEntry(false);
  };

  // ─── Xử lý Tách Mẻ & Điền Thêm Thông Tin Mẻ Sấy Dở Dang (NSX TM) ──────────
  // 1. Mở modal khi bấm dấu + ở trước Ngày Nhập của 1 mẻ cụ thể
  const handleOpenSplitModal = (entry: NSXTMEntry) => {
    const otherTeam: NSXTMTeamKey = entry.team === 'ĐỨC' ? 'QUÝ' : 'ĐỨC';
    const teamLabel = otherTeam === 'ĐỨC' ? 'Đội Đức' : 'Đội Quý';
    const isKho = entry.source === 'LUA_KHO';
    const unitPrice = isKho
      ? (entry.unitPriceLuaKho ?? DEFAULT_NSX_TM_LUA_KHO_PRICE)
      : (entry.vehicleType === 'XE'
          ? (entry.unitPriceSayXe ?? sayXeUnitPriceRef.current)
          : (entry.unitPriceSayGhe ?? sayGheUnitPriceRef.current));

    const autoDesc = isKho
      ? `Nhập ${entry.vehicleName || 'ghe'} Lúa khô ${entry.riceType || ''} của ${entry.customerName || ''} (Làm tiếp)`
      : `Nhập ${entry.vehicleType === 'XE' ? '1 xe' : 'ghe'} ${entry.vehicleName || ''} ${entry.riceType || ''} của ${entry.customerName || ''} (Làm tiếp)`;

    setSplitModal({
      isOpen: true,
      mode: 'SPLIT',
      sourceEntry: entry,
      date: entry.date,
      team: otherTeam,
      customerName: entry.customerName || '',
      riceType: entry.riceType || '',
      vehicleName: entry.vehicleName || '',
      vehicleType: entry.vehicleType || 'XE',
      sourceType: isKho ? 'LUA_KHO' : 'LUA_TUOI',
      sourceFacility: entry.sourceFacility || entry.facility || '',
      tons: '',
      kg: '',
      unitPrice: String(unitPrice),
      jobDescription: autoDesc,
      note: `Làm tiếp mẻ ${entry.customerName || ''} (${entry.roundedTons}t) ngày ${entry.date || ''} cho ${teamLabel}`,
      autoDeductOrigin: true,
    });
  };

  // 2. Mở modal khi bấm dấu + ở Header nhóm ngày
  const handleOpenAddDayModal = (dateStr: string) => {
    setSplitModal({
      isOpen: true,
      mode: 'ADD_NEW',
      sourceEntry: undefined,
      date: dateStr,
      team: 'ĐỨC',
      customerName: '',
      riceType: 'OM18',
      vehicleName: '',
      vehicleType: 'XE',
      sourceType: 'LUA_TUOI',
      sourceFacility: '',
      tons: '',
      kg: '',
      unitPrice: String(sayXeUnitPriceRef.current),
      jobDescription: 'Nhập 1 xe L5451 phát sinh',
      note: `Nhập sấy phát sinh ngày ${dateStr} - Đội Đức`,
      autoDeductOrigin: false,
    });
  };

  // 2b. Chuyển đổi đội trong modal và tự động cập nhật lại câu ghi chú
  const handleSelectTeamInModal = (newTeam: NSXTMTeamKey) => {
    setSplitModal((prev) => {
      let nextNote = prev.note;
      const teamLabel = newTeam === 'ĐỨC' ? 'Đội Đức' : 'Đội Quý';
      const prevTeamLabel = newTeam === 'ĐỨC' ? 'Đội Quý' : 'Đội Đức';

      if (!nextNote.trim() || nextNote.includes(prevTeamLabel)) {
        if (prev.mode === 'SPLIT' && prev.sourceEntry) {
          nextNote = `Làm tiếp mẻ ${prev.sourceEntry.customerName || ''} (${prev.sourceEntry.roundedTons}t) ngày ${prev.sourceEntry.date || ''} cho ${teamLabel}`;
        } else {
          nextNote = `Nhập sấy phát sinh ngày ${prev.date} - ${teamLabel}`;
        }
      }

      return {
        ...prev,
        team: newTeam,
        note: nextNote,
      };
    });
  };

  // 3. Xác nhận thêm / tách mẻ từ modal
  const handleSubmitSplitModal = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const tonsNum = parseFloat(splitModal.tons.replace(/[^\d.]/g, '')) || 0;
    if (!splitModal.date.trim()) {
      alert('Vui lòng nhập Ngày nhập sấy!');
      return;
    }
    if (tonsNum <= 0) {
      alert('Vui lòng nhập Số tấn lớn hơn 0!');
      return;
    }

    const parsedPrice = parseInt(splitModal.unitPrice.replace(/\D/g, ''), 10);
    const fallbackSplitPrice =
      splitModal.sourceType === 'LUA_KHO'
        ? DEFAULT_NSX_TM_LUA_KHO_PRICE
        : (splitModal.vehicleType === 'XE' ? sayXeUnitPriceRef.current : sayGheUnitPriceRef.current);
    const priceNum = Number.isFinite(parsedPrice) ? parsedPrice : fallbackSplitPrice;
    const kgNum = parseInt(splitModal.kg.replace(/\D/g, ''), 10) || Math.round(tonsNum * 1000);
    const money = Math.round(tonsNum * priceNum);

    if (splitModal.mode === 'SPLIT' && splitModal.sourceEntry) {
      const src = splitModal.sourceEntry;
      const originTons = src.roundedTons;

      // Nếu tick tự động trừ mẻ gốc
      if (splitModal.autoDeductOrigin) {
        const remainingTons = Math.max(0, originTons - tonsNum);
        setAllEntries((prev) =>
          prev.map((item) => {
            if (item.id !== src.id) return item;
            const updated: NSXTMEntry = { ...item, userEdited: true };
            updated.roundedTons = remainingTons;
            updated.weightKg = Math.max(0, updated.weightKg - kgNum);
            if (updated.source === 'LUA_TUOI') {
              const uPrice =
                updated.vehicleType === 'XE'
                  ? (updated.unitPriceSayXe ?? sayXeUnitPriceRef.current)
                  : (updated.unitPriceSayGhe ?? sayGheUnitPriceRef.current);
              updated.thanhTienSay = Math.round(remainingTons * uPrice);
              updated.tongThanhTien = computeNSXTMEntryTotal(updated);
            } else if (updated.source === 'LUA_KHO') {
              const uPrice = updated.unitPriceLuaKho ?? DEFAULT_NSX_TM_LUA_KHO_PRICE;
              updated.thanhTienLuaKho = Math.round(remainingTons * uPrice);
              updated.tongThanhTien = computeNSXTMEntryTotal(updated);
            }
            return updated;
          })
        );
      }

      const facilityTag =
        splitModal.sourceFacility.trim() ||
        src.sourceFacility ||
        src.facility ||
        'NSX TÂN MỸ';

      const newEntryId = `split-nsxtm-${src.id}-${Date.now()}`;
      const newEntry: NSXTMEntry = {
        id: newEntryId,
        source: splitModal.sourceType,
        entryOrigin: 'MANUAL',
        sourceFacility: splitModal.sourceFacility.trim() || src.sourceFacility,
        date: splitModal.date.trim(),
        team: splitModal.team,
        customerName: splitModal.customerName.trim() || src.customerName,
        riceType: splitModal.riceType.trim() || src.riceType,
        vehicleName: splitModal.vehicleName.trim() || src.vehicleName,
        vehicleType: splitModal.vehicleType,
        jobDescription: splitModal.jobDescription.trim() || src.jobDescription,
        weightKg: kgNum,
        roundedTons: tonsNum,
        unitPriceSayXe: splitModal.sourceType === 'LUA_TUOI' && splitModal.vehicleType === 'XE' ? priceNum : 0,
        unitPriceSayGhe: splitModal.sourceType === 'LUA_TUOI' && splitModal.vehicleType === 'GHE' ? priceNum : 0,
        thanhTienSay: splitModal.sourceType === 'LUA_TUOI' ? money : 0,
        unitPriceLuaKho: splitModal.sourceType === 'LUA_KHO' ? priceNum : 0,
        thanhTienLuaKho: splitModal.sourceType === 'LUA_KHO' ? money : 0,
        tongThanhTien: money,
        note: splitModal.note.trim() || 'Tách mẻ làm tiếp',
        isManual: true,
        userEdited: true,
        splitFromId: src.id,
        originalTonsBeforeSplit: originTons,
        facility: facilityTag,
      };

      setAllEntries((prev) => [newEntry, ...prev]);
    } else {
      const facilityTag =
        splitModal.sourceFacility.trim() ||
        (splitModal.sourceType === 'LUA_KHO' ? 'CƠ SỞ I' : 'NSX TÂN MỸ');
      const newEntryId = `manual-nsxtm-${Date.now()}`;
      const newEntry: NSXTMEntry = {
        id: newEntryId,
        source: splitModal.sourceType,
        entryOrigin: 'MANUAL',
        sourceFacility: splitModal.sourceFacility.trim() || undefined,
        date: splitModal.date.trim(),
        team: splitModal.team,
        customerName: splitModal.customerName.trim() || 'Khách thêm ngoài',
        riceType: splitModal.riceType.trim() || 'OM18',
        vehicleName: splitModal.vehicleName.trim(),
        vehicleType: splitModal.vehicleType,
        jobDescription:
          splitModal.jobDescription.trim() ||
          (splitModal.sourceType === 'LUA_KHO'
            ? buildDryTransferJobDescription({
                vehicleName: splitModal.vehicleName,
                vehicleType: splitModal.vehicleType,
                riceType: splitModal.riceType,
                customerName: splitModal.customerName,
              })
            : `Nhập ${splitModal.vehicleName || ''} ${splitModal.riceType || ''}`),
        weightKg: kgNum,
        roundedTons: tonsNum,
        unitPriceSayXe: splitModal.sourceType === 'LUA_TUOI' && splitModal.vehicleType === 'XE' ? priceNum : 0,
        unitPriceSayGhe: splitModal.sourceType === 'LUA_TUOI' && splitModal.vehicleType === 'GHE' ? priceNum : 0,
        thanhTienSay: splitModal.sourceType === 'LUA_TUOI' ? money : 0,
        unitPriceLuaKho: splitModal.sourceType === 'LUA_KHO' ? priceNum : 0,
        thanhTienLuaKho: splitModal.sourceType === 'LUA_KHO' ? money : 0,
        tongThanhTien: money,
        note: splitModal.note.trim(),
        isManual: true,
        facility: facilityTag,
      };

      setAllEntries((prev) => [newEntry, ...prev]);
    }

    setSplitModal((prev) => ({ ...prev, isOpen: false }));
  };

  // 4. Xóa mẻ và khôi phục số tấn nếu là mẻ tách
  const handleDeleteEntryWithRestore = (entry: NSXTMEntry) => {
    if (!window.confirm(`Bạn có chắc muốn xóa dòng "${entry.jobDescription || entry.customerName}" (${entry.roundedTons} tấn) không?`)) return;

    if (entry.splitFromId && entry.originalTonsBeforeSplit !== undefined) {
      if (window.confirm(`Mẻ này được tách từ mẻ gốc. Bạn có muốn hoàn trả lại ${entry.roundedTons} tấn cho mẻ gốc không?`)) {
        setAllEntries((prev) =>
          prev.map((item) => {
            if (item.id !== entry.splitFromId) return item;
            const updated = { ...item };
            const restoredTons = updated.roundedTons + entry.roundedTons;
            updated.roundedTons = restoredTons;
            updated.weightKg = updated.weightKg + entry.weightKg;
            if (updated.source === 'LUA_TUOI') {
              const uPrice =
                updated.vehicleType === 'XE'
                  ? (updated.unitPriceSayXe ?? sayXeUnitPriceRef.current)
                  : (updated.unitPriceSayGhe ?? sayGheUnitPriceRef.current);
              updated.thanhTienSay = Math.round(restoredTons * uPrice);
              updated.tongThanhTien = computeNSXTMEntryTotal(updated);
            } else if (updated.source === 'LUA_KHO') {
              const uPrice = updated.unitPriceLuaKho ?? DEFAULT_NSX_TM_LUA_KHO_PRICE;
              updated.thanhTienLuaKho = Math.round(restoredTons * uPrice);
              updated.tongThanhTien = computeNSXTMEntryTotal(updated);
            }
            return updated;
          })
        );
      }
    }

    handleRemoveEntry(entry.id);
  };

  // ─── Nạp dữ liệu mẫu tháng 10 ──────────────────────────────────────────
  const handleLoadSampleData = async () => {
    setIsParsing(true);
    setParsingType('SAMPLE');
    setParseError(null);
    try {
      const res = await fetch('/api/rice-payroll/nsx-tm-parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useSample: true }),
      });
      if (!res.ok) {
        const text = await res.text();
        let errMsg = 'Không thể nạp dữ liệu mẫu';
        try {
          const json = JSON.parse(text);
          errMsg = json.error || errMsg;
        } catch {
          errMsg = text || errMsg;
        }
        throw new Error(errMsg);
      }
      const data = await res.json();
      const parsedEntries: NSXTMEntry[] = data.entries || [];
      setAllEntries(
        applySayUnitPricesToEntries(
          parsedEntries,
          sayXeUnitPriceRef.current,
          sayGheUnitPriceRef.current
        )
      );
      setFileTuoiName('THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx (Mẫu)');
      setFileKhoName('THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx (Mẫu)');
      const hasXayNsx = parsedEntries.some((entry) => entry.entryOrigin === 'FILE_XAY_NSX');
      setFileXayNsxName(hasXayNsx ? '1. XAY NONG SAN XANH_2026.xlsx (Mẫu)' : '');
    } catch (err) {
      setParseError((err as Error).message);
    } finally {
      setIsParsing(false);
      setParsingType(null);
    }
  };

  // ─── Upload file Lúa Tươi, Lúa Khô và/hoặc File Xay NSX ─────────────────
  const handleUploadFiles = async (
    fileTuoi?: File | null,
    fileKho?: File | null,
    fileXayNsx?: File | null
  ) => {
    if (!fileTuoi && !fileKho && !fileXayNsx) return;

    setIsParsing(true);
    setParsingType(fileXayNsx ? 'XAY_NSX' : fileTuoi ? 'TUOI' : 'KHO');
    setParseError(null);
    setMergeFeedback(null);

    if (allEntries.length > 0) {
      await recordPayrollSnapshot({
        tabKey: 'nhap_nsx_tm',
        monthKey: selectedMonthKey || getCurrentMonthKey(),
        facilityKey: viewMode === 'ALL' ? 'NSX_TM' : viewMode,
        sourceFileName: [fileTuoiName, fileKhoName, fileXayNsxName].filter(Boolean).join(' + '),
        entryType: 'pre_upload_backup',
        summary: {
          totalBatches: monthEntries.length,
          totalTons: monthEntries.reduce((s, e) => s + (e.roundedTons || 0), 0),
          totalAmount: monthEntries.reduce((s, e) => s + (e.tongThanhTien || 0), 0),
        },
        stateSnapshot: nsxAutoSavePayloadRef.current,
      });
    }

    const formData = new FormData();
    if (fileTuoi) {
      formData.append('fileTuoi', fileTuoi);
      setFileTuoiName(fileTuoi.name);
      // Gửi tập Mã Lô hiện có từ File Xay NSX để API lọc tránh trùng khi re-upload riêng File Lúa Tươi
      if (!fileXayNsx) {
        const existingXayLots = allEntries
          .filter((item) => item.entryOrigin === 'FILE_XAY_NSX' && Array.isArray(item.lotCodes))
          .flatMap((item) => item.lotCodes || []);
        if (existingXayLots.length > 0) {
          formData.append('existingXayLotCodes', JSON.stringify(Array.from(new Set(existingXayLots))));
        }
      }
    }
    if (fileKho) {
      formData.append('fileKho', fileKho);
      setFileKhoName(fileKho.name);
    }
    if (fileXayNsx) {
      formData.append('fileXayNsx', fileXayNsx);
      setFileXayNsxName(fileXayNsx.name);
    }

    try {
      const res = await fetch('/api/rice-payroll/nsx-tm-parse', {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        const text = await res.text();
        let errMsg = 'Không thể xử lý file tải lên';
        try {
          const json = JSON.parse(text);
          errMsg = json.error || errMsg;
        } catch {
          errMsg = text || errMsg;
        }
        throw new Error(errMsg);
      }
      const data = await res.json();
      const newItems: NSXTMEntry[] = data.entries || [];
      const uploadedOrigins: NSXTMEntryOrigin[] = [];
      if (fileTuoi) uploadedOrigins.push('FILE_TUOI', 'TUOI_CHUYEN_NSX');
      if (fileKho) uploadedOrigins.push('FILE_KHO');
      if (fileXayNsx) uploadedOrigins.push('FILE_XAY_NSX');

      const apiXayLots = new Set<string>(
        Array.isArray(data.xayLotCodes) ? data.xayLotCodes : []
      );

      const merged = mergeNSXTMEntries({
        prevEntries: allEntriesRef.current,
        incomingEntries: newItems,
        uploadedOrigins,
        deletedSourceKeys: deletedSourceKeysRef.current,
        extraXayLotCodes: apiXayLots,
        sayXePrice: sayXeUnitPriceRef.current,
        sayGhePrice: sayGheUnitPriceRef.current,
      });
      allEntriesRef.current = merged.entries;
      setAllEntries(merged.entries);

      setMergeFeedback(
        `Đã trộn an toàn file mới: +${merged.addedCount} dòng mới, cập nhật ${merged.updatedCount} dòng chưa sửa, giữ nguyên ${merged.preservedEditedCount} dòng đã chỉnh & ${merged.preservedArchivedCount} dòng tháng cũ (đã lưu bản dự phòng).`
      );
      setTimeout(() => setMergeFeedback(null), 7000);
    } catch (err) {
      setParseError((err as Error).message);
    } finally {
      setIsParsing(false);
      setParsingType(null);
      if (fileTuoiRef.current) fileTuoiRef.current.value = '';
      if (fileKhoRef.current) fileKhoRef.current.value = '';
      if (fileXayNsxRef.current) fileXayNsxRef.current.value = '';
    }
  };

  // ─── Xuất file Excel đơn lẻ cho 1 đội ──────────────────────────────────
  const exportSingleTeamExcel = async (team: 'ĐỨC' | 'QUÝ') => {
    await flushNow();
    const [mStr, yStr] = selectedMonthKey.split('/');
    const month = parseInt(mStr, 10);
    const year = parseInt(yStr, 10);

    const payload = {
      month,
      year,
      targetTeam: team,
      entries: monthEntries,
      sayXeUnitPrice: sayXeUnitPriceRef.current,
      sayGheUnitPrice: sayGheUnitPriceRef.current,
      preparerName: 'Võ Hoàng Cẩm Tiên',
      approverName: 'Huỳnh Anh Phát Thịnh',
    };

    const res = await fetch('/api/rice-payroll/nsx-tm-export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || `Xuất file Excel Đội ${team} thất bại`);
    }

    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const mm = String(month).padStart(2, '0');
    const filePrefix = team === 'ĐỨC' ? 'LUONG_THANG_DOI_DUC' : 'LUONG_THANG_DOI_QUY';
    const downloadFileName = `${filePrefix}_T${mm}_${year}.xlsx`;
    a.download = downloadFileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);

    const teamEntries = monthEntries.filter((e) => e.team === team);
    void recordPayrollExportHistory({
      tabKey: 'nhap_nsx_tm',
      monthKey: selectedMonthKey,
      facilityKey: team,
      fileName: downloadFileName,
      sourceFileName: [fileTuoiName, fileKhoName, fileXayNsxName].filter(Boolean).join(' + '),
      summary: {
        totalBatches: teamEntries.length,
        totalTons: teamEntries.reduce((s, e) => s + (e.roundedTons || 0), 0),
        totalAmount: teamEntries.reduce((s, e) => s + (e.tongThanhTien || 0), 0),
      },
      stateSnapshot: nsxAutoSavePayload,
      exportPayload: payload,
    });
  };

  // ─── Xuất cả 2 file Excel (1 file Đội Đức, 1 file Đội Quý) ─────────────
  const handleExportBothTeams = async () => {
    if (monthEntries.length === 0) {
      alert('Không có mẻ nhập sấy nào trong tháng này để xuất file.');
      return;
    }

    setIsExporting(true);
    setExportError(null);
    setExportStatusText('Đang tạo file Đội Đức...');

    try {
      // 1. Tải file Đội Đức
      await exportSingleTeamExcel('ĐỨC');

      setExportStatusText('Đang tạo file Đội Quý...');
      // Chờ 600ms để trình duyệt tải file 1
      await new Promise((r) => setTimeout(r, 600));

      // 2. Tải file Đội Quý
      await exportSingleTeamExcel('QUÝ');

      setExportStatusText('✅ Đã tải xong 2 file Excel (Đức + Quý)');
      setTimeout(() => setExportStatusText(''), 4000);
    } catch (err) {
      setExportError((err as Error).message);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ─── Header & Upload Inputs ───────────────────────────────────────── */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-xl text-indigo-700 ring-1 ring-indigo-200">
                🏭
              </span>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-slate-900">
                  Nhập Sấy NSX TM (Đội Đức &amp; Đội Quý)
                </h1>
                <p className="text-xs text-slate-500">
                  Kết hợp dữ liệu <strong className="text-slate-700">Lúa Tươi</strong>, <strong className="text-slate-700">Lúa Khô</strong> &amp; <strong className="text-slate-700">File Xay NSX</strong> (CS1/CS2 chuyển xuống) • Phân chia 2 đội • Xuất 2 file Excel
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Input File Lúa Tươi */}
            <input
              type="file"
              ref={fileTuoiRef}
              accept=".xlsx,.xls"
              aria-label="Chọn File Lúa Tươi Excel"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) handleUploadFiles(file, null, null);
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileTuoiRef.current?.click()}
              disabled={isParsing}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold ring-1 shadow-2xs transition-all cursor-pointer ${
                parsingType === 'TUOI'
                  ? 'ring-indigo-400 bg-indigo-50 text-indigo-700 animate-pulse'
                  : 'ring-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50'
              }`}
              title="Tải lên file THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx"
            >
              <span>{parsingType === 'TUOI' ? '⏳' : '🌾'}</span>
              <span>
                {parsingType === 'TUOI'
                  ? 'Đang đọc Lúa Tươi...'
                  : fileTuoiName
                  ? 'Đổi File Lúa Tươi'
                  : 'Tải File Lúa Tươi'}
              </span>
            </button>

            {/* Input File Lúa Khô */}
            <input
              type="file"
              ref={fileKhoRef}
              accept=".xlsx,.xls"
              aria-label="Chọn File Lúa Khô Excel"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) handleUploadFiles(null, file, null);
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileKhoRef.current?.click()}
              disabled={isParsing}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold ring-1 shadow-2xs transition-all cursor-pointer ${
                parsingType === 'KHO'
                  ? 'ring-amber-400 bg-amber-50 text-amber-700 animate-pulse'
                  : 'ring-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50'
              }`}
              title="Tải lên file THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx"
            >
              <span>{parsingType === 'KHO' ? '⏳' : '🌾'}</span>
              <span>
                {parsingType === 'KHO'
                  ? 'Đang đọc Lúa Khô...'
                  : fileKhoName
                  ? 'Đổi File Lúa Khô'
                  : 'Tải File Lúa Khô'}
              </span>
            </button>

            {/* Input File Xay NSX (Lúa khô CS1/CS2 & lò ngoài chuyển xuống xay NSX TM) */}
            <input
              type="file"
              ref={fileXayNsxRef}
              accept=".xlsx,.xls"
              aria-label="Chọn File Xay Nông Sản Xanh Excel"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) handleUploadFiles(null, null, file);
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileXayNsxRef.current?.click()}
              disabled={isParsing}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold ring-1 shadow-2xs transition-all cursor-pointer ${
                parsingType === 'XAY_NSX'
                  ? 'ring-emerald-400 bg-emerald-50 text-emerald-700 animate-pulse'
                  : 'ring-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 disabled:opacity-50'
              }`}
              title="Tải lên file 1. XAY NONG SAN XANH_2026.xlsx (sheet LỨC NSX) để tính công nhập lúa khô chuyển từ CS1/CS2/Lò ngoài xuống NSX TM"
            >
              <span>{parsingType === 'XAY_NSX' ? '⏳' : '🏭'}</span>
              <span>
                {parsingType === 'XAY_NSX'
                  ? 'Đang đọc File Xay NSX...'
                  : fileXayNsxName
                  ? 'Đổi File Xay NSX'
                  : 'Tải File Xay NSX'}
              </span>
            </button>

            {/* Nút nạp dữ liệu mẫu */}
            <button
              onClick={handleLoadSampleData}
              disabled={isParsing}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition-all ${
                parsingType === 'SAMPLE'
                  ? 'border-indigo-400 bg-indigo-100 text-indigo-800 animate-pulse'
                  : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 disabled:opacity-50'
              }`}
              title="Nạp dữ liệu mẫu từ các file có sẵn trên máy (Tháng 10/2026)"
            >
              <span>{parsingType === 'SAMPLE' ? '⏳' : '⚡'}</span>
              <span>{parsingType === 'SAMPLE' ? 'Đang nạp dữ liệu mẫu...' : 'Nạp Dữ Liệu Mẫu'}</span>
            </button>

            {/* Trạng thái tự động lưu */}
            <PayrollSaveStatusBadge
              status={saveStatus}
              lastSavedAt={lastSavedAt}
              error={saveError}
              onRetry={retrySave}
              tabKey="nhap_nsx_tm"
              monthKey={selectedMonthKey}
              onSaveVersion={async (note) => {
                await flushNow();
                const res = await recordPayrollSnapshot({
                  tabKey: 'nhap_nsx_tm',
                  monthKey: selectedMonthKey || getCurrentMonthKey(),
                  facilityKey: viewMode === 'ALL' ? 'NSX_TM' : viewMode,
                  sourceFileName: [fileTuoiName, fileKhoName, fileXayNsxName]
                    .filter(Boolean)
                    .join(' + '),
                  entryType: 'manual_snapshot',
                  note,
                  summary: {
                    totalBatches: monthEntries.length,
                    totalTons: monthEntries.reduce((s, e) => s + (e.roundedTons || 0), 0),
                    totalAmount: monthEntries.reduce((s, e) => s + (e.tongThanhTien || 0), 0),
                  },
                  stateSnapshot: nsxAutoSavePayload,
                });
                return res !== 'error';
              }}
              onRestoreSnapshot={(snap) => {
                handleHydrateNhapNSXTM((snap as NhapNSXTMSavedPayload) || null);
              }}
              onRedownloadExport={async (payload, rec) => {
                await redownloadExcelPost('/api/rice-payroll/nsx-tm-export', payload, rec.fileName);
              }}
            />

            {/* Liên kết nhanh sang Quét Phiếu Cân AI */}
            <Link
              href="/xuat-trau?tab=quet-anh-cu"
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 shadow-2xs hover:bg-amber-100 transition-all cursor-pointer"
              title="Mở tab Quét Phiếu Cân AI để chụp & phân đội phiếu cân xuất trấu (Dữ liệu bảng kê được lưu an toàn)"
            >
              <span>📸</span>
              <span>Sang Quét Phiếu Cân AI</span>
              <span>&rarr;</span>
            </Link>

            {/* Nút xóa làm mới dữ liệu nếu đã có dữ liệu */}
            {allEntries.length > 0 && (
              <button
                type="button"
                onClick={handleClearAllEntries}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 transition-all shadow-2xs cursor-pointer"
                title="Xóa toàn bộ dữ liệu bảng kê hiện tại để nạp lại file mới"
              >
                <span>🗑️</span>
                <span>Làm mới</span>
              </button>
            )}
          </div>
        </div>

        {parseError && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
            {parseError}
          </div>
        )}
        {mergeFeedback && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-800">
            ✅ {mergeFeedback}
          </div>
        )}
      </div>

      {/* ─── Banner Nhận Phiếu Cân từ Tab Quét Phiếu Cân AI ─────────────────── */}
      {transferredSlips.length > 0 && (
        <div className="rounded-2xl border-2 border-emerald-400 bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-100 p-5 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-xl text-white shadow-xs">
                📥
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-emerald-900">
                    Có dữ liệu chuyển từ tab Quét Phiếu Cân AI
                  </span>
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white shadow-2xs">
                    {transferredSlips.length} phiếu cân
                  </span>
                </div>
                <p className="mt-1 text-xs text-emerald-900">
                  Các phiếu cân đã được bạn chọn sẵn đội:
                  <span className="ml-1.5 font-bold text-blue-700">
                    🔵 {transferredSlips.filter((s) => s.team === 'ĐỨC').length} mẻ Đội Đức
                  </span>
                  <span className="mx-1.5 text-slate-400">•</span>
                  <span className="font-bold text-emerald-700">
                    🟢 {transferredSlips.filter((s) => s.team === 'QUÝ').length} mẻ Đội Quý
                  </span>
                  . Bạn có muốn nạp vào bảng lương NSX TM ngay không?
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 sm:self-center">
              <button
                type="button"
                onClick={handleAcceptTransferredSlips}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-md hover:bg-emerald-700 active:scale-95 transition-all"
              >
                <span>📥</span>
                <span>Nạp Ngay Vào Bảng Kê</span>
              </button>
              <button
                type="button"
                onClick={handleDismissTransferredSlips}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-all"
                title="Bỏ qua và không nạp các phiếu này"
              >
                Bỏ qua
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Thông báo nạp thành công */}
      {transferredToast && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 shadow-2xs">
          {transferredToast}
        </div>
      )}

      {/* Banner tự động đồng bộ mẻ xuất trấu từ CSDL theo tháng */}
      {huskMonthlySyncInfo && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl bg-gradient-to-r from-purple-50 via-indigo-50/70 to-slate-50 border border-purple-200 p-3.5 text-xs text-purple-950 font-medium shadow-2xs">
          <div className="flex items-center gap-2.5">
            <span className="text-xl">🚛</span>
            <div>
              <span>
                Đã tự động điền <strong>{huskMonthlySyncInfo.count} mẻ xuất trấu</strong> Tháng {huskMonthlySyncInfo.monthKey} từ CSDL:
              </span>{' '}
              <span className="inline-flex items-center gap-1.5 ml-1">
                <strong className="text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded-md font-bold">
                  Đội Đức: {huskMonthlySyncInfo.ducCount} mẻ
                </strong>
                •
                <strong className="text-blue-800 bg-blue-100/80 px-2 py-0.5 rounded-md font-bold">
                  Đội Quý: {huskMonthlySyncInfo.quyCount} mẻ
                </strong>
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => syncHuskForMonth(selectedMonthKey)}
            disabled={isSyncingHusk}
            className="rounded-xl bg-white hover:bg-purple-100 text-purple-800 border border-purple-200 px-3 py-1.5 text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs self-end sm:self-auto"
            title="Nhấn để kiểm tra và nạp thêm các mẻ trấu mới nhất từ CSDL"
          >
            <span>{isSyncingHusk ? '⏳' : '↻'}</span>
            <span>Đồng bộ CSDL</span>
          </button>
        </div>
      )}

      {/* ─── Thanh điều khiển Tháng & Phân chia Đội ────────────────────────── */}
      {allEntries.length > 0 && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            {/* Chọn tháng */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 mr-1">
                Tháng sấy:
              </span>
              {availableMonths.map((mk) => (
                <button
                  key={mk}
                  onClick={() => setSelectedMonthKey(mk)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                    selectedMonthKey === mk
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Tháng {mk}
                </button>
              ))}
            </div>

            {/* 3 Chế độ xem Đội */}
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 border border-slate-200">
              <button
                onClick={() => setViewMode('ALL')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all ${
                  viewMode === 'ALL'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                📊 Toàn bộ NSX TM ({monthEntries.length})
              </button>
              <button
                onClick={() => setViewMode('ĐỨC')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all flex items-center gap-1.5 ${
                  viewMode === 'ĐỨC'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-blue-700 hover:bg-blue-50'
                }`}
              >
                <span>🔵</span>
                <span>Đội Anh Đức ({entriesDuc.length})</span>
              </button>
              <button
                onClick={() => setViewMode('QUÝ')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all flex items-center gap-1.5 ${
                  viewMode === 'QUÝ'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                <span>🟢</span>
                <span>Đội Anh Quý ({entriesQuy.length})</span>
              </button>
            </div>

            {/* Nút Xuất 2 File Excel */}
            <div className="flex flex-wrap items-center gap-1.5 self-end lg:self-auto">
              <button
                onClick={handleExportBothTeams}
                disabled={isExporting || monthEntries.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50 transition-all"
                title="Tải về 2 file Excel riêng biệt: 1 file Đội Đức & 1 file Đội Quý"
              >
                <span>📥</span>
                <span>
                  {isExporting ? (exportStatusText || 'Đang xuất...') : 'Xuất 2 File Excel (Đức + Quý)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => exportSingleTeamExcel('ĐỨC')}
                disabled={isExporting || monthEntries.length === 0}
                className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-50 transition-all"
                title="Tải riêng file Excel Đội Đức"
              >
                <span>📄</span>
                <span>File Đức</span>
              </button>

              <button
                type="button"
                onClick={() => exportSingleTeamExcel('QUÝ')}
                disabled={isExporting || monthEntries.length === 0}
                className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 transition-all"
                title="Tải riêng file Excel Đội Quý"
              >
                <span>📄</span>
                <span>File Quý</span>
              </button>
            </div>
          </div>

          {exportStatusText && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 p-2.5 text-xs font-semibold text-emerald-800 flex items-center justify-between">
              <span className="flex items-center gap-2">
                <span className="animate-spin">⏳</span>
                <span>{exportStatusText}</span>
              </span>
              <span className="text-[10px] text-emerald-600 font-normal">Trình duyệt sẽ tự động tải file về máy</span>
            </div>
          )}

          {/* Công cụ hỗ trợ gán nhanh */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
            <div className="flex items-center gap-2 text-slate-500">
              <span>💡 Mẹo: Nhấp vào nút</span>
              <span className="rounded bg-blue-100 px-1.5 py-0.5 font-bold text-blue-700">ĐỨC</span>
              <span>hoặc</span>
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-700">QUÝ</span>
              <span>để chuyển đội cho từng mẻ, hoặc gán nhanh cả ngày ở đầu mỗi cụm ngày!</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-xs"
                title="Nhập đơn giá Sấy Xe Lúa Tươi (đ/tấn) — tự động áp dụng xuống toàn bộ các dòng Lúa Tươi Xe, không ảnh hưởng Lúa Khô & Trấu"
              >
                <label
                  htmlFor="nsx-tm-say-xe-price"
                  className="font-bold text-blue-900 whitespace-nowrap"
                >
                  🚛 Giá Xe (Tươi):
                </label>
                <input
                  id="nsx-tm-say-xe-price"
                  name="sayXeUnitPrice"
                  type="number"
                  min={0}
                  step={500}
                  value={sayXePriceText}
                  onChange={(evt) => handleChangeSayXePrice(evt.target.value)}
                  onBlur={handleBlurSayXePrice}
                  className="w-24 rounded border border-blue-300 bg-white px-2 py-0.5 text-right font-mono font-bold tabular-nums text-blue-900 max-sm:text-base focus:border-blue-500 focus:outline-none"
                />
                <span className="font-semibold text-blue-700">đ/tấn</span>
              </div>
              <div
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-200 bg-cyan-50/70 px-2.5 py-1 text-xs"
                title="Nhập đơn giá Sấy Ghe Lúa Tươi (đ/tấn) — tự động áp dụng xuống toàn bộ các dòng Lúa Tươi Ghe, không ảnh hưởng Lúa Khô & Trấu"
              >
                <label
                  htmlFor="nsx-tm-say-ghe-price"
                  className="font-bold text-cyan-900 whitespace-nowrap"
                >
                  🚤 Giá Ghe (Tươi):
                </label>
                <input
                  id="nsx-tm-say-ghe-price"
                  name="sayGheUnitPrice"
                  type="number"
                  min={0}
                  step={500}
                  value={sayGhePriceText}
                  onChange={(evt) => handleChangeSayGhePrice(evt.target.value)}
                  onBlur={handleBlurSayGhePrice}
                  className="w-24 rounded border border-cyan-300 bg-white px-2 py-0.5 text-right font-mono font-bold tabular-nums text-cyan-900 max-sm:text-base focus:border-cyan-500 focus:outline-none"
                />
                <span className="font-semibold text-cyan-700">đ/tấn</span>
              </div>
              {(sayXeUnitPrice !== DEFAULT_NSX_TM_SAY_XE_PRICE ||
                sayGheUnitPrice !== DEFAULT_NSX_TM_SAY_GHE_PRICE) && (
                <button
                  type="button"
                  onClick={handleResetSayPrices}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-all cursor-pointer"
                  title="Khôi phục Giá Xe (25.000) & Giá Ghe (15.000) Lúa Tươi về mặc định"
                >
                  ↺ 25k/15k
                </button>
              )}
              <div
                className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50/70 px-2.5 py-1 text-xs"
                title="Chỉnh đơn giá Trấu Ghe (đ/tấn) — tự động tính lại toàn bộ các dòng Trấu Ghe"
              >
                <label
                  htmlFor="nsx-tm-trau-ghe-price"
                  className="font-bold text-purple-900 whitespace-nowrap"
                >
                  Giá Trấu Ghe:
                </label>
                <input
                  id="nsx-tm-trau-ghe-price"
                  name="trauGheUnitPrice"
                  type="number"
                  min={0}
                  step={500}
                  value={trauGheUnitPrice}
                  onChange={(evt) => handleUpdateTrauGhePrice(evt.target.value)}
                  className="w-24 rounded border border-purple-300 bg-white px-2 py-0.5 text-right font-mono font-bold tabular-nums text-purple-900 max-sm:text-base focus:border-purple-500 focus:outline-none"
                />
                <span className="font-semibold text-purple-700">đ/tấn</span>
              </div>
              <button
                type="button"
                onClick={handleAssignAlternating2Days}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-50 transition-all cursor-pointer"
                title="Gán tự động: 2 ngày ĐỨC, 2 ngày QUÝ luân phiên (giữ nguyên các dòng đã chốt đội từ File Xay NSX)"
              >
                ⚡ Gán xen kẽ 2 ngày (ĐỨC ⇄ QUÝ)
              </button>
              <button
                type="button"
                onClick={handleAssignAlternating1Day}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-all cursor-pointer"
                title="Gán tự động: ngày lẻ = Đội Đức, ngày chẵn = Đội Quý"
              >
                ⚡ Gán xen kẽ 1 ngày
              </button>
              <button
                type="button"
                onClick={() => {
                  setManualFeedback(null);
                  setShowAddManual(!showAddManual);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-all cursor-pointer"
              >
                {showAddManual ? '✕ Đóng form thêm' : '+ Thêm công việc thủ công'}
              </button>
            </div>
          </div>

          {exportError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">
              {exportError}
            </div>
          )}
        </div>
      )}

      {/* ─── Form thêm công việc thủ công ─────────────────────────────────── */}
      {showAddManual && (
        <form
          onSubmit={handleAddManualEntry}
          className="rounded-2xl border-2 border-indigo-200 bg-white p-5 shadow-md space-y-4 text-xs animate-in fade-in duration-150"
        >
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-2">
            <h3 className="font-bold text-slate-800 uppercase tracking-wide">
              Thêm công việc thủ công (Lúa khô CS1/CS2 chuyển xuống, trấu, gạo, lúa nền...)
            </h3>
            {manualFeedback && (
              <span
                role="status"
                aria-live="polite"
                className={`text-xs font-semibold ${
                  manualFeedback.startsWith('✅') ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                {manualFeedback}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label htmlFor="nsx-tm-manual-date" className="block font-bold text-slate-700 mb-1">
                Ngày (dd/mm/yyyy):
              </label>
              <input
                id="nsx-tm-manual-date"
                name="manualDate"
                type="text"
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
                placeholder="01/12/2026"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-medium max-sm:text-base focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="nsx-tm-manual-team" className="block font-bold text-slate-700 mb-1">
                Gán cho đội:
              </label>
              <select
                id="nsx-tm-manual-team"
                name="manualTeam"
                value={manualTeam}
                onChange={(e) => setManualTeam(e.target.value as NSXTMTeamKey)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-bold max-sm:text-base focus:border-indigo-500 focus:outline-none"
              >
                <option value="ĐỨC">Đội Anh Đức</option>
                <option value="QUÝ">Đội Anh Quý</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="nsx-tm-manual-type" className="block font-bold text-slate-700 mb-1">
                Loại công việc:
              </label>
              <select
                id="nsx-tm-manual-type"
                name="manualType"
                value={manualType}
                onChange={(e) =>
                  handleManualTypeChange(
                    e.target.value as 'KHO_CHUYEN' | 'TRAU' | 'GAO' | 'VO_BON' | 'SAY'
                  )
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-bold text-indigo-700 max-sm:text-base focus:border-indigo-500 focus:outline-none"
              >
                <option value="KHO_CHUYEN">Nhập lúa khô chuyển CS1/CS2/Ngoài (20.000đ/tấn)</option>
                <option value="TRAU">Xuất trấu ghe ({formatMoney(trauGheUnitPrice)}đ/tấn)</option>
                <option value="GAO">Xuất gạo lức (1.650đ/bao)</option>
                <option value="VO_BON">Lúa nền vô bồn (50.000đ/tấn)</option>
                <option value="SAY">Sấy khác (15.000đ/tấn)</option>
              </select>
            </div>

            <div>
              <label htmlFor="nsx-tm-manual-kg" className="block font-bold text-slate-700 mb-1">
                Số lượng (Kg):
              </label>
              <input
                id="nsx-tm-manual-kg"
                name="manualKg"
                type="number"
                min={0}
                value={manualKg}
                onChange={(e) => {
                  const val = e.target.value;
                  setManualKg(val);
                  if (manualType === 'KHO_CHUYEN') {
                    const num = parseFloat(val) || 0;
                    setManualTonsOverride(num > 0 ? String(roundRiceTons(num)) : '');
                  }
                }}
                placeholder="VD: 55697"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono font-bold tabular-nums max-sm:text-base focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {manualType === 'KHO_CHUYEN' ? (
              <div>
                <label htmlFor="nsx-tm-manual-tons" className="block font-bold text-slate-700 mb-1">
                  Tấn quy đổi (tự làm tròn):
                </label>
                <input
                  id="nsx-tm-manual-tons"
                  name="manualTons"
                  type="number"
                  min={0}
                  step="any"
                  value={manualTonsOverride}
                  onChange={(e) => setManualTonsOverride(e.target.value)}
                  placeholder="Tự tính từ Kg"
                  className="w-full rounded-lg border border-amber-300 bg-amber-50/40 px-2.5 py-2 font-mono font-bold tabular-nums text-amber-900 max-sm:text-base focus:border-amber-500 focus:outline-none"
                />
              </div>
            ) : (
              <div className="flex items-end">
                <span className="text-[11px] text-slate-500 pb-2">
                  Quy đổi: <strong className="font-mono">{roundRiceTons(parseFloat(manualKg) || 0)}</strong> tấn
                </span>
              </div>
            )}

            {manualType === 'KHO_CHUYEN' && (
              <>
                <div className="sm:col-span-2">
                  <label htmlFor="nsx-tm-manual-facility" className="block font-bold text-slate-700 mb-1">
                    Nơi sấy nguồn (CS1 / CS2 / Lò ngoài):
                  </label>
                  <input
                    id="nsx-tm-manual-facility"
                    name="manualSourceFacility"
                    type="text"
                    value={manualSourceFacility}
                    onChange={(e) => setManualSourceFacility(e.target.value)}
                    placeholder="VD: CƠ SỞ I"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 uppercase font-semibold max-sm:text-base focus:border-indigo-500 focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {['CƠ SỞ I', 'CƠ SỞ II', 'LỢI CHẲNG', 'LỘC TRỜI'].map((facPreset) => (
                      <button
                        key={facPreset}
                        type="button"
                        onClick={() => setManualSourceFacility(facPreset)}
                        className={`rounded px-2 py-0.5 text-[10px] font-bold transition-all cursor-pointer border ${
                          manualSourceFacility.toUpperCase() === facPreset
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-emerald-50 hover:text-emerald-800'
                        }`}
                      >
                        {facPreset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="nsx-tm-manual-vehicle" className="block font-bold text-slate-700 mb-1">
                    Phương tiện chở lúa khô:
                  </label>
                  <div className="flex gap-2">
                    <select
                      id="nsx-tm-manual-vtype"
                      name="manualVehicleType"
                      aria-label="Loại phương tiện"
                      value={manualVehicleType}
                      onChange={(e) => {
                        const nextVt = e.target.value as NSXTMVehicleType;
                        setManualVehicleType(nextVt);
                        syncManualKhoDescription(
                          manualVehicleName,
                          nextVt,
                          manualRiceType,
                          manualCustomer
                        );
                      }}
                      className="rounded-lg border border-slate-300 px-2 py-2 font-bold max-sm:text-base focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="GHE">Ghe/Tàu</option>
                      <option value="XE">Xe</option>
                    </select>
                    <input
                      id="nsx-tm-manual-vehicle"
                      name="manualVehicleName"
                      type="text"
                      value={manualVehicleName}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setManualVehicleName(nextVal);
                        syncManualKhoDescription(
                          nextVal,
                          manualVehicleType,
                          manualRiceType,
                          manualCustomer
                        );
                      }}
                      placeholder="VD: NGUYÊN NGUYÊN 04"
                      className="flex-1 min-w-0 rounded-lg border border-slate-300 px-2.5 py-2 uppercase max-sm:text-base focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="nsx-tm-manual-rice" className="block font-bold text-slate-700 mb-1">
                    Loại lúa:
                  </label>
                  <input
                    id="nsx-tm-manual-rice"
                    name="manualRiceType"
                    type="text"
                    value={manualRiceType}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setManualRiceType(nextVal);
                      syncManualKhoDescription(
                        manualVehicleName,
                        manualVehicleType,
                        nextVal,
                        manualCustomer
                      );
                    }}
                    placeholder="VD: ST25, OM18..."
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 uppercase font-semibold max-sm:text-base focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="nsx-tm-manual-customer" className="block font-bold text-slate-700 mb-1">
                    Khách hàng / Mã hiệu:
                  </label>
                  <input
                    id="nsx-tm-manual-customer"
                    name="manualCustomer"
                    type="text"
                    value={manualCustomer}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setManualCustomer(nextVal);
                      syncManualKhoDescription(
                        manualVehicleName,
                        manualVehicleType,
                        manualRiceType,
                        nextVal
                      );
                    }}
                    placeholder="VD: ĐẠT + DIỄM"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 uppercase max-sm:text-base focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="nsx-tm-manual-price" className="block font-bold text-slate-700 mb-1">
                    Đơn giá (đ/tấn):
                  </label>
                  <input
                    id="nsx-tm-manual-price"
                    name="manualUnitPrice"
                    type="number"
                    min={0}
                    step={500}
                    value={manualUnitPrice}
                    onChange={(e) => setManualUnitPrice(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono font-bold tabular-nums text-emerald-700 max-sm:text-base focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </>
            )}

            <div className={manualType === 'KHO_CHUYEN' ? 'sm:col-span-2 lg:col-span-5' : 'sm:col-span-2 lg:col-span-6'}>
              <label htmlFor="nsx-tm-manual-desc" className="block font-bold text-slate-700 mb-1">
                Nội dung công việc:
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="nsx-tm-manual-desc"
                  name="manualDesc"
                  type="text"
                  value={manualDesc}
                  onChange={(e) => {
                    setManualDesc(e.target.value);
                    setManualDescDirty(e.target.value.trim().length > 0);
                  }}
                  placeholder={
                    manualType === 'KHO_CHUYEN'
                      ? 'Tự sinh: Nhập ghe NGUYÊN NGUYÊN 04 lúa khô ST25 của ĐẠT + DIỄM'
                      : 'VD: Xuất trấu ghe Được Phường, Xuất 1 xe Gạo lứt OM18...'
                  }
                  className="flex-1 min-w-52 rounded-lg border border-slate-300 px-2.5 py-2 max-sm:text-base focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => submitManualEntry(true)}
                  className="rounded-lg bg-emerald-600 px-3 py-2 font-bold text-white hover:bg-emerald-700 transition-all cursor-pointer"
                >
                  + Lưu &amp; Thêm tiếp
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-3.5 py-2 font-bold text-white hover:bg-indigo-700 transition-all cursor-pointer"
                >
                  + Thêm dòng
                </button>
              </div>
              {manualType === 'KHO_CHUYEN' && (
                <div className="mt-1.5 text-[11px] text-emerald-800 font-medium">
                  Tạm tính:{' '}
                  <strong className="font-mono">
                    {manualTonsOverride.trim() !== ''
                      ? parseFloat(manualTonsOverride) || 0
                      : roundRiceTons(parseFloat(manualKg) || 0)}
                  </strong>{' '}
                  tấn &times;{' '}
                  <strong className="font-mono">
                    {formatMoney(normalizeNonNegativePrice(manualUnitPrice, DEFAULT_NSX_TM_LUA_KHO_PRICE))}
                  </strong>{' '}
                  đ ={' '}
                  <strong className="font-mono text-emerald-700">
                    {formatMoney(
                      Math.round(
                        (manualTonsOverride.trim() !== ''
                          ? parseFloat(manualTonsOverride) || 0
                          : roundRiceTons(parseFloat(manualKg) || 0)) *
                          normalizeNonNegativePrice(manualUnitPrice, DEFAULT_NSX_TM_LUA_KHO_PRICE)
                      )
                    )}{' '}
                    đ
                  </strong>
                </div>
              )}
            </div>
          </div>
        </form>
      )}

      {/* ─── KPI Cards ────────────────────────────────────────────────────── */}
      {monthEntries.length > 0 && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {viewMode === 'ALL' ? 'Toàn bộ mẻ sấy NSX TM' : `Mẻ sấy Đội ${viewMode}`}
            </span>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold tracking-tight text-slate-900">{stats.totalEntries}</span>
              <span className="text-xs text-slate-500">mẻ/dòng</span>
            </div>
            <div className="mt-1 text-[11px] text-slate-400">Tổng kg: {formatMoney(stats.totalKg)} kg</div>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Sản lượng quy đổi
            </span>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold tracking-tight text-orange-600">{formatMoney(stats.totalTons)}</span>
              <span className="text-xs text-slate-500">tấn</span>
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Lúa tươi: {stats.sayTons} tấn • Lúa khô: {stats.khoTons} tấn
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Tiền Lúa Tươi + Khô
            </span>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="text-xl font-bold tracking-tight text-indigo-700">
                {formatMoney(stats.sayMoney + stats.khoMoney)}
              </span>
              <span className="text-xs text-slate-500">đ</span>
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Sấy: {formatMoney(stats.sayMoney)} đ • Khô: {formatMoney(stats.khoMoney)} đ
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Tổng Quyết Toán {viewMode === 'ALL' ? 'Cả 2 Đội' : `Đội ${viewMode}`}
            </span>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="text-2xl font-black tracking-tight text-emerald-700">
                {formatMoney(stats.grandMoney)}
              </span>
              <span className="text-xs text-slate-500">đ</span>
            </div>
            <div className="mt-1 text-[11px] text-emerald-600 font-semibold">
              {viewMode === 'ALL'
                ? `Đức: ${formatMoney(ducStats.grandMoney)} đ • Quý: ${formatMoney(quyStats.grandMoney)} đ`
                : `Thực nhận lương Đội ${viewMode}`}
            </div>
          </div>
        </div>
      )}

      {/* ─── Chi Tiết Từng Đội (Đức & Quý) ────────────────────────────────── */}
      {monthEntries.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Đội Anh Đức */}
          <div
            className={`rounded-2xl border p-4 shadow-sm transition-all ${
              viewMode === 'ĐỨC'
                ? 'border-blue-400 bg-blue-50/60 ring-2 ring-blue-500/20'
                : 'border-blue-200/80 bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-base">🔵</span>
                <div>
                  <div className="text-xs font-black uppercase tracking-wider text-blue-900">
                    Chi Tiết Đội Anh Đức
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {ducStats.totalEntries} mẻ • {formatMoney(ducStats.totalTons)} tấn ({formatMoney(ducStats.totalKg)} kg)
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewMode(viewMode === 'ĐỨC' ? 'ALL' : 'ĐỨC')}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  viewMode === 'ĐỨC'
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100'
                }`}
              >
                {viewMode === 'ĐỨC' ? '✓ Đang xem Đội Đức (Bấm về Chung)' : '🔍 Xem & Chỉnh Đội Đức'}
              </button>
            </div>
            <div className="mt-3 flex items-baseline justify-between border-t border-blue-100 pt-2.5">
              <div className="text-[11px] text-slate-600 space-y-0.5">
                <div>
                  Lúa tươi: <strong>{formatMoney(ducStats.sayTons)}T</strong> ({formatMoney(ducStats.sayMoney)} đ)
                </div>
                <div>
                  Lúa khô: <strong>{formatMoney(ducStats.khoTons)}T</strong> ({formatMoney(ducStats.khoMoney)} đ)
                  {ducStats.otherMoney > 0 && (
                    <span>
                      {' '}• Trấu/Khác: <strong>{formatMoney(ducStats.otherTons)}T</strong> ({formatMoney(ducStats.otherMoney)} đ)
                    </span>
                  )}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-bold uppercase text-blue-700">Tổng Tiền Đội Đức</div>
                <div className="text-xl font-black text-blue-900">
                  {formatMoney(ducStats.grandMoney)} <span className="text-xs font-bold">đ</span>
                </div>
              </div>
            </div>
          </div>

          {/* Đội Anh Quý */}
          <div
            className={`rounded-2xl border p-4 shadow-sm transition-all ${
              viewMode === 'QUÝ'
                ? 'border-emerald-400 bg-emerald-50/60 ring-2 ring-emerald-500/20'
                : 'border-emerald-200/80 bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-base">🟢</span>
                <div>
                  <div className="text-xs font-black uppercase tracking-wider text-emerald-900">
                    Chi Tiết Đội Anh Quý
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {quyStats.totalEntries} mẻ • {formatMoney(quyStats.totalTons)} tấn ({formatMoney(quyStats.totalKg)} kg)
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewMode(viewMode === 'QUÝ' ? 'ALL' : 'QUÝ')}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  viewMode === 'QUÝ'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                {viewMode === 'QUÝ' ? '✓ Đang xem Đội Quý (Bấm về Chung)' : '🔍 Xem & Chỉnh Đội Quý'}
              </button>
            </div>
            <div className="mt-3 flex items-baseline justify-between border-t border-emerald-100 pt-2.5">
              <div className="text-[11px] text-slate-600 space-y-0.5">
                <div>
                  Lúa tươi: <strong>{formatMoney(quyStats.sayTons)}T</strong> ({formatMoney(quyStats.sayMoney)} đ)
                </div>
                <div>
                  Lúa khô: <strong>{formatMoney(quyStats.khoTons)}T</strong> ({formatMoney(quyStats.khoMoney)} đ)
                  {quyStats.otherMoney > 0 && (
                    <span>
                      {' '}• Trấu/Khác: <strong>{formatMoney(quyStats.otherTons)}T</strong> ({formatMoney(quyStats.otherMoney)} đ)
                    </span>
                  )}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-bold uppercase text-emerald-700">Tổng Tiền Đội Quý</div>
                <div className="text-xl font-black text-emerald-900">
                  {formatMoney(quyStats.grandMoney)} <span className="text-xs font-bold">đ</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── Bảng Kê Chi Tiết Gom Nhóm Theo Ngày ────────────────────────────── */}
      {monthEntries.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
          <div className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between bg-slate-50/50">
            <div>
              <h2 className="text-sm font-bold text-slate-800">
                Bảng Kê Nhập Sấy NSX TM — Tháng {selectedMonthKey} ({currentEntries.length} mẻ)
              </h2>
              <p className="text-[11px] text-slate-500">
                Đang xem: <strong className="text-indigo-700">{viewMode === 'ALL' ? 'Toàn bộ NSX TM' : `Đội ${viewMode}`}</strong> • Nhấp vào nút Đội ở mỗi dòng để chuyển nhanh
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="rounded-md bg-blue-50 px-2 py-1 text-blue-700 font-bold border border-blue-200">
                Đội Đức: {entriesDuc.length} mẻ
              </span>
              <span className="rounded-md bg-emerald-50 px-2 py-1 text-emerald-700 font-bold border border-emerald-200">
                Đội Quý: {entriesQuy.length} mẻ
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/80 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="py-2.5 px-2 text-center w-10">STT</th>
                  <th className="py-2.5 px-2.5 text-center w-24">Ngày Nhập</th>
                  <th className="py-2.5 px-2 text-center w-24">Đội (Click đổi)</th>
                  <th className="py-2.5 px-2 text-center w-20">Nguồn</th>
                  <th className="py-2.5 px-3">Nội Dung Công Việc (Tự sinh / Sửa)</th>
                  <th className="py-2.5 px-2 text-right w-24">Cân (kg)</th>
                  <th className="py-2.5 px-2 text-right w-20">Tấn</th>
                  <th className="py-2.5 px-2 text-right w-24">Đơn Giá</th>
                  <th className="py-2.5 px-2.5 text-right w-28">Thành Tiền</th>
                  <th className="py-2.5 px-1.5 text-center w-8"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-normal">
                {groupedByDate.map(([dateStr, dayEntries]) => {
                  const dayKg = dayEntries.reduce((s, e) => s + e.weightKg, 0);
                  const dayTons = dayEntries.reduce((s, e) => s + e.roundedTons, 0);
                  const dayMoney = dayEntries.reduce((s, e) => s + e.tongThanhTien, 0);

                  return (
                    <React.Fragment key={dateStr}>
                      {/* Header cụm Ngày */}
                      <tr className="bg-indigo-50/40 border-y border-indigo-100 font-semibold text-slate-800">
                        <td colSpan={5} className="py-2 px-3">
                          <div className="flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              onClick={() => handleOpenAddDayModal(dateStr)}
                              className="inline-flex items-center gap-1 rounded bg-orange-600 hover:bg-orange-700 text-white px-2 py-0.5 text-[11px] font-bold transition-all shadow-2xs cursor-pointer mr-0.5"
                              title={`Thêm mẻ mới vào ngày ${dateStr}`}
                            >
                              <span>+</span>
                              <span>Thêm mẻ</span>
                            </button>
                            <span className="inline-flex items-center gap-1.5 font-bold text-indigo-900">
                              <span>📅</span>
                              <span>Ngày nhập: {dateStr}</span>
                            </span>
                            <span className="text-slate-400">•</span>
                            <span className="text-[11px] text-slate-600">
                              {dayEntries.length} mẻ — {dayTons} tấn ({formatMoney(dayKg)} kg)
                            </span>
                            <span className="text-slate-400">•</span>
                            <span className="text-[11px] font-mono font-bold text-emerald-800">
                              {formatMoney(dayMoney)} đ
                            </span>
                          </div>
                        </td>
                        <td colSpan={5} className="py-2 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5 text-[11px]">
                            <span className="text-slate-500 font-normal">Gán cả ngày:</span>
                            <button
                              type="button"
                              onClick={() => handleAssignDayTeam(dateStr, 'ĐỨC')}
                              className="rounded-md border border-blue-200 bg-white px-2 py-0.5 font-bold text-blue-700 hover:bg-blue-50 transition-all shadow-2xs"
                              title="Gán toàn bộ các mẻ ngày này cho Đội Anh Đức"
                            >
                              🔵 Cho Đội Đức
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAssignDayTeam(dateStr, 'QUÝ')}
                              className="rounded-md border border-emerald-200 bg-white px-2 py-0.5 font-bold text-emerald-700 hover:bg-emerald-50 transition-all shadow-2xs"
                              title="Gán toàn bộ các mẻ ngày này cho Đội Anh Quý"
                            >
                              🟢 Cho Đội Quý
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Các dòng trong ngày */}
                      {dayEntries.map((e, idx) => {
                        const isDuc = e.team === 'ĐỨC';
                        const unitPriceDisplay = e.source === 'LUA_TUOI'
                          ? (e.vehicleType === 'XE'
                              ? `${formatMoney(e.unitPriceSayXe ?? sayXeUnitPrice)} (Xe)`
                              : `${formatMoney(e.unitPriceSayGhe ?? sayGheUnitPrice)} (Ghe)`)
                          : e.source === 'LUA_KHO'
                          ? `${formatMoney(e.unitPriceLuaKho ?? DEFAULT_NSX_TM_LUA_KHO_PRICE)} (Khô)`
                          : e.unitPriceXuatTrau !== undefined && (e.unitPriceXuatTrau > 0 || isTrauGheEntry(e))
                          ? `${formatMoney(e.unitPriceXuatTrau)} (${isTrauGheEntry(e) ? 'Trấu ghe' : 'Trấu'})`
                          : e.unitPriceVoBon
                          ? `${formatMoney(e.unitPriceVoBon)} (Vô bồn)`
                          : e.unitPriceXuatGao
                          ? `${formatMoney(e.unitPriceXuatGao)} (Gạo)`
                          : e.unitPriceSayXe
                          ? `${formatMoney(e.unitPriceSayXe)} (Sấy xe)`
                          : e.unitPriceSayGhe
                          ? `${formatMoney(e.unitPriceSayGhe)} (Sấy ghe)`
                          : '0';

                        return (
                          <tr key={e.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-2 px-2 text-center text-slate-400 font-mono text-[11px]">
                              {String(idx + 1).padStart(2, '0')}
                            </td>
                            <td className="py-2 px-2.5 text-center font-mono text-slate-700">
                              <div className="inline-flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenSplitModal(e)}
                                  className="w-5 h-5 rounded-full bg-orange-100 hover:bg-orange-600 hover:text-white text-orange-700 text-xs font-black flex items-center justify-center border border-orange-300 transition-all shadow-2xs cursor-pointer"
                                  title="Bấm dấu + để điền thêm thông tin / tách mẻ sấy dở dang cho đội khác"
                                >
                                  +
                                </button>
                                <span>{e.date}</span>
                              </div>
                            </td>
                            <td className="py-2 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => handleToggleTeam(e.id)}
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold transition-all shadow-2xs ${
                                  isDuc
                                    ? 'bg-blue-100 text-blue-800 border border-blue-200 hover:bg-blue-200'
                                    : 'bg-emerald-100 text-emerald-800 border border-emerald-200 hover:bg-emerald-200'
                                }`}
                                title="Nhấp để chuyển đổi giữa Đội Đức và Đội Quý"
                              >
                                <span>{isDuc ? '🔵' : '🟢'}</span>
                                <span>{e.team}</span>
                              </button>
                            </td>
                            <td className="py-2 px-2 text-center">
                              <span
                                className={`inline-flex items-center justify-center rounded-md px-2 py-0.5 text-[11px] font-bold shadow-2xs ${
                                  e.source === 'LUA_TUOI'
                                    ? 'bg-cyan-100 text-cyan-900 border border-cyan-400'
                                    : e.source === 'LUA_KHO'
                                    ? 'bg-amber-100 text-amber-900 border border-amber-400'
                                    : e.riceType === 'Trấu'
                                    ? 'bg-purple-100 text-purple-900 border border-purple-300'
                                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                                }`}
                              >
                                {e.source === 'LUA_TUOI' ? 'Tươi' : e.source === 'LUA_KHO' ? 'Khô' : e.riceType === 'Trấu' ? 'Trấu' : 'Khác'}
                              </span>
                            </td>
                            <td className="py-2 px-3">
                              <div className="flex flex-col gap-0.5">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={e.jobDescription}
                                    onChange={(evt) =>
                                      handleUpdateEntryField(e.id, 'jobDescription', evt.target.value)
                                    }
                                    className="w-full rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs text-slate-800 hover:border-slate-300 focus:bg-white focus:border-indigo-500 focus:outline-none"
                                  />
                                  {e.entryOrigin === 'FILE_XAY_NSX' && (
                                    <span
                                      className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300"
                                      title="Đọc từ file 1. XAY NONG SAN XANH_2026.xlsx (sheet LỨC NSX)"
                                    >
                                      🏭 Xay NSX{e.sourceFacility ? ` • ${e.sourceFacility}` : ''}
                                    </span>
                                  )}
                                  {e.entryOrigin === 'TUOI_CHUYEN_NSX' && (
                                    <span
                                      className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold bg-sky-100 text-sky-800 border border-sky-300"
                                      title="Đối chiếu bổ sung từ cột Ngày xay ở NSX trong File Lúa Tươi"
                                    >
                                      🔄 Lúa Tươi → NSX{e.sourceFacility ? ` • ${e.sourceFacility}` : ''}
                                    </span>
                                  )}
                                  {e.isManual && (
                                    <span
                                      className={`shrink-0 rounded px-1.5 py-0.2 text-[10px] font-bold ${
                                        e.splitFromId
                                          ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                          : 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                                      }`}
                                    >
                                      {e.splitFromId
                                        ? '🏷️ Tách mẻ'
                                        : e.source === 'LUA_KHO' && e.sourceFacility
                                        ? `🏷️ Nhập tay • ${e.sourceFacility}`
                                        : '🏷️ Thêm tay'}
                                    </span>
                                  )}
                                </div>
                                {e.note && (
                                  <span className="text-[10px] text-slate-400 italic px-1.5">
                                    📝 {e.note}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2 px-2 text-right font-mono font-medium text-slate-600">
                              {formatMoney(e.weightKg)}
                            </td>
                            <td className="py-2 px-2 text-right">
                              <input
                                type="number"
                                step="any"
                                value={e.roundedTons}
                                onChange={(evt) =>
                                  handleUpdateEntryField(e.id, 'roundedTons', evt.target.value)
                                }
                                className="w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs font-bold text-right text-indigo-700 focus:border-indigo-500 focus:outline-none"
                              />
                            </td>
                            <td className="py-2 px-2 text-right font-mono text-slate-500 text-[11px]">
                              {unitPriceDisplay}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-900">
                              {formatMoney(e.tongThanhTien)}
                            </td>
                            <td className="py-2 px-1.5 text-center">
                              <button
                                type="button"
                                onClick={() => handleDeleteEntryWithRestore(e)}
                                className="rounded p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-600 transition-all cursor-pointer"
                                title="Xóa dòng này (có tùy chọn khôi phục số tấn nếu là mẻ tách)"
                              >
                                ✕
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ─── State trống khi chưa có dữ liệu ──────────────────────────────── */}
      {allEntries.length === 0 && !isParsing && (
        <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white p-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-2xl text-indigo-700">
            🏭
          </div>
          <h3 className="mt-4 text-sm font-bold text-slate-900">
            Chưa có dữ liệu nhập sấy NSX TM
          </h3>
          <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
            Vui lòng nhấn nút <strong className="text-slate-700">Tải File Lúa Tươi</strong>, <strong className="text-slate-700">Tải File Lúa Khô</strong> và <strong className="text-slate-700">Tải File Xay NSX</strong>, hoặc nhấn <strong className="text-slate-700">Nạp Dữ Liệu Mẫu</strong> để tự động trích xuất các mẻ sấy &amp; nhập lúa khô NSX TM của Đội Đức &amp; Đội Quý.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <button
              onClick={handleLoadSampleData}
              className="rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 transition-all"
            >
              ⚡ Nạp Dữ Liệu Mẫu Tháng 10/2026
            </button>
          </div>
        </div>
      )}
      {/* ─── Modal Điền Thêm Thông Tin / Tách Mẻ Sấy Dở Dang (NSX TM) ──────── */}
      {splitModal.isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="nsx-tm-split-modal-title"
          onKeyDown={(evt) => {
            if (evt.key === 'Escape') {
              setSplitModal((prev) => ({ ...prev, isOpen: false }));
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden space-y-0">
            {/* Modal Header */}
            <div className="bg-gradient-to-r from-orange-600 to-amber-600 px-5 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/20 text-base font-bold">
                  ➕
                </span>
                <div>
                  <h3 id="nsx-tm-split-modal-title" className="text-sm font-bold tracking-tight">
                    {splitModal.mode === 'SPLIT'
                      ? 'Điền Thêm Thông Tin / Tách Mẻ Sấy Dở Dang (NSX Tân Mỹ)'
                      : 'Thêm Mẻ Nhập Sấy Mới Vào Ngày (NSX Tân Mỹ)'}
                  </h3>
                  <p className="text-[11px] text-orange-100">
                    {splitModal.mode === 'SPLIT'
                      ? 'Bữa đó sấy chưa hết hoặc qua ngày đội khác vào làm tiếp'
                      : `Thêm dòng mẻ thủ công vào ngày ${splitModal.date}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSplitModal((prev) => ({ ...prev, isOpen: false }))}
                className="h-7 w-7 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center font-bold text-sm transition-all cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleSubmitSplitModal} className="p-5 space-y-4 text-xs">
              {/* Thẻ thông tin mẻ gốc nếu là SPLIT */}
              {splitModal.mode === 'SPLIT' && splitModal.sourceEntry && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                      🌾 Thông tin mẻ gốc đang tách:
                    </span>
                    <span className="rounded bg-amber-200/80 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 font-mono">
                      {splitModal.sourceEntry.source === 'LUA_TUOI' ? 'Lúa Tươi' : 'Lúa Khô'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-slate-700 pt-1">
                    <div>
                      <span className="text-slate-500">Khách hàng: </span>
                      <strong className="text-slate-900">{splitModal.sourceEntry.customerName || '-'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Loại lúa: </span>
                      <strong className="text-slate-900">{splitModal.sourceEntry.riceType || '-'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Phương tiện: </span>
                      <span className="text-slate-800">{splitModal.sourceEntry.vehicleName || '-'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Ngày sấy gốc: </span>
                      <strong className="text-orange-700">{splitModal.sourceEntry.date}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Đội ban đầu: </span>
                      <span className={`inline-flex items-center gap-1 font-bold ${
                        splitModal.sourceEntry.team === 'ĐỨC' ? 'text-blue-700' : 'text-emerald-700'
                      }`}>
                        {splitModal.sourceEntry.team === 'ĐỨC' ? '🔵 Đội Đức' : '🟢 Đội Quý'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Sản lượng gốc: </span>
                      <strong className="text-rose-700 text-sm font-mono">{splitModal.sourceEntry.roundedTons} tấn</strong>
                    </div>
                  </div>
                </div>
              )}

              {/* Chuyển đổi nguồn Lúa Tươi / Lúa Khô chuyển xuống khi ở chế độ ADD_NEW */}
              {splitModal.mode === 'ADD_NEW' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Nguồn công việc phát sinh:
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSplitModal((prev) => ({
                          ...prev,
                          sourceType: 'LUA_TUOI',
                          unitPrice: String(
                            prev.vehicleType === 'XE'
                              ? sayXeUnitPriceRef.current
                              : sayGheUnitPriceRef.current
                          ),
                        }))
                      }
                      className={`rounded-lg py-1.5 px-2.5 font-bold text-xs border transition-all cursor-pointer ${
                        splitModal.sourceType === 'LUA_TUOI'
                          ? 'border-cyan-500 bg-cyan-50 text-cyan-900 ring-2 ring-cyan-400'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      🌾 Lúa Tươi (Sấy tại NSX)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSplitModal((prev) => {
                          const nextFacility = prev.sourceFacility || 'CƠ SỞ I';
                          const autoDryDesc = buildDryTransferJobDescription({
                            vehicleName: prev.vehicleName,
                            vehicleType: prev.vehicleType,
                            riceType: prev.riceType,
                            customerName: prev.customerName,
                          });
                          return {
                            ...prev,
                            sourceType: 'LUA_KHO',
                            sourceFacility: nextFacility,
                            unitPrice: String(DEFAULT_NSX_TM_LUA_KHO_PRICE),
                            jobDescription:
                              prev.jobDescription === 'Nhập 1 xe L5451 phát sinh' ||
                              !prev.jobDescription.trim()
                                ? autoDryDesc
                                : prev.jobDescription,
                          };
                        })
                      }
                      className={`rounded-lg py-1.5 px-2.5 font-bold text-xs border transition-all cursor-pointer ${
                        splitModal.sourceType === 'LUA_KHO'
                          ? 'border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-400'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      🏭 Lúa Khô chuyển xuống (20k)
                    </button>
                  </div>
                  {splitModal.sourceType === 'LUA_KHO' && (
                    <div>
                      <label htmlFor="nsx-tm-modal-facility" className="block font-bold text-slate-700 mb-1">
                        Nơi sấy nguồn (CS1 / CS2 / Lò ngoài):
                      </label>
                      <input
                        id="nsx-tm-modal-facility"
                        name="splitModalSourceFacility"
                        type="text"
                        value={splitModal.sourceFacility}
                        onChange={(e) =>
                          setSplitModal((prev) => ({ ...prev, sourceFacility: e.target.value }))
                        }
                        placeholder="VD: CƠ SỞ I, CƠ SỞ II, LỢI CHẲNG..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 uppercase font-semibold max-sm:text-base focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Hàng 1: Ngày nhập sấy + Chọn Đội */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Ngày nhập sấy <span className="text-rose-500">*</span>:
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="dd/mm/yyyy (vd: 16/11/2026)"
                    value={splitModal.date}
                    onChange={(e) => setSplitModal((prev) => ({ ...prev, date: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-800 focus:border-orange-500 focus:ring-1 focus:ring-orange-500 focus:outline-none"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    Có thể là cùng ngày hoặc ngày hôm sau khi đội khác vào làm
                  </span>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Đội phụ trách <span className="text-rose-500">*</span>:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectTeamInModal('ĐỨC')}
                      className={`rounded-lg py-1.5 px-2 font-bold text-xs flex items-center justify-center gap-1 border transition-all cursor-pointer ${
                        splitModal.team === 'ĐỨC'
                          ? 'border-blue-500 bg-blue-50 text-blue-800 ring-2 ring-blue-400 font-black'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span>🔵</span>
                      <span>Đội Đức</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectTeamInModal('QUÝ')}
                      className={`rounded-lg py-1.5 px-2 font-bold text-xs flex items-center justify-center gap-1 border transition-all cursor-pointer ${
                        splitModal.team === 'QUÝ'
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-800 ring-2 ring-emerald-400 font-black'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span>🟢</span>
                      <span>Đội Quý</span>
                    </button>
                  </div>
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    Đội nhận mẻ / phần việc này
                  </span>
                </div>
              </div>

              {/* Hàng 2: Cân sấy (kg) & Số tấn & Đơn giá */}
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Cân sấy (kg):
                  </label>
                  <input
                    type="text"
                    placeholder="VD: 56355"
                    value={splitModal.kg}
                    onChange={(e) => {
                      const kgVal = e.target.value;
                      const kgNum = parseFloat(kgVal.replace(/[^\d.]/g, '')) || 0;
                      const autoTons = kgNum > 0 ? roundRiceTons(kgNum) : 0;
                      setSplitModal((prev) => ({
                        ...prev,
                        kg: kgVal,
                        tons: autoTons > 0 ? String(autoTons) : (kgVal.trim() === '' ? '' : prev.tons),
                      }));
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-slate-800 focus:border-orange-500 focus:outline-none"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    Nhập kg sẽ tự đổi ra tấn
                  </span>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Số tấn <span className="text-rose-500">*</span>:
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    placeholder="VD: 56"
                    value={splitModal.tons}
                    onChange={(e) => {
                      const val = e.target.value;
                      const num = parseFloat(val.replace(/[^\d.]/g, '')) || 0;
                      setSplitModal((prev) => ({
                        ...prev,
                        tons: val,
                        kg: prev.kg ? prev.kg : (num > 0 ? String(Math.round(num * 1000)) : ''),
                      }));
                    }}
                    className="w-full rounded-lg border-2 border-rose-300 bg-rose-50/30 px-3 py-1.5 font-mono font-bold text-rose-700 focus:border-rose-500 focus:outline-none"
                  />
                  <span className="text-[10px] text-rose-600 font-semibold mt-0.5 block">
                    ✏️ Có thể sửa trực tiếp
                  </span>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Đơn giá (đ/tấn):
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={splitModal.unitPrice}
                    onChange={(e) => setSplitModal((prev) => ({ ...prev, unitPrice: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono font-semibold text-emerald-700 focus:border-orange-500 focus:outline-none"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    {splitModal.sourceType === 'LUA_KHO'
                      ? `Khô ${formatMoney(DEFAULT_NSX_TM_LUA_KHO_PRICE)}`
                      : (splitModal.vehicleType === 'XE'
                          ? `Xe ${formatMoney(sayXeUnitPrice)}`
                          : `Ghe ${formatMoney(sayGheUnitPrice)}`)}
                  </span>
                </div>
              </div>

              {/* Thành tiền tính nhẩm */}
              {(() => {
                const tNum = parseFloat(splitModal.tons.replace(/[^\d.]/g, '')) || 0;
                const pNum = parseInt(splitModal.unitPrice.replace(/\D/g, ''), 10) || 0;
                const totalMoney = tNum * pNum;
                return (
                  <div className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 border border-emerald-200">
                    <span className="font-semibold text-emerald-800">Thành tiền tạm tính:</span>
                    <span className="font-mono font-bold text-emerald-700 text-sm">
                      {formatMoney(totalMoney)} đ
                    </span>
                  </div>
                );
              })()}

              {/* Hàng 3: Khách hàng & Loại lúa & Phương tiện */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Khách hàng:</label>
                  <input
                    type="text"
                    value={splitModal.customerName}
                    onChange={(e) => setSplitModal((prev) => ({ ...prev, customerName: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-slate-800 focus:border-orange-500 focus:outline-none uppercase"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Loại lúa:</label>
                  <input
                    type="text"
                    value={splitModal.riceType}
                    onChange={(e) => setSplitModal((prev) => ({ ...prev, riceType: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-slate-800 focus:border-orange-500 focus:outline-none uppercase font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Phương tiện / Xe:</label>
                  <input
                    type="text"
                    value={splitModal.vehicleName}
                    onChange={(e) => setSplitModal((prev) => ({ ...prev, vehicleName: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-slate-800 focus:border-orange-500 focus:outline-none uppercase"
                  />
                </div>
              </div>

              {/* Ghi chú */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700">Ghi chú (Tự động điền &amp; Có thể sửa):</label>
                  <span className="text-[10px] text-emerald-600 font-medium">✓ Đã tự điền nội dung</span>
                </div>
                <input
                  type="text"
                  placeholder="VD: Ngày 16/11 làm chưa hết, ngày 17/11 Đội Quý vào làm tiếp"
                  value={splitModal.note}
                  onChange={(e) => setSplitModal((prev) => ({ ...prev, note: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-slate-700 focus:border-orange-500 focus:outline-none"
                />
                {/* Các nút bấm chọn nhanh ghi chú */}
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className="text-[10px] font-bold text-slate-400">Chọn nhanh:</span>
                  {[
                    'Sấy chưa hết hôm sau làm tiếp',
                    'Xe đến trễ qua ngày sấy tiếp',
                    'Đổi ca Đội khác phụ trách',
                    'Nhập phát sinh ngoài bảng master',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSplitModal((prev) => ({ ...prev, note: preset }))}
                      className="rounded bg-slate-100 hover:bg-orange-100 hover:text-orange-800 text-slate-600 px-2 py-0.5 text-[10px] border border-slate-200 transition-all cursor-pointer font-medium"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tùy chọn tự động trừ số tấn khỏi mẻ gốc (chỉ hiển thị khi SPLIT) */}
              {splitModal.mode === 'SPLIT' && splitModal.sourceEntry && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={splitModal.autoDeductOrigin}
                      onChange={(e) => setSplitModal((prev) => ({ ...prev, autoDeductOrigin: e.target.checked }))}
                      className="mt-0.5 h-4 w-4 rounded border-blue-300 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="text-slate-700">
                      <span className="font-bold text-blue-900 block">
                        Tự động trừ số tấn của mẻ gốc
                      </span>
                      {(() => {
                        const originTons = splitModal.sourceEntry.roundedTons;
                        const splitTons = parseFloat(splitModal.tons.replace(/[^\d.]/g, '')) || 0;
                        const remain = Math.max(0, originTons - splitTons);
                        return (
                          <span className="text-[11px] text-blue-800 block mt-0.5">
                            Khi chọn, mẻ gốc ({originTons} tấn) sẽ tự động trừ đi {splitTons} tấn và còn lại{' '}
                            <strong className="text-rose-700 font-mono font-bold">{remain} tấn</strong>. Dòng mẻ mới này nhận{' '}
                            <strong className="text-emerald-700 font-mono font-bold">{splitTons} tấn</strong>.
                          </span>
                        );
                      })()}
                    </div>
                  </label>
                </div>
              )}

              {/* Modal Footer / Actions */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSplitModal((prev) => ({ ...prev, isOpen: false }))}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-all cursor-pointer"
                >
                  Hủy Bỏ
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-orange-600 hover:bg-orange-700 text-white px-5 py-2 text-xs font-bold shadow-md transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <span>✓</span>
                  <span>
                    {splitModal.mode === 'SPLIT' ? 'Xác Nhận Tách / Thêm Mẻ Này' : 'Thêm Mẻ Vào Bảng'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── Nút Nổi & Sổ Tay Ghi Chú Nhanh NSX TM (Góc dưới cùng bên phải) ── */}
      <div className="fixed bottom-6 right-6 z-40 flex flex-col items-end">
        {quickNoteOpen ? (
          <div className="w-80 sm:w-96 rounded-2xl bg-white shadow-2xl border-2 border-amber-300 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200">
            {/* Header */}
            <div className="bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-3 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-base">📝</span>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider">Sổ Ghi Chú NSX Tân Mỹ</h4>
                  <span className="text-[10px] text-amber-100 flex items-center gap-1">
                    <span>☁️ Đồng bộ trực tuyến (Ai vào cũng thấy)</span>
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fetchCloudNoteNSXTM()}
                  className="h-6 px-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white flex items-center justify-center text-[10px] font-bold transition-all cursor-pointer"
                  title="Nhấn để tải nội dung mới nhất nếu người khác vừa sửa"
                >
                  🔄 Tải mới
                </button>
                <button
                  type="button"
                  onClick={() => setQuickNoteOpen(false)}
                  className="h-6 w-6 rounded-lg bg-white/20 hover:bg-white/30 text-white flex items-center justify-center text-xs font-bold transition-all cursor-pointer"
                  title="Đóng ghi chú"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-3.5 space-y-2.5">
              <textarea
                value={quickNoteText}
                onChange={(e) => handleUpdateQuickNote(e.target.value)}
                placeholder="Ghi chú lại bất cứ thông tin cần nhớ tại NSX Tân Mỹ (vd: Ngày 16/10 xe anh Đức sấy dở 10 tấn qua ngày 17 đội anh Quý làm tiếp; lưu ý công nợ; dặn dò thợ lò...)"
                rows={6}
                className="w-full rounded-xl border border-amber-200 bg-amber-50/30 p-2.5 text-xs text-slate-800 placeholder-slate-400 focus:border-amber-500 focus:bg-white focus:outline-none resize-none"
              />

              <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                <span className="flex items-center gap-1 font-medium">
                  {quickNoteSyncing ? (
                    <span className="text-amber-600 animate-pulse">☁️ Đang đồng bộ...</span>
                  ) : quickNoteSavedAt ? (
                    <span className="text-emerald-700">☁️ Đã đồng bộ lúc {quickNoteSavedAt}</span>
                  ) : (
                    <span>☁️ Tự động đồng bộ</span>
                  )}
                </span>
                {quickNoteText && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm('Bạn có muốn xóa sạch nội dung sổ ghi chú này cho tất cả mọi người không?')) {
                        handleUpdateQuickNote('');
                      }
                    }}
                    className="text-rose-500 hover:text-rose-700 font-semibold cursor-pointer"
                  >
                    Xóa ghi chú
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setQuickNoteOpen(true)}
            className="group flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-3 text-white shadow-xl hover:shadow-2xl hover:scale-105 active:scale-95 border-2 border-white ring-4 ring-amber-200/60 transition-all cursor-pointer font-bold text-xs"
            title="Mở sổ ghi chú NSX TM (Đồng bộ mọi người)"
          >
            <span className="text-base group-hover:rotate-12 transition-transform">📝</span>
            <span>Ghi chú NSX TM</span>
            {quickNoteText.trim() && (
              <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-300 ring-2 ring-white animate-pulse" />
            )}
          </button>
        )}
      </div>
    </div>
  );
}

