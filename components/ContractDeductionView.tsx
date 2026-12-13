'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { UserRole } from '@/lib/auth';
import {
  addDaysIso,
  formatIsoToDmy,
  generateContractReportFromExcelBuffer,
  GeneratedContractExcelReport,
  getTodayVietnamIso,
} from '@/lib/clipboard/contractExcelToReport';
import {
  LocalContractBackupEntry,
  listLocalContractBackups,
  saveLocalContractBackup,
} from '@/lib/contract-deduction/client-backup';
import { parseContractWorkbookForDeduction } from '@/lib/contract-deduction/contract-parser';
import { applyContractDeductionPatchesToWorkbook } from '@/lib/contract-deduction/excel-patcher';
import {
  buildDeductionProposals,
  buildDuplicateCheck,
  buildPatchInstructionsFromProposals,
  buildRowStatesForProposal,
} from '@/lib/contract-deduction/matcher';
import {
  classifyVehicle,
  extractRiceIntakeForDate,
  getYesterdayVietnamIso,
} from '@/lib/contract-deduction/rice-extractor';
import {
  computeHighestRiskLevel,
  evaluateProposalRiskFlags,
} from '@/lib/contract-deduction/risk-checks';
import { buildSlipFingerprintMap } from '@/lib/contract-deduction/slip-fingerprint';
import {
  ContractBackupMetadata,
  ContractGroup,
  DeductionProposal,
  RiceExtractionResult,
  RiceSlipCandidate,
} from '@/lib/contract-deduction/types';
import {
  measurePatchedDateTotals,
  reconcileDayTotals,
  verifyPatchedWorkbook,
  VerifyPatchedError,
} from '@/lib/contract-deduction/verify-patched';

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

function formatBytesVi(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function formatIsoTimestampVn(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour12: false,
  });
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

type ManualSlipForm = {
  nhaCungCap: string;
  soHd: string;
  loai: 'TUOI' | 'KHO';
  phuongTien: string;
  loaiLua: string;
  soLuongKg: string;
  truCoc: string;
  ghiChu: string;
};

const EMPTY_MANUAL_FORM: ManualSlipForm = {
  nhaCungCap: '',
  soHd: '',
  loai: 'TUOI',
  phuongTien: '',
  loaiLua: '',
  soLuongKg: '',
  truCoc: '',
  ghiChu: '',
};

const MANUAL_INPUT_CLASS =
  'rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-400';

function parseManualNumber(raw: string): number {
  const n = Number(raw.replace(/[^\d-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

interface LedgerEntryView {
  id: string;
  slip_key: string;
  source: string;
  supplier: string;
  contract_no: string;
  matched_group_name: string;
  kg: number;
  deposit: number;
  committed_by: string;
  committed_at: string;
}

function buildManualProposals(
  slips: RiceSlipCandidate[],
  groups: ContractGroup[],
  dateIso: string,
  ledgerKeys?: Set<string>
): DeductionProposal[] {
  return slips.map((slip) => {
    const [built] = buildDeductionProposals([slip], groups, dateIso, ledgerKeys);
    return { ...built, id: slip.id };
  });
}

export default function ContractDeductionView({ userRole }: { userRole?: UserRole | null }) {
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
  const [contractSheetName, setContractSheetName] = useState<string>('CHI TIẾT HĐ 2026');

  const [riceExtraction, setRiceExtraction] = useState<RiceExtractionResult | null>(null);
  const [contractGroups, setContractGroups] = useState<ContractGroup[]>([]);
  const [proposals, setProposals] = useState<DeductionProposal[]>([]);

  const [onlyEarlyFilter, setOnlyEarlyFilter] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'done' | 'attention'>('all');
  const [showOutsideTrips, setShowOutsideTrips] = useState<boolean>(false);

  const [manualSlips, setManualSlips] = useState<RiceSlipCandidate[]>([]);
  const manualSlipsRef = useRef<RiceSlipCandidate[]>([]);
  const [manualForm, setManualForm] = useState<ManualSlipForm>(EMPTY_MANUAL_FORM);

  const [serverBackups, setServerBackups] = useState<ContractBackupMetadata[]>([]);
  const [localBackups, setLocalBackups] = useState<LocalContractBackupEntry[]>([]);
  const [backupStatusText, setBackupStatusText] = useState<string>('');
  const [isBackingUp, setIsBackingUp] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const [previewReport, setPreviewReport] = useState<GeneratedContractExcelReport | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntryView[]>([]);
  const [ledgerKeys, setLedgerKeys] = useState<Set<string>>(() => new Set());
  const ledgerKeysRef = useRef<Set<string>>(new Set());
  const [ledgerLoadError, setLedgerLoadError] = useState<string | null>(null);
  const [isLoadingLedger, setIsLoadingLedger] = useState<boolean>(false);
  const [revertingLedgerId, setRevertingLedgerId] = useState<string | null>(null);
  const [showLedgerSection, setShowLedgerSection] = useState<boolean>(true);

  const [showExportConfirmModal, setShowExportConfirmModal] = useState<boolean>(false);
  const [dangerConfirmed, setDangerConfirmed] = useState<boolean>(false);
  const [ledgerErrorConfirmed, setLedgerErrorConfirmed] = useState<boolean>(false);
  const [reconcileMismatchConfirmed, setReconcileMismatchConfirmed] = useState<boolean>(false);
  const [verifyErrors, setVerifyErrors] = useState<VerifyPatchedError[]>([]);

  const freshInputRef = useRef<HTMLInputElement | null>(null);
  const dryInputRef = useRef<HTMLInputElement | null>(null);
  const contractInputRef = useRef<HTMLInputElement | null>(null);

  const refreshBackups = useCallback(async () => {
    try {
      const [localList, serverRes] = await Promise.all([
        listLocalContractBackups(),
        fetch('/api/contract-deduction/backups', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      setLocalBackups(localList);
      if (serverRes?.backups && Array.isArray(serverRes.backups)) {
        setServerBackups(serverRes.backups);
      }
    } catch {
      // ignore backup fetch errors
    }
  }, []);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      if (active) {
        void refreshBackups();
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [refreshBackups]);

  const recomputeMatching = useCallback(
    (
      nextFreshBuf: ArrayBuffer | null,
      nextDryBuf: ArrayBuffer | null,
      nextContractGroups: ContractGroup[],
      nextDateIso: string,
      overrideLedgerKeys?: Set<string>
    ) => {
      setPreviewReport(null);
      setVerifyErrors([]);
      const activeLedger = overrideLedgerKeys ?? ledgerKeysRef.current;
      const extracted =
        nextFreshBuf || nextDryBuf
          ? extractRiceIntakeForDate(nextFreshBuf, nextDryBuf, nextDateIso)
          : null;
      setRiceExtraction(extracted);

      if (nextContractGroups.length === 0) {
        setProposals([]);
        return;
      }
      const built = buildDeductionProposals(
        extracted ? extracted.contractSlips : [],
        nextContractGroups,
        nextDateIso,
        activeLedger
      );
      const manual = buildManualProposals(
        manualSlipsRef.current.filter((s) => s.ngayCanIso === nextDateIso),
        nextContractGroups,
        nextDateIso,
        activeLedger
      );
      setProposals([...built, ...manual]);
    },
    []
  );

  const fetchLedgerForDate = useCallback(
    async (
      dateIso: string,
      currentFreshBuf: ArrayBuffer | null,
      currentDryBuf: ArrayBuffer | null,
      currentGroups: ContractGroup[]
    ) => {
      setIsLoadingLedger(true);
      setLedgerErrorConfirmed(false);
      try {
        const res = await fetch(
          `/api/contract-deduction/ledger?date=${encodeURIComponent(dateIso)}`,
          { cache: 'no-store' }
        );
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          throw new Error(
            data?.error || 'Không thể đọc sổ phiếu đã trừ từ máy chủ.'
          );
        }
        const entries: LedgerEntryView[] = Array.isArray(data.entries)
          ? data.entries
          : [];
        const keys = new Set<string>(
          Array.isArray(data.slipKeys)
            ? data.slipKeys
            : entries.map((e) => e.slip_key)
        );
        ledgerKeysRef.current = keys;
        setLedgerEntries(entries);
        setLedgerKeys(keys);
        setLedgerLoadError(null);
        if (currentGroups.length > 0) {
          recomputeMatching(
            currentFreshBuf,
            currentDryBuf,
            currentGroups,
            dateIso,
            keys
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể kết nối sổ phiếu đã trừ.';
        setLedgerLoadError(msg);
      } finally {
        setIsLoadingLedger(false);
      }
    },
    [recomputeMatching]
  );

  useEffect(() => {
    void fetchLedgerForDate(targetDateIso, freshBuffer, dryBuffer, contractGroups);
    // Chỉ chạy khi targetDateIso thay đổi hoặc mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetDateIso]);

  const handleRevertLedgerEntry = async (entry: LedgerEntryView) => {
    if (userRole !== 'admin') return;
    setRevertingLedgerId(entry.id);
    setErrorMessage(null);
    try {
      const res = await fetch(
        `/api/contract-deduction/ledger?id=${encodeURIComponent(entry.id)}`,
        { method: 'DELETE' }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Không thể gỡ phiếu khỏi sổ');
      }
      setStatusMessage(
        `Đã gỡ phiếu "${entry.supplier} (HĐ ${entry.contract_no})" khỏi sổ ngày ${formatIsoToDmy(targetDateIso)}.`
      );
      await fetchLedgerForDate(targetDateIso, freshBuffer, dryBuffer, contractGroups);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Lỗi khi gỡ phiếu khỏi sổ'
      );
    } finally {
      setRevertingLedgerId(null);
    }
  };

  const readBrowserExcelFile = async (file: File): Promise<ArrayBuffer> => {
    try {
      return await file.arrayBuffer();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Không đọc được file "${file.name}" (thường do Excel chưa lưu xong hoặc đang khóa file — hãy bấm Ctrl + S trong Excel rồi chọn lại). Chi tiết: ${msg}`
      );
    }
  };

  const handleUploadFreshFile = async (file: File | undefined) => {
    if (!file) return;
    setErrorMessage(null);
    try {
      const buf = await readBrowserExcelFile(file);
      setFreshBuffer(buf);
      setFreshFileName(file.name);
      recomputeMatching(buf, dryBuffer, contractGroups, targetDateIso);
      setStatusMessage(`Đã nạp File Lúa Tươi: ${file.name}`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Lỗi đọc File Lúa Tươi');
    }
  };

  const handleUploadDryFile = async (file: File | undefined) => {
    if (!file) return;
    setErrorMessage(null);
    try {
      const buf = await readBrowserExcelFile(file);
      setDryBuffer(buf);
      setDryFileName(file.name);
      recomputeMatching(freshBuffer, buf, contractGroups, targetDateIso);
      setStatusMessage(`Đã nạp File Lúa Khô: ${file.name}`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Lỗi đọc File Lúa Khô');
    }
  };

  const applyContractBufferAndBackup = async (
    buf: ArrayBuffer,
    fileName: string,
    shouldSaveBackup: boolean
  ) => {
    const parsed = parseContractWorkbookForDeduction(buf);
    if (!parsed.sheetName || parsed.groups.length === 0) {
      throw new Error(
        `File "${fileName}" không chứa dữ liệu hợp đồng hợp lệ trong sheet CHI TIẾT HĐ 2026.`
      );
    }

    setContractBuffer(buf);
    setContractFileName(fileName);
    setContractSheetName(parsed.sheetName);
    setContractGroups(parsed.groups);
    recomputeMatching(freshBuffer, dryBuffer, parsed.groups, targetDateIso);

    if (shouldSaveBackup) {
      setIsBackingUp(true);
      setBackupStatusText('Đang sao lưu bản gốc lên Server & Trình duyệt...');
      try {
        const localSaved = await saveLocalContractBackup({
          fileName,
          sourceNote: `Bản gốc trước khi trừ ngày ${formatIsoToDmy(targetDateIso)}`,
          buffer: buf,
        });
        setLocalBackups(localSaved);

        const fd = new FormData();
        fd.append('file', new Blob([buf]), fileName);
        fd.append(
          'sourceNote',
          `Bản gốc trước khi trừ ngày ${formatIsoToDmy(targetDateIso)}`
        );
        const res = await fetch('/api/contract-deduction/backups', {
          method: 'POST',
          body: fd,
        });
        if (res.ok) {
          const data = (await res.json()) as { backups?: ContractBackupMetadata[] };
          if (data.backups) setServerBackups(data.backups);
          setBackupStatusText(
            `Đã sao lưu an toàn bản gốc "${fileName}" lên cả Server & Trình duyệt.`
          );
        } else {
          setBackupStatusText(
            `Đã sao lưu "${fileName}" trong trình duyệt (Server chưa lưu được — kiểm tra kết nối/dung lượng).`
          );
        }
      } catch {
        setBackupStatusText(
          `Đã lưu dự phòng "${fileName}" trong trình duyệt (IndexedDB).`
        );
      } finally {
        setIsBackingUp(false);
      }
    }
  };

  const handleUploadContractFile = async (file: File | undefined) => {
    if (!file) return;
    setErrorMessage(null);
    try {
      const buf = await readBrowserExcelFile(file);
      await applyContractBufferAndBackup(buf, file.name, true);
      setStatusMessage(
        `Đã nạp File Hợp Đồng "${file.name}" và tự động lưu bản gốc dự phòng.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Lỗi đọc File Hợp Đồng');
    }
  };

  const handleChangeTargetDate = (nextIso: string) => {
    setTargetDateIso(nextIso);
    recomputeMatching(freshBuffer, dryBuffer, contractGroups, nextIso);
  };

  const handleRestoreFromServerBackup = async (backup: ContractBackupMetadata) => {
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/contract-deduction/backups/${backup.id}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('Không tải được bản sao lưu từ Server');
      const buf = await res.arrayBuffer();
      await applyContractBufferAndBackup(buf, backup.fileName, false);
      setBackupStatusText(
        `Đang dùng lại bản gốc từ Server: ${backup.fileName} (${formatIsoTimestampVn(
          backup.createdAt
        )})`
      );
      setStatusMessage(`Đã nạp lại bản gốc "${backup.fileName}" từ Server.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Lỗi khôi phục bản sao lưu');
    }
  };

  const handleRestoreFromLocalBackup = async (entry: LocalContractBackupEntry) => {
    setErrorMessage(null);
    try {
      await applyContractBufferAndBackup(entry.buffer, entry.fileName, false);
      setBackupStatusText(
        `Đang dùng lại bản gốc trong trình duyệt: ${entry.fileName} (${formatIsoTimestampVn(
          entry.savedAt
        )})`
      );
      setStatusMessage(`Đã nạp lại bản gốc "${entry.fileName}" từ trình duyệt.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Lỗi đọc bản sao lưu nội bộ');
    }
  };

  const persistManualSlips = (next: RiceSlipCandidate[]) => {
    manualSlipsRef.current = next;
    setManualSlips(next);
  };

  const updateManualField = (
    key: Exclude<keyof ManualSlipForm, 'loai'>,
    value: string
  ) => {
    setManualForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleAddManualSlip = () => {
    setErrorMessage(null);
    if (contractGroups.length === 0) {
      setErrorMessage('Vui lòng nạp File Hợp Đồng trước khi nhập tay.');
      return;
    }
    const supplier = manualForm.nhaCungCap.trim();
    const kg = parseManualNumber(manualForm.soLuongKg);
    const dep = parseManualNumber(manualForm.truCoc);
    if (!supplier) {
      setErrorMessage('Vui lòng nhập tên nhà cung cấp.');
      return;
    }
    if (kg <= 0 && dep <= 0) {
      setErrorMessage('Vui lòng nhập số kg hoặc tiền trừ cọc.');
      return;
    }
    const isDry = manualForm.loai === 'KHO';
    const slip: RiceSlipCandidate = {
      id: `manual-${Date.now()}`,
      source: isDry ? 'dry' : 'fresh',
      rowNumber: 0,
      soHd: manualForm.soHd.trim(),
      ngayCanIso: targetDateIso,
      ngayCanDmy: formatIsoToDmy(targetDateIso),
      nhanVienThuMua: '',
      nhaCungCap: supplier,
      phuongTien: manualForm.phuongTien.trim(),
      phuongTienLoai: classifyVehicle(manualForm.phuongTien),
      loaiLua: manualForm.loaiLua.trim() || (isDry ? 'Lúa khô' : 'Lúa tươi'),
      soLuongKg: kg,
      truCoc: dep,
      tamUng: 0,
      nganHang: '',
      ghiChu: manualForm.ghiChu.trim()
        ? `Nhập tay: ${manualForm.ghiChu.trim()}`
        : 'Nhập tay',
    };
    persistManualSlips([...manualSlipsRef.current, slip]);
    setPreviewReport(null);
    setProposals((prev) => [
      ...prev,
      ...buildManualProposals([slip], contractGroups, targetDateIso, ledgerKeysRef.current),
    ]);
    setManualForm((prev) => ({ ...EMPTY_MANUAL_FORM, loai: prev.loai }));
    setStatusMessage(
      `Đã thêm phiếu nhập tay: ${supplier} — ${formatNumberVi(kg)} kg, cọc ${formatNumberVi(dep)}đ.`
    );
  };

  const handleRemoveManualSlip = (slipId: string) => {
    setPreviewReport(null);
    persistManualSlips(manualSlipsRef.current.filter((s) => s.id !== slipId));
    setProposals((prev) => prev.filter((p) => p.id !== slipId));
  };

  const supplierOptions = useMemo(
    () => Array.from(new Set(contractGroups.map((g) => g.supplier))).sort(),
    [contractGroups]
  );

  const manualSlipsOnDate = useMemo(
    () => manualSlips.filter((s) => s.ngayCanIso === targetDateIso),
    [manualSlips, targetDateIso]
  );

  const updateProposalById = (
    propId: string,
    updater: (prev: DeductionProposal) => DeductionProposal
  ) => {
    setPreviewReport(null);
    setProposals((prev) => prev.map((p) => (p.id === propId ? updater(p) : p)));
  };

  const handleChangeProposalGroup = (propId: string, nextGroupId: string) => {
    const group = contractGroups.find((g) => g.groupId === nextGroupId) || null;
    updateProposalById(propId, (p) => {
      if (!group) {
        return {
          ...p,
          matchedGroupId: null,
          matchConfidence: 'unmatched',
          matchNote: 'Chưa chọn hợp đồng',
          targetRowNumber: null,
          isEarlyDelivery: false,
          earlyReasons: [],
          rowStates: [],
          skip: true,
        };
      }
      const firstOpenRow =
        group.rows.find((r) => r.existingReceivedKg === 0 && r.existingDeductedDeposit === 0) ||
        group.rows[0];
      const nextTargetRow = firstOpenRow ? firstOpenRow.rowNumber : null;
      const addedKg =
        p.overrideAddedKg !== undefined ? p.overrideAddedKg : p.totalAddedKg;
      const addedDep =
        p.overrideAddedDeposit !== undefined
          ? p.overrideAddedDeposit
          : p.totalAddedDeposit;
      const addedKgForCheck =
        p.overrideAddedKg !== undefined ? p.overrideAddedKg : p.totalAddedKg;
      const addedDepForCheck =
        p.overrideAddedDeposit !== undefined
          ? p.overrideAddedDeposit
          : p.totalAddedDeposit;
      const dup = buildDuplicateCheck(
        group,
        p.targetDateIso,
        p.slips,
        addedKgForCheck,
        addedDepForCheck
      );
      const stateInfo = buildRowStatesForProposal(
        group,
        nextTargetRow,
        p.targetDateIso,
        addedKg,
        addedDep
      );
      const crossFlags = evaluateProposalRiskFlags(group, {
        totalAddedKg: addedKg,
        totalAddedDeposit: addedDep,
        riceVarietyFromRice: p.riceVarietyFromRice,
      });
      const riskLevel = computeHighestRiskLevel(crossFlags);
      return {
        ...p,
        matchedGroupId: group.groupId,
        matchConfidence: 'manual',
        matchNote: `Đã chọn thủ công HĐ ${group.supplier} (${group.contractNo})`,
        targetRowNumber: nextTargetRow,
        rowStates: stateInfo.rowStates,
        isEarlyDelivery: stateInfo.isEarlyDelivery,
        earlyReasons: stateInfo.earlyReasons,
        skip: dup.state === 'full',
        deductionState: dup.state,
        possibleDuplicateWarning: dup.text,
        riskFlags: crossFlags,
        riskLevel,
      };
    });
  };

  const handleChangeTargetRow = (propId: string, nextRowNumber: number) => {
    updateProposalById(propId, (p) => {
      const group = contractGroups.find((g) => g.groupId === p.matchedGroupId);
      if (!group) return p;
      const addedKg =
        p.overrideAddedKg !== undefined ? p.overrideAddedKg : p.totalAddedKg;
      const addedDep =
        p.overrideAddedDeposit !== undefined
          ? p.overrideAddedDeposit
          : p.totalAddedDeposit;
      const stateInfo = buildRowStatesForProposal(
        group,
        nextRowNumber,
        p.targetDateIso,
        addedKg,
        addedDep
      );
      return {
        ...p,
        targetRowNumber: nextRowNumber,
        rowStates: stateInfo.rowStates,
        isEarlyDelivery: stateInfo.isEarlyDelivery,
        earlyReasons: stateInfo.earlyReasons,
      };
    });
  };

  const handleChangeAddedNumbers = (
    propId: string,
    patch: { addedKg?: number; addedDeposit?: number }
  ) => {
    updateProposalById(propId, (p) => {
      const nextKg = patch.addedKg !== undefined ? patch.addedKg : (p.overrideAddedKg ?? p.totalAddedKg);
      const nextDep =
        patch.addedDeposit !== undefined
          ? patch.addedDeposit
          : (p.overrideAddedDeposit ?? p.totalAddedDeposit);
      const group = contractGroups.find((g) => g.groupId === p.matchedGroupId);
      if (!group) {
        return {
          ...p,
          overrideAddedKg: nextKg,
          overrideAddedDeposit: nextDep,
        };
      }
      const stateInfo = buildRowStatesForProposal(
        group,
        p.targetRowNumber,
        p.targetDateIso,
        nextKg,
        nextDep
      );
      const dup = buildDuplicateCheck(group, p.targetDateIso, p.slips, nextKg, nextDep);
      const crossFlags = evaluateProposalRiskFlags(group, {
        totalAddedKg: nextKg,
        totalAddedDeposit: nextDep,
        riceVarietyFromRice: p.riceVarietyFromRice,
      });
      const matchOnlyFlags = (p.riskFlags || []).filter(
        (f) =>
          f.code !== 'OVER_KG' &&
          f.code !== 'OVER_DEPOSIT' &&
          f.code !== 'DEPOSIT_RATIO_MISMATCH' &&
          f.code !== 'VARIETY_MISMATCH'
      );
      const nextFlags = [...matchOnlyFlags, ...crossFlags];
      const nextRiskLevel = computeHighestRiskLevel(nextFlags);
      return {
        ...p,
        overrideAddedKg: nextKg,
        overrideAddedDeposit: nextDep,
        rowStates: stateInfo.rowStates,
        isEarlyDelivery: stateInfo.isEarlyDelivery,
        earlyReasons: stateInfo.earlyReasons,
        deductionState: dup.state,
        possibleDuplicateWarning: dup.text,
        riskFlags: nextFlags,
        riskLevel: nextRiskLevel,
        skip: dup.state === 'full',
      };
    });
  };

  const handleUpdateRowState = (
    propId: string,
    rowNumber: number,
    patch: { newExpectedDateIso?: string; newStatus?: string }
  ) => {
    updateProposalById(propId, (p) => ({
      ...p,
      rowStates: p.rowStates.map((rs) =>
        rs.rowNumber === rowNumber ? { ...rs, ...patch } : rs
      ),
    }));
  };

  const handleSetAllGroupStatus = (propId: string, status: string) => {
    updateProposalById(propId, (p) => ({
      ...p,
      rowStates: p.rowStates.map((rs) => ({ ...rs, newStatus: status })),
    }));
  };

  const buildPatchedWorkbookBytes = (): Uint8Array => {
    if (!contractBuffer) {
      throw new Error('Vui lòng chọn File Hợp Đồng trước.');
    }
    const instructions = buildPatchInstructionsFromProposals(proposals, contractGroups);
    if (instructions.length === 0) {
      throw new Error('Chưa có thay đổi nào được chọn để xuất vào File Hợp Đồng.');
    }
    return applyContractDeductionPatchesToWorkbook(
      contractBuffer,
      contractSheetName,
      instructions
    );
  };

  const handlePreviewContractReport = () => {
    setErrorMessage(null);
    try {
      const patchedBytes = buildPatchedWorkbookBytes();
      const copyBuffer = new Uint8Array(patchedBytes).buffer;
      const report = generateContractReportFromExcelBuffer(copyBuffer, {
        reportDate: todayIso,
        fromDate: addDaysIso(todayIso, 1),
        newlySignedDate: yesterdayIso,
      });
      setPreviewReport(report);
      setStatusMessage('Đã tạo thử Báo Cáo Hợp Đồng từ dữ liệu vừa trừ để bạn kiểm tra.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Không thể tạo thử Báo Cáo Hợp Đồng.'
      );
    }
  };

  const handleOpenExportConfirm = () => {
    if (isExporting) return;
    setErrorMessage(null);
    setVerifyErrors([]);
    if (!contractBuffer) {
      setErrorMessage('Vui lòng chọn File Hợp Đồng trước.');
      return;
    }
    const instructions = buildPatchInstructionsFromProposals(proposals, contractGroups);
    if (instructions.length === 0) {
      setErrorMessage('Chưa có thay đổi nào được chọn để xuất vào File Hợp Đồng.');
      return;
    }
    setDangerConfirmed(false);
    setLedgerErrorConfirmed(false);
    setReconcileMismatchConfirmed(false);
    setShowExportConfirmModal(true);
  };

  const handleConfirmAndExport = async () => {
    if (isExporting || !contractBuffer) return;
    if (summaryStats.dangerCount > 0 && !dangerConfirmed) return;
    if (ledgerLoadError && !ledgerErrorConfirmed) return;
    if (!dayReconciliation.isMatched && !reconcileMismatchConfirmed) return;

    setIsExporting(true);
    setErrorMessage(null);
    setVerifyErrors([]);

    try {
      const instructions = buildPatchInstructionsFromProposals(proposals, contractGroups);
      if (instructions.length === 0) {
        throw new Error('Chưa có thay đổi nào được chọn để xuất vào File Hợp Đồng.');
      }

      const patchedBytes = applyContractDeductionPatchesToWorkbook(
        contractBuffer,
        contractSheetName,
        instructions
      );

      // Phase 4: Xác minh file sau khi vá trước khi cho phép tải & ghi sổ
      const verifyRes = verifyPatchedWorkbook(
        contractBuffer,
        patchedBytes,
        contractSheetName,
        instructions
      );
      if (!verifyRes.ok) {
        setVerifyErrors(verifyRes.errors);
        setShowExportConfirmModal(false);
        setErrorMessage(
          `Phát hiện ${verifyRes.errors.length} sai lệch khi kiểm tra file sau khi vá. Đã chặn tải file để bảo vệ dữ liệu!`
        );
        return;
      }

      // Kiểm tra lại tổng lượng thực tế của ngày trong file đã vá
      const actualPatchedTotals = measurePatchedDateTotals(patchedBytes, targetDateIso);
      if (
        Math.abs(actualPatchedTotals.totalKg - dayReconciliation.contractAfterExportKg) > 1 ||
        Math.abs(
          actualPatchedTotals.totalDeposit - dayReconciliation.contractAfterExportDeposit
        ) > 1
      ) {
        setShowExportConfirmModal(false);
        setErrorMessage(
          `Tổng lượng ngày ${formatIsoToDmy(targetDateIso)} trong file xuất ra (${formatNumberVi(actualPatchedTotals.totalKg)} kg / ${formatNumberVi(actualPatchedTotals.totalDeposit)} đ) không khớp với tổng dự kiến (${formatNumberVi(dayReconciliation.contractAfterExportKg)} kg / ${formatNumberVi(dayReconciliation.contractAfterExportDeposit)} đ). Đã chặn tải file!`
        );
        return;
      }

      const copyBuffer = new Uint8Array(patchedBytes).buffer;
      let sha256Hex = '';
      if (typeof crypto !== 'undefined' && crypto.subtle) {
        const digest = await crypto.subtle.digest('SHA-256', copyBuffer);
        sha256Hex = Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      }

      const blob = new Blob([copyBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const baseName = contractFileName.replace(/\.(xlsx|xlsm|xls)$/i, '') || 'HOP_DONG_LUA';
      const outFileName = `${baseName}_DA_TRU_${targetDateIso}.xlsx`;
      downloadBlob(blob, outFileName);
      setShowExportConfirmModal(false);

      // Ghi sổ phiếu đã trừ (POST ledger)
      const allDaySlips: RiceSlipCandidate[] = [
        ...(riceExtraction?.contractSlips || []),
        ...manualSlipsRef.current.filter((s) => s.ngayCanIso === targetDateIso),
      ];
      const fpMap = buildSlipFingerprintMap(allDaySlips);
      const activeProps = proposals.filter((p) => !p.skip && p.matchedGroupId);
      const groupById = new Map(contractGroups.map((g) => [g.groupId, g]));

      const ledgerPayloadEntries = activeProps.flatMap((p) => {
        const g = groupById.get(p.matchedGroupId || '');
        const groupLabel = g ? `${g.supplier} (${g.contractNo})` : p.supplierFromRice;
        return p.slips.map((s) => ({
          slipKey: fpMap.get(s.id) || s.id,
          source: s.source,
          supplier: s.nhaCungCap,
          contractNo: s.soHd,
          matchedGroupName: groupLabel,
          kg: Math.round(s.soLuongKg || 0),
          deposit: Math.round(s.truCoc || 0),
        }));
      });

      if (ledgerPayloadEntries.length > 0) {
        try {
          const postRes = await fetch('/api/contract-deduction/ledger', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              targetDateIso,
              exportSha256: sha256Hex,
              entries: ledgerPayloadEntries,
            }),
          });
          const postData = await postRes.json().catch(() => null);
          if (!postRes.ok || !postData?.success) {
            throw new Error(postData?.error || 'Không thể ghi sổ phiếu đã trừ');
          }
          setStatusMessage(
            `Xuất thành công "${outFileName}" và đã ghi nhớ ${ledgerPayloadEntries.length} phiếu vào sổ ngày ${formatIsoToDmy(targetDateIso)}.`
          );
          await fetchLedgerForDate(targetDateIso, freshBuffer, dryBuffer, contractGroups);
        } catch (ledgerErr) {
          setErrorMessage(
            `File "${outFileName}" đã tải về, NHƯNG ghi sổ phiếu đã trừ thất bại (${ledgerErr instanceof Error ? ledgerErr.message : 'lỗi CSDL'}). Ngày ${formatIsoToDmy(targetDateIso)} chưa được ghi nhớ, vui lòng cẩn thận không trừ trùng lại!`
          );
        }
      } else {
        setStatusMessage(
          `Xuất thành công "${outFileName}". Bản gốc của bạn vẫn được giữ nguyên trong danh sách Sao lưu.`
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Lỗi xuất File Hợp Đồng.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const classifyProposalBucket = (p: DeductionProposal): 'done' | 'attention' | 'pending' => {
    if (
      p.deductionState === 'full' ||
      (p.slips.length === 0 && (p.blockedByLedgerSlips?.length ?? 0) > 0)
    ) {
      return 'done';
    }
    if (!p.matchedGroupId || p.riskLevel === 'warn' || p.riskLevel === 'danger') {
      return 'attention';
    }
    return 'pending';
  };

  const handleAutoSelectPending = () => {
    let selectedCount = 0;
    setProposals((prev) =>
      prev.map((p) => {
        if (classifyProposalBucket(p) === 'pending' && p.skip) {
          selectedCount++;
          return { ...p, skip: false };
        }
        return p;
      })
    );
    setStatusFilter('pending');
    setOnlyEarlyFilter(false);
    setStatusMessage(
      selectedCount > 0
        ? `Đã tự động chọn thêm ${selectedCount} phiếu chưa điền. Hãy bấm "Xuất File Hợp Đồng Đã Trừ (.xlsx)" để lưu file.`
        : 'Tất cả các phiếu chưa điền sạch đã được chọn sẵn — bạn có thể bấm "Xuất File Hợp Đồng Đã Trừ (.xlsx)" ngay.'
    );
  };

  const summaryStats = useMemo(() => {
    const active = proposals.filter((p) => !p.skip && p.matchedGroupId);
    const totalKg = Math.round(
      active.reduce((s, p) => s + (p.overrideAddedKg ?? p.totalAddedKg), 0)
    );
    const totalDeposit = Math.round(
      active.reduce((s, p) => s + (p.overrideAddedDeposit ?? p.totalAddedDeposit), 0)
    );
    const earlyCount = active.filter((p) => p.isEarlyDelivery).length;
    const unmatchedCount = proposals.filter((p) => !p.matchedGroupId).length;
    const dupCount = active.filter((p) => Boolean(p.possibleDuplicateWarning)).length;
    const warnCount = active.filter((p) => p.riskLevel === 'warn').length;
    const dangerCount = active.filter((p) => p.riskLevel === 'danger').length;
    const doneCount = proposals.filter((p) => classifyProposalBucket(p) === 'done').length;
    const attentionCount = proposals.filter((p) => classifyProposalBucket(p) === 'attention').length;
    const pendingCount = proposals.filter((p) => classifyProposalBucket(p) === 'pending').length;
    const pendingUncheckedCount = proposals.filter(
      (p) => classifyProposalBucket(p) === 'pending' && p.skip
    ).length;
    return {
      activeCount: active.length,
      totalKg,
      totalDeposit,
      earlyCount,
      unmatchedCount,
      dupCount,
      warnCount,
      dangerCount,
      doneCount,
      attentionCount,
      pendingCount,
      pendingUncheckedCount,
    };
  }, [proposals]);

  const displayedProposals = useMemo(() => {
    return proposals.filter((p) => {
      if (statusFilter !== 'all' && classifyProposalBucket(p) !== statusFilter) {
        return false;
      }
      if (onlyEarlyFilter && !p.isEarlyDelivery) {
        return false;
      }
      return true;
    });
  }, [proposals, statusFilter, onlyEarlyFilter]);

  const dayReconciliation = useMemo(() => {
    const allDaySlips: RiceSlipCandidate[] = [
      ...(riceExtraction?.contractSlips || []),
      ...manualSlipsOnDate,
    ];
    return reconcileDayTotals({
      targetDateIso,
      riceContractSlips: allDaySlips,
      contractGroups,
      proposals,
    });
  }, [targetDateIso, riceExtraction, manualSlipsOnDate, contractGroups, proposals]);

  const openContractOptions = useMemo(() => {
    return contractGroups
      .filter((g) => !g.isFullyClosed)
      .map((g) => ({
        groupId: g.groupId,
        label: `${g.supplier} — ${g.contractNo} (${g.riceCategory} ${g.variety}, ký ${formatIsoToDmy(
          g.signDateIso
        )}, cọc còn ${formatNumberVi(g.totalDeposit - g.existingDeductedDeposit)}đ)`,
      }));
  }, [contractGroups]);

  return (
    <div className="space-y-6 pb-20">
      {/* Header & Hướng dẫn */}
      <section className="rounded-2xl bg-white p-4 sm:p-6 ring-1 ring-slate-900/8 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
              Trừ Hợp Đồng Tự Động Từ File Lúa Tươi &amp; Lúa Khô
            </h1>
            <p className="mt-1 text-base/6 sm:text-sm/5 text-slate-600">
              Bỏ 2 file lúa + File Hợp Đồng theo từng ngày cân. Hệ thống tự lưu bản gốc trước khi trừ, báo rõ các hợp đồng <strong>Nhận sớm</strong> và luôn giữ nguyên cột <strong>Ngày dự kiến</strong> trên hợp đồng gốc trước khi xuất file chuẩn Excel.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePreviewContractReport}
              disabled={!contractBuffer || summaryStats.activeCount === 0}
              className="rounded-xl bg-slate-100 px-3.5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
            >
              Xem thử Báo Cáo HĐ
            </button>
            <button
              type="button"
              onClick={handleOpenExportConfirm}
              disabled={!contractBuffer || summaryStats.activeCount === 0 || isExporting}
              className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white ring-1 ring-emerald-700 hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              {isExporting ? 'Đang kiểm tra & xuất...' : 'Xuất File Hợp Đồng Đã Trừ (.xlsx)'}
            </button>
          </div>
        </div>

        {statusMessage && (
          <div
            role="status"
            className="mt-3 rounded-xl bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-900 ring-1 ring-emerald-200"
          >
            {statusMessage}
          </div>
        )}
        {errorMessage && (
          <div
            role="alert"
            className="mt-3 rounded-xl bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-900 ring-1 ring-rose-200"
          >
            {errorMessage}
          </div>
        )}
        {ledgerLoadError && (
          <div
            role="alert"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-900 ring-1 ring-rose-300"
          >
            <span>
              ⚠️ Không đọc được sổ phiếu đã trừ ngày {formatIsoToDmy(targetDateIso)}: {ledgerLoadError}. Hệ thống sẽ yêu cầu bạn xác nhận trước khi xuất để tránh trừ trùng.
            </span>
            <button
              type="button"
              onClick={() =>
                void fetchLedgerForDate(targetDateIso, freshBuffer, dryBuffer, contractGroups)
              }
              disabled={isLoadingLedger}
              className="rounded-lg bg-rose-700 px-3 py-1 text-xs font-bold text-white hover:bg-rose-800 cursor-pointer"
            >
              {isLoadingLedger ? 'Đang thử lại...' : 'Thử nạp lại sổ'}
            </button>
          </div>
        )}
        {verifyErrors.length > 0 && (
          <div
            role="alert"
            className="mt-3 rounded-xl bg-rose-50 p-3.5 text-xs text-rose-950 ring-2 ring-rose-400 space-y-1.5"
          >
            <div className="font-black text-sm">
              ⛔ Kiểm tra file sau khi vá phát hiện {verifyErrors.length} ô sai lệch (đã chặn tải file):
            </div>
            <ul className="list-disc pl-5 space-y-0.5">
              {verifyErrors.slice(0, 15).map((ve, i) => (
                <li key={i}>
                  Dòng {ve.rowNumber || 'Tổng'} — <strong>{ve.field}</strong>: kỳ vọng{' '}
                  <code>{ve.expected}</code> nhưng thực tế <code>{ve.actual}</code>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Bước 1: Chọn Ngày + Bỏ 3 File */}
      <section className="rounded-2xl bg-white p-4 sm:p-6 ring-1 ring-slate-900/8 shadow-xs space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1.5">
            <label
              htmlFor="deduct-target-date"
              className="block text-sm font-bold text-slate-900"
            >
              1. Chọn đúng NGÀY CÂN cần trừ vào Hợp Đồng
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="deduct-target-date"
                name="targetDateIso"
                type="date"
                value={targetDateIso}
                onChange={(e) => handleChangeTargetDate(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 max-sm:text-base sm:text-sm font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleChangeTargetDate(yesterdayIso)}
                className={`rounded-xl px-3 py-2 text-xs font-bold cursor-pointer ${
                  targetDateIso === yesterdayIso
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Hôm qua ({formatIsoToDmy(yesterdayIso)})
              </button>
              <button
                type="button"
                onClick={() => handleChangeTargetDate(twoDaysAgoIso)}
                className={`rounded-xl px-3 py-2 text-xs font-bold cursor-pointer ${
                  targetDateIso === twoDaysAgoIso
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Hôm kia ({formatIsoToDmy(twoDaysAgoIso)})
              </button>
              <button
                type="button"
                onClick={() => handleChangeTargetDate(todayIso)}
                className={`rounded-xl px-3 py-2 text-xs font-bold cursor-pointer ${
                  targetDateIso === todayIso
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Hôm nay ({formatIsoToDmy(todayIso)})
              </button>
            </div>
          </div>

          {riceExtraction && riceExtraction.availableDates.length > 0 && (
            <div className="space-y-1">
              <span className="block text-xs font-bold text-slate-500">
                Các ngày mới nhất có trong 2 file lúa:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {riceExtraction.availableDates.slice(0, 6).map((dIso) => (
                  <button
                    key={dIso}
                    type="button"
                    onClick={() => handleChangeTargetDate(dIso)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                      targetDateIso === dIso
                        ? 'bg-blue-700 text-white'
                        : 'bg-blue-50 text-blue-800 hover:bg-blue-100'
                    }`}
                  >
                    {formatIsoToDmy(dIso)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 3 ô chọn file */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* File Lúa Tươi */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleUploadFreshFile(e.dataTransfer.files?.[0]);
            }}
            className={`rounded-2xl border-2 border-dashed p-4 transition-colors ${
              freshBuffer
                ? 'border-emerald-400 bg-emerald-50/50'
                : 'border-slate-300 bg-slate-50/70'
            }`}
          >
            <div className="text-sm font-bold text-slate-900">File Lúa Tươi (.xlsx)</div>
            <p className="mt-1 text-xs text-slate-500">
              {freshFileName
                ? `Đã nạp: ${freshFileName}`
                : 'Thả hoặc chọn file TỔNG SỐ LIỆU NHẬP LÚA TƯƠI'}
            </p>
            <input
              ref={freshInputRef}
              id="upload-fresh-excel"
              name="freshExcelFile"
              type="file"
              accept=".xlsx,.xls"
              aria-label="Chọn File Lúa Tươi"
              onChange={(e) => void handleUploadFreshFile(e.target.files?.[0])}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => freshInputRef.current?.click()}
              className="mt-3 rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-100 cursor-pointer"
            >
              {freshBuffer ? 'Đổi File Lúa Tươi' : 'Chọn File Lúa Tươi'}
            </button>
          </div>

          {/* File Lúa Khô */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleUploadDryFile(e.dataTransfer.files?.[0]);
            }}
            className={`rounded-2xl border-2 border-dashed p-4 transition-colors ${
              dryBuffer
                ? 'border-emerald-400 bg-emerald-50/50'
                : 'border-slate-300 bg-slate-50/70'
            }`}
          >
            <div className="text-sm font-bold text-slate-900">File Lúa Khô (.xlsx)</div>
            <p className="mt-1 text-xs text-slate-500">
              {dryFileName
                ? `Đã nạp: ${dryFileName}`
                : 'Thả hoặc chọn file TỔNG NHẬP LÚA KHÔ'}
            </p>
            <input
              ref={dryInputRef}
              id="upload-dry-excel"
              name="dryExcelFile"
              type="file"
              accept=".xlsx,.xls"
              aria-label="Chọn File Lúa Khô"
              onChange={(e) => void handleUploadDryFile(e.target.files?.[0])}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => dryInputRef.current?.click()}
              className="mt-3 rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-100 cursor-pointer"
            >
              {dryBuffer ? 'Đổi File Lúa Khô' : 'Chọn File Lúa Khô'}
            </button>
          </div>

          {/* File Hợp Đồng */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleUploadContractFile(e.dataTransfer.files?.[0]);
            }}
            className={`rounded-2xl border-2 border-dashed p-4 transition-colors ${
              contractBuffer
                ? 'border-blue-500 bg-blue-50/50'
                : 'border-slate-300 bg-slate-50/70'
            }`}
          >
            <div className="text-sm font-bold text-slate-900">
              File Hợp Đồng Lúa (.xlsx)
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {contractFileName
                ? `Đã nạp: ${contractFileName} (${contractGroups.length} nhóm HĐ)`
                : 'Bỏ file vào sẽ tự động lưu lại bản gốc vào Hệ thống trước khi trừ'}
            </p>
            {backupStatusText && (
              <p className="mt-1 text-[11px] font-semibold text-blue-800">
                {isBackingUp ? '⏳ ' : '🛡️ '}
                {backupStatusText}
              </p>
            )}
            <input
              ref={contractInputRef}
              id="upload-contract-excel"
              name="contractExcelFile"
              type="file"
              accept=".xlsx,.xls"
              aria-label="Chọn File Hợp Đồng"
              onChange={(e) => void handleUploadContractFile(e.target.files?.[0])}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => contractInputRef.current?.click()}
              className="mt-3 rounded-xl bg-white px-3 py-2 text-xs font-bold text-blue-800 ring-1 ring-blue-300 hover:bg-blue-50 cursor-pointer"
            >
              {contractBuffer ? 'Đổi File Hợp Đồng' : 'Chọn File Hợp Đồng'}
            </button>
          </div>
        </div>
      </section>

      {/* Kho Sao Lưu File Hợp Đồng Gốc */}
      {(serverBackups.length > 0 || localBackups.length > 0) && (
        <section className="rounded-2xl bg-white p-4 sm:p-5 ring-1 ring-slate-900/8 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Kho Lưu Dự Phòng File Hợp Đồng Gốc (Lấy lại bất cứ lúc nào nếu cần)
              </h2>
              <p className="text-xs text-slate-500">
                Mỗi lần bỏ File Hợp Đồng vào, hệ thống đều giữ lại nguyên vẹn bản gốc trên Server và trên trình duyệt máy này.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refreshBackups()}
              className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              Làm mới danh sách
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {serverBackups.length > 0 && (
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/80 space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-blue-800">
                  Lưu trên Server CSDL ({serverBackups.length})
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1.5">
                  {serverBackups.map((bk) => (
                    <div
                      key={bk.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200/80"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-slate-900">
                          {bk.fileName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatIsoTimestampVn(bk.createdAt)} &bull;{' '}
                          {formatBytesVi(bk.fileSizeBytes)}
                          {bk.sourceNote ? ` • ${bk.sourceNote}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleRestoreFromServerBackup(bk)}
                          className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-800 hover:bg-blue-100 cursor-pointer"
                        >
                          Nạp lại
                        </button>
                        <a
                          href={`/api/contract-deduction/backups/${bk.id}`}
                          className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-200"
                        >
                          Tải bản gốc
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {localBackups.length > 0 && (
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/80 space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                  Lưu dự phòng trong trình duyệt máy này ({localBackups.length})
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1.5">
                  {localBackups.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200/80"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-slate-900">
                          {entry.fileName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatIsoTimestampVn(entry.savedAt)} &bull;{' '}
                          {formatBytesVi(entry.fileSizeBytes)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleRestoreFromLocalBackup(entry)}
                          className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                        >
                          Nạp lại
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            downloadBlob(
                              new Blob([entry.buffer], {
                                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                              }),
                              entry.fileName
                            );
                          }}
                          className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-200 cursor-pointer"
                        >
                          Tải bản gốc
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Nhập tay phiếu cân không có trong file lúa */}
      <section className="rounded-2xl bg-white p-4 sm:p-5 ring-1 ring-slate-900/8 shadow-xs space-y-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm sm:text-base font-bold text-slate-900">
            Nhập tay phiếu cân (không có trong file lúa)
          </h2>
          <span className="text-xs text-slate-500">
            Ghi vào ngày cân: {formatIsoToDmy(targetDateIso)}
          </span>
        </div>

        {contractGroups.length === 0 && (
          <p className="text-xs text-amber-700">
            Cần nạp File Hợp Đồng trước để ghép phiếu nhập tay.
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Nhà cung cấp
            <input
              list="manual-supplier-list"
              value={manualForm.nhaCungCap}
              onChange={(e) => updateManualField('nhaCungCap', e.target.value)}
              placeholder="VD: TRẦN BẠC LIÊU"
              className={MANUAL_INPUT_CLASS}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Số HĐ
            <input
              value={manualForm.soHd}
              onChange={(e) => updateManualField('soHd', e.target.value)}
              placeholder="VD: 01"
              className={MANUAL_INPUT_CLASS}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Loại lúa
            <select
              value={manualForm.loai}
              onChange={(e) =>
                setManualForm((prev) => ({
                  ...prev,
                  loai: e.target.value as ManualSlipForm['loai'],
                }))
              }
              className={MANUAL_INPUT_CLASS}
            >
              <option value="TUOI">Lúa tươi</option>
              <option value="KHO">Lúa khô</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Phương tiện
            <input
              value={manualForm.phuongTien}
              onChange={(e) => updateManualField('phuongTien', e.target.value)}
              placeholder="VD: 65C-12345"
              className={MANUAL_INPUT_CLASS}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Giống lúa (tùy chọn)
            <input
              value={manualForm.loaiLua}
              onChange={(e) => updateManualField('loaiLua', e.target.value)}
              placeholder="VD: OM 18"
              className={MANUAL_INPUT_CLASS}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Số kg nhận thực tế
            <input
              inputMode="numeric"
              value={manualForm.soLuongKg}
              onChange={(e) => updateManualField('soLuongKg', e.target.value)}
              placeholder="VD: 12.500"
              className={MANUAL_INPUT_CLASS}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Tiền trừ cọc (đ)
            <input
              inputMode="numeric"
              value={manualForm.truCoc}
              onChange={(e) => updateManualField('truCoc', e.target.value)}
              placeholder="VD: 5.000.000"
              className={MANUAL_INPUT_CLASS}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Ghi chú (tùy chọn)
            <input
              value={manualForm.ghiChu}
              onChange={(e) => updateManualField('ghiChu', e.target.value)}
              className={MANUAL_INPUT_CLASS}
            />
          </label>
        </div>

        <datalist id="manual-supplier-list">
          {supplierOptions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs text-slate-500">
            Phiếu nhập tay được ghép với hợp đồng mở như phiếu từ file lúa, và có cảnh báo trùng nếu số kg hoặc tiền cọc khớp với lần đã trừ cùng ngày.
          </span>
          <button
            type="button"
            onClick={handleAddManualSlip}
            disabled={contractGroups.length === 0}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            + Thêm phiếu
          </button>
        </div>

        {manualSlipsOnDate.length > 0 && (
          <ul className="divide-y divide-slate-100 text-xs">
            {manualSlipsOnDate.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-slate-700">
                  {s.nhaCungCap} · {s.soHd || 'không số HĐ'} · {s.phuongTien || '—'} ·{' '}
                  {formatNumberVi(s.soLuongKg)} kg · cọc {formatNumberVi(s.truCoc)}đ
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveManualSlip(s.id)}
                  className="shrink-0 font-semibold text-rose-600 hover:underline"
                >
                  Xóa
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {riceExtraction && riceExtraction.warnings.length > 0 && (
        <section className="rounded-2xl bg-amber-50 p-4 sm:p-5 ring-1 ring-amber-300 space-y-2">
          <h2 className="text-sm sm:text-base font-bold text-amber-900">
            Cảnh báo phương tiện &amp; hợp đồng (ngày {formatIsoToDmy(riceExtraction.targetDateIso)})
          </h2>
          <ul className="list-disc pl-5 space-y-1 text-xs text-amber-900">
            {riceExtraction.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Bước 2: Bảng đối chiếu & Cảnh báo Nhận Sớm */}
      {(riceExtraction || proposals.length > 0) && (
        <section className="space-y-4">
          {/* Bảng tóm tắt dễ hiểu: Đã trừ rồi / Chưa điền / Cần kiểm tra + Nút Tự điền */}
          <div className="rounded-2xl bg-white p-4 sm:p-5 ring-1 ring-slate-900/10 shadow-xs space-y-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="text-base font-black text-slate-900">
                  Kết quả đối chiếu ngày {formatIsoToDmy(targetDateIso)} ({proposals.length} nhóm phiếu)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Bấm vào từng ô bên dưới để lọc xem phiếu <strong>đã trừ rồi</strong>, phiếu <strong>chưa điền</strong> hoặc phiếu <strong>cần kiểm tra</strong>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAutoSelectPending}
                  disabled={summaryStats.pendingCount === 0}
                  className="rounded-xl bg-blue-700 px-3.5 py-2 text-xs sm:text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-45 cursor-pointer"
                >
                  ⚡ Tự điền phiếu chưa trừ ({summaryStats.pendingCount})
                </button>
                <button
                  type="button"
                  onClick={handleOpenExportConfirm}
                  disabled={!contractBuffer || summaryStats.activeCount === 0 || isExporting}
                  className="rounded-xl bg-emerald-700 px-3.5 py-2 text-xs sm:text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-45 cursor-pointer"
                >
                  {isExporting
                    ? 'Đang kiểm tra & xuất...'
                    : `Xuất File HĐ (${summaryStats.activeCount} mục · ${formatNumberVi(summaryStats.totalKg)} kg)`}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => setStatusFilter((f) => (f === 'done' ? 'all' : 'done'))}
                className={`rounded-xl p-3 text-left ring-1 transition-colors cursor-pointer ${
                  statusFilter === 'done'
                    ? 'bg-emerald-100 ring-emerald-500'
                    : 'bg-emerald-50/70 ring-emerald-200 hover:bg-emerald-100/70'
                }`}
              >
                <div className="text-xs font-bold text-emerald-900">
                  ✅ Đã trừ cọc rồi {statusFilter === 'done' ? '(Đang lọc)' : ''}
                </div>
                <div className="mt-1 text-xl font-black text-emerald-800">
                  {summaryStats.doneCount} mục
                </div>
                <div className="text-[11px] text-emerald-700 mt-0.5">
                  Đã có trong File HĐ / sổ
                </div>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter((f) => (f === 'pending' ? 'all' : 'pending'))}
                className={`rounded-xl p-3 text-left ring-1 transition-colors cursor-pointer ${
                  statusFilter === 'pending'
                    ? 'bg-blue-100 ring-blue-500'
                    : 'bg-blue-50/70 ring-blue-200 hover:bg-blue-100/70'
                }`}
              >
                <div className="text-xs font-bold text-blue-900">
                  📝 Chưa điền (tự điền được) {statusFilter === 'pending' ? '(Đang lọc)' : ''}
                </div>
                <div className="mt-1 text-xl font-black text-blue-800">
                  {summaryStats.pendingCount} mục
                </div>
                <div className="text-[11px] text-blue-700 mt-0.5">
                  {summaryStats.pendingUncheckedCount > 0
                    ? `Còn ${summaryStats.pendingUncheckedCount} mục chưa tích`
                    : 'Đã tích sẵn để xuất'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter((f) => (f === 'attention' ? 'all' : 'attention'))}
                className={`rounded-xl p-3 text-left ring-1 transition-colors cursor-pointer ${
                  statusFilter === 'attention'
                    ? 'bg-amber-100 ring-amber-500'
                    : summaryStats.attentionCount > 0
                      ? 'bg-amber-50/80 ring-amber-300 hover:bg-amber-100/80'
                      : 'bg-slate-50 ring-slate-200'
                }`}
              >
                <div className="text-xs font-bold text-amber-900">
                  ⚠️ Cần kiểm tra / Chọn tay {statusFilter === 'attention' ? '(Đang lọc)' : ''}
                </div>
                <div className="mt-1 text-xl font-black text-amber-800">
                  {summaryStats.attentionCount} mục
                </div>
                <div className="text-[11px] text-amber-800 mt-0.5">
                  Chưa khớp HĐ hoặc có cảnh báo
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setOnlyEarlyFilter(false);
                }}
                className={`rounded-xl p-3 text-left ring-1 transition-colors cursor-pointer ${
                  statusFilter === 'all' && !onlyEarlyFilter
                    ? 'bg-slate-100 ring-slate-400'
                    : 'bg-slate-50 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="text-xs font-bold text-slate-700">
                  📦 Sẽ điền vào File HĐ
                </div>
                <div className="mt-1 text-lg font-black text-slate-900">
                  {formatNumberVi(summaryStats.totalKg)} kg
                </div>
                <div className="text-[11px] font-semibold text-blue-800 mt-0.5">
                  Trừ cọc: {formatNumberVi(summaryStats.totalDeposit)} đ ({summaryStats.activeCount} mục)
                </div>
              </button>
            </div>

            {/* Thanh đối chiếu tổng ngày: 2 File Lúa <-> File Hợp Đồng */}
            <div
              className={`rounded-xl p-3 text-xs ring-1 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between ${
                dayReconciliation.isMatched
                  ? 'bg-emerald-50 text-emerald-950 ring-emerald-300'
                  : 'bg-amber-50 text-amber-950 ring-amber-300'
              }`}
            >
              <div className="space-y-0.5">
                <div className="font-black flex flex-wrap items-center gap-2">
                  <span>
                    {dayReconciliation.isMatched
                      ? `✅ Khớp 100% tổng ngày ${formatIsoToDmy(targetDateIso)} với 2 file lúa`
                      : `⚠️ Tổng File HĐ sau trừ đang lệch so với 2 file lúa ngày ${formatIsoToDmy(targetDateIso)}`}
                  </span>
                </div>
                <div className="text-[11px] font-medium">
                  2 File Lúa (Tươi {formatNumberVi(dayReconciliation.riceFreshKg)} + Khô{' '}
                  {formatNumberVi(dayReconciliation.riceDryKg)}):{' '}
                  <strong>{formatNumberVi(dayReconciliation.riceTotalKg)} kg</strong> ·{' '}
                  <strong>{formatNumberVi(dayReconciliation.riceTotalDeposit)} đ</strong>
                  {'  |  '}
                  File HĐ (Đã có {formatNumberVi(dayReconciliation.contractExistingOnDateKg)} + Điền thêm{' '}
                  {formatNumberVi(dayReconciliation.addingKg)}):{' '}
                  <strong>{formatNumberVi(dayReconciliation.contractAfterExportKg)} kg</strong> ·{' '}
                  <strong>{formatNumberVi(dayReconciliation.contractAfterExportDeposit)} đ</strong>
                  {!dayReconciliation.isMatched && (
                    <>
                      {'  |  '}
                      Chênh:{' '}
                      <strong className="text-rose-700">
                        {dayReconciliation.diffKg > 0 ? '+' : ''}
                        {formatNumberVi(dayReconciliation.diffKg)} kg /{' '}
                        {dayReconciliation.diffDeposit > 0 ? '+' : ''}
                        {formatNumberVi(dayReconciliation.diffDeposit)} đ
                      </strong>
                    </>
                  )}
                </div>
              </div>
              {!dayReconciliation.isMatched && dayReconciliation.missingItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('attention')}
                  className="shrink-0 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold text-amber-900 ring-1 ring-amber-400 hover:bg-amber-100 cursor-pointer"
                >
                  Xem {dayReconciliation.missingItems.length} mục chưa trừ
                </button>
              )}
            </div>
          </div>

          {/* Danh sách từng Hợp đồng đối chiếu */}
          {proposals.length === 0 ? (
            <div className="rounded-2xl bg-white p-8 text-center ring-1 ring-slate-900/8 shadow-xs">
              <div className="text-base font-bold text-slate-900">
                Không có chuyến lúa theo Hợp Đồng nào trong ngày {formatIsoToDmy(targetDateIso)}.
              </div>
              <p className="mt-1 text-sm text-slate-500">
                Hãy thử bấm chọn 1 ngày khác ở mục &ldquo;Các ngày mới nhất có trong 2 file lúa&rdquo; bên trên, hoặc kiểm tra xem File Hợp Đồng đã được nạp chưa.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {displayedProposals.map((prop) => {
                const matchedGroup = contractGroups.find(
                  (g) => g.groupId === prop.matchedGroupId
                );
                const addedKg = prop.overrideAddedKg ?? prop.totalAddedKg;
                const addedDeposit =
                  prop.overrideAddedDeposit ?? prop.totalAddedDeposit;
                const vehiclesText =
                  prop.overrideVehiclesText ?? prop.vehiclesText;

                const afterTotalDeposit = matchedGroup
                  ? matchedGroup.existingDeductedDeposit + addedDeposit
                  : addedDeposit;
                const remainingDeposit = matchedGroup
                  ? matchedGroup.totalDeposit - afterTotalDeposit
                  : 0;

                return (
                  <article
                    key={prop.id}
                    className={`rounded-2xl bg-white p-4 sm:p-5 ring-1 shadow-xs space-y-4 ${
                      prop.skip
                        ? 'opacity-65 ring-slate-200'
                        : prop.isEarlyDelivery
                          ? 'ring-2 ring-amber-400'
                          : !matchedGroup
                            ? 'ring-2 ring-rose-400'
                            : 'ring-slate-900/10'
                    }`}
                  >
                    {/* Header Hợp đồng */}
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-lg px-2 py-0.5 text-xs font-black ${
                              prop.source === 'fresh'
                                ? 'bg-emerald-100 text-emerald-900'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {prop.source === 'fresh' ? 'LÚA TƯƠI' : 'LÚA KHÔ'}
                          </span>
                          <span className="text-base font-black text-slate-900">
                            {prop.supplierFromRice} &bull; HĐ {prop.contractNoFromRice}
                          </span>
                          {prop.riceVarietyFromRice && (
                            <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">
                              {prop.riceVarietyFromRice}
                            </span>
                          )}
                          {prop.isEarlyDelivery && (
                            <span className="rounded-lg bg-amber-500 px-2.5 py-0.5 text-xs font-black text-white">
                              NHẬN SỚM (GIỮ NGUYÊN NGÀY DỰ KIẾN)
                            </span>
                          )}
                          {!matchedGroup && (
                            <span className="rounded-lg bg-rose-600 px-2.5 py-0.5 text-xs font-black text-white">
                              CHƯA KHỚP HỢP ĐỒNG
                            </span>
                          )}
                          {prop.riskLevel === 'ok' && matchedGroup && !prop.blockedByLedgerSlips?.length && (
                            <span className="rounded-lg bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-900">
                              ✓ Sạch (tự trừ)
                            </span>
                          )}
                          {prop.riskLevel === 'warn' && (
                            <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900 ring-1 ring-amber-300">
                              ⚠ Cảnh báo
                            </span>
                          )}
                          {prop.riskLevel === 'danger' && (
                            <span className="rounded-lg bg-rose-600 px-2.5 py-0.5 text-xs font-black text-white">
                              ⛔ Nguy hiểm (trừ vượt)
                            </span>
                          )}
                        </div>

                        <p className="text-xs font-medium text-slate-600">{prop.matchNote}</p>

                        {prop.riskFlags && prop.riskFlags.length > 0 && (
                          <div
                            className={`rounded-xl p-2.5 text-xs font-semibold ring-1 space-y-1 ${
                              prop.riskLevel === 'danger'
                                ? 'bg-rose-50 text-rose-950 ring-rose-300'
                                : 'bg-amber-50 text-amber-950 ring-amber-300'
                            }`}
                          >
                            {prop.riskFlags.map((flag, fIdx) => (
                              <div key={fIdx}>
                                {flag.level === 'danger' ? '⛔' : '⚠️'} {flag.message}
                              </div>
                            ))}
                            {prop.candidateGroups && prop.candidateGroups.length > 1 && (
                              <div className="pt-1 flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-bold text-slate-700">
                                  Chọn nhanh ứng viên:
                                </span>
                                {prop.candidateGroups.map((cg) => (
                                  <button
                                    key={cg.groupId}
                                    type="button"
                                    onClick={() =>
                                      handleChangeProposalGroup(prop.id, cg.groupId)
                                    }
                                    className="rounded-lg bg-white px-2 py-1 text-[11px] font-bold text-slate-800 ring-1 ring-slate-300 hover:bg-emerald-50 cursor-pointer"
                                  >
                                    {cg.contractNo} ({cg.riceCategory || 'không rõ'})
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {prop.blockedByLedgerSlips && prop.blockedByLedgerSlips.length > 0 && (
                          <div className="rounded-xl bg-slate-100 p-2.5 text-xs font-semibold text-slate-800 ring-1 ring-slate-300">
                            🔒 Có {prop.blockedByLedgerSlips.length} phiếu đã trừ trước đó trong sổ (ngày{' '}
                            {prop.blockedByLedgerSlips[0].committedDateLabel}) nên đã được loại khỏi phần cộng trừ.
                          </div>
                        )}

                        {prop.earlyReasons.length > 0 && (
                          <div className="rounded-xl bg-amber-50 p-2.5 text-xs font-semibold text-amber-950 ring-1 ring-amber-300 space-y-1">
                            {prop.earlyReasons.map((reason, rIdx) => (
                              <div key={rIdx}>⚠️ {reason}</div>
                            ))}
                          </div>
                        )}

                        {prop.possibleDuplicateWarning && (
                          <div
                            className={`rounded-xl p-2.5 text-xs font-semibold ring-1 ${
                              prop.deductionState === 'full'
                                ? 'bg-slate-100 text-slate-700 ring-slate-300'
                                : 'bg-amber-50 text-amber-900 ring-amber-300'
                            }`}
                          >
                            {prop.deductionState === 'full'
                              ? '✅ ĐÃ TRỪ RỒI (đã tự bỏ tích): '
                              : '⚠️ Kiểm tra trùng lặp: '}
                            {prop.possibleDuplicateWarning}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <label className="inline-flex items-center gap-2 rounded-xl bg-slate-100 px-3 py-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!prop.skip}
                            onChange={(e) =>
                              updateProposalById(prop.id, (p) => ({
                                ...p,
                                skip: !e.target.checked,
                              }))
                            }
                            className="size-4 accent-emerald-700"
                          />
                          <span className="text-xs font-bold text-slate-800">
                            Trừ vào file Excel
                          </span>
                        </label>
                      </div>
                    </div>

                    {/* Chi tiết các chuyến trong ngày tạo nên khoản trừ này */}
                    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/80 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-700">
                          Các phương tiện / chuyến ngày {formatIsoToDmy(prop.targetDateIso)} ({prop.slips.length} chuyến):
                        </span>
                        {prop.slips.length > 1 && (
                          <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-900 ring-1 ring-blue-200">
                            Gộp {prop.slips.length} PT vào 1 HĐ: {formatNumberVi(addedKg)} kg · Cọc {formatNumberVi(addedDeposit)} đ
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {prop.slips.map((s) => (
                          <span
                            key={s.id}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 ring-1 ring-slate-200 text-slate-800"
                          >
                            <strong>{s.phuongTien || '(Chưa PT)'}</strong>
                            <span>• {formatNumberVi(s.soLuongKg)} kg</span>
                            <span>• Cọc: {formatNumberVi(s.truCoc)} đ</span>
                            <span className="text-slate-400">(#{s.rowNumber})</span>
                          </span>
                        ))}
                      </div>
                      {matchedGroup && prop.targetRowNumber && (
                        <div className="pt-1 text-[11px] text-slate-600">
                          → Sẽ điền vào <strong>dòng #{prop.targetRowNumber}</strong>: Cộng{' '}
                          <strong>{formatNumberVi(addedKg)} kg</strong> (cột U), cộng cọc{' '}
                          <strong>{formatNumberVi(addedDeposit)} đ</strong> (cột Q), nối PT{' '}
                          <strong>{vehiclesText ? vehiclesText.split('\n').join(' + ') : '(trống)'}</strong> (cột S), ngày trừ{' '}
                          <strong>{formatIsoToDmy(prop.targetDateIso)}</strong> (cột R).
                        </div>
                      )}
                    </div>

                    {/* Chọn Hợp Đồng, Dòng ghi & Chỉnh số trừ */}
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                      <div className="xl:col-span-2">
                        <label
                          htmlFor={`prop-grp-${prop.id}`}
                          className="block text-xs font-bold text-slate-700 mb-1"
                        >
                          Hợp đồng ghép trong CHI TIẾT HĐ 2026
                        </label>
                        <select
                          id={`prop-grp-${prop.id}`}
                          name={`propGroup_${prop.id}`}
                          value={prop.matchedGroupId || ''}
                          onChange={(e) =>
                            handleChangeProposalGroup(prop.id, e.target.value)
                          }
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 max-sm:text-base sm:text-xs font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                        >
                          <option value="">-- Chọn hợp đồng mở cần trừ --</option>
                          {matchedGroup && matchedGroup.isFullyClosed && (
                            <option value={matchedGroup.groupId}>
                              [ĐÃ HẾT HĐ] {matchedGroup.supplier} — {matchedGroup.contractNo}
                            </option>
                          )}
                          {openContractOptions.map((opt) => (
                            <option key={opt.groupId} value={opt.groupId}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {matchedGroup && (
                        <div>
                          <label
                            htmlFor={`prop-row-${prop.id}`}
                            className="block text-xs font-bold text-slate-700 mb-1"
                          >
                            Ghi số liệu (Q, R, S, U) vào dòng
                          </label>
                          <select
                            id={`prop-row-${prop.id}`}
                            name={`propRow_${prop.id}`}
                            value={prop.targetRowNumber || ''}
                            onChange={(e) =>
                              handleChangeTargetRow(prop.id, Number(e.target.value))
                            }
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 max-sm:text-base sm:text-xs font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                          >
                            {matchedGroup.rows.map((r) => (
                              <option key={r.rowNumber} value={r.rowNumber}>
                                Dòng #{r.rowNumber} | Dự kiến:{' '}
                                {r.expectedDateIso ? formatIsoToDmy(r.expectedDateIso) : 'Trống'} |
                                SL HĐ: {formatNumberVi(r.contractKg)}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {matchedGroup && (
                        <div className="rounded-xl bg-blue-50/80 p-2.5 ring-1 ring-blue-200 text-xs">
                          <div className="text-blue-900 font-semibold">
                            Tiền cọc HĐ: <strong>{formatNumberVi(matchedGroup.totalDeposit)} đ</strong>
                          </div>
                          <div className="text-blue-900 mt-0.5">
                            Sau trừ (cũ + mới):{' '}
                            <strong>{formatNumberVi(afterTotalDeposit)} đ</strong>
                          </div>
                          <div
                            className={`mt-0.5 font-black ${
                              remainingDeposit <= 0 ? 'text-emerald-700' : 'text-amber-800'
                            }`}
                          >
                            {remainingDeposit <= 0
                              ? 'Đã trừ HẾT TIỀN CỌC'
                              : `Cọc còn lại: ${formatNumberVi(remainingDeposit)} đ`}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Cho phép sửa lượng kg, tiền cọc trừ, phương tiện */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label
                          htmlFor={`prop-kg-${prop.id}`}
                          className="block text-xs font-bold text-slate-600 mb-1"
                        >
                          Cộng vào SỐ LƯỢNG THỰC TẾ NHẬN (cột U, kg)
                        </label>
                        <input
                          id={`prop-kg-${prop.id}`}
                          name={`propKg_${prop.id}`}
                          type="number"
                          value={addedKg}
                          onChange={(e) =>
                            handleChangeAddedNumbers(prop.id, {
                              addedKg: Math.max(0, Math.round(Number(e.target.value) || 0)),
                            })
                          }
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 max-sm:text-base sm:text-sm font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`prop-dep-${prop.id}`}
                          className="block text-xs font-bold text-slate-600 mb-1"
                        >
                          Cộng vào TRỪ CỌC (cột Q, VNĐ)
                        </label>
                        <input
                          id={`prop-dep-${prop.id}`}
                          name={`propDep_${prop.id}`}
                          type="number"
                          value={addedDeposit}
                          onChange={(e) =>
                            handleChangeAddedNumbers(prop.id, {
                              addedDeposit: Math.max(
                                0,
                                Math.round(Number(e.target.value) || 0)
                              ),
                            })
                          }
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 max-sm:text-base sm:text-sm font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`prop-veh-${prop.id}`}
                          className="block text-xs font-bold text-slate-600 mb-1"
                        >
                          Ghi vào PHƯƠNG TIỆN (cột S)
                        </label>
                        <input
                          id={`prop-veh-${prop.id}`}
                          name={`propVeh_${prop.id}`}
                          type="text"
                          value={vehiclesText.replace(/\n/g, ' | ')}
                          onChange={(e) =>
                            updateProposalById(prop.id, (p) => ({
                              ...p,
                              overrideVehiclesText: e.target.value.replace(/\s*\|\s*/g, '\n'),
                            }))
                          }
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Bảng các dòng trong HĐ để sửa trực tiếp NGÀY DỰ KIẾN (H) & TRẠNG THÁI (W) */}
                    {matchedGroup && prop.rowStates.length > 0 && (
                      <div className="rounded-xl border border-slate-200 overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100/80 px-3 py-2 border-b border-slate-200">
                          <span className="text-xs font-bold text-slate-800">
                            Cập nhật từng dòng của HĐ {matchedGroup.contractNo} (Sửa ngày dự kiến cột H &amp; Trạng thái cột W)
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSetAllGroupStatus(prop.id, 'HẾT HĐ')}
                              className="rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-emerald-800 ring-1 ring-emerald-300 hover:bg-emerald-50 cursor-pointer"
                            >
                              Tất cả → HẾT HĐ
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSetAllGroupStatus(prop.id, 'ĐANG NHẬN')}
                              className="rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-amber-800 ring-1 ring-amber-300 hover:bg-amber-50 cursor-pointer"
                            >
                              Tất cả → ĐANG NHẬN
                            </button>
                          </div>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-slate-600">
                              <tr>
                                <th className="px-3 py-2 font-bold">Dòng</th>
                                <th className="px-3 py-2 font-bold">SL HĐ (I)</th>
                                <th className="px-3 py-2 font-bold">Tiền cọc (N)</th>
                                <th className="px-3 py-2 font-bold">Đã nhận / Trừ cũ</th>
                                <th className="px-3 py-2 font-bold">
                                  Ngày nhận dự kiến (cột H)
                                </th>
                                <th className="px-3 py-2 font-bold">Trạng thái HĐ (cột W)</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {prop.rowStates.map((rs) => {
                                const isTarget = rs.rowNumber === prop.targetRowNumber;
                                return (
                                  <tr
                                    key={rs.rowNumber}
                                    className={isTarget ? 'bg-emerald-50/70' : 'bg-white'}
                                  >
                                    <td className="px-3 py-2 font-bold text-slate-900 whitespace-nowrap">
                                      #{rs.rowNumber}
                                      {isTarget && (
                                        <span className="ml-1.5 rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] font-black text-white">
                                          Ghi vào
                                        </span>
                                      )}
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap font-medium">
                                      {formatNumberVi(rs.contractKg)} kg
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap font-medium">
                                      {formatNumberVi(rs.depositTotal)} đ
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                                      {formatNumberVi(rs.existingReceivedKg)} kg &bull;{' '}
                                      {formatNumberVi(rs.existingDeductedDeposit)} đ
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-xs font-semibold text-slate-800">
                                          {rs.originalExpectedDateIso
                                            ? formatIsoToDmy(rs.originalExpectedDateIso)
                                            : '(trống)'}
                                        </span>
                                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                                          Giữ nguyên
                                        </span>
                                      </div>
                                    </td>
                                    <td className="px-3 py-2">
                                      <select
                                        aria-label={`Trạng thái dòng ${rs.rowNumber}`}
                                        value={rs.newStatus}
                                        onChange={(e) =>
                                          handleUpdateRowState(prop.id, rs.rowNumber, {
                                            newStatus: e.target.value,
                                          })
                                        }
                                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-900"
                                      >
                                        <option value="MỚI">MỚI</option>
                                        <option value="ĐANG NHẬN">ĐANG NHẬN</option>
                                        <option value="HẾT HĐ">HẾT HĐ</option>
                                      </select>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {/* Mục kiểm tra các chuyến 00 / mua ngoài cùng ngày */}
          {riceExtraction && riceExtraction.outsideOrNoContractSlips.length > 0 && (
            <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200 shadow-xs">
              <button
                type="button"
                onClick={() => setShowOutsideTrips((v) => !v)}
                className="flex w-full items-center justify-between text-left cursor-pointer"
              >
                <span className="text-sm font-bold text-slate-800">
                  Các chuyến mua ngoài / ghi số HĐ &ldquo;00&rdquo; trong ngày{' '}
                  {formatIsoToDmy(targetDateIso)} (
                  {riceExtraction.outsideOrNoContractSlips.length} chuyến — không trừ HĐ)
                </span>
                <span className="text-xs font-bold text-blue-700">
                  {showOutsideTrips ? 'Thu gọn ▲' : 'Xem chi tiết ▼'}
                </span>
              </button>

              {showOutsideTrips && (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-2.5 py-1.5">Nguồn</th>
                        <th className="px-2.5 py-1.5">Số HĐ</th>
                        <th className="px-2.5 py-1.5">Khách hàng</th>
                        <th className="px-2.5 py-1.5">Phương tiện</th>
                        <th className="px-2.5 py-1.5">Loại lúa</th>
                        <th className="px-2.5 py-1.5">Số lượng</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {riceExtraction.outsideOrNoContractSlips.map((s) => (
                        <tr key={s.id}>
                          <td className="px-2.5 py-1.5 font-bold">
                            {s.source === 'fresh' ? 'Tươi' : 'Khô'}
                          </td>
                          <td className="px-2.5 py-1.5">{s.soHd || '(trống)'}</td>
                          <td className="px-2.5 py-1.5 font-semibold">{s.nhaCungCap}</td>
                          <td className="px-2.5 py-1.5">{s.phuongTien}</td>
                          <td className="px-2.5 py-1.5">{s.loaiLua}</td>
                          <td className="px-2.5 py-1.5 font-bold">
                            {formatNumberVi(s.soLuongKg)} kg
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Xem thử Báo Cáo Hợp Đồng sau khi trừ */}
      {previewReport && (
        <section className="rounded-2xl bg-white p-4 sm:p-5 ring-2 ring-emerald-400 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Xem thử Báo Cáo Hợp Đồng từ file sau khi trừ
              </h2>
              <p className="text-xs text-slate-600">
                Tổng kế hoạch còn mở từ ngày mai ({formatIsoToDmy(addDaysIso(todayIso, 1))}):{' '}
                <strong>{formatNumberVi(previewReport.totalKg)} kg</strong> ({previewReport.days.length}{' '}
                ngày).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPreviewReport(null)}
              className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              Đóng xem thử
            </button>
          </div>
          <pre className="max-h-96 overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-3.5 text-xs text-slate-800 ring-1 ring-slate-200">
            {previewReport.reportText}
          </pre>
        </section>
      )}

      {/* Sổ phiếu đã trừ trước đó (ngày dd/mm) */}
      {ledgerEntries.length > 0 && (
        <section className="rounded-2xl bg-white p-4 sm:p-5 ring-1 ring-slate-200 shadow-xs space-y-3">
          <button
            type="button"
            onClick={() => setShowLedgerSection((v) => !v)}
            className="flex w-full items-center justify-between text-left cursor-pointer"
          >
            <span className="text-sm font-bold text-slate-800">
              🔒 Phiếu đã trừ trước đó trong sổ (ngày {formatIsoToDmy(targetDateIso)} —{' '}
              {ledgerEntries.length} phiếu)
            </span>
            <span className="text-xs font-bold text-blue-700">
              {showLedgerSection ? 'Thu gọn ▲' : 'Xem chi tiết ▼'}
            </span>
          </button>

          {showLedgerSection && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-2.5 py-1.5">Nguồn</th>
                    <th className="px-2.5 py-1.5">Nhà cung cấp</th>
                    <th className="px-2.5 py-1.5">Số HĐ</th>
                    <th className="px-2.5 py-1.5">HĐ đã ghép</th>
                    <th className="px-2.5 py-1.5 text-right">Số kg</th>
                    <th className="px-2.5 py-1.5 text-right">Trừ cọc</th>
                    <th className="px-2.5 py-1.5">Người ghi</th>
                    {userRole === 'admin' && <th className="px-2.5 py-1.5 text-right">Thao tác</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledgerEntries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-2.5 py-1.5 font-bold">
                        {entry.source === 'fresh' ? 'Tươi' : entry.source === 'dry' ? 'Khô' : entry.source}
                      </td>
                      <td className="px-2.5 py-1.5 font-semibold">{entry.supplier}</td>
                      <td className="px-2.5 py-1.5">{entry.contract_no}</td>
                      <td className="px-2.5 py-1.5 text-slate-600">{entry.matched_group_name}</td>
                      <td className="px-2.5 py-1.5 text-right font-bold">
                        {formatNumberVi(entry.kg)} kg
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-bold">
                        {formatNumberVi(entry.deposit)} đ
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-500">{entry.committed_by}</td>
                      {userRole === 'admin' && (
                        <td className="px-2.5 py-1.5 text-right">
                          <button
                            type="button"
                            disabled={revertingLedgerId === entry.id}
                            onClick={() => void handleRevertLedgerEntry(entry)}
                            className="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                          >
                            {revertingLedgerId === entry.id ? 'Đang gỡ...' : 'Gỡ khỏi sổ'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Hộp xác nhận trước khi xuất */}
      {showExportConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 sm:p-6 shadow-xl ring-1 ring-slate-200 space-y-4">
            <div className="space-y-1">
              <h3 className="text-base sm:text-lg font-black text-slate-900">
                Xác nhận xuất File Hợp Đồng Đã Trừ
              </h3>
              <p className="text-xs text-slate-600">
                Hệ thống sẽ kiểm tra đối chiếu từng ô sau khi vá trước khi cho tải file và ghi nhớ vào sổ ngày{' '}
                <strong>{formatIsoToDmy(targetDateIso)}</strong>.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-slate-50 p-3.5 text-xs ring-1 ring-slate-200">
              <div>
                <div className="text-slate-500">Số hợp đồng sẽ trừ</div>
                <div className="text-base font-black text-slate-900">
                  {summaryStats.activeCount} HĐ
                </div>
              </div>
              <div>
                <div className="text-slate-500">Tổng lượng thực nhận</div>
                <div className="text-base font-black text-emerald-800">
                  {formatNumberVi(summaryStats.totalKg)} kg
                </div>
              </div>
              <div>
                <div className="text-slate-500">Tổng trừ cọc</div>
                <div className="text-base font-black text-blue-800">
                  {formatNumberVi(summaryStats.totalDeposit)} đ
                </div>
              </div>
              <div>
                <div className="text-slate-500">Đề xuất có cảnh báo đã tích</div>
                <div className="text-base font-black text-amber-700">
                  {summaryStats.warnCount} cảnh báo · {summaryStats.dangerCount} nguy hiểm
                </div>
              </div>
            </div>

            {/* Đối chiếu tổng ngày 2 File Lúa <-> File Hợp Đồng trước khi xuất */}
            <div
              className={`rounded-xl p-3 text-xs ring-1 space-y-2 ${
                dayReconciliation.isMatched
                  ? 'bg-emerald-50 text-emerald-950 ring-emerald-300'
                  : 'bg-amber-50 text-amber-950 ring-amber-300'
              }`}
            >
              <div className="font-black">
                {dayReconciliation.isMatched
                  ? `✅ Đối chiếu ngày ${formatIsoToDmy(targetDateIso)}: Khớp 100% với 2 file lúa`
                  : `⚠️ Đối chiếu ngày ${formatIsoToDmy(targetDateIso)}: Chưa khớp với 2 file lúa`}
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <div>Tổng 2 file lúa (có HĐ):</div>
                <div className="text-right font-bold">
                  {formatNumberVi(dayReconciliation.riceTotalKg)} kg ·{' '}
                  {formatNumberVi(dayReconciliation.riceTotalDeposit)} đ
                </div>
                <div>Đã trừ sẵn + Sẽ điền thêm:</div>
                <div className="text-right font-bold">
                  {formatNumberVi(dayReconciliation.contractAfterExportKg)} kg ·{' '}
                  {formatNumberVi(dayReconciliation.contractAfterExportDeposit)} đ
                </div>
                {!dayReconciliation.isMatched && (
                  <>
                    <div className="font-bold text-rose-800">Chênh lệch còn thiếu/dư:</div>
                    <div className="text-right font-black text-rose-800">
                      {dayReconciliation.diffKg > 0 ? '+' : ''}
                      {formatNumberVi(dayReconciliation.diffKg)} kg ·{' '}
                      {dayReconciliation.diffDeposit > 0 ? '+' : ''}
                      {formatNumberVi(dayReconciliation.diffDeposit)} đ
                    </div>
                  </>
                )}
              </div>
              {!dayReconciliation.isMatched && dayReconciliation.missingItems.length > 0 && (
                <div className="rounded-lg bg-white/80 p-2 text-[11px] space-y-0.5 ring-1 ring-amber-200 max-h-24 overflow-y-auto">
                  <div className="font-bold">Các mục chưa được tính vào lần xuất này:</div>
                  {dayReconciliation.missingItems.map((m) => (
                    <div key={m.proposalId}>
                      • {m.supplier} (HĐ {m.contractNo}): {formatNumberVi(m.kg)} kg ·{' '}
                      {formatNumberVi(m.deposit)} đ — <em>{m.reason}</em>
                    </div>
                  ))}
                </div>
              )}
              {!dayReconciliation.isMatched && (
                <label className="flex items-start gap-2 cursor-pointer font-semibold pt-1">
                  <input
                    type="checkbox"
                    checked={reconcileMismatchConfirmed}
                    onChange={(e) => setReconcileMismatchConfirmed(e.target.checked)}
                    className="mt-0.5 size-4 accent-amber-700"
                  />
                  <span>
                    Tôi đã kiểm tra phần chênh lệch so với 2 file lúa và vẫn muốn xuất file này.
                  </span>
                </label>
              )}
            </div>

            {ledgerLoadError && (
              <div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-950 ring-1 ring-rose-300 space-y-2">
                <div className="font-bold">
                  ⚠️ Không đọc được sổ phiếu đã trừ: {ledgerLoadError}
                </div>
                <label className="flex items-start gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={ledgerErrorConfirmed}
                    onChange={(e) => setLedgerErrorConfirmed(e.target.checked)}
                    className="mt-0.5 size-4 accent-rose-700"
                  />
                  <span>
                    Tôi xác nhận không đọc được sổ phiếu đã trừ và tự kiểm tra để tránh trừ trùng.
                  </span>
                </label>
              </div>
            )}

            {summaryStats.dangerCount > 0 && (
              <div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-950 ring-2 ring-rose-400 space-y-2">
                <div className="font-black">
                  ⛔ Có {summaryStats.dangerCount} đề xuất đang bị gắn cờ NGUY HIỂM (trừ vượt sản lượng hoặc vượt tổng cọc).
                </div>
                <label className="flex items-start gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={dangerConfirmed}
                    onChange={(e) => setDangerConfirmed(e.target.checked)}
                    className="mt-0.5 size-4 accent-rose-700"
                  />
                  <span>Tôi xác nhận vẫn trừ vượt</span>
                </label>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowExportConfirmModal(false)}
                disabled={isExporting}
                className="rounded-xl bg-slate-100 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmAndExport()}
                disabled={
                  isExporting ||
                  (summaryStats.dangerCount > 0 && !dangerConfirmed) ||
                  (Boolean(ledgerLoadError) && !ledgerErrorConfirmed) ||
                  (!dayReconciliation.isMatched && !reconcileMismatchConfirmed)
                }
                className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                {isExporting ? 'Đang kiểm tra & xuất...' : 'Xác nhận xuất & ghi sổ'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
