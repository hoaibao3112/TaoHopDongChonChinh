'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  copyRichZaloToClipboard,
  copyStyledLinesAsImage,
} from '@/lib/clipboard/richZaloCopy';
import {
  SAMPLE_CONTRACT_REPORT_TEXT,
  parseContractReportText,
} from '@/lib/clipboard/contractPlanReport';

const STORAGE_KEY = 'bao_cao_hop_dong_draft_v1';

function formatNumberVi(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export default function BaoCaoHopDongView() {
  const [rawText, setRawText] = useState<string>(SAMPLE_CONTRACT_REPORT_TEXT);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'text' | 'image'>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved !== null) {
        setRawText(saved);
      }
    } catch {
      // ignore localStorage errors
    }
  }, []);

  const handleChangeText = (val: string) => {
    setRawText(val);
    try {
      localStorage.setItem(STORAGE_KEY, val);
    } catch {
      // ignore localStorage errors
    }
  };

  const parsed = useMemo(() => parseContractReportText(rawText), [rawText]);

  const showTempMessage = (msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const handlePasteFromClipboard = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      showTempMessage('Trình duyệt không hỗ trợ đọc clipboard tự động — anh hãy bấm Ctrl + V trực tiếp vào ô nhập nhé.');
      return;
    }
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        showTempMessage('Clipboard đang trống.');
        return;
      }
      handleChangeText(clipText);
      showTempMessage('Đã dán nội dung từ Clipboard và tự động định dạng màu!');
    } catch {
      showTempMessage('Không đọc được Clipboard — anh bấm chuột vào ô bên trái rồi nhấn Ctrl + V nhé.');
    }
  };

  const handleCopyRichText = async () => {
    if (!parsed.normalizedPlainText.trim()) return;
    const ok = await copyRichZaloToClipboard(parsed.html, parsed.normalizedPlainText);
    if (ok) {
      setCopyStatus('text');
      window.setTimeout(() => setCopyStatus('idle'), 2500);
      showTempMessage('Đã copy văn bản định dạng chuẩn! Qua Zalo ấn Ctrl + V.');
    } else {
      showTempMessage('Không thể truy cập Clipboard — anh bôi đen khung xem trước rồi bấm Ctrl + C.');
    }
  };

  const handleCopyImage = async () => {
    if (!parsed.normalizedPlainText.trim()) return;
    const ok = await copyStyledLinesAsImage(parsed.lines);
    if (ok) {
      setCopyStatus('image');
      window.setTimeout(() => setCopyStatus('idle'), 2500);
      showTempMessage('Đã copy ẢNH CÓ MÀU! Qua Zalo ấn Ctrl + V để gửi ảnh giữ màu 100%.');
    } else {
      showTempMessage('Trình duyệt không hỗ trợ copy ảnh vào Clipboard — anh dùng nút Copy Văn Bản nhé.');
    }
  };

  const handleNormalizeInputBox = () => {
    if (!parsed.normalizedPlainText) return;
    handleChangeText(parsed.normalizedPlainText);
    showTempMessage('Đã căn chỉnh khoảng cách chuẩn trong ô nhập!');
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="rounded-3xl border border-rose-200/80 bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 p-5 sm:p-6 text-white shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-3 py-1 text-[11px] font-bold text-emerald-200">
              <span>📑</span>
              <span>BÁO CÁO KẾ HOẠCH NHẬN LÚA THEO HỢP ĐỒNG · ZALO</span>
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-black tracking-tight">
              Báo Cáo Hợp Đồng
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-300">
              Dán nội dung báo cáo hằng ngày vào ô bên trái — tự động căn khoảng cách dòng, tô màu{' '}
              <strong className="text-rose-300">Đỏ</strong> / <strong className="text-emerald-300">Xanh lá</strong>,{' '}
              <strong>In đậm</strong> &amp; <em>In nghiêng</em> đúng chuẩn để gửi Zalo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                Số Ngày Kế Hoạch
              </div>
              <div className="text-lg font-black text-white font-mono">
                {parsed.stats.dayCount} ngày
              </div>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-200">
                Tổng Lượng Nhận
              </div>
              <div className="text-lg font-black text-emerald-300 font-mono">
                {formatNumberVi(parsed.stats.totalKg)} kg
              </div>
            </div>
          </div>
        </div>
      </section>

      {statusMessage && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900 shadow-2xs">
          ✅ {statusMessage}
        </div>
      )}

      {/* 2 Cột: Nhập liệu & Xem trước có màu */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* CỘT TRÁI: Ô dán nội dung thô */}
        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
                1. Dán Nội Dung Báo Cáo Vào Đây
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Tự động lưu nháp trên máy, hỗ trợ dán trực tiếp từ ghi chú hoặc Excel
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handlePasteFromClipboard()}
                className="rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition cursor-pointer active:scale-95"
              >
                📋 Dán Nhanh
              </button>
              <button
                type="button"
                onClick={handleNormalizeInputBox}
                title="Tự động căn đều khoảng trắng và dòng trống ngay trong ô nhập"
                className="rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 transition cursor-pointer"
              >
                ✨ Căn Khoảng Cách
              </button>
              <button
                type="button"
                onClick={() => handleChangeText(SAMPLE_CONTRACT_REPORT_TEXT)}
                className="rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800 transition cursor-pointer"
              >
                📝 Mẫu Chuẩn
              </button>
              <button
                type="button"
                onClick={() => handleChangeText('')}
                className="rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-700 transition cursor-pointer"
              >
                🗑️ Xóa
              </button>
            </div>
          </div>

          <textarea
            value={rawText}
            onChange={(e) => handleChangeText(e.target.value)}
            rows={24}
            placeholder="Dán nội dung báo cáo kế hoạch nhận lúa theo hợp đồng vào đây..."
            className="w-full rounded-2xl border border-slate-300 bg-slate-50/70 p-4 font-sans text-xs sm:text-sm text-slate-800 leading-relaxed focus:border-emerald-500 focus:bg-white focus:outline-none shadow-inner resize-y"
          />
        </section>

        {/* CỘT PHẢI: Kết quả đã tô màu & căn khoảng cách chuẩn */}
        <section className="rounded-3xl border-2 border-emerald-400 bg-gradient-to-br from-emerald-50/60 via-teal-50/30 to-white p-5 shadow-md space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200/80 pb-3">
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-emerald-950">
                2. Kết Quả Định Dạng Màu (Gửi Zalo)
              </h2>
              <p className="text-[11px] text-emerald-800 mt-0.5">
                Đã tự động căn dòng trống giữa các ngày, tô màu &amp; in đậm/nghiêng đúng mẫu
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyRichText()}
                disabled={!parsed.normalizedPlainText.trim()}
                className={`rounded-xl px-4 py-2 text-xs font-black shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                  copyStatus === 'text'
                    ? 'bg-emerald-600 text-white ring-2 ring-emerald-400 scale-102'
                    : 'bg-emerald-700 hover:bg-emerald-800 text-white active:scale-95'
                }`}
              >
                <span>{copyStatus === 'text' ? '✓' : '📋'}</span>
                <span>{copyStatus === 'text' ? 'Đã Copy Chữ!' : 'Copy Văn Bản'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyImage()}
                disabled={!parsed.normalizedPlainText.trim()}
                className={`rounded-xl px-4 py-2 text-xs font-black shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                  copyStatus === 'image'
                    ? 'bg-indigo-600 text-white ring-2 ring-indigo-400 scale-102'
                    : 'bg-indigo-700 hover:bg-indigo-800 text-white active:scale-95'
                }`}
                title="Chụp khung báo cáo thành ảnh sắc nét vào Clipboard để dán Ctrl + V vào Zalo giữ 100% màu sắc"
              >
                <span>{copyStatus === 'image' ? '✓' : '📸'}</span>
                <span>{copyStatus === 'image' ? 'Đã Copy Ảnh!' : 'Copy Ảnh Có Màu'}</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-blue-200 bg-[#eef5ff]/80 p-3 sm:p-4 shadow-inner max-h-[640px] overflow-y-auto">
            {parsed.normalizedPlainText.trim() ? (
              <div
                className="rounded-2xl border border-blue-100 bg-white p-4 sm:p-5 text-xs sm:text-sm leading-relaxed shadow-2xs select-all"
                dangerouslySetInnerHTML={{ __html: parsed.html }}
              />
            ) : (
              <div className="py-16 text-center text-xs font-medium text-slate-400">
                Chưa có nội dung — hãy dán báo cáo vào ô bên trái để xem kết quả có màu.
              </div>
            )}
          </div>

          <p className="text-[11px] text-slate-600 leading-relaxed">
            💡 <strong>Mẹo dán vào Zalo:</strong> Nếu dán bằng nút <strong>Copy Văn Bản</strong> mà Zalo PC tự bỏ màu
            chữ (chỉ giữ in đậm/nghiêng), anh bấm nút <strong>📸 Copy Ảnh Có Màu</strong> rồi ấn{' '}
            <strong>Ctrl + V</strong> vào Zalo để giữ nguyên 100% màu đỏ/xanh như hình nhé!
          </p>
        </section>
      </div>
    </div>
  );
}
