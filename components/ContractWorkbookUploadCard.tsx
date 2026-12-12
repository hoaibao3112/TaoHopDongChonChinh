'use client';

import React, { useEffect, useState } from 'react';

type ActiveInfo = {
  hasActiveFile: boolean;
  fileName: string | null;
  fileSizeBytes: number | null;
  uploadedAt: string | null;
  uploadedBy: string | null;
  canUpload: boolean;
};

function formatBytes(n: number | null): string {
  if (!n) return '';
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ContractWorkbookUploadCard() {
  const [info, setInfo] = useState<ActiveInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    fetch('/api/bao-cao-hop-dong/upload', { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json();
        if (res.ok && json.success) setInfo(json.data as ActiveInfo);
        else setMessage({ type: 'err', text: json.error || 'Không tải được thông tin file' });
      })
      .catch(() => setMessage({ type: 'err', text: 'Không tải được thông tin file' }));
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
      if (!res.ok || !json.success) throw new Error(json.error || 'Nạp file thất bại');
      setInfo(json.data as ActiveInfo);
      setMessage({ type: 'ok', text: 'Đã cập nhật dữ liệu. Tải lại trang để xem số liệu mới.' });
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Nạp file thất bại' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-sm font-black text-slate-900">📥 Dữ liệu hợp đồng đang dùng</h2>
          {info?.hasActiveFile ? (
            <p className="mt-1 break-all text-xs text-slate-700">
              <strong>{info.fileName}</strong>
              {info.fileSizeBytes ? ` · ${formatBytes(info.fileSizeBytes)}` : ''}
              {info.uploadedAt
                ? ` · nạp lúc ${new Date(info.uploadedAt).toLocaleString('vi-VN')}`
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

        {info?.canUpload ? (
          <label
            className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 ${
              busy ? 'pointer-events-none opacity-60' : ''
            }`}
          >
            {busy ? 'Đang nạp...' : 'Nạp file hợp đồng mới'}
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

      {message && (
        <p
          className={`mt-3 rounded-lg px-3 py-2 text-xs font-semibold ${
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