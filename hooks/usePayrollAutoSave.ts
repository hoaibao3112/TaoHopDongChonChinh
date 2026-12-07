'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PayrollTabKey } from '@/lib/rice-payroll/state-store';

export type SaveStatus = 'idle' | 'hydrating' | 'saving' | 'saved' | 'error';

interface DraftEnvelope<T> {
  payload: T;
  updatedAt: string;
}

export interface HydrateInfo {
  source: 'server' | 'local' | 'none';
  updatedAt: string | null;
}

interface UsePayrollAutoSaveOptions<T> {
  tabKey: PayrollTabKey;
  monthKey: string;
  payload: T;
  enabled?: boolean;
  debounceMs?: number;
  legacyLocalStorageReader?: () => T | null;
  onHydrate: (savedPayload: T | null, info: HydrateInfo) => void;
}

function getDraftStorageKey(tabKey: PayrollTabKey, monthKey: string): string {
  const safeMonth = (monthKey || 'global').trim().replace(/[^0-9a-zA-Z_-]/g, '_');
  return `payroll_draft_v1_${tabKey}_${safeMonth}`;
}

export function pickNewerState<T>(
  serverData: T | null,
  serverUpdatedAt: string | null,
  localDraft: DraftEnvelope<T> | null
): {
  chosen: T | null;
  source: 'server' | 'local' | 'none';
  updatedAt: string | null;
  needsServerSync: boolean;
} {
  if (localDraft && serverData !== null && serverUpdatedAt) {
    const localTime = Date.parse(localDraft.updatedAt) || 0;
    const serverTime = Date.parse(serverUpdatedAt) || 0;
    if (localTime > serverTime + 200) {
      return {
        chosen: localDraft.payload,
        source: 'local',
        updatedAt: localDraft.updatedAt,
        needsServerSync: true,
      };
    }
    return {
      chosen: serverData,
      source: 'server',
      updatedAt: serverUpdatedAt,
      needsServerSync: false,
    };
  }
  if (serverData !== null) {
    return {
      chosen: serverData,
      source: 'server',
      updatedAt: serverUpdatedAt,
      needsServerSync: false,
    };
  }
  if (localDraft) {
    return {
      chosen: localDraft.payload,
      source: 'local',
      updatedAt: localDraft.updatedAt,
      needsServerSync: true,
    };
  }
  return {
    chosen: null,
    source: 'none',
    updatedAt: null,
    needsServerSync: false,
  };
}

export function usePayrollAutoSave<T>({
  tabKey,
  monthKey,
  payload,
  enabled = true,
  debounceMs = 500,
  legacyLocalStorageReader,
  onHydrate,
}: UsePayrollAutoSaveOptions<T>) {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('hydrating');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedMonths, setSavedMonths] = useState<string[]>([]);

  const isHydratedRef = useRef(false);
  const skipNextSaveRef = useRef(false);
  const loadSeqRef = useRef(0);
  const lastSavedSerializedRef = useRef<string>('');
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingFlushRef = useRef<{
    tabKey: PayrollTabKey;
    monthKey: string;
    payload: T;
    updatedAt: string;
  } | null>(null);

  const onHydrateRef = useRef(onHydrate);
  const legacyReaderRef = useRef(legacyLocalStorageReader);

  useEffect(() => {
    onHydrateRef.current = onHydrate;
    legacyReaderRef.current = legacyLocalStorageReader;
  }, [onHydrate, legacyLocalStorageReader]);

  const pushToServer = useCallback(
    async (
      targetTab: PayrollTabKey,
      targetMonth: string,
      targetPayload: T,
      updatedAt: string,
      keepalive = false
    ) => {
      try {
        const res = await fetch('/api/rice-payroll/state', {
          method: keepalive ? 'POST' : 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tabKey: targetTab,
            monthKey: targetMonth,
            payload: targetPayload,
            updatedAt,
          }),
          keepalive,
        });
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `HTTP ${res.status}`);
        }
        const json = (await res.json()) as { updatedAt?: string };
        pendingFlushRef.current = null;
        setSaveError(null);
        setLastSavedAt(json.updatedAt || updatedAt);
        setSaveStatus('saved');
        if (targetMonth && targetMonth !== 'global') {
          setSavedMonths((prev) =>
            prev.includes(targetMonth) ? prev : [targetMonth, ...prev]
          );
        }
      } catch (err) {
        setSaveStatus('error');
        setSaveError(err instanceof Error ? err.message : 'Không thể đồng bộ lên server');
      }
    },
    []
  );

  // Xả gói đang chờ trước khi chuyển tab / ẩn app / đóng trình duyệt
  const flushPendingNow = useCallback(() => {
    const pending = pendingFlushRef.current;
    if (!pending) return;
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    const body = JSON.stringify({
      tabKey: pending.tabKey,
      monthKey: pending.monthKey,
      payload: pending.payload,
      updatedAt: pending.updatedAt,
    });
    let sentByBeacon = false;
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([body], { type: 'application/json' });
        sentByBeacon = navigator.sendBeacon('/api/rice-payroll/state', blob);
      } catch {
        sentByBeacon = false;
      }
    }
    if (!sentByBeacon) {
      void fetch('/api/rice-payroll/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {});
    }
    pendingFlushRef.current = null;
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingNow();
      }
    };
    const onPageHide = () => {
      flushPendingNow();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      flushPendingNow();
    };
  }, [flushPendingNow]);

  // Tải danh sách tháng đã có dữ liệu trong DB cho tab hiện tại
  useEffect(() => {
    if (!tabKey || tabKey === 'master_batches' || tabKey === 'tab_preferences') return;
    let cancelled = false;
    fetch(`/api/rice-payroll/history?tab=${encodeURIComponent(tabKey)}`, {
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { savedMonths?: string[] } | null) => {
        if (!cancelled && data && Array.isArray(data.savedMonths)) {
          setSavedMonths(data.savedMonths);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tabKey]);

  // Nạp dữ liệu đã lưu mỗi khi mở tab hoặc đổi monthKey
  useEffect(() => {
    if (!enabled || !monthKey) return;

    // Xả dữ liệu của tháng cũ (nếu còn đang chờ debounce) trước khi nạp tháng mới
    flushPendingNow();

    isHydratedRef.current = false;
    let cancelled = false;
    const seq = ++loadSeqRef.current;
    const controller = new AbortController();

    queueMicrotask(() => {
      if (cancelled || seq !== loadSeqRef.current) return;
      setSaveStatus('hydrating');
      setSaveError(null);
    });

    const draftKey = getDraftStorageKey(tabKey, monthKey);
    let localDraft: DraftEnvelope<T> | null = null;
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) {
        const parsed = JSON.parse(raw) as DraftEnvelope<T>;
        if (parsed && 'payload' in parsed && parsed.updatedAt) {
          localDraft = parsed;
        }
      }
    } catch {}

    fetch(
      `/api/rice-payroll/state?tab=${encodeURIComponent(tabKey)}&month=${encodeURIComponent(monthKey)}`,
      { cache: 'no-store', signal: controller.signal }
    )
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (seq !== loadSeqRef.current) return;
        const serverData = ok && json?.success ? (json.data as T | null) : null;
        const serverUpdatedAt = ok && json?.success ? (json.updatedAt as string | null) : null;

        let picked = pickNewerState(serverData, serverUpdatedAt, localDraft);

        // Nếu cả DB lẫn draft mới đều chưa có -> thử đọc dữ liệu cũ từ legacy localStorage (migrate 1 lần)
        if (picked.source === 'none' && legacyReaderRef.current) {
          const legacyPayload = legacyReaderRef.current();
          if (legacyPayload !== null && legacyPayload !== undefined) {
            const nowIso = new Date().toISOString();
            picked = {
              chosen: legacyPayload,
              source: 'local',
              updatedAt: nowIso,
              needsServerSync: true,
            };
            try {
              localStorage.setItem(
                draftKey,
                JSON.stringify({ payload: legacyPayload, updatedAt: nowIso })
              );
            } catch {}
          }
        }

        if (picked.chosen !== null) {
          lastSavedSerializedRef.current = JSON.stringify(picked.chosen);
          if (picked.source === 'server' && picked.updatedAt) {
            try {
              localStorage.setItem(
                draftKey,
                JSON.stringify({ payload: picked.chosen, updatedAt: picked.updatedAt })
              );
            } catch {}
          }
          skipNextSaveRef.current = true;
          onHydrateRef.current(picked.chosen, {
            source: picked.source,
            updatedAt: picked.updatedAt,
          });
          if (picked.needsServerSync && picked.updatedAt) {
            void pushToServer(tabKey, monthKey, picked.chosen, picked.updatedAt);
          } else {
            setLastSavedAt(picked.updatedAt);
            setSaveStatus('saved');
          }
        } else {
          lastSavedSerializedRef.current = '';
          onHydrateRef.current(null, { source: 'none', updatedAt: null });
          setLastSavedAt(null);
          setSaveStatus('idle');
        }

        isHydratedRef.current = true;
      })
      .catch((err: unknown) => {
        if (seq !== loadSeqRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Fallback sang localStorage nếu mất mạng
        if (localDraft) {
          lastSavedSerializedRef.current = JSON.stringify(localDraft.payload);
          skipNextSaveRef.current = true;
          onHydrateRef.current(localDraft.payload, {
            source: 'local',
            updatedAt: localDraft.updatedAt,
          });
          setLastSavedAt(localDraft.updatedAt);
          setSaveStatus('error');
          setSaveError('Đang dùng bản tạm trên máy (lỗi kết nối server)');
        } else {
          onHydrateRef.current(null, { source: 'none', updatedAt: null });
          setSaveStatus('error');
          setSaveError('Không thể tải dữ liệu đã lưu từ server');
        }
        isHydratedRef.current = true;
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [tabKey, monthKey, enabled, flushPendingNow, pushToServer]);

  // Tự động lưu mỗi khi payload thay đổi (sau khi đã hydrate xong)
  useEffect(() => {
    if (!enabled || !monthKey || !isHydratedRef.current) return;

    let serialized = '';
    try {
      serialized = JSON.stringify(payload);
    } catch {
      return;
    }

    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      lastSavedSerializedRef.current = serialized;
      return;
    }

    if (serialized === lastSavedSerializedRef.current) return;
    lastSavedSerializedRef.current = serialized;

    const nowIso = new Date().toISOString();
    const draftKey = getDraftStorageKey(tabKey, monthKey);
    try {
      localStorage.setItem(draftKey, JSON.stringify({ payload, updatedAt: nowIso }));
    } catch {}

    pendingFlushRef.current = { tabKey, monthKey, payload, updatedAt: nowIso };
    setSaveStatus('saving');
    setSaveError(null);

    if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
    pendingTimerRef.current = setTimeout(() => {
      pendingTimerRef.current = null;
      void pushToServer(tabKey, monthKey, payload, nowIso);
    }, debounceMs);
  }, [tabKey, monthKey, payload, enabled, debounceMs, pushToServer]);

  const retrySave = useCallback(() => {
    if (!monthKey) return;
    const nowIso = new Date().toISOString();
    const draftKey = getDraftStorageKey(tabKey, monthKey);
    try {
      localStorage.setItem(draftKey, JSON.stringify({ payload, updatedAt: nowIso }));
    } catch {}
    setSaveStatus('saving');
    void pushToServer(tabKey, monthKey, payload, nowIso);
  }, [tabKey, monthKey, payload, pushToServer]);

  const resetSavedState = useCallback(async () => {
    if (!monthKey) return;
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    pendingFlushRef.current = null;
    lastSavedSerializedRef.current = '';
    try {
      localStorage.removeItem(getDraftStorageKey(tabKey, monthKey));
    } catch {}
    try {
      await fetch(
        `/api/rice-payroll/state?tab=${encodeURIComponent(tabKey)}&month=${encodeURIComponent(monthKey)}`,
        { method: 'DELETE' }
      );
      setLastSavedAt(null);
      setSaveStatus('idle');
      setSaveError(null);
    } catch {
      setSaveStatus('error');
      setSaveError('Không thể xóa dữ liệu đã lưu trên server');
    }
  }, [tabKey, monthKey]);

  const flushNow = useCallback(async (): Promise<void> => {
    if (!enabled || !monthKey || !isHydratedRef.current) return;
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    const pending = pendingFlushRef.current;
    if (pending) {
      setSaveStatus('saving');
      await pushToServer(pending.tabKey, pending.monthKey, pending.payload, pending.updatedAt);
    }
  }, [enabled, monthKey, pushToServer]);

  return {
    saveStatus,
    lastSavedAt,
    saveError,
    savedMonths,
    flushNow,
    retrySave,
    resetSavedState,
  };
}
