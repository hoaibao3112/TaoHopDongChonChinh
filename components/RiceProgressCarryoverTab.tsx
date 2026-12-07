'use client';

import React, { useMemo, useState } from 'react';
import { formatKgVN } from '@/lib/rice-payroll/daily-intake-report';
import { DailyPlanDay, DailyPlanItem, PlanCarryoverAdjustment } from '@/lib/rice-progress/types';

function addOneDayIso(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

function isoToDmyLabel(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

interface RiceProgressCarryoverTabProps {
  adjustedPlanDays: DailyPlanDay[];
  carryovers: PlanCarryoverAdjustment[];
  selectedDateIso: string;
  onChangeDateIso: (iso: string) => void;
  onPersistCarryovers: (next: PlanCarryoverAdjustment[]) => void;
  onNotify: (msg: string) => void;
}

export default function RiceProgressCarryoverTab({
  adjustedPlanDays,
  carryovers,
  selectedDateIso,
  onChangeDateIso,
  onPersistCarryovers,
  onNotify,
}: RiceProgressCarryoverTabProps) {
  const [editingItem, setEditingItem] = useState<DailyPlanItem | null>(null);
  const [moveToDateIso, setMoveToDateIso] = useState<string>('');
  const [movedKgInput, setMovedKgInput] = useState<string>('');
  const [deductOnlyInput, setDeductOnlyInput] = useState<boolean>(false);
  const [carryoverNoteInput, setCarryoverNoteInput] = useState<string>('');

  const carryoverDayItems = useMemo(() => {
    const day = adjustedPlanDays.find((d) => d.dateIso === selectedDateIso);
    return day?.items || [];
  }, [adjustedPlanDays, selectedDateIso]);

  const openCarryoverModal = (item: DailyPlanItem) => {
    setEditingItem(item);
    setMoveToDateIso(addOneDayIso(item.dateIso));
    setMovedKgInput(String(Math.round(item.quantityKg)));
    setDeductOnlyInput(false);
    setCarryoverNoteInput('');
  };

  const handleSaveCarryover = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    const movedKg = Number(movedKgInput.replace(/[^\d]/g, '')) || 0;
    if (movedKg <= 0 || movedKg > editingItem.quantityKg) {
      alert(`Số kg cù lại phải từ 1 đến ${formatKgVN(editingItem.quantityKg)} kg.`);
      return;
    }
    if (!moveToDateIso) {
      alert('Vui lòng chọn ngày chuyển đến.');
      return;
    }

    const adj: PlanCarryoverAdjustment = {
      id: `adj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      fromDateIso: editingItem.dateIso,
      toDateIso: moveToDateIso,
      itemId: editingItem.id,
      supplier: editingItem.supplier,
      contractNo: editingItem.contractNo,
      isOutsideContract: editingItem.isOutsideContract,
      kcs: editingItem.kcs,
      variety: editingItem.variety,
      originalKg: editingItem.quantityKg,
      movedKg,
      deductOnly: deductOnlyInput,
      note: carryoverNoteInput.trim(),
      createdAt: new Date().toISOString(),
    };
    onPersistCarryovers([adj, ...carryovers]);
    setEditingItem(null);
    onNotify(
      `Đã điều chỉnh cù lại ${formatKgVN(movedKg)} kg của ${editingItem.supplier} từ ${editingItem.dateDmy} sang ${isoToDmyLabel(moveToDateIso)}.`
    );
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-black text-amber-950">
            Chọn ngày cần điều chỉnh xe cù lại / mưa nhận dở dang
          </h2>
          <p className="text-xs text-amber-800">
            Bấm &quot;Cù lại / Dời&quot; trên chuyến hàng bất kỳ — phần mềm tự cập nhật lại % tiến độ và Zalo mà không cần sửa file Excel.
          </p>
        </div>
        <select
          value={selectedDateIso}
          onChange={(e) => onChangeDateIso(e.target.value)}
          className="rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-slate-800"
        >
          {adjustedPlanDays
            .slice()
            .sort((a, b) => b.dateIso.localeCompare(a.dateIso))
            .map((d) => (
              <option key={d.dateIso} value={d.dateIso}>
                Ngày {d.dateDmy} ({formatKgVN(d.totalKg)} kg)
              </option>
            ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 bg-slate-50 px-5 py-3">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
            📋 Danh sách chuyến dự kiến ngày {isoToDmyLabel(selectedDateIso)} ({carryoverDayItems.length} dòng)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-bold">
                <th className="px-3 py-2.5">KCS</th>
                <th className="px-3 py-2.5">Nhà Cung Cấp</th>
                <th className="px-3 py-2.5">Số HĐ</th>
                <th className="px-3 py-2.5">Loại Lúa</th>
                <th className="px-3 py-2.5 text-right">Số Lượng Còn (kg)</th>
                <th className="px-3 py-2.5">Ghi Chú</th>
                <th className="px-3 py-2.5 text-right">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {carryoverDayItems.map((it) => (
                <tr key={it.id} className="hover:bg-amber-50/30">
                  <td className="px-3 py-2 font-bold text-slate-900">{it.kcs}</td>
                  <td className="px-3 py-2 font-semibold text-slate-800">{it.supplier}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                        it.isOutsideContract
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {it.contractNo || '00'}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-slate-700">{it.variety}</td>
                  <td className="px-3 py-2 text-right font-mono font-bold text-teal-900">
                    {formatKgVN(it.quantityKg)}
                  </td>
                  <td className="px-3 py-2 text-slate-500 max-w-xs truncate">{it.note || '-'}</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => openCarryoverModal(it)}
                      className="rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 transition cursor-pointer"
                    >
                      🚛 Cù lại / Dời
                    </button>
                  </td>
                </tr>
              ))}
              {carryoverDayItems.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    Không có chuyến dự kiến nào cho ngày này.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {carryovers.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-xs">
          <div className="border-b border-amber-100 bg-amber-50/70 px-5 py-3 flex items-center justify-between gap-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-amber-900">
              📝 Lịch Sử Điều Chỉnh Đang Áp Dụng ({carryovers.length})
            </h3>
            <button
              type="button"
              onClick={() => onPersistCarryovers([])}
              className="rounded-lg border border-rose-200 bg-white px-3 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
            >
              Xóa tất cả
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-bold">
                  <th className="px-3 py-2">Nhà Cung Cấp</th>
                  <th className="px-3 py-2">Từ Ngày → Sang Ngày</th>
                  <th className="px-3 py-2 text-right">Số Kg Cù Lại</th>
                  <th className="px-3 py-2">Cách Xử Lý</th>
                  <th className="px-3 py-2">Ghi Chú</th>
                  <th className="px-3 py-2 text-right">Hoàn Tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {carryovers.map((adj) => (
                  <tr key={adj.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-bold text-slate-900">
                      {adj.supplier} ({adj.contractNo || '00'})
                    </td>
                    <td className="px-3 py-2 font-mono">
                      {isoToDmyLabel(adj.fromDateIso)} → <b>{isoToDmyLabel(adj.toDateIso)}</b>
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-amber-800">
                      {formatKgVN(adj.movedKg)} kg
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      {adj.deductOnly
                        ? 'Chỉ trừ ngày gốc (tab mới đã ghi)'
                        : 'Chuyển sang ngày mới'}
                    </td>
                    <td className="px-3 py-2 text-slate-500">{adj.note || '-'}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          onPersistCarryovers(carryovers.filter((c) => c.id !== adj.id))
                        }
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        ↩️ Hoàn tác
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editingItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4"
          onClick={() => setEditingItem(null)}
        >
          <form
            onSubmit={handleSaveCarryover}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Điều chỉnh Xe Cù Lại / Mưa Dở Dang
                </h3>
                <p className="text-xs text-slate-500">
                  {editingItem.supplier} ({editingItem.contractNo || '00'}) · {editingItem.variety}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="h-7 w-7 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700 flex justify-between">
              <span>Kế hoạch hiện tại ({editingItem.dateDmy}):</span>
              <b className="font-mono text-slate-900">{formatKgVN(editingItem.quantityKg)} kg</b>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Số kg cù lại / dời qua ngày mới (tối đa {formatKgVN(editingItem.quantityKg)} kg):
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    max={Math.round(editingItem.quantityKg)}
                    value={movedKgInput}
                    onChange={(e) => setMovedKgInput(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 font-mono font-bold text-slate-900"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setMovedKgInput(String(Math.round(editingItem.quantityKg)))}
                    className="rounded-xl border border-slate-300 px-3 py-2 font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Toàn bộ
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Phần giữ lại ngày {editingItem.dateDmy}:{' '}
                  <b>
                    {formatKgVN(
                      Math.max(0, editingItem.quantityKg - (Number(movedKgInput) || 0))
                    )}{' '}
                    kg
                  </b>
                </p>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Chuyển sang ngày:</label>
                <input
                  type="date"
                  value={moveToDateIso}
                  onChange={(e) => setMoveToDateIso(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold text-slate-900"
                  required
                />
              </div>

              <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-2.5 cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={deductOnlyInput}
                  onChange={(e) => setDeductOnlyInput(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="text-[11px] text-slate-700">
                  <b>Tab ngày mới đã ghi chuyến này rồi</b> (chỉ trừ bớt ở ngày gốc, không cộng thêm vào ngày mới để tránh trùng 2 lần)
                </span>
              </label>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Ghi chú (tùy chọn):</label>
                <input
                  type="text"
                  value={carryoverNoteInput}
                  onChange={(e) => setCarryoverNoteInput(e.target.value)}
                  placeholder="Vd: Mưa nhận 30 tấn, còn 70 tấn mai cân tiếp"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-800"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 cursor-pointer"
              >
                Lưu điều chỉnh
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
