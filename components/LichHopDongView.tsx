'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileSpreadsheet,
  Lock,
  MessageSquareText,
  Plus,
  Save,
  Search,
  Share2,
  Trash2,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { matchUnaccent } from '@/lib/dang-tai/unaccent';
import {
  applyVehicleChatToSchedule,
  ApplyVehicleChatResult,
} from '@/lib/lich-hop-dong/chat-vehicle-parser';
import {
  ContractWorkbookEntry,
  contractEntryToLichRow,
  parseContractWorkbookForSchedule,
} from '@/lib/lich-hop-dong/contract-workbook';
import {
  addDaysIso,
  formatDmyVi,
  formatNumberVi,
  getTodayVietnamIso,
  isEditableDate,
  weekdayLabelVi,
} from '@/lib/lich-hop-dong/date-utils';
import { LICH_KCS_OPTIONS, RECEIVING_KCS_OPTIONS } from '@/lib/lich-hop-dong/kcs-options';
import {
  copySchedulePngToClipboard,
  renderScheduleCanvas,
  renderSchedulePngBlob,
  shareOrDownloadSchedulePng,
} from '@/lib/lich-hop-dong/schedule-image-renderer';
import { LichHopDongRow } from '@/lib/lich-hop-dong/types';

type QuickAddTab = 'contract' | 'lua_xe' | 'chot_lua';

interface ToastState {
  tone: 'ok' | 'err';
  text: string;
}

interface PreviewImageState {
  key: string;
  dataUrl: string;
  width: number;
  height: number;
}

interface LichHopDongViewProps {
  initialTodayIso?: string;
}

const DEFAULT_KCS_LIST = Array.from(
  new Set([
    'ĐÔ',
    'THỨC',
    'NHƠN',
    'KHÁNH',
    'KHA',
    'THUẬN',
    'MINH',
    'ĐẠT',
    'NHÀN',
    ...RECEIVING_KCS_OPTIONS,
    ...LICH_KCS_OPTIONS,
  ])
);

const QUICK_RICE_TYPES = [
  'LÚA TƯƠI ST24 VT',
  'LÚA TƯƠI OM18',
  'LÚA KHÔ OM18',
  'NẾP TƯƠI L4641',
];

const QUICK_QTY_CHIPS = [
  { label: '30 tấn', kg: 30000 },
  { label: '60 tấn', kg: 60000 },
  { label: '80 tấn', kg: 80000 },
  { label: '100 tấn', kg: 100000 },
];

function createRowId(prefix = 'row'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeRow(row: LichHopDongRow): LichHopDongRow {
  return {
    ...row,
    kcs: (row.kcs || row.receivingKcs || '').trim(),
    receivingKcs: '',
    supplier: row.supplier || '',
    contractNo: row.contractNo || '',
    season: row.season || '',
    riceType: row.riceType || '',
    quantityKg: Number(row.quantityKg) || 0,
    pricePerKg: Number(row.pricePerKg) || 0,
    location: row.location || '',
    note: row.note || '',
    receiveVehicle: row.receiveVehicle || '',
  };
}

function parseNumericInput(raw: string): number {
  const digitsOnly = raw.replace(/[^\d]/g, '');
  if (!digitsOnly) return 0;
  return Number.parseInt(digitsOnly, 10) || 0;
}

export default function LichHopDongView({ initialTodayIso }: LichHopDongViewProps) {
  const todayIso = useMemo(() => initialTodayIso || getTodayVietnamIso(), [initialTodayIso]);
  const tomorrowIso = useMemo(() => addDaysIso(todayIso, 1), [todayIso]);
  const day2Iso = useMemo(() => addDaysIso(todayIso, 2), [todayIso]);

  const [date, setDate] = useState<string>(() => addDaysIso(todayIso, 1));
  const [rows, setRows] = useState<LichHopDongRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [exportingExcel, setExportingExcel] = useState<boolean>(false);
  const [exportingImage, setExportingImage] = useState<boolean>(false);
  const [dirty, setDirty] = useState<boolean>(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  // Dữ liệu file Hợp đồng nền để tìm NCC & tự điền Hướng A
  const [contractEntries, setContractEntries] = useState<ContractWorkbookEntry[]>([]);
  const [contractLoading, setContractLoading] = useState<boolean>(true);
  const [knownKcsList, setKnownKcsList] = useState<string[]>(DEFAULT_KCS_LIST);

  // Khu vực 1: Nhập nhanh
  const [activeAddTab, setActiveAddTab] = useState<QuickAddTab>('contract');
  const [supplierQuery, setSupplierQuery] = useState<string>('');

  // Tab Lúa Xe
  const [luaXeSupplier, setLuaXeSupplier] = useState<string>('');
  const [luaXeContractNo, setLuaXeContractNo] = useState<string>('01');
  const [luaXeSeason, setLuaXeSeason] = useState<string>('Vụ Thu Đông');
  const [luaXeRiceType, setLuaXeRiceType] = useState<string>('LÚA TƯƠI ST24 VT');
  const [luaXeQtyKg, setLuaXeQtyKg] = useState<number>(100000);
  const [luaXePrice, setLuaXePrice] = useState<number>(9000);
  const [luaXeLocation, setLuaXeLocation] = useState<string>('NSX TM');
  const [luaXeKcs, setLuaXeKcs] = useState<string>('');

  // Tab KCS Chốt lúa
  const [selectedChotKcs, setSelectedChotKcs] = useState<string[]>([]);
  const [customChotKcs, setCustomChotKcs] = useState<string>('');
  const [chotSurveyNote, setChotSurveyNote] = useState<string>('');

  // Khu vực 2: Dán đoạn chat điều phương tiện
  const [chatInput, setChatInput] = useState<string>('');
  const [chatResult, setChatResult] = useState<ApplyVehicleChatResult | null>(null);

  // Khu vực 3: Mở rộng chi tiết từng thẻ
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});

  // Khu vực 4: Ảnh xem trước + cache PNG blob để Chia sẻ / Copy ngay không bị trình duyệt chặn gesture
  const [preview, setPreview] = useState<PreviewImageState | null>(null);
  const cachedBlobRef = useRef<{ key: string; blob: Blob } | null>(null);
  const scheduleFetchSeqRef = useRef<number>(0);

  const editable = isEditableDate(date, todayIso);

  const showToast = useCallback((tone: 'ok' | 'err', text: string) => {
    setToast({ tone, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Nạp ngầm danh sách KCS & File Hợp Đồng chuẩn từ hệ thống
  useEffect(() => {
    let active = true;

    async function loadBackgroundReferences() {
      const [optionsRes, sampleRes] = await Promise.allSettled([
        fetch('/api/lich-hop-dong/options').then((r) => (r.ok ? r.json() : null)),
        fetch(`/api/bao-cao-hop-dong/sample?t=${Date.now()}`, { cache: 'no-store' }),
      ]);

      if (!active) return;

      if (optionsRes.status === 'fulfilled' && optionsRes.value?.data?.kcs) {
        const mergedKcs = Array.from(
          new Set([
            ...DEFAULT_KCS_LIST,
            ...(optionsRes.value.data.kcs as string[]).map((k) => k.trim().toUpperCase()),
          ])
        ).filter(Boolean);
        setKnownKcsList(mergedKcs);
      }

      if (sampleRes.status === 'fulfilled' && sampleRes.value.ok) {
        try {
          const buf = await sampleRes.value.arrayBuffer();
          const parsed = parseContractWorkbookForSchedule(buf);
          if (!active) return;
          setContractEntries(parsed.entries);
          if (parsed.entries[0]?.season) {
            setLuaXeSeason(parsed.entries[0].season);
          }
        } catch {
          // Bỏ qua lỗi đọc file mẫu nếu chưa có trên server
        }
      }

      if (active) {
        setContractLoading(false);
      }
    }

    loadBackgroundReferences();
    return () => {
      active = false;
    };
  }, []);

  // Tải lịch của ngày đang chọn (có chống race condition khi bấm chuyển ngày liên tiếp)
  useEffect(() => {
    const reqSeq = scheduleFetchSeqRef.current + 1;
    scheduleFetchSeqRef.current = reqSeq;
    const controller = new AbortController();

    async function fetchScheduleForDate() {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await fetch(`/api/lich-hop-dong?date=${encodeURIComponent(date)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const json = await res.json();
        if (scheduleFetchSeqRef.current !== reqSeq) return;

        if (!res.ok || !json?.success) {
          throw new Error(json?.error || 'Không tải được dữ liệu lịch');
        }

        const loadedRows = Array.isArray(json.data?.rows)
          ? (json.data.rows as LichHopDongRow[]).map(normalizeRow)
          : [];
        setRows(loadedRows);
        setDirty(false);
        setChatResult(null);
        setExpandedRowIds({});
        if (json.data?.updatedAt) {
          const dt = new Date(json.data.updatedAt);
          if (!Number.isNaN(dt.getTime())) {
            setLastSavedAt(
              dt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
            );
          } else {
            setLastSavedAt(null);
          }
        } else {
          setLastSavedAt(null);
        }
      } catch (err) {
        if (controller.signal.aborted || scheduleFetchSeqRef.current !== reqSeq) return;
        setLoadError(err instanceof Error ? err.message : 'Lỗi kết nối máy chủ');
        setRows([]);
      } finally {
        if (scheduleFetchSeqRef.current === reqSeq) {
          setLoading(false);
        }
      }
    }

    fetchScheduleForDate();
    return () => controller.abort();
  }, [date]);

  const schedulePayloadKey = useMemo(() => `${date}__${JSON.stringify(rows)}`, [date, rows]);

  // Render trước ảnh PNG Canvas ngay trên trình duyệt để người dùng xem tức thì & giữ sẵn Blob
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const canvas = renderScheduleCanvas(date, rows);
        if (cancelled) return;
        const dataUrl = canvas.toDataURL('image/png');
        setPreview({
          key: schedulePayloadKey,
          dataUrl,
          width: canvas.width,
          height: canvas.height,
        });

        canvas.toBlob((blob) => {
          if (!cancelled && blob) {
            cachedBlobRef.current = { key: schedulePayloadKey, blob };
          }
        }, 'image/png');
      } catch {
        // Bỏ qua lỗi preview khi tab nền không vẽ được
      }
    }, 100);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [date, rows, schedulePayloadKey]);

  const totals = useMemo(() => {
    let totalKg = 0;
    let totalAmount = 0;
    for (const r of rows) {
      const qty = Number(r.quantityKg) || 0;
      const price = Number(r.pricePerKg) || 0;
      totalKg += qty;
      totalAmount += qty * price;
    }
    return { totalKg, totalAmount };
  }, [rows]);

  const tomorrowContractEntries = useMemo(
    () => contractEntries.filter((entry) => entry.expectedDate === date),
    [contractEntries, date]
  );

  // Lọc nhanh danh sách hợp đồng theo tìm kiếm không dấu, ưu tiên hợp đồng dự kiến đúng ngày
  const filteredContractEntries = useMemo(() => {
    const q = supplierQuery.trim();
    const pool = q
      ? contractEntries.filter(
          (e) =>
            matchUnaccent(e.supplier, q) ||
            matchUnaccent(e.kcs, q) ||
            matchUnaccent(e.riceType, q) ||
            matchUnaccent(e.location, q) ||
            matchUnaccent(e.contractNo, q)
        )
      : contractEntries;

    const sorted = [...pool].sort((a, b) => {
      const aMatch = a.expectedDate === date ? 0 : 1;
      const bMatch = b.expectedDate === date ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.supplier.localeCompare(b.supplier, 'vi');
    });

    return sorted.slice(0, q ? 20 : 10);
  }, [contractEntries, date, supplierQuery]);

  const updateRowField = useCallback(
    <K extends keyof LichHopDongRow>(rowId: string, field: K, value: LichHopDongRow[K]) => {
      setRows((prev) =>
        prev.map((item) => (item.id === rowId ? { ...item, [field]: value } : item))
      );
      setDirty(true);
    },
    []
  );

  const handleMoveRow = useCallback((index: number, delta: -1 | 1) => {
    setRows((prev) => {
      const targetIdx = index + delta;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, item);
      return copy;
    });
    setDirty(true);
  }, []);

  const handleDeleteRow = useCallback((rowId: string) => {
    setRows((prev) => prev.filter((item) => item.id !== rowId));
    setDirty(true);
  }, []);

  const handleAddContractEntry = useCallback(
    (entry: ContractWorkbookEntry) => {
      const newRow = normalizeRow(contractEntryToLichRow(entry));
      newRow.id = createRowId('hd');
      setRows((prev) => [...prev, newRow]);
      setDirty(true);
      setSupplierQuery('');
      showToast('ok', `Đã thêm ${entry.supplier}`);
    },
    [showToast]
  );

  const handleLoadAllPlannedForDate = useCallback(() => {
    if (tomorrowContractEntries.length === 0) return;
    const added = tomorrowContractEntries.map((entry) => {
      const row = normalizeRow(contractEntryToLichRow(entry));
      row.id = createRowId('hd');
      return row;
    });
    setRows((prev) => [...prev, ...added]);
    setDirty(true);
    showToast('ok', `Đã nạp ${added.length} hợp đồng dự kiến ngày ${formatDmyVi(date)}`);
  }, [date, showToast, tomorrowContractEntries]);

  const handleAddManualBlankRow = useCallback(() => {
    const newId = createRowId('manual');
    setRows((prev) => [
      ...prev,
      {
        id: newId,
        kcs: '',
        receivingKcs: '',
        supplier: supplierQuery.trim().toUpperCase(),
        contractNo: '',
        season: luaXeSeason,
        riceType: 'LÚA TƯƠI OM18',
        quantityKg: 0,
        pricePerKg: 0,
        location: '',
        note: '',
        receiveVehicle: '',
      },
    ]);
    setExpandedRowIds((prev) => ({ ...prev, [newId]: true }));
    setSupplierQuery('');
    setDirty(true);
  }, [luaXeSeason, supplierQuery]);

  const handleAddLuaXe = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const supplier = luaXeSupplier.trim().toUpperCase();
      if (!supplier) {
        showToast('err', 'Nhập tên Nhà cung cấp cho Lúa xe');
        return;
      }

      const newRow: LichHopDongRow = {
        id: createRowId('luaxe'),
        kcs: luaXeKcs.trim().toUpperCase(),
        receivingKcs: '',
        supplier,
        contractNo: luaXeContractNo.trim() || '01',
        season: luaXeSeason.trim() || 'Vụ Thu Đông',
        riceType: luaXeRiceType.trim().toUpperCase() || 'LÚA TƯƠI ST24 VT',
        quantityKg: luaXeQtyKg,
        pricePerKg: luaXePrice,
        location: luaXeLocation.trim().toUpperCase() || 'NSX TM',
        note: 'LÚA XE',
        receiveVehicle: '',
      };

      setRows((prev) => [...prev, newRow]);
      setLuaXeSupplier('');
      setLuaXeKcs('');
      setDirty(true);
      showToast('ok', `Đã thêm Lúa xe: ${supplier}`);
    },
    [
      luaXeContractNo,
      luaXeKcs,
      luaXeLocation,
      luaXePrice,
      luaXeQtyKg,
      luaXeRiceType,
      luaXeSeason,
      luaXeSupplier,
      showToast,
    ]
  );

  const handleToggleChotKcsChip = useCallback((name: string) => {
    setSelectedChotKcs((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  }, []);

  const handleAddKcsChotLua = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const targets = [...selectedChotKcs];
      const typedCustom = customChotKcs.trim().toUpperCase();
      if (typedCustom && !targets.includes(typedCustom)) {
        targets.push(typedCustom);
      }

      if (targets.length === 0) {
        showToast('err', 'Chọn hoặc gõ ít nhất 1 KCS chốt lúa');
        return;
      }

      const cleanSurvey = chotSurveyNote.trim().toUpperCase();
      const formattedNote = cleanSurvey
        ? `CHỐT LÚA\n(${cleanSurvey.replace(/^\(|\)$/g, '')})`
        : 'CHỐT LÚA';

      const created: LichHopDongRow[] = targets.map((kcsName) => ({
        id: createRowId('chot'),
        kcs: kcsName,
        receivingKcs: '',
        supplier: '',
        contractNo: '',
        season: '',
        riceType: '',
        quantityKg: 0,
        pricePerKg: 0,
        location: '',
        note: formattedNote,
        receiveVehicle: '',
      }));

      setRows((prev) => [...prev, ...created]);
      setSelectedChotKcs([]);
      setCustomChotKcs('');
      setChotSurveyNote('');
      setDirty(true);
      showToast('ok', `Đã thêm ${created.length} dòng Chốt lúa`);
    },
    [chotSurveyNote, customChotKcs, selectedChotKcs, showToast]
  );

  const handleApplyChat = useCallback(() => {
    if (!chatInput.trim()) {
      showToast('err', 'Dán hoặc nhập tin nhắn phương tiện trước khi áp dụng');
      return;
    }

    const result = applyVehicleChatToSchedule(chatInput, rows, contractEntries, date);
    setChatResult(result);

    if (result.updatedCount > 0 || result.addedCount > 0) {
      setRows(result.nextRows.map(normalizeRow));
      setDirty(true);
      showToast(
        'ok',
        `Cập nhật ${result.updatedCount} dòng${result.addedCount > 0 ? `, tự thêm ${result.addedCount} từ HĐ` : ''}`
      );
    } else {
      showToast('err', 'Chưa khớp được Nhà cung cấp nào từ đoạn chat vừa nhập');
    }
  }, [chatInput, contractEntries, date, rows, showToast]);

  const persistSchedule = useCallback(
    async (silent = false): Promise<boolean> => {
      if (!editable) {
        if (!silent) showToast('err', 'Ngày đã qua chỉ xem, không lưu chỉnh sửa');
        return false;
      }

      setSaving(true);
      try {
        const sanitizedRows = rows.map(normalizeRow);
        const res = await fetch('/api/lich-hop-dong', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ date, rows: sanitizedRows }),
        });
        const json = await res.json();
        if (!res.ok || !json?.success) {
          throw new Error(json?.error || 'Không lưu được lịch');
        }
        setDirty(false);
        setLastSavedAt(
          new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
        );
        if (!silent) {
          showToast('ok', `Đã lưu lịch ngày ${formatDmyVi(date)}`);
        }
        return true;
      } catch (err) {
        if (!silent) {
          showToast('err', err instanceof Error ? err.message : 'Lỗi lưu dữ liệu');
        }
        return false;
      } finally {
        setSaving(false);
      }
    },
    [date, editable, rows, showToast]
  );

  const getFreshPngBlob = useCallback(async (): Promise<Blob> => {
    if (cachedBlobRef.current && cachedBlobRef.current.key === schedulePayloadKey) {
      return cachedBlobRef.current.blob;
    }
    const { blob } = await renderSchedulePngBlob(date, rows);
    cachedBlobRef.current = { key: schedulePayloadKey, blob };
    return blob;
  }, [date, rows, schedulePayloadKey]);

  const handleShareOrDownloadPng = useCallback(async () => {
    setExportingImage(true);
    try {
      const blob = await getFreshPngBlob();
      const filename = `Ke-hoach-nhan-hang-${date}.png`;
      const outcome = await shareOrDownloadSchedulePng(blob, filename, date);

      if (dirty && editable) {
        void persistSchedule(true);
      }

      if (outcome === 'shared') {
        showToast('ok', 'Đã mở hộp thoại chia sẻ ảnh');
      } else if (outcome === 'downloaded') {
        showToast('ok', `Đã tải ảnh ${filename}`);
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Không xuất được ảnh PNG');
    } finally {
      setExportingImage(false);
    }
  }, [date, dirty, editable, getFreshPngBlob, persistSchedule, showToast]);

  const handleCopyPng = useCallback(async () => {
    setExportingImage(true);
    try {
      const blob = await getFreshPngBlob();
      await copySchedulePngToClipboard(blob);
      showToast('ok', 'Đã copy ảnh vào bộ nhớ tạm — mở Zalo dán ngay');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error
          ? err.message
          : 'Thiết bị không hỗ trợ copy trực tiếp, hãy bấm nút Tải / Gửi Ảnh'
      );
    } finally {
      setExportingImage(false);
    }
  }, [getFreshPngBlob, showToast]);

  const handleExportExcel = useCallback(async () => {
    setExportingExcel(true);
    try {
      const res = await fetch('/api/lich-hop-dong/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, rows: rows.map(normalizeRow) }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error || 'Lỗi xuất file Excel');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Lich_Hop_Dong_${date}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast('ok', `Đã tải Excel ngày ${formatDmyVi(date)}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Không xuất được file Excel');
    } finally {
      setExportingExcel(false);
    }
  }, [date, rows, showToast]);

  return (
    <div className="space-y-4">
      <datalist id="lich-known-kcs-list">
        {knownKcsList.map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>

      {/* Thông báo nổi nhanh */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed top-16 right-3 left-3 z-50 mx-auto max-w-md rounded-xl px-4 py-3 text-base/6 font-medium shadow-lg ring-1 sm:left-auto sm:right-6 sm:text-sm/5 ${
            toast.tone === 'ok'
              ? 'bg-emerald-950 text-white ring-emerald-800'
              : 'bg-red-900 text-white ring-red-700'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Đóng thông báo"
              className="relative shrink-0 rounded-md p-1 text-white/80 hover:text-white"
            >
              <span
                className="pointer-fine:hidden absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2"
                aria-hidden="true"
              />
              <X className="size-5 sm:size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Phần đầu: Chọn ngày & Tóm tắt */}
      <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-black/8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl/7 font-semibold tracking-tight text-zinc-950">
              Lên Lịch Hợp Đồng
            </h1>
            <p className="mt-0.5 text-base/6 text-zinc-600 sm:text-sm/5">
              {weekdayLabelVi(date)} · {formatDmyVi(date)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!editable && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs/4 font-medium text-amber-800 ring-1 ring-amber-600/20">
                <Lock className="size-3.5" />
                Chỉ xem (ngày cũ)
              </span>
            )}
            {dirty ? (
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs/4 font-medium text-amber-800 ring-1 ring-amber-600/20">
                Chưa lưu
              </span>
            ) : lastSavedAt ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs/4 font-medium text-emerald-800 ring-1 ring-emerald-700/15">
                <Check className="size-3.5" />
                Đã lưu {lastSavedAt}
              </span>
            ) : null}
          </div>
        </div>

        {/* Nút chọn nhanh ngày + ô chọn ngày */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {[
            { label: 'Hôm nay', value: todayIso },
            { label: 'Ngày mai', value: tomorrowIso },
            { label: 'Ngày kia', value: day2Iso },
          ].map((preset) => {
            const active = date === preset.value;
            return (
              <button
                key={preset.value}
                type="button"
                onClick={() => setDate(preset.value)}
                className={`rounded-lg px-3 py-2 text-sm/5 font-medium transition-colors sm:py-1.5 ${
                  active
                    ? 'bg-emerald-50 text-[#00703C] ring-1 ring-[#00703C]/40'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200/70'
                }`}
              >
                {preset.label}
              </button>
            );
          })}

          <div className="relative flex items-center">
            <label htmlFor="schedule-date-picker" className="sr-only">
              Chọn ngày khác
            </label>
            <Calendar className="pointer-events-none absolute left-2.5 size-4 text-zinc-500" />
            <input
              id="schedule-date-picker"
              name="scheduleDate"
              type="date"
              value={date}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
              className="rounded-lg bg-white py-2 pr-2.5 pl-8 text-base/6 text-zinc-900 ring-1 ring-black/10 focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] sm:py-1.5 sm:text-sm/5"
            />
          </div>
        </div>

        {/* Thanh tóm tắt tổng hợp */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-zinc-50 px-3.5 py-2.5 text-base/6 tabular-nums ring-1 ring-black/5 sm:text-sm/5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-zinc-700">
            <span>
              <strong className="font-semibold text-zinc-950">{rows.length}</strong> dòng
            </span>
            <span>
              Tổng:{' '}
              <strong className="font-semibold text-[#C00000]">
                {formatNumberVi(totals.totalKg)} kg
              </strong>
            </span>
            <span>
              Tiền:{' '}
              <strong className="font-semibold text-zinc-950">
                {formatNumberVi(totals.totalAmount)} đ
              </strong>
            </span>
          </div>

          {editable && tomorrowContractEntries.length > 0 && rows.length === 0 && (
            <button
              type="button"
              onClick={handleLoadAllPlannedForDate}
              className="rounded-lg bg-emerald-50 px-3 py-1.5 text-sm/5 font-medium text-[#00703C] ring-1 ring-[#00703C]/25 hover:bg-emerald-100/70"
            >
              Nạp {tomorrowContractEntries.length} HĐ ngày {formatDmyVi(date)}
            </button>
          )}
        </div>
      </section>

      {/* Khu vực 1: Thêm nhanh NCC / Lúa xe / KCS Chốt lúa */}
      {editable && (
        <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-black/8">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-zinc-100 p-1">
            <button
              type="button"
              onClick={() => setActiveAddTab('contract')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-sm/5 font-medium whitespace-nowrap transition-colors sm:py-1.5 ${
                activeAddTab === 'contract'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <Search className="size-4 shrink-0" />
              Từ Hợp đồng
            </button>
            <button
              type="button"
              onClick={() => setActiveAddTab('lua_xe')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-sm/5 font-medium whitespace-nowrap transition-colors sm:py-1.5 ${
                activeAddTab === 'lua_xe'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <Truck className="size-4 shrink-0" />
              Lúa xe
            </button>
            <button
              type="button"
              onClick={() => setActiveAddTab('chot_lua')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-sm/5 font-medium whitespace-nowrap transition-colors sm:py-1.5 ${
                activeAddTab === 'chot_lua'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <UserCheck className="size-4 shrink-0" />
              Chốt lúa
            </button>
          </div>

          {activeAddTab === 'contract' && (
            <div className="mt-3 space-y-2.5">
              <div className="relative">
                <label htmlFor="contract-supplier-search" className="sr-only">
                  Tìm nhanh Nhà cung cấp từ file Hợp đồng
                </label>
                <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-zinc-400 sm:size-4" />
                <input
                  id="contract-supplier-search"
                  name="supplierSearch"
                  type="search"
                  value={supplierQuery}
                  onChange={(e) => setSupplierQuery(e.target.value)}
                  placeholder="Gõ tên NCC không dấu (vd: ut bac hoa, sang, om18...)"
                  className="w-full rounded-xl bg-zinc-50 py-2.5 pr-10 pl-9 text-base/6 text-zinc-950 ring-1 ring-black/10 placeholder:text-zinc-400 focus:bg-white focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] sm:py-2 sm:text-sm/5"
                />
                {supplierQuery && (
                  <button
                    type="button"
                    onClick={() => setSupplierQuery('')}
                    aria-label="Xóa từ khóa tìm kiếm"
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-zinc-500 hover:text-zinc-800"
                  >
                    <span
                      className="pointer-fine:hidden absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2"
                      aria-hidden="true"
                    />
                    <X className="size-4" />
                  </button>
                )}
              </div>

              {contractLoading ? (
                <p className="py-2 text-base/6 text-zinc-500 sm:text-sm/5">
                  Đang nạp danh sách hợp đồng...
                </p>
              ) : filteredContractEntries.length === 0 ? (
                <div className="rounded-xl bg-zinc-50 px-3 py-2.5 text-base/6 text-zinc-600 sm:text-sm/5">
                  {contractEntries.length === 0
                    ? 'Chưa đọc được file Hợp đồng mẫu trên hệ thống.'
                    : 'Không thấy NCC khớp từ khóa này trong các HĐ đang mở.'}
                </div>
              ) : (
                <div className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
                  {filteredContractEntries.map((entry) => {
                    const isDateMatch = entry.expectedDate === date;
                    return (
                      <button
                        key={entry.entryId}
                        type="button"
                        onClick={() => handleAddContractEntry(entry)}
                        className="flex w-full items-center justify-between gap-3 rounded-xl bg-zinc-50 px-3 py-2.5 text-left ring-1 ring-black/6 transition-colors hover:bg-emerald-50/70 active:bg-emerald-50"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-zinc-950">{entry.supplier}</span>
                            {isDateMatch && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs/4 font-medium text-[#00703C]">
                                Dự kiến {formatDmyVi(date)}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-sm/5 text-zinc-600">
                            {entry.kcs ? `${entry.kcs} · ` : ''}
                            HĐ {entry.contractNo || '—'} · {entry.riceType || '—'} ·{' '}
                            {formatNumberVi(entry.quantityKg)} kg · {formatNumberVi(entry.pricePerKg)} đ
                          </p>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-sm/5 font-medium text-[#00703C] ring-1 ring-[#00703C]/25">
                          <Plus className="size-4" />
                          Thêm
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {tomorrowContractEntries.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleLoadAllPlannedForDate}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-sm/5 font-medium text-[#00703C] ring-1 ring-[#00703C]/20 hover:bg-emerald-100/70"
                  >
                    <Plus className="size-4" />
                    Nạp {tomorrowContractEntries.length} HĐ ngày {formatDmyVi(date)}
                  </button>
                ) : (
                  <div />
                )}
                <button
                  type="button"
                  onClick={handleAddManualBlankRow}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm/5 font-medium text-zinc-700 hover:bg-zinc-100"
                >
                  <Plus className="size-4" />
                  Thêm dòng tự nhập tay
                </button>
              </div>
            </div>
          )}

          {activeAddTab === 'lua_xe' && (
            <form onSubmit={handleAddLuaXe} className="mt-3 space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="lua-xe-supplier"
                    className="mb-1 block text-sm/5 font-medium text-zinc-700"
                  >
                    Nhà cung cấp (Lúa xe)
                  </label>
                  <input
                    id="lua-xe-supplier"
                    name="luaXeSupplier"
                    type="text"
                    value={luaXeSupplier}
                    onChange={(e) => setLuaXeSupplier(e.target.value)}
                    placeholder="VD: THỐNG SÓC TRĂNG"
                    className="w-full rounded-xl bg-white px-3 py-2 text-base/6 uppercase ring-1 ring-black/10 focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] sm:text-sm/5"
                  />
                </div>

                <div>
                  <label
                    htmlFor="lua-xe-kcs"
                    className="mb-1 block text-sm/5 font-medium text-zinc-700"
                  >
                    KCS (có thể bỏ trống)
                  </label>
                  <input
                    id="lua-xe-kcs"
                    name="luaXeKcs"
                    type="text"
                    list="lich-known-kcs-list"
                    value={luaXeKcs}
                    onChange={(e) => setLuaXeKcs(e.target.value)}
                    placeholder="VD: ĐÔ"
                    className="w-full rounded-xl bg-white px-3 py-2 text-base/6 uppercase ring-1 ring-black/10 focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] sm:text-sm/5"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="lua-xe-rice-type"
                  className="mb-1 block text-sm/5 font-medium text-zinc-700"
                >
                  Loại lúa
                </label>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {QUICK_RICE_TYPES.map((rt) => (
                    <button
                      key={rt}
                      type="button"
                      onClick={() => setLuaXeRiceType(rt)}
                      className={`rounded-lg px-2.5 py-1 text-xs/5 font-medium ring-1 transition-colors ${
                        luaXeRiceType === rt
                          ? 'bg-emerald-50 text-[#00703C] ring-[#00703C]/35'
                          : 'bg-zinc-50 text-zinc-700 ring-black/10'
                      }`}
                    >
                      {rt}
                    </button>
                  ))}
                </div>
                <input
                  id="lua-xe-rice-type"
                  name="luaXeRiceType"
                  type="text"
                  value={luaXeRiceType}
                  onChange={(e) => setLuaXeRiceType(e.target.value)}
                  className="w-full rounded-xl bg-white px-3 py-2 text-base/6 uppercase ring-1 ring-black/10 focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] sm:text-sm/5"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="lua-xe-qty"
                    className="mb-1 block text-sm/5 font-medium text-zinc-700"
                  >
                    Số lượng (kg)
                  </label>
                  <input
                    id="lua-xe-qty"
                    name="luaXeQtyKg"
                    type="text"
                    inputMode="numeric"
                    value={luaXeQtyKg ? String(luaXeQtyKg) : ''}
                    onChange={(e) => setLuaXeQtyKg(parseNumericInput(e.target.value))}
                    className="w-full rounded-xl bg-white px-3 py-2 text-base/6 tabular-nums ring-1 ring-black/10 focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] sm:text-sm/5"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {QUICK_QTY_CHIPS.map((c) => (
                      <button
                        key={c.kg}
                        type="button"
                        onClick={() => setLuaXeQtyKg(c.kg)}
                        className="rounded-md bg-zinc-100 px-2 py-0.5 text-xs/4 text-zinc-700 hover:bg-zinc-200"
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="lua-xe-price"
                    className="mb-1 block text-sm/5 font-medium text-zinc-700"
                  >
                    Giá hết phí (đ/kg)
                  </label>
                  <input
                    id="lua-xe-price"
                    name="luaXePrice"
                    type="text"
                    inputMode="numeric"
                    value={luaXePrice ? String(luaXePrice) : ''}
                    onChange={(e) => setLuaXePrice(parseNumericInput(e.target.value))}
                    className="w-full rounded-xl bg-white px-3 py-2 text-base/6 tabular-nums ring-1 ring-black/10 focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] sm:text-sm/5"
                  />
                  <p className="mt-1.5 text-xs/4 text-zinc-500 tabular-nums">
                    Thành tiền: {formatNumberVi(luaXeQtyKg * luaXePrice)} đ
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label
                    htmlFor="lua-xe-contract"
                    className="mb-1 block text-sm/5 font-medium text-zinc-700"
                  >
                    Số HĐ
                  </label>
                  <input
                    id="lua-xe-contract"
                    name="luaXeContractNo"
                    type="text"
                    value={luaXeContractNo}
                    onChange={(e) => setLuaXeContractNo(e.target.value)}
                    className="w-full rounded-xl bg-white px-3 py-2 text-base/6 ring-1 ring-black/10 sm:text-sm/5"
                  />
                </div>
                <div>
                  <label
                    htmlFor="lua-xe-season"
                    className="mb-1 block text-sm/5 font-medium text-zinc-700"
                  >
                    Vụ
                  </label>
                  <input
                    id="lua-xe-season"
                    name="luaXeSeason"
                    type="text"
                    value={luaXeSeason}
                    onChange={(e) => setLuaXeSeason(e.target.value)}
                    className="w-full rounded-xl bg-white px-3 py-2 text-base/6 ring-1 ring-black/10 sm:text-sm/5"
                  />
                </div>
                <div>
                  <label
                    htmlFor="lua-xe-location"
                    className="mb-1 block text-sm/5 font-medium text-zinc-700"
                  >
                    Địa điểm
                  </label>
                  <input
                    id="lua-xe-location"
                    name="luaXeLocation"
                    type="text"
                    value={luaXeLocation}
                    onChange={(e) => setLuaXeLocation(e.target.value)}
                    className="w-full rounded-xl bg-white px-3 py-2 text-base/6 uppercase ring-1 ring-black/10 sm:text-sm/5"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 py-2 pr-3 pl-2.5 text-sm/5 font-semibold text-[#00703C] ring-1 ring-[#00703C]/30 hover:bg-emerald-100"
                >
                  <Plus className="size-4" />
                  Thêm Lúa xe
                </button>
              </div>
            </form>
          )}

          {activeAddTab === 'chot_lua' && (
            <form onSubmit={handleAddKcsChotLua} className="mt-3 space-y-3">
              <div>
                <p className="mb-1.5 text-sm/5 font-medium text-zinc-700">
                  Bấm chọn nhanh 1 hoặc nhiều KCS đi Chốt lúa
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {knownKcsList.map((kcsName) => {
                    const selected = selectedChotKcs.includes(kcsName);
                    return (
                      <button
                        key={kcsName}
                        type="button"
                        onClick={() => handleToggleChotKcsChip(kcsName)}
                        className={`rounded-lg px-3 py-1.5 text-sm/5 font-medium ring-1 transition-colors ${
                          selected
                            ? 'bg-emerald-50 text-[#00703C] ring-[#00703C]'
                            : 'bg-zinc-50 text-zinc-700 ring-black/10 hover:bg-zinc-100'
                        }`}
                      >
                        {kcsName}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="chot-custom-kcs"
                    className="mb-1 block text-sm/5 font-medium text-zinc-700"
                  >
                    Hoặc nhập tên KCS khác
                  </label>
                  <input
                    id="chot-custom-kcs"
                    name="customChotKcs"
                    type="text"
                    value={customChotKcs}
                    onChange={(e) => setCustomChotKcs(e.target.value)}
                    placeholder="VD: ĐẠT"
                    className="w-full rounded-xl bg-white px-3 py-2 text-base/6 uppercase ring-1 ring-black/10 focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] sm:text-sm/5"
                  />
                </div>
                <div>
                  <label
                    htmlFor="chot-survey-note"
                    className="mb-1 block text-sm/5 font-medium text-zinc-700"
                  >
                    Ghi chú khảo sát chữ đỏ (tùy chọn)
                  </label>
                  <input
                    id="chot-survey-note"
                    name="chotSurveyNote"
                    type="text"
                    value={chotSurveyNote}
                    onChange={(e) => setChotSurveyNote(e.target.value)}
                    placeholder="VD: KHẢO SÁT THỐNG SÓC TRĂNG"
                    className="w-full rounded-xl bg-white px-3 py-2 text-base/6 uppercase ring-1 ring-black/10 focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] sm:text-sm/5"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 py-2 pr-3 pl-2.5 text-sm/5 font-semibold text-[#00703C] ring-1 ring-[#00703C]/30 hover:bg-emerald-100"
                >
                  <Plus className="size-4" />
                  Thêm KCS Chốt lúa
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Khu vực 2: Dán đoạn chat điều phương tiện */}
      {editable && (
        <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-black/8">
          <div className="flex items-start gap-2.5">
            <MessageSquareText className="mt-0.5 size-5 shrink-0 text-[#00703C]" />
            <div>
              <h2 className="text-base/6 font-semibold text-zinc-950">
                Dán đoạn chat / Gõ nhanh Phương tiện
              </h2>
              <p className="mt-0.5 text-sm/5 text-zinc-600">
                Tự tìm nhóm trong lịch để gắn phương tiện, hoặc tự kéo thêm Nhà cung cấp từ Hợp đồng nếu chưa có.
              </p>
            </div>
          </div>

          <div className="mt-3">
            <label htmlFor="chat-vehicle-input" className="sr-only">
              Nội dung tin nhắn điều phương tiện
            </label>
            <textarea
              id="chat-vehicle-input"
              name="chatVehicleInput"
              rows={4}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={`Ví dụ:\n@Đông-NN01 @Trường-NN15 nhận nhóm Sang Thạnh Hóa\nÚt Bắc Hòa: Ghe Trình\nHằng Kiên Giang: Tàu Tới, Ghe Bé 5`}
              className="w-full rounded-xl bg-zinc-50 px-3 py-2.5 text-base/6 text-zinc-950 ring-1 ring-black/10 placeholder:text-zinc-400 focus:bg-white focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] sm:text-sm/5"
            />
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2">
            {chatInput ? (
              <button
                type="button"
                onClick={() => {
                  setChatInput('');
                  setChatResult(null);
                }}
                className="rounded-lg px-3 py-2 text-sm/5 font-medium text-zinc-600 hover:bg-zinc-100 sm:py-1.5"
              >
                Xóa nội dung
              </button>
            ) : (
              <p className="text-xs/5 text-zinc-500">Hỗ trợ viết tắt NN01, NN15</p>
            )}

            <button
              type="button"
              onClick={handleApplyChat}
              disabled={!chatInput.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 py-2 pr-3 pl-2.5 text-sm/5 font-semibold text-[#00703C] ring-1 ring-[#00703C]/30 hover:bg-emerald-100 disabled:opacity-50"
            >
              <Check className="size-4" />
              Cập nhật vào lịch
            </button>
          </div>

          {chatResult && (
            <div className="mt-3 space-y-2 rounded-xl bg-zinc-50 p-3 text-sm/5 ring-1 ring-black/6">
              {chatResult.details.length > 0 && (
                <ul role="list" className="space-y-1 text-zinc-800">
                  {chatResult.details.map((d) => (
                    <li key={`${d.rowId}-${d.action}`} className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-xs/4 font-semibold ${
                          d.action === 'added'
                            ? 'bg-sky-100 text-sky-900'
                            : 'bg-emerald-100 text-emerald-900'
                        }`}
                      >
                        {d.action === 'added' ? 'Tự thêm HĐ' : 'Cập nhật'}
                      </span>
                      <strong className="font-semibold">{d.supplier}</strong>
                      <span className="text-zinc-500">→</span>
                      <span className="font-medium text-zinc-900">
                        {d.receiveVehicle.replace(/\n/g, ' · ')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {chatResult.unmatchedLines.length > 0 && (
                <div className="flex items-start gap-2 rounded-lg bg-amber-50 px-2.5 py-2 text-amber-900 ring-1 ring-amber-600/20">
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-700" />
                  <div>
                    <p className="font-medium">Chưa khớp được {chatResult.unmatchedLines.length} dòng:</p>
                    <p className="mt-0.5 text-xs/4 text-amber-800">
                      {chatResult.unmatchedLines.join(' | ')}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Khu vực 3: Danh sách các dòng trong lịch (Card dọc tối ưu điện thoại) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base/6 font-semibold text-zinc-950">
            Danh sách nhận hàng ({rows.length})
          </h2>
          {rows.length > 0 && editable && (
            <button
              type="button"
              onClick={handleAddManualBlankRow}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm/5 font-medium text-[#00703C] hover:bg-emerald-50"
            >
              <Plus className="size-4" />
              Dòng mới
            </button>
          )}
        </div>

        {loading ? (
          <div className="rounded-2xl bg-white p-8 text-center text-base/6 text-zinc-500 ring-1 ring-black/8 sm:text-sm/5">
            Đang tải kế hoạch ngày {formatDmyVi(date)}...
          </div>
        ) : loadError ? (
          <div className="rounded-2xl bg-red-50 p-4 text-base/6 text-red-800 ring-1 ring-red-600/20 sm:text-sm/5">
            {loadError}
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl bg-white p-6 text-center ring-1 ring-black/8">
            <p className="text-base/6 text-zinc-600 sm:text-sm/5">
              Chưa có dòng nào cho ngày {formatDmyVi(date)}. Chọn NCC từ Hợp đồng, bấm Lúa xe / Chốt lúa hoặc dán tin nhắn phương tiện ở trên.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {rows.map((row, idx) => {
              const isExpanded = Boolean(expandedRowIds[row.id]);
              const amount = (Number(row.quantityKg) || 0) * (Number(row.pricePerKg) || 0);
              const titleText =
                row.supplier.trim() ||
                (row.kcs ? `KCS ${row.kcs} · CHỐT LÚA` : 'Dòng chưa điền Nhà cung cấp');
              const isNoteSpecial = Boolean(row.note.trim());

              return (
                <article
                  key={row.id}
                  className="rounded-2xl bg-white p-3.5 shadow-xs ring-1 ring-black/8 sm:p-4"
                >
                  {/* Đầu thẻ: STT + Tên NCC + Nút Lên/Xuống/Xóa */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-xs/4 font-semibold text-zinc-700 tabular-nums">
                          {idx + 1}
                        </span>
                        <h3 className="truncate text-base/6 font-semibold text-zinc-950">
                          {titleText}
                        </h3>
                        {isNoteSpecial && (
                          <span className="rounded-md bg-red-50 px-2 py-0.5 text-xs/4 font-semibold text-[#C00000] ring-1 ring-red-600/15">
                            {row.note.split('\n')[0]}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-sm/5 text-zinc-600">
                        {[
                          row.contractNo ? `HĐ ${row.contractNo}` : '',
                          row.season,
                          row.riceType,
                          row.location,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Chưa có chi tiết hợp đồng'}
                      </p>
                    </div>

                    {editable && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleMoveRow(idx, -1)}
                          disabled={idx === 0}
                          aria-label={`Đưa dòng ${idx + 1} lên`}
                          className="relative rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30"
                        >
                          <span
                            className="pointer-fine:hidden absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2"
                            aria-hidden="true"
                          />
                          <ArrowUp className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveRow(idx, 1)}
                          disabled={idx === rows.length - 1}
                          aria-label={`Đưa dòng ${idx + 1} xuống`}
                          className="relative rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 disabled:opacity-30"
                        >
                          <span
                            className="pointer-fine:hidden absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2"
                            aria-hidden="true"
                          />
                          <ArrowDown className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(row.id)}
                          aria-label={`Xóa dòng ${idx + 1}`}
                          className="relative rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                        >
                          <span
                            className="pointer-fine:hidden absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2"
                            aria-hidden="true"
                          />
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Các ô sửa nhanh trên 1 màn hình điện thoại */}
                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div>
                      <label
                        htmlFor={`row-kcs-${row.id}`}
                        className="mb-1 block text-xs/4 font-medium text-zinc-600"
                      >
                        KCS
                      </label>
                      <input
                        id={`row-kcs-${row.id}`}
                        name={`kcs-${row.id}`}
                        type="text"
                        list="lich-known-kcs-list"
                        disabled={!editable}
                        value={row.kcs}
                        onChange={(e) => updateRowField(row.id, 'kcs', e.target.value.toUpperCase())}
                        placeholder="Tên KCS"
                        className="w-full rounded-xl bg-zinc-50 px-2.5 py-2 text-base/6 font-medium uppercase ring-1 ring-black/10 focus:bg-white focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] disabled:opacity-60 sm:py-1.5 sm:text-sm/5"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`row-qty-${row.id}`}
                        className="mb-1 block text-xs/4 font-medium text-zinc-600"
                      >
                        Số lượng (kg)
                      </label>
                      <input
                        id={`row-qty-${row.id}`}
                        name={`qty-${row.id}`}
                        type="text"
                        inputMode="numeric"
                        disabled={!editable}
                        value={row.quantityKg > 0 ? String(row.quantityKg) : ''}
                        onChange={(e) =>
                          updateRowField(row.id, 'quantityKg', parseNumericInput(e.target.value))
                        }
                        placeholder="0"
                        className="w-full rounded-xl bg-zinc-50 px-2.5 py-2 text-base/6 font-semibold text-[#C00000] tabular-nums ring-1 ring-black/10 focus:bg-white focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] disabled:opacity-60 sm:py-1.5 sm:text-sm/5"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`row-price-${row.id}`}
                        className="mb-1 block text-xs/4 font-medium text-zinc-600"
                      >
                        Giá hết phí
                      </label>
                      <input
                        id={`row-price-${row.id}`}
                        name={`price-${row.id}`}
                        type="text"
                        inputMode="numeric"
                        disabled={!editable}
                        value={row.pricePerKg > 0 ? String(row.pricePerKg) : ''}
                        onChange={(e) =>
                          updateRowField(row.id, 'pricePerKg', parseNumericInput(e.target.value))
                        }
                        placeholder="0"
                        className="w-full rounded-xl bg-zinc-50 px-2.5 py-2 text-base/6 tabular-nums ring-1 ring-black/10 focus:bg-white focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] disabled:opacity-60 sm:py-1.5 sm:text-sm/5"
                      />
                    </div>

                    <div className="flex flex-col justify-end rounded-xl bg-zinc-50 px-2.5 py-2 ring-1 ring-black/6 sm:py-1.5">
                      <p className="text-xs/4 text-zinc-500">Thành tiền</p>
                      <p className="font-semibold text-zinc-900 tabular-nums">
                        {amount > 0 ? formatNumberVi(amount) : '—'}
                      </p>
                    </div>
                  </div>

                  {/* Phương tiện nhận hàng */}
                  <div className="mt-2.5">
                    <label
                      htmlFor={`row-vehicle-${row.id}`}
                      className="mb-1 block text-xs/4 font-medium text-zinc-600"
                    >
                      Phương tiện nhận hàng
                    </label>
                    <textarea
                      id={`row-vehicle-${row.id}`}
                      name={`vehicle-${row.id}`}
                      rows={Math.max(2, row.receiveVehicle.split('\n').length)}
                      disabled={!editable}
                      value={row.receiveVehicle}
                      onChange={(e) =>
                        updateRowField(row.id, 'receiveVehicle', e.target.value.toUpperCase())
                      }
                      placeholder="VD: 1. GHE TRÌNH"
                      className="w-full rounded-xl bg-zinc-50 px-2.5 py-2 text-base/6 font-medium uppercase ring-1 ring-black/10 focus:bg-white focus:outline-2 focus:-outline-offset-1 focus:outline-[#00703C] disabled:opacity-60 sm:py-1.5 sm:text-sm/5"
                    />
                  </div>

                  {/* Nút mở rộng sửa thông tin HĐ / Địa điểm / Ghi chú */}
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedRowIds((prev) => ({ ...prev, [row.id]: !isExpanded }))
                      }
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm/5 font-medium text-zinc-600 hover:bg-zinc-100"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="size-4" />
                          Thu gọn chi tiết
                        </>
                      ) : (
                        <>
                          <ChevronDown className="size-4" />
                          Sửa Nhà cung cấp, HĐ, Địa điểm, Ghi chú
                        </>
                      )}
                    </button>

                    {isExpanded && (
                      <div className="mt-2 grid grid-cols-1 gap-2.5 border-t border-zinc-100 pt-2.5 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor={`row-supplier-${row.id}`}
                            className="mb-1 block text-xs/4 font-medium text-zinc-600"
                          >
                            Nhà cung cấp
                          </label>
                          <input
                            id={`row-supplier-${row.id}`}
                            name={`supplier-${row.id}`}
                            type="text"
                            disabled={!editable}
                            value={row.supplier}
                            onChange={(e) =>
                              updateRowField(row.id, 'supplier', e.target.value.toUpperCase())
                            }
                            className="w-full rounded-xl bg-zinc-50 px-2.5 py-2 text-base/6 uppercase ring-1 ring-black/10 focus:bg-white disabled:opacity-60 sm:py-1.5 sm:text-sm/5"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`row-rice-${row.id}`}
                            className="mb-1 block text-xs/4 font-medium text-zinc-600"
                          >
                            Loại lúa
                          </label>
                          <input
                            id={`row-rice-${row.id}`}
                            name={`rice-${row.id}`}
                            type="text"
                            disabled={!editable}
                            value={row.riceType}
                            onChange={(e) =>
                              updateRowField(row.id, 'riceType', e.target.value.toUpperCase())
                            }
                            className="w-full rounded-xl bg-zinc-50 px-2.5 py-2 text-base/6 uppercase ring-1 ring-black/10 focus:bg-white disabled:opacity-60 sm:py-1.5 sm:text-sm/5"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label
                              htmlFor={`row-contract-${row.id}`}
                              className="mb-1 block text-xs/4 font-medium text-zinc-600"
                            >
                              Số HĐ
                            </label>
                            <input
                              id={`row-contract-${row.id}`}
                              name={`contractNo-${row.id}`}
                              type="text"
                              disabled={!editable}
                              value={row.contractNo}
                              onChange={(e) =>
                                updateRowField(row.id, 'contractNo', e.target.value)
                              }
                              className="w-full rounded-xl bg-zinc-50 px-2.5 py-2 text-base/6 ring-1 ring-black/10 focus:bg-white disabled:opacity-60 sm:py-1.5 sm:text-sm/5"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`row-season-${row.id}`}
                              className="mb-1 block text-xs/4 font-medium text-zinc-600"
                            >
                              Vụ
                            </label>
                            <input
                              id={`row-season-${row.id}`}
                              name={`season-${row.id}`}
                              type="text"
                              disabled={!editable}
                              value={row.season}
                              onChange={(e) => updateRowField(row.id, 'season', e.target.value)}
                              className="w-full rounded-xl bg-zinc-50 px-2.5 py-2 text-base/6 ring-1 ring-black/10 focus:bg-white disabled:opacity-60 sm:py-1.5 sm:text-sm/5"
                            />
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor={`row-location-${row.id}`}
                            className="mb-1 block text-xs/4 font-medium text-zinc-600"
                          >
                            Địa điểm
                          </label>
                          <input
                            id={`row-location-${row.id}`}
                            name={`location-${row.id}`}
                            type="text"
                            disabled={!editable}
                            value={row.location}
                            onChange={(e) =>
                              updateRowField(row.id, 'location', e.target.value.toUpperCase())
                            }
                            className="w-full rounded-xl bg-zinc-50 px-2.5 py-2 text-base/6 uppercase ring-1 ring-black/10 focus:bg-white disabled:opacity-60 sm:py-1.5 sm:text-sm/5"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label
                            htmlFor={`row-note-${row.id}`}
                            className="mb-1 block text-xs/4 font-medium text-zinc-600"
                          >
                            Ghi chú (dòng trong ngoặc tròn sẽ tự tô đỏ khi xuất ảnh)
                          </label>
                          <textarea
                            id={`row-note-${row.id}`}
                            name={`note-${row.id}`}
                            rows={2}
                            disabled={!editable}
                            value={row.note}
                            onChange={(e) =>
                              updateRowField(row.id, 'note', e.target.value.toUpperCase())
                            }
                            placeholder="VD: CHỐT LÚA (KHẢO SÁT THỐNG SÓC TRĂNG)"
                            className="w-full rounded-xl bg-zinc-50 px-2.5 py-2 text-base/6 uppercase ring-1 ring-black/10 focus:bg-white disabled:opacity-60 sm:py-1.5 sm:text-sm/5"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Khu vực 4: Xem trước Ảnh PNG xuất chuẩn mẫu */}
      <section className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-black/8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base/6 font-semibold text-zinc-950">Ảnh Kế Hoạch Xuất Zalo</h2>
            <p className="text-sm/5 text-zinc-600">
              Tự động cắt đúng khung bảng chuẩn. Có thể bấm giữ lên ảnh để Lưu hoặc Gửi.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exportingExcel}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 py-1.5 pr-2.5 pl-2 text-sm/5 font-medium text-zinc-800 hover:bg-zinc-200/70 disabled:opacity-50"
          >
            <FileSpreadsheet className="size-4" />
            {exportingExcel ? 'Đang xuất...' : 'Xuất Excel'}
          </button>
        </div>

        <div className="mt-3 overflow-x-auto rounded-[min(1vw,12px)] bg-zinc-100 p-1.5 ring-1 ring-black/10">
          {preview ? (
            <Image
              src={preview.dataUrl}
              alt={`Kế hoạch nhận hàng ${formatDmyVi(date)}`}
              width={preview.width}
              height={preview.height}
              unoptimized
              loading="eager"
              className="h-auto w-full rounded-lg bg-white"
            />
          ) : (
            <div className="flex h-36 items-center justify-center text-sm/5 text-zinc-500">
              Đang dựng ảnh xem trước...
            </div>
          )}
        </div>
      </section>

      {/* Thanh thao tác dính dưới cùng màn hình trên điện thoại */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:rounded-2xl sm:border-0 sm:bg-white sm:p-4 sm:shadow-xs sm:ring-1 sm:ring-black/8">
        <div className="mx-auto flex max-w-4xl items-center gap-2">
          <button
            type="button"
            onClick={() => void persistSchedule(false)}
            disabled={!editable || saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-zinc-100 py-2.5 pr-3.5 pl-3 text-sm/5 font-medium text-zinc-900 ring-1 ring-black/10 hover:bg-zinc-200/70 disabled:opacity-50 sm:py-2"
          >
            <Save className="size-4 shrink-0" />
            <span>{saving ? 'Đang lưu...' : 'Lưu'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyPng()}
            disabled={exportingImage}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-zinc-100 py-2.5 pr-3.5 pl-3 text-sm/5 font-medium text-zinc-900 ring-1 ring-black/10 hover:bg-zinc-200/70 disabled:opacity-50 sm:py-2"
          >
            <Copy className="size-4 shrink-0" />
            <span>Copy Ảnh</span>
          </button>

          <button
            type="button"
            onClick={() => void handleShareOrDownloadPng()}
            disabled={exportingImage}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#00703C] py-2.5 pr-4 pl-3.5 text-sm/5 font-semibold text-white ring-1 ring-[#00703C] hover:bg-[#005a30] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00703C] disabled:opacity-50 sm:py-2"
          >
            <Share2 className="size-4 shrink-0" />
            <span>{exportingImage ? 'Đang tạo ảnh...' : 'Gửi / Tải Ảnh'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
