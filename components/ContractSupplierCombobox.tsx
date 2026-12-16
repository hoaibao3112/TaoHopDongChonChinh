'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatNumberVi } from '@/lib/lich-hop-dong/date-utils';
import { ContractWorkbookEntry } from '@/lib/lich-hop-dong/contract-workbook';

interface ContractSupplierComboboxProps {
  entries: ContractWorkbookEntry[];
  currentDate: string;
  disabled?: boolean;
  onAddEntry: (entry: ContractWorkbookEntry) => void;
}

function formatTons(kg: number): string {
  const tons = kg / 1000;
  return `${new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(tons)} tấn`;
}

export default function ContractSupplierCombobox({
  entries,
  currentDate,
  disabled = false,
  onAddEntry,
}: ContractSupplierComboboxProps) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const orderedEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? entries.filter((item) => {
          const hay = [
            item.supplier,
            item.contractNo,
            item.riceType,
            item.kcs,
            item.expectedDateDisplay,
            item.contractStatus,
          ]
            .join(' ')
            .toLowerCase();
          return hay.includes(q);
        })
      : entries;

    // Ưu tiên hiển thị các hợp đồng không nhận trong ngày đang chọn lên trước
    return [...filtered].sort((a, b) => {
      const aOther = a.expectedDate !== currentDate ? 0 : 1;
      const bOther = b.expectedDate !== currentDate ? 0 : 1;
      if (aOther !== bOther) return aOther - bOther;
      return a.supplier.localeCompare(b.supplier, 'vi');
    });
  }, [entries, query, currentDate]);

  const selectedEntry = useMemo(
    () => entries.find((e) => e.entryId === selectedId) ?? null,
    [entries, selectedId]
  );

  const handleSelect = (entry: ContractWorkbookEntry) => {
    setSelectedId(entry.entryId);
    setQuery(
      `${entry.supplier} — HĐ ${entry.contractNo || '—'} — ${entry.riceType} (${formatTons(entry.quantityKg)})`
    );
    setIsOpen(false);
  };

  const handleAddClick = () => {
    if (!selectedEntry || disabled) return;
    onAddEntry(selectedEntry);
    setSelectedId('');
    setQuery('');
  };

  return (
    <div
      ref={containerRef}
      className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between"
    >
      <div className="shrink-0">
        <div className="text-xs font-black text-indigo-950">
          ➕ Thêm nhà cung cấp ngoài ngày đang chọn
        </div>
        <div className="text-[11px] font-medium text-indigo-700">
          Chỉ lấy HĐ trạng thái <span className="font-bold">MỚI</span> hoặc{' '}
          <span className="font-bold">ĐANG NHẬN</span> ({entries.length} dòng)
        </div>
      </div>

      <div className="relative flex-1 flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <input
            type="text"
            disabled={disabled}
            value={query}
            onFocus={() => setIsOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedId('');
              setIsOpen(true);
            }}
            placeholder="Gõ tìm nhà cung cấp, số HĐ, loại lúa hoặc ngày dự kiến..."
            className="w-full rounded-xl border border-indigo-300 bg-white px-3 py-2 pr-8 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSelectedId('');
                setIsOpen(true);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-xs font-bold text-slate-400 hover:text-slate-700 cursor-pointer"
              title="Xóa tìm kiếm"
            >
              ✕
            </button>
          )}

          {isOpen && !disabled && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
              {orderedEntries.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs font-medium text-slate-500">
                  Không tìm thấy hợp đồng MỚI / ĐANG NHẬN phù hợp.
                </div>
              ) : (
                orderedEntries.slice(0, 80).map((entry) => {
                  const isSameDate = entry.expectedDate === currentDate;
                  return (
                    <div
                      key={entry.entryId}
                      className={`w-full rounded-xl px-3 py-2 text-left transition-colors flex items-center justify-between gap-2 ${
                        selectedId === entry.entryId
                          ? 'bg-indigo-100'
                          : 'hover:bg-slate-100'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelect(entry)}
                        className="flex-1 min-w-0 text-left cursor-pointer flex flex-col gap-0.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-black text-slate-900">
                            {entry.supplier}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                entry.contractStatus === 'ĐANG NHẬN'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {entry.contractStatus}
                            </span>
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                isSameDate
                                  ? 'bg-slate-200 text-slate-700'
                                  : 'bg-indigo-100 text-indigo-800'
                              }`}
                            >
                              {entry.expectedDateDisplay
                                ? `DK: ${entry.expectedDateDisplay}`
                                : 'Chưa có ngày DK'}
                            </span>
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3">
                          <span>HĐ: {entry.contractNo || '—'} ({entry.season})</span>
                          <span>{entry.riceType}</span>
                          <span className="font-bold text-rose-700">
                            {formatNumberVi(entry.quantityKg)} kg ({formatTons(entry.quantityKg)})
                          </span>
                          {entry.kcs && <span>KCS: {entry.kcs}</span>}
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!disabled) onAddEntry(entry);
                        }}
                        className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        title="Thêm nhanh dòng này vào bảng (giữ danh sách mở để thêm tiếp)"
                      >
                        + Thêm
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={!selectedEntry || disabled}
          onClick={handleAddClick}
          className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-black text-white hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
        >
          ➕ Thêm vào lịch
        </button>
      </div>
    </div>
  );
}
