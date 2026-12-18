'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  auditBangKeData,
  formatBangKeAuditCopyText,
  ScannedBangKeData,
  ScannedBangKeRow,
} from '@/lib/bang-ke/audit';
import { formatNumberVi, parseViInteger } from '@/lib/bang-ke/calculator';
import {
  crossCheckBangKeWithWeighingSlips,
  ScannedWeighingSlipData,
} from '@/lib/bang-ke/weighing-slip-audit';

interface QueuedWeighingSlip {
  id: string;
  fileName: string;
  previewUrl: string;
  data: ScannedWeighingSlipData;
}

export default function BangKeAuditTab() {
  const [pasteTarget, setPasteTarget] = useState<'bang_ke' | 'weighing_slip'>('bang_ke');

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [isScanning, setIsScanning] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [data, setData] = useState<ScannedBangKeData | null>(null);

  // Phiếu cân chi tiết (tùy chọn)
  const [weighingSlips, setWeighingSlips] = useState<QueuedWeighingSlip[]>([]);
  const [isScanningSlip, setIsScanningSlip] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const slipFileInputRef = useRef<HTMLInputElement | null>(null);
  const slipsRef = useRef<QueuedWeighingSlip[]>([]);
  slipsRef.current = weighingSlips;

  const audit = useMemo(() => (data ? auditBangKeData(data) : null), [data]);

  const crossCheck = useMemo(() => {
    if (!data || weighingSlips.length === 0) return null;
    return crossCheckBangKeWithWeighingSlips(
      data,
      weighingSlips.map((s) => s.data)
    );
  }, [data, weighingSlips]);

  const copyText = useMemo(() => {
    if (!data || !audit) return '';
    const base = formatBangKeAuditCopyText(data, audit);
    if (!crossCheck) return base;
    return `${base}\n- Đối chiếu Phiếu Cân chi tiết: ${crossCheck.summaryMessage}`;
  }, [data, audit, crossCheck]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      slipsRef.current.forEach((s) => URL.revokeObjectURL(s.previewUrl));
    };
  }, []);

  const scanImageFile = useCallback(async (file: File) => {
    setErrorMessage(null);
    setCopied(false);
    setIsScanning(true);
    setFileName(file.name || 'anh-phieu-ke.png');

    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return objectUrl;
    });

    try {
      const formData = new FormData();
      formData.append('image', file);

      const res = await fetch('/api/bang-ke/scan', {
        method: 'POST',
        body: formData,
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        data?: { extracted: ScannedBangKeData };
      } | null;

      if (!res.ok || !json?.success || !json.data?.extracted) {
        throw new Error(json?.error || `Lỗi quét ảnh (HTTP ${res.status})`);
      }

      setData(json.data.extracted);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Không thể quét ảnh phiếu kê.'
      );
    } finally {
      setIsScanning(false);
    }
  }, []);

  const scanWeighingSlipFile = useCallback(async (file: File) => {
    setErrorMessage(null);
    setIsScanningSlip(true);

    try {
      const formData = new FormData();
      formData.append('image', file);
      const res = await fetch('/api/bang-ke/scan-weighing-slip', {
        method: 'POST',
        body: formData,
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        data?: { extracted: ScannedWeighingSlipData };
      } | null;

      if (!res.ok || !json?.success || !json.data?.extracted) {
        throw new Error(json?.error || `Lỗi quét Phiếu Cân (HTTP ${res.status})`);
      }

      const preview = URL.createObjectURL(file);
      setWeighingSlips((prev) => [
        ...prev,
        {
          id: `slip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          fileName: file.name || `phieu-can-${prev.length + 1}.png`,
          previewUrl: preview,
          data: json.data!.extracted,
        },
      ]);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Không thể quét ảnh Phiếu Cân.'
      );
    } finally {
      setIsScanningSlip(false);
    }
  }, []);

  const handleIncomingImage = useCallback(
    (file: File, target: 'bang_ke' | 'weighing_slip') => {
      if (target === 'weighing_slip') {
        void scanWeighingSlipFile(file);
      } else {
        void scanImageFile(file);
      }
    },
    [scanImageFile, scanWeighingSlipFile]
  );

  // Hỗ trợ Ctrl+V dán ảnh trực tiếp từ Zalo / Clipboard
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        const imgFile = Array.from(files).find((f) => f.type.startsWith('image/'));
        if (imgFile) {
          e.preventDefault();
          handleIncomingImage(imgFile, pasteTarget);
          return;
        }
      }

      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            handleIncomingImage(blob, pasteTarget);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [handleIncomingImage, pasteTarget]);

  const readClipboardAndScan = async (target: 'bang_ke' | 'weighing_slip') => {
    setPasteTarget(target);
    setErrorMessage(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.read !== 'function'
    ) {
      setErrorMessage(
        'Trình duyệt không hỗ trợ nút dán tự động. Bạn chỉ cần bấm phím Ctrl + V trên trang!'
      );
      return;
    }

    try {
      const clipboardItems = await navigator.clipboard.read();
      for (const item of clipboardItems) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const ext = imageType.split('/')[1] || 'png';
          const file = new File([blob], `zalo-${target}.${ext}`, {
            type: imageType,
          });
          handleIncomingImage(file, target);
          return;
        }
      }
      setErrorMessage(
        'Chưa thấy ảnh trong Clipboard. Hãy chuột phải vào ảnh trên Zalo chọn Copy rồi bấm lại hoặc bấm Ctrl + V.'
      );
    } catch {
      setErrorMessage(
        'Trình duyệt chưa cấp quyền đọc Clipboard qua nút. Bạn chỉ cần bấm Ctrl + V trực tiếp trên trang!'
      );
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void scanImageFile(file);
  };

  const handleSlipFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    files.forEach((f) => void scanWeighingSlipFile(f));
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      handleIncomingImage(file, pasteTarget);
    } else if (file) {
      setErrorMessage('Vui lòng thả đúng file ảnh (PNG, JPG, WEBP).');
    }
  };

  const updateRowField = (idx: number, patch: Partial<ScannedBangKeRow>) => {
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        rows: prev.rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)),
      };
    });
  };

  const updateSlipFarmerKg = (slipId: string, rowIdx: number, nextKg: number) => {
    setWeighingSlips((prev) =>
      prev.map((s) =>
        s.id === slipId
          ? {
              ...s,
              data: {
                ...s.data,
                rows: s.data.rows.map((r, i) =>
                  i === rowIdx ? { ...r, quantityKg: nextKg } : r
                ),
              },
            }
          : s
      )
    );
  };

  const removeSlip = (slipId: string) => {
    setWeighingSlips((prev) => {
      const target = prev.find((s) => s.id === slipId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((s) => s.id !== slipId);
    });
  };

  const handleCopyResult = async () => {
    if (!copyText) return;
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setErrorMessage('Không thể copy vào clipboard, vui lòng bôi đen copy thủ công.');
    }
  };

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-3xl border-2 border-dashed p-5 transition-colors space-y-3 ${
          isDragging
            ? 'border-emerald-500 bg-emerald-50/70'
            : 'border-slate-300 bg-white'
        }`}
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900">
              Quét Ảnh Phiếu Kê KCS &amp; Kiểm Tra Sai Lệch
            </h2>
            <p className="text-xs text-slate-600">
              Dán ảnh Bảng Kê để kiểm tra tiền (lệch {'< 1.000 đ'} chấp nhận; từ <strong className="text-rose-700">1.000 đ trở lên</strong> báo đỏ). Có thể dán thêm <strong>Phiếu Cân chi tiết</strong> (tùy chọn) để đối chiếu lại tổng số lượng kg!
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <input
              ref={slipFileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleSlipFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={isScanning}
              onClick={() => void readClipboardAndScan('bang_ke')}
              className="rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-black text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer shadow-xs"
            >
              {isScanning ? '⏳ Đang quét Bảng Kê...' : '📋 Dán Bảng Kê (Ctrl+V)'}
            </button>
            <button
              type="button"
              disabled={isScanning}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              📷 Chọn Bảng Kê
            </button>

            <button
              type="button"
              disabled={isScanningSlip}
              onClick={() => void readClipboardAndScan('weighing_slip')}
              className="rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-black text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer shadow-xs"
            >
              {isScanningSlip ? '⏳ Đang quét Phiếu Cân...' : '⚖️ Dán Phiếu Cân (Tùy chọn)'}
            </button>
            <button
              type="button"
              disabled={isScanningSlip}
              onClick={() => slipFileInputRef.current?.click()}
              className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
            >
              📷 Chọn Phiếu Cân
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-600">
          <span>Khi bấm phím <strong>Ctrl + V</strong> đang nhận vào:</span>
          <button
            type="button"
            onClick={() => setPasteTarget('bang_ke')}
            className={`rounded-lg px-2.5 py-1 cursor-pointer ${
              pasteTarget === 'bang_ke'
                ? 'bg-emerald-100 text-emerald-900 font-black border border-emerald-300'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            1. Ảnh Bảng Kê Mua Hàng
          </button>
          <button
            type="button"
            onClick={() => setPasteTarget('weighing_slip')}
            className={`rounded-lg px-2.5 py-1 cursor-pointer ${
              pasteTarget === 'weighing_slip'
                ? 'bg-indigo-100 text-indigo-900 font-black border border-indigo-300'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            2. Ảnh Phiếu Cân chi tiết ({weighingSlips.length} phiếu)
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
          {errorMessage}
        </div>
      )}

      {/* Banner đối chiếu số lượng Bảng Kê <-> Phiếu Cân chi tiết */}
      {crossCheck && (
        <div
          className={`rounded-3xl border p-4 shadow-2xs space-y-1.5 ${
            crossCheck.isMatched
              ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
              : 'border-rose-300 bg-rose-50 text-rose-950'
          }`}
        >
          <div className="text-sm font-black">{crossCheck.summaryMessage}</div>
          {crossCheck.slipAudits.some((a) => a.hasError) && (
            <ul className="list-disc pl-5 text-xs font-semibold text-rose-800">
              {crossCheck.slipAudits.flatMap((a) =>
                a.errorMessages.map((msg, i) => <li key={`${msg}-${i}`}>{msg}</li>)
              )}
            </ul>
          )}
        </div>
      )}

      {(previewUrl || data) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Cột trái: Ảnh gốc */}
          <div className="lg:col-span-5 rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600">
              <span>Ảnh Bảng Kê: {fileName}</span>
            </div>
            {previewUrl && (
              <div className="overflow-auto rounded-2xl border border-slate-200 bg-slate-100 max-h-[720px]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Ảnh phiếu kê KCS"
                  className="w-full h-auto object-contain"
                />
              </div>
            )}
          </div>

          {/* Cột phải: Kết quả tính & kiểm tra */}
          <div className="lg:col-span-7 space-y-4">
            {isScanning && (
              <div className="rounded-3xl border border-sky-200 bg-sky-50 p-6 text-center text-sm font-bold text-sky-900">
                ⏳ Đang đọc số liệu từ ảnh phiếu kê bằng AI...
              </div>
            )}

            {data && audit && (
              <>
                <div
                  className={`rounded-3xl border p-4 shadow-2xs ${
                    audit.hasError
                      ? 'border-rose-300 bg-rose-50 text-rose-950'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm sm:text-base font-black">
                      {audit.hasError
                        ? `⚠️ PHÁT HIỆN ${audit.issues.length} LỖI TÍNH TIỀN (LỆCH >= 1.000 đ)`
                        : '✅ PHIẾU KÊ TÍNH ĐÚNG (KHÔNG CÓ SAI LỆCH >= 1.000 đ)'}
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyResult}
                      className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-black text-white hover:bg-slate-800 cursor-pointer"
                    >
                      {copied ? '✅ Đã Copy!' : '📋 Copy kết quả kiểm tra'}
                    </button>
                  </div>

                  {audit.hasError ? (
                    <ul className="mt-2.5 space-y-1 text-xs font-semibold text-rose-900">
                      {audit.issues.map((iss, idx) => (
                        <li key={idx}>
                          • <strong>{iss.title}:</strong> {iss.detail}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    audit.hasRoundingNote && (
                      <p className="mt-1.5 text-xs font-semibold text-emerald-800">
                        Lưu ý: Có làm tròn đồng lẻ / tròn nghìn {'< 1.000 đ'} (trong ngưỡng chấp nhận).
                      </p>
                    )
                  )}
                </div>

                <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div>
                      <span className="text-slate-500 font-semibold">KCS:</span>{' '}
                      <strong className="text-slate-900">{data.kcsName || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 font-semibold">Ngày:</span>{' '}
                      <strong className="text-slate-900">{data.dateDisplay || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 font-semibold">Bên bán:</span>{' '}
                      <strong className="text-slate-900">{data.sellerName || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 font-semibold">Địa chỉ:</span>{' '}
                      <strong className="text-slate-900">{data.sellerAddress || '—'}</strong>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-2xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-800 text-white uppercase text-[11px]">
                        <tr>
                          <th className="px-2.5 py-2">Loại lúa</th>
                          <th className="px-2.5 py-2 text-right">Số lượng (kg)</th>
                          <th className="px-2.5 py-2 text-right">Đơn giá</th>
                          <th className="px-2.5 py-2 text-right">KCS ghi</th>
                          <th className="px-2.5 py-2 text-right">Tính đúng</th>
                          <th className="px-2.5 py-2 text-center">Kiểm tra</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {audit.auditedRows.map((row, idx) => (
                          <tr key={idx} className={row.status === 'mismatch' ? 'bg-rose-50/70' : ''}>
                            <td className="px-2.5 py-2 font-bold text-slate-900">
                              {row.riceVariety || `Dòng ${row.stt}`}
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={formatNumberVi(row.quantityKg)}
                                onChange={(e) =>
                                  updateRowField(idx, {
                                    quantityKg: parseViInteger(e.target.value),
                                  })
                                }
                                className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right font-bold"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={formatNumberVi(row.unitPrice)}
                                onChange={(e) =>
                                  updateRowField(idx, {
                                    unitPrice: parseViInteger(e.target.value),
                                  })
                                }
                                className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right font-bold"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <input
                                type="text"
                                inputMode="numeric"
                                value={formatNumberVi(row.printedAmount)}
                                onChange={(e) =>
                                  updateRowField(idx, {
                                    printedAmount: parseViInteger(e.target.value),
                                  })
                                }
                                className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-right font-bold"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right font-black text-emerald-800">
                              {formatNumberVi(row.expectedExact)}
                            </td>
                            <td className="px-2.5 py-2 text-center font-bold">
                              {row.status === 'mismatch' ? (
                                <span className="text-rose-700">
                                  Lệch {formatNumberVi(Math.abs(row.effectiveDiff))}
                                </span>
                              ) : row.status === 'rounded_ok' ? (
                                <span className="text-emerald-700">OK (tròn)</span>
                              ) : (
                                <span className="text-emerald-700">Đúng</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                    <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-600">TỔNG CỘNG (KCS ghi):</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formatNumberVi(data.printedTotalAmount)}
                          onChange={(e) =>
                            setData({
                              ...data,
                              printedTotalAmount: parseViInteger(e.target.value),
                            })
                          }
                          className="w-32 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-bold"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-600">
                          TRỪ CỌC {data.depositContractNo ? `(${data.depositContractNo})` : ''}:
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formatNumberVi(data.depositAmount)}
                          onChange={(e) =>
                            setData({
                              ...data,
                              depositAmount: parseViInteger(e.target.value),
                            })
                          }
                          className="w-32 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-bold"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-600">TRỪ TẠM ỨNG:</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formatNumberVi(data.advanceAmount)}
                          onChange={(e) =>
                            setData({
                              ...data,
                              advanceAmount: parseViInteger(e.target.value),
                            })
                          }
                          className="w-32 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-bold"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-600">TRỪ BAO:</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formatNumberVi(data.bagDeductionAmount)}
                          onChange={(e) =>
                            setData({
                              ...data,
                              bagDeductionAmount: parseViInteger(e.target.value),
                            })
                          }
                          className="w-32 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-bold"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200">
                        <label className="flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={data.isAdvanceSurplus}
                            onChange={(e) =>
                              setData({ ...data, isAdvanceSurplus: e.target.checked })
                            }
                          />
                          Tạm ứng dư (âm)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={formatNumberVi(data.printedRemainingAmount)}
                          onChange={(e) =>
                            setData({
                              ...data,
                              printedRemainingAmount: parseViInteger(e.target.value),
                            })
                          }
                          className="w-32 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-black text-rose-700"
                        />
                      </div>
                      {audit && data.printedRemainingAmount === 0 && audit.remainingSource !== 'cell' && (
                        <div className="text-[11px] font-semibold text-emerald-700 text-right">
                          {audit.remainingSource === 'words'
                            ? `Ô Còn lại trống — đã đối chiếu theo Bằng chữ: ${formatNumberVi(audit.printedRemainingSigned)} đ`
                            : audit.remainingSource === 'total_cell'
                              ? `Ô Còn lại trống — đã đối chiếu theo Tổng cộng: ${formatNumberVi(audit.printedRemainingSigned)} đ`
                              : 'Ô Còn lại trống (không trừ cọc/tạm ứng) — chấp nhận theo Tổng cộng'}
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold text-slate-500 uppercase">
                        Nội dung Copy để kiểm tra / gửi Zalo
                      </div>
                      <textarea
                        readOnly
                        rows={8}
                        value={copyText}
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-800 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Danh sách Phiếu Cân chi tiết đã gửi (nếu có) */}
      {weighingSlips.length > 0 && (
        <div className="rounded-3xl border border-indigo-200 bg-white p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-indigo-950">
              ⚖️ Phiếu Cân Chi Tiết ({weighingSlips.length} phiếu) — Cộng dồn từng hộ để kiểm tra số lượng
            </h3>
          </div>

          <div className="space-y-4">
            {weighingSlips.map((slip, sIdx) => {
              const sumRows = slip.data.rows.reduce((s, r) => s + r.quantityKg, 0);
              const expectedRem =
                sumRows -
                (slip.data.bagDeductionKg || 0) -
                (slip.data.impurityDeductionKg || 0);
              const isSlipOk = expectedRem === slip.data.printedRemainingKg;

              return (
                <div
                  key={slip.id}
                  className="grid grid-cols-1 lg:grid-cols-12 gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-3"
                >
                  <div className="lg:col-span-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                      <span>
                        Phiếu {sIdx + 1}: {slip.data.vehicleCode || slip.fileName}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeSlip(slip.id)}
                        className="rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                      >
                        Xóa phiếu
                      </button>
                    </div>
                    <div className="overflow-auto rounded-xl border border-slate-200 bg-white max-h-[380px]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={slip.previewUrl}
                        alt={`Phiếu cân ${sIdx + 1}`}
                        className="w-full h-auto object-contain"
                      />
                    </div>
                  </div>

                  <div className="lg:col-span-8 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-slate-800">
                        Khách: {slip.data.customerName || '—'} · ĐKPT:{' '}
                        <span className="text-indigo-700">{slip.data.vehicleCode || '—'}</span> ·{' '}
                        {slip.data.riceVariety || '—'}
                      </div>
                      <span
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-black ${
                          isSlipOk
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {isSlipOk
                          ? `✅ Cộng đúng: ${formatNumberVi(expectedRem)} kg`
                          : `❌ Cộng đúng ${formatNumberVi(expectedRem)} kg (phiếu ghi ${formatNumberVi(slip.data.printedRemainingKg)} kg)`}
                      </span>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white max-h-[300px] overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-700 text-white text-[11px] sticky top-0">
                          <tr>
                            <th className="px-2.5 py-1.5 w-12">STT</th>
                            <th className="px-2.5 py-1.5">Tên hộ</th>
                            <th className="px-2.5 py-1.5 text-right">Số lượng (kg)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {slip.data.rows.map((r, rIdx) => (
                            <tr key={rIdx}>
                              <td className="px-2.5 py-1 font-bold text-slate-500">{r.stt}</td>
                              <td className="px-2.5 py-1 font-semibold text-slate-800">
                                {r.farmerName}
                              </td>
                              <td className="px-2.5 py-1 text-right">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={formatNumberVi(r.quantityKg)}
                                  onChange={(e) =>
                                    updateSlipFarmerKg(
                                      slip.id,
                                      rIdx,
                                      parseViInteger(e.target.value)
                                    )
                                  }
                                  className="w-24 rounded-md border border-slate-300 px-2 py-0.5 text-right font-bold"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="bg-amber-50 font-black text-slate-900">
                          <tr>
                            <td colSpan={2} className="px-2.5 py-1.5 text-right">
                              Tổng các hộ (sau trừ bao/tạp chất):
                            </td>
                            <td className="px-2.5 py-1.5 text-right text-emerald-800">
                              {formatNumberVi(expectedRem)} kg
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
