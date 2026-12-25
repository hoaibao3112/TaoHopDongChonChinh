'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { copyRichZaloToClipboard } from '@/lib/clipboard/richZaloCopy';
import {
  clearRiceQueryCache,
  loadRiceQueryCache,
  saveRiceQueryCache,
} from '@/lib/rice-query/browser-cache';
import { parseDryRiceWorkbook, parseFreshRiceWorkbook } from '@/lib/rice-query/excel-parser';
import { buildFilteredRiceWorkbookBuffer } from '@/lib/rice-query/export-filtered-excel';
import {
  DEFAULT_RICE_FILTER_PLAN,
  executeRiceFilterPlan,
  parseRiceQueryRuleBased,
} from '@/lib/rice-query/filter-engine';
import type {
  QuerySortMode,
  RiceAnomalyMode,
  RiceDatasetScope,
  RiceFilterPlan,
  RicePivotDimension,
  RiceQueryRow,
} from '@/lib/rice-query/types';
import { buildRiceFilterZaloSummary } from '@/lib/rice-query/zalo-summary';
import RiceAnomalyBar from './rice-query/RiceAnomalyBar';
import RiceFacetedFilters from './rice-query/RiceFacetedFilters';
import RicePivotSummaryPanel from './rice-query/RicePivotSummaryPanel';

const RECENT_QUERIES_STORAGE_KEY = 'rice_smart_recent_queries_v1';
const SAVED_PRESETS_STORAGE_KEY = 'rice_smart_saved_presets_v1';

interface QuickPromptPreset {
  label: string;
  query: string;
  preferredDataset: RiceDatasetScope;
}

interface SavedQueryPreset {
  id: string;
  label: string;
  query: string;
  dataset: RiceDatasetScope;
}

const QUICK_PRESETS: readonly QuickPromptPreset[] = [
  {
    label: 'Chưa xay hôm nay',
    query: 'các lô chưa xay hôm nay',
    preferredDataset: 'both',
  },
  {
    label: 'KCS nào nhận hàng hôm nay',
    query: 'KCS nào nhận hàng hôm nay',
    preferredDataset: 'both',
  },
  {
    label: 'NCC & Công nợ giao hàng',
    query: 'Tổng hợp công nợ theo NCC',
    preferredDataset: 'both',
  },
  {
    label: 'OM18 hôm nay có về không?',
    query: 'OM18 hôm nay có về không bao nhiêu tấn',
    preferredDataset: 'both',
  },
  {
    label: 'Tuần này Nếp có về không?',
    query: 'Tuần này lúa Nếp có về không bao nhiêu tấn',
    preferredDataset: 'both',
  },
  {
    label: 'Lúa tươi chưa cân sấy',
    query: 'Lúa tươi tất cả ngày chưa được cân nhập sấy',
    preferredDataset: 'fresh',
  },
  {
    label: 'Lúa khô PT chưa về / chờ TT',
    query: 'Lúa khô ghe nào chưa về chờ TT hoặc đang về',
    preferredDataset: 'dry',
  },
  {
    label: 'Lúa chưa thanh toán (CHƯA TT)',
    query: 'Lúa chưa thanh toán CHƯA TT',
    preferredDataset: 'both',
  },
  {
    label: 'Hao hụt >= 3%',
    query: 'Lô nào hao hụt trên 3%',
    preferredDataset: 'both',
  },
  {
    label: 'Xe chưa điền giá',
    query: 'Các xe chưa có giá lúa',
    preferredDataset: 'both',
  },
] as const;

function getTodayVietnamDmy(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date());
  const dd = parts.find((p) => p.type === 'day')?.value ?? '01';
  const mm = parts.find((p) => p.type === 'month')?.value ?? '01';
  const yyyy = parts.find((p) => p.type === 'year')?.value ?? String(new Date().getFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('vi-VN');
}

function fmtMoney(n: number): string {
  return `${Math.round(n).toLocaleString('vi-VN')} đ`;
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback below
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-99999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

export default function RiceSmartFilterView() {
  const freshInputRef = useRef<HTMLInputElement>(null);
  const dryInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [freshRows, setFreshRows] = useState<RiceQueryRow[]>([]);
  const [dryRows, setDryRows] = useState<RiceQueryRow[]>([]);
  const [freshFileName, setFreshFileName] = useState<string>('');
  const [dryFileName, setDryFileName] = useState<string>('');
  const [latestFreshDate, setLatestFreshDate] = useState<string>('');
  const [latestDryDate, setLatestDryDate] = useState<string>('');
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);

  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [draggingTarget, setDraggingTarget] = useState<'fresh' | 'dry' | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const [queryInput, setQueryInput] = useState('');
  const [activeQueryLabel, setActiveQueryLabel] = useState('');
  const [usedAiBadge, setUsedAiBadge] = useState<boolean | null>(null);
  const [isCompiling, setIsCompiling] = useState(false);
  const [filterPlan, setFilterPlan] = useState<RiceFilterPlan>(DEFAULT_RICE_FILTER_PLAN);
  const [quickRefineText, setQuickRefineText] = useState('');
  const [displayLimit, setDisplayLimit] = useState(200);
  const [copyToast, setCopyToast] = useState<string | null>(null);

  // Điều khiển panel lọc tay & tổng hợp đa chiều
  const [showFacetedFilters, setShowFacetedFilters] = useState(false);
  const [showPivotPanel, setShowPivotPanel] = useState(true);
  const [activePivotTab, setActivePivotTab] = useState<RicePivotDimension>('variety');

  // Lịch sử câu hỏi & Mẫu lưu cá nhân (nạp qua useEffect để tránh mismatch SSR hydration)
  const [recentQueries, setRecentQueries] = useState<string[]>([]);
  const [savedPresets, setSavedPresets] = useState<SavedQueryPreset[]>([]);
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [presetLabelDraft, setPresetLabelDraft] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const rawRecent = localStorage.getItem(RECENT_QUERIES_STORAGE_KEY);
        const parsedRecent = rawRecent ? (JSON.parse(rawRecent) as unknown) : [];
        if (Array.isArray(parsedRecent)) {
          setRecentQueries(parsedRecent.filter((x): x is string => typeof x === 'string'));
        }
        const rawSaved = localStorage.getItem(SAVED_PRESETS_STORAGE_KEY);
        const parsedSaved = rawSaved ? (JSON.parse(rawSaved) as unknown) : [];
        if (Array.isArray(parsedSaved)) {
          setSavedPresets(parsedSaved as SavedQueryPreset[]);
        }
      } catch {
        // ignore
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const todayDmy = useMemo(() => getTodayVietnamDmy(), []);
  const hasData = freshRows.length > 0 || dryRows.length > 0;

  // Khôi phục dữ liệu file từ IndexedDB khi mở trang
  useEffect(() => {
    let cancelled = false;
    void loadRiceQueryCache().then((cached) => {
      if (cancelled || !cached) return;
      if (cached.freshRows.length === 0 && cached.dryRows.length === 0) return;
      setFreshRows(cached.freshRows);
      setDryRows(cached.dryRows);
      setFreshFileName(cached.freshFileName);
      setDryFileName(cached.dryFileName);
      setLatestFreshDate(cached.latestFreshDate);
      setLatestDryDate(cached.latestDryDate);
      if (cached.freshRows.length > 0 && cached.dryRows.length === 0) {
        setFilterPlan((prev) => ({ ...prev, dataset: 'fresh' }));
      } else if (cached.dryRows.length > 0 && cached.freshRows.length === 0) {
        setFilterPlan((prev) => ({ ...prev, dataset: 'dry' }));
      }
      if (cached.savedAt) {
        const dt = new Date(cached.savedAt);
        if (!Number.isNaN(dt.getTime())) {
          setCacheNotice(
            `Đã tự khôi phục dữ liệu nạp lúc ${dt.toLocaleTimeString('vi-VN', { hour12: false })} ${dt.toLocaleDateString('vi-VN')}`
          );
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setCopyToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setCopyToast(null);
      toastTimerRef.current = null;
    }, 3500);
  }, []);

  const persistCacheSnapshot = useCallback(
    (next: {
      freshRows: RiceQueryRow[];
      dryRows: RiceQueryRow[];
      freshFileName: string;
      dryFileName: string;
      latestFreshDate: string;
      latestDryDate: string;
    }) => {
      const savedAt = new Date().toISOString();
      void saveRiceQueryCache({ ...next, savedAt }).then((ok) => {
        if (ok) {
          setCacheNotice('Đã tự lưu dữ liệu vào bộ nhớ trình duyệt (tự mở lại khi tải trang)');
        }
      });
    },
    []
  );

  const knownSuppliers = useMemo(() => {
    const s = new Set<string>();
    freshRows.forEach((r) => r.nhaCungCap && s.add(r.nhaCungCap));
    dryRows.forEach((r) => r.nhaCungCap && s.add(r.nhaCungCap));
    return Array.from(s);
  }, [freshRows, dryRows]);

  const knownBuyers = useMemo(() => {
    const s = new Set<string>();
    freshRows.forEach((r) => r.nhanVienThuMua && s.add(r.nhanVienThuMua));
    dryRows.forEach((r) => r.nhanVienThuMua && s.add(r.nhanVienThuMua));
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [freshRows, dryRows]);

  const knownFacilities = useMemo(() => {
    const s = new Set<string>();
    freshRows.forEach((r) => r.noiNhapHoacKho && s.add(r.noiNhapHoacKho));
    dryRows.forEach((r) => r.noiNhapHoacKho && s.add(r.noiNhapHoacKho));
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [freshRows, dryRows]);

  const availableVarieties = useMemo(() => {
    const counts = new Map<string, number>();
    const add = (r: RiceQueryRow) => {
      const v = r.loaiLuaChuan || r.loaiLua;
      if (!v) return;
      counts.set(v, (counts.get(v) || 0) + r.soLuongKg);
    };
    freshRows.forEach(add);
    dryRows.forEach(add);
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);
  }, [freshRows, dryRows]);

  const defaultScope: RiceDatasetScope = useMemo(() => {
    if (freshRows.length > 0 && dryRows.length === 0) return 'fresh';
    if (dryRows.length > 0 && freshRows.length === 0) return 'dry';
    return 'both';
  }, [freshRows.length, dryRows.length]);

  const handleUploadFreshFile = async (file: File) => {
    setFileError(null);
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      setFileError('Vui lòng chọn đúng file Excel định dạng .xlsx hoặc .xls.');
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseFreshRiceWorkbook(buf);
      if (parsed.rows.length === 0) {
        setFileError(`Không tìm thấy sheet dữ liệu Lúa Tươi hợp lệ trong file "${file.name}".`);
        return;
      }
      setFreshRows(parsed.rows);
      setFreshFileName(file.name);
      setLatestFreshDate(parsed.latestDate);
      setFilterPlan((prev) => ({
        ...prev,
        dataset: dryRows.length === 0 ? 'fresh' : prev.dataset,
      }));
      persistCacheSnapshot({
        freshRows: parsed.rows,
        dryRows,
        freshFileName: file.name,
        dryFileName,
        latestFreshDate: parsed.latestDate,
        latestDryDate,
      });
    } catch (err: unknown) {
      setFileError(err instanceof Error ? err.message : 'Lỗi đọc file Excel Lúa Tươi');
    }
  };

  const handleUploadDryFile = async (file: File) => {
    setFileError(null);
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      setFileError('Vui lòng chọn đúng file Excel định dạng .xlsx hoặc .xls.');
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseDryRiceWorkbook(buf);
      if (parsed.rows.length === 0) {
        setFileError(`Không tìm thấy sheet dữ liệu Lúa Khô hợp lệ trong file "${file.name}".`);
        return;
      }
      setDryRows(parsed.rows);
      setDryFileName(file.name);
      setLatestDryDate(parsed.latestDate);
      setFilterPlan((prev) => ({
        ...prev,
        dataset: freshRows.length === 0 ? 'dry' : prev.dataset,
      }));
      persistCacheSnapshot({
        freshRows,
        dryRows: parsed.rows,
        freshFileName,
        dryFileName: file.name,
        latestFreshDate,
        latestDryDate: parsed.latestDate,
      });
    } catch (err: unknown) {
      setFileError(err instanceof Error ? err.message : 'Lỗi đọc file Excel Lúa Khô');
    }
  };

  const handleLoadSystemFiles = async () => {
    setIsLoadingFiles(true);
    setFileError(null);
    try {
      const res = await fetch('/api/rice-query/sample', { method: 'POST' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setFileError(data?.error || 'Không nạp được 2 file mặc định trên hệ thống');
        return;
      }
      const nextFresh: RiceQueryRow[] = Array.isArray(data.freshRows) ? data.freshRows : [];
      const nextDry: RiceQueryRow[] = Array.isArray(data.dryRows) ? data.dryRows : [];
      const nextFreshName = data.freshFileName || 'LÚA TƯƠI MẶC ĐỊNH';
      const nextDryName = data.dryFileName || 'LÚA KHÔ MẶC ĐỊNH';
      const nextFreshDate = data.latestFreshDate || '';
      const nextDryDate = data.latestDryDate || '';

      setFreshRows(nextFresh);
      setDryRows(nextDry);
      setLatestFreshDate(nextFreshDate);
      setLatestDryDate(nextDryDate);
      setFreshFileName(nextFreshName);
      setDryFileName(nextDryName);
      setFilterPlan({ ...DEFAULT_RICE_FILTER_PLAN, dataset: 'both' });
      setActiveQueryLabel('');
      setUsedAiBadge(null);

      persistCacheSnapshot({
        freshRows: nextFresh,
        dryRows: nextDry,
        freshFileName: nextFreshName,
        dryFileName: nextDryName,
        latestFreshDate: nextFreshDate,
        latestDryDate: nextDryDate,
      });
    } catch (err: unknown) {
      setFileError(err instanceof Error ? err.message : 'Lỗi kết nối khi nạp file hệ thống');
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleClearCachedFiles = async () => {
    await clearRiceQueryCache();
    setFreshRows([]);
    setDryRows([]);
    setFreshFileName('');
    setDryFileName('');
    setLatestFreshDate('');
    setLatestDryDate('');
    setCacheNotice(null);
    setActiveQueryLabel('');
    setUsedAiBadge(null);
    setQuickRefineText('');
    setIsSavingPreset(false);
    setFilterPlan(DEFAULT_RICE_FILTER_PLAN);
  };

  const pushRecentQuery = useCallback((qText: string) => {
    setRecentQueries((prev) => {
      const next = [qText, ...prev.filter((x) => x.toLowerCase() !== qText.toLowerCase())].slice(0, 8);
      try {
        localStorage.setItem(RECENT_QUERIES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const applyCompiledPlan = useCallback((plan: RiceFilterPlan, isAi: boolean) => {
    setFilterPlan(plan);
    setUsedAiBadge(isAi);
    if (plan.summaryTab) {
      setShowPivotPanel(true);
      setActivePivotTab(plan.summaryTab);
    } else if (plan.showBuyerSummary) {
      setShowPivotPanel(true);
      setActivePivotTab('buyer');
    } else if (plan.showSupplierSummary) {
      setShowPivotPanel(true);
      setActivePivotTab('supplier');
    }
  }, []);

  const runNaturalFilter = useCallback(
    async (rawText: string, overrideDataset?: RiceDatasetScope) => {
      const cleanQuery = rawText.trim();
      if (!cleanQuery || !hasData) return;

      setIsCompiling(true);
      setDisplayLimit(200);
      setActiveQueryLabel(cleanQuery);
      pushRecentQuery(cleanQuery);

      const localPlan = parseRiceQueryRuleBased(cleanQuery, {
        defaultDataset: overrideDataset || defaultScope,
        todayDmy,
        knownSuppliers,
        knownBuyers,
      });

      // Giữ ưu tiên cho câu hỏi ngày xay & tổng hợp trực tiếp để tốc độ tức thì
      if (
        localPlan.millAsOfDmy ||
        localPlan.millOnDmy ||
        localPlan.showBuyerSummary ||
        localPlan.showSupplierSummary
      ) {
        applyCompiledPlan(localPlan, false);
        setIsCompiling(false);
        return;
      }

      try {
        const res = await fetch('/api/rice-query/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: cleanQuery,
            defaultDataset: overrideDataset || defaultScope,
            todayDmy,
            latestFreshDate,
            latestDryDate,
            knownSuppliers: knownSuppliers.slice(0, 150),
            knownBuyers: knownBuyers.slice(0, 40),
            knownFacilities: knownFacilities.slice(0, 30),
          }),
        });

        const data = await res.json().catch(() => null);
        if (res.ok && data?.plan) {
          applyCompiledPlan(data.plan as RiceFilterPlan, Boolean(data.usedAi));
        } else {
          applyCompiledPlan(localPlan, false);
        }
      } catch {
        applyCompiledPlan(localPlan, false);
      } finally {
        setIsCompiling(false);
      }
    },
    [
      applyCompiledPlan,
      defaultScope,
      hasData,
      knownBuyers,
      knownFacilities,
      knownSuppliers,
      latestDryDate,
      latestFreshDate,
      pushRecentQuery,
      todayDmy,
    ]
  );

  const execution = useMemo(() => {
    const planWithRefine: RiceFilterPlan = quickRefineText.trim()
      ? {
          ...filterPlan,
          textQuery: filterPlan.textQuery
            ? `${filterPlan.textQuery} ${quickRefineText.trim()}`
            : quickRefineText.trim(),
        }
      : filterPlan;
    return executeRiceFilterPlan(freshRows, dryRows, planWithRefine, todayDmy);
  }, [dryRows, filterPlan, freshRows, quickRefineText, todayDmy]);

  const visibleRows = useMemo(
    () => execution.rows.slice(0, displayLimit),
    [displayLimit, execution.rows]
  );

  const removeFilterChip = (key: string) => {
    setFilterPlan((prev) => {
      const next = { ...prev };
      switch (key) {
        case 'dataset':
          next.dataset = defaultScope === 'both' ? 'both' : prev.dataset;
          break;
        case 'date':
          next.dateMode = 'all';
          next.dateValue = null;
          next.dateEndValue = null;
          next.monthValue = null;
          next.lastNDays = null;
          break;
        case 'dryingStatus':
          next.dryingStatus = 'all';
          break;
        case 'dryStatus':
          next.dryStatus = 'all';
          break;
        case 'millAsOfDmy':
          next.millAsOfDmy = null;
          break;
        case 'millOnDmy':
          next.millOnDmy = null;
          break;
        case 'paymentStatus':
          next.paymentStatus = 'all';
          break;
        case 'supplierQuery':
          next.supplierQuery = null;
          break;
        case 'buyerQuery':
          next.buyerQuery = null;
          break;
        case 'varietyQuery':
          next.varietyQuery = null;
          break;
        case 'varieties':
          next.varieties = null;
          break;
        case 'vehicleQuery':
          next.vehicleQuery = null;
          break;
        case 'lotCodeQuery':
          next.lotCodeQuery = null;
          break;
        case 'contractNoQuery':
          next.contractNoQuery = null;
          break;
        case 'facilityQuery':
          next.facilityQuery = null;
          break;
        case 'teamQuery':
          next.teamQuery = null;
          break;
        case 'missingPriceOnly':
          next.missingPriceOnly = false;
          break;
        case 'missingWeighOnly':
          next.missingWeighOnly = false;
          break;
        case 'minWeightKg':
          next.minWeightKg = null;
          break;
        case 'maxWeightKg':
          next.maxWeightKg = null;
          break;
        case 'minHaoHutPct':
          next.minHaoHutPct = null;
          break;
        case 'anomalyMode':
          next.anomalyMode = 'none';
          break;
        case 'textQuery':
          next.textQuery = null;
          setQuickRefineText('');
          break;
      }
      return next;
    });
  };

  const handleResetAllFilters = () => {
    setQueryInput('');
    setActiveQueryLabel('');
    setUsedAiBadge(null);
    setQuickRefineText('');
    setFilterPlan({ ...DEFAULT_RICE_FILTER_PLAN, dataset: defaultScope });
  };

  const handleAnomalyModeSelect = (mode: RiceAnomalyMode) => {
    setUsedAiBadge(false);
    setFilterPlan((prev) => ({ ...prev, anomalyMode: mode }));
  };

  const handlePivotDrillDown = (dimension: RicePivotDimension, key: string) => {
    setFilterPlan((prev) => {
      switch (dimension) {
        case 'variety': {
          const active = prev.varietyQuery === key || Boolean(prev.varieties?.includes(key));
          return {
            ...prev,
            varietyQuery: active ? null : key,
            varieties: null,
          };
        }
        case 'supplier':
          return { ...prev, supplierQuery: prev.supplierQuery === key ? null : key };
        case 'buyer':
          return { ...prev, buyerQuery: prev.buyerQuery === key ? null : key };
        case 'facility':
          return { ...prev, facilityQuery: prev.facilityQuery === key ? null : key };
        case 'date': {
          const active = prev.dateMode === 'exact_date' && prev.dateValue === key;
          return {
            ...prev,
            dateMode: active ? 'all' : 'exact_date',
            dateValue: active ? null : key,
            dateEndValue: null,
          };
        }
        case 'bank': {
          if (key === 'CHƯA TT') {
            return {
              ...prev,
              paymentStatus: prev.paymentStatus === 'unpaid' ? 'all' : 'unpaid',
            };
          }
          return { ...prev, textQuery: prev.textQuery === key ? null : key };
        }
      }
    });
  };

  const handleSaveCustomPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const targetQuery = (queryInput || activeQueryLabel).trim();
    const label = (presetLabelDraft || targetQuery).trim();
    if (!targetQuery || !label) return;

    const item: SavedQueryPreset = {
      id: `preset-${Date.now()}`,
      label: label.slice(0, 48),
      query: targetQuery,
      dataset: filterPlan.dataset,
    };
    setSavedPresets((prev) => {
      const next = [item, ...prev.filter((p) => p.query !== targetQuery)].slice(0, 12);
      try {
        localStorage.setItem(SAVED_PRESETS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    setIsSavingPreset(false);
    setPresetLabelDraft('');
    showToast(`Đã lưu mẫu lọc "${item.label}"!`);
  };

  const handleDeleteSavedPreset = (id: string) => {
    setSavedPresets((prev) => {
      const next = prev.filter((p) => p.id !== id);
      try {
        localStorage.setItem(SAVED_PRESETS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleCopyLotCodes = async () => {
    const lots = execution.rows.map((r) => r.maLo).filter(Boolean);
    if (lots.length === 0) return;
    const ok = await copyTextSafe(lots.join('\n'));
    if (ok) showToast(`Đã copy ${lots.length} Mã Lô!`);
  };

  const handleCopyZaloSummary = async () => {
    if (execution.rows.length === 0) return;
    const summary = buildRiceFilterZaloSummary(execution, activeQueryLabel);
    const ok = await copyRichZaloToClipboard(summary.html, summary.plainText);
    if (ok) {
      showToast('Đã copy tóm tắt báo cáo chuẩn màu Zalo! Dán (Ctrl + V) vào Zalo PC.');
    }
  };

  const handleCopyTableTsv = async () => {
    if (execution.rows.length === 0) return;
    const header = [
      'NGUỒN',
      'DÒNG',
      'SỐ HĐ',
      'NGÀY CÂN',
      'NV THU MUA',
      'NHÀ CUNG CẤP',
      'PHƯƠNG TIỆN',
      'LOẠI LÚA',
      'MÃ LÔ',
      'SỐ LƯỢNG (KG)',
      'ĐƠN GIÁ',
      'THÀNH TIỀN',
      'TRỪ CỌC',
      'TẠM ỨNG',
      'THANH TOÁN',
      'NGÂN HÀNG',
      'NGÀY TT',
      'TRẠNG THÁI',
      'CÂN SẤY/CTY (KG)',
      'HAO HỤT (KG)',
      'LÚA KHÔ SAU SẤY (KG)',
    ].join('\t');

    const lines = execution.rows.map((r) =>
      [
        r.source === 'fresh' ? 'LÚA TƯƠI' : 'LÚA KHÔ',
        r.rowNumber,
        /^0\d+$/.test(r.soHd) ? `="${r.soHd}"` : r.soHd,
        r.ngayCan,
        r.nhanVienThuMua,
        r.nhaCungCap,
        r.phuongTien,
        r.loaiLuaChuan || r.loaiLua,
        r.maLo,
        r.soLuongKg,
        r.donGia || '',
        r.thanhTien || '',
        r.truCoc || '',
        r.tamUng || '',
        r.thanhToan || '',
        r.nganHang,
        r.ngayThanhToan,
        r.trangThai,
        r.canThucTeKg || '',
        r.haoHutKg || '',
        r.luaKhoSauSayKg || '',
      ].join('\t')
    );

    const ok = await copyTextSafe([header, ...lines].join('\n'));
    if (ok) showToast(`Đã copy ${execution.rows.length} dòng kết quả lọc để dán Excel!`);
  };

  const handleExportExcel = async () => {
    if (execution.rows.length === 0) return;
    const buf = await buildFilteredRiceWorkbookBuffer(execution, activeQueryLabel);
    const blob = new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const stamp = todayDmy.replace(/\//g, '');
    a.download = `Ket_Qua_Loc_Lua_${stamp}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* 1. Vùng nạp File Lúa Tươi & File Lúa Khô */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
              ⚡ Lọc File Lúa Thông Minh (Gõ Yêu Cầu → Ra Bảng Excel &amp; Tổng Hợp Đa Chiều)
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
              Kéo-thả hoặc chọn File Lúa Tươi / Lúa Khô rồi gõ yêu cầu hoặc dùng bộ lọc trực quan — tự phát hiện lỗi, tổng hợp đa chiều và xuất Excel 2 sheet.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasData && (
              <button
                type="button"
                onClick={() => void handleClearCachedFiles()}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 cursor-pointer transition-colors"
                title="Xóa dữ liệu đang lưu trên trình duyệt"
              >
                🗑️ Xóa bộ nhớ tạm
              </button>
            )}
            <button
              type="button"
              disabled={isLoadingFiles}
              onClick={handleLoadSystemFiles}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs sm:text-sm font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 cursor-pointer"
            >
              <span>{isLoadingFiles ? '⏳ Đang nạp 2 file...' : '⚡ Nạp 2 File Mặc Định Hệ Thống'}</span>
            </button>
          </div>
        </div>

        <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* File Lúa Tươi (hỗ trợ kéo-thả) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingTarget('fresh');
            }}
            onDragLeave={() => setDraggingTarget((prev) => (prev === 'fresh' ? null : prev))}
            onDrop={(e) => {
              e.preventDefault();
              setDraggingTarget(null);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleUploadFreshFile(file);
            }}
            className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
              draggingTarget === 'fresh'
                ? 'border-emerald-500 bg-emerald-100/70 ring-2 ring-emerald-300'
                : 'border-emerald-200 bg-emerald-50/40'
            }`}
          >
            <input
              ref={freshInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadFreshFile(file);
                e.target.value = '';
              }}
            />
            <div className="min-w-0">
              <div className="text-xs font-black uppercase tracking-wide text-emerald-800">
                🌾 File Nhập Lúa Tươi (LUA TUOI)
              </div>
              <div className="mt-0.5 truncate text-xs font-medium text-slate-600">
                {freshRows.length > 0
                  ? `${freshFileName} · ${fmtNum(freshRows.length)} dòng (mới nhất: ${latestFreshDate})`
                  : 'Kéo-thả file .xlsx vào đây hoặc bấm Chọn File'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => freshInputRef.current?.click()}
              className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
            >
              {freshRows.length > 0 ? 'Đổi File' : 'Chọn File Tươi'}
            </button>
          </div>

          {/* File Lúa Khô (hỗ trợ kéo-thả) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingTarget('dry');
            }}
            onDragLeave={() => setDraggingTarget((prev) => (prev === 'dry' ? null : prev))}
            onDrop={(e) => {
              e.preventDefault();
              setDraggingTarget(null);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleUploadDryFile(file);
            }}
            className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
              draggingTarget === 'dry'
                ? 'border-amber-500 bg-amber-100/70 ring-2 ring-amber-300'
                : 'border-amber-200 bg-amber-50/40'
            }`}
          >
            <input
              ref={dryInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadDryFile(file);
                e.target.value = '';
              }}
            />
            <div className="min-w-0">
              <div className="text-xs font-black uppercase tracking-wide text-amber-900">
                ☀️ File Nhập Lúa Khô (LUA KHÔ)
              </div>
              <div className="mt-0.5 truncate text-xs font-medium text-slate-600">
                {dryRows.length > 0
                  ? `${dryFileName} · ${fmtNum(dryRows.length)} dòng (mới nhất: ${latestDryDate})`
                  : 'Kéo-thả file .xlsx vào đây hoặc bấm Chọn File'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => dryInputRef.current?.click()}
              className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 cursor-pointer"
            >
              {dryRows.length > 0 ? 'Đổi File' : 'Chọn File Khô'}
            </button>
          </div>
        </div>

        {cacheNotice && !fileError && (
          <div className="mt-2.5 flex items-center justify-between text-[11px] font-semibold text-emerald-700">
            <span>💾 {cacheNotice}</span>
          </div>
        )}

        {fileError && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800"
          >
            ⚠ {fileError}
          </div>
        )}

        {/* Thanh nhập câu yêu cầu lọc */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runNaturalFilter(queryInput);
          }}
          className="mt-3.5 flex flex-col gap-2 sm:flex-row"
        >
          <input
            type="text"
            disabled={!hasData || isCompiling}
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder={
              hasData
                ? 'VD: "Từ 01/12 đến 15/12 OM18 và ĐT8 trên 30 tấn", "Lô nào hao hụt trên 3%", "Chưa xay ngày 11/12"...'
                : 'Vui lòng chọn File Lúa Tươi / Lúa Khô hoặc bấm Nạp File Mặc Định trước...'
            }
            className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm max-sm:text-base font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none disabled:bg-slate-100"
          />
          <div className="flex items-center gap-2 shrink-0">
            {hasData && (queryInput.trim() || activeQueryLabel) && (
              <button
                type="button"
                onClick={() => {
                  setPresetLabelDraft(queryInput.trim() || activeQueryLabel);
                  setIsSavingPreset((prev) => !prev);
                }}
                className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                title="Lưu câu lọc này để dùng lại sau"
              >
                ⭐ Lưu mẫu
              </button>
            )}
            <button
              type="submit"
              disabled={!hasData || isCompiling || !queryInput.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-black text-white shadow-sm hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
            >
              <span>{isCompiling ? '⏳ Đang lọc...' : '🔍 Lọc Excel'}</span>
            </button>
          </div>
        </form>

        {/* Form nhỏ lưu mẫu yêu thích inline */}
        {isSavingPreset && (
          <form
            onSubmit={handleSaveCustomPreset}
            className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2"
          >
            <label htmlFor="save-preset-name" className="text-xs font-bold text-amber-950">
              Tên nút mẫu:
            </label>
            <input
              id="save-preset-name"
              type="text"
              value={presetLabelDraft}
              onChange={(e) => setPresetLabelDraft(e.target.value)}
              placeholder="VD: OM18 chưa TT tháng 12"
              className="flex-1 min-w-[200px] rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs max-sm:text-base font-semibold text-slate-900 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-bold text-white hover:bg-amber-700 cursor-pointer"
            >
              Lưu lại
            </button>
            <button
              type="button"
              onClick={() => setIsSavingPreset(false)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Hủy
            </button>
          </form>
        )}

        {/* Các nút lọc nhanh + Mẫu đã lưu + Lịch sử gần đây */}
        {hasData && (
          <div className="mt-3 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mr-1">
                Lọc nhanh:
              </span>
              {QUICK_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={isCompiling}
                  onClick={() => {
                    setQueryInput(preset.query);
                    void runNaturalFilter(preset.query, preset.preferredDataset);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800 cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {savedPresets.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wide text-amber-700 mr-1">
                  ⭐ Mẫu của bạn:
                </span>
                {savedPresets.map((item) => (
                  <span
                    key={item.id}
                    className="inline-flex items-center rounded-lg border border-amber-300 bg-amber-50/80 text-xs font-bold text-amber-950"
                  >
                    <button
                      type="button"
                      disabled={isCompiling}
                      onClick={() => {
                        setQueryInput(item.query);
                        void runNaturalFilter(item.query, item.dataset);
                      }}
                      className="px-2.5 py-1 hover:bg-amber-100 rounded-l-lg cursor-pointer"
                    >
                      {item.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSavedPreset(item.id)}
                      aria-label={`Xóa mẫu ${item.label}`}
                      className="px-1.5 py-1 text-amber-700 hover:bg-amber-200/70 rounded-r-lg cursor-pointer"
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}

            {recentQueries.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mr-1">
                  Gần đây:
                </span>
                {recentQueries.map((rq) => (
                  <button
                    key={rq}
                    type="button"
                    disabled={isCompiling}
                    onClick={() => {
                      setQueryInput(rq);
                      void runNaturalFilter(rq);
                    }}
                    className="max-w-[260px] truncate rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:border-slate-400 hover:text-slate-900 cursor-pointer"
                    title={rq}
                  >
                    ↺ {rq}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Kết quả lọc dạng Bảng Excel + Tổng Hợp + Cảnh Báo */}
      {hasData && (
        <section className="rounded-2xl border border-slate-200/90 bg-white shadow-xs overflow-hidden">
          {/* Thanh điều kiện đang áp dụng + tìm nhanh + xuất Excel */}
          <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3 space-y-2.5">
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
              {/* Chọn nguồn file + Chips điều kiện */}
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs font-bold">
                  {(['both', 'fresh', 'dry'] as const).map((scope) => (
                    <button
                      key={scope}
                      type="button"
                      onClick={() => setFilterPlan((prev) => ({ ...prev, dataset: scope }))}
                      className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                        filterPlan.dataset === scope
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {scope === 'both' ? 'Tất cả' : scope === 'fresh' ? 'Lúa Tươi' : 'Lúa Khô'}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowFacetedFilters((prev) => !prev)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
                    showFacetedFilters
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  🎛️ Bộ lọc tay
                </button>

                <button
                  type="button"
                  onClick={() => setShowPivotPanel((prev) => !prev)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
                    showPivotPanel
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-emerald-50'
                  }`}
                >
                  📊 Tổng hợp đa chiều
                </button>

                {execution.appliedChips.map((chip) => (
                  <span
                    key={chip.key}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-900"
                  >
                    <span>{chip.label}</span>
                    {chip.key !== 'dataset' && (
                      <button
                        type="button"
                        onClick={() => removeFilterChip(chip.key)}
                        className="rounded-full px-1 text-emerald-700 hover:bg-emerald-200/70 cursor-pointer"
                        title="Bỏ điều kiện lọc này"
                      >
                        ✕
                      </button>
                    )}
                  </span>
                ))}

                {execution.appliedChips.length > 0 && (
                  <button
                    type="button"
                    onClick={handleResetAllFilters}
                    className="rounded-lg px-2 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    Xóa lọc
                  </button>
                )}
              </div>

              {/* Tìm thêm trong kết quả + Sắp xếp + Xuất/Copy */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  aria-label="Tìm nhanh trong kết quả"
                  value={quickRefineText}
                  onChange={(e) => setQuickRefineText(e.target.value)}
                  placeholder="Tìm thêm (tên, biển số, mã lô)..."
                  className="w-44 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs max-sm:text-base font-semibold text-slate-800 outline-none focus:border-emerald-500"
                />

                <select
                  aria-label="Sắp xếp kết quả"
                  value={filterPlan.sortBy}
                  onChange={(e) =>
                    setFilterPlan((prev) => ({ ...prev, sortBy: e.target.value as QuerySortMode }))
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs max-sm:text-base font-bold text-slate-700 outline-none focus:border-emerald-500"
                >
                  <option value="date_desc">Ngày mới → cũ</option>
                  <option value="date_asc">Ngày cũ → mới</option>
                  <option value="weight_desc">Số lượng lớn → nhỏ</option>
                  <option value="amount_desc">Thành tiền lớn → nhỏ</option>
                  <option value="supplier_asc">Nhà cung cấp A → Z</option>
                </select>

                <button
                  type="button"
                  disabled={execution.rows.length === 0}
                  onClick={() => void handleCopyZaloSummary()}
                  className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-45 cursor-pointer"
                >
                  💬 Copy Zalo
                </button>

                <button
                  type="button"
                  disabled={execution.rows.length === 0}
                  onClick={handleCopyLotCodes}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-45 cursor-pointer"
                >
                  🏷️ Copy Mã Lô
                </button>

                <button
                  type="button"
                  disabled={execution.rows.length === 0}
                  onClick={handleCopyTableTsv}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
                >
                  📋 Copy Bảng
                </button>

                <button
                  type="button"
                  disabled={execution.rows.length === 0}
                  onClick={handleExportExcel}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-black text-white shadow-2xs hover:bg-emerald-700 disabled:opacity-45 cursor-pointer"
                >
                  📥 Xuất Excel (.xlsx)
                </button>
              </div>
            </div>

            {/* Giải thích điều kiện hệ thống đang áp dụng */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-2">
                {usedAiBadge !== null && (
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                      usedAiBadge
                        ? 'bg-indigo-100 text-indigo-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {usedAiBadge ? '✨ Gemini AI' : '⚡ Bộ lọc nhanh'}
                  </span>
                )}
                <span>
                  <strong className="text-slate-800">Hệ thống hiểu:</strong> {execution.planExplanation}
                </span>
              </div>
            </div>

            {copyToast && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800"
              >
                ✅ {copyToast}
              </div>
            )}

            {execution.availabilitySummary.isAvailabilityCheck && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-bold ${
                  execution.availabilitySummary.hasStock
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-rose-300 bg-rose-50 text-rose-900'
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {execution.availabilitySummary.hasStock ? (
                    <>
                      <span>
                        ✅ CÓ VỀ:{' '}
                        <span className="text-base font-black text-emerald-700 tabular-nums">
                          {execution.availabilitySummary.totalTons.toLocaleString('vi-VN', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          tấn
                        </span>{' '}
                        ({fmtNum(execution.availabilitySummary.totalKg)} kg · {fmtNum(execution.totals.rowCount)} chuyến)
                      </span>
                      <span className="text-xs font-semibold text-emerald-800">
                        (Tươi: {execution.availabilitySummary.freshTons.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} tấn · Khô:{' '}
                        {execution.availabilitySummary.dryTons.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} tấn)
                      </span>
                      {execution.availabilitySummary.byVariety.length > 0 && (
                        <span className="text-xs font-medium text-emerald-900">
                          {execution.availabilitySummary.byVariety
                            .slice(0, 5)
                            .map((v) => `${v.name}: ${v.tons.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}T`)
                            .join(' | ')}
                        </span>
                      )}
                    </>
                  ) : (
                    <span>❌ KHÔNG CÓ CHUYẾN NÀO VỀ theo điều kiện vừa hỏi.</span>
                  )}
                </div>

                {!execution.availabilitySummary.hasStock && execution.availabilitySummary.lastMatchingDate && (
                  <button
                    type="button"
                    onClick={() =>
                      setFilterPlan((prev) => ({
                        ...prev,
                        dateMode: 'exact_date',
                        dateValue: execution.availabilitySummary.lastMatchingDate?.date || null,
                      }))
                    }
                    className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-black text-white hover:bg-rose-700 cursor-pointer"
                  >
                    Ngày gần nhất có về: {execution.availabilitySummary.lastMatchingDate.date} (
                    {execution.availabilitySummary.lastMatchingDate.totalTons.toLocaleString('vi-VN', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    tấn) → Xem
                  </button>
                )}
              </div>
            )}

            {execution.fallbackLatestDateHint &&
              !(execution.availabilitySummary.isAvailabilityCheck && execution.availabilitySummary.lastMatchingDate) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900">
                <span>
                  Không có dữ liệu ngày {todayDmy} trong file đang nạp. Ngày mới nhất có trong file là{' '}
                  <span className="underline">{execution.fallbackLatestDateHint}</span>.
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setFilterPlan((prev) => ({
                      ...prev,
                      dateMode: 'exact_date',
                      dateValue: execution.fallbackLatestDateHint,
                    }))
                  }
                  className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-black text-white hover:bg-amber-700 cursor-pointer"
                >
                  Xem ngày mới nhất ({execution.fallbackLatestDateHint})
                </button>
              </div>
            )}
          </div>

          {/* Radar Cảnh Báo Bất Thường */}
          <RiceAnomalyBar
            anomalies={execution.anomalies}
            activeMode={filterPlan.anomalyMode || 'none'}
            onSelectMode={handleAnomalyModeSelect}
          />

          {/* Bộ Lọc Trực Quan Đóng/Mở */}
          {showFacetedFilters && (
            <RiceFacetedFilters
              plan={filterPlan}
              onChangePlan={setFilterPlan}
              availableVarieties={availableVarieties}
              availableBuyers={knownBuyers}
              availableFacilities={knownFacilities}
            />
          )}

          {/* Tổng Hợp Đa Chiều (Pivot + Drill-down) */}
          {showPivotPanel && (
            <RicePivotSummaryPanel
              summaries={execution.summaries}
              plan={filterPlan}
              activeTab={activePivotTab}
              onTabChange={setActivePivotTab}
              onDrillDown={handlePivotDrillDown}
            />
          )}

          {/* 5 Thẻ TỔNG CỘNG */}
          <div className="grid grid-cols-2 gap-2.5 border-b border-slate-200 bg-white p-3.5 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2">
              <div className="text-[11px] font-bold uppercase text-slate-500">Số Dòng Lọc Được</div>
              <div className="mt-0.5 text-base font-black text-slate-900 tabular-nums">
                {fmtNum(execution.totals.rowCount)} dòng
              </div>
              <div className="text-[11px] font-medium text-slate-500">
                Tươi: {fmtNum(execution.totals.freshCount)} · Khô: {fmtNum(execution.totals.dryCount)}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 py-2">
              <div className="text-[11px] font-bold uppercase text-emerald-800">Tổng Số Lượng (KG)</div>
              <div className="mt-0.5 text-base font-black text-emerald-900 tabular-nums">
                {fmtNum(execution.totals.totalSoLuongKg)} kg
              </div>
              <div className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                {(execution.totals.totalSoLuongKg / 1000).toLocaleString('vi-VN', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                tấn
              </div>
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/40 px-3 py-2">
              <div className="text-[11px] font-bold uppercase text-blue-800">Tổng Thành Tiền Lúa</div>
              <div className="mt-0.5 text-base font-black text-blue-950 tabular-nums">
                {fmtMoney(execution.totals.totalThanhTien)}
              </div>
              <div className="text-[11px] font-medium text-blue-700 tabular-nums">
                Thiếu giá: {fmtNum(execution.totals.missingPriceCount)} dòng
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/50 px-3 py-2">
              <div className="text-[11px] font-bold uppercase text-amber-900">Tổng Thanh Toán</div>
              <div className="mt-0.5 text-base font-black text-amber-950 tabular-nums">
                {fmtMoney(execution.totals.totalThanhToan)}
              </div>
              <div className="text-[11px] font-medium text-amber-800 tabular-nums">
                Cọc: {fmtNum(execution.totals.totalTruCoc)} · Ứng: {fmtNum(execution.totals.totalTamUng)} · Chưa TT:{' '}
                {fmtNum(execution.totals.unpaidCount)}
              </div>
            </div>

            <div className="col-span-2 rounded-xl border border-purple-200 bg-purple-50/40 px-3 py-2 sm:col-span-1">
              <div className="text-[11px] font-bold uppercase text-purple-900">Cân Nhập &amp; Hao Hụt</div>
              <div className="mt-0.5 text-base font-black text-purple-950 tabular-nums">
                {fmtNum(execution.totals.totalCanThucTeKg)} kg
              </div>
              <div className="text-[11px] font-medium text-purple-800 tabular-nums">
                Sau sấy: {fmtNum(execution.totals.totalLuaKhoSauSayKg)} · Hao: {fmtNum(execution.totals.totalHaoHutKg)} kg
              </div>
            </div>
          </div>

          {/* Bảng Excel kết quả */}
          <div className="overflow-x-auto max-h-[68vh]">
            <table className="w-full min-w-[1650px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-slate-300 bg-emerald-800 text-[11px] font-bold uppercase text-white">
                  <th className="border-r border-emerald-700 px-2 py-2 text-center">File</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-center">Dòng</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-center">SỐ HĐ</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-center">NGÀY CÂN</th>
                  <th className="border-r border-emerald-700 px-2 py-2">THU MUA</th>
                  <th className="border-r border-emerald-700 px-2 py-2">NHÀ CUNG CẤP</th>
                  <th className="border-r border-emerald-700 px-2 py-2">PHƯƠNG TIỆN</th>
                  <th className="border-r border-emerald-700 px-2 py-2">LOẠI LÚA</th>
                  <th className="border-r border-emerald-700 px-2 py-2">MÃ LÔ</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-right">SỐ LƯỢNG (KG)</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-right">ĐƠN GIÁ</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-right">THÀNH TIỀN</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-right">TRỪ CỌC</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-right">TẠM ỨNG</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-right">THANH TOÁN</th>
                  <th className="border-r border-emerald-700 px-2 py-2">NGÂN HÀNG / TT</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-center">NGÀY TT</th>
                  <th className="border-r border-emerald-700 px-2 py-2">NƠI NHẬP / KHO</th>
                  <th className="border-r border-emerald-700 px-2 py-2">TRẠNG THÁI</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-right">CÂN SẤY/CTY</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-right">HAO HỤT (KG)</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-right">SAU SẤY (KG)</th>
                  <th className="border-r border-emerald-700 px-2 py-2 text-center">NGÀY XAY</th>
                  <th className="px-2 py-2">GHI CHÚ</th>
                </tr>

                {/* Dòng TỔNG CỘNG kiểu Row 2 trong file Excel */}
                <tr className="border-b-2 border-slate-800 bg-rose-50 text-xs font-black text-rose-900">
                  <td colSpan={9} className="border-r border-rose-200 px-2.5 py-1.5 text-right uppercase">
                    TỔNG CỘNG ({fmtNum(execution.totals.rowCount)} DÒNG):
                  </td>
                  <td className="border-r border-rose-200 px-2 py-1.5 text-right font-mono tabular-nums">
                    {fmtNum(execution.totals.totalSoLuongKg)}
                  </td>
                  <td className="border-r border-rose-200 px-2 py-1.5 text-right text-slate-400">—</td>
                  <td className="border-r border-rose-200 px-2 py-1.5 text-right font-mono tabular-nums">
                    {fmtNum(execution.totals.totalThanhTien)}
                  </td>
                  <td className="border-r border-rose-200 px-2 py-1.5 text-right font-mono tabular-nums">
                    {fmtNum(execution.totals.totalTruCoc)}
                  </td>
                  <td className="border-r border-rose-200 px-2 py-1.5 text-right font-mono tabular-nums">
                    {fmtNum(execution.totals.totalTamUng)}
                  </td>
                  <td className="border-r border-rose-200 px-2 py-1.5 text-right font-mono tabular-nums">
                    {fmtNum(execution.totals.totalThanhToan)}
                  </td>
                  <td colSpan={4} className="border-r border-rose-200 px-2 py-1.5 text-left text-[11px]">
                    Chưa TT: {fmtNum(execution.totals.unpaidCount)} dòng
                  </td>
                  <td className="border-r border-rose-200 px-2 py-1.5 text-right font-mono tabular-nums">
                    {fmtNum(execution.totals.totalCanThucTeKg)}
                  </td>
                  <td className="border-r border-rose-200 px-2 py-1.5 text-right font-mono tabular-nums">
                    {fmtNum(execution.totals.totalHaoHutKg)}
                  </td>
                  <td className="border-r border-rose-200 px-2 py-1.5 text-right font-mono tabular-nums">
                    {fmtNum(execution.totals.totalLuaKhoSauSayKg)}
                  </td>
                  <td colSpan={2} className="px-2 py-1.5" />
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200">
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={24} className="px-4 py-10 text-center text-sm font-semibold text-slate-500">
                      Không có dòng nào khớp với điều kiện lọc hiện tại. Thử bấm bỏ bớt chip điều kiện ở trên để mở rộng kết quả.
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row) => (
                    <tr key={row.id} className="hover:bg-emerald-50/40">
                      <td className="border-r border-slate-200 px-2 py-1.5 text-center">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-black ${
                            row.source === 'fresh'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {row.source === 'fresh' ? 'TƯƠI' : 'KHÔ'}
                        </span>
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-center font-mono text-[11px] text-slate-500">
                        {row.rowNumber}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-center font-mono font-bold text-slate-800">
                        {row.soHd || '—'}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-center font-mono font-semibold text-slate-800 tabular-nums">
                        {row.ngayCan}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 font-semibold text-slate-800">
                        {row.nhanVienThuMua}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 font-bold text-slate-900">
                        {row.nhaCungCap}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 font-mono font-semibold text-slate-800">
                        {row.phuongTien}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 font-bold text-slate-800">
                        {row.loaiLuaChuan || row.loaiLua}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 font-mono font-bold text-indigo-800">
                        {row.maLo}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono font-black text-slate-900 tabular-nums">
                        {fmtNum(row.soLuongKg)}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono text-slate-700 tabular-nums">
                        {row.donGia > 0 ? fmtNum(row.donGia) : ''}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {row.thanhTien > 0 ? fmtNum(row.thanhTien) : ''}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono text-slate-700 tabular-nums">
                        {row.truCoc > 0 ? fmtNum(row.truCoc) : ''}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono text-slate-700 tabular-nums">
                        {row.tamUng > 0 ? fmtNum(row.tamUng) : ''}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {row.thanhToan !== 0 ? fmtNum(row.thanhToan) : ''}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-bold ${
                            row.isUnpaid
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-100 text-slate-800'
                          }`}
                        >
                          {row.nganHang}
                        </span>
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-center font-mono text-slate-700">
                        {row.ngayThanhToan}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 font-semibold text-slate-700">
                        {row.noiNhapHoacKho}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-bold ${
                            row.isPtNotArrived || row.isNotWeighedDrying || row.isWaitingNsx
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {row.trangThai}
                        </span>
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono text-slate-800 tabular-nums">
                        {row.canThucTeKg > 0 ? fmtNum(row.canThucTeKg) : ''}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono text-rose-700 tabular-nums">
                        {row.haoHutKg !== 0 ? fmtNum(row.haoHutKg) : ''}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono text-slate-800 tabular-nums">
                        {row.luaKhoSauSayKg > 0 ? fmtNum(row.luaKhoSauSayKg) : ''}
                      </td>
                      <td className="border-r border-slate-200 px-2 py-1.5 text-center font-mono text-slate-700">
                        {row.ngayXay}
                      </td>
                      <td className="px-2 py-1.5 text-slate-600 max-w-[260px] truncate" title={row.ghiChu}>
                        {row.ghiChu}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {execution.rows.length > displayLimit && (
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-600">
              <span>
                Đang hiển thị {fmtNum(visibleRows.length)} / {fmtNum(execution.rows.length)} dòng (hàng Tổng Cộng đã cộng đủ 100%).
              </span>
              <button
                type="button"
                onClick={() => setDisplayLimit((prev) => prev + 500)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                Xem thêm 500 dòng
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
