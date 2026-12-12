'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LICH_KCS_OPTIONS } from '@/lib/lich-hop-dong/kcs-options';
import {
  copyRichZaloToClipboard,
  copyStyledLinesAsImage,
} from '@/lib/clipboard/richZaloCopy';
import {
  SAMPLE_CONTRACT_REPORT_TEXT,
  parseContractReportText,
} from '@/lib/clipboard/contractPlanReport';
import {
  GeneratedContractExcelReport,
  addDaysIso,
  formatIsoToDmy,
  generateContractReportFromExcelBuffer,
  getTodayVietnamIso,
} from '@/lib/clipboard/contractExcelToReport';

const STORAGE_KEY = 'bao_cao_hop_dong_draft_v1';

function formatNumberVi(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export default function BaoCaoHopDongView({ kcsMode = false }: { kcsMode?: boolean } = {}) {
  const todayIso = useMemo(() => getTodayVietnamIso(), []);
  const tomorrowIso = useMemo(() => addDaysIso(todayIso, 1), [todayIso]);
  const yesterdayIso = useMemo(() => addDaysIso(todayIso, -1), [todayIso]);
  const twoDaysAgoIso = useMemo(() => addDaysIso(todayIso, -2), [todayIso]);

  const [rawText, setRawText] = useState<string>('');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'text' | 'image'>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // State cho tính năng nạp file Excel hợp đồng
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [excelBuffer, setExcelBuffer] = useState<ArrayBuffer | null>(null);
  const [excelFileName, setExcelFileName] = useState<string>('');
  const [excelFileSourceInfo, setExcelFileSourceInfo] = useState<string>('');
  const [isLoadingSample, setIsLoadingSample] = useState<boolean>(false);
  const [isDraggingExcel, setIsDraggingExcel] = useState<boolean>(false);

  // Mặc định báo cáo hôm nay: lọc kế hoạch nhận từ ngày kế tiếp (reportDate + 1) đến hết, kiểm tra HĐ ký mới hôm qua
  const [reportDate, setReportDate] = useState<string>(todayIso);
  const [fromDate, setFromDate] = useState<string>(tomorrowIso);
  const [newlySignedDate, setNewlySignedDate] = useState<string>(yesterdayIso);
  const [limitBySignDate, setLimitBySignDate] = useState<boolean>(false);
  const [maxSignDate, setMaxSignDate] = useState<string>(yesterdayIso);
  const [kcsFilter, setKcsFilter] = useState<string>('ALL');
  const [excelSummary, setExcelSummary] =
    useState<GeneratedContractExcelReport | null>(null);

  useEffect(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore localStorage errors
    }
  }, []);

  const handleChangeText = (val: string) => {
    setRawText(val);
  };

  const parsed = useMemo(() => parseContractReportText(rawText), [rawText]);

  const showTempMessage = (msg: string) => {
    setErrorMessage(null);
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const applyExcelBuffer = (
    buffer: ArrayBuffer,
    fileName: string,
    opts?: {
      reportDate?: string;
      fromDate?: string;
      newlySignedDate?: string;
      limitBySignDate?: boolean;
      maxSignDate?: string;
      kcsFilter?: string;
    }
  ) => {
    const rDate = opts?.reportDate ?? reportDate;
    const fDate = opts?.fromDate ?? fromDate;
    const nDate = opts?.newlySignedDate ?? newlySignedDate;
    const lBySign = opts?.limitBySignDate ?? limitBySignDate;
    const mSign = opts?.maxSignDate ?? maxSignDate;
    const kFil = opts?.kcsFilter ?? kcsFilter;

    try {
      const result = generateContractReportFromExcelBuffer(buffer, {
        reportDate: rDate,
        fromDate: fDate,
        newlySignedDate: nDate.trim() || undefined,
        maxSignDate: lBySign && mSign.trim() ? mSign.trim() : undefined,
        kcsFilter: kFil && kFil !== 'ALL' ? kFil : undefined,
      });

      setExcelSummary(result);

      if (result.reportText) {
        handleChangeText(result.reportText);
        showTempMessage(
          `Đã nạp "${fileName}" (${result.days.length} ngày kế hoạch, ${result.totalRows} dòng hợp đồng MỚI/ĐANG NHẬN).`
        );
      } else {
        setErrorMessage(
          result.warnings[0] ||
            `Không tìm thấy kế hoạch hợp đồng phù hợp trong "${fileName}".`
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `Lỗi đọc file Excel: ${err.message}`
          : 'Không thể đọc file Excel hợp đồng.'
      );
    }
  };

  const loadSelectedExcelFile = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const modDate = new Date(file.lastModified);
      const timeLabel = Number.isNaN(modDate.getTime())
        ? 'file trên máy'
        : `file trên máy, sửa lúc ${modDate.toLocaleTimeString('vi-VN', { hour12: false })} ${modDate.toLocaleDateString('vi-VN')}`;
      setExcelBuffer(buffer);
      setExcelFileName(file.name);
      setExcelFileSourceInfo(timeLabel);
      applyExcelBuffer(buffer, file.name);
    } catch {
      setErrorMessage(
        'Không đọc được nội dung file Excel vừa chọn (có thể Excel đang lưu dở hoặc đổi file sau khi chọn). Hãy bấm Ctrl+S trong Excel rồi chọn nạp lại file.'
      );
    }
  };

  const handleExcelFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await loadSelectedExcelFile(file);
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleLoadSampleWorkbook = async () => {
    setIsLoadingSample(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/bao-cao-hop-dong/sample?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const buffer = await res.arrayBuffer();
      const rawName = res.headers.get('X-Sample-Filename');
      const rawMtime = res.headers.get('X-Sample-Mtime');
      const fileName = rawName ? decodeURIComponent(rawName) : 'HỢP ĐỒNG LÚA NĂM 2026.xlsx';
      let sourceLabel = 'file mẫu trên server (cần push code nếu vừa sửa trên máy)';
      if (rawMtime) {
        const mdt = new Date(rawMtime);
        if (!Number.isNaN(mdt.getTime())) {
          sourceLabel = `file mẫu server, lưu lúc ${mdt.toLocaleTimeString('vi-VN', { hour12: false })} ${mdt.toLocaleDateString('vi-VN')}`;
        }
      }
      setExcelBuffer(buffer);
      setExcelFileName(fileName);
      setExcelFileSourceInfo(sourceLabel);
      applyExcelBuffer(buffer, fileName);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Không tải được file Excel mẫu từ hệ thống.'
      );
    } finally {
      setIsLoadingSample(false);
    }
  };

  const applyPresetYesterday = () => {
    const nextReport = yesterdayIso;
    const nextFrom = todayIso; // = reportDate + 1
    const nextSigned = twoDaysAgoIso;
    setReportDate(nextReport);
    setFromDate(nextFrom);
    setNewlySignedDate(nextSigned);
    setMaxSignDate(nextSigned);
    if (excelBuffer) {
      applyExcelBuffer(excelBuffer, excelFileName, {
        reportDate: nextReport,
        fromDate: nextFrom,
        newlySignedDate: nextSigned,
        maxSignDate: nextSigned,
      });
    }
  };

  const applyPresetToday = () => {
    const nextReport = todayIso;
    const nextFrom = tomorrowIso; // = reportDate + 1 (vd báo cáo 04/12 -> lọc từ 05/12 đến hết)
    const nextSigned = yesterdayIso;
    setReportDate(nextReport);
    setFromDate(nextFrom);
    setNewlySignedDate(nextSigned);
    setMaxSignDate(yesterdayIso);
    if (excelBuffer) {
      applyExcelBuffer(excelBuffer, excelFileName, {
        reportDate: nextReport,
        fromDate: nextFrom,
        newlySignedDate: nextSigned,
        maxSignDate: yesterdayIso,
      });
    }
  };

  const handleReportDateChange = (nextReport: string) => {
    if (!nextReport) {
      updateExcelOption({ reportDate: nextReport });
      return;
    }
    const nextFrom = addDaysIso(nextReport, 1);
    const nextSigned = addDaysIso(nextReport, -1);
    updateExcelOption({
      reportDate: nextReport,
      fromDate: nextFrom,
      newlySignedDate: nextSigned,
      maxSignDate: nextSigned,
    });
  };

  const updateExcelOption = (patch: {
    reportDate?: string;
    fromDate?: string;
    newlySignedDate?: string;
    limitBySignDate?: boolean;
    maxSignDate?: string;
    kcsFilter?: string;
  }) => {
    if (patch.reportDate !== undefined) setReportDate(patch.reportDate);
    if (patch.fromDate !== undefined) setFromDate(patch.fromDate);
    if (patch.newlySignedDate !== undefined) setNewlySignedDate(patch.newlySignedDate);
    if (patch.limitBySignDate !== undefined) setLimitBySignDate(patch.limitBySignDate);
    if (patch.maxSignDate !== undefined) setMaxSignDate(patch.maxSignDate);
    if (patch.kcsFilter !== undefined) setKcsFilter(patch.kcsFilter);
    if (excelBuffer) {
      applyExcelBuffer(excelBuffer, excelFileName, patch);
    }
  };

  const handlePasteFromClipboard = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      showTempMessage('Trình duyệt không hỗ trợ đọc clipboard tự động — anh hãy bấm Ctrl + V trực tiếp vào ô nhập nhé.');
      return;
    }
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        showTempMessage('Clipboard đang trống.');
        return;
      }
      handleChangeText(clipText);
      showTempMessage('Đã dán nội dung từ Clipboard và tự động định dạng màu!');
    } catch {
      showTempMessage('Không đọc được Clipboard — anh bấm chuột vào ô bên trái rồi nhấn Ctrl + V nhé.');
    }
  };

  const handleCopyRichText = async () => {
    if (!parsed.normalizedPlainText.trim()) return;
    const ok = await copyRichZaloToClipboard(parsed.html, parsed.normalizedPlainText);
    if (ok) {
      setCopyStatus('text');
      window.setTimeout(() => setCopyStatus('idle'), 2500);
      showTempMessage('Đã copy văn bản định dạng chuẩn! Qua Zalo ấn Ctrl + V.');
    } else {
      showTempMessage('Không thể truy cập Clipboard — anh bôi đen khung xem trước rồi bấm Ctrl + C.');
    }
  };

  const handleCopyImage = async () => {
    if (!parsed.normalizedPlainText.trim()) return;
    const ok = await copyStyledLinesAsImage(parsed.lines);
    if (ok) {
      setCopyStatus('image');
      window.setTimeout(() => setCopyStatus('idle'), 2500);
      showTempMessage('Đã copy ẢNH CÓ MÀU! Qua Zalo ấn Ctrl + V để gửi ảnh giữ màu 100%.');
    } else {
      showTempMessage('Trình duyệt không hỗ trợ copy ảnh vào Clipboard — anh dùng nút Copy Văn Bản nhé.');
    }
  };

  const handleNormalizeInputBox = () => {
    if (!parsed.normalizedPlainText) return;
    handleChangeText(parsed.normalizedPlainText);
    showTempMessage('Đã căn chỉnh khoảng cách chuẩn trong ô nhập!');
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-3xl border border-rose-200/80 bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 p-5 sm:p-6 text-white shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-3 py-1 text-[11px] font-bold text-emerald-200">
              <span>📑</span>
              <span>BÁO CÁO KẾ HOẠCH NHẬN LÚA THEO HỢP ĐỒNG · ZALO</span>
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-black tracking-tight">
              Báo Cáo Hợp Đồng
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-300">
              Dán nội dung báo cáo hằng ngày vào ô bên trái — tự động căn khoảng cách dòng, tô màu{' '}
              <strong className="text-rose-300">Đỏ</strong> / <strong className="text-emerald-300">Xanh lá</strong>,{' '}
              <strong>In đậm</strong> &amp; <em>In nghiêng</em> đúng chuẩn để gửi Zalo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                Số Ngày Kế Hoạch
              </div>
              <div className="text-lg font-black text-white font-mono">
                {parsed.stats.dayCount} ngày
              </div>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-200">
                Tổng Lượng Nhận
              </div>
              <div className="text-lg font-black text-emerald-300 font-mono">
                {formatNumberVi(parsed.stats.totalKg)} kg
              </div>
            </div>
          </div>
        </div>
      </section>

      {statusMessage && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900 shadow-2xs">
          ✅ {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-800 shadow-2xs">
          ⚠️ {errorMessage}
        </div>
      )}

      {/* KHỐI NẠP FILE EXCEL HỢP ĐỒNG TỰ ĐỘNG */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingExcel(true);
        }}
        onDragLeave={() => setIsDraggingExcel(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingExcel(false);
          const dropped = Array.from(e.dataTransfer.files || []).find((f) =>
            /\.(xlsx|xls)$/i.test(f.name)
          );
          if (dropped) {
            void loadSelectedExcelFile(dropped);
          }
        }}
        className={`rounded-3xl border bg-white p-5 shadow-sm space-y-4 transition-colors ${
          isDraggingExcel ? 'border-emerald-500 bg-emerald-50/40' : 'border-emerald-200'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div>
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-900 flex items-center gap-2">
              <span>📊</span>
              <span>Nạp File Excel Hợp Đồng Tự Động Ra Báo Cáo</span>
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Tự lọc các hợp đồng trạng thái <strong className="text-slate-700">MỚI</strong> /{' '}
              <strong className="text-slate-700">ĐANG NHẬN</strong>: dòng nào có ghi chú{' '}
              <span className="text-rose-600 font-semibold italic">dự kiến / chưa chốt</span> sẽ để{' '}
              <span className="text-rose-600 font-semibold">(dự kiến)</span>, còn lại mặc định{' '}
              <span className="text-emerald-700 font-semibold">đã chốt lượng nhận</span>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => void handleExcelFileUpload(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-black text-white shadow-sm transition cursor-pointer active:scale-95 flex items-center gap-1.5"
            >
              <span>📂</span>
              <span>Nạp File Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLoadSampleWorkbook()}
              disabled={isLoadingSample}
              className="rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3.5 py-2 text-xs font-bold text-slate-700 transition cursor-pointer disabled:opacity-50"
            >
              {isLoadingSample ? '⏳ Đang nạp...' : '📄 Dùng File Mẫu Hệ Thống'}
            </button>
          </div>
        </div>

        {kcsMode && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-3">
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Xuất báo cáo cho KCS
            </label>
            <select
              value={kcsFilter}
              onChange={(e) => updateExcelOption({ kcsFilter: e.target.value })}
              className="w-full sm:w-72 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900"
            >
              <option value="ALL">Tất cả KCS</option>
              {LICH_KCS_OPTIONS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Bộ lọc ngày báo cáo & ngày phát sinh HĐ mới */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Ngày ghi trên báo cáo
            </label>
            <input
              type="date"
              value={reportDate}
              onChange={(e) => handleReportDateChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Kế hoạch nhận từ ngày
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => updateExcelOption({ fromDate: e.target.value })}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Kiểm tra HĐ ký mới ngày
            </label>
            <input
              type="date"
              value={newlySignedDate}
              onChange={(e) => updateExcelOption({ newlySignedDate: e.target.value })}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
            <button
              type="button"
              onClick={applyPresetYesterday}
              className={`rounded-xl px-3 py-2 text-[11px] font-bold border transition cursor-pointer ${
                reportDate === yesterdayIso
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
              }`}
              title={`Báo cáo ngày ${formatIsoToDmy(yesterdayIso)}, nhận từ ${formatIsoToDmy(todayIso)}`}
            >
              📅 Lùi 1 ngày
            </button>
            <button
              type="button"
              onClick={applyPresetToday}
              className={`rounded-xl px-3 py-2 text-[11px] font-bold border transition cursor-pointer ${
                reportDate === todayIso
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
              }`}
              title={`Báo cáo ngày ${formatIsoToDmy(todayIso)}, lọc kế hoạch từ ${formatIsoToDmy(tomorrowIso)}`}
            >
              🌞 Hôm nay
            </button>
          </div>
        </div>

        {/* Tùy chọn nâng cao + Tóm tắt file đã nạp */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-[11px]">
          <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={limitBySignDate}
              onChange={(e) => updateExcelOption({ limitBySignDate: e.target.checked })}
              className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span>Chỉ lấy HĐ ký đến ngày:</span>
            <input
              type="date"
              value={maxSignDate}
              disabled={!limitBySignDate}
              onChange={(e) => updateExcelOption({ maxSignDate: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800 disabled:opacity-45"
            />
          </label>

          {excelFileName ? (
            <div className="flex flex-wrap items-center gap-2 text-slate-600">
              <span className="rounded-lg bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5">
                📎 {excelFileName}
                {excelFileSourceInfo ? ` (${excelFileSourceInfo})` : ''}
              </span>
              {excelSummary && (
                <span>
                  Sheet <strong>{excelSummary.sheetName}</strong> ·{' '}
                  <strong>{excelSummary.totalRows}</strong> dòng hợp đồng ·{' '}
                  {excelSummary.affectedChangeDates.length > 0 ? (
                    <span className="text-rose-700 font-semibold">
                      Có {excelSummary.affectedChangeDates.length} ngày phát sinh từ HĐ ký mới
                    </span>
                  ) : (
                    <span>Không có HĐ ký mới trong ngày chọn</span>
                  )}
                </span>
              )}
            </div>
          ) : (
            <span className="text-slate-500">
              Chưa nạp file Excel — anh có thể bấm nút <strong>Nạp File Excel (.xlsx)</strong> hoặc dán trực tiếp bên dưới.
            </span>
          )}
        </div>

        {excelSummary && excelSummary.projectedDetails.length > 0 && (
          <details className="rounded-2xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-[11px] text-rose-900">
            <summary className="cursor-pointer font-bold select-none">
              🔍 Có {excelSummary.projectedDetails.length} dòng Excel đang bị gắn (dự kiến) — bấm để xem chính xác dòng &amp; cột nào
            </summary>
            <div className="mt-2 max-h-48 overflow-y-auto space-y-1 border-t border-rose-200/80 pt-2">
              {excelSummary.projectedDetails.map((d) => (
                <div
                  key={`${d.rowIndex}-${d.expectedDateDisplay}`}
                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]"
                >
                  <span className="font-mono font-bold text-rose-800">Dòng {d.rowIndex}</span>
                  <span className="text-slate-500">·</span>
                  <span className="font-semibold">{d.expectedDateDisplay}</span>
                  <span className="text-slate-500">·</span>
                  <span className="font-bold">{d.supplier}</span>
                  <span className="text-slate-500">·</span>
                  <span>
                    {d.riceLabel} ({formatNumberVi(d.planKg)} kg)
                  </span>
                  <span className="text-slate-500">→</span>
                  <span className="rounded bg-white/90 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-700 border border-rose-200">
                    {d.sourceCells.join(' | ')}
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}
      </section>

      {/* 2 Cột: Nhập liệu & Xem trước có màu */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* CỘT TRÁI: Ô dán nội dung thô */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
                1. Dán Nội Dung Báo Cáo Vào Đây
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Không lưu nháp cũ — mỗi lần mở trang nạp file Excel mới hoặc dán nội dung trực tiếp
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handlePasteFromClipboard()}
                className="rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition cursor-pointer active:scale-95"
              >
                📋 Dán Nhanh
              </button>
              <button
                type="button"
                onClick={handleNormalizeInputBox}
                title="Tự động căn đều khoảng trắng và dòng trống ngay trong ô nhập"
                className="rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 transition cursor-pointer"
              >
                ✨ Căn Khoảng Cách
              </button>
              <button
                type="button"
                onClick={() => handleChangeText(SAMPLE_CONTRACT_REPORT_TEXT)}
                className="rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800 transition cursor-pointer"
              >
                📝 Mẫu Chuẩn
              </button>
              <button
                type="button"
                onClick={() => handleChangeText('')}
                className="rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-700 transition cursor-pointer"
              >
                🗑️ Xóa
              </button>
            </div>
          </div>

          <textarea
            value={rawText}
            onChange={(e) => handleChangeText(e.target.value)}
            rows={24}
            placeholder="Dán nội dung báo cáo kế hoạch nhận lúa theo hợp đồng vào đây..."
            className="w-full rounded-2xl border border-slate-300 bg-slate-50/70 p-4 font-sans text-xs sm:text-sm text-slate-800 leading-relaxed focus:border-emerald-500 focus:bg-white focus:outline-none shadow-inner resize-y"
          />
        </section>

        {/* CỘT PHẢI: Kết quả đã tô màu & căn khoảng cách chuẩn */}
        <section className="rounded-3xl border-2 border-emerald-400 bg-gradient-to-br from-emerald-50/60 via-teal-50/30 to-white p-5 shadow-md space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200/80 pb-3">
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-emerald-950">
                2. Kết Quả Định Dạng Màu (Gửi Zalo)
              </h2>
              <p className="text-[11px] text-emerald-800 mt-0.5">
                Đã tự động căn dòng trống giữa các ngày, tô màu &amp; in đậm/nghiêng đúng mẫu
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyRichText()}
                disabled={!parsed.normalizedPlainText.trim()}
                className={`rounded-xl px-4 py-2 text-xs font-black shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                  copyStatus === 'text'
                    ? 'bg-emerald-600 text-white ring-2 ring-emerald-400 scale-102'
                    : 'bg-emerald-700 hover:bg-emerald-800 text-white active:scale-95'
                }`}
              >
                <span>{copyStatus === 'text' ? '✓' : '📋'}</span>
                <span>{copyStatus === 'text' ? 'Đã Copy Chữ!' : 'Copy Văn Bản'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyImage()}
                disabled={!parsed.normalizedPlainText.trim()}
                className={`rounded-xl px-4 py-2 text-xs font-black shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                  copyStatus === 'image'
                    ? 'bg-indigo-600 text-white ring-2 ring-indigo-400 scale-102'
                    : 'bg-indigo-700 hover:bg-indigo-800 text-white active:scale-95'
                }`}
                title="Chụp khung báo cáo thành ảnh sắc nét vào Clipboard để dán Ctrl + V vào Zalo giữ 100% màu sắc"
              >
                <span>{copyStatus === 'image' ? '✓' : '📸'}</span>
                <span>{copyStatus === 'image' ? 'Đã Copy Ảnh!' : 'Copy Ảnh Có Màu'}</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-blue-200 bg-[#eef5ff]/80 p-3 sm:p-4 shadow-inner max-h-[640px] overflow-y-auto">
            {parsed.normalizedPlainText.trim() ? (
              <div
                className="rounded-2xl border border-blue-100 bg-white p-4 sm:p-5 text-xs sm:text-sm leading-relaxed shadow-2xs select-all"
                dangerouslySetInnerHTML={{ __html: parsed.html }}
              />
            ) : (
              <div className="py-16 text-center text-xs font-medium text-slate-400">
                Chưa có nội dung — hãy dán báo cáo vào ô bên trái để xem kết quả có màu.
              </div>
            )}
          </div>

          <p className="text-[11px] text-slate-600 leading-relaxed">
            💡 <strong>Mẹo dán vào Zalo:</strong> Nếu dán bằng nút <strong>Copy Văn Bản</strong> mà Zalo PC tự bỏ màu
            chữ (chỉ giữ in đậm/nghiêng), anh bấm nút <strong>📸 Copy Ảnh Có Màu</strong> rồi ấn{' '}
            <strong>Ctrl + V</strong> vào Zalo để giữ nguyên 100% màu đỏ/xanh như hình nhé!
          </p>
        </section>
      </div>
    </div>
  );
}
