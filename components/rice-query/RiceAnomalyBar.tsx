'use client';

import React from 'react';
import { HIGH_LOSS_THRESHOLD_PCT } from '@/lib/rice-query/filter-engine';
import type { RiceAnomalyMode, RiceAnomalySummary } from '@/lib/rice-query/types';

interface RiceAnomalyBarProps {
  anomalies: RiceAnomalySummary;
  activeMode: RiceAnomalyMode;
  onSelectMode: (mode: RiceAnomalyMode) => void;
}

export default function RiceAnomalyBar({
  anomalies,
  activeMode,
  onSelectMode,
}: RiceAnomalyBarProps) {
  const items: ReadonlyArray<{
    mode: Exclude<RiceAnomalyMode, 'none'>;
    label: string;
    count: number;
    tone: 'rose' | 'amber' | 'orange' | 'purple';
    title: string;
  }> = [
    {
      mode: 'missing_price',
      label: 'Chưa có giá',
      count: anomalies.missingPriceCount,
      tone: 'amber',
      title: 'Các dòng đơn giá trống hoặc <= 0',
    },
    {
      mode: 'stale_unweighed_fresh',
      label: `Chưa cân sấy > 2 ngày (<= ${anomalies.staleCutoffDmy})`,
      count: anomalies.staleUnweighedFreshCount,
      tone: 'orange',
      title: 'Lúa tươi chưa cân nhập sấy quá 2 ngày so với ngày mới nhất trong file',
    },
    {
      mode: 'dry_not_arrived',
      label: 'PT khô chưa về / chờ NSX',
      count: anomalies.dryNotArrivedCount,
      tone: 'amber',
      title: 'Phương tiện Lúa Khô chưa về kho hoặc đang chờ nhập NSX',
    },
    {
      mode: 'high_loss',
      label: `Hao hụt >= ${HIGH_LOSS_THRESHOLD_PCT}%`,
      count: anomalies.highLossCount,
      tone: 'rose',
      title: `Các lô đã cân có tỷ lệ hao hụt từ ${HIGH_LOSS_THRESHOLD_PCT}% trở lên`,
    },
    {
      mode: 'duplicate_candidate',
      label: 'Nghi trùng phiếu',
      count: anomalies.duplicateCount,
      tone: 'purple',
      title: 'Các dòng trùng ngày cân + mã lô/xe + số lượng kg trên cùng nguồn file',
    },
  ];

  const totalAlerts = items.reduce((sum, item) => sum + item.count, 0);

  const toneClasses: Record<string, { idle: string; active: string; badge: string }> = {
    rose: {
      idle: 'border-rose-200 bg-rose-50/70 text-rose-800 hover:bg-rose-100',
      active: 'border-rose-600 bg-rose-600 text-white shadow-xs',
      badge: 'bg-rose-200/80 text-rose-900',
    },
    amber: {
      idle: 'border-amber-200 bg-amber-50/70 text-amber-900 hover:bg-amber-100',
      active: 'border-amber-600 bg-amber-600 text-white shadow-xs',
      badge: 'bg-amber-200/80 text-amber-950',
    },
    orange: {
      idle: 'border-orange-200 bg-orange-50/70 text-orange-900 hover:bg-orange-100',
      active: 'border-orange-600 bg-orange-600 text-white shadow-xs',
      badge: 'bg-orange-200/80 text-orange-950',
    },
    purple: {
      idle: 'border-purple-200 bg-purple-50/70 text-purple-900 hover:bg-purple-100',
      active: 'border-purple-600 bg-purple-600 text-white shadow-xs',
      badge: 'bg-purple-200/80 text-purple-950',
    },
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-4 py-2.5">
      <span className="text-[11px] font-black uppercase tracking-wider text-slate-600 mr-1">
        Kiểm tra nhanh:
      </span>

      {totalAlerts === 0 ? (
        <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800">
          ✓ Không có cảnh báo bất thường trong nguồn đang chọn
        </span>
      ) : (
        items.map((item) => {
          const isActive = activeMode === item.mode;
          const style = toneClasses[item.tone];
          return (
            <button
              key={item.mode}
              type="button"
              disabled={item.count === 0 && !isActive}
              title={item.title}
              onClick={() => onSelectMode(isActive ? 'none' : item.mode)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                isActive ? style.active : style.idle
              }`}
            >
              <span>{item.label}</span>
              <span
                className={`rounded-md px-1.5 py-0.2 font-mono text-[11px] font-black tabular-nums ${
                  isActive ? 'bg-white/25 text-white' : style.badge
                }`}
              >
                {item.count.toLocaleString('vi-VN')}
              </span>
            </button>
          );
        })
      )}
    </div>
  );
}
