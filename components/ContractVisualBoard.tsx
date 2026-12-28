'use client';

import React, { useState } from 'react';
import { Bell, Check, Copy, Download, Layers } from 'lucide-react';
import {
  VisualContractReport,
  formatTonsCompact,
  formatTonsNumber,
  getVarietyColorStyle,
} from '@/lib/clipboard/contractVisualReport';
import {
  copyPngBlobToClipboard,
  downloadPngBlob,
  renderContractVisualReportPng,
} from '@/lib/clipboard/contractVisualImageRenderer';

interface ContractVisualBoardProps {
  report: VisualContractReport;
  groupIdenticalDays: boolean;
  onToggleGroupIdenticalDays: (next: boolean) => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

function getStatusPillClasses(status: 'confirmed' | 'projected' | 'mixed'): {
  label: string;
  cls: string;
} {
  if (status === 'confirmed') {
    return {
      label: 'Đã chốt',
      cls: 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-600/20',
    };
  }
  if (status === 'projected') {
    return {
      label: 'Dự kiến',
      cls: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20',
    };
  }
  return {
    label: 'Có phần DK',
    cls: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/25',
  };
}

export default function ContractVisualBoard({
  report,
  groupIdenticalDays,
  onToggleGroupIdenticalDays,
  onNotify,
  onError,
}: ContractVisualBoardProps) {
  const [busyAction, setBusyAction] = useState<'copy' | 'download' | null>(null);
  const [copiedDone, setCopiedDone] = useState(false);

  const confirmedPct =
    report.totalKg > 0 ? Math.round((report.confirmedKg / report.totalKg) * 100) : 0;
  const projectedPct = report.totalKg > 0 ? 100 - confirmedPct : 0;

  const fileSlug = (report.reportDateDisplay || 'bao-cao').replace(/\//g, '-');

  const handleCopyImage = async () => {
    setBusyAction('copy');
    try {
      const blob = await renderContractVisualReportPng(report);
      const ok = await copyPngBlobToClipboard(blob);
      if (ok) {
        setCopiedDone(true);
        window.setTimeout(() => setCopiedDone(false), 2500);
        onNotify('Đã sao chép ẢNH BÁO CÁO vào bộ nhớ tạm! Mở Zalo và nhấn Ctrl + V để gửi.');
      } else {
        downloadPngBlob(blob, `Bao_Cao_Hop_Dong_${fileSlug}.png`);
        onNotify(
          'Trình duyệt không hỗ trợ copy ảnh trực tiếp — đã tự động tải file PNG về máy để bạn gửi Zalo.'
        );
      }
    } catch (err) {
      onError(
        err instanceof Error ? `Không tạo được ảnh: ${err.message}` : 'Không tạo được ảnh báo cáo.'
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
      onNotify(`Đã tải ảnh PNG Bao_Cao_Hop_Dong_${fileSlug}.png về máy.`);
    } catch (err) {
      onError(
        err instanceof Error ? `Không tải được ảnh: ${err.message}` : 'Không tải được ảnh báo cáo.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section className="rounded-3xl bg-white p-4 sm:p-6 shadow-sm ring-1 ring-zinc-950/8 space-y-5">
      {/* Thanh thao tác trên đầu bảng */}
      <div className="flex flex-col gap-3 border-b border-zinc-950/8 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-base sm:text-sm font-bold text-zinc-950">
            Ảnh Báo Cáo Kế Hoạch Nhận Lúa (Rút Gọn)
          </h2>
          <p className="mt-0.5 text-sm sm:text-xs text-zinc-500">
            Đơn vị hiển thị theo <strong className="text-zinc-700">Tấn</strong> · Tự gộp các giống trùng trong ngày
            {groupIdenticalDays ? ' và gộp các ngày liên tiếp giống nhau' : ''}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-2 rounded-xl bg-zinc-100 px-3 py-2 sm:py-1.5 text-sm sm:text-xs font-semibold text-zinc-700 cursor-pointer hover:bg-zinc-200/70 transition-colors">
            <input
              type="checkbox"
              checked={groupIdenticalDays}
              onChange={(e) => onToggleGroupIdenticalDays(e.target.checked)}
              className="h-4 w-4 sm:h-3.5 sm:w-3.5 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-500"
            />
            <Layers className="size-4 sm:size-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
            <span>Gộp ngày giống nhau</span>
          </label>

          <button
            type="button"
            onClick={() => void handleDownloadImage()}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 hover:bg-zinc-200/80 py-2 pr-3 pl-2.5 sm:py-1.5 text-sm sm:text-xs font-semibold text-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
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
            className={`inline-flex items-center gap-1.5 rounded-xl py-2 pr-3.5 pl-2.5 sm:py-1.5 text-sm sm:text-xs font-bold text-white shadow-xs transition-all cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
              copiedDone
                ? 'bg-emerald-600 ring-1 ring-emerald-600'
                : 'bg-emerald-700 hover:bg-emerald-800 ring-1 ring-emerald-700'
            }`}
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
                  ? 'Đã Copy Ảnh!'
                  : 'Copy Ảnh Gửi Zalo'}
            </span>
          </button>
        </div>
      </div>

      {/* Khung mô phỏng chính xác nội dung Ảnh PNG xuất ra */}
      <div className="rounded-2xl bg-zinc-100/90 p-3 sm:p-5 ring-1 ring-zinc-950/6">
        <div className="mx-auto max-w-[920px] rounded-2xl bg-white p-4 sm:p-6 shadow-xs ring-1 ring-zinc-950/8 space-y-4">
          {/* Header công ty & kỳ báo cáo */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3 min-w-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo.png"
                alt="Logo Chơn Chính"
                className="h-11 w-auto shrink-0 object-contain"
              />
              <div className="min-w-0">
                <div className="text-xs font-extrabold uppercase tracking-wide text-emerald-700">
                  CÔNG TY TNHH XNK CHƠN CHÍNH
                </div>
                <h3 className="text-lg sm:text-xl font-black tracking-tight text-zinc-950">
                  KẾ HOẠCH NHẬN LÚA THEO HỢP ĐỒNG
                </h3>
                <p className="mt-0.5 text-sm sm:text-xs font-medium text-zinc-600">
                  {report.reportDateDisplay ? `Báo cáo ngày ${report.reportDateDisplay}` : ''}
                  {report.reportDateDisplay && report.fromDateDisplay ? ' · ' : ''}
                  {report.fromDateDisplay && report.toDateDisplay
                    ? `Từ ${report.fromDateDisplay} → ${report.toDateDisplay}`
                    : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {report.kcsLabel ? (
                <span className="inline-flex items-center rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-extrabold text-rose-700 ring-1 ring-inset ring-rose-600/20">
                  KCS: {report.kcsLabel}
                </span>
              ) : (
                <span className="inline-flex items-center rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-extrabold text-emerald-800 ring-1 ring-inset ring-emerald-600/20 tabular-nums">
                  {report.totalDays} ngày → {report.compressedRowCount} dòng
                </span>
              )}
            </div>
          </div>

          {/* Thanh thông báo phát sinh HĐ mới */}
          {report.changeSummaryText && (
            <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3.5 py-2 text-sm sm:text-xs font-bold text-rose-700 ring-1 ring-inset ring-rose-600/15">
              <Bell className="size-4 sm:size-3.5 shrink-0 text-rose-600" aria-hidden="true" />
              <span className="min-w-0">{report.changeSummaryText}</span>
            </div>
          )}

          {/* 3 Thẻ KPI Toàn Kỳ */}
          <div className="@container">
            <div className="grid grid-cols-1 gap-3 @sm:grid-cols-3">
              <div className="rounded-xl bg-zinc-50 px-4 py-3 ring-1 ring-inset ring-zinc-950/8">
                <div className="truncate text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                  Tổng kế hoạch
                </div>
                <div className="mt-1 text-2xl sm:text-xl font-black text-zinc-950 tabular-nums">
                  {formatTonsNumber(report.totalKg)} tấn
                </div>
                <div className="mt-0.5 text-xs text-zinc-500 font-medium tabular-nums">
                  {report.totalDays} ngày ({report.compressedRowCount} dòng hiển thị)
                </div>
              </div>

              <div className="rounded-xl bg-emerald-50/70 px-4 py-3 ring-1 ring-inset ring-emerald-600/15">
                <div className="truncate text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                  Đã chốt
                </div>
                <div className="mt-1 text-2xl sm:text-xl font-black text-emerald-900 tabular-nums">
                  {formatTonsNumber(report.confirmedKg)} tấn
                </div>
                <div className="mt-0.5 text-xs text-emerald-700 font-semibold tabular-nums">
                  {confirmedPct}% tổng kế hoạch
                </div>
              </div>

              <div className="rounded-xl bg-rose-50/70 px-4 py-3 ring-1 ring-inset ring-rose-600/15">
                <div className="truncate text-[11px] font-bold uppercase tracking-wider text-rose-700">
                  Lượng dự kiến
                </div>
                <div className="mt-1 text-2xl sm:text-xl font-black text-rose-900 tabular-nums">
                  {formatTonsNumber(report.projectedKg)} tấn
                </div>
                <div className="mt-0.5 text-xs text-rose-600 font-semibold tabular-nums">
                  {projectedPct}% tổng kế hoạch
                </div>
              </div>
            </div>
          </div>

          {/* Cơ Cấu Theo Giống Lúa */}
          {report.varietySummaries.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                Cơ cấu theo giống lúa (Tấn)
              </div>
              <div className="flex flex-wrap gap-2">
                {report.varietySummaries.map((v) => {
                  const palette = getVarietyColorStyle(v.shortLabel, v.isDry);
                  return (
                    <span
                      key={v.key}
                      style={{
                        backgroundColor: palette.bg,
                        borderColor: palette.border,
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border py-1 pr-2.5 pl-2 text-sm sm:text-xs font-bold text-zinc-900 tabular-nums"
                    >
                      <span
                        style={{ backgroundColor: palette.accent }}
                        className="h-2 w-2 shrink-0 rounded-full"
                        aria-hidden="true"
                      />
                      <span>
                        {v.shortLabel}: {formatTonsCompact(v.totalKg)}
                      </span>
                      {v.projectedKg > 0 && (
                        <span className="text-rose-700 font-bold">
                          ({v.projectedKg >= v.totalKg ? 'dự kiến' : `${formatTonsCompact(v.projectedKg)} dk`})
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Bảng Thẻ Ngang Rút Gọn (Desktop bảng 4 cột / Mobile thẻ gọn không tràn ngang) */}
          <div className="overflow-hidden rounded-xl ring-1 ring-zinc-950/10">
            {/* Header Desktop */}
            <div className="hidden sm:grid sm:grid-cols-[140px_120px_1fr_108px] items-center bg-zinc-100/80 px-3.5 py-2.5 text-xs font-bold text-zinc-700 border-b border-zinc-950/8">
              <div>Ngày nhận</div>
              <div className="text-right pr-3">Tổng (Tấn)</div>
              <div>Chi tiết giống lúa</div>
              <div className="text-center">Trạng thái</div>
            </div>

            <div className="divide-y divide-zinc-950/6">
              {report.rows.map((row, idx) => {
                const st = getStatusPillClasses(row.status);
                return (
                  <div
                    key={row.id}
                    className={`relative px-3.5 py-3 transition-colors ${
                      idx % 2 === 1 ? 'bg-zinc-50/60' : 'bg-white'
                    }`}
                  >
                    {row.isChangedByNewContract && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0.5 top-1.5 bottom-1.5 w-1 rounded-full bg-amber-500"
                      />
                    )}

                    {/* Mobile layout + Desktop 4-col grid */}
                    <div className="flex flex-col gap-2 sm:grid sm:grid-cols-[140px_120px_1fr_108px] sm:items-center sm:gap-0">
                      {/* Cột 1 + 2 trên mobile nằm 1 hàng */}
                      <div className="flex items-center justify-between sm:contents">
                        <div className="min-w-0">
                          <div className="text-base sm:text-sm font-extrabold text-zinc-950 tabular-nums">
                            {row.dateRangeLabel}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span
                              className={`text-xs font-bold ${
                                row.dayCount > 1 ? 'text-sky-700' : 'text-zinc-500'
                              }`}
                            >
                              {row.subDateLabel}
                            </span>
                            {row.isChangedByNewContract && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800 ring-1 ring-inset ring-amber-600/20">
                                HĐ mới
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="text-right sm:pr-3 tabular-nums">
                          {row.dayCount > 1 ? (
                            <>
                              <div className="text-base sm:text-sm font-black text-zinc-950">
                                {formatTonsNumber(row.perDayKg)} T/ng
                              </div>
                              <div className="text-xs font-bold text-emerald-700">
                                Tổng {formatTonsNumber(row.totalKg)} T
                              </div>
                            </>
                          ) : (
                            <div className="text-base sm:text-[15px] font-black text-zinc-950">
                              {formatTonsNumber(row.totalKg)} T
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Cột 3: Chi tiết giống lúa */}
                      <div className="flex flex-wrap gap-1.5 min-w-0 sm:pr-2">
                        {row.items.map((item) => {
                          const palette = getVarietyColorStyle(item.shortLabel, item.isDry);
                          const fullyProjected =
                            item.projectedKg > 0 && item.confirmedKg === 0;
                          const partiallyProjected =
                            item.projectedKg > 0 && item.confirmedKg > 0;

                          return (
                            <span
                              key={item.key}
                              style={{
                                backgroundColor: fullyProjected ? '#fff1f2' : palette.bg,
                                borderColor: fullyProjected
                                  ? '#fda4af'
                                  : partiallyProjected
                                    ? '#fb7185'
                                    : palette.border,
                                color: fullyProjected ? '#be123c' : palette.text,
                              }}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-sm sm:text-xs font-bold tabular-nums ${
                                fullyProjected || partiallyProjected ? 'border-dashed' : ''
                              }`}
                            >
                              <span>
                                {item.shortLabel}: {formatTonsCompact(item.totalKg)}
                              </span>
                              {item.isHomePaddy && (
                                <span className="text-[11px] font-extrabold text-amber-700">
                                  · LÚA NHÀ
                                </span>
                              )}
                              {partiallyProjected && (
                                <span className="text-[11px] font-bold text-rose-700">
                                  ({formatTonsCompact(item.projectedKg)} dk)
                                </span>
                              )}
                              {fullyProjected && (
                                <span className="text-[11px] font-bold text-rose-700">
                                  (dk)
                                </span>
                              )}
                            </span>
                          );
                        })}
                      </div>

                      {/* Cột 4: Trạng thái */}
                      <div className="flex sm:justify-center">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${st.cls}`}
                        >
                          {st.label}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Chân ảnh chú thích ngắn */}
          <div className="rounded-xl bg-zinc-50 px-3.5 py-2 text-center text-xs font-medium text-zinc-500 ring-1 ring-inset ring-zinc-950/6">
            Ghi chú: <strong className="text-rose-700">dk</strong> = Lượng dự kiến · Các giống còn lại đã chốt ·{' '}
            <strong className="text-amber-700">HĐ mới</strong> = Thay đổi do phát sinh hợp đồng ký mới · Đơn vị: Tấn
          </div>
        </div>
      </div>
    </section>
  );
}
