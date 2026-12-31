'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  History,
  RefreshCw,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import {
  downloadContractWorkbookFromUrl,
  formatWorkbookTimestampVi,
} from '@/lib/contract-workbook/client-download';
import ContractWorkbookHistoryPanel from '@/components/ContractWorkbookHistoryPanel';
import { LICH_KCS_OPTIONS } from '@/lib/lich-hop-dong/kcs-options';
import { copyRichZaloToClipboard } from '@/lib/clipboard/richZaloCopy';
import {
  SAMPLE_CONTRACT_REPORT_TEXT,
  parseContractReportText,
} from '@/lib/clipboard/contractPlanReport';
import {
  buildVisualContractReportFromExcel,
  buildVisualContractReportFromText,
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

interface ActiveUploadInfo {
  hasActiveFile: boolean;
  fileName: string | null;
  fileSizeBytes: number | null;
  uploadedAt: string | null;
  uploadedBy: string | null;
  canUpload: boolean;
}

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

  // Secondary expandable drawers (all collapsed by default so report sits at top)
  const [showAdjustPanel, setShowAdjustPanel] = useState<boolean>(false);
  const [showAdvancedPanel, setShowAdvancedPanel] = useState<boolean>(false);
  const [showHistoryPanel, setShowHistoryPanel] = useState<boolean>(false);
  const [showTextDrawer, setShowTextDrawer] = useState<boolean>(false);

  const [copyStatus, setCopyStatus] = useState<'idle' | 'text'>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Excel file state
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const serverUploadInputRef = useRef<HTMLInputElement | null>(null);
  const loadReqIdRef = useRef<number>(0);
  const [excelBuffer, setExcelBuffer] = useState<ArrayBuffer | null>(null);
  const [excelFileName, setExcelFileName] = useState<string>('');
  const [excelFileSourceInfo, setExcelFileSourceInfo] = useState<string>('');
  const [isLocalOrBackupPreview, setIsLocalOrBackupPreview] = useState<boolean>(false);
  const [isLoadingSample, setIsLoadingSample] = useState<boolean>(true);
  const [isDownloadingServerFile, setIsDownloadingServerFile] = useState<boolean>(false);
  const [isUploadingServer, setIsUploadingServer] = useState<boolean>(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState<number>(0);
  const [isDraggingExcel, setIsDraggingExcel] = useState<boolean>(false);
  const [activeUploadInfo, setActiveUploadInfo] = useState<ActiveUploadInfo | null>(null);

  // Report filter state (defaults: report today, receive from tomorrow, check contracts signed yesterday)
  const [reportDate, setReportDate] = useState<string>(todayIso);
  const [fromDate, setFromDate] = useState<string>(tomorrowIso);
  const [newlySignedDate, setNewlySignedDate] = useState<string>(yesterdayIso);
  const [limitBySignDate, setLimitBySignDate] = useState<boolean>(false);
  const [maxSignDate, setMaxSignDate] = useState<string>(yesterdayIso);
  const [kcsFilter, setKcsFilter] = useState<string>('ALL');
  const [autoOffsetExcess, setAutoOffsetExcess] = useState<boolean>(true);
  const [rowAdjustments, setRowAdjustments] = useState<Record<string, ContractRowAdjustment>>({});
  const [adjustDateFilter, setAdjustDateFilter] = useState<string>('ALL');
  const [adjustSearchText, setAdjustSearchText] = useState<string>('');
  const [adjustOnlyHighlighted, setAdjustOnlyHighlighted] = useState<boolean>(false);
  const [excelSummary, setExcelSummary] =
    useState<GeneratedContractExcelReport | null>(null);

  const showTempMessage = useCallback((msg: string) => {
    setErrorMessage(null);
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const applyExcelBuffer = useCallback(
    (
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
        silent?: boolean;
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
          setErrorMessage(null);
          if (!opts?.silent) {
            showTempMessage(
              `Đã nạp "${fileName}" (${result.days.length} ngày kế hoạch, ${result.totalRows} dòng hợp đồng)`
            );
          }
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
            ? `Lỗi đọc file Excel. ${err.message}`
            : 'Không thể đọc file Excel hợp đồng. Hãy kiểm tra đúng mẫu file.'
        );
      }
    },
    [
      reportDate,
      fromDate,
      newlySignedDate,
      limitBySignDate,
      maxSignDate,
      kcsFilter,
      autoOffsetExcess,
      rowAdjustments,
      showTempMessage,
    ]
  );

  const loadSampleWorkbook = useCallback(
    async (silent = false) => {
      const reqId = ++loadReqIdRef.current;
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
        if (reqId !== loadReqIdRef.current) return;
        const rawName = res.headers.get('X-Sample-Filename');
        const rawMtime = res.headers.get('X-Sample-Mtime');
        const fileName = rawName
          ? decodeURIComponent(rawName)
          : 'HỢP ĐỒNG LÚA NĂM 2026.xlsx';
        let sourceLabel = 'Dữ liệu hệ thống';
        if (rawMtime) {
          const mdt = new Date(rawMtime);
          if (!Number.isNaN(mdt.getTime())) {
            sourceLabel = `cập nhật ${mdt.toLocaleTimeString('vi-VN', {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            })} ${mdt.toLocaleDateString('vi-VN')}`;
          }
        }
        setExcelBuffer(buffer);
        setExcelFileName(fileName);
        setExcelFileSourceInfo(sourceLabel);
        setIsLocalOrBackupPreview(false);
        setRowAdjustments({});
        setAdjustDateFilter('ALL');
        setAdjustSearchText('');
        applyExcelBuffer(buffer, fileName, { rowAdjustments: {}, silent });
      } catch (err) {
        if (reqId !== loadReqIdRef.current) return;
        setErrorMessage(
          err instanceof Error
            ? `Không tải được dữ liệu hệ thống. ${err.message}`
            : 'Không tải được file hợp đồng từ hệ thống.'
        );
      } finally {
        if (reqId === loadReqIdRef.current) {
          setIsLoadingSample(false);
        }
      }
    },
    [applyExcelBuffer]
  );

  const didInitialLoadRef = useRef(false);
  useEffect(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore localStorage errors
    }
    if (didInitialLoadRef.current) return;
    didInitialLoadRef.current = true;

    void loadSampleWorkbook(true);

    if (!kcsMode) {
      fetch('/api/bao-cao-hop-dong/upload', { cache: 'no-store' })
        .then(async (res) => {
          const json = await res.json();
          if (res.ok && json.success) {
            setActiveUploadInfo(json.data as ActiveUploadInfo);
          }
        })
        .catch(() => {});
    }
  }, [kcsMode, loadSampleWorkbook]);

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
      });
    }
    if (rawText.trim()) {
      const fromText = buildVisualContractReportFromText(rawText, {
        newlySignedDateIso: newlySignedDate.trim() || undefined,
        kcsLabel: kcsFilter !== 'ALL' ? kcsFilter : undefined,
      });
      return fromText.allDays.length > 0 ? fromText : null;
    }
    return null;
  }, [
    visualSource,
    excelSummary,
    reportDate,
    fromDate,
    newlySignedDate,
    kcsFilter,
    rawText,
  ]);

  const loadSelectedLocalExcelFile = async (file: File) => {
    const reqId = ++loadReqIdRef.current;
    try {
      const buffer = await file.arrayBuffer();
      if (reqId !== loadReqIdRef.current) return;
      setIsLoadingSample(false);
      const modDate = new Date(file.lastModified);
      const timeLabel = Number.isNaN(modDate.getTime())
        ? 'xem thử từ máy'
        : `xem thử từ máy, sửa lúc ${modDate.toLocaleTimeString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          })} ${modDate.toLocaleDateString('vi-VN')}`;
      setExcelBuffer(buffer);
      setExcelFileName(file.name);
      setExcelFileSourceInfo(timeLabel);
      setIsLocalOrBackupPreview(true);
      setRowAdjustments({});
      setAdjustDateFilter('ALL');
      setAdjustSearchText('');
      applyExcelBuffer(buffer, file.name, { rowAdjustments: {} });
    } catch {
      if (reqId !== loadReqIdRef.current) return;
      setErrorMessage(
        'Không đọc được file Excel vừa chọn. Hãy bấm Ctrl + S trong Excel rồi chọn nạp lại.'
      );
    }
  };

  const handleLocalExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await loadSelectedLocalExcelFile(file);
    } finally {
      if (localFileInputRef.current) localFileInputRef.current.value = '';
    }
  };

  const handleServerWorkbookUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const ok = window.confirm(
      `Nạp "${file.name}" làm dữ liệu chính trên hệ thống?\nFile cũ sẽ được lưu vào lịch sử trước khi thay thế.`
    );
    if (!ok) return;

    setIsUploadingServer(true);
    setErrorMessage(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/bao-cao-hop-dong/upload', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Nạp file hệ thống thất bại');
      }
      setActiveUploadInfo(json.data as ActiveUploadInfo);
      setHistoryRefreshKey((k) => k + 1);
      await loadSampleWorkbook(true);
      showTempMessage(`Đã cập nhật dữ liệu hệ thống sang "${file.name}"`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? `Nạp file thất bại. ${err.message}` : 'Nạp file thất bại.'
      );
    } finally {
      setIsUploadingServer(false);
    }
  };

  const handleDownloadSystemWorkbook = async () => {
    setIsDownloadingServerFile(true);
    setErrorMessage(null);
    try {
      const savedName = await downloadContractWorkbookFromUrl(
        '/api/bao-cao-hop-dong/sample?download=1',
        activeUploadInfo?.fileName || excelFileName || 'HỢP ĐỒNG LÚA NĂM 2026.xlsx'
      );
      showTempMessage(`Đã tải file "${savedName}" về máy`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Không tải được file hợp đồng từ hệ thống.'
      );
    } finally {
      setIsDownloadingServerFile(false);
    }
  };

  const handlePreviewBackupWorkbook = useCallback(
    ({
      buffer,
      fileName,
      createdAt,
    }: {
      buffer: ArrayBuffer;
      fileName: string;
      createdAt: string;
    }) => {
      const stamp = formatWorkbookTimestampVi(createdAt);
      setIsLoadingSample(false);
      setExcelBuffer(buffer);
      setExcelFileName(fileName);
      setExcelFileSourceInfo(
        stamp ? `bản sao lưu lúc ${stamp}` : 'bản sao lưu trên hệ thống'
      );
      setIsLocalOrBackupPreview(true);
      setRowAdjustments({});
      setAdjustDateFilter('ALL');
      setAdjustSearchText('');
      applyExcelBuffer(buffer, fileName, { rowAdjustments: {} });
    },
    [applyExcelBuffer]
  );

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
      applyExcelBuffer(excelBuffer, excelFileName, { ...patch, silent: true });
    }
  };

  const applyPresetYesterday = () => {
    updateExcelOption({
      reportDate: yesterdayIso,
      fromDate: todayIso,
      newlySignedDate: twoDaysAgoIso,
      maxSignDate: twoDaysAgoIso,
    });
  };

  const applyPresetToday = () => {
    updateExcelOption({
      reportDate: todayIso,
      fromDate: tomorrowIso,
      newlySignedDate: yesterdayIso,
      maxSignDate: yesterdayIso,
    });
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
        const modified =
          r.manualExcluded ||
          r.manualEarlyKg > 0 ||
          r.excessOffsetKg > 0 ||
          r.isEarlyReceipt;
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
      showTempMessage(
        'Trình duyệt không hỗ trợ đọc bộ nhớ tạm tự động, hãy dán vào ô văn bản bên dưới'
      );
      return;
    }
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        showTempMessage('Bộ nhớ tạm đang trống');
        return;
      }
      handleChangeText(clipText);
      showTempMessage('Đã tạo ảnh báo cáo từ văn bản vừa dán');
    } catch {
      setShowTextDrawer(true);
      showTempMessage('Hãy bấm vào ô văn bản bên dưới và nhấn Ctrl + V');
    }
  };

  const handleCopyRichText = async () => {
    if (!parsed.normalizedPlainText.trim()) return;
    const ok = await copyRichZaloToClipboard(parsed.html, parsed.normalizedPlainText);
    if (ok) {
      setCopyStatus('text');
      window.setTimeout(() => setCopyStatus('idle'), 2500);
      showTempMessage('Đã sao chép văn bản thuần');
    } else {
      showTempMessage('Không thể truy cập bộ nhớ tạm, hãy sao chép trực tiếp trong ô văn bản');
    }
  };

  const handleNormalizeInputBox = () => {
    if (!parsed.normalizedPlainText) return;
    handleChangeText(parsed.normalizedPlainText);
    showTempMessage('Đã căn chỉnh khoảng cách văn bản');
  };

  return (
    <div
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
          void loadSelectedLocalExcelFile(dropped);
        }
      }}
      className={`space-y-4 ${
        isDraggingExcel ? 'rounded-2xl ring-2 ring-emerald-500 ring-offset-4' : ''
      }`}
    >
      {/* Hidden file inputs */}
      <input
        ref={localFileInputRef}
        type="file"
        name="localExcelFile"
        aria-label="Chọn file Excel từ máy để xem thử"
        accept=".xlsx,.xls"
        onChange={(e) => void handleLocalExcelUpload(e)}
        className="hidden"
      />
      <input
        ref={serverUploadInputRef}
        type="file"
        name="serverExcelFile"
        aria-label="Nạp file hợp đồng mới lên hệ thống"
        accept=".xlsx"
        onChange={(e) => void handleServerWorkbookUpload(e)}
        className="hidden"
      />

      {/* THANH CÔNG CỤ GỌN 1 TẦNG PHÍA TRÊN */}
      <section className="mx-auto max-w-5xl rounded-2xl bg-white p-4 shadow-xs ring-1 ring-zinc-950/8 space-y-3">
        {/* Hàng 1: Tiêu đề + Nguồn dữ liệu + Nút file */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-zinc-950/8 pb-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-zinc-950 text-balance">
              {kcsMode ? 'Báo Cáo Hợp Đồng Theo KCS' : 'Báo Cáo Kế Hoạch Nhận Lúa'}
            </h1>
            <p className="mt-0.5 text-base sm:text-sm text-zinc-600 truncate">
              {excelFileName ? (
                <>
                  <span>Dữ liệu: </span>
                  <strong className="font-semibold text-zinc-900">{excelFileName}</strong>
                  {excelFileSourceInfo ? ` (${excelFileSourceInfo})` : ''}
                  {!isLocalOrBackupPreview && activeUploadInfo?.uploadedBy
                    ? ` · ${activeUploadInfo.uploadedBy}`
                    : ''}
                </>
              ) : isLoadingSample ? (
                'Đang tải dữ liệu hợp đồng từ hệ thống...'
              ) : (
                'Chưa có file dữ liệu. Hãy nạp file Excel hoặc dán văn bản báo cáo.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!kcsMode && activeUploadInfo?.canUpload && (
              <button
                type="button"
                onClick={() => serverUploadInputRef.current?.click()}
                disabled={isUploadingServer}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200/80 py-2 pr-3 pl-2 sm:py-1.5 sm:pr-2.5 sm:pl-1.5 text-sm sm:text-xs font-semibold text-zinc-800 ring-1 ring-inset ring-zinc-950/8 cursor-pointer disabled:opacity-50"
              >
                <Upload className="size-4 sm:size-3.5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">
                  {isUploadingServer ? 'Đang nạp...' : 'Cập nhật file hệ thống'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleDownloadSystemWorkbook()}
              disabled={isDownloadingServerFile}
              title="Tải file Excel hợp đồng đang lưu trên hệ thống về máy (.xlsx)"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 py-2 pr-3 pl-2 sm:py-1.5 sm:pr-2.5 sm:pl-1.5 text-sm sm:text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/25 cursor-pointer disabled:opacity-50"
            >
              <Download className="size-4 sm:size-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">
                {isDownloadingServerFile ? 'Đang tải...' : 'Tải file HĐ'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => localFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white hover:bg-zinc-50 py-2 pr-3 pl-2 sm:py-1.5 sm:pr-2.5 sm:pl-1.5 text-sm sm:text-xs font-semibold text-zinc-700 ring-1 ring-inset ring-zinc-950/10 cursor-pointer"
            >
              <FileSpreadsheet className="size-4 sm:size-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">Thử file máy</span>
            </button>

            <button
              type="button"
              onClick={() => void loadSampleWorkbook(false)}
              disabled={isLoadingSample}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white hover:bg-zinc-50 py-2 pr-3 pl-2 sm:py-1.5 sm:pr-2.5 sm:pl-1.5 text-sm sm:text-xs font-semibold text-zinc-700 ring-1 ring-inset ring-zinc-950/10 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`size-4 sm:size-3.5 shrink-0 ${
                  isLoadingSample ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap">
                {isLoadingSample ? 'Đang tải...' : 'Tải lại'}
              </span>
            </button>
          </div>
        </div>

        {/* Hàng 2: Bộ lọc ngày + KCS + Nút ngăn mở rộng */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-2.5">
            {kcsMode && (
              <div>
                <label
                  htmlFor="contract-kcs-filter"
                  className="block text-xs font-medium text-zinc-600 mb-1"
                >
                  KCS
                </label>
                <div className="inline-grid grid-cols-[1fr_--spacing(8)]">
                  <select
                    id="contract-kcs-filter"
                    name="kcsFilter"
                    value={kcsFilter}
                    onChange={(e) => updateExcelOption({ kcsFilter: e.target.value })}
                    className="col-span-full row-start-1 appearance-none rounded-lg bg-zinc-50 py-2 sm:py-1.5 pl-2.5 pr-8 text-base sm:text-xs font-semibold text-zinc-900 ring-1 ring-inset ring-zinc-950/10 focus:bg-white focus:outline-2 focus:-outline-offset-1 focus:outline-emerald-600"
                  >
                    <option value="ALL">Tất cả KCS</option>
                    {LICH_KCS_OPTIONS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                  <svg
                    viewBox="0 0 8 5"
                    width="8"
                    height="5"
                    fill="none"
                    aria-hidden="true"
                    className="pointer-events-none col-start-2 row-start-1 place-self-center text-zinc-500"
                  >
                    <path d="M.5.5 4 4 7.5.5" stroke="currentcolor" />
                  </svg>
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="contract-report-date"
                className="block text-xs font-medium text-zinc-600 mb-1"
              >
                Ngày báo cáo
              </label>
              <input
                id="contract-report-date"
                name="reportDate"
                type="date"
                value={reportDate}
                onChange={(e) => handleReportDateChange(e.target.value)}
                className="rounded-lg bg-zinc-50 px-2.5 py-2 sm:py-1.5 text-base sm:text-xs font-semibold text-zinc-900 ring-1 ring-inset ring-zinc-950/10 focus:bg-white focus:outline-2 focus:-outline-offset-1 focus:outline-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="contract-from-date"
                className="block text-xs font-medium text-zinc-600 mb-1"
              >
                Nhận từ ngày
              </label>
              <input
                id="contract-from-date"
                name="fromDate"
                type="date"
                value={fromDate}
                onChange={(e) => updateExcelOption({ fromDate: e.target.value })}
                className="rounded-lg bg-zinc-50 px-2.5 py-2 sm:py-1.5 text-base sm:text-xs font-semibold text-zinc-900 ring-1 ring-inset ring-zinc-950/10 focus:bg-white focus:outline-2 focus:-outline-offset-1 focus:outline-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="contract-new-sign-date"
                className="block text-xs font-medium text-zinc-600 mb-1"
              >
                HĐ ký mới ngày
              </label>
              <input
                id="contract-new-sign-date"
                name="newlySignedDate"
                type="date"
                value={newlySignedDate}
                onChange={(e) => updateExcelOption({ newlySignedDate: e.target.value })}
                className="rounded-lg bg-zinc-50 px-2.5 py-2 sm:py-1.5 text-base sm:text-xs font-semibold text-zinc-900 ring-1 ring-inset ring-zinc-950/10 focus:bg-white focus:outline-2 focus:-outline-offset-1 focus:outline-emerald-600"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={applyPresetYesterday}
                title={`Báo cáo ngày ${formatIsoToDmy(yesterdayIso)}, nhận từ ${formatIsoToDmy(todayIso)}`}
                className={`rounded-lg px-2.5 py-2 sm:py-1.5 text-sm sm:text-xs font-semibold ring-1 ring-inset cursor-pointer ${
                  reportDate === yesterdayIso
                    ? 'bg-emerald-50 text-emerald-800 ring-emerald-600/30'
                    : 'bg-white text-zinc-700 ring-zinc-950/10 hover:bg-zinc-50'
                }`}
              >
                Lùi 1 ngày
              </button>
              <button
                type="button"
                onClick={applyPresetToday}
                title={`Báo cáo ngày ${formatIsoToDmy(todayIso)}, nhận từ ${formatIsoToDmy(tomorrowIso)}`}
                className={`rounded-lg px-2.5 py-2 sm:py-1.5 text-sm sm:text-xs font-semibold ring-1 ring-inset cursor-pointer ${
                  reportDate === todayIso
                    ? 'bg-emerald-50 text-emerald-800 ring-emerald-600/30'
                    : 'bg-white text-zinc-700 ring-zinc-950/10 hover:bg-zinc-50'
                }`}
              >
                Hôm nay
              </button>
            </div>
          </div>

          {/* Toggle buttons cho các phần nâng cao */}
          <div className="flex flex-wrap items-center gap-1.5">
            {excelSummary && excelSummary.adjustableRows.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAdjustPanel((v) => !v)}
                aria-expanded={showAdjustPanel}
                className={`inline-flex items-center gap-1 rounded-lg py-2 pr-2.5 pl-2 sm:py-1.5 text-sm sm:text-xs font-semibold ring-1 ring-inset cursor-pointer ${
                  showAdjustPanel || activeAdjustmentCount > 0
                    ? 'bg-amber-50 text-amber-900 ring-amber-600/25'
                    : 'bg-zinc-50 text-zinc-700 ring-zinc-950/10 hover:bg-zinc-100'
                }`}
              >
                {showAdjustPanel ? (
                  <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="whitespace-nowrap">
                  Chỉnh nhận sớm
                  {activeAdjustmentCount > 0 ? ` (${activeAdjustmentCount})` : ''}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowHistoryPanel((v) => !v)}
              aria-expanded={showHistoryPanel}
              className={`inline-flex items-center gap-1.5 rounded-lg py-2 pr-2.5 pl-2 sm:py-1.5 text-sm sm:text-xs font-semibold ring-1 ring-inset cursor-pointer ${
                showHistoryPanel
                  ? 'bg-zinc-900 text-white ring-zinc-900'
                  : 'bg-zinc-50 text-zinc-700 ring-zinc-950/10 hover:bg-zinc-100'
              }`}
            >
              <History className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">Lịch sử file</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAdvancedPanel((v) => !v)}
              aria-expanded={showAdvancedPanel}
              className={`inline-flex items-center gap-1.5 rounded-lg py-2 pr-2.5 pl-2 sm:py-1.5 text-sm sm:text-xs font-semibold ring-1 ring-inset cursor-pointer ${
                showAdvancedPanel
                  ? 'bg-zinc-900 text-white ring-zinc-900'
                  : 'bg-zinc-50 text-zinc-700 ring-zinc-950/10 hover:bg-zinc-100'
              }`}
            >
              <SlidersHorizontal className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">Nâng cao</span>
            </button>

            <button
              type="button"
              onClick={() => setShowTextDrawer((v) => !v)}
              aria-expanded={showTextDrawer}
              className={`inline-flex items-center gap-1.5 rounded-lg py-2 pr-2.5 pl-2 sm:py-1.5 text-sm sm:text-xs font-semibold ring-1 ring-inset cursor-pointer ${
                showTextDrawer || visualSource === 'text'
                  ? 'bg-zinc-900 text-white ring-zinc-900'
                  : 'bg-zinc-50 text-zinc-700 ring-zinc-950/10 hover:bg-zinc-100'
              }`}
            >
              <ClipboardPaste className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">Dán văn bản</span>
            </button>
          </div>
        </div>

        {/* Ngăn Lịch sử & Tải lại bản sao lưu file hợp đồng */}
        {showHistoryPanel && (
          <ContractWorkbookHistoryPanel
            activeFile={
              activeUploadInfo?.hasActiveFile
                ? {
                    fileName: activeUploadInfo.fileName,
                    fileSizeBytes: activeUploadInfo.fileSizeBytes,
                    uploadedAt: activeUploadInfo.uploadedAt,
                    uploadedBy: activeUploadInfo.uploadedBy,
                  }
                : excelFileName && !isLocalOrBackupPreview
                  ? { fileName: excelFileName }
                  : null
            }
            refreshKey={historyRefreshKey}
            onPreviewBackup={handlePreviewBackupWorkbook}
            onNotify={showTempMessage}
            onError={(msg) => setErrorMessage(msg)}
          />
        )}

        {/* Ngăn Nâng cao (thu gọn mặc định) */}
        {showAdvancedPanel && (
          <div className="border-t border-zinc-950/8 pt-3 space-y-3">
            <div className="flex flex-wrap items-center gap-4 text-sm sm:text-xs">
              <div className="inline-flex items-center gap-2 font-medium text-zinc-700">
                <input
                  id="limit-by-sign-date"
                  name="limitBySignDate"
                  type="checkbox"
                  checked={limitBySignDate}
                  onChange={(e) => updateExcelOption({ limitBySignDate: e.target.checked })}
                  className="size-4 sm:size-3.5 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-600"
                />
                <label htmlFor="limit-by-sign-date" className="cursor-pointer">
                  Chỉ lấy HĐ ký đến ngày
                </label>
                <input
                  id="max-sign-date"
                  name="maxSignDate"
                  type="date"
                  aria-label="Ngày ký hợp đồng tối đa"
                  value={maxSignDate}
                  disabled={!limitBySignDate}
                  onChange={(e) => updateExcelOption({ maxSignDate: e.target.value })}
                  className="rounded-md bg-zinc-50 px-2 py-1 text-base sm:text-xs font-semibold text-zinc-800 ring-1 ring-inset ring-zinc-950/10 disabled:opacity-45"
                />
              </div>

              <div className="inline-flex items-center gap-2 font-medium text-zinc-700">
                <input
                  id="auto-offset-excess"
                  name="autoOffsetExcess"
                  type="checkbox"
                  checked={autoOffsetExcess}
                  onChange={(e) => updateExcelOption({ autoOffsetExcess: e.target.checked })}
                  className="size-4 sm:size-3.5 rounded border-zinc-300 text-emerald-600 focus:ring-emerald-600"
                />
                <label htmlFor="auto-offset-excess" className="cursor-pointer">
                  Tự cấn trừ lượng nhận dư ngày trước
                </label>
              </div>
            </div>

            {excelSummary &&
              (excelSummary.offsetDetails.length > 0 || earlyExcelRows.length > 0) && (
                <details className="rounded-xl bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950 ring-1 ring-inset ring-amber-600/20">
                  <summary className="cursor-pointer font-semibold select-none">
                    Chi tiết nhận sớm &amp; tự cấn trừ ({excelSummary.offsetDetails.length} dòng
                    trừ dư · {earlyExcelRows.length} dòng nhận sớm trên Excel)
                  </summary>
                  <div className="mt-2 max-h-48 overflow-y-auto space-y-1.5 border-t border-amber-200 pt-2">
                    {excelSummary.offsetDetails.map((d) => (
                      <div
                        key={`off-${d.targetRowIndex}-${d.targetExpectedDateDisplay}`}
                        className="flex flex-wrap items-center gap-x-2 gap-y-0.5"
                      >
                        <span className="rounded bg-amber-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                          Tự trừ dư
                        </span>
                        <span className="font-mono font-semibold">Dòng {d.targetRowIndex}</span>
                        <span>· {d.targetExpectedDateDisplay}</span>
                        <span>· {d.supplier}</span>
                        <span>
                          → Gốc {formatNumberVi(d.rawPlanKg)} kg, trừ{' '}
                          <strong className="text-rose-700">
                            -{formatNumberVi(d.offsetKg)} kg
                          </strong>{' '}
                          còn{' '}
                          <strong className="text-emerald-800">
                            {formatNumberVi(d.remainingAfterOffsetKg)} kg
                          </strong>
                        </span>
                      </div>
                    ))}
                    {earlyExcelRows.map((r) => (
                      <div
                        key={`early-${r.rowIndex}-${r.expectedDate}`}
                        className="flex flex-wrap items-center gap-x-2 gap-y-0.5"
                      >
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-900">
                          Nhận sớm
                        </span>
                        <span className="font-mono font-semibold">Dòng {r.rowIndex}</span>
                        <span>· DK {formatIsoToDmy(r.expectedDate)}</span>
                        {r.deductDate && (
                          <span className="text-emerald-800">
                            (Trừ cọc {formatIsoToDm(r.deductDate)})
                          </span>
                        )}
                        <span>· {r.supplier}</span>
                        <span>
                          → Đã nhận {formatNumberVi(r.actualReceivedKg)} kg, vào báo cáo{' '}
                          <strong className="text-emerald-900">
                            {formatNumberVi(r.planKg)} kg
                          </strong>
                        </span>
                      </div>
                    ))}
                  </div>
                </details>
              )}

            {excelSummary && excelSummary.projectedDetails.length > 0 && (
              <details className="rounded-xl bg-rose-50/70 px-3.5 py-2.5 text-xs text-rose-900 ring-1 ring-inset ring-rose-600/20">
                <summary className="cursor-pointer font-semibold select-none">
                  Chi tiết {excelSummary.projectedDetails.length} dòng Excel đang gắn dự kiến
                </summary>
                <div className="mt-2 max-h-48 overflow-y-auto space-y-1 border-t border-rose-200 pt-2">
                  {excelSummary.projectedDetails.map((d) => (
                    <div
                      key={`${d.rowIndex}-${d.expectedDateDisplay}`}
                      className="flex flex-wrap items-center gap-x-2 gap-y-0.5"
                    >
                      <span className="font-mono font-semibold">Dòng {d.rowIndex}</span>
                      <span>· {d.expectedDateDisplay}</span>
                      <span>· {d.supplier}</span>
                      <span>
                        · {d.riceLabel} ({formatNumberVi(d.planKg)} kg)
                      </span>
                      <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200">
                        {d.sourceCells.join(' | ')}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}

        {/* Ngăn Chỉnh nhận sớm / bỏ dòng (thu gọn mặc định) */}
        {showAdjustPanel && excelSummary && excelSummary.adjustableRows.length > 0 && (
          <div className="border-t border-zinc-950/8 pt-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  id="adjust-date-filter"
                  name="adjustDateFilter"
                  value={adjustDateFilter}
                  onChange={(e) => setAdjustDateFilter(e.target.value)}
                  aria-label="Lọc bảng điều chỉnh theo ngày dự kiến"
                  className="rounded-lg bg-zinc-50 px-2.5 py-1.5 text-base sm:text-xs font-semibold text-zinc-800 ring-1 ring-inset ring-zinc-950/10"
                >
                  <option value="ALL">
                    Tất cả ngày ({adjustableDateOptions.length} ngày)
                  </option>
                  {adjustableDateOptions.map((d) => (
                    <option key={d} value={d}>
                      Ngày {formatIsoToDmy(d)}
                    </option>
                  ))}
                </select>

                <input
                  id="adjust-search"
                  name="adjustSearch"
                  type="search"
                  value={adjustSearchText}
                  onChange={(e) => setAdjustSearchText(e.target.value)}
                  placeholder="Tìm NCC, số HĐ, loại lúa..."
                  aria-label="Tìm nhà cung cấp hoặc số hợp đồng"
                  className="w-56 rounded-lg bg-zinc-50 px-3 py-1.5 text-base sm:text-xs font-medium text-zinc-800 ring-1 ring-inset ring-zinc-950/10 focus:bg-white focus:outline-2 focus:-outline-offset-1 focus:outline-emerald-600"
                />

                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700">
                  <input
                    id="adjust-only-highlighted"
                    name="adjustOnlyHighlighted"
                    type="checkbox"
                    checked={adjustOnlyHighlighted}
                    onChange={(e) => setAdjustOnlyHighlighted(e.target.checked)}
                    className="size-4 sm:size-3.5 rounded border-zinc-300 text-emerald-600"
                  />
                  <label htmlFor="adjust-only-highlighted" className="cursor-pointer">
                    Chỉ hiện dòng nhận sớm / cấn trừ / đang chỉnh
                  </label>
                </div>
              </div>

              {activeAdjustmentCount > 0 && (
                <button
                  type="button"
                  onClick={() => updateExcelOption({ rowAdjustments: {} })}
                  className="rounded-lg bg-rose-50 hover:bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20 cursor-pointer"
                >
                  Đặt lại mặc định Excel
                </button>
              )}
            </div>

            <div className="max-h-80 overflow-auto rounded-xl ring-1 ring-zinc-950/10 bg-white">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-zinc-100 text-zinc-700 border-b border-zinc-950/8">
                  <tr>
                    <th className="whitespace-nowrap px-2.5 py-2 font-semibold">Ngày DK</th>
                    <th className="whitespace-nowrap px-2.5 py-2 font-semibold">
                      Nhà cung cấp / HĐ
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2 font-semibold">Loại lúa</th>
                    <th className="whitespace-nowrap px-2.5 py-2 text-right font-semibold">
                      Từ Excel (kg)
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2 text-right font-semibold">
                      Nhận sớm thêm (kg)
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2 text-center font-semibold">
                      Bỏ dòng
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-2 text-right font-semibold">
                      Vào báo cáo
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-950/6 tabular-nums">
                  {filteredAdjustableRows.map((row) => {
                    const isZeroed = row.planKg === 0;
                    const isModified = row.manualExcluded || row.manualEarlyKg > 0;
                    return (
                      <tr
                        key={`${row.rowIndex}-${row.expectedDate}`}
                        className={
                          row.manualExcluded
                            ? 'bg-rose-50/50 text-zinc-400'
                            : isModified
                              ? 'bg-emerald-50/40'
                              : row.excessOffsetKg > 0 || row.isEarlyReceipt
                                ? 'bg-amber-50/35'
                                : ''
                        }
                      >
                        <td className="whitespace-nowrap px-2.5 py-2 font-mono font-semibold text-zinc-800">
                          {formatIsoToDmy(row.expectedDate)}
                          {row.deductDate && (
                            <div className="text-[10px] text-emerald-700">
                              TC: {formatIsoToDm(row.deductDate)}
                            </div>
                          )}
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="font-semibold text-zinc-900">
                            {row.supplier}{' '}
                            <span className="font-normal text-zinc-500">
                              (D{row.rowIndex}
                              {row.contractNo ? ` · ${row.contractNo}` : ''})
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {row.isEarlyReceipt && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                Nhận sớm Excel: {formatNumberVi(row.actualReceivedKg)} kg
                              </span>
                            )}
                            {row.excessOffsetKg > 0 && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                Tự trừ dư: -{formatNumberVi(row.excessOffsetKg)} kg
                              </span>
                            )}
                            {row.isProjected && (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                dự kiến
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 text-zinc-700">
                          {row.paddyCategory} {row.riceType}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 text-right font-mono text-zinc-700">
                          <div>{formatNumberVi(row.rawPlanKg)}</div>
                          {row.excessOffsetKg > 0 && (
                            <div className="text-[10px] text-amber-800">
                              còn{' '}
                              {formatNumberVi(
                                Math.round(
                                  Math.max(0, row.rawPlanKg - row.excessOffsetKg) / 1000
                                ) * 1000
                              )}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 text-right">
                          <input
                            type="number"
                            name={`early_${row.rowIndex}_${row.expectedDate}`}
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
                            className="w-24 rounded-md bg-white px-2 py-1 text-right font-mono text-xs font-semibold text-zinc-800 ring-1 ring-inset ring-zinc-950/15 disabled:bg-zinc-100 disabled:opacity-50"
                          />
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-2 text-center">
                          <input
                            type="checkbox"
                            name={`exclude_${row.rowIndex}_${row.expectedDate}`}
                            checked={row.manualExcluded}
                            onChange={(e) =>
                              applyRowAdjustmentPatch(row, { excluded: e.target.checked })
                            }
                            title="Tích nếu ngày này đã nhận đủ ở ngày trước"
                            aria-label={`Bỏ dòng ${row.supplier} ngày ${formatIsoToDmy(row.expectedDate)}`}
                            className="size-4 rounded border-zinc-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                          />
                        </td>
                        <td
                          className={`whitespace-nowrap px-2.5 py-2 text-right font-mono font-semibold ${
                            isZeroed
                              ? 'text-rose-600 line-through'
                              : isModified || row.excessOffsetKg > 0
                                ? 'text-amber-800'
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
                      <td colSpan={7} className="py-6 text-center text-zinc-400">
                        Không có dòng nào khớp bộ lọc.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Ngăn Dán văn bản / Xem lại chữ thuần (thu gọn mặc định) */}
        {showTextDrawer && (
          <div className="border-t border-zinc-950/8 pt-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-zinc-600">
                Dán văn bản báo cáo dài vào đây để chuyển sang ảnh rút gọn, hoặc sao chép lại chữ thuần.
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handlePasteFromClipboard()}
                  className="rounded-lg bg-zinc-900 hover:bg-zinc-800 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                >
                  Dán từ bộ nhớ tạm
                </button>
                {parsed.normalizedPlainText.trim() && (
                  <button
                    type="button"
                    onClick={() => void handleCopyRichText()}
                    className="rounded-lg bg-white hover:bg-zinc-50 px-2.5 py-1 text-xs font-semibold text-zinc-700 ring-1 ring-inset ring-zinc-950/10 cursor-pointer"
                  >
                    {copyStatus === 'text' ? 'Đã Copy Chữ' : 'Copy Chữ Thuần'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleNormalizeInputBox}
                  className="rounded-lg bg-zinc-50 hover:bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-700 ring-1 ring-inset ring-zinc-950/10 cursor-pointer"
                >
                  Căn khoảng cách
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeText(SAMPLE_CONTRACT_REPORT_TEXT)}
                  className="rounded-lg bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/20 cursor-pointer"
                >
                  Nạp mẫu chữ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawText('');
                    if (excelSummary && excelSummary.days.length > 0) {
                      setVisualSource('excel');
                    }
                  }}
                  className="rounded-lg bg-rose-50 hover:bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20 cursor-pointer"
                >
                  Xóa văn bản
                </button>
              </div>
            </div>

            <label htmlFor="contract-raw-text" className="sr-only">
              Nội dung văn bản báo cáo hợp đồng
            </label>
            <textarea
              id="contract-raw-text"
              name="rawText"
              value={rawText}
              onChange={(e) => handleChangeText(e.target.value)}
              rows={10}
              placeholder="Dán đoạn báo cáo kế hoạch nhận lúa theo hợp đồng vào đây..."
              className="w-full rounded-xl bg-zinc-50 p-3.5 text-base sm:text-xs text-zinc-800 leading-6 ring-1 ring-inset ring-zinc-950/10 focus:bg-white focus:outline-2 focus:-outline-offset-1 focus:outline-emerald-600 resize-y"
            />
          </div>
        )}
      </section>

      {/* Thông báo trạng thái / lỗi */}
      {statusMessage && (
        <div className="mx-auto max-w-5xl rounded-xl bg-emerald-50 px-4 py-2.5 text-sm sm:text-xs font-semibold text-emerald-900 ring-1 ring-inset ring-emerald-600/20">
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div className="mx-auto max-w-5xl rounded-xl bg-rose-50 px-4 py-2.5 text-sm sm:text-xs font-semibold text-rose-800 ring-1 ring-inset ring-rose-600/20">
          {errorMessage}
        </div>
      )}

      {/* BÁO CÁO CHÍNH NẰM NGAY ĐẦU MÀN HÌNH */}
      {visualReport ? (
        <ContractVisualBoard
          report={visualReport}
          onNotify={showTempMessage}
          onError={(msg) => setErrorMessage(msg)}
        />
      ) : isLoadingSample ? (
        <section className="mx-auto max-w-5xl rounded-2xl bg-white p-10 text-center ring-1 ring-zinc-950/8 space-y-2">
          <div className="mx-auto size-7 animate-spin rounded-full border-2 border-zinc-200 border-t-emerald-700" />
          <p className="text-sm font-medium text-zinc-600">
            Đang tổng hợp kế hoạch nhận lúa từ dữ liệu hợp đồng...
          </p>
        </section>
      ) : (
        <section className="mx-auto max-w-5xl rounded-2xl border border-dashed border-zinc-300 bg-white p-8 sm:p-10 text-center space-y-4">
          <div className="mx-auto max-w-md space-y-1.5">
            <h2 className="text-base font-semibold text-zinc-950">
              Chưa có dữ liệu kế hoạch nhận lúa
            </h2>
            <p className="text-sm text-zinc-600">
              Hãy tải lại dữ liệu hệ thống, chọn file Excel trên máy, hoặc dán báo cáo văn bản để tạo bảng rút gọn.
            </p>
            {rawText.trim() && (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20">
                Chưa nhận diện được các ngày kế hoạch từ đoạn văn bản hiện tại (mỗi ngày cần dạng &quot;1. Kế hoạch nhận lúa THỨ ... ngày DD/MM/YYYY là ... kg&quot;).
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void loadSampleWorkbook(false)}
              className="rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 text-sm sm:text-xs font-semibold text-white cursor-pointer"
            >
              Tải dữ liệu hệ thống
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadSystemWorkbook()}
              disabled={isDownloadingServerFile}
              title="Tải file Excel hợp đồng đang lưu trên hệ thống về máy (.xlsx)"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 py-2 pr-3 pl-2 sm:py-1.5 sm:pr-2.5 sm:pl-1.5 text-sm sm:text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/25 cursor-pointer disabled:opacity-50"
            >
              <Download className="size-4 sm:size-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">
                {isDownloadingServerFile ? 'Đang tải...' : 'Tải file HĐ'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => localFileInputRef.current?.click()}
              className="rounded-lg bg-zinc-100 hover:bg-zinc-200 px-3.5 py-2 text-sm sm:text-xs font-semibold text-zinc-800 cursor-pointer"
            >
              Chọn file Excel máy
            </button>
            <button
              type="button"
              onClick={() => void handlePasteFromClipboard()}
              className="rounded-lg bg-white hover:bg-zinc-50 px-3.5 py-2 text-sm sm:text-xs font-semibold text-zinc-700 ring-1 ring-inset ring-zinc-950/10 cursor-pointer"
            >
              Dán văn bản báo cáo
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
