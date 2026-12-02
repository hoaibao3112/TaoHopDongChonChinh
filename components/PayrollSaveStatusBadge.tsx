'use client';

import React from 'react';
import { SaveStatus } from '@/hooks/usePayrollAutoSave';

interface PayrollSaveStatusBadgeProps {
  status: SaveStatus;
  lastSavedAt: string | null;
  error: string | null;
  onRetry?: () => void;
  onReset?: () => void;
}

function formatTimeVN(iso: string | null): string {
  if (!iso) return '';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function PayrollSaveStatusBadge({
  status,
  lastSavedAt,
  error,
  onRetry,
  onReset,
}: PayrollSaveStatusBadgeProps) {
  const timeText = formatTimeVN(lastSavedAt);

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      {status === 'hydrating' && (
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-600">
          <span>⏳</span>
          <span>Đang đồng bộ dữ liệu...</span>
        </span>
      )}

      {status === 'saving' && (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 animate-pulse">
          <span>💾</span>
          <span>Đang lưu tự động...</span>
        </span>
      )}

      {status === 'saved' && (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
          <span>✅</span>
          <span>Đã lưu{timeText ? ` (${timeText})` : ''}</span>
        </span>
      )}

      {status === 'idle' && (
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-500">
          <span>💾</span>
          <span>Tự động lưu khi sửa</span>
        </span>
      )}

      {status === 'error' && (
        <span
          title={error || 'Lỗi đồng bộ'}
          className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-800"
        >
          <span>⚠️</span>
          <span>Lưu tạm trên máy</span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded bg-rose-700 px-1.5 py-0.5 text-[10px] font-black text-white hover:bg-rose-800 cursor-pointer"
            >
              Lưu lại
            </button>
          )}
        </span>
      )}

      {onReset && (
        <button
          type="button"
          onClick={() => {
            if (
              window.confirm(
                'Xóa dữ liệu đã chỉnh sửa của tháng này để nạp lại mặc định từ file gốc?'
              )
            ) {
              onReset();
            }
          }}
          title="Xóa bản chỉnh sửa tháng này, quay về dữ liệu mặc định từ file gốc"
          className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
        >
          <span>🔄</span>
          <span>Mặc định gốc</span>
        </button>
      )}
    </div>
  );
}
