'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ExcelJS from 'exceljs';
import { compressImageForOcr } from '@/lib/dang-tai/compressImage';
import { MASTER_CUSTOMERS, normalizeCustomerName } from '@/lib/dang-tai/customers';
import { copyRichZaloToClipboard } from '@/lib/clipboard/richZaloCopy';
import {
  assignLotCodesByRowOrder,
  moveRowInList,
  reorderRowInList,
} from '@/lib/rice-intake/lot-code';
import {
  clearAllSlipImageBlobs,
  clearSlipDraftState,
  deleteSlipImageBlob,
  loadSlipDraftState,
  loadSlipImageBlobs,
  saveSlipDraftState,
  saveSlipImageBlob,
} from '@/lib/rice-intake/slip-draft-storage';
import {
  buildExcelClipboardPayload,
  buildSingleColumnClipboardText,
  DatePasteFormat,
  DEFAULT_BUYER_NAMES,
  EXCEL_COLUMN_DEFS,
  formatVehicleForExcel,
  normalizeNumericCellForExcel,
  PAYMENT_STATUS_SUGGESTIONS,
  SlipExcelRow,
  sortSlipExcelRowsByDate,
  STANDARD_VARIETY_SUGGESTIONS,
} from '@/lib/rice-intake/slip-to-excel-row';

interface ClientSlipRow extends SlipExcelRow {
  previewUrl?: string;
}

interface ScanFailureItem {
  fileName: string;
  error: string;
}

const QUICK_BUYER_CHIPS = ['KHÁNH', 'NHƠN', 'THỨC', 'MINH', 'ĐẠT', 'THUẬN', 'NHÂN', 'TẤN'] as const;
const MAX_BATCH_SIZE_PER_REQUEST = 6;

function createEmptyManualRow(defaultContractNo: string, defaultBuyer: string): ClientSlipRow {
  const randomId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();

  return {
    id: randomId,
    fileName: 'Nhập tay',
    soPhieu: null,
    gioCan: null,
    xuatNhap: 'Nhập',
    soHd: defaultContractNo.trim() || '00',
    ngayCan: `${dd}/${mm}/${yyyy}`,
    nhanVienThuMua: defaultBuyer.trim().toUpperCase(),
    khachHang: '',
    phuongTien: '',
    loaiLua: '',
    maLo: '',
    soLuongKg: '',
    giaLua: '',
    nganHang: 'CHƯA TT',
    maLau: '',
  };
}

function parseDmyToUtcDate(dmy: string): Date | null {
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yyyy = Number(m[3]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return new Date(Date.UTC(yyyy, mm - 1, dd));
}

async function copyPlainTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback textarea
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.left = '-99999px';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

export default function SlipToExcelView() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());
  const isDraftHydratedRef = useRef(false);

  const [rows, setRows] = useState<ClientSlipRow[]>([]);
  const [defaultContractNo, setDefaultContractNo] = useState('00');
  const [defaultBuyer, setDefaultBuyer] = useState('');
  const [datePasteFormat, setDatePasteFormat] = useState<DatePasteFormat>('iso');
  const [includeHeaders, setIncludeHeaders] = useState(false);
  const [autoLotCode, setAutoLotCode] = useState(true);
  const [lotStartSeq, setLotStartSeq] = useState(1);
  const [draggedRowIdx, setDraggedRowIdx] = useState<number | null>(null);
  const [dragOverRowIdx, setDragOverRowIdx] = useState<number | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<{ done: number; total: number } | null>(null);
  const [scanFailures, setScanFailures] = useState<ScanFailureItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);
  const [previewModalRow, setPreviewModalRow] = useState<ClientSlipRow | null>(null);
  const [copyAllStep, setCopyAllStep] = useState<0 | 1 | 2 | 3>(0);
  const hadWindowBlurRef = useRef(false);

  useEffect(() => {
    const tracked = previewUrlsRef.current;
    return () => {
      tracked.forEach((url) => URL.revokeObjectURL(url));
      tracked.clear();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const hydrateDraft = async () => {
      const saved = loadSlipDraftState();
      if (saved) {
        const blobs = await loadSlipImageBlobs(saved.rows.map((r) => r.id));
        if (cancelled) return;

        const restoredRows: ClientSlipRow[] = saved.rows.map((r) => {
          const blob = blobs[r.id];
          if (!blob) return r;
          const url = URL.createObjectURL(blob);
          previewUrlsRef.current.add(url);
          return { ...r, previewUrl: url };
        });

        setRows(restoredRows);
        setDefaultContractNo(saved.settings.defaultContractNo);
        setDefaultBuyer(saved.settings.defaultBuyer);
        setDatePasteFormat(saved.settings.datePasteFormat);
        setIncludeHeaders(saved.settings.includeHeaders);
        setAutoLotCode(saved.settings.autoLotCode);
        setLotStartSeq(saved.settings.lotStartSeq);
      } else {
        await Promise.resolve();
      }
      if (!cancelled) {
        isDraftHydratedRef.current = true;
      }
    };

    void hydrateDraft();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isDraftHydratedRef.current) return;
    saveSlipDraftState(rows, {
      defaultContractNo,
      defaultBuyer,
      datePasteFormat,
      includeHeaders,
      autoLotCode,
      lotStartSeq,
    });
  }, [rows, defaultContractNo, defaultBuyer, datePasteFormat, includeHeaders, autoLotCode, lotStartSeq]);

  useEffect(() => {
    if (!copyFeedback) return;
    const t = window.setTimeout(() => setCopyFeedback(null), 4000);
    return () => window.clearTimeout(t);
  }, [copyFeedback]);

  const masterCustomerSet = useMemo(
    () => new Set(MASTER_CUSTOMERS.map((c) => c.name)),
    []
  );

  const totalKg = useMemo(
    () =>
      rows.reduce((sum, r) => {
        const kg = typeof r.soLuongKg === 'number' && Number.isFinite(r.soLuongKg) ? r.soLuongKg : 0;
        return sum + kg;
      }, 0),
    [rows]
  );

  const missingBuyerCount = useMemo(
    () => rows.filter((r) => !r.nhanVienThuMua.trim()).length,
    [rows]
  );

  const handleScanFiles = useCallback(
    async (incomingFiles: FileList | File[]) => {
      const imageFiles = Array.from(incomingFiles).filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) return;

      setIsScanning(true);
      setScanFailures([]);
      setScanProgress({ done: 0, total: imageFiles.length });

      const newRows: ClientSlipRow[] = [];
      const newFailures: ScanFailureItem[] = [];

      try {
        for (let start = 0; start < imageFiles.length; start += MAX_BATCH_SIZE_PER_REQUEST) {
          const chunk = imageFiles.slice(start, start + MAX_BATCH_SIZE_PER_REQUEST);

          const compressedChunk = await Promise.all(
            chunk.map(async (file) => {
              const previewUrl = URL.createObjectURL(file);
              previewUrlsRef.current.add(previewUrl);
              const compressedBlob = await compressImageForOcr(file, 1600);
              const normalizedName = file.name || `phieu-can-${Date.now()}.jpg`;
              const uploadFile = new File([compressedBlob], normalizedName, {
                type: compressedBlob.type || 'image/jpeg',
              });
              return { uploadFile, compressedBlob, previewUrl, fileName: normalizedName };
            })
          );

          const formData = new FormData();
          formData.append('defaultContractNo', defaultContractNo.trim() || '00');
          formData.append('defaultBuyer', defaultBuyer.trim().toUpperCase());
          compressedChunk.forEach((item) => {
            formData.append('images', item.uploadFile);
          });

          const res = await fetch('/api/rice-intake/scan-slips', {
            method: 'POST',
            body: formData,
          });

          const data = await res.json().catch(() => null);
          if (!res.ok || !data?.results) {
            const errMsg = data?.error || `Lỗi máy chủ (${res.status})`;
            compressedChunk.forEach((item) => {
              URL.revokeObjectURL(item.previewUrl);
              previewUrlsRef.current.delete(item.previewUrl);
              newFailures.push({ fileName: item.fileName, error: errMsg });
            });
          } else {
            const results = data.results as Array<{
              fileName: string;
              success: boolean;
              row?: SlipExcelRow;
              error?: string;
            }>;

            results.forEach((item, idx) => {
              const localMeta = compressedChunk[idx];
              if (item.success && item.row) {
                if (localMeta?.compressedBlob) {
                  void saveSlipImageBlob(item.row.id, localMeta.compressedBlob);
                }
                newRows.push({
                  ...item.row,
                  previewUrl: localMeta?.previewUrl,
                });
              } else {
                if (localMeta?.previewUrl) {
                  URL.revokeObjectURL(localMeta.previewUrl);
                  previewUrlsRef.current.delete(localMeta.previewUrl);
                }
                newFailures.push({
                  fileName: item.fileName,
                  error: item.error || 'Không đọc được thông tin phiếu',
                });
              }
            });
          }

          setScanProgress({
            done: Math.min(start + chunk.length, imageFiles.length),
            total: imageFiles.length,
          });
        }

        if (newRows.length > 0) {
          setRows((prev) => {
            const sorted = sortSlipExcelRowsByDate([...prev, ...newRows]) as ClientSlipRow[];
            return autoLotCode ? assignLotCodesByRowOrder(sorted, { startSeq: lotStartSeq }) : sorted;
          });
        }
        if (newFailures.length > 0) {
          setScanFailures(newFailures);
        }
      } catch (err: unknown) {
        setScanFailures([
          {
            fileName: 'Quét phiếu cân',
            error: err instanceof Error ? err.message : 'Lỗi kết nối khi gửi ảnh lên AI',
          },
        ]);
      } finally {
        setIsScanning(false);
        setScanProgress(null);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    },
    [autoLotCode, defaultBuyer, defaultContractNo, lotStartSeq]
  );

  // Cho phép Ctrl+V dán trực tiếp ảnh chụp phiếu cân từ Zalo hoặc Snipping Tool
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        // Nếu người dùng đang gõ chữ vào ô input thì không chặn trừ khi clipboard có ảnh thật
        const hasImageFile = Array.from(e.clipboardData?.items || []).some((item) =>
          item.type.startsWith('image/')
        );
        if (!hasImageFile) return;
      }

      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        handleScanFiles(files);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [handleScanFiles]);

  const applyLotOrderIfEnabled = useCallback(
    (list: ClientSlipRow[]) =>
      autoLotCode ? assignLotCodesByRowOrder(list, { startSeq: lotStartSeq }) : list,
    [autoLotCode, lotStartSeq]
  );

  const updateRowField = <K extends keyof ClientSlipRow>(
    id: string,
    field: K,
    value: ClientSlipRow[K]
  ) => {
    setRows((prev) => {
      const updated = prev.map((row) => {
        if (row.id !== id) return row;
        if (field === 'soLuongKg') {
          const nextKg = value as number | '';
          const shouldSyncMaLau = row.maLau === undefined || row.maLau === row.soLuongKg;
          return {
            ...row,
            soLuongKg: nextKg,
            ...(shouldSyncMaLau ? { maLau: nextKg } : {}),
          };
        }
        return { ...row, [field]: value };
      });
      if (autoLotCode && (field === 'khachHang' || field === 'ngayCan')) {
        return assignLotCodesByRowOrder(updated, { startSeq: lotStartSeq });
      }
      return updated;
    });
  };

  const handleMoveRow = (index: number, direction: 'up' | 'down') => {
    setRows((prev) => applyLotOrderIfEnabled(moveRowInList(prev, index, direction)));
  };

  const handleReorderRow = (fromIndex: number, toIndex: number) => {
    setRows((prev) => applyLotOrderIfEnabled(reorderRowInList(prev, fromIndex, toIndex)));
  };

  const handleRecalculateLotCodes = () => {
    setRows((prev) => assignLotCodesByRowOrder(prev, { startSeq: lotStartSeq }));
  };

  const handleClearLotCodes = () => {
    setRows((prev) => prev.map((row) => ({ ...row, maLo: '' })));
  };

  const handleRemoveRow = (id: string) => {
    setRows((prev) => {
      const target = prev.find((r) => r.id === id);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
        previewUrlsRef.current.delete(target.previewUrl);
      }
      return applyLotOrderIfEnabled(prev.filter((r) => r.id !== id));
    });
    void deleteSlipImageBlob(id);
    if (previewModalRow?.id === id) {
      setPreviewModalRow(null);
    }
  };

  const handleClearAll = () => {
    rows.forEach((r) => {
      if (r.previewUrl) {
        URL.revokeObjectURL(r.previewUrl);
        previewUrlsRef.current.delete(r.previewUrl);
      }
    });
    clearSlipDraftState();
    void clearAllSlipImageBlobs();
    setRows([]);
    setScanFailures([]);
    setPreviewModalRow(null);
    setCopyFeedback(null);
  };

  const handleApplyDefaultBuyerToRows = (onlyEmpty: boolean) => {
    const cleanBuyer = defaultBuyer.trim().toUpperCase();
    if (!cleanBuyer) return;
    setRows((prev) =>
      prev.map((row) => {
        if (onlyEmpty && row.nhanVienThuMua.trim()) return row;
        return { ...row, nhanVienThuMua: cleanBuyer };
      })
    );
  };

  const handleFillContractNoAll = () => {
    const code = defaultContractNo.trim() || '00';
    setRows((prev) => prev.map((row) => ({ ...row, soHd: code })));
  };

  const runCopyAllStep = useCallback(
    async (step: 1 | 2 | 3) => {
      if (rows.length === 0) return;
      let text = '';
      let successMsg = '';
      if (step === 1) {
        const payload = buildExcelClipboardPayload(rows, {
          datePasteFormat,
          includeHeaders,
        });
        text = payload.excelPasteText;
        successMsg = `✅ Bước 1/3: Đã copy Cột A → I (${payload.rowCount} dòng). Sang Excel dán (Ctrl+V) vào cột A, rồi quay lại đây (hoặc bấm nút) để tự copy tiếp Cột O!`;
      } else if (step === 2) {
        text = buildSingleColumnClipboardText(rows, 'O');
        successMsg = `✅ Bước 2/3: Đã copy Cột O (CHƯA TT). Sang Excel dán (Ctrl+V) vào cột O, rồi quay lại đây (hoặc bấm nút) để tự copy tiếp Cột AK!`;
      } else {
        text = buildSingleColumnClipboardText(rows, 'AK');
        successMsg = `🎉 Hoàn tất 3/3: Đã copy Cột AK (MÃ LAU)! Sang Excel dán (Ctrl+V) vào cột AK là xong toàn bộ.`;
      }

      const ok = await copyPlainTextToClipboard(text);
      if (ok) {
        hadWindowBlurRef.current = false;
        setCopyAllStep(step);
        setCopyFeedback({ type: 'success', message: successMsg });
      } else {
        setCopyFeedback({
          type: 'error',
          message: `Trình duyệt chặn tự copy Bước ${step}/3 — vui lòng bấm trực tiếp nút "Tiếp Bước ${step}/3" bên trên.`,
        });
      }
    },
    [rows, datePasteFormat, includeHeaders]
  );

  const handleCopyAllThreeSteps = () => {
    if (copyAllStep === 1) {
      void runCopyAllStep(2);
    } else if (copyAllStep === 2) {
      void runCopyAllStep(3);
    } else {
      void runCopyAllStep(1);
    }
  };

  useEffect(() => {
    if (rows.length === 0) {
      setCopyAllStep(0);
    }
  }, [rows.length]);

  useEffect(() => {
    if (copyAllStep !== 1 && copyAllStep !== 2) return;
    const onBlur = () => {
      hadWindowBlurRef.current = true;
    };
    const onFocus = () => {
      if (!hadWindowBlurRef.current) return;
      hadWindowBlurRef.current = false;
      const nextStep = (copyAllStep + 1) as 2 | 3;
      void runCopyAllStep(nextStep);
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [copyAllStep, runCopyAllStep]);

  const handleCopyAllToExcel = async () => {
    if (rows.length === 0) return;
    const payload = buildExcelClipboardPayload(rows, {
      datePasteFormat,
      includeHeaders,
    });
    const ok = await copyPlainTextToClipboard(payload.excelPasteText);
    if (ok) {
      setCopyFeedback({
        type: 'success',
        message: `Đã copy ${payload.rowCount} dòng (giữ nguyên 100% font 14, đường kẻ ngang/dọc sẵn có của Excel và vẫn giữ số '00')! Qua Excel bấm Ctrl + V để dán.`,
      });
    } else {
      setCopyFeedback({
        type: 'error',
        message: 'Trình duyệt chặn ghi Clipboard. Vui lòng thử bấm lại hoặc dùng nút Tải Excel.',
      });
    }
  };

  const handleCopyHtmlTableToExcel = async () => {
    if (rows.length === 0) return;
    const payload = buildExcelClipboardPayload(rows, {
      datePasteFormat,
      includeHeaders,
    });
    const ok = await copyRichZaloToClipboard(payload.html, payload.plainText);
    if (ok) {
      setCopyFeedback({
        type: 'success',
        message: `Đã copy dạng bảng HTML (${payload.rowCount} dòng) để dán vào sheet mới chưa kẻ khung.`,
      });
    } else {
      setCopyFeedback({
        type: 'error',
        message: 'Trình duyệt chặn ghi Clipboard. Vui lòng thử nút Copy mặc định hoặc Tải Excel.',
      });
    }
  };

  const handleCopySingleColumn = async (column: 'O' | 'AK') => {
    if (rows.length === 0) return;
    const text = buildSingleColumnClipboardText(rows, column);
    const ok = await copyPlainTextToClipboard(text);
    if (ok) {
      setCopyFeedback({
        type: 'success',
        message:
          column === 'O'
            ? `Đã copy ${rows.length} dòng Cột O (CHƯA TT)! Bấm vào ô Cột O (NGÂN HÀNG) trên Excel rồi nhấn Ctrl + V để dán (không đè công thức K–N).`
            : `Đã copy ${rows.length} dòng Cột AK (MÃ LAU)! Bấm vào ô Cột AK (MÃ LAU) trên Excel rồi nhấn Ctrl + V để dán (không đè công thức ở giữa).`,
      });
    } else {
      setCopyFeedback({
        type: 'error',
        message: 'Trình duyệt chặn ghi Clipboard. Vui lòng thử bấm lại hoặc dùng nút Tải Excel.',
      });
    }
  };

  const handleCopySingleRow = async (row: ClientSlipRow) => {
    const payload = buildExcelClipboardPayload([row], {
      datePasteFormat,
      includeHeaders: false,
    });
    const ok = await copyPlainTextToClipboard(payload.excelPasteText);
    if (ok) {
      setCopiedRowId(row.id);
      window.setTimeout(() => {
        setCopiedRowId((curr) => (curr === row.id ? null : curr));
      }, 2000);
    }
  };

  const handleDownloadXlsx = async () => {
    if (rows.length === 0) return;

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('NHAP PHIEU CAN');

    const headers = EXCEL_COLUMN_DEFS.map((c) => c.label);
    const headerRow = ws.addRow(headers);
    headerRow.getCell(15).value = 'NGÂN HÀNG';
    headerRow.getCell(37).value = 'MÃ LAU';
    headerRow.font = { bold: true, size: 11 };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFE2E8F0' },
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });

    rows.forEach((r) => {
      const dateObj = parseDmyToUtcDate(r.ngayCan);
      const qtyStr = normalizeNumericCellForExcel(r.soLuongKg);
      const priceStr = normalizeNumericCellForExcel(r.giaLua);

      const added = ws.addRow([
        (r.soHd || '00').trim() || '00',
        dateObj ?? r.ngayCan.trim(),
        r.nhanVienThuMua.trim().toUpperCase(),
        r.khachHang.trim().toUpperCase(),
        r.phuongTien.trim().toUpperCase(),
        r.loaiLua.trim().toUpperCase(),
        r.maLo.trim().toUpperCase(),
        qtyStr ? Number(qtyStr) : '',
        priceStr ? Number(priceStr) : '',
      ]);

      added.getCell(1).numFmt = '@';
      added.getCell(1).alignment = { horizontal: 'center' };
      if (dateObj) {
        added.getCell(2).numFmt = 'dd/mm/yyyy';
        added.getCell(2).alignment = { horizontal: 'center' };
      }
      added.getCell(7).numFmt = '@';
      if (qtyStr) {
        added.getCell(8).numFmt = '#,##0';
        added.getCell(8).alignment = { horizontal: 'right' };
      }
      if (priceStr) {
        added.getCell(9).numFmt = '#,##0';
        added.getCell(9).alignment = { horizontal: 'right' };
      }
      added.getCell(15).value = (r.nganHang ?? 'CHƯA TT').trim().toUpperCase() || 'CHƯA TT';
      const maLauStr = normalizeNumericCellForExcel(r.maLau ?? r.soLuongKg);
      if (maLauStr) {
        added.getCell(37).value = Number(maLauStr);
        added.getCell(37).numFmt = '#,##0';
        added.getCell(37).alignment = { horizontal: 'right' };
      }
    });

    ws.columns = [
      { width: 10 },
      { width: 14 },
      { width: 20 },
      { width: 28 },
      { width: 16 },
      { width: 14 },
      { width: 18 },
      { width: 16 },
      { width: 16 },
    ];

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    a.download = `Nhap_Phieu_Can_${stamp}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Datalist gợi ý dùng chung cho bảng */}
      <datalist id="buyer-suggestions">
        {DEFAULT_BUYER_NAMES.map((buyer) => (
          <option key={buyer} value={buyer} />
        ))}
      </datalist>

      <datalist id="master-customer-list">
        {MASTER_CUSTOMERS.map((c) => (
          <option key={c.name} value={c.name} />
        ))}
      </datalist>

      <datalist id="variety-suggestions">
        {STANDARD_VARIETY_SUGGESTIONS.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>

      <datalist id="payment-status-suggestions">
        {PAYMENT_STATUS_SUGGESTIONS.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>

      {/* Panel đầu: Upload phiếu cân + Cài đặt mặc định */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                Quét Phiếu Cân → Copy Dán Excel (Cột A → I)
              </h1>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                Không ảnh hưởng tab Đăng Tài
              </span>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-slate-500">
              Thả ảnh phiếu cân vào hoặc bấm <kbd className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-700">Ctrl + V</kbd> ảnh từ Zalo — AI tự đọc ngày cân, khách hàng, phương tiện, loại lúa và số lượng (kg).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleScanFiles(e.target.files);
                }
              }}
            />
            <button
              type="button"
              disabled={isScanning}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition-all hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-60 cursor-pointer"
            >
              <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
              <span>
                {isScanning && scanProgress
                  ? `Đang quét ${scanProgress.done}/${scanProgress.total} phiếu...`
                  : 'Chọn Nhiều Ảnh Phiếu Cân'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                setRows((prev) => [...prev, createEmptyManualRow(defaultContractNo, defaultBuyer)])
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-700 shadow-2xs transition-all hover:bg-slate-50 hover:border-slate-400 cursor-pointer"
            >
              <span>+ Thêm Dòng Tay</span>
            </button>
          </div>
        </div>

        {/* Vùng kéo thả ảnh */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files?.length) {
              handleScanFiles(e.dataTransfer.files);
            }
          }}
          onClick={() => !isScanning && fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`mt-4 flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition-all cursor-pointer ${
            isDragging
              ? 'border-emerald-500 bg-emerald-50/70'
              : 'border-slate-300 bg-slate-50/70 hover:border-emerald-400 hover:bg-emerald-50/30'
          }`}
        >
          <p className="text-sm font-bold text-slate-700">
            {isScanning && scanProgress
              ? `⏳ AI đang đọc ${scanProgress.done}/${scanProgress.total} phiếu cân, vui lòng đợi...`
              : 'Kéo thả nhiều ảnh phiếu cân vào đây, bấm để chọn file, hoặc nhấn Ctrl + V để dán ảnh'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Tự nén ảnh dung lượng lớn để đọc nhanh • Hỗ trợ JPG, PNG, WEBP
          </p>
        </div>

        {/* Thanh thiết lập mặc định cho Cột A, Cột B, Cột C */}
        <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 md:grid-cols-12">
          {/* Cột A: Số HĐ mặc định */}
          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Cột A · Số HĐ Mặc Định
            </label>
            <div className="mt-1.5 flex items-center gap-1.5">
              <input
                type="text"
                value={defaultContractNo}
                onChange={(e) => setDefaultContractNo(e.target.value)}
                placeholder="00"
                className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center font-mono text-sm font-bold text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none"
              />
              {rows.length > 0 && (
                <button
                  type="button"
                  onClick={handleFillContractNoAll}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  title="Điền Số HĐ mặc định vào tất cả dòng trong bảng"
                >
                  Áp dụng hết
                </button>
              )}
            </div>
          </div>

          {/* Cột C: Nhân viên thu mua */}
          <div className="md:col-span-5">
            <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Cột C · Nhân Viên Thu Mua (chọn nhanh hoặc gõ tên)
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                list="buyer-suggestions"
                value={defaultBuyer}
                onChange={(e) => setDefaultBuyer(e.target.value.toUpperCase())}
                placeholder="VD: KHÁNH, NHƠN, THỨC..."
                className="min-w-[170px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-bold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none"
              />
              {rows.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={!defaultBuyer.trim()}
                    onClick={() => handleApplyDefaultBuyerToRows(true)}
                    className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-45 cursor-pointer"
                  >
                    Điền dòng trống
                  </button>
                  <button
                    type="button"
                    disabled={!defaultBuyer.trim()}
                    onClick={() => handleApplyDefaultBuyerToRows(false)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
                  >
                    Ghi đè hết
                  </button>
                </>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {QUICK_BUYER_CHIPS.map((name) => {
                const isSelected = defaultBuyer.trim().toUpperCase() === name;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setDefaultBuyer(name)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'border border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700'
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cột B: Định dạng ngày khi copy */}
          <div className="md:col-span-4">
            <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Cột B · Kiểu Ngày Khi Copy Sang Excel
            </label>
            <select
              value={datePasteFormat}
              onChange={(e) => setDatePasteFormat(e.target.value as DatePasteFormat)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:text-sm font-semibold text-slate-800 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none"
            >
              <option value="iso">Chuẩn Excel mọi máy (2026-12-05 → không bị đảo tháng/ngày)</option>
              <option value="dmy">Định dạng Ngày/Tháng/Năm (05/12/2026)</option>
              <option value="dmy-text">Chữ DD/MM/YYYY nguyên văn (không cho Excel tự đổi)</option>
            </select>
            <label className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeHeaders}
                onChange={(e) => setIncludeHeaders(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Copy kèm dòng tiêu đề cột A–I (tắt khi dán nối tiếp vào file cũ)</span>
            </label>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoLotCode}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setAutoLotCode(next);
                    if (next) {
                      setRows((prev) => assignLotCodesByRowOrder(prev, { startSeq: lotStartSeq }));
                    }
                  }}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Tự đánh Mã Lô theo thứ tự (A–Z theo từng NCC)</span>
              </label>

              <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                <span>STT từ:</span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={lotStartSeq}
                  onChange={(e) => {
                    const nextSeq = Math.max(1, Math.min(99, Number(e.target.value) || 1));
                    setLotStartSeq(nextSeq);
                    if (autoLotCode) {
                      setRows((prev) => assignLotCodesByRowOrder(prev, { startSeq: nextSeq }));
                    }
                  }}
                  className="w-12 rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-center font-mono text-xs font-bold text-slate-800 outline-none focus:border-emerald-500"
                  title="Số thứ tự bắt đầu (VD: nhập 2 nếu trong ngày đã có lô 01 ở file Excel)"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Thông báo lỗi từng file nếu có */}
      {scanFailures.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          <div className="flex items-center justify-between gap-2">
            <p className="font-bold">
              Có {scanFailures.length} ảnh không đọc được trọn vẹn:
            </p>
            <button
              type="button"
              onClick={() => setScanFailures([])}
              className="text-xs font-bold text-rose-700 hover:underline cursor-pointer"
            >
              Đóng cảnh báo
            </button>
          </div>
          <ul className="mt-1.5 list-disc pl-5 text-xs space-y-0.5">
            {scanFailures.map((item, idx) => (
              <li key={`${item.fileName}-${idx}`}>
                <span className="font-semibold">{item.fileName}:</span> {item.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Thanh hành động & bảng 9 cột A..I */}
      {rows.length > 0 ? (
        <section className="rounded-2xl border border-slate-200/90 bg-white shadow-xs overflow-hidden">
          {/* Toolbar thống kê & nút Copy */}
          <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white tabular-nums">
                {rows.length} phiếu
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800 tabular-nums">
                Tổng trọng lượng: {totalKg.toLocaleString('vi-VN')} kg
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                💾 Tự lưu khi tải lại trang
              </span>
              {missingBuyerCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">
                  ⚠ {missingBuyerCount} dòng chưa điền NV Thu Mua
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setRows((prev) =>
                    applyLotOrderIfEnabled(sortSlipExcelRowsByDate(prev) as ClientSlipRow[])
                  )
                }
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                title="Sắp xếp tăng dần theo Cột B (Ngày cân)"
              >
                ⇅ Xếp Theo Ngày Cân
              </button>

              <button
                type="button"
                onClick={handleRecalculateLotCodes}
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                title="Đánh lại toàn bộ Mã Lô từ 01 theo thứ tự dòng hiện tại"
              >
                🏷️ Đánh Lại Mã Lô
              </button>

              <button
                type="button"
                onClick={handleClearLotCodes}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                title="Xóa trống toàn bộ cột Mã Lô"
              >
                Xóa Mã Lô
              </button>

              <button
                type="button"
                onClick={handleDownloadXlsx}
                className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100 cursor-pointer"
              >
                📥 Tải File Excel (.xlsx)
              </button>

              <button
                type="button"
                onClick={handleClearAll}
                className="rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
              >
                🗑️ Xóa Hết
              </button>

              <button
                type="button"
                onClick={handleCopyHtmlTableToExcel}
                title="Chỉ dùng khi dán vào file Excel trắng chưa kẻ ô sẵn"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Copy Kèm Bảng (HTML)
              </button>

              <button
                type="button"
                onClick={() => handleCopySingleColumn('O')}
                title="Copy riêng Cột O (CHƯA TT) để dán vào ô O trên Excel mà không đụng công thức K–N"
                className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
              >
                📋 Copy Cột O (CHƯA TT)
              </button>

              <button
                type="button"
                onClick={() => handleCopySingleColumn('AK')}
                title="Copy riêng Cột AK (MÃ LAU) để dán vào ô AK trên Excel"
                className="rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-900 hover:bg-indigo-100 cursor-pointer"
              >
                📋 Copy Cột AK (MÃ LAU)
              </button>

              <button
                type="button"
                onClick={handleCopyAllToExcel}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs sm:text-sm font-black text-white shadow-sm transition-all hover:bg-emerald-700 active:scale-[0.98] cursor-pointer"
              >
                <span>📋 Copy Cột A → I ({rows.length} dòng)</span>
              </button>

              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleCopyAllThreeSteps}
                  title="Bấm 1 nút để copy lần lượt A→I, Cột O (CHƯA TT) và Cột AK (MÃ LAU) — tự động chuyển bước khi bạn quay lại từ Excel"
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs sm:text-sm font-black text-white shadow-sm transition-all active:scale-[0.98] cursor-pointer ${
                    copyAllStep === 1 || copyAllStep === 2
                      ? 'bg-teal-600 hover:bg-teal-700 ring-2 ring-teal-300'
                      : 'bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  <span>
                    {copyAllStep === 1
                      ? '⏭️ Tiếp Bước 2/3: Copy Cột O'
                      : copyAllStep === 2
                        ? '⏭️ Tiếp Bước 3/3: Copy Cột AK'
                        : `⚡ Copy Tất Cả (A→I · O · AK)`}
                  </span>
                </button>
                {(copyAllStep === 1 || copyAllStep === 2) && (
                  <button
                    type="button"
                    onClick={() => setCopyAllStep(0)}
                    title="Đặt lại từ Bước 1 (A→I)"
                    className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    ↺
                  </button>
                )}
              </div>
            </div>
          </div>

          {copyFeedback && (
            <div
              className={`border-b px-4 py-2.5 text-xs sm:text-sm font-bold ${
                copyFeedback.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              <div>
                {copyFeedback.type === 'success' ? '✅ ' : '⚠ '}
                {copyFeedback.message}
              </div>
              {copyFeedback.type === 'success' && (
                <p className="mt-1 text-[11px] font-medium text-emerald-700">
                  Mẹo: Nếu trong Excel bạn đang <strong>ẩn cột F → AK</strong>, các cột Loại lúa (F), Mã lô (G), Số lượng (H), Giá (I) vẫn đã được dán đúng vào ô ẩn đó (bấm Unhide cột F–I là thấy).
                </p>
              )}
            </div>
          )}

          {/* Bảng 9 cột A -> I cho phép sửa trực tiếp từng ô */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1160px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/90 text-[11px] font-extrabold uppercase tracking-wide text-slate-700">
                  <th className="w-20 px-2 py-2.5 text-center">Thứ tự</th>
                  <th className="w-20 px-2 py-2.5 text-center">
                    <span className="block text-[10px] text-emerald-700">Cột A</span>
                    SỐ HĐ
                  </th>
                  <th className="w-32 px-2 py-2.5">
                    <span className="block text-[10px] text-emerald-700">Cột B</span>
                    NGÀY CÂN
                  </th>
                  <th className="w-36 px-2 py-2.5">
                    <span className="block text-[10px] text-emerald-700">Cột C</span>
                    NV THU MUA
                  </th>
                  <th className="min-w-[200px] px-2 py-2.5">
                    <span className="block text-[10px] text-emerald-700">Cột D</span>
                    KHÁCH HÀNG
                  </th>
                  <th className="w-34 px-2 py-2.5">
                    <span className="block text-[10px] text-emerald-700">Cột E</span>
                    PHƯƠNG TIỆN
                  </th>
                  <th className="w-30 px-2 py-2.5">
                    <span className="block text-[10px] text-emerald-700">Cột F</span>
                    LOẠI LÚA
                  </th>
                  <th className="w-32 px-2 py-2.5">
                    <span className="block text-[10px] text-emerald-700">Cột G</span>
                    MÃ LÔ
                  </th>
                  <th className="w-32 px-2 py-2.5 text-right">
                    <span className="block text-[10px] text-emerald-700">Cột H</span>
                    SỐ LƯỢNG (KG)
                  </th>
                  <th className="w-28 px-2 py-2.5 text-right">
                    <span className="block text-[10px] text-slate-500">Cột I</span>
                    GIÁ LÚA
                  </th>
                  <th className="w-28 px-2 py-2.5">
                    <span className="block text-[10px] text-amber-700">Cột O</span>
                    NGÂN HÀNG
                  </th>
                  <th className="w-28 px-2 py-2.5 text-right">
                    <span className="block text-[10px] text-indigo-700">Cột AK</span>
                    MÃ LAU
                  </th>
                  <th className="w-28 px-2.5 py-2.5 text-center">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80">
                {rows.map((row, idx) => {
                  const isMatchedCustomer = masterCustomerSet.has(row.khachHang.trim().toUpperCase());
                  const missingDate = !row.ngayCan.trim();
                  const missingBuyer = !row.nhanVienThuMua.trim();

                  return (
                    <tr
                      key={row.id}
                      onDragOver={(e) => {
                        if (draggedRowIdx === null) return;
                        e.preventDefault();
                        if (dragOverRowIdx !== idx) setDragOverRowIdx(idx);
                      }}
                      onDrop={(e) => {
                        if (draggedRowIdx === null) return;
                        e.preventDefault();
                        handleReorderRow(draggedRowIdx, idx);
                        setDraggedRowIdx(null);
                        setDragOverRowIdx(null);
                      }}
                      onDragEnd={() => {
                        setDraggedRowIdx(null);
                        setDragOverRowIdx(null);
                      }}
                      className={`transition-colors ${
                        dragOverRowIdx === idx && draggedRowIdx !== idx
                          ? 'bg-emerald-50 ring-2 ring-inset ring-emerald-400'
                          : draggedRowIdx === idx
                          ? 'opacity-55 bg-slate-100'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-1.5 py-1.5">
                        <div className="flex items-center justify-center gap-1">
                          <span
                            draggable
                            onDragStart={(e) => {
                              setDraggedRowIdx(idx);
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', String(idx));
                            }}
                            title="Kéo thả để đổi thứ tự dòng"
                            className="cursor-grab active:cursor-grabbing rounded px-1 py-0.5 text-xs font-bold text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 select-none"
                          >
                            ⋮⋮
                          </span>
                          <span className="w-5 text-center font-mono text-xs font-bold text-slate-600">
                            {idx + 1}
                          </span>
                          <div className="flex flex-col leading-none">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMoveRow(idx, 'up')}
                              title="Đưa dòng này lên trước (Mã lô đánh số trước)"
                              className="rounded px-1 py-0.5 text-[10px] font-bold text-slate-500 hover:bg-emerald-100 hover:text-emerald-800 disabled:opacity-25 disabled:pointer-events-none cursor-pointer"
                            >
                              ▲
                            </button>
                            <button
                              type="button"
                              disabled={idx === rows.length - 1}
                              onClick={() => handleMoveRow(idx, 'down')}
                              title="Đưa dòng này xuống sau"
                              className="rounded px-1 py-0.5 text-[10px] font-bold text-slate-500 hover:bg-emerald-100 hover:text-emerald-800 disabled:opacity-25 disabled:pointer-events-none cursor-pointer"
                            >
                              ▼
                            </button>
                          </div>
                        </div>
                      </td>

                      {/* Cột A: SỐ HĐ */}
                      <td className="px-1.5 py-1.5">
                        <input
                          type="text"
                          value={row.soHd}
                          onChange={(e) => updateRowField(row.id, 'soHd', e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-center font-mono text-xs font-bold text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none"
                        />
                      </td>

                      {/* Cột B: NGÀY CÂN */}
                      <td className="px-1.5 py-1.5">
                        <input
                          type="text"
                          value={row.ngayCan}
                          onChange={(e) => updateRowField(row.id, 'ngayCan', e.target.value)}
                          placeholder="DD/MM/YYYY"
                          className={`w-full rounded-lg border px-2 py-1.5 font-mono text-xs font-semibold tabular-nums outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 ${
                            missingDate
                              ? 'border-rose-300 bg-rose-50/60 text-rose-900'
                              : 'border-slate-200 bg-white text-slate-900'
                          }`}
                        />
                      </td>

                      {/* Cột C: NV THU MUA */}
                      <td className="px-1.5 py-1.5">
                        <input
                          type="text"
                          list="buyer-suggestions"
                          value={row.nhanVienThuMua}
                          onChange={(e) =>
                            updateRowField(row.id, 'nhanVienThuMua', e.target.value.toUpperCase())
                          }
                          placeholder="Chọn / gõ tên..."
                          className={`w-full rounded-lg border px-2 py-1.5 text-xs font-bold outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 ${
                            missingBuyer
                              ? 'border-amber-300 bg-amber-50/50 text-slate-900'
                              : 'border-slate-200 bg-white text-slate-900'
                          }`}
                        />
                      </td>

                      {/* Cột D: KHÁCH HÀNG */}
                      <td className="px-1.5 py-1.5">
                        <input
                          type="text"
                          list="master-customer-list"
                          value={row.khachHang}
                          onChange={(e) =>
                            updateRowField(row.id, 'khachHang', e.target.value.toUpperCase())
                          }
                          onBlur={(e) => {
                            const normalized = normalizeCustomerName(e.target.value);
                            if (normalized && normalized !== row.khachHang) {
                              updateRowField(row.id, 'khachHang', normalized);
                            }
                          }}
                          placeholder="Tên nhà cung cấp..."
                          className={`w-full rounded-lg border px-2 py-1.5 text-xs font-bold outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 ${
                            isMatchedCustomer
                              ? 'border-emerald-300 bg-emerald-50/25 text-emerald-950'
                              : 'border-slate-200 bg-white text-slate-900'
                          }`}
                        />
                      </td>

                      {/* Cột E: PHƯƠNG TIỆN */}
                      <td className="px-1.5 py-1.5">
                        <input
                          type="text"
                          value={row.phuongTien}
                          onChange={(e) =>
                            updateRowField(row.id, 'phuongTien', e.target.value.toUpperCase())
                          }
                          onBlur={(e) => {
                            const formatted = formatVehicleForExcel(e.target.value);
                            if (formatted && formatted !== row.phuongTien) {
                              updateRowField(row.id, 'phuongTien', formatted);
                            }
                          }}
                          placeholder="55G 12345 / Ghe..."
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs font-bold text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none"
                        />
                      </td>

                      {/* Cột F: LOẠI LÚA */}
                      <td className="px-1.5 py-1.5">
                        <input
                          type="text"
                          list="variety-suggestions"
                          value={row.loaiLua}
                          onChange={(e) =>
                            updateRowField(row.id, 'loaiLua', e.target.value.toUpperCase())
                          }
                          placeholder="OM18 / ĐT8..."
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none"
                        />
                      </td>

                      {/* Cột G: MÃ LÔ (tùy chọn) */}
                      <td className="px-1.5 py-1.5">
                        <input
                          type="text"
                          value={row.maLo}
                          onChange={(e) =>
                            updateRowField(row.id, 'maLo', e.target.value.toUpperCase())
                          }
                          placeholder="Để trống..."
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs font-semibold text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none"
                        />
                      </td>

                      {/* Cột H: SỐ LƯỢNG (KG) */}
                      <td className="px-1.5 py-1.5">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={row.soLuongKg}
                          onChange={(e) => {
                            const raw = e.target.value;
                            updateRowField(
                              row.id,
                              'soLuongKg',
                              raw === '' ? '' : Math.max(0, Math.round(Number(raw) || 0))
                            );
                          }}
                          placeholder="0"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs font-black text-slate-900 tabular-nums focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none"
                        />
                      </td>

                      {/* Cột I: GIÁ LÚA (tùy chọn) */}
                      <td className="px-1.5 py-1.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={row.giaLua}
                          onChange={(e) => updateRowField(row.id, 'giaLua', e.target.value)}
                          placeholder="Để trống..."
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs font-semibold text-slate-800 placeholder:font-sans placeholder:text-slate-400 tabular-nums focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none"
                        />
                      </td>

                      {/* Cột O: NGÂN HÀNG (mặc định CHƯA TT) */}
                      <td className="px-1.5 py-1.5">
                        <input
                          type="text"
                          list="payment-status-suggestions"
                          value={row.nganHang ?? 'CHƯA TT'}
                          onChange={(e) =>
                            updateRowField(row.id, 'nganHang', e.target.value.toUpperCase())
                          }
                          placeholder="CHƯA TT"
                          className="w-full rounded-lg border border-amber-200 bg-amber-50/40 px-2 py-1.5 text-xs font-bold text-amber-950 focus:border-amber-500 focus:ring-2 focus:ring-amber-100 outline-none"
                        />
                      </td>

                      {/* Cột AK: MÃ LAU (mặc định = SỐ LƯỢNG KG) */}
                      <td className="px-1.5 py-1.5">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={row.maLau ?? row.soLuongKg}
                          onChange={(e) => {
                            const raw = e.target.value;
                            updateRowField(
                              row.id,
                              'maLau',
                              raw === '' ? '' : Math.max(0, Math.round(Number(raw) || 0))
                            );
                          }}
                          placeholder="0"
                          className="w-full rounded-lg border border-indigo-200 bg-indigo-50/35 px-2 py-1.5 text-right font-mono text-xs font-bold text-indigo-950 tabular-nums focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
                        />
                      </td>

                      {/* Thao tác */}
                      <td className="px-2 py-1.5">
                        <div className="flex items-center justify-center gap-1">
                          {row.previewUrl && (
                            <button
                              type="button"
                              onClick={() => setPreviewModalRow(row)}
                              title={`Xem lại ảnh gốc (${row.fileName})`}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                            >
                              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                              </svg>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleCopySingleRow(row)}
                            title="Copy riêng 1 dòng này (A → I)"
                            className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                              copiedRowId === row.id
                                ? 'border-emerald-400 bg-emerald-100 text-emerald-800'
                                : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700'
                            }`}
                          >
                            {copiedRowId === row.id ? '✓' : 'Copy'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.id)}
                            title="Xóa dòng này"
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                          >
                            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 text-center text-sm text-slate-500 shadow-2xs">
          Chưa có phiếu cân nào. Chọn nhiều ảnh phiếu cân ở trên để AI điền sẵn 9 cột A → I cho bạn copy dán thẳng vào Excel.
        </section>
      )}

      {/* Modal xem đối chiếu ảnh phiếu cân gốc */}
      {previewModalRow && previewModalRow.previewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
          onClick={() => setPreviewModalRow(null)}
        >
          <div
            className="max-h-[92vh] w-full max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Đối chiếu ảnh phiếu cân: {previewModalRow.fileName}
                </h3>
                <p className="text-xs text-slate-500">
                  {previewModalRow.ngayCan || '—'} · {previewModalRow.khachHang || '—'} · {previewModalRow.phuongTien || '—'} ·{' '}
                  {previewModalRow.soLuongKg ? `${Number(previewModalRow.soLuongKg).toLocaleString('vi-VN')} kg` : '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModalRow(null)}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
            </div>
            <div className="max-h-[78vh] overflow-auto bg-slate-900/5 p-4 text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewModalRow.previewUrl}
                alt={previewModalRow.fileName}
                className="mx-auto max-h-[72vh] rounded-lg object-contain shadow-sm"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
