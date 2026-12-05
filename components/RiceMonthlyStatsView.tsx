'use client';

import React, { useState, useMemo } from 'react';
import { RiceMonthlyStatsResult } from '@/lib/rice-stats/types';
import { analyzeRiceMonthlyStats } from '@/lib/rice-stats/monthly-stats-parser';
import { renderAllStatsChartsClient } from '@/lib/rice-stats/client-chart-png';
import {
  BuyerRankingChart,
  ContractCharts,
  CostCharts,
  DailyStackedBarChart,
  FinancialCharts,
  LossAndKcsCharts,
  MillingCharts,
  MillingOutputCharts,
  PipelineFunnelChart,
  RegionBarChart,
  VarietyDonutChart,
} from './RiceStatsCharts';

type ActiveTab = 'overview' | 'buyers' | 'costs' | 'loss' | 'milling' | 'financial' | 'contracts' | 'pipeline';
type TraceStatusFilter = 'all' | 'Đã ra gạo sầy' | 'Chờ xay tại lức' | 'Chưa đưa vào lức xay';

function fmtNum(n: number, decimals = 0): string {
  return n.toLocaleString('vi-VN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtTons(kg: number): string {
  return fmtNum(kg / 1000, 2);
}

function fmtMoney(n: number): string {
  return `${Math.round(n).toLocaleString('vi-VN')} đ`;
}

export default function RiceMonthlyStatsView() {
  const [freshFile, setFreshFile] = useState<File | null>(null);
  const [dryFile, setDryFile] = useState<File | null>(null);
  const [contractFile, setContractFile] = useState<File | null>(null);
  const [luc12File, setLuc12File] = useState<File | null>(null);
  const [lucNsxFile, setLucNsxFile] = useState<File | null>(null);
  const [useLocalSample, setUseLocalSample] = useState(false);
  const [monthKey, setMonthKey] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [traceFilter, setTraceFilter] = useState<TraceStatusFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<RiceMonthlyStatsResult | null>(null);

  const runAnalysis = async (opts?: {
    overrideMonth?: string;
    localSample?: boolean;
    fFile?: File | null;
    dFile?: File | null;
    cFile?: File | null;
    l12File?: File | null;
    lNsxFile?: File | null;
  }) => {
    const f = opts?.fFile !== undefined ? opts.fFile : freshFile;
    const d = opts?.dFile !== undefined ? opts.dFile : dryFile;
    const c = opts?.cFile !== undefined ? opts.cFile : contractFile;
    const l12 = opts?.l12File !== undefined ? opts.l12File : luc12File;
    const lNsx = opts?.lNsxFile !== undefined ? opts.lNsxFile : lucNsxFile;
    const useSample = opts?.localSample !== undefined ? opts.localSample : useLocalSample;
    const targetMonth = opts?.overrideMonth !== undefined ? opts.overrideMonth : monthKey;

    if (!f && !d && !c && !l12 && !lNsx && !useSample) {
      setError('Vui lòng chọn ít nhất 1 file Excel Lúa Tươi, Lúa Khô, Hợp Đồng hoặc Lức Xay (hoặc bấm Nạp 5 file mặc định).');
      return;
    }

    setError(null);
    setIsLoading(true);
    try {
      // Nếu người dùng chọn file từ máy -> phân tích trực tiếp trên trình duyệt (tránh giới hạn 4.5MB của Vercel & siêu nhanh)
      if (!useSample && (f || d || c || l12 || lNsx)) {
        const [freshBuf, dryBuf, contractBuf, luc12Buf, lucNsxBuf] = await Promise.all([
          f ? f.arrayBuffer().then((ab) => new Uint8Array(ab)) : Promise.resolve(null),
          d ? d.arrayBuffer().then((ab) => new Uint8Array(ab)) : Promise.resolve(null),
          c ? c.arrayBuffer().then((ab) => new Uint8Array(ab)) : Promise.resolve(null),
          l12 ? l12.arrayBuffer().then((ab) => new Uint8Array(ab)) : Promise.resolve(null),
          lNsx ? lNsx.arrayBuffer().then((ab) => new Uint8Array(ab)) : Promise.resolve(null),
        ]);
        const result = analyzeRiceMonthlyStats({
          freshBuffer: freshBuf,
          dryBuffer: dryBuf,
          contractBuffer: contractBuf,
          luc12Buffer: luc12Buf,
          lucNsxBuffer: lucNsxBuf,
          monthKey: targetMonth || undefined,
        });
        setStats(result);
        setMonthKey(result.monthKey);
        return;
      }

      const fd = new FormData();
      if (f) fd.append('freshFile', f);
      if (d) fd.append('dryFile', d);
      if (c) fd.append('contractFile', c);
      if (l12) fd.append('luc12File', l12);
      if (lNsx) fd.append('lucNsxFile', lNsx);
      if (useSample) fd.append('useLocalSample', 'true');
      if (targetMonth) fd.append('monthKey', targetMonth);

      const res = await fetch('/api/rice-stats/analyze', {
        method: 'POST',
        body: fd,
      });
      const rawText = await res.text();
      let json: { success?: boolean; data?: RiceMonthlyStatsResult; error?: string } = {};
      try {
        json = JSON.parse(rawText);
      } catch {
        throw new Error(
          res.status === 413
            ? 'Tổng dung lượng file vượt quá giới hạn máy chủ.'
            : `Lỗi máy chủ (${res.status}): ${rawText.slice(0, 120)}`
        );
      }
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || 'Không thể phân tích dữ liệu');
      }
      setStats(json.data);
      setMonthKey(json.data.monthKey);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi phân tích file');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLoadLocalSample = () => {
    setUseLocalSample(true);
    runAnalysis({ localSample: true, overrideMonth: monthKey || '' });
  };

  const handleExportExcel = async () => {
    if (!stats) return;
    setIsExporting(true);
    setError(null);
    try {
      // Render các biểu đồ PNG chuẩn tiếng Việt ngay trên trình duyệt để tránh lỗi thiếu font trên server Linux
      let chartImages: Record<string, string> | undefined;
      try {
        chartImages = await renderAllStatsChartsClient(stats);
      } catch {
        chartImages = undefined;
      }

      const res = await fetch('/api/rice-stats/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stats, chartImages }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || 'Lỗi xuất Excel');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Thong_Ke_Lua_${(stats.monthKey || 'ALL').replace(/\//g, '_')}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi xuất Excel');
    } finally {
      setIsExporting(false);
    }
  };

  const q = searchTerm.trim().toLowerCase();

  const filteredSuppliers = useMemo(() => {
    if (!stats) return [];
    const list = q
      ? stats.suppliers.filter((s) => s.supplier.toLowerCase().includes(q))
      : stats.suppliers;
    return list.slice(0, 40);
  }, [stats, q]);

  const filteredLossAlerts = useMemo(() => {
    if (!stats) return [];
    return q
      ? stats.lossAlerts.filter(
          (a) =>
            a.supplier.toLowerCase().includes(q) ||
            a.lotCode.toLowerCase().includes(q) ||
            a.buyer.toLowerCase().includes(q)
        )
      : stats.lossAlerts;
  }, [stats, q]);

  const filteredDebtAlerts = useMemo(() => {
    if (!stats) return [];
    return q
      ? stats.financial.debtAlerts.filter(
          (d) =>
            d.supplier.toLowerCase().includes(q) ||
            d.lotCode.toLowerCase().includes(q) ||
            d.buyer.toLowerCase().includes(q)
        )
      : stats.financial.debtAlerts;
  }, [stats, q]);

  const filteredLotTraceability = useMemo(() => {
    if (!stats?.lotTraceability) return [];
    return stats.lotTraceability.filter((item) => {
      if (traceFilter !== 'all' && item.status !== traceFilter) return false;
      if (!q) return true;
      return (
        item.lotCode.toLowerCase().includes(q) ||
        item.supplier.toLowerCase().includes(q) ||
        item.buyer.toLowerCase().includes(q) ||
        item.variety.toLowerCase().includes(q) ||
        item.millingCode.toLowerCase().includes(q) ||
        item.riceSilo.toLowerCase().includes(q)
      );
    });
  }, [stats, traceFilter, q]);

  const exportSheetCount = useMemo(() => {
    if (!stats) return 6;
    let count = 6;
    if (stats.contracts) count += 1;
    if (stats.millingOutput) count += 1;
    if (stats.pipeline && stats.lotTraceability) count += 1;
    return count;
  }, [stats]);

  const maxDailyKg = useMemo(() => {
    if (!stats || stats.dailyTrend.length === 0) return 1;
    return Math.max(...stats.dailyTrend.map((d) => d.totalKg), 1);
  }, [stats]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-3xl border border-emerald-200/80 bg-gradient-to-r from-emerald-50 via-teal-50/50 to-white p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-600 text-3xl text-white shadow-lg shadow-emerald-500/20">
            📊
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              Thống Kê Toàn Quy Trình Lúa Tươi, Lúa Khô → Gạo Sầy
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Trọn vòng: Hợp đồng • Thu mua Tươi/Khô • Chi phí &amp; Giá thành • Hao hụt &amp; Sấy • Lức Xay 1/2/NSX → Gạo Sầy &amp; Trấu • Truy xuất Mã Lô
            </p>
          </div>
        </div>

        {stats && (
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={isExporting}
            className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-xs sm:text-sm font-bold shadow-sm transition cursor-pointer disabled:opacity-50"
          >
            {isExporting ? '⏳ Đang tạo file...' : `📥 Xuất Excel Tổng Hợp (${exportSheetCount} Sheets)`}
          </button>
        )}
      </div>

      {/* Upload & Filter Panel */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-dashed border-emerald-300 bg-emerald-50/40 p-4">
            <label className="block text-xs font-black uppercase tracking-wider text-emerald-800 mb-2">
              🌾 File Nhập Lúa Tươi (LUA TUOI)
            </label>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setFreshFile(file);
                if (file) setUseLocalSample(false);
              }}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-xl file:border-0 file:bg-emerald-600 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-emerald-700 cursor-pointer"
            />
            {freshFile && (
              <p className="mt-1.5 text-[11px] font-semibold text-emerald-700">
                Đã chọn: {freshFile.name}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-dashed border-amber-300 bg-amber-50/40 p-4">
            <label className="block text-xs font-black uppercase tracking-wider text-amber-800 mb-2">
              🌾 File Nhập Lúa Khô (LUA KHÔ)
            </label>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setDryFile(file);
                if (file) setUseLocalSample(false);
              }}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-xl file:border-0 file:bg-amber-600 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-amber-700 cursor-pointer"
            />
            {dryFile && (
              <p className="mt-1.5 text-[11px] font-semibold text-amber-700">
                Đã chọn: {dryFile.name}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-dashed border-sky-300 bg-sky-50/40 p-4">
            <label className="block text-xs font-black uppercase tracking-wider text-sky-800 mb-2">
              📋 File Hợp Đồng Lúa (CHI TIẾT HĐ)
            </label>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setContractFile(file);
                if (file) setUseLocalSample(false);
              }}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-xl file:border-0 file:bg-sky-600 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-sky-700 cursor-pointer"
            />
            {contractFile && (
              <p className="mt-1.5 text-[11px] font-semibold text-sky-700">
                Đã chọn: {contractFile.name}
              </p>
            )}
          </div>
        </div>

        {/* Hàng 2: 2 File Lức Xay ra Gạo Sầy */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-dashed border-teal-300 bg-teal-50/40 p-4">
            <label className="block text-xs font-black uppercase tracking-wider text-teal-800 mb-2">
              ⚙️ File Xay Lức 1 &amp; 2 (Ra Gạo Sầy)
            </label>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setLuc12File(file);
                if (file) setUseLocalSample(false);
              }}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-xl file:border-0 file:bg-teal-600 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-teal-700 cursor-pointer"
            />
            {luc12File && (
              <p className="mt-1.5 text-[11px] font-semibold text-teal-700">
                Đã chọn: {luc12File.name}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-dashed border-violet-300 bg-violet-50/40 p-4">
            <label className="block text-xs font-black uppercase tracking-wider text-violet-800 mb-2">
              🏭 File Xay Lức NSX (Nông Sản Xanh)
            </label>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setLucNsxFile(file);
                if (file) setUseLocalSample(false);
              }}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-xl file:border-0 file:bg-violet-600 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-violet-700 cursor-pointer"
            />
            {lucNsxFile && (
              <p className="mt-1.5 text-[11px] font-semibold text-violet-700">
                Đã chọn: {lucNsxFile.name}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => runAnalysis()}
              disabled={isLoading}
              className="rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-5 py-2.5 text-xs sm:text-sm font-bold shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              {isLoading ? '⏳ Đang phân tích...' : '🔍 Phân Tích File Đã Chọn'}
            </button>

            <button
              type="button"
              onClick={handleLoadLocalSample}
              disabled={isLoading}
              className="rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 px-4 py-2.5 text-xs sm:text-sm font-bold transition cursor-pointer disabled:opacity-50"
            >
              ⚡ Nạp 5 File Mặc Định Trên Hệ Thống
            </button>
          </div>

          {stats && stats.availableMonths.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-600">Chọn Tháng:</span>
              <select
                value={monthKey}
                onChange={(e) => {
                  const m = e.target.value;
                  setMonthKey(m);
                  runAnalysis({ overrideMonth: m });
                }}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-bold text-slate-900 focus:border-emerald-500 focus:outline-none"
              >
                <option value="ALL">Tất cả các tháng (Cả năm)</option>
                {stats.availableMonths.map((m) => (
                  <option key={m} value={m}>
                    Tháng {m}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-bold text-rose-800">
            ⚠️ {error}
          </div>
        )}
      </div>

      {/* Results Dashboard */}
      {stats && (
        <div className="space-y-5">
          {/* Top KPI Summary */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${stats.millingOutput ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-4`}>
            <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase text-slate-500">Tổng Sản Lượng Nhập</p>
              <p className="mt-1 text-2xl font-black text-emerald-700">
                {fmtTons(stats.overview.combinedTotalKg)} <span className="text-sm font-bold">tấn</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {stats.overview.combinedTotalLots} lô (Tươi: {fmtTons(stats.overview.freshTotalKg)}t • Khô: {fmtTons(stats.overview.dryTotalKg)}t)
              </p>
            </div>

            <div className="rounded-2xl border border-blue-200 bg-white p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase text-slate-500">Tổng Tiền Lúa &amp; Chi Phí</p>
              <p className="mt-1 text-xl font-black text-blue-700">
                {fmtMoney(stats.costBreakdown.grandTotalCost)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                BQ Tươi: {fmtNum(stats.costBreakdown.fresh.realUnitCostPerKg)} đ/kg • BQ Khô: {fmtNum(stats.costBreakdown.dry.realUnitCostPerKg)} đ/kg
              </p>
            </div>

            <div className="rounded-2xl border border-rose-200 bg-white p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase text-slate-500">Hao Hụt &amp; Cảnh Báo</p>
              <p className="mt-1 text-2xl font-black text-rose-700">
                {fmtNum(stats.totalFreshLossKg + stats.totalDryLossKg)} <span className="text-sm font-bold">kg</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Tươi: {stats.totalFreshLossPercent}% • {stats.lossAlerts.length} lô bất thường
              </p>
            </div>

            <div className="rounded-2xl border border-violet-200 bg-white p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase text-slate-500">Tiến Độ Xay &amp; Công Nợ</p>
              <p className="mt-1 text-2xl font-black text-violet-700">
                {stats.milling.milledPercentByWeight}% <span className="text-sm font-bold">đã xay</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Chưa TT: {stats.financial.unpaidCount} lô ({fmtMoney(stats.financial.unpaidAmount)})
              </p>
            </div>

            {stats.millingOutput && (
              <div className="rounded-2xl border border-teal-300 bg-gradient-to-br from-teal-50/70 to-white p-4 shadow-xs">
                <p className="text-[11px] font-bold uppercase text-teal-800">Gạo Sầy &amp; Thu Hồi Thực Tế</p>
                <p className="mt-1 text-2xl font-black text-teal-700">
                  {fmtTons(stats.millingOutput.totalBrownRiceKg)} <span className="text-sm font-bold">tấn</span>
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Thu hồi: <strong className="text-teal-800">{stats.millingOutput.avgDryRecoveryPer20Kg} kg/20</strong> • Trấu: {fmtTons(stats.millingOutput.totalHuskKg)}t
                </p>
              </div>
            )}
          </div>

          {/* Navigation Tabs + Search */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'overview', label: '1. Sản Lượng & Loại Lúa' },
                  { id: 'buyers', label: '2. Thu Mua & Vùng' },
                  { id: 'costs', label: '3. Chi Phí & Giá Thành' },
                  { id: 'loss', label: '4. Hao Hụt, Sấy & KCS' },
                  { id: 'milling', label: stats.millingOutput ? '5. Xay Sát & Gạo Sầy' : '5. Tiến Độ Xay Sát' },
                  { id: 'financial', label: '6. Tài Chính & Công Nợ' },
                  ...(stats.contracts
                    ? [{ id: 'contracts' as ActiveTab, label: '7. Hợp Đồng & Tiền Cọc' }]
                    : []),
                  ...(stats.pipeline
                    ? [{ id: 'pipeline' as ActiveTab, label: '8. Quy Trình & Truy Xuất Lô' }]
                    : []),
                ] as { id: ActiveTab; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                    activeTab === t.id
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm mã lô, NCC, nhân viên..."
              className="w-full sm:w-56 rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* TAB 1: OVERVIEW & VARIETIES & DAILY TREND */}
          {activeTab === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2">
                  <DailyStackedBarChart
                    data={stats.dailyTrend}
                    monthLabel={stats.monthKey === 'ALL' ? 'Cả năm' : `Tháng ${stats.monthKey}`}
                  />
                </div>
                <div>
                  <VarietyDonutChart varieties={stats.varieties} />
                </div>
              </div>

              {/* Varieties Table */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
                <h3 className="text-sm font-black text-slate-900 mb-3">Cơ Cấu &amp; Đơn Giá Theo Loại Lúa</h3>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                      <th className="py-2 pr-3">Loại Lúa</th>
                      <th className="py-2 pr-3">Nguồn</th>
                      <th className="py-2 pr-3 text-right">Số Lô</th>
                      <th className="py-2 pr-3 text-right">Lúa Tươi (Tấn)</th>
                      <th className="py-2 pr-3 text-right">Lúa Khô (Tấn)</th>
                      <th className="py-2 pr-3 text-right">Tổng (Tấn)</th>
                      <th className="py-2 pr-3 text-right">Tỷ Trọng</th>
                      <th className="py-2 pr-3 text-right">Giá BQ</th>
                      <th className="py-2 text-right">Min - Max</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.varieties.map((v) => (
                      <tr key={v.variety} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-3 font-bold text-slate-900">{v.variety}</td>
                        <td className="py-2.5 pr-3">{v.source}</td>
                        <td className="py-2.5 pr-3 text-right">{v.lots}</td>
                        <td className="py-2.5 pr-3 text-right">{fmtTons(v.freshKg)}</td>
                        <td className="py-2.5 pr-3 text-right">{fmtTons(v.dryKg)}</td>
                        <td className="py-2.5 pr-3 text-right font-bold text-emerald-700">{fmtTons(v.totalKg)}</td>
                        <td className="py-2.5 pr-3 text-right">{v.sharePercent}%</td>
                        <td className="py-2.5 pr-3 text-right font-semibold">{fmtNum(v.avgPrice)} đ</td>
                        <td className="py-2.5 text-right text-slate-500">
                          {fmtNum(v.minPrice)} - {fmtNum(v.maxPrice)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: BUYERS, SUPPLIERS & REGIONS */}
          {activeTab === 'buyers' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <BuyerRankingChart buyers={stats.buyers} />
                <RegionBarChart regions={stats.regions} />
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
                <h3 className="text-sm font-black text-slate-900 mb-3">Bảng Xếp Hạng Nhân Viên Thu Mua</h3>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                      <th className="py-2 pr-3">Nhân Viên</th>
                      <th className="py-2 pr-3 text-right">Lô Tươi</th>
                      <th className="py-2 pr-3 text-right">Tươi (Tấn)</th>
                      <th className="py-2 pr-3 text-right">Lô Khô</th>
                      <th className="py-2 pr-3 text-right">Khô (Tấn)</th>
                      <th className="py-2 pr-3 text-right">Tổng (Tấn)</th>
                      <th className="py-2 pr-3 text-right">Tổng Tiền</th>
                      <th className="py-2 pr-3 text-right">Giá BQ</th>
                      <th className="py-2 text-right">% Hao Hụt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.buyers.map((b) => (
                      <tr key={b.buyer} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-3 font-bold text-slate-900">{b.buyer}</td>
                        <td className="py-2.5 pr-3 text-right">{b.freshLots}</td>
                        <td className="py-2.5 pr-3 text-right">{fmtTons(b.freshKg)}</td>
                        <td className="py-2.5 pr-3 text-right">{b.dryLots}</td>
                        <td className="py-2.5 pr-3 text-right">{fmtTons(b.dryKg)}</td>
                        <td className="py-2.5 pr-3 text-right font-bold text-emerald-700">{fmtTons(b.totalKg)}</td>
                        <td className="py-2.5 pr-3 text-right">{fmtMoney(b.totalAmount)}</td>
                        <td className="py-2.5 pr-3 text-right">{fmtNum(b.avgPrice)} đ</td>
                        <td className="py-2.5 text-right">{b.avgLossPercent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
                  <h3 className="text-sm font-black text-slate-900 mb-3">Top Nhà Cung Cấp / Khách Hàng</h3>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2 pr-2">Khách Hàng</th>
                        <th className="py-2 pr-2 text-right">Lô</th>
                        <th className="py-2 pr-2 text-right">Tổng (Tấn)</th>
                        <th className="py-2 text-right">Giá BQ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSuppliers.map((s) => (
                        <tr key={s.supplier} className="hover:bg-slate-50">
                          <td className="py-2 pr-2 font-semibold text-slate-900">{s.supplier}</td>
                          <td className="py-2 pr-2 text-right">{s.lots}</td>
                          <td className="py-2 pr-2 text-right font-bold text-blue-700">{fmtTons(s.totalKg)}</td>
                          <td className="py-2 text-right">{fmtNum(s.avgPrice)} đ</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
                  <h3 className="text-sm font-black text-slate-900 mb-3">Thống Kê Theo Vùng / Địa Điểm Cân</h3>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2 pr-2">Khu Vực</th>
                        <th className="py-2 pr-2 text-right">Lô</th>
                        <th className="py-2 pr-2 text-right">Tổng (Tấn)</th>
                        <th className="py-2 text-right">Cước VC BQ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {stats.regions.slice(0, 30).map((r) => (
                        <tr key={r.region} className="hover:bg-slate-50">
                          <td className="py-2 pr-2 font-semibold text-slate-900">{r.region}</td>
                          <td className="py-2 pr-2 text-right">{r.lots}</td>
                          <td className="py-2 pr-2 text-right font-bold text-emerald-700">{fmtTons(r.totalKg)}</td>
                          <td className="py-2 text-right">{fmtNum(r.avgFreightPerKg)} đ/kg</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: COST STRUCTURE */}
          {activeTab === 'costs' && (
            <div className="space-y-5">
              <CostCharts cost={stats.costBreakdown} />
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-xs space-y-3">
                <h3 className="text-sm font-black text-emerald-900">Chi Phí &amp; Giá Thành Lúa Tươi Qua Sấy</h3>
                <div className="divide-y divide-slate-100 text-xs">
                  <div className="py-2 flex justify-between"><span>Tiền lúa lọt lòng phương tiện</span><span className="font-bold">{fmtMoney(stats.costBreakdown.fresh.riceAmount)}</span></div>
                  <div className="py-2 flex justify-between"><span>Cước vận chuyển mua vào</span><span className="font-bold">{fmtMoney(stats.costBreakdown.fresh.inboundFreight)}</span></div>
                  <div className="py-2 flex justify-between"><span>Cước tăng bo lúa tươi nhập sấy</span><span className="font-bold">{fmtMoney(stats.costBreakdown.fresh.transshipmentFreight)}</span></div>
                  <div className="py-2 flex justify-between"><span>Công đoàn bốc xếp tăng bo</span><span className="font-bold">{fmtMoney(stats.costBreakdown.fresh.laborUnionCost)}</span></div>
                  <div className="py-2 flex justify-between"><span>Tiền sấy (đã gồm VAT 5%)</span><span className="font-bold">{fmtMoney(stats.costBreakdown.fresh.dryingCostVat5)}</span></div>
                  <div className="py-2 flex justify-between"><span>Tiền xuất trả (đã gồm VAT 8%)</span><span className="font-bold">{fmtMoney(stats.costBreakdown.fresh.exportReturnCostVat8)}</span></div>
                  <div className="py-3 flex justify-between text-sm font-black text-emerald-800 bg-emerald-50 px-3 rounded-xl mt-2">
                    <span>Tổng Chi Phí ({fmtTons(stats.costBreakdown.fresh.totalKg)} tấn)</span>
                    <span>{fmtMoney(stats.costBreakdown.fresh.totalAllCosts)}</span>
                  </div>
                  <div className="py-2 flex justify-between text-xs font-bold text-slate-700">
                    <span>Đơn giá thành thực tế bình quân</span>
                    <span className="text-emerald-700 font-black">{fmtNum(stats.costBreakdown.fresh.realUnitCostPerKg)} đ/kg</span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-amber-200 bg-white p-5 shadow-xs space-y-3">
                <h3 className="text-sm font-black text-amber-900">Chi Phí &amp; Giá Thành Lúa Khô Mua Trực Tiếp</h3>
                <div className="divide-y divide-slate-100 text-xs">
                  <div className="py-2 flex justify-between"><span>Tiền lúa khô</span><span className="font-bold">{fmtMoney(stats.costBreakdown.dry.riceAmount)}</span></div>
                  <div className="py-2 flex justify-between"><span>Cước vận chuyển lúa khô</span><span className="font-bold">{fmtMoney(stats.costBreakdown.dry.dryFreight)}</span></div>
                  <div className="py-2 flex justify-between"><span>Chi phí khác</span><span className="font-bold">{fmtMoney(stats.costBreakdown.dry.otherCosts)}</span></div>
                  <div className="py-3 flex justify-between text-sm font-black text-amber-800 bg-amber-50 px-3 rounded-xl mt-2">
                    <span>Tổng Chi Phí Tới Nhà Máy ({fmtTons(stats.costBreakdown.dry.totalKg)} tấn)</span>
                    <span>{fmtMoney(stats.costBreakdown.dry.totalFactoryCost)}</span>
                  </div>
                  <div className="py-2 flex justify-between text-xs font-bold text-slate-700">
                    <span>Đơn giá thành thực tế tới nhà máy</span>
                    <span className="text-amber-700 font-black">{fmtNum(stats.costBreakdown.dry.realUnitCostPerKg)} đ/kg</span>
                  </div>
                </div>
              </div>
              </div>
            </div>
          )}

          {/* TAB 4: LOSS, FACILITIES & KCS */}
          {activeTab === 'loss' && (
            <div className="space-y-5">
              <LossAndKcsCharts facilities={stats.facilities} kcs={stats.kcsByVariety} />
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
                  <h3 className="text-sm font-black text-slate-900 mb-3">Hiệu Suất Theo Cơ Sở Sấy</h3>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2 pr-2">Cơ Sở Sấy</th>
                        <th className="py-2 pr-2 text-right">Lô</th>
                        <th className="py-2 pr-2 text-right">Tươi (Tấn)</th>
                        <th className="py-2 pr-2 text-right">Hao Hụt (Kg)</th>
                        <th className="py-2 text-right">% Thu Hồi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {stats.facilities.map((f) => (
                        <tr key={f.facility} className="hover:bg-slate-50">
                          <td className="py-2 pr-2 font-bold text-slate-900">{f.facility}</td>
                          <td className="py-2 pr-2 text-right">{f.lots}</td>
                          <td className="py-2 pr-2 text-right">{fmtTons(f.inputFreshKg)}</td>
                          <td className="py-2 pr-2 text-right text-rose-700 font-semibold">{fmtNum(f.lossKg)}</td>
                          <td className="py-2 text-right font-bold text-emerald-700">{f.avgRecoveryPercent}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
                  <h3 className="text-sm font-black text-slate-900 mb-3">Chất Lượng KCS Bình Quân Theo Loại Lúa</h3>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2 pr-2">Loại Lúa</th>
                        <th className="py-2 pr-2 text-right">Số Mẫu</th>
                        <th className="py-2 pr-2 text-right">Mất %</th>
                        <th className="py-2 pr-2 text-right">Tổng Thu</th>
                        <th className="py-2 text-right">Đầu Gạo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {stats.kcsByVariety.map((k) => (
                        <tr key={k.variety} className="hover:bg-slate-50">
                          <td className="py-2 pr-2 font-bold text-slate-900">{k.variety}</td>
                          <td className="py-2 pr-2 text-right">{k.sampleCount}</td>
                          <td className="py-2 pr-2 text-right">{k.avgLossPercent}%</td>
                          <td className="py-2 pr-2 text-right font-semibold">{k.avgTotalYieldKg}</td>
                          <td className="py-2 text-right font-bold text-blue-700">{k.avgHeadRiceKg}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-2xl border border-rose-200 bg-white p-5 shadow-xs overflow-x-auto">
                <h3 className="text-sm font-black text-rose-800 mb-3">
                  ⚠️ Cảnh Báo Lô Hao Hụt Cao / Cân Lỗi ({filteredLossAlerts.length} lô)
                </h3>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                      <th className="py-2 pr-2">Nguồn</th>
                      <th className="py-2 pr-2">Ngày</th>
                      <th className="py-2 pr-2">Mã Lô</th>
                      <th className="py-2 pr-2">Nhà Cung Cấp</th>
                      <th className="py-2 pr-2">NV Thu Mua</th>
                      <th className="py-2 pr-2 text-right">KL (Kg)</th>
                      <th className="py-2 pr-2 text-right">Hao Hụt (Kg)</th>
                      <th className="py-2">Lý Do / Ghi Chú</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLossAlerts.map((a, idx) => (
                      <tr key={`${a.lotCode}-${idx}`} className="hover:bg-rose-50/40">
                        <td className="py-2 pr-2 font-semibold">{a.source}</td>
                        <td className="py-2 pr-2">{a.date}</td>
                        <td className="py-2 pr-2 font-mono">{a.lotCode}</td>
                        <td className="py-2 pr-2 font-semibold">{a.supplier}</td>
                        <td className="py-2 pr-2">{a.buyer}</td>
                        <td className="py-2 pr-2 text-right">{fmtNum(a.weightKg)}</td>
                        <td className="py-2 pr-2 text-right font-bold text-rose-700">{fmtNum(a.lossKg)} ({a.lossPercent}%)</td>
                        <td className="py-2 text-rose-700 font-medium">{a.reason} {a.note !== '-' ? `(${a.note})` : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: MILLING PROGRESS & OUTPUT TO GẠO SẦY */}
          {activeTab === 'milling' && (
            <div className="space-y-5">
              {stats.millingOutput && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                    <div className="rounded-2xl border border-amber-200 bg-white p-4">
                      <p className="text-[11px] font-bold text-slate-500 uppercase">Lúa Khô Đã Xay ({stats.millingOutput.totalBatches} mẻ)</p>
                      <p className="mt-1 text-xl font-black text-amber-700">
                        {fmtTons(stats.millingOutput.totalDryMilledKg)} tấn
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Ghe: {fmtTons(stats.millingOutput.totalDryFromBoatKg)}t • Bồn: {fmtTons(stats.millingOutput.totalDryFromSiloKg)}t
                      </p>
                    </div>
                    <div className="rounded-2xl border border-emerald-200 bg-white p-4">
                      <p className="text-[11px] font-bold text-slate-500 uppercase">Gạo Sầy Đầu Ra</p>
                      <p className="mt-1 text-xl font-black text-emerald-700">
                        {fmtTons(stats.millingOutput.totalBrownRiceKg)} tấn
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Chiếm {stats.millingOutput.brownRiceRatePct}% lúa khô xay
                      </p>
                    </div>
                    <div className="rounded-2xl border border-teal-200 bg-white p-4">
                      <p className="text-[11px] font-bold text-slate-500 uppercase">Thu Hồi BQ (Kg / 20Kg)</p>
                      <p className="mt-1 text-xl font-black text-teal-700">
                        {stats.millingOutput.avgDryRecoveryPer20Kg} <span className="text-xs font-bold">LK</span>
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Đầu vào gốc: <strong>{stats.millingOutput.avgRawRecoveryPer20Kg}</strong> kg/20
                      </p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-white p-4">
                      <p className="text-[11px] font-bold text-slate-500 uppercase">Trấu Thu Hồi &amp; Chờ Xay</p>
                      <p className="mt-1 text-xl font-black text-slate-800">
                        {fmtTons(stats.millingOutput.totalHuskKg)} tấn
                      </p>
                      <p className="mt-1 text-[11px] text-amber-700 font-semibold">
                        Đang chờ tại lức: {fmtTons(stats.millingOutput.totalWaitingDryKg)}t ({stats.millingOutput.totalWaitingLots} lô)
                      </p>
                    </div>
                    <div className="rounded-2xl border border-indigo-200 bg-white p-4">
                      <p className="text-[11px] font-bold text-slate-500 uppercase">Giá Thành Ước Tính Gạo Sầy</p>
                      <p className="mt-1 text-xl font-black text-indigo-700">
                        {stats.millingOutput.estimatedBrownRiceUnitCostPerKg > 0
                          ? `${fmtNum(stats.millingOutput.estimatedBrownRiceUnitCostPerKg)} đ/kg`
                          : '—'}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Quy đổi từ tổng chi phí thu mua &amp; sấy
                      </p>
                    </div>
                  </div>

                  <MillingOutputCharts millingOutput={stats.millingOutput} />

                  {/* Bảng chi tiết theo Máy Lức + theo Giống Lúa */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
                      <h3 className="text-sm font-black text-slate-900 mb-3">Chi Tiết Theo Từng Máy Lức</h3>
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                            <th className="py-2 pr-2">Máy</th>
                            <th className="py-2 pr-2 text-right">Mẻ</th>
                            <th className="py-2 pr-2 text-right">LK Xay (T)</th>
                            <th className="py-2 pr-2 text-right">Gạo Sầy (T)</th>
                            <th className="py-2 pr-2 text-right">Trấu (T)</th>
                            <th className="py-2 text-right">Thu Hồi (/20)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {stats.millingOutput.byMachine.map((m) => (
                            <tr key={m.machineId} className="hover:bg-slate-50">
                              <td className="py-2 pr-2 font-black text-slate-900">{m.machineLabel}</td>
                              <td className="py-2 pr-2 text-right">{m.batchCount}</td>
                              <td className="py-2 pr-2 text-right">{fmtTons(m.totalDryMilledKg)}</td>
                              <td className="py-2 pr-2 text-right font-bold text-emerald-700">{fmtTons(m.brownRiceKg)}</td>
                              <td className="py-2 pr-2 text-right">{fmtTons(m.huskKg)}</td>
                              <td className="py-2 text-right font-bold text-teal-700">
                                {m.dryRecoveryPer20Kg} <span className="text-[10px] text-slate-400">({m.rawRecoveryPer20Kg} ĐV)</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
                      <h3 className="text-sm font-black text-slate-900 mb-3">Hiệu Suất Gạo Sầy Theo Điểm Sấy</h3>
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                            <th className="py-2 pr-2">Điểm Sấy</th>
                            <th className="py-2 pr-2 text-right">Mẻ</th>
                            <th className="py-2 pr-2 text-right">Đầu Vào (T)</th>
                            <th className="py-2 pr-2 text-right">Gạo Sầy (T)</th>
                            <th className="py-2 pr-2 text-right">Hao Sấy</th>
                            <th className="py-2 text-right">TH LK / ĐV</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {stats.millingOutput.byDryingPoint.map((d) => (
                            <tr key={d.dryingPoint} className="hover:bg-slate-50">
                              <td className="py-2 pr-2 font-bold text-slate-900">{d.dryingPoint}</td>
                              <td className="py-2 pr-2 text-right">{d.batchCount}</td>
                              <td className="py-2 pr-2 text-right">{fmtTons(d.inputRawKg)}</td>
                              <td className="py-2 pr-2 text-right font-bold text-emerald-700">{fmtTons(d.brownRiceKg)}</td>
                              <td className="py-2 pr-2 text-right text-rose-700">{d.dryingLossPct}%</td>
                              <td className="py-2 text-right font-bold text-teal-700">
                                {d.dryRecoveryPer20Kg} / {d.rawRecoveryPer20Kg}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Bảng theo Giống lúa */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
                    <h3 className="text-sm font-black text-slate-900 mb-3">Thu Hồi Gạo Sầy &amp; Trấu Theo Từng Giống Lúa</h3>
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                          <th className="py-2 pr-3">Loại Lúa</th>
                          <th className="py-2 pr-3 text-right">Số Mẻ</th>
                          <th className="py-2 pr-3 text-right">Đầu Vào (Tấn)</th>
                          <th className="py-2 pr-3 text-right">Lúa Khô Xay (Tấn)</th>
                          <th className="py-2 pr-3 text-right">Gạo Sầy (Tấn)</th>
                          <th className="py-2 pr-3 text-right">Trấu (Tấn)</th>
                          <th className="py-2 pr-3 text-right">Thu Hồi LK (/20)</th>
                          <th className="py-2 pr-3 text-right">Thu Hồi ĐV (/20)</th>
                          <th className="py-2 text-right">Trấu (/20)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {stats.millingOutput.byVariety.map((v) => (
                          <tr key={v.variety} className="hover:bg-slate-50">
                            <td className="py-2 pr-3 font-bold text-slate-900">{v.variety}</td>
                            <td className="py-2 pr-3 text-right">{v.batchCount}</td>
                            <td className="py-2 pr-3 text-right">{fmtTons(v.inputRawKg)}</td>
                            <td className="py-2 pr-3 text-right">{fmtTons(v.totalDryMilledKg)}</td>
                            <td className="py-2 pr-3 text-right font-bold text-emerald-700">{fmtTons(v.brownRiceKg)} ({v.sharePercent}%)</td>
                            <td className="py-2 pr-3 text-right">{fmtTons(v.huskKg)}</td>
                            <td className="py-2 pr-3 text-right font-bold text-teal-700">{v.dryRecoveryPer20Kg}</td>
                            <td className="py-2 pr-3 text-right font-semibold text-blue-700">{v.rawRecoveryPer20Kg}</td>
                            <td className="py-2 text-right">{v.huskPer20Kg}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Cảnh báo mẻ xay bất thường */}
                  {stats.millingOutput.alerts.length > 0 && (
                    <div className="rounded-2xl border border-rose-200 bg-white p-5 shadow-xs overflow-x-auto">
                      <h3 className="text-sm font-black text-rose-800 mb-3">
                        ⚠️ Cảnh Báo Mẻ Xay Thu Hồi Thấp / Lệch Cân ({stats.millingOutput.alerts.length} mẻ)
                      </h3>
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                            <th className="py-2 pr-2">Máy</th>
                            <th className="py-2 pr-2">Ngày Xay</th>
                            <th className="py-2 pr-2">Mã Xay / Lô</th>
                            <th className="py-2 pr-2">Loại Lúa</th>
                            <th className="py-2 pr-2 text-right">LK Xay (Kg)</th>
                            <th className="py-2 pr-2 text-right">Gạo Sầy (Kg)</th>
                            <th className="py-2 pr-2 text-right">Thu Hồi (/20)</th>
                            <th className="py-2">Cảnh Báo</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {stats.millingOutput.alerts.slice(0, 40).map((a, idx) => (
                            <tr key={`${a.millingCode}-${idx}`} className="hover:bg-rose-50/40">
                              <td className="py-2 pr-2 font-bold">{a.machineLabel}</td>
                              <td className="py-2 pr-2">{a.millingDate}</td>
                              <td className="py-2 pr-2 font-mono">{a.millingCode} · {a.lotCode}</td>
                              <td className="py-2 pr-2">{a.variety}</td>
                              <td className="py-2 pr-2 text-right">{fmtNum(a.totalDryMilledKg)}</td>
                              <td className="py-2 pr-2 text-right font-semibold">{fmtNum(a.brownRiceKg)}</td>
                              <td className="py-2 pr-2 text-right font-bold text-rose-700">{a.dryRecoveryPer20Kg}</td>
                              <td className="py-2 text-rose-700 font-medium">{a.alertReason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}

              <MillingCharts milling={stats.milling} />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Lô Nhập Đã Có Ngày Xay</p>
                  <p className="mt-1 text-xl font-black text-emerald-700">
                    {stats.milling.milledLots} / {stats.milling.totalLots} lô
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Xay Máy 1 / Máy 2 / NSX</p>
                  <p className="mt-1 text-xs font-bold text-slate-800">
                    M1: {fmtTons(stats.milling.freshMilledMay1Kg)}t • M2: {fmtTons(stats.milling.freshMilledMay2Kg)}t • NSX: {fmtTons(stats.milling.freshMilledNsxKg)}t
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Tồn Chưa Xay</p>
                  <p className="mt-1 text-xl font-black text-amber-700">
                    {fmtTons(stats.milling.unmilledFreshKg + stats.milling.unmilledDryKg)} tấn
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Lưu Kho Trung Bình</p>
                  <p className="mt-1 text-xl font-black text-blue-700">
                    {stats.milling.avgStorageDays} ngày
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
                <h3 className="text-sm font-black text-slate-900 mb-3">
                  Danh Sách Lô Nhập Trong Kỳ Chưa Có Ngày Xay ({stats.milling.unmilledLots} lô)
                </h3>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                      <th className="py-2 pr-2">Nguồn</th>
                      <th className="py-2 pr-2">Ngày Cân</th>
                      <th className="py-2 pr-2">Mã Lô</th>
                      <th className="py-2 pr-2">Nhà Cung Cấp</th>
                      <th className="py-2 pr-2">Loại Lúa</th>
                      <th className="py-2 pr-2 text-right">KL (Kg)</th>
                      <th className="py-2 pr-2">NV Thu Mua</th>
                      <th className="py-2">Cơ Sở</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.milling.unmilledItems.map((u, idx) => (
                      <tr key={`${u.lotCode}-${idx}`} className="hover:bg-slate-50">
                        <td className="py-2 pr-2 font-semibold">{u.source}</td>
                        <td className="py-2 pr-2">{u.date}</td>
                        <td className="py-2 pr-2 font-mono">{u.lotCode}</td>
                        <td className="py-2 pr-2 font-semibold">{u.supplier}</td>
                        <td className="py-2 pr-2">{u.variety}</td>
                        <td className="py-2 pr-2 text-right font-bold">{fmtNum(u.weightKg)}</td>
                        <td className="py-2 pr-2">{u.buyer}</td>
                        <td className="py-2">{u.facility}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 6: FINANCIAL & DEBT */}
          {activeTab === 'financial' && (
            <div className="space-y-5">
              <FinancialCharts financial={stats.financial} />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Tổng Tiền Hàng</p>
                  <p className="mt-1 text-lg font-black text-slate-900">{fmtMoney(stats.financial.totalAmount)}</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Đã Tạm Ứng</p>
                  <p className="mt-1 text-lg font-black text-blue-700">{fmtMoney(stats.financial.totalAdvance)}</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Đã Trừ Cọc</p>
                  <p className="mt-1 text-lg font-black text-amber-700">{fmtMoney(stats.financial.totalDepositDeducted)}</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Còn Thanh Toán</p>
                  <p className="mt-1 text-lg font-black text-emerald-700">{fmtMoney(stats.financial.totalPayable)}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
                  <h3 className="text-sm font-black text-slate-900 mb-3">Thanh Toán Theo Ngân Hàng</h3>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2 pr-2">Ngân Hàng</th>
                        <th className="py-2 pr-2 text-right">Giao Dịch</th>
                        <th className="py-2 text-right">Số Tiền</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {stats.financial.banks.map((b) => (
                        <tr key={b.bank} className="hover:bg-slate-50">
                          <td className="py-2 pr-2 font-bold">{b.bank}</td>
                          <td className="py-2 pr-2 text-right">{b.count}</td>
                          <td className="py-2 text-right font-semibold">{fmtMoney(b.totalPaid)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="lg:col-span-2 rounded-2xl border border-amber-200 bg-white p-5 shadow-xs overflow-x-auto">
                  <h3 className="text-sm font-black text-amber-900 mb-3">
                    Cảnh Báo Công Nợ / Chưa Thanh Toán / Hoàn Tiền ({filteredDebtAlerts.length} lô)
                  </h3>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2 pr-2">Nguồn</th>
                        <th className="py-2 pr-2">Ngày</th>
                        <th className="py-2 pr-2">Nhà Cung Cấp</th>
                        <th className="py-2 pr-2">NV</th>
                        <th className="py-2 pr-2 text-right">Thanh Toán</th>
                        <th className="py-2">Trạng Thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredDebtAlerts.map((d, idx) => (
                        <tr key={`${d.lotCode}-${idx}`} className="hover:bg-amber-50/40">
                          <td className="py-2 pr-2 font-semibold">{d.source}</td>
                          <td className="py-2 pr-2">{d.date}</td>
                          <td className="py-2 pr-2 font-semibold">{d.supplier}</td>
                          <td className="py-2 pr-2">{d.buyer}</td>
                          <td className={`py-2 pr-2 text-right font-bold ${d.payable < 0 ? 'text-rose-700' : 'text-amber-800'}`}>
                            {fmtMoney(d.payable)}
                          </td>
                          <td className="py-2 font-semibold">{d.alertType}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
          {/* TAB 7: CONTRACTS & DEPOSITS & 3-FILE CROSS CHECK */}
          {activeTab === 'contracts' && stats.contracts && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-2xl border border-sky-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Tổng Sản Lượng Ký HĐ</p>
                  <p className="mt-1 text-xl font-black text-sky-700">
                    {fmtTons(stats.contracts.totalContractKg)} tấn
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {stats.contracts.totalContracts} hợp đồng • Giá trị: {fmtMoney(stats.contracts.totalContractAmount)}
                  </p>
                </div>

                <div className="rounded-2xl border border-emerald-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Đã Nhận / Còn Lại</p>
                  <p className="mt-1 text-xl font-black text-emerald-700">
                    {fmtTons(stats.contracts.totalReceivedKg)} tấn ({stats.contracts.completionPercent}%)
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Còn chưa giao: {fmtTons(stats.contracts.totalRemainingKg)} tấn
                  </p>
                </div>

                <div className="rounded-2xl border border-amber-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Tổng Tiền Cọc / Đã Trừ</p>
                  <p className="mt-1 text-lg font-black text-amber-700">
                    {fmtMoney(stats.contracts.totalDeposit)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Đã trừ: {fmtMoney(stats.contracts.totalDepositDeducted)} ({stats.contracts.depositRecoveryPercent}%)
                  </p>
                </div>

                <div className="rounded-2xl border border-rose-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Tiền Cọc Còn Treo</p>
                  <p className="mt-1 text-lg font-black text-rose-700">
                    {fmtMoney(stats.contracts.totalDepositRemaining)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {stats.contracts.depositAlerts.length} HĐ cần theo dõi thu hồi
                  </p>
                </div>
              </div>

              <ContractCharts contracts={stats.contracts} />

              {/* Cross-check Price Comparison */}
              {stats.contracts.crossCheck.priceComparison.length > 0 && (
                <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-xs overflow-x-auto">
                  <h3 className="text-sm font-black text-indigo-900 mb-3">
                    Đối Chiếu Đơn Giá Ký Hợp Đồng vs Giá Mua Thực Tế Trong Kỳ
                  </h3>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2 pr-3">Loại Lúa</th>
                        <th className="py-2 pr-3 text-right">SL Ký HĐ (Tấn)</th>
                        <th className="py-2 pr-3 text-right">Giá HĐ BQ</th>
                        <th className="py-2 pr-3 text-right">SL Thực Nhập (Tấn)</th>
                        <th className="py-2 pr-3 text-right">Giá Thực Tế BQ</th>
                        <th className="py-2 text-right">Chênh Lệch (Thực - HĐ)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {stats.contracts.crossCheck.priceComparison.map((p) => (
                        <tr key={p.variety} className="hover:bg-slate-50">
                          <td className="py-2 pr-3 font-bold text-slate-900">{p.variety}</td>
                          <td className="py-2 pr-3 text-right">{fmtTons(p.contractKg)}</td>
                          <td className="py-2 pr-3 text-right font-semibold">{fmtNum(p.avgContractPrice)} đ</td>
                          <td className="py-2 pr-3 text-right">{fmtTons(p.actualKg)}</td>
                          <td className="py-2 pr-3 text-right font-semibold">{p.avgActualPrice > 0 ? `${fmtNum(p.avgActualPrice)} đ` : '-'}</td>
                          <td className={`py-2 text-right font-bold ${p.priceDiff > 0 ? 'text-rose-700' : p.priceDiff < 0 ? 'text-emerald-700' : 'text-slate-500'}`}>
                            {p.priceDiff === 0 ? '-' : `${p.priceDiff > 0 ? '+' : ''}${fmtNum(p.priceDiff)} đ`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* KCS & Deposit Alerts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs overflow-x-auto">
                  <h3 className="text-sm font-black text-slate-900 mb-3">Bảng KCS Ký Hợp Đồng</h3>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2 pr-2">KCS</th>
                        <th className="py-2 pr-2 text-right">Số HĐ</th>
                        <th className="py-2 pr-2 text-right">SL Ký (Tấn)</th>
                        <th className="py-2 pr-2 text-right">% HT</th>
                        <th className="py-2 text-right">Cọc Còn Lại</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {stats.contracts.kcsRanking.map((k) => (
                        <tr key={k.kcs} className="hover:bg-slate-50">
                          <td className="py-2 pr-2 font-bold text-slate-900">{k.kcs}</td>
                          <td className="py-2 pr-2 text-right">{k.contractCount}</td>
                          <td className="py-2 pr-2 text-right font-semibold">{fmtTons(k.totalContractKg)}</td>
                          <td className="py-2 pr-2 text-right text-emerald-700 font-bold">{k.completionPercent}%</td>
                          <td className="py-2 text-right text-rose-700 font-semibold">{fmtMoney(k.totalDepositRemaining)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="rounded-2xl border border-rose-200 bg-white p-5 shadow-xs overflow-x-auto">
                  <h3 className="text-sm font-black text-rose-900 mb-3">
                    ⚠️ Cảnh Báo Tiền Cọc Còn Treo / Quá Hạn ({stats.contracts.depositAlerts.length} HĐ)
                  </h3>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2 pr-2">Số HĐ</th>
                        <th className="py-2 pr-2">Nhà Cung Cấp</th>
                        <th className="py-2 pr-2">Dự Kiến</th>
                        <th className="py-2 pr-2 text-right">Còn Hàng</th>
                        <th className="py-2 text-right">Cọc Còn Lại</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {stats.contracts.depositAlerts.slice(0, 40).map((d, idx) => (
                        <tr key={`${d.contractNo}-${idx}`} className="hover:bg-rose-50/40">
                          <td className="py-2 pr-2 font-mono font-bold">{d.contractNo}</td>
                          <td className="py-2 pr-2 font-semibold">{d.supplier}</td>
                          <td className="py-2 pr-2">{d.expectedDate}</td>
                          <td className="py-2 pr-2 text-right">{fmtTons(d.remainingKg)}t</td>
                          <td className="py-2 text-right font-bold text-rose-700">{fmtMoney(d.depositRemaining)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 8: END-TO-END PIPELINE & LOT TRACEABILITY */}
          {activeTab === 'pipeline' && stats.pipeline && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-2xl border border-blue-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Đầu Vào → Lúa Khô → Gạo Sầy</p>
                  <p className="mt-1 text-lg font-black text-blue-700">
                    {fmtTons(stats.pipeline.intakeTotalRawKg)}t → {fmtTons(stats.pipeline.brownRiceOutputKg)}t
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Hiệu suất LK→GS: <strong>{stats.pipeline.overallBrownRiceYieldPct}%</strong>
                  </p>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Gạo Sầy &amp; Trấu Đầu Ra</p>
                  <p className="mt-1 text-lg font-black text-emerald-700">
                    {fmtTons(stats.pipeline.brownRiceOutputKg)}t GS · {fmtTons(stats.pipeline.huskOutputKg)}t Trấu
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Đang chờ xay tại lức: {fmtTons(stats.pipeline.waitingMillDryKg)}t
                  </p>
                </div>
                <div className="rounded-2xl border border-indigo-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Mẻ Khớp Chuỗi Mã Lô</p>
                  <p className="mt-1 text-lg font-black text-indigo-700">
                    {stats.pipeline.matchedBatchCount} mẻ khớp đầy đủ
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Đầu vào khớp: {fmtTons(stats.pipeline.matchedIntakeRawKg)}t → {fmtTons(stats.pipeline.matchedBrownRiceKg)}t GS
                  </p>
                </div>
                <div className="rounded-2xl border border-teal-200 bg-white p-4">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Giá Thành Thực Tế / Kg Gạo Sầy</p>
                  <p className="mt-1 text-lg font-black text-teal-700">
                    {stats.pipeline.matchedBrownRiceCostPerKg > 0
                      ? `${fmtNum(stats.pipeline.matchedBrownRiceCostPerKg)} đ/kg`
                      : stats.millingOutput?.estimatedBrownRiceUnitCostPerKg
                        ? `~${fmtNum(stats.millingOutput.estimatedBrownRiceUnitCostPerKg)} đ/kg`
                        : '—'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Tính trên chi phí mua + cước + sấy đến gạo sầy
                  </p>
                </div>
              </div>

              <PipelineFunnelChart pipeline={stats.pipeline} />

              {/* Bảng đối chiếu KCS dự kiến vs Thu hồi Gạo Sầy Thực Tế */}
              {stats.millingOutput && stats.millingOutput.kcsVsActual.length > 0 && (
                <div className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-xs overflow-x-auto">
                  <h3 className="text-sm font-black text-indigo-900 mb-3">
                    Đối Chiếu KCS Dự Kiến Lúc Mua Vào vs Thu Hồi Gạo Sầy Thực Tế (Khớp Theo Mã Lô)
                  </h3>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2 pr-3">Loại Lúa</th>
                        <th className="py-2 pr-3 text-right">Số Mẻ Khớp</th>
                        <th className="py-2 pr-3 text-right">Gạo Sầy Thực Tế (T)</th>
                        <th className="py-2 pr-3 text-right">KCS Dự Kiến (/20)</th>
                        <th className="py-2 pr-3 text-right">Thực Tế ĐV (/20)</th>
                        <th className="py-2 pr-3 text-right">Thực Tế LK (/20)</th>
                        <th className="py-2 text-right">Chênh Lệch (Thực ĐV - KCS)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {stats.millingOutput.kcsVsActual.map((k) => (
                        <tr key={k.variety} className="hover:bg-slate-50">
                          <td className="py-2 pr-3 font-bold text-slate-900">{k.variety}</td>
                          <td className="py-2 pr-3 text-right">{k.matchedLots}</td>
                          <td className="py-2 pr-3 text-right font-bold text-emerald-700">{fmtTons(k.actualBrownRiceKg)}</td>
                          <td className="py-2 pr-3 text-right font-semibold">{k.avgKcsPredictedPer20Kg}</td>
                          <td className="py-2 pr-3 text-right font-bold text-blue-700">{k.actualRawRecoveryPer20Kg}</td>
                          <td className="py-2 pr-3 text-right font-bold text-teal-700">{k.actualDryRecoveryPer20Kg}</td>
                          <td className={`py-2 text-right font-black ${k.variancePer20Kg >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {k.variancePer20Kg > 0 ? `+${k.variancePer20Kg}` : k.variancePer20Kg}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Bảng Truy Xuất Từng Mã Lô */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3 overflow-x-auto">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-black text-slate-900">
                    Truy Xuất Từng Mã Lô Xuyên Suốt 5 File ({filteredLotTraceability.length} lô)
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {(['all', 'Đã ra gạo sầy', 'Chờ xay tại lức', 'Chưa đưa vào lức xay'] as TraceStatusFilter[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setTraceFilter(st)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                          traceFilter === st
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {st === 'all' ? 'Tất cả' : st}
                      </button>
                    ))}
                  </div>
                </div>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                      <th className="py-2 pr-2">Mã Lô</th>
                      <th className="py-2 pr-2">Nguồn / Ngày</th>
                      <th className="py-2 pr-2">NCC / Loại Lúa</th>
                      <th className="py-2 pr-2 text-right">Đầu Vào (Kg)</th>
                      <th className="py-2 pr-2 text-right">Sau Sấy (Kg)</th>
                      <th className="py-2 pr-2">Máy &amp; Ngày Xay</th>
                      <th className="py-2 pr-2 text-right">Gạo Sầy (Kg)</th>
                      <th className="py-2 pr-2 text-right">Thu Hồi (/20)</th>
                      <th className="py-2 pr-2 text-right">Giá Thành GS</th>
                      <th className="py-2">Bồn / Trạng Thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLotTraceability.slice(0, 120).map((lot, idx) => (
                      <tr key={`${lot.lotCode}-${idx}`} className="hover:bg-slate-50">
                        <td className="py-2 pr-2 font-mono font-bold text-slate-900">{lot.lotCode}</td>
                        <td className="py-2 pr-2">
                          <span className="font-semibold">{lot.source}</span>
                          <div className="text-[10px] text-slate-400">{lot.intakeDate}</div>
                        </td>
                        <td className="py-2 pr-2">
                          <div className="font-semibold text-slate-800">{lot.supplier}</div>
                          <div className="text-[10px] text-slate-500">{lot.variety} · {lot.dryingFacility}</div>
                        </td>
                        <td className="py-2 pr-2 text-right">{fmtNum(lot.intakeRawKg)}</td>
                        <td className="py-2 pr-2 text-right">{fmtNum(lot.afterDryingKg)}</td>
                        <td className="py-2 pr-2">
                          <div className="font-bold text-slate-800">{lot.millingMachine}</div>
                          <div className="text-[10px] text-slate-500">{lot.millingDate}</div>
                        </td>
                        <td className="py-2 pr-2 text-right font-black text-emerald-700">
                          {lot.brownRiceKg > 0 ? fmtNum(lot.brownRiceKg) : '—'}
                        </td>
                        <td className="py-2 pr-2 text-right font-bold text-teal-700">
                          {lot.dryRecoveryPer20Kg > 0 ? `${lot.dryRecoveryPer20Kg} LK` : '—'}
                        </td>
                        <td className="py-2 pr-2 text-right font-semibold text-indigo-700">
                          {lot.brownRiceCostPerKg > 0 ? `${fmtNum(lot.brownRiceCostPerKg)} đ` : '—'}
                        </td>
                        <td className="py-2">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              lot.status === 'Đã ra gạo sầy'
                                ? 'bg-emerald-100 text-emerald-800'
                                : lot.status === 'Chờ xay tại lức'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {lot.riceSilo !== '-' ? `Bồn ${lot.riceSilo} · ` : ''}{lot.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
