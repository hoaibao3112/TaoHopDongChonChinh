'use client';

import React, { useMemo, useState } from 'react';
import { formatNumberVi } from '@/lib/lich-hop-dong/date-utils';
import {
  ContractWorkbookEntry,
  findBestContractMatchForRow,
} from '@/lib/lich-hop-dong/contract-workbook';
import { LichHopDongRow } from '@/lib/lich-hop-dong/types';

interface ContractAutoFillTabProps {
  rows: LichHopDongRow[];
  entries: ContractWorkbookEntry[];
  disabled?: boolean;
  onRequestUploadContractFile: () => void;
  onAutoFillAll: (overwriteExisting: boolean) => void;
  onAutoFillSupplier: (supplier: string, overwriteExisting: boolean) => void;
}

export default function ContractAutoFillTab({
  rows,
  entries,
  disabled = false,
  onRequestUploadContractFile,
  onAutoFillAll,
  onAutoFillSupplier,
}: ContractAutoFillTabProps) {
  const [selectedSupplier, setSelectedSupplier] = useState<string>('');
  const [overwriteExisting, setOverwriteExisting] = useState<boolean>(false);

  const missingRowsCount = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.supplier.trim() !== '' &&
          (r.pricePerKg <= 0 || !r.location.trim() || !r.kcs.trim())
      ).length,
    [rows]
  );

  // Danh sách NCC đang có trong bảng (ưu tiên NCC thiếu giá/địa điểm lên trước)
  const tableSupplierOptions = useMemo(() => {
    const map = new Map<string, { supplier: string; missingCount: number }>();
    for (const r of rows) {
      const sup = r.supplier.trim().toUpperCase();
      if (!sup) continue;
      const isMissing = r.pricePerKg <= 0 || !r.location.trim() || !r.kcs.trim();
      const cur = map.get(sup) ?? { supplier: sup, missingCount: 0 };
      if (isMissing) cur.missingCount += 1;
      map.set(sup, cur);
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.missingCount !== b.missingCount) return b.missingCount - a.missingCount;
      return a.supplier.localeCompare(b.supplier, 'vi');
    });
  }, [rows]);

  const effectiveSupplier = useMemo(() => {
    if (selectedSupplier && tableSupplierOptions.some((o) => o.supplier === selectedSupplier)) {
      return selectedSupplier;
    }
    const firstMissing = tableSupplierOptions.find((o) => o.missingCount > 0);
    return firstMissing?.supplier ?? tableSupplierOptions[0]?.supplier ?? '';
  }, [selectedSupplier, tableSupplierOptions]);

  const previewMatches = useMemo(() => {
    if (!effectiveSupplier || entries.length === 0) return [];
    const targetRows = rows.filter(
      (r) => r.supplier.trim().toUpperCase() === effectiveSupplier
    );
    return targetRows.map((r) => ({
      row: r,
      match: findBestContractMatchForRow(r, entries),
    }));
  }, [effectiveSupplier, entries, rows]);

  if (entries.length === 0) {
    return (
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
        <div>
          <div className="text-xs font-black text-amber-950">
            Chưa nạp file Hợp Đồng (.xlsx)
          </div>
          <div className="text-[11px] font-medium text-amber-800">
            Hãy nạp file Hợp Đồng để lọc theo Nhà cung cấp và tự động điền Giá hết phí, Thành tiền, Địa điểm cân.
          </div>
        </div>
        <button
          type="button"
          onClick={onRequestUploadContractFile}
          className="shrink-0 rounded-xl border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-black text-sky-900 hover:bg-sky-100 cursor-pointer"
        >
          📑 Nạp file Hợp Đồng (.xlsx)
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-black text-slate-800">
            Lọc NCC trong bảng:
          </label>
          <select
            disabled={disabled || tableSupplierOptions.length === 0}
            value={effectiveSupplier}
            onChange={(e) => setSelectedSupplier(e.target.value)}
            className="min-w-[240px] rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
          >
            {tableSupplierOptions.length === 0 ? (
              <option value="">-- Bảng chưa có Nhà cung cấp --</option>
            ) : (
              tableSupplierOptions.map((opt) => (
                <option key={opt.supplier} value={opt.supplier}>
                  {opt.supplier}
                  {opt.missingCount > 0 ? ` (thiếu ${opt.missingCount} dòng)` : ' (đủ)'}
                </option>
              ))
            )}
          </select>

          <button
            type="button"
            disabled={disabled || !effectiveSupplier}
            onClick={() => onAutoFillSupplier(effectiveSupplier, overwriteExisting)}
            className="rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-black text-white hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
          >
            ⚡ Điền cho NCC này
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={!overwriteExisting}
              onChange={(e) => setOverwriteExisting(!e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
            />
            Chỉ điền ô còn trống / giá = 0
          </label>

          <button
            type="button"
            disabled={disabled || tableSupplierOptions.length === 0}
            onClick={() => onAutoFillAll(overwriteExisting)}
            className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-black text-emerald-900 hover:bg-emerald-100 disabled:opacity-40 cursor-pointer"
          >
            ⚡ Tự động điền tất cả ({missingRowsCount} dòng thiếu)
          </button>
        </div>
      </div>

      {previewMatches.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-2.5 space-y-1.5">
          <div className="text-[11px] font-bold text-slate-500">
            Xem trước đối chiếu từ file Hợp Đồng cho <span className="text-slate-900">{effectiveSupplier}</span>:
          </div>
          {previewMatches.map(({ row, match }) => {
            const previewPrice =
              (overwriteExisting || row.pricePerKg <= 0) && match?.pricePerKg
                ? match.pricePerKg
                : row.pricePerKg;
            const previewAmount = row.quantityKg * previewPrice;
            return (
              <div
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <div className="font-bold text-slate-800">
                  HĐ {row.contractNo || '—'} · {row.riceType || '—'} ·{' '}
                  <span className="text-rose-700">{formatNumberVi(row.quantityKg)} kg</span>
                </div>
                {match ? (
                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    <span>
                      Giá:{' '}
                      <strong className="text-emerald-800">
                        {formatNumberVi(match.pricePerKg)} đ/kg
                      </strong>
                    </span>
                    <span>
                      Thành tiền:{' '}
                      <strong className="text-emerald-900">
                        {formatNumberVi(previewAmount)} đ
                      </strong>
                    </span>
                    <span>
                      Địa điểm:{' '}
                      <strong className="text-slate-900">
                        {match.location || '(không có trong HĐ)'}
                      </strong>
                    </span>
                    {match.kcs && (
                      <span>
                        KCS chốt: <strong className="text-slate-900">{match.kcs}</strong>
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-[11px] font-semibold text-amber-700">
                    Không tìm thấy HĐ MỚI / ĐANG NHẬN khớp với {row.supplier} trong file.
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
