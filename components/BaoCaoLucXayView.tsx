'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  aggregateDailyReport,
  aggregateMonthlyReport,
  parseLucXayWorkbooks,
} from '@/lib/luc-xay/parser';
import { LucMachineId, LucXayParsedResult, MachineSummary } from '@/lib/luc-xay/types';
import { copyRichZaloToClipboard } from '@/lib/clipboard/richZaloCopy';
import { formatLucXayZaloHtml } from '@/lib/clipboard/zaloReportHtml';

function formatKg(val: number): string {
  return Math.round(val).toLocaleString('vi-VN');
}

function formatDateVi(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getWeekdayVi(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3) return '';
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const day = d.getUTCDay();
  const map = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  return map[day] || '';
}

function formatMonthVi(monthKey: string): string {
  const parts = monthKey.split('-');
  if (parts.length !== 2) return monthKey;
  return `Tháng ${parts[1]}/${parts[0]}`;
}

function parseHoursToDecimal(hhmm: string): number {
  const clean = hhmm.trim();
  if (!clean) return 0;
  if (clean.includes(':')) {
    const [hStr, mStr] = clean.split(':');
    const h = Number(hStr) || 0;
    const m = Number(mStr) || 0;
    return h + m / 60;
  }
  const num = Number(clean);
  return Number.isFinite(num) ? num : 0;
}

export default function BaoCaoLucXayView() {
  const [parsed, setParsed] = useState<LucXayParsedResult | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [luc12File, setLuc12File] = useState<File | null>(null);
  const [nsxFile, setNsxFile] = useState<File | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>('Chưa nạp dữ liệu');

  const [viewMode, setViewMode] = useState<'daily' | 'monthly'>('daily');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [machineFilter, setMachineFilter] = useState<'all' | LucMachineId>('all');
  const [isExporting, setIsExporting] = useState<boolean>(false);

  // Tiện ích copy tin nhắn Zalo theo mẫu nhóm Máy Lức
  const [zaloMachine, setZaloMachine] = useState<LucMachineId>('luc_1');
  const [zaloCa, setZaloCa] = useState<string>('KHÔI');
  const [zaloNghi, setZaloNghi] = useState<string>('03 giờ + 20:26 phút chờ lúa.\nTC: 23:26 phút');
  const [zaloHoatDong, setZaloHoatDong] = useState<string>('05:30');
  const [copiedZalo, setCopiedZalo] = useState<boolean>(false);

  const applyParsedResult = useCallback((res: LucXayParsedResult, label: string) => {
    setParsed(res);
    setSourceLabel(label);
    if (res.availableDates.length > 0) {
      setSelectedDate((prev) => (prev && res.availableDates.includes(prev) ? prev : res.availableDates[0]));
    }
    if (res.availableMonths.length > 0) {
      setSelectedMonth((prev) => (prev && res.availableMonths.includes(prev) ? prev : res.availableMonths[0]));
    }
  }, []);

  const loadSampleFromServer = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/luc-xay/sample', { method: 'POST' });
      const json = (await res.json()) as { success?: boolean; error?: string; data?: LucXayParsedResult };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || 'Không thể nạp 2 file mẫu');
      }
      applyParsedResult(json.data, '2 File Excel gốc trên hệ thống');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi nạp dữ liệu mẫu');
    } finally {
      setIsLoading(false);
    }
  }, [applyParsedResult]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSampleFromServer();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSampleFromServer]);

  const handleAnalyzeUploadedFiles = async () => {
    if (!luc12File && !nsxFile) {
      setError('Vui lòng chọn ít nhất 1 trong 2 file Excel (Lức 1-2 hoặc Lức NSX).');
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const [buf1, buf2] = await Promise.all([
        luc12File ? luc12File.arrayBuffer() : Promise.resolve(null),
        nsxFile ? nsxFile.arrayBuffer() : Promise.resolve(null),
      ]);
      const result = parseLucXayWorkbooks({ luc12Buffer: buf1, nsxBuffer: buf2 });
      if (result.rows.length === 0) {
        throw new Error('Không đọc được dòng dữ liệu hợp lệ nào có cột Ngày Xay.');
      }
      const names = [luc12File?.name, nsxFile?.name].filter(Boolean).join(' + ');
      applyParsedResult(result, `File tải lên: ${names}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi đọc file Excel');
    } finally {
      setIsLoading(false);
    }
  };

  const dailyReport = useMemo(() => {
    if (!parsed || !selectedDate) return null;
    return aggregateDailyReport(parsed.rows, selectedDate);
  }, [parsed, selectedDate]);

  const monthlyReport = useMemo(() => {
    if (!parsed || !selectedMonth) return null;
    return aggregateMonthlyReport(parsed.rows, selectedMonth);
  }, [parsed, selectedMonth]);

  const activeSummary: MachineSummary | null = useMemo(() => {
    const target = viewMode === 'daily' ? dailyReport : monthlyReport;
    if (!target) return null;
    return machineFilter === 'all' ? target.combined : target.machines[machineFilter];
  }, [viewMode, dailyReport, monthlyReport, machineFilter]);

  const handleStepDate = (delta: number) => {
    if (!parsed || parsed.availableDates.length === 0) return;
    // availableDates is sorted desc (newest first)
    const idx = parsed.availableDates.indexOf(selectedDate);
    if (idx === -1) return;
    const nextIdx = idx - delta; // +1 day means earlier index in desc array
    if (nextIdx >= 0 && nextIdx < parsed.availableDates.length) {
      setSelectedDate(parsed.availableDates[nextIdx]);
    }
  };

  const handleExportExcel = async () => {
    if (!parsed) return;
    const key = viewMode === 'daily' ? selectedDate : selectedMonth;
    if (!key) return;
    setIsExporting(true);
    setError(null);
    try {
      const res = await fetch('/api/luc-xay/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: viewMode,
          key,
          rows: parsed.rows,
        }),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || 'Lỗi xuất file Excel');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Bao_Cao_Luc_Xay_${viewMode}_${key}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi xuất Excel');
    } finally {
      setIsExporting(false);
    }
  };

  const zaloMessage = useMemo(() => {
    if (!dailyReport) return '';
    const m = dailyReport.machines[zaloMachine];
    const riceNames = m.byRiceType.map((r) => r.loaiLua).join(' + ') || 'Lúa khô';
    const hours = parseHoursToDecimal(zaloHoatDong);
    const avgKgPerHour = hours > 0 ? Math.round(m.tongLuaKhoKg / hours) : 0;
    const weekday = getWeekdayVi(dailyReport.date);
    const dateVi = formatDateVi(dailyReport.date);

    return [
      `${weekday}- Ngày ${dateVi}`,
      `* ${m.machineLabel}: Ca: ${zaloCa || '...'}`,
      `- Thời gian nghỉ cao điểm: ${zaloNghi}`,
      `- Thời gian hoạt động: ${zaloHoatDong ? `${zaloHoatDong} phút` : 'Không chạy'}`,
      `- Lúa khô ${riceNames} xay trong ca: ${formatKg(m.tongLuaKhoKg)} kg (Bồn: ${formatKg(m.luaKhoBonKg)} kg | Ghe: ${formatKg(m.luaKhoGheKg)} kg)`,
      `- Số lượng gạo sầy trong ca: ${formatKg(m.gaoSayKg)} kg`,
      ...(avgKgPerHour > 0 ? [`- Bình quân: ${formatKg(avgKgPerHour)} kg/h`] : []),
      `- Số lượng trấu thu hồi: ${formatKg(m.trauThuKg)} kg`,
    ].join('\n');
  }, [dailyReport, zaloMachine, zaloCa, zaloNghi, zaloHoatDong]);

  const zaloMessageHtml = useMemo(
    () => (zaloMessage ? formatLucXayZaloHtml(zaloMessage) : ''),
    [zaloMessage]
  );

  const handleCopyZalo = async () => {
    if (!zaloMessage) return;
    const ok = await copyRichZaloToClipboard(zaloMessageHtml, zaloMessage);
    if (ok) {
      setCopiedZalo(true);
      window.setTimeout(() => setCopiedZalo(false), 2000);
    }
  };

  const machineRowsList = useMemo(() => {
    const target = viewMode === 'daily' ? dailyReport : monthlyReport;
    if (!target) return [];
    return [target.machines.luc_1, target.machines.luc_2, target.machines.luc_nsx, target.combined];
  }, [viewMode, dailyReport, monthlyReport]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-3xl border border-blue-200/80 bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 p-5 sm:p-6 text-white shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-blue-500/20 border border-blue-400/30 px-3 py-1 text-[11px] font-bold text-blue-200">
              <span>🌾</span>
              <span>Mốc cố định theo cột NGÀY XAY · LỨC 1, LỨC 2 &amp; LỨC NSX</span>
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-black tracking-tight">
              Báo Cáo Lức Xay Theo Ngày &amp; Tháng
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-300">
              Tổng hợp Lúa Khô Bồn, Lúa Khô Ghe, Tổng Lúa Khô, Gạo Sầy &amp; Trấu Thu Hồi — tự động kiểm tra cân đối{' '}
              <strong className="text-emerald-300">Gạo Sầy + Trấu = Tổng Lúa Khô</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadSampleFromServer()}
              disabled={isLoading}
              className="rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 px-3.5 py-2 text-xs font-bold text-white transition cursor-pointer disabled:opacity-50"
            >
              {isLoading ? '⏳ Đang nạp...' : '⚡ Nạp 2 File Hệ Thống'}
            </button>
            {parsed && (
              <button
                type="button"
                onClick={() => void handleExportExcel()}
                disabled={isExporting}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-black text-white shadow-sm transition cursor-pointer disabled:opacity-50"
              >
                {isExporting ? '⏳ Đang xuất...' : '📥 Xuất Excel Báo Cáo'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Upload 2 File Excel */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                File 1: Lức 1 &amp; Lức 2 (.xlsx)
              </label>
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => setLuc12File(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-blue-800 hover:file:bg-blue-100 cursor-pointer"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                File 2: Xay Nông Sản Xanh — Lức NSX (.xlsx)
              </label>
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => setNsxFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-50 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-emerald-800 hover:file:bg-emerald-100 cursor-pointer"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleAnalyzeUploadedFiles()}
            disabled={isLoading || (!luc12File && !nsxFile)}
            className="shrink-0 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition cursor-pointer disabled:opacity-40"
          >
            📊 Đọc &amp; Phân Tích File Đã Chọn
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 border-t border-slate-100 pt-2.5">
          <span>
            Nguồn hiện tại: <strong className="text-slate-800">{sourceLabel}</strong>
          </span>
          {parsed && (
            <span>
              Đã đọc: <strong>{parsed.fileSummary.luc1Rows}</strong> mẻ Lức 1 ·{' '}
              <strong>{parsed.fileSummary.luc2Rows}</strong> mẻ Lức 2 ·{' '}
              <strong>{parsed.fileSummary.lucNsxRows}</strong> mẻ Lức NSX
            </span>
          )}
        </div>
      </section>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
          ⚠️ {error}
        </div>
      )}

      {parsed && (
        <>
          {/* Thanh điều khiển Ngày / Tháng + Lọc Máy */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setViewMode('daily')}
                className={`rounded-xl px-4 py-2 text-xs font-black transition cursor-pointer ${
                  viewMode === 'daily'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                📅 Xem Theo Ngày
              </button>
              <button
                type="button"
                onClick={() => setViewMode('monthly')}
                className={`rounded-xl px-4 py-2 text-xs font-black transition cursor-pointer ${
                  viewMode === 'monthly'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                📆 Xem Theo Tháng
              </button>

              {viewMode === 'daily' ? (
                <div className="flex items-center gap-1.5 ml-0 sm:ml-3">
                  <button
                    type="button"
                    onClick={() => handleStepDate(-1)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    title="Ngày trước"
                  >
                    ◀
                  </button>
                  <select
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    aria-label="Chọn ngày xay"
                    className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-black text-slate-900"
                  >
                    {parsed.availableDates.map((d) => (
                      <option key={d} value={d}>
                        {getWeekdayVi(d)} — {formatDateVi(d)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleStepDate(1)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    title="Ngày sau"
                  >
                    ▶
                  </button>
                </div>
              ) : (
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  aria-label="Chọn tháng xay"
                  className="ml-0 sm:ml-3 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-black text-slate-900"
                >
                  {parsed.availableMonths.map((m) => (
                    <option key={m} value={m}>
                      {formatMonthVi(m)}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Lọc theo máy */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Tất cả 3 máy' },
                  { id: 'luc_1', label: 'LỨC 1' },
                  { id: 'luc_2', label: 'LỨC 2' },
                  { id: 'luc_nsx', label: 'LỨC NSX' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMachineFilter(tab.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    machineFilter === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </section>

          {/* 4 Thẻ KPI Tổng Hợp */}
          {activeSummary && (
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-2xs">
                <div className="text-[11px] font-bold uppercase text-amber-800">
                  Tổng Lúa Khô ({activeSummary.machineLabel})
                </div>
                <div className="mt-1 text-2xl font-black text-amber-950 font-mono">
                  {formatKg(activeSummary.tongLuaKhoKg)} kg
                </div>
                <div className="mt-1.5 text-[11px] font-semibold text-amber-800">
                  Bồn: <strong>{formatKg(activeSummary.luaKhoBonKg)} kg</strong> · Ghe:{' '}
                  <strong>{formatKg(activeSummary.luaKhoGheKg)} kg</strong>
                </div>
              </div>

              <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 shadow-2xs">
                <div className="text-[11px] font-bold uppercase text-blue-800">
                  Tổng Gạo Sầy Thu Được
                </div>
                <div className="mt-1 text-2xl font-black text-blue-950 font-mono">
                  {formatKg(activeSummary.gaoSayKg)} kg
                </div>
                <div className="mt-1.5 text-[11px] font-semibold text-blue-800">
                  Thu hồi:{' '}
                  <strong>
                    {activeSummary.tongLuaKhoKg > 0
                      ? ((activeSummary.gaoSayKg / activeSummary.tongLuaKhoKg) * 100).toFixed(2)
                      : '0.00'}
                    %
                  </strong>{' '}
                  · {activeSummary.rowCount} mẻ
                </div>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-2xs">
                <div className="text-[11px] font-bold uppercase text-emerald-800">
                  Tổng Trấu Thu Hồi
                </div>
                <div className="mt-1 text-2xl font-black text-emerald-950 font-mono">
                  {formatKg(activeSummary.trauThuKg)} kg
                </div>
                <div className="mt-1.5 text-[11px] font-semibold text-emerald-800">
                  Tỷ lệ trấu:{' '}
                  <strong>
                    {activeSummary.tongLuaKhoKg > 0
                      ? ((activeSummary.trauThuKg / activeSummary.tongLuaKhoKg) * 100).toFixed(2)
                      : '0.00'}
                    %
                  </strong>
                </div>
              </div>

              <div
                className={`rounded-2xl border p-4 shadow-2xs ${
                  Math.abs(activeSummary.balanceDiffKg) > 2 || activeSummary.mismatchCount > 0
                    ? 'border-rose-300 bg-rose-50'
                    : 'border-teal-200 bg-teal-50/70'
                }`}
              >
                <div className="text-[11px] font-bold uppercase text-slate-700">
                  Cân Đối: Gạo Sầy + Trấu = Lúa Khô
                </div>
                <div className="mt-1 text-xl font-black font-mono text-slate-900">
                  {formatKg(activeSummary.gaoSayKg + activeSummary.trauThuKg)} kg
                </div>
                <div className="mt-1.5 text-[11px] font-bold">
                  {Math.abs(activeSummary.balanceDiffKg) <= 2 && activeSummary.mismatchCount === 0 ? (
                    <span className="text-teal-700">✓ Khớp chính xác 100%</span>
                  ) : (
                    <span className="text-rose-700">
                      ⚠️ Lệch {activeSummary.balanceDiffKg > 0 ? '+' : ''}
                      {formatKg(activeSummary.balanceDiffKg)} kg ({activeSummary.mismatchCount} mẻ lệch)
                    </span>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Bảng Tổng Hợp 3 Máy (LỨC 1, LỨC 2, LỨC NSX & TỔNG CỘNG) */}
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
            <div className="bg-[#1F4E78] px-4 py-3 text-white flex items-center justify-between">
              <h2 className="text-sm font-black">
                Bảng Tổng Hợp Theo Từng Máy —{' '}
                {viewMode === 'daily'
                  ? `${getWeekdayVi(selectedDate)}, ${formatDateVi(selectedDate)}`
                  : formatMonthVi(selectedMonth)}
              </h2>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-100 text-slate-700 uppercase text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3 text-left">Máy Xay</th>
                    <th className="py-2.5 px-3 text-center">Số Mẻ</th>
                    <th className="py-2.5 px-3 text-right">Lúa Khô Bồn (kg)</th>
                    <th className="py-2.5 px-3 text-right">Lúa Khô Ghe (kg)</th>
                    <th className="py-2.5 px-3 text-right">Tổng Lúa Khô (kg)</th>
                    <th className="py-2.5 px-3 text-right">Gạo Sầy (kg)</th>
                    <th className="py-2.5 px-3 text-right">Trấu Thu (kg)</th>
                    <th className="py-2.5 px-3 text-right">Gạo + Trấu (kg)</th>
                    <th className="py-2.5 px-3 text-right">Chênh Lệch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {machineRowsList.map((m) => {
                    const isCombined = m.machineId === 'combined';
                    const isMismatch = Math.abs(m.balanceDiffKg) > 2;
                    return (
                      <tr
                        key={m.machineId}
                        className={isCombined ? 'bg-amber-50/90 font-black' : 'hover:bg-slate-50'}
                      >
                        <td className="py-2.5 px-3 font-bold text-slate-900">{m.machineLabel}</td>
                        <td className="py-2.5 px-3 text-center">{m.rowCount}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatKg(m.luaKhoBonKg)}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{formatKg(m.luaKhoGheKg)}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-900">
                          {formatKg(m.tongLuaKhoKg)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-800">
                          {formatKg(m.gaoSayKg)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-800">
                          {formatKg(m.trauThuKg)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          {formatKg(m.gaoSayKg + m.trauThuKg)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono font-bold ${
                            isMismatch ? 'text-rose-700' : 'text-teal-700'
                          }`}
                        >
                          {isMismatch
                            ? `${m.balanceDiffKg > 0 ? '+' : ''}${formatKg(m.balanceDiffKg)}`
                            : '0 ✓'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Tổng hợp theo Loại Lúa */}
          {activeSummary && activeSummary.byRiceType.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
              <div className="bg-slate-800 px-4 py-2.5 text-white">
                <h2 className="text-xs sm:text-sm font-black">
                  Phân Theo Loại Lúa ({activeSummary.machineLabel})
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100 text-slate-700 text-[11px] uppercase">
                    <tr>
                      <th className="py-2 px-3 text-left">Loại Lúa</th>
                      <th className="py-2 px-3 text-center">Số Mẻ</th>
                      <th className="py-2 px-3 text-right">Lúa Khô Bồn (kg)</th>
                      <th className="py-2 px-3 text-right">Lúa Khô Ghe (kg)</th>
                      <th className="py-2 px-3 text-right">Tổng Lúa Khô (kg)</th>
                      <th className="py-2 px-3 text-right">Gạo Sầy (kg)</th>
                      <th className="py-2 px-3 text-right">Trấu Thu (kg)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeSummary.byRiceType.map((rt) => (
                      <tr key={rt.loaiLua} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-bold text-blue-900">{rt.loaiLua}</td>
                        <td className="py-2 px-3 text-center">{rt.count}</td>
                        <td className="py-2 px-3 text-right font-mono">{formatKg(rt.luaKhoBonKg)}</td>
                        <td className="py-2 px-3 text-right font-mono">{formatKg(rt.luaKhoGheKg)}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold">
                          {formatKg(rt.tongLuaKhoKg)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-blue-700">
                          {formatKg(rt.gaoSayKg)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700">
                          {formatKg(rt.trauThuKg)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Chế độ Ngày: Tiện ích tạo nhanh tin nhắn Zalo + Chi tiết từng mẻ */}
          {viewMode === 'daily' && dailyReport && (
            <>
              <section className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 sm:p-5 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-black text-indigo-950">
                      📋 Tạo Nhanh Tin Nhắn Báo Cáo Zalo (Theo Mẫu Nhóm Máy Lức)
                    </h3>
                    <p className="text-[11px] text-indigo-700">
                      Số liệu Lúa khô, Gạo sầy, Trấu tự động lấy từ file Excel; nhập thêm Ca &amp; Giờ chạy để copy có màu gửi Zalo PC.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyZalo()}
                    className="rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    {copiedZalo ? '✓ Đã Copy Tin Nhắn' : '📋 Copy Tin Nhắn Zalo'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Chọn Máy</label>
                    <select
                      value={zaloMachine}
                      onChange={(e) => setZaloMachine(e.target.value as LucMachineId)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold"
                    >
                      <option value="luc_1">LỨC 1</option>
                      <option value="luc_2">LỨC 2</option>
                      <option value="luc_nsx">LỨC NSX</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Ca Trực</label>
                    <input
                      type="text"
                      value={zaloCa}
                      onChange={(e) => setZaloCa(e.target.value)}
                      placeholder="VD: KHÔI, ĐỨC, CẦN..."
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Thời Gian Hoạt Động (HH:mm)
                    </label>
                    <input
                      type="text"
                      value={zaloHoatDong}
                      onChange={(e) => setZaloHoatDong(e.target.value)}
                      placeholder="VD: 05:30"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Nghỉ Cao Điểm / Chờ Lúa
                    </label>
                    <input
                      type="text"
                      value={zaloNghi}
                      onChange={(e) => setZaloNghi(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
                    />
                  </div>
                </div>

                <div
                  className="rounded-xl border border-indigo-200 bg-white p-3.5 text-xs sm:text-sm leading-relaxed select-all"
                  dangerouslySetInnerHTML={{ __html: zaloMessageHtml }}
                />
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                <div className="bg-slate-800 px-4 py-2.5 text-white flex items-center justify-between">
                  <h2 className="text-xs sm:text-sm font-black">
                    Chi Tiết Các Mẻ Xay Ngày {formatDateVi(selectedDate)}
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-100 text-slate-700 text-[11px] uppercase">
                      <tr>
                        <th className="py-2 px-3 text-center">Máy</th>
                        <th className="py-2 px-3 text-left">Mã Xay</th>
                        <th className="py-2 px-3 text-left">Phương Tiện</th>
                        <th className="py-2 px-3 text-center">Loại Lúa</th>
                        <th className="py-2 px-3 text-right">Lúa Khô Bồn</th>
                        <th className="py-2 px-3 text-right">Lúa Khô Ghe</th>
                        <th className="py-2 px-3 text-right">Tổng Lúa Khô</th>
                        <th className="py-2 px-3 text-right">Gạo Sầy</th>
                        <th className="py-2 px-3 text-right">Trấu Thu</th>
                        <th className="py-2 px-3 text-right">Cân Đối</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dailyReport.rows
                        .filter((r) => machineFilter === 'all' || r.machineId === machineFilter)
                        .map((r, idx) => (
                          <tr
                            key={`${r.machineId}-${r.rowIndex}-${idx}`}
                            className={r.hasBalanceMismatch ? 'bg-rose-50' : 'hover:bg-slate-50'}
                          >
                            <td className="py-2 px-3 text-center font-bold">{r.machineLabel}</td>
                            <td className="py-2 px-3 font-mono">{r.maXay || '—'}</td>
                            <td className="py-2 px-3">{r.phuongTien || '—'}</td>
                            <td className="py-2 px-3 text-center font-bold text-blue-900">{r.loaiLua}</td>
                            <td className="py-2 px-3 text-right font-mono">{formatKg(r.luaKhoBonKg)}</td>
                            <td className="py-2 px-3 text-right font-mono">{formatKg(r.luaKhoGheKg)}</td>
                            <td className="py-2 px-3 text-right font-mono font-bold">
                              {formatKg(r.tongLuaKhoKg)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-blue-700">
                              {formatKg(r.gaoSayKg)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700">
                              {formatKg(r.trauThuKg)}
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-mono font-bold ${
                                r.hasBalanceMismatch ? 'text-rose-700' : 'text-teal-700'
                              }`}
                            >
                              {r.hasBalanceMismatch
                                ? `${r.balanceDiffKg > 0 ? '+' : ''}${formatKg(r.balanceDiffKg)}`
                                : '✓'}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {/* Chế độ Tháng: Bảng theo từng ngày xay */}
          {viewMode === 'monthly' && monthlyReport && (
            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
              <div className="bg-slate-800 px-4 py-2.5 text-white flex items-center justify-between">
                <h2 className="text-xs sm:text-sm font-black">
                  Chi Tiết Từng Ngày Trong {formatMonthVi(selectedMonth)} (Bấm vào ngày để xem chi tiết)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100 text-slate-700 text-[11px] uppercase">
                    <tr>
                      <th className="py-2 px-3 text-left">Ngày Xay</th>
                      <th className="py-2 px-3 text-right">Lức 1 (kg)</th>
                      <th className="py-2 px-3 text-right">Lức 2 (kg)</th>
                      <th className="py-2 px-3 text-right">Lức NSX (kg)</th>
                      <th className="py-2 px-3 text-right">Lúa Khô Bồn</th>
                      <th className="py-2 px-3 text-right">Lúa Khô Ghe</th>
                      <th className="py-2 px-3 text-right">Tổng Lúa Khô</th>
                      <th className="py-2 px-3 text-right">Gạo Sầy</th>
                      <th className="py-2 px-3 text-right">Trấu Thu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monthlyReport.dailyBreakdown.map((d) => (
                      <tr
                        key={d.date}
                        onClick={() => {
                          setSelectedDate(d.date);
                          setViewMode('daily');
                        }}
                        className="hover:bg-blue-50/70 cursor-pointer transition-colors"
                      >
                        <td className="py-2 px-3 font-bold text-blue-800 underline decoration-blue-200">
                          {getWeekdayVi(d.date)}, {formatDateVi(d.date)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono">{formatKg(d.luc1Kg)}</td>
                        <td className="py-2 px-3 text-right font-mono">{formatKg(d.luc2Kg)}</td>
                        <td className="py-2 px-3 text-right font-mono">{formatKg(d.lucNsxKg)}</td>
                        <td className="py-2 px-3 text-right font-mono">{formatKg(d.luaKhoBonKg)}</td>
                        <td className="py-2 px-3 text-right font-mono">{formatKg(d.luaKhoGheKg)}</td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-amber-900">
                          {formatKg(d.tongLuaKhoKg)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-blue-700">
                          {formatKg(d.gaoSayKg)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700">
                          {formatKg(d.trauThuKg)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
