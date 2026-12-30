'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { extractImageFilesFromClipboard, filterImageFiles } from '@/lib/dang-tai/compressImage';

export type PastedSlipCategory = 'driver_info' | 'weighing_slip' | 'handwritten_log';

interface PasteSlipClassifierModalProps {
  isOpen: boolean;
  files: File[];
  isProcessing?: boolean;
  processingLabel?: string;
  onAddFiles: (newFiles: File[]) => void;
  onRemoveFile: (index: number) => void;
  onSelectType: (type: PastedSlipCategory) => void;
  onClose: () => void;
}

export default function PasteSlipClassifierModal({
  isOpen,
  files,
  isProcessing = false,
  processingLabel,
  onAddFiles,
  onRemoveFile,
  onSelectType,
  onClose,
}: PasteSlipClassifierModalProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Tạo object URL xem trước nhanh không cần đọc base64
  const previews = useMemo(() => {
    if (!isOpen) return [];
    return files.map((file) => ({
      file,
      url: URL.createObjectURL(file),
    }));
  }, [isOpen, files]);

  useEffect(() => {
    return () => {
      previews.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, [previews]);

  // Hỗ trợ bấm Ctrl+V tiếp để thêm ảnh và phím tắt 1 / 2 / 3 để chọn nhanh
  useEffect(() => {
    if (!isOpen) return;

    const handlePaste = (e: ClipboardEvent) => {
      if (isProcessing) return;
      const pasted = extractImageFilesFromClipboard(e.clipboardData);
      if (pasted.length > 0) {
        e.preventDefault();
        onAddFiles(pasted);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isProcessing) {
        onClose();
        return;
      }
      if (isProcessing || files.length === 0) return;
      if (e.key === '1') {
        e.preventDefault();
        onSelectType('driver_info');
      } else if (e.key === '2') {
        e.preventDefault();
        onSelectType('weighing_slip');
      } else if (e.key === '3') {
        e.preventDefault();
        onSelectType('handwritten_log');
      }
    };

    window.addEventListener('paste', handlePaste);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('paste', handlePaste);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isProcessing, files.length, onAddFiles, onSelectType, onClose]);

  if (!isOpen) return null;

  const hasFiles = files.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-3xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sky-100 text-sky-700 text-xl">
              📋
            </span>
            <div>
              <h3 className="text-base sm:text-lg font-black text-slate-900">
                {hasFiles
                  ? `Đã nhận ${files.length} ảnh — Đây là loại phiếu nào?`
                  : 'Dán trực tiếp ảnh từ Zalo / Chụp màn hình'}
              </h3>
              <p className="text-xs text-slate-500">
                {hasFiles
                  ? 'Chọn đúng loại phiếu bên dưới để AI đọc chuẩn xác và điền đúng vào bảng'
                  : 'Copy ảnh trên Zalo rồi ấn Ctrl + V tại đây, hoặc kéo thả ảnh vào khung bên dưới'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isProcessing}
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Vùng xem trước ảnh đã dán + Dán thêm */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isProcessing) setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            if (isProcessing) return;
            const dropped = filterImageFiles(e.dataTransfer.files);
            if (dropped.length > 0) onAddFiles(dropped);
          }}
          className={`rounded-2xl border-2 border-dashed p-3.5 transition-all ${
            isDragOver
              ? 'border-sky-500 bg-sky-50 ring-2 ring-sky-200'
              : 'border-slate-300 bg-slate-50/70'
          }`}
        >
          {hasFiles ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2.5 max-h-52 overflow-y-auto p-0.5">
                {previews.map((item, idx) => (
                  <div
                    key={`${item.file.name}-${idx}`}
                    className="group relative rounded-xl border border-slate-200 bg-white p-1 shadow-2xs"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.url}
                      alt={`Ảnh dán #${idx + 1}`}
                      className="h-28 w-auto max-w-[180px] rounded-lg object-contain bg-slate-950"
                    />
                    {!isProcessing && (
                      <button
                        type="button"
                        onClick={() => onRemoveFile(idx)}
                        title="Bỏ ảnh này"
                        className="absolute -top-2 -right-2 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold text-white shadow hover:bg-rose-700 cursor-pointer"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                ))}

                {!isProcessing && (
                  <label className="flex h-28 w-28 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white hover:border-sky-400 hover:bg-sky-50/50 text-slate-500 hover:text-sky-700 text-[11px] font-bold text-center p-2 cursor-pointer transition">
                    <span className="text-lg">+</span>
                    <span>Thêm ảnh</span>
                    <span className="text-[9px] font-normal text-slate-400">(Ctrl+V)</span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="image/*"
                      onChange={(e) => {
                        const picked = Array.from(e.target.files || []);
                        if (picked.length > 0) onAddFiles(picked);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
              <div className="text-[11px] text-slate-500">
                💡 Mẹo: Bạn có thể ấn <strong>Ctrl + V</strong> tiếp để dán thêm nhiều ảnh rồi chọn loại phiếu 1 lượt.
              </div>
            </div>
          ) : (
            <div className="py-8 text-center space-y-2.5">
              <div className="text-3xl">🖼️</div>
              <div className="text-sm font-bold text-slate-800">
                Ấn <kbd className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs shadow-2xs">Ctrl + V</kbd> để dán ảnh vừa copy
              </div>
              <div className="text-xs text-slate-500">
                Hoặc kéo thả ảnh vào đây, hoặc{' '}
                <label className="text-sky-600 font-bold underline cursor-pointer hover:text-sky-700">
                  chọn ảnh từ máy
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files || []);
                      if (picked.length > 0) onAddFiles(picked);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Trạng thái đang AI đọc */}
        {isProcessing && (
          <div className="flex items-center justify-center gap-3 rounded-2xl bg-indigo-50 border border-indigo-200 px-4 py-3 text-xs font-bold text-indigo-900">
            <svg className="h-5 w-5 animate-spin text-indigo-600 shrink-0" viewBox="0 0 24 24" fill="none">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
            </svg>
            <span>{processingLabel || 'AI đang đọc thông tin từ ảnh vừa dán...'}</span>
          </div>
        )}

        {/* 3 lựa chọn loại phiếu */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-slate-700 flex items-center justify-between">
            <span>Chọn loại phiếu cần đọc (có thể bấm phím 1, 2 hoặc 3):</span>
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            {/* Lựa chọn 1: Phiếu Thông Tin Xe / Tài Xế */}
            <button
              type="button"
              disabled={!hasFiles || isProcessing}
              onClick={() => onSelectType('driver_info')}
              className="group flex items-start gap-3.5 rounded-2xl border-2 border-sky-200 bg-sky-50/70 hover:bg-sky-100/80 hover:border-sky-500 disabled:opacity-45 p-3.5 text-left transition-all cursor-pointer disabled:cursor-not-allowed active:scale-[0.99]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white text-xl shadow-xs">
                🪪
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-sky-950">
                    1. Phiếu Thông Tin Xe / Tài Xế
                  </span>
                  <span className="rounded-md bg-white/80 border border-sky-200 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                    Phím 1
                  </span>
                </div>
                <p className="text-xs text-sky-900/80 mt-0.5 leading-snug">
                  Mẫu <strong>Phiếu thông tin giao / nhận hàng hóa</strong> — Tự cập nhật Tên tài xế, SĐT, Biển số, Loại lúa, Số lượng, Đơn vị, Giờ ĐT (hoặc thêm xe mới).
                </p>
              </div>
            </button>

            {/* Lựa chọn 2: Phiếu Cân Điện Tử */}
            <button
              type="button"
              disabled={!hasFiles || isProcessing}
              onClick={() => onSelectType('weighing_slip')}
              className="group flex items-start gap-3.5 rounded-2xl border-2 border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100/80 hover:border-indigo-500 disabled:opacity-45 p-3.5 text-left transition-all cursor-pointer disabled:cursor-not-allowed active:scale-[0.99]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white text-xl shadow-xs">
                📷
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-indigo-950">
                    2. Phiếu Cân Điện Tử
                  </span>
                  <span className="rounded-md bg-white/80 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                    Phím 2
                  </span>
                </div>
                <p className="text-xs text-indigo-900/80 mt-0.5 leading-snug">
                  Phiếu cân xe ra cổng — Tự động đọc Số phiếu, Trọng lượng hàng cân, Ngày/Giờ cân, khớp biển số &amp; đối soát thứ tự STT.
                </p>
              </div>
            </button>

            {/* Lựa chọn 3: Sổ Đăng Tài Viết Tay */}
            <button
              type="button"
              disabled={!hasFiles || isProcessing}
              onClick={() => onSelectType('handwritten_log')}
              className="group flex items-start gap-3.5 rounded-2xl border-2 border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100/80 hover:border-emerald-500 disabled:opacity-45 p-3.5 text-left transition-all cursor-pointer disabled:cursor-not-allowed active:scale-[0.99]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white text-xl shadow-xs">
                📸
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-black text-emerald-950">
                    3. Sổ Đăng Tài Viết Tay
                  </span>
                  <span className="rounded-md bg-white/80 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    Phím 3
                  </span>
                </div>
                <p className="text-xs text-emerald-900/80 mt-0.5 leading-snug">
                  Ảnh chụp sổ viết tay nhiều dòng — Bóc tách danh sách nhiều xe đăng tài cùng lúc &amp; soát lỗi biển số.
                </p>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
