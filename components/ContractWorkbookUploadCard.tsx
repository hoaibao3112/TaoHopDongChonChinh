'use client';

import React, { useEffect, useState } from 'react';
import { Download, History, Upload } from 'lucide-react';
import {
  downloadContractWorkbookFromUrl,
  formatWorkbookBytes,
  formatWorkbookTimestampVi,
} from '@/lib/contract-workbook/client-download';
import ContractWorkbookHistoryPanel from '@/components/ContractWorkbookHistoryPanel';

type ActiveInfo = {
  hasActiveFile: boolean;
  fileName: string | null;
  fileSizeBytes: number | null;
  uploadedAt: string | null;
  uploadedBy: string | null;
  canUpload: boolean;
};

export default function ContractWorkbookUploadCard() {
  const [info, setInfo] = useState<ActiveInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    fetch('/api/bao-cao-hop-dong/upload', { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json();
        if (res.ok && json.success) setInfo(json.data as ActiveInfo);
        else setMessage({ type: 'err', text: json.error || 'Không tải được thông tin file.' });
      })
      .catch(() => setMessage({ type: 'err', text: 'Không tải được thông tin file.' }));
  }, []);

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const ok = window.confirm(
      `Nạp "${file.name}" làm dữ liệu hiện tại?\nDữ liệu cũ sẽ được lưu vào lịch sử trước khi bị thay thế.`
    );
    if (!ok) return;

    setBusy(true);
    setMessage(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/bao-cao-hop-dong/upload', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Nạp file thất bại.');
      setInfo(json.data as ActiveInfo);
      setHistoryRefreshKey((k) => k + 1);
      setMessage({ type: 'ok', text: 'Đã cập nhật dữ liệu. Tải lại trang để xem số liệu mới.' });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Nạp file thất bại.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadCurrent = async () => {
    setIsDownloading(true);
    setMessage(null);
    try {
      const savedName = await downloadContractWorkbookFromUrl(
        '/api/bao-cao-hop-dong/sample?download=1',
        info?.fileName || 'HỢP ĐỒNG LÚA NĂM 2026.xlsx'
      );
      setMessage({ type: 'ok', text: `Đã tải về máy file "${savedName}"` });
    } catch (err) {
      setMessage({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Không tải được file hợp đồng đang dùng về máy.',
      });
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <section className="mb-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-sm font-black text-slate-900">Dữ liệu hợp đồng đang dùng</h2>
          {info?.hasActiveFile ? (
            <p className="mt-1 break-all text-xs text-slate-700">
              <strong>{info.fileName}</strong>
              {info.fileSizeBytes ? ` · ${formatWorkbookBytes(info.fileSizeBytes)}` : ''}
              {info.uploadedAt
                ? ` · cập nhật ${formatWorkbookTimestampVi(info.uploadedAt)}`
                : ''}
              {info.uploadedBy ? ` · bởi ${info.uploadedBy}` : ''}
            </p>
          ) : (
            <p className="mt-1 text-xs text-slate-500">
              Chưa nạp file nào. Đang dùng file mẫu trên máy chủ.
            </p>
          )}
          <p className="mt-1 text-[11px] text-slate-500">
            Dữ liệu được giữ nguyên cho đến khi có file mới được nạp.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleDownloadCurrent()}
            disabled={isDownloading || busy}
            className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-white py-2 pr-3 pl-2 text-xs font-bold text-emerald-800 ring-1 ring-inset ring-emerald-600/25 hover:bg-emerald-50 disabled:opacity-60"
          >
            <Download className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">
              {isDownloading ? 'Đang tải...' : 'Tải file về (.xlsx)'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            aria-expanded={showHistory}
            className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 pr-3 pl-2 text-xs font-bold ring-1 ring-inset ${
              showHistory
                ? 'bg-slate-900 text-white ring-slate-900'
                : 'bg-slate-50 text-slate-700 ring-slate-950/10 hover:bg-slate-100'
            }`}
          >
            <History className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">Lịch sử file</span>
          </button>

          {info?.canUpload ? (
            <label
              className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 pr-3 pl-2.5 text-xs font-bold text-white hover:bg-emerald-700 ${
                busy ? 'pointer-events-none opacity-60' : ''
              }`}
            >
              <Upload className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">
                {busy ? 'Đang nạp...' : 'Nạp file hợp đồng mới'}
              </span>
              <input
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={onPick}
                disabled={busy}
              />
            </label>
          ) : (
            info && (
              <p className="text-xs text-slate-500">Chỉ admin hoặc phòng hợp đồng được nạp file.</p>
            )
          )}
        </div>
      </div>

      {showHistory && (
        <ContractWorkbookHistoryPanel
          activeFile={info?.hasActiveFile ? info : null}
          refreshKey={historyRefreshKey}
          onNotify={(text) => setMessage({ type: 'ok', text })}
          onError={(text) => setMessage({ type: 'err', text })}
        />
      )}

      {message && (
        <p
          className={`rounded-lg px-3 py-2 text-xs font-semibold ${
            message.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
              : 'bg-rose-50 text-rose-800 ring-1 ring-rose-200'
          }`}
        >
          {message.text}
        </p>
      )}
    </section>
  );
}
