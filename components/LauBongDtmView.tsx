'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import PayrollSaveStatusBadge from '@/components/PayrollSaveStatusBadge';
import { SaveStatus } from '@/hooks/usePayrollAutoSave';
import {
  calculateLauDtmAmounts,
  formatIsoDateVN,
  resolveDefaultTeamByDate,
  summarizeLauDtmTeam,
} from '@/lib/lau-dtm/calculator';
import {
  DEFAULT_APPROVER_NAME,
  DEFAULT_CONT_OTHER_PRICE,
  DEFAULT_CONT_PRICE,
  DEFAULT_CREATOR_NAME,
  DEFAULT_LAU_DTM_COMMODITIES,
  DEFAULT_LAU_DTM_JOB_PRESETS,
  LauDtmCommodityItem,
  LauDtmEntry,
  LauDtmImportResult,
  LauDtmIoType,
  LauDtmMonthSettings,
  LauDtmTeam,
} from '@/lib/lau-dtm/types';
import {
  recordPayrollExportHistory,
  recordPayrollSnapshot,
  redownloadExcelPost,
} from '@/lib/rice-payroll/client-history';

function formatMoney(n: number): string {
  return Math.round(n || 0).toLocaleString('vi-VN');
}

function formatNum(n: number | null | undefined): string {
  if (n === null || n === undefined || n === 0) return '-';
  return Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatMonthLabel(monthKey: string): string {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return monthKey;
  const [y, m] = monthKey.split('-');
  return `Tháng ${m}/${y}`;
}

interface EntryFormState {
  workDate: string;
  team: LauDtmTeam;
  ioType: LauDtmIoType;
  jobDescription: string;
  commodity: string;
  bagCount: string;
  unitWeightKg: string;
  manualKgOverride: boolean;
  manualTotalKg: string;
  truckScaleKg: string;
  vehiclePlate: string;
  hasCont: boolean;
  containerNo: string;
  contPrice: string;
  truckPrice: string;
  baggingPalletPrice: string;
  otherPrice: string;
  isPaidAlready: boolean;
  note: string;
}

function buildInitialForm(
  workDate: string,
  settings: LauDtmMonthSettings,
  defaultCommodity = 'Gạo'
): EntryFormState {
  return {
    workDate,
    team: resolveDefaultTeamByDate(workDate, settings.evenDayTeam),
    ioType: '',
    jobDescription: '',
    commodity: defaultCommodity,
    bagCount: '',
    unitWeightKg: '50',
    manualKgOverride: false,
    manualTotalKg: '',
    truckScaleKg: '',
    vehiclePlate: '',
    hasCont: false,
    containerNo: '',
    contPrice: '0',
    truckPrice: '',
    baggingPalletPrice: '',
    otherPrice: '',
    isPaidAlready: false,
    note: '',
  };
}

export default function LauBongDtmView() {
  const todayIso = useMemo(() => getTodayIso(), []);
  const initialMonth = todayIso.slice(0, 7);

  // ── Server data states ───────────────────────────────────────────────────
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(initialMonth);
  const [months, setMonths] = useState<string[]>([initialMonth]);
  const [entries, setEntries] = useState<LauDtmEntry[]>([]);
  const [commodities, setCommodities] = useState<LauDtmCommodityItem[]>(
    DEFAULT_LAU_DTM_COMMODITIES.map((name, idx) => ({
      name,
      sortOrder: idx + 1,
      isDefault: true,
    }))
  );
  const [settings, setSettings] = useState<LauDtmMonthSettings>({
    monthKey: initialMonth,
    evenDayTeam: 'BÌNH',
    defaultContPrice: DEFAULT_CONT_PRICE,
    defaultContOtherPrice: DEFAULT_CONT_OTHER_PRICE,
    creatorName: DEFAULT_CREATOR_NAME,
    approverName: DEFAULT_APPROVER_NAME,
  });

  // ── Save badge & feedback states ─────────────────────────────────────────
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // ── Form & quick edit states ─────────────────────────────────────────────
  const [form, setForm] = useState<EntryFormState>(() =>
    buildInitialForm(todayIso, {
      monthKey: initialMonth,
      evenDayTeam: 'BÌNH',
      defaultContPrice: DEFAULT_CONT_PRICE,
      defaultContOtherPrice: DEFAULT_CONT_OTHER_PRICE,
      creatorName: DEFAULT_CREATOR_NAME,
      approverName: DEFAULT_APPROVER_NAME,
    })
  );
  const [teamLocked, setTeamLocked] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [keepContextAfterSave, setKeepContextAfterSave] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // ── Commodity management inline ──────────────────────────────────────────
  const [showCommodityManager, setShowCommodityManager] = useState<boolean>(false);
  const [showMonthSettings, setShowMonthSettings] = useState<boolean>(false);
  const [newCommodityName, setNewCommodityName] = useState<string>('');
  const [isManagingCommodity, setIsManagingCommodity] = useState<boolean>(false);

  // ── Table filters & import/export ────────────────────────────────────────
  const [teamFilter, setTeamFilter] = useState<'ALL' | LauDtmTeam>('ALL');
  const [commodityFilter, setCommodityFilter] = useState<string>('ALL');
  const [searchText, setSearchText] = useState<string>('');
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [isLoadingSample, setIsLoadingSample] = useState<boolean>(false);
  const [isDraggingExcel, setIsDraggingExcel] = useState<boolean>(false);
  const [exportingTeam, setExportingTeam] = useState<'NONE' | 'BÌNH' | 'TÈO' | 'BOTH'>('NONE');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const jobInputRef = useRef<HTMLInputElement>(null);
  const contInputRef = useRef<HTMLInputElement>(null);
  const editingIdRef = useRef<string | null>(null);
  useEffect(() => {
    editingIdRef.current = editingId;
  }, [editingId]);

  const applyServerMonthData = useCallback(
    (
      data: {
        monthKey?: string;
        entries?: LauDtmEntry[];
        months?: string[];
        commodities?: LauDtmCommodityItem[];
        settings?: LauDtmMonthSettings;
      },
      targetMonthKey?: string
    ) => {
      const nextMonth: string = data.monthKey || targetMonthKey || getTodayIso().slice(0, 7);
      const nextSettings: LauDtmMonthSettings = data.settings || {
        monthKey: nextMonth,
        evenDayTeam: 'BÌNH',
        defaultContPrice: DEFAULT_CONT_PRICE,
        defaultContOtherPrice: DEFAULT_CONT_OTHER_PRICE,
        creatorName: DEFAULT_CREATOR_NAME,
        approverName: DEFAULT_APPROVER_NAME,
      };
      setSelectedMonthKey(nextMonth);
      setEntries(Array.isArray(data.entries) ? data.entries : []);
      setMonths(Array.isArray(data.months) && data.months.length > 0 ? data.months : [nextMonth]);
      if (Array.isArray(data.commodities) && data.commodities.length > 0) {
        setCommodities(data.commodities);
      }
      setSettings(nextSettings);
      setSaveStatus('saved');
      setLastSavedAt(new Date().toISOString());

      // Nếu ngày đang chọn trong form không thuộc tháng vừa tải -> chuyển ngày mặc định về tháng đó
      setForm((prev) => {
        if (!prev.workDate.startsWith(nextMonth) && !editingIdRef.current) {
          const fallbackDay = nextMonth === getTodayIso().slice(0, 7) ? getTodayIso() : `${nextMonth}-01`;
          return {
            ...prev,
            workDate: fallbackDay,
            team: resolveDefaultTeamByDate(fallbackDay, nextSettings.evenDayTeam),
          };
        }
        return prev;
      });
    },
    []
  );

  // ── Load data for selected month ─────────────────────────────────────────
  const loadMonthData = useCallback(
    async (targetMonthKey?: string) => {
      setIsLoading(true);
      setSaveError(null);
      try {
        const qs = targetMonthKey ? `?monthKey=${encodeURIComponent(targetMonthKey)}` : '';
        const res = await fetch(`/api/lau-dtm/entries${qs}`, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Không thể tải dữ liệu từ CSDL');
        }
        applyServerMonthData(data, targetMonthKey);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Lỗi tải dữ liệu';
        setSaveStatus('error');
        setSaveError(msg);
        setStatusBanner({ type: 'error', message: msg });
      } finally {
        setIsLoading(false);
      }
    },
    [applyServerMonthData]
  );

  useEffect(() => {
    let active = true;
    fetch('/api/lau-dtm/entries', { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Không thể tải dữ liệu từ CSDL');
        }
        if (active) {
          applyServerMonthData(data);
        }
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Lỗi tải dữ liệu';
        setSaveStatus('error');
        setSaveError(msg);
        setStatusBanner({ type: 'error', message: msg });
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyServerMonthData]);

  // ── Live preview amounts for current form ────────────────────────────────
  const liveCalc = useMemo(
    () =>
      calculateLauDtmAmounts({
        bagCount: form.bagCount,
        unitWeightKg: form.unitWeightKg === '' ? null : form.unitWeightKg,
        totalKg: form.manualKgOverride ? form.manualTotalKg : undefined,
        manualKgOverride: form.manualKgOverride,
        truckScaleKg: form.truckScaleKg === '' ? null : form.truckScaleKg,
        hasCont: form.hasCont,
        containerNo: form.containerNo,
        contPrice: form.contPrice,
        truckPrice: form.truckPrice,
        baggingPalletPrice: form.baggingPalletPrice,
        otherPrice: form.otherPrice,
        isPaidAlready: form.isPaidAlready,
        note: form.note,
      }),
    [form]
  );

  // ── Handlers: Form inputs ────────────────────────────────────────────────
  const handleDateChange = (nextDate: string) => {
    setForm((prev) => ({
      ...prev,
      workDate: nextDate,
      team:
        !teamLocked && !editingId && nextDate
          ? resolveDefaultTeamByDate(nextDate, settings.evenDayTeam)
          : prev.team,
    }));
  };

  const handleToggleCont = (checked: boolean) => {
    setForm((prev) => {
      if (checked) {
        const contDefault = String(settings.defaultContPrice || DEFAULT_CONT_PRICE);
        const otherDefault = String(settings.defaultContOtherPrice || DEFAULT_CONT_OTHER_PRICE);
        return {
          ...prev,
          hasCont: true,
          contPrice: !prev.contPrice || prev.contPrice === '0' ? contDefault : prev.contPrice,
          otherPrice: !prev.otherPrice || prev.otherPrice === '0' ? otherDefault : prev.otherPrice,
        };
      }
      const isDefaultOther =
        prev.otherPrice === String(settings.defaultContOtherPrice || DEFAULT_CONT_OTHER_PRICE);
      return {
        ...prev,
        hasCont: false,
        containerNo: '',
        contPrice: '0',
        otherPrice: isDefaultOther ? '' : prev.otherPrice,
      };
    });
  };

  const resetToFreshForm = useCallback(
    (preserveContext: boolean) => {
      setEditingId(null);
      setTeamLocked(false);
      setForm((prev) => {
        const targetDate = preserveContext
          ? prev.workDate
          : selectedMonthKey === getTodayIso().slice(0, 7)
            ? getTodayIso()
            : `${selectedMonthKey}-01`;
        const fresh = buildInitialForm(
          targetDate,
          settings,
          commodities[0]?.name || 'Gạo'
        );
        if (preserveContext) {
          return {
            ...fresh,
            workDate: prev.workDate,
            team: prev.team,
            ioType: prev.ioType,
          };
        }
        return fresh;
      });
    },
    [commodities, selectedMonthKey, settings]
  );

  // ── Submit create / update entry ─────────────────────────────────────────
  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!form.workDate) {
      setStatusBanner({ type: 'error', message: 'Vui lòng chọn Ngày xuất.' });
      return;
    }
    if (!form.jobDescription.trim()) {
      setStatusBanner({ type: 'error', message: 'Vui lòng nhập nội dung Công việc.' });
      jobInputRef.current?.focus();
      return;
    }
    if (!form.commodity.trim()) {
      setStatusBanner({ type: 'error', message: 'Vui lòng chọn hoặc nhập Tên hàng hóa.' });
      return;
    }

    setIsSubmitting(true);
    setSaveStatus('saving');
    setStatusBanner(null);

    try {
      const payload = {
        ...(editingId ? { id: editingId } : {}),
        workDate: form.workDate,
        team: form.team,
        ioType: form.ioType,
        jobDescription: form.jobDescription.trim(),
        commodity: form.commodity.trim(),
        bagCount: Number(form.bagCount || 0),
        unitWeightKg: form.unitWeightKg === '' ? null : Number(form.unitWeightKg),
        manualKgOverride: form.manualKgOverride,
        totalKg: form.manualKgOverride ? Number(form.manualTotalKg || 0) : null,
        truckScaleKg: form.truckScaleKg === '' ? null : Number(form.truckScaleKg),
        vehiclePlate: form.vehiclePlate.trim(),
        hasCont: form.hasCont,
        containerNo: form.hasCont ? form.containerNo.trim() : '',
        contPrice: form.hasCont ? Number(form.contPrice || 0) : 0,
        truckPrice: Number(form.truckPrice || 0),
        baggingPalletPrice: Number(form.baggingPalletPrice || 0),
        otherPrice: Number(form.otherPrice || 0),
        isPaidAlready: form.isPaidAlready,
        note: form.note.trim(),
      };

      const res = await fetch('/api/lau-dtm/entries', {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Không thể lưu dòng công việc');
      }

      const savedEntry = data.entry as LauDtmEntry;
      if (Array.isArray(data.commodities)) {
        setCommodities(data.commodities);
      }

      if (savedEntry.monthKey !== selectedMonthKey) {
        setMonths((prev) =>
          Array.from(new Set([savedEntry.monthKey, ...prev])).sort().reverse()
        );
        await loadMonthData(savedEntry.monthKey);
      } else {
        setEntries((prev) => {
          const exists = prev.some((item) => item.id === savedEntry.id);
          const next = exists
            ? prev.map((item) => (item.id === savedEntry.id ? savedEntry : item))
            : [...prev, savedEntry];
          return [...next].sort((a, b) => {
            const dCmp = a.workDate.localeCompare(b.workDate);
            if (dCmp !== 0) return dCmp;
            return a.sortOrder - b.sortOrder;
          });
        });
      }

      setSaveStatus('saved');
      setLastSavedAt(new Date().toISOString());
      setStatusBanner({
        type: 'success',
        message: editingId
          ? `Đã cập nhật công việc ngày ${formatIsoDateVN(savedEntry.workDate)} (Đội ${savedEntry.team}).`
          : `Đã lưu mới công việc ngày ${formatIsoDateVN(savedEntry.workDate)} (Đội ${savedEntry.team}) vào CSDL.`,
      });

      resetToFreshForm(!editingId && keepContextAfterSave);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi lưu CSDL';
      setSaveStatus('error');
      setSaveError(msg);
      setStatusBanner({ type: 'error', message: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  // ── Quick edit, duplicate, toggle team, delete row ───────────────────────
  const handleEditRow = (item: LauDtmEntry) => {
    setEditingId(item.id);
    setTeamLocked(true);
    setForm({
      workDate: item.workDate,
      team: item.team,
      ioType: item.ioType,
      jobDescription: item.jobDescription,
      commodity: item.commodity,
      bagCount: String(item.bagCount || ''),
      unitWeightKg: item.unitWeightKg !== null ? String(item.unitWeightKg) : '',
      manualKgOverride: item.manualKgOverride,
      manualTotalKg: item.manualKgOverride ? String(item.totalKg || '') : '',
      truckScaleKg: item.truckScaleKg !== null ? String(item.truckScaleKg) : '',
      vehiclePlate: item.vehiclePlate || '',
      hasCont: item.hasCont,
      containerNo: item.containerNo || '',
      contPrice: String(item.contPrice || 0),
      truckPrice: item.truckPrice ? String(item.truckPrice) : '',
      baggingPalletPrice: item.baggingPalletPrice ? String(item.baggingPalletPrice) : '',
      otherPrice: item.otherPrice ? String(item.otherPrice) : '',
      isPaidAlready: item.isPaidAlready,
      note: item.note || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDuplicateRow = (item: LauDtmEntry) => {
    setEditingId(null);
    setTeamLocked(true);
    setForm({
      workDate: item.workDate,
      team: item.team,
      ioType: item.ioType,
      jobDescription: item.jobDescription,
      commodity: item.commodity,
      bagCount: String(item.bagCount || ''),
      unitWeightKg: item.unitWeightKg !== null ? String(item.unitWeightKg) : '',
      manualKgOverride: item.manualKgOverride,
      manualTotalKg: item.manualKgOverride ? String(item.totalKg || '') : '',
      truckScaleKg: item.truckScaleKg !== null ? String(item.truckScaleKg) : '',
      vehiclePlate: item.vehiclePlate || '',
      hasCont: item.hasCont,
      containerNo: '', // bỏ trống số cont để gõ số cont tiếp theo ngay
      contPrice: String(item.contPrice || (item.hasCont ? settings.defaultContPrice : 0)),
      truckPrice: item.truckPrice ? String(item.truckPrice) : '',
      baggingPalletPrice: item.baggingPalletPrice ? String(item.baggingPalletPrice) : '',
      otherPrice: item.otherPrice ? String(item.otherPrice) : '',
      isPaidAlready: item.isPaidAlready,
      note: item.note || '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => {
      if (item.hasCont) contInputRef.current?.focus();
      else jobInputRef.current?.focus();
    }, 120);
  };

  const handleQuickSwapTeam = async (item: LauDtmEntry) => {
    const nextTeam: LauDtmTeam = item.team === 'BÌNH' ? 'TÈO' : 'BÌNH';
    setSaveStatus('saving');
    try {
      const res = await fetch('/api/lau-dtm/entries', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, team: nextTeam }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể đổi đội');
      setEntries((prev) => prev.map((r) => (r.id === item.id ? (data.entry as LauDtmEntry) : r)));
      setSaveStatus('saved');
      setLastSavedAt(new Date().toISOString());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi đổi đội';
      setSaveStatus('error');
      setSaveError(msg);
      setStatusBanner({ type: 'error', message: msg });
    }
  };

  const handleDeleteRow = async (item: LauDtmEntry) => {
    setSaveStatus('saving');
    try {
      const res = await fetch(`/api/lau-dtm/entries?id=${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể xóa dòng');
      setEntries((prev) => prev.filter((r) => r.id !== item.id));
      if (editingId === item.id) {
        resetToFreshForm(false);
      }
      setSaveStatus('saved');
      setLastSavedAt(new Date().toISOString());
      setStatusBanner({
        type: 'success',
        message: `Đã xóa dòng "${item.jobDescription}" (${formatIsoDateVN(item.workDate)}).`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi xóa dòng';
      setSaveStatus('error');
      setSaveError(msg);
      setStatusBanner({ type: 'error', message: msg });
    }
  };

  // ── Commodities management ───────────────────────────────────────────────
  const handleAddCommodity = async () => {
    const clean = newCommodityName.trim();
    if (!clean || isManagingCommodity) return;
    setIsManagingCommodity(true);
    try {
      const res = await fetch('/api/lau-dtm/commodities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: clean }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể thêm hàng hóa');
      if (Array.isArray(data.commodities)) {
        setCommodities(data.commodities);
      }
      setForm((prev) => ({ ...prev, commodity: clean }));
      setNewCommodityName('');
      setStatusBanner({ type: 'success', message: `Đã lưu hàng hóa "${clean}" vào CSDL.` });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Lỗi thêm hàng hóa',
      });
    } finally {
      setIsManagingCommodity(false);
    }
  };

  const handleDeleteCommodity = async (name: string) => {
    if (isManagingCommodity) return;
    setIsManagingCommodity(true);
    try {
      const res = await fetch(`/api/lau-dtm/commodities?name=${encodeURIComponent(name)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể xóa hàng hóa');
      if (Array.isArray(data.commodities)) {
        setCommodities(data.commodities);
      }
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Lỗi xóa hàng hóa',
      });
    } finally {
      setIsManagingCommodity(false);
    }
  };

  // ── Month settings update ────────────────────────────────────────────────
  const handleSaveSettings = async (patch: Partial<LauDtmMonthSettings>) => {
    const nextSettings: LauDtmMonthSettings = {
      ...settings,
      ...patch,
      monthKey: selectedMonthKey,
    };
    setSettings(nextSettings);
    if (!editingId && !teamLocked) {
      setForm((prev) => ({
        ...prev,
        team: resolveDefaultTeamByDate(prev.workDate, nextSettings.evenDayTeam),
      }));
    }
    setSaveStatus('saving');
    try {
      const res = await fetch('/api/lau-dtm/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save_settings', settings: nextSettings }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể lưu cấu hình tháng');
      if (data.settings) setSettings(data.settings);
      setSaveStatus('saved');
      setLastSavedAt(new Date().toISOString());
    } catch (err) {
      setSaveStatus('error');
      setSaveError(err instanceof Error ? err.message : 'Lỗi lưu cấu hình');
    }
  };

  // ── Import Excel ─────────────────────────────────────────────────────────
  const applyImportResponse = useCallback(
    (
      data: LauDtmImportResult & {
        error?: string;
        activeMonthKey?: string;
        entries?: LauDtmEntry[];
        settings?: LauDtmMonthSettings | null;
        months?: string[];
        commodities?: LauDtmCommodityItem[];
      }
    ) => {
      if (data.activeMonthKey) setSelectedMonthKey(data.activeMonthKey);
      if (Array.isArray(data.months) && data.months.length > 0) setMonths(data.months);
      if (Array.isArray(data.entries)) setEntries(data.entries);
      if (data.settings) setSettings(data.settings);
      if (Array.isArray(data.commodities)) setCommodities(data.commodities);

      setSaveStatus('saved');
      setLastSavedAt(new Date().toISOString());
      const monthInfo =
        Array.isArray(data.importedMonths) && data.importedMonths.length > 0
          ? ` (${data.importedMonths.length} tháng)`
          : '';
      const commodityInfo = data.addedCommodities?.length
        ? ` • Thêm ${data.addedCommodities.length} hàng hóa mới vào CSDL`
        : '';
      setStatusBanner({
        type: 'success',
        message: `${data.message}${monthInfo}${commodityInfo}`,
      });
    },
    []
  );

  const uploadExcelFile = async (file: File) => {
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      setStatusBanner({
        type: 'error',
        message: 'Vui lòng chọn đúng định dạng file Excel (.xlsx hoặc .xls).',
      });
      return;
    }

    setIsImporting(true);
    setStatusBanner(null);

    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('activeMonthKey', selectedMonthKey);

      const res = await fetch('/api/lau-dtm/import', {
        method: 'POST',
        body: fd,
      });
      const data = (await res.json()) as LauDtmImportResult & {
        error?: string;
        activeMonthKey?: string;
        entries?: LauDtmEntry[];
        settings?: LauDtmMonthSettings | null;
        months?: string[];
        commodities?: LauDtmCommodityItem[];
      };

      if (!res.ok) {
        throw new Error(data.error || 'Không thể nạp file Excel');
      }

      applyImportResponse(data);
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Lỗi nạp file Excel',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    await uploadExcelFile(file);
  };

  const handleLoadSampleExcel = async () => {
    setIsLoadingSample(true);
    setStatusBanner(null);

    try {
      const res = await fetch('/api/lau-dtm/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          useSample: true,
          activeMonthKey: selectedMonthKey,
        }),
      });
      const data = (await res.json()) as LauDtmImportResult & {
        error?: string;
        activeMonthKey?: string;
        entries?: LauDtmEntry[];
        settings?: LauDtmMonthSettings | null;
        months?: string[];
        commodities?: LauDtmCommodityItem[];
      };

      if (!res.ok) {
        throw new Error(data.error || 'Không thể nạp file mẫu hệ thống');
      }

      applyImportResponse(data);
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Lỗi nạp file mẫu hệ thống',
      });
    } finally {
      setIsLoadingSample(false);
    }
  };

  // ── Export Excel (per team) ──────────────────────────────────────────────
  const downloadTeamFile = async (team: LauDtmTeam) => {
    const teamRows = entries.filter((e) => e.team === team);
    const res = await fetch('/api/lau-dtm/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        monthKey: selectedMonthKey,
        team,
        creatorName: settings.creatorName,
        approverName: settings.approverName,
      }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error((errData as { error?: string }).error || `Lỗi xuất file Đội ${team}`);
    }

    const headerName = res.headers.get('X-Export-File-Name');
    const [yr, mo] = selectedMonthKey.split('-');
    const fileName = headerName
      ? decodeURIComponent(headerName)
      : `BANG_LUONG_DOI_${team === 'BÌNH' ? 'BINH' : 'TEO'}_LAU_NSX_DTM_T${mo}_${yr}.xlsx`;

    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    await recordPayrollExportHistory({
      tabKey: 'lau_dtm',
      monthKey: selectedMonthKey,
      facilityKey: team === 'BÌNH' ? 'DOI_BINH' : 'DOI_TEO',
      fileName,
      summary: {
        rowCount: teamRows.length,
        totalTons: Number(
          (teamRows.reduce((s, r) => s + (r.totalKg || 0), 0) / 1000).toFixed(2)
        ),
        totalAmount: teamRows.reduce((s, r) => s + (r.totalAmount || 0), 0),
        extraLabel: `ĐỘI ${team}`,
      },
      stateSnapshot: {
        monthKey: selectedMonthKey,
        entries,
        settings,
      },
      exportPayload: {
        monthKey: selectedMonthKey,
        team,
        entries,
        creatorName: settings.creatorName,
        approverName: settings.approverName,
      },
    });
  };

  const handleExport = async (mode: 'BÌNH' | 'TÈO' | 'BOTH') => {
    if (exportingTeam !== 'NONE') return;
    setExportingTeam(mode);
    setStatusBanner(null);
    try {
      if (mode === 'BOTH') {
        await downloadTeamFile('BÌNH');
        await new Promise((r) => setTimeout(r, 350));
        await downloadTeamFile('TÈO');
        setStatusBanner({
          type: 'success',
          message: `Đã xuất riêng 2 file Excel cho Đội Bình và Đội Tèo (${formatMonthLabel(selectedMonthKey)}).`,
        });
      } else {
        await downloadTeamFile(mode);
        setStatusBanner({
          type: 'success',
          message: `Đã xuất file Excel cho Đội ${mode} (${formatMonthLabel(selectedMonthKey)}).`,
        });
      }
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Lỗi xuất file Excel',
      });
    } finally {
      setExportingTeam('NONE');
    }
  };

  // ── Summaries & filtered rows ────────────────────────────────────────────
  const binhSummary = useMemo(() => summarizeLauDtmTeam(entries, 'BÌNH'), [entries]);
  const teoSummary = useMemo(() => summarizeLauDtmTeam(entries, 'TÈO'), [entries]);
  const monthTotalAmount = binhSummary.totalAmount + teoSummary.totalAmount;
  const monthTotalBags = binhSummary.bagCount + teoSummary.bagCount;
  const monthTotalKg = binhSummary.totalKg + teoSummary.totalKg;

  const filteredEntries = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return entries.filter((item) => {
      if (teamFilter !== 'ALL' && item.team !== teamFilter) return false;
      if (
        commodityFilter !== 'ALL' &&
        item.commodity.toLowerCase() !== commodityFilter.toLowerCase()
      ) {
        return false;
      }
      if (q) {
        const hay = `${item.jobDescription} ${item.commodity} ${item.vehiclePlate} ${item.containerNo} ${item.note} ${formatIsoDateVN(item.workDate)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [commodityFilter, entries, searchText, teamFilter]);

  const distinctCommoditiesInMonth = useMemo(() => {
    const set = new Set<string>(commodities.map((c) => c.name));
    for (const row of entries) {
      if (row.commodity) set.add(row.commodity);
    }
    return Array.from(set);
  }, [commodities, entries]);

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <section className="rounded-2xl bg-gradient-to-r from-sky-800 via-cyan-800 to-teal-800 p-5 text-white ring-1 ring-sky-900/20">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold tracking-wide text-cyan-100">
              <span>NSX ĐTM • NHẬP LAU BÓNG</span>
              <span>•</span>
              <span>{formatMonthLabel(selectedMonthKey)}</span>
            </div>
            <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
              Bảng Kê &amp; Tính Lương Đội Bình + Đội Tèo
            </h1>
            <p className="text-sm text-cyan-100/90">
              Nhập công việc hằng ngày theo ca ngày chẵn/lẻ, lưu danh mục hàng hóa vào CSDL PostgreSQL và xuất riêng từng file Excel 22 cột chuẩn mẫu.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <PayrollSaveStatusBadge
              status={saveStatus}
              lastSavedAt={lastSavedAt}
              error={saveError}
              tabKey="lau_dtm"
              monthKey={selectedMonthKey}
              onRetry={() => void loadMonthData(selectedMonthKey)}
              onSaveVersion={async (note) => {
                const res = await recordPayrollSnapshot({
                  tabKey: 'lau_dtm',
                  monthKey: selectedMonthKey,
                  facilityKey: 'NSX_DTM',
                  entryType: 'manual_snapshot',
                  note,
                  summary: {
                    rowCount: entries.length,
                    totalTons: Number((monthTotalKg / 1000).toFixed(2)),
                    totalAmount: monthTotalAmount,
                  },
                  stateSnapshot: {
                    monthKey: selectedMonthKey,
                    entries,
                    settings,
                  },
                });
                return res !== 'error';
              }}
              onRestoreSnapshot={async (snap) => {
                const payload = snap as {
                  monthKey?: string;
                  entries?: LauDtmEntry[];
                  settings?: LauDtmMonthSettings;
                } | null;
                if (!payload || !Array.isArray(payload.entries)) return;
                const targetMonth = payload.monthKey || selectedMonthKey;
                const res = await fetch('/api/lau-dtm/entries', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    action: 'restore_snapshot',
                    monthKey: targetMonth,
                    entries: payload.entries,
                    settings: payload.settings,
                  }),
                });
                const data = await res.json();
                if (res.ok) {
                  setSelectedMonthKey(data.monthKey || targetMonth);
                  setEntries(data.entries || []);
                  if (data.settings) setSettings(data.settings);
                  setStatusBanner({
                    type: 'success',
                    message: `Đã khôi phục phiên bản thành công (${data.entries?.length || 0} dòng).`,
                  });
                }
              }}
              onRedownloadExport={async (exportPayload, record) => {
                await redownloadExcelPost(
                  '/api/lau-dtm/export',
                  exportPayload,
                  record.fileName || 'BANG_LUONG_LAU_DTM.xlsx'
                );
              }}
            />

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleImportExcel}
              className="hidden"
              name="lau-dtm-excel-upload"
              aria-label="Chọn file Excel Đội Bình và Tèo để nạp"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isImporting || isLoadingSample}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/15 py-1.5 pr-3 pl-2.5 text-sm font-medium text-white ring-1 ring-white/25 transition hover:bg-white/25 disabled:opacity-50"
            >
              <Upload className="size-4 shrink-0" />
              <span>{isImporting ? 'Đang nạp Excel...' : 'Tải file Excel lên'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Drag & Drop Excel Upload Card */}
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
            void uploadExcelFile(dropped);
          } else if (e.dataTransfer.files?.length) {
            setStatusBanner({
              type: 'error',
              message: 'File vừa kéo thả không phải định dạng Excel (.xlsx / .xls).',
            });
          }
        }}
        className={`rounded-xl border-2 border-dashed p-3.5 transition-colors ${
          isDraggingExcel
            ? 'border-sky-500 bg-sky-50'
            : 'border-sky-200 bg-sky-50/40'
        }`}
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-700">
              <FileSpreadsheet className="size-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-800">
                Nạp dữ liệu từ file Excel (.xlsx / .xls) vào phần mềm
              </p>
              <p className="text-xs text-slate-600">
                Kéo thả file <strong>YLINH. NHẬP LAU-NSX ĐTM-ĐỘI BÌNH+TÈO</strong> hoặc file xuất từng đội vào đây — hệ thống tự đọc các tháng, tự bổ sung danh mục hàng hóa &amp; bảo toàn dòng đã sửa tay.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isImporting || isLoadingSample}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-700 px-3 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:opacity-50"
            >
              <Upload className="size-3.5 shrink-0" />
              <span>{isImporting ? 'Đang tải & phân tích...' : 'Chọn File Excel'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLoadSampleExcel()}
              disabled={isImporting || isLoadingSample}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-slate-700 ring-1 ring-slate-900/15 transition hover:bg-slate-100 disabled:opacity-50"
              title="Nạp sẵn toàn bộ các tháng từ file YLINH 2026 trên máy chủ"
            >
              <FileSpreadsheet className="size-3.5 shrink-0 text-emerald-700" />
              <span>{isLoadingSample ? 'Đang nạp mẫu...' : 'Nạp File Mẫu (YLINH 2026)'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Month Controls, Quick Settings & Export Buttons */}
      <section className="rounded-xl bg-white p-4 ring-1 ring-slate-900/10">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          {/* Month selector & Settings */}
          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="lau-dtm-month-select" className="text-sm font-semibold text-slate-700">
              Kỳ lương:
            </label>
            <div className="inline-grid grid-cols-[1fr_2rem]">
              <select
                id="lau-dtm-month-select"
                name="monthKey"
                value={selectedMonthKey}
                onChange={(e) => {
                  const m = e.target.value;
                  setSelectedMonthKey(m);
                  void loadMonthData(m);
                }}
                className="col-span-full row-start-1 h-9 appearance-none rounded-lg bg-slate-50 pr-8 pl-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none"
              >
                {months.map((m) => (
                  <option key={m} value={m}>
                    {formatMonthLabel(m)}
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
                <path d="M.5.5 4 4 7.5.5" stroke="currentColor" strokeWidth="1.3" />
              </svg>
            </div>

            <button
              type="button"
              onClick={() => {
                const baseDate = new Date(`${selectedMonthKey}-01T00:00:00`);
                baseDate.setMonth(baseDate.getMonth() + 1);
                const nextM = `${baseDate.getFullYear()}-${String(baseDate.getMonth() + 1).padStart(2, '0')}`;
                setMonths((prev) => Array.from(new Set([nextM, ...prev])).sort().reverse());
                setSelectedMonthKey(nextM);
                void loadMonthData(nextM);
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-100 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
              title="Mở tháng kế tiếp"
            >
              <Plus className="size-3.5" />
              <span>Tháng mới</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void handleSaveSettings({
                  evenDayTeam: settings.evenDayTeam === 'BÌNH' ? 'TÈO' : 'BÌNH',
                })
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-50 px-3 text-xs font-semibold text-amber-900 ring-1 ring-amber-600/20 hover:bg-amber-100"
              title="Nhấn để đảo quy tắc ngày chẵn/lẻ chia đội cho tháng này"
            >
              <RefreshCw className="size-3.5 shrink-0" />
              <span>
                Chẵn: ĐỘI {settings.evenDayTeam} • Lẻ: ĐỘI{' '}
                {settings.evenDayTeam === 'BÌNH' ? 'TÈO' : 'BÌNH'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowCommodityManager((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              <Plus className="size-3.5" />
              <span>Danh mục Hàng hóa ({commodities.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setShowMonthSettings((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              <SlidersHorizontal className="size-3.5" />
              <span>Cài đặt Cont/Chữ ký</span>
            </button>
          </div>

          {/* Per-Team Export Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExport('BÌNH')}
              disabled={exportingTeam !== 'NONE'}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-50 py-1.5 pr-3 pl-2.5 text-sm font-semibold text-sky-900 ring-1 ring-sky-600/25 transition hover:bg-sky-100 disabled:opacity-50"
            >
              <FileSpreadsheet className="size-4 shrink-0 text-sky-700" />
              <span>
                {exportingTeam === 'BÌNH'
                  ? 'Đang xuất Bình...'
                  : `Xuất File Đội Bình (${binhSummary.rowCount})`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleExport('TÈO')}
              disabled={exportingTeam !== 'NONE'}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-50 py-1.5 pr-3 pl-2.5 text-sm font-semibold text-emerald-900 ring-1 ring-emerald-600/25 transition hover:bg-emerald-100 disabled:opacity-50"
            >
              <FileSpreadsheet className="size-4 shrink-0 text-emerald-700" />
              <span>
                {exportingTeam === 'TÈO'
                  ? 'Đang xuất Tèo...'
                  : `Xuất File Đội Tèo (${teoSummary.rowCount})`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleExport('BOTH')}
              disabled={exportingTeam !== 'NONE'}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-teal-700 py-1.5 pr-3 pl-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 disabled:opacity-50"
            >
              <Download className="size-4 shrink-0" />
              <span>{exportingTeam === 'BOTH' ? 'Đang tải 2 file...' : 'Xuất Cả 2 File'}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Commodity Catalog Manager */}
        {showCommodityManager && (
          <div className="mt-4 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-800">
                  Danh mục Tên Hàng Hóa lưu CSDL
                </h3>
                <p className="text-xs text-slate-500">
                  Thêm hoặc xóa các tên hàng hóa xuất hiện trong ô chọn của form nhập hằng ngày.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  name="newCommodityName"
                  aria-label="Tên hàng hóa mới"
                  value={newCommodityName}
                  onChange={(e) => setNewCommodityName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddCommodity();
                    }
                  }}
                  placeholder="VD: Cám mịn, Tấm thơm..."
                  className="h-8 w-52 rounded-lg bg-white px-2.5 text-sm ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none max-sm:text-base"
                />
                <button
                  type="button"
                  onClick={() => void handleAddCommodity()}
                  disabled={isManagingCommodity || !newCommodityName.trim()}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-sky-700 px-3 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                >
                  <Plus className="size-3.5" />
                  <span>Lưu vào CSDL</span>
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {commodities.map((c) => (
                <span
                  key={c.name}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-800 ring-1 ring-slate-900/10"
                >
                  <span>{c.name}</span>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCommodity(c.name)}
                    disabled={isManagingCommodity}
                    className="rounded-full p-0.5 text-slate-400 hover:bg-rose-100 hover:text-rose-700"
                    title={`Xóa "${c.name}" khỏi danh mục`}
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Collapsible Month Defaults & Signature Settings */}
        {showMonthSettings && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="setting-cont-price"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Đơn giá Đóng Cont mặc định (đ/kg)
              </label>
              <input
                id="setting-cont-price"
                name="defaultContPrice"
                type="number"
                value={settings.defaultContPrice}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, defaultContPrice: Number(e.target.value || 0) }))
                }
                onBlur={() => void handleSaveSettings({ defaultContPrice: settings.defaultContPrice })}
                className="h-8 w-full rounded-lg bg-white px-2.5 text-sm ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="setting-other-price"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Đơn giá Bồi dưỡng Cont mặc định (đ/kg)
              </label>
              <input
                id="setting-other-price"
                name="defaultContOtherPrice"
                type="number"
                value={settings.defaultContOtherPrice}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    defaultContOtherPrice: Number(e.target.value || 0),
                  }))
                }
                onBlur={() =>
                  void handleSaveSettings({ defaultContOtherPrice: settings.defaultContOtherPrice })
                }
                className="h-8 w-full rounded-lg bg-white px-2.5 text-sm ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="setting-creator"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Người lập bảng (chữ ký Excel)
              </label>
              <input
                id="setting-creator"
                name="creatorName"
                type="text"
                value={settings.creatorName}
                onChange={(e) => setSettings((s) => ({ ...s, creatorName: e.target.value }))}
                onBlur={() => void handleSaveSettings({ creatorName: settings.creatorName })}
                className="h-8 w-full rounded-lg bg-white px-2.5 text-sm ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="setting-approver"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Người xác nhận (chữ ký Excel)
              </label>
              <input
                id="setting-approver"
                name="approverName"
                type="text"
                value={settings.approverName}
                onChange={(e) => setSettings((s) => ({ ...s, approverName: e.target.value }))}
                onBlur={() => void handleSaveSettings({ approverName: settings.approverName })}
                className="h-8 w-full rounded-lg bg-white px-2.5 text-sm ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none"
              />
            </div>
          </div>
        )}
      </section>

      {/* Status Alert Banner */}
      {statusBanner && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-sm font-medium ring-1 ${
            statusBanner.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 ring-emerald-600/25'
              : 'bg-rose-50 text-rose-900 ring-rose-600/25'
          }`}
        >
          <span>{statusBanner.message}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="rounded p-1 opacity-70 hover:opacity-100"
            aria-label="Đóng thông báo"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* Daily Entry Form */}
      <form
        onSubmit={handleSubmitForm}
        className={`rounded-2xl bg-white p-5 ring-1 ${
          editingId ? 'ring-amber-500/60 bg-amber-50/20' : 'ring-slate-900/10'
        }`}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {editingId ? 'Đang chỉnh sửa công việc đã lưu' : 'Form nhập công việc hằng ngày'}
            </h2>
            <p className="text-xs text-slate-500">
              Chọn ngày tự gợi ý đội chẵn/lẻ • Bật &ldquo;Có đóng Cont&rdquo; tự hiện Số Cont &amp; điền sẵn ĐG Cont {settings.defaultContPrice} / Bồi dưỡng {settings.defaultContOtherPrice}
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={() => resetToFreshForm(false)}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-100 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-200"
            >
              <X className="size-3.5" />
              <span>Hủy sửa (nhập mới)</span>
            </button>
          )}
        </div>

        {/* Row 1: Date, Team, N/X, Commodity, Job */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-2">
            <label htmlFor="entry-work-date" className="mb-1 block text-xs font-semibold text-slate-700">
              Ngày xuất
            </label>
            <input
              id="entry-work-date"
              name="workDate"
              type="date"
              required
              value={form.workDate}
              onChange={(e) => handleDateChange(e.target.value)}
              className="h-9 w-full rounded-lg bg-white px-2.5 text-sm ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none max-sm:text-base"
            />
          </div>

          <div className="lg:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-slate-700">
              Đội làm việc {teamLocked ? '(chọn tay)' : '(tự động)'}
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {(['BÌNH', 'TÈO'] as const).map((t) => {
                const active = form.team === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setTeamLocked(true);
                      setForm((prev) => ({ ...prev, team: t }));
                    }}
                    className={`h-9 rounded-lg text-sm font-bold transition ${
                      active
                        ? t === 'BÌNH'
                          ? 'bg-sky-700 text-white'
                          : 'bg-emerald-700 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-slate-700">Xuất / Nhập</span>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { val: 'X', label: 'X' },
                  { val: 'N', label: 'N' },
                  { val: '', label: '-' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, ioType: opt.val }))}
                  className={`h-9 rounded-lg text-sm font-semibold transition ${
                    form.ioType === opt.val
                      ? 'bg-slate-800 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-3">
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="entry-commodity" className="text-xs font-semibold text-slate-700">
                Tên hàng hóa (CSDL)
              </label>
              <button
                type="button"
                onClick={() => setShowCommodityManager(true)}
                className="text-xs font-medium text-sky-700 hover:underline"
              >
                + Thêm hàng mới
              </button>
            </div>
            <div className="inline-grid w-full grid-cols-[1fr_2rem]">
              <select
                id="entry-commodity"
                name="commodity"
                value={form.commodity}
                onChange={(e) => setForm((prev) => ({ ...prev, commodity: e.target.value }))}
                className="col-span-full row-start-1 h-9 appearance-none rounded-lg bg-white pr-8 pl-3 text-sm font-medium text-slate-800 ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none max-sm:text-base"
              >
                {distinctCommoditiesInMonth.map((name) => (
                  <option key={name} value={name}>
                    {name}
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
                <path d="M.5.5 4 4 7.5.5" stroke="currentColor" strokeWidth="1.3" />
              </svg>
            </div>
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <label htmlFor="entry-job" className="mb-1 block text-xs font-semibold text-slate-700">
              Công việc (nhập tay)
            </label>
            <input
              ref={jobInputRef}
              id="entry-job"
              name="jobDescription"
              type="text"
              required
              value={form.jobDescription}
              onChange={(e) => setForm((prev) => ({ ...prev, jobDescription: e.target.value }))}
              placeholder="VD: Đóng cont gạo bao 25kg..."
              className="h-9 w-full rounded-lg bg-white px-3 text-sm ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none max-sm:text-base"
            />
          </div>
        </div>

        {/* Quick Job Presets */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-slate-500">Gợi ý nhanh:</span>
          {DEFAULT_LAU_DTM_JOB_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                const isContJob = preset.toLowerCase().includes('cont');
                setForm((prev) => ({
                  ...prev,
                  jobDescription: preset,
                  ioType: isContJob || preset.startsWith('Xuất') ? 'X' : prev.ioType,
                  unitWeightKg: preset.includes('25kg') ? '25' : preset.includes('50kg') ? '50' : prev.unitWeightKg,
                  hasCont: isContJob ? true : prev.hasCont,
                  contPrice: isContJob
                    ? String(settings.defaultContPrice || DEFAULT_CONT_PRICE)
                    : prev.contPrice,
                  otherPrice: isContJob
                    ? String(settings.defaultContOtherPrice || DEFAULT_CONT_OTHER_PRICE)
                    : prev.otherPrice,
                }));
              }}
              className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700 hover:bg-sky-100 hover:text-sky-900"
            >
              {preset}
            </button>
          ))}
        </div>

        {/* Row 2: Bags, Tịnh, KG, Truck Scale, Vehicle, Conditional Cont */}
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-2">
            <label htmlFor="entry-bag-count" className="mb-1 block text-xs font-semibold text-slate-700">
              Số lượng (Bao)
            </label>
            <input
              id="entry-bag-count"
              name="bagCount"
              type="number"
              min="0"
              step="any"
              required
              value={form.bagCount}
              onChange={(e) => setForm((prev) => ({ ...prev, bagCount: e.target.value }))}
              placeholder="VD: 1080"
              className="h-9 w-full rounded-lg bg-white px-3 text-sm font-semibold tabular-nums ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none max-sm:text-base"
            />
          </div>

          <div className="lg:col-span-2">
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="entry-unit-weight" className="text-xs font-semibold text-slate-700">
                Tịnh (KG)
              </label>
              <div className="flex gap-1">
                {['25', '50', ''].map((presetW) => (
                  <button
                    key={presetW || 'empty'}
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        unitWeightKg: presetW,
                        manualKgOverride: presetW === '' ? prev.manualKgOverride : false,
                      }))
                    }
                    className={`rounded px-1.5 text-[11px] font-semibold ${
                      form.unitWeightKg === presetW
                        ? 'bg-sky-700 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {presetW || 'Trống'}
                  </button>
                ))}
              </div>
            </div>
            <input
              id="entry-unit-weight"
              name="unitWeightKg"
              type="number"
              min="0"
              step="any"
              value={form.unitWeightKg}
              onChange={(e) => setForm((prev) => ({ ...prev, unitWeightKg: e.target.value }))}
              placeholder="25 hoặc 50"
              className="h-9 w-full rounded-lg bg-white px-3 text-sm font-semibold tabular-nums ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none max-sm:text-base"
            />
          </div>

          <div className="lg:col-span-2">
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="entry-total-kg" className="text-xs font-semibold text-slate-700">
                Số lượng (KG)
              </label>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    manualKgOverride: !prev.manualKgOverride,
                    manualTotalKg: !prev.manualKgOverride ? String(liveCalc.totalKg || '') : '',
                  }))
                }
                className="text-[11px] font-medium text-sky-700 hover:underline"
              >
                {form.manualKgOverride ? 'Tự tính Bao×Tịnh' : 'Sửa KG tay'}
              </button>
            </div>
            {form.manualKgOverride ? (
              <input
                id="entry-total-kg"
                name="manualTotalKg"
                type="number"
                min="0"
                step="any"
                value={form.manualTotalKg}
                onChange={(e) => setForm((prev) => ({ ...prev, manualTotalKg: e.target.value }))}
                placeholder="Nhập KG thực tế"
                className="h-9 w-full rounded-lg bg-amber-50 px-3 text-sm font-bold text-slate-900 tabular-nums ring-1 ring-amber-600/30 focus:ring-2 focus:ring-sky-600 focus:outline-none max-sm:text-base"
              />
            ) : (
              <div
                id="entry-total-kg"
                className="flex h-9 items-center justify-end rounded-lg bg-slate-100 px-3 text-sm font-bold text-slate-800 tabular-nums"
              >
                {formatMoney(liveCalc.totalKg)} kg
              </div>
            )}
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="entry-truck-scale" className="mb-1 block text-xs font-medium text-slate-600">
              Cân xe/ghe (KG - tùy chọn)
            </label>
            <input
              id="entry-truck-scale"
              name="truckScaleKg"
              type="number"
              min="0"
              step="any"
              value={form.truckScaleKg}
              onChange={(e) => setForm((prev) => ({ ...prev, truckScaleKg: e.target.value }))}
              placeholder="Không bắt buộc"
              className="h-9 w-full rounded-lg bg-white px-3 text-sm tabular-nums ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none max-sm:text-base"
            />
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="entry-vehicle" className="mb-1 block text-xs font-medium text-slate-600">
              Phương tiện (tùy chọn)
            </label>
            <input
              id="entry-vehicle"
              name="vehiclePlate"
              type="text"
              value={form.vehiclePlate}
              onChange={(e) => setForm((prev) => ({ ...prev, vehiclePlate: e.target.value }))}
              placeholder="VD: 50E 54038, GHE NN18"
              className="h-9 w-full rounded-lg bg-white px-3 text-sm ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none max-sm:text-base"
            />
          </div>

          <div className="lg:col-span-2">
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="entry-has-cont" className="text-xs font-semibold text-slate-700">
                Có đóng Cont?
              </label>
              <div className="group outline-sky-600 has-checked:bg-sky-700 bg-slate-200 inset-ring-slate-900/5 relative inline-flex w-9 shrink-0 rounded-full p-0.5 inset-ring outline-offset-2 transition-colors duration-200 ease-in-out has-focus-visible:outline-2">
                <span className="ring-slate-900/5 aspect-square w-1/2 rounded-full bg-white ring-1 shadow-xs transition-transform duration-200 ease-in-out group-has-checked:translate-x-full" />
                <input
                  id="entry-has-cont"
                  name="hasCont"
                  type="checkbox"
                  checked={form.hasCont}
                  onChange={(e) => handleToggleCont(e.target.checked)}
                  className="absolute inset-0 size-full cursor-pointer appearance-none focus:outline-hidden"
                />
              </div>
            </div>
            {form.hasCont ? (
              <input
                ref={contInputRef}
                id="entry-container-no"
                name="containerNo"
                type="text"
                aria-label="Số Cont"
                value={form.containerNo}
                onChange={(e) => setForm((prev) => ({ ...prev, containerNo: e.target.value }))}
                placeholder="Nhập Số Cont (VD: ONEU...)"
                className="h-9 w-full rounded-lg bg-amber-50 px-3 text-sm font-semibold text-slate-900 ring-1 ring-amber-500/40 focus:ring-2 focus:ring-sky-600 focus:outline-none max-sm:text-base"
              />
            ) : (
              <div className="flex h-9 items-center rounded-lg bg-slate-50 px-3 text-xs text-slate-400">
                Không có đóng Cont
              </div>
            )}
          </div>
        </div>

        {/* Row 3: 4 Rate Groups (color-matched to sample Excel screenshots) */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* Group 1: Đóng Cont */}
          <div className="rounded-xl bg-[#FFC000]/20 p-3 ring-1 ring-amber-600/25">
            <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-slate-900">
              <label htmlFor="entry-cont-price">ĐƠN GIÁ ĐÓNG CONT (theo KG)</label>
              <span className="tabular-nums text-amber-900">
                {formatMoney(liveCalc.contAmount)} đ
              </span>
            </div>
            <input
              id="entry-cont-price"
              name="contPrice"
              type="number"
              min="0"
              step="any"
              disabled={!form.hasCont || form.isPaidAlready}
              value={form.hasCont ? form.contPrice : '0'}
              onChange={(e) => setForm((prev) => ({ ...prev, contPrice: e.target.value }))}
              placeholder="Mặc định 25"
              className="h-9 w-full rounded-lg bg-white px-3 text-sm font-semibold tabular-nums ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 max-sm:text-base"
            />
          </div>

          {/* Group 2: Xuất / Xuống xe (#D7E4BD) */}
          <div className="rounded-xl bg-[#D7E4BD]/70 p-3 ring-1 ring-lime-800/20">
            <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-slate-900">
              <label htmlFor="entry-truck-price">ĐƠN GIÁ XUẤT/XUỐNG XE (theo Bao)</label>
              <span className="tabular-nums text-lime-950">
                {formatMoney(liveCalc.truckAmount)} đ
              </span>
            </div>
            <input
              id="entry-truck-price"
              name="truckPrice"
              type="number"
              min="0"
              step="any"
              disabled={form.isPaidAlready}
              value={form.truckPrice}
              onChange={(e) => setForm((prev) => ({ ...prev, truckPrice: e.target.value }))}
              placeholder="VD: 500, 1000, 2000..."
              className="h-9 w-full rounded-lg bg-white px-3 text-sm font-semibold tabular-nums ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none disabled:bg-slate-100 max-sm:text-base"
            />
          </div>

          {/* Group 3: May túi + Chất palet (#B3A2C7) */}
          <div className="rounded-xl bg-[#B3A2C7]/45 p-3 ring-1 ring-violet-900/20">
            <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-slate-900">
              <label htmlFor="entry-pallet-price">ĐƠN GIÁ MAY TÚI + CHẤT PALET (Bao)</label>
              <span className="tabular-nums text-slate-900">
                {formatMoney(liveCalc.baggingPalletAmount)} đ
              </span>
            </div>
            <input
              id="entry-pallet-price"
              name="baggingPalletPrice"
              type="number"
              min="0"
              step="any"
              disabled={form.isPaidAlready}
              value={form.baggingPalletPrice}
              onChange={(e) => setForm((prev) => ({ ...prev, baggingPalletPrice: e.target.value }))}
              placeholder="VD: 570, 850, 1200, 2700..."
              className="h-9 w-full rounded-lg bg-white px-3 text-sm font-semibold tabular-nums ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none disabled:bg-slate-100 max-sm:text-base"
            />
          </div>

          {/* Group 4: CPhí khác (Bồi dưỡng) (#93CDDD) */}
          <div className="rounded-xl bg-[#93CDDD]/45 p-3 ring-1 ring-cyan-800/20">
            <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-slate-900">
              <label htmlFor="entry-other-price">CPHÍ KHÁC / BỒI DƯỠNG (theo KG)</label>
              <span className="tabular-nums text-cyan-950">
                {formatMoney(liveCalc.otherAmount)} đ
              </span>
            </div>
            <input
              id="entry-other-price"
              name="otherPrice"
              type="number"
              min="0"
              step="any"
              disabled={form.isPaidAlready}
              value={form.otherPrice}
              onChange={(e) => setForm((prev) => ({ ...prev, otherPrice: e.target.value }))}
              placeholder={form.hasCont ? `Mặc định ${settings.defaultContOtherPrice}` : 'VD: 5 hoặc 40'}
              className="h-9 w-full rounded-lg bg-white px-3 text-sm font-semibold tabular-nums ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none disabled:bg-slate-100 max-sm:text-base"
            />
          </div>
        </div>

        {/* Row 4: Note, Paid-Already Flag, Live Total & Primary Submit */}
        <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label htmlFor="entry-note" className="mb-1 block text-xs font-semibold text-slate-700">
                Ghi chú (cột V)
              </label>
              <input
                id="entry-note"
                name="note"
                type="text"
                value={form.note}
                onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
                placeholder="VD: NHẬN TIỀN RỒI, LỆCH CÂN, Anh Thịnh duyệt giá..."
                className="h-9 w-full rounded-lg bg-white px-3 text-sm ring-1 ring-slate-900/15 focus:ring-2 focus:ring-sky-600 focus:outline-none max-sm:text-base"
              />
            </div>

            <label
              htmlFor="entry-paid-already"
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-amber-50 px-3 text-xs font-semibold text-amber-900 ring-1 ring-amber-600/25 select-none"
            >
              <span className="group inline-grid size-4 grid-cols-1">
                <input
                  id="entry-paid-already"
                  name="isPaidAlready"
                  type="checkbox"
                  checked={form.isPaidAlready}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setForm((prev) => ({
                      ...prev,
                      isPaidAlready: checked,
                      note: checked && !prev.note.trim() ? 'NHẬN TIỀN RỒI' : prev.note,
                    }));
                  }}
                  className="checked:border-amber-600 checked:bg-amber-600 focus-visible:outline-amber-600 col-start-1 row-start-1 appearance-none rounded-sm border border-slate-300 bg-white focus-visible:outline-2 focus-visible:outline-offset-2"
                />
                <svg
                  viewBox="0 0 14 14"
                  fill="none"
                  className="pointer-events-none col-start-1 row-start-1 size-3.5 self-center justify-self-center stroke-white"
                >
                  <path
                    d="M3 8L6 11L11 3.5"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="group-not-has-checked:opacity-0"
                  />
                </svg>
              </span>
              <span>Đã nhận tiền rồi (0đ)</span>
            </label>

            {!editingId && (
              <label
                htmlFor="entry-keep-context"
                className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-slate-100 px-3 text-xs font-medium text-slate-700 select-none"
              >
                <input
                  id="entry-keep-context"
                  name="keepContextAfterSave"
                  type="checkbox"
                  checked={keepContextAfterSave}
                  onChange={(e) => setKeepContextAfterSave(e.target.checked)}
                  className="size-4 rounded accent-sky-700"
                />
                <span>Giữ ngày &amp; đội sau khi lưu</span>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
            <div className="rounded-lg bg-slate-100 px-3.5 py-1.5 text-right">
              <div className="text-[11px] font-medium text-slate-500">Tổng tiền dòng</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">
                {formatMoney(liveCalc.totalAmount)} đ
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-700 py-2 pr-4 pl-3 text-sm font-semibold text-white ring-1 ring-sky-700 transition hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-50"
            >
              <Plus className="size-4 shrink-0" />
              <span>
                {isSubmitting
                  ? 'Đang lưu...'
                  : editingId
                    ? 'Cập nhật dòng'
                    : 'Lưu vào Bảng & CSDL'}
              </span>
            </button>
          </div>
        </div>
      </form>

      {/* KPI Summary Grid (Clean labels & numbers, no icons inside stat cards) */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl bg-white p-4 ring-1 ring-slate-900/10">
          <div className="truncate text-xs font-medium text-slate-500">
            Tổng sản lượng {formatMonthLabel(selectedMonthKey)}
          </div>
          <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(monthTotalBaoDisplay(monthTotalBags))} bao
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            {formatMoney(monthTotalKg)} kg • {entries.length} dòng việc
          </div>
        </div>

        <div className="rounded-xl bg-sky-50/80 p-4 ring-1 ring-sky-700/20">
          <div className="truncate text-xs font-semibold text-sky-900">
            Tổng lương ĐỘI BÌNH ({binhSummary.rowCount} dòng)
          </div>
          <div className="mt-1 text-xl font-bold text-sky-950 tabular-nums">
            {formatMoney(binhSummary.totalAmount)} đ
          </div>
          <div className="mt-1 truncate text-xs text-sky-800 tabular-nums">
            Cont: {formatMoney(binhSummary.contAmount)} • Xe/Palet:{' '}
            {formatMoney(binhSummary.truckAmount + binhSummary.baggingPalletAmount)}
          </div>
        </div>

        <div className="rounded-xl bg-emerald-50/80 p-4 ring-1 ring-emerald-700/20">
          <div className="truncate text-xs font-semibold text-emerald-900">
            Tổng lương ĐỘI TÈO ({teoSummary.rowCount} dòng)
          </div>
          <div className="mt-1 text-xl font-bold text-emerald-950 tabular-nums">
            {formatMoney(teoSummary.totalAmount)} đ
          </div>
          <div className="mt-1 truncate text-xs text-emerald-800 tabular-nums">
            Cont: {formatMoney(teoSummary.contAmount)} • Xe/Palet:{' '}
            {formatMoney(teoSummary.truckAmount + teoSummary.baggingPalletAmount)}
          </div>
        </div>

        <div className="rounded-xl bg-amber-50/80 p-4 ring-1 ring-amber-700/20">
          <div className="truncate text-xs font-semibold text-amber-900">
            Tổng quyết toán cả 2 đội
          </div>
          <div className="mt-1 text-xl font-bold text-amber-950 tabular-nums">
            {formatMoney(monthTotalAmount)} đ
          </div>
          <div className="mt-1 truncate text-xs text-amber-800 tabular-nums">
            Bồi dưỡng: {formatMoney(binhSummary.otherAmount + teoSummary.otherAmount)} đ
          </div>
        </div>
      </section>

      {/* Filter Toolbar & 22-Column Ledger Table */}
      <section className="space-y-3">
        <div className="flex flex-col gap-3 rounded-xl bg-white p-3.5 ring-1 ring-slate-900/10 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'ALL', label: `Tất cả (${entries.length})` },
                { key: 'BÌNH', label: `Đội Bình (${binhSummary.rowCount})` },
                { key: 'TÈO', label: `Đội Tèo (${teoSummary.rowCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setTeamFilter(tab.key)}
                className={`h-8 rounded-lg px-3 text-xs font-semibold transition ${
                  teamFilter === tab.key
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}

            <div className="inline-grid grid-cols-[1fr_1.75rem]">
              <select
                id="filter-commodity"
                name="commodityFilter"
                aria-label="Lọc theo tên hàng hóa"
                value={commodityFilter}
                onChange={(e) => setCommodityFilter(e.target.value)}
                className="col-span-full row-start-1 h-8 appearance-none rounded-lg bg-slate-100 pr-7 pl-2.5 text-xs font-medium text-slate-800 focus:ring-2 focus:ring-sky-600 focus:outline-none"
              >
                <option value="ALL">Tất cả hàng hóa</option>
                {distinctCommoditiesInMonth.map((c) => (
                  <option key={c} value={c}>
                    {c}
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
                <path d="M.5.5 4 4 7.5.5" stroke="currentColor" strokeWidth="1.3" />
              </svg>
            </div>
          </div>

          <input
            id="table-search-text"
            name="searchText"
            type="search"
            aria-label="Tìm theo công việc, số cont, biển số xe hoặc ghi chú"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Tìm công việc, số cont, biển số, ghi chú..."
            className="h-8 w-full rounded-lg bg-slate-50 px-3 text-sm ring-1 ring-slate-900/10 focus:bg-white focus:ring-2 focus:ring-sky-600 focus:outline-none sm:w-72"
          />
        </div>

        {/* 22-column Table directly on clean background with horizontal scrolling */}
        {isLoading ? (
          <div className="rounded-xl bg-white p-8 text-center text-sm text-slate-500 ring-1 ring-slate-900/10">
            Đang tải dữ liệu từ CSDL...
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="rounded-xl bg-white p-8 text-center ring-1 ring-slate-900/10">
            <p className="text-sm font-medium text-slate-700">
              Chưa có dòng công việc nào trong {formatMonthLabel(selectedMonthKey)}.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Bạn có thể nhập trực tiếp ở form phía trên hoặc tải file Excel lên để đổ dữ liệu vào phần mềm.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isImporting || isLoadingSample}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:opacity-50"
              >
                <Upload className="size-3.5 shrink-0" />
                <span>{isImporting ? 'Đang tải file...' : 'Tải File Excel Lên'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleLoadSampleExcel()}
                disabled={isImporting || isLoadingSample}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-100 px-3.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-900/10 transition hover:bg-slate-200 disabled:opacity-50"
              >
                <FileSpreadsheet className="size-3.5 shrink-0 text-emerald-700" />
                <span>{isLoadingSample ? 'Đang nạp file mẫu...' : 'Nạp File Mẫu YLINH 2026'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto bg-white ring-1 ring-slate-900/10">
            <table className="w-full border-collapse text-left text-xs text-slate-800">
              <thead>
                <tr className="border-b-2 border-slate-300 bg-slate-100 text-slate-900">
                  <th className="whitespace-nowrap px-2.5 py-2.5 font-semibold">STT</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 font-semibold">Ngày xuất</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 font-semibold">Đội</th>
                  <th className="whitespace-nowrap px-2 py-2.5 font-semibold">X/N</th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">Công việc</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 font-semibold">Hàng hóa</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold">SL Bao</th>
                  <th className="whitespace-nowrap px-2 py-2.5 text-right font-semibold">Tịnh</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold">SL (KG)</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold">Cân xe</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 font-semibold">Phương tiện</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 font-semibold">Số Cont</th>
                  <th className="whitespace-nowrap bg-[#FFC000]/75 px-2.5 py-2.5 text-right font-semibold">
                    ĐG Cont
                  </th>
                  <th className="whitespace-nowrap bg-[#FFC000]/75 px-2.5 py-2.5 text-right font-semibold">
                    TT Cont
                  </th>
                  <th className="whitespace-nowrap bg-[#D7E4BD] px-2.5 py-2.5 text-right font-semibold">
                    ĐG Xuất/Xuống xe
                  </th>
                  <th className="whitespace-nowrap bg-[#D7E4BD] px-2.5 py-2.5 text-right font-semibold">
                    TT Xuất/Xuống xe
                  </th>
                  <th className="whitespace-nowrap bg-[#B3A2C7]/85 px-2.5 py-2.5 text-right font-semibold">
                    ĐG May túi + Palet
                  </th>
                  <th className="whitespace-nowrap bg-[#B3A2C7]/85 px-2.5 py-2.5 text-right font-semibold">
                    TT May túi + Palet
                  </th>
                  <th className="whitespace-nowrap bg-[#93CDDD]/80 px-2.5 py-2.5 text-right font-semibold">
                    ĐG Bồi dưỡng
                  </th>
                  <th className="whitespace-nowrap bg-[#93CDDD]/80 px-2.5 py-2.5 text-right font-semibold">
                    TT Bồi dưỡng
                  </th>
                  <th className="whitespace-nowrap bg-cyan-200 px-3 py-2.5 text-right font-bold">
                    Tổng tiền
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">Ghi chú</th>
                  <th className="sticky right-0 whitespace-nowrap bg-slate-100 px-2.5 py-2.5 text-center font-semibold">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredEntries.map((item, idx) => (
                  <tr
                    key={item.id}
                    className={`transition-colors ${
                      editingId === item.id
                        ? 'bg-sky-50'
                        : item.isPaidAlready
                          ? 'bg-yellow-100/80 hover:bg-yellow-100'
                          : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="whitespace-nowrap px-2.5 py-2 text-center tabular-nums text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 font-medium tabular-nums">
                      {formatIsoDateVN(item.workDate)}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2">
                      <button
                        type="button"
                        onClick={() => void handleQuickSwapTeam(item)}
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold transition ${
                          item.team === 'BÌNH'
                            ? 'bg-sky-100 text-sky-900 hover:bg-sky-200'
                            : 'bg-emerald-100 text-emerald-900 hover:bg-emerald-200'
                        }`}
                        title="Nhấn để chuyển nhanh giữa ĐỘI BÌNH và ĐỘI TÈO"
                      >
                        {item.team}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-center font-semibold">
                      {item.ioType || '-'}
                    </td>
                    <td className="min-w-[220px] px-3 py-2 font-medium text-slate-900">
                      {item.jobDescription}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 font-medium text-slate-700">
                      {item.commodity}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right font-medium tabular-nums">
                      {formatNum(item.bagCount)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums text-slate-600">
                      {formatNum(item.unitWeightKg)}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right font-semibold tabular-nums">
                      {formatNum(item.totalKg)}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-slate-600">
                      {formatNum(item.truckScaleKg)}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-slate-700">
                      {item.vehiclePlate || '-'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 font-medium text-slate-700">
                      {item.hasCont ? item.containerNo || '(Cont)' : '-'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-slate-600">
                      {item.contPrice ? formatMoney(item.contPrice) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right font-medium tabular-nums">
                      {item.contAmount ? formatMoney(item.contAmount) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-slate-600">
                      {item.truckPrice ? formatMoney(item.truckPrice) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right font-medium tabular-nums">
                      {item.truckAmount ? formatMoney(item.truckAmount) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-slate-600">
                      {item.baggingPalletPrice ? formatMoney(item.baggingPalletPrice) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right font-medium tabular-nums">
                      {item.baggingPalletAmount ? formatMoney(item.baggingPalletAmount) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums text-slate-600">
                      {item.otherPrice ? formatMoney(item.otherPrice) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2 text-right font-medium tabular-nums">
                      {item.otherAmount ? formatMoney(item.otherAmount) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-bold text-slate-950 tabular-nums">
                      {item.isPaidAlready ? '0 (Đã nhận)' : formatMoney(item.totalAmount)}
                    </td>
                    <td className="min-w-[150px] px-3 py-2 text-slate-700">{item.note || ''}</td>
                    <td className="sticky right-0 whitespace-nowrap bg-white/95 px-2 py-2">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleEditRow(item)}
                          className="relative rounded p-1 text-slate-600 hover:bg-sky-100 hover:text-sky-800"
                          title="Sửa dòng này"
                          aria-label={`Sửa dòng ${item.jobDescription}`}
                        >
                          <span
                            className="pointer-fine:hidden absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2"
                            aria-hidden="true"
                          />
                          <Pencil className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateRow(item)}
                          className="relative rounded p-1 text-slate-600 hover:bg-emerald-100 hover:text-emerald-800"
                          title="Nhân bản nhanh (rất tiện khi nhập nhiều cont giống nhau)"
                          aria-label={`Nhân bản dòng ${item.jobDescription}`}
                        >
                          <span
                            className="pointer-fine:hidden absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2"
                            aria-hidden="true"
                          />
                          <Copy className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteRow(item)}
                          className="relative rounded p-1 text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                          title="Xóa dòng này"
                          aria-label={`Xóa dòng ${item.jobDescription}`}
                        >
                          <span
                            className="pointer-fine:hidden absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2"
                            aria-hidden="true"
                          />
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function monthTotalBaoDisplay(bags: number): number {
  return Math.round(bags * 100) / 100;
}
