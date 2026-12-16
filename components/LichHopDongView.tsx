'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDaysIso,
  formatDmyVi,
  formatNumberVi,
  getTodayVietnamIso,
  isEditableDate,
} from '@/lib/lich-hop-dong/date-utils';
import { sortByPaddyType } from '@/lib/lich-hop-dong/row-order';
import { LichHopDongRow } from '@/lib/lich-hop-dong/types';
import {
  autoFillRowOnSupplierSelect,
  autoFillRowsFromContracts,
  buildContractRowDedupeKey,
  ContractWorkbookEntry,
  contractEntryToLichRow,
  createMissingKcsRows,
  parseContractWorkbookForSchedule,
} from '@/lib/lich-hop-dong/contract-workbook';
import {
  ScannedScheduleRow,
  scannedScheduleToLichRows,
} from '@/lib/lich-hop-dong/scan-image';
import ContractAutoFillTab from './ContractAutoFillTab';
import {
  RECEIVING_KCS_OPTIONS,
  SCHEDULE_NOTE_OPTIONS,
} from '@/lib/lich-hop-dong/kcs-options';
import ContractSupplierCombobox from './ContractSupplierCombobox';

type Banner = { type: 'success' | 'error'; text: string } | null;

const INPUT_CLS =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-400 focus:outline-none disabled:border-transparent disabled:bg-transparent disabled:text-slate-800';

function createEmptyRow(): LichHopDongRow {
  return {
    id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kcs: '',
    receivingKcs: '',
    supplier: '',
    contractNo: '',
    season: 'Vụ Hè Thu',
    riceType: 'LÚA KHÔ OM18',
    quantityKg: 0,
    pricePerKg: 0,
    location: '',
    note: '',
    receiveVehicle: '',
  };
}

export default function LichHopDongView() {
  const todayIso = useMemo(() => getTodayVietnamIso(), []);
  const tomorrowIso = useMemo(() => addDaysIso(todayIso, 1), [todayIso]);

  // Hôm nay nhập lịch cho ngày mai, nên mặc định mở ngày mai
  const [date, setDate] = useState<string>(tomorrowIso);
  const [rows, setRows] = useState<LichHopDongRow[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);
  const [supplierOptions, setSupplierOptions] = useState<string[]>([]);
  const [kcsOptions, setKcsOptions] = useState<string[]>([]);
  const [contractEntries, setContractEntries] = useState<ContractWorkbookEntry[]>([]);
  const [contractFileName, setContractFileName] = useState<string>('');
  const [isLoadingContractFile, setIsLoadingContractFile] = useState(false);
  const [isScanningImage, setIsScanningImage] = useState(false);
  const [activeHelperTab, setActiveHelperTab] = useState<'add_supplier' | 'auto_fill'>('auto_fill');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const contractFileInputRef = useRef<HTMLInputElement>(null);
  const scheduleImageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/lich-hop-dong/options', { cache: 'no-store' })
      .then((r) => r.json())
      .then((res: { success?: boolean; data?: { suppliers: string[]; kcs: string[] } }) => {
        if (res.success && res.data) {
          setSupplierOptions(res.data.suppliers);
          setKcsOptions(res.data.kcs);
        }
      })
      .catch(() => undefined);

    // Tự động nạp sẵn file Hợp Đồng trên server để hỗ trợ tự điền NCC / Giá / Địa điểm
    let cancelled = false;
    fetch(`/api/bao-cao-hop-dong/sample?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((buffer) => {
        if (cancelled || !buffer) return;
        const parsed = parseContractWorkbookForSchedule(buffer);
        if (parsed.entries.length > 0) {
          setContractEntries((prev) => (prev.length > 0 ? prev : parsed.entries));
          setContractFileName((prev) => prev || 'HỢP ĐỒNG LÚA NĂM 2026.xlsx');
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  const editable = isEditableDate(date, todayIso);
  const day2Iso = addDaysIso(todayIso, 2);
  const day3Iso = addDaysIso(todayIso, 3);
  const matchingContractsForDate = useMemo(
    () => contractEntries.filter((e) => e.expectedDate === date),
    [contractEntries, date]
  );

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setBanner(null);

    fetch(`/api/lich-hop-dong?date=${date}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((res: { success?: boolean; data?: { rows: LichHopDongRow[] }; error?: string }) => {
        if (cancelled) return;
        if (!res.success || !res.data) throw new Error(res.error || 'Không tải được lịch');
        setRows(res.data.rows);
        setDirty(false);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Lỗi tải lịch' });
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [date, reloadKey]);

  const changeDate = (next: string) => {
    if (!next || next === date) return;
    if (dirty && !window.confirm('Có thay đổi chưa lưu. Bỏ qua và chuyển ngày?')) return;
    setDate(next);
  };

  const updateRow = (id: string, patch: Partial<LichHopDongRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setDirty(true);
  };

  const addRow = () => {
    setRows((prev) => [...prev, createEmptyRow()]);
    setDirty(true);
  };

  const removeRow = (id: string) => {
    if (!window.confirm('Xóa dòng này?')) return;
    setRows((prev) => prev.filter((r) => r.id !== id));
    setDirty(true);
  };

  const moveRow = (index: number, direction: -1 | 1) => {
    setRows((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const current = next[index];
      next[index] = next[target];
      next[target] = current;
      return next;
    });
    setDirty(true);
  };

  const sortRows = () => {
    setRows((prev) => sortByPaddyType(prev));
    setDirty(true);
  };

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          kg: acc.kg + r.quantityKg,
          amount: acc.amount + r.quantityKg * r.pricePerKg,
        }),
        { kg: 0, amount: 0 }
      ),
    [rows]
  );

  const handleSave = async () => {
    if (!editable) return;
    setIsSaving(true);
    setBanner(null);
    try {
      const res = await fetch('/api/lich-hop-dong', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, rows }),
      });
      const data = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) throw new Error(data.error || 'Lưu thất bại');
      setDirty(false);
      setBanner({ type: 'success', text: `Đã lưu lịch nhận hàng ngày ${formatDmyVi(date)}.` });
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Lỗi lưu lịch' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (dirty && !window.confirm('Có thay đổi chưa lưu. Đọc file sẽ ghi đè các ngày trong file. Tiếp tục?')) {
      return;
    }
    setIsImporting(true);
    setBanner(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/lich-hop-dong/import', { method: 'POST', body: form });
      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        data?: {
          saved: Array<{ date: string; count: number }>;
          skippedPast: string[];
          warnings: string[];
        };
      };
      if (!res.ok || !data.success || !data.data) {
        throw new Error(data.error || 'Đọc file lịch thất bại');
      }
      const { saved, skippedPast, warnings } = data.data;
      const parts: string[] = [];
      parts.push(
        saved.length > 0
          ? `Đã lưu: ${saved.map((s) => `${formatDmyVi(s.date)} (${s.count} dòng)`).join(', ')}.`
          : 'Không có ngày nào được lưu.'
      );
      if (skippedPast.length > 0) {
        parts.push(`Bỏ qua ngày đã qua: ${skippedPast.map(formatDmyVi).join(', ')}.`);
      }
      if (warnings.length > 0) parts.push(`Cảnh báo: ${warnings.join('; ')}.`);
      setBanner({ type: warnings.length > 0 ? 'error' : 'success', text: parts.join(' ') });
      if (saved.some((s) => s.date === date)) setReloadKey((k) => k + 1);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Lỗi đọc file lịch' });
    } finally {
      setIsImporting(false);
    }
  };

  const applyContractEntriesForDate = (
    entriesToFilter: ContractWorkbookEntry[],
    targetDate: string,
    sourceLabel: string
  ) => {
    const matched = entriesToFilter.filter((en) => en.expectedDate === targetDate);
    if (matched.length === 0) {
      setBanner({
        type: 'success',
        text: `Đã nạp ${sourceLabel} (${entriesToFilter.length} HĐ MỚI / ĐANG NHẬN). Không có dòng nào có ngày nhận dự kiến ${formatDmyVi(targetDate)} — bạn có thể chọn thêm nhà cung cấp ở ô bên dưới.`,
      });
      return;
    }

    const existingKeys = new Set(rows.map((r) => buildContractRowDedupeKey(r)));
    const newRows: LichHopDongRow[] = [];
    let skipped = 0;

    for (const entry of matched) {
      const candidate = contractEntryToLichRow(entry);
      const key = buildContractRowDedupeKey(candidate);
      if (existingKeys.has(key)) {
        skipped += 1;
        continue;
      }
      existingKeys.add(key);
      newRows.push(candidate);
    }

    if (newRows.length > 0) {
      setRows((prev) => [...prev, ...newRows]);
      setDirty(true);
    }

    const skipNote = skipped > 0 ? `, bỏ qua ${skipped} dòng đã có` : '';
    setBanner({
      type: 'success',
      text: `Đã nạp ${sourceLabel} (${entriesToFilter.length} HĐ MỚI / ĐANG NHẬN): thêm ${newRows.length} dòng ngày ${formatDmyVi(targetDate)}${skipNote}. KCS nhận đang để trống để bạn nhập.`,
    });
  };

  const handleContractFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsLoadingContractFile(true);
    setBanner(null);
    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseContractWorkbookForSchedule(buffer);
      if (parsed.warnings.length > 0) {
        throw new Error(parsed.warnings[0]);
      }
      if (parsed.entries.length === 0) {
        throw new Error(
          `Không tìm thấy hợp đồng nào ở trạng thái MỚI hoặc ĐANG NHẬN trong "${file.name}".`
        );
      }

      setContractEntries(parsed.entries);
      setContractFileName(file.name);
      if (editable) {
        applyContractEntriesForDate(parsed.entries, date, `"${file.name}"`);
      } else {
        setBanner({
          type: 'success',
          text: `Đã nạp "${file.name}" (${parsed.entries.length} HĐ MỚI / ĐANG NHẬN). Ngày ${formatDmyVi(date)} đã qua nên không thể thêm vào bảng.`,
        });
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Không đọc được file hợp đồng.',
      });
    } finally {
      setIsLoadingContractFile(false);
    }
  };

  const handleAddFromCombobox = (entry: ContractWorkbookEntry) => {
    if (!editable) return;
    const row = contractEntryToLichRow(entry);
    setRows((prev) => [...prev, row]);
    setDirty(true);
    setBanner({
      type: 'success',
      text: `Đã thêm ${entry.supplier} (${entry.riceType} — ${formatNumberVi(entry.quantityKg)} kg) vào lịch ngày ${formatDmyVi(date)}. Vui lòng nhập KCS nhận.`,
    });
  };

  const handleAddMissingEightKcs = () => {
    if (!editable) return;
    const missing = createMissingKcsRows(rows);
    if (missing.length === 0) {
      setBanner({
        type: 'success',
        text: 'Tất cả 8 KCS (MINH, ĐẠT, ĐÔ, THUẬN, NHÂN, NHƠN, KHÁNH, HÌNH) đã có trong bảng.',
      });
      return;
    }
    setRows((prev) => [...prev, ...missing]);
    setDirty(true);
    setBanner({
      type: 'success',
      text: `Đã thêm ${missing.length} KCS còn thiếu (${missing.map((m) => m.receivingKcs).join(', ')}). Chọn ghi chú CHỐT LÚA hoặc TRỐNG ở cột Ghi chú.`,
    });
  };

  const handleClearAllReceivingKcs = () => {
    if (!editable) return;
    setRows((prev) => prev.map((r) => ({ ...r, receivingKcs: '' })));
    setDirty(true);
    setBanner({
      type: 'success',
      text: 'Đã xóa trắng toàn bộ cột KCS nhận để bạn chọn lại.',
    });
  };

  const scanScheduleImageFile = useCallback(
    async (file: File) => {
      if (!editable) {
        setBanner({
          type: 'error',
          text: `Ngày ${formatDmyVi(date)} đã qua, không thể chỉnh sửa bảng.`,
        });
        return;
      }
      setIsScanningImage(true);
      setBanner(null);
      try {
        const formData = new FormData();
        formData.append('image', file);
        const res = await fetch('/api/lich-hop-dong/scan-image', {
          method: 'POST',
          body: formData,
        });
        const json = (await res.json().catch(() => null)) as {
          success?: boolean;
          error?: string;
          data?: { dateIso: string; rows: ScannedScheduleRow[] };
        } | null;

        if (!res.ok || !json?.success || !json.data?.rows) {
          throw new Error(json?.error || `Lỗi quét ảnh (HTTP ${res.status})`);
        }

        const mapped = scannedScheduleToLichRows(json.data.rows, contractEntries);
        setRows((prev) => {
          if (prev.length === 0) return mapped;
          const shouldReplace = window.confirm(
            `Đã đọc ${mapped.length} dòng từ ảnh.\nBấm OK để THAY THẾ toàn bộ bảng hiện tại, hoặc Cancel để THÊM NỐI TIẾP vào cuối bảng.`
          );
          return shouldReplace ? mapped : [...prev, ...mapped];
        });
        setDirty(true);
        const dateNote =
          json.data.dateIso && json.data.dateIso !== date
            ? ` (lưu ý tiêu đề trên ảnh là ngày ${formatDmyVi(json.data.dateIso)})`
            : '';
        setBanner({
          type: 'success',
          text: `Đã trích xuất và ghi ${mapped.length} dòng từ ảnh vào bảng${dateNote}.`,
        });
      } catch (err) {
        setBanner({
          type: 'error',
          text: err instanceof Error ? err.message : 'Không thể đọc dữ liệu từ ảnh.',
        });
      } finally {
        setIsScanningImage(false);
      }
    },
    [contractEntries, date, editable]
  );

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (!editable || isScanningImage) return;
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        const img = Array.from(files).find((f) => f.type.startsWith('image/'));
        if (img) {
          e.preventDefault();
          void scanScheduleImageFile(img);
          return;
        }
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void scanScheduleImageFile(blob);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [editable, isScanningImage, scanScheduleImageFile]);

  const handlePasteScheduleImage = async () => {
    if (!editable) return;
    setBanner(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.read !== 'function'
    ) {
      setBanner({
        type: 'error',
        text: 'Trình duyệt không hỗ trợ nút dán tự động. Bạn chỉ cần bấm Ctrl + V trực tiếp trên trang!',
      });
      return;
    }
    try {
      const clipboardItems = await navigator.clipboard.read();
      for (const item of clipboardItems) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const ext = imageType.split('/')[1] || 'png';
          const file = new File([blob], `lich-anh.${ext}`, { type: imageType });
          await scanScheduleImageFile(file);
          return;
        }
      }
      setBanner({
        type: 'error',
        text: 'Chưa thấy ảnh trong Clipboard. Hãy copy ảnh bảng lịch rồi bấm lại hoặc bấm Ctrl + V.',
      });
    } catch {
      setBanner({
        type: 'error',
        text: 'Trình duyệt chưa cấp quyền đọc Clipboard qua nút. Bạn hãy bấm Ctrl + V trực tiếp trên trang là quét ngay!',
      });
    }
  };

  const handleAutoFillRows = (onlySupplier?: string, overwriteExisting = false) => {
    if (!editable || contractEntries.length === 0) return;
    const { nextRows, updatedCount, unmatchedSuppliers } = autoFillRowsFromContracts(
      rows,
      contractEntries,
      { onlySupplier, overwriteExisting }
    );

    if (updatedCount > 0) {
      setRows(nextRows);
      setDirty(true);
      const scopeLabel = onlySupplier ? `cho ${onlySupplier}` : 'cho bảng';
      setBanner({
        type: 'success',
        text: `Đã tự động điền Giá hết phí / Thành tiền / Địa điểm cân ${scopeLabel} (${updatedCount} dòng).${
          unmatchedSuppliers.length > 0
            ? ` Chưa khớp: ${unmatchedSuppliers.join(', ')}.`
            : ''
        }`,
      });
    } else {
      setBanner({
        type: 'error',
        text:
          unmatchedSuppliers.length > 0
            ? `Không tìm thấy hợp đồng MỚI / ĐANG NHẬN khớp với: ${unmatchedSuppliers.join(', ')}.`
            : 'Các dòng được chọn đã có đầy đủ Giá và Địa điểm (hoặc không có dữ liệu mới để điền).',
      });
    }
  };

  const handleExport = async () => {
    setIsExporting(true);
    setBanner(null);
    try {
      const res = await fetch('/api/lich-hop-dong/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, rows }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || 'Xuất Excel thất bại');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Lich_Hop_Dong_${date}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Lỗi xuất Excel' });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {banner && (
        <div
          className={`flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-xs sm:text-sm font-bold ${
            banner.type === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-rose-300 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="rounded-lg px-2 py-1 hover:bg-black/5 cursor-pointer">
            ✕
          </button>
        </div>
      )}

      <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900">Lên Lịch Nhận Hàng Theo Hợp Đồng</h2>
            <p className="text-xs text-slate-500">
              Chọn nhanh ngày mai hoặc các ngày tương lai để lên lịch. Lịch các ngày đã qua được giữ nguyên để tra cứu.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => changeDate(addDaysIso(date, -1))}
              title="Lùi 1 ngày"
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              ◀
            </button>
            <button
              type="button"
              onClick={() => changeDate(todayIso)}
              className={`rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
                date === todayIso
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => changeDate(tomorrowIso)}
              className={`rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
                date === tomorrowIso
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
              }`}
            >
              Ngày mai
            </button>
            <button
              type="button"
              onClick={() => changeDate(day2Iso)}
              className={`rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
                date === day2Iso
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100'
              }`}
            >
              +2 ngày ({formatDmyVi(day2Iso).slice(0, 5)})
            </button>
            <button
              type="button"
              onClick={() => changeDate(day3Iso)}
              className={`rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
                date === day3Iso
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100'
              }`}
            >
              +3 ngày ({formatDmyVi(day3Iso).slice(0, 5)})
            </button>
            <button
              type="button"
              onClick={() => changeDate(addDaysIso(date, 1))}
              title="Tiến 1 ngày"
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              ▶
            </button>
            <input
              type="date"
              value={date}
              onChange={(e) => changeDate(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-900"
            />
          </div>
        </div>

        {!editable && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-900">
            Ngày {formatDmyVi(date)} đã qua. Lịch này đã được lưu lại, chỉ để xem, không thể chỉnh sửa.
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="text-[11px] font-bold text-slate-500">Số dòng</div>
            <div className="text-lg font-black text-slate-900">{rows.length}</div>
          </div>
          <div className="rounded-2xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-bold text-rose-700">Tổng sản lượng (kg)</div>
            <div className="text-lg font-black text-rose-800">{formatNumberVi(totals.kg)}</div>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 sm:col-span-2">
            <div className="text-[11px] font-bold text-emerald-700">Tổng thành tiền (đ)</div>
            <div className="text-lg font-black text-emerald-900">{formatNumberVi(totals.amount)}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!editable}
            onClick={addRow}
            className="rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-black text-indigo-800 hover:bg-indigo-100 disabled:opacity-40 cursor-pointer"
          >
            ➕ Thêm dòng
          </button>
          <button
            type="button"
            disabled={!editable || rows.length < 2}
            onClick={sortRows}
            title="Đưa lúa khô lên trên, lúa tươi xuống dưới"
            className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-black text-amber-900 hover:bg-amber-100 disabled:opacity-40 cursor-pointer"
          >
            ↕️ Sắp xếp Khô → Tươi
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={isImporting}
            onClick={() => fileInputRef.current?.click()}
            className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-black text-emerald-800 hover:bg-emerald-100 disabled:opacity-40 cursor-pointer"
          >
            {isImporting ? 'Đang đọc file...' : '📂 Đọc lịch 8 ngày (.xlsx)'}
          </button>
          <button
            type="button"
            disabled={!editable || isSaving || !dirty}
            onClick={handleSave}
            className="rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-black text-white hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
          >
            {isSaving ? 'Đang lưu...' : '💾 Lưu lịch'}
          </button>
          <button
            type="button"
            disabled={isExporting || rows.length === 0}
            onClick={handleExport}
            className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-black text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            {isExporting ? 'Đang xuất...' : '📤 Xuất Excel'}
          </button>
          <input
            ref={contractFileInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleContractFileUpload}
            className="hidden"
          />
          <button
            type="button"
            disabled={isLoadingContractFile}
            onClick={() => contractFileInputRef.current?.click()}
            className="rounded-xl border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-black text-sky-900 hover:bg-sky-100 disabled:opacity-40 cursor-pointer"
          >
            {isLoadingContractFile ? 'Đang đọc file HĐ...' : '📑 Nạp file Hợp Đồng (.xlsx)'}
          </button>
          {contractEntries.length > 0 && editable && (
            <button
              type="button"
              onClick={() =>
                applyContractEntriesForDate(
                  contractEntries,
                  date,
                  contractFileName ? `"${contractFileName}"` : 'file Hợp Đồng'
                )
              }
              className="rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs font-bold text-sky-800 hover:bg-sky-50 cursor-pointer"
            >
              🔄 Lọc ngày {formatDmyVi(date)}
            </button>
          )}
          {editable && (
            <>
              <input
                ref={scheduleImageInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void scanScheduleImageFile(f);
                }}
                className="hidden"
              />
              <button
                type="button"
                disabled={isScanningImage}
                onClick={handlePasteScheduleImage}
                title="Dán ảnh bảng Kế Hoạch Nhận Hàng từ Zalo (Ctrl + V) để tự điền vào bảng"
                className="rounded-xl border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-black text-teal-900 hover:bg-teal-100 disabled:opacity-40 cursor-pointer"
              >
                {isScanningImage ? '⏳ Đang quét ảnh...' : '📋 Dán ảnh vào bảng (Ctrl+V)'}
              </button>
              <button
                type="button"
                disabled={isScanningImage}
                onClick={() => scheduleImageInputRef.current?.click()}
                title="Chọn ảnh bảng Kế Hoạch Nhận Hàng từ máy"
                className="rounded-xl border border-teal-200 bg-white px-3 py-2 text-xs font-bold text-teal-800 hover:bg-teal-50 disabled:opacity-40 cursor-pointer"
              >
                📷 Chọn ảnh
              </button>
            </>
          )}
          {editable && (
            <button
              type="button"
              onClick={handleAddMissingEightKcs}
              title="Thêm các KCS chưa có trong cột KCS nhận (MINH, ĐẠT, ĐÔ, THUẬN, NHÂN, NHƠN, KHÁNH, HÌNH)"
              className="rounded-xl border border-violet-300 bg-violet-50 px-3 py-2 text-xs font-black text-violet-900 hover:bg-violet-100 cursor-pointer"
            >
              👷 Thêm đủ 8 KCS
            </button>
          )}
          {editable && rows.some((r) => Boolean(r.receivingKcs?.trim())) && (
            <button
              type="button"
              onClick={handleClearAllReceivingKcs}
              title="Xóa toàn bộ cột KCS nhận để tự chọn lại"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100 cursor-pointer"
            >
              🧹 Xóa KCS nhận
            </button>
          )}
          {dirty && editable && (
            <span className="text-xs font-bold text-amber-700">● Có thay đổi chưa lưu</span>
          )}
        </div>
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2.5">
          <button
            type="button"
            onClick={() => setActiveHelperTab('auto_fill')}
            className={`rounded-xl px-3.5 py-2 text-xs font-black transition-colors cursor-pointer ${
              activeHelperTab === 'auto_fill'
                ? 'bg-emerald-700 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            ⚡ Lọc NCC & Tự điền Giá / Địa điểm
          </button>
          <button
            type="button"
            onClick={() => setActiveHelperTab('add_supplier')}
            className={`rounded-xl px-3.5 py-2 text-xs font-black transition-colors cursor-pointer ${
              activeHelperTab === 'add_supplier'
                ? 'bg-indigo-600 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            ➕ Thêm NCC ngoài ngày ({contractEntries.length})
          </button>
        </div>

        {activeHelperTab === 'auto_fill' ? (
          <ContractAutoFillTab
            rows={rows}
            entries={contractEntries}
            disabled={!editable}
            onRequestUploadContractFile={() => contractFileInputRef.current?.click()}
            onAutoFillAll={(overwrite) => handleAutoFillRows(undefined, overwrite)}
            onAutoFillSupplier={(supplier, overwrite) =>
              handleAutoFillRows(supplier, overwrite)
            }
          />
        ) : contractEntries.length > 0 ? (
          <ContractSupplierCombobox
            entries={contractEntries}
            currentDate={date}
            disabled={!editable}
            onAddEntry={handleAddFromCombobox}
          />
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3.5">
            <div className="text-xs font-semibold text-indigo-900">
              Nạp file Hợp Đồng (.xlsx) để tìm và thêm các nhà cung cấp không nhận trong ngày {formatDmyVi(date)}.
            </div>
            <button
              type="button"
              onClick={() => contractFileInputRef.current?.click()}
              className="shrink-0 rounded-xl border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-black text-sky-900 hover:bg-sky-100 cursor-pointer"
            >
              📑 Nạp file Hợp Đồng (.xlsx)
            </button>
          </div>
        )}
      </div>

      <datalist id="note-options">
        {SCHEDULE_NOTE_OPTIONS.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      <datalist id="kcs-options">
        {kcsOptions.map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>
      <datalist id="supplier-options">
        {Array.from(
          new Set([
            ...contractEntries.map((e) => e.supplier),
            ...supplierOptions,
          ])
        ).map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>

      <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-2xs">
        <table className="w-full table-fixed text-left text-sm">
          <thead className="bg-emerald-800 text-[11px] font-black uppercase text-white">
            <tr>
              <th className="px-2 py-2.5 text-center w-[6%]">STT / Thao tác</th>
              <th className="px-2 py-2.5 w-[5%]">KCS chốt</th>
              <th className="px-2 py-2.5 w-[5%]">KCS nhận</th>
              <th className="px-2 py-2.5 w-[12%]">Nhà cung cấp</th>
              <th className="px-2 py-2.5 w-[8%]">Số HĐ / Vụ</th>
              <th className="px-2 py-2.5 w-[9%]">Loại lúa</th>
              <th className="px-2 py-2.5 w-[8%] text-right">Số lượng (kg)</th>
              <th className="px-2 py-2.5 w-[6%] text-right">Giá hết phí</th>
              <th className="px-2 py-2.5 w-[8%] text-right">Thành tiền</th>
              <th className="px-2 py-2.5 w-[11%]">Địa điểm</th>
              <th className="px-2 py-2.5 w-[12%]">Ghi chú</th>
              <th className="px-2 py-2.5 w-[10%]">Phương tiện nhận hàng</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoading ? (
              <tr>
                <td colSpan={12} className="px-4 py-10 text-center font-bold text-slate-500">
                  Đang tải lịch...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={12} className="px-4 py-10 text-center text-slate-500">
                  {editable ? (
                    <div className="flex flex-col items-center gap-3">
                      <span>
                        Chưa có dòng nào cho ngày {formatDmyVi(date)}. Bấm “Thêm dòng”, chọn nhanh ở ô tìm NCC phía trên, hoặc nạp trực tiếp từ file Hợp Đồng.
                      </span>
                      {matchingContractsForDate.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            applyContractEntriesForDate(
                              contractEntries,
                              date,
                              contractFileName ? `"${contractFileName}"` : 'file Hợp Đồng'
                            )
                          }
                          className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-emerald-700 cursor-pointer"
                        >
                          ⚡ Nạp nhanh {matchingContractsForDate.length} dòng dự kiến ngày {formatDmyVi(date)} từ HĐ
                        </button>
                      )}
                    </div>
                  ) : (
                    'Ngày này không có lịch nào được lưu.'
                  )}
                </td>
              </tr>
            ) : (
              rows.map((r, idx) => (
                <tr key={r.id} className="align-top hover:bg-slate-50/80">
                  <td className="px-2 py-2 text-center">
                    <div className="font-black text-slate-700">{idx + 1}</div>
                    {editable && (
                      <div className="mt-1 flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveRow(idx, -1)}
                          disabled={idx === 0}
                          title="Lên trên"
                          className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          onClick={() => moveRow(idx, 1)}
                          disabled={idx === rows.length - 1}
                          title="Xuống dưới"
                          className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                        >
                          ▼
                        </button>
                        <button
                          type="button"
                          onClick={() => removeRow(r.id)}
                          title="Xóa dòng"
                          className="rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          🗑️
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    <input
                      list="kcs-options"
                      className={`${INPUT_CLS} uppercase font-bold`}
                      disabled={!editable}
                      value={r.kcs}
                      onChange={(e) => updateRow(r.id, { kcs: e.target.value.toUpperCase() })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <select
                      className={`${INPUT_CLS} uppercase font-bold px-1.5`}
                      disabled={!editable}
                      value={(r.receivingKcs ?? '').toUpperCase()}
                      onChange={(e) => updateRow(r.id, { receivingKcs: e.target.value })}
                    >
                      <option value="">-- Chọn --</option>
                      {RECEIVING_KCS_OPTIONS.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                      {r.receivingKcs &&
                        !RECEIVING_KCS_OPTIONS.includes(r.receivingKcs.toUpperCase()) && (
                          <option value={r.receivingKcs.toUpperCase()}>
                            {r.receivingKcs.toUpperCase()}
                          </option>
                        )}
                    </select>
                  </td>
                  <td className="px-2 py-2">
                    <input
                      list="supplier-options"
                      className={`${INPUT_CLS} uppercase font-bold`}
                      disabled={!editable}
                      value={r.supplier}
                      onChange={(e) => {
                        const filled = autoFillRowOnSupplierSelect(
                          r,
                          e.target.value,
                          contractEntries
                        );
                        updateRow(r.id, filled);
                      }}
                    />
                  </td>
                  <td className="px-2 py-2 space-y-1">
                    <input
                      className={INPUT_CLS}
                      disabled={!editable}
                      placeholder="Số HĐ"
                      value={r.contractNo}
                      onChange={(e) => updateRow(r.id, { contractNo: e.target.value })}
                    />
                    <input
                      className={INPUT_CLS}
                      disabled={!editable}
                      placeholder="Vụ"
                      value={r.season}
                      onChange={(e) => updateRow(r.id, { season: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      className={INPUT_CLS}
                      disabled={!editable}
                      value={r.riceType}
                      onChange={(e) => updateRow(r.id, { riceType: e.target.value.toUpperCase() })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <>
                      <input
                        type="text"
                        inputMode="numeric"
                        className={`${INPUT_CLS} text-right font-black text-rose-700`}
                        disabled={!editable}
                        value={formatNumberVi(r.quantityKg)}
                        onChange={(e) =>
                          updateRow(r.id, { quantityKg: Number(e.target.value.replace(/\D/g, '')) || 0 })
                        }
                      />
                      <div className="mt-1 text-right text-xs font-bold text-slate-500">
                        {(r.quantityKg / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tấn
                      </div>
                    </>
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="number"
                      min={0}
                      className={`${INPUT_CLS} text-right`}
                      disabled={!editable}
                      value={r.pricePerKg}
                      onChange={(e) => updateRow(r.id, { pricePerKg: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </td>
                  <td className="px-2 py-2 text-right font-bold text-slate-900 whitespace-nowrap">
                    {formatNumberVi(r.quantityKg * r.pricePerKg)}
                  </td>
                  <td className="px-2 py-2">
                    <textarea
                      rows={3}
                      className={INPUT_CLS}
                      disabled={!editable}
                      value={r.location}
                      onChange={(e) => updateRow(r.id, { location: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <div className="space-y-1">
                      <input
                        list="note-options"
                        placeholder="CHỐT LÚA / TRỐNG..."
                        className={`${INPUT_CLS} font-bold text-rose-700`}
                        disabled={!editable}
                        value={r.note}
                        onChange={(e) => updateRow(r.id, { note: e.target.value })}
                      />
                      {editable && (
                        <div className="flex flex-wrap gap-1">
                          {SCHEDULE_NOTE_OPTIONS.map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => updateRow(r.id, { note: opt })}
                              className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold cursor-pointer ${
                                r.note.trim().toUpperCase() === opt
                                  ? 'border-rose-400 bg-rose-100 text-rose-800'
                                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <input
                      className={INPUT_CLS}
                      disabled={!editable}
                      value={r.receiveVehicle}
                      onChange={(e) => updateRow(r.id, { receiveVehicle: e.target.value })}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="bg-amber-50 text-xs font-black text-rose-700">
              <tr>
                <td colSpan={6} className="px-2 py-2.5 text-center">
                  TỔNG CỘNG
                </td>
                <td className="px-2 py-2.5 text-right">{formatNumberVi(totals.kg)}</td>
                <td />
                <td className="px-2 py-2.5 text-right">{formatNumberVi(totals.amount)}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
