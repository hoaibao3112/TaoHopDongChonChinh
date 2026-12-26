'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { SaveStatus } from '@/hooks/usePayrollAutoSave';
import type { PayrollTabKey } from '@/lib/rice-payroll/state-store';
import type { PayrollExportRecord } from '@/lib/rice-payroll/history-store';

interface PayrollSaveStatusBadgeProps {
  status: SaveStatus;
  lastSavedAt: string | null;
  error: string | null;
  onRetry?: () => void;
  onReset?: () => void;
  tabKey?: PayrollTabKey;
  monthKey?: string;
  sourceType?: 'db' | 'sample';
  sourceFileName?: string;
  onResetToSampleMaster?: () => void;
  onSaveVersion?: (note?: string) => Promise<boolean | void> | boolean | void;
  onRestoreSnapshot?: (snapshot: unknown, record: PayrollExportRecord) => void;
  onRedownloadExport?: (exportPayload: unknown, record: PayrollExportRecord) => Promise<void> | void;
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

function formatDateTimeVN(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function PayrollSaveStatusBadge({
  status,
  lastSavedAt,
  error,
  onRetry,
  onReset,
  tabKey,
  monthKey,
  sourceType,
  sourceFileName,
  onResetToSampleMaster,
  onSaveVersion,
  onRestoreSnapshot,
  onRedownloadExport,
}: PayrollSaveStatusBadgeProps) {
  const timeText = formatTimeVN(lastSavedAt);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [savingVersion, setSavingVersion] = useState(false);
  const [versionFeedback, setVersionFeedback] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyItems, setHistoryItems] = useState<PayrollExportRecord[]>([]);
  const [savedMonths, setSavedMonths] = useState<string[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    if (!tabKey) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await fetch(
        `/api/rice-payroll/history?tab=${encodeURIComponent(tabKey)}`,
        { cache: 'no-store' }
      );
      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        items?: PayrollExportRecord[];
        savedMonths?: string[];
      };
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Không thể tải lịch sử đã lưu');
      }
      setHistoryItems(data.items || []);
      setSavedMonths(data.savedMonths || []);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Lỗi tải lịch sử');
    } finally {
      setHistoryLoading(false);
    }
  }, [tabKey]);

  useEffect(() => {
    if (!historyOpen) return;
    const t = setTimeout(() => {
      void loadHistory();
    }, 0);
    return () => clearTimeout(t);
  }, [historyOpen, loadHistory]);

  const handleRestore = async (id: string) => {
    if (!onRestoreSnapshot) return;
    if (!window.confirm('Khôi phục dữ liệu từ bản đã lưu này vào bảng làm việc hiện tại?')) {
      return;
    }
    setBusyId(id);
    try {
      const res = await fetch(`/api/rice-payroll/history?id=${encodeURIComponent(id)}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as { success?: boolean; item?: PayrollExportRecord; error?: string };
      if (!res.ok || !data.success || !data.item) {
        throw new Error(data.error || 'Không tìm thấy snapshot');
      }
      onRestoreSnapshot(data.item.stateSnapshot, data.item);
      setHistoryOpen(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Lỗi khôi phục');
    } finally {
      setBusyId(null);
    }
  };

  const handleRedownload = async (id: string) => {
    if (!onRedownloadExport) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/rice-payroll/history?id=${encodeURIComponent(id)}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as { success?: boolean; item?: PayrollExportRecord; error?: string };
      if (!res.ok || !data.success || !data.item) {
        throw new Error(data.error || 'Không tìm thấy dữ liệu xuất');
      }
      await onRedownloadExport(data.item.exportPayload, data.item);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Lỗi tải lại file Excel');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Xóa bản ghi lịch sử này?')) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/rice-payroll/history?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Không thể xóa bản ghi');
      setHistoryItems((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Lỗi xóa');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveVersionClick = async () => {
    if (!onSaveVersion || savingVersion) return;
    const note = window.prompt(
      'Nhập ghi chú cho phiên bản muốn lưu (để trống nếu dùng thời gian hiện tại):',
      ''
    );
    if (note === null) return;
    setSavingVersion(true);
    setVersionFeedback(null);
    try {
      const ok = await onSaveVersion(note.trim() || undefined);
      if (ok !== false) {
        setVersionFeedback('Đã lưu phiên bản!');
        setTimeout(() => setVersionFeedback(null), 2500);
        if (historyOpen) void loadHistory();
      }
    } finally {
      setSavingVersion(false);
    }
  };

  return (
    <>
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

        {sourceType && (
          <span
            title={sourceFileName || ''}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
              sourceType === 'db'
                ? 'border-sky-200 bg-sky-50 text-sky-800'
                : 'border-slate-200 bg-slate-50 text-slate-600'
            }`}
          >
            <span>{sourceType === 'db' ? '🗄️' : '📄'}</span>
            <span className="max-w-[180px] truncate">
              {sourceType === 'db'
                ? `DB: ${sourceFileName || 'File đã nạp'}`
                : 'Dữ liệu mẫu gốc'}
            </span>
            {sourceType === 'db' && onResetToSampleMaster && (
              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      'Xóa file lúa đã nạp trong DB và quay về file mẫu gốc?'
                    )
                  ) {
                    onResetToSampleMaster();
                  }
                }}
                className="ml-1 rounded bg-sky-700 px-1.5 py-0.5 text-[10px] font-black text-white hover:bg-sky-800 cursor-pointer"
                title="Khôi phục về file mẫu gốc"
              >
                Về mẫu
              </button>
            )}
          </span>
        )}

        {tabKey && onSaveVersion && (
          <button
            type="button"
            disabled={savingVersion}
            onClick={() => void handleSaveVersionClick()}
            className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-50 cursor-pointer"
            title="Chốt và lưu lại phiên bản hiện tại vào Lịch sử để dễ khôi phục sau này"
          >
            <span>📸</span>
            <span>{savingVersion ? 'Đang lưu...' : versionFeedback || 'Lưu phiên bản'}</span>
          </button>
        )}

        {tabKey && (
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
            title="Xem lịch sử các lần đã xuất Excel, phiên bản đã chốt & khôi phục dữ liệu từ DB"
          >
            <span>📜</span>
            <span>Lịch sử đã lưu</span>
          </button>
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

      {historyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-2xs"
          onClick={() => setHistoryOpen(false)}
        >
          <div
            className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-3xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-4">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  📜 Lịch Sử Xuất Excel &amp; Dữ Liệu Đã Lưu (DB)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tab: <span className="font-bold text-slate-700">{tabKey}</span>
                  {monthKey ? ` · Tháng đang xem: ${monthKey}` : ''}
                  {savedMonths.length > 0 && (
                    <span> · Tháng có dữ liệu DB: {savedMonths.join(', ')}</span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {historyLoading ? (
                <div className="py-12 text-center text-sm font-semibold text-slate-500">
                  ⏳ Đang tải lịch sử từ cơ sở dữ liệu...
                </div>
              ) : historyError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
                  ⚠️ {historyError}
                </div>
              ) : historyItems.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Chưa có bản ghi xuất Excel nào được lưu cho tab này. Hãy bấm <strong>Xuất Excel</strong> để tự động lưu lịch sử vào DB.
                </div>
              ) : (
                historyItems.map((item) => {
                  const isBusy = busyId === item.id;
                  const entryType = item.summary?.entryType ?? 'export';
                  const typeBadgeCls =
                    entryType === 'manual_snapshot'
                      ? 'bg-sky-100 text-sky-800 border-sky-200'
                      : entryType === 'pre_upload_backup'
                      ? 'bg-amber-100 text-amber-800 border-amber-200'
                      : 'bg-emerald-100 text-emerald-800 border-emerald-200';
                  const typeLabel =
                    entryType === 'manual_snapshot'
                      ? 'Lưu phiên bản'
                      : entryType === 'pre_upload_backup'
                      ? 'Dự phòng tự động'
                      : 'Xuất Excel';
                  const canRedownload =
                    Boolean(onRedownloadExport) &&
                    entryType !== 'manual_snapshot' &&
                    entryType !== 'pre_upload_backup';
                  const tonsText =
                    typeof item.summary?.totalTons === 'number'
                      ? `${item.summary.totalTons.toLocaleString('vi-VN')} tấn`
                      : null;
                  const moneyText =
                    typeof item.summary?.totalAmount === 'number'
                      ? `${item.summary.totalAmount.toLocaleString('vi-VN')} đ`
                      : null;
                  const batchText =
                    typeof item.summary?.totalBatches === 'number'
                      ? `${item.summary.totalBatches} mẻ`
                      : typeof item.summary?.rowCount === 'number'
                      ? `${item.summary.rowCount} dòng`
                      : null;

                  return (
                    <div
                      key={item.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-indigo-600 px-2 py-0.5 text-[11px] font-black text-white">
                            {item.monthKey}
                          </span>
                          <span
                            className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold ${typeBadgeCls}`}
                          >
                            {typeLabel}
                          </span>
                          {item.facilityKey && (
                            <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                              {item.facilityKey}
                            </span>
                          )}
                          <span className="text-xs font-bold text-slate-800 truncate">
                            {item.fileName}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                          <span>🕒 {formatDateTimeVN(item.createdAt)}</span>
                          {batchText && <span>· {batchText}</span>}
                          {tonsText && <span>· {tonsText}</span>}
                          {moneyText && (
                            <span className="font-bold text-emerald-700">· {moneyText}</span>
                          )}
                        </div>
                        {item.summary?.note && (
                          <div className="text-[11px] text-slate-600">
                            Ghi chú: <strong>{item.summary.note}</strong>
                          </div>
                        )}
                        {item.sourceFileName && (
                          <div className="text-[11px] text-slate-400 truncate">
                            Nguồn: {item.sourceFileName}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {onRestoreSnapshot && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRestore(item.id)}
                            className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                          >
                            ↩️ Khôi phục vào bảng
                          </button>
                        )}
                        {canRedownload && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRedownload(item.id)}
                            className="rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50 cursor-pointer"
                          >
                            📥 Tải lại Excel
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(item.id)}
                          className="rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
