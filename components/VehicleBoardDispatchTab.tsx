'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatKgVN } from '@/lib/rice-payroll/daily-intake-report';
import { DailyPlanDay } from '@/lib/rice-progress/types';
import { compressDispatchScreenshot } from '@/lib/vehicle-board/compress-dispatch-image';
import { getTodayVNDateString } from '@/lib/vehicle-board/future-sync';
import { parseDispatchFromZaloText } from '@/lib/vehicle-board/dispatch-ocr';
import { checkMissingPlanSlips, normalizeVehicleCode } from '@/lib/vehicle-board/intake-matcher';
import {
  addDaysIso,
  checkDispatchesAgainstTomorrowPlan,
} from '@/lib/vehicle-board/tomorrow-plan-checker';
import {
  DispatchImageRecord,
  DispatchMatchResult,
  DispatchOrder,
  IntakeSlipBrief,
  ParsedDispatchFromImage,
  VehicleColumnId,
  VehicleItem,
} from '@/lib/vehicle-board/types';
import DispatchImagesModal from './DispatchImagesModal';

function isoToDmy(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

interface VehicleBoardDispatchTabProps {
  selectedDate: string;
  vehicles: VehicleItem[];
  orders: DispatchOrder[];
  matchResults: DispatchMatchResult[];
  overdueThresholdDays: number;
  onChangeThresholdDays: (days: number) => void;
  onPersistOrders: (next: DispatchOrder[]) => void;
  onUploadFreshFile: (file: File) => Promise<void>;
  onUploadDryFile: (file: File) => Promise<void>;
  freshSlipsCount: number;
  drySlipsCount: number;
  freshLatestDate?: string;
  dryLatestDate?: string;
  allSlips: IntakeSlipBrief[];
  planDays: DailyPlanDay[];
  onUploadPlanFile: (file: File) => Promise<void>;
  dispatchImages: DispatchImageRecord[];
  onAddDispatchImage: (rec: DispatchImageRecord) => void;
  onDeleteDispatchImage: (id: string) => void;
  onApplyToBoard: (
    vehicleCodes: string[],
    targetColumn: VehicleColumnId,
    customerGroup: string,
    kcs: string
  ) => void;
  onApplyToTargetDate: (
    targetDateIso: string,
    vehicleCodes: string[],
    targetColumn: VehicleColumnId,
    customerGroup: string,
    kcs: string
  ) => Promise<void>;
}

export default function VehicleBoardDispatchTab({
  selectedDate,
  vehicles,
  orders,
  matchResults,
  overdueThresholdDays,
  onChangeThresholdDays,
  onPersistOrders,
  onUploadFreshFile,
  onUploadDryFile,
  freshSlipsCount,
  drySlipsCount,
  freshLatestDate,
  dryLatestDate,
  allSlips,
  planDays,
  onUploadPlanFile,
  dispatchImages,
  onAddDispatchImage,
  onDeleteDispatchImage,
  onApplyToBoard,
  onApplyToTargetDate,
}: VehicleBoardDispatchTabProps) {
  const [zaloText, setZaloText] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [pastedPreviewUrl, setPastedPreviewUrl] = useState<string | null>(null);

  // Preview từ OCR / text
  const [draftVehiclesText, setDraftVehiclesText] = useState('');
  const [draftKcs, setDraftKcs] = useState('');
  const [draftCustomer, setDraftCustomer] = useState('');
  const [draftRiceForm, setDraftRiceForm] = useState<'tuoi' | 'kho' | 'unknown'>('unknown');
  const [draftDispatchDate, setDraftDispatchDate] = useState(selectedDate || getTodayVNDateString());
  const [draftTargetCol, setDraftTargetCol] = useState<VehicleColumnId>('pt_nhan_lua_tuoi');
  const [draftNote, setDraftNote] = useState('');
  const [draftGroups, setDraftGroups] = useState<
    Array<{
      vehicles: string[];
      kcs: string;
      customerGroup: string;
      riceForm: 'tuoi' | 'kho' | 'unknown';
      note: string;
    }>
  >([]);
  const [updateBoardChecked, setUpdateBoardChecked] = useState(true);
  const [copiedOverdue, setCopiedOverdue] = useState(false);
  const [showImagesModal, setShowImagesModal] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const freshInputRef = useRef<HTMLInputElement>(null);
  const dryInputRef = useRef<HTMLInputElement>(null);
  const planInputRef = useRef<HTMLInputElement>(null);

  const activeDateIso = selectedDate || getTodayVNDateString();
  const todayImagesCount = useMemo(
    () => dispatchImages.filter((im) => im.dateIso === activeDateIso).length,
    [dispatchImages, activeDateIso]
  );

  const tomorrowCheck = useMemo(
    () => checkDispatchesAgainstTomorrowPlan(orders, planDays, activeDateIso),
    [orders, planDays, activeDateIso]
  );

  const missingPlanSlipAlerts = useMemo(
    () => checkMissingPlanSlips(planDays, allSlips, getTodayVNDateString(), 3),
    [planDays, allSlips]
  );

  const overdueList = matchResults.filter((m) => m.status === 'overdue');
  const matchedList = matchResults.filter((m) => m.status === 'matched');
  const pendingList = matchResults.filter((m) => m.status === 'pending');
  const yesterdayReminderList = pendingList.filter((m) => m.daysElapsed >= 1);

  const applyParsedPreview = useCallback((data: ParsedDispatchFromImage) => {
    const groups = data.groups && data.groups.length > 0 ? data.groups : [];
    setDraftGroups(groups.length > 1 ? groups : []);
    setDraftVehiclesText(data.vehicles.join(', '));
    setDraftKcs(data.kcs || '');
    setDraftCustomer(data.customerGroup || '');
    setDraftRiceForm(data.riceForm);
    setDraftNote(data.note || '');
    setDraftTargetCol(
      data.riceForm === 'kho' ? 'pt_nhan_lua_kho' : 'pt_nhan_lua_tuoi'
    );
    if (data.rawText) setZaloText(data.rawText);
  }, []);

  const scanImageFile = useCallback(
    async (file: File) => {
      const previewUrl = URL.createObjectURL(file);
      setPastedPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return previewUrl;
      });
      setIsScanning(true);
      setScanError(null);
      setStatusMsg(null);
      try {
        const [compressedDataUrl, res] = await Promise.all([
          compressDispatchScreenshot(file).catch(() => ''),
          (async () => {
            const fd = new FormData();
            fd.append('image', file);
            return fetch('/api/vehicle-board/parse-dispatch-image', {
              method: 'POST',
              body: fd,
            });
          })(),
        ]);
        const json = (await res.json()) as {
          success?: boolean;
          data?: ParsedDispatchFromImage;
          error?: string;
        };
        if (!res.ok || !json.success || !json.data) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        applyParsedPreview(json.data);
        if (compressedDataUrl) {
          onAddDispatchImage({
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            dateIso: draftDispatchDate || activeDateIso,
            dataUrl: compressedDataUrl,
            vehicles: json.data.vehicles,
            kcs: json.data.kcs,
            customerGroup: json.data.customerGroup,
            createdAt: new Date().toISOString(),
          });
        }
        setStatusMsg(
          `Đã đọc ảnh thành công: phát hiện ${json.data.vehicles.length} phương tiện (${json.data.vehicles.join(', ') || 'chưa rõ'}).`
        );
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'Lỗi đọc ảnh Zalo.');
      } finally {
        setIsScanning(false);
      }
    },
    [applyParsedPreview, onAddDispatchImage, draftDispatchDate, activeDateIso]
  );

  // Lắng nghe Ctrl+V toàn trang khi đang mở tab này -> cắt màn hình xong Ctrl+V là đọc ngay
  useEffect(() => {
    const onWindowPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void scanImageFile(file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [scanImageFile]);

  const handlePasteFromClipboardButton = async () => {
    setScanError(null);
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        throw new Error('Trình duyệt không hỗ trợ đọc ảnh trực tiếp — hãy nhấn Ctrl + V để dán ảnh.');
      }
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const file = new File([blob], `zalo-paste-${Date.now()}.png`, { type: imgType });
          await scanImageFile(file);
          return;
        }
      }
      throw new Error('Không thấy ảnh trong bộ nhớ tạm (Clipboard). Hãy cắt ảnh màn hình (Win+Shift+S) rồi bấm lại hoặc nhấn Ctrl + V.');
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : 'Không đọc được Clipboard. Hãy nhấn Ctrl + V trực tiếp trên trang.'
      );
    }
  };

  const handleParseText = () => {
    if (!zaloText.trim()) return;
    setScanError(null);
    const parsed = parseDispatchFromZaloText(zaloText);
    applyParsedPreview(parsed);
    setStatusMsg(
      `Đã tách từ tin nhắn: ${parsed.vehicles.join(', ') || 'chưa thấy mã tàu NN'}.`
    );
  };

  const handleConfirmAddOrders = (e: React.FormEvent) => {
    e.preventDefault();
    const codes = draftVehiclesText
      .split(/[,;\s]+/)
      .map((s) => normalizeVehicleCode(s))
      .filter(Boolean);

    if (codes.length === 0) {
      alert('Vui lòng nhập ít nhất 1 mã phương tiện (vd: NN25, NN05).');
      return;
    }

    const nowIso = new Date().toISOString();
    const newOrders: DispatchOrder[] = codes.map((code, idx) => {
      const matchedVehicle = vehicles.find(
        (v) =>
          normalizeVehicleCode(v.name) === code ||
          (v.regNumber && normalizeVehicleCode(v.regNumber) === code)
      );
      return {
        id: `disp-${Date.now()}-${idx}-${code}`,
        vehicleCode: code,
        vehicleId: matchedVehicle?.id,
        dispatchDateIso: draftDispatchDate || getTodayVNDateString(),
        kcs: draftKcs.trim().toUpperCase(),
        customerGroup: draftCustomer.trim().toUpperCase(),
        riceForm: draftRiceForm,
        note: draftNote.trim(),
        sourceText: zaloText.trim() || undefined,
        manualDone: false,
        createdAt: nowIso,
      };
    });

    onPersistOrders([...newOrders, ...orders]);
    if (updateBoardChecked) {
      onApplyToBoard(codes, draftTargetCol, draftCustomer.trim().toUpperCase(), draftKcs.trim().toUpperCase());
    }

    setStatusMsg(
      `Đã lưu ${newOrders.length} lệnh điều (${codes.join(', ')}) ngày ${isoToDmy(draftDispatchDate)}${
        updateBoardChecked ? ' và cập nhật lên Bảng 5 cột' : ''
      }.`
    );
    setDraftVehiclesText('');
    setDraftKcs('');
    setDraftCustomer('');
    setDraftNote('');
    setDraftGroups([]);
    setZaloText('');
  };

  const handleSaveAllMultiGroups = () => {
    if (draftGroups.length === 0) return;
    const nowIso = new Date().toISOString();
    const created: DispatchOrder[] = [];
    for (const g of draftGroups) {
      g.vehicles.forEach((code, idx) => {
        const matchedVehicle = vehicles.find(
          (v) =>
            normalizeVehicleCode(v.name) === code ||
            (v.regNumber && normalizeVehicleCode(v.regNumber) === code)
        );
        created.push({
          id: `disp-${Date.now()}-${created.length}-${idx}-${code}`,
          vehicleCode: code,
          vehicleId: matchedVehicle?.id,
          dispatchDateIso: draftDispatchDate || getTodayVNDateString(),
          kcs: g.kcs,
          customerGroup: g.customerGroup,
          riceForm: g.riceForm,
          note: g.note,
          sourceText: zaloText.trim() || undefined,
          manualDone: false,
          createdAt: nowIso,
        });
      });
      if (updateBoardChecked && g.vehicles.length > 0) {
        const col: VehicleColumnId =
          g.riceForm === 'tuoi'
            ? 'pt_nhan_lua_tuoi'
            : g.riceForm === 'kho'
              ? 'pt_nhan_lua_kho'
              : draftTargetCol;
        onApplyToBoard(g.vehicles, col, g.customerGroup, g.kcs);
      }
    }
    if (created.length > 0) {
      onPersistOrders([...created, ...orders]);
      setStatusMsg(
        `Đã lưu ${created.length} tàu thuộc ${draftGroups.length} nhóm điều lệnh ngày ${isoToDmy(draftDispatchDate)}!`
      );
      setDraftGroups([]);
      setDraftVehiclesText('');
      setDraftKcs('');
      setDraftCustomer('');
      setDraftNote('');
      setZaloText('');
    }
  };

  const handleCopyOverdueZalo = async () => {
    if (overdueList.length === 0) return;
    const lines = [
      `🚨 CẢNH BÁO PHƯƠNG TIỆN ĐIỀU >= ${overdueThresholdDays} NGÀY CHƯA CÓ PHIẾU CÂN:`,
      ...overdueList.map(
        (m, idx) =>
          `${idx + 1}. ${m.order.vehicleCode} — điều ngày ${isoToDmy(m.order.dispatchDateIso)} (${m.daysElapsed} ngày) · KCS: ${m.order.kcs || '-'} · Nhóm/KH: ${m.order.customerGroup || '-'}`
      ),
      'Nhờ KCS và anh em kiểm tra lại giúp xem tàu đã cân chưa hoặc có lệch ngày nhận không ạ!',
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedOverdue(true);
      window.setTimeout(() => setCopiedOverdue(false), 2500);
    } catch {
      alert('Không thể sao chép tự động.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Cảnh báo đỏ nổi bật khi có tàu quá hạn chưa có phiếu */}
      {overdueList.length > 0 && (
        <div className="rounded-3xl border-2 border-rose-400 bg-rose-50 p-5 shadow-md space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-600 text-white text-lg animate-pulse">
                🚨
              </span>
              <div>
                <h2 className="text-sm font-black uppercase tracking-wider text-rose-900">
                  Cảnh Báo: Có {overdueList.length} Phương Tiện Quá Hạn &gt;= {overdueThresholdDays} Ngày Chưa Có Phiếu Cân!
                </h2>
                <p className="text-xs text-rose-700">
                  Đã đối chiếu trong File Lúa Tươi ({freshSlipsCount} dòng) &amp; File Lúa Khô ({drySlipsCount} dòng) nhưng chưa thấy nhập phiếu.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyOverdueZalo}
              className={`rounded-xl px-4 py-2 text-xs font-black shadow-sm transition cursor-pointer ${
                copiedOverdue
                  ? 'bg-emerald-600 text-white'
                  : 'bg-rose-600 hover:bg-rose-700 text-white'
              }`}
            >
              {copiedOverdue ? '✓ Đã Copy Nhắc Zalo' : '📋 Copy Tin Nhắc Hỏi Zalo'}
            </button>
          </div>
          <ul className="divide-y divide-rose-200/80 rounded-2xl border border-rose-200 bg-white px-4 py-1 text-xs text-rose-950">
            {overdueList.map((m) => (
              <li key={m.order.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <b className="text-rose-700">{m.order.vehicleCode}</b>: {m.warningMessage}
                </span>
                <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-black text-rose-800">
                  Quá {m.daysElapsed} ngày
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Nhắc kiểm tra phiếu hôm qua (1 ngày chưa thấy phiếu) hoặc nhóm có lịch chưa thấy nhập phiếu */}
      {(yesterdayReminderList.length > 0 || missingPlanSlipAlerts.length > 0) && (
        <div className="rounded-3xl border border-amber-300 bg-amber-50/80 p-4 shadow-xs space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="text-base">⚠️</span>
            <h3 className="text-xs sm:text-sm font-black uppercase tracking-wider text-amber-950">
              Nhắc Kiểm Tra Phiếu Cân (Hôm Qua / Gần Đây Chưa Thấy Nhập File Lúa)
            </h3>
          </div>
          <ul className="divide-y divide-amber-200/70 rounded-2xl border border-amber-200 bg-white px-4 py-1 text-xs text-amber-950">
            {yesterdayReminderList.map((m) => (
              <li key={`rem-${m.order.id}`} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <b className="text-amber-800">{m.order.vehicleCode}</b>: {m.warningMessage}
                </span>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                  1 ngày chưa thấy phiếu
                </span>
              </li>
            ))}
            {missingPlanSlipAlerts.slice(0, 10).map((al, idx) => (
              <li key={`plan-miss-${al.dateIso}-${idx}`} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <b className="text-amber-800">{al.supplier}</b> ({formatKgVN(al.plannedKg)} kg): {al.message}
                </span>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                  Lịch {al.dateDmy}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Khối 1: Quét ảnh Zalo điều tàu & Nạp 2 file Lúa */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
                📸 Cắt Màn Hình &amp; Dán Trực Tiếp Ảnh Zalo (Ctrl + V)
              </h2>
              <p className="text-xs text-slate-500">
                Cắt ảnh màn hình xong chỉ cần nhấn <b>Ctrl + V</b> ngay trên trang này (hoặc bấm nút Dán Ảnh), không cần lưu file về máy.
              </p>
            </div>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void scanImageFile(f);
                if (imageInputRef.current) imageInputRef.current.value = '';
              }}
              className="hidden"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handlePasteFromClipboardButton()}
                disabled={isScanning}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                {isScanning ? '⏳ AI đang đọc ảnh...' : '📋 Dán Ảnh (Ctrl+V)'}
              </button>
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                disabled={isScanning}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                📤 Chọn File Ảnh
              </button>
              <button
                type="button"
                onClick={() => setShowImagesModal(true)}
                className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
              >
                🖼️ Xem ảnh đã dán ({todayImagesCount})
              </button>
            </div>
          </div>

          {/* Vùng thả / dán ảnh trực tiếp + preview ảnh vừa dán */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f && f.type.startsWith('image/')) void scanImageFile(f);
            }}
            className="rounded-2xl border-2 border-dashed border-indigo-300 bg-indigo-50/40 p-3 text-center transition hover:border-indigo-400"
          >
            {pastedPreviewUrl ? (
              <div className="flex flex-col sm:flex-row items-center gap-3 text-left">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={pastedPreviewUrl}
                  alt="Ảnh Zalo vừa dán"
                  className="max-h-28 rounded-xl border border-slate-200 bg-white object-contain shadow-2xs"
                />
                <div className="text-xs text-slate-600">
                  <div className="font-bold text-indigo-900">
                    {isScanning ? '⏳ Đang dùng AI đọc ảnh vừa dán...' : '✅ Đã nhận ảnh từ Clipboard'}
                  </div>
                  <div className="mt-0.5 text-[11px]">
                    Bạn có thể nhấn <b>Ctrl + V</b> tiếp để dán ảnh mới bất kỳ lúc nào.
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-2 text-xs text-indigo-800 font-semibold">
                ✂️ Cắt ảnh Zalo (<b>Win + Shift + S</b>) rồi nhấn <b>Ctrl + V</b> ở bất kỳ đâu trên trang này (hoặc kéo thả ảnh vào đây)
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={zaloText}
              onChange={(e) => setZaloText(e.target.value)}
              placeholder="Hoặc dán nhanh tin nhắn Zalo: vd @Nguyễn Đông-NN25 @Minhh Trườngg-NN05 liên hệ Kcs nhân Nhận nhóm hải giồng riềng"
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800"
            />
            <button
              type="button"
              onClick={handleParseText}
              className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Tách chữ
            </button>
          </div>

          {scanError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {scanError}
            </div>
          )}
          {statusMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              {statusMsg}
            </div>
          )}

          {draftGroups.length > 1 && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-black text-indigo-950">
                  🔎 Phát hiện {draftGroups.length} tin nhắn điều tàu riêng biệt trong ảnh:
                </span>
                <button
                  type="button"
                  onClick={handleSaveAllMultiGroups}
                  className="rounded-xl bg-indigo-700 px-3.5 py-1.5 text-[11px] font-black text-white hover:bg-indigo-800 cursor-pointer"
                >
                  ✅ Lưu Tất Cả {draftGroups.length} Nhóm &amp; Cập Nhật Bảng
                </button>
              </div>
              <ul className="space-y-1 text-indigo-900">
                {draftGroups.map((g, i) => (
                  <li key={i} className="rounded-lg bg-white px-2.5 py-1.5 border border-indigo-100">
                    <b>{g.vehicles.join(', ')}</b> → KCS: <b>{g.kcs || '-'}</b> · Nhóm:{' '}
                    <b>{g.customerGroup || '-'}</b>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Form xác nhận trước khi thêm vào theo dõi & bảng 6 cột */}
          <form onSubmit={handleConfirmAddOrders} className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Mã phương tiện (cách nhau dấu phẩy):
              </label>
              <input
                type="text"
                value={draftVehiclesText}
                onChange={(e) => setDraftVehiclesText(e.target.value)}
                placeholder="NN25, NN05"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold text-slate-900"
                required
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Ngày điều lệnh:</label>
              <input
                type="date"
                value={draftDispatchDate}
                onChange={(e) => setDraftDispatchDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold text-slate-900"
                required
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">KCS phụ trách:</label>
              <input
                type="text"
                value={draftKcs}
                onChange={(e) => setDraftKcs(e.target.value)}
                placeholder="NHÂN"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-semibold text-slate-900"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nhóm / Khách hàng nhận:</label>
              <input
                type="text"
                value={draftCustomer}
                onChange={(e) => setDraftCustomer(e.target.value)}
                placeholder="HẢI GIỒNG RIỀNG"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-semibold text-slate-900"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Xếp vào cột Bảng 5 Cột:</label>
              <select
                value={draftTargetCol}
                onChange={(e) => setDraftTargetCol(e.target.value as VehicleColumnId)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold text-slate-800"
              >
                <option value="pt_nhan_lua_tuoi">PT Nhận Lúa Tươi</option>
                <option value="pt_nhan_lua_kho">PT Nhận Lúa Khô</option>
                <option value="pt_tang_bo">PT Tăng Bo</option>
                <option value="pt_trong">PT Trống</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Ghi chú thêm:</label>
              <input
                type="text"
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                placeholder="Ghi chú nếu có..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-slate-800"
              />
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={updateBoardChecked}
                  onChange={(e) => setUpdateBoardChecked(e.target.checked)}
                />
                <span>
                  Tự động chuyển tàu lên <b>Bảng 5 Cột</b> ngày đang xem
                </span>
              </label>
              <button
                type="submit"
                className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-black text-white shadow-sm hover:bg-emerald-700 cursor-pointer"
              >
                ✅ Lưu Lệnh Điều &amp; Cập Nhật Điều Phối
              </button>
            </div>
          </form>
        </div>

        {/* Khối 2: Nạp 2 file Lúa Tươi & Khô để kiểm tra phiếu */}
        <div className="lg:col-span-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div>
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
              🌾 Đối Chiếu 2 File Lúa Tươi &amp; Lúa Khô
            </h2>
            <p className="text-xs text-slate-500">
              Nạp 2 file nhập lúa mới nhất để phần mềm tự dò xem tàu đã điều có phiếu cân chưa.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <input
              ref={freshInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onUploadFreshFile(f);
                if (freshInputRef.current) freshInputRef.current.value = '';
              }}
              className="hidden"
            />
            <input
              ref={dryInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onUploadDryFile(f);
                if (dryInputRef.current) dryInputRef.current.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => freshInputRef.current?.click()}
              className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-left hover:bg-emerald-100 transition cursor-pointer"
            >
              <div className="text-xs font-black text-emerald-900">📤 Nạp File Lúa Tươi</div>
              <div className="mt-1 text-[11px] text-emerald-700">
                Đang có: <b>{freshSlipsCount}</b> phiếu
                {freshLatestDate ? ` · Mới nhất: ${freshLatestDate}` : ''}
              </div>
            </button>
            <button
              type="button"
              onClick={() => dryInputRef.current?.click()}
              className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-left hover:bg-amber-100 transition cursor-pointer"
            >
              <div className="text-xs font-black text-amber-900">📤 Nạp File Lúa Khô</div>
              <div className="mt-1 text-[11px] text-amber-700">
                Đang có: <b>{drySlipsCount}</b> phiếu
                {dryLatestDate ? ` · Mới nhất: ${dryLatestDate}` : ''}
              </div>
            </button>
          </div>

          <input
            ref={planInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onUploadPlanFile(f);
              if (planInputRef.current) planInputRef.current.value = '';
            }}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => planInputRef.current?.click()}
            className="w-full rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3 text-left hover:bg-indigo-100 transition cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-indigo-950">
                📅 Nạp File Kế Hoạch Nhận Hàng Hằng Ngày (Đối chiếu ngày mai)
              </span>
              <span className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-indigo-700 border border-indigo-200">
                {planDays.length > 0 ? `${planDays.length} ngày` : 'Chưa nạp'}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-indigo-700">
              {tomorrowCheck.hasTomorrowSheet
                ? `Đã có lịch ngày mai ${isoToDmy(tomorrowCheck.targetDateIso)} (${formatKgVN(tomorrowCheck.tomorrowTotalKg)} kg)`
                : planDays.length > 0
                  ? `Chưa thấy sheet ngày mai (${isoToDmy(tomorrowCheck.targetDateIso)}) trong file`
                  : 'Chiều tải file lên để đối chiếu các nhóm điều hôm nay với lịch ngày mai'}
            </div>
          </button>

          <div className="rounded-2xl bg-slate-50 p-3.5 space-y-2 text-xs">
            <div className="font-bold text-slate-700">Ngưỡng cảnh báo đỏ trễ phiếu cân:</div>
            <div className="flex gap-2">
              {[1, 2, 3].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onChangeThresholdDays(d)}
                  className={`flex-1 rounded-xl py-2 font-bold transition cursor-pointer ${
                    overdueThresholdDays === d
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  &gt;= {d} ngày
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center text-xs pt-1">
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-2.5">
              <div className="text-lg font-black text-rose-700">{overdueList.length}</div>
              <div className="text-[11px] font-bold text-rose-800">Quá hạn</div>
            </div>
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5">
              <div className="text-lg font-black text-amber-700">{pendingList.length}</div>
              <div className="text-[11px] font-bold text-amber-800">Đang đi</div>
            </div>
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2.5">
              <div className="text-lg font-black text-emerald-700">{matchedList.length}</div>
              <div className="text-[11px] font-bold text-emerald-800">Đã có phiếu</div>
            </div>
          </div>
        </div>
      </div>

      {/* Đối chiếu lệnh điều hôm nay với Lịch nhận hàng ngày mai */}
      {planDays.length > 0 && tomorrowCheck.groups.length > 0 && (
        <div className="rounded-3xl border border-indigo-200 bg-indigo-50/40 p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black uppercase tracking-wider text-indigo-950">
                📅 Đối Chiếu Điều PT Hôm Nay ({isoToDmy(activeDateIso)}) Với Lịch Ngày Mai ({isoToDmy(tomorrowCheck.targetDateIso)})
              </h3>
              <p className="text-xs text-indigo-800">
                Nếu nhóm đã điều hôm nay chưa thấy trong lịch ngày mai, bạn có thể dời sang ngày tiếp theo nữa hoặc cập nhật &amp; xếp PT luôn cho ngày mai.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {tomorrowCheck.groups.map((grp) => (
              <div
                key={grp.groupKey}
                className={`rounded-2xl border p-3.5 text-xs flex flex-wrap items-center justify-between gap-3 ${
                  grp.matchedInTomorrow
                    ? 'border-emerald-200 bg-white'
                    : 'border-amber-300 bg-amber-50/70'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-black text-slate-900">{grp.customerGroup}</span>
                    <span className="rounded bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-900">
                      Tàu: {grp.vehicleCodes.join(', ')}
                    </span>
                    {grp.kcs && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                        KCS: {grp.kcs}
                      </span>
                    )}
                  </div>
                  {grp.matchedInTomorrow ? (
                    <div className="text-emerald-700 font-semibold">
                      ✅ Có trong lịch ngày mai ({isoToDmy(tomorrowCheck.targetDateIso)}):{' '}
                      {grp.tomorrowItems
                        .map((it) => `${it.variety} (${formatKgVN(it.quantityKg)} kg)`)
                        .join(' · ')}
                    </div>
                  ) : (
                    <div className="text-amber-900 font-semibold">
                      ⚠️ Nhóm này có điều PT hôm nay nhưng <b>không thấy có trong lịch nhận ngày {isoToDmy(tomorrowCheck.targetDateIso)}</b>. Bạn muốn xử lý thế nào?
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {grp.matchedInTomorrow ? (
                    <button
                      type="button"
                      onClick={() => {
                        void onApplyToTargetDate(
                          tomorrowCheck.targetDateIso,
                          grp.vehicleCodes,
                          grp.suggestedColumn,
                          grp.customerGroup,
                          grp.kcs
                        );
                        setStatusMsg(
                          `Đã xếp ${grp.vehicleCodes.join(', ')} sang cột ${
                            grp.suggestedColumn === 'pt_nhan_lua_tuoi'
                              ? 'Nhận Lúa Tươi'
                              : grp.suggestedColumn === 'pt_nhan_lua_kho'
                                ? 'Nhận Lúa Khô'
                                : 'PT Trống'
                          } ngày ${isoToDmy(tomorrowCheck.targetDateIso)}.`
                        );
                      }}
                      className="rounded-xl bg-emerald-600 px-3.5 py-2 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      🔄 Xếp PT ngày {isoToDmy(tomorrowCheck.targetDateIso)}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const nextDay = addDaysIso(grp.targetDateIso, 1);
                          const orderIds = new Set(grp.orders.map((o) => o.id));
                          onPersistOrders(
                            orders.map((o) =>
                              orderIds.has(o.id) ? { ...o, targetDateIso: nextDay } : o
                            )
                          );
                          setStatusMsg(
                            `Đã chuyển nhóm ${grp.customerGroup} (${grp.vehicleCodes.join(', ')}) sang chờ ngày ${isoToDmy(nextDay)}.`
                          );
                        }}
                        className="rounded-xl border border-amber-400 bg-white px-3 py-2 text-[11px] font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                      >
                        📅 Chờ ngày tiếp theo ({isoToDmy(addDaysIso(grp.targetDateIso, 1))})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void onApplyToTargetDate(
                            tomorrowCheck.targetDateIso,
                            grp.vehicleCodes,
                            'pt_nhan_lua_tuoi',
                            grp.customerGroup,
                            grp.kcs
                          );
                          setStatusMsg(
                            `Đã cập nhật ${grp.customerGroup} (${grp.vehicleCodes.join(', ')}) vào Nhận Lúa Tươi ngày ${isoToDmy(tomorrowCheck.targetDateIso)}.`
                          );
                        }}
                        className="rounded-xl bg-emerald-600 px-3 py-2 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                      >
                        ✅ Xếp Nhận Lúa Tươi ({isoToDmy(tomorrowCheck.targetDateIso)})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void onApplyToTargetDate(
                            tomorrowCheck.targetDateIso,
                            grp.vehicleCodes,
                            'pt_nhan_lua_kho',
                            grp.customerGroup,
                            grp.kcs
                          );
                          setStatusMsg(
                            `Đã cập nhật ${grp.customerGroup} (${grp.vehicleCodes.join(', ')}) vào Nhận Lúa Khô ngày ${isoToDmy(tomorrowCheck.targetDateIso)}.`
                          );
                        }}
                        className="rounded-xl bg-orange-600 px-3 py-2 text-[11px] font-bold text-white hover:bg-orange-700 cursor-pointer"
                      >
                        ✅ Xếp Nhận Lúa Khô ({isoToDmy(tomorrowCheck.targetDateIso)})
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Khối 3: Bảng theo dõi tất cả lệnh điều */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 bg-slate-50 px-5 py-3 flex items-center justify-between gap-2">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
            📋 Danh Sách Theo Dõi Phương Tiện Đã Điều ({matchResults.length})
          </h3>
          {orders.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (confirm('Xóa toàn bộ danh sách theo dõi lệnh điều?')) onPersistOrders([]);
              }}
              className="rounded-lg border border-rose-200 bg-white px-3 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
            >
              Xóa tất cả
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-700 font-bold">
                <th className="px-4 py-2.5">Phương Tiện</th>
                <th className="px-3 py-2.5">Ngày Điều</th>
                <th className="px-3 py-2.5">KCS</th>
                <th className="px-3 py-2.5">Nhóm / Khách Hàng</th>
                <th className="px-3 py-2.5">Trạng Thái Phiếu Cân</th>
                <th className="px-3 py-2.5">Chi Tiết Phiếu Đã Nhập</th>
                <th className="px-3 py-2.5 text-right">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {matchResults.map((m) => (
                <tr
                  key={m.order.id}
                  className={
                    m.status === 'overdue'
                      ? 'bg-rose-50/50'
                      : m.status === 'matched'
                        ? 'bg-emerald-50/20'
                        : 'hover:bg-slate-50'
                  }
                >
                  <td className="px-4 py-2.5 font-black text-slate-900">{m.order.vehicleCode}</td>
                  <td className="px-3 py-2.5 font-mono">{isoToDmy(m.order.dispatchDateIso)}</td>
                  <td className="px-3 py-2.5 font-semibold text-slate-700">
                    {m.order.kcs || '-'}
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-slate-800">
                    {m.order.customerGroup || '-'}
                  </td>
                  <td className="px-3 py-2.5">
                    {m.status === 'overdue' && (
                      <span className="rounded-full bg-rose-100 border border-rose-300 px-2.5 py-0.5 text-[11px] font-black text-rose-800">
                        🚨 Quá {m.daysElapsed} ngày chưa có phiếu
                      </span>
                    )}
                    {m.status === 'pending' && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                        ⏳ Đang đi ({m.daysElapsed} ngày)
                      </span>
                    )}
                    {m.status === 'matched' && (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                        ✅ Đã có phiếu ({m.firstMatchDateDmy})
                      </span>
                    )}
                    {m.status === 'manual_done' && (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                        ✔️ Đã chốt tay
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-slate-700">
                    {m.matchedSlips.length > 0 ? (
                      <span>
                        <b>{formatKgVN(m.totalMatchedKg)} kg</b> ({m.matchedSlips.length} phiếu ·{' '}
                        {m.matchedSlips[0].nhaCungCap})
                      </span>
                    ) : (
                      <span className="text-slate-400">Chưa thấy trong File Lúa</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onPersistOrders(
                          orders.map((o) =>
                            o.id === m.order.id ? { ...o, manualDone: !o.manualDone } : o
                          )
                        )
                      }
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      {m.order.manualDone ? 'Mở lại' : 'Đã xong'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onPersistOrders(orders.filter((o) => o.id !== m.order.id))
                      }
                      className="rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      Xóa
                    </button>
                  </td>
                </tr>
              ))}
              {matchResults.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    Chưa có lệnh điều nào. Dán ảnh Zalo hoặc nhập tàu ở khung trên để bắt đầu theo dõi.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <DispatchImagesModal
        isOpen={showImagesModal}
        onClose={() => setShowImagesModal(false)}
        images={dispatchImages}
        defaultDateIso={activeDateIso}
        onDeleteImage={onDeleteDispatchImage}
      />
    </div>
  );
}
