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

const FILE_FIELDS: {
  key: FileKey;
  label: string;
  hint: string;
  icon: string;
}[] = [
  { key: 'khoFile', label: 'File Lúa Khô', hint: 'VD: THỊNH_TỔNG_NHẬP_LÚA_KHÔ_NĂM_2026.xlsx', icon: '☀️' },
  { key: 'tuoiFile', label: 'File Lúa Tươi', hint: 'VD: THỊNH_TỔNG_SỐ_LIỆU_NHẬP_LÚA_TƯƠI_2026.xlsx', icon: '🌾' },
  { key: 'xayLucFile', label: 'File Xay Lúa 1, 2', hint: 'VD: 1_FILE_XAY_LUC_1_2_2026.xlsx', icon: '⚙️' },
  { key: 'xayNsxFile', label: 'File Xay Nông Sản Xanh (NSX TM)', hint: 'VD: 1_XAY_NONG_SAN_XANH_2026.xlsx', icon: '🏭' },
];

// Vercel giới hạn body request ~4.5MB; để dư một chút cho header.
const MAX_BODY_BYTES = 4.3 * 1024 * 1024;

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

function fmtSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Nén gzip JSON ngay trên trình duyệt. Trả về null nếu trình duyệt không hỗ trợ. */
async function gzipJson(obj: unknown): Promise<Blob | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Blob([JSON.stringify(obj)]).stream().pipeThrough(new CompressionStream('gzip'));
  return await new Response(stream).blob();
}

function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  );
}

function StatCard({
  label,
  value,
  tone,
  icon,
}: {
  label: string;
  value: string;
  tone: 'emerald' | 'indigo' | 'rose' | 'amber';
  icon: string;
}) {
  const tones: Record<string, string> = {
    emerald: 'from-emerald-50 to-white border-emerald-200 text-emerald-700',
    indigo: 'from-indigo-50 to-white border-indigo-200 text-indigo-700',
    rose: 'from-rose-50 to-white border-rose-200 text-rose-700',
    amber: 'from-amber-50 to-white border-amber-200 text-amber-700',
  };
  return (
    <div className={`rounded-2xl border bg-gradient-to-br p-4 shadow-sm ${tones[tone]}`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
        <span className="text-lg">{icon}</span>
      </div>
      <div className="mt-2 text-2xl font-extrabold tabular-nums">{value || '—'}</div>
    </div>
  );
}

interface CachedFileData {
  name: string;
  size: number;
  buffer: ArrayBuffer;
}

export default function RiceRecoveryReportView() {
  const [files, setFiles] = useState<Partial<Record<FileKey, CachedFileData>>>({});
  const [targetDate, setTargetDate] = useState<string>(() => yesterdayDateKey());
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [stage, setStage] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ApiResult | null>(null);
  const [dragKey, setDragKey] = useState<FileKey | null>(null);
  const fileInputRefs = useRef<Partial<Record<FileKey, HTMLInputElement | null>>>({});

  // Cần ít nhất 1 file Xay (số liệu thu hồi) và 1 file Lúa Khô/Lúa Tươi (cột "Ngày xay" quyết định lô nào xay trong ngày).
  const hasXay = Boolean(files.xayLucFile || files.xayNsxFile);
  const hasLua = Boolean(files.khoFile || files.tuoiFile);
  const readyToFilter = useMemo(() => hasXay && hasLua, [hasXay, hasLua]);
  const fileCount = Object.keys(files).length;
  const busy = loading || exporting;

  const NOT_READY_MESSAGE =
    'Cần tải lên ít nhất 1 file Xay (Xay Lúa 1,2 hoặc Xay Nông Sản Xanh) và ít nhất 1 file Lúa Khô/Lúa Tươi (để biết ngày xay).';

  async function buildPayload(format: 'json' | 'xlsx') {
    const payload: Record<string, unknown> = { targetDate, format };
    const fieldMap: [FileKey, string, string][] = [
      ['khoFile', 'khoSheets', 'Lúa Khô'],
      ['tuoiFile', 'tuoiSheets', 'Lúa Tươi'],
      ['xayLucFile', 'xayLucSheets', 'Xay Lúa 1, 2'],
      ['xayNsxFile', 'xayNsxSheets', 'Xay NSX'],
    ];
    for (const [fileKey, field, label] of fieldMap) {
      const f = files[fileKey];
      if (!f) continue;
      setStage(`Đang đọc file ${label}...`);
      try {
        payload[field] = await extractNeededSheets(f.buffer);
      } catch (e) {
        throw new Error(
          `Không đọc được file ${label} (${f.name}). Hãy kiểm tra file có phải .xlsx hợp lệ và không bị khóa/hỏng. ${
            e instanceof Error ? e.message : ''
          }`.trim()
        );
      }
    }
    return payload;
  }

  async function describeHttpError(res: Response): Promise<string> {
    if (res.status === 413) return 'Dữ liệu gửi lên quá lớn so với giới hạn máy chủ (413).';
    if (res.status === 401 || res.status === 403) return 'Phiên đăng nhập hết hạn hoặc không đủ quyền. Hãy đăng nhập lại.';
    if (res.status === 504) return 'Máy chủ xử lý quá lâu (timeout). Hãy thử lại hoặc giảm dung lượng file.';
    const text = await res.text().catch(() => '');
    try {
      const data = JSON.parse(text);
      if (data?.error) return String(data.error);
    } catch {
      /* không phải JSON */
    }
    return `Máy chủ báo lỗi (mã ${res.status}). ${text.slice(0, 160)}`.trim();
  }

  /** Gửi dữ liệu lên API (có nén gzip) và trả về Response. Ném lỗi với thông báo dễ hiểu nếu thất bại. */
  async function callApi(format: 'json' | 'xlsx'): Promise<Response> {
    const payload = await buildPayload(format);

    setStage('Đang nén dữ liệu...');
    const gz = await gzipJson(payload);
    let init: RequestInit;
    if (gz) {
      if (gz.size > MAX_BODY_BYTES) {
        throw new Error(
          `Dữ liệu sau khi nén vẫn lớn (${fmtSize(gz.size)}), vượt giới hạn máy chủ (~4,5 MB). ` +
            'Hãy dùng file Excel chỉ chứa dữ liệu của các tháng gần đây rồi thử lại.'
        );
      }
      init = {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Body-Encoding': 'gzip' },
        body: gz,
      };
    } else {
      const json = JSON.stringify(payload);
      if (json.length > MAX_BODY_BYTES) {
        throw new Error(
          `Dữ liệu quá lớn (${fmtSize(json.length)}) và trình duyệt này không hỗ trợ nén. Hãy dùng Chrome/Edge bản mới.`
        );
      }
      init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json };
    }

    setStage(format === 'xlsx' ? 'Máy chủ đang tạo file Excel...' : 'Máy chủ đang lọc dữ liệu...');
    let res: Response;
    try {
      res = await fetch('/api/rice-recovery/parse', init);
    } catch {
      throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
    }
    if (!res.ok) throw new Error(await describeHttpError(res));
    return res;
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
      const res = await callApi('json');
      setResult((await res.json()) as ApiResult);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Có lỗi xảy ra khi lọc dữ liệu.');
    } finally {
      setLoading(false);
      setStage('');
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
      const res = await callApi('xlsx');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `BaoCaoThuHoiLuaKho_${targetDate}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Có lỗi xảy ra khi xuất file Excel.');
    } finally {
      setExporting(false);
      setStage('');
    }
  }

  async function handlePickFile(key: FileKey, file: File | null) {
    if (!file) {
      setFiles((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      setError(null);
      setFiles((prev) => ({
        ...prev,
        [key]: { name: file.name, size: file.size, buffer },
      }));
    } catch {
      setError(
        `Không đọc được file "${file.name}" vì file đang bị Excel khóa hoặc vừa thay đổi trên máy. Hãy bấm Ctrl+S lưu file trong Excel rồi chọn lại.`
      );
    }
  }

  function handleDrop(key: FileKey, e: React.DragEvent) {
    e.preventDefault();
    setDragKey(null);
    const f = e.dataTransfer.files?.[0];
    if (!f) return;
    if (!/\.xlsx?$/i.test(f.name)) {
      setError('Chỉ nhận file Excel (.xlsx hoặc .xls).');
      return;
    }
    setError(null);
    handlePickFile(key, f);
  }

  const summary = result?.summary;

  return (
    <div className="space-y-6">
      {/* ===== Tiêu đề ===== */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-teal-600 via-teal-500 to-emerald-500 p-6 text-white shadow-lg sm:p-8">
        <div className="pointer-events-none absolute -right-10 -top-10 h-48 w-48 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-16 left-1/3 h-48 w-48 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex items-start gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/20 text-3xl backdrop-blur">
            📊
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              Báo Cáo Thu Hồi Lúa Tươi/Khô Theo Ngày
            </h1>
            <p className="mt-2 max-w-4xl text-sm leading-relaxed text-emerald-50">
              Tải lên các file Excel, chọn ngày xay cần lọc (mặc định là ngày hôm qua). Hệ thống dựa vào cột
              &quot;Ngày xay&quot; của file Lúa Khô / Lúa Tươi để chọn các lô đã xay, rồi ghép số liệu thu hồi từ file
              Xay theo đúng mẫu bảng kê đang dùng thủ công.
            </p>
          </div>
        </div>
      </div>

      {/* ===== Bước 1: Tải file ===== */}
      <section>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-sm font-bold text-white">
            1
          </span>
          <h2 className="text-base font-bold text-slate-800">Tải các file Excel</h2>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              hasLua ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
            }`}
          >
            {hasLua ? '✓' : '○'} Cần ≥ 1 file Lúa Khô/Tươi
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              hasXay ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
            }`}
          >
            {hasXay ? '✓' : '○'} Cần ≥ 1 file Xay
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {FILE_FIELDS.map(({ key, label, hint, icon }) => {
            const current = files[key];
            const isDrag = dragKey === key;
            return (
              <div
                key={key}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragKey(key);
                }}
                onDragLeave={() => setDragKey((k) => (k === key ? null : k))}
                onDrop={(e) => handleDrop(key, e)}
                className={`group rounded-2xl border-2 p-4 shadow-sm transition ${
                  isDrag
                    ? 'border-dashed border-emerald-500 bg-emerald-50'
                    : current
                    ? 'border-emerald-300 bg-gradient-to-br from-emerald-50 to-white'
                    : 'border-dashed border-slate-300 bg-white hover:border-emerald-400 hover:bg-emerald-50/40'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-2xl ${
                      current ? 'bg-emerald-100' : 'bg-slate-100'
                    }`}
                  >
                    {current ? '✅' : icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <label className="block text-sm font-bold text-slate-800">{label}</label>
                    <p className="mt-0.5 truncate text-xs text-slate-400" title={hint}>
                      {hint}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRefs.current[key]?.click()}
                    disabled={busy}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-emerald-400 hover:text-emerald-700 disabled:opacity-50"
                  >
                    {current ? 'Đổi file' : 'Chọn file...'}
                  </button>
                  {current ? (
                    <>
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-emerald-700" title={current.name}>
                        {current.name} <span className="text-slate-400">({fmtSize(current.size)})</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handlePickFile(key, null)}
                        disabled={busy}
                        className="rounded-md px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                        title="Bỏ file này"
                      >
                        ✕ Bỏ
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-slate-400">hoặc kéo thả file vào đây</span>
                  )}
                </div>
                <input
                  ref={(el) => {
                    fileInputRefs.current[key] = el;
                  }}
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    handlePickFile(key, e.target.files?.[0] ?? null);
                    e.target.value = '';
                  }}
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* ===== Bước 2: Chọn ngày & thao tác ===== */}
      <section>
        <div className="mb-3 flex items-center gap-3">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-sm font-bold text-white">
            2
          </span>
          <h2 className="text-base font-bold text-slate-800">Chọn ngày xay và xuất báo cáo</h2>
        </div>

        <div className="flex flex-wrap items-end gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <label className="block text-sm font-bold text-slate-800">Ngày xay cần lọc</label>
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="mt-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-medium focus:border-emerald-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-200"
            />
          </div>

          <button
            type="button"
            onClick={handleFilter}
            disabled={busy || !readyToFilter}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-sm font-bold text-white shadow-md transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? <Spinner /> : '🔍'} {loading ? 'Đang lọc...' : 'Lọc dữ liệu'}
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={busy || !readyToFilter}
            className="inline-flex items-center gap-2 rounded-xl border-2 border-emerald-600 bg-white px-5 py-2.5 text-sm font-bold text-emerald-700 shadow-sm transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {exporting ? <Spinner /> : '📥'} {exporting ? 'Đang xuất...' : 'Tải Excel'}
          </button>

          {fileCount > 0 && !busy && (
            <button
              type="button"
              onClick={() => {
                setFiles({});
                setResult(null);
                setError(null);
              }}
              className="ml-auto text-xs font-semibold text-slate-400 hover:text-rose-600"
            >
              Xóa tất cả file
            </button>
          )}

          <p className="basis-full text-xs text-slate-400">
            Mặc định là ngày hôm qua. Lọc theo cột &quot;Ngày xay&quot; của file Lúa Khô / Lúa Tươi.
            {!readyToFilter && ' Hãy tải đủ file ở bước 1 để mở khóa nút Lọc / Tải Excel.'}
          </p>
        </div>

        {busy && stage && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-medium text-indigo-700">
            <Spinner /> {stage}
          </div>
        )}
      </section>

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 shadow-sm">
          <span className="text-lg leading-none">⚠️</span>
          <p className="flex-1 whitespace-pre-line">{error}</p>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-rose-400 hover:text-rose-700"
            aria-label="Đóng thông báo"
          >
            ✕
          </button>
        </div>
      )}

      {/* ===== Kết quả ===== */}
      {result && summary && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Số lô đã xay" value={String(summary.rowCount)} tone="indigo" icon="📦" />
            <StatCard label="TL thu hồi lúa khô TB" value={fmtNum(summary.avgTyLeThuHoiLuaKho, 2)} tone="emerald" icon="📈" />
            <StatCard label="TL thu hồi đầu vào TB" value={fmtNum(summary.avgTlThuHoiDauVao, 2)} tone="amber" icon="⚖️" />
            <StatCard label="Tổng chênh lệch (kg)" value={fmtChenhLech(summary.totalChenhLech)} tone="rose" icon="🧮" />
          </div>

          {(summary.missingFiles.length > 0 || summary.notFoundLotCodes.length > 0) && (
            <div className="space-y-1 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {summary.missingFiles.map((m, i) => (
                <p key={`mf-${i}`}>⚠ {m}</p>
              ))}
              {summary.notFoundLotCodes.length > 0 && (
                <p>⚠ Không tìm thấy KSC/Địa điểm cân cho các mã lô: {summary.notFoundLotCodes.join(', ')}</p>
              )}
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white px-5 py-4">
              <h2 className="text-base font-extrabold text-slate-900 sm:text-lg">
                BẢNG KÊ BÁO CÁO THU HỒI LÚA TƯƠI KHÔ NGÀY {summary.targetDateDmy}
              </h2>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow hover:bg-emerald-500 disabled:opacity-50"
              >
                {exporting ? <Spinner /> : '📥'} Tải Excel
              </button>
            </div>

            <div className="max-h-[70vh] overflow-auto">
              <table className="min-w-full border-separate border-spacing-0 text-sm">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-teal-100 text-center text-xs text-teal-950">
                    <td colSpan={8} className="px-3 py-1.5 text-right font-bold uppercase tracking-wide text-teal-800">
                      Trung bình / Tổng
                    </td>
                    <td className="border-b border-teal-200 py-1.5 font-bold text-red-700">
                      {fmtNum(summary.avgTyLeThuHoiLuaKho, 2)}
                    </td>
                    <td className="border-b border-teal-200 py-1.5 font-bold text-red-700">
                      {fmtNum(summary.avgTlThuHoiDauVao, 2)}
                    </td>
                    <td className="border-b border-teal-200 py-1.5 font-bold text-red-700">
                      {fmtChenhLech(summary.totalChenhLech)}
                    </td>
                    <td className="border-b border-teal-200" />
                  </tr>
                  <tr className="bg-[#0F766E] text-center text-xs font-bold text-white">
                    {[
                      'STT',
                      'KSC',
                      'Ngày Tháng',
                      'Tên Phương Tiện',
                      'Điểm Sấy',
                      'Nhà cung cấp',
                      'Loại Lúa',
                      'Mã Lô',
                      'Tỷ Lệ Thu Hồi Lúa Khô (kg)',
                      'TL Thu Hồi Đầu Vào (Kg)',
                      'Chênh Lệch (LK- ĐV)',
                      'Địa điểm cân',
                    ].map((h) => (
                      <th key={h} className="border-b border-r border-teal-800 px-3 py-2.5 last:border-r-0">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r, idx) => (
                    <tr key={idx} className="text-center text-xs odd:bg-white even:bg-slate-50/70 hover:bg-emerald-50/60">
                      <td className="border-b border-slate-100 px-3 py-2 text-slate-400">{idx + 1}</td>
                      <td className="border-b border-slate-100 px-3 py-2 font-bold text-slate-800 whitespace-pre-line">{r.ksc}</td>
                      <td className="border-b border-slate-100 px-3 py-2">{formatDmy(r.ngayThang)}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-left">{r.tenPhuongTien}</td>
                      <td className="border-b border-slate-100 px-3 py-2">{r.diemSay}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-left whitespace-pre-line">{r.nhaCungCap}</td>
                      <td className="border-b border-slate-100 px-3 py-2">
                        <span className="rounded-full bg-sky-100 px-2 py-0.5 font-semibold text-sky-700">{r.loaiLua}</span>
                      </td>
                      <td className="border-b border-slate-100 px-3 py-2 font-medium whitespace-pre-line">{r.maLo}</td>
                      <td className="border-b border-slate-100 px-3 py-2 tabular-nums">{fmtNum(r.tyLeThuHoiLuaKho, 2)}</td>
                      <td className="border-b border-slate-100 px-3 py-2 font-bold tabular-nums text-red-700">
                        {fmtNum(r.tlThuHoiDauVao, 2)}
                      </td>
                      <td
                        className={`border-b border-slate-100 px-3 py-2 font-semibold tabular-nums ${
                          (r.chenhLech ?? 0) < 0 ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {fmtChenhLech(r.chenhLech)}
                      </td>
                      <td className="border-b border-slate-100 px-3 py-2 text-left">{r.diaDiemCan}</td>
                    </tr>
                  ))}
                  {result.rows.length === 0 && (
                    <tr>
                      <td colSpan={12} className="px-4 py-10 text-center text-sm text-slate-400">
                        <div className="text-3xl">🗂️</div>
                        Không có lô nào có &quot;Ngày xay&quot; = {summary.targetDateDmy}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-400">
              Tổng cộng {summary.rowCount} dòng.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
