'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type {
  IpAccessLogEntry,
  IpDirectoryItem,
  IpSecurityConfig,
} from '@/lib/security/accessControl';
import type { IpRestrictionScope } from '@/lib/security/ipUtils';
import IpPanelPasswordGate from './IpPanelPasswordGate';

interface SecuritySnapshotPayload {
  success: boolean;
  code?: string;
  message?: string;
  error?: string;
  currentIp: string;
  currentJti: string;
  config: IpSecurityConfig;
  directory: IpDirectoryItem[];
  recentLogs: IpAccessLogEntry[];
}

interface AdminSecurityPanelProps {
  initialUnlocked?: boolean;
  standalone?: boolean;
}

type DirectoryFilter = 'ALL' | 'UNLABELED' | 'LABELED' | 'BLOCKED';
type PanelSubTab = 'DIRECTORY' | 'BLOCKLIST' | 'LOGS';
type LogFilter = 'ALL' | 'LOGIN_SUCCESS' | 'LOGIN_FAILED' | 'LOGIN_BLOCKED' | 'SESSION_ACTIVITY';

function formatVnDateTime(isoStr: string): string {
  if (!isoStr) return '';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return isoStr;
  return `${dt.toLocaleTimeString('vi-VN', { hour12: false })} ${dt.toLocaleDateString('vi-VN')}`;
}

function formatRelativeAgo(isoStr: string): string {
  const ts = new Date(isoStr).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`;
  return `${Math.floor(diffSec / 86400)} ngày trước`;
}

function getEventBadgeInfo(eventType: IpAccessLogEntry['eventType']): {
  text: string;
  cls: string;
} {
  switch (eventType) {
    case 'LOGIN_SUCCESS':
      return { text: 'Đăng nhập OK', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
    case 'LOGIN_FAILED':
      return { text: 'Sai mật khẩu', cls: 'bg-amber-100 text-amber-900 border-amber-300' };
    case 'LOGIN_BLOCKED':
      return { text: 'Bị chặn IP', cls: 'bg-rose-100 text-rose-800 border-rose-300' };
    case 'SESSION_REVOKED':
      return { text: 'Bị đá phiên', cls: 'bg-purple-100 text-purple-800 border-purple-200' };
    default:
      return { text: 'Đang hoạt động', cls: 'bg-sky-100 text-sky-800 border-sky-200' };
  }
}

export default function AdminSecurityPanel({
  initialUnlocked = false,
  standalone = false,
}: AdminSecurityPanelProps) {
  const router = useRouter();
  const [unlocked, setUnlocked] = useState(initialUnlocked);
  const [data, setData] = useState<SecuritySnapshotPayload | null>(null);
  const [isLoading, setIsLoading] = useState(initialUnlocked);
  const [isMutating, setIsMutating] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [activeSubTab, setActiveSubTab] = useState<PanelSubTab>('DIRECTORY');
  const [dirFilter, setDirFilter] = useState<DirectoryFilter>('ALL');
  const [logFilter, setLogFilter] = useState<LogFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Đặt nhãn IP inline theo IP
  const [editingLabelIp, setEditingLabelIp] = useState<string | null>(null);
  const [labelDrafts, setLabelDrafts] = useState<Record<string, string>>({});

  // Chặn IP thủ công
  const [manualBlockIp, setManualBlockIp] = useState('');
  const [manualBlockReason, setManualBlockReason] = useState('');

  const fetchSnapshot = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/admin/security', { cache: 'no-store' });
      const json = (await res.json()) as SecuritySnapshotPayload;
      if (res.status === 403 && json.code === 'IP_PANEL_LOCKED') {
        setUnlocked(false);
        setData(null);
        setFeedback(null);
        return;
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Không thể tải nhật ký IP');
      }
      setData(json);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Lỗi tải dữ liệu bảo mật IP',
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!unlocked) return;
    let cancelled = false;
    fetch('/api/admin/security', { cache: 'no-store' })
      .then((res) =>
        res
          .json()
          .then((json: SecuritySnapshotPayload) => ({ status: res.status, ok: res.ok, json }))
      )
      .then(({ status, ok, json }) => {
        if (cancelled) return;
        if (status === 403 && json.code === 'IP_PANEL_LOCKED') {
          setUnlocked(false);
          setData(null);
          setFeedback(null);
          return;
        }
        if (!ok || !json.success) {
          throw new Error(json.error || 'Không thể tải nhật ký IP');
        }
        setData(json);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setFeedback({
            type: 'err',
            text: err instanceof Error ? err.message : 'Lỗi tải dữ liệu bảo mật IP',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [unlocked]);

  const sendAction = async (payload: Record<string, unknown>) => {
    setIsMutating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as SecuritySnapshotPayload;
      if (res.status === 403 && json.code === 'IP_PANEL_LOCKED') {
        setUnlocked(false);
        setData(null);
        return false;
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Thao tác thất bại');
      }
      setData(json);
      if (json.message) {
        setFeedback({ type: 'ok', text: json.message });
      }
      return true;
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Lỗi thực hiện thao tác',
      });
      return false;
    } finally {
      setIsMutating(false);
    }
  };

  const handleLockPanel = async () => {
    setIsMutating(true);
    try {
      await fetch('/api/admin/security/unlock', { method: 'DELETE' });
    } catch {
      // ignore
    } finally {
      setIsMutating(false);
    }
    setUnlocked(false);
    setData(null);
    setFeedback(null);
    if (standalone) {
      router.refresh();
    }
  };

  const handleSaveLabel = async (ip: string) => {
    const label = (labelDrafts[ip] || '').trim();
    if (!label) {
      setFeedback({ type: 'err', text: `Vui lòng nhập tên chủ máy cho IP ${ip}.` });
      return;
    }
    const ok = await sendAction({ action: 'label_ip', ip, label });
    if (ok) {
      setEditingLabelIp(null);
    }
  };

  const handleBlockIpQuick = async (ip: string, existingLabel: string) => {
    const hint = existingLabel ? ` (${existingLabel})` : '';
    const okConfirm = window.confirm(
      `Bạn muốn CHẶN địa chỉ IP ${ip}${hint}?\n\nCác phiên đang mở từ IP này sẽ bị đá ra ngay lập tức.`
    );
    if (!okConfirm) return;
    await sendAction({
      action: 'block_ip',
      ipOrCidr: ip,
      reason: existingLabel ? `Chặn máy: ${existingLabel}` : 'IP lạ truy cập trái phép',
    });
  };

  const handleManualBlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualBlockIp.trim()) return;
    const ok = await sendAction({
      action: 'block_ip',
      ipOrCidr: manualBlockIp.trim(),
      reason: manualBlockReason.trim() || 'Admin chặn thủ công',
    });
    if (ok) {
      setManualBlockIp('');
      setManualBlockReason('');
    }
  };

  const directory = useMemo(() => data?.directory || [], [data]);
  const recentLogs = useMemo(() => data?.recentLogs || [], [data]);
  const config = data?.config;

  const ipLabelLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of config?.labeledIps || []) {
      map.set(entry.ip, entry.label);
    }
    return map;
  }, [config]);

  const counts = useMemo(() => {
    let unlabeled = 0;
    let labeled = 0;
    let blocked = 0;
    for (const d of directory) {
      if (d.isLabeled) labeled++;
      else unlabeled++;
      if (d.isBlocked) blocked++;
    }
    return { total: directory.length, unlabeled, labeled, blocked };
  }, [directory]);

  const filteredDirectory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return directory.filter((item) => {
      if (dirFilter === 'UNLABELED' && item.isLabeled) return false;
      if (dirFilter === 'LABELED' && !item.isLabeled) return false;
      if (dirFilter === 'BLOCKED' && !item.isBlocked) return false;
      if (!q) return true;
      return (
        item.ip.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.device.toLowerCase().includes(q) ||
        item.geo.toLowerCase().includes(q) ||
        item.lastRoleLabel.toLowerCase().includes(q)
      );
    });
  }, [directory, dirFilter, searchQuery]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recentLogs.filter((log) => {
      if (logFilter !== 'ALL' && log.eventType !== logFilter) return false;
      if (!q) return true;
      const lbl = ipLabelLookup.get(log.ip) || '';
      return (
        log.ip.toLowerCase().includes(q) ||
        lbl.toLowerCase().includes(q) ||
        log.device.toLowerCase().includes(q) ||
        log.roleLabel.toLowerCase().includes(q) ||
        log.path.toLowerCase().includes(q)
      );
    });
  }, [recentLogs, logFilter, searchQuery, ipLabelLookup]);

  const currentScope: IpRestrictionScope = config?.blockScope || 'SENSITIVE_ONLY';

  if (!unlocked) {
    return (
      <IpPanelPasswordGate
        mode={standalone ? 'page' : 'embedded'}
        onUnlocked={() => {
          setIsLoading(true);
          setUnlocked(true);
        }}
      />
    );
  }

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs space-y-5">
      {/* Header quản lý IP */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3.5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-2xl ring-1 ring-indigo-200">
            🛡️
          </span>
          <div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
              Nhận Diện IP Truy Cập — &ldquo;IP Này Của Ai?&rdquo;
            </h2>
            <p className="text-xs text-slate-600 mt-0.5 max-w-2xl">
              Theo dõi mọi IP và thiết bị đang dùng chung mật khẩu{' '}
              <strong className="text-indigo-700">chonchinh</strong> hoặc các mật khẩu khác. Đặt tên chủ máy một lần để nhận biết ngay, thấy IP lạ có thể{' '}
              <strong className="text-rose-700">Đá phiên</strong> hoặc <strong className="text-rose-700">Chặn IP</strong> tức thì.
            </p>
            {data?.currentIp && (
              <div className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-1 text-xs">
                <span className="text-slate-600 font-semibold">IP hiện tại của bạn:</span>
                <code className="font-mono font-bold tabular-nums text-indigo-800">
                  {data.currentIp}
                </code>
                {ipLabelLookup.get(data.currentIp) ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                    ✓ {ipLabelLookup.get(data.currentIp)}
                  </span>
                ) : editingLabelIp === data.currentIp ? (
                  <span className="inline-flex items-center gap-1.5">
                    <input
                      type="text"
                      name="currentAdminIpLabel"
                      aria-label="Đặt tên cho IP Admin hiện tại"
                      value={labelDrafts[data.currentIp] || ''}
                      onChange={(e) =>
                        setLabelDrafts((prev) => ({
                          ...prev,
                          [data.currentIp]: e.target.value,
                        }))
                      }
                      placeholder="VD: Máy Admin (Anh Bảo)"
                      className="w-40 rounded-lg border border-indigo-300 bg-white px-2 py-0.5 text-[11px] font-semibold max-sm:text-base focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={isMutating}
                      onClick={() => void handleSaveLabel(data.currentIp)}
                      className="rounded-lg bg-indigo-600 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-indigo-700 cursor-pointer"
                    >
                      Lưu
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingLabelIp(null)}
                      className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                      Hủy
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingLabelIp(data.currentIp);
                      setLabelDrafts((prev) => ({
                        ...prev,
                        [data.currentIp]: prev[data.currentIp] || 'Máy Admin',
                      }));
                    }}
                    className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                  >
                    🏷️ Đặt tên máy tôi
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isMutating}
            onClick={() => {
              if (
                window.confirm(
                  'Đá toàn bộ các máy đang dùng mật khẩu "chonchinh" phải đăng nhập lại?\n\n(Phiên Admin hoaibao của bạn vẫn giữ nguyên).'
                )
              ) {
                void sendAction({ action: 'revoke_role', roleKey: 'dangtai' });
              }
            }}
            className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 transition disabled:opacity-50 cursor-pointer"
          >
            ⚡ Đá hết phiên chonchinh
          </button>
          <button
            type="button"
            disabled={isLoading || isMutating}
            onClick={() => void fetchSnapshot()}
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition disabled:opacity-50 cursor-pointer"
          >
            {isLoading ? '⏳ Đang tải...' : '🔄 Làm mới danh sách'}
          </button>
          <button
            type="button"
            disabled={isMutating}
            onClick={() => void handleLockPanel()}
            className="rounded-xl border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-700 transition disabled:opacity-50 cursor-pointer"
            title="Khóa lại bảng theo dõi IP"
          >
            🔒 Khóa mục IP
          </button>
        </div>
      </div>

      {/* Thanh chọn phạm vi chặn IP */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-xs font-black text-slate-800 uppercase tracking-wider">
            Phạm vi áp dụng khi bấm Chặn IP:
          </div>
          <p className="text-[11px] text-slate-600 mt-0.5">
            {currentScope === 'SENSITIVE_ONLY'
              ? 'IP trong danh sách chặn chỉ bị khóa khi dùng các mật khẩu chính (hoaibao, chonchinh, hopdong); các tổ khác (trấu, báo cáo, chị Ngọc...) vẫn dùng 4G bình thường.'
              : 'Mọi IP trong danh sách chặn đều bị từ chối truy cập trên toàn bộ các trang và API của website.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            disabled={isMutating}
            onClick={() => void sendAction({ action: 'set_scope', blockScope: 'SENSITIVE_ONLY' })}
            className={`rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer border ${
              currentScope === 'SENSITIVE_ONLY'
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
            }`}
          >
            🛡️ Chỉ siết mật khẩu chính
          </button>
          <button
            type="button"
            disabled={isMutating}
            onClick={() => void sendAction({ action: 'set_scope', blockScope: 'ALL' })}
            className={`rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer border ${
              currentScope === 'ALL'
                ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
            }`}
          >
            🔒 Chặn toàn website
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          aria-live="polite"
          className={`rounded-2xl border p-3.5 text-xs font-bold ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.type === 'ok' ? '✅ ' : '⚠️ '}
          {feedback.text}
        </div>
      )}

      {/* Navigation Tabs + Tìm kiếm */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveSubTab('DIRECTORY')}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer border ${
              activeSubTab === 'DIRECTORY'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            🖥️ Danh sách IP ({counts.total})
            {counts.unlabeled > 0 && (
              <span className="ml-1.5 rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                {counts.unlabeled} lạ
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('BLOCKLIST')}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer border ${
              activeSubTab === 'BLOCKLIST'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            🚫 IP Đang Chặn ({config?.blockedIps.length || 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('LOGS')}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer border ${
              activeSubTab === 'LOGS'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            📜 Nhật Ký Chi Tiết ({recentLogs.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="admin-sec-search" className="sr-only">
            Tìm IP, tên máy hoặc thiết bị
          </label>
          <input
            id="admin-sec-search"
            name="ipSecuritySearch"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo IP, tên chủ máy, thiết bị..."
            className="w-full md:w-64 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 max-sm:text-base focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </div>

      {/* TAB 1: DANH SÁCH IP — NHẬN DIỆN CỦA AI */}
      {activeSubTab === 'DIRECTORY' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                { key: 'ALL', label: `Tất cả (${counts.total})` },
                { key: 'UNLABELED', label: `🆕 IP lạ chưa đặt tên (${counts.unlabeled})` },
                { key: 'LABELED', label: `✅ Đã biết chủ (${counts.labeled})` },
                { key: 'BLOCKED', label: `🚫 Đang chặn (${counts.blocked})` },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setDirFilter(f.key)}
                className={`rounded-lg px-2.5 py-1 font-bold transition cursor-pointer border ${
                  dirFilter === f.key
                    ? 'bg-indigo-50 text-indigo-800 border-indigo-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredDirectory.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
              {isLoading
                ? 'Đang tải danh sách IP...'
                : 'Chưa có lượt truy cập nào khớp bộ lọc. Khi có người đăng nhập hoặc mở trang mới, IP sẽ tự động hiện ở đây.'}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3">IP Này Của Ai (Nhãn Máy)</th>
                    <th className="py-2.5 px-3">Địa Chỉ IP &amp; Khu Vực</th>
                    <th className="py-2.5 px-3">Thiết Bị &amp; Quyền Đang Dùng</th>
                    <th className="py-2.5 px-3">Hoạt Động Gần Nhất</th>
                    <th className="py-2.5 px-3 text-right">Thao Tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDirectory.map((item) => {
                    const isEditing = editingLabelIp === item.ip;
                    const draftVal =
                      labelDrafts[item.ip] !== undefined ? labelDrafts[item.ip] : item.label;

                    return (
                      <tr
                        key={item.ip}
                        className={`align-top ${
                          item.isBlocked
                            ? 'bg-rose-50/40'
                            : !item.isLabeled
                            ? 'bg-amber-50/35'
                            : 'bg-white'
                        }`}
                      >
                        <td className="py-3 px-3 min-w-56">
                          {isEditing ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <input
                                type="text"
                                name={`label_${item.ip}`}
                                aria-label={`Đặt tên chủ sở hữu cho IP ${item.ip}`}
                                value={draftVal}
                                onChange={(e) =>
                                  setLabelDrafts((prev) => ({
                                    ...prev,
                                    [item.ip]: e.target.value,
                                  }))
                                }
                                placeholder="VD: Máy Chị Ngọc..."
                                autoFocus
                                className="w-40 rounded-lg border border-indigo-300 bg-white px-2 py-1 text-xs font-semibold max-sm:text-base focus:border-indigo-500 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => void handleSaveLabel(item.ip)}
                                className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700 cursor-pointer"
                              >
                                Lưu
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingLabelIp(null)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                              >
                                Hủy
                              </button>
                            </div>
                          ) : item.isLabeled ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center rounded-lg bg-emerald-100 px-2.5 py-1 font-bold text-emerald-900 border border-emerald-200">
                                🏷️ {item.label}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setLabelDrafts((prev) => ({
                                    ...prev,
                                    [item.ip]: item.label,
                                  }));
                                  setEditingLabelIp(item.ip);
                                }}
                                className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                              >
                                Sửa tên
                              </button>
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              <span className="inline-flex items-center rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-900 border border-amber-300">
                                🆕 IP lạ — Chưa biết của ai
                              </span>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  name={`quick_label_${item.ip}`}
                                  aria-label={`Đặt tên nhanh cho IP lạ ${item.ip}`}
                                  value={labelDrafts[item.ip] || ''}
                                  onChange={(e) =>
                                    setLabelDrafts((prev) => ({
                                      ...prev,
                                      [item.ip]: e.target.value,
                                    }))
                                  }
                                  placeholder="Gõ tên: Máy ai..."
                                  className="w-36 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs max-sm:text-base focus:border-indigo-500 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={isMutating || !(labelDrafts[item.ip] || '').trim()}
                                  onClick={() => void handleSaveLabel(item.ip)}
                                  className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
                                >
                                  Lưu tên
                                </button>
                              </div>
                            </div>
                          )}

                          {item.isCurrentAdminIp && (
                            <span className="mt-1 inline-block rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                              ✓ IP máy của bạn
                            </span>
                          )}
                          {item.isBlocked && (
                            <div className="mt-1 text-[11px] font-bold text-rose-700">
                              🚫 Đang bị chặn{item.blockReason ? `: ${item.blockReason}` : ''}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          <div className="font-mono font-bold tabular-nums text-slate-900">
                            {item.ip}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {item.geo || 'Không rõ khu vực'}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1 text-[10px]">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600 font-semibold">
                              {item.hitCount} lượt ghi
                            </span>
                            {item.failedCount > 0 && (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-rose-700 font-bold">
                                {item.failedCount} lần sai MK
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-800">
                            {item.device || 'Không rõ thiết bị'}
                          </div>
                          <div className="text-[11px] text-indigo-700 font-bold mt-0.5">
                            {item.lastRoleLabel}
                          </div>
                          {item.activeSessions.length > 0 && (
                            <div className="mt-1.5 space-y-1">
                              {item.activeSessions.slice(0, 3).map((sess) => (
                                <div
                                  key={sess.jti}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] text-slate-700 mr-1"
                                >
                                  <span>{sess.roleLabel}</span>
                                  {!sess.isCurrentAdminSession && (
                                    <button
                                      type="button"
                                      disabled={isMutating}
                                      onClick={() =>
                                        void sendAction({
                                          action: 'revoke_session',
                                          jti: sess.jti,
                                        })
                                      }
                                      className="font-black text-rose-600 hover:text-rose-800 cursor-pointer"
                                      title="Đá phiên đăng nhập này về màn hình Login"
                                    >
                                      [Đá phiên]
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-bold text-slate-800">
                            {formatRelativeAgo(item.lastSeenAt)}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {formatVnDateTime(item.lastSeenAt)}
                          </div>
                          {item.lastPath && (
                            <div className="text-[10px] text-slate-400 font-mono truncate max-w-44">
                              {item.lastPath}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {item.isBlocked ? (
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() =>
                                  void sendAction({ action: 'unblock_ip', ipOrCidr: item.ip })
                                }
                                className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                              >
                                ✓ Bỏ chặn
                              </button>
                            ) : (
                              !item.isCurrentAdminIp && (
                                <button
                                  type="button"
                                  disabled={isMutating}
                                  onClick={() => void handleBlockIpQuick(item.ip, item.label)}
                                  className="rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-600 hover:text-white transition cursor-pointer"
                                >
                                  🚫 Chặn IP
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: DANH SÁCH IP ĐANG CHẶN */}
      {activeSubTab === 'BLOCKLIST' && (
        <div className="space-y-4">
          <form
            onSubmit={handleManualBlockSubmit}
            className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col gap-3 sm:flex-row sm:items-end"
          >
            <div className="flex-1">
              <label
                htmlFor="manual-block-ip"
                className="block text-[11px] font-bold uppercase text-slate-700 mb-1"
              >
                Nhập IP hoặc dải CIDR cần chặn
              </label>
              <input
                id="manual-block-ip"
                name="manualBlockIp"
                type="text"
                value={manualBlockIp}
                onChange={(e) => setManualBlockIp(e.target.value)}
                placeholder="VD: 14.241.10.22 hoặc 14.241.10.0/24"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono max-sm:text-base focus:border-rose-500 focus:outline-none"
              />
            </div>
            <div className="flex-1">
              <label
                htmlFor="manual-block-reason"
                className="block text-[11px] font-bold uppercase text-slate-700 mb-1"
              >
                Lý do chặn (không bắt buộc)
              </label>
              <input
                id="manual-block-reason"
                name="manualBlockReason"
                type="text"
                value={manualBlockReason}
                onChange={(e) => setManualBlockReason(e.target.value)}
                placeholder="VD: Nhân viên cũ đã nghỉ việc..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs max-sm:text-base focus:border-rose-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={isMutating || !manualBlockIp.trim()}
              className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-black text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
            >
              🚫 Thêm vào danh sách chặn
            </button>
          </form>

          {!config?.blockedIps.length ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
              Hiện chưa có địa chỉ IP nào bị chặn.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
              {config.blockedIps.map((rule) => (
                <div
                  key={rule.ipOrCidr}
                  className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs"
                >
                  <div>
                    <span className="font-mono font-black text-rose-700 text-sm">
                      {rule.ipOrCidr}
                    </span>
                    {ipLabelLookup.get(rule.ipOrCidr) && (
                      <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                        {ipLabelLookup.get(rule.ipOrCidr)}
                      </span>
                    )}
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {rule.reason || 'Không ghi lý do'} • Chặn lúc {formatVnDateTime(rule.blockedAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() =>
                      void sendAction({ action: 'unblock_ip', ipOrCidr: rule.ipOrCidr })
                    }
                    className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                  >
                    ✓ Bỏ chặn
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: NHẬT KÝ CHI TIẾT */}
      {activeSubTab === 'LOGS' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                { key: 'ALL', label: 'Tất cả' },
                { key: 'LOGIN_SUCCESS', label: 'Đăng nhập OK' },
                { key: 'LOGIN_FAILED', label: 'Sai mật khẩu' },
                { key: 'LOGIN_BLOCKED', label: 'Bị chặn IP' },
                { key: 'SESSION_ACTIVITY', label: 'Đang hoạt động' },
              ] as const
            ).map((lf) => (
              <button
                key={lf.key}
                type="button"
                onClick={() => setLogFilter(lf.key)}
                className={`rounded-lg px-2.5 py-1 font-bold transition cursor-pointer border ${
                  logFilter === lf.key
                    ? 'bg-indigo-50 text-indigo-800 border-indigo-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {lf.label}
              </button>
            ))}
          </div>

          {filteredLogs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
              Không có dòng nhật ký nào khớp bộ lọc.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 max-h-[460px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3">Thời Gian</th>
                    <th className="py-2.5 px-3">Trạng Thái</th>
                    <th className="py-2.5 px-3">IP / Chủ Máy</th>
                    <th className="py-2.5 px-3">Thiết Bị</th>
                    <th className="py-2.5 px-3">Mật Khẩu / Trang</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLogs.map((log) => {
                    const badge = getEventBadgeInfo(log.eventType);
                    const lbl = ipLabelLookup.get(log.ip);
                    return (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 whitespace-nowrap font-mono tabular-nums text-slate-600">
                          {formatVnDateTime(log.createdAt)}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                          >
                            {badge.text}
                          </span>
                        </td>
                        <td className="py-2 px-3">
                          <span className="font-mono font-bold tabular-nums text-slate-900">
                            {log.ip}
                          </span>
                          {lbl ? (
                            <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              {lbl}
                            </span>
                          ) : (
                            <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                              Chưa đặt tên
                            </span>
                          )}
                          {log.geo && (
                            <div className="text-[10px] text-slate-400">{log.geo}</div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-slate-700">{log.device}</td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-indigo-700">{log.roleLabel}</div>
                          {log.path && (
                            <div className="text-[10px] font-mono text-slate-400">
                              {log.path}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
