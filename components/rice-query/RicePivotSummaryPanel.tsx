'use client';

import React, { useState } from 'react';
import type {
  RiceDimensionSummaryItem,
  RiceFilterPlan,
  RicePivotDimension,
  RiceSummaryBreakdown,
} from '@/lib/rice-query/types';

interface RicePivotSummaryPanelProps {
  summaries: RiceSummaryBreakdown;
  plan: RiceFilterPlan;
  activeTab: RicePivotDimension;
  onTabChange: (tab: RicePivotDimension) => void;
  onDrillDown: (dimension: RicePivotDimension, key: string) => void;
}

const TAB_CONFIG: ReadonlyArray<{
  id: RicePivotDimension;
  label: string;
  keyHeader: string;
  dataKey: keyof RiceSummaryBreakdown;
}> = [
  { id: 'variety', label: 'Theo Giống Lúa', keyHeader: 'Loại lúa', dataKey: 'byVariety' },
  { id: 'supplier', label: 'NCC & Công Nợ', keyHeader: 'Nhà cung cấp', dataKey: 'bySupplier' },
  { id: 'buyer', label: 'KCS / Thu Mua', keyHeader: 'NV Thu mua', dataKey: 'byBuyer' },
  { id: 'facility', label: 'Cơ Sở / Kho', keyHeader: 'Nơi nhập / Kho', dataKey: 'byFacility' },
  { id: 'date', label: 'Theo Ngày Cân', keyHeader: 'Ngày cân', dataKey: 'byDate' },
  { id: 'bank', label: 'Ngân Hàng / TT', keyHeader: 'Ngân hàng', dataKey: 'byBank' },
];

function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('vi-VN');
}

function isRowDrilled(
  tab: RicePivotDimension,
  key: string,
  plan: RiceFilterPlan
): boolean {
  switch (tab) {
    case 'variety':
      return plan.varietyQuery === key || Boolean(plan.varieties?.includes(key));
    case 'supplier':
      return plan.supplierQuery === key;
    case 'buyer':
      return plan.buyerQuery === key;
    case 'facility':
      return plan.facilityQuery === key;
    case 'date':
      return plan.dateMode === 'exact_date' && plan.dateValue === key;
    case 'bank':
      return plan.textQuery === key;
  }
}

export default function RicePivotSummaryPanel({
  summaries,
  plan,
  activeTab,
  onTabChange,
  onDrillDown,
}: RicePivotSummaryPanelProps) {
  const [showAllRows, setShowAllRows] = useState(false);

  const currentTabMeta = TAB_CONFIG.find((t) => t.id === activeTab) ?? TAB_CONFIG[0];
  const allItems: RiceDimensionSummaryItem[] = summaries[currentTabMeta.dataKey];
  const visibleItems = showAllRows ? allItems : allItems.slice(0, 12);

  return (
    <div className="border-b border-slate-200 bg-slate-50/60 px-4 py-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Bảng tổng hợp đa chiều">
          {TAB_CONFIG.map((tab) => {
            const count = summaries[tab.dataKey].length;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  onTabChange(tab.id);
                  setShowAllRows(false);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
                  isActive
                    ? 'border-emerald-700 bg-emerald-700 text-white shadow-2xs'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-emerald-400 hover:bg-emerald-50'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded px-1.5 py-0.2 font-mono text-[10px] tabular-nums ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <span className="text-[11px] font-medium text-slate-500">
          Bấm vào 1 dòng bên dưới để lọc sâu danh sách xe tương ứng
        </span>
      </div>

      {allItems.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-4 text-center text-xs font-semibold text-slate-500">
          Chưa có dữ liệu tổng hợp cho bộ lọc hiện tại.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100/90 text-[11px] font-bold uppercase text-slate-700">
                <th className="px-3 py-2">{currentTabMeta.keyHeader}</th>
                <th className="px-3 py-2 text-right">Phiếu (Tươi/Khô)</th>
                <th className="px-3 py-2 text-right">Tổng KG</th>
                <th className="px-3 py-2 text-right">Quy đổi Tấn</th>
                <th className="px-3 py-2 text-right">Thành tiền (đ)</th>
                <th className="px-3 py-2 text-right">Chưa TT (đ)</th>
                <th className="px-3 py-2 text-right">Hao hụt TB</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleItems.map((item) => {
                const drilled = isRowDrilled(activeTab, item.key, plan);
                return (
                  <tr
                    key={item.key}
                    tabIndex={0}
                    onClick={() => onDrillDown(activeTab, item.key)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onDrillDown(activeTab, item.key);
                      }
                    }}
                    className={`cursor-pointer transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-emerald-500 ${
                      drilled ? 'bg-emerald-50 font-bold' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-3 py-2 font-bold text-slate-900">
                      <span className="inline-flex items-center gap-1.5">
                        {drilled && (
                          <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-black text-white">
                            Đang lọc
                          </span>
                        )}
                        <span>{item.key}</span>
                        {item.missingPriceCount > 0 && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            {item.missingPriceCount} thiếu giá
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                      <span className="font-bold text-slate-900">{fmtNum(item.count)}</span>{' '}
                      <span className="text-[11px] text-slate-500">
                        ({item.freshCount}/{item.dryCount})
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-slate-900">
                      {fmtNum(item.totalKg)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-black tabular-nums text-emerald-700">
                      {item.tons.toLocaleString('vi-VN', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      T
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800">
                      {item.totalAmount > 0 ? fmtNum(item.totalAmount) : '—'}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono tabular-nums ${
                        item.unpaidAmount > 0 ? 'font-bold text-rose-700' : 'text-slate-400'
                      }`}
                    >
                      {item.unpaidAmount > 0
                        ? `${fmtNum(item.unpaidAmount)} (${item.unpaidCount})`
                        : '—'}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono tabular-nums ${
                        item.avgHaoHutPct >= 3
                          ? 'font-bold text-rose-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {item.avgHaoHutPct > 0 ? `${item.avgHaoHutPct}%` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {allItems.length > 12 && (
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-bold text-slate-600">
              <span>
                Đang hiện {visibleItems.length} / {allItems.length} nhóm
              </span>
              <button
                type="button"
                onClick={() => setShowAllRows((prev) => !prev)}
                className="text-emerald-700 hover:underline cursor-pointer"
              >
                {showAllRows ? 'Thu gọn' : `Xem tất cả ${allItems.length} nhóm`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
