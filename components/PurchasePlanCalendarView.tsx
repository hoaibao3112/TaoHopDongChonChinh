'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildPurchasePlanMonth,
  DEFAULT_RICE_THRESHOLDS,
  getAvailableContractMonths,
  getEffectivePlanAmountVnd,
  getEffectivePlanKg,
  getThresholdColorLevel,
  parseContractRowsForCalendar,
  PlanColorLevel,
  PurchasePlanDaySummary,
  RiceThresholds,
} from '@/lib/purchase-plan/calendar-parser';
import { renderPurchasePlanCalendarPng } from '@/lib/purchase-plan/calendar-image-renderer';
import { ParsedContractRow } from '@/lib/rice-stats/contract-stats-parser';

const THRESHOLD_STORAGE_KEY = 'purchase_plan_thresholds_v1';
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
    maximumFractionDigits: 1,
  }).format(tons);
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
  const [selectedDay, setSelectedDay] = useState<PurchasePlanDaySummary | null>(null);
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
      if (selectedDay?.dateIso === dateIso) setSelectedDay(null);
    }
  };

  const hiddenSet = useMemo(() => new Set(hiddenDates), [hiddenDates]);

  const availableMonths = useMemo(() => getAvailableContractMonths(allRows), [allRows]);
  const activeMonth = selectedMonth || availableMonths[availableMonths.length - 1] || '12/2026';

  const monthSummary = useMemo(
    () => buildPurchasePlanMonth(allRows, activeMonth, onlyActiveContracts),
    [allRows, activeMonth, onlyActiveContracts]
  );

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
      dryTons: Number((dryKg / 1000).toFixed(1)),
      dryVnd: Math.round(dryVnd),
      freshTons: Number((freshKg / 1000).toFixed(1)),
      freshVnd: Math.round(freshVnd),
      totalTons: Number((totalKg / 1000).toFixed(1)),
      totalVnd: Math.round(dryVnd + freshVnd),
    };
  }, [monthSummary, hiddenSet]);

  const monthIndex = availableMonths.indexOf(activeMonth);
  const leadingEmpty = useMemo(() => getLeadingEmptyCells(activeMonth), [activeMonth]);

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
            ☀️ Khô: <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#4d8b11] align-middle mr-1" />0–{thresholds.dryGreenMaxTons}T ·{' '}
            <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#f1d55d] align-middle mx-1" />{thresholds.dryGreenMaxTons + 1}–{thresholds.dryYellowMaxTons}T ·{' '}
            <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#eb5d59] align-middle mx-1" />&gt;{thresholds.dryYellowMaxTons}T
          </span>
          <span className="font-bold text-slate-800">
            🌾 Tươi: <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#4d8b11] align-middle mr-1" />0–{thresholds.freshGreenMaxTons}T ·{' '}
            <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#f1d55d] align-middle mx-1" />{thresholds.freshGreenMaxTons + 1}–{thresholds.freshYellowMaxTons}T ·{' '}
            <span className="inline-block w-2.5 h-2.5 rounded-xs bg-[#eb5d59] align-middle mx-1" />&gt;{thresholds.freshYellowMaxTons}T
          </span>
        </div>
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

              return (
                <div
                  key={day.dateIso}
                  onClick={() => setSelectedDay(day)}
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
                    <span className="text-base sm:text-lg font-black text-slate-900">{day.dayNumber}</span>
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
          onClick={() => setSelectedDay(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-3xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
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
                  onClick={() => setSelectedDay(null)}
                  className="h-8 w-8 rounded-full bg-slate-200/70 text-slate-600 hover:bg-slate-300 font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {[
                { title: '☀️ LÚA KHÔ', bucket: selectedDay.dry },
                { title: '🌾 LÚA TƯƠI', bucket: selectedDay.fresh },
              ].map((sec) => (
                <div key={sec.title} className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-black text-slate-900">
                    <span>{sec.title}</span>
                    <span>
                      {sec.bucket.contractsCount} HĐ · {formatTonsVN(sec.bucket.totalTons)} tấn ·{' '}
                      {formatMoneyVN(sec.bucket.totalAmountVnd)}
                    </span>
                  </div>
                  {sec.bucket.rows.length === 0 ? (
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
                            <th className="px-3 py-2 text-right">Số Tấn</th>
                            <th className="px-3 py-2 text-right">Đơn Giá</th>
                            <th className="px-3 py-2 text-right">Thành Tiền</th>
                            <th className="px-3 py-2">Trạng Thái</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sec.bucket.rows.map((r, i) => (
                            <tr key={`${r.contractNo}-${i}`} className="hover:bg-slate-50">
                              <td className="px-3 py-2 font-bold text-slate-900">{r.supplier}</td>
                              <td className="px-3 py-2 font-mono">{r.contractNo}</td>
                              <td className="px-3 py-2">{r.variety}</td>
                              <td className="px-3 py-2 text-right font-mono font-bold">
                                {formatTonsVN(getEffectivePlanKg(r) / 1000)} T
                              </td>
                              <td className="px-3 py-2 text-right font-mono">
                                {r.unitPrice.toLocaleString('vi-VN')}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold">
                                {formatMoneyVN(getEffectivePlanAmountVnd(r))}
                              </td>
                              <td className="px-3 py-2">
                                <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                  {r.status}
                                </span>
                              </td>
                            </tr>
                          ))}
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
