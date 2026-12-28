'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LICH_KCS_OPTIONS } from '@/lib/lich-hop-dong/kcs-options';
import { copyRichZaloToClipboard } from '@/lib/clipboard/richZaloCopy';
import {
  SAMPLE_CONTRACT_REPORT_TEXT,
  parseContractReportText,
} from '@/lib/clipboard/contractPlanReport';
import {
  buildVisualContractReportFromExcel,
  buildVisualContractReportFromText,
  formatTonsNumber,
} from '@/lib/clipboard/contractVisualReport';
import ContractVisualBoard from '@/components/ContractVisualBoard';
import {
  ContractRowAdjustment,
  ExcelContractRow,
  GeneratedContractExcelReport,
  addDaysIso,
  buildAdjustmentRowKey,
  formatIsoToDm,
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
  const [visualSource, setVisualSource] = useState<'excel' | 'text'>('excel');
  const [groupIdenticalDays, setGroupIdenticalDays] = useState<boolean>(true);
  const [showTextDrawer, setShowTextDrawer] = useState<boolean>(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'text'>('idle');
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
  const [autoOffsetExcess, setAutoOffsetExcess] = useState<boolean>(true);
  const [rowAdjustments, setRowAdjustments] = useState<Record<string, ContractRowAdjustment>>({});
  const [showAdjustPanel, setShowAdjustPanel] = useState<boolean>(false);
  const [adjustDateFilter, setAdjustDateFilter] = useState<string>('ALL');
  const [adjustSearchText, setAdjustSearchText] = useState<string>('');
  const [adjustOnlyHighlighted, setAdjustOnlyHighlighted] = useState<boolean>(false);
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
    setVisualSource('text');
  };

  const parsed = useMemo(() => parseContractReportText(rawText), [rawText]);

  const visualReport = useMemo(() => {
    if (visualSource === 'excel' && excelSummary && excelSummary.days.length > 0) {
      return buildVisualContractReportFromExcel(excelSummary, {
        reportDateIso: reportDate,
        fromDateIso: fromDate,
        newlySignedDateIso: newlySignedDate.trim() || undefined,
        kcsFilter,
        groupIdenticalDays,
      });
    }
    if (rawText.trim()) {
      const fromText = buildVisualContractReportFromText(rawText, {
        groupIdenticalDays,
        newlySignedDateIso: newlySignedDate.trim() || undefined,
        kcsLabel: kcsFilter !== 'ALL' ? kcsFilter : undefined,
      });
      return fromText.rows.length > 0 ? fromText : null;
    }
    return null;
  }, [
    visualSource,
    excelSummary,
    reportDate,
    fromDate,
    newlySignedDate,
    kcsFilter,
    groupIdenticalDays,
    rawText,
  ]);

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
      autoOffsetExcess?: boolean;
      rowAdjustments?: Record<string, ContractRowAdjustment>;
    }
  ) => {
    const rDate = opts?.reportDate ?? reportDate;
    const fDate = opts?.fromDate ?? fromDate;
    const nDate = opts?.newlySignedDate ?? newlySignedDate;
    const lBySign = opts?.limitBySignDate ?? limitBySignDate;
    const mSign = opts?.maxSignDate ?? maxSignDate;
    const kFil = opts?.kcsFilter ?? kcsFilter;
    const aOffset = opts?.autoOffsetExcess ?? autoOffsetExcess;
    const rAdj = opts?.rowAdjustments ?? rowAdjustments;

    try {
      const result = generateContractReportFromExcelBuffer(buffer, {
        reportDate: rDate,
        fromDate: fDate,
        newlySignedDate: nDate.trim() || undefined,
        maxSignDate: lBySign && mSign.trim() ? mSign.trim() : undefined,
        kcsFilter: kFil && kFil !== 'ALL' ? kFil : undefined,
        autoOffsetExcess: aOffset,
        rowAdjustments: rAdj,
      });

      setExcelSummary(result);
      setVisualSource('excel');

      if (result.reportText) {
        setRawText(result.reportText);
        showTempMessage(
          `Đã nạp "${fileName}" (${result.days.length} ngày kế hoạch, ${result.totalRows} dòng hợp đồng MỚI/ĐANG NHẬN).`
        );
      } else {
        setRawText('');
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
      setRowAdjustments({});
      setAdjustDateFilter('ALL');
      setAdjustSearchText('');
      applyExcelBuffer(buffer, file.name, { rowAdjustments: {} });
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
      setRowAdjustments({});
      setAdjustDateFilter('ALL');
      setAdjustSearchText('');
      applyExcelBuffer(buffer, fileName, { rowAdjustments: {} });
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
    autoOffsetExcess?: boolean;
    rowAdjustments?: Record<string, ContractRowAdjustment>;
  }) => {
    if (patch.reportDate !== undefined) setReportDate(patch.reportDate);
    if (patch.fromDate !== undefined) setFromDate(patch.fromDate);
    if (patch.newlySignedDate !== undefined) setNewlySignedDate(patch.newlySignedDate);
    if (patch.limitBySignDate !== undefined) setLimitBySignDate(patch.limitBySignDate);
    if (patch.maxSignDate !== undefined) setMaxSignDate(patch.maxSignDate);
    if (patch.kcsFilter !== undefined) setKcsFilter(patch.kcsFilter);
    if (patch.autoOffsetExcess !== undefined) setAutoOffsetExcess(patch.autoOffsetExcess);
    if (patch.rowAdjustments !== undefined) setRowAdjustments(patch.rowAdjustments);
    if (excelBuffer) {
      applyExcelBuffer(excelBuffer, excelFileName, patch);
    }
  };

  const applyRowAdjustmentPatch = (
    row: ExcelContractRow,
    patch: ContractRowAdjustment
  ) => {
    const key = buildAdjustmentRowKey(row.rowIndex, row.expectedDate);
    const nextMap = { ...rowAdjustments };
    const merged: ContractRowAdjustment = {
      excluded: patch.excluded ?? nextMap[key]?.excluded ?? false,
      earlyReceivedKg: patch.earlyReceivedKg ?? nextMap[key]?.earlyReceivedKg ?? 0,
    };
    if (!merged.excluded && (!merged.earlyReceivedKg || merged.earlyReceivedKg <= 0)) {
      delete nextMap[key];
    } else {
      nextMap[key] = merged;
    }
    updateExcelOption({ rowAdjustments: nextMap });
  };

  const handleResetAdjustments = () => {
    updateExcelOption({ rowAdjustments: {} });
  };

  const activeAdjustmentCount = useMemo(
    () =>
      Object.values(rowAdjustments).filter(
        (a) => a.excluded || (a.earlyReceivedKg ?? 0) > 0
      ).length,
    [rowAdjustments]
  );

  const earlyExcelRows = useMemo(
    () => (excelSummary?.adjustableRows || []).filter((r) => r.isEarlyReceipt),
    [excelSummary]
  );

  const adjustableDateOptions = useMemo(() => {
    const dates = new Set<string>();
    for (const r of excelSummary?.adjustableRows || []) {
      dates.add(r.expectedDate);
    }
    return Array.from(dates).sort();
  }, [excelSummary]);

  const filteredAdjustableRows = useMemo(() => {
    const rows = excelSummary?.adjustableRows || [];
    const q = adjustSearchText.trim().toUpperCase();
    return rows.filter((r) => {
      if (adjustDateFilter !== 'ALL' && r.expectedDate !== adjustDateFilter) return false;
      if (adjustOnlyHighlighted) {
        const modified = r.manualExcluded || r.manualEarlyKg > 0 || r.excessOffsetKg > 0 || r.isEarlyReceipt;
        if (!modified) return false;
      }
      if (q) {
        const hay = `${r.supplier} ${r.contractNo} ${r.paddyCategory} ${r.riceType} ${r.kcs}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [excelSummary, adjustDateFilter, adjustSearchText, adjustOnlyHighlighted]);

  const handlePasteFromClipboard = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      setShowTextDrawer(true);
      showTempMessage('Trình duyệt không hỗ trợ đọc clipboard tự động — hãy mở khung bên dưới và bấm Ctrl + V nhé.');
      return;
    }
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        showTempMessage('Clipboard đang trống.');
        return;
      }
      handleChangeText(clipText);
      showTempMessage('Đã dán nội dung và rút gọn thành Ảnh Báo Cáo!');
    } catch {
      setShowTextDrawer(true);
      showTempMessage('Không đọc được Clipboard — hãy bấm vào ô văn bản bên dưới rồi nhấn Ctrl + V nhé.');
    }
  };

  const handleCopyRichText = async () => {
    if (!parsed.normalizedPlainText.trim()) return;
    const ok = await copyRichZaloToClipboard(parsed.html, parsed.normalizedPlainText);
    if (ok) {
      setCopyStatus('text');
      window.setTimeout(() => setCopyStatus('idle'), 2500);
      showTempMessage('Đã copy văn bản thuần định dạng! Qua Zalo ấn Ctrl + V.');
    } else {
      showTempMessage('Không thể truy cập Clipboard — bạn mở khung văn bản để copy thủ công nhé.');
    }
  };

  const handleNormalizeInputBox = () => {
    if (!parsed.normalizedPlainText) return;
    handleChangeText(parsed.normalizedPlainText);
    showTempMessage('Đã căn chỉnh khoảng cách chuẩn trong ô văn bản!');
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-3xl border border-rose-200/80 bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 p-5 sm:p-6 text-white shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-3 py-1 text-[11px] font-bold text-emerald-200">
              <span>🖼️</span>
              <span>BÁO CÁO KẾ HOẠCH NHẬN LÚA THEO HỢP ĐỒNG · HÌNH ẢNH MÀU</span>
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-black tracking-tight">
              Báo Cáo Hợp Đồng
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-300">
              Nạp file Excel hợp đồng (hoặc dán báo cáo cũ) để tự động gom giống lúa, gộp các ngày giống nhau và xuất{' '}
              <strong className="text-emerald-300">Ảnh Báo Cáo Màu Sắc</strong> ngắn gọn gửi Zalo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                Số Ngày Kế Hoạch
              </div>
              <div className="text-lg font-black text-white font-mono tabular-nums">
                {visualReport ? `${visualReport.totalDays} ngày` : '0 ngày'}
              </div>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-200">
                Tổng Lượng Nhận
              </div>
              <div className="text-lg font-black text-emerald-300 font-mono tabular-nums">
                {visualReport ? `${formatTonsNumber(visualReport.totalKg)} tấn` : '0 tấn'}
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
          <div className="flex flex-wrap items-center gap-4">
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

            <label
              className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer"
              title="Nếu hợp đồng có ngày trước nhận dư (Cột Còn lại âm) hoặc nhận vượt trước ngày dự kiến, tự động trừ bù vào kế hoạch các ngày sau cùng hợp đồng."
            >
              <input
                type="checkbox"
                checked={autoOffsetExcess}
                onChange={(e) => updateExcelOption({ autoOffsetExcess: e.target.checked })}
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Tự cấn trừ lượng nhận dư ngày trước</span>
            </label>
          </div>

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

        {excelSummary && (excelSummary.offsetDetails.length > 0 || earlyExcelRows.length > 0) && (
          <details className="rounded-2xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11px] text-amber-950">
            <summary className="cursor-pointer font-bold select-none">
              🔄 Nhận sớm &amp; Tự cấn trừ ngày trước: {excelSummary.offsetDetails.length} dòng tự trừ dư · {earlyExcelRows.length} dòng đã có trừ cọc/thực tế nhận sớm trên Excel — bấm xem chi tiết
            </summary>
            <div className="mt-2 max-h-52 overflow-y-auto space-y-1.5 border-t border-amber-200/80 pt-2">
              {excelSummary.offsetDetails.map((d) => (
                <div
                  key={`off-${d.targetRowIndex}-${d.targetExpectedDateDisplay}`}
                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5"
                >
                  <span className="rounded bg-amber-200/70 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-950">
                    Tự cấn trừ dư
                  </span>
                  <span className="font-mono font-bold">Dòng {d.targetRowIndex}</span>
                  <span>·</span>
                  <span className="font-semibold">{d.targetExpectedDateDisplay}</span>
                  <span>·</span>
                  <span className="font-bold">{d.supplier}</span>
                  {d.contractNo && <span className="text-slate-600">({d.contractNo})</span>}
                  <span>→</span>
                  <span>
                    Gốc {formatNumberVi(d.rawPlanKg)} kg, trừ dư từ dòng {d.sourceRows.join(', ')}:{' '}
                    <strong className="text-rose-700">-{formatNumberVi(d.offsetKg)} kg</strong> ⇒ còn{' '}
                    <strong className="text-emerald-800">{formatNumberVi(d.remainingAfterOffsetKg)} kg</strong>
                  </span>
                </div>
              ))}
              {earlyExcelRows.map((r) => (
                <div
                  key={`early-${r.rowIndex}-${r.expectedDate}`}
                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5"
                >
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-900">
                    Đã nhận sớm
                  </span>
                  <span className="font-mono font-bold">Dòng {r.rowIndex}</span>
                  <span>·</span>
                  <span className="font-semibold">DK {formatIsoToDmy(r.expectedDate)}</span>
                  {r.deductDate && (
                    <span className="text-emerald-800 font-semibold">
                      (Trừ cọc {formatIsoToDm(r.deductDate)})
                    </span>
                  )}
                  <span>·</span>
                  <span className="font-bold">{r.supplier}</span>
                  <span>·</span>
                  <span>
                    HĐ {formatNumberVi(r.quantityKg)} kg, đã nhận{' '}
                    <strong>{formatNumberVi(r.actualReceivedKg)} kg</strong> → đưa vào báo cáo{' '}
                    <strong className="text-emerald-900">{formatNumberVi(r.planKg)} kg</strong>
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}

        {excelSummary && excelSummary.adjustableRows.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAdjustPanel((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-800 transition cursor-pointer"
                >
                  <span>{showAdjustPanel ? '▾' : '▸'}</span>
                  <span>
                    ✏️ Điều chỉnh nhanh hợp đồng nhận sớm / bỏ dòng ({excelSummary.adjustableRows.length} dòng)
                  </span>
                </button>
                {activeAdjustmentCount > 0 && (
                  <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                    Đang chỉnh {activeAdjustmentCount} dòng trên web
                  </span>
                )}
              </div>

              {activeAdjustmentCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetAdjustments}
                  className="rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-700 transition cursor-pointer"
                >
                  ↺ Đặt lại mặc định Excel
                </button>
              )}
            </div>

            {showAdjustPanel && (
              <div className="space-y-2.5 border-t border-slate-200/80 pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={adjustDateFilter}
                    onChange={(e) => setAdjustDateFilter(e.target.value)}
                    aria-label="Lọc bảng điều chỉnh theo ngày dự kiến"
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                  >
                    <option value="ALL">Tất cả ngày ({adjustableDateOptions.length} ngày)</option>
                    {adjustableDateOptions.map((d) => (
                      <option key={d} value={d}>
                        Ngày {formatIsoToDmy(d)}
                      </option>
                    ))}
                  </select>

                  <input
                    type="search"
                    value={adjustSearchText}
                    onChange={(e) => setAdjustSearchText(e.target.value)}
                    placeholder="Tìm NCC, số HĐ, loại lúa..."
                    aria-label="Tìm nhà cung cấp hoặc số hợp đồng"
                    className="w-56 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-emerald-500 focus:outline-none"
                  />

                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={adjustOnlyHighlighted}
                      onChange={(e) => setAdjustOnlyHighlighted(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                    />
                    <span>Chỉ hiện dòng nhận sớm / cấn trừ / đang chỉnh</span>
                  </label>
                </div>

                <div className="max-h-80 overflow-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead className="sticky top-0 bg-slate-100 text-slate-700 border-b border-slate-200">
                      <tr>
                        <th className="whitespace-nowrap px-2.5 py-2 font-bold">Ngày DK</th>
                        <th className="px-2.5 py-2 font-bold">Nhà Cung Cấp / HĐ</th>
                        <th className="whitespace-nowrap px-2.5 py-2 font-bold">Loại Lúa</th>
                        <th className="whitespace-nowrap px-2.5 py-2 text-right font-bold">Từ Excel (kg)</th>
                        <th className="whitespace-nowrap px-2.5 py-2 text-right font-bold">Đã nhận sớm thêm (kg)</th>
                        <th className="whitespace-nowrap px-2.5 py-2 text-center font-bold">Nhận xong (Bỏ)</th>
                        <th className="whitespace-nowrap px-2.5 py-2 text-right font-bold">Vào Báo Cáo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAdjustableRows.map((row) => {
                        const isZeroed = row.planKg === 0;
                        const isModified = row.manualExcluded || row.manualEarlyKg > 0;
                        return (
                          <tr
                            key={`${row.rowIndex}-${row.expectedDate}`}
                            className={
                              row.manualExcluded
                                ? 'bg-rose-50/50 text-slate-400'
                                : isModified
                                  ? 'bg-indigo-50/40'
                                  : row.excessOffsetKg > 0 || row.isEarlyReceipt
                                    ? 'bg-amber-50/35'
                                    : 'hover:bg-slate-50'
                            }
                          >
                            <td className="whitespace-nowrap px-2.5 py-2 font-mono font-semibold text-slate-800">
                              {formatIsoToDmy(row.expectedDate)}
                              {row.deductDate && (
                                <div className="text-[10px] text-emerald-700">
                                  TC: {formatIsoToDm(row.deductDate)}
                                </div>
                              )}
                            </td>
                            <td className="px-2.5 py-2">
                              <div className="font-bold text-slate-900">
                                {row.supplier}{' '}
                                <span className="font-normal text-slate-500">
                                  (D{row.rowIndex}{row.contractNo ? ` · ${row.contractNo}` : ''})
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap gap-1">
                                {row.isEarlyReceipt && (
                                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                    Nhận sớm trên Excel: {formatNumberVi(row.actualReceivedKg)} kg
                                  </span>
                                )}
                                {row.excessOffsetKg > 0 && (
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                    Tự trừ dư ngày trước: -{formatNumberVi(row.excessOffsetKg)} kg
                                  </span>
                                )}
                                {row.isProjected && (
                                  <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 italic">
                                    dự kiến
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 text-slate-700">
                              {row.paddyCategory} {row.riceType}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono text-slate-700">
                              <div>{formatNumberVi(row.rawPlanKg)}</div>
                              {row.excessOffsetKg > 0 && (
                                <div className="text-[10px] text-amber-800">
                                  còn {formatNumberVi(Math.round(Math.max(0, row.rawPlanKg - row.excessOffsetKg) / 1000) * 1000)}
                                </div>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 text-right">
                              <input
                                type="number"
                                min={0}
                                step={1000}
                                disabled={row.manualExcluded}
                                value={row.manualEarlyKg > 0 ? row.manualEarlyKg : ''}
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  const val = raw === '' ? 0 : Math.max(0, Number(raw) || 0);
                                  applyRowAdjustmentPatch(row, { earlyReceivedKg: val });
                                }}
                                placeholder="0"
                                aria-label={`Số kg đã nhận sớm thêm cho ${row.supplier} ngày ${formatIsoToDmy(row.expectedDate)}`}
                                className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-mono text-[11px] font-semibold text-slate-800 disabled:bg-slate-100 disabled:opacity-50"
                              />
                            </td>
                            <td className="whitespace-nowrap px-2.5 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={row.manualExcluded}
                                onChange={(e) =>
                                  applyRowAdjustmentPatch(row, { excluded: e.target.checked })
                                }
                                title="Tích nếu ngày này đã nhận đủ ở ngày trước"
                                aria-label={`Bỏ dòng ${row.supplier} ngày ${formatIsoToDmy(row.expectedDate)}`}
                                className="h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                              />
                            </td>
                            <td
                              className={`whitespace-nowrap px-2.5 py-2 text-right font-mono font-bold ${
                                isZeroed
                                  ? 'text-rose-600 line-through'
                                  : isModified || row.excessOffsetKg > 0
                                    ? 'text-indigo-700'
                                    : 'text-emerald-800'
                              }`}
                            >
                              {formatNumberVi(row.planKg)} kg
                            </td>
                          </tr>
                        );
                      })}
                      {filteredAdjustableRows.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-slate-400">
                            Không có dòng nào khớp bộ lọc.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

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

      {/* KẾT QUẢ CHÍNH: ẢNH BÁO CÁO MÀU SẮC RÚT GỌN */}
      {visualReport ? (
        <ContractVisualBoard
          report={visualReport}
          groupIdenticalDays={groupIdenticalDays}
          onToggleGroupIdenticalDays={setGroupIdenticalDays}
          onNotify={showTempMessage}
          onError={(msg) => setErrorMessage(msg)}
        />
      ) : (
        <section className="rounded-3xl border border-dashed border-zinc-300 bg-white p-8 sm:p-10 text-center space-y-4">
          <div className="mx-auto max-w-md space-y-1.5">
            <h2 className="text-base font-bold text-zinc-900">
              Chưa có dữ liệu báo cáo để vẽ ảnh
            </h2>
            <p className="text-sm sm:text-xs text-zinc-500">
              Hãy nạp File Excel Hợp Đồng ở trên, dùng File Mẫu Hệ Thống, hoặc dán báo cáo văn bản dài vào để chuyển sang Ảnh Màu Rút Gọn.
            </p>
            {rawText.trim() && (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                Chưa nhận diện được các ngày kế hoạch từ đoạn văn bản hiện tại (mỗi ngày cần dạng &quot;1. Kế hoạch nhận lúa THỨ ... ngày DD/MM/YYYY là ... kg&quot;).
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-sm sm:text-xs font-bold text-white shadow-xs transition cursor-pointer"
            >
              📂 Nạp File Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => void handleLoadSampleWorkbook()}
              disabled={isLoadingSample}
              className="rounded-xl border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 px-4 py-2 text-sm sm:text-xs font-bold text-zinc-800 transition cursor-pointer disabled:opacity-50"
            >
              {isLoadingSample ? '⏳ Đang nạp...' : '📄 Dùng File Mẫu Hệ Thống'}
            </button>
            <button
              type="button"
              onClick={() => void handlePasteFromClipboard()}
              className="rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 px-4 py-2 text-sm sm:text-xs font-bold text-sky-800 transition cursor-pointer"
            >
              📋 Dán Báo Cáo Dài → Tạo Ảnh
            </button>
          </div>
        </section>
      )}

      {/* KHUNG PHỤ THU GỌN: Dán văn bản cũ để chuyển thành ảnh hoặc xem/copy chữ thuần */}
      <section className="rounded-2xl bg-white ring-1 ring-zinc-950/8 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-zinc-50/70">
          <button
            type="button"
            onClick={() => setShowTextDrawer((v) => !v)}
            className="inline-flex items-center gap-2 text-sm sm:text-xs font-bold text-zinc-700 hover:text-zinc-950 cursor-pointer"
          >
            <span>{showTextDrawer ? '▾' : '▸'}</span>
            <span>📝 Dán văn bản báo cáo dài để tạo ảnh / Xem lại chữ thuần</span>
            {rawText.trim() && (
              <span className="rounded-full bg-zinc-200/80 px-2 py-0.5 text-[10px] font-bold text-zinc-700">
                {parsed.stats.dayCount} ngày
              </span>
            )}
          </button>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handlePasteFromClipboard()}
              className="rounded-lg bg-zinc-900 hover:bg-zinc-800 px-2.5 py-1 text-xs font-bold text-white transition cursor-pointer"
            >
              📋 Dán Nhanh → Tạo Ảnh
            </button>
            {parsed.normalizedPlainText.trim() && (
              <button
                type="button"
                onClick={() => void handleCopyRichText()}
                className="rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-700 transition cursor-pointer"
              >
                {copyStatus === 'text' ? '✓ Đã Copy Chữ' : 'Copy Chữ Thuần'}
              </button>
            )}
          </div>
        </div>

        {showTextDrawer && (
          <div className="border-t border-zinc-950/8 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-zinc-500">
                Dán nội dung báo cáo văn bản dài vào đây — Ảnh Báo Cáo phía trên sẽ tự động cập nhật theo văn bản này.
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleNormalizeInputBox}
                  className="rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-700 transition cursor-pointer"
                >
                  ✨ Căn Khoảng Cách
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeText(SAMPLE_CONTRACT_REPORT_TEXT)}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800 transition cursor-pointer"
                >
                  📝 Nạp Mẫu Văn Bản
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawText('');
                    if (excelSummary && excelSummary.days.length > 0) {
                      setVisualSource('excel');
                    }
                  }}
                  className="rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700 transition cursor-pointer"
                >
                  🗑️ Xóa Văn Bản
                </button>
              </div>
            </div>

            <textarea
              value={rawText}
              onChange={(e) => handleChangeText(e.target.value)}
              rows={12}
              placeholder="Dán đoạn báo cáo kế hoạch nhận lúa theo hợp đồng vào đây..."
              className="w-full rounded-xl border border-zinc-300 bg-zinc-50/70 p-3.5 font-sans text-sm sm:text-xs text-zinc-800 leading-relaxed focus:border-emerald-500 focus:bg-white focus:outline-none resize-y"
            />
          </div>
        )}
      </section>
    </div>
  );
}
