'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScannedBangKeData, ScannedBangKeRow } from '@/lib/bang-ke/audit';
import { formatNumberVi, parseViInteger } from '@/lib/bang-ke/calculator';
import { compressImageForOcr } from '@/lib/dang-tai/compressImage';
import { CustomerAlias, MasterCustomer } from '@/lib/dang-tai/customers';
import {
  buildReconcileReportWorkbookBuffer,
  FreshRiceReconcileRow,
  parseFreshRiceSheetForReconcile,
  reconcileBangKeBatchWithFreshRice,
  ReconciledVoucherResult,
  ReconcileIssue,
  ReconcileVoucherInput,
  VoucherReconcileStatus,
} from '@/lib/rice-audit/bang-ke-reconcile';

type VoucherQueueStatus = 'scanning' | 'ready' | 'error';

interface QueuedVoucherItem {
  id: string;
  file: File;
  fileName: string;
  previewUrl: string;
  queueStatus: VoucherQueueStatus;
  scanError?: string;
  data?: ScannedBangKeData;
  normalizedSellerName?: string;
}

type StatusFilterOption = 'all' | 'issues_only' | VoucherReconcileStatus;

const STATUS_BADGE_MAP: Record<
  VoucherReconcileStatus,
  { label: string; badgeClass: string; borderAccent: string }
> = {
  ok: {
    label: 'Khớp chuẩn 100%',
    badgeClass: 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-600/20',
    borderAccent: 'border-emerald-200',
  },
  missing_columns: {
    label: 'Thiếu cột chưa điền',
    badgeClass: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20',
    borderAccent: 'border-amber-300',
  },
  mismatch: {
    label: 'Lệch số liệu / Thiếu xe',
    badgeClass: 'bg-rose-50 text-rose-800 ring-1 ring-inset ring-rose-600/20',
    borderAccent: 'border-rose-300',
  },
  missing_in_excel: {
    label: 'Chưa nhập vào Excel',
    badgeClass: 'bg-rose-100 text-rose-900 ring-1 ring-inset ring-rose-600/30',
    borderAccent: 'border-rose-400',
  },
  bang_ke_error: {
    label: 'Sai tính tiền Bảng Kê',
    badgeClass: 'bg-rose-100 text-rose-900 ring-1 ring-inset ring-rose-600/30',
    borderAccent: 'border-rose-400',
  },
};

const ISSUE_PILL_STYLE: Record<ReconcileIssue['severity'], string> = {
  error: 'bg-rose-50 text-rose-900 border-rose-200',
  warning: 'bg-amber-50 text-amber-900 border-amber-200',
  info: 'bg-sky-50 text-sky-900 border-sky-200',
};

const SCAN_CONCURRENCY = 3;

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `bk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function BangKeExcelReconcileView() {
  // Excel File Lúa Tươi state
  const [excelFileName, setExcelFileName] = useState<string>('');
  const [excelSheetName, setExcelSheetName] = useState<string>('');
  const [excelRows, setExcelRows] = useState<FreshRiceReconcileRow[]>([]);
  const [isLoadingExcel, setIsLoadingExcel] = useState(false);
  const [excelError, setExcelError] = useState<string | null>(null);

  // Từ điển khách hàng từ DB
  const [customAliases, setCustomAliases] = useState<CustomerAlias[]>([]);
  const [customCustomers, setCustomCustomers] = useState<MasterCustomer[]>([]);

  // Danh sách phiếu kiểm hàng / Bảng Kê đã tải lên
  const [queuedVouchers, setQueuedVouchers] = useState<QueuedVoucherItem[]>([]);
  const [isDraggingImages, setIsDraggingImages] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  // Bộ lọc & Chi tiết
  const [dateFilter, setDateFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilterOption>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedVoucherId, setExpandedVoucherId] = useState<string | null>(null);
  const [copiedFormulaKey, setCopiedFormulaKey] = useState<string | null>(null);

  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const vouchersRef = useRef<QueuedVoucherItem[]>([]);
  vouchersRef.current = queuedVouchers;

  useEffect(() => {
    return () => {
      vouchersRef.current.forEach((v) => URL.revokeObjectURL(v.previewUrl));
    };
  }, []);

  // Nạp danh mục alias khách hàng một lần lúc mở trang
  useEffect(() => {
    let active = true;
    fetch('/api/doi-chieu-phieu-lua/sample')
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          json: {
            success?: boolean;
            data?: { customAliases?: CustomerAlias[]; customCustomers?: MasterCustomer[] };
          } | null
        ) => {
          if (!active || !json?.success || !json.data) return;
          if (Array.isArray(json.data.customAliases)) setCustomAliases(json.data.customAliases);
          if (Array.isArray(json.data.customCustomers)) setCustomCustomers(json.data.customCustomers);
        }
      )
      .catch(() => {
        // Bỏ qua nếu offline/chưa cấu hình DB, fallback MASTER_CUSTOMERS
      });
    return () => {
      active = false;
    };
  }, []);

  const handleExcelUpload = async (file: File | undefined) => {
    if (!file) return;
    setExcelError(null);
    setIsLoadingExcel(true);
    try {
      const ab = await file.arrayBuffer();
      const parsed = parseFreshRiceSheetForReconcile(new Uint8Array(ab), {
        customAliases,
        customCustomers,
      });
      setExcelFileName(file.name);
      setExcelSheetName(parsed.sheetName);
      setExcelRows(parsed.rows);
    } catch (err) {
      setExcelError(
        err instanceof Error ? err.message : `Không thể đọc file Excel "${file.name}".`
      );
    } finally {
      setIsLoadingExcel(false);
    }
  };

  const handleLoadSampleExcel = async () => {
    setExcelError(null);
    setIsLoadingExcel(true);
    try {
      const res = await fetch('/api/doi-chieu-phieu-lua/sample', { method: 'POST' });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        data?: {
          fileName: string;
          sheetName: string;
          rows: FreshRiceReconcileRow[];
          customAliases?: CustomerAlias[];
          customCustomers?: MasterCustomer[];
        };
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        throw new Error(json?.error || `Không thể nạp file mẫu (HTTP ${res.status})`);
      }

      setExcelFileName(json.data.fileName);
      setExcelSheetName(json.data.sheetName);
      setExcelRows(json.data.rows);
      if (json.data.customAliases) setCustomAliases(json.data.customAliases);
      if (json.data.customCustomers) setCustomCustomers(json.data.customCustomers);
    } catch (err) {
      setExcelError(
        err instanceof Error ? err.message : 'Lỗi khi nạp file Lúa Tươi mẫu từ máy chủ.'
      );
    } finally {
      setIsLoadingExcel(false);
    }
  };

  const scanSingleVoucher = useCallback(async (item: QueuedVoucherItem) => {
    try {
      const compressed = await compressImageForOcr(item.file, 1800);
      const formData = new FormData();
      formData.append(
        'image',
        compressed instanceof File
          ? compressed
          : new File([compressed], item.fileName || 'bang-ke.jpg', {
              type: compressed.type || 'image/jpeg',
            })
      );

      const res = await fetch('/api/doi-chieu-phieu-lua/scan', {
        method: 'POST',
        body: formData,
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        data?: {
          extracted: ScannedBangKeData;
          normalizedSellerName?: string;
        };
      } | null;

      if (!res.ok || !json?.success || !json.data?.extracted) {
        throw new Error(json?.error || `Lỗi quét ảnh (HTTP ${res.status})`);
      }

      setQueuedVouchers((prev) =>
        prev.map((v) =>
          v.id === item.id
            ? {
                ...v,
                queueStatus: 'ready',
                scanError: undefined,
                data: json.data!.extracted,
                normalizedSellerName: json.data!.normalizedSellerName,
              }
            : v
        )
      );
    } catch (err) {
      setQueuedVouchers((prev) =>
        prev.map((v) =>
          v.id === item.id
            ? {
                ...v,
                queueStatus: 'error',
                scanError: err instanceof Error ? err.message : 'Không đọc được ảnh phiếu.',
              }
            : v
        )
      );
    }
  }, []);

  const enqueueImageFiles = useCallback(
    async (files: File[]) => {
      const validFiles = files.filter((f) => f.type.startsWith('image/'));
      if (validFiles.length === 0) {
        setGlobalError('Vui lòng chọn hoặc dán đúng file ảnh (PNG, JPG, WEBP).');
        return;
      }

      setGlobalError(null);
      const newItems: QueuedVoucherItem[] = validFiles.map((file, idx) => ({
        id: makeId(),
        file,
        fileName: file.name || `phieu-${vouchersRef.current.length + idx + 1}.png`,
        previewUrl: URL.createObjectURL(file),
        queueStatus: 'scanning',
      }));

      setQueuedVouchers((prev) => [...prev, ...newItems]);

      // Quét song song theo batch nhỏ (3 luồng) để nhanh và không bị nghẽn API
      let cursor = 0;
      const runWorker = async () => {
        while (cursor < newItems.length) {
          const current = newItems[cursor++];
          await scanSingleVoucher(current);
        }
      };
      const workers = Array.from(
        { length: Math.min(SCAN_CONCURRENCY, newItems.length) },
        () => runWorker()
      );
      await Promise.all(workers);
    },
    [scanSingleVoucher]
  );

  // Hỗ trợ Ctrl+V dán ảnh trực tiếp từ Zalo (không chặn khi đang gõ vào ô input/textarea)
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        const imgs = Array.from(files).filter((f) => f.type.startsWith('image/'));
        if (imgs.length > 0) {
          e.preventDefault();
          void enqueueImageFiles(imgs);
          return;
        }
      }

      const items = e.clipboardData?.items;
      if (!items) return;
      const pasted: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) pasted.push(blob);
        }
      }
      if (pasted.length > 0) {
        e.preventDefault();
        void enqueueImageFiles(pasted);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [enqueueImageFiles]);

  const handlePasteFromClipboardButton = async () => {
    setGlobalError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.read !== 'function'
    ) {
      setGlobalError(
        'Trình duyệt chưa hỗ trợ nút đọc Clipboard. Bạn chỉ cần bấm Ctrl + V trực tiếp trên trang.'
      );
      return;
    }

    try {
      const clipboardItems = await navigator.clipboard.read();
      const found: File[] = [];
      for (const item of clipboardItems) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.split('/')[1] || 'png';
          found.push(new File([blob], `zalo-bang-ke-${Date.now()}.${ext}`, { type: imgType }));
        }
      }
      if (found.length > 0) {
        void enqueueImageFiles(found);
      } else {
        setGlobalError(
          'Chưa thấy ảnh trong Clipboard. Hãy chuột phải vào ảnh trên Zalo chọn Copy rồi bấm lại hoặc bấm Ctrl + V.'
        );
      }
    } catch {
      setGlobalError(
        'Trình duyệt chưa cấp quyền nút đọc Clipboard. Bạn chỉ cần bấm Ctrl + V trực tiếp trên trang!'
      );
    }
  };

  const retryScan = (item: QueuedVoucherItem) => {
    setQueuedVouchers((prev) =>
      prev.map((v) =>
        v.id === item.id ? { ...v, queueStatus: 'scanning', scanError: undefined } : v
      )
    );
    void scanSingleVoucher(item);
  };

  const removeVoucher = (id: string) => {
    setQueuedVouchers((prev) => {
      const target = prev.find((v) => v.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((v) => v.id !== id);
    });
    if (expandedVoucherId === id) setExpandedVoucherId(null);
  };

  const clearAllVouchers = () => {
    queuedVouchers.forEach((v) => URL.revokeObjectURL(v.previewUrl));
    setQueuedVouchers([]);
    setExpandedVoucherId(null);
    setDateFilter('all');
  };

  const updateVoucherData = (id: string, patch: Partial<ScannedBangKeData>) => {
    setQueuedVouchers((prev) =>
      prev.map((v) => {
        if (v.id !== id || !v.data) return v;
        const nextData = { ...v.data, ...patch };
        return {
          ...v,
          data: nextData,
          normalizedSellerName:
            patch.sellerName !== undefined ? undefined : v.normalizedSellerName,
        };
      })
    );
  };

  const updateVoucherRow = (
    voucherId: string,
    rowIdx: number,
    patch: Partial<ScannedBangKeRow>
  ) => {
    setQueuedVouchers((prev) =>
      prev.map((v) => {
        if (v.id !== voucherId || !v.data) return v;
        return {
          ...v,
          data: {
            ...v.data,
            rows: v.data.rows.map((r, idx) => (idx === rowIdx ? { ...r, ...patch } : r)),
          },
        };
      })
    );
  };

  const readyInputs = useMemo<ReconcileVoucherInput[]>(() => {
    return queuedVouchers
      .filter((v): v is QueuedVoucherItem & { data: ScannedBangKeData } =>
        Boolean(v.queueStatus === 'ready' && v.data)
      )
      .map((v) => ({
        id: v.id,
        fileName: v.fileName,
        data: v.data,
        normalizedSellerName: v.normalizedSellerName,
      }));
  }, [queuedVouchers]);

  const scanningCount = useMemo(
    () => queuedVouchers.filter((v) => v.queueStatus === 'scanning').length,
    [queuedVouchers]
  );

  const errorScanItems = useMemo(
    () => queuedVouchers.filter((v) => v.queueStatus === 'error'),
    [queuedVouchers]
  );

  const reconcileResult = useMemo(() => {
    if (readyInputs.length === 0) return null;
    return reconcileBangKeBatchWithFreshRice(readyInputs, excelRows, {
      customAliases,
      customCustomers,
      filterDateIso: dateFilter === 'all' ? undefined : dateFilter,
    });
  }, [readyInputs, excelRows, customAliases, customCustomers, dateFilter]);

  // Tính toàn bộ các ngày có trong các phiếu đã quét (không bị ẩn khi chọn filterDateIso)
  const availableVoucherDates = useMemo(() => {
    if (readyInputs.length === 0) return [];
    const full = reconcileBangKeBatchWithFreshRice(readyInputs, excelRows, {
      customAliases,
      customCustomers,
    });
    return full.coveredDates;
  }, [readyInputs, excelRows, customAliases, customCustomers]);

  const filteredVouchers = useMemo<ReconciledVoucherResult[]>(() => {
    if (!reconcileResult) return [];
    const q = searchTerm.trim().toLowerCase();
    return reconcileResult.vouchers.filter((v) => {
      if (statusFilter === 'issues_only' && v.voucherIssues.length === 0) return false;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'issues_only' &&
        v.status !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      const hay = [
        v.customerDisplay,
        v.customerNormalized,
        v.kcsName,
        v.dateDmy,
        v.fileName,
        ...v.rowMatches.map((m) => m.voucherRow.vehicle),
        ...v.matchedExcelRows.map((r) => `${r.rowNumber} ${r.lotCode} ${r.vehicleRaw}`),
        ...v.voucherIssues.map((iss) => `${iss.title} ${iss.columnLabel || ''}`),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [reconcileResult, statusFilter, searchTerm]);

  const latestExcelDateDmy = useMemo(() => {
    if (excelRows.length === 0) return '';
    let bestIso = '';
    let bestDmy = '';
    for (const r of excelRows) {
      if (r.dateIso && r.dateIso > bestIso) {
        bestIso = r.dateIso;
        bestDmy = r.dateDmy;
      }
    }
    return bestDmy;
  }, [excelRows]);

  const handleExportExcel = () => {
    if (!reconcileResult) return;
    const buf = buildReconcileReportWorkbookBuffer(reconcileResult);
    const blob = new Blob([buf.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const suffix = dateFilter === 'all' ? new Date().toISOString().slice(0, 10) : dateFilter;
    a.download = `DoiChieu_BangKe_LuaTuoi_${suffix}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* ── TIÊU ĐỀ & HƯỚNG DẪN NGẮN ── */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
            Kiểm Tra Phiếu Tính Tiền &amp; Đối Chiếu File Lúa Tươi
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-600">
            Kiểm tra xem từng phiếu tính tiền đã đúng chưa (bỏ qua làm tròn &lt; 1.000đ) và đối chiếu vào File Lúa Tươi xem thiếu dòng/cột nào, khớp Số lượng, Thành tiền, Trừ cọc, Tạm ứng hay chưa.
          </p>
        </div>

        {reconcileResult && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportExcel}
              className="rounded-lg bg-white px-3 py-2 text-sm font-medium text-slate-700 ring-1 ring-black/10 shadow-xs hover:bg-slate-50 cursor-pointer"
            >
              Xuất Excel kiểm tra
            </button>
          </div>
        )}
      </div>

      {/* ── BƯỚC 1 & BƯỚC 2: NẠP FILE EXCEL LÚA TƯƠI + NHIỀU ẢNH PHIẾU ── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Khung 1: File Lúa Tươi (.xlsx) */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                1. File Excel Nhập Lúa Tươi (.xlsx)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Đọc sheet LUA TUOI (2) trực tiếp trên máy bạn, không làm thay đổi file gốc.
              </p>
            </div>
            {excelRows.length > 0 && (
              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/20 whitespace-nowrap">
                {excelRows.length.toLocaleString('vi-VN')} dòng
              </span>
            )}
          </div>

          <input
            ref={excelInputRef}
            id="fresh-rice-xlsx-input"
            name="freshRiceWorkbook"
            type="file"
            accept=".xlsx,.xls"
            aria-label="Chọn file Excel Lúa Tươi"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleExcelUpload(f);
            }}
            className="hidden"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isLoadingExcel}
              onClick={() => excelInputRef.current?.click()}
              className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-slate-800 ring-1 ring-black/10 shadow-xs hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              {isLoadingExcel ? 'Đang đọc file...' : excelFileName ? 'Đổi file Excel khác' : 'Chọn file Excel Lúa Tươi'}
            </button>
            <button
              type="button"
              disabled={isLoadingExcel}
              onClick={() => void handleLoadSampleExcel()}
              className="rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/80 disabled:opacity-50 cursor-pointer"
            >
              Nạp file mẫu trên máy chủ
            </button>
          </div>

          {excelError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
              {excelError}
            </div>
          )}

          {excelRows.length > 0 ? (
            <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700 space-y-0.5">
              <div className="font-semibold text-slate-900 truncate" title={excelFileName}>
                File: {excelFileName}
              </div>
              <div className="text-slate-600">
                Sheet: <strong>{excelSheetName}</strong> · Dữ liệu mới nhất:{' '}
                <strong>{latestExcelDateDmy || '—'}</strong>
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 px-3 py-2 text-xs text-amber-900">
              Chưa nạp File Lúa Tươi. Bạn vẫn có thể bỏ ảnh Bảng Kê vào trước để kiểm tra phép tính nội bộ, sau đó nạp File Lúa Tươi để đối chiếu.
            </div>
          )}
        </div>

        {/* Khung 2: Hàng loạt ảnh Phiếu Kiểm Hàng / Bảng Kê */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingImages(true);
          }}
          onDragLeave={() => setIsDraggingImages(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingImages(false);
            const dropped = Array.from(e.dataTransfer.files || []);
            if (dropped.length > 0) void enqueueImageFiles(dropped);
          }}
          className={`lg:col-span-7 rounded-2xl border-2 border-dashed p-4 transition-colors space-y-3 ${
            isDraggingImages
              ? 'border-emerald-500 bg-emerald-50/60'
              : 'border-slate-300 bg-white'
          }`}
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                2. Bỏ Nhiều Ảnh Bảng Kê Mua Hàng (Các Nhóm Khác Nhau)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Chọn nhiều ảnh cùng lúc, kéo thả vào đây hoặc bấm <strong>Ctrl + V</strong> dán liên tiếp từng ảnh phiếu.
              </p>
            </div>
            {queuedVouchers.length > 0 && (
              <button
                type="button"
                onClick={clearAllVouchers}
                className="self-start rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-700 cursor-pointer whitespace-nowrap"
              >
                Xóa hết ({queuedVouchers.length})
              </button>
            )}
          </div>

          <input
            ref={imageInputRef}
            id="bang-ke-batch-images"
            name="bangKeImages"
            type="file"
            accept="image/*"
            multiple
            aria-label="Chọn nhiều ảnh Bảng Kê"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              if (files.length > 0) void enqueueImageFiles(files);
            }}
            className="hidden"
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white ring-1 ring-emerald-700 shadow-xs hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 cursor-pointer"
            >
              Chọn nhiều ảnh Bảng Kê
            </button>

            <button
              type="button"
              onClick={() => void handlePasteFromClipboardButton()}
              className="rounded-lg bg-white px-3 py-2 text-sm font-medium text-slate-800 ring-1 ring-black/10 shadow-xs hover:bg-slate-50 cursor-pointer"
            >
              Dán ảnh từ Clipboard (Ctrl+V)
            </button>

            {scanningCount > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800 ring-1 ring-inset ring-sky-600/20">
                Đang quét {scanningCount} phiếu...
              </span>
            )}
          </div>

          {globalError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
              {globalError}
            </div>
          )}

          {errorScanItems.length > 0 && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-2.5 space-y-1.5">
              <div className="text-xs font-bold text-rose-900">
                Có {errorScanItems.length} ảnh quét bị lỗi:
              </div>
              {errorScanItems.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800"
                >
                  <span className="truncate">
                    {item.fileName}: {item.scanError}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => retryScan(item)}
                      className="rounded bg-white px-2 py-1 text-xs font-semibold text-rose-800 ring-1 ring-rose-300 hover:bg-rose-100 cursor-pointer"
                    >
                      Quét lại
                    </button>
                    <button
                      type="button"
                      onClick={() => removeVoucher(item.id)}
                      className="rounded bg-white px-2 py-1 text-xs font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 cursor-pointer"
                    >
                      Bỏ
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── TRẠNG THÁI CHƯA CÓ PHIẾU ── */}
      {queuedVouchers.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center space-y-2">
          <div className="text-sm font-bold text-slate-800">
            Sẵn sàng kiểm tra phiếu kiểm hàng của bạn
          </div>
          <p className="mx-auto max-w-xl text-xs text-slate-500 leading-relaxed">
            Bước 1: Chọn file Excel Lúa Tươi (hoặc bấm <strong>Nạp file mẫu trên máy chủ</strong>). Bước 2: Chọn nhiều ảnh Bảng Kê hoặc bấm <strong>Ctrl + V</strong> dán ảnh vào. Hệ thống sẽ báo ngay phiếu tính tiền đúng hay sai và đối chiếu khớp với file Excel Lúa Tươi.
          </p>
        </div>
      )}

      {/* ── KẾT QUẢ ĐỐI CHIẾU & KPI ── */}
      {reconcileResult && (
        <div className="space-y-4">
          {/* KPI Strip (không lồng card, dùng vạch ngăn nhẹ theo ui-design) */}
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-950/10">
              <div className="p-3.5">
                <div className="text-xs font-medium text-slate-500 truncate">Tổng phiếu đã quét</div>
                <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                  {reconcileResult.summary.totalVouchers}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs font-medium text-slate-500 truncate">Khớp chuẩn 100%</div>
                <div className="mt-1 text-xl font-bold text-emerald-700 tabular-nums">
                  {reconcileResult.summary.matchedOkCount}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs font-medium text-slate-500 truncate">Chưa nhập Excel</div>
                <div
                  className={`mt-1 text-xl font-bold tabular-nums ${
                    reconcileResult.summary.missingVoucherCount > 0
                      ? 'text-rose-700'
                      : 'text-slate-900'
                  }`}
                >
                  {reconcileResult.summary.missingVoucherCount}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs font-medium text-slate-500 truncate">Lệch SL / Cọc / TƯ</div>
                <div
                  className={`mt-1 text-xl font-bold tabular-nums ${
                    reconcileResult.summary.mismatchCount > 0 ? 'text-rose-700' : 'text-slate-900'
                  }`}
                >
                  {reconcileResult.summary.mismatchCount}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs font-medium text-slate-500 truncate">Thiếu cột chưa điền</div>
                <div
                  className={`mt-1 text-xl font-bold tabular-nums ${
                    reconcileResult.summary.missingColumnsCount > 0
                      ? 'text-amber-700'
                      : 'text-slate-900'
                  }`}
                >
                  {reconcileResult.summary.missingColumnsCount}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-xs font-medium text-slate-500 truncate">
                  Dòng Excel chưa có phiếu
                </div>
                <div
                  className={`mt-1 text-xl font-bold tabular-nums ${
                    reconcileResult.summary.extraExcelRowsCount > 0
                      ? 'text-indigo-700'
                      : 'text-slate-900'
                  }`}
                >
                  {reconcileResult.summary.extraExcelRowsCount}
                </div>
              </div>
            </div>
          </div>

          {/* Thanh bộ lọc */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="reconcile-date-filter" className="text-xs font-semibold text-slate-600">
                Ngày cân:
              </label>
              <div className="inline-grid grid-cols-[1fr_2rem]">
                <select
                  id="reconcile-date-filter"
                  name="dateFilter"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="col-span-full row-start-1 appearance-none rounded-lg bg-slate-50 py-1.5 pl-3 pr-8 text-xs font-semibold text-slate-800 ring-1 ring-black/10"
                >
                  <option value="all">Tất cả ngày trên phiếu ({readyInputs.length} phiếu)</option>
                  {availableVoucherDates.map((d) => (
                    <option key={d.dateIso} value={d.dateIso}>
                      {d.dateDmy} ({d.voucherCount} phiếu / {d.excelRowCount} dòng Excel)
                    </option>
                  ))}
                </select>
                <svg
                  viewBox="0 0 8 5"
                  width="8"
                  height="5"
                  fill="none"
                  className="pointer-events-none col-start-2 row-start-1 place-self-center text-slate-500"
                >
                  <path d="M.5.5 4 4 7.5.5" stroke="currentColor" />
                </svg>
              </div>

              <label htmlFor="reconcile-status-filter" className="text-xs font-semibold text-slate-600 ml-1">
                Trạng thái:
              </label>
              <div className="inline-grid grid-cols-[1fr_2rem]">
                <select
                  id="reconcile-status-filter"
                  name="statusFilter"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StatusFilterOption)}
                  className="col-span-full row-start-1 appearance-none rounded-lg bg-slate-50 py-1.5 pl-3 pr-8 text-xs font-semibold text-slate-800 ring-1 ring-black/10"
                >
                  <option value="all">Tất cả ({reconcileResult.summary.totalVouchers})</option>
                  <option value="issues_only">
                    Chỉ xem phiếu có lỗi / thiếu (
                    {reconcileResult.summary.totalVouchers - reconcileResult.summary.matchedOkCount})
                  </option>
                  <option value="missing_in_excel">
                    Chưa nhập Excel ({reconcileResult.summary.missingVoucherCount})
                  </option>
                  <option value="mismatch">
                    Lệch SL / Cọc / TƯ ({reconcileResult.summary.mismatchCount})
                  </option>
                  <option value="missing_columns">
                    Thiếu cột chưa điền ({reconcileResult.summary.missingColumnsCount})
                  </option>
                  <option value="bang_ke_error">
                    Sai tính tiền Bảng Kê ({reconcileResult.summary.bangKeErrorCount})
                  </option>
                  <option value="ok">
                    Khớp chuẩn 100% ({reconcileResult.summary.matchedOkCount})
                  </option>
                </select>
                <svg
                  viewBox="0 0 8 5"
                  width="8"
                  height="5"
                  fill="none"
                  className="pointer-events-none col-start-2 row-start-1 place-self-center text-slate-500"
                >
                  <path d="M.5.5 4 4 7.5.5" stroke="currentColor" />
                </svg>
              </div>
            </div>

            <div className="w-full sm:w-72">
              <input
                id="reconcile-search"
                name="searchTerm"
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="Tìm theo tên khách hàng, phương tiện, mã lô"
                placeholder="Tìm khách, ghe/xe, mã lô, dòng Excel..."
                className="w-full rounded-lg bg-slate-50 px-3 py-1.5 text-sm sm:text-xs text-slate-900 ring-1 ring-black/10 placeholder:text-slate-400 focus:outline-2 focus:-outline-offset-1 focus:outline-emerald-600"
              />
            </div>
          </div>

          {/* ── DANH SÁCH TỪNG PHIẾU ── */}
          {filteredVouchers.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs font-medium text-slate-500">
              Không có phiếu nào khớp với bộ lọc hiện tại.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredVouchers.map((v) => {
                const queueItem = queuedVouchers.find((q) => q.id === v.voucherId);
                const meta = STATUS_BADGE_MAP[v.status];
                const isExpanded = expandedVoucherId === v.voucherId;

                return (
                  <div
                    key={v.voucherId}
                    className={`rounded-2xl border bg-white p-4 space-y-3 ${meta.borderAccent}`}
                  >
                    {/* Header phiếu */}
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm sm:text-base font-bold text-slate-900">
                            {v.customerNormalized || v.customerDisplay}
                          </span>
                          {v.customerDisplay &&
                            v.customerNormalized &&
                            v.customerDisplay.toUpperCase() !== v.customerNormalized && (
                              <span className="text-xs text-slate-500">
                                (trên phiếu: {v.customerDisplay})
                              </span>
                            )}
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              v.bangKeAudit.hasError
                                ? 'bg-rose-50 text-rose-800 ring-1 ring-inset ring-rose-600/20'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {v.bangKeAudit.hasError
                              ? 'Bảng Kê sai tiền (>=1.000đ)'
                              : v.bangKeAudit.hasRoundingNote
                                ? 'Bảng Kê đúng (có làm tròn <1.000đ)'
                                : 'Bảng Kê đúng 100%'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                          <span>
                            Ngày cân: <strong className="text-slate-900">{v.dateDmy || '—'}</strong>
                          </span>
                          <span>
                            KCS: <strong className="text-slate-900">{v.kcsName || '—'}</strong>
                          </span>
                          <span>
                            Phương tiện:{' '}
                            <strong className="text-slate-900">
                              {v.vehicleGroups.length} PT
                              {v.rowMatches.length !== v.vehicleGroups.length
                                ? ` (${v.rowMatches.length} dòng giá)`
                                : ''}
                            </strong>
                          </span>
                          {v.matchedExcelRows.length > 0 && (
                            <span>
                              Khớp dòng Excel:{' '}
                              <strong className="text-emerald-800">
                                {v.matchedExcelRows.map((r) => r.rowNumber).join(', ')}
                              </strong>
                            </span>
                          )}
                          <span className="text-slate-400 truncate max-w-48" title={v.fileName}>
                            {v.fileName}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedVoucherId(isExpanded ? null : v.voucherId)
                          }
                          className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-200/80 cursor-pointer"
                        >
                          {isExpanded ? 'Thu gọn ảnh & sửa số' : 'Xem ảnh & sửa số'}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeVoucher(v.voucherId)}
                          className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 ring-1 ring-black/10 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                        >
                          Xóa
                        </button>
                      </div>
                    </div>

                    {/* So sánh 5 chỉ số trọng tâm: Số lượng, Thành tiền lúa, Trừ cọc, Tạm ứng, Còn lại */}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 rounded-xl bg-slate-50 p-3 text-xs">
                      <div>
                        <div className="text-slate-500 font-medium">Số lượng (kg)</div>
                        <div className="mt-0.5 font-bold text-slate-900 tabular-nums">
                          Phiếu: {formatNumberVi(v.totals.voucherTotalKg)}
                        </div>
                        <div
                          className={`font-semibold tabular-nums ${
                            excelRows.length > 0 &&
                            v.totals.excelTotalKg !== v.totals.voucherTotalKg
                              ? 'text-rose-700'
                              : 'text-slate-600'
                          }`}
                        >
                          Excel: {excelRows.length > 0 ? formatNumberVi(v.totals.excelTotalKg) : '—'}
                        </div>
                      </div>

                      <div>
                        <div className="text-slate-500 font-medium">Thành tiền lúa (đ)</div>
                        <div className="mt-0.5 font-bold text-slate-900 tabular-nums">
                          Phiếu: {formatNumberVi(v.totals.voucherTotalAmount)}
                        </div>
                        <div
                          className={`font-semibold tabular-nums ${
                            excelRows.length > 0 &&
                            v.matchedExcelRows.length > 0 &&
                            Math.abs(v.totals.excelTotalAmount - v.totals.voucherTotalAmount) >= 1000
                              ? 'text-rose-700'
                              : 'text-slate-600'
                          }`}
                        >
                          Excel:{' '}
                          {excelRows.length > 0 && v.matchedExcelRows.length > 0
                            ? formatNumberVi(v.totals.excelTotalAmount)
                            : '—'}
                        </div>
                      </div>

                      <div>
                        <div className="text-slate-500 font-medium">Trừ cọc (đ)</div>
                        <div className="mt-0.5 font-bold text-slate-900 tabular-nums">
                          Phiếu: {formatNumberVi(v.totals.voucherDeposit)}
                        </div>
                        <div
                          className={`font-semibold tabular-nums ${
                            excelRows.length > 0 &&
                            v.totals.excelDepositSum !== v.totals.voucherDeposit
                              ? 'text-rose-700'
                              : 'text-slate-600'
                          }`}
                        >
                          Excel:{' '}
                          {excelRows.length > 0 && v.matchedExcelRows.length > 0
                            ? formatNumberVi(v.totals.excelDepositSum)
                            : '—'}
                        </div>
                      </div>

                      <div>
                        <div className="text-slate-500 font-medium">Tạm ứng (đ)</div>
                        <div className="mt-0.5 font-bold text-slate-900 tabular-nums">
                          Phiếu: {formatNumberVi(v.totals.voucherAdvance)}
                        </div>
                        <div
                          className={`font-semibold tabular-nums ${
                            excelRows.length > 0 &&
                            v.totals.excelAdvanceSum !== v.totals.voucherAdvance
                              ? 'text-rose-700'
                              : 'text-slate-600'
                          }`}
                        >
                          Excel:{' '}
                          {excelRows.length > 0 && v.matchedExcelRows.length > 0
                            ? formatNumberVi(v.totals.excelAdvanceSum)
                            : '—'}
                        </div>
                      </div>

                      <div className="col-span-2 sm:col-span-1">
                        <div className="text-slate-500 font-medium">Còn lại / Thanh toán</div>
                        <div className="mt-0.5 font-bold text-slate-900 tabular-nums">
                          Phiếu:{' '}
                          {v.totals.voucherRemainingSigned < 0
                            ? `Nợ cty ${formatNumberVi(Math.abs(v.totals.voucherRemainingSigned))}`
                            : formatNumberVi(v.totals.voucherRemainingSigned)}
                        </div>
                        <div
                          className={`font-semibold tabular-nums ${
                            excelRows.length > 0 &&
                            v.matchedExcelRows.length > 0 &&
                            Math.abs(v.totals.excelPaymentSum - v.totals.voucherRemainingSigned) >= 1000
                              ? 'text-rose-700'
                              : 'text-slate-600'
                          }`}
                        >
                          Excel:{' '}
                          {excelRows.length > 0 && v.matchedExcelRows.length > 0
                            ? v.totals.excelPaymentSum < 0
                              ? `Nợ cty ${formatNumberVi(Math.abs(v.totals.excelPaymentSum))}`
                              : formatNumberVi(v.totals.excelPaymentSum)
                            : '—'}
                        </div>
                      </div>
                    </div>

                    {/* Khối tính Đơn giá bình quân gia quyền (khi 1 phương tiện có nhiều mức giá khác nhau) */}
                    {v.vehicleGroups.some((g) => g.isMultiPrice) && (
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-xs space-y-2">
                        <div className="font-bold text-indigo-950">
                          Đơn giá bình quân gia quyền theo trọng số số lượng (cho 1 cột Đơn giá Excel):
                        </div>
                        {v.vehicleGroups
                          .filter((g) => g.isMultiPrice)
                          .map((g) => {
                            const fKey = `${v.voucherId}-g${g.groupIndex}`;
                            const formattedPrice = new Intl.NumberFormat('vi-VN', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            }).format(g.weightedAvgPrice);
                            const breakdown = g.lines
                              .map(
                                (l) =>
                                  `${formatNumberVi(l.quantityKg)} kg × ${formatNumberVi(l.unitPrice)}`
                              )
                              .join(' + ');

                            return (
                              <div
                                key={fKey}
                                className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg bg-white/90 px-3 py-2 ring-1 ring-indigo-950/10"
                              >
                                <div className="space-y-0.5">
                                  <div className="font-bold text-slate-900">
                                    {g.vehicle || `Nhóm ${g.groupIndex + 1}`} · Tổng{' '}
                                    {formatNumberVi(g.totalQtyKg)} kg · Thành tiền{' '}
                                    {formatNumberVi(g.targetAmount)} đ
                                  </div>
                                  <div className="text-[11px] text-slate-600">
                                    ({breakdown}) ÷ {formatNumberVi(g.totalQtyKg)} kg ={' '}
                                    <strong className="text-indigo-800">{formattedPrice} đ/kg</strong>
                                  </div>
                                </div>
                                {g.excelPriceFormula && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard
                                        ?.writeText(g.excelPriceFormula)
                                        .then(() => {
                                          setCopiedFormulaKey(fKey);
                                          window.setTimeout(() => setCopiedFormulaKey(null), 2000);
                                        })
                                        .catch(() => {});
                                    }}
                                    className="self-start sm:self-center shrink-0 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                                  >
                                    {copiedFormulaKey === fKey
                                      ? `Đã copy ${g.excelPriceFormula}`
                                      : `Copy cột I: ${g.excelPriceFormula}`}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                      </div>
                    )}

                    {/* Danh sách cảnh báo chi tiết của phiếu */}
                    {v.voucherIssues.length > 0 ? (
                      <div className="space-y-1.5">
                        {v.voucherIssues.map((iss) => (
                          <div
                            key={iss.id}
                            className={`rounded-xl border px-3 py-2 text-xs ${ISSUE_PILL_STYLE[iss.severity]}`}
                          >
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-bold">
                              <span>{iss.title}</span>
                              {iss.columnLabel && (
                                <span className="rounded bg-white/80 px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-black/10">
                                  {iss.columnLabel}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 opacity-95">{iss.detail}</div>
                            {iss.suggestion && (
                              <div className="mt-0.5 text-[11px] opacity-80">
                                Gợi ý: {iss.suggestion}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-900">
                        Bảng Kê tính đúng và toàn bộ các cột nhập vào File Lúa Tươi đều đầy đủ, khớp số liệu.
                      </div>
                    )}

                    {/* Chi tiết mở rộng: Xem ảnh gốc + chỉnh tay nhanh số liệu OCR */}
                    {isExpanded && queueItem?.data && (
                      <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 lg:grid-cols-12">
                        <div className="lg:col-span-5">
                          <div className="text-xs font-semibold text-slate-600 mb-1.5">
                            Ảnh phiếu gốc ({queueItem.fileName})
                          </div>
                          <div className="overflow-auto rounded-xl border border-slate-200 bg-slate-100 max-h-[560px]">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={queueItem.previewUrl}
                              alt={`Phiếu ${v.customerDisplay}`}
                              className="w-full h-auto object-contain"
                            />
                          </div>
                        </div>

                        <div className="lg:col-span-7 space-y-3 text-xs">
                          <div className="font-bold text-slate-800">
                            Sửa nhanh số liệu OCR nếu ảnh bị mờ (tự động kiểm tra lại ngay):
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                            <div>
                              <label
                                htmlFor={`edit-seller-${v.voucherId}`}
                                className="block text-[11px] font-medium text-slate-500 mb-1"
                              >
                                Bên bán (Khách hàng)
                              </label>
                              <input
                                id={`edit-seller-${v.voucherId}`}
                                name="sellerName"
                                type="text"
                                value={queueItem.data.sellerName}
                                onChange={(e) =>
                                  updateVoucherData(v.voucherId, { sellerName: e.target.value })
                                }
                                className="w-full rounded-lg bg-white px-2.5 py-1.5 text-sm sm:text-xs font-semibold text-slate-900 ring-1 ring-black/15"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`edit-date-${v.voucherId}`}
                                className="block text-[11px] font-medium text-slate-500 mb-1"
                              >
                                Ngày cân (DD/MM/YYYY)
                              </label>
                              <input
                                id={`edit-date-${v.voucherId}`}
                                name="dateDisplay"
                                type="text"
                                value={queueItem.data.dateDisplay}
                                onChange={(e) =>
                                  updateVoucherData(v.voucherId, { dateDisplay: e.target.value })
                                }
                                className="w-full rounded-lg bg-white px-2.5 py-1.5 text-sm sm:text-xs font-semibold text-slate-900 ring-1 ring-black/15"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`edit-kcs-${v.voucherId}`}
                                className="block text-[11px] font-medium text-slate-500 mb-1"
                              >
                                Nhân viên KCS
                              </label>
                              <input
                                id={`edit-kcs-${v.voucherId}`}
                                name="kcsName"
                                type="text"
                                value={queueItem.data.kcsName}
                                onChange={(e) =>
                                  updateVoucherData(v.voucherId, { kcsName: e.target.value })
                                }
                                className="w-full rounded-lg bg-white px-2.5 py-1.5 text-sm sm:text-xs font-semibold text-slate-900 ring-1 ring-black/15"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`edit-hd-${v.voucherId}`}
                                className="block text-[11px] font-medium text-slate-500 mb-1"
                              >
                                Trừ cọc HĐ số
                              </label>
                              <input
                                id={`edit-hd-${v.voucherId}`}
                                name="depositContractNo"
                                type="text"
                                value={queueItem.data.depositContractNo}
                                onChange={(e) =>
                                  updateVoucherData(v.voucherId, {
                                    depositContractNo: e.target.value,
                                  })
                                }
                                className="w-full rounded-lg bg-white px-2.5 py-1.5 text-sm sm:text-xs font-semibold text-slate-900 ring-1 ring-black/15"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`edit-dep-${v.voucherId}`}
                                className="block text-[11px] font-medium text-slate-500 mb-1"
                              >
                                Tiền Trừ cọc (đ)
                              </label>
                              <input
                                id={`edit-dep-${v.voucherId}`}
                                name="depositAmount"
                                type="text"
                                inputMode="numeric"
                                value={formatNumberVi(queueItem.data.depositAmount)}
                                onChange={(e) =>
                                  updateVoucherData(v.voucherId, {
                                    depositAmount: parseViInteger(e.target.value),
                                  })
                                }
                                className="w-full rounded-lg bg-white px-2.5 py-1.5 text-sm sm:text-xs font-bold text-right text-slate-900 ring-1 ring-black/15"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`edit-adv-${v.voucherId}`}
                                className="block text-[11px] font-medium text-slate-500 mb-1"
                              >
                                Tiền Tạm ứng (đ)
                              </label>
                              <input
                                id={`edit-adv-${v.voucherId}`}
                                name="advanceAmount"
                                type="text"
                                inputMode="numeric"
                                value={formatNumberVi(queueItem.data.advanceAmount)}
                                onChange={(e) =>
                                  updateVoucherData(v.voucherId, {
                                    advanceAmount: parseViInteger(e.target.value),
                                  })
                                }
                                className="w-full rounded-lg bg-white px-2.5 py-1.5 text-sm sm:text-xs font-bold text-right text-slate-900 ring-1 ring-black/15"
                              />
                            </div>
                            <div className="col-span-2">
                              <label
                                htmlFor={`edit-rec-${v.voucherId}`}
                                className="block text-[11px] font-medium text-slate-500 mb-1"
                              >
                                Đánh giá thu hồi
                              </label>
                              <input
                                id={`edit-rec-${v.voucherId}`}
                                name="recoveryEvaluation"
                                type="text"
                                value={queueItem.data.recoveryEvaluation ?? ''}
                                onChange={(e) =>
                                  updateVoucherData(v.voucherId, {
                                    recoveryEvaluation: e.target.value,
                                  })
                                }
                                placeholder="vd: 15% - 13,5 - 8,4kg"
                                className="w-full rounded-lg bg-white px-2.5 py-1.5 text-sm sm:text-xs font-semibold text-slate-900 ring-1 ring-black/15"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`edit-rem-${v.voucherId}`}
                                className="block text-[11px] font-medium text-slate-500 mb-1"
                              >
                                Còn lại ghi trên phiếu
                              </label>
                              <input
                                id={`edit-rem-${v.voucherId}`}
                                name="printedRemainingAmount"
                                type="text"
                                inputMode="numeric"
                                value={formatNumberVi(queueItem.data.printedRemainingAmount)}
                                onChange={(e) =>
                                  updateVoucherData(v.voucherId, {
                                    printedRemainingAmount: parseViInteger(e.target.value),
                                  })
                                }
                                className="w-full rounded-lg bg-white px-2.5 py-1.5 text-sm sm:text-xs font-bold text-right text-slate-900 ring-1 ring-black/15"
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <input
                              id={`edit-surplus-${v.voucherId}`}
                              name="isAdvanceSurplus"
                              type="checkbox"
                              checked={queueItem.data.isAdvanceSurplus}
                              onChange={(e) =>
                                updateVoucherData(v.voucherId, {
                                  isAdvanceSurplus: e.target.checked,
                                })
                              }
                              className="size-4 rounded border-slate-300"
                            />
                            <label
                              htmlFor={`edit-surplus-${v.voucherId}`}
                              className="text-xs font-medium text-slate-700 cursor-pointer"
                            >
                              Phiếu ghi &quot;Nợ lại công ty / Tạm ứng dư&quot; (số âm)
                            </label>
                          </div>

                          {/* Bảng chi tiết các dòng phương tiện trên phiếu */}
                          <div className="-mx-4 -my-2 overflow-x-auto whitespace-nowrap">
                            <div className="inline-block min-w-full px-4 py-2 align-middle">
                              <table className="w-full text-left text-xs divide-y divide-slate-950/10">
                                <thead>
                                  <tr className="text-slate-600 font-semibold">
                                    <th className="py-2 pr-2 whitespace-nowrap">Phương tiện</th>
                                    <th className="py-2 px-2 whitespace-nowrap">Loại lúa</th>
                                    <th className="py-2 px-2 text-right whitespace-nowrap">Số lượng (kg)</th>
                                    <th className="py-2 px-2 text-right whitespace-nowrap">Đơn giá</th>
                                    <th className="py-2 px-2 text-right whitespace-nowrap">Thành tiền ghi</th>
                                    <th className="py-2 pl-2 text-right whitespace-nowrap">Excel khớp</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-950/5">
                                  {queueItem.data.rows.map((r, rIdx) => {
                                    const match = v.rowMatches[rIdx];
                                    return (
                                      <tr key={rIdx}>
                                        <td className="py-1.5 pr-2">
                                          <input
                                            type="text"
                                            name={`vehicle-${rIdx}`}
                                            aria-label={`Phương tiện dòng ${rIdx + 1}`}
                                            value={r.vehicle}
                                            onChange={(e) =>
                                              updateVoucherRow(v.voucherId, rIdx, {
                                                vehicle: e.target.value,
                                              })
                                            }
                                            className="w-36 rounded bg-white px-2 py-1 text-base sm:text-xs font-medium ring-1 ring-black/15"
                                          />
                                        </td>
                                        <td className="py-1.5 px-2">
                                          <input
                                            type="text"
                                            name={`riceVariety-${rIdx}`}
                                            aria-label={`Loại lúa dòng ${rIdx + 1}`}
                                            value={r.riceVariety}
                                            onChange={(e) =>
                                              updateVoucherRow(v.voucherId, rIdx, {
                                                riceVariety: e.target.value,
                                              })
                                            }
                                            className="w-24 rounded bg-white px-2 py-1 text-base sm:text-xs font-medium ring-1 ring-black/15"
                                          />
                                        </td>
                                        <td className="py-1.5 px-2 text-right">
                                          <input
                                            type="text"
                                            name={`quantityKg-${rIdx}`}
                                            inputMode="numeric"
                                            aria-label={`Số lượng dòng ${rIdx + 1}`}
                                            value={formatNumberVi(r.quantityKg)}
                                            onChange={(e) =>
                                              updateVoucherRow(v.voucherId, rIdx, {
                                                quantityKg: parseViInteger(e.target.value),
                                              })
                                            }
                                            className="w-24 rounded bg-white px-2 py-1 text-right text-base sm:text-xs font-bold ring-1 ring-black/15"
                                          />
                                        </td>
                                        <td className="py-1.5 px-2 text-right">
                                          <input
                                            type="text"
                                            name={`unitPrice-${rIdx}`}
                                            inputMode="numeric"
                                            aria-label={`Đơn giá dòng ${rIdx + 1}`}
                                            value={formatNumberVi(r.unitPrice)}
                                            onChange={(e) =>
                                              updateVoucherRow(v.voucherId, rIdx, {
                                                unitPrice: parseViInteger(e.target.value),
                                              })
                                            }
                                            className="w-20 rounded bg-white px-2 py-1 text-right text-base sm:text-xs font-bold ring-1 ring-black/15"
                                          />
                                        </td>
                                        <td className="py-1.5 px-2 text-right">
                                          <input
                                            type="text"
                                            name={`printedAmount-${rIdx}`}
                                            inputMode="numeric"
                                            aria-label={`Thành tiền dòng ${rIdx + 1}`}
                                            value={formatNumberVi(r.printedAmount)}
                                            onChange={(e) =>
                                              updateVoucherRow(v.voucherId, rIdx, {
                                                printedAmount: parseViInteger(e.target.value),
                                              })
                                            }
                                            className="w-28 rounded bg-white px-2 py-1 text-right text-base sm:text-xs font-bold ring-1 ring-black/15"
                                          />
                                        </td>
                                        <td className="py-1.5 pl-2 text-right font-semibold">
                                          {match?.excelRow ? (
                                            <span className="text-emerald-700">
                                              Dòng {match.excelRow.rowNumber}
                                            </span>
                                          ) : (
                                            <span className="text-rose-700">Chưa có</span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* ── CÁC DÒNG CÓ TRONG FILE LÚA TƯƠI NHƯNG CHƯA CÓ PHIẾU ĐỐI CHIẾU ── */}
          {reconcileResult.extraExcelRows.length > 0 && (
            <div className="space-y-2 pt-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Dòng đã nhập trong File Lúa Tươi nhưng chưa có Bảng Kê đối chiếu ({reconcileResult.extraExcelRows.length} dòng)
                </h2>
                <p className="text-xs text-slate-500">
                  Kiểm tra xem nhóm này chưa gửi phiếu, bạn quên bỏ ảnh lên hay nhập nhầm ngày/khách trong Excel.
                </p>
              </div>

              <div className="-mx-3 sm:-mx-6 lg:-mx-8 -my-2 overflow-x-auto whitespace-nowrap">
                <div className="inline-block min-w-full px-3 sm:px-6 lg:px-8 py-2 align-middle">
                  <table className="w-full text-left text-xs divide-y divide-slate-950/10">
                    <thead>
                      <tr className="font-semibold text-slate-700">
                        <th className="py-2 pr-3 whitespace-nowrap">Dòng Excel</th>
                        <th className="py-2 px-3 whitespace-nowrap">Ngày cân</th>
                        <th className="py-2 px-3 whitespace-nowrap">KCS</th>
                        <th className="py-2 px-3 whitespace-nowrap">Khách hàng</th>
                        <th className="py-2 px-3 whitespace-nowrap">Phương tiện</th>
                        <th className="py-2 px-3 whitespace-nowrap">Loại lúa</th>
                        <th className="py-2 px-3 whitespace-nowrap">Mã lô</th>
                        <th className="py-2 px-3 text-right whitespace-nowrap">Số lượng (kg)</th>
                        <th className="py-2 px-3 text-right whitespace-nowrap">Trừ cọc</th>
                        <th className="py-2 pl-3 text-right whitespace-nowrap">Tạm ứng</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-950/5">
                      {reconcileResult.extraExcelRows.map(({ excelRow: r }) => (
                        <tr key={r.rowNumber}>
                          <td className="py-2 pr-3 font-bold text-indigo-700 tabular-nums">
                            {r.rowNumber}
                          </td>
                          <td className="py-2 px-3 text-slate-700">{r.dateDmy || '—'}</td>
                          <td className="py-2 px-3 text-slate-700">{r.buyerRaw || '—'}</td>
                          <td className="py-2 px-3 font-semibold text-slate-900">
                            {r.customerRaw || '—'}
                          </td>
                          <td className="py-2 px-3 text-slate-800">{r.vehicleRaw || '—'}</td>
                          <td className="py-2 px-3 text-slate-700">{r.riceVarietyRaw || '—'}</td>
                          <td className="py-2 px-3 font-mono text-slate-600">{r.lotCode || '—'}</td>
                          <td className="py-2 px-3 text-right font-bold tabular-nums">
                            {r.quantityKg ? formatNumberVi(r.quantityKg) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-slate-700">
                            {r.depositAmount ? formatNumberVi(r.depositAmount) : '0'}
                          </td>
                          <td className="py-2 pl-3 text-right tabular-nums text-slate-700">
                            {r.advanceAmount ? formatNumberVi(r.advanceAmount) : '0'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
