'use client';

import React, { useMemo, useRef, useState } from 'react';
import { extractNeededSheets } from '../lib/rice-recovery/slim-upload';

interface RecoveryRow {
  ksc: string;
  ngayThang: string | null;
  tenPhuongTien: string;
  diemSay: string;
  nhaCungCap: string;
  loaiLua: string;
  maLo: string;
  tyLeThuHoiLuaKho: number | null;
  tlThuHoiDauVao: number | null;
  chenhLech: number | null;
  diaDiemCan: string;
  sheetSource: string;
}

interface RecoverySummary {
  avgTyLeThuHoiLuaKho: number | null;
  avgTlThuHoiDauVao: number | null;
  totalChenhLech: number | null;
  rowCount: number;
  targetDateKey: string;
  targetDateDmy: string;
  notFoundLotCodes: string[];
  missingFiles: string[];
}

interface ApiResult {
  rows: RecoveryRow[];
  summary: RecoverySummary;
}

type FileKey = 'khoFile' | 'tuoiFile' | 'xayLucFile' | 'xayNsxFile';

const FILE_FIELDS: { key: FileKey; label: string; hint: string }[] = [
  { key: 'khoFile', label: 'File Lúa Khô', hint: 'VD: THỊNH_TỔNG_NHẬP_LÚA_KHÔ_NĂM_2026.xlsx' },
  { key: 'tuoiFile', label: 'File Lúa Tươi', hint: 'VD: THỊNH_TỔNG_SỐ_LIỆU_NHẬP_LÚA_TƯƠI_2026.xlsx' },
  { key: 'xayLucFile', label: 'File Xay Lúa 1, 2', hint: 'VD: 1_FILE_XAY_LUC_1_2_2026.xlsx' },
  { key: 'xayNsxFile', label: 'File Xay Nông Sản Xanh (NSX TM)', hint: 'VD: 1_XAY_NONG_SAN_XANH_2026.xlsx' },
];

function yesterdayDateKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

function formatDmy(dateKey: string | null): string {
  if (!dateKey) return '';
  const [y, m, d] = dateKey.split('-');
  return `${d}/${m}/${y}`;
}

function fmtNum(n: number | null, digits = 0): string {
  if (n == null) return '';
  return n.toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fmtChenhLech(n: number | null): string {
  if (n == null) return '';
  const rounded = Math.round(n);
  if (rounded < 0) return `- ${Math.abs(rounded).toLocaleString('vi-VN')}`;
  return rounded.toLocaleString('vi-VN');
}

export default function RiceRecoveryReportView() {
  const [files, setFiles] = useState<Partial<Record<FileKey, File>>>({});
  const [targetDate, setTargetDate] = useState<string>(() => yesterdayDateKey());
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ApiResult | null>(null);
  const fileInputRefs = useRef<Partial<Record<FileKey, HTMLInputElement | null>>>({});

  // Cần ít nhất 1 file Xay (số liệu thu hồi) và 1 file Lúa Khô/Lúa Tươi (cột "Ngày xay" quyết định lô nào xay trong ngày).
  const readyToFilter = useMemo(
    () => Boolean((files.xayLucFile || files.xayNsxFile) && (files.khoFile || files.tuoiFile)),
    [files]
  );
  const NOT_READY_MESSAGE =
    'Cần tải lên ít nhất 1 file Xay (Xay Lúa 1,2 hoặc Xay Nông Sản Xanh) và ít nhất 1 file Lúa Khô/Lúa Tươi (để biết ngày xay).';

  async function buildPayload(format: 'json' | 'xlsx') {
    const payload: Record<string, unknown> = { targetDate, format };
    const fieldMap: [FileKey, string][] = [
      ['khoFile', 'khoSheets'],
      ['tuoiFile', 'tuoiSheets'],
      ['xayLucFile', 'xayLucSheets'],
      ['xayNsxFile', 'xayNsxSheets'],
    ];
    for (const [fileKey, field] of fieldMap) {
      const f = files[fileKey];
      if (f) payload[field] = await extractNeededSheets(f);
    }
    return payload;
  }

  async function handleFilter() {
    setError(null);
    setResult(null);
    if (!readyToFilter) {
      setError(NOT_READY_MESSAGE);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/rice-recovery/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(await buildPayload('json')),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Không lọc được dữ liệu.');
        return;
      }
      setResult(data as ApiResult);
    } catch {
      setError('Có lỗi xảy ra khi gửi dữ liệu lên máy chủ.');
    } finally {
      setLoading(false);
    }
  }

  async function handleExportExcel() {
    if (!readyToFilter) {
      setError(NOT_READY_MESSAGE);
      return;
    }
    setError(null);
    setExporting(true);
    try {
      const res = await fetch('/api/rice-recovery/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(await buildPayload('xlsx')),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || 'Không xuất được file Excel.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `BaoCaoThuHoiLuaKho_${targetDate}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError('Có lỗi xảy ra khi xuất file Excel.');
    } finally {
      setExporting(false);
    }
  }

  function handlePickFile(key: FileKey, file: File | null) {
    setFiles((prev) => {
      const next = { ...prev };
      if (file) next[key] = file;
      else delete next[key];
      return next;
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Báo Cáo Thu Hồi Lúa Tươi/Khô Theo Ngày</h1>
        <p className="mt-1 text-sm text-slate-600">
          Tải lên 4 file Excel bên dưới, chọn ngày xay cần lọc (mặc định là ngày hôm qua). Hệ thống dựa vào cột
          &quot;Ngày xay&quot; của file Lúa Khô / Lúa Tươi để chọn các lô đã xay, rồi ghép số liệu thu hồi từ file Xay
          theo đúng mẫu bảng kê đang dùng thủ công.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {FILE_FIELDS.map(({ key, label, hint }) => {
          const current = files[key];
          return (
            <div
              key={key}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <label className="block text-sm font-semibold text-slate-800">{label}</label>
              <p className="mt-0.5 text-xs text-slate-400">{hint}</p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRefs.current[key]?.click()}
                  className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  Chọn file...
                </button>
                {current ? (
                  <span className="truncate text-xs text-emerald-700" title={current.name}>
                    ✓ {current.name}
                  </span>
                ) : (
                  <span className="text-xs text-slate-400">Chưa chọn file</span>
                )}
              </div>
              <input
                ref={(el) => {
                  fileInputRefs.current[key] = el;
                }}
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={(e) => handlePickFile(key, e.target.files?.[0] ?? null)}
              />
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-end gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <label className="block text-sm font-semibold text-slate-800">Ngày xay cần lọc</label>
          <input
            type="date"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
          <p className="mt-1 text-xs text-slate-400">
            Mặc định là ngày hôm qua. Lọc theo cột &quot;Ngày xay&quot; của file Lúa Khô / Lúa Tươi.
          </p>
        </div>

        <button
          type="button"
          onClick={handleFilter}
          disabled={loading || !readyToFilter}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? 'Đang lọc...' : 'Lọc dữ liệu'}
        </button>

        <button
          type="button"
          onClick={handleExportExcel}
          disabled={exporting || !readyToFilter}
          className="rounded-lg border border-emerald-600 px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {exporting ? 'Đang xuất...' : '📥 Tải Excel'}
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {result && (
        <>
          {(result.summary.missingFiles.length > 0 || result.summary.notFoundLotCodes.length > 0) && (
            <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {result.summary.missingFiles.map((m, i) => (
                <p key={`mf-${i}`}>⚠ {m}</p>
              ))}
              {result.summary.notFoundLotCodes.length > 0 && (
                <p>
                  ⚠ Không tìm thấy KSC/Địa điểm cân cho các mã lô:{' '}
                  {result.summary.notFoundLotCodes.join(', ')}
                </p>
              )}
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="px-4 pt-4">
              <h2 className="text-lg font-bold text-slate-900">
                BẢNG KÊ BÁO CÁO THU HỒI LÚA TƯƠI KHÔ NGÀY {result.summary.targetDateDmy}
              </h2>
            </div>
            <table className="mt-3 min-w-full border-collapse text-sm">
              <thead>
                <tr className="bg-violet-100 text-center text-xs text-violet-900">
                  <td colSpan={8} />
                  <td className="border border-slate-200 py-1 font-bold text-red-700">
                    {fmtNum(result.summary.avgTyLeThuHoiLuaKho, 2)}
                  </td>
                  <td className="border border-slate-200 py-1 font-bold text-red-700">
                    {fmtNum(result.summary.avgTlThuHoiDauVao, 2)}
                  </td>
                  <td className="border border-slate-200 py-1 font-bold text-red-700">
                    {fmtChenhLech(result.summary.totalChenhLech)}
                  </td>
                  <td className="border border-slate-200" />
                </tr>
                <tr className="bg-[#2F5597] text-center text-xs font-bold text-white">
                  <th className="border border-slate-300 px-2 py-2">STT</th>
                  <th className="border border-slate-300 px-2 py-2">KSC</th>
                  <th className="border border-slate-300 px-2 py-2">Ngày Tháng</th>
                  <th className="border border-slate-300 px-2 py-2">Tên Phương Tiện</th>
                  <th className="border border-slate-300 px-2 py-2">Điểm Sấy</th>
                  <th className="border border-slate-300 px-2 py-2">Nhà cung cấp</th>
                  <th className="border border-slate-300 px-2 py-2">Loại Lúa</th>
                  <th className="border border-slate-300 px-2 py-2">Mã Lô</th>
                  <th className="border border-slate-300 px-2 py-2">Tỷ Lệ Thu Hồi Lúa Khô (kg)</th>
                  <th className="border border-slate-300 px-2 py-2">TL Thu Hồi Đầu Vào (Kg)</th>
                  <th className="border border-slate-300 px-2 py-2">Chênh Lệch (LK- ĐV)</th>
                  <th className="border border-slate-300 px-2 py-2">Địa điểm cân</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r, idx) => (
                  <tr key={idx} className="text-center text-xs odd:bg-white even:bg-slate-50">
                    <td className="border border-slate-200 px-2 py-1">{idx + 1}</td>
                    <td className="border border-slate-200 px-2 py-1 font-semibold">{r.ksc}</td>
                    <td className="border border-slate-200 px-2 py-1">{formatDmy(r.ngayThang)}</td>
                    <td className="border border-slate-200 px-2 py-1 text-left">{r.tenPhuongTien}</td>
                    <td className="border border-slate-200 px-2 py-1">{r.diemSay}</td>
                    <td className="border border-slate-200 px-2 py-1 text-left">{r.nhaCungCap}</td>
                    <td className="border border-slate-200 px-2 py-1">{r.loaiLua}</td>
                    <td className="border border-slate-200 px-2 py-1">{r.maLo}</td>
                    <td className="border border-slate-200 px-2 py-1">{fmtNum(r.tyLeThuHoiLuaKho, 2)}</td>
                    <td className="border border-slate-200 px-2 py-1 font-semibold text-red-700">
                      {fmtNum(r.tlThuHoiDauVao, 2)}
                    </td>
                    <td
                      className={`border border-slate-200 px-2 py-1 ${
                        (r.chenhLech ?? 0) < 0 ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      {fmtChenhLech(r.chenhLech)}
                    </td>
                    <td className="border border-slate-200 px-2 py-1 text-left">{r.diaDiemCan}</td>
                  </tr>
                ))}
                {result.rows.length === 0 && (
                  <tr>
                    <td colSpan={12} className="px-4 py-6 text-center text-sm text-slate-400">
                      Không có lô nào có &quot;Ngày xay&quot; = {result.summary.targetDateDmy}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <p className="px-4 pb-4 pt-2 text-xs text-slate-400">
              Tổng cộng {result.summary.rowCount} dòng.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
