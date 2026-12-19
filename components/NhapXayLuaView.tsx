'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildRecordFromIncompleteXay,
  buildRecordFromRiceLots,
  buildXayCopyPayloads,
  computeMillingMetrics,
} from '@/lib/nhap-xay/calculator';
import { buildNhapXayExcelBuffer } from '@/lib/nhap-xay/export-excel';
import {
  buildMillingImportSummary,
  readMillingWorkbookSheets,
} from '@/lib/nhap-xay/workbook-importer';
import type {
  MillingImportSummary,
  MillingRecord,
  MillingTargetSheet,
  PendingRiceLotRow,
  PendingXayIncompleteRow,
} from '@/lib/nhap-xay/types';
import type { SheetAoaMap } from '@/lib/rice-recovery/types';

type FileKey = 'tuoiFile' | 'khoFile' | 'xayLucFile' | 'xayNsxFile';

const SHEET_TABS: { id: MillingTargetSheet; label: string; badge: string }[] = [
  { id: 'LUC_1', label: 'LỨC 1 (Máy 1)', badge: 'Cột B→M · O · T→AB' },
  { id: 'LUC_2', label: 'LỨC 2 (Máy 2)', badge: 'Cột B→M · O · T→AE' },
  { id: 'LUC_NSX', label: 'LỨC NSX (NSX TM)', badge: 'Cột B→N · P · U→AC' },
];

const FILE_FIELDS: { key: FileKey; label: string; icon: string }[] = [
  { key: 'tuoiFile', label: '1. File Lúa Tươi (.xlsx)', icon: '🌾' },
  { key: 'khoFile', label: '2. File Lúa Khô (.xlsx)', icon: '☀️' },
  { key: 'xayLucFile', label: '3. File Xay Lứt 1, 2 (.xlsx)', icon: '⚙️' },
  { key: 'xayNsxFile', label: '4. File Xay NSX TM (.xlsx)', icon: '🏭' },
];

function currentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fmtDmy(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function fmtNum(n: number | null | undefined, digits = 0): string {
  if (n == null || Number.isNaN(n)) return '—';
  return n.toLocaleString('vi-VN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

export default function NhapXayLuaView() {
  const [monthKey, setMonthKey] = useState<string>(currentMonthKey);
  const [activeSheet, setActiveSheet] = useState<MillingTargetSheet>('LUC_1');

  const [recordsBySheet, setRecordsBySheet] = useState<Record<MillingTargetSheet, MillingRecord[]>>({
    LUC_1: [],
    LUC_2: [],
    LUC_NSX: [],
  });
  const [dirtySheets, setDirtySheets] = useState<Record<MillingTargetSheet, boolean>>({
    LUC_1: false,
    LUC_2: false,
    LUC_NSX: false,
  });
  const [isLoadingDb, setIsLoadingDb] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [sheetsMap, setSheetsMap] = useState<Record<FileKey, SheetAoaMap | null>>({
    tuoiFile: null,
    khoFile: null,
    xayLucFile: null,
    xayNsxFile: null,
  });
  const [fileNames, setFileNames] = useState<Record<FileKey, string>>({
    tuoiFile: '',
    khoFile: '',
    xayLucFile: '',
    xayNsxFile: '',
  });
  const [loadingFile, setLoadingFile] = useState<FileKey | null>(null);

  const [queueTab, setQueueTab] = useState<'incomplete' | 'from_rice'>('from_rice');
  const [showQueue, setShowQueue] = useState(true);
  const [riceVehicleOnly, setRiceVehicleOnly] = useState<boolean>(false);
  const [queueSearch, setQueueSearch] = useState('');
  const [selectedRiceUids, setSelectedRiceUids] = useState<Record<string, boolean>>({});
  const [vehiclePrefix, setVehiclePrefix] = useState<'Vô bồn:' | 'Chuyển bồn:' | ''>('Vô bồn:');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});
  const [selectedCopyIds, setSelectedCopyIds] = useState<Record<string, boolean>>({});

  const [copyStep, setCopyStep] = useState<0 | 1 | 2 | 3>(0);
  const hadBlurRef = useRef(false);

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadMonthFromServer = useCallback(async (mKey: string) => {
    setIsLoadingDb(true);
    try {
      const results = await Promise.all(
        (['LUC_1', 'LUC_2', 'LUC_NSX'] as MillingTargetSheet[]).map(async (sh) => {
          const res = await fetch(`/api/nhap-xay-lua?monthKey=${mKey}&targetSheet=${sh}`, {
            cache: 'no-store',
          });
          const json = (await res.json().catch(() => null)) as {
            success?: boolean;
            data?: { records?: MillingRecord[] };
          } | null;
          return [sh, res.ok && json?.success ? json.data?.records ?? [] : []] as const;
        })
      );
      setRecordsBySheet({
        LUC_1: results[0][1],
        LUC_2: results[1][1],
        LUC_NSX: results[2][1],
      });
      setDirtySheets({ LUC_1: false, LUC_2: false, LUC_NSX: false });
      setEditingId(null);
    } catch {
      setBanner({ type: 'error', text: 'Không tải được dữ liệu đã lưu từ máy chủ.' });
    } finally {
      setIsLoadingDb(false);
    }
  }, []);

  useEffect(() => {
    void loadMonthFromServer(monthKey);
  }, [monthKey, loadMonthFromServer]);

  const handleFileChange = async (key: FileKey, file: File | null) => {
    if (!file) return;
    setLoadingFile(key);
    setBanner(null);
    try {
      const sheets = await readMillingWorkbookSheets(file);
      setSheetsMap((prev) => ({ ...prev, [key]: sheets }));
      setFileNames((prev) => ({ ...prev, [key]: file.name }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi đọc file Excel';
      setBanner({
        type: 'error',
        text: `Không đọc được ${file.name}: ${msg}. Hãy đóng file Excel đang mở rồi chọn lại.`,
      });
    } finally {
      setLoadingFile(null);
    }
  };

  const importSummary: MillingImportSummary | null = useMemo(() => {
    if (!sheetsMap.tuoiFile && !sheetsMap.khoFile && !sheetsMap.xayLucFile && !sheetsMap.xayNsxFile) {
      return null;
    }
    return buildMillingImportSummary({
      tuoiSheets: sheetsMap.tuoiFile,
      khoSheets: sheetsMap.khoFile,
      xayLucSheets: sheetsMap.xayLucFile,
      xayNsxSheets: sheetsMap.xayNsxFile,
    });
  }, [sheetsMap]);

  const activeRecords = recordsBySheet[activeSheet];
  const editingRecord = useMemo(
    () => activeRecords.find((r) => r.id === editingId) ?? null,
    [activeRecords, editingId]
  );

  const upsertRecord = useCallback((rec: MillingRecord) => {
    setRecordsBySheet((prev) => {
      const list = prev[rec.targetSheet];
      const idx = list.findIndex((x) => x.id === rec.id);
      const nextList =
        idx >= 0
          ? list.map((x, i) => (i === idx ? rec : x))
          : [rec, ...list];
      return { ...prev, [rec.targetSheet]: nextList };
    });
    setDirtySheets((prev) => ({ ...prev, [rec.targetSheet]: true }));
    setActiveSheet(rec.targetSheet);
    setEditingId(rec.id);
  }, []);

  const updateEditingField = <K extends keyof MillingRecord>(field: K, value: MillingRecord[K]) => {
    if (!editingRecord) return;
    upsertRecord({
      ...editingRecord,
      [field]: value,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSaveSheet = async (sheetToSave: MillingTargetSheet = activeSheet) => {
    setIsSaving(true);
    setBanner(null);
    try {
      const res = await fetch('/api/nhap-xay-lua', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monthKey,
          targetSheet: sheetToSave,
          records: recordsBySheet[sheetToSave],
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `Lưu thất bại (HTTP ${res.status})`);
      }
      setDirtySheets((prev) => ({ ...prev, [sheetToSave]: false }));
      setBanner({
        type: 'success',
        text: `Đã lưu ${recordsBySheet[sheetToSave].length} phiếu của ${sheetToSave} (${monthKey}) vào phần mềm!`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Lỗi lưu dữ liệu.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteRecord = (id: string) => {
    if (!window.confirm('Xóa phiếu này khỏi danh sách?')) return;
    setRecordsBySheet((prev) => ({
      ...prev,
      [activeSheet]: prev[activeSheet].filter((r) => r.id !== id),
    }));
    setDirtySheets((prev) => ({ ...prev, [activeSheet]: true }));
    if (editingId === id) setEditingId(null);
  };

  const handleAddManualRecord = () => {
    const rec = buildRecordFromRiceLots([], activeSheet, {
      ngayThang: todayIso(),
      existingRecords: activeRecords,
    });
    rec.sourceStatus = 'manual';
    upsertRecord(rec);
  };

  const handlePickIncompleteXay = (row: PendingXayIncompleteRow) => {
    const rec = buildRecordFromIncompleteXay(row);
    upsertRecord(rec);
    setBanner({
      type: 'success',
      text: `Đã nạp dòng ${row.excelRowNumber} (${row.maLo}) từ File Xay — hãy điền tiếp phần Gạo Sầy bên phải.`,
    });
  };

  const handleAddSelectedRiceLots = (lots: PendingRiceLotRow[]) => {
    if (lots.length === 0) return;
    const rec = buildRecordFromRiceLots(lots, activeSheet, {
      ngayThang: todayIso(),
      vehiclePrefix: lots.length > 1 || lots.some((l) => l.isVehicle) ? vehiclePrefix : '',
      existingRecords: recordsBySheet[activeSheet],
    });
    upsertRecord(rec);
    setSelectedRiceUids({});
    setBanner({
      type: 'success',
      text:
        lots.length > 1
          ? `Đã gộp ${lots.length} chuyến/xe (${fmtNum(rec.canDauVaoKg)} kg) thành 1 phiếu ở ${activeSheet}! Hãy điền tiếp phần Gạo Sầy.`
          : `Đã tạo phiếu cho ${lots[0].vehicle} (${lots[0].maLo}) ở ${activeSheet}.`,
    });
  };

  const copyTargetRecords = useMemo(() => {
    const chosen = activeRecords.filter((r) => selectedCopyIds[r.id]);
    return chosen.length > 0 ? chosen : activeRecords;
  }, [activeRecords, selectedCopyIds]);

  const copyPayloads = useMemo(
    () => buildXayCopyPayloads(copyTargetRecords, activeSheet),
    [copyTargetRecords, activeSheet]
  );

  const runCopyStep = useCallback(
    async (step: 1 | 2 | 3) => {
      if (copyTargetRecords.length === 0) return;
      const text =
        step === 1
          ? copyPayloads.block1Tsv
          : step === 2
            ? copyPayloads.block2Tsv
            : copyPayloads.block3Tsv;
      const label =
        step === 1
          ? copyPayloads.block1Label
          : step === 2
            ? copyPayloads.block2Label
            : copyPayloads.block3Label;
      const ok = await copyText(text);
      if (ok) {
        hadBlurRef.current = false;
        setCopyStep(step);
        setBanner({
          type: 'success',
          text: `✅ Bước ${step}/3: Đã copy ${copyTargetRecords.length} dòng cho ${label}. Qua Excel đặt con trỏ đúng cột rồi nhấn Ctrl + V!`,
        });
      } else {
        setBanner({ type: 'error', text: `Không copy được Bước ${step}/3 — hãy bấm trực tiếp nút Copy.` });
      }
    },
    [copyPayloads, copyTargetRecords.length]
  );

  useEffect(() => {
    if (copyStep !== 1 && copyStep !== 2) return;
    const onBlur = () => {
      hadBlurRef.current = true;
    };
    const onFocus = () => {
      if (!hadBlurRef.current) return;
      hadBlurRef.current = false;
      void runCopyStep((copyStep + 1) as 2 | 3);
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [copyStep, runCopyStep]);

  const handleExportExcel = async () => {
    const buf = await buildNhapXayExcelBuffer({
      luc1: recordsBySheet.LUC_1,
      luc2: recordsBySheet.LUC_2,
      lucNsx: recordsBySheet.LUC_NSX,
    });
    const blob = new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Nhap_File_Xay_${monthKey}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredIncomplete = useMemo(() => {
    if (!importSummary) return [];
    const q = queueSearch.trim().toLowerCase();
    return importSummary.incompleteXayRows.filter((r) => {
      if (q) {
        const hay = `${r.maLo} ${r.tenPhuongTien} ${r.maHieu} ${r.loaiLua} ${r.diemSay}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [importSummary, queueSearch]);

  const filteredRiceLots = useMemo(() => {
    if (!importSummary) return [];
    const q = queueSearch.trim().toLowerCase();
    return importSummary.riceLots.filter((r) => {
      if (r.xayStatus === 'done_in_xay') return false;
      if (riceVehicleOnly && !r.isVehicle) return false;
      if (q) {
        const hay = `${r.maLo} ${r.maLau || ''} ${r.vehicle} ${r.supplier} ${r.riceVariety} ${r.diemSay}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [importSummary, queueSearch, riceVehicleOnly]);

  const maLauSiblingsMap = useMemo(() => {
    const map = new Map<string, PendingRiceLotRow[]>();
    for (const r of filteredRiceLots) {
      if (!r.maLau || !r.maLauMonthKey) continue;
      const key = `${r.sourceKind}|${r.maLau}|${r.maLauMonthKey}`;
      const list = map.get(key) || [];
      list.push(r);
      map.set(key, list);
    }
    return map;
  }, [filteredRiceLots]);

  const selectedLotsList = useMemo(
    () => filteredRiceLots.filter((r) => selectedRiceUids[r.uid]),
    [filteredRiceLots, selectedRiceUids]
  );

  const editMetrics = useMemo(
    () => (editingRecord ? computeMillingMetrics(editingRecord) : null),
    [editingRecord]
  );

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-emerald-800 via-teal-700 to-cyan-700 p-5 text-white shadow-sm space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-lg sm:text-xl font-black">
              🏭 Nhập Nhanh File Xay (LỨC 1 · LỨC 2 · LỨC NSX)
            </h1>
            <p className="text-xs text-teal-100 mt-0.5">
              Nạp 2 File Lúa + 2 File Xay để tự điền dữ liệu có sẵn, gộp nhiều Lúa Xe thành 1 phiếu gọn, nhập Gạo Sầy &amp; lưu trực tiếp trên phần mềm.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={monthKey}
              onChange={(e) => e.target.value && setMonthKey(e.target.value)}
              className="rounded-xl bg-white px-3 py-2 text-xs font-black text-slate-900"
            />
            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleSaveSheet(activeSheet)}
              className={`rounded-xl px-4 py-2 text-xs font-black cursor-pointer transition-all ${
                dirtySheets[activeSheet]
                  ? 'bg-amber-400 text-slate-950 hover:bg-amber-300 shadow'
                  : 'bg-white text-teal-900 hover:bg-teal-50'
              }`}
            >
              {isSaving
                ? 'Đang lưu...'
                : dirtySheets[activeSheet]
                  ? `💾 Lưu ${activeSheet} (Có thay đổi)`
                  : `💾 Đã lưu ${activeSheet}`}
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-black text-white hover:bg-slate-800 cursor-pointer"
            >
              📥 Xuất Excel
            </button>
          </div>
        </div>

        {/* 4 File Upload Slots */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {FILE_FIELDS.map((f) => {
            const loaded = Boolean(sheetsMap[f.key]);
            return (
              <label
                key={f.key}
                className={`rounded-2xl border p-3 cursor-pointer transition-all ${
                  loaded
                    ? 'border-emerald-300 bg-white/20'
                    : 'border-white/25 bg-white/10 hover:bg-white/15'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black">
                    {f.icon} {f.label}
                  </span>
                  <span className="rounded-full bg-black/20 px-2 py-0.5 text-[10px] font-bold">
                    {loadingFile === f.key ? 'Đang đọc...' : loaded ? '✓ Đã nạp' : 'Chọn file'}
                  </span>
                </div>
                <div className="mt-1 truncate text-[11px] text-teal-100">
                  {fileNames[f.key] || 'Chưa chọn'}
                </div>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    e.target.value = '';
                    void handleFileChange(f.key, file);
                  }}
                />
              </label>
            );
          })}
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs font-bold ${
            banner.type === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-rose-300 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="px-2 cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {/* Queue Panel từ 4 file Excel */}
      {importSummary && (
        <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setQueueTab('from_rice')}
                className={`rounded-xl px-3 py-1.5 text-xs font-black cursor-pointer ${
                  queueTab === 'from_rice'
                    ? 'bg-teal-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                🔵 Từ 2 File Lúa chưa vào Xay ({filteredRiceLots.length})
              </button>
              <button
                type="button"
                onClick={() => setQueueTab('incomplete')}
                className={`rounded-xl px-3 py-1.5 text-xs font-black cursor-pointer ${
                  queueTab === 'incomplete'
                    ? 'bg-amber-600 text-white'
                    : 'bg-amber-50 text-amber-900 hover:bg-amber-100'
                }`}
              >
                🟡 Đang dở bên File Xay ({filteredIncomplete.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {queueTab === 'from_rice' && (
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={riceVehicleOnly}
                    onChange={(e) => setRiceVehicleOnly(e.target.checked)}
                  />
                  Chỉ hiện Lúa Xe
                </label>
              )}
              <input
                type="text"
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                placeholder="Tìm mã lô, biển số xe, NCC..."
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs w-56"
              />
              <button
                type="button"
                onClick={() => setShowQueue((v) => !v)}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                {showQueue ? 'Thu gọn ▲' : 'Mở rộng ▼'}
              </button>
            </div>
          </div>

          {showQueue && (
            <>
              {queueTab === 'from_rice' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-teal-50/70 border border-teal-200 px-3.5 py-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-teal-900">
                      Đang chọn: {selectedLotsList.length} chuyến (
                      {fmtNum(selectedLotsList.reduce((s, l) => s + l.weightKg, 0))} kg)
                    </span>
                    <select
                      value={vehiclePrefix}
                      onChange={(e) =>
                        setVehiclePrefix(e.target.value as 'Vô bồn:' | 'Chuyển bồn:' | '')
                      }
                      className="rounded-lg border border-teal-300 bg-white px-2 py-1 text-xs font-bold"
                    >
                      <option value="Vô bồn:">Tiền tố: Vô bồn:</option>
                      <option value="Chuyển bồn:">Tiền tố: Chuyển bồn:</option>
                      <option value="">Không tiền tố</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    disabled={selectedLotsList.length === 0}
                    onClick={() => handleAddSelectedRiceLots(selectedLotsList)}
                    className="rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-black text-white hover:bg-teal-800 disabled:opacity-40 cursor-pointer"
                  >
                    ➕ Gom các lô đã chọn thành 1 phiếu ở {activeSheet}
                  </button>
                </div>
              )}

              <div className="max-h-60 overflow-y-auto rounded-2xl border border-slate-200">
                {queueTab === 'from_rice' ? (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100 text-[11px] font-black uppercase text-slate-700">
                      <tr>
                        <th className="px-2.5 py-2 w-8 text-center">✓</th>
                        <th className="px-2.5 py-2">Ngày cân</th>
                        <th className="px-2.5 py-2">Phương tiện</th>
                        <th className="px-2.5 py-2">Điểm sấy / Đội</th>
                        <th className="px-2.5 py-2">NCC / Loại</th>
                        <th className="px-2.5 py-2">Mã lô</th>
                        <th className="px-2.5 py-2 text-right">Đầu vào (kg)</th>
                        <th className="px-2.5 py-2 text-center">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRiceLots.slice(0, 120).map((lot) => (
                        <tr key={lot.uid} className="hover:bg-teal-50/40">
                          <td className="px-2.5 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedRiceUids[lot.uid])}
                              onChange={() =>
                                setSelectedRiceUids((p) => ({
                                  ...p,
                                  [lot.uid]: !p[lot.uid],
                                }))
                              }
                            />
                          </td>
                          <td className="px-2.5 py-1.5 whitespace-nowrap font-semibold">
                            {fmtDmy(lot.ngayCanIso)}
                          </td>
                          <td className="px-2.5 py-1.5 font-bold">
                            {lot.isVehicle ? '🚛 ' : '🚢 '}
                            {lot.vehicle}
                          </td>
                          <td className="px-2.5 py-1.5 text-[11px] text-slate-600">
                            {lot.diemSay || '—'} {lot.doiNhap ? `· ${lot.doiNhap}` : ''}
                          </td>
                          <td className="px-2.5 py-1.5">
                            <div className="font-bold text-slate-900">{lot.supplier}</div>
                            <div className="text-[11px] text-slate-500">{lot.riceVariety}</div>
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-indigo-700 font-bold">
                            <div>{lot.maLo}</div>
                            {lot.maLau && (
                              <div className="mt-0.5 text-[10px] font-sans text-emerald-700">
                                Mã Lau: {lot.maLau}
                                {lot.maLauMonthKey ? ` (${lot.maLauMonthKey.slice(5)}/${lot.maLauMonthKey.slice(0, 4)})` : ''}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-black">
                            {fmtNum(lot.weightKg)}
                          </td>
                          <td className="px-2.5 py-1.5 text-center">
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              {lot.maLau && lot.maLauMonthKey && (() => {
                                const sibs = maLauSiblingsMap.get(`${lot.sourceKind}|${lot.maLau}|${lot.maLauMonthKey}`) || [];
                                if (sibs.length < 2) return null;
                                return (
                                  <button
                                    type="button"
                                    onClick={() => handleAddSelectedRiceLots(sibs)}
                                    className="rounded-lg bg-indigo-50 border border-indigo-200 px-2 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                                    title={`Gom cả ${sibs.length} lô cùng Mã Lau ${lot.maLau} thành 1 phiếu`}
                                  >
                                    🔗 Gom {sibs.length} lô
                                  </button>
                                );
                              })()}
                              <button
                                type="button"
                                onClick={() => handleAddSelectedRiceLots([lot])}
                                className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                              >
                                ➕ Nhập
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-amber-50 text-[11px] font-black uppercase text-amber-950">
                      <tr>
                        <th className="px-2.5 py-2">Sheet / Dòng</th>
                        <th className="px-2.5 py-2">Ngày</th>
                        <th className="px-2.5 py-2">Phương tiện / Điểm sấy</th>
                        <th className="px-2.5 py-2">NCC / Loại</th>
                        <th className="px-2.5 py-2">Mã lô</th>
                        <th className="px-2.5 py-2 text-right">Đầu vào</th>
                        <th className="px-2.5 py-2">Đang thiếu</th>
                        <th className="px-2.5 py-2 text-center">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredIncomplete.slice(0, 120).map((row) => (
                        <tr key={row.uid} className="hover:bg-amber-50/40">
                          <td className="px-2.5 py-1.5 font-black text-amber-900">
                            {row.targetSheet} · R{row.excelRowNumber}
                          </td>
                          <td className="px-2.5 py-1.5 whitespace-nowrap">
                            {fmtDmy(row.ngayThang)}
                          </td>
                          <td className="px-2.5 py-1.5">
                            <div className="font-bold">{row.tenPhuongTien}</div>
                            <div className="text-[11px] text-slate-500">{row.diemSay}</div>
                          </td>
                          <td className="px-2.5 py-1.5">
                            <div className="font-bold">{row.maHieu}</div>
                            <div className="text-[11px] text-slate-500">{row.loaiLua}</div>
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-indigo-700 font-bold whitespace-pre-line">
                            {row.maLo}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-black">
                            {fmtNum(row.canDauVaoKg)}
                          </td>
                          <td className="px-2.5 py-1.5 text-[11px] font-bold text-rose-700">
                            {row.missingFields.join(', ')}
                          </td>
                          <td className="px-2.5 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => handlePickIncompleteXay(row)}
                              className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-black text-white hover:bg-amber-700 cursor-pointer"
                            >
                              📝 Điền tiếp
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Main Split: Bảng Phiếu Đã Nhập + Form Nhập Phiếu Gạo Sầy */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {SHEET_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveSheet(t.id);
                setEditingId(null);
                setCopyStep(0);
              }}
              className={`rounded-2xl px-4 py-2 text-xs font-black cursor-pointer transition-all ${
                activeSheet === t.id
                  ? 'bg-emerald-800 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {t.label} ({recordsBySheet[t.id].length})
            </button>
          ))}

          <button
            type="button"
            onClick={handleAddManualRecord}
            className="rounded-2xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-black text-indigo-800 hover:bg-indigo-100 cursor-pointer"
          >
            ➕ Thêm dòng tay
          </button>
        </div>

        {/* 1-Button 3-Block Copy + Individual block buttons */}
        {activeRecords.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                void runCopyStep(copyStep === 1 ? 2 : copyStep === 2 ? 3 : 1)
              }
              title="Copy 3 khối tuần tự để dán vào Excel mà KHÔNG đè công thức Tổng LK, Thu Hồi, Hao Hụt, Trấu"
              className={`rounded-xl px-4 py-2 text-xs font-black text-white cursor-pointer ${
                copyStep === 1 || copyStep === 2
                  ? 'bg-teal-600 hover:bg-teal-700 ring-2 ring-teal-300'
                  : 'bg-slate-900 hover:bg-slate-800'
              }`}
            >
              {copyStep === 1
                ? `⏭️ Bước 2/3: ${copyPayloads.block2Label}`
                : copyStep === 2
                  ? `⏭️ Bước 3/3: ${copyPayloads.block3Label}`
                  : `⚡ Copy Dán File Xay (${copyTargetRecords.length} dòng)`}
            </button>
            <button
              type="button"
              onClick={() => void runCopyStep(1)}
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              1. Đầu
            </button>
            <button
              type="button"
              onClick={() => void runCopyStep(2)}
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              2. Gạo Sầy
            </button>
            <button
              type="button"
              onClick={() => void runCopyStep(3)}
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              3. Bồn &amp; Ngày Xay
            </button>
            <button
              type="button"
              onClick={async () => {
                const ok = await copyText(copyPayloads.noteTsv);
                if (ok)
                  setBanner({
                    type: 'success',
                    text: `Đã copy ${copyPayloads.noteLabel}!`,
                  });
              }}
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              4. Ghi chú
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Table of Saved/Draft Records */}
        <div className="xl:col-span-7 overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-2xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-emerald-800 text-[11px] font-black uppercase text-white">
              <tr>
                <th className="px-2.5 py-2.5 w-8 text-center">Copy</th>
                <th className="px-2.5 py-2.5">Ngày / Mã Xay</th>
                <th className="px-2.5 py-2.5">Phương tiện / Điểm sấy</th>
                <th className="px-2.5 py-2.5">NCC / Loại / Mã Lô</th>
                <th className="px-2.5 py-2.5 text-right">Đầu vào → Tổng LK → Gạo</th>
                <th className="px-2.5 py-2.5 text-right">Thu hồi / Mất %</th>
                <th className="px-2.5 py-2.5 text-center">Xử lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoadingDb ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center font-bold text-slate-400">
                    Đang tải dữ liệu...
                  </td>
                </tr>
              ) : activeRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Chưa có phiếu nào ở {activeSheet} ({monthKey}). Chọn lô từ File Lúa/Xay ở trên hoặc bấm &quot;Thêm dòng tay&quot;.
                  </td>
                </tr>
              ) : (
                activeRecords.map((r) => {
                  const m = computeMillingMetrics(r);
                  const isEditing = r.id === editingId;
                  const isExpanded = Boolean(expandedRowIds[r.id]);
                  const lotCount = r.sourceLots.length;
                  return (
                    <React.Fragment key={r.id}>
                      <tr
                        onClick={() => setEditingId(r.id)}
                        className={`cursor-pointer transition-colors ${
                          isEditing
                            ? 'bg-emerald-50/90'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <td
                          className="px-2.5 py-2 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(selectedCopyIds[r.id])}
                            onChange={() =>
                              setSelectedCopyIds((p) => ({ ...p, [r.id]: !p[r.id] }))
                            }
                          />
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="font-bold text-slate-900">{fmtDmy(r.ngayThang)}</div>
                          <div className="font-mono text-[11px] font-bold text-indigo-700">
                            {r.maXay || '(chưa có Mã Xay)'}
                          </div>
                        </td>
                        <td className="px-2.5 py-2">
                          {lotCount > 1 ? (
                            <div className="flex items-center gap-1.5">
                              <span className="rounded-lg bg-indigo-100 px-2 py-0.5 text-[11px] font-black text-indigo-900">
                                🚛 {lotCount} xe gộp
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedRowIds((p) => ({ ...p, [r.id]: !p[r.id] }));
                                }}
                                className="text-[11px] font-bold text-slate-500 hover:text-slate-900"
                              >
                                {isExpanded ? '▲' : '▼'}
                              </button>
                            </div>
                          ) : (
                            <div className="font-bold text-slate-900 whitespace-pre-line">
                              {r.tenPhuongTien || '—'}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-500">
                            {r.diemSay || '—'} {r.doiNhap ? `· ${r.doiNhap}` : ''}
                          </div>
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="font-bold text-slate-900 whitespace-pre-line">
                            {r.maHieu || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {r.loaiLua || '—'} ·{' '}
                            <span className="font-mono text-indigo-700 whitespace-pre-line">
                              {r.maLo || '—'}
                            </span>
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">
                          <div className="text-slate-600">{fmtNum(r.canDauVaoKg)}</div>
                          <div className="font-bold text-slate-900">
                            LK: {fmtNum(m.tongLuaKhoKg)}
                          </div>
                          <div className="font-black text-emerald-700">
                            Gạo: {fmtNum(r.soLuongGaoSayKg)}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">
                          <div className="font-black text-slate-900">
                            {m.tyLeThuHoiLuaKho != null
                              ? m.tyLeThuHoiLuaKho.toFixed(2)
                              : '—'}
                          </div>
                          <div className="text-[11px] font-bold text-rose-700">
                            {m.phanTramMatSauSay != null
                              ? `${m.phanTramMatSauSay.toFixed(2)}%`
                              : '—'}
                          </div>
                        </td>
                        <td
                          className="px-2.5 py-2 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord(r.id)}
                            className="rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            🗑️
                          </button>
                        </td>
                      </tr>
                      {isExpanded && lotCount > 1 && (
                        <tr className="bg-indigo-50/40">
                          <td colSpan={7} className="px-4 py-2 text-[11px]">
                            <div className="font-black text-indigo-900 mb-1">
                              Chi tiết {lotCount} xe trong phiếu:
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {r.sourceLots.map((sl, i) => (
                                <span
                                  key={`${sl.maLo}-${i}`}
                                  className="rounded-lg border border-indigo-200 bg-white px-2 py-1 font-semibold"
                                >
                                  {sl.vehicle} ({sl.maLo}) · {fmtNum(sl.weightKg)} kg
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Right: Detailed Edit Form */}
        <div className="xl:col-span-5 rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3 sticky top-4">
          {!editingRecord ? (
            <div className="py-12 text-center text-xs font-semibold text-slate-400">
              Bấm vào 1 dòng bên trái hoặc chọn lô từ File Lúa/Xay ở trên để mở form nhập liệu.
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div>
                  <div className="text-sm font-black text-slate-900">
                    📝 Form Phiếu {editingRecord.targetSheet}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Mọi thay đổi tự cập nhật — nhớ bấm &quot;Lưu&quot; ở đầu trang để lưu DB.
                  </div>
                </div>
                <span className="rounded-lg bg-teal-50 px-2.5 py-1 text-[11px] font-black text-teal-800">
                  {editingRecord.sourceLots.length > 1
                    ? `${editingRecord.sourceLots.length} xe gộp`
                    : editingRecord.sourceStatus === 'from_xay_incomplete'
                      ? 'Từ File Xay'
                      : editingRecord.sourceStatus === 'from_rice'
                        ? 'Từ File Lúa'
                        : 'Nhập tay'}
                </span>
              </div>

              {/* Section 1: Đầu vào */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500">Ngày Tháng</label>
                  <input
                    type="date"
                    value={editingRecord.ngayThang}
                    onChange={(e) => updateEditingField('ngayThang', e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500">Mã Xay</label>
                  <input
                    type="text"
                    value={editingRecord.maXay}
                    onChange={(e) => updateEditingField('maXay', e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500">Đội Nhập</label>
                  <input
                    type="text"
                    value={editingRecord.doiNhap}
                    onChange={(e) => updateEditingField('doiNhap', e.target.value)}
                    placeholder="Hạnh / Giang / ĐỨC..."
                    className="mt-0.5 w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-bold"
                  />
                </div>
                {editingRecord.targetSheet === 'LUC_NSX' && (
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-500">Thợ rằng</label>
                    <input
                      type="text"
                      value={editingRecord.thoRang}
                      onChange={(e) => updateEditingField('thoRang', e.target.value)}
                      placeholder="TRƯỜNG GIANG / PHÙNG"
                      className="mt-0.5 w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-bold"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500">Điểm Sấy</label>
                  <input
                    type="text"
                    value={editingRecord.diemSay}
                    onChange={(e) => updateEditingField('diemSay', e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500">Loại Lúa</label>
                  <input
                    type="text"
                    value={editingRecord.loaiLua}
                    onChange={(e) => updateEditingField('loaiLua', e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500">
                    Tên Phương Tiện (nhiều dòng)
                  </label>
                  <textarea
                    rows={3}
                    value={editingRecord.tenPhuongTien}
                    onChange={(e) => updateEditingField('tenPhuongTien', e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 p-2 font-bold text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500">
                    Mã Hiệu / NCC (nhiều dòng)
                  </label>
                  <textarea
                    rows={3}
                    value={editingRecord.maHieu}
                    onChange={(e) => updateEditingField('maHieu', e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 p-2 font-bold text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-500">
                    Mã Lô (nhiều dòng)
                  </label>
                  <textarea
                    rows={3}
                    value={editingRecord.maLo}
                    onChange={(e) => updateEditingField('maLo', e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 p-2 font-mono font-bold text-[11px]"
                  />
                </div>
              </div>

              {/* Section 2: Kết quả từ phiếu Gạo Sầy */}
              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-3 space-y-2">
                <div className="text-[11px] font-black text-emerald-900 uppercase">
                  Số liệu từ Phiếu Gạo Sầy &amp; Xay
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600">Cân Đầu Vào</label>
                    <input
                      type="number"
                      value={editingRecord.canDauVaoKg || ''}
                      onChange={(e) =>
                        updateEditingField('canDauVaoKg', Number(e.target.value) || 0)
                      }
                      className="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-black"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600">Lúa Khô Bồn</label>
                    <input
                      type="number"
                      value={editingRecord.luaKhoBonKg || ''}
                      onChange={(e) =>
                        updateEditingField('luaKhoBonKg', Number(e.target.value) || 0)
                      }
                      className="mt-0.5 w-full rounded-xl border border-emerald-300 bg-white px-2.5 py-1.5 font-black"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600">Lúa Khô Ghe</label>
                    <input
                      type="number"
                      value={editingRecord.luaKhoGheKg || ''}
                      onChange={(e) =>
                        updateEditingField('luaKhoGheKg', Number(e.target.value) || 0)
                      }
                      className="mt-0.5 w-full rounded-xl border border-emerald-300 bg-white px-2.5 py-1.5 font-black"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-rose-700">Gạo Sầy (kg)</label>
                    <input
                      type="number"
                      value={editingRecord.soLuongGaoSayKg || ''}
                      onChange={(e) =>
                        updateEditingField('soLuongGaoSayKg', Number(e.target.value) || 0)
                      }
                      className="mt-0.5 w-full rounded-xl border-2 border-emerald-500 bg-white px-2.5 py-1.5 font-black text-emerald-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600">Bồn Chứa Gạo</label>
                    <input
                      type="text"
                      value={editingRecord.bonChuaGao}
                      onChange={(e) => updateEditingField('bonChuaGao', e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600">Vào</label>
                    <input
                      type="text"
                      value={editingRecord.vao}
                      onChange={(e) => updateEditingField('vao', e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600">Ngày Xay</label>
                    <input
                      type="date"
                      value={editingRecord.ngayXay}
                      onChange={(e) => updateEditingField('ngayXay', e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2 py-1.5 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600">Bồn Lúa</label>
                    <input
                      type="text"
                      value={editingRecord.bonLua}
                      onChange={(e) => updateEditingField('bonLua', e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600">Mã Lau</label>
                    <input
                      type="text"
                      value={editingRecord.maLau}
                      onChange={(e) => updateEditingField('maLau', e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600">Lau</label>
                    <input
                      type="text"
                      value={editingRecord.lau}
                      onChange={(e) => updateEditingField('lau', e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600">Độ Ẩm</label>
                    <input
                      type="text"
                      value={editingRecord.doAm}
                      onChange={(e) => updateEditingField('doAm', e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600">Ghi chú</label>
                    <input
                      type="text"
                      value={editingRecord.ghiChu}
                      onChange={(e) => updateEditingField('ghiChu', e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                    />
                  </div>
                </div>

                {editingRecord.targetSheet === 'LUC_2' && (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-600">Bồn chuyển (Lức 2)</label>
                      <input
                        type="text"
                        value={editingRecord.bonChuyen}
                        onChange={(e) => updateEditingField('bonChuyen', e.target.value)}
                        className="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-600">Ngày chuyển (Lức 2)</label>
                      <input
                        type="date"
                        value={editingRecord.ngayChuyen}
                        onChange={(e) => updateEditingField('ngayChuyen', e.target.value)}
                        className="mt-0.5 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Section 3: 6 chỉ số công thức tự tính */}
              {editMetrics && (
                <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div>
                    <div className="text-[10px] text-slate-500 font-bold">Tổng Lúa Khô</div>
                    <div className="font-black text-slate-900">{fmtNum(editMetrics.tongLuaKhoKg)} kg</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-bold">Thu Hồi Lúa Khô</div>
                    <div className="font-black text-emerald-700">
                      {editMetrics.tyLeThuHoiLuaKho != null
                        ? editMetrics.tyLeThuHoiLuaKho.toFixed(2)
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-bold">Thu Hồi Đầu Vào</div>
                    <div className="font-black text-amber-700">
                      {editMetrics.tlThuHoiDauVao != null ? editMetrics.tlThuHoiDauVao.toFixed(2) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-bold">% Mất Sau Sấy</div>
                    <div className="font-black text-rose-700">
                      {editMetrics.phanTramMatSauSay != null
                        ? `${editMetrics.phanTramMatSauSay.toFixed(2)}%`
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-bold">Thu hồi trấu /20</div>
                    <div className="font-black text-slate-800">
                      {editMetrics.thuHoiTrauPer20 != null
                        ? editMetrics.thuHoiTrauPer20.toFixed(2)
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 font-bold">Tổng thu trấu</div>
                    <div className="font-black text-slate-800">
                      {editMetrics.tongThuTrauKg != null ? `${fmtNum(editMetrics.tongThuTrauKg)} kg` : '—'}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
