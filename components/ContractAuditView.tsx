'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ContractAuditResult,
  formatContractAuditCopyText,
} from '@/lib/kiem-tra-hop-dong/template';

interface QueuedContractImage {
  id: string;
  file: File;
  previewUrl: string;
  name: string;
}

export default function ContractAuditView() {
  const [images, setImages] = useState<QueuedContractImage[]>([]);
  const [pastedText, setPastedText] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<ContractAuditResult | null>(null);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imagesRef = useRef<QueuedContractImage[]>([]);
  imagesRef.current = images;

  useEffect(() => {
    return () => {
      imagesRef.current.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    };
  }, []);

  const runAudit = useCallback(
    async (targetImages: QueuedContractImage[], textOverride?: string) => {
      const txt = (textOverride ?? pastedText).trim();
      if (targetImages.length === 0 && !txt) {
        setErrorMessage('Vui lòng dán ảnh hợp đồng (Ctrl + V) hoặc chọn file ảnh.');
        return;
      }

      setErrorMessage(null);
      setCopied(false);
      setIsScanning(true);

      try {
        const formData = new FormData();
        targetImages.forEach((img) => formData.append('images', img.file));
        if (txt) formData.append('text', txt);

        const res = await fetch('/api/kiem-tra-hop-dong/scan', {
          method: 'POST',
          body: formData,
        });
        const json = (await res.json().catch(() => null)) as {
          success?: boolean;
          error?: string;
          data?: ContractAuditResult;
        } | null;

        if (!res.ok || !json?.success || !json.data) {
          throw new Error(json?.error || `Lỗi kiểm tra hợp đồng (HTTP ${res.status})`);
        }

        setResult(json.data);
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Không thể kiểm tra hợp đồng.'
        );
      } finally {
        setIsScanning(false);
      }
    },
    [pastedText]
  );

  const addImageFiles = useCallback(
    (newFiles: File[]) => {
      const validFiles = newFiles.filter((f) => f.type.startsWith('image/'));
      if (validFiles.length === 0) {
        setErrorMessage('Vui lòng chọn hoặc dán đúng định dạng ảnh.');
        return;
      }

      const mapped: QueuedContractImage[] = validFiles.map((file, idx) => ({
        id: `hd-img-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        name: file.name || `Trang ${imagesRef.current.length + idx + 1}`,
      }));

      const nextList = [...imagesRef.current, ...mapped].slice(0, 6);
      setImages(nextList);
      // Tự động chạy kiểm tra ngay khi vừa dán/chọn ảnh để tiết kiệm thao tác
      void runAudit(nextList);
    },
    [runAudit]
  );

  // Hỗ trợ Ctrl+V dán ảnh trực tiếp từ Zalo (trừ khi đang gõ trong ô textarea)
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        const imgFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
        if (imgFiles.length > 0) {
          e.preventDefault();
          addImageFiles(imgFiles);
          return;
        }
      }

      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedImgs: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) pastedImgs.push(blob);
        }
      }
      if (pastedImgs.length > 0) {
        e.preventDefault();
        addImageFiles(pastedImgs);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [addImageFiles]);

  const handlePasteButtonClick = async () => {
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
      const found: File[] = [];
      for (const item of clipboardItems) {
        const imageType = item.types.find((t) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const ext = imageType.split('/')[1] || 'png';
          found.push(new File([blob], `zalo-hd.${ext}`, { type: imageType }));
        }
      }
      if (found.length > 0) {
        addImageFiles(found);
        return;
      }
      setErrorMessage(
        'Chưa thấy ảnh trong Clipboard. Hãy chuột phải vào ảnh hợp đồng trên Zalo chọn Copy rồi bấm lại hoặc bấm Ctrl + V.'
      );
    } catch {
      setErrorMessage(
        'Trình duyệt chưa cấp quyền đọc Clipboard qua nút. Bạn hãy bấm Ctrl + V trực tiếp trên trang là quét ngay!'
      );
    }
  };

  const removeImage = (id: string) => {
    setImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
  };

  const clearAll = () => {
    images.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    setImages([]);
    setPastedText('');
    setResult(null);
    setErrorMessage(null);
  };

  const copyText = useMemo(
    () => (result ? formatContractAuditCopyText(result) : ''),
    [result]
  );

  const handleCopyResult = async () => {
    if (!copyText) return;
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setErrorMessage('Không thể copy tự động, vui lòng bôi đen copy thủ công.');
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
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          addImageFiles(Array.from(e.dataTransfer.files || []));
        }}
        className={`rounded-3xl border-2 border-dashed p-5 transition-colors ${
          isDragging
            ? 'border-emerald-500 bg-emerald-50/70'
            : 'border-slate-300 bg-white'
        }`}
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900">
              Kiểm Tra Hợp Đồng KCS Đưa Lên (So Với Mẫu Chuẩn: Hợp Đồng Lúa Tươi Mới)
            </h2>
            <p className="text-xs text-slate-600">
              Bấm <strong className="text-slate-900">Ctrl + V</strong> để dán ảnh hợp đồng từ Zalo (có thể dán nhiều trang liên tiếp). Hệ thống sẽ báo ngay nếu có điều khoản bị sửa, gạch xóa hoặc thiếu so với mẫu chuẩn.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                e.target.value = '';
                if (files.length > 0) addImageFiles(files);
              }}
              className="hidden"
            />
            <button
              type="button"
              disabled={isScanning}
              onClick={handlePasteButtonClick}
              className="rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-black text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              {isScanning ? '⏳ Đang kiểm tra...' : '📋 Dán ảnh từ Zalo (Ctrl + V)'}
            </button>
            <button
              type="button"
              disabled={isScanning}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              📷 Chọn nhiều ảnh
            </button>
            {(images.length > 0 || pastedText) && (
              <>
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => void runAudit(images)}
                  className="rounded-xl bg-indigo-600 px-3.5 py-2.5 text-xs font-black text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  🔍 Kiểm tra lại ({images.length} ảnh)
                </button>
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={clearAll}
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                >
                  🗑️ Xóa hết
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {errorMessage && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-800">
          {errorMessage}
        </div>
      )}

      {(images.length > 0 || result || isScanning) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Cột trái: Các trang ảnh hợp đồng đã dán */}
          <div className="lg:col-span-5 space-y-3">
            {images.map((img, idx) => (
              <div
                key={img.id}
                className="rounded-3xl border border-slate-200 bg-white p-3 shadow-2xs space-y-2"
              >
                <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                  <span>Trang {idx + 1}: {img.name}</span>
                  <button
                    type="button"
                    onClick={() => removeImage(img.id)}
                    className="rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                  >
                    Xóa trang
                  </button>
                </div>
                <div className="overflow-auto rounded-2xl border border-slate-200 bg-slate-100 max-h-[540px]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.previewUrl}
                    alt={`Trang hợp đồng ${idx + 1}`}
                    className="w-full h-auto object-contain"
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Cột phải: Kết quả đối chiếu */}
          <div className="lg:col-span-7 space-y-4">
            {isScanning && (
              <div className="rounded-3xl border border-sky-200 bg-sky-50 p-6 text-center text-sm font-bold text-sky-900">
                ⏳ Đang đọc và đối chiếu từng điều khoản với mẫu hợp đồng chuẩn...
              </div>
            )}

            {result && (
              <>
                <div
                  className={`rounded-3xl border p-4 shadow-2xs ${
                    result.isMatched && result.differences.length === 0
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                      : 'border-rose-300 bg-rose-50 text-rose-950'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm sm:text-base font-black">
                      {result.isMatched && result.differences.length === 0
                        ? '✅ HỢP ĐỒNG KHỚP VỚI MẪU CHUẨN'
                        : `⚠️ PHÁT HIỆN ${result.differences.length} ĐIỂM KHÁC / SỬA ĐỔI SO VỚI MẪU CHUẨN`}
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyResult}
                      className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-black text-white hover:bg-slate-800 cursor-pointer"
                    >
                      {copied ? '✅ Đã Copy!' : '📋 Copy kết quả kiểm tra'}
                    </button>
                  </div>
                  {result.summary && (
                    <p className="mt-2 text-xs font-semibold">{result.summary}</p>
                  )}
                </div>

                {/* Tóm tắt thông tin hợp đồng */}
                <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs grid grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <span className="text-slate-500 font-semibold">Bên bán:</span>{' '}
                    <strong className="text-slate-900">{result.sellerName || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 font-semibold">Số HĐ:</span>{' '}
                    <strong className="text-slate-900">{result.contractNumber || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 font-semibold">Ngày ký:</span>{' '}
                    <strong className="text-slate-900">{result.contractDate || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 font-semibold">Cọc / Giá / Lượng:</span>{' '}
                    <strong className="text-slate-900">{result.depositInfo || '—'}</strong>
                  </div>
                </div>

                {/* Danh sách điểm sai lệch */}
                {result.differences.length > 0 && (
                  <div className="space-y-2.5">
                    {result.differences.map((diff, idx) => (
                      <div
                        key={idx}
                        className={`rounded-2xl border p-3.5 text-xs space-y-1.5 ${
                          diff.severity === 'critical'
                            ? 'border-rose-300 bg-rose-50/70'
                            : 'border-amber-300 bg-amber-50/70'
                        }`}
                      >
                        <div className="font-black text-rose-900">
                          {idx + 1}. [{diff.section}] {diff.explanation}
                        </div>
                        <div className="rounded-xl bg-white/80 p-2 border border-rose-200">
                          <span className="font-bold text-rose-700">Trên ảnh KCS: </span>
                          <span className="text-slate-900">{diff.contractText}</span>
                        </div>
                        <div className="rounded-xl bg-white/80 p-2 border border-emerald-200">
                          <span className="font-bold text-emerald-700">Mẫu chuẩn: </span>
                          <span className="text-slate-900">{diff.standardText}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {result.handwrittenNotes.length > 0 && (
                  <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs space-y-1">
                    <div className="font-black text-amber-900">
                      ✍️ Ghi chú viết tay thêm phát hiện trên ảnh:
                    </div>
                    <ul className="list-disc pl-5 text-amber-950 font-semibold">
                      {result.handwrittenNotes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {result.matchedClauses.length > 0 && (
                  <div className="rounded-2xl border border-emerald-200 bg-white p-3.5 text-xs space-y-1.5">
                    <div className="font-black text-emerald-900">
                      Các điều khoản khớp chuẩn:
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {result.matchedClauses.map((c, i) => (
                        <span
                          key={i}
                          className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-1 text-[11px] font-bold text-emerald-800"
                        >
                          ✓ {c}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-500 uppercase">
                    Nội dung Copy báo cáo kiểm tra
                  </div>
                  <textarea
                    readOnly
                    rows={6}
                    value={copyText}
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-800 focus:outline-none"
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
