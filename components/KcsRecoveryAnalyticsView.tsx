'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { extractNeededSheets } from '@/lib/rice-recovery/slim-upload';
import { extractRecoveryRowsInRange } from '@/lib/rice-recovery/engine';
import {
  buildAnalyticsZaloSummary,
  buildKcsRecoveryAnalytics,
  DEFAULT_VARIETY_THRESHOLDS,
  GroupStatsRow,
  QualityStatus,
} from '@/lib/rice-recovery/kcs-analytics';
import { buildAnalyticsExcelBuffer } from '@/lib/rice-recovery/export-analytics-excel';
import { formatDmy } from '@/lib/rice-recovery/vn-text';
import { SheetAoaMap } from '@/lib/rice-recovery/types';

type FileKey = 'khoFile' | 'tuoiFile' | 'xayLucFile' | 'xayNsxFile';
type PeriodMode = 'range' | 'month' | 'all';
type SubTab = 'kcs' | 'supplier' | 'region' | 'variety' | 'dryer' | 'lots';

const STORAGE_THRESHOLD_KEY = 'chonchinh_recovery_thresholds_v1';

const FILE_FIELDS: { key: FileKey; label: string; hint: string; icon: string }[] = [
  { key: 'khoFile', label: 'File Lúa Khô', hint: 'THỊNH_TỔNG NHẬP LÚA KHÔ NĂM 2026.xlsx', icon: '☀️' },
  { key: 'tuoiFile', label: 'File Lúa Tươi', hint: 'THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx', icon: '🌾' },
  { key: 'xayLucFile', label: 'File Xay Lứt 1, 2', hint: '1. FILE XAY_LUC 1 2_ 2026.xlsx', icon: '⚙️' },
  { key: 'xayNsxFile', label: 'File Xay NSX TM', hint: '1. XAY NONG SAN XANH_2026.xlsx', icon: '🏭' },
];

function getTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getOffsetIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fmtNum(n: number | null | undefined, digits = 0): string {
  if (n == null || Number.isNaN(n)) return '—';
  return n.toLocaleString('vi-VN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function StatusBadge({ status, badCount, warnCount }: { status: QualityStatus; badCount?: number; warnCount?: number }) {
  if (status === 'bad') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
        🔴 Thấp chuẩn{badCount != null ? ` (${badCount} lô)` : ''}
      </span>
    );
  }
  if (status === 'warn') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
        🟡 Theo dõi{warnCount != null && warnCount > 0 ? ` (${warnCount})` : ''}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
      🟢 Đạt chuẩn
    </span>
  );
}

export default function KcsRecoveryAnalyticsView() {
  const [sheetsMap, setSheetsMap] = useState<Record<FileKey, SheetAoaMap | null>>({
    khoFile: null,
    tuoiFile: null,
    xayLucFile: null,
    xayNsxFile: null,
  });
  const [fileNames, setFileNames] = useState<Record<FileKey, string>>({
    khoFile: '',
    tuoiFile: '',
    xayLucFile: '',
    xayNsxFile: '',
  });
  const [loadingKey, setLoadingKey] = useState<FileKey | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const [periodMode, setPeriodMode] = useState<PeriodMode>('all');
  const [dateFrom, setDateFrom] = useState<string>(() => getOffsetIso(-14));
  const [dateTo, setDateTo] = useState<string>(() => getTodayIso());
  const [monthKey, setMonthKey] = useState<string>(() => getTodayIso().slice(0, 7));

  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [varietyFilter, setVarietyFilter] = useState<string>('ALL');
  const [kcsFilter, setKcsFilter] = useState<string>('ALL');
  const [onlyAlert, setOnlyAlert] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [activeTab, setActiveTab] = useState<SubTab>('kcs');
  const [drillFilter, setDrillFilter] = useState<{ label: string; type: SubTab; value: string } | null>(null);

  const [thresholds, setThresholds] = useState<Record<string, number>>(DEFAULT_VARIETY_THRESHOLDS);
  const [dropBelowAvgPct, setDropBelowAvgPct] = useState<number>(1.5);
  const [showThresholdConfig, setShowThresholdConfig] = useState<boolean>(false);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_THRESHOLD_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          thresholds?: Record<string, number>;
          dropBelowAvgPct?: number;
        };
        if (parsed.thresholds) setThresholds({ ...DEFAULT_VARIETY_THRESHOLDS, ...parsed.thresholds });
        if (typeof parsed.dropBelowAvgPct === 'number') setDropBelowAvgPct(parsed.dropBelowAvgPct);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const saveThresholds = (next: Record<string, number>, nextDrop = dropBelowAvgPct) => {
    setThresholds(next);
    setDropBelowAvgPct(nextDrop);
    try {
      window.localStorage.setItem(
        STORAGE_THRESHOLD_KEY,
        JSON.stringify({ thresholds: next, dropBelowAvgPct: nextDrop })
      );
    } catch {
      // ignore
    }
  };

  const handleFileChange = async (key: FileKey, file: File | null) => {
    if (!file) return;
    setLoadingKey(key);
    setFileError(null);
    try {
      const buf = await file.arrayBuffer();
      const extracted = await extractNeededSheets(buf);
      setSheetsMap((prev) => ({ ...prev, [key]: extracted }));
      setFileNames((prev) => ({ ...prev, [key]: file.name }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không đọc được file Excel.';
      setFileError(
        `Lỗi đọc ${file.name}: ${msg}. Nếu file đang mở hoặc vừa sửa trên Excel, hãy lưu/đóng file rồi chọn lại.`
      );
    } finally {
      setLoadingKey(null);
    }
  };

  const effectiveRange = useMemo(() => {
    if (periodMode === 'all') return { from: null, to: null, label: 'Tất cả dữ liệu' };
    if (periodMode === 'month') {
      const [y, m] = monthKey.split('-').map(Number);
      if (!y || !m) return { from: null, to: null, label: 'Tất cả' };
      const lastDay = new Date(y, m, 0).getDate();
      const from = `${monthKey}-01`;
      const to = `${monthKey}-${String(lastDay).padStart(2, '0')}`;
      return { from, to, label: `Tháng ${String(m).padStart(2, '0')}/${y}` };
    }
    const label = `${dateFrom ? formatDmy(dateFrom) : '...'} → ${dateTo ? formatDmy(dateTo) : '...'}`;
    return { from: dateFrom || null, to: dateTo || null, label };
  }, [periodMode, dateFrom, dateTo, monthKey]);

  const rawExtraction = useMemo(() => {
    if (!sheetsMap.xayLucFile && !sheetsMap.xayNsxFile) return null;
    return extractRecoveryRowsInRange({
      khoSheets: sheetsMap.khoFile,
      tuoiSheets: sheetsMap.tuoiFile,
      xayLucSheets: sheetsMap.xayLucFile,
      xayNsxSheets: sheetsMap.xayNsxFile,
      dateFrom: effectiveRange.from,
      dateTo: effectiveRange.to,
    });
  }, [sheetsMap, effectiveRange]);

  const filteredRawRows = useMemo(() => {
    if (!rawExtraction) return [];
    return rawExtraction.rows.filter((r) => {
      if (sourceFilter !== 'ALL' && r.sheetSource !== sourceFilter) return false;
      if (varietyFilter !== 'ALL' && (r.loaiLua || '').trim() !== varietyFilter) return false;
      if (kcsFilter !== 'ALL' && !r.ksc.includes(kcsFilter)) return false;
      return true;
    });
  }, [rawExtraction, sourceFilter, varietyFilter, kcsFilter]);

  const analytics = useMemo(() => {
    if (!rawExtraction) return null;
    return buildKcsRecoveryAnalytics(filteredRawRows, {
      thresholds,
      dropBelowAvgPct,
    });
  }, [rawExtraction, filteredRawRows, thresholds, dropBelowAvgPct]);

  const availableVarieties = useMemo(() => {
    if (!rawExtraction) return [];
    return Array.from(
      new Set(rawExtraction.rows.map((r) => (r.loaiLua || '').trim()).filter(Boolean))
    ).sort();
  }, [rawExtraction]);

  const availableKcs = useMemo(() => {
    if (!rawExtraction) return [];
    const set = new Set<string>();
    rawExtraction.rows.forEach((r) => {
      r.ksc
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((k) => set.add(k));
    });
    return Array.from(set).sort();
  }, [rawExtraction]);

  const displayGroups: GroupStatsRow[] = useMemo(() => {
    if (!analytics) return [];
    const list =
      activeTab === 'kcs'
        ? analytics.byKcs
        : activeTab === 'supplier'
          ? analytics.bySupplier
          : activeTab === 'region'
            ? analytics.byRegion
            : activeTab === 'variety'
              ? analytics.byVariety
              : activeTab === 'dryer'
                ? analytics.byDryer
                : [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((g) => {
      if (onlyAlert && g.status === 'good' && g.badCount === 0) return false;
      if (q && !g.groupKey.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [analytics, activeTab, onlyAlert, searchQuery]);

  const displayLots = useMemo(() => {
    if (!analytics) return [];
    const q = searchQuery.trim().toLowerCase();
    return analytics.rows.filter((r) => {
      if (onlyAlert && r.status === 'good') return false;
      if (drillFilter) {
        if (drillFilter.type === 'kcs' && r.effectiveKcs !== drillFilter.value) return false;
        if (drillFilter.type === 'supplier' && r.effectiveSupplier !== drillFilter.value) return false;
        if (drillFilter.type === 'region' && r.effectiveRegion !== drillFilter.value) return false;
        if (drillFilter.type === 'variety' && r.effectiveVariety !== drillFilter.value) return false;
        if (drillFilter.type === 'dryer' && r.effectiveDryer !== drillFilter.value) return false;
      }
      if (q) {
        const hay = `${r.maLo} ${r.effectiveKcs} ${r.effectiveSupplier} ${r.effectiveRegion} ${r.effectiveVariety} ${r.tenPhuongTien}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [analytics, onlyAlert, drillFilter, searchQuery]);

  const handleCopyZalo = async () => {
    if (!analytics) return;
    const text = buildAnalyticsZaloSummary(analytics, effectiveRange.label);
    try {
      await navigator.clipboard.writeText(text);
      setCopyMessage('Đã copy báo cáo tóm tắt — dán vào Zalo (Ctrl + V) để gửi Ban Giám Đốc!');
      window.setTimeout(() => setCopyMessage(null), 4000);
    } catch {
      setCopyMessage('Không copy được tự động. Vui lòng thử lại.');
    }
  };

  const handleExportExcel = async () => {
    if (!analytics) return;
    setIsExporting(true);
    try {
      const buf = await buildAnalyticsExcelBuffer(analytics, effectiveRange.label);
      const blob = new Blob([buf], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Danh_Gia_Thu_Hoi_KCS_${getTodayIso()}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
    }
  };

  const handleDrillToLots = (type: SubTab, value: string) => {
    setDrillFilter({ label: value, type, value });
    setActiveTab('lots');
  };

  return (
    <div className="space-y-5">
      {/* Banner Header */}
      <div className="rounded-3xl bg-gradient-to-r from-teal-700 via-emerald-700 to-cyan-700 p-5 sm:p-6 text-white shadow-lg">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight">
              📊 Đánh Giá Hao Hụt & Tỷ Lệ Thu Hồi Theo KCS / Vùng Lúa
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-teal-100">
              Theo dõi theo từng Mã Lô từ 4 file (Lúa Tươi, Lúa Khô, Xay Lứt 1-2, Xay NSX TM) — xếp hạng KCS, Nhà cung cấp, Vùng cân & Giống lúa.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowThresholdConfig((v) => !v)}
              className="rounded-xl bg-white/15 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/25 cursor-pointer"
            >
              ⚙️ Ngưỡng chuẩn (%)
            </button>
            {analytics && (
              <>
                <button
                  type="button"
                  onClick={handleCopyZalo}
                  className="rounded-xl bg-white text-teal-900 px-3.5 py-2 text-xs font-black hover:bg-teal-50 cursor-pointer"
                >
                  📋 Copy Zalo
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={handleExportExcel}
                  className="rounded-xl bg-amber-400 text-slate-950 px-3.5 py-2 text-xs font-black hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
                >
                  {isExporting ? 'Đang xuất...' : '📥 Xuất Excel'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* 4 File Upload Cards */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {FILE_FIELDS.map((f) => {
            const loaded = Boolean(sheetsMap[f.key]);
            return (
              <label
                key={f.key}
                className={`flex flex-col justify-between rounded-2xl border p-3 cursor-pointer transition-all ${
                  loaded
                    ? 'border-emerald-300 bg-white/20'
                    : 'border-white/25 bg-white/10 hover:bg-white/15'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black">
                    {f.icon} {f.label}
                  </span>
                  <span className="rounded-full bg-black/20 px-2 py-0.5 text-[10px] font-bold">
                    {loadingKey === f.key ? 'Đang đọc...' : loaded ? '✓ Đã nạp' : 'Chọn file'}
                  </span>
                </div>
                <div className="mt-1.5 truncate text-[11px] text-teal-100">
                  {fileNames[f.key] || f.hint}
                </div>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    e.target.value = '';
                    void handleFileChange(f.key, file);
                  }}
                />
              </label>
            );
          })}
        </div>
      </div>

      {fileError && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
          ⚠️ {fileError}
        </div>
      )}

      {copyMessage && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900">
          ✅ {copyMessage}
        </div>
      )}

      {/* Cấu hình ngưỡng chuẩn (%) */}
      {showThresholdConfig && (
        <div className="rounded-3xl border border-teal-200 bg-white p-4 sm:p-5 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-slate-900">
                ⚙️ Cấu Hình Mức Chuẩn Thu Hồi Lúa Khô (%)
              </h2>
              <p className="text-xs text-slate-500">
                Hệ thống kết hợp 2 tiêu chí: thấp hơn mức chuẩn từng giống bên dưới HOẶC thấp hơn trung bình chung của cùng giống trong kỳ từ {dropBelowAvgPct}% trở lên.
              </p>
            </div>
            <button
              type="button"
              onClick={() => saveThresholds({ ...DEFAULT_VARIETY_THRESHOLDS }, 1.5)}
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              ↺ Khôi phục mặc định
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {Object.entries(thresholds).map(([key, val]) => (
              <div key={key} className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                <label className="block text-[11px] font-black text-slate-700">
                  {key === 'DEFAULT' ? 'Giống khác (Mặc định)' : key} (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={val}
                  onChange={(e) => {
                    const num = parseFloat(e.target.value);
                    if (!Number.isNaN(num)) {
                      saveThresholds({ ...thresholds, [key]: num });
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-900"
                />
              </div>
            ))}
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5">
              <label className="block text-[11px] font-black text-amber-900">
                Lệch dưới TB giống (%)
              </label>
              <input
                type="number"
                step="0.5"
                value={dropBelowAvgPct}
                onChange={(e) => {
                  const num = parseFloat(e.target.value);
                  if (!Number.isNaN(num)) saveThresholds(thresholds, num);
                }}
                className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-2 py-1 text-xs font-bold text-slate-900"
              />
            </div>
          </div>
        </div>
      )}

      {/* Bộ lọc thời gian & điều kiện */}
      <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-black text-slate-700">Kỳ đánh giá:</span>
          {(
            [
              { id: 'all', label: '🌐 Tất cả dữ liệu' },
              { id: 'range', label: '📅 Khoảng ngày xay' },
              { id: 'month', label: '🗓️ Theo tháng' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setPeriodMode(m.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                periodMode === m.id
                  ? 'bg-teal-700 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {m.label}
            </button>
          ))}

          {periodMode === 'range' && (
            <div className="flex flex-wrap items-center gap-2 ml-2">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
              />
              <span className="text-xs text-slate-400">→</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
              />
              <button
                type="button"
                onClick={() => {
                  setDateFrom(getOffsetIso(-7));
                  setDateTo(getTodayIso());
                }}
                className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                7 ngày
              </button>
              <button
                type="button"
                onClick={() => {
                  setDateFrom(getOffsetIso(-30));
                  setDateTo(getTodayIso());
                }}
                className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                30 ngày
              </button>
            </div>
          )}

          {periodMode === 'month' && (
            <input
              type="month"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              className="ml-2 rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1 border-t border-slate-100">
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800"
          >
            <option value="ALL">Tất cả nguồn xay</option>
            <option value="LỨC 1">LỨC 1</option>
            <option value="LỨC 2">LỨC 2</option>
            <option value="LỨC NSX">LỨC NSX</option>
          </select>

          <select
            value={varietyFilter}
            onChange={(e) => setVarietyFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800"
          >
            <option value="ALL">Tất cả giống lúa</option>
            {availableVarieties.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>

          <select
            value={kcsFilter}
            onChange={(e) => setKcsFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800"
          >
            <option value="ALL">Tất cả KCS</option>
            {availableKcs.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-1.5 text-xs font-bold text-rose-800 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyAlert}
              onChange={(e) => setOnlyAlert(e.target.checked)}
              className="accent-rose-600"
            />
            Chỉ hiện mục thấp chuẩn / cần theo dõi
          </label>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm KCS, NCC, vùng, mã lô..."
            className="ml-auto rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-800 w-56"
          />
        </div>
      </div>

      {!analytics ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm font-semibold text-slate-500">
          Hãy nạp 4 file Excel ở phía trên (tối thiểu 1 file Xay + file Lúa Khô / Lúa Tươi để ghép KCS & vùng cân) để xem bảng đánh giá.
        </div>
      ) : (
        <>
          {rawExtraction && rawExtraction.missingFiles.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900">
              ⚠️ {rawExtraction.missingFiles.join(' | ')}
            </div>
          )}

          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
              <div className="text-[11px] font-bold text-slate-500">Tổng số lô / Sản lượng khô</div>
              <div className="mt-1 text-lg font-black text-slate-900">{analytics.summary.totalLots} lô</div>
              <div className="text-xs font-semibold text-slate-600">
                {fmtNum(analytics.summary.totalLuaKhoKg)} kg lúa khô
              </div>
            </div>

            <div className="rounded-2xl border border-teal-200 bg-teal-50/60 p-3.5 shadow-2xs">
              <div className="text-[11px] font-bold text-teal-800">TB Thu hồi lúa khô / Đầu vào</div>
              <div className="mt-1 text-lg font-black text-teal-900">
                {analytics.summary.avgTyLeLuaKho != null
                  ? `${analytics.summary.avgTyLeLuaKho.toFixed(2)}%`
                  : '—'}
              </div>
              <div className="text-xs font-semibold text-teal-700">
                Đầu vào:{' '}
                {analytics.summary.avgTlDauVao != null
                  ? `${analytics.summary.avgTlDauVao.toFixed(2)}%`
                  : '—'}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
              <div className="text-[11px] font-bold text-slate-500">Phân loại chất lượng lô</div>
              <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs font-black">
                <span className="rounded-lg bg-rose-100 px-2 py-0.5 text-rose-800">
                  🔴 {analytics.summary.badCount}
                </span>
                <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-amber-800">
                  🟡 {analytics.summary.warnCount}
                </span>
                <span className="rounded-lg bg-emerald-100 px-2 py-0.5 text-emerald-800">
                  🟢 {analytics.summary.goodCount}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-3.5 shadow-2xs">
              <div className="text-[11px] font-bold text-rose-800">KCS thấp nhất kỳ</div>
              <div className="mt-1 truncate text-sm font-black text-rose-950">
                {analytics.summary.worstKcs?.groupKey ?? '—'}
              </div>
              <div className="text-xs font-bold text-rose-700">
                {analytics.summary.worstKcs?.avgTyLeLuaKho != null
                  ? `${analytics.summary.worstKcs.avgTyLeLuaKho.toFixed(2)}% (${analytics.summary.worstKcs.lotCount} lô)`
                  : '—'}
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5 shadow-2xs">
              <div className="text-[11px] font-bold text-amber-900">NCC / Vùng thấp nhất</div>
              <div className="mt-1 truncate text-sm font-black text-amber-950">
                {analytics.summary.worstSupplier?.groupKey ?? '—'}
              </div>
              <div className="truncate text-xs font-semibold text-amber-800">
                Vùng: {analytics.summary.worstRegion?.groupKey ?? '—'} (
                {analytics.summary.worstRegion?.avgTyLeLuaKho != null
                  ? `${analytics.summary.worstRegion.avgTyLeLuaKho.toFixed(2)}%`
                  : '—'}
                )
              </div>
            </div>
          </div>

          {/* Sub-tabs */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'kcs', label: `👤 Theo KCS (${analytics.byKcs.length})` },
                { id: 'supplier', label: `🏢 Theo Nhà Cung Cấp (${analytics.bySupplier.length})` },
                { id: 'region', label: `📍 Theo Vùng / Địa Điểm (${analytics.byRegion.length})` },
                { id: 'variety', label: `🌾 Theo Giống Lúa (${analytics.byVariety.length})` },
                { id: 'dryer', label: `🔥 Theo Điểm Sấy (${analytics.byDryer.length})` },
                { id: 'lots', label: `📦 Chi Tiết Từng Mã Lô (${analytics.rows.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  if (t.id !== 'lots') setDrillFilter(null);
                  setActiveTab(t.id);
                }}
                className={`rounded-2xl px-3.5 py-2 text-xs font-black cursor-pointer transition-all ${
                  activeTab === t.id
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {t.label}
              </button>
            ))}

            {drillFilter && activeTab === 'lots' && (
              <button
                type="button"
                onClick={() => setDrillFilter(null)}
                className="ml-auto rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
              >
                Đang lọc: {drillFilter.label} ✕
              </button>
            )}
          </div>

          {/* Table */}
          <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-2xs">
            {activeTab !== 'lots' ? (
              <table className="w-full text-left text-xs">
                <thead className="bg-teal-800 text-[11px] font-black uppercase text-white">
                  <tr>
                    <th className="px-3 py-3 w-12 text-center">Hạng</th>
                    <th className="px-3 py-3">
                      {activeTab === 'kcs'
                        ? 'KCS Thu Mua'
                        : activeTab === 'supplier'
                          ? 'Nhà Cung Cấp'
                          : activeTab === 'region'
                            ? 'Vùng / Địa Điểm Cân'
                            : activeTab === 'variety'
                              ? 'Giống Lúa'
                              : 'Điểm Sấy'}
                    </th>
                    <th className="px-3 py-3 text-right">Số lô</th>
                    <th className="px-3 py-3 text-right">Lúa khô (kg)</th>
                    <th className="px-3 py-3 text-right">Chênh lệch (kg)</th>
                    <th className="px-3 py-3 text-right">TB Thu hồi (%)</th>
                    <th className="px-3 py-3 text-right">Chuẩn (%)</th>
                    <th className="px-3 py-3 text-right">Lệch chuẩn</th>
                    <th className="px-3 py-3">Đánh giá</th>
                    <th className="px-3 py-3 text-center">Chi tiết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayGroups.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-8 text-center text-slate-500 font-medium">
                        Không có nhóm nào phù hợp bộ lọc hiện tại.
                      </td>
                    </tr>
                  ) : (
                    displayGroups.map((g, idx) => (
                      <tr key={g.groupKey} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 text-center font-black text-slate-500">{idx + 1}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-black text-slate-900">{g.groupKey}</div>
                          <div className="text-[11px] text-slate-500">{g.varieties.join(', ')}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold">{g.lotCount}</td>
                        <td className="px-3 py-2.5 text-right font-bold">{fmtNum(g.totalLuaKhoKg)}</td>
                        <td className="px-3 py-2.5 text-right font-semibold text-slate-700">
                          {fmtNum(g.totalChenhLechKg)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-black text-slate-900">
                          {g.avgTyLeLuaKho != null ? `${g.avgTyLeLuaKho.toFixed(2)}%` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-600">
                          {g.avgBenchmark != null ? `${g.avgBenchmark.toFixed(2)}%` : '—'}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-black ${
                            g.diffFromBenchmark == null
                              ? 'text-slate-400'
                              : g.diffFromBenchmark < 0
                                ? 'text-rose-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {g.diffFromBenchmark != null
                            ? `${g.diffFromBenchmark >= 0 ? '+' : ''}${g.diffFromBenchmark.toFixed(2)}%`
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge status={g.status} badCount={g.badCount} warnCount={g.warnCount} />
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleDrillToLots(activeTab, g.groupKey)}
                            className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-800 hover:bg-teal-100 cursor-pointer"
                          >
                            Xem lô →
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-teal-800 text-[11px] font-black uppercase text-white">
                  <tr>
                    <th className="px-3 py-3">Ngày xay</th>
                    <th className="px-3 py-3">Nguồn</th>
                    <th className="px-3 py-3">KCS</th>
                    <th className="px-3 py-3">Nhà cung cấp / Vùng</th>
                    <th className="px-3 py-3">Giống / Mã lô</th>
                    <th className="px-3 py-3 text-right">Lúa khô (kg)</th>
                    <th className="px-3 py-3 text-right">Thu hồi (%)</th>
                    <th className="px-3 py-3 text-right">Chuẩn / TB giống</th>
                    <th className="px-3 py-3">Đánh giá & Lý do</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayLots.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-slate-500 font-medium">
                        Không có lô nào phù hợp bộ lọc.
                      </td>
                    </tr>
                  ) : (
                    displayLots.slice(0, 300).map((r, idx) => (
                      <tr key={`${r.maLo}-${idx}`} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-semibold whitespace-nowrap">
                          {r.xayDate ? formatDmy(r.xayDate) : '—'}
                        </td>
                        <td className="px-3 py-2 font-bold text-slate-600">{r.sheetSource}</td>
                        <td className="px-3 py-2 font-black text-slate-900">{r.effectiveKcs}</td>
                        <td className="px-3 py-2">
                          <div className="font-bold text-slate-900">{r.effectiveSupplier}</div>
                          <div className="text-[11px] text-slate-500">{r.effectiveRegion}</div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-bold text-slate-800">{r.effectiveVariety}</div>
                          <div className="text-[11px] font-mono text-indigo-700">
                            {r.maLo.replace(/\r?\n/g, ', ')}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right font-bold">{fmtNum(r.tongLuaKhoForWeight)}</td>
                        <td
                          className={`px-3 py-2 text-right font-black ${
                            r.status === 'bad'
                              ? 'text-rose-700'
                              : r.status === 'warn'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {r.tyLeThuHoiLuaKho != null ? `${r.tyLeThuHoiLuaKho.toFixed(2)}%` : '—'}
                        </td>
                        <td className="px-3 py-2 text-right text-[11px] text-slate-600">
                          <div>Chuẩn: {r.expectedThreshold.toFixed(1)}%</div>
                          <div>
                            TB giống:{' '}
                            {r.varietyAvgLuaKho != null ? `${r.varietyAvgLuaKho.toFixed(2)}%` : '—'}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <StatusBadge status={r.status} />
                          {r.alertReasons.length > 0 && (
                            <div className="mt-1 text-[11px] font-semibold text-rose-700">
                              {r.alertReasons.join(' · ')}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
