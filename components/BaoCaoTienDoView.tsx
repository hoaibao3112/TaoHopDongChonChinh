'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { copyRichZaloToClipboard } from '@/lib/clipboard/richZaloCopy';
import { formatProgressZaloHtml } from '@/lib/clipboard/zaloReportHtml';
import { parseContractWorkbookForDeduction } from '@/lib/contract-deduction/contract-parser';
import { getYesterdayVietnamIso } from '@/lib/contract-deduction/rice-extractor';
import { ContractGroup, ContractSheetRow } from '@/lib/contract-deduction/types';
import {
  DailyIntakeKhoRow,
  DailyIntakeTuoiRow,
  formatKgVN,
  parseDailyIntakeKhoExcel,
  parseDailyIntakeTuoiExcel,
} from '@/lib/rice-payroll/daily-intake-report';
import { parseDailyPlanWorkbook } from '@/lib/rice-progress/daily-plan-parser';
import { buildProgressExcelBuffer } from '@/lib/rice-progress/export-excel';
import RiceProgressCarryoverTab from '@/components/RiceProgressCarryoverTab';
import { applyPlanCarryovers, buildProgressReport } from '@/lib/rice-progress/progress-aggregator';
import {
  DailyPlanDay,
  PlanCarryoverAdjustment,
  ProgressViewMode,
} from '@/lib/rice-progress/types';

const CARRYOVER_STORAGE_KEY = 'rice_progress_carryovers_v1';

function formatPctLabel(pct: number | null): string {
  if (pct === null) return '-';
  return `${pct.toFixed(1).replace('.', ',')}%`;
}

function dmyToIsoLocal(dmy: string): string {
  const m = (dmy || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return '';
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function formatIsoToVi(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function getPctBadgeClass(pct: number | null): string {
  if (pct === null) return 'bg-slate-100 text-slate-500';
  if (pct >= 100) return 'bg-emerald-100 text-emerald-800 border border-emerald-200';
  if (pct >= 80) return 'bg-teal-100 text-teal-800 border border-teal-200';
  if (pct >= 50) return 'bg-amber-100 text-amber-800 border border-amber-200';
  return 'bg-rose-100 text-rose-800 border border-rose-200';
}

function downloadExcelBytes(bytes: Uint8Array, fileName: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export default function BaoCaoTienDoView() {
  const [planDays, setPlanDays] = useState<DailyPlanDay[]>([]);
  const [tuoiRows, setTuoiRows] = useState<DailyIntakeTuoiRow[]>([]);
  const [khoRows, setKhoRows] = useState<DailyIntakeKhoRow[]>([]);
  const [contractRows, setContractRows] = useState<ContractSheetRow[]>([]);
  const [contractGroups, setContractGroups] = useState<ContractGroup[]>([]);

  const [fileLabels, setFileLabels] = useState<{
    plan?: string;
    tuoi?: string;
    kho?: string;
    contract?: string;
  }>({});

  const [isLoading, setIsLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [mode, setMode] = useState<ProgressViewMode>('range');
  const [selectedDateIso, setSelectedDateIso] = useState<string>('');
  const [fromIso, setFromIso] = useState<string>('');
  const [toIso, setToIso] = useState<string>('');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<string>('');

  const [zaloVariant, setZaloVariant] = useState<'short' | 'detail'>('short');
  const [copied, setCopied] = useState(false);

  const [activeTab, setActiveTab] = useState<'report' | 'carryover'>('report');
  const [carryovers, setCarryovers] = useState<PlanCarryoverAdjustment[]>([]);
  const [carryoverDateIso, setCarryoverDateIso] = useState<string>('');
  const [dbSavedDates, setDbSavedDates] = useState<string[]>([]);
  const [isSavingDb, setIsSavingDb] = useState(false);
  const [showDbModal, setShowDbModal] = useState(false);
  const [manualContractTons, setManualContractTons] = useState<string>('');
  const [manualOutsideTons, setManualOutsideTons] = useState<string>('');

  const planInputRef = useRef<HTMLInputElement>(null);
  const tuoiInputRef = useRef<HTMLInputElement>(null);
  const khoInputRef = useRef<HTMLInputElement>(null);
  const contractInputRef = useRef<HTMLInputElement>(null);

  const applyDefaultFilters = useCallback(
    (nextPlanDays: DailyPlanDay[], nextTuoi: DailyIntakeTuoiRow[], nextKho: DailyIntakeKhoRow[]) => {
      const prelim = buildProgressReport({
        planDays: nextPlanDays,
        tuoiRows: nextTuoi,
        khoRows: nextKho,
        mode: 'range',
      });
      const yesterdayIso = getYesterdayVietnamIso();
      const defaultEndIso =
        prelim.availableDatesIso.find((iso) => iso <= yesterdayIso) ||
        prelim.availableDatesIso[0] ||
        '';
      const latestMonth = defaultEndIso
        ? `${defaultEndIso.slice(5, 7)}/${defaultEndIso.slice(0, 4)}`
        : prelim.availableMonths[0] || '';
      const latestYear = defaultEndIso
        ? defaultEndIso.slice(0, 4)
        : prelim.availableYears[0] || '';

      if (defaultEndIso) {
        setSelectedDateIso((prev) => prev || defaultEndIso);
        setCarryoverDateIso((prev) => prev || defaultEndIso);
        setToIso((prev) => prev || defaultEndIso);
        const [y, m] = defaultEndIso.split('-');
        setFromIso((prev) => prev || `${y}-${m}-01`);
      }
      if (latestMonth) setSelectedMonth((prev) => prev || latestMonth);
      if (latestYear) setSelectedYear((prev) => prev || latestYear);
    },
    []
  );

  const applyServerPayload = useCallback(
    (json: {
      planDays?: DailyPlanDay[];
      tuoiRows?: DailyIntakeTuoiRow[];
      khoRows?: DailyIntakeKhoRow[];
      contractRows?: ContractSheetRow[];
      contractGroups?: ContractGroup[];
      fileMeta?: {
        planName?: string | null;
        tuoiName?: string | null;
        khoName?: string | null;
        contractName?: string | null;
      };
    }) => {
      const nextPlan: DailyPlanDay[] = Array.isArray(json.planDays) ? json.planDays : [];
      const nextTuoi: DailyIntakeTuoiRow[] = Array.isArray(json.tuoiRows) ? json.tuoiRows : [];
      const nextKho: DailyIntakeKhoRow[] = Array.isArray(json.khoRows) ? json.khoRows : [];
      const nextContracts: ContractSheetRow[] = Array.isArray(json.contractRows)
        ? json.contractRows
        : [];
      const nextGroups: ContractGroup[] = Array.isArray(json.contractGroups)
        ? json.contractGroups
        : [];

      setPlanDays(nextPlan);
      setTuoiRows(nextTuoi);
      setKhoRows(nextKho);
      setContractRows(nextContracts);
      setContractGroups(nextGroups);
      setFileLabels({
        plan: json.fileMeta?.planName || undefined,
        tuoi: json.fileMeta?.tuoiName || undefined,
        kho: json.fileMeta?.khoName || undefined,
        contract: json.fileMeta?.contractName || undefined,
      });

      applyDefaultFilters(nextPlan, nextTuoi, nextKho);
    },
    [applyDefaultFilters]
  );

  const loadSampleFromServer = useCallback(async () => {
    setIsLoading(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/bao-cao-tien-do/sample?t=${Date.now()}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      applyServerPayload(json);
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text:
          'Không tải được dữ liệu mẫu từ server: ' +
          (err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setIsLoading(false);
    }
  }, [applyServerPayload]);

  useEffect(() => {
    let active = true;
    async function initData() {
      setIsLoading(true);
      try {
        // 1. Ưu tiên đọc dữ liệu các ngày đã nạp trong DB
        const dbRes = await fetch(`/api/bao-cao-tien-do/db?t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (dbRes.ok) {
          const dbJson = await dbRes.json();
          if (active && dbJson.success && Array.isArray(dbJson.savedDatesIso)) {
            setDbSavedDates(dbJson.savedDatesIso);
            if (dbJson.savedDatesIso.length > 0) {
              applyServerPayload(dbJson);
              return;
            }
          }
        }

        // 2. Nếu DB chưa có ngày nào -> nạp bản mẫu để xem trước (KHÔNG tự ghi vào DB)
        const res = await fetch(`/api/bao-cao-tien-do/sample?t=${Date.now()}`, {
          cache: 'no-store',
        });
        const json = await res.json();
        if (!active) return;
        if (!res.ok || !json.success) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        applyServerPayload(json);
      } catch (err: unknown) {
        if (!active) return;
        setStatusMsg({
          type: 'error',
          text:
            'Không tải được dữ liệu: ' +
            (err instanceof Error ? err.message : String(err)),
        });
      } finally {
        if (active) setIsLoading(false);
      }
    }
    void initData();
    return () => {
      active = false;
    };
  }, [applyServerPayload]);

  useEffect(() => {
    let active = true;
    fetch('/api/bao-cao-tien-do/carryovers', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active) return;
        if (json?.success && Array.isArray(json.carryovers) && json.carryovers.length > 0) {
          setCarryovers(json.carryovers);
          try {
            localStorage.setItem(CARRYOVER_STORAGE_KEY, JSON.stringify(json.carryovers));
          } catch {}
          return;
        }
        try {
          const saved = localStorage.getItem(CARRYOVER_STORAGE_KEY);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) setCarryovers(parsed);
          }
        } catch {}
      })
      .catch(() => {
        if (!active) return;
        try {
          const saved = localStorage.getItem(CARRYOVER_STORAGE_KEY);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) setCarryovers(parsed);
          }
        } catch {}
      });
    return () => {
      active = false;
    };
  }, []);

  const persistCarryovers = useCallback((next: PlanCarryoverAdjustment[]) => {
    setCarryovers(next);
    try {
      localStorage.setItem(CARRYOVER_STORAGE_KEY, JSON.stringify(next));
    } catch {}
    fetch('/api/bao-cao-tien-do/carryovers', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ carryovers: next }),
    }).catch(() => {});
  }, []);

  const adjustedPlanDays = useMemo(
    () => applyPlanCarryovers(planDays, carryovers),
    [planDays, carryovers]
  );

  const handleUploadPlan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseDailyPlanWorkbook(buf);
      if (parsed.days.length === 0) {
        throw new Error('Không tìm thấy sheet ngày dạng DD.MM.YYYY hợp lệ.');
      }
      setPlanDays(parsed.days);
      setFileLabels((prev) => ({ ...prev, plan: file.name }));
      applyDefaultFilters(parsed.days, tuoiRows, khoRows);
      setStatusMsg({
        type: 'success',
        text: `Đã nạp file Kế Hoạch "${file.name}" (${parsed.validDateSheetsCount} ngày / ${parsed.totalSheetsScanned} sheet).`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: 'Lỗi đọc file Kế Hoạch: ' + (err instanceof Error ? err.message : String(err)),
      });
    } finally {
      if (planInputRef.current) planInputRef.current.value = '';
    }
  };

  const handleUploadTuoi = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const rows = parseDailyIntakeTuoiExcel(buf);
      if (rows.length === 0) throw new Error('Không tìm thấy dữ liệu hợp lệ trong file Lúa Tươi.');
      setTuoiRows(rows);
      setFileLabels((prev) => ({ ...prev, tuoi: file.name }));
      applyDefaultFilters(planDays, rows, khoRows);
      setStatusMsg({
        type: 'success',
        text: `Đã nạp file Lúa Tươi "${file.name}" (${rows.length} dòng).`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: 'Lỗi đọc file Lúa Tươi: ' + (err instanceof Error ? err.message : String(err)),
      });
    } finally {
      if (tuoiInputRef.current) tuoiInputRef.current.value = '';
    }
  };

  const handleUploadKho = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const rows = parseDailyIntakeKhoExcel(buf);
      if (rows.length === 0) throw new Error('Không tìm thấy dữ liệu hợp lệ trong file Lúa Khô.');
      setKhoRows(rows);
      setFileLabels((prev) => ({ ...prev, kho: file.name }));
      applyDefaultFilters(planDays, tuoiRows, rows);
      setStatusMsg({
        type: 'success',
        text: `Đã nạp file Lúa Khô "${file.name}" (${rows.length} dòng).`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: 'Lỗi đọc file Lúa Khô: ' + (err instanceof Error ? err.message : String(err)),
      });
    } finally {
      if (khoInputRef.current) khoInputRef.current.value = '';
    }
  };

  const handleUploadContract = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseContractWorkbookForDeduction(buf);
      if (parsed.rows.length === 0) {
        throw new Error('Không tìm thấy dữ liệu hợp đồng trong sheet CHI TIẾT HĐ 2026.');
      }
      setContractRows(parsed.rows);
      setContractGroups(parsed.groups);
      setFileLabels((prev) => ({ ...prev, contract: file.name }));
      setStatusMsg({
        type: 'success',
        text: `Đã nạp file Hợp Đồng "${file.name}" (${parsed.rows.length} dòng, ${parsed.groups.length} cụm HĐ).`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: 'Lỗi đọc file Hợp Đồng: ' + (err instanceof Error ? err.message : String(err)),
      });
    } finally {
      if (contractInputRef.current) contractInputRef.current.value = '';
    }
  };

  const report = useMemo(() => {
    return buildProgressReport({
      planDays,
      tuoiRows,
      khoRows,
      contractRows,
      contractGroups,
      carryovers,
      mode,
      dateIso: selectedDateIso,
      fromIso,
      toIso,
      monthKey: selectedMonth,
      year: selectedYear,
      manualPlan:
        planDays.length === 0
          ? {
              contractKg: Math.round(
                (Number(manualContractTons.replace(',', '.')) || 0) * 1000
              ),
              outsideKg: Math.round(
                (Number(manualOutsideTons.replace(',', '.')) || 0) * 1000
              ),
            }
          : undefined,
    });
  }, [
    planDays,
    tuoiRows,
    khoRows,
    contractRows,
    contractGroups,
    carryovers,
    mode,
    selectedDateIso,
    fromIso,
    toIso,
    selectedMonth,
    selectedYear,
    manualContractTons,
    manualOutsideTons,
  ]);

  const handleSelectYesterday = () => {
    const yesterdayIso = getYesterdayVietnamIso();
    const targetIso =
      report.availableDatesIso.find((iso) => iso === yesterdayIso) ||
      report.availableDatesIso.find((iso) => iso <= yesterdayIso) ||
      report.availableDatesIso[0] ||
      yesterdayIso;
    setMode('day');
    setSelectedDateIso(targetIso);
  };

  const activeZaloText =
    zaloVariant === 'short' ? report.zaloShortText : report.zaloDetailText;
  const activeZaloHtml = useMemo(
    () => formatProgressZaloHtml(activeZaloText),
    [activeZaloText]
  );

  const handleCopyZalo = async () => {
    const ok = await copyRichZaloToClipboard(activeZaloHtml, activeZaloText);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } else {
      alert('Không thể sao chép tự động, vui lòng bôi đen và sao chép thủ công.');
    }
  };

  const handleSaveDatesToDb = async (targetDates: string[]) => {
    const cleanDates = Array.from(
      new Set(targetDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))
    );
    if (cleanDates.length === 0) {
      setStatusMsg({ type: 'error', text: 'Chưa có ngày hợp lệ để nạp vào DB.' });
      return;
    }

    setIsSavingDb(true);
    setStatusMsg(null);
    try {
      const daysPayload = cleanDates.map((dateIso) => ({
        dateIso,
        planDay: planDays.find((p) => p.dateIso === dateIso) || null,
        tuoiRows: tuoiRows.filter((r) => dmyToIsoLocal(r.ngayCan) === dateIso),
        khoRows: khoRows.filter((r) => dmyToIsoLocal(r.ngayCan) === dateIso),
        carryovers: carryovers.filter((c) => c.fromDateIso === dateIso || c.toDateIso === dateIso),
        fileMeta: {
          planName: fileLabels.plan || null,
          tuoiName: fileLabels.tuoi || null,
          khoName: fileLabels.kho || null,
          contractName: fileLabels.contract || null,
        },
      }));

      const res = await fetch('/api/bao-cao-tien-do/db', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          days: daysPayload,
          ...(contractRows.length > 0
            ? {
                contractRows,
                contractGroups,
                contractName: fileLabels.contract || null,
              }
            : {}),
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        savedDates?: string[];
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Không thể nạp vào DB');
      }

      setDbSavedDates((prev) =>
        Array.from(new Set([...prev, ...(json.savedDates || cleanDates)])).sort((a, b) =>
          b.localeCompare(a)
        )
      );
      setStatusMsg({
        type: 'success',
        text:
          cleanDates.length === 1
            ? `✅ Đã nạp & lưu dữ liệu ngày ${formatIsoToVi(cleanDates[0])} vào DB!`
            : `✅ Đã nạp & lưu ${cleanDates.length} ngày vào DB thành công!`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: 'Lỗi nạp DB: ' + (err instanceof Error ? err.message : String(err)),
      });
    } finally {
      setIsSavingDb(false);
    }
  };

  const handleDeleteDateFromDb = async (dateIso: string) => {
    if (!window.confirm(`Xóa dữ liệu đã lưu trong DB của ngày ${formatIsoToVi(dateIso)}?`)) {
      return;
    }
    try {
      const res = await fetch(
        `/api/bao-cao-tien-do/db?date=${encodeURIComponent(dateIso)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) throw new Error('Không thể xóa ngày khỏi DB');
      setDbSavedDates((prev) => prev.filter((d) => d !== dateIso));
      setStatusMsg({
        type: 'success',
        text: `Đã xóa ngày ${formatIsoToVi(dateIso)} khỏi DB.`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Lỗi xóa DB',
      });
    }
  };

  const handleExportExcel = () => {
    const bytes = buildProgressExcelBuffer(report);
    const safeSuffix = report.periodLabel.replace(/[^\p{L}\p{N}_-]+/gu, '_');
    downloadExcelBytes(bytes, `Bao_Cao_Tien_Do_${safeSuffix}.xlsx`);
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-slate-500">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-teal-200 border-t-teal-600 mb-3" />
        <p className="text-sm font-semibold">Đang tải dữ liệu Báo Cáo Tiến Độ &amp; Thu Mua...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header + Nạp 4 nguồn Excel */}
      <div className="rounded-3xl border border-teal-200 bg-gradient-to-r from-teal-700 via-emerald-700 to-teal-800 p-6 text-white shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20 text-lg font-bold">
                📈
              </span>
              <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-teal-50 ring-1 ring-white/20">
                Tổng hợp Kế hoạch &amp; Thu mua
              </span>
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-black tracking-tight text-white">
              Báo Cáo Tiến Độ Nhận Hàng &amp; Thu Mua (HĐ + Ngoài HĐ)
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-teal-100/90 max-w-2xl">
              Đọc từng tab ngày trong file Kế Hoạch Nhận Hàng Hằng Ngày, đối chiếu với sản lượng cân thực tế (Lúa Tươi, Lúa Khô) và File Hợp Đồng theo Ngày / Tháng / Năm.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={planInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleUploadPlan}
              className="hidden"
            />
            <input
              ref={tuoiInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleUploadTuoi}
              className="hidden"
            />
            <input
              ref={khoInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleUploadKho}
              className="hidden"
            />
            <input
              ref={contractInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleUploadContract}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => planInputRef.current?.click()}
              className="rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-teal-800 shadow-md hover:bg-teal-50 transition cursor-pointer"
            >
              📤 File Kế Hoạch Ngày
            </button>
            <button
              type="button"
              onClick={() => tuoiInputRef.current?.click()}
              className="rounded-xl border border-white/30 bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20 transition cursor-pointer"
            >
              📤 File Lúa Tươi
            </button>
            <button
              type="button"
              onClick={() => khoInputRef.current?.click()}
              className="rounded-xl border border-white/30 bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20 transition cursor-pointer"
            >
              📤 File Lúa Khô
            </button>
            <button
              type="button"
              onClick={() => contractInputRef.current?.click()}
              className="rounded-xl border border-white/30 bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20 transition cursor-pointer"
            >
              📤 File Hợp Đồng
            </button>
            <button
              type="button"
              onClick={() => void loadSampleFromServer()}
              className="rounded-xl border border-amber-300/60 bg-amber-400/20 px-3.5 py-2 text-xs font-bold text-amber-100 hover:bg-amber-400/30 transition cursor-pointer"
            >
              🔄 Nạp bản mẫu Server
            </button>
          </div>
        </div>

        {/* Trạng thái dữ liệu đang nạp */}
        <div className="mt-4 flex flex-wrap gap-2 text-[11px] text-teal-100">
          <span className="rounded-lg bg-black/15 px-2.5 py-1">
            Kế hoạch: <b>{planDays.length} ngày</b> {fileLabels.plan ? `(${fileLabels.plan})` : ''}
          </span>
          <span className="rounded-lg bg-black/15 px-2.5 py-1">
            Lúa tươi: <b>{tuoiRows.length} dòng</b>
          </span>
          <span className="rounded-lg bg-black/15 px-2.5 py-1">
            Lúa khô: <b>{khoRows.length} dòng</b>
          </span>
          <span className="rounded-lg bg-black/15 px-2.5 py-1">
            File HĐ: <b>{contractRows.length} dòng</b>
          </span>
          {report.pendingVehiclesCount > 0 && (
            <span className="rounded-lg bg-rose-500/30 px-2.5 py-1 font-bold text-rose-50 ring-1 ring-rose-300/40">
              🚢 PT chưa về (chờ TT):{' '}
              <b>{String(report.pendingVehiclesCount).padStart(2, '0')}</b>
              {(report.pendingTuoiVehiclesCount ?? 0) > 0 ||
              (report.pendingKhoVehiclesCount ?? 0) > 0
                ? ` (${[
                    (report.pendingTuoiVehiclesCount ?? 0) > 0
                      ? `${report.pendingTuoiVehiclesCount} tươi`
                      : '',
                    (report.pendingKhoVehiclesCount ?? 0) > 0
                      ? `${report.pendingKhoVehiclesCount} khô`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')})`
                : ''}
            </span>
          )}
        </div>
      </div>

      {statusMsg && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
            statusMsg.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* 2 Tab chính: Báo cáo Tiến độ vs Điều chỉnh Xe Cù Lại / Dời Ngày */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('report')}
          className={`rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold transition cursor-pointer ${
            activeTab === 'report'
              ? 'bg-teal-700 text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          📊 Báo Cáo Tiến Độ &amp; Thu Mua
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('carryover')}
          className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold transition cursor-pointer ${
            activeTab === 'carryover'
              ? 'bg-amber-600 text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <span>🚛 Điều Chỉnh Xe Cù Lại / Dời Ngày</span>
          {carryovers.length > 0 && (
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                activeTab === 'carryover'
                  ? 'bg-white text-amber-700'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {carryovers.length}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'carryover' && (
        <RiceProgressCarryoverTab
          adjustedPlanDays={adjustedPlanDays}
          carryovers={carryovers}
          selectedDateIso={carryoverDateIso}
          onChangeDateIso={setCarryoverDateIso}
          onPersistCarryovers={persistCarryovers}
          onNotify={(text) => setStatusMsg({ type: 'success', text })}
        />
      )}

      {activeTab === 'report' && (
        <>
      {/* Thanh chọn Chế độ xem & Khoảng thời gian */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: 'day', label: '📅 1 Ngày' },
              { key: 'range', label: '📆 Khoảng Ngày' },
              { key: 'month', label: '🗓️ Theo Tháng' },
              { key: 'year', label: '📊 Cả Năm' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setMode(tab.key)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                mode === tab.key
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {mode === 'day' && (
            <select
              value={selectedDateIso}
              onChange={(e) => setSelectedDateIso(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              {report.availableDatesIso.map((iso) => {
                const [y, m, d] = iso.split('-');
                return (
                  <option key={iso} value={iso}>
                    Ngày {d}/{m}/{y}
                  </option>
                );
              })}
            </select>
          )}

          {mode === 'range' && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-bold text-slate-600">Từ:</label>
              <input
                type="date"
                value={fromIso}
                onChange={(e) => setFromIso(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-800"
              />
              <label className="text-xs font-bold text-slate-600">Đến:</label>
              <input
                type="date"
                value={toIso}
                onChange={(e) => setToIso(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-800"
              />
            </div>
          )}

          {mode === 'month' && (
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              {report.availableMonths.map((mk) => (
                <option key={mk} value={mk}>
                  Tháng {mk}
                </option>
              ))}
            </select>
          )}

          {mode === 'year' && (
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              {report.availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  Năm {yr}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={handleSelectYesterday}
            className="rounded-xl border border-teal-300 bg-teal-50 px-3.5 py-2 text-xs font-bold text-teal-800 hover:bg-teal-100 transition cursor-pointer"
          >
            ⏪ Lùi 1 ngày (Hôm qua)
          </button>

          {(() => {
            const targetSaveDate = mode === 'day' ? selectedDateIso : toIso || selectedDateIso;
            const isTargetSaved = targetSaveDate ? dbSavedDates.includes(targetSaveDate) : false;
            return (
              <>
                {targetSaveDate && (
                  <button
                    type="button"
                    disabled={isSavingDb}
                    onClick={() => void handleSaveDatesToDb([targetSaveDate])}
                    className={`rounded-xl px-4 py-2 text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-50 ${
                      isTargetSaved
                        ? 'bg-sky-600 hover:bg-sky-700 text-white'
                        : 'bg-blue-600 hover:bg-blue-700 text-white'
                    }`}
                    title="Chỉ khi bấm nút này dữ liệu ngày đang chọn mới được ghi vào DB"
                  >
                    {isSavingDb
                      ? '⏳ Đang nạp...'
                      : isTargetSaved
                      ? `💾 Cập Nhật DB (${formatIsoToVi(targetSaveDate)})`
                      : `💾 Nạp Vào DB (${formatIsoToVi(targetSaveDate)})`}
                  </button>
                )}

                {mode !== 'day' && report.dailyRows.length > 1 && (
                  <button
                    type="button"
                    disabled={isSavingDb}
                    onClick={() => {
                      const datesToSave = report.dailyRows.map((d) => d.dateIso);
                      if (
                        window.confirm(
                          `Nạp & lưu toàn bộ ${datesToSave.length} ngày đang hiển thị (${report.periodLabel}) vào DB?`
                        )
                      ) {
                        void handleSaveDatesToDb(datesToSave);
                      }
                    }}
                    className="rounded-xl border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100 transition cursor-pointer disabled:opacity-50"
                  >
                    📥 Nạp {report.dailyRows.length} ngày vào DB
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowDbModal(true)}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                  title="Xem danh sách các ngày đã nạp vào DB"
                >
                  🗄️ Đã lưu DB: {dbSavedDates.length} ngày
                </button>
              </>
            );
          })()}

          <button
            type="button"
            onClick={handleExportExcel}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 transition cursor-pointer"
          >
            📥 Xuất Excel
          </button>
        </div>
      </div>

      {/* Form nhập tay Kế hoạch dự kiến khi không có File Kế Hoạch Ngày */}
      {planDays.length === 0 && (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-3.5 shadow-xs">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <div className="text-xs font-black text-indigo-950">
                📝 Nhập nhanh Kế hoạch dự kiến ({report.periodLabel}) — dùng khi không có File Kế Hoạch Ngày
              </div>
              <div className="text-[11px] font-medium text-indigo-800">
                Điền số tấn dự kiến Trong HĐ và Ngoài HĐ để hệ thống tự tính <strong>% Đạt</strong> trên thẻ KPI và mẫu báo cáo Zalo.
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Dự kiến Trong HĐ (tấn)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={manualContractTons}
                  onChange={(e) => setManualContractTons(e.target.value)}
                  placeholder="vd: 200"
                  className="w-36 rounded-xl border border-indigo-300 bg-white px-3 py-2 text-xs font-black text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Dự kiến Ngoài HĐ (tấn)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={manualOutsideTons}
                  onChange={(e) => setManualOutsideTons(e.target.value)}
                  placeholder="vd: 50"
                  className="w-36 rounded-xl border border-indigo-300 bg-white px-3 py-2 text-xs font-black text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {(manualContractTons || manualOutsideTons) && (
                <button
                  type="button"
                  onClick={() => {
                    setManualContractTons('');
                    setManualOutsideTons('');
                  }}
                  className="rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                >
                  Xóa nhập tay
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4 Thẻ KPI */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Kế Hoạch Tổng ({report.periodLabel})
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-slate-900">
              {formatKgVN(report.totals.planTotalKg)}
            </span>
            <span className="text-xs font-bold text-slate-500">kg</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500">
            HĐ: <b>{formatKgVN(report.totals.planContractKg)}</b> · Ngoài:{' '}
            <b>{formatKgVN(report.totals.planOutsideKg)}</b>
          </div>
        </div>

        <div className="rounded-2xl border border-teal-200 bg-teal-50/50 p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-teal-800">
              Thực Nhận Tổng
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-black ${getPctBadgeClass(
                report.totals.pctTotal
              )}`}
            >
              {formatPctLabel(report.totals.pctTotal)}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-teal-900">
              {formatKgVN(report.totals.actualTotalKg)}
            </span>
            <span className="text-xs font-bold text-teal-700">kg</span>
          </div>
          <div className="mt-1.5 text-[11px] text-teal-800">
            Chênh lệch:{' '}
            <b>
              {report.totals.diffTotalKg >= 0 ? '+' : ''}
              {formatKgVN(report.totals.diffTotalKg)} kg
            </b>
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
              Trong Hợp Đồng
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-black ${getPctBadgeClass(
                report.totals.pctContract
              )}`}
            >
              {formatPctLabel(report.totals.pctContract)}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-emerald-900">
              {formatKgVN(report.totals.actualContractKg)}
            </span>
            <span className="text-xs font-bold text-emerald-700">kg</span>
          </div>
          <div className="mt-1.5 text-[11px] text-emerald-800">
            KH HĐ: <b>{formatKgVN(report.totals.planContractKg)} kg</b>
          </div>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
              Ngoài Hợp Đồng (&apos;00)
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-black ${getPctBadgeClass(
                report.totals.pctOutside
              )}`}
            >
              {formatPctLabel(report.totals.pctOutside)}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-amber-900">
              {formatKgVN(report.totals.actualOutsideKg)}
            </span>
            <span className="text-xs font-bold text-amber-700">kg</span>
          </div>
          <div className="mt-1.5 text-[11px] text-amber-800">
            KH Ngoài: <b>{formatKgVN(report.totals.planOutsideKg)} kg</b>
          </div>
        </div>
      </div>

      {/* Bảng tổng hợp theo Tháng (khi xem Cả Năm) */}
      {mode === 'year' && report.monthlyRows.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-100 bg-slate-50 px-5 py-3">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-800">
              📊 Tổng Hợp Tiến Độ Theo Từng Tháng ({report.periodLabel})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-bold">
                  <th className="px-4 py-2.5">Tháng</th>
                  <th className="px-3 py-2.5 text-right">KH Tổng (kg)</th>
                  <th className="px-3 py-2.5 text-right">KH HĐ (kg)</th>
                  <th className="px-3 py-2.5 text-right">KH Ngoài (kg)</th>
                  <th className="px-3 py-2.5 text-right">Thực Nhận Tổng</th>
                  <th className="px-3 py-2.5 text-right">Thực Nhận HĐ</th>
                  <th className="px-3 py-2.5 text-right">Thực Nhận Ngoài</th>
                  <th className="px-3 py-2.5 text-right">Đạt Tổng</th>
                  <th className="px-3 py-2.5 text-right">Đạt HĐ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.monthlyRows.map((m) => (
                  <tr key={m.monthKey} className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-bold text-slate-900">{m.monthLabel}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatKgVN(m.planTotalKg)}</td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-700">
                      {formatKgVN(m.planContractKg)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-amber-700">
                      {formatKgVN(m.planOutsideKg)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-teal-900">
                      {formatKgVN(m.actualTotalKg)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-700">
                      {formatKgVN(m.actualContractKg)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-amber-700">
                      {formatKgVN(m.actualOutsideKg)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${getPctBadgeClass(
                          m.pctTotal
                        )}`}
                      >
                        {formatPctLabel(m.pctTotal)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-bold text-slate-700">
                      {formatPctLabel(m.pctContract)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bảng chi tiết từng ngày */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 bg-slate-50 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-black uppercase tracking-wider text-slate-800">
            📅 Bảng Tiến Độ Từng Ngày ({report.dailyRows.length} ngày)
          </h2>
          {report.missingPlanDatesDmy.length > 0 && (
            <span className="rounded-full bg-rose-100 px-3 py-1 text-[11px] font-bold text-rose-800">
              ⚠️ Thiếu tab kế hoạch: {report.missingPlanDatesDmy.join(', ')}
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-bold">
                <th className="px-4 py-2.5">Ngày</th>
                <th className="px-3 py-2.5 text-right">KH Tổng (kg)</th>
                <th className="px-3 py-2.5 text-right">Thực Nhận Tổng</th>
                <th className="px-3 py-2.5 text-right">Đạt Tổng</th>
                <th className="px-3 py-2.5 text-right">Chênh lệch</th>
                <th className="px-3 py-2.5 text-right">KH HĐ / Thực HĐ</th>
                <th className="px-3 py-2.5 text-right">Đạt HĐ</th>
                <th className="px-3 py-2.5 text-right">KH Ngoài / Thực Ngoài</th>
                <th className="px-3 py-2.5 text-right">Đạt Ngoài</th>
                {contractRows.length > 0 && (
                  <th className="px-3 py-2.5 text-right">Đối chiếu File HĐ</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.dailyRows.map((r) => (
                <tr
                  key={r.dateIso}
                  className={r.missingPlanTab ? 'bg-rose-50/40' : 'hover:bg-slate-50'}
                >
                  <td className="px-4 py-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                    {r.dateDmy}
                    {r.missingPlanTab && (
                      <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                        Thiếu tab
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">{formatKgVN(r.planTotalKg)}</td>
                  <td className="px-3 py-2 text-right font-mono font-bold text-teal-900">
                    {formatKgVN(r.actualTotalKg)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${getPctBadgeClass(
                        r.pctTotal
                      )}`}
                    >
                      {formatPctLabel(r.pctTotal)}
                    </span>
                  </td>
                  <td
                    className={`px-3 py-2 text-right font-mono font-semibold ${
                      r.diffTotalKg >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {r.diffTotalKg >= 0 ? '+' : ''}
                    {formatKgVN(r.diffTotalKg)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-700">
                    {formatKgVN(r.planContractKg)} / <b>{formatKgVN(r.actualContractKg)}</b>
                  </td>
                  <td className="px-3 py-2 text-right font-bold text-emerald-700">
                    {formatPctLabel(r.pctContract)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-700">
                    {formatKgVN(r.planOutsideKg)} / <b>{formatKgVN(r.actualOutsideKg)}</b>
                  </td>
                  <td className="px-3 py-2 text-right font-bold text-amber-700">
                    {formatPctLabel(r.pctOutside)}
                  </td>
                  {contractRows.length > 0 && (
                    <td className="px-3 py-2 text-right font-mono text-slate-600">
                      {formatKgVN(r.contractFileReceivedKg)} / {formatKgVN(r.contractFilePlanKg)} (
                      {formatPctLabel(r.contractFilePct)})
                    </td>
                  )}
                </tr>
              ))}
              {report.dailyRows.length > 0 && (
                <tr className="border-t-2 border-teal-600 bg-teal-50/70 font-black text-slate-900">
                  <td className="px-4 py-2.5">TỔNG CỘNG</td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    {formatKgVN(report.totals.planTotalKg)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-teal-900">
                    {formatKgVN(report.totals.actualTotalKg)}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-black ${getPctBadgeClass(
                        report.totals.pctTotal
                      )}`}
                    >
                      {formatPctLabel(report.totals.pctTotal)}
                    </span>
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono ${
                      report.totals.diffTotalKg >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {report.totals.diffTotalKg >= 0 ? '+' : ''}
                    {formatKgVN(report.totals.diffTotalKg)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    {formatKgVN(report.totals.planContractKg)} /{' '}
                    {formatKgVN(report.totals.actualContractKg)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-emerald-800">
                    {formatPctLabel(report.totals.pctContract)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    {formatKgVN(report.totals.planOutsideKg)} /{' '}
                    {formatKgVN(report.totals.actualOutsideKg)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-amber-800">
                    {formatPctLabel(report.totals.pctOutside)}
                  </td>
                  {contractRows.length > 0 && (
                    <td className="px-3 py-2.5 text-right font-mono">
                      {formatKgVN(report.totals.contractFileReceivedKg)} /{' '}
                      {formatKgVN(report.totals.contractFilePlanKg)} (
                      {formatPctLabel(report.totals.contractFilePct)})
                    </td>
                  )}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Chi tiết các chuyến trong ngày (khi xem chế độ 1 Ngày) */}
      {mode === 'day' && report.dayPlanItems.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-100 bg-slate-50 px-5 py-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
              📋 Chi Tiết Lịch Nhận Hàng Trong Ngày ({report.dayPlanItems.length} dòng)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-bold">
                  <th className="px-3 py-2">KCS</th>
                  <th className="px-3 py-2">Nhà Cung Cấp</th>
                  <th className="px-3 py-2">Số HĐ</th>
                  <th className="px-3 py-2">Loại Lúa</th>
                  <th className="px-3 py-2 text-right">Số Lượng (kg)</th>
                  <th className="px-3 py-2">Địa Điểm</th>
                  <th className="px-3 py-2">Ghi Chú</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.dayPlanItems.map((it) => (
                  <tr key={it.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-bold text-slate-900">{it.kcs}</td>
                    <td className="px-3 py-2 text-slate-800">{it.supplier}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                          it.isOutsideContract
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {it.contractNo || '00'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-700">{it.variety}</td>
                    <td className="px-3 py-2 text-right font-mono font-bold">
                      {formatKgVN(it.quantityKg)}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{it.location || '-'}</td>
                    <td className="px-3 py-2 text-slate-500">{it.note || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bảng Theo KCS & Theo Loại Lúa */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-100 bg-slate-50 px-5 py-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
              👷 Kế Hoạch Theo KCS
            </h3>
          </div>
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-bold">
                  <th className="px-4 py-2">KCS</th>
                  <th className="px-3 py-2 text-right">Lô</th>
                  <th className="px-3 py-2 text-right">Trong HĐ</th>
                  <th className="px-3 py-2 text-right">Ngoài HĐ</th>
                  <th className="px-3 py-2 text-right">Tổng KH (kg)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.byKcs.map((k) => (
                  <tr key={k.kcs} className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-bold text-slate-900">{k.kcs}</td>
                    <td className="px-3 py-2 text-right font-mono">{k.tripCount}</td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-700">
                      {formatKgVN(k.planContractKg)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-amber-700">
                      {formatKgVN(k.planOutsideKg)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold">
                      {formatKgVN(k.planTotalKg)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-100 bg-slate-50 px-5 py-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
              🌾 Kế Hoạch vs Thực Nhận Theo Loại Lúa
            </h3>
          </div>
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-bold">
                  <th className="px-4 py-2">Loại Lúa</th>
                  <th className="px-3 py-2 text-right">Kế Hoạch (kg)</th>
                  <th className="px-3 py-2 text-right">Thực Nhận (kg)</th>
                  <th className="px-3 py-2 text-right">Đạt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.byVariety.slice(0, 20).map((v) => (
                  <tr key={v.variety} className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-bold text-slate-900">{v.variety}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatKgVN(v.planKg)}</td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-teal-800">
                      {formatKgVN(v.actualKg)}
                    </td>
                    <td className="px-3 py-2 text-right font-bold text-slate-700">
                      {formatPctLabel(v.pct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Cảnh báo đối chiếu File Hợp Đồng (nếu có) */}
      {report.anomalies.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-amber-200 bg-amber-50/40 shadow-xs">
          <div className="border-b border-amber-200 bg-amber-100/60 px-5 py-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-amber-900">
              ⚠️ Cảnh Báo Đối Chiếu File Hợp Đồng ({report.anomalies.length} điểm lưu ý)
            </h3>
          </div>
          <ul className="divide-y divide-amber-100 px-5 py-2 text-xs text-amber-950 max-h-96 overflow-y-auto">
            {report.anomalies.slice(0, 40).map((a, idx) => (
              <li key={`${a.kind}-${a.rowNumber}-${idx}`} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span
                    className={`mr-2 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      a.kind === 'plan_earlier_than_contract' || a.kind === 'actual_earlier_than_contract'
                        ? 'bg-sky-100 text-sky-800'
                        : a.kind === 'plan_later_than_contract'
                          ? 'bg-orange-100 text-orange-800'
                          : a.kind === 'suspicious_deduct_date' || a.kind === 'plan_for_closed_contract'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-200/70 text-amber-900'
                    }`}
                  >
                    {a.kind === 'plan_earlier_than_contract'
                      ? 'Lịch nhận sớm'
                      : a.kind === 'actual_earlier_than_contract'
                        ? 'Trừ cọc sớm'
                        : a.kind === 'plan_later_than_contract'
                          ? 'Lịch nhận trễ'
                          : a.kind === 'plan_for_closed_contract'
                            ? 'HĐ đã đóng'
                            : a.kind === 'suspicious_deduct_date'
                              ? 'Nghi nhầm ngày'
                              : a.kind === 'unscheduled_actual'
                                ? 'Trống ngày DK'
                                : a.kind === 'zero_plan_with_actual'
                                  ? 'KH=0 có nhận'
                                  : 'Đã giao gộp'}
                  </span>
                  <b>
                    {a.supplier} ({a.contractNo})
                  </b>
                  : {a.message}
                </span>
                <span className="font-mono text-[11px] text-amber-800">
                  {a.status}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Khung Copy Zalo 1-Click */}
      <div className="rounded-3xl border-2 border-indigo-400 bg-gradient-to-br from-indigo-50/70 via-blue-50/40 to-white p-6 shadow-md space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-200/80 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white text-base">
              💬
            </span>
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-indigo-950">
                Nội Dung Báo Cáo Gửi Zalo (1 Click)
              </h2>
              <p className="text-[11px] text-indigo-700">
                Chọn mẫu ngắn gửi Sếp Duy hoặc mẫu đầy đủ Thu Mua + Tiến Độ
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setZaloVariant('short')}
              className={`rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                zaloVariant === 'short'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-indigo-700 border border-indigo-200'
              }`}
            >
              Mẫu ngắn Sếp Duy
            </button>
            <button
              type="button"
              onClick={() => setZaloVariant('detail')}
              className={`rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                zaloVariant === 'detail'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-indigo-700 border border-indigo-200'
              }`}
            >
              Mẫu chi tiết Thu Mua
            </button>
            <button
              type="button"
              onClick={handleCopyZalo}
              className={`rounded-xl px-5 py-2 text-xs font-black shadow-md transition-all flex items-center gap-2 cursor-pointer ${
                copied
                  ? 'bg-emerald-600 text-white ring-2 ring-emerald-400 scale-105'
                  : 'bg-indigo-700 hover:bg-indigo-800 text-white active:scale-95'
              }`}
            >
              <span>{copied ? '✓' : '📋'}</span>
              <span>{copied ? 'Đã Sao Chép!' : 'Sao Chép Zalo'}</span>
            </button>
          </div>
        </div>

        <div
          className="relative rounded-2xl border border-indigo-300 bg-white p-5 text-xs sm:text-sm shadow-inner leading-relaxed select-all"
          dangerouslySetInnerHTML={{ __html: activeZaloHtml }}
        />
      </div>
        </>
      )}

      {/* Modal quản lý các ngày đã nạp vào DB */}
      {showDbModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-2xs"
          onClick={() => setShowDbModal(false)}
        >
          <div
            className="w-full max-w-lg max-h-[80vh] flex flex-col rounded-3xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-4">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  🗄️ Các Ngày Đã Nạp Vào DB ({dbSavedDates.length} ngày)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chỉ những ngày đã bấm Nạp mới được lưu để tổng hợp báo cáo tháng chuẩn xác.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDbModal(false)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-2">
              {dbSavedDates.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  Chưa có ngày nào được nạp vào DB. Hãy chọn ngày và bấm <strong>Nạp Vào DB</strong>.
                </div>
              ) : (
                dbSavedDates.map((dIso) => (
                  <div
                    key={dIso}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setMode('day');
                        setSelectedDateIso(dIso);
                        setShowDbModal(false);
                      }}
                      className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
                    >
                      📅 Ngày {formatIsoToVi(dIso)}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteDateFromDb(dIso)}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      🗑️ Xóa
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
