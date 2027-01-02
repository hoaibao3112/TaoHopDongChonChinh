'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildPurchasePlanMonth,
  DEFAULT_RICE_THRESHOLDS,
  formatThresholdLabels,
  getAvailableContractMonths,
  getThresholdColorLevel,
  parseContractRowsForCalendar,
  PlanColorLevel,
  PurchasePlanCalendarEntry,
  PurchasePlanDayBucket,
  PurchasePlanRowAdjustment,
  RiceThresholds,
} from '@/lib/purchase-plan/calendar-parser';
import { renderPurchasePlanCalendarPng } from '@/lib/purchase-plan/calendar-image-renderer';
import { ParsedContractRow } from '@/lib/rice-stats/contract-stats-parser';

const THRESHOLD_STORAGE_KEY = 'purchase_plan_thresholds_v2';
const HIDDEN_DAYS_STORAGE_KEY = 'purchase_plan_hidden_days_v1';

const WEEKDAY_HEADERS = [
  'Thứ 2',
  'Thứ 3',
  'Thứ 4',
  'Thứ 5',
  'Thứ 6',
  'Thứ 7',
  'Chủ Nhật',
];

function formatMoneyVN(vnd: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(vnd)) + ' đ';
}

function formatTonsVN(tons: number): string {
  return new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(tons));
}

function getFrameColorClasses(level: PlanColorLevel): string {
  if (level === 'green') {
    return 'bg-[#4d8b11] text-white border-[#3f750b]';
  }
  if (level === 'yellow') {
    return 'bg-[#f1d55d] text-slate-950 border-[#dfc03e]';
  }
  if (level === 'red') {
    return 'bg-[#eb5d59] text-white border-[#d64541]';
  }
  return 'bg-slate-50 text-slate-400 border-slate-200/80';
}

function getLeadingEmptyCells(monthKey: string): number {
  const [mStr, yStr] = monthKey.split('/');
  const m = Number(mStr);
  const y = Number(yStr);
  if (!m || !y) return 0;
  const firstDay = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  return (firstDay + 6) % 7; // Monday=0..Sunday=6
}

export default function PurchasePlanCalendarView() {
  const [allRows, setAllRows] = useState<ParsedContractRow[]>([]);
  const [fileName, setFileName] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [onlyActiveContracts, setOnlyActiveContracts] = useState<boolean>(true);
  const [autoOffsetExcess, setAutoOffsetExcess] = useState<boolean>(true);
  const [rowAdjustments, setRowAdjustments] = useState<Record<string, PurchasePlanRowAdjustment>>({});
  const [showAdjustPanel, setShowAdjustPanel] = useState<boolean>(false);
  const [adjustDateFilter, setAdjustDateFilter] = useState<string>('ALL');
  const [adjustSearchText, setAdjustSearchText] = useState<string>('');
  const [adjustOnlyHighlighted, setAdjustOnlyHighlighted] = useState<boolean>(false);
  const [thresholds, setThresholds] = useState<RiceThresholds>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(THRESHOLD_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as Partial<RiceThresholds>;
          if (
            typeof parsed.dryGreenMaxTons === 'number' &&
            typeof parsed.dryYellowMaxTons === 'number' &&
            typeof parsed.freshGreenMaxTons === 'number' &&
            typeof parsed.freshYellowMaxTons === 'number'
          ) {
            return parsed as RiceThresholds;
          }
        }
      } catch {}
    }
    return DEFAULT_RICE_THRESHOLDS;
  });
  const [showThresholdEditor, setShowThresholdEditor] = useState<boolean>(false);
  const [selectedDayDateIso, setSelectedDayDateIso] = useState<string | null>(null);
  const [hiddenDates, setHiddenDates] = useState<string[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(HIDDEN_DAYS_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        }
      } catch {}
    }
    return [];
  });
  const [showHiddenDays, setShowHiddenDays] = useState<boolean>(false);
  const [isCapturing, setIsCapturing] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadSampleFromServer = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/bao-cao-hop-dong/sample?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const buf = await res.arrayBuffer();
      const rawName = res.headers.get('X-Sample-Filename');
      const decodedName = rawName ? decodeURIComponent(rawName) : 'HỢP ĐỒNG LÚA NĂM 2026.xlsx';
      const rows = parseContractRowsForCalendar(buf);
      setAllRows(rows);
      setFileName(decodedName);
      setRowAdjustments({});
      setAdjustDateFilter('ALL');
      setAdjustSearchText('');
      const months = getAvailableContractMonths(rows);
      if (months.length > 0) {
        setSelectedMonth((prev) => prev || months[months.length - 1]);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không tải được file hợp đồng mẫu từ server.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`/api/bao-cao-hop-dong/sample?t=${Date.now()}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        const buf = await res.arrayBuffer();
        const rawName = res.headers.get('X-Sample-Filename');
        return {
          buf,
          name: rawName ? decodeURIComponent(rawName) : 'HỢP ĐỒNG LÚA NĂM 2026.xlsx',
        };
      })
      .then(({ buf, name }) => {
        if (!active) return;
        const rows = parseContractRowsForCalendar(buf);
        setAllRows(rows);
        setFileName(name);
        const months = getAvailableContractMonths(rows);
        if (months.length > 0) {
          setSelectedMonth((prev) => prev || months[months.length - 1]);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Không tải được file hợp đồng mẫu từ server.'
        );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleUploadContractFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const rows = parseContractRowsForCalendar(buf);
      if (rows.length === 0) {
        throw new Error('Không tìm thấy dữ liệu hợp đồng trong sheet CHI TIẾT HĐ 2026.');
      }
      setAllRows(rows);
      setFileName(file.name);
      setRowAdjustments({});
      setAdjustDateFilter('ALL');
      setAdjustSearchText('');
      const months = getAvailableContractMonths(rows);
      if (months.length > 0 && !months.includes(selectedMonth)) {
        setSelectedMonth(months[months.length - 1]);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? `Lỗi đọc file: ${err.message}` : 'Không thể đọc file Excel.'
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const updateThresholds = (next: RiceThresholds) => {
    setThresholds(next);
    try {
      localStorage.setItem(THRESHOLD_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  const persistHiddenDates = (next: string[]) => {
    setHiddenDates(next);
    try {
      localStorage.setItem(HIDDEN_DAYS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  const toggleHideDay = (dateIso: string) => {
    if (hiddenDates.includes(dateIso)) {
      persistHiddenDates(hiddenDates.filter((d) => d !== dateIso));
    } else {
      persistHiddenDates([...hiddenDates, dateIso]);
      if (selectedDayDateIso === dateIso) setSelectedDayDateIso(null);
    }
  };

  const hiddenSet = useMemo(() => new Set(hiddenDates), [hiddenDates]);

  const availableMonths = useMemo(() => getAvailableContractMonths(allRows), [allRows]);
  const activeMonth = selectedMonth || availableMonths[availableMonths.length - 1] || '12/2026';

  const monthSummary = useMemo(
    () =>
      buildPurchasePlanMonth(allRows, activeMonth, onlyActiveContracts, {
        autoOffsetExcess,
        rowAdjustments,
      }),
    [allRows, activeMonth, onlyActiveContracts, autoOffsetExcess, rowAdjustments]
  );

  const selectedDay = useMemo(
    () =>
      selectedDayDateIso
        ? monthSummary.days.find((d) => d.dateIso === selectedDayDateIso) ?? null
        : null,
    [monthSummary, selectedDayDateIso]
  );

  const applyRowAdjustmentPatch = (
    entry: PurchasePlanCalendarEntry,
    patch: PurchasePlanRowAdjustment
  ) => {
    setRowAdjustments((prev) => {
      const next = { ...prev };
      const merged: PurchasePlanRowAdjustment = {
        excluded: patch.excluded ?? next[entry.rowKey]?.excluded ?? false,
        earlyReceivedKg:
          patch.earlyReceivedKg ?? next[entry.rowKey]?.earlyReceivedKg ?? 0,
      };
      if (!merged.excluded && (!merged.earlyReceivedKg || merged.earlyReceivedKg <= 0)) {
        delete next[entry.rowKey];
      } else {
        next[entry.rowKey] = merged;
      }
      return next;
    });
  };

  const activeAdjustmentCount = useMemo(
    () =>
      Object.values(rowAdjustments).filter(
        (a) => a.excluded || (a.earlyReceivedKg ?? 0) > 0
      ).length,
    [rowAdjustments]
  );

  const adjustableDateOptions = useMemo(() => {
    const dates = new Set<string>();
    for (const entry of monthSummary.adjustableEntries) {
      dates.add(entry.expectedIso);
    }
    return Array.from(dates).sort();
  }, [monthSummary]);

  const filteredAdjustableEntries = useMemo(() => {
    const q = adjustSearchText.trim().toUpperCase();
    return monthSummary.adjustableEntries.filter((e) => {
      if (adjustDateFilter !== 'ALL' && e.expectedIso !== adjustDateFilter) return false;
      if (adjustOnlyHighlighted) {
        const modified =
          e.manualExcluded ||
          e.manualEarlyKg > 0 ||
          e.excessOffsetKg > 0 ||
          e.isEarlyReceipt;
        if (!modified) return false;
      }
      if (q) {
        const hay = `${e.row.supplier} ${e.row.contractNo} ${e.row.riceForm} ${e.row.variety} ${e.row.kcs}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [monthSummary, adjustDateFilter, adjustSearchText, adjustOnlyHighlighted]);

  const visibleTotals = useMemo(() => {
    let dryKg = 0;
    let dryVnd = 0;
    let freshKg = 0;
    let freshVnd = 0;
    let hiddenInMonth = 0;
    for (const d of monthSummary.days) {
      if (hiddenSet.has(d.dateIso)) {
        hiddenInMonth++;
        continue;
      }
      dryKg += d.dry.totalKg;
      dryVnd += d.dry.totalAmountVnd;
      freshKg += d.fresh.totalKg;
      freshVnd += d.fresh.totalAmountVnd;
    }
    const totalKg = dryKg + freshKg;
    return {
      hiddenInMonth,
      dryTons: Math.round(dryKg / 1000),
      dryVnd: Math.round(dryVnd),
      freshTons: Math.round(freshKg / 1000),
      freshVnd: Math.round(freshVnd),
      totalTons: Math.round(totalKg / 1000),
      totalVnd: Math.round(dryVnd + freshVnd),
    };
  }, [monthSummary, hiddenSet]);

  const monthIndex = availableMonths.indexOf(activeMonth);
  const leadingEmpty = useMemo(() => getLeadingEmptyCells(activeMonth), [activeMonth]);
  const dryLabels = useMemo(
    () => formatThresholdLabels(thresholds.dryGreenMaxTons, thresholds.dryYellowMaxTons),
    [thresholds.dryGreenMaxTons, thresholds.dryYellowMaxTons]
  );
  const freshLabels = useMemo(
    () => formatThresholdLabels(thresholds.freshGreenMaxTons, thresholds.freshYellowMaxTons),
    [thresholds.freshGreenMaxTons, thresholds.freshYellowMaxTons]
  );

  const handleCaptureImage = async () => {
    setIsCapturing(true);
    try {
      const blob = await renderPurchasePlanCalendarPng({
        monthSummary,
        thresholds,
        hiddenDates: hiddenSet,
        visibleTotals,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Ke_Hoach_Thu_Mua_Thang_${activeMonth.replace('/', '-')}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? `Lỗi chụp ảnh: ${err.message}` : 'Không thể xuất ảnh lịch.'
      );
    } finally {
      setIsCapturing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-slate-500">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-600 mb-3" />
        <p className="text-sm font-semibold">Đang tải Lịch Kế Hoạch Thu Mua...</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Thanh tiêu đề & nạp file hợp đồng */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-lg sm:text-xl font-black uppercase tracking-wide text-slate-900">
              🗓️ KẾ HOẠCH THU MUA (LÚA KHÔ &amp; LÚA TƯƠI)
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Nguồn: <b>{fileName || 'Chưa nạp file'}</b> ({allRows.length} dòng hợp đồng) · Bấm vào ô ngày bất kỳ để xem chi tiết từng hợp đồng.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleUploadContractFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 cursor-pointer"
            >
              📤 Nạp File Hợp Đồng (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => void loadSampleFromServer()}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              🔄 Bản mẫu Server
            </button>
            <button
              type="button"
              onClick={() => setShowThresholdEditor((v) => !v)}
              className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
            >
              🎨 Chỉnh mức màu
            </button>
            <button
              type="button"
              onClick={() => void handleCaptureImage()}
              disabled={isCapturing}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {isCapturing ? '⏳ Đang tạo ảnh...' : '📸 Chụp Ảnh Lịch (HD)'}
            </button>
          </div>
        </div>

        {/* Bộ chỉnh ngưỡng màu Xanh / Vàng / Đỏ */}
        {showThresholdEditor && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 text-xs grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="font-black text-amber-950">☀️ Ngưỡng Lúa Khô (tấn/ngày)</div>
              <div className="flex flex-wrap items-center gap-2">
                <span>Xanh: 0 –</span>
                <input
                  type="number"
                  value={thresholds.dryGreenMaxTons}
                  onChange={(e) =>
                    updateThresholds({
                      ...thresholds,
                      dryGreenMaxTons: Number(e.target.value) || 0,
                    })
                  }
                  className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold text-center"
                />
                <span>T · Vàng đến</span>
                <input
                  type="number"
                  value={thresholds.dryYellowMaxTons}
                  onChange={(e) =>
                    updateThresholds({
                      ...thresholds,
                      dryYellowMaxTons: Number(e.target.value) || 0,
                    })
                  }
                  className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold text-center"
                />
                <span>T · Trên là Đỏ</span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-black text-emerald-950">🌾 Ngưỡng Lúa Tươi (tấn/ngày)</div>
              <div className="flex flex-wrap items-center gap-2">
                <span>Xanh: 0 –</span>
                <input
                  type="number"
                  value={thresholds.freshGreenMaxTons}
                  onChange={(e) =>
                    updateThresholds({
                      ...thresholds,
                      freshGreenMaxTons: Number(e.target.value) || 0,
                    })
                  }
                  className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold text-center"
                />
                <span>T · Vàng đến</span>
                <input
                  type="number"
                  value={thresholds.freshYellowMaxTons}
                  onChange={(e) =>
                    updateThresholds({
                      ...thresholds,
                      freshYellowMaxTons: Number(e.target.value) || 0,
                    })
                  }
                  className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold text-center"
                />
                <span>T · Trên là Đỏ</span>
                <button
                  type="button"
                  onClick={() => updateThresholds(DEFAULT_RICE_THRESHOLDS)}
                  className="ml-auto rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Mặc định
                </button>
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-800">
            ⚠️ {errorMsg}
          </div>
        )}

        {/* Thanh chuyển tháng & chú thích màu */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={monthIndex <= 0}
              onClick={() => monthIndex > 0 && setSelectedMonth(availableMonths[monthIndex - 1])}
              className="h-9 w-9 rounded-xl border border-slate-200 bg-slate-50 font-black text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              ←
            </button>
            <select
              value={activeMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-1.5 text-sm font-black text-slate-900"
            >
              {availableMonths.length === 0 ? (
                <option value={activeMonth}>Tháng – {activeMonth}</option>
              ) : (
                availableMonths.map((mk) => (
                  <option key={mk} value={mk}>
                    Tháng – {mk}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              disabled={monthIndex === -1 || monthIndex >= availableMonths.length - 1}
              onClick={() =>
                monthIndex >= 0 &&
                monthIndex < availableMonths.length - 1 &&
                setSelectedMonth(availableMonths[monthIndex + 1])
              }
              className="h-9 w-9 rounded-xl border border-slate-200 bg-slate-50 font-black text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              →
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyActiveContracts}
                onChange={(e) => setOnlyActiveContracts(e.target.checked)}
              />
              <span>Chỉ hiện HĐ đang mở (MỚI / ĐANG NHẬN)</span>
            </label>

            <label
              className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer"
              title="Nếu các ngày trước nhận dư (Cột Còn lại âm) cùng hợp đồng, tự động trừ bù vào sản lượng ngày sau."
            >
              <input
                type="checkbox"
                checked={autoOffsetExcess}
                onChange={(e) => setAutoOffsetExcess(e.target.checked)}
              />
              <span>Tự cấn trừ lượng nhận dư ngày trước</span>
            </label>

            {monthSummary.adjustableEntries.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAdjustPanel((v) => !v)}
                className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-900 hover:bg-indigo-100 cursor-pointer"
              >
                {showAdjustPanel ? '▾ Thu gọn điều chỉnh' : `✏️ Điều chỉnh nhận sớm (${monthSummary.adjustableEntries.length})`}
                {activeAdjustmentCount > 0 ? ` · Đang chỉnh ${activeAdjustmentCount}` : ''}
              </button>
            )}

            {activeAdjustmentCount > 0 && (
              <button
                type="button"
                onClick={() => setRowAdjustments({})}
                className="rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                ↺ Đặt lại
              </button>
            )}

            {visibleTotals.hiddenInMonth > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowHiddenDays((v) => !v)}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {showHiddenDays
                    ? `🙈 Đang hiện ${visibleTotals.hiddenInMonth} ngày đã ẩn`
                    : `👁️ Đã ẩn ${visibleTotals.hiddenInMonth} ngày (Xem lại)`}
                </button>
                <button
                  type="button"
                  onClick={() => persistHiddenDates([])}
                  className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                >
                  Hiện tất cả
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Thống kê tổng tháng + Legend 2 mức màu */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 text-xs">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 flex items-center justify-between">
            <span className="font-bold text-slate-600">Tổng Tháng {activeMonth}:</span>
            <span className="font-black text-slate-900">
              {formatTonsVN(visibleTotals.totalTons)} tấn · {formatMoneyVN(visibleTotals.totalVnd)}
            </span>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50/50 px-4 py-2.5 flex items-center justify-between">
            <span className="font-bold text-amber-900">☀️ Lúa Khô:</span>
            <span className="font-black text-amber-950">
              {formatTonsVN(visibleTotals.dryTons)} tấn · {formatMoneyVN(visibleTotals.dryVnd)}
            </span>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 px-4 py-2.5 flex items-center justify-between">
            <span className="font-bold text-emerald-900">🌾 Lúa Tươi:</span>
            <span className="font-black text-emerald-950">
              {formatTonsVN(visibleTotals.freshTons)} tấn · {formatMoneyVN(visibleTotals.freshVnd)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-slate-600">
          <span className="font-bold text-slate-800">
            ☀️ Khô: <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#4d8b11] align-middle mr-1" />{dryLabels.greenRange} ·{' '}
            <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#f1d55d] align-middle mx-1" />{dryLabels.yellowRange} ·{' '}
            <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#eb5d59] align-middle mx-1" />{dryLabels.redRange}
          </span>
          <span className="font-bold text-slate-800">
            🌾 Tươi: <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#4d8b11] align-middle mr-1" />{freshLabels.greenRange} ·{' '}
            <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#f1d55d] align-middle mx-1" />{freshLabels.yellowRange} ·{' '}
            <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#eb5d59] align-middle mx-1" />{freshLabels.redRange}
          </span>
        </div>

        {(monthSummary.offsetCount > 0 || monthSummary.earlyReceiptCount > 0) && (
          <details className="rounded-2xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11px] text-amber-950">
            <summary className="cursor-pointer font-bold select-none">
              🔄 Tháng {activeMonth}: Có {monthSummary.offsetCount} dòng được tự cấn trừ từ ngày trước &amp; {monthSummary.earlyReceiptCount} dòng đã nhận sớm trên Excel — bấm xem chi tiết
            </summary>
            <div className="mt-2 max-h-48 overflow-y-auto space-y-1 border-t border-amber-200/80 pt-2">
              {monthSummary.adjustableEntries
                .filter((e) => e.excessOffsetKg > 0 || e.isEarlyReceipt)
                .map((e) => (
                  <div key={e.rowKey} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono font-bold text-amber-900">
                      {e.row.expectedDate}
                    </span>
                    <span>·</span>
                    <span className="font-bold">{e.row.supplier}</span>
                    <span>({e.row.contractNo} · {e.row.variety})</span>
                    {e.isEarlyReceipt && (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-900">
                        Nhận sớm Excel{e.row.deductDate ? ` (${e.row.deductDate})` : ''}:{' '}
                        {formatTonsVN(e.row.receivedKg / 1000)} T
                      </span>
                    )}
                    {e.excessOffsetKg > 0 && (
                      <span className="rounded bg-amber-200/70 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                        Tự trừ dư dòng {e.excessSourceRows.join(', ')}:{' '}
                        -{formatTonsVN(e.excessOffsetKg / 1000)} T
                      </span>
                    )}
                    <span>→ Còn tính lịch:</span>
                    <strong className="text-emerald-900">
                      {formatTonsVN(e.finalPlanKg / 1000)} T
                    </strong>
                  </div>
                ))}
            </div>
          </details>
        )}

        {showAdjustPanel && (
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-black text-indigo-950">
                ✏️ Điều chỉnh nhanh hợp đồng nhận sớm / bỏ dòng (Tháng {activeMonth})
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={adjustDateFilter}
                  onChange={(e) => setAdjustDateFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                >
                  <option value="ALL">Tất cả ngày ({adjustableDateOptions.length})</option>
                  {adjustableDateOptions.map((d) => {
                    const [, mm, dd] = d.split('-');
                    return (
                      <option key={d} value={d}>
                        Ngày {dd}/{mm}
                      </option>
                    );
                  })}
                </select>
                <input
                  type="search"
                  value={adjustSearchText}
                  onChange={(e) => setAdjustSearchText(e.target.value)}
                  placeholder="Tìm NCC, số HĐ, loại lúa..."
                  className="w-52 rounded-xl border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800"
                />
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adjustOnlyHighlighted}
                    onChange={(e) => setAdjustOnlyHighlighted(e.target.checked)}
                  />
                  <span>Chỉ hiện nhận sớm / cấn trừ / đang chỉnh</span>
                </label>
              </div>
            </div>

            <div className="max-h-72 overflow-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="sticky top-0 bg-slate-100 text-slate-700 border-b border-slate-200">
                  <tr>
                    <th className="px-2.5 py-2 font-bold">Ngày DK</th>
                    <th className="px-2.5 py-2 font-bold">Nhà Cung Cấp / HĐ</th>
                    <th className="px-2.5 py-2 font-bold">Loại Lúa</th>
                    <th className="px-2.5 py-2 text-right font-bold">Từ Excel</th>
                    <th className="px-2.5 py-2 text-right font-bold">Nhận sớm thêm (kg)</th>
                    <th className="px-2.5 py-2 text-center font-bold">Nhận xong (Bỏ)</th>
                    <th className="px-2.5 py-2 text-right font-bold">Tính Trên Lịch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAdjustableEntries.map((entry) => {
                    const isZero = entry.finalPlanKg <= 0;
                    const afterOffsetKg = Math.max(0, entry.rawPlanKg - entry.excessOffsetKg);
                    return (
                      <tr
                        key={entry.rowKey}
                        className={
                          entry.manualExcluded
                            ? 'bg-rose-50/50 text-slate-400'
                            : entry.manualEarlyKg > 0
                              ? 'bg-indigo-50/40'
                              : entry.excessOffsetKg > 0 || entry.isEarlyReceipt
                                ? 'bg-amber-50/35'
                                : 'hover:bg-slate-50'
                        }
                      >
                        <td className="whitespace-nowrap px-2.5 py-2 font-mono font-semibold text-slate-800">
                          {entry.row.expectedDate}
                          {entry.row.deductDate && (
                            <div className="text-[10px] text-emerald-700">TC: {entry.row.deductDate}</div>
                          )}
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="font-bold text-slate-900">
                            {entry.row.supplier} ({entry.row.contractNo})
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {entry.isEarlyReceipt && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                Đã nhận Excel: {formatTonsVN(entry.row.receivedKg / 1000)}T
                              </span>
                            )}
                            {entry.excessOffsetKg > 0 && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                Tự trừ dư: -{formatTonsVN(entry.excessOffsetKg / 1000)}T
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2">
                          {entry.isDry ? '☀️ Khô' : '🌾 Tươi'} · {entry.row.variety}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono">
                          {formatTonsVN(entry.rawPlanKg / 1000)} T
                          {entry.excessOffsetKg > 0 && (
                            <div className="text-[10px] text-amber-800">
                              còn {formatTonsVN(afterOffsetKg / 1000)} T
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            step={1000}
                            disabled={entry.manualExcluded}
                            value={entry.manualEarlyKg > 0 ? entry.manualEarlyKg : ''}
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              const val = raw === '' ? 0 : Math.max(0, Number(raw) || 0);
                              applyRowAdjustmentPatch(entry, { earlyReceivedKg: val });
                            }}
                            placeholder="0"
                            className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-mono text-[11px] font-semibold text-slate-800 disabled:bg-slate-100 disabled:opacity-50"
                          />
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={entry.manualExcluded}
                            onChange={(e) =>
                              applyRowAdjustmentPatch(entry, { excluded: e.target.checked })
                            }
                            className="h-4 w-4 rounded border-slate-300 text-rose-600 cursor-pointer"
                          />
                        </td>
                        <td
                          className={`whitespace-nowrap px-2.5 py-2 text-right font-mono font-bold ${
                            isZero ? 'text-rose-600 line-through' : 'text-emerald-800'
                          }`}
                        >
                          {formatTonsVN(entry.finalPlanKg / 1000)} T
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Lưới Lịch Tháng (Thứ 2 -> Chủ Nhật) */}
      <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs overflow-x-auto">
        <div className="md:min-w-[1260px]">
          {/* Header Thứ 2 -> Chủ Nhật */}
          <div className="hidden md:grid grid-cols-7 gap-3.5 mb-3.5">
            {WEEKDAY_HEADERS.map((wd) => (
              <div
                key={wd}
                className="rounded-xl bg-sky-100/80 py-3 text-center text-sm sm:text-base font-black text-sky-900"
              >
                {wd}
              </div>
            ))}
          </div>

          {/* Các ô ngày */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-7 md:gap-3.5">
            {Array.from({ length: leadingEmpty }).map((_, idx) => (
              <div key={`empty-${idx}`} className="hidden md:block min-h-[245px]" />
            ))}

            {monthSummary.days.map((day) => {
              const isHidden = hiddenSet.has(day.dateIso);
              if (isHidden && !showHiddenDays) {
                return (
                  <div
                    key={day.dateIso}
                    className="min-h-0 md:min-h-[245px] rounded-2xl border border-dashed border-slate-200 bg-slate-50/30 p-3 flex flex-col justify-between text-slate-400"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-base font-bold text-slate-400">{day.dayNumber}</span>
                      <button
                        type="button"
                        onClick={() => toggleHideDay(day.dateIso)}
                        className="rounded-lg bg-white border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        👁️ Hiện lại
                      </button>
                    </div>
                    <div className="text-center text-xs italic">Đã ẩn ngày này</div>
                    <div />
                  </div>
                );
              }

              const dryLevel = getThresholdColorLevel(
                day.dry.totalTons,
                thresholds.dryGreenMaxTons,
                thresholds.dryYellowMaxTons
              );
              const freshLevel = getThresholdColorLevel(
                day.fresh.totalTons,
                thresholds.freshGreenMaxTons,
                thresholds.freshYellowMaxTons
              );
              const hasAny = day.totalKg > 0;

              const dayEntriesAll = [...day.dry.entries, ...day.fresh.entries];
              const dayHasOffsetOrEdit = dayEntriesAll.some(
                (e) => e.excessOffsetKg > 0 || e.manualExcluded || e.manualEarlyKg > 0 || e.isEarlyReceipt
              );
              return (
                <div
                  key={day.dateIso}
                  onClick={() => setSelectedDayDateIso(day.dateIso)}
                  className={`group min-h-0 md:min-h-[245px] rounded-2xl border p-3 text-left flex flex-col gap-2.5 transition-all cursor-pointer ${
                    isHidden
                      ? 'border-dashed border-amber-300 bg-amber-50/30 opacity-65'
                      : hasAny
                        ? 'border-slate-300 bg-white hover:shadow-md hover:border-slate-400'
                        : 'border-slate-200/70 bg-slate-50/40 hover:border-slate-300'
                  }`}
                >
                  {/* Header ngày */}
                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-base sm:text-lg font-black text-slate-900">{day.dayNumber}</span>
                      {dayHasOffsetOrEdit && (
                        <span
                          title="Ngày này có dòng nhận sớm / tự cấn trừ hoặc điều chỉnh tay"
                          className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 border border-amber-300/70"
                        >
                          🔄
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {hasAny && (
                        <span className="text-xs sm:text-sm font-black text-slate-700">
                          {formatTonsVN(day.totalTons)}T
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleHideDay(day.dateIso);
                        }}
                        title={isHidden ? 'Hiện lại ngày này' : 'Ẩn ngày này'}
                        className="opacity-0 group-hover:opacity-100 rounded bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600 hover:bg-slate-200 transition cursor-pointer"
                      >
                        {isHidden ? '👁️' : '🙈'}
                      </button>
                    </div>
                  </div>

                  {/* Khung 1: Lúa Khô */}
                  <div
                    className={`flex-1 rounded-xl border px-3 py-2.5 text-xs leading-snug flex flex-col justify-between ${getFrameColorClasses(
                      dryLevel
                    )}`}
                  >
                    <div className="flex items-center justify-between font-black">
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-950 border border-amber-300/90 shadow-2xs">
                        ☀️ LÚA KHÔ
                      </span>
                      <span className="text-xs">{day.dry.contractsCount > 0 ? `${day.dry.contractsCount} HĐ` : '-'}</span>
                    </div>
                    {day.dry.totalTons > 0 ? (
                      <>
                        <div className="text-lg sm:text-xl font-black tracking-tight">{formatTonsVN(day.dry.totalTons)} tấn</div>
                        <div className="truncate text-xs sm:text-[13px] font-bold opacity-95">{formatMoneyVN(day.dry.totalAmountVnd)}</div>
                      </>
                    ) : (
                      <div className="text-xs opacity-70">0 tấn</div>
                    )}
                  </div>

                  {/* Khung 2: Lúa Tươi */}
                  <div
                    className={`flex-1 rounded-xl border px-3 py-2.5 text-xs leading-snug flex flex-col justify-between ${getFrameColorClasses(
                      freshLevel
                    )}`}
                  >
                    <div className="flex items-center justify-between font-black">
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-950 border border-emerald-300/90 shadow-2xs">
                        🌾 LÚA TƯƠI
                      </span>
                      <span className="text-xs">{day.fresh.contractsCount > 0 ? `${day.fresh.contractsCount} HĐ` : '-'}</span>
                    </div>
                    {day.fresh.totalTons > 0 ? (
                      <>
                        <div className="text-lg sm:text-xl font-black tracking-tight">{formatTonsVN(day.fresh.totalTons)} tấn</div>
                        <div className="truncate text-xs sm:text-[13px] font-bold opacity-95">{formatMoneyVN(day.fresh.totalAmountVnd)}</div>
                      </>
                    ) : (
                      <div className="text-xs opacity-70">0 tấn</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Modal chi tiết hợp đồng khi bấm vào 1 ngày */}
      {selectedDay && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-6"
          onClick={() => setSelectedDayDateIso(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl max-h-[88vh] flex flex-col rounded-3xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50 px-5 py-4">
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-900">
                  📋 Chi Tiết Kế Hoạch Ngày {selectedDay.dateDmy}
                </h3>
                <p className="text-xs text-slate-500">
                  Tổng: <b>{formatTonsVN(selectedDay.totalTons)} tấn</b> ({selectedDay.totalContractsCount} HĐ) ·{' '}
                  {formatMoneyVN(selectedDay.totalAmountVnd)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleHideDay(selectedDay.dateIso)}
                  className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  {hiddenSet.has(selectedDay.dateIso)
                    ? '👁️ Hiện lại ngày này'
                    : '🙈 Ẩn ngày này khỏi lịch'}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDayDateIso(null)}
                  className="h-8 w-8 rounded-full bg-slate-200/70 text-slate-600 hover:bg-slate-300 font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {(
                [
                  { title: '☀️ LÚA KHÔ', bucket: selectedDay.dry },
                  { title: '🌾 LÚA TƯƠI', bucket: selectedDay.fresh },
                ] as Array<{ title: string; bucket: PurchasePlanDayBucket }>
              ).map((sec) => (
                <div key={sec.title} className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-black text-slate-900">
                    <span>{sec.title}</span>
                    <span>
                      {sec.bucket.contractsCount} HĐ · {formatTonsVN(sec.bucket.totalTons)} tấn ·{' '}
                      {formatMoneyVN(sec.bucket.totalAmountVnd)}
                    </span>
                  </div>
                  {sec.bucket.entries.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-400">
                      Không có lịch nhận {sec.title.toLowerCase()} trong ngày này.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-2xl border border-slate-200">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-bold">
                            <th className="px-3 py-2">Nhà Cung Cấp</th>
                            <th className="px-3 py-2">Số HĐ</th>
                            <th className="px-3 py-2">Loại Lúa</th>
                            <th className="px-3 py-2 text-right">Đã nhận sớm thêm (kg)</th>
                            <th className="px-3 py-2 text-center">Bỏ</th>
                            <th className="px-3 py-2 text-right">Số Tấn</th>
                            <th className="px-3 py-2 text-right">Đơn Giá</th>
                            <th className="px-3 py-2 text-right">Thành Tiền</th>
                            <th className="px-3 py-2">Trạng Thái</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sec.bucket.entries.map((entry) => {
                            const r = entry.row;
                            const isZero = entry.finalPlanKg <= 0;
                            return (
                              <tr
                                key={entry.rowKey}
                                className={
                                  entry.manualExcluded
                                    ? 'bg-rose-50/40 text-slate-400'
                                    : entry.excessOffsetKg > 0 || entry.isEarlyReceipt
                                      ? 'bg-amber-50/30 hover:bg-amber-50/50'
                                      : 'hover:bg-slate-50'
                                }
                              >
                                <td className="px-3 py-2 font-bold text-slate-900">
                                  <div>{r.supplier}</div>
                                  <div className="mt-0.5 flex flex-wrap gap-1 font-normal">
                                    {entry.isEarlyReceipt && (
                                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                        Nhận sớm Excel{r.deductDate ? ` (${r.deductDate})` : ''}:{' '}
                                        {formatTonsVN(r.receivedKg / 1000)}T
                                      </span>
                                    )}
                                    {entry.excessOffsetKg > 0 && (
                                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                        Tự trừ dư: -{formatTonsVN(entry.excessOffsetKg / 1000)}T
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-3 py-2 font-mono">{r.contractNo}</td>
                                <td className="px-3 py-2">{r.variety}</td>
                                <td className="px-3 py-2 text-right">
                                  <input
                                    type="number"
                                    min={0}
                                    step={1000}
                                    disabled={entry.manualExcluded}
                                    value={entry.manualEarlyKg > 0 ? entry.manualEarlyKg : ''}
                                    onChange={(e) => {
                                      const raw = e.target.value.trim();
                                      const val = raw === '' ? 0 : Math.max(0, Number(raw) || 0);
                                      applyRowAdjustmentPatch(entry, { earlyReceivedKg: val });
                                    }}
                                    placeholder="0"
                                    className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-mono text-[11px] font-semibold text-slate-800 disabled:bg-slate-100 disabled:opacity-50"
                                  />
                                </td>
                                <td className="px-3 py-2 text-center">
                                  <input
                                    type="checkbox"
                                    checked={entry.manualExcluded}
                                    onChange={(e) =>
                                      applyRowAdjustmentPatch(entry, { excluded: e.target.checked })
                                    }
                                    title="Tích nếu ngày này đã nhận xong ở ngày trước"
                                    className="h-4 w-4 rounded border-slate-300 text-rose-600 cursor-pointer"
                                  />
                                </td>
                                <td
                                  className={`px-3 py-2 text-right font-mono font-bold ${
                                    isZero ? 'text-rose-600 line-through' : ''
                                  }`}
                                >
                                  {formatTonsVN(entry.finalPlanKg / 1000)} T
                                </td>
                                <td className="px-3 py-2 text-right font-mono">
                                  {r.unitPrice.toLocaleString('vi-VN')}
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-semibold">
                                  {formatMoneyVN(entry.finalAmountVnd)}
                                </td>
                                <td className="px-3 py-2">
                                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                    {entry.manualExcluded ? 'ĐÃ BỎ' : r.status}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
