'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MASTER_CUSTOMERS } from '@/lib/dang-tai/customers';
import {
  QUICK_BANK_NAMES,
  QUICK_KCS_NAMES,
  QUICK_RECOVERY_CHIPS,
  QUICK_VARIETY_CHIPS,
  computeBangKe,
  createEmptyBangKeRow,
  createInitialBangKeDraft,
  formatInputIntegerVi,
  formatNumberVi,
  getTodayVietnamDateParts,
} from '@/lib/bang-ke/calculator';
import {
  buildBangKeFileName,
  canvasToPngBlob,
  renderBangKeToCanvas,
} from '@/lib/bang-ke/canvas-renderer';
import { BangKeRowInput, BangKeVoucherDraft, PaymentMethod } from '@/lib/bang-ke/types';
import BangKeAuditTab from './BangKeAuditTab';

const CURRENT_DRAFT_STORAGE_KEY = 'bang_ke_mua_hang_draft_v1';
const HISTORY_STORAGE_KEY = 'bang_ke_mua_hang_history_v1';
const MAX_SAVED_HISTORY = 12;

export default function BangKeView() {
  const [activeTab, setActiveTab] = useState<'create' | 'audit'>('create');
  const [draft, setDraft] = useState<BangKeVoucherDraft>(() => createInitialBangKeDraft());
  const [history, setHistory] = useState<BangKeVoucherDraft[]>([]);
  const [customerSuggestions, setCustomerSuggestions] = useState<string[]>(() =>
    MASTER_CUSTOMERS.map((c) => c.name)
  );

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [canNativeShareFiles, setCanNativeShareFiles] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewSectionRef = useRef<HTMLDivElement | null>(null);
  const statusTimerRef = useRef<number | null>(null);

  const computed = useMemo(() => computeBangKe(draft), [draft]);

  const showTempStatus = useCallback((msg: string) => {
    setErrorMessage(null);
    setStatusMessage(msg);
    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, []);

  // Khôi phục bản nháp & lịch sử sau hydration qua timer để không trigger cascading render
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const savedRaw = localStorage.getItem(CURRENT_DRAFT_STORAGE_KEY);
        if (savedRaw) {
          const parsed = JSON.parse(savedRaw) as Partial<BangKeVoucherDraft>;
          if (parsed && Array.isArray(parsed.rows)) {
            setDraft((prev) => ({
              ...prev,
              ...parsed,
              rows: parsed.rows && parsed.rows.length > 0 ? parsed.rows : prev.rows,
            }));
          }
        }
      } catch {
        // Bỏ qua lỗi đọc nháp
      }

      try {
        const histRaw = localStorage.getItem(HISTORY_STORAGE_KEY);
        if (histRaw) {
          const parsedHist = JSON.parse(histRaw) as BangKeVoucherDraft[];
          if (Array.isArray(parsedHist)) {
            setHistory(parsedHist.slice(0, MAX_SAVED_HISTORY));
          }
        }
      } catch {
        // Bỏ qua lỗi đọc lịch sử
      }

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        setCanNativeShareFiles(true);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  // Tự tải danh bạ khách hàng mở rộng nếu có
  useEffect(() => {
    let active = true;
    fetch('/api/dang-tai/customers')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { allCustomers?: Array<{ name?: string }> } | null) => {
        if (!active || !data?.allCustomers) return;
        const names = Array.from(
          new Set(
            data.allCustomers
              .map((c) => String(c?.name || '').trim())
              .filter(Boolean)
          )
        );
        if (names.length > 0) {
          setCustomerSuggestions(names);
        }
      })
      .catch(() => {
        // Giữ nguyên danh sách MASTER_CUSTOMERS
      });
    return () => {
      active = false;
    };
  }, []);

  // Lưu tự động bản nháp mỗi khi sửa
  useEffect(() => {
    try {
      localStorage.setItem(CURRENT_DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // ignore quota error
    }
  }, [draft]);

  // Vẽ lại ảnh Canvas A4 mỗi khi dữ liệu thay đổi
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderBangKeToCanvas(canvas, draft, computed, 1.5);
  }, [draft, computed]);

  const updateField = <K extends keyof BangKeVoucherDraft>(
    key: K,
    value: BangKeVoucherDraft[K]
  ) => {
    setDraft((prev) => ({
      ...prev,
      [key]: value,
      updatedAt: new Date().toISOString(),
    }));
  };

  const updateRow = (index: number, patch: Partial<BangKeRowInput>) => {
    setDraft((prev) => {
      const nextRows = prev.rows.map((row, i) =>
        i === index ? { ...row, ...patch } : row
      );
      return {
        ...prev,
        rows: nextRows,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleAddRow = () => {
    setDraft((prev) => ({
      ...prev,
      rows: [...prev.rows, createEmptyBangKeRow()],
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleRemoveRow = (index: number) => {
    setDraft((prev) => {
      if (prev.rows.length <= 5) {
        return {
          ...prev,
          rows: prev.rows.map((row, i) =>
            i === index
              ? {
                  ...row,
                  vehicle: '',
                  riceVariety: '',
                  quantityKg: '',
                  unitPrice: '',
                  manualTotalAmount: '',
                }
              : row
          ),
          updatedAt: new Date().toISOString(),
        };
      }
      return {
        ...prev,
        rows: prev.rows.filter((_, i) => i !== index),
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleResetDraft = () => {
    const fresh = createInitialBangKeDraft();
    setDraft(fresh);
    showTempStatus('Đã tạo phiếu mới trống hoàn toàn.');
  };

  const handleSetToday = () => {
    const today = getTodayVietnamDateParts();
    setDraft((prev) => ({
      ...prev,
      day: today.day,
      month: today.month,
      year: today.year,
      updatedAt: new Date().toISOString(),
    }));
    showTempStatus(`Đã điền ngày hôm nay (${today.day}/${today.month}/${today.year}).`);
  };

  const handleLoadSample = () => {
    const today = getTodayVietnamDateParts();
    setDraft({
      id: `bk-sample-${Date.now()}`,
      kcsName: 'KHÁNH',
      day: today.day,
      month: today.month,
      year: today.year,
      sellerName: 'TRẦN BẠC LIÊU',
      sellerPhone: '',
      sellerCccd: '',
      sellerAddress: '',
      rows: [
        {
          id: 's1',
          vehicle: 'GHE NHÂN',
          riceVariety: 'LK OM18',
          quantityKg: '66.302',
          unitPrice: '8.440',
          manualTotalAmount: '',
        },
        {
          id: 's2',
          vehicle: 'GHE TUYẾT',
          riceVariety: 'LK OM18',
          quantityKg: '42.660',
          unitPrice: '8.440',
          manualTotalAmount: '',
        },
        createEmptyBangKeRow('s3'),
        createEmptyBangKeRow('s4'),
        createEmptyBangKeRow('s5'),
      ],
      roundDownToThousand: true,
      depositContractNo: '01',
      depositAmount: '24.000.000',
      advanceAmount: '',
      bagInputMode: 'count_x_price',
      bagDeductionAmount: '',
      bagCount: '200',
      bagUnitPrice: '5.000',
      bagNote: '',
      showBagRowWhenZero: true,
      alwaysShowRemaining: false,
      recoveryEvaluation: '15,5 - 9kg',
      amountInWordsOverride: '',
      paymentMethod: 'transfer',
      bankAccountNumber: '',
      bankName: '',
      bankAccountHolder: '',
      buyerSignerName: '',
      sellerSignerName: '',
      updatedAt: new Date().toISOString(),
    });
    showTempStatus('Đã nạp phiếu mẫu để bạn kiểm tra tính toán & xem trước ảnh.');
  };

  const handleSaveToHistory = () => {
    const snapshot: BangKeVoucherDraft = {
      ...draft,
      id: draft.id || `bk-${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
    setHistory((prev) => {
      const filtered = prev.filter((item) => item.id !== snapshot.id);
      const next = [snapshot, ...filtered].slice(0, MAX_SAVED_HISTORY);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota error
      }
      return next;
    });
    showTempStatus('Đã lưu bảng kê vào lịch sử trên thiết bị.');
  };

  const handleDownloadPng = async () => {
    const canvas = canvasRef.current;
    if (!canvas || isExporting) return;
    setIsExporting(true);
    setErrorMessage(null);
    try {
      renderBangKeToCanvas(canvas, draft, computed, 2);
      const blob = await canvasToPngBlob(canvas);
      renderBangKeToCanvas(canvas, draft, computed, 1.5);

      const url = URL.createObjectURL(blob);
      const fileName = buildBangKeFileName(draft);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      showTempStatus(`Đã tải ảnh ${fileName}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Không thể xuất file ảnh PNG.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyImage = async () => {
    const canvas = canvasRef.current;
    if (!canvas || isExporting) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.write !== 'function' ||
      typeof ClipboardItem === 'undefined'
    ) {
      setErrorMessage(
        'Trình duyệt trên máy này không hỗ trợ Copy Ảnh trực tiếp. Hãy bấm "Tải Ảnh PNG" hoặc "Gửi Zalo / Chia Sẻ".'
      );
      return;
    }

    setIsExporting(true);
    setErrorMessage(null);
    try {
      renderBangKeToCanvas(canvas, draft, computed, 2);
      const blob = await canvasToPngBlob(canvas);
      renderBangKeToCanvas(canvas, draft, computed, 1.5);

      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showTempStatus('Đã copy ảnh Bảng Kê! Mở Zalo bấm Ctrl+V (hoặc Dán) để gửi.');
    } catch {
      setErrorMessage(
        'Không thể copy ảnh trực tiếp vào clipboard trên trình duyệt này. Vui lòng dùng nút "Tải Ảnh PNG" hoặc "Chia Sẻ".'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleShareImage = async () => {
    const canvas = canvasRef.current;
    if (!canvas || isExporting) return;

    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      await handleDownloadPng();
      return;
    }

    setIsExporting(true);
    setErrorMessage(null);
    try {
      renderBangKeToCanvas(canvas, draft, computed, 2);
      const blob = await canvasToPngBlob(canvas);
      renderBangKeToCanvas(canvas, draft, computed, 1.5);

      const fileName = buildBangKeFileName(draft);
      const file = new File([blob], fileName, { type: 'image/png' });

      if (navigator.canShare && !navigator.canShare({ files: [file] })) {
        await handleDownloadPng();
        return;
      }

      await navigator.share({
        title: 'Bảng Kê Mua Hàng Kiêm Phiếu Nhập Kho',
        text: draft.sellerName ? `Bảng kê ${draft.sellerName}` : 'Bảng kê mua hàng',
        files: [file],
      });
      showTempStatus('Đã mở menu chia sẻ ảnh.');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      await handleDownloadPng();
    } finally {
      setIsExporting(false);
    }
  };

  const scrollToPreview = () => {
    previewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-5 pb-24 sm:pb-10">
      {/* Thanh chuyển Tab trong Phiếu Kê */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-2 ring-1 ring-slate-900/8 shadow-xs">
        <button
          type="button"
          onClick={() => setActiveTab('create')}
          className={`rounded-xl px-4 py-2 text-xs sm:text-sm font-black transition-colors cursor-pointer ${
            activeTab === 'create'
              ? 'bg-emerald-700 text-white shadow-xs'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          📝 Tạo Bảng Kê
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('audit')}
          className={`rounded-xl px-4 py-2 text-xs sm:text-sm font-black transition-colors cursor-pointer ${
            activeTab === 'audit'
              ? 'bg-emerald-700 text-white shadow-xs'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          🔍 Quét Ảnh Kiểm Tra Phiếu Kê
        </button>
      </div>

      {activeTab === 'audit' ? (
        <BangKeAuditTab />
      ) : (
        <>
      {/* Banner tiêu đề + công cụ nhanh */}
      <section className="rounded-2xl bg-white p-4 sm:p-5 ring-1 ring-slate-900/8 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
              Bảng Kê Mua Hàng Kiêm Phiếu Nhập Kho
            </h1>
            <p className="mt-0.5 text-base/6 sm:text-sm/5 text-slate-600">
              Điền số liệu tự cộng tổng kg, tính tiền, trừ cọc, trừ tạm ứng, trừ bao và xuất ảnh chuẩn A4 cho máy tính &amp; điện thoại.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadSample}
              className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-200 active:scale-99 cursor-pointer"
            >
              Nạp mẫu thử
            </button>
            <button
              type="button"
              onClick={handleSaveToHistory}
              className="rounded-xl bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-800 ring-1 ring-blue-200 hover:bg-blue-100 active:scale-99 cursor-pointer"
            >
              Lưu lịch sử
            </button>
            <button
              type="button"
              onClick={handleResetDraft}
              className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 active:scale-99 cursor-pointer"
            >
              Phiếu mới
            </button>
          </div>
        </div>

        {/* Thông báo trạng thái / lỗi */}
        {statusMessage && (
          <div
            role="status"
            className="mt-3 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200"
          >
            {statusMessage}
          </div>
        )}
        {errorMessage && (
          <div
            role="alert"
            className="mt-3 rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-800 ring-1 ring-rose-200"
          >
            {errorMessage}
          </div>
        )}
      </section>

      {/* Lịch sử đã lưu trên máy */}
      {history.length > 0 && (
        <section className="rounded-2xl bg-white p-3.5 sm:p-4 ring-1 ring-slate-900/8 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Phiếu đã lưu gần đây ({history.length})
            </span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {history.map((item) => {
              const sum = computeBangKe(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setDraft(item);
                    showTempStatus(`Đã mở lại phiếu ${item.sellerName || '(Chưa ghi tên)'}.`);
                  }}
                  className="shrink-0 rounded-xl bg-slate-50 px-3 py-2 text-left ring-1 ring-slate-200 hover:bg-emerald-50 hover:ring-emerald-300 cursor-pointer"
                >
                  <div className="text-xs font-bold text-slate-900">
                    {item.sellerName || '(Chưa tên bên bán)'}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {item.day}/{item.month}/{item.year} &bull;{' '}
                    {formatNumberVi(sum.remainingAmount)}đ
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Bố cục chính: Mobile 1 cột / Desktop 2 cột song song */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        {/* CỘT TRÁI: FORM NHẬP LIỆU */}
        <div className="space-y-4 xl:col-span-6">
          {/* 1. KCS & Ngày */}
          <section className="rounded-2xl bg-white p-4 sm:p-5 ring-1 ring-slate-900/8 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                1. Nhân viên KCS &amp; Ngày lập phiếu
              </h2>
              <button
                type="button"
                onClick={handleSetToday}
                className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Lấy hôm nay
              </button>
            </div>

            <div>
              <label htmlFor="bk-kcs" className="block text-sm font-semibold text-slate-700 mb-1.5">
                Nhân viên KCS
              </label>
              <input
                id="bk-kcs"
                name="kcsName"
                type="text"
                value={draft.kcsName}
                onChange={(e) => updateField('kcsName', e.target.value)}
                placeholder="VD: KHÁNH, Minh..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {QUICK_KCS_NAMES.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => updateField('kcsName', name)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
                      draft.kcsName.trim().toUpperCase() === name
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="bk-day" className="block text-xs font-semibold text-slate-600 mb-1">
                  Ngày
                </label>
                <input
                  id="bk-day"
                  name="day"
                  type="text"
                  inputMode="numeric"
                  value={draft.day}
                  onChange={(e) => updateField('day', e.target.value)}
                  placeholder="07"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-center font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="bk-month" className="block text-xs font-semibold text-slate-600 mb-1">
                  Tháng
                </label>
                <input
                  id="bk-month"
                  name="month"
                  type="text"
                  inputMode="numeric"
                  value={draft.month}
                  onChange={(e) => updateField('month', e.target.value)}
                  placeholder="12"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-center font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="bk-year" className="block text-xs font-semibold text-slate-600 mb-1">
                  Năm
                </label>
                <input
                  id="bk-year"
                  name="year"
                  type="text"
                  inputMode="numeric"
                  value={draft.year}
                  onChange={(e) => updateField('year', e.target.value)}
                  placeholder="2026"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-center font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* 2. Thông tin Bên bán */}
          <section className="rounded-2xl bg-white p-4 sm:p-5 ring-1 ring-slate-900/8 shadow-xs space-y-3.5">
            <h2 className="text-base font-bold text-slate-900">2. Thông tin Bên bán</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="bk-seller" className="block text-sm font-semibold text-slate-700 mb-1">
                  Bên bán (nhà cung cấp / nông dân)
                </label>
                <input
                  id="bk-seller"
                  name="sellerName"
                  list="bangke-customer-suggestions"
                  type="text"
                  value={draft.sellerName}
                  onChange={(e) => updateField('sellerName', e.target.value)}
                  placeholder="VD: VINH MỸ ĐÔNG, Vũ Tân Hồng..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
                <datalist id="bangke-customer-suggestions">
                  {customerSuggestions.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label htmlFor="bk-phone" className="block text-sm font-semibold text-slate-700 mb-1">
                  SĐT
                </label>
                <input
                  id="bk-phone"
                  name="sellerPhone"
                  type="tel"
                  inputMode="tel"
                  value={draft.sellerPhone}
                  onChange={(e) => updateField('sellerPhone', e.target.value)}
                  placeholder="09..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="bk-cccd" className="block text-sm font-semibold text-slate-700 mb-1">
                  CCCD
                </label>
                <input
                  id="bk-cccd"
                  name="sellerCccd"
                  type="text"
                  inputMode="numeric"
                  value={draft.sellerCccd}
                  onChange={(e) => updateField('sellerCccd', e.target.value)}
                  placeholder="Số căn cước công dân (nếu có)"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="bk-address" className="block text-sm font-semibold text-slate-700 mb-1">
                  Địa chỉ bên bán
                </label>
                <input
                  id="bk-address"
                  name="sellerAddress"
                  type="text"
                  value={draft.sellerAddress}
                  onChange={(e) => updateField('sellerAddress', e.target.value)}
                  placeholder="VD: XÃ TUYÊN BÌNH, TÂY NINH"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* 3. Bảng chi tiết ghe / xe */}
          <section className="rounded-2xl bg-white p-4 sm:p-5 ring-1 ring-slate-900/8 shadow-xs space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                3. Chi tiết Phương tiện &amp; Số lượng
              </h2>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  id="bk-round-thousand"
                  name="roundDownToThousand"
                  type="checkbox"
                  checked={draft.roundDownToThousand}
                  onChange={(e) => updateField('roundDownToThousand', e.target.checked)}
                  className="size-4 rounded border-slate-300 accent-emerald-700"
                />
                <span className="text-xs font-semibold text-slate-700">
                  Làm tròn xuống 1.000đ (giống mẫu)
                </span>
              </label>
            </div>

            <div className="space-y-3">
              {draft.rows.map((row, idx) => {
                const rowCalc = computed.rows[idx];
                return (
                  <div
                    key={row.id}
                    className="rounded-xl bg-slate-50/80 p-3 ring-1 ring-slate-200/80 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center rounded-md bg-slate-200/80 px-2 py-0.5 text-xs font-bold text-slate-800">
                        Dòng {idx + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        {rowCalc && rowCalc.finalAmount > 0 && (
                          <span className="text-sm font-bold text-emerald-800">
                            {formatNumberVi(rowCalc.finalAmount)} đ
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(idx)}
                          className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                        >
                          {draft.rows.length > 5 ? 'Xóa dòng' : 'Xóa trắng'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor={`bk-veh-${row.id}`}
                          className="block text-xs font-semibold text-slate-600 mb-1"
                        >
                          Phương tiện (Ghe / Số xe)
                        </label>
                        <input
                          id={`bk-veh-${row.id}`}
                          name={`row_${idx}_vehicle`}
                          type="text"
                          value={row.vehicle}
                          onChange={(e) => updateRow(idx, { vehicle: e.target.value })}
                          placeholder="VD: GHE KHA, 63C 15877..."
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 sm:py-1.5 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`bk-var-${row.id}`}
                          className="block text-xs font-semibold text-slate-600 mb-1"
                        >
                          Loại lúa
                        </label>
                        <input
                          id={`bk-var-${row.id}`}
                          name={`row_${idx}_riceVariety`}
                          list="bangke-variety-suggestions"
                          type="text"
                          value={row.riceVariety}
                          onChange={(e) => updateRow(idx, { riceVariety: e.target.value })}
                          placeholder="VD: LT OM18, LK OM18, OM18..."
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 sm:py-1.5 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label
                          htmlFor={`bk-qty-${row.id}`}
                          className="block text-xs font-semibold text-slate-600 mb-1"
                        >
                          Số lượng (kg)
                        </label>
                        <input
                          id={`bk-qty-${row.id}`}
                          name={`row_${idx}_quantityKg`}
                          type="text"
                          inputMode="numeric"
                          value={row.quantityKg}
                          onChange={(e) =>
                            updateRow(idx, {
                              quantityKg: formatInputIntegerVi(e.target.value),
                            })
                          }
                          placeholder="VD: 72.964"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 sm:py-1.5 max-sm:text-base sm:text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`bk-price-${row.id}`}
                          className="block text-xs font-semibold text-slate-600 mb-1"
                        >
                          Đơn giá (đ/kg)
                        </label>
                        <input
                          id={`bk-price-${row.id}`}
                          name={`row_${idx}_unitPrice`}
                          type="text"
                          inputMode="numeric"
                          value={row.unitPrice}
                          onChange={(e) =>
                            updateRow(idx, {
                              unitPrice: formatInputIntegerVi(e.target.value),
                            })
                          }
                          placeholder="VD: 7.600"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 sm:py-1.5 max-sm:text-base sm:text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label
                            htmlFor={`bk-amt-${row.id}`}
                            className="text-xs font-semibold text-slate-600"
                          >
                            Thành tiền {rowCalc?.isManualOverride ? '(sửa tay)' : '(tự tính)'}
                          </label>
                          {rowCalc?.isManualOverride && (
                            <button
                              type="button"
                              onClick={() => updateRow(idx, { manualTotalAmount: '' })}
                              className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                            >
                              Tự tính lại
                            </button>
                          )}
                        </div>
                        <input
                          id={`bk-amt-${row.id}`}
                          name={`row_${idx}_manualTotal`}
                          type="text"
                          inputMode="numeric"
                          value={
                            row.manualTotalAmount && row.manualTotalAmount.trim() !== ''
                              ? row.manualTotalAmount
                              : rowCalc && rowCalc.computedAmount > 0
                                ? formatNumberVi(rowCalc.computedAmount)
                                : ''
                          }
                          onChange={(e) =>
                            updateRow(idx, {
                              manualTotalAmount: formatInputIntegerVi(e.target.value),
                            })
                          }
                          placeholder="Tự tính..."
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 sm:py-1.5 max-sm:text-base sm:text-sm font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}

              <datalist id="bangke-variety-suggestions">
                {QUICK_VARIETY_CHIPS.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </div>

            <button
              type="button"
              onClick={handleAddRow}
              className="w-full rounded-xl bg-slate-100 px-3 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              + Thêm dòng xe / ghe
            </button>
          </section>

          {/* 4. Khấu trừ: Trừ cọc, Trừ tạm ứng, Trừ bao -> Còn lại */}
          <section className="rounded-2xl bg-white p-4 sm:p-5 ring-1 ring-slate-900/8 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                4. Khấu trừ &amp; Đánh giá thu hồi
              </h2>
              <div className="text-right">
                <span className="text-xs text-slate-500 font-semibold block">TỔNG TIỀN HÀNG</span>
                <span className="text-base font-black text-slate-900">
                  {formatNumberVi(computed.totalAmount)} đ
                </span>
              </div>
            </div>

            {/* Trừ cọc */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="bk-dep-hd" className="block text-sm font-semibold text-slate-700 mb-1">
                  Trừ cọc HĐ số
                </label>
                <input
                  id="bk-dep-hd"
                  name="depositContractNo"
                  type="text"
                  value={draft.depositContractNo}
                  onChange={(e) => updateField('depositContractNo', e.target.value)}
                  placeholder="VD: 01 hoặc HĐ Không cọc"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="bk-dep-amt" className="block text-sm font-semibold text-slate-700 mb-1">
                  Số tiền trừ cọc (đ)
                </label>
                <input
                  id="bk-dep-amt"
                  name="depositAmount"
                  type="text"
                  inputMode="numeric"
                  value={draft.depositAmount}
                  onChange={(e) =>
                    updateField('depositAmount', formatInputIntegerVi(e.target.value))
                  }
                  placeholder="VD: 24.000.000"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>

            {/* Trừ tạm ứng */}
            <div>
              <label htmlFor="bk-adv-amt" className="block text-sm font-semibold text-slate-700 mb-1">
                Trừ tạm ứng (đ)
              </label>
              <input
                id="bk-adv-amt"
                name="advanceAmount"
                type="text"
                inputMode="numeric"
                value={draft.advanceAmount}
                onChange={(e) =>
                  updateField('advanceAmount', formatInputIntegerVi(e.target.value))
                }
                placeholder="Để trống nếu không trừ tạm ứng"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm font-bold text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            {/* Trừ bao */}
            <div className="rounded-xl bg-amber-50/70 p-3.5 ring-1 ring-amber-200/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold text-amber-950">TRỪ BAO</span>
                <div className="inline-flex rounded-lg bg-white p-0.5 ring-1 ring-amber-200">
                  <button
                    type="button"
                    onClick={() => updateField('bagInputMode', 'amount')}
                    className={`rounded-md px-2.5 py-1 text-xs font-bold cursor-pointer ${
                      draft.bagInputMode === 'amount'
                        ? 'bg-amber-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Nhập thẳng tiền
                  </button>
                  <button
                    type="button"
                    onClick={() => updateField('bagInputMode', 'count_x_price')}
                    className={`rounded-md px-2.5 py-1 text-xs font-bold cursor-pointer ${
                      draft.bagInputMode === 'count_x_price'
                        ? 'bg-amber-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Số bao × Giá/bao
                  </button>
                </div>
              </div>

              {draft.bagInputMode === 'amount' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="bk-bag-amt"
                      className="block text-xs font-semibold text-amber-900 mb-1"
                    >
                      Số tiền trừ bao (đ)
                    </label>
                    <input
                      id="bk-bag-amt"
                      name="bagDeductionAmount"
                      type="text"
                      inputMode="numeric"
                      value={draft.bagDeductionAmount}
                      onChange={(e) =>
                        updateField(
                          'bagDeductionAmount',
                          formatInputIntegerVi(e.target.value)
                        )
                      }
                      placeholder="VD: 1.500.000"
                      className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 sm:py-1.5 max-sm:text-base sm:text-sm font-bold text-slate-900 focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="bk-bag-note"
                      className="block text-xs font-semibold text-amber-900 mb-1"
                    >
                      Ghi chú trừ bao (tùy chọn)
                    </label>
                    <input
                      id="bk-bag-note"
                      name="bagNote"
                      type="text"
                      value={draft.bagNote}
                      onChange={(e) => updateField('bagNote', e.target.value)}
                      placeholder="VD: 300 bao"
                      className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 sm:py-1.5 max-sm:text-base sm:text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label
                      htmlFor="bk-bag-count"
                      className="block text-xs font-semibold text-amber-900 mb-1"
                    >
                      Số lượng bao
                    </label>
                    <input
                      id="bk-bag-count"
                      name="bagCount"
                      type="text"
                      inputMode="numeric"
                      value={draft.bagCount}
                      onChange={(e) =>
                        updateField('bagCount', formatInputIntegerVi(e.target.value))
                      }
                      placeholder="VD: 200"
                      className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 sm:py-1.5 max-sm:text-base sm:text-sm font-bold text-slate-900 focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="bk-bag-unit"
                      className="block text-xs font-semibold text-amber-900 mb-1"
                    >
                      Đơn giá / bao (đ)
                    </label>
                    <input
                      id="bk-bag-unit"
                      name="bagUnitPrice"
                      type="text"
                      inputMode="numeric"
                      value={draft.bagUnitPrice}
                      onChange={(e) =>
                        updateField('bagUnitPrice', formatInputIntegerVi(e.target.value))
                      }
                      placeholder="VD: 5.000"
                      className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 sm:py-1.5 max-sm:text-base sm:text-sm font-bold text-slate-900 focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <span className="block text-xs font-semibold text-amber-900 mb-1">
                      Thành tiền trừ bao
                    </span>
                    <div className="flex h-[38px] sm:h-[34px] items-center rounded-lg bg-white px-3 text-sm font-black text-amber-900 ring-1 ring-amber-200">
                      {computed.bagAmount > 0 ? `${formatNumberVi(computed.bagAmount)} đ` : '0 đ'}
                    </div>
                  </div>
                </div>
              )}

              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  id="bk-show-bag-zero"
                  name="showBagRowWhenZero"
                  type="checkbox"
                  checked={draft.showBagRowWhenZero}
                  onChange={(e) => updateField('showBagRowWhenZero', e.target.checked)}
                  className="size-4 rounded border-amber-400 accent-amber-700"
                />
                <span className="text-xs font-medium text-amber-950">
                  Luôn hiện dòng TRỪ BAO trên phiếu ngay cả khi chưa nhập tiền
                </span>
              </label>
            </div>

            {/* Kết quả CÒN LẠI */}
            <div
              className={`rounded-xl p-3.5 ring-1 flex flex-wrap items-center justify-between gap-2 ${
                computed.remainingAmount < 0
                  ? 'bg-rose-50 ring-rose-300 text-rose-900'
                  : 'bg-emerald-50 ring-emerald-200 text-emerald-950'
              }`}
            >
              <div>
                <div className="text-xs font-bold uppercase tracking-wide opacity-80">
                  CÒN LẠI PHẢI THANH TOÁN
                </div>
                <label className="mt-1 inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    id="bk-always-remaining"
                    name="alwaysShowRemaining"
                    type="checkbox"
                    checked={draft.alwaysShowRemaining}
                    onChange={(e) => updateField('alwaysShowRemaining', e.target.checked)}
                    className="size-3.5 rounded accent-emerald-700"
                  />
                  <span className="text-xs font-medium">
                    Luôn in số ở dòng CÒN LẠI (kể cả khi không trừ cọc/bao)
                  </span>
                </label>
              </div>
              <div className="text-xl sm:text-2xl font-black">
                {formatNumberVi(computed.remainingAmount)} đ
              </div>
            </div>

            {/* Đánh giá thu hồi */}
            <div>
              <label htmlFor="bk-rec" className="block text-sm font-semibold text-slate-700 mb-1">
                Đánh giá thu hồi
              </label>
              <input
                id="bk-rec"
                name="recoveryEvaluation"
                type="text"
                value={draft.recoveryEvaluation}
                onChange={(e) => updateField('recoveryEvaluation', e.target.value)}
                placeholder="VD: 15% - 13,5kg - 9,3kg"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {QUICK_RECOVERY_CHIPS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => updateField('recoveryEvaluation', preset)}
                    className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 5. Thanh toán & Chữ ký */}
          <section className="rounded-2xl bg-white p-4 sm:p-5 ring-1 ring-slate-900/8 shadow-xs space-y-3.5">
            <h2 className="text-base font-bold text-slate-900">
              5. Bằng chữ, Thanh toán &amp; Chữ ký
            </h2>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="bk-words" className="text-sm font-semibold text-slate-700">
                  Bằng chữ {draft.amountInWordsOverride.trim() ? '(đang sửa tay)' : '(tự động đọc)'}
                </label>
                {draft.amountInWordsOverride.trim() && (
                  <button
                    type="button"
                    onClick={() => updateField('amountInWordsOverride', '')}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Dùng lại chữ tự động
                  </button>
                )}
              </div>
              <input
                id="bk-words"
                name="amountInWordsOverride"
                type="text"
                value={
                  draft.amountInWordsOverride.trim()
                    ? draft.amountInWordsOverride
                    : computed.autoAmountInWords
                }
                onChange={(e) => updateField('amountInWordsOverride', e.target.value)}
                placeholder="Tự đọc khi có số tiền..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <span className="block text-sm font-semibold text-slate-700 mb-1.5">
                Hình thức thanh toán
              </span>
              <div className="flex flex-wrap gap-3">
                {(
                  [
                    ['transfer', 'Chuyển khoản'],
                    ['cash', 'Tiền mặt'],
                    ['none', 'Không tick'],
                  ] as Array<[PaymentMethod, string]>
                ).map(([val, label]) => (
                  <label
                    key={val}
                    className="inline-flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200 cursor-pointer"
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value={val}
                      checked={draft.paymentMethod === val}
                      onChange={() => updateField('paymentMethod', val)}
                      className="size-4 accent-emerald-700"
                    />
                    <span className="text-sm font-semibold text-slate-800">{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="bk-stk" className="block text-sm font-semibold text-slate-700 mb-1">
                  Số tài khoản (STK)
                </label>
                <input
                  id="bk-stk"
                  name="bankAccountNumber"
                  type="text"
                  inputMode="numeric"
                  value={draft.bankAccountNumber}
                  onChange={(e) => updateField('bankAccountNumber', e.target.value)}
                  placeholder="VD: 0374232731"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm font-mono text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="bk-bank" className="block text-sm font-semibold text-slate-700 mb-1">
                  Ngân hàng
                </label>
                <input
                  id="bk-bank"
                  name="bankName"
                  list="bangke-bank-suggestions"
                  type="text"
                  value={draft.bankName}
                  onChange={(e) => updateField('bankName', e.target.value)}
                  placeholder="VD: VietinBank, MB Bank..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
                <datalist id="bangke-bank-suggestions">
                  {QUICK_BANK_NAMES.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </div>
            </div>

            <div>
              <label htmlFor="bk-holder" className="block text-sm font-semibold text-slate-700 mb-1">
                Chủ tài khoản
              </label>
              <input
                id="bk-holder"
                name="bankAccountHolder"
                type="text"
                value={draft.bankAccountHolder}
                onChange={(e) => updateField('bankAccountHolder', e.target.value)}
                placeholder="VD: PHẠM THÚY OANH"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 sm:py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label htmlFor="bk-buyer-sign" className="block text-xs font-semibold text-slate-600 mb-1">
                  Tên ký Bên mua (tùy chọn)
                </label>
                <input
                  id="bk-buyer-sign"
                  name="buyerSignerName"
                  type="text"
                  value={draft.buyerSignerName}
                  onChange={(e) => updateField('buyerSignerName', e.target.value)}
                  placeholder="VD: Trương Thị Minh"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="bk-seller-sign" className="block text-xs font-semibold text-slate-600 mb-1">
                  Tên ký Bên bán (tùy chọn)
                </label>
                <input
                  id="bk-seller-sign"
                  name="sellerSignerName"
                  type="text"
                  value={draft.sellerSignerName}
                  onChange={(e) => updateField('sellerSignerName', e.target.value)}
                  placeholder="Để trống nếu ký tay"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 max-sm:text-base sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>
          </section>
        </div>

        {/* CỘT PHẢI: XEM TRƯỚC TỜ PHIẾU & XUẤT ẢNH */}
        <div ref={previewSectionRef} className="space-y-3 xl:col-span-6 xl:sticky xl:top-24">
          <div className="rounded-2xl bg-white p-3.5 sm:p-4 ring-1 ring-slate-900/8 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Xem trước &amp; Xuất Ảnh Bảng Kê (A4)
                </h2>
                <p className="text-xs text-slate-500">
                  Ảnh xuất ra giữ nguyên 100% bố cục này trên cả máy tính và điện thoại.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={handleCopyImage}
                  className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
                >
                  Copy Ảnh
                </button>
                {canNativeShareFiles && (
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={handleShareImage}
                    className="rounded-xl bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-800 ring-1 ring-blue-200 hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
                  >
                    Chia sẻ Zalo
                  </button>
                )}
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={handleDownloadPng}
                  className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white ring-1 ring-emerald-700 hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  {isExporting ? 'Đang xuất ảnh...' : 'Tải Ảnh PNG'}
                </button>
              </div>
            </div>

            {/* Canvas tờ giấy A4 hiển thị tỷ lệ chuẩn, co mượt theo mọi màn hình */}
            <div className="rounded-xl bg-slate-100 p-2 sm:p-3 overflow-hidden">
              <canvas
                ref={canvasRef}
                aria-label="Xem trước ảnh Bảng Kê Mua Hàng Kiêm Phiếu Nhập Kho"
                className="mx-auto block w-full max-w-[680px] h-auto rounded-lg bg-white shadow-sm ring-1 ring-slate-900/10"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Thanh thao tác nhanh cố định ở đáy màn hình điện thoại */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md px-3 py-2.5 xl:hidden">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
          <button
            type="button"
            onClick={scrollToPreview}
            className="flex-1 rounded-xl bg-slate-100 px-3 py-2.5 text-sm font-bold text-slate-800 cursor-pointer"
          >
            Xem phiếu ({formatNumberVi(computed.remainingAmount)}đ)
          </button>
          {canNativeShareFiles ? (
            <button
              type="button"
              disabled={isExporting}
              onClick={handleShareImage}
              className="rounded-xl bg-blue-50 px-3.5 py-2.5 text-sm font-bold text-blue-800 ring-1 ring-blue-200 cursor-pointer"
            >
              Gửi Zalo
            </button>
          ) : null}
          <button
            type="button"
            disabled={isExporting}
            onClick={handleDownloadPng}
            className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white cursor-pointer"
          >
            Tải Ảnh
          </button>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
