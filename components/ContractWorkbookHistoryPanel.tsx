'use client';

import React, { useEffect, useState } from 'react';
import { Download, Eye, History, RefreshCw } from 'lucide-react';
import type { ContractBackupMetadata } from '@/lib/contract-deduction/types';
import {
  downloadContractWorkbookFromUrl,
  fetchWorkbookBinary,
  formatWorkbookBytes,
  formatWorkbookTimestampVi,
} from '@/lib/contract-workbook/client-download';

export interface ActiveWorkbookSummary {
  fileName: string | null;
  fileSizeBytes?: number | null;
  uploadedAt?: string | null;
  uploadedBy?: string | null;
}

interface ContractWorkbookHistoryPanelProps {
  activeFile?: ActiveWorkbookSummary | null;
  refreshKey?: number;
  onPreviewBackup?: (payload: {
    buffer: ArrayBuffer;
    fileName: string;
    createdAt: string;
  }) => void;
  onNotify?: (msg: string) => void;
  onError?: (msg: string) => void;
}

async function requestBackupHistory(): Promise<ContractBackupMetadata[]> {
  const res = await fetch(`/api/contract-deduction/backups?t=${Date.now()}`, {
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => null)) as {
    success?: boolean;
    error?: string;
    backups?: ContractBackupMetadata[];
  } | null;

  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `Không tải được lịch sử file (HTTP ${res.status}).`);
  }

  return Array.isArray(json.backups) ? json.backups : [];
}

export default function ContractWorkbookHistoryPanel({
  activeFile,
  refreshKey = 0,
  onPreviewBackup,
  onNotify,
  onError,
}: ContractWorkbookHistoryPanelProps) {
  const [backups, setBackups] = useState<ContractBackupMetadata[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    requestBackupHistory()
      .then((list) => {
        if (!active) return;
        setBackups(list);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Không tải được danh sách các bản file hợp đồng đã lưu.'
        );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const handleRefresh = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const list = await requestBackupHistory();
      setBackups(list);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Không tải được danh sách các bản file hợp đồng đã lưu.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownloadActive = async () => {
    setBusyAction('active');
    try {
      const savedName = await downloadContractWorkbookFromUrl(
        '/api/bao-cao-hop-dong/sample?download=1',
        activeFile?.fileName || 'HỢP ĐỒNG LÚA NĂM 2026.xlsx'
      );
      onNotify?.(`Đã tải về máy file "${savedName}"`);
    } catch (err) {
      onError?.(
        err instanceof Error
          ? err.message
          : 'Không tải được file hợp đồng hiện tại trên hệ thống.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadBackup = async (bk: ContractBackupMetadata) => {
    setBusyAction(`download:${bk.id}`);
    try {
      const savedName = await downloadContractWorkbookFromUrl(
        `/api/contract-deduction/backups/${encodeURIComponent(bk.id)}`,
        bk.fileName
      );
      onNotify?.(`Đã tải bản sao lưu "${savedName}" về máy`);
    } catch (err) {
      onError?.(
        err instanceof Error ? err.message : 'Không tải được bản sao lưu hợp đồng.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handlePreviewBackup = async (bk: ContractBackupMetadata) => {
    if (!onPreviewBackup) return;
    setBusyAction(`preview:${bk.id}`);
    try {
      const { blob, fileName } = await fetchWorkbookBinary(
        `/api/contract-deduction/backups/${encodeURIComponent(bk.id)}`,
        bk.fileName
      );
      const buffer = await blob.arrayBuffer();
      onPreviewBackup({
        buffer,
        fileName,
        createdAt: bk.createdAt,
      });
    } catch (err) {
      onError?.(
        err instanceof Error ? err.message : 'Không mở xem được bản sao lưu hợp đồng.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const activeName = activeFile?.fileName || 'HỢP ĐỒNG LÚA NĂM 2026.xlsx';
  const activeMetaParts = [
    formatWorkbookBytes(activeFile?.fileSizeBytes),
    activeFile?.uploadedAt
      ? `cập nhật ${formatWorkbookTimestampVi(activeFile.uploadedAt)}`
      : '',
    activeFile?.uploadedBy ? `bởi ${activeFile.uploadedBy}` : '',
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-3 border-t border-zinc-950/8 pt-3">
      {/* Bản hiện tại trên hệ thống */}
      <div className="flex flex-col gap-2.5 rounded-xl bg-emerald-50/70 p-3 ring-1 ring-inset ring-emerald-600/20 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-emerald-900">
            Bản hợp đồng đang dùng trên hệ thống
          </div>
          <div className="mt-0.5 truncate text-xs font-semibold text-zinc-900">
            {activeName}
          </div>
          <div className="mt-0.5 text-xs text-zinc-600">
            {activeMetaParts.length > 0
              ? activeMetaParts.join(' · ')
              : 'Bấm tải về để lấy lại nguyên bản Excel gốc đang chạy trên web.'}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleDownloadActive()}
          disabled={busyAction !== null}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 py-2 pr-3 pl-2 sm:py-1.5 sm:pr-2.5 sm:pl-1.5 text-sm sm:text-xs font-semibold text-white ring-1 ring-emerald-700 cursor-pointer disabled:opacity-50"
        >
          <Download className="size-4 sm:size-3.5 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap">
            {busyAction === 'active' ? 'Đang tải...' : 'Tải bản hiện tại (.xlsx)'}
          </span>
        </button>
      </div>

      {/* Lịch sử các bản đã lưu trước đó */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
            <History className="size-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
            <span>Các bản cũ đã lưu trên hệ thống ({backups.length})</span>
          </div>

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isLoading || busyAction !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white hover:bg-zinc-50 py-1.5 pr-2.5 pl-1.5 text-xs font-semibold text-zinc-700 ring-1 ring-inset ring-zinc-950/10 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`size-3.5 shrink-0 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Làm mới</span>
          </button>
        </div>

        {loadError && (
          <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 ring-1 ring-inset ring-rose-600/20">
            {loadError}
          </div>
        )}

        {isLoading && backups.length === 0 ? (
          <div className="rounded-xl bg-zinc-50 px-3 py-4 text-center text-xs text-zinc-500 ring-1 ring-inset ring-zinc-950/6">
            Đang tải danh sách các bản hợp đồng đã lưu...
          </div>
        ) : backups.length === 0 && !loadError ? (
          <div className="rounded-xl bg-zinc-50 px-3 py-4 text-center text-xs text-zinc-500 ring-1 ring-inset ring-zinc-950/6">
            Chưa có bản cũ nào được lưu. Mỗi lần cập nhật file hệ thống mới, bản trước đó sẽ tự động được giữ lại tối đa 15 bản tại đây.
          </div>
        ) : (
          <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-0.5">
            {backups.map((bk) => {
              const isDownloading = busyAction === `download:${bk.id}`;
              const isPreviewing = busyAction === `preview:${bk.id}`;
              const metaParts = [
                formatWorkbookTimestampVi(bk.createdAt),
                formatWorkbookBytes(bk.fileSizeBytes),
                bk.createdBy ? `bởi ${bk.createdBy}` : '',
                bk.sourceNote || '',
              ].filter(Boolean);

              return (
                <div
                  key={bk.id}
                  className="flex flex-col gap-2 rounded-xl bg-zinc-50 px-3 py-2.5 ring-1 ring-inset ring-zinc-950/8 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-zinc-900">
                      {bk.fileName}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-zinc-500">
                      {metaParts.join(' · ')}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {onPreviewBackup && (
                      <button
                        type="button"
                        onClick={() => void handlePreviewBackup(bk)}
                        disabled={busyAction !== null}
                        className="inline-flex items-center gap-1 rounded-lg bg-white hover:bg-zinc-100 py-1.5 pr-2.5 pl-1.5 text-xs font-semibold text-zinc-700 ring-1 ring-inset ring-zinc-950/10 cursor-pointer disabled:opacity-50"
                      >
                        <Eye className="size-3.5 shrink-0" aria-hidden="true" />
                        <span className="whitespace-nowrap">
                          {isPreviewing ? 'Đang mở...' : 'Xem báo cáo'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleDownloadBackup(bk)}
                      disabled={busyAction !== null}
                      className="inline-flex items-center gap-1 rounded-lg bg-white hover:bg-zinc-100 py-1.5 pr-2.5 pl-1.5 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/25 cursor-pointer disabled:opacity-50"
                    >
                      <Download className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="whitespace-nowrap">
                        {isDownloading ? 'Đang tải...' : 'Tải về (.xlsx)'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
