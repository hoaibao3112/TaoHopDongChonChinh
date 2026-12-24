'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  formatCheckinTimeVn,
  getShipCheckinMeta,
  SHIP_CHECKIN_STATUSES,
  ShipCheckinStatus,
} from '@/lib/vehicle-board/ship-checkin';
import { VehicleJobInfo } from '@/lib/vehicle-board/types';

interface CheckinRecord {
  id: string;
  status: string;
  note: string;
  created_at: string;
}

interface VehicleBrief {
  id: string;
  name: string;
  regNumber: string;
  capacityTons: number;
  columnId: string;
  columnLabel: string;
  jobInfo: VehicleJobInfo | null;
  note: string;
}

export default function ShipCheckinClient({
  vehicleId,
  token,
}: {
  vehicleId: string;
  token: string;
}) {
  const [loading, setLoading] = useState(true);
  const [submittingStatus, setSubmittingStatus] = useState<ShipCheckinStatus | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [vehicle, setVehicle] = useState<VehicleBrief | null>(null);
  const [boardDate, setBoardDate] = useState<string>('');
  const [latest, setLatest] = useState<CheckinRecord | null>(null);
  const [history, setHistory] = useState<CheckinRecord[]>([]);
  const [noteInput, setNoteInput] = useState('');

  const loadInfo = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/ship-checkin?vehicleId=${encodeURIComponent(vehicleId)}&t=${encodeURIComponent(token)}`,
        { cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(
          data?.error || 'Không mở được thông tin tàu. Vui lòng xin lại link mới.'
        );
      }
      setVehicle(data.vehicle);
      setBoardDate(data.boardDate || '');
      setLatest(data.latest || null);
      setHistory(Array.isArray(data.history) ? data.history : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi kết nối mạng');
    } finally {
      setLoading(false);
    }
  }, [vehicleId, token]);

  useEffect(() => {
    void loadInfo();
  }, [loadInfo]);

  const handleTapStatus = async (status: ShipCheckinStatus) => {
    if (submittingStatus) return;
    setSubmittingStatus(status);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/ship-checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vehicleId,
          t: token,
          status,
          note: noteInput.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Chưa lưu được, vui lòng bấm lại lần nữa.');
      }
      const saved: CheckinRecord = data.checkin;
      const meta = getShipCheckinMeta(saved.status);
      setLatest(saved);
      setHistory((prev) => [saved, ...prev].slice(0, 8));
      setNoteInput('');
      setSuccessMsg(
        `ĐÃ LƯU THÀNH CÔNG: ${meta?.label || saved.status} lúc ${formatCheckinTimeVn(saved.created_at)}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lỗi mạng, vui lòng bấm thử lại.');
    } finally {
      setSubmittingStatus(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="rounded-3xl bg-white p-8 text-center shadow-md max-w-md w-full">
          <div className="text-2xl font-black text-slate-900">Đang mở lệnh tàu...</div>
          <p className="mt-2 text-lg text-slate-600">Vui lòng đợi 1 chút</p>
        </div>
      </div>
    );
  }

  if (errorMsg && !vehicle) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-5">
        <div className="rounded-3xl bg-white p-7 text-center shadow-md ring-2 ring-rose-300 max-w-md w-full space-y-4">
          <div className="text-2xl font-black text-rose-700">⚠️ Không mở được</div>
          <p className="text-lg font-semibold text-slate-800">{errorMsg}</p>
          <button
            type="button"
            onClick={() => void loadInfo()}
            className="w-full rounded-2xl bg-slate-900 py-4 text-xl font-black text-white cursor-pointer"
          >
            Bấm thử lại
          </button>
        </div>
      </div>
    );
  }

  const latestMeta = latest ? getShipCheckinMeta(latest.status) : null;
  const customers = vehicle?.jobInfo?.khachHangs?.filter(Boolean).join(', ') || '';
  const assignmentNote = vehicle?.jobInfo?.ghiChu?.trim() || vehicle?.note?.trim() || '';
  const riceLabel =
    vehicle?.jobInfo?.loaiLua === 'tuoi'
      ? 'Lúa Tươi'
      : vehicle?.jobInfo?.loaiLua === 'kho'
        ? 'Lúa Khô'
        : '';

  const formattedDate = boardDate
    ? boardDate.split('-').reverse().join('/')
    : '';

  return (
    <main className="min-h-screen bg-slate-100 py-4 px-3 sm:px-6">
      <div className="mx-auto max-w-lg space-y-4 pb-10">
        {/* Thẻ tên tàu & Lệnh hôm nay */}
        <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-xl bg-slate-900 px-3 py-1 text-sm font-bold text-white">
              XNK CHƠN CHÍNH
            </span>
            {formattedDate && (
              <span className="text-base font-bold text-slate-600">
                Ngày {formattedDate}
              </span>
            )}
          </div>

          <div>
            <div className="text-sm font-bold text-slate-500 uppercase">Tên tàu của bạn</div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight break-words">
              🚢 {vehicle?.name}
            </h1>
            {vehicle?.regNumber && (
              <div className="text-base font-bold text-slate-600 mt-0.5">
                Số ĐK: {vehicle.regNumber} · {vehicle.capacityTons} tấn
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 space-y-1.5">
            <div className="text-sm font-bold text-slate-500 uppercase">Lệnh điều phối</div>
            <div className="text-xl font-black text-blue-900">
              {vehicle?.columnLabel}
              {riceLabel ? ` — ${riceLabel}` : ''}
            </div>
            {customers ? (
              <div className="text-lg font-bold text-slate-900">
                Khách / Nơi nhận: <span className="text-emerald-800">{customers}</span>
              </div>
            ) : (
              <div className="text-base font-semibold text-slate-600">
                Chưa gán tên khách hàng cụ thể trên bảng.
              </div>
            )}
            {assignmentNote && (
              <div className="text-base font-semibold text-slate-800">
                Ghi chú: {assignmentNote}
              </div>
            )}
          </div>
        </section>

        {/* Trạng thái đã bấm gần nhất */}
        <section
          className={`rounded-3xl p-4 ring-2 shadow-sm ${
            latestMeta
              ? 'bg-emerald-50 ring-emerald-400 text-emerald-950'
              : 'bg-amber-50 ring-amber-300 text-amber-950'
          }`}
        >
          {latest && latestMeta ? (
            <div className="space-y-1">
              <div className="text-sm font-bold uppercase opacity-80">
                Trạng thái bạn vừa báo
              </div>
              <div className="text-2xl font-black">
                {latestMeta.icon} {latestMeta.label}
              </div>
              <div className="text-base font-bold">
                Lúc: {formatCheckinTimeVn(latest.created_at)}
              </div>
              {latest.note && (
                <div className="text-base font-semibold">Ghi chú: {latest.note}</div>
              )}
            </div>
          ) : (
            <div className="text-lg font-bold">
              👇 Bạn chưa bấm xác nhận. Hãy bấm 1 nút lớn bên dưới!
            </div>
          )}
        </section>

        {/* Thông báo kết quả vừa bấm */}
        {successMsg && (
          <div
            role="status"
            className="rounded-2xl bg-emerald-700 p-4 text-center text-xl font-black text-white shadow-md"
          >
            ✓ {successMsg}
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-2xl bg-rose-600 p-4 text-center text-lg font-bold text-white shadow-md"
          >
            ⚠️ {errorMsg}
          </div>
        )}

        {/* 4 NÚT BẤM SIÊU TO CHO NGƯỜI LỚN TUỔI */}
        <section className="space-y-3">
          <div className="text-center text-base font-extrabold text-slate-700">
            CHẠM VÀO 1 NÚT BÊN DƯỚI ĐỂ BÁO VỀ CÔNG TY:
          </div>

          {SHIP_CHECKIN_STATUSES.map((item) => {
            const isBusy = submittingStatus === item.id;
            const isCurrent = latest?.status === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={submittingStatus !== null}
                onClick={() => void handleTapStatus(item.id)}
                className={`w-full min-h-[76px] rounded-3xl border-b-4 p-4 sm:p-5 text-left shadow-md transition-transform active:scale-[0.98] touch-manipulation disabled:opacity-60 cursor-pointer ${item.buttonClass} ${
                  isCurrent ? 'ring-4 ring-slate-900/30' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="text-2xl sm:text-3xl leading-none shrink-0" aria-hidden="true">
                      {item.icon}
                    </span>
                    <div>
                      <div className="text-xl sm:text-2xl font-black tracking-tight">
                        {isBusy ? 'Đang gửi...' : `${item.stepNumber}. ${item.label}`}
                      </div>
                      <div className="text-sm font-bold opacity-90 mt-0.5 leading-snug">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </section>

        {/* Ghi chú ngắn tùy chọn */}
        <section className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200 space-y-2">
          <label
            htmlFor="captain-note"
            className="block text-base font-bold text-slate-700"
          >
            Ghi chú thêm (không bắt buộc — bỏ trống cũng được):
          </label>
          <input
            id="captain-note"
            type="text"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="VD: Đang kẹt phà / Mới cân xong 50 tấn..."
            className="w-full rounded-2xl border-2 border-slate-300 px-4 py-3 text-base sm:text-lg text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </section>

        {/* Lịch sử bấm gần đây */}
        {history.length > 0 && (
          <section className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-base font-bold text-slate-800">
                Lịch sử bạn đã bấm gần đây
              </span>
              <button
                type="button"
                onClick={() => void loadInfo()}
                className="rounded-xl bg-slate-100 px-3 py-1.5 text-sm font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Tải lại lệnh
              </button>
            </div>
            <ul className="divide-y divide-slate-100 text-base">
              {history.slice(0, 5).map((h) => {
                const m = getShipCheckinMeta(h.status);
                return (
                  <li key={h.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {m?.icon} {m?.shortLabel || h.status}
                    </span>
                    <span className="text-sm font-semibold text-slate-600">
                      {formatCheckinTimeVn(h.created_at)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}
