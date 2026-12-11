'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  addDaysIso,
  formatDmyVi,
  formatNumberVi,
  getTodayVietnamIso,
  isEditableDate,
} from '@/lib/lich-hop-dong/date-utils';
import { LichHopDongRow } from '@/lib/lich-hop-dong/types';

type Banner = { type: 'success' | 'error'; text: string } | null;

const INPUT_CLS =
  'w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 focus:border-indigo-400 focus:outline-none disabled:border-transparent disabled:bg-transparent disabled:text-slate-700';

function createEmptyRow(): LichHopDongRow {
  return {
    id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kcs: '',
    supplier: '',
    contractNo: '',
    season: 'Vụ Hè Thu',
    riceType: 'LÚA KHÔ OM18',
    quantityKg: 0,
    pricePerKg: 0,
    location: '',
    note: '',
    receiveVehicle: '',
  };
}

export default function LichHopDongView() {
  const todayIso = useMemo(() => getTodayVietnamIso(), []);
  const tomorrowIso = useMemo(() => addDaysIso(todayIso, 1), [todayIso]);

  // Hôm nay nhập lịch cho ngày mai, nên mặc định mở ngày mai
  const [date, setDate] = useState<string>(tomorrowIso);
  const [rows, setRows] = useState<LichHopDongRow[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);

  const [supplierOptions, setSupplierOptions] = useState<string[]>([]);
  const [kcsOptions, setKcsOptions] = useState<string[]>([]);

  useEffect(() => {
    fetch('/api/lich-hop-dong/options', { cache: 'no-store' })
      .then((r) => r.json())
      .then((res: { success?: boolean; data?: { suppliers: string[]; kcs: string[] } }) => {
        if (res.success && res.data) {
          setSupplierOptions(res.data.suppliers);
          setKcsOptions(res.data.kcs);
        }
      })
      .catch(() => undefined);
  }, []);

  const editable = isEditableDate(date, todayIso);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setBanner(null);

    fetch(`/api/lich-hop-dong?date=${date}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((res: { success?: boolean; data?: { rows: LichHopDongRow[] }; error?: string }) => {
        if (cancelled) return;
        if (!res.success || !res.data) throw new Error(res.error || 'Không tải được lịch');
        setRows(res.data.rows);
        setDirty(false);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Lỗi tải lịch' });
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [date]);

  const changeDate = (next: string) => {
    if (!next || next === date) return;
    if (dirty && !window.confirm('Có thay đổi chưa lưu. Bỏ qua và chuyển ngày?')) return;
    setDate(next);
  };

  const updateRow = (id: string, patch: Partial<LichHopDongRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setDirty(true);
  };

  const addRow = () => {
    setRows((prev) => [...prev, createEmptyRow()]);
    setDirty(true);
  };

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
    setDirty(true);
  };

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          kg: acc.kg + r.quantityKg,
          amount: acc.amount + r.quantityKg * r.pricePerKg,
        }),
        { kg: 0, amount: 0 }
      ),
    [rows]
  );

  const handleSave = async () => {
    if (!editable) return;
    setIsSaving(true);
    setBanner(null);
    try {
      const res = await fetch('/api/lich-hop-dong', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, rows }),
      });
      const data = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) throw new Error(data.error || 'Lưu thất bại');
      setDirty(false);
      setBanner({ type: 'success', text: `Đã lưu lịch nhận hàng ngày ${formatDmyVi(date)}.` });
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Lỗi lưu lịch' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleExport = async () => {
    setIsExporting(true);
    setBanner(null);
    try {
      const res = await fetch('/api/lich-hop-dong/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, rows }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || 'Xuất Excel thất bại');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Lich_Hop_Dong_${date}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Lỗi xuất Excel' });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs sm:text-sm font-bold ${
            banner.type === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-rose-300 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="rounded-lg px-2 py-1 hover:bg-black/5 cursor-pointer">
            ✕
          </button>
        </div>
      )}

      <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900">Lên Lịch Nhận Hàng Theo Hợp Đồng</h2>
            <p className="text-xs text-slate-500">
              Hôm nay nhập lịch cho ngày mai. Lịch các ngày đã qua được giữ nguyên để tra cứu.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => changeDate(todayIso)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => changeDate(tomorrowIso)}
              className="rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
            >
              Ngày mai
            </button>
            <input
              type="date"
              value={date}
              onChange={(e) => changeDate(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-900"
            />
          </div>
        </div>

        {!editable && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-900">
            Ngày {formatDmyVi(date)} đã qua. Lịch này đã được lưu lại, chỉ để xem, không thể chỉnh sửa.
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="text-[11px] font-bold text-slate-500">Số dòng</div>
            <div className="text-lg font-black text-slate-900">{rows.length}</div>
          </div>
          <div className="rounded-2xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-bold text-rose-700">Tổng sản lượng (kg)</div>
            <div className="text-lg font-black text-rose-800">{formatNumberVi(totals.kg)}</div>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 sm:col-span-2">
            <div className="text-[11px] font-bold text-emerald-700">Tổng thành tiền (đ)</div>
            <div className="text-lg font-black text-emerald-900">{formatNumberVi(totals.amount)}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!editable}
            onClick={addRow}
            className="rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-black text-indigo-800 hover:bg-indigo-100 disabled:opacity-40 cursor-pointer"
          >
            ➕ Thêm dòng
          </button>
          <button
            type="button"
            disabled={!editable || isSaving || !dirty}
            onClick={handleSave}
            className="rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-black text-white hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
          >
            {isSaving ? 'Đang lưu...' : '💾 Lưu lịch'}
          </button>
          <button
            type="button"
            disabled={isExporting || rows.length === 0}
            onClick={handleExport}
            className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-black text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            {isExporting ? 'Đang xuất...' : '📤 Xuất Excel'}
          </button>
          {dirty && editable && (
            <span className="text-xs font-bold text-amber-700">● Có thay đổi chưa lưu</span>
          )}
        </div>
      </div>

      <datalist id="kcs-options">
        {kcsOptions.map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>
      <datalist id="supplier-options">
        {supplierOptions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-2xs">
        <table className="min-w-[1280px] w-full text-left text-xs">
          <thead className="bg-emerald-800 text-[11px] font-black uppercase text-white">
            <tr>
              <th className="px-2 py-2.5 text-center w-12">STT</th>
              <th className="px-2 py-2.5 w-24">KCS</th>
              <th className="px-2 py-2.5 w-52">Nhà cung cấp</th>
              <th className="px-2 py-2.5 w-36">Số HĐ / Vụ</th>
              <th className="px-2 py-2.5 w-44">Loại lúa</th>
              <th className="px-2 py-2.5 w-36 text-right">Số lượng (kg)</th>
              <th className="px-2 py-2.5 w-28 text-right">Giá hết phí</th>
              <th className="px-2 py-2.5 w-36 text-right">Thành tiền</th>
              <th className="px-2 py-2.5 w-56">Địa điểm</th>
              <th className="px-2 py-2.5 w-52">Ghi chú</th>
              <th className="px-2 py-2.5 w-44">Phương tiện nhận hàng</th>
              <th className="px-2 py-2.5 w-14"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoading ? (
              <tr>
                <td colSpan={12} className="px-4 py-10 text-center font-bold text-slate-500">
                  Đang tải lịch...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={12} className="px-4 py-10 text-center text-slate-500">
                  {editable
                    ? 'Chưa có dòng nào. Bấm “Thêm dòng” để bắt đầu lên lịch.'
                    : 'Ngày này không có lịch nào được lưu.'}
                </td>
              </tr>
            ) : (
              rows.map((r, idx) => (
                <tr key={r.id} className="align-top hover:bg-slate-50/80">
                  <td className="px-2 py-2 text-center font-black text-slate-700">{idx + 1}</td>
                  <td className="px-2 py-2">
                    <input
                      className={`${INPUT_CLS} uppercase font-bold`}
                      disabled={!editable}
                      list="kcs-options" value={r.kcs}
                      onChange={(e) => updateRow(r.id, { kcs: e.target.value.toUpperCase() })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      className={`${INPUT_CLS} uppercase font-bold`}
                      disabled={!editable}
                      list="supplier-options" value={r.supplier}
                      onChange={(e) => updateRow(r.id, { supplier: e.target.value.toUpperCase() })}
                    />
                  </td>
                  <td className="px-2 py-2 space-y-1">
                    <input
                      className={INPUT_CLS}
                      disabled={!editable}
                      placeholder="Số HĐ"
                      value={r.contractNo}
                      onChange={(e) => updateRow(r.id, { contractNo: e.target.value })}
                    />
                    <input
                      className={INPUT_CLS}
                      disabled={!editable}
                      placeholder="Vụ"
                      value={r.season}
                      onChange={(e) => updateRow(r.id, { season: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      className={INPUT_CLS}
                      disabled={!editable}
                      value={r.riceType}
                      onChange={(e) => updateRow(r.id, { riceType: e.target.value.toUpperCase() })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="number"
                      min={0}
                      className={`${INPUT_CLS} text-right font-black text-rose-700`}
                      disabled={!editable}
                      value={r.quantityKg}
                      onChange={(e) => updateRow(r.id, { quantityKg: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="number"
                      min={0}
                      className={`${INPUT_CLS} text-right`}
                      disabled={!editable}
                      value={r.pricePerKg}
                      onChange={(e) => updateRow(r.id, { pricePerKg: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </td>
                  <td className="px-2 py-2 text-right font-bold text-slate-900 whitespace-nowrap">
                    {formatNumberVi(r.quantityKg * r.pricePerKg)}
                  </td>
                  <td className="px-2 py-2">
                    <textarea
                      rows={2}
                      className={INPUT_CLS}
                      disabled={!editable}
                      value={r.location}
                      onChange={(e) => updateRow(r.id, { location: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      className={`${INPUT_CLS} font-bold text-rose-700`}
                      disabled={!editable}
                      value={r.note}
                      onChange={(e) => updateRow(r.id, { note: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <input
                      className={INPUT_CLS}
                      disabled={!editable}
                      value={r.receiveVehicle}
                      onChange={(e) => updateRow(r.id, { receiveVehicle: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-2 text-center">
                    {editable && (
                      <button
                        type="button"
                        onClick={() => removeRow(r.id)}
                        title="Xóa dòng"
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                      >
                        🗑️
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="bg-amber-50 text-xs font-black text-rose-700">
              <tr>
                <td colSpan={5} className="px-2 py-2.5 text-center">
                  TỔNG CỘNG
                </td>
                <td className="px-2 py-2.5 text-right">{formatNumberVi(totals.kg)}</td>
                <td />
                <td className="px-2 py-2.5 text-right">{formatNumberVi(totals.amount)}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
