import React from 'react';
import {
  DailyIntakeReportResult,
  formatKgVN,
} from '@/lib/rice-payroll/daily-intake-report';

type PendingVehiclesSummary = DailyIntakeReportResult['pendingVehicles'];

export function PendingVehiclesKpiCard({
  pendingVehicles,
}: {
  pendingVehicles: PendingVehiclesSummary;
}) {
  const { count, khoCount, tuoiCount, minDate, maxDate } = pendingVehicles;
  const breakdownParts: string[] = [];
  if (tuoiCount > 0) breakdownParts.push(`${tuoiCount} tươi`);
  if (khoCount > 0) breakdownParts.push(`${khoCount} khô`);

  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4 shadow-sm">
      <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
        PT Chưa Về (Chờ TT)
      </span>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="text-2xl font-black text-rose-700">
          {String(count).padStart(2, '0')}
        </span>
        <span className="text-xs font-bold text-rose-600">phương tiện</span>
      </div>
      {(breakdownParts.length > 0 || minDate) && (
        <div className="mt-1 space-y-0.5 text-[11px] text-rose-600">
          {breakdownParts.length > 0 && (
            <div className="font-semibold">{breakdownParts.join(' · ')}</div>
          )}
          {minDate && (
            <div>
              {minDate} - {maxDate}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function PendingVehiclesTable({
  pendingVehicles,
  titlePrefix = '🚢 Chi Tiết Phương Tiện Chưa Về, Chờ Thanh Toán',
}: {
  pendingVehicles: PendingVehiclesSummary;
  titlePrefix?: string;
}) {
  if (pendingVehicles.vehicles.length === 0) {
    return null;
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-sm">
      <div className="border-b border-rose-100 bg-rose-50/60 px-5 py-3 flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-wider text-rose-900">
          {titlePrefix} ({pendingVehicles.count} PT)
        </h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-bold">
              <th className="px-4 py-2.5">Ngày Cân</th>
              <th className="px-4 py-2.5">Nguồn</th>
              <th className="px-4 py-2.5">Phương Tiện</th>
              <th className="px-4 py-2.5">Loại Lúa</th>
              <th className="px-4 py-2.5 text-right">Số Lượng (kg)</th>
              <th className="px-4 py-2.5">Trạng Thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {pendingVehicles.vehicles.map((v, idx) => {
              const isTuoi = v.riceKind === 'tuoi';
              return (
                <tr key={idx} className="hover:bg-rose-50/30">
                  <td className="px-4 py-2 font-mono text-slate-700">{v.ngayCan}</td>
                  <td className="px-4 py-2">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        isTuoi
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {isTuoi ? 'Lúa Tươi' : 'Lúa Khô'}
                    </span>
                  </td>
                  <td className="px-4 py-2 font-bold text-slate-900">
                    {v.phuongTien || '—'}
                  </td>
                  <td className="px-4 py-2 text-slate-700">{v.loaiLua}</td>
                  <td className="px-4 py-2 text-right font-mono font-semibold text-slate-800">
                    {formatKgVN(v.slKg)}
                  </td>
                  <td className="px-4 py-2 text-rose-700 font-medium">
                    {v.pendingNote || 'PT chưa về, chờ TT'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
