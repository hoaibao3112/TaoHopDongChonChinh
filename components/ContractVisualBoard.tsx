'use client';

import React, { useMemo, useState } from 'react';
import Image from 'next/image';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
} from 'lucide-react';
import {
  VisualContractReport,
  VisualVarietySlice,
  VisualVarietySummary,
  formatTonsCompact,
  formatTonsNumber,
} from '@/lib/clipboard/contractVisualReport';
import {
  copyPngBlobToClipboard,
  downloadPngBlob,
  renderContractVisualReportPng,
} from '@/lib/clipboard/contractVisualImageRenderer';

interface ContractVisualBoardProps {
  report: VisualContractReport;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

function groupVarietiesForBoard(
  summaries: VisualVarietySummary[],
  maxRows = 7
): VisualVarietySummary[] {
  if (summaries.length <= maxRows) return summaries;
  const head = summaries.slice(0, maxRows - 1);
  const rest = summaries.slice(maxRows - 1);
  const totalKg = rest.reduce((s, r) => s + r.totalKg, 0);
  const confirmedKg = rest.reduce((s, r) => s + r.confirmedKg, 0);
  const projectedKg = rest.reduce((s, r) => s + r.projectedKg, 0);
  const sharePct = rest.reduce((s, r) => s + r.sharePct, 0);
  return [
    ...head,
    {
      key: '__OTHER__',
      label: `${rest.length} giống khác`,
      shortLabel: `${rest.length} giống khác`,
      isDry: false,
      paddyGroup: 'fresh',
      hasHomePaddy: rest.some((r) => r.hasHomePaddy),
      totalKg,
      confirmedKg,
      projectedKg,
      sharePct,
    },
  ];
}

function computeNiceYMax(maxTons: number): { yMax: number; ticks: number[] } {
  const safeMax = Math.max(10, maxTons);
  const candidates = [10, 25, 50, 100, 200, 250, 500, 1000, 1500, 2000, 2500, 5000];
  let chosenStep = 500;
  for (const s of candidates) {
    if (Math.ceil(safeMax / s) <= 4) {
      chosenStep = s;
      break;
    }
  }
  const tickCount = Math.max(2, Math.ceil(safeMax / chosenStep));
  const yMax = tickCount * chosenStep;
  const ticks: number[] = [];
  for (let i = 0; i <= tickCount; i++) ticks.push(i * chosenStep);
  return { yMax, ticks };
}

function DetailSliceText({
  slices,
  variant,
}: {
  slices: VisualVarietySlice[];
  variant: 'confirmed' | 'projected';
}) {
  if (slices.length === 0) {
    return (
      <span className={variant === 'projected' ? 'text-emerald-700 font-semibold' : 'text-zinc-400'}>
        {variant === 'projected' ? 'Đã chốt đủ' : '—'}
      </span>
    );
  }
  return (
    <>
      {slices.map((s, idx) => (
        <React.Fragment key={s.key}>
          {idx > 0 && ' · '}
          <span className="whitespace-nowrap">
            {s.shortLabel}:{' '}
            <strong className="font-semibold">{formatTonsCompact(s.kg)}</strong>
            {s.isHomePaddy ? ' [NHÀ]' : ''}
          </span>
        </React.Fragment>
      ))}
    </>
  );
}

export default function ContractVisualBoard({
  report,
  onNotify,
  onError,
}: ContractVisualBoardProps) {
  const [busyAction, setBusyAction] = useState<'copy' | 'download' | null>(null);
  const [copiedDone, setCopiedDone] = useState(false);
  const [hoveredDonut, setHoveredDonut] = useState<'confirmed' | 'projected' | null>(null);
  const [hoveredVarietyKey, setHoveredVarietyKey] = useState<string | null>(null);
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [showDetailTable, setShowDetailTable] = useState(false);

  const confirmedPct =
    report.totalKg > 0 ? Math.round((report.confirmedKg / report.totalKg) * 100) : 0;
  const projectedPct = report.totalKg > 0 ? 100 - confirmedPct : 0;

  const catParts: string[] = [];
  if (report.categoryTotals.freshKg > 0) {
    catParts.push(`Tươi ${formatTonsNumber(report.categoryTotals.freshKg)} T`);
  }
  if (report.categoryTotals.dryKg > 0) {
    catParts.push(`Khô ${formatTonsNumber(report.categoryTotals.dryKg)} T`);
  }
  if (report.categoryTotals.glutinousKg > 0) {
    catParts.push(`Nếp ${formatTonsNumber(report.categoryTotals.glutinousKg)} T`);
  }

  const chartVarieties = useMemo(
    () => groupVarietiesForBoard(report.varietySummaries, 7),
    [report.varietySummaries]
  );
  const maxVarietyKg = useMemo(
    () => Math.max(1, ...chartVarieties.map((v) => v.totalKg)),
    [chartVarieties]
  );

  const maxDayTons = useMemo(
    () => Math.max(1, ...report.allDays.map((d) => Math.round(d.totalKg / 1000))),
    [report.allDays]
  );
  const { yMax, ticks } = useMemo(() => computeNiceYMax(maxDayTons), [maxDayTons]);

  const donutRadius = 54;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const confRatio = report.totalKg > 0 ? report.confirmedKg / report.totalKg : 0;
  const projRatio = report.totalKg > 0 ? report.projectedKg / report.totalKg : 0;
  const confDash = confRatio * donutCircumference;
  const projDash = projRatio * donutCircumference;

  const fileSlug = (report.reportDateDisplay || 'bao-cao').replace(/\//g, '-');

  const handleCopyImage = async () => {
    setBusyAction('copy');
    try {
      const blob = await renderContractVisualReportPng(report);
      const ok = await copyPngBlobToClipboard(blob);
      if (ok) {
        setCopiedDone(true);
        window.setTimeout(() => setCopiedDone(false), 2500);
        onNotify('Đã sao chép ảnh biểu đồ vào bộ nhớ tạm, mở Zalo và nhấn Ctrl + V để gửi');
      } else {
        downloadPngBlob(blob, `Bao_Cao_Hop_Dong_${fileSlug}.png`);
        onNotify(
          'Trình duyệt chưa hỗ trợ chép ảnh trực tiếp, đã tải file PNG về máy để gửi Zalo'
        );
      }
    } catch (err) {
      onError(
        err instanceof Error
          ? `Không tạo được ảnh biểu đồ. ${err.message}`
          : 'Không tạo được ảnh biểu đồ. Hãy thử lại.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadImage = async () => {
    setBusyAction('download');
    try {
      const blob = await renderContractVisualReportPng(report);
      downloadPngBlob(blob, `Bao_Cao_Hop_Dong_${fileSlug}.png`);
      onNotify(`Đã tải ảnh Bao_Cao_Hop_Dong_${fileSlug}.png về máy`);
    } catch (err) {
      onError(
        err instanceof Error
          ? `Không tải được ảnh biểu đồ. ${err.message}`
          : 'Không tải được ảnh biểu đồ. Hãy thử lại.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const hoveredDay = hoveredDayIdx !== null ? report.allDays[hoveredDayIdx] : null;
  const dateLabelStep =
    report.allDays.length <= 12 ? 1 : report.allDays.length <= 22 ? 2 : 3;
  const hasAnyNewContractDay = report.allDays.some((d) => d.isChangedByNewContract);

  return (
    <section className="mx-auto max-w-5xl rounded-2xl bg-white p-4 sm:p-6 shadow-xs ring-1 ring-zinc-950/8 space-y-5">
      {/* Header + Xuất ảnh */}
      <div className="flex flex-col gap-3 border-b border-zinc-950/8 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <Image
            src="/logo.png"
            alt="Logo Chơn Chính"
            width={565}
            height={567}
            className="size-11 shrink-0 object-contain"
          />
          <div className="min-w-0">
            <div className="text-xs font-semibold tracking-wide text-emerald-700">
              CÔNG TY TNHH XNK CHƠN CHÍNH
            </div>
            <h2 className="text-lg sm:text-xl font-semibold text-zinc-950 text-balance">
              KẾ HOẠCH NHẬN LÚA THEO HỢP ĐỒNG
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-base sm:text-sm font-medium text-zinc-600">
              <p>
                {report.reportDateDisplay ? `Báo cáo ${report.reportDateDisplay}` : ''}
                {report.reportDateDisplay && report.fromDateDisplay ? ' · ' : ''}
                {report.fromDateDisplay && report.toDateDisplay
                  ? `Từ ${report.fromDateDisplay} → ${report.toDateDisplay}`
                  : ''}
              </p>
              <div className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/20 tabular-nums">
                {report.kcsLabel ? `KCS: ${report.kcsLabel} · ` : ''}
                {report.totalDays} ngày
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleDownloadImage()}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200/80 py-2 pr-3 pl-2 sm:py-1.5 sm:pr-2.5 sm:pl-1.5 text-sm sm:text-xs font-semibold text-zinc-800 ring-1 ring-inset ring-zinc-950/8 cursor-pointer disabled:opacity-50"
          >
            <Download className="size-4 sm:size-3.5 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">
              {busyAction === 'download' ? 'Đang tạo...' : 'Tải Ảnh PNG'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyImage()}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 py-2 pr-3 pl-2 sm:py-1.5 sm:pr-2.5 sm:pl-1.5 text-sm sm:text-xs font-semibold text-white ring-1 ring-emerald-700 shadow-xs cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
          >
            {copiedDone ? (
              <Check className="size-4 sm:size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Copy className="size-4 sm:size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="whitespace-nowrap">
              {busyAction === 'copy'
                ? 'Đang tạo ảnh...'
                : copiedDone
                  ? 'Đã Copy Ảnh'
                  : 'Copy Ảnh Gửi Zalo'}
            </span>
          </button>
        </div>
      </div>

      {/* 3 KPI Tổng Quan (không icon trong thẻ KPI) */}
      <div className="rounded-xl bg-zinc-50/80 p-4 ring-1 ring-inset ring-zinc-950/8">
        <div className="@container">
          <div className="grid grid-cols-1 divide-y divide-zinc-950/8 @sm:grid-cols-3 @sm:divide-x @sm:divide-y-0">
            <div className="pb-3 @sm:pb-0 @sm:pr-4">
              <div className="truncate text-xs font-medium text-zinc-500">
                Tổng kế hoạch
              </div>
              <div className="mt-1 text-2xl sm:text-xl font-semibold text-zinc-950 tabular-nums">
                {formatTonsNumber(report.totalKg)} tấn
              </div>
              <div className="mt-0.5 text-xs font-medium text-zinc-600 tabular-nums">
                {catParts.length > 0 ? catParts.join(' · ') : `${report.totalDays} ngày`}
              </div>
            </div>

            <div className="py-3 @sm:py-0 @sm:px-4">
              <div className="truncate text-xs font-medium text-emerald-700">
                Đã chốt (chắc chắn)
              </div>
              <div className="mt-1 text-2xl sm:text-xl font-semibold text-emerald-900 tabular-nums">
                {formatTonsNumber(report.confirmedKg)} tấn
              </div>
              <div className="mt-0.5 text-xs font-semibold text-emerald-700 tabular-nums">
                {confirmedPct}% tổng kế hoạch
              </div>
            </div>

            <div className="pt-3 @sm:pt-0 @sm:pl-4">
              <div
                className={`truncate text-xs font-medium ${
                  report.projectedKg > 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                Lượng dự kiến
              </div>
              <div
                className={`mt-1 text-2xl sm:text-xl font-semibold tabular-nums ${
                  report.projectedKg > 0 ? 'text-rose-900' : 'text-emerald-900'
                }`}
              >
                {formatTonsNumber(report.projectedKg)} tấn
              </div>
              <div
                className={`mt-0.5 text-xs font-semibold tabular-nums ${
                  report.projectedKg > 0 ? 'text-rose-600' : 'text-emerald-700'
                }`}
              >
                {report.projectedKg > 0
                  ? `${projectedPct}% tổng kế hoạch`
                  : 'Đã chốt toàn bộ'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Thanh cảnh báo HĐ mới */}
      {report.changeSummaryText && (
        <div className="flex items-start gap-2.5 rounded-xl bg-amber-50/90 px-3.5 py-2.5 text-base sm:text-sm font-medium text-amber-950 ring-1 ring-inset ring-amber-600/20">
          <Bell className="mt-1 sm:mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div className="min-w-0 flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded bg-amber-200/70 px-1.5 py-0.5 text-xs font-semibold text-amber-900">
              HĐ mới
            </div>
            <p>{report.changeSummaryText}</p>
          </div>
        </div>
      )}

      {/* Hàng biểu đồ giữa: Donut Chart (Trái) + Thanh Ngang Giống Lúa (Phải) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_1fr]">
        {/* Donut Chart */}
        <div className="rounded-xl bg-white p-4 ring-1 ring-inset ring-zinc-950/8 flex flex-col justify-between">
          <h3 className="text-sm font-semibold text-zinc-900">
            Tỷ lệ chốt kế hoạch
          </h3>

          <div className="my-3 flex items-center gap-5">
            <div className="relative size-32 shrink-0">
              <svg viewBox="0 0 140 140" className="size-full -rotate-90">
                <circle
                  cx="70"
                  cy="70"
                  r={donutRadius}
                  fill="none"
                  stroke="#f4f4f5"
                  strokeWidth="18"
                />
                {confDash > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={donutRadius}
                    fill="none"
                    stroke="#059669"
                    strokeWidth={hoveredDonut === 'confirmed' ? 21 : 18}
                    strokeDasharray={`${confDash} ${donutCircumference}`}
                    strokeDashoffset={0}
                    className="cursor-pointer transition-all duration-150"
                    onMouseEnter={() => setHoveredDonut('confirmed')}
                    onMouseLeave={() => setHoveredDonut(null)}
                  />
                )}
                {projDash > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={donutRadius}
                    fill="none"
                    stroke="#e11d48"
                    strokeWidth={hoveredDonut === 'projected' ? 21 : 18}
                    strokeDasharray={`${projDash} ${donutCircumference}`}
                    strokeDashoffset={-confDash}
                    className="cursor-pointer transition-all duration-150"
                    onMouseEnter={() => setHoveredDonut('projected')}
                    onMouseLeave={() => setHoveredDonut(null)}
                  />
                )}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <div className="text-xl font-semibold text-zinc-950 tabular-nums">
                  {hoveredDonut === 'projected' ? `${projectedPct}%` : `${confirmedPct}%`}
                </div>
                <div className="text-xs font-medium text-zinc-500">
                  {hoveredDonut === 'projected' ? 'Dự kiến' : 'Đã chốt'}
                </div>
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-3 tabular-nums">
              <div
                onMouseEnter={() => setHoveredDonut('confirmed')}
                onMouseLeave={() => setHoveredDonut(null)}
                className="cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-600">
                  <span className="size-2.5 shrink-0 rounded-xs bg-emerald-600" aria-hidden="true" />
                  <span>Đã chốt</span>
                </div>
                <div className="mt-0.5 text-base font-semibold text-emerald-800">
                  {formatTonsNumber(report.confirmedKg)} T
                </div>
              </div>

              <div
                onMouseEnter={() => setHoveredDonut('projected')}
                onMouseLeave={() => setHoveredDonut(null)}
                className="cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-600">
                  <span className="size-2.5 shrink-0 rounded-xs bg-rose-600" aria-hidden="true" />
                  <span>Dự kiến</span>
                </div>
                <div
                  className={`mt-0.5 text-base font-semibold ${
                    report.projectedKg > 0 ? 'text-rose-700' : 'text-zinc-400'
                  }`}
                >
                  {formatTonsNumber(report.projectedKg)} T
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Biểu đồ Thanh Ngang Theo Giống Lúa */}
        <div className="rounded-xl bg-white p-4 ring-1 ring-inset ring-zinc-950/8 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-zinc-900">
              Cơ cấu theo giống lúa
            </h3>
            <div className="flex items-center gap-3 text-xs font-medium text-zinc-600">
              <div className="inline-flex items-center gap-1.5">
                <span className="size-2.5 shrink-0 rounded-xs bg-emerald-600" aria-hidden="true" />
                <span>Chốt</span>
              </div>
              <div className="inline-flex items-center gap-1.5">
                <span className="size-2.5 shrink-0 rounded-xs bg-rose-600" aria-hidden="true" />
                <span>Dự kiến</span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {chartVarieties.map((v) => {
              const totalPctOfMax = (v.totalKg / maxVarietyKg) * 100;
              const confPctOfMax =
                v.totalKg > 0 ? (v.confirmedKg / v.totalKg) * totalPctOfMax : 0;
              const projPctOfMax = Math.max(0, totalPctOfMax - confPctOfMax);
              const isHovered = hoveredVarietyKey === v.key;

              return (
                <div
                  key={v.key}
                  onMouseEnter={() => setHoveredVarietyKey(v.key)}
                  onMouseLeave={() => setHoveredVarietyKey(null)}
                  className="relative"
                >
                  <div className="grid grid-cols-[96px_1fr_88px] sm:grid-cols-[110px_1fr_108px] items-center gap-2.5 text-sm sm:text-xs tabular-nums">
                    <div
                      className={`truncate font-semibold ${
                        v.isDry ? 'text-amber-900' : 'text-zinc-900'
                      }`}
                      title={v.label}
                    >
                      {v.shortLabel}
                    </div>

                    <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-zinc-100">
                      {confPctOfMax > 0 && (
                        <div
                          className="h-full bg-emerald-600 w-(--bar-c)"
                          style={{ '--bar-c': `${confPctOfMax}%` } as React.CSSProperties}
                        />
                      )}
                      {projPctOfMax > 0 && (
                        <div
                          className="h-full bg-rose-600 w-(--bar-p)"
                          style={{ '--bar-p': `${projPctOfMax}%` } as React.CSSProperties}
                        />
                      )}
                    </div>

                    <div className="text-right whitespace-nowrap">
                      <span className="font-semibold text-zinc-950">
                        {formatTonsNumber(v.totalKg)} T
                      </span>
                      <span className="text-zinc-500"> · {v.sharePct}%</span>
                    </div>
                  </div>

                  {isHovered && (
                    <div className="mt-1 text-right text-xs font-medium text-zinc-600 tabular-nums">
                      Đã chốt {formatTonsNumber(v.confirmedKg)} T · Dự kiến{' '}
                      {formatTonsNumber(v.projectedKg)} T
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Biểu đồ Cột Xếp Chồng Theo Ngày */}
      {report.allDays.length > 0 && (
        <div className="rounded-xl bg-white p-4 ring-1 ring-inset ring-zinc-950/8 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">
                Nhịp độ nhận lúa theo ngày (Tấn)
              </h3>
              <p className="text-xs text-zinc-500 tabular-nums">
                {hoveredDay
                  ? `${hoveredDay.shortDateLabel} (${hoveredDay.weekdayLabel}): Tổng ${formatTonsNumber(
                      hoveredDay.totalKg
                    )} T — Chốt ${formatTonsNumber(hoveredDay.confirmedKg)} T · Dự kiến ${formatTonsNumber(
                      hoveredDay.projectedKg
                    )} T${hoveredDay.isChangedByNewContract ? ' · HĐ mới' : ''}`
                  : 'Di chuột lên từng cột để xem nhanh số liệu ngày đó.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-zinc-600">
              <div className="inline-flex items-center gap-1.5">
                <span className="size-2.5 shrink-0 rounded-xs bg-emerald-600" aria-hidden="true" />
                <span>Đã chốt</span>
              </div>
              <div className="inline-flex items-center gap-1.5">
                <span className="size-2.5 shrink-0 rounded-xs bg-rose-600" aria-hidden="true" />
                <span>Dự kiến</span>
              </div>
              {hasAnyNewContractDay && (
                <div className="inline-flex items-center gap-1.5">
                  <span className="size-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                  <span>HĐ mới</span>
                </div>
              )}
            </div>
          </div>

          {/* Chart plot */}
          <div className="flex gap-2 pt-3">
            {/* Y-axis ticks */}
            <div className="flex h-44 w-11 shrink-0 flex-col-reverse justify-between pb-6 text-right text-[11px] font-medium text-zinc-500 tabular-nums">
              {ticks.map((t) => (
                <div key={t} className="leading-none">
                  {t === 0 ? '0' : formatTonsNumber(t * 1000)}
                </div>
              ))}
            </div>

            {/* Bars area */}
            <div className="relative flex-1 min-w-0">
              <div className="relative h-38 border-b border-zinc-200">
                {/* Horizontal gridlines */}
                {ticks.slice(1).map((t) => {
                  const pct = (t / yMax) * 100;
                  return (
                    <div
                      key={t}
                      className="pointer-events-none absolute inset-x-0 border-t border-dashed border-zinc-100 bottom-(--tick-b)"
                      style={{ '--tick-b': `${pct}%` } as React.CSSProperties}
                    />
                  );
                })}

                {/* Columns */}
                <div className="relative flex h-full items-end gap-1 sm:gap-1.5">
                  {report.allDays.map((day, idx) => {
                    const totalTons = day.totalKg / 1000;
                    const barHeightPct = Math.min(100, (totalTons / yMax) * 100);
                    const confShare =
                      day.totalKg > 0 ? (day.confirmedKg / day.totalKg) * 100 : 0;
                    const projShare = Math.max(0, 100 - confShare);
                    const isPeak =
                      idx === 0 ||
                      idx === report.allDays.length - 1 ||
                      (idx > 0 &&
                        idx < report.allDays.length - 1 &&
                        day.totalKg > report.allDays[idx - 1].totalKg &&
                        day.totalKg >= report.allDays[idx + 1].totalKg);

                    return (
                      <div
                        key={day.id}
                        onMouseEnter={() => setHoveredDayIdx(idx)}
                        onMouseLeave={() => setHoveredDayIdx(null)}
                        className="group relative flex h-full flex-1 flex-col items-center justify-end cursor-pointer"
                      >
                        {day.isChangedByNewContract && (
                          <div
                            className="mb-1 size-1.5 shrink-0 rounded-full bg-amber-500"
                            title="Có HĐ ký mới"
                          />
                        )}
                        {isPeak && report.allDays.length <= 31 && (
                          <div className="hidden sm:block mb-0.5 text-[10px] font-semibold text-zinc-700 tabular-nums">
                            {formatTonsNumber(day.totalKg)}
                          </div>
                        )}
                        <div
                          className={`flex w-full max-w-7 flex-col-reverse overflow-hidden rounded-t-xs h-(--bar-h) ${
                            hoveredDayIdx === idx ? 'ring-2 ring-zinc-900/30' : ''
                          }`}
                          style={
                            {
                              '--bar-h': `${Math.max(day.totalKg > 0 ? 2 : 0, barHeightPct)}%`,
                            } as React.CSSProperties
                          }
                        >
                          {confShare > 0 && (
                            <div
                              className="w-full bg-emerald-600 h-(--seg-c)"
                              style={{ '--seg-c': `${confShare}%` } as React.CSSProperties}
                            />
                          )}
                          {projShare > 0 && (
                            <div
                              className="w-full bg-rose-600 h-(--seg-p)"
                              style={{ '--seg-p': `${projShare}%` } as React.CSSProperties}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* X-axis dates */}
              <div className="flex h-6 items-center gap-1 sm:gap-1.5">
                {report.allDays.map((day, idx) => {
                  const show =
                    idx === 0 ||
                    idx === report.allDays.length - 1 ||
                    (idx % dateLabelStep === 0 &&
                      report.allDays.length - 1 - idx >= Math.min(2, dateLabelStep));
                  return (
                    <div
                      key={day.id}
                      className={`flex-1 text-center text-[10px] font-medium tabular-nums truncate ${
                        day.isChangedByNewContract ? 'text-amber-800' : 'text-zinc-500'
                      }`}
                    >
                      {show ? day.shortDateLabel : ''}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tóm tắt theo tuần (Siêu gọn) */}
      {report.allWeeks.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-zinc-900">
            Tóm tắt theo tuần
          </h3>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
            {report.allWeeks.map((w) => {
              const wConfPct =
                w.totalKg > 0 ? Math.round((w.confirmedKg / w.totalKg) * 100) : 100;
              const wProjPct = Math.max(0, 100 - wConfPct);
              return (
                <div
                  key={w.id}
                  className="rounded-xl bg-zinc-50/90 p-3 ring-1 ring-inset ring-zinc-950/8 space-y-1.5 tabular-nums"
                >
                  <div className="flex items-center justify-between gap-1 text-xs font-medium text-zinc-600">
                    <span className="truncate">{w.dateRangeLabel}</span>
                    {w.hasNewContractChange && (
                      <span
                        className="size-2 shrink-0 rounded-full bg-amber-500"
                        title="Có HĐ mới"
                      />
                    )}
                  </div>
                  <div className="text-lg font-semibold text-zinc-950">
                    {formatTonsNumber(w.totalKg)} T
                  </div>
                  <div className="flex h-1 w-full overflow-hidden rounded-full bg-rose-100">
                    {wConfPct > 0 && (
                      <div
                        className="bg-emerald-600 w-(--wc)"
                        style={{ '--wc': `${wConfPct}%` } as React.CSSProperties}
                      />
                    )}
                    {wProjPct > 0 && (
                      <div
                        className="bg-rose-600 w-(--wp)"
                        style={{ '--wp': `${wProjPct}%` } as React.CSSProperties}
                      />
                    )}
                  </div>
                  <div
                    className={`text-xs font-medium ${
                      wConfPct === 100 ? 'text-emerald-700' : 'text-zinc-600'
                    }`}
                  >
                    {w.dayCount} ngày · {wConfPct}% chốt
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Footer chú thích */}
      <div className="rounded-lg bg-zinc-50 px-3 py-2 text-center text-xs font-medium text-zinc-500 ring-1 ring-inset ring-zinc-950/6">
        Đơn vị: Tấn · Xanh = Đã chốt chắc chắn · Đỏ = Lượng dự kiến · Chấm cam = Có phát sinh HĐ ký mới
      </div>

      {/* Ngăn phụ trên Web: Xem bảng chi tiết từng ngày khi nhân viên cần đối chiếu */}
      <div className="border-t border-zinc-950/8 pt-3">
        <button
          type="button"
          onClick={() => setShowDetailTable((v) => !v)}
          aria-expanded={showDetailTable}
          className="inline-flex items-center gap-1.5 text-sm sm:text-xs font-semibold text-zinc-700 hover:text-zinc-950 cursor-pointer"
        >
          {showDetailTable ? (
            <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
          )}
          <span>
            Tra cứu bảng số liệu chi tiết ({report.allDays.length} ngày — chỉ hiện trên web, không đưa vào ảnh gửi Sếp)
          </span>
        </button>

        {showDetailTable && (
          <div className="-mx-4 -my-2 mt-3 overflow-x-auto whitespace-nowrap sm:-mx-6">
            <div className="inline-block min-w-full px-4 py-2 align-middle sm:px-6">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-950/10 text-zinc-500">
                    <th className="whitespace-nowrap py-2 pr-3 font-medium">Ngày nhận</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium">
                      Tổng
                    </th>
                    <th className="whitespace-nowrap px-3 py-2 font-medium">
                      Đã chốt (Tấn)
                    </th>
                    <th className="whitespace-nowrap py-2 pl-3 font-medium">
                      Dự kiến (Tấn)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-950/6 tabular-nums">
                  {report.allDays.map((day) => (
                    <tr key={day.id}>
                      <td className="py-2 pr-3 font-semibold text-zinc-900">
                        <div>{day.shortDateLabel}</div>
                        <div className="font-normal text-zinc-500">
                          {day.weekdayLabel}
                          {day.isChangedByNewContract ? ' · HĐ mới' : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-zinc-950">
                        {formatTonsNumber(day.totalKg)} T
                      </td>
                      <td className="px-3 py-2 text-zinc-700 whitespace-normal">
                        {day.confirmedKg > 0 && day.status === 'mixed' && (
                          <div className="font-semibold text-emerald-700">
                            {formatTonsNumber(day.confirmedKg)} T
                          </div>
                        )}
                        <DetailSliceText slices={day.confirmedItems} variant="confirmed" />
                      </td>
                      <td className="py-2 pl-3 text-rose-800 whitespace-normal">
                        {day.projectedKg > 0 && day.status === 'mixed' && (
                          <div className="font-semibold text-rose-700">
                            {formatTonsNumber(day.projectedKg)} T
                          </div>
                        )}
                        <DetailSliceText slices={day.projectedItems} variant="projected" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
