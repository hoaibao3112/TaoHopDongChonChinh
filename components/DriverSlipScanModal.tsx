'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { compressImageForOcr } from '@/lib/dang-tai/compressImage';
import { applyDriverSlipPreviewRows } from '@/lib/dang-tai/driverSlipMatcher';
import {
  formatPlateDisplay,
  isValidPlateFormat,
  normalizeEstimatedWeight,
} from '@/lib/dang-tai/plate';
import { DriverSlipPreviewRow, XeDangTai } from '@/lib/dang-tai/types';

interface DriverSlipScanModalProps {
  isOpen: boolean;
  selectedDate: string;
  currentItems: XeDangTai[];
  initialFiles?: File[] | null;
  onClearInitialFiles?: () => void;
  onClose: () => void;
  onSaved: (updatedList: XeDangTai[], message: string) => void;
  onError: (message: string) => void;
}

export default function DriverSlipScanModal({
  isOpen,
  selectedDate,
  currentItems,
  initialFiles,
  onClearInitialFiles,
  onClose,
  onSaved,
  onError,
}: DriverSlipScanModalProps) {
  const [previewRows, setPreviewRows] = useState<DriverSlipPreviewRow[]>([]);
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [imageZoom, setImageZoom] = useState<number>(1);
  const [imageRotation, setImageRotation] = useState<number>(0);
  const [failedMessages, setFailedMessages] = useState<string[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeRow = useMemo(
    () => previewRows.find((r) => r.tempId === activeRowId) || previewRows[0] || null,
    [previewRows, activeRowId]
  );

  const stats = useMemo(() => {
    const updateCount = previewRows.filter((r) => r.action === 'update').length;
    const addCount = previewRows.filter((r) => r.action === 'add').length;
    const invalidPlateCount = previewRows.filter((r) => !r.isValidPlate).length;
    return { updateCount, addCount, invalidPlateCount };
  }, [previewRows]);

  const scanImageFiles = useCallback(
    async (files: File[]) => {
      const imageFiles = files.filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(f.name));
      if (imageFiles.length === 0) {
        onError('Vui lòng chọn hoặc thả tệp hình ảnh (JPG, PNG, WEBP...)');
        return;
      }

      setIsScanning(true);
      setFailedMessages([]);
      try {
        const formData = new FormData();
        formData.append('date', selectedDate);
        formData.append('currentItems', JSON.stringify(currentItems));

        for (const file of imageFiles) {
          const compressed = await compressImageForOcr(file, 1600);
          formData.append('images', compressed, file.name || `phieu-${Date.now()}.jpg`);
        }

        const res = await fetch('/api/dang-tai/scan-driver-info', {
          method: 'POST',
          body: formData,
        });

        const resText = await res.text();
        let data: {
          previewRows?: DriverSlipPreviewRow[];
          failedFiles?: { fileName: string; error: string }[];
          error?: string;
        } | null = null;
        try {
          data = JSON.parse(resText);
        } catch {
          if (res.status === 504) {
            throw new Error('Máy chủ quá tải thời gian (504). Hãy quét mỗi lần 1–3 ảnh để nhanh hơn.');
          }
          throw new Error(`Lỗi máy chủ (${res.status}): ${resText.slice(0, 120)}`);
        }

        if (!res.ok) {
          throw new Error(data?.error || 'Không thể đọc ảnh phiếu thông tin xe');
        }

        const incoming = data?.previewRows || [];
        if (incoming.length > 0) {
          setPreviewRows((prev) => [...prev, ...incoming]);
          setActiveRowId((prev) => prev || incoming[0].tempId);
          setImageZoom(1);
          setImageRotation(0);
        }

        if (data?.failedFiles && data.failedFiles.length > 0) {
          setFailedMessages(data.failedFiles.map((f) => `${f.fileName}: ${f.error}`));
        }
      } catch (err: unknown) {
        onError(err instanceof Error ? err.message : 'Lỗi khi quét ảnh phiếu thông tin xe');
      } finally {
        setIsScanning(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    },
    [selectedDate, currentItems, onError]
  );

  // Tự động quét nếu mở modal từ hành động kéo-thả file
  useEffect(() => {
    if (!isOpen || !initialFiles || initialFiles.length === 0) return;
    const filesToScan = [...initialFiles];
    const timer = window.setTimeout(() => {
      onClearInitialFiles?.();
      void scanImageFiles(filesToScan);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isOpen, initialFiles, onClearInitialFiles, scanImageFiles]);

  // Hỗ trợ dán ảnh trực tiếp Ctrl+V khi đang mở modal
  useEffect(() => {
    if (!isOpen) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) pastedFiles.push(blob);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        void scanImageFiles(pastedFiles);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen, scanImageFiles]);

  if (!isOpen) return null;

  const handleRowChange = <K extends keyof DriverSlipPreviewRow>(
    tempId: string,
    field: K,
    value: K extends 'soLuongUocTinh' ? string | number : DriverSlipPreviewRow[K]
  ) => {
    setPreviewRows((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        if (field === 'soLuongUocTinh') {
          return {
            ...row,
            soLuongUocTinh: normalizeEstimatedWeight(value as string | number),
          };
        }

        const updated = { ...row, [field]: value } as DriverSlipPreviewRow;
        if (field === 'bienSoXe') {
          const clean = String(value || '').trim().toUpperCase();
          updated.isValidPlate = isValidPlateFormat(clean);
        }
        return updated;
      })
    );
  };

  const handleLinkToExistingTruck = (tempId: string, truckId: string) => {
    const truck = currentItems.find((x) => x.id === truckId);
    setPreviewRows((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        if (!truck) {
          return {
            ...row,
            action: 'add',
            targetTruckId: undefined,
            targetTruckStt: undefined,
            existingBienSoXe: undefined,
            existingTenTaiXe: undefined,
            existingSdtTaiXe: undefined,
          };
        }
        return {
          ...row,
          action: 'update',
          targetTruckId: truck.id,
          targetTruckStt: truck.stt,
          existingBienSoXe: truck.bienSoXe,
          existingTenTaiXe: truck.tenTaiXe,
          existingSdtTaiXe: truck.sdtTaiXe,
          stt: truck.stt,
          bienSoXe: truck.bienSoXe,
          isValidPlate: isValidPlateFormat(truck.bienSoXe),
          nhaCungCap: row.nhaCungCap || truck.nhaCungCap || truck.khachHangCan || '',
          loaiLua: row.loaiLua || truck.loaiLua || '5451',
          soLuongUocTinh: row.soLuongUocTinh > 0 ? row.soLuongUocTinh : truck.soLuongUocTinh || 0,
        };
      })
    );
  };

  const handleRemoveRow = (tempId: string) => {
    setPreviewRows((prev) => {
      const next = prev.filter((r) => r.tempId !== tempId);
      if (activeRowId === tempId) {
        setActiveRowId(next[0]?.tempId || null);
      }
      return next;
    });
  };

  const handleConfirmSave = async () => {
    if (previewRows.length === 0 || isSaving) return;

    const emptyPlates = previewRows.filter((r) => !r.bienSoXe.trim());
    if (emptyPlates.length > 0) {
      onError(`Có ${emptyPlates.length} dòng chưa có Biển số xe. Vui lòng nhập trước khi lưu!`);
      return;
    }

    const invalidPlates = previewRows.filter((r) => !r.isValidPlate);
    if (invalidPlates.length > 0) {
      if (
        !confirm(
          `Có ${invalidPlates.length} xe biển số chưa đúng chuẩn (tô đỏ). Bạn vẫn muốn lưu chứ?`
        )
      ) {
        return;
      }
    }

    setIsSaving(true);
    try {
      const normalizedRows = previewRows.map((r) => ({
        ...r,
        bienSoXe: formatPlateDisplay(r.bienSoXe),
      }));

      const { updatedList, updatedCount, addedCount, driversToSync } = applyDriverSlipPreviewRows(
        normalizedRows,
        currentItems,
        selectedDate
      );

      const res = await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: updatedList,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.error || 'Lỗi lưu danh sách đăng tài');
      }

      // Đồng bộ tên & SĐT tài xế mới vào danh bạ để lần sau gõ tên là ra
      if (driversToSync.length > 0) {
        await Promise.allSettled(
          driversToSync.map((drv) =>
            fetch('/api/dang-tai/drivers', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(drv),
            })
          )
        );
      }

      const parts: string[] = [];
      if (updatedCount > 0) parts.push(`cập nhật Tài xế/SĐT cho ${updatedCount} xe`);
      if (addedCount > 0) parts.push(`thêm mới ${addedCount} xe`);
      const msg = `✅ Đã ${parts.join(' và ') || 'lưu thông tin'} thành công!`;

      setPreviewRows([]);
      setActiveRowId(null);
      onSaved(updatedList, msg);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Lỗi lưu thông tin lên máy chủ');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-2 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-7xl max-h-[95vh] rounded-3xl bg-white p-5 sm:p-6 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 pb-3.5 gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xl">🪪</span>
              <h3 className="text-base sm:text-lg font-black text-slate-900">
                Quét Ảnh Phiếu Thông Tin Giao / Nhận Hàng Hóa (AI)
              </h3>
              {previewRows.length > 0 && (
                <span className="rounded-full bg-sky-100 text-sky-800 text-xs px-2.5 py-0.5 font-bold">
                  {previewRows.length} phiếu
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Bỏ ảnh vào để AI tự đọc Tên tài xế, SĐT, Biển số, Loại lúa, Số lượng, Đơn vị, Giờ đăng tài — tự cập nhật xe đã có hoặc thêm xe mới.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Vùng Kéo Thả / Dán Ảnh / Chọn File */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            const dropped = Array.from(e.dataTransfer.files || []);
            if (dropped.length > 0) void scanImageFiles(dropped);
          }}
          className={`mt-3.5 rounded-2xl border-2 border-dashed px-4 py-3.5 transition-all flex flex-wrap items-center justify-between gap-3 ${
            isDragOver
              ? 'border-sky-500 bg-sky-50 ring-2 ring-sky-200'
              : 'border-slate-300 bg-slate-50/80 hover:border-sky-400'
          }`}
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-700 text-lg">
              {isScanning ? '⏳' : '📥'}
            </span>
            <div className="text-xs">
              <div className="font-bold text-slate-900">
                {isScanning
                  ? 'AI đang đọc thông tin từ ảnh phiếu...'
                  : 'Kéo thả nhiều ảnh vào đây, bấm Chọn Ảnh, hoặc ấn Ctrl + V để dán ảnh từ Zalo'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Hỗ trợ đọc chữ viết tay: Họ tên tài xế, SĐT, Biển số xe, Loại hàng hóa, Số lượng, Đơn vị, Giờ đăng tài.
              </div>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 text-xs font-bold shadow-sm cursor-pointer active:scale-95 transition">
            {isScanning ? (
              <>
                <svg className="h-4 w-4 animate-spin text-white" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                </svg>
                <span>Đang Quét...</span>
              </>
            ) : (
              <>
                <span>📷</span>
                <span>{previewRows.length > 0 ? '+ Thêm Ảnh Phiếu' : 'Chọn Ảnh Phiếu'}</span>
              </>
            )}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*"
              capture="environment"
              disabled={isScanning}
              onChange={(e) => {
                const picked = Array.from(e.target.files || []);
                if (picked.length > 0) void scanImageFiles(picked);
              }}
              className="hidden"
            />
          </label>
        </div>

        {failedMessages.length > 0 && (
          <div className="mt-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800">
            ⚠️ Có ảnh chưa đọc được: {failedMessages.join(' | ')}
          </div>
        )}

        {/* Nội dung chính: Ảnh gốc bên trái - Bảng đối chiếu bên phải */}
        {previewRows.length === 0 ? (
          <div className="flex-1 min-h-[260px] flex flex-col items-center justify-center text-center p-8 text-slate-400">
            <span className="text-4xl mb-2">🪪</span>
            <p className="text-sm font-bold text-slate-600">Chưa có ảnh nào được tải lên</p>
            <p className="text-xs text-slate-400 mt-1 max-w-md">
              Bạn có thể chụp hoặc tải ảnh <strong>Phiếu Thông Tin Giao / Nhận Hàng Hóa</strong> (1 ảnh hoặc nhiều ảnh cùng lúc). Hệ thống sẽ tự động khớp biển số để cập nhật Tài xế &amp; SĐT hoặc thêm xe mới.
            </p>
          </div>
        ) : (
          <div className="mt-3.5 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 overflow-hidden min-h-[420px]">
            {/* CỘT TRÁI: ẢNH PHIẾU GỐC */}
            <div className="lg:col-span-4 flex flex-col rounded-2xl border border-slate-200 bg-slate-900 overflow-hidden">
              <div className="flex items-center justify-between bg-slate-800 px-3 py-2 text-xs text-white gap-1">
                <span className="font-bold truncate">
                  🖼️ {activeRow?.fileName || 'Ảnh phiếu'}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setImageRotation((r) => (r - 90 + 360) % 360)}
                    className="rounded-lg bg-slate-700 hover:bg-slate-600 px-2 py-1 text-[11px] font-bold cursor-pointer"
                    title="Xoay trái"
                  >
                    ⟲
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageRotation((r) => (r + 90) % 360)}
                    className="rounded-lg bg-blue-600 hover:bg-blue-500 px-2 py-1 text-[11px] font-bold cursor-pointer"
                    title="Xoay phải"
                  >
                    ⟳
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageZoom((z) => Math.max(0.5, z - 0.25))}
                    className="rounded-lg bg-slate-700 hover:bg-slate-600 px-2 py-1 text-[11px] font-bold cursor-pointer"
                  >
                    ➖
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImageZoom(1);
                      setImageRotation(0);
                    }}
                    className="rounded-lg bg-slate-700 hover:bg-slate-600 px-2 py-1 text-[11px] font-bold cursor-pointer"
                  >
                    100%
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageZoom((z) => Math.min(3, z + 0.25))}
                    className="rounded-lg bg-slate-700 hover:bg-slate-600 px-2 py-1 text-[11px] font-bold cursor-pointer"
                  >
                    ➕
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto p-3 flex items-center justify-center bg-slate-950">
                {activeRow?.previewImage ? (
                  <div
                    style={{
                      transform: `scale(${imageZoom}) rotate(${imageRotation}deg)`,
                      transformOrigin: 'center center',
                      transition: 'transform 0.2s ease',
                    }}
                    className="w-full flex justify-center items-center"
                  >
                    <Image
                      src={activeRow.previewImage}
                      alt={activeRow.fileName}
                      width={800}
                      height={1000}
                      unoptimized
                      className="max-w-full h-auto object-contain rounded-lg select-none"
                    />
                  </div>
                ) : (
                  <span className="text-xs text-slate-500">Không có ảnh xem trước</span>
                )}
              </div>

              {previewRows.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto bg-slate-800/90 px-2.5 py-2 border-t border-slate-700">
                  {previewRows.map((row, idx) => (
                    <button
                      key={row.tempId}
                      type="button"
                      onClick={() => setActiveRowId(row.tempId)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap cursor-pointer transition ${
                        activeRow?.tempId === row.tempId
                          ? 'bg-sky-500 text-white'
                          : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                      }`}
                    >
                      #{idx + 1} · {row.bienSoXe || 'Chưa rõ'}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* CỘT PHẢI: BẢNG CHỈNH SỬA & ĐỐI CHIẾU */}
            <div className="lg:col-span-8 flex flex-col rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between bg-slate-100 px-4 py-2.5 border-b border-slate-200">
                <div className="text-xs font-bold text-slate-800">
                  ✏️ Kiểm Tra &amp; Chỉnh Sửa Nhanh Trước Khi Lưu (bấm từng dòng để soi ảnh bên trái)
                </div>
                <div className="flex items-center gap-2 text-[11px] font-bold">
                  {stats.updateCount > 0 && (
                    <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5">
                      🔄 Cập nhật: {stats.updateCount}
                    </span>
                  )}
                  {stats.addCount > 0 && (
                    <span className="rounded-full bg-indigo-100 text-indigo-800 px-2.5 py-0.5">
                      ➕ Thêm mới: {stats.addCount}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10 text-slate-600 font-bold">
                    <tr>
                      <th className="py-2 px-2">Hành Động / Khớp Xe</th>
                      <th className="py-2 px-1.5 text-center w-12">STT</th>
                      <th className="py-2 px-1.5 text-center w-24">Giờ ĐT</th>
                      <th className="py-2 px-2 w-32">Biển Số Xe</th>
                      <th className="py-2 px-2 w-36">Tên Tài Xế</th>
                      <th className="py-2 px-2 w-28">Số Điện Thoại</th>
                      <th className="py-2 px-2 w-32">Đơn Vị / NCC</th>
                      <th className="py-2 px-1.5 w-24">Loại Lúa</th>
                      <th className="py-2 px-2 text-right w-24">Ước Tính (Kg)</th>
                      <th className="py-2 px-1.5 text-center w-10">Xóa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewRows.map((row) => {
                      const isActive = activeRow?.tempId === row.tempId;
                      const isInvalidPlate = !row.isValidPlate;
                      const isUncertainPlate = row.uncertainFields.includes('bienSoXe');
                      const isUncertainPhone = row.uncertainFields.includes('sdtTaiXe');

                      return (
                        <tr
                          key={row.tempId}
                          onClick={() => setActiveRowId(row.tempId)}
                          className={`transition-colors ${
                            isActive ? 'bg-sky-50/70' : 'hover:bg-slate-50/70'
                          }`}
                        >
                          {/* Hành động + Cho phép ghép tay nếu xe bị lệch 1-2 ký tự */}
                          <td className="py-2 px-2 align-top min-w-[175px]">
                            {row.action === 'update' ? (
                              <div className="space-y-1">
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-black">
                                  🔄 Cập nhật STT {row.targetTruckStt}
                                </span>
                                {(row.existingTenTaiXe || row.existingSdtTaiXe) && (
                                  <div className="text-[10px] text-slate-500 leading-tight">
                                    Trước: {row.existingTenTaiXe || '—'} · {row.existingSdtTaiXe || '—'}
                                  </div>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleLinkToExistingTruck(row.tempId, '');
                                  }}
                                  className="text-[10px] text-slate-500 underline hover:text-indigo-700 cursor-pointer block"
                                >
                                  Đổi sang thêm mới
                                </button>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-800 px-2 py-0.5 text-[10px] font-black">
                                  ➕ Thêm xe mới
                                </span>
                                {row.suggestedMatches && row.suggestedMatches.length > 0 && (
                                  <div className="flex flex-col gap-1 pt-0.5">
                                    {row.suggestedMatches.map((m) => (
                                      <button
                                        key={m.id}
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleLinkToExistingTruck(row.tempId, m.id);
                                        }}
                                        className="text-left rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 px-1.5 py-0.5 text-[10px] font-bold cursor-pointer"
                                      >
                                        🔗 Khớp STT {m.stt} ({m.bienSoXe})?
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {currentItems.length > 0 && (
                                  <select
                                    value=""
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => handleLinkToExistingTruck(row.tempId, e.target.value)}
                                    className="w-full rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-600"
                                  >
                                    <option value="">Hoặc ghép vào xe có sẵn...</option>
                                    {currentItems.map((t) => (
                                      <option key={t.id} value={t.id}>
                                        STT {t.stt} · {t.bienSoXe}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            )}
                          </td>

                          {/* STT */}
                          <td className="py-2 px-1.5 text-center align-top">
                            <input
                              type="number"
                              min={1}
                              value={row.stt}
                              disabled={row.action === 'update'}
                              onChange={(e) =>
                                handleRowChange(row.tempId, 'stt', parseInt(e.target.value, 10) || 1)
                              }
                              className="w-11 text-center font-bold text-xs bg-slate-100 rounded-md py-1 border border-slate-200 disabled:opacity-60"
                            />
                          </td>

                          {/* Giờ ĐT + Đêm qua */}
                          <td className="py-2 px-1.5 text-center align-top">
                            <div className="flex flex-col items-center gap-1">
                              <input
                                type="text"
                                value={row.gioDangTai}
                                onChange={(e) => handleRowChange(row.tempId, 'gioDangTai', e.target.value)}
                                placeholder="05:00"
                                className="w-14 text-center font-mono text-xs bg-white rounded-md py-1 border border-slate-200"
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRowChange(row.tempId, 'dangTaiDemQua', !row.dangTaiDemQua);
                                }}
                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold cursor-pointer ${
                                  row.dangTaiDemQua
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-slate-100 text-slate-600 hover:bg-indigo-50'
                                }`}
                              >
                                {row.dangTaiDemQua ? '🌙 Đêm qua' : '☀️ Hôm nay'}
                              </button>
                            </div>
                          </td>

                          {/* Biển số xe */}
                          <td className="py-2 px-1.5 align-top">
                            <input
                              type="text"
                              value={row.bienSoXe}
                              onChange={(e) =>
                                handleRowChange(row.tempId, 'bienSoXe', e.target.value.toUpperCase())
                              }
                              placeholder="65H-02000"
                              className={`w-full font-mono text-xs font-bold rounded-lg px-2 py-1 uppercase ${
                                isInvalidPlate
                                  ? 'bg-rose-100 border-2 border-rose-500 text-rose-950'
                                  : isUncertainPlate
                                    ? 'bg-amber-100 border-2 border-amber-500 text-amber-950'
                                    : 'bg-white border border-slate-300 text-slate-900'
                              }`}
                            />
                            {row.canhBao && (
                              <div className="text-[10px] text-amber-700 mt-0.5 leading-tight">
                                ⚠️ {row.canhBao}
                              </div>
                            )}
                          </td>

                          {/* Tên tài xế */}
                          <td className="py-2 px-1.5 align-top">
                            <input
                              type="text"
                              value={row.tenTaiXe}
                              onChange={(e) => handleRowChange(row.tempId, 'tenTaiXe', e.target.value)}
                              placeholder="Tên tài xế..."
                              className="w-full text-xs font-semibold bg-white rounded-lg px-2 py-1 border border-slate-300 text-slate-900 focus:border-sky-500 focus:outline-none"
                            />
                          </td>

                          {/* SĐT */}
                          <td className="py-2 px-1.5 align-top">
                            <input
                              type="text"
                              value={row.sdtTaiXe}
                              onChange={(e) => handleRowChange(row.tempId, 'sdtTaiXe', e.target.value)}
                              placeholder="09xxxxxxxx"
                              className={`w-full text-xs font-mono font-bold rounded-lg px-2 py-1 ${
                                isUncertainPhone
                                  ? 'bg-amber-100 border-2 border-amber-500 text-amber-950'
                                  : 'bg-white border border-slate-300 text-blue-700'
                              }`}
                            />
                          </td>

                          {/* Đơn vị giao nhận / NCC */}
                          <td className="py-2 px-1.5 align-top">
                            <input
                              type="text"
                              value={row.nhaCungCap}
                              onChange={(e) =>
                                handleRowChange(row.tempId, 'nhaCungCap', e.target.value.toUpperCase())
                              }
                              placeholder="Đơn vị / NCC"
                              className="w-full text-xs font-semibold bg-white rounded-lg px-2 py-1 border border-slate-200 uppercase"
                            />
                          </td>

                          {/* Loại lúa */}
                          <td className="py-2 px-1.5 align-top">
                            <input
                              type="text"
                              value={row.loaiLua}
                              onChange={(e) =>
                                handleRowChange(row.tempId, 'loaiLua', e.target.value.toUpperCase())
                              }
                              placeholder="LÚA ST"
                              className="w-full text-xs font-semibold bg-white rounded-lg px-2 py-1 border border-slate-200 uppercase"
                            />
                          </td>

                          {/* Ước tính kg */}
                          <td className="py-2 px-1.5 align-top text-right">
                            <input
                              type="text"
                              value={row.soLuongUocTinh ? row.soLuongUocTinh.toLocaleString('vi-VN') : ''}
                              onChange={(e) =>
                                handleRowChange(row.tempId, 'soLuongUocTinh', e.target.value)
                              }
                              placeholder="19000"
                              className="w-full text-right text-xs font-bold font-mono bg-white rounded-lg px-2 py-1 border border-slate-200"
                            />
                          </td>

                          {/* Xóa */}
                          <td className="py-2 px-1 text-center align-top">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveRow(row.tempId);
                              }}
                              className="text-slate-400 hover:text-rose-600 rounded p-1 cursor-pointer"
                              title="Bỏ dòng này"
                            >
                              🗑️
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-700">
              Tổng cộng: <strong className="text-sky-700">{previewRows.length} phiếu</strong>
            </span>
            {stats.invalidPlateCount > 0 && (
              <span className="rounded-md bg-rose-100 text-rose-800 px-2 py-0.5 font-bold">
                ⚠️ {stats.invalidPlateCount} biển số chưa đúng chuẩn VN
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={previewRows.length === 0 || isScanning || isSaving}
              onClick={handleConfirmSave}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 px-5 py-2.5 text-xs font-bold text-white shadow-md shadow-emerald-600/25 transition active:scale-95 cursor-pointer disabled:cursor-not-allowed"
            >
              {isSaving
                ? 'Đang lưu...'
                : `✅ Xác Nhận Cập Nhật & Lưu (${previewRows.length} Phiếu)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
