'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import {
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Layers,
} from 'lucide-react';
import {
  VisualContractDay,
  VisualContractReport,
  VisualVarietySlice,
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
  viewMode: 'tiered' | 'all';
  onChangeViewMode: (mode: 'tiered' | 'all') => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

function SliceInlineList({
  slices,
  subtotalKg,
  showSubtotal,
  variant,
}: {
  slices: VisualVarietySlice[];
  subtotalKg: number;
  showSubtotal: boolean;
  variant: 'confirmed' | 'projected';
}) {
  if (slices.length === 0) {
    if (variant === 'projected') {
      return (
        <div className="inline-flex items-center gap-1 rounded-full bg-emerald-50 py-1 pr-2.5 pl-1.5 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/20">
          <Check className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Đã chốt đủ</span>
        </div>
      );
    }
    return <div className="text-sm sm:text-xs font-medium text-zinc-400">—</div>;
  }

  return (
    <div className="space-y-0.5">
      {showSubtotal && (
        <div
          className={`text-sm sm:text-xs font-semibold tabular-nums ${
            variant === 'confirmed' ? 'text-emerald-800' : 'text-rose-700'
          }`}
        >
          {formatTonsNumber(subtotalKg)} T
        </div>
      )}
      <div
        className={`text-base sm:text-xs leading-5 tabular-nums ${
          variant === 'confirmed' ? 'text-zinc-700' : 'text-rose-900'
        }`}
      >
        {slices.map((s, idx) => (
          <React.Fragment key={s.key}>
            {idx > 0 && (
              <span
                className={
                  variant === 'confirmed' ? 'text-zinc-400' : 'text-rose-300'
                }
              >
                {' · '}
              </span>
            )}
            <span className="whitespace-nowrap">
              <span className="font-medium">{s.shortLabel}: </span>
              <strong
                className={`font-semibold ${
                  variant === 'confirmed' ? 'text-emerald-800' : 'text-rose-700'
                }`}
              >
                {formatTonsCompact(s.kg)}
              </strong>
              {s.isHomePaddy && (
                <span className="ml-1 rounded bg-amber-100 px-1 py-0.5 font-semibold text-amber-800">
                  [NHÀ]
                </span>
              )}
            </span>
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

function DayRow({
  day,
  striped,
  indented = false,
}: {
  day: VisualContractDay;
  striped: boolean;
  indented?: boolean;
}) {
  const showSubtotals = day.status === 'mixed';
  return (
    <div
      className={`relative px-3.5 py-2.5 ${
        indented
          ? 'bg-zinc-50/80 pl-7 sm:pl-8'
          : striped
            ? 'bg-zinc-50/50'
            : 'bg-white'
      }`}
    >
      {day.isChangedByNewContract && (
        <span
          aria-hidden="true"
          className="absolute left-1 top-2 bottom-2 w-0.5 rounded-full bg-amber-500"
        />
      )}

      {/* Desktop 4-col grid / Mobile compact stacked */}
      <div className="flex flex-col gap-2 sm:grid sm:grid-cols-[144px_96px_1fr_1fr] sm:items-center sm:gap-3">
        <div className="flex items-center justify-between sm:contents">
          <div className="min-w-0">
            <div className="text-base sm:text-sm font-semibold text-zinc-950 tabular-nums">
              {day.shortDateLabel}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-medium text-zinc-500">
                {day.weekdayLabel}
              </span>
              {day.isChangedByNewContract && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20">
                  HĐ mới
                </span>
              )}
            </div>
          </div>

          <div className="text-right tabular-nums sm:pr-2">
            <div className="text-base sm:text-sm font-semibold text-zinc-950">
              {formatTonsNumber(day.totalKg)} T
            </div>
          </div>
        </div>

        <div className="min-w-0">
          <div className="sm:hidden text-[11px] font-semibold text-emerald-700 mb-0.5">
            Đã chốt
          </div>
          <SliceInlineList
            slices={day.confirmedItems}
            subtotalKg={day.confirmedKg}
            showSubtotal={showSubtotals}
            variant="confirmed"
          />
        </div>

        <div className="min-w-0">
          <div className="sm:hidden text-[11px] font-semibold text-rose-700 mb-0.5">
            Dự kiến
          </div>
          <SliceInlineList
            slices={day.projectedItems}
            subtotalKg={day.projectedKg}
            showSubtotal={showSubtotals}
            variant="projected"
          />
        </div>
      </div>
    </div>
  );
}

export default function ContractVisualBoard({
  report,
  viewMode,
  onChangeViewMode,
  onNotify,
  onError,
}: ContractVisualBoardProps) {
  const [busyAction, setBusyAction] = useState<'copy' | 'download' | null>(null);
  const [copiedDone, setCopiedDone] = useState(false);
  const [expandedWeekIds, setExpandedWeekIds] = useState<Record<string, boolean>>({});

  const confirmedPct =
    report.totalKg > 0 ? Math.round((report.confirmedKg / report.totalKg) * 100) : 0;
  const projectedPct = report.totalKg > 0 ? 100 - confirmedPct : 0;

  const categoryParts: string[] = [];
  if (report.categoryTotals.freshKg > 0) {
    categoryParts.push(`Tươi ${formatTonsNumber(report.categoryTotals.freshKg)} T`);
  }
  if (report.categoryTotals.dryKg > 0) {
    categoryParts.push(`Khô ${formatTonsNumber(report.categoryTotals.dryKg)} T`);
  }
  if (report.categoryTotals.glutinousKg > 0) {
    categoryParts.push(`Nếp ${formatTonsNumber(report.categoryTotals.glutinousKg)} T`);
  }

  const fileSlug = (report.reportDateDisplay || 'bao-cao').replace(/\//g, '-');

  const toggleWeekExpand = (weekId: string) => {
    setExpandedWeekIds((prev) => ({ ...prev, [weekId]: !prev[weekId] }));
  };

  const handleCopyImage = async () => {
    setBusyAction('copy');
    try {
      const blob = await renderContractVisualReportPng(report);
      const ok = await copyPngBlobToClipboard(blob);
      if (ok) {
        setCopiedDone(true);
        window.setTimeout(() => setCopiedDone(false), 2500);
        onNotify('Đã sao chép ảnh báo cáo vào bộ nhớ tạm, mở Zalo và nhấn Ctrl + V để gửi');
      } else {
        downloadPngBlob(blob, `Bao_Cao_Hop_Dong_${fileSlug}.png`);
        onNotify(
          'Trình duyệt chưa hỗ trợ chép ảnh trực tiếp, đã tải file PNG về máy để gửi Zalo'
        );
      }
    } catch (err) {
      onError(
        err instanceof Error
          ? `Không tạo được ảnh báo cáo. ${err.message}`
          : 'Không tạo được ảnh báo cáo. Hãy thử lại.'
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
          ? `Không tải được ảnh báo cáo. ${err.message}`
          : 'Không tải được ảnh báo cáo. Hãy thử lại.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const firstNear = report.nearDays[0];
  const lastNear = report.nearDays[report.nearDays.length - 1];
  const nearTitle =
    report.viewMode === 'all' || report.futureWeeks.length === 0
      ? `Chi tiết theo ngày (${firstNear?.shortDateLabel ?? ''} → ${lastNear?.shortDateLabel ?? ''})`
      : `Phần 1 · ${report.nearDays.length} ngày tới — Chi tiết từng ngày (${firstNear?.shortDateLabel ?? ''} → ${lastNear?.shortDateLabel ?? ''})`;

  return (
    <section className="mx-auto max-w-5xl rounded-2xl bg-white p-4 sm:p-6 shadow-xs ring-1 ring-zinc-950/8 space-y-5">
      {/* Header + Action bar */}
      <div className="flex flex-col gap-3 border-b border-zinc-950/8 pb-4 lg:flex-row lg:items-start lg:justify-between">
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
                  ? `Nhận ${report.fromDateDisplay} → ${report.toDateDisplay}`
                  : ''}
              </p>
              <div className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/20 tabular-nums">
                {report.kcsLabel ? `KCS: ${report.kcsLabel} · ` : ''}
                {report.totalDays} ngày · {report.displayRowCount} dòng
              </div>
            </div>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {report.totalDays > 7 && (
            <div
              role="group"
              aria-label="Chế độ hiển thị lịch nhận lúa"
              className="inline-flex rounded-lg bg-zinc-100 p-0.5 ring-1 ring-inset ring-zinc-950/8"
            >
              <button
                type="button"
                onClick={() => onChangeViewMode('tiered')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 sm:py-1 text-sm sm:text-xs font-semibold cursor-pointer ${
                  viewMode === 'tiered'
                    ? 'bg-white text-zinc-950 shadow-2xs ring-1 ring-zinc-950/8'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                <Layers className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">Rút gọn (7 ngày + Tuần)</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeViewMode('all')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 sm:py-1 text-sm sm:text-xs font-semibold cursor-pointer ${
                  viewMode === 'all'
                    ? 'bg-white text-zinc-950 shadow-2xs ring-1 ring-zinc-950/8'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                <CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">Đầy đủ ({report.totalDays} ngày)</span>
              </button>
            </div>
          )}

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

      {/* Tổng quan + Thanh tỷ lệ + Tươi/Khô/Nếp (không icon trong thẻ KPI) */}
      <div className="rounded-xl bg-zinc-50/80 p-4 ring-1 ring-inset ring-zinc-950/8 space-y-3">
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
                {categoryParts.length > 0
                  ? categoryParts.join(' · ')
                  : `${report.totalDays} ngày`}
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

        {/* Thanh tỷ lệ 2 màu */}
        <div
          className="flex h-1.5 w-full overflow-hidden rounded-full bg-rose-100"
          role="img"
          aria-label={`Tỷ lệ đã chốt ${confirmedPct}%, dự kiến ${projectedPct}%`}
        >
          {confirmedPct > 0 && (
            <div
              className="bg-emerald-600 w-(--confirmed-w)"
              style={{ '--confirmed-w': `${confirmedPct}%` } as React.CSSProperties}
            />
          )}
          {projectedPct > 0 && (
            <div
              className="bg-rose-600 w-(--projected-w)"
              style={{ '--projected-w': `${projectedPct}%` } as React.CSSProperties}
            />
          )}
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

      {/* Bảng mini Cơ cấu theo giống lúa */}
      {report.varietySummaries.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm sm:text-xs font-semibold text-zinc-700">
            Cơ cấu theo giống lúa (Tấn)
          </h3>
          <div className="-mx-4 -my-2 overflow-x-auto whitespace-nowrap sm:-mx-6">
            <div className="inline-block min-w-full px-4 py-2 align-middle sm:px-6">
              <table className="w-full border-collapse text-left text-sm sm:text-xs">
                <thead>
                  <tr className="border-b border-zinc-950/10 text-zinc-500">
                    <th className="whitespace-nowrap py-2 pr-3 font-medium">Giống lúa</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium">
                      Đã chốt
                    </th>
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium">
                      Dự kiến
                    </th>
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium">
                      Tổng
                    </th>
                    <th className="whitespace-nowrap py-2 pl-3 text-right font-medium">
                      Tỷ trọng
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-950/6 tabular-nums">
                  {report.varietySummaries.map((v) => {
                    const confShare =
                      v.totalKg > 0
                        ? Math.round((v.confirmedKg / v.totalKg) * v.sharePct)
                        : 0;
                    const projShare = Math.max(0, v.sharePct - confShare);

                    return (
                      <tr key={v.key}>
                        <td
                          className={`py-2 pr-3 font-semibold ${
                            v.isDry ? 'text-amber-900' : 'text-zinc-950'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span>{v.shortLabel}</span>
                            {v.hasHomePaddy && (
                              <span className="rounded bg-amber-100 px-1 py-0.5 font-semibold text-amber-800">
                                [NHÀ]
                              </span>
                            )}
                          </div>
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold ${
                            v.confirmedKg > 0 ? 'text-emerald-700' : 'text-zinc-400'
                          }`}
                        >
                          {v.confirmedKg > 0 ? `${formatTonsNumber(v.confirmedKg)} T` : '—'}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold ${
                            v.projectedKg > 0 ? 'text-rose-700' : 'text-zinc-400'
                          }`}
                        >
                          {v.projectedKg > 0 ? `${formatTonsNumber(v.projectedKg)} T` : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-zinc-950">
                          {formatTonsNumber(v.totalKg)} T
                        </td>
                        <td className="py-2 pl-3 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <div className="hidden sm:flex h-1.5 w-24 overflow-hidden rounded-full bg-zinc-100">
                              {confShare > 0 && (
                                <div
                                  className="bg-emerald-500 w-(--bar-c)"
                                  style={{ '--bar-c': `${confShare}%` } as React.CSSProperties}
                                />
                              )}
                              {projShare > 0 && (
                                <div
                                  className="bg-rose-400 w-(--bar-p)"
                                  style={{ '--bar-p': `${projShare}%` } as React.CSSProperties}
                                />
                              )}
                            </div>
                            <span className="w-8 text-right font-medium text-zinc-600">
                              {v.sharePct}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Phần 1: Chi tiết từng ngày (7 ngày đầu hoặc toàn bộ) */}
      {report.nearDays.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm sm:text-xs font-semibold text-zinc-700">{nearTitle}</h3>
          <div className="overflow-hidden rounded-xl ring-1 ring-zinc-950/10">
            <div className="hidden sm:grid sm:grid-cols-[144px_96px_1fr_1fr] items-center gap-3 bg-zinc-100/80 px-3.5 py-2 text-xs font-semibold text-zinc-600 border-b border-zinc-950/8">
              <div className="whitespace-nowrap">Ngày nhận</div>
              <div className="whitespace-nowrap text-right pr-2">Tổng</div>
              <div className="whitespace-nowrap">Đã chốt (Tấn)</div>
              <div className="whitespace-nowrap">Dự kiến (Tấn)</div>
            </div>
            <div className="divide-y divide-zinc-950/6">
              {report.nearDays.map((day, idx) => (
                <DayRow key={day.id} day={day} striped={idx % 2 === 1} />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Phần 2: Các tuần tiếp theo (gom theo tuần T2–CN, bấm mở xem từng ngày) */}
      {report.futureWeeks.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm sm:text-xs font-semibold text-zinc-700">
              Phần 2 · Các tuần tiếp theo — Gom theo tuần
            </h3>
            <p className="text-xs text-zinc-500">
              Bấm vào từng tuần để xem chi tiết từng ngày.
            </p>
          </div>
          <div className="overflow-hidden rounded-xl ring-1 ring-zinc-950/10">
            <div className="hidden sm:grid sm:grid-cols-[144px_96px_1fr_1fr] items-center gap-3 bg-zinc-100/80 px-3.5 py-2 text-xs font-semibold text-zinc-600 border-b border-zinc-950/8">
              <div className="whitespace-nowrap">Tuần (Số ngày)</div>
              <div className="whitespace-nowrap text-right pr-2">Tổng</div>
              <div className="whitespace-nowrap">Đã chốt (Tấn)</div>
              <div className="whitespace-nowrap">Dự kiến (Tấn)</div>
            </div>

            <div className="divide-y divide-zinc-950/8">
              {report.futureWeeks.map((week, idx) => {
                const isExpanded = Boolean(expandedWeekIds[week.id]);
                const showSubtotals = week.status === 'mixed';
                return (
                  <div key={week.id}>
                    <button
                      type="button"
                      onClick={() => toggleWeekExpand(week.id)}
                      aria-expanded={isExpanded}
                      className={`relative w-full text-left px-3.5 py-3 cursor-pointer hover:bg-zinc-100/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-600 ${
                        idx % 2 === 1 ? 'bg-zinc-50/50' : 'bg-white'
                      }`}
                    >
                      {week.hasNewContractChange && (
                        <span
                          aria-hidden="true"
                          className="absolute left-1 top-2 bottom-2 w-0.5 rounded-full bg-amber-500"
                        />
                      )}

                      <div className="flex flex-col gap-2 sm:grid sm:grid-cols-[144px_96px_1fr_1fr] sm:items-center sm:gap-3">
                        <div className="flex items-center justify-between sm:contents">
                          <div className="min-w-0 flex items-start gap-1.5">
                            {isExpanded ? (
                              <ChevronDown
                                className="mt-0.5 size-4 shrink-0 text-zinc-500"
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronRight
                                className="mt-0.5 size-4 shrink-0 text-zinc-500"
                                aria-hidden="true"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="text-base sm:text-sm font-semibold text-zinc-950 tabular-nums">
                                Tuần {week.dateRangeLabel}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                                <span className="font-medium text-sky-700">
                                  {week.dayCount} ngày
                                </span>
                                {week.hasNewContractChange && (
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20">
                                    HĐ mới
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="text-right tabular-nums sm:pr-2">
                            <div className="text-base sm:text-sm font-semibold text-zinc-950">
                              {formatTonsNumber(week.totalKg)} T
                            </div>
                          </div>
                        </div>

                        <div className="min-w-0 pl-5 sm:pl-0">
                          <div className="sm:hidden text-[11px] font-semibold text-emerald-700 mb-0.5">
                            Đã chốt
                          </div>
                          <SliceInlineList
                            slices={week.confirmedItems}
                            subtotalKg={week.confirmedKg}
                            showSubtotal={showSubtotals}
                            variant="confirmed"
                          />
                        </div>

                        <div className="min-w-0 pl-5 sm:pl-0">
                          <div className="sm:hidden text-[11px] font-semibold text-rose-700 mb-0.5">
                            Dự kiến
                          </div>
                          <SliceInlineList
                            slices={week.projectedItems}
                            subtotalKg={week.projectedKg}
                            showSubtotal={showSubtotals}
                            variant="projected"
                          />
                        </div>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="divide-y divide-zinc-950/6 border-t border-zinc-950/8">
                        {week.days.map((d, dIdx) => (
                          <DayRow
                            key={d.id}
                            day={d}
                            striped={dIdx % 2 === 1}
                            indented
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Footer chú thích */}
      <div className="rounded-lg bg-zinc-50 px-3 py-2 text-center text-xs font-medium text-zinc-500 ring-1 ring-inset ring-zinc-950/6">
        Đơn vị: Tấn · Số liệu đã tách riêng Đã chốt và Dự kiến · Khô/Nếp ghi rõ nhãn · [NHÀ] = Lúa nhà · HĐ mới = Phát sinh từ HĐ ký mới
      </div>
    </section>
  );
}
