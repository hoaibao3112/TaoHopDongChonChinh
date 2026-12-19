'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  auditMillingDates,
  getSourceLabel,
  MillingCheckStatus,
  MillingLotEntry,
  parseMillingWorkbook,
  parseRiceLotsFromWorkbook,
  RiceLotRecord,
} from '@/lib/rice-audit/milling-date-audit';

function formatIsoDmy(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export default function MillingDateAuditTab() {
  const [luc12Entries, setLuc12Entries] = useState<MillingLotEntry[]>([]);
  const [nsxEntries, setNsxEntries] = useState<MillingLotEntry[]>([]);
  const [khoRecords, setKhoRecords] = useState<RiceLotRecord[]>([]);
  const [tuoiRecords, setTuoiRecords] = useState<RiceLotRecord[]>([]);

  const [fileNames, setFileNames] = useState<{
    luc12?: string;
    nsx?: string;
    kho?: string;
    tuoi?: string;
  }>({});

  const [selectedDateIso, setSelectedDateIso] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | MillingCheckStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const luc12Ref = useRef<HTMLInputElement>(null);
  const nsxRef = useRef<HTMLInputElement>(null);
  const khoRef = useRef<HTMLInputElement>(null);
  const tuoiRef = useRef<HTMLInputElement>(null);

  const handleUpload = async (
    kind: 'luc12' | 'nsx' | 'kho' | 'tuoi',
    file: File | undefined
  ) => {
    if (!file) return;
    setErrorMessage(null);
    try {
      const buf = await file.arrayBuffer();
      if (kind === 'luc12') {
        const parsed = parseMillingWorkbook(buf, 'luc12');
        setLuc12Entries(parsed);
        setFileNames((p) => ({ ...p, luc12: file.name }));
      } else if (kind === 'nsx') {
        const parsed = parseMillingWorkbook(buf, 'nsx');
        setNsxEntries(parsed);
        setFileNames((p) => ({ ...p, nsx: file.name }));
      } else if (kind === 'kho') {
        const parsed = parseRiceLotsFromWorkbook(buf, 'KHO');
        setKhoRecords(parsed);
        setFileNames((p) => ({ ...p, kho: file.name }));
      } else {
        const parsed = parseRiceLotsFromWorkbook(buf, 'TUOI');
        setTuoiRecords(parsed);
        setFileNames((p) => ({ ...p, tuoi: file.name }));
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `Lỗi đọc file "${file.name}": ${err.message}`
          : `Không đọc được file "${file.name}".`
      );
    }
  };

  const allMillingEntries = useMemo(
    () => [...luc12Entries, ...nsxEntries],
    [luc12Entries, nsxEntries]
  );
  const allRiceRecords = useMemo(
    () => [...khoRecords, ...tuoiRecords],
    [khoRecords, tuoiRecords]
  );

  const report = useMemo(() => {
    if (allMillingEntries.length === 0) return null;
    return auditMillingDates({
      millingEntries: allMillingEntries,
      riceRecords: allRiceRecords,
      selectedDateIso: selectedDateIso || undefined,
    });
  }, [allMillingEntries, allRiceRecords, selectedDateIso]);

  const filteredItems = useMemo(() => {
    if (!report) return [];
    const q = searchTerm.trim().toLowerCase();
    return report.items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      const hay = [
        item.milling.lotCode,
        item.milling.maLau || '',
        item.maLauGroup?.maLau || '',
        item.maLauGroup?.siblingLotCodes.join(' ') || '',
        item.milling.supplier,
        item.milling.vehicle,
        item.milling.variety,
        item.milling.millingCode,
        item.message,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [report, statusFilter, searchTerm]);

  const handleCopyNeedUpdate = async () => {
    if (!report) return;
    const needFix = report.items.filter((i) => i.status !== 'matched');
    const lines: string[] = [];
    lines.push(
      `KIỂM TRA CẬP NHẬT NGÀY XAY ${
        report.selectedDateIso === 'ALL'
          ? '(TẤT CẢ NGÀY)'
          : `NGÀY ${formatIsoDmy(report.selectedDateIso)}`
      }`
    );

    if (needFix.length === 0) {
      lines.push('✅ Tất cả các lô đã xay đều đã được cập nhật đúng Ngày xay vào File Lúa!');
    } else {
      lines.push(`❌ CẦN KIỂM TRA / CẬP NHẬT (${needFix.length} lô):`);
      needFix.forEach((it, idx) => {
        lines.push(
          `${idx + 1}. [${getSourceLabel(it.milling.source)}] Mã lô: ${it.milling.lotCode} (${it.milling.supplier} - ${it.milling.vehicle}) — ${it.message}`
        );
      });
    }

    if (report.reverseAlerts.length > 0) {
      lines.push(`\n⚠️ FILE LÚA CÓ NGÀY XAY NHƯNG CHƯA THẤY BÊN FILE XAY (${report.reverseAlerts.length} lô):`);
      report.reverseAlerts.forEach((r, idx) => {
        lines.push(`${idx + 1}. ${r.message}`);
      });
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setErrorMessage('Không thể copy tự động.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-emerald-200 bg-white p-4 sm:p-5 shadow-2xs space-y-4">
        <div>
          <h2 className="text-base sm:text-lg font-black text-slate-900">
            Kiểm Tra Cập Nhật Ngày Xay (Lứt 1-2 &amp; NSX TM ↔ File Lúa Khô / Lúa Tươi)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Nạp 2 file Xay đã nhập (<strong>Lứt 1-2</strong>, <strong>NSX TM</strong>) cùng <strong>File Lúa Khô</strong> &amp; <strong>File Lúa Tươi</strong> để kiểm tra xem bạn đã cập nhật đúng Ngày xay vào từng Mã Lô chưa (chỉ kiểm tra, không sửa file).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <input
            ref={luc12Ref}
            type="file"
            accept=".xlsx,.xls"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleUpload('luc12', f);
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => luc12Ref.current?.click()}
            className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3 text-left hover:bg-indigo-100/70 cursor-pointer"
          >
            <div className="text-xs font-black text-indigo-950">
              1. File Xay Lứt 1-2 (.xlsx)
            </div>
            <div className="text-[11px] text-indigo-700 truncate mt-0.5">
              {fileNames.luc12
                ? `${fileNames.luc12} (${luc12Entries.length} lô)`
                : 'Chưa chọn (sheet LỨC 1, LỨC 2)'}
            </div>
          </button>

          <input
            ref={nsxRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleUpload('nsx', f);
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => nsxRef.current?.click()}
            className="rounded-2xl border border-violet-200 bg-violet-50/70 p-3 text-left hover:bg-violet-100/70 cursor-pointer"
          >
            <div className="text-xs font-black text-violet-950">
              2. File Xay NSX TM (.xlsx)
            </div>
            <div className="text-[11px] text-violet-700 truncate mt-0.5">
              {fileNames.nsx
                ? `${fileNames.nsx} (${nsxEntries.length} lô)`
                : 'Chưa chọn (sheet LỨC NSX)'}
            </div>
          </button>

          <input
            ref={khoRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleUpload('kho', f);
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => khoRef.current?.click()}
            className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-left hover:bg-amber-100/70 cursor-pointer"
          >
            <div className="text-xs font-black text-amber-950">
              3. File Lúa Khô (.xlsx)
            </div>
            <div className="text-[11px] text-amber-800 truncate mt-0.5">
              {fileNames.kho
                ? `${fileNames.kho} (${khoRecords.length} lô)`
                : 'Chưa chọn (cột Ngày xay)'}
            </div>
          </button>

          <input
            ref={tuoiRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleUpload('tuoi', f);
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => tuoiRef.current?.click()}
            className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 text-left hover:bg-emerald-100/70 cursor-pointer"
          >
            <div className="text-xs font-black text-emerald-950">
              4. File Lúa Tươi (.xlsx)
            </div>
            <div className="text-[11px] text-emerald-800 truncate mt-0.5">
              {fileNames.tuoi
                ? `${fileNames.tuoi} (${tuoiRecords.length} lô)`
                : 'Chưa chọn (Máy 1 / Máy 2 / NSX)'}
            </div>
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
          {errorMessage}
        </div>
      )}

      {report && (
        <>
          {/* Bộ lọc ngày & 4 thẻ tổng quan */}
          <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-black text-slate-700">Ngày xay cần kiểm tra:</span>
                <select
                  value={report.selectedDateIso}
                  onChange={(e) => setSelectedDateIso(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900"
                >
                  <option value="ALL">Tất cả các ngày ({report.availableDatesIso.length} ngày)</option>
                  {report.availableDatesIso.slice(0, 60).map((iso) => (
                    <option key={iso} value={iso}>
                      Ngày {formatIsoDmy(iso)}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleCopyNeedUpdate}
                className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-black text-white hover:bg-slate-800 cursor-pointer"
              >
                {copied ? '✅ Đã Copy!' : '📋 Copy danh sách cần cập nhật'}
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-bold text-slate-500">Tổng lô đã xay</div>
                <div className="text-lg font-black text-slate-900">
                  {report.summary.totalChecked} lô
                </div>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                <div className="text-[11px] font-bold text-emerald-700">Đã cập nhật đúng</div>
                <div className="text-lg font-black text-emerald-900">
                  {report.summary.matchedCount} lô
                </div>
              </div>
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3">
                <div className="text-[11px] font-bold text-rose-700">Chưa điền Ngày xay</div>
                <div className="text-lg font-black text-rose-900">
                  {report.summary.missingDateCount} lô
                </div>
              </div>
              <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3">
                <div className="text-[11px] font-bold text-amber-800">
                  Lệch ngày / Nhầm cột / Chưa thấy lô
                </div>
                <div className="text-lg font-black text-amber-950">
                  {report.summary.wrongDateOrColCount + report.summary.notFoundCount} lô
                </div>
              </div>
            </div>
          </div>

          {report.reverseAlerts.length > 0 && (
            <div className="rounded-3xl border border-amber-300 bg-amber-50/80 p-4 space-y-2">
              <div className="text-xs font-black text-amber-950">
                ⚠️ Cảnh báo chiều ngược ({report.reverseAlerts.length} lô): File Lúa có ghi Ngày xay {formatIsoDmy(report.selectedDateIso)} nhưng chưa thấy bên File Xay:
              </div>
              <ul className="list-disc pl-5 text-xs font-semibold text-amber-900 space-y-0.5">
                {report.reverseAlerts.slice(0, 20).map((r, i) => (
                  <li key={i}>{r.message}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Bảng kết quả */}
          <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    statusFilter === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Tất cả ({report.items.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('missing_date')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    statusFilter === 'missing_date'
                      ? 'bg-rose-700 text-white'
                      : 'bg-rose-50 text-rose-800'
                  }`}
                >
                  ❌ Chưa điền ({report.summary.missingDateCount})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('wrong_date')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    statusFilter === 'wrong_date'
                      ? 'bg-amber-600 text-white'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  ⚠️ Lệch ngày ({report.items.filter((i) => i.status === 'wrong_date').length})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('wrong_column')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    statusFilter === 'wrong_column'
                      ? 'bg-amber-600 text-white'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  🔀 Nhầm cột ({report.items.filter((i) => i.status === 'wrong_column').length})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('not_found_in_rice')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    statusFilter === 'not_found_in_rice'
                      ? 'bg-slate-700 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  ❓ Chưa thấy lô ({report.summary.notFoundCount})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('matched')}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    statusFilter === 'matched'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-emerald-50 text-emerald-800'
                  }`}
                >
                  ✅ Đã đúng ({report.summary.matchedCount})
                </button>
              </div>

              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Tìm mã lô, NCC, phương tiện..."
                className="w-60 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold"
              />
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-emerald-800 text-[11px] font-black uppercase text-white">
                  <tr>
                    <th className="px-3 py-2.5">Nguồn Xay</th>
                    <th className="px-3 py-2.5">Ngày Xay</th>
                    <th className="px-3 py-2.5">Mã Lô</th>
                    <th className="px-3 py-2.5">Nhà cung cấp / PT</th>
                    <th className="px-3 py-2.5">Cột cần điền ở File Lúa</th>
                    <th className="px-3 py-2.5">Trạng thái đối chiếu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.slice(0, 200).map((item) => (
                    <tr
                      key={item.id}
                      className={
                        item.status === 'missing_date'
                          ? 'bg-rose-50/60'
                          : item.status === 'wrong_date' || item.status === 'wrong_column'
                            ? 'bg-amber-50/60'
                            : item.status === 'not_found_in_rice'
                              ? 'bg-slate-50'
                              : ''
                      }
                    >
                      <td className="px-3 py-2 font-black text-slate-900">
                        {getSourceLabel(item.milling.source)}
                        <div className="text-[10px] font-medium text-slate-500">
                          Dòng {item.milling.rowNumber} ({item.milling.millingCode || '—'})
                        </div>
                      </td>
                      <td className="px-3 py-2 font-bold text-slate-900">
                        {item.milling.millingDateDmy}
                      </td>
                      <td className="px-3 py-2 font-black text-indigo-700">
                        <div>{item.milling.lotCode}</div>
                        {item.maLauGroup && (
                          <div className="mt-1 inline-flex items-center rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            Mã Lau: {item.maLauGroup.maLau} ({item.maLauGroup.monthLabel} · {item.maLauGroup.totalLots} lô)
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-bold text-slate-800">
                          {item.milling.supplier || item.riceMatch?.supplier || '—'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {item.milling.vehicle || item.riceMatch?.vehicle || '—'} ·{' '}
                          {item.milling.variety || item.riceMatch?.variety || ''}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-700">
                        {item.expectedColumnLabel}
                        {item.riceMatch && (
                          <div className="text-[10px] text-slate-500">
                            Hiện tại: {item.actualDateInExpectedColDmy}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 font-bold">
                        {item.status === 'matched' ? (
                          <span className="text-emerald-700">✅ {item.message}</span>
                        ) : item.status === 'missing_date' ? (
                          <span className="text-rose-700">❌ {item.message}</span>
                        ) : item.status === 'not_found_in_rice' ? (
                          <span className="text-slate-600">❓ {item.message}</span>
                        ) : (
                          <span className="text-amber-800">⚠️ {item.message}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
