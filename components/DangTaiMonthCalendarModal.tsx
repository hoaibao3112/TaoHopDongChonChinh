'use client';

import React, { useEffect, useMemo, useState } from 'react';

interface DangTaiMonthCalendarModalProps {
  isOpen: boolean;
  selectedDate: string; // YYYY-MM-DD
  todayStr: string;     // YYYY-MM-DD
  onSelectDate: (isoDate: string) => void;
  onClose: () => void;
}

const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

function parseIso(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return {
    year: y || new Date().getFullYear(),
    month: m || new Date().getMonth() + 1,
    day: d || 1,
  };
}

export default function DangTaiMonthCalendarModal({
  isOpen,
  selectedDate,
  todayStr,
  onSelectDate,
  onClose,
}: DangTaiMonthCalendarModalProps) {
  const initial = useMemo(() => parseIso(selectedDate), [selectedDate]);
  const [viewYear, setViewYear] = useState(initial.year);
  const [viewMonth, setViewMonth] = useState(initial.month);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);

  const [prevSyncKey, setPrevSyncKey] = useState('');
  const syncKey = isOpen ? selectedDate : '';
  if (syncKey !== prevSyncKey) {
    setPrevSyncKey(syncKey);
    if (isOpen) {
      const p = parseIso(selectedDate);
      setViewYear(p.year);
      setViewMonth(p.month);
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    const ym = `${viewYear}-${String(viewMonth).padStart(2, '0')}`;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setLoading(true);
    });
    fetch(`/api/dang-tai?month=${encodeURIComponent(ym)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { success?: boolean; counts?: Record<string, number> } | null) => {
        if (!cancelled && data?.success && data.counts) {
          setCounts(data.counts);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, viewYear, viewMonth]);

  const daysInMonth = useMemo(() => new Date(viewYear, viewMonth, 0).getDate(), [viewYear, viewMonth]);

  // Offset đầu tháng theo thứ (T2 = 0 ... CN = 6)
  const leadingEmptyCount = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth - 1, 1).getDay(); // 0=CN, 1=T2...
    return firstDay === 0 ? 6 : firstDay - 1;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth - 1 + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth() + 1);
  };

  if (!isOpen) return null;

  const ymPrefix = `${viewYear}-${String(viewMonth).padStart(2, '0')}`;
  const activeDaysCount = Object.keys(counts).filter((k) => k.startsWith(ymPrefix) && counts[k] > 0).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-2xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header chọn Tháng / Năm */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-black text-slate-900">
              📅 Chọn Ngày Đăng Tài ({daysInMonth} ngày)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {loading ? (
                'Đang kiểm tra các ngày có đăng tài...'
              ) : (
                <>
                  Tháng {viewMonth}/{viewYear} có{' '}
                  <strong className="text-emerald-700">{activeDaysCount}</strong> ngày có đăng tài
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            Đóng
          </button>
        </div>

        {/* Điều hướng Tháng trước / Tháng sau */}
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="rounded-xl bg-white border border-slate-200 px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            ◀ Tháng trước
          </button>
          <div className="text-sm font-black text-slate-900">
            Tháng {String(viewMonth).padStart(2, '0')} / {viewYear}
          </div>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            className="rounded-xl bg-white border border-slate-200 px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Tháng sau ▶
          </button>
        </div>

        {/* Chú thích màu */}
        <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] font-semibold text-slate-600">
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-full bg-emerald-500 border border-emerald-600" />
            <span>Có đăng tài</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-full bg-white border border-slate-300" />
            <span>Chưa có đăng tài</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-full bg-white ring-2 ring-blue-600" />
            <span>Đang chọn</span>
          </div>
        </div>

        {/* Lưới thứ T2 -> CN */}
        <div>
          <div className="grid grid-cols-7 gap-2 mb-2">
            {WEEKDAY_LABELS.map((w) => (
              <div
                key={w}
                className="text-center text-[11px] font-black uppercase text-slate-400"
              >
                {w}
              </div>
            ))}
          </div>

          {/* 30 hoặc 31 hình tròn của tháng */}
          <div className="grid grid-cols-7 gap-2 justify-items-center">
            {Array.from({ length: leadingEmptyCount }).map((_, idx) => (
              <div key={`empty-${idx}`} className="h-11 w-11" />
            ))}

            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((dayNum) => {
              const iso = `${ymPrefix}-${String(dayNum).padStart(2, '0')}`;
              const count = counts[iso] || 0;
              const hasData = count > 0;
              const isSelected = iso === selectedDate;
              const isToday = iso === todayStr;

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => {
                    onSelectDate(iso);
                    onClose();
                  }}
                  title={
                    hasData
                      ? `Ngày ${dayNum}/${viewMonth}: ${count} xe đăng tài`
                      : `Ngày ${dayNum}/${viewMonth}: Chưa có đăng tài`
                  }
                  className={`relative flex h-11 w-11 flex-col items-center justify-center rounded-full border text-xs font-black transition-all cursor-pointer ${
                    hasData
                      ? 'bg-emerald-500 border-emerald-600 text-white shadow-sm hover:bg-emerald-600'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  } ${
                    isSelected
                      ? 'ring-2 ring-blue-600 ring-offset-2 scale-105'
                      : isToday
                      ? 'ring-2 ring-amber-400 ring-offset-1'
                      : ''
                  }`}
                >
                  <span className="leading-none">{dayNum}</span>
                  {hasData && (
                    <span className="text-[9px] font-bold leading-none mt-0.5 text-emerald-50">
                      {count}x
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
