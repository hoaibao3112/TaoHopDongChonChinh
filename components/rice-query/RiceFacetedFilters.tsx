'use client';

import React from 'react';
import type {
  DryWarehouseFilter,
  FreshDryingFilter,
  PaymentStatusFilter,
  RiceFilterPlan,
} from '@/lib/rice-query/types';

interface RiceFacetedFiltersProps {
  plan: RiceFilterPlan;
  onChangePlan: (updater: (prev: RiceFilterPlan) => RiceFilterPlan) => void;
  availableVarieties: string[];
  availableBuyers: string[];
  availableFacilities: string[];
}

function dmyToIso(dmy: string | null | undefined): string {
  if (!dmy) return '';
  const m = dmy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return '';
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function isoToDmy(iso: string): string | null {
  if (!iso) return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export default function RiceFacetedFilters({
  plan,
  onChangePlan,
  availableVarieties,
  availableBuyers,
  availableFacilities,
}: RiceFacetedFiltersProps) {
  const selectedVarieties = Array.from(
    new Set([
      ...(plan.varietyQuery ? [plan.varietyQuery] : []),
      ...(plan.varieties || []),
    ].filter(Boolean))
  );

  const toggleVariety = (variety: string) => {
    onChangePlan((prev) => {
      const current = Array.from(
        new Set([
          ...(prev.varietyQuery ? [prev.varietyQuery] : []),
          ...(prev.varieties || []),
        ].filter(Boolean))
      );
      const exists = current.includes(variety);
      const nextList = exists ? current.filter((v) => v !== variety) : [...current, variety];
      if (nextList.length === 0) {
        return { ...prev, varietyQuery: null, varieties: null };
      }
      if (nextList.length === 1) {
        return { ...prev, varietyQuery: nextList[0], varieties: null };
      }
      return { ...prev, varietyQuery: null, varieties: nextList };
    });
  };

  const fromDateIso = plan.dateMode === 'date_range' || plan.dateMode === 'exact_date' ? dmyToIso(plan.dateValue) : '';
  const toDateIso = plan.dateMode === 'date_range' ? dmyToIso(plan.dateEndValue) : '';

  return (
    <div className="border-b border-slate-200 bg-slate-50/90 px-4 py-3 space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        {/* Khoảng ngày Từ - Đến */}
        <div className="space-y-1">
          <label
            htmlFor="filter-date-from"
            className="block text-[11px] font-bold uppercase tracking-wide text-slate-600"
          >
            Từ ngày cân
          </label>
          <input
            id="filter-date-from"
            type="date"
            value={fromDateIso}
            onChange={(e) => {
              const dmy = isoToDmy(e.target.value);
              onChangePlan((prev) => {
                if (!dmy && !prev.dateEndValue) {
                  return { ...prev, dateMode: 'all', dateValue: null, dateEndValue: null };
                }
                if (dmy && prev.dateEndValue) {
                  return { ...prev, dateMode: 'date_range', dateValue: dmy };
                }
                if (dmy) {
                  return { ...prev, dateMode: 'exact_date', dateValue: dmy, dateEndValue: null };
                }
                return { ...prev, dateMode: 'date_range', dateValue: null };
              });
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 max-sm:text-base focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="filter-date-to"
            className="block text-[11px] font-bold uppercase tracking-wide text-slate-600"
          >
            Đến ngày cân
          </label>
          <input
            id="filter-date-to"
            type="date"
            value={toDateIso}
            onChange={(e) => {
              const dmy = isoToDmy(e.target.value);
              onChangePlan((prev) => {
                if (!dmy) {
                  return prev.dateValue
                    ? { ...prev, dateMode: 'exact_date', dateEndValue: null }
                    : { ...prev, dateMode: 'all', dateValue: null, dateEndValue: null };
                }
                return {
                  ...prev,
                  dateMode: 'date_range',
                  dateValue: prev.dateValue || dmy,
                  dateEndValue: dmy,
                };
              });
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 max-sm:text-base focus:border-emerald-500 focus:outline-none"
          />
        </div>

        {/* KCS / NV Thu mua */}
        <div className="space-y-1">
          <label
            htmlFor="filter-buyer"
            className="block text-[11px] font-bold uppercase tracking-wide text-slate-600"
          >
            KCS / Thu mua
          </label>
          <select
            id="filter-buyer"
            value={plan.buyerQuery || ''}
            onChange={(e) =>
              onChangePlan((prev) => ({ ...prev, buyerQuery: e.target.value || null }))
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 max-sm:text-base focus:border-emerald-500 focus:outline-none"
          >
            <option value="">Tất cả KCS</option>
            {availableBuyers.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>

        {/* Cơ sở / Kho */}
        <div className="space-y-1">
          <label
            htmlFor="filter-facility"
            className="block text-[11px] font-bold uppercase tracking-wide text-slate-600"
          >
            Cơ sở sấy / Kho
          </label>
          <select
            id="filter-facility"
            value={plan.facilityQuery || ''}
            onChange={(e) =>
              onChangePlan((prev) => ({ ...prev, facilityQuery: e.target.value || null }))
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 max-sm:text-base focus:border-emerald-500 focus:outline-none"
          >
            <option value="">Tất cả nơi nhập</option>
            {availableFacilities.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>

        {/* Thanh toán */}
        <div className="space-y-1">
          <label
            htmlFor="filter-payment"
            className="block text-[11px] font-bold uppercase tracking-wide text-slate-600"
          >
            Thanh toán
          </label>
          <select
            id="filter-payment"
            value={plan.paymentStatus}
            onChange={(e) =>
              onChangePlan((prev) => ({
                ...prev,
                paymentStatus: e.target.value as PaymentStatusFilter,
              }))
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 max-sm:text-base focus:border-emerald-500 focus:outline-none"
          >
            <option value="all">Tất cả TT</option>
            <option value="unpaid">Chưa thanh toán (CHƯA TT)</option>
            <option value="paid">Đã thanh toán</option>
            <option value="advance_only">Có tạm ứng</option>
          </select>
        </div>

        {/* Trạng thái Lúa Tươi / Lúa Khô */}
        <div className="space-y-1">
          <label
            htmlFor="filter-status"
            className="block text-[11px] font-bold uppercase tracking-wide text-slate-600"
          >
            {plan.dataset === 'dry' ? 'Trạng thái Lúa Khô' : 'Trạng thái Sấy / Xay'}
          </label>
          {plan.dataset === 'dry' ? (
            <select
              id="filter-status"
              value={plan.dryStatus}
              onChange={(e) =>
                onChangePlan((prev) => ({
                  ...prev,
                  dryStatus: e.target.value as DryWarehouseFilter,
                }))
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 max-sm:text-base focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">Tất cả trạng thái kho</option>
              <option value="not_weighed_warehouse">Chưa cân kho (Chưa về / Chờ nhập)</option>
              <option value="not_arrived_or_waiting_tt">PT chưa về chờ TT / Chờ NSX</option>
              <option value="waiting_nsx">Chờ nhập NSX</option>
              <option value="weighed_warehouse">Đã cân kho CTY/NSX</option>
              <option value="unmilled">Chưa xay</option>
              <option value="milled">Đã xay</option>
            </select>
          ) : (
            <select
              id="filter-status"
              value={plan.dryingStatus}
              onChange={(e) =>
                onChangePlan((prev) => ({
                  ...prev,
                  dryingStatus: e.target.value as FreshDryingFilter,
                  dryStatus:
                    e.target.value === 'unmilled' || e.target.value === 'milled'
                      ? e.target.value
                      : prev.dryStatus,
                }))
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 max-sm:text-base focus:border-emerald-500 focus:outline-none"
            >
              <option value="all">Tất cả trạng thái sấy</option>
              <option value="not_weighed_drying">Chưa cân nhập sấy</option>
              <option value="waiting_intake">Đang chờ nhập sấy</option>
              <option value="weighed_drying">Đã cân nhập sấy</option>
              <option value="no_dry_output">Chưa xuống lúa khô</option>
              <option value="unmilled">Chưa xay</option>
              <option value="milled">Đã xay</option>
            </select>
          )}
        </div>
      </div>

      {/* Hàng 2: Chọn nhiều giống lúa + Ngưỡng KL/Hao hụt + Nút ngày nhanh */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-slate-200/80">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600 mr-1">
            Giống lúa:
          </span>
          {availableVarieties.slice(0, 14).map((variety) => {
            const active = selectedVarieties.includes(variety);
            return (
              <button
                key={variety}
                type="button"
                onClick={() => toggleVariety(variety)}
                className={`rounded-lg border px-2 py-1 text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-emerald-400 hover:bg-emerald-50'
                }`}
              >
                {variety}
              </button>
            );
          })}
          {selectedVarieties.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onChangePlan((prev) => ({ ...prev, varietyQuery: null, varieties: null }))
              }
              className="rounded-lg px-2 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
            >
              Bỏ chọn giống
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white p-0.5 text-[11px] font-bold">
            {(
              [
                { mode: 'all', label: 'Mọi ngày' },
                { mode: 'today', label: 'Hôm nay' },
                { mode: 'yesterday', label: 'Hôm qua' },
                { mode: 'last_n_days', label: '7 ngày' },
                { mode: 'this_month', label: 'Tháng này' },
              ] as const
            ).map((btn) => {
              const isSelected =
                plan.dateMode === btn.mode &&
                (btn.mode !== 'last_n_days' || plan.lastNDays === 7);
              return (
                <button
                  key={btn.mode}
                  type="button"
                  onClick={() =>
                    onChangePlan((prev) => ({
                      ...prev,
                      dateMode: btn.mode,
                      lastNDays: btn.mode === 'last_n_days' ? 7 : null,
                      dateValue: null,
                      dateEndValue: null,
                      monthValue: null,
                    }))
                  }
                  className={`rounded-md px-2 py-1 cursor-pointer transition-colors ${
                    isSelected ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Lọc tỷ lệ hao hụt tối thiểu"
            value={plan.minHaoHutPct ?? ''}
            onChange={(e) =>
              onChangePlan((prev) => ({
                ...prev,
                minHaoHutPct: e.target.value ? Number(e.target.value) : null,
              }))
            }
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 max-sm:text-base focus:border-emerald-500 focus:outline-none"
          >
            <option value="">Hao hụt: Tất cả</option>
            <option value="2">Hao hụt &gt;= 2%</option>
            <option value="3">Hao hụt &gt;= 3%</option>
            <option value="5">Hao hụt &gt;= 5%</option>
          </select>

          <select
            aria-label="Lọc khối lượng tối thiểu"
            value={plan.minWeightKg ?? ''}
            onChange={(e) =>
              onChangePlan((prev) => ({
                ...prev,
                minWeightKg: e.target.value ? Number(e.target.value) : null,
              }))
            }
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 max-sm:text-base focus:border-emerald-500 focus:outline-none"
          >
            <option value="">KL: Tất cả</option>
            <option value="20000">KL &gt;= 20 tấn</option>
            <option value="30000">KL &gt;= 30 tấn</option>
            <option value="50000">KL &gt;= 50 tấn</option>
          </select>

          <button
            type="button"
            onClick={() =>
              onChangePlan((prev) => ({ ...prev, missingPriceOnly: !prev.missingPriceOnly }))
            }
            className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
              plan.missingPriceOnly
                ? 'border-amber-600 bg-amber-600 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-amber-50'
            }`}
          >
            Thiếu giá
          </button>
        </div>
      </div>
    </div>
  );
}
