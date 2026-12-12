'use client';

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { parseDryRiceWorkbook, parseFreshRiceWorkbook } from '@/lib/rice-query/excel-parser';
import {
  DEFAULT_RICE_FILTER_PLAN,
  executeRiceFilterPlan,
  parseRiceQueryRuleBased,
} from '@/lib/rice-query/filter-engine';
import { buildFilteredRiceWorkbookBuffer } from '@/lib/rice-query/export-filtered-excel';
import {
  QuerySortMode,
  RiceDatasetScope,
  RiceFilterPlan,
  RiceQueryRow,
} from '@/lib/rice-query/types';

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

interface QuickPromptPreset {
  label: string;
  query: string;
  preferredDataset: RiceDatasetScope;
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
    label: 'OM18 hôm nay có về không, mấy tấn?',
    query: 'OM18 hôm nay có về không bao nhiêu tấn',
    preferredDataset: 'both',
  },
  {
    label: 'Tuần này Nếp có về không, bao nhiêu tấn?',
    query: 'Tuần này lúa Nếp có về không bao nhiêu tấn',
    preferredDataset: 'both',
  },
  {
    label: 'Lúa tươi hôm nay chưa cân nhập sấy',
    query: 'Lúa tươi hôm nay mã nào chưa được cân nhập sấy',
    preferredDataset: 'fresh',
  },
  {
    label: 'Lúa tươi đang chờ nhập sấy (tất cả ngày)',
    query: 'Lúa tươi tất cả ngày chưa được cân nhập sấy',
    preferredDataset: 'fresh',
  },
  {
    label: 'Lúa khô PT chưa về chờ TT / Đang về',
    query: 'Lúa khô ghe nào chưa về chờ TT hoặc đang về',
    preferredDataset: 'dry',
  },
  {
    label: 'Lúa tươi chưa thanh toán (CHƯA TT)',
    query: 'Lúa tươi chưa thanh toán CHƯA TT',
    preferredDataset: 'fresh',
  },
  {
    label: 'Lúa khô chưa thanh toán (CHƯA TT)',
    query: 'Lúa khô chưa thanh toán CHƯA TT',
    preferredDataset: 'dry',
  },
  {
    label: 'Lúa chưa xay (cả Tươi & Khô)',
    query: 'Các mã lô chưa xay',
    preferredDataset: 'both',
  },
  {
    label: 'Xe chưa điền giá lúa',
    query: 'Các xe chưa có giá lúa',
    preferredDataset: 'both',
  },
] as const;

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

  const [freshRows, setFreshRows] = useState<RiceQueryRow[]>([]);
  const [dryRows, setDryRows] = useState<RiceQueryRow[]>([]);
  const [freshFileName, setFreshFileName] = useState<string>('');
  const [dryFileName, setDryFileName] = useState<string>('');
  const [latestFreshDate, setLatestFreshDate] = useState<string>('');
  const [latestDryDate, setLatestDryDate] = useState<string>('');

  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const [queryInput, setQueryInput] = useState('');
  const [activeQueryLabel, setActiveQueryLabel] = useState('');
  const [isCompiling, setIsCompiling] = useState(false);
  const [filterPlan, setFilterPlan] = useState<RiceFilterPlan>(DEFAULT_RICE_FILTER_PLAN);
  const [quickRefineText, setQuickRefineText] = useState('');
  const [displayLimit, setDisplayLimit] = useState(200);
  const [copyToast, setCopyToast] = useState<string | null>(null);

  const todayDmy = useMemo(() => getTodayVietnamDmy(), []);

  const hasData = freshRows.length > 0 || dryRows.length > 0;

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
    return Array.from(s);
  }, [freshRows, dryRows]);

  const knownFacilities = useMemo(() => {
    const s = new Set<string>();
    freshRows.forEach((r) => r.noiNhapHoacKho && s.add(r.noiNhapHoacKho));
    dryRows.forEach((r) => r.noiNhapHoacKho && s.add(r.noiNhapHoacKho));
    return Array.from(s);
  }, [freshRows, dryRows]);

  const defaultScope: RiceDatasetScope = useMemo(() => {
    if (freshRows.length > 0 && dryRows.length === 0) return 'fresh';
    if (dryRows.length > 0 && freshRows.length === 0) return 'dry';
    return 'both';
  }, [freshRows.length, dryRows.length]);

  const handleUploadFreshFile = async (file: File) => {
    setFileError(null);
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
    } catch (err: unknown) {
      setFileError(err instanceof Error ? err.message : 'Lỗi đọc file Excel Lúa Tươi');
    }
  };

  const handleUploadDryFile = async (file: File) => {
    setFileError(null);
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
      setFreshRows(Array.isArray(data.freshRows) ? data.freshRows : []);
      setDryRows(Array.isArray(data.dryRows) ? data.dryRows : []);
      setLatestFreshDate(data.latestFreshDate || '');
      setLatestDryDate(data.latestDryDate || '');
      setFreshFileName(data.freshFileName || 'LÚA TƯƠI MẶC ĐỊNH');
      setDryFileName(data.dryFileName || 'LÚA KHÔ MẶC ĐỊNH');
      setFilterPlan({ ...DEFAULT_RICE_FILTER_PLAN, dataset: 'both' });
      setActiveQueryLabel('');
    } catch (err: unknown) {
      setFileError(err instanceof Error ? err.message : 'Lỗi kết nối khi nạp file hệ thống');
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const runNaturalFilter = useCallback(
    async (rawText: string, overrideDataset?: RiceDatasetScope) => {
      const cleanQuery = rawText.trim();
      if (!cleanQuery || !hasData) return;

      setIsCompiling(true);
      setDisplayLimit(200);
      setActiveQueryLabel(cleanQuery);

      // Câu hỏi có điều kiện ngày xay / tổng hợp KCS: dùng parser theo luật để không mất điều kiện
      const localPlan = parseRiceQueryRuleBased(cleanQuery, {
        defaultDataset: overrideDataset || defaultScope,
        todayDmy,
        knownSuppliers,
        knownBuyers,
      });
      if (localPlan.millAsOfDmy || localPlan.millOnDmy || localPlan.showBuyerSummary || localPlan.showSupplierSummary) {
        setFilterPlan(localPlan);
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
          setFilterPlan(data.plan as RiceFilterPlan);
        } else {
          setFilterPlan(
            parseRiceQueryRuleBased(cleanQuery, {
              defaultDataset: overrideDataset || defaultScope,
              todayDmy,
              knownSuppliers,
              knownBuyers,
            })
          );
        }
      } catch {
        setFilterPlan(
          parseRiceQueryRuleBased(cleanQuery, {
            defaultDataset: overrideDataset || defaultScope,
            todayDmy,
            knownSuppliers,
            knownBuyers,
          })
        );
      } finally {
        setIsCompiling(false);
      }
    },
    [
      defaultScope,
      hasData,
      knownBuyers,
      knownFacilities,
      knownSuppliers,
      latestDryDate,
      latestFreshDate,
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
    setQuickRefineText('');
    setFilterPlan({ ...DEFAULT_RICE_FILTER_PLAN, dataset: defaultScope });
  };

  const showToast = (msg: string) => {
    setCopyToast(msg);
    window.setTimeout(() => setCopyToast(null), 3500);
  };

  const handleCopyLotCodes = async () => {
    const lots = execution.rows.map((r) => r.maLo).filter(Boolean);
    if (lots.length === 0) return;
    const ok = await copyTextSafe(lots.join('\n'));
    if (ok) showToast(`Đã copy ${lots.length} Mã Lô!`);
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
              ⚡ Lọc File Lúa Thông Minh (Gõ Yêu Cầu → Ra Bảng Excel &amp; Tổng Cộng)
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
              Bỏ File Lúa Tươi và/hoặc File Lúa Khô lên rồi gõ điều kiện cần lọc — trả thẳng về bảng dữ liệu Excel kèm hàng Tổng Cộng chính xác 100%.
            </p>
          </div>

          <button
            type="button"
            disabled={isLoadingFiles}
            onClick={handleLoadSystemFiles}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs sm:text-sm font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 cursor-pointer"
          >
            <span>{isLoadingFiles ? '⏳ Đang nạp 2 file...' : '⚡ Nạp 2 File Mặc Định Hệ Thống'}</span>
          </button>
        </div>

        <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* File Lúa Tươi */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/40 px-3.5 py-2.5">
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
                  : 'Chưa chọn file'}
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

          {/* File Lúa Khô */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/40 px-3.5 py-2.5">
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
                  : 'Chưa chọn file'}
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

        {fileError && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800">
            ⚠ {fileError}
          </div>
        )}

        {/* Thanh nhập câu yêu cầu lọc */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runNaturalFilter(queryInput);
          }}
          className="mt-4 flex flex-col gap-2 sm:flex-row"
        >
          <input
            type="text"
            disabled={!hasData || isCompiling}
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder={
              hasData
                ? 'VD: "Hôm nay OM18 có về không bao nhiêu tấn?", "Lúa tươi hôm nay mã nào chưa cân nhập sấy", "Lúa khô ghe nào chờ TT / đang về"...'
                : 'Vui lòng chọn File Lúa Tươi / Lúa Khô hoặc bấm Nạp File Mặc Định trước...'
            }
            className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none disabled:bg-slate-100"
          />
          <button
            type="submit"
            disabled={!hasData || isCompiling || !queryInput.trim()}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-black text-white shadow-sm hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
          >
            <span>{isCompiling ? '⏳ Đang lọc...' : '🔍 Lọc Excel'}</span>
          </button>
        </form>

        {/* Các nút lọc nhanh 1-click */}
        {hasData && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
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
        )}
      </section>

      {/* 2. Kết quả lọc dạng Bảng Excel + Tổng Cộng */}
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
                  value={quickRefineText}
                  onChange={(e) => setQuickRefineText(e.target.value)}
                  placeholder="Tìm thêm (tên, biển số, mã lô)..."
                  className="w-48 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-emerald-500"
                />

                <select
                  value={filterPlan.sortBy}
                  onChange={(e) =>
                    setFilterPlan((prev) => ({ ...prev, sortBy: e.target.value as QuerySortMode }))
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-emerald-500"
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

            {copyToast && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800">
                ✅ {copyToast}
              </div>
            )}

            {execution.supplierSummary && execution.supplierSummary.length > 0 && (
            <div className="rounded-2xl border border-sky-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-black text-sky-900">
                🏭 Nhà cung cấp giao hàng ({execution.rows.length} phiếu)
              </h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-sky-50 text-sky-900">
                      <th className="px-2 py-1 text-left">Nhà cung cấp</th>
                      <th className="px-2 py-1 text-right">Số phiếu</th>
                      <th className="px-2 py-1 text-right">Tấn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {execution.supplierSummary.map((s) => (
                      <tr key={s.buyer} className="border-t border-slate-100">
                        <td className="px-2 py-1 font-semibold">{s.buyer}</td>
                        <td className="px-2 py-1 text-right">{s.count}</td>
                        <td className="px-2 py-1 text-right">
                          {s.tons.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {execution.buyerSummary && execution.buyerSummary.length > 0 && (
            <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-black text-emerald-900">
                👤 KCS / người thu mua nhận hàng ({execution.rows.length} phiếu)
              </h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-emerald-50 text-emerald-900">
                      <th className="px-2 py-1 text-left">KCS</th>
                      <th className="px-2 py-1 text-right">Số phiếu</th>
                      <th className="px-2 py-1 text-right">Tấn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {execution.buyerSummary.map((b) => (
                      <tr key={b.buyer} className="border-t border-slate-100">
                        <td className="px-2 py-1 font-semibold">{b.buyer}</td>
                        <td className="px-2 py-1 text-right">{b.count}</td>
                        <td className="px-2 py-1 text-right">
                          {b.tons.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
