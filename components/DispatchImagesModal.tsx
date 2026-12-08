'use client';

import React, { useMemo, useState } from 'react';
import { DispatchImageRecord } from '@/lib/vehicle-board/types';

function isoToDmy(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

interface DispatchImagesModalProps {
  isOpen: boolean;
  onClose: () => void;
  images: DispatchImageRecord[];
  defaultDateIso: string;
  onDeleteImage: (id: string) => void;
}

export default function DispatchImagesModal({
  isOpen,
  onClose,
  images,
  defaultDateIso,
  onDeleteImage,
}: DispatchImagesModalProps) {
  const availableDates = useMemo(() => {
    const set = new Set<string>(images.map((im) => im.dateIso));
    if (defaultDateIso) set.add(defaultDateIso);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [images, defaultDateIso]);

  const [filterDate, setFilterDate] = useState<string>(defaultDateIso);

  if (!isOpen) return null;

  const activeDate = availableDates.includes(filterDate) ? filterDate : availableDates[0] || '';
  const dayImages = images.filter((im) => !activeDate || im.dateIso === activeDate);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-3xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50 px-5 py-4">
          <div>
            <h3 className="text-sm sm:text-base font-black text-slate-900">
              🖼️ Lịch Sử Ảnh Điều Phối Đã Dán ({dayImages.length} ảnh ngày {isoToDmy(activeDate)})
            </h3>
            <p className="text-xs text-slate-500">
              Lưu lại toàn bộ ảnh chụp màn hình Zalo đã dán theo từng ngày để xem &amp; đối chiếu lại.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={activeDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              {availableDates.map((d) => {
                const cnt = images.filter((im) => im.dateIso === d).length;
                return (
                  <option key={d} value={d}>
                    Ngày {isoToDmy(d)} ({cnt} ảnh)
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 rounded-full bg-slate-200/70 text-slate-600 hover:bg-slate-300 font-bold cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {dayImages.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Chưa có ảnh nào được dán trong ngày {isoToDmy(activeDate)}.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {dayImages.map((im, idx) => (
                <div
                  key={im.id}
                  className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-black text-slate-900">
                      #{idx + 1} · {new Date(im.createdAt).toLocaleTimeString('vi-VN', { hour12: false })}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteImage(im.id)}
                      className="rounded-lg border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      Xóa ảnh
                    </button>
                  </div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={im.dataUrl}
                    alt={`Ảnh điều phối ${idx + 1}`}
                    className="w-full max-h-64 rounded-xl border border-slate-200 bg-white object-contain"
                  />
                  <div className="text-[11px] text-slate-700 flex flex-wrap gap-1.5">
                    {im.vehicles.length > 0 && (
                      <span className="rounded bg-indigo-100 px-2 py-0.5 font-bold text-indigo-900">
                        Tàu: {im.vehicles.join(', ')}
                      </span>
                    )}
                    {im.kcs && (
                      <span className="rounded bg-emerald-100 px-2 py-0.5 font-bold text-emerald-900">
                        KCS: {im.kcs}
                      </span>
                    )}
                    {im.customerGroup && (
                      <span className="rounded bg-amber-100 px-2 py-0.5 font-bold text-amber-900">
                        Nhóm: {im.customerGroup}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
