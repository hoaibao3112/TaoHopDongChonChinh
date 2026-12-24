'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildDailyHuskExportReport,
  buildStandaloneHuskReportHtml,
  formatDateDDMMYYYY,
  formatViNumber,
  getAvailableHuskReportDates,
  getYesterdayIsoVN,
  HuskShipmentRow,
  pad2,
  parseXuatTrauCtyFromBuffer,
} from '@/lib/nhap-trau/dailyExportReport';
import {
  copyRichZaloToClipboard,
  copyStyledLinesAsImage,
} from '@/lib/clipboard/richZaloCopy';

const STORAGE_KEY = 'bao_cao_xuat_trau_rows_v1';
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

interface CachedHuskPayload {
  fileName: string;
  sourceLabel: string;
  loadedAt: string;
  rows: HuskShipmentRow[];
}

export default function BaoCaoXuatTrauView() {
  const defaultYesterdayIso = useMemo(() => getYesterdayIsoVN(), []);

  const [rows, setRows] = useState<HuskShipmentRow[]>([]);
  const [reportDateIso, setReportDateIso] = useState<string>(defaultYesterdayIso);
  const [fileName, setFileName] = useState<string>('');
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [isHydrated, setIsHydrated] = useState<boolean>(false);
  const [isLoadingFile, setIsLoadingFile] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'html' | 'image'>('idle');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showStatus = useCallback((msg: string) => {
    setErrorMsg(null);
    setStatusMsg(msg);
  }, []);

  const saveRowsToCache = useCallback(
    (nextRows: HuskShipmentRow[], nextFileName: string, nextLabel: string) => {
      try {
        const payload: CachedHuskPayload = {
          fileName: nextFileName,
          sourceLabel: nextLabel,
          loadedAt: new Date().toISOString(),
          rows: nextRows,
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Bỏ qua nếu localStorage đầy hoặc bị tắt
      }
    },
    []
  );

  const applyWorkbookBuffer = useCallback(
    (
      buffer: ArrayBuffer,
      nextFileName: string,
      nextLabel: string,
      options?: { silentSuccess?: boolean }
    ) => {
      const { sheetName, rows: parsedRows } = parseXuatTrauCtyFromBuffer(buffer);
      if (parsedRows.length === 0) {
        throw new Error(
          `Sheet "${sheetName}" không có dòng xuất trấu hợp lệ nào (kiểm tra cột Ngày Tháng và Xuất Xe/Ghe).`
        );
      }

      setRows(parsedRows);
      setFileName(nextFileName);
      setSourceLabel(nextLabel);
      saveRowsToCache(parsedRows, nextFileName, nextLabel);

      const dates = getAvailableHuskReportDates(parsedRows);
      const yIso = getYesterdayIsoVN();
      if (dates.includes(yIso)) {
        setReportDateIso(yIso);
      } else if (dates.length > 0) {
        setReportDateIso((prev) => (dates.includes(prev) ? prev : dates[0]));
      }

      if (!options?.silentSuccess) {
        showStatus(
          `Đã tổng hợp "${nextFileName}" (sheet "${sheetName}", ${parsedRows.length.toLocaleString('vi-VN')} chuyến).`
        );
      }
    },
    [saveRowsToCache, showStatus]
  );

  const loadSampleFromServer = useCallback(
    async (options?: { silent404?: boolean }) => {
      setIsLoadingFile(true);
      setErrorMsg(null);
      try {
        const res = await fetch(`/api/bao-cao-xuat-trau/sample?t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (!res.ok) {
          if (res.status === 404 && options?.silent404) {
            return;
          }
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error || `HTTP ${res.status}`);
        }

        const buffer = await res.arrayBuffer();
        const rawName = res.headers.get('X-Sample-Filename');
        const rawMtime = res.headers.get('X-Sample-Mtime');
        const decodedName = rawName
          ? decodeURIComponent(rawName)
          : '01. FILE BAO CAO TRAU.xlsx';
        let label = 'File hệ thống';
        if (rawMtime) {
          const dt = new Date(rawMtime);
          if (!Number.isNaN(dt.getTime())) {
            label = `File hệ thống · cập nhật ${dt.toLocaleTimeString('vi-VN', { hour12: false })} ${dt.toLocaleDateString('vi-VN')}`;
          }
        }

        applyWorkbookBuffer(buffer, decodedName, label, {
          silentSuccess: Boolean(options?.silent404),
        });
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Không thể nạp file báo cáo trấu từ hệ thống.'
        );
      } finally {
        setIsLoadingFile(false);
      }
    },
    [applyWorkbookBuffer]
  );

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      let loadedCache = false;
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<CachedHuskPayload>;
          if (Array.isArray(parsed.rows) && parsed.rows.length > 0) {
            setRows(parsed.rows);
            setFileName(parsed.fileName || '01. FILE BAO CAO TRAU.xlsx');
            setSourceLabel(parsed.sourceLabel || 'Dữ liệu đã nạp gần nhất');
            loadedCache = true;
          }
        }
      } catch {
        // ignore broken cache
      }
      setIsHydrated(true);

      if (!loadedCache) {
        void loadSampleFromServer({ silent404: true });
      }
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [loadSampleFromServer]);

  const handleSelectedFile = async (file: File) => {
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      setErrorMsg('Vui lòng chọn đúng file Excel định dạng .xlsx hoặc .xls.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg('File vượt quá giới hạn 50MB.');
      return;
    }

    setIsLoadingFile(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const buffer = await file.arrayBuffer();
      const mod = new Date(file.lastModified);
      const label = Number.isNaN(mod.getTime())
        ? 'File từ máy tính'
        : `File từ máy tính · lưu lúc ${mod.toLocaleTimeString('vi-VN', { hour12: false })} ${mod.toLocaleDateString('vi-VN')}`;
      applyWorkbookBuffer(buffer, file.name, label);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Không đọc được file Excel vừa chọn. Hãy bấm Ctrl+S lưu file trong Excel rồi chọn lại.'
      );
    } finally {
      setIsLoadingFile(false);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await handleSelectedFile(file);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const availableDates = useMemo(() => getAvailableHuskReportDates(rows), [rows]);

  const report = useMemo(
    () => buildDailyHuskExportReport(rows, reportDateIso),
    [rows, reportDateIso]
  );

  const hasShipmentsForDate = report.totalKg > 0;
  const latestAvailableDate = availableDates[0] || '';

  const handleCopyRichHtml = async () => {
    const ok = await copyRichZaloToClipboard(report.html, report.plainText);
    if (ok) {
      setCopyStatus('html');
      showStatus('Đã sao chép báo cáo HTML giữ màu! Dán (Ctrl + V) vào Zalo PC.');
      window.setTimeout(() => setCopyStatus('idle'), 2500);
    } else {
      setErrorMsg(
        'Không thể truy cập Clipboard tự động, anh vui lòng bôi đen khung báo cáo rồi bấm Ctrl + C.'
      );
    }
  };

  const handleCopyImage = async () => {
    const ok = await copyStyledLinesAsImage(report.styledLines);
    if (ok) {
      setCopyStatus('image');
      showStatus('Đã sao chép ẢNH báo cáo có màu 100%! Dán (Ctrl + V) vào Zalo.');
      window.setTimeout(() => setCopyStatus('idle'), 2500);
    } else {
      setErrorMsg(
        'Trình duyệt không hỗ trợ copy ảnh vào Clipboard — anh dùng nút Copy Zalo (HTML) hoặc Tải File .HTML.'
      );
    }
  };

  const handleDownloadHtmlFile = () => {
    const htmlDoc = buildStandaloneHuskReportHtml(report);
    const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeDate = report.dateDisplay.replace(/\//g, '-');
    a.href = url;
    a.download = `Bao_Cao_Xuat_Trau_${safeDate}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showStatus(`Đã tải file Bao_Cao_Xuat_Trau_${safeDate}.html về máy.`);
  };

  if (!isHydrated) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-slate-500">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-teal-200 border-t-teal-600 mb-3" />
        <p className="text-sm font-semibold">Đang khởi tạo Báo Cáo Xuất Trấu Ngày...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Nạp File */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const dropped = Array.from(e.dataTransfer.files || []).find((f) =>
            /\.(xlsx|xls)$/i.test(f.name)
          );
          if (dropped) {
            void handleSelectedFile(dropped);
          } else {
            setErrorMsg('Vui lòng thả đúng file Excel (.xlsx hoặc .xls).');
          }
        }}
        className={`rounded-3xl border p-6 text-white shadow-xl transition-all ${
          isDragging
            ? 'border-teal-300 bg-gradient-to-r from-teal-600 via-cyan-600 to-emerald-600 ring-4 ring-teal-300/50'
            : 'border-teal-200 bg-gradient-to-r from-teal-700 via-cyan-700 to-emerald-700'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20 text-lg">
                🚛
              </span>
              <span className="rounded-full bg-white/20 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-teal-50 ring-1 ring-white/30">
                Tổng hợp từ sheet Xuat Trấu Cty
              </span>
            </div>
            <h1 className="mt-2.5 text-xl sm:text-2xl font-black tracking-tight text-white">
              Báo Cáo Xuất Trấu Hằng Ngày (HTML)
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-teal-50/90 max-w-2xl">
              Kéo-thả hoặc chọn file Excel xuất trấu công ty mỗi sáng để tự động tổng hợp báo cáo ngày hôm trước chuẩn màu Zalo PC.
            </p>
            {fileName && (
              <div className="mt-2.5 inline-flex flex-wrap items-center gap-2 rounded-xl bg-white/15 px-3 py-1.5 text-[11px] font-medium text-teal-50 border border-white/25">
                <span className="font-bold text-white">📎 {fileName}</span>
                {sourceLabel && <span className="text-teal-100/90">• {sourceLabel}</span>}
                <span>• {rows.length.toLocaleString('vi-VN')} chuyến</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              name="huskReportExcelFile"
              aria-label="Chọn file Excel xuất trấu (.xlsx hoặc .xls)"
              accept=".xlsx,.xls"
              onChange={(e) => void handleFileInputChange(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isLoadingFile}
              className="rounded-xl bg-white hover:bg-teal-50 px-4 py-2.5 text-xs font-black text-teal-800 shadow-md disabled:opacity-50 transition cursor-pointer flex items-center gap-1.5 active:scale-95"
            >
              <span>{isLoadingFile ? '⏳' : '📤'}</span>
              <span>{isLoadingFile ? 'Đang đọc file...' : 'Chọn / Thả File Xuất Trấu (.xlsx)'}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadSampleFromServer()}
              disabled={isLoadingFile}
              className="rounded-xl border border-white/30 bg-white/10 hover:bg-white/20 px-3.5 py-2.5 text-xs font-bold text-white disabled:opacity-50 transition cursor-pointer"
            >
              📄 Nạp File Hệ Thống
            </button>
          </div>
        </div>
      </section>

      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800 shadow-2xs"
        >
          ✅ {statusMsg}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800 shadow-2xs"
        >
          ⚠️ {errorMsg}
        </div>
      )}

      {report.warnings.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 shadow-2xs space-y-1">
          {report.warnings.map((w, idx) => (
            <div key={idx}>⚠️ {w}</div>
          ))}
        </div>
      )}

      {/* Thanh chọn ngày báo cáo */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50/55 p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <label
            htmlFor="husk-report-date"
            className="text-xs font-bold text-teal-950 whitespace-nowrap"
          >
            📅 Ngày xuất trấu báo cáo:
          </label>
          <input
            id="husk-report-date"
            name="reportDate"
            type="date"
            value={reportDateIso}
            onChange={(e) => e.target.value && setReportDateIso(e.target.value)}
            className="rounded-xl border border-teal-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 max-sm:text-base focus:border-teal-500 focus:outline-none"
          />

          {availableDates.length > 0 && (
            <select
              name="quickReportDate"
              aria-label="Chọn nhanh ngày có dữ liệu trong file"
              value={availableDates.includes(reportDateIso) ? reportDateIso : ''}
              onChange={(e) => e.target.value && setReportDateIso(e.target.value)}
              className="rounded-xl border border-teal-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 max-sm:text-base focus:border-teal-500 focus:outline-none"
            >
              <option value="">-- Chọn ngày có trong file --</option>
              {availableDates.slice(0, 60).map((d) => (
                <option key={d} value={d}>
                  Ngày {formatDateDDMMYYYY(d)}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setReportDateIso(getYesterdayIsoVN())}
            className="rounded-xl border border-teal-300 bg-white px-3 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-100/70 transition cursor-pointer"
          >
            ⏪ Lùi 1 ngày ({formatDateDDMMYYYY(defaultYesterdayIso)})
          </button>
        </div>

        <div className="text-xs font-semibold text-slate-600">
          {rows.length > 0
            ? `${availableDates.length} ngày có dữ liệu trong file`
            : 'Chưa nạp dữ liệu Excel'}
        </div>
      </section>

      {/* Thông báo khi file chưa nạp hoặc ngày đang chọn chưa có chuyến */}
      {rows.length === 0 ? (
        <section className="rounded-3xl border-2 border-dashed border-slate-300 bg-white p-10 text-center space-y-3">
          <div className="text-4xl">📊</div>
          <h2 className="text-base font-black text-slate-800">
            Chưa có dữ liệu từ file Excel xuất trấu
          </h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Bấm nút <strong>Chọn / Thả File Xuất Trấu (.xlsx)</strong> ở phía trên để chọn file{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">
              01. FILE BAO CAO TRAU.xlsx
            </code>{' '}
            sau khi anh nhập liệu xong.
          </p>
        </section>
      ) : (
        <>
          {!hasShipmentsForDate && latestAvailableDate && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <span>
                ℹ️ Ngày <strong>{report.dateDisplay}</strong> chưa có chuyến xuất trấu nào trong file đã nạp.
              </span>
              <button
                type="button"
                onClick={() => setReportDateIso(latestAvailableDate)}
                className="rounded-xl bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-xs font-bold text-white transition cursor-pointer"
              >
                Xem ngày gần nhất ({formatDateDDMMYYYY(latestAvailableDate)})
              </button>
            </div>
          )}

          {/* 4 Thẻ KPI Tóm Tắt (Tổng lượng, Xuất HĐ, Xuất Cơ sở, Xuất Ngoài HĐ) */}
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4 shadow-2xs">
              <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                Tổng Lượng Ngày {report.dateDisplay}
              </span>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="text-2xl font-black text-emerald-700 font-mono tabular-nums">
                  {formatViNumber(report.totalKg)}
                </span>
                <span className="text-xs font-bold text-emerald-700">kg</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-600 font-medium">
                {pad2(report.xeCount)} xe • {pad2(report.gheCount)} ghe • {report.customerBreakdown.length} đầu mối
              </div>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-2xs">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                Xuất Hợp Đồng (HĐ)
              </span>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="text-2xl font-black text-emerald-700 font-mono tabular-nums">
                  {formatViNumber(report.hdKg)}
                </span>
                <span className="text-xs font-bold text-emerald-700">kg</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-600 font-medium">
                XNK: {formatViNumber(report.hdXnkKg)} kg • NSX: {formatViNumber(report.hdNsxKg)} kg
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                Xuất Cơ Sở
              </span>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="text-2xl font-black text-slate-900 font-mono tabular-nums">
                  {formatViNumber(report.csKg)}
                </span>
                <span className="text-xs font-bold text-slate-700">kg</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-600 font-medium">
                {pad2(report.csXeCount)} xe • {pad2(report.csGheCount)} ghe • {report.csCustomerCount} đầu mối
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/65 p-4 shadow-2xs">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                Xuất Ngoài HĐ
              </span>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span
                  className={`text-2xl font-black font-mono tabular-nums ${
                    report.outsideHdKg > 0 ? 'text-amber-700' : 'text-slate-700'
                  }`}
                >
                  {formatViNumber(report.outsideHdKg)}
                </span>
                <span className="text-xs font-bold text-amber-800">kg</span>
              </div>
              <div className="mt-1 text-[11px] text-amber-900/80 font-medium">
                {report.outsideHdKg > 0
                  ? `${pad2(report.outsideXeCount)} xe • ${pad2(report.outsideGheCount)} ghe • ${report.outsideCustomerCount} đầu mối`
                  : '00 xe • 00 ghe • Không phát sinh'}
              </div>
            </div>
          </section>

          {/* Khung Giao Diện Báo Cáo HTML (Kiểu bong bóng Zalo PC) */}
          <section className="rounded-3xl border-2 border-blue-300 bg-gradient-to-br from-blue-50/70 via-white to-slate-50 p-5 sm:p-6 shadow-md space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-200/80 pb-3.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white text-base shadow-2xs">
                  💬
                </span>
                <div>
                  <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
                    Giao Diện Báo Cáo HTML (Chuẩn Mẫu Zalo)
                  </h2>
                  <p className="text-[11px] text-slate-600">
                    Bấm <strong>Copy Zalo</strong> để dán giữ màu chữ, hoặc <strong>Copy Ảnh PNG</strong> /{' '}
                    <strong>Tải File .HTML</strong>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyRichHtml()}
                  className={`rounded-xl px-4 py-2 text-xs font-black shadow-sm transition-all flex items-center gap-1.5 cursor-pointer ${
                    copyStatus === 'html'
                      ? 'bg-emerald-600 text-white ring-2 ring-emerald-400'
                      : 'bg-blue-700 hover:bg-blue-800 text-white active:scale-95'
                  }`}
                >
                  <span>{copyStatus === 'html' ? '✓' : '📋'}</span>
                  <span>{copyStatus === 'html' ? 'Đã Copy Zalo!' : 'Copy Zalo (Giữ Màu)'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyImage()}
                  className={`rounded-xl px-4 py-2 text-xs font-black shadow-sm transition-all flex items-center gap-1.5 cursor-pointer ${
                    copyStatus === 'image'
                      ? 'bg-emerald-600 text-white ring-2 ring-emerald-400'
                      : 'bg-indigo-700 hover:bg-indigo-800 text-white active:scale-95'
                  }`}
                >
                  <span>{copyStatus === 'image' ? '✓' : '🖼️'}</span>
                  <span>{copyStatus === 'image' ? 'Đã Copy Ảnh!' : 'Copy Ảnh PNG'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadHtmlFile}
                  className="rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3.5 py-2 text-xs font-bold text-slate-800 shadow-2xs transition cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  <span>💾</span>
                  <span>Tải File .HTML</span>
                </button>
              </div>
            </div>

            {/* Bong bóng Zalo nền #eef5ff */}
            <div className="rounded-2xl border border-blue-200 bg-[#eef5ff] p-4 sm:p-6 shadow-inner">
              <div
                className="mx-auto max-w-xl rounded-2xl border border-[#d5e3f8] bg-white p-5 sm:p-6 text-sm leading-relaxed shadow-sm select-all"
                dangerouslySetInnerHTML={{ __html: report.html }}
              />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
