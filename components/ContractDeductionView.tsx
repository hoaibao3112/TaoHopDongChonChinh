'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { UserRole } from '@/lib/auth';
import { addDaysIso, formatIsoToDmy, getTodayVietnamIso } from '@/lib/clipboard/contractExcelToReport';
import { parseContractWorkbookForDeduction } from '@/lib/contract-deduction/contract-parser';
import { buildReconcileReport, ReconcileReportResult } from '@/lib/contract-deduction/reconcile-check';
import {
  extractRiceIntakeForDate,
  getYesterdayVietnamIso,
} from '@/lib/contract-deduction/rice-extractor';
import { ContractGroup, RiceExtractionResult } from '@/lib/contract-deduction/types';

function formatNumberVi(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '0';
  const sign = n < 0 ? '-' : '';
  return (
    sign +
    Math.round(Math.abs(n))
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  );
}

export default function ContractDeductionView({ userRole }: { userRole?: UserRole | null }) {
  void userRole;

  const todayIso = useMemo(() => getTodayVietnamIso(), []);
  const yesterdayIso = useMemo(() => getYesterdayVietnamIso(), []);
  const twoDaysAgoIso = useMemo(() => addDaysIso(todayIso, -2), [todayIso]);

  const [targetDateIso, setTargetDateIso] = useState<string>(yesterdayIso);

  const [freshBuffer, setFreshBuffer] = useState<ArrayBuffer | null>(null);
  const [freshFileName, setFreshFileName] = useState<string>('');
  const [dryBuffer, setDryBuffer] = useState<ArrayBuffer | null>(null);
  const [dryFileName, setDryFileName] = useState<string>('');
  const [contractBuffer, setContractBuffer] = useState<ArrayBuffer | null>(null);
  const [contractFileName, setContractFileName] = useState<string>('');

  const [riceExtraction, setRiceExtraction] = useState<RiceExtractionResult | null>(null);
  const [contractGroups, setContractGroups] = useState<ContractGroup[]>([]);

  const [filterMode, setFilterMode] = useState<'all' | 'mismatch' | 'need_close' | 'matched'>('all');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const freshInputRef = useRef<HTMLInputElement | null>(null);
  const dryInputRef = useRef<HTMLInputElement | null>(null);
  const contractInputRef = useRef<HTMLInputElement | null>(null);

  const runAnalysis = useCallback(
    (
      nextDate: string,
      fBuf: ArrayBuffer | null,
      dBuf: ArrayBuffer | null,
      cBuf: ArrayBuffer | null
    ) => {
      setErrorMessage(null);
      try {
        const extraction =
          fBuf || dBuf
            ? extractRiceIntakeForDate(fBuf, dBuf, nextDate)
            : null;
        setRiceExtraction(extraction);

        if (cBuf) {
          const parsedContracts = parseContractWorkbookForDeduction(cBuf);
          setContractGroups(parsedContracts.groups);
        } else {
          setContractGroups([]);
        }
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? `Lỗi đọc file Excel: ${err.message}`
            : 'Không thể phân tích các file Excel đã nạp.'
        );
      }
    },
    []
  );

  // Tự nạp sẵn File Hợp Đồng trên server nếu có
  useEffect(() => {
    let active = true;
    fetch(`/api/bao-cao-hop-dong/sample?t=${Date.now()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => {
        if (!active || !buf) return;
        setContractBuffer(buf);
        setContractFileName('HỢP ĐỒNG LÚA NĂM 2026.xlsx (trên server)');
        const parsedContracts = parseContractWorkbookForDeduction(buf);
        setContractGroups(parsedContracts.groups);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, []);

  const handleFileSelected = async (
    kind: 'fresh' | 'dry' | 'contract',
    file: File | undefined
  ) => {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      if (kind === 'fresh') {
        setFreshBuffer(buf);
        setFreshFileName(file.name);
        runAnalysis(targetDateIso, buf, dryBuffer, contractBuffer);
      } else if (kind === 'dry') {
        setDryBuffer(buf);
        setDryFileName(file.name);
        runAnalysis(targetDateIso, freshBuffer, buf, contractBuffer);
      } else {
        setContractBuffer(buf);
        setContractFileName(file.name);
        runAnalysis(targetDateIso, freshBuffer, dryBuffer, buf);
      }
      setStatusMessage(`Đã nạp "${file.name}".`);
    } catch {
      setErrorMessage(`Không đọc được file "${file.name}". Vui lòng kiểm tra lại.`);
    }
  };

  const handleDateChange = (nextDate: string) => {
    if (!nextDate) return;
    setTargetDateIso(nextDate);
    runAnalysis(nextDate, freshBuffer, dryBuffer, contractBuffer);
  };

  const reconcileReport: ReconcileReportResult | null = useMemo(() => {
    if (!riceExtraction && contractGroups.length === 0) return null;
    const emptyRice: RiceExtractionResult = riceExtraction ?? {
      targetDateIso,
      contractSlips: [],
      outsideOrNoContractSlips: [],
      availableDates: [],
      freshRowsTotal: 0,
      dryRowsTotal: 0,
      warnings: [],
    };
    return buildReconcileReport(emptyRice, contractGroups);
  }, [riceExtraction, contractGroups, targetDateIso]);

  const filteredItems = useMemo(() => {
    if (!reconcileReport) return [];
    if (filterMode === 'all') return reconcileReport.items;
    if (filterMode === 'mismatch') {
      return reconcileReport.items.filter(
        (i) => i.overallStatus === 'mismatch' || i.overallStatus === 'missing_contract'
      );
    }
    if (filterMode === 'need_close') {
      return reconcileReport.items.filter((i) => i.needsCloseStatus);
    }
    return reconcileReport.items.filter((i) => i.overallStatus === 'matched');
  }, [reconcileReport, filterMode]);

  const handleCopyErrors = async () => {
    if (!reconcileReport) return;
    const lines: string[] = [];
    lines.push(`KIỂM TRA ĐỐI CHIẾU TRỪ HỢP ĐỒNG NGÀY ${formatIsoToDmy(targetDateIso)}`);

    const bad = reconcileReport.items.filter(
      (i) => i.overallStatus === 'mismatch' || i.overallStatus === 'missing_contract'
    );
    if (bad.length > 0) {
      lines.push(`\n❌ CHƯA TRỪ / SAI HỢP ĐỒNG / LỆCH NGÀY ${formatIsoToDmy(targetDateIso)} (${bad.length} HĐ):`);
      bad.forEach((i, idx) => {
        const problems = [
          !i.contractMatched ? i.contractNote : '',
          !i.kgMatched ? i.kgNote : '',
          !i.vehicleMatched ? i.vehicleNote : '',
          !i.depositMatched ? i.depositNote : '',
        ]
          .filter(Boolean)
          .join(' | ');
        const matchedLabel =
          i.matchedGroups.length > 1
            ? i.matchedGroups
                .map((g) => `HĐ ${g.contractNo}, ký ${formatIsoToDmy(g.signDateIso)}`)
                .join(' + ')
            : i.matchedGroup
              ? `HĐ ${i.matchedGroup.contractNo}, ký ${formatIsoToDmy(i.matchedSignDateIso)}`
              : `HĐ ${i.contractNo}`;
        lines.push(`${idx + 1}. ${i.supplier} (${matchedLabel}): ${problems}`);
      });
    }

    if (reconcileReport.unmatchedContractDeductions.length > 0) {
      lines.push(
        `\n🔎 FILE HĐ CÓ TRỪ NGÀY ${formatIsoToDmy(targetDateIso)} NHƯNG KHÔNG THẤY TRONG FILE LÚA (${reconcileReport.unmatchedContractDeductions.length} HĐ):`
      );
      reconcileReport.unmatchedContractDeductions.forEach((u, idx) => {
        lines.push(
          `${idx + 1}. ${u.supplier} (HĐ ${u.contractNo}, ký ${u.signDateIso ? formatIsoToDmy(u.signDateIso) : 'chưa rõ'}): ${u.reason}`
        );
      });
    }

    if (reconcileReport.closeAlerts.length > 0) {
      lines.push(`\n⚠️ CẦN ĐỔI TRẠNG THÁI SANG HẾT HĐ (${reconcileReport.closeAlerts.length} HĐ):`);
      reconcileReport.closeAlerts.forEach((a, idx) => {
        lines.push(
          `${idx + 1}. ${a.supplier} (HĐ ${a.contractNo}${a.signDateIso ? `, ký ${formatIsoToDmy(a.signDateIso)}` : ''}) — Cọc đã trừ ${formatNumberVi(a.deductedDeposit)}/${formatNumberVi(a.totalDeposit)} đ, Nhận ${formatNumberVi(a.receivedKg)}/${formatNumberVi(a.totalContractKg)} kg`
        );
      });
    }

    if (
      bad.length === 0 &&
      reconcileReport.unmatchedContractDeductions.length === 0 &&
      reconcileReport.closeAlerts.length === 0
    ) {
      lines.push('\n✅ Tất cả hợp đồng phát sinh trong ngày đã trừ khớp Lượng, Phương tiện, Tiền cọc và đúng trạng thái.');
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setErrorMessage('Không thể copy tự động, vui lòng thử lại.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Nạp 3 file */}
      <div className="rounded-3xl bg-gradient-to-r from-emerald-800 via-emerald-700 to-teal-700 p-5 text-white shadow-sm space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-lg sm:text-xl font-black">
              Kiểm Tra Đối Chiếu Trừ Hợp Đồng (Chỉ Kiểm Tra — Không Sửa File)
            </h1>
            <p className="text-xs text-emerald-100 mt-0.5">
              Bỏ File Lúa Tươi, File Lúa Khô và File Hợp Đồng vào để kiểm tra xem bạn đã trừ đúng Lượng, Phương tiện, Tiền cọc chưa và nhắc đổi trạng thái sang HẾT HĐ khi trừ xong cọc.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleDateChange(twoDaysAgoIso)}
              className={`rounded-xl px-3 py-2 text-xs font-bold cursor-pointer ${
                targetDateIso === twoDaysAgoIso
                  ? 'bg-white text-emerald-900'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              Hôm kia ({formatIsoToDmy(twoDaysAgoIso).slice(0, 5)})
            </button>
            <button
              type="button"
              onClick={() => handleDateChange(yesterdayIso)}
              className={`rounded-xl px-3 py-2 text-xs font-bold cursor-pointer ${
                targetDateIso === yesterdayIso
                  ? 'bg-white text-emerald-900'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              Hôm qua ({formatIsoToDmy(yesterdayIso).slice(0, 5)})
            </button>
            <button
              type="button"
              onClick={() => handleDateChange(todayIso)}
              className={`rounded-xl px-3 py-2 text-xs font-bold cursor-pointer ${
                targetDateIso === todayIso
                  ? 'bg-white text-emerald-900'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              Hôm nay
            </button>
            <input
              type="date"
              value={targetDateIso}
              onChange={(e) => handleDateChange(e.target.value)}
              className="rounded-xl bg-white px-3 py-2 text-xs font-black text-slate-900"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            ref={freshInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleFileSelected('fresh', f);
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => freshInputRef.current?.click()}
            className="rounded-2xl border border-white/25 bg-white/10 p-3 text-left hover:bg-white/20 cursor-pointer"
          >
            <div className="text-xs font-black">🌾 1. Chọn File Lúa Tươi (.xlsx)</div>
            <div className="text-[11px] text-emerald-100 truncate mt-0.5">
              {freshFileName || 'Chưa chọn file'}
            </div>
          </button>

          <input
            ref={dryInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleFileSelected('dry', f);
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => dryInputRef.current?.click()}
            className="rounded-2xl border border-white/25 bg-white/10 p-3 text-left hover:bg-white/20 cursor-pointer"
          >
            <div className="text-xs font-black">☀️ 2. Chọn File Lúa Khô (.xlsx)</div>
            <div className="text-[11px] text-emerald-100 truncate mt-0.5">
              {dryFileName || 'Chưa chọn file'}
            </div>
          </button>

          <input
            ref={contractInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleFileSelected('contract', f);
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => contractInputRef.current?.click()}
            className="rounded-2xl border border-white/25 bg-white/10 p-3 text-left hover:bg-white/20 cursor-pointer"
          >
            <div className="text-xs font-black">📑 3. Chọn File Hợp Đồng (.xlsx)</div>
            <div className="text-[11px] text-emerald-100 truncate mt-0.5">
              {contractFileName || 'Chưa chọn file'}
            </div>
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
          {errorMessage}
        </div>
      )}
      {statusMessage && !errorMessage && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900">
          {statusMessage}
        </div>
      )}

      {reconcileReport && (
        <>
          {/* 4 Thẻ tổng quan */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
              <div className="text-[11px] font-bold text-slate-500">
                File Lúa ngày {formatIsoToDmy(targetDateIso)}
              </div>
              <div className="text-lg font-black text-slate-900 mt-0.5">
                {formatNumberVi(reconcileReport.summary.totalRiceKg)} kg
              </div>
              <div className="text-[11px] font-semibold text-slate-600">
                Trừ cọc: {formatNumberVi(reconcileReport.summary.totalRiceDeposit)} đ
              </div>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 shadow-2xs">
              <div className="text-[11px] font-bold text-emerald-700">Đã trừ khớp đủ</div>
              <div className="text-lg font-black text-emerald-900 mt-0.5">
                {reconcileReport.summary.matchedCount} / {reconcileReport.summary.totalItems} HĐ
              </div>
              <div className="text-[11px] font-semibold text-emerald-800">
                Đúng Lượng, PT &amp; Tiền cọc
              </div>
            </div>

            <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5 shadow-2xs">
              <div className="text-[11px] font-bold text-rose-700">Chưa trừ / Bị lệch</div>
              <div className="text-lg font-black text-rose-900 mt-0.5">
                {reconcileReport.summary.mismatchCount} HĐ
              </div>
              <div className="text-[11px] font-semibold text-rose-800">
                Chưa trừ ngày {formatIsoToDmy(targetDateIso).slice(0, 5)} hoặc sai HĐ / Lượng / PT / Cọc
              </div>
            </div>

            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3.5 shadow-2xs">
              <div className="text-[11px] font-bold text-amber-800">
                Đang nhận → Cần đổi HẾT HĐ
              </div>
              <div className="text-lg font-black text-amber-950 mt-0.5">
                {reconcileReport.closeAlerts.length} HĐ
              </div>
              <div className="text-[11px] font-semibold text-amber-900">
                Đã trừ xong tiền cọc / đủ lượng
              </div>
            </div>
          </div>

          {/* Cảnh báo toàn file: HĐ đang nhận đã trừ hết cọc/lượng -> cần đổi sang HẾT HĐ */}
          {reconcileReport.closeAlerts.length > 0 && (
            <div className="rounded-3xl border border-amber-300 bg-amber-50/80 p-4 space-y-2.5">
              <div className="text-sm font-black text-amber-950">
                ⚠️ Phát hiện {reconcileReport.closeAlerts.length} hợp đồng đang ghi MỚI / ĐANG NHẬN nhưng đã trừ xong tiền cọc (hoặc đủ lượng) — Cần đổi trạng thái sang &quot;HẾT HĐ&quot;:
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {reconcileReport.closeAlerts.map((alert) => (
                  <div
                    key={alert.groupId}
                    className="rounded-2xl border border-amber-200 bg-white px-3.5 py-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-slate-900">
                        {alert.supplier} — HĐ {alert.contractNo}
                        {alert.signDateIso ? ` (ký ${formatIsoToDmy(alert.signDateIso)})` : ''}
                      </span>
                      <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-900">
                        Đang ghi: {alert.currentStatuses.join(', ')}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-700 flex flex-wrap gap-x-3">
                      <span>
                        Tiền cọc đã trừ:{' '}
                        <strong className="text-emerald-800">
                          {formatNumberVi(alert.deductedDeposit)} / {formatNumberVi(alert.totalDeposit)} đ
                        </strong>
                      </span>
                      <span>
                        Lượng đã nhận:{' '}
                        <strong className="text-slate-900">
                          {formatNumberVi(alert.receivedKg)} / {formatNumberVi(alert.totalContractKg)} kg
                        </strong>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Cảnh báo chiều ngược: File HĐ có ghi ngày trừ hôm qua nhưng không thấy trong File Lúa */}
          {reconcileReport.unmatchedContractDeductions.length > 0 && (
            <div className="rounded-3xl border border-rose-300 bg-rose-50/80 p-4 space-y-2.5">
              <div className="text-sm font-black text-rose-950">
                🔎 Phát hiện {reconcileReport.unmatchedContractDeductions.length} hợp đồng trên File HĐ CÓ TRỪ ngày {formatIsoToDmy(targetDateIso)} nhưng không khớp với chuyến nào trong File Lúa:
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {reconcileReport.unmatchedContractDeductions.map((u) => (
                  <div
                    key={u.groupId}
                    className="rounded-2xl border border-rose-200 bg-white px-3.5 py-2.5 text-xs space-y-1"
                  >
                    <div className="font-black text-slate-900">
                      {u.supplier} — HĐ {u.contractNo}{' '}
                      <span className="text-rose-700">
                        (Ngày ký: {u.signDateIso ? formatIsoToDmy(u.signDateIso) : 'chưa rõ'})
                      </span>
                    </div>
                    <div className="text-[11px] text-rose-800 font-semibold">{u.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bảng đối chiếu chi tiết theo ngày */}
          <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    filterMode === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Tất cả ({reconcileReport.items.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('mismatch')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    filterMode === 'mismatch'
                      ? 'bg-rose-700 text-white'
                      : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
                  }`}
                >
                  ❌ Chưa trừ / Lệch ({reconcileReport.summary.mismatchCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('need_close')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    filterMode === 'need_close'
                      ? 'bg-amber-600 text-white'
                      : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                  }`}
                >
                  ⚠️ Cần đổi HẾT HĐ ({reconcileReport.summary.needCloseCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('matched')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    filterMode === 'matched'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  }`}
                >
                  ✅ Đã khớp đủ ({reconcileReport.summary.matchedCount})
                </button>
              </div>

              <button
                type="button"
                onClick={handleCopyErrors}
                className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-black text-white hover:bg-slate-800 cursor-pointer"
              >
                {copied ? '✅ Đã Copy!' : '📋 Copy kết quả kiểm tra'}
              </button>
            </div>

            {filteredItems.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-8 text-center text-xs font-semibold text-slate-500">
                {riceExtraction
                  ? `Không có chuyến hợp đồng nào trong ngày ${formatIsoToDmy(targetDateIso)} khớp bộ lọc hiện tại.`
                  : 'Vui lòng chọn File Lúa Tươi hoặc File Lúa Khô để bắt đầu đối chiếu.'}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-emerald-800 text-[11px] font-black uppercase text-white">
                    <tr>
                      <th className="px-3 py-2.5">Hợp đồng (NCC / Số HĐ / Ngày ký)</th>
                      <th className="px-3 py-2.5">File Lúa (Ngày {formatIsoToDmy(targetDateIso).slice(0, 5)})</th>
                      <th className="px-3 py-2.5">File Hợp Đồng (Ngày {formatIsoToDmy(targetDateIso).slice(0, 5)})</th>
                      <th className="px-3 py-2.5">Kiểm tra HĐ / Lượng / PT / Cọc</th>
                      <th className="px-3 py-2.5">Trạng thái HĐ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredItems.map((item) => (
                      <tr
                        key={item.id}
                        className={
                          item.overallStatus === 'mismatch' ||
                          item.overallStatus === 'missing_contract'
                            ? 'bg-rose-50/50'
                            : item.overallStatus === 'need_close'
                              ? 'bg-amber-50/50'
                              : ''
                        }
                      >
                        <td className="px-3 py-2.5 align-top space-y-0.5">
                          <div className="font-black text-slate-900">{item.supplier}</div>
                          <div className="text-[11px] text-slate-600">
                            File Lúa ghi: <strong>HĐ {item.contractNo || '—'}</strong> ·{' '}
                            {item.source === 'fresh' ? 'Lúa tươi' : 'Lúa khô'}{' '}
                            {item.riceVariety ? `(${item.riceVariety})` : ''}
                          </div>
                          {item.matchedGroups.length > 1 ? (
                            <div
                              className={`space-y-0.5 text-[11px] font-bold ${
                                item.contractMatched ? 'text-emerald-800' : 'text-rose-700'
                              }`}
                            >
                              {item.matchedGroups.map((g) => (
                                <div key={g.groupId}>
                                  Đối chiếu HĐ: <strong>{g.contractNo}</strong> · Ngày ký:{' '}
                                  <strong>{g.signDateIso ? formatIsoToDmy(g.signDateIso) : 'Chưa rõ'}</strong>
                                </div>
                              ))}
                            </div>
                          ) : item.matchedGroup ? (
                            <div
                              className={`text-[11px] font-bold ${
                                item.contractMatched ? 'text-emerald-800' : 'text-rose-700'
                              }`}
                            >
                              Đối chiếu HĐ: <strong>{item.matchedGroup.contractNo}</strong> · Ngày ký:{' '}
                              <strong>
                                {item.matchedSignDateIso
                                  ? formatIsoToDmy(item.matchedSignDateIso)
                                  : 'Chưa rõ'}
                              </strong>
                            </div>
                          ) : null}
                        </td>

                        <td className="px-3 py-2.5 align-top space-y-0.5">
                          <div>
                            Lượng:{' '}
                            <strong className="text-rose-700">
                              {formatNumberVi(item.riceKg)} kg
                            </strong>{' '}
                            ({item.riceSlipsCount} chuyến)
                          </div>
                          <div>
                            Cọc: <strong>{formatNumberVi(item.riceDeposit)} đ</strong>
                          </div>
                          <div className="text-[11px] text-slate-600">
                            PT: {item.riceVehicles.join(', ') || '—'}
                          </div>
                        </td>

                        <td className="px-3 py-2.5 align-top space-y-0.5">
                          {item.matchedGroup ? (
                            <>
                              <div>
                                Trừ ngày {formatIsoToDmy(targetDateIso).slice(0, 5)}:{' '}
                                <strong className={item.kgMatched ? 'text-emerald-800' : 'text-rose-700'}>
                                  {formatNumberVi(item.contractDateKg)} kg
                                </strong>
                                {item.contractDateDeposit > 0 && (
                                  <span className="text-slate-700">
                                    {' '}
                                    · Cọc: <strong>{formatNumberVi(item.contractDateDeposit)} đ</strong>
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Lũy kế HĐ: {formatNumberVi(item.contractTotalReceivedKg)}/{formatNumberVi(item.contractTotalKg)} kg · Cọc:{' '}
                                {formatNumberVi(item.contractTotalDeductedDeposit)} /{' '}
                                {formatNumberVi(item.contractTotalDeposit)} đ
                              </div>
                              <div className="text-[11px] text-slate-600">
                                PT ngày {formatIsoToDmy(targetDateIso).slice(0, 5)} trên HĐ: {item.contractDateVehicles || '—'}
                              </div>
                              {item.contractBreakdowns.length > 1 && (
                                <div className="mt-1 space-y-0.5 border-t border-slate-200 pt-1 text-[10.5px] text-slate-600">
                                  {item.contractBreakdowns.map((b) => (
                                    <div key={b.groupId}>
                                      • <strong>{b.contractNo}</strong>:{' '}
                                      {b.dateKg > 0 || b.dateDeposit > 0 ? (
                                        <span className="text-emerald-800 font-semibold">
                                          trừ {formatNumberVi(b.dateKg)} kg · {formatNumberVi(b.dateDeposit)} đ
                                        </span>
                                      ) : (
                                        <span className="text-rose-700 font-semibold">ngày này chưa trừ (0 kg)</span>
                                      )}{' '}
                                      <span className="text-slate-400">
                                        ({formatNumberVi(b.totalReceivedKg)}/{formatNumberVi(b.totalContractKg)} kg)
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="font-bold text-rose-700">
                              Không tìm thấy HĐ
                            </span>
                          )}
                        </td>

                        <td className="px-3 py-2.5 align-top space-y-1 text-[11px]">
                          <div className={item.contractMatched ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-bold'}>
                            {item.contractMatched ? '✅' : '❌'} {item.contractNote}
                          </div>
                          <div className={item.kgMatched ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-bold'}>
                            {item.kgMatched ? '✅' : '❌'} {item.kgNote}
                          </div>
                          <div className={item.vehicleMatched ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-bold'}>
                            {item.vehicleMatched ? '✅' : '❌'} {item.vehicleNote}
                          </div>
                          <div className={item.depositMatched ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-bold'}>
                            {item.depositMatched ? '✅' : '❌'} {item.depositNote}
                          </div>
                        </td>

                        <td className="px-3 py-2.5 align-top">
                          {item.needsCloseStatus ? (
                            <span className="inline-block rounded-lg border border-amber-300 bg-amber-100 px-2 py-1 text-[11px] font-black text-amber-950">
                              ⚠️ {item.statusNote}
                            </span>
                          ) : item.matchedGroup?.isFullyClosed ? (
                            <span className="inline-block rounded-lg bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-800">
                              ✅ Đã HẾT HĐ
                            </span>
                          ) : (
                            <span className="inline-block rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700">
                              {item.statusNote}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
