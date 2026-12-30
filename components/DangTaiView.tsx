'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Image from 'next/image';
import { XeDangTai, DangTaiSummary, OcrBangDangTaiItem, OcrPhieuCanResult } from '@/lib/dang-tai/types';
import {
  formatPlateDisplay,
  normalizePlate,
  isValidPlateFormat,
  normalizeEstimatedWeight,
  arePlatesMatching,
} from '@/lib/dang-tai/plate';
import DriverCombobox from '@/components/DriverCombobox';
import CustomerCombobox from '@/components/CustomerCombobox';
import DangTaiDateNavigator from '@/components/DangTaiDateNavigator';
import DangTaiMonthCalendarModal from '@/components/DangTaiMonthCalendarModal';
import DangTaiDispatchView from '@/components/DangTaiDispatchView';
import ContractScheduleView from '@/components/ContractScheduleView';
import DriverSlipScanModal from '@/components/DriverSlipScanModal';
import PasteSlipClassifierModal, { PastedSlipCategory } from '@/components/PasteSlipClassifierModal';
import { normalizeCustomerName, CustomerAlias, MasterCustomer } from '@/lib/dang-tai/customers';
import {
  compressImageForOcr,
  extractImageFilesFromClipboard,
  filterImageFiles,
} from '@/lib/dang-tai/compressImage';
import { copyRichZaloToClipboard } from '@/lib/clipboard/richZaloCopy';
import { formatDangTaiZaloHtml } from '@/lib/clipboard/zaloReportHtml';
import { processWeighingSlip, SuggestedTruckMatch } from '@/lib/dang-tai/orderValidator';
import {
  formatGioDangTaiDisplay,
  formatShortDateVi,
  isMorningShiftRegistration,
  isOvernightRegistration,
  shiftIsoDate,
} from '@/lib/dang-tai/registrationTime';

function getTodayString(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatDateVN(dateStr: string): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return dateStr;
}

function getCurrentTimeString(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

interface ScanResultItem {
  fileName: string;
  success: boolean;
  matched?: boolean;
  isValidOrder?: boolean;
  warningMessage?: string;
  error?: string;
  phieu?: OcrPhieuCanResult;
  updatedXe?: XeDangTai;
  suggestedMatches?: SuggestedTruckMatch[];
  slipImageDataUrl?: string;
}

export default function DangTaiView() {
  const [selectedDate, setSelectedDate] = useState<string>(getTodayString);
  const [showCalendarModal, setShowCalendarModal] = useState<boolean>(false);
  const [activeSubTab, setActiveSubTab] = useState<'list' | 'dispatch' | 'contracts'>('list');
  const [allowHistoryEdit, setAllowHistoryEdit] = useState<boolean>(false);
  const [prevSelectedDate, setPrevSelectedDate] = useState<string>(selectedDate);
  if (prevSelectedDate !== selectedDate) {
    setPrevSelectedDate(selectedDate);
    setAllowHistoryEdit(false);
  }
  const isHistoricalDate = selectedDate !== getTodayString();
  const isReadOnly = isHistoricalDate && !allowHistoryEdit;
  const [items, setItems] = useState<XeDangTai[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'cho_can' | 'da_can' | 'sai_stt'>('all');

  // Quản lý Modal
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [showBulkModal, setShowBulkModal] = useState<boolean>(false);
  const [showGalleryModal, setShowGalleryModal] = useState<boolean>(false);
  const [editingTruck, setEditingTruck] = useState<XeDangTai | null>(null);
  const [viewingImage, setViewingImage] = useState<string | null>(null);
  const [viewingImageRotation, setViewingImageRotation] = useState<number>(0);
  const [viewingImageZoom, setViewingImageZoom] = useState<number>(1);

  // Danh sách 7 ngày gần nhất để chuyển nhanh
  const pastDays = useMemo(() => {
    const dates = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const iso = `${yyyy}-${mm}-${dd}`;
      let label = `${dd}/${mm}`;
      if (i === 0) label = 'Hôm nay';
      else if (i === 1) label = 'Hôm qua';
      dates.push({ iso, label, displayDate: `${dd}/${mm}/${yyyy}` });
    }
    return dates;
  }, []);

  // Danh sách xe có ảnh phiếu cân
  const itemsWithImage = useMemo(() => {
    return items.filter((x) => Boolean(x.anhPhieuCan));
  }, [items]);

  // Form đăng tài xe
  const [formBienSo, setFormBienSo] = useState<string>('');
  const [formNhaCungCap, setFormNhaCungCap] = useState<string>('');
  const [formLoaiLua, setFormLoaiLua] = useState<string>('5451');
  const [formSoLuong, setFormSoLuong] = useState<string>('');
  const [formTenTaiXe, setFormTenTaiXe] = useState<string>('');
  const [formSdtTaiXe, setFormSdtTaiXe] = useState<string>('');
  const [formGioDangTai, setFormGioDangTai] = useState<string>(getCurrentTimeString);
  const [formDangTaiDemQua, setFormDangTaiDemQua] = useState<boolean>(false);
  const [formNgayCan, setFormNgayCan] = useState<string>('');
  const [formGioCan, setFormGioCan] = useState<string>('');
  const [formGhiChu, setFormGhiChu] = useState<string>('');
  const [formStt, setFormStt] = useState<number>(1);
  const [formDaChapNhanHopLe, setFormDaChapNhanHopLe] = useState<boolean>(false);

  // Form thêm nhanh hàng loạt
  const [bulkText, setBulkText] = useState<string>('');

  // Trạng thái Quét Phiếu AI
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [scanResults, setScanResults] = useState<ScanResultItem[]>([]);
  const [showScanResultModal, setShowScanResultModal] = useState<boolean>(false);
  const [manualMatchSelection, setManualMatchSelection] = useState<Record<number, string>>({});
  const [manualMatchFixPlate, setManualMatchFixPlate] = useState<boolean>(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Trạng thái Quét Sổ Đăng Tài Viết Tay
  const [isScanningLog, setIsScanningLog] = useState<boolean>(false);
  const [logPreviewItems, setLogPreviewItems] = useState<OcrBangDangTaiItem[]>([]);
  const [logPreviewImage, setLogPreviewImage] = useState<string | null>(null);
  const [showLogPreviewModal, setShowLogPreviewModal] = useState<boolean>(false);
  const [logImageZoom, setLogImageZoom] = useState<number>(1);
  const [logImageRotation, setLogImageRotation] = useState<number>(0);
  const logFileInputRef = useRef<HTMLInputElement>(null);

  // Trạng thái Quét Phiếu Thông Tin Giao / Nhận Hàng Hóa (Tài xế, SĐT, đăng tài)
  const [showDriverSlipModal, setShowDriverSlipModal] = useState<boolean>(false);
  const [driverSlipInitialFiles, setDriverSlipInitialFiles] = useState<File[] | null>(null);
  const [isActionBarDragOver, setIsActionBarDragOver] = useState<boolean>(false);
  const clearDriverSlipInitialFiles = useCallback(() => setDriverSlipInitialFiles(null), []);

  // Trạng thái Dán Ảnh Trực Tiếp (Ctrl+V) -> Hỏi người dùng chọn loại phiếu
  const [showPasteClassifier, setShowPasteClassifier] = useState<boolean>(false);
  const [pastedPendingFiles, setPastedPendingFiles] = useState<File[]>([]);
  const [isClassifyingPaste, setIsClassifyingPaste] = useState<boolean>(false);
  const [pasteProcessingLabel, setPasteProcessingLabel] = useState<string>('');

  // Báo cáo Zalo Nhanh (Trọn Vẹn 24H, Trưa 11h30 & Chiều 17h00)
  const [showZaloReportModal, setShowZaloReportModal] = useState<boolean>(false);
  const [zaloReportShift, setZaloReportShift] = useState<'24h' | 'trua' | 'chieu'>('24h');
  const [zaloReportOnlyMorning, setZaloReportOnlyMorning] = useState<boolean>(false);
  const [zaloReportText, setZaloReportText] = useState<string>('');

  // Đảo vị trí hàng xe trên bảng (STT gốc giữ nguyên)
  const [reorderingTruck, setReorderingTruck] = useState<XeDangTai | null>(null);
  const [targetRowInput, setTargetRowInput] = useState<number>(1);

  // Quản lý Sửa & Ghép tên Nhà Cung Cấp
  const [showSupplierModal, setShowSupplierModal] = useState<boolean>(false);
  const [supplierModalTruck, setSupplierModalTruck] = useState<XeDangTai | null>(null);
  const [supplierModalCurrentName, setSupplierModalCurrentName] = useState<string>('');
  const [supplierModalNewName, setSupplierModalNewName] = useState<string>('');
  const [supplierModalApplyAll, setSupplierModalApplyAll] = useState<boolean>(true);
  const [supplierModalSaveAsAlias, setSupplierModalSaveAsAlias] = useState<boolean>(true);

  // Ghép hàng loạt danh sách NCC trong ngày
  const [showBulkSupplierMergeModal, setShowBulkSupplierMergeModal] = useState<boolean>(false);
  const [mergeSourceSupplier, setMergeSourceSupplier] = useState<string>('');
  const [mergeTargetSupplier, setMergeTargetSupplier] = useState<string>('');
  const [bulkMergeSaveAsAlias, setBulkMergeSaveAsAlias] = useState<boolean>(true);

  // Danh mục CSDL mở rộng: Aliases (A KHU B -> A KHU E) và Custom Customers
  const [customerAliases, setCustomerAliases] = useState<CustomerAlias[]>([]);
  const [customCustomers, setCustomCustomers] = useState<MasterCustomer[]>([]);

  // Chỉnh sửa nhanh ghi chú (Đưa về ghi chú bình thường)
  const [quickNoteTruck, setQuickNoteTruck] = useState<XeDangTai | null>(null);
  const [quickNoteText, setQuickNoteText] = useState<string>('');
  const [quickNoteRemoveWarning, setQuickNoteRemoveWarning] = useState<boolean>(true);

  // Thông báo toast
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'warning' | 'error' } | null>(null);

  const showToast = (text: string, type: 'success' | 'warning' | 'error' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 5000);
  };

  // Tải dữ liệu từ API
  const loadData = async (date: string) => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/dang-tai?date=${encodeURIComponent(date)}`);
      if (!res.ok) throw new Error('Không thể tải dữ liệu');
      const data = await res.json();
      if (data.items) {
        setItems(data.items);
      }
    } catch (err) {
      console.error(err);
      showToast('Lỗi tải danh sách xe đăng tài', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void loadData(selectedDate);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedDate]);

  // Tải danh mục ánh xạ bí danh (vd: A KHU B -> A KHU E) từ CSDL
  useEffect(() => {
    fetch('/api/dang-tai/customers')
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => {
        if (data.aliases && Array.isArray(data.aliases)) {
          setCustomerAliases(data.aliases);
        }
        if (data.customCustomers && Array.isArray(data.customCustomers)) {
          setCustomCustomers(data.customCustomers);
        }
      })
      .catch(() => {});
  }, []);

  // Thống kê tổng hợp
  const summary: DangTaiSummary = useMemo(() => {
    const tongXe = items.length;
    const daCanXe = items.filter((x) => x.trangThai === 'da_can' || x.trangThai === 'sai_stt');
    const daCan = daCanXe.length;
    const choCan = items.filter((x) => x.trangThai === 'cho_can').length;
    const saiStt = items.filter(
      (x) => (x.trangThai === 'sai_stt' || x.canHopLeSTT === false) && !x.daChapNhanHopLe
    ).length;

    const tongKgUocTinh = items.reduce((sum, x) => sum + (x.soLuongUocTinh || 0), 0);
    const tongKgThucTe = daCanXe.reduce((sum, x) => sum + (x.tlHangKg || 0), 0);
    const tongChenhLechKg = tongKgThucTe - daCanXe.reduce((sum, x) => sum + (x.soLuongUocTinh || 0), 0);

    return {
      ngay: selectedDate,
      tongXe,
      daCan,
      choCan,
      saiStt,
      tongKgUocTinh,
      tongKgThucTe,
      tongChenhLechKg,
    };
  }, [items, selectedDate]);

  // Lọc và tìm kiếm danh sách
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      // Bộ lọc trạng thái
      if (statusFilter === 'cho_can' && item.trangThai !== 'cho_can') return false;
      if (statusFilter === 'da_can' && item.trangThai !== 'da_can' && item.trangThai !== 'sai_stt') return false;
      if (
        statusFilter === 'sai_stt' &&
        ((item.trangThai !== 'sai_stt' && item.canHopLeSTT !== false) || item.daChapNhanHopLe)
      ) {
        return false;
      }

      // Bộ lọc tìm kiếm
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const qPlate = normalizePlate(q);
        const matchPlate = normalizePlate(item.bienSoXe).includes(qPlate);
        const matchDriver = (item.tenTaiXe || '').toLowerCase().includes(q);
        const matchPhone = (item.sdtTaiXe || '').includes(q);
        const matchRice = (item.loaiLua || '').toLowerCase().includes(q);
        const matchTicket = (item.soPhieuCan || '').toLowerCase().includes(q);
        if (!matchPlate && !matchDriver && !matchPhone && !matchRice && !matchTicket) {
          return false;
        }
      }

      return true;
    });
  }, [items, statusFilter, searchQuery]);

  // Mở modal thêm xe mới
  const handleOpenAddModal = () => {
    const nextStt = items.length > 0 ? Math.max(...items.map((x) => x.stt || 0)) + 1 : 1;
    setFormStt(nextStt);
    setFormBienSo('');
    setFormNhaCungCap('');
    setFormLoaiLua('5451');
    setFormSoLuong('');
    setFormTenTaiXe('');
    setFormSdtTaiXe('');
    setFormGioDangTai(getCurrentTimeString());
    setFormDangTaiDemQua(false);
    setFormNgayCan('');
    setFormGioCan('');
    setFormGhiChu('');
    setFormDaChapNhanHopLe(false);
    setEditingTruck(null);
    setShowAddModal(true);
  };

  // Mở modal chỉnh sửa xe
  const handleOpenEditModal = (truck: XeDangTai) => {
    setEditingTruck(truck);
    setFormStt(truck.stt);
    setFormBienSo(truck.bienSoXe);
    setFormNhaCungCap(truck.nhaCungCap || truck.khachHangCan || '');
    setFormLoaiLua(truck.loaiLua || '5451');
    setFormSoLuong(truck.soLuongUocTinh ? String(truck.soLuongUocTinh) : '');
    setFormTenTaiXe(truck.tenTaiXe || '');
    setFormSdtTaiXe(truck.sdtTaiXe || '');
    setFormGioDangTai(truck.gioDangTai || getCurrentTimeString());
    setFormDangTaiDemQua(isOvernightRegistration(truck, selectedDate));
    setFormNgayCan(
      truck.ngayCan || (truck.ngayGioCan && truck.ngayGioCan.includes(' ') ? truck.ngayGioCan.split(' ')[0] : '')
    );
    setFormGioCan(
      truck.gioCan || (truck.ngayGioCan && truck.ngayGioCan.includes(' ') ? truck.ngayGioCan.split(' ')[1] : '')
    );
    setFormGhiChu(truck.ghiChu || '');
    setFormDaChapNhanHopLe(!!truck.daChapNhanHopLe);
    setShowAddModal(true);
  };

  // Xác nhận chấp nhận trường hợp cân hợp lệ (bỏ cảnh báo đỏ lệch STT)
  const handleAcceptValidOrder = async (truckId: string, accept: boolean = true) => {
    const updatedList = items.map((x) => {
      if (x.id !== truckId) return x;
      if (accept) {
        return {
          ...x,
          trangThai: 'da_can' as const,
          canHopLeSTT: true,
          daChapNhanHopLe: true,
          updatedAt: new Date().toISOString(),
        };
      } else {
        return {
          ...x,
          trangThai: 'sai_stt' as const,
          canHopLeSTT: false,
          daChapNhanHopLe: false,
          canhBaoSTT:
            x.canhBaoSTT ||
            `⚠️ CẢNH BÁO CÂN CHƯA HỢP LỆ: Xe ${x.bienSoXe} (STT ${x.stt}) cân chưa đúng thứ tự STT!`,
          updatedAt: new Date().toISOString(),
        };
      }
    });

    setItems(updatedList);

    try {
      await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: updatedList,
        }),
      });
      showToast(
        accept
          ? '✅ Đã chấp nhận hợp lệ! Ghi chú và trạng thái đã trở về bình thường.'
          : 'Đã hoàn tác lại trạng thái cảnh báo lệch STT.'
      );
    } catch {
      showToast('Lỗi cập nhật máy chủ', 'error');
    }
  };

  // Lưu thay đổi điều phối xe & ghe tăng bo từ sub-tab Điều Phối
  const handleSaveDispatchItems = async (nextItems: XeDangTai[], successMessage?: string) => {
    const prevItems = items;
    setItems(nextItems);
    try {
      const res = await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: nextItems,
        }),
      });
      if (!res.ok) throw new Error('Lỗi lưu điều phối');
      if (successMessage) {
        showToast(successMessage);
      }
    } catch {
      setItems(prevItems);
      showToast('Lỗi lưu thông tin điều phối lên máy chủ', 'error');
    }
  };

  // Chấp nhận toàn bộ các xe đang bị cảnh báo lệch STT
  const handleAcceptAllValidOrders = async () => {
    const updatedList = items.map((x) => {
      const isSai = (x.trangThai === 'sai_stt' || x.canHopLeSTT === false) && !x.daChapNhanHopLe;
      if (isSai) {
        return {
          ...x,
          trangThai: 'da_can' as const,
          canHopLeSTT: true,
          daChapNhanHopLe: true,
          updatedAt: new Date().toISOString(),
        };
      }
      return x;
    });

    setItems(updatedList);

    try {
      await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: updatedList,
        }),
      });
      showToast('✅ Đã chấp nhận hợp lệ toàn bộ các xe! Ghi chú đã trở về bình thường.');
    } catch {
      showToast('Lỗi cập nhật máy chủ', 'error');
    }
  };

  // Mở hộp thoại sửa nhanh ghi chú (Đưa về ghi chú bình thường)
  const handleOpenQuickNote = (truck: XeDangTai) => {
    setQuickNoteTruck(truck);
    setQuickNoteText(truck.ghiChu || '');
    setQuickNoteRemoveWarning(true);
  };

  // Lưu nhanh ghi chú
  const handleSaveQuickNote = async () => {
    if (!quickNoteTruck) return;

    const updatedList = items.map((x) => {
      if (x.id !== quickNoteTruck.id) return x;
      const updated: XeDangTai = {
        ...x,
        ghiChu: quickNoteText.trim() || undefined,
        updatedAt: new Date().toISOString(),
      };
      if (quickNoteRemoveWarning && (x.trangThai === 'sai_stt' || x.canHopLeSTT === false)) {
        updated.trangThai = 'da_can';
        updated.canHopLeSTT = true;
        updated.daChapNhanHopLe = true;
        updated.canhBaoSTT = undefined;
      }
      return updated;
    });

    setItems(updatedList);
    setQuickNoteTruck(null);

    try {
      await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: updatedList,
        }),
      });
      showToast('✅ Đã cập nhật ghi chú và đưa về trạng thái bình thường!');
    } catch {
      showToast('Lỗi lưu ghi chú lên máy chủ', 'error');
    }
  };

  // Danh sách các Nhà Cung Cấp duy nhất trong ngày kèm số lượng xe
  const uniqueSuppliersWithCount = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) {
      const name = (item.nhaCungCap || item.khachHangCan || '').trim();
      if (name) {
        counts[name] = (counts[name] || 0) + 1;
      }
    }
    return Object.entries(counts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [items]);

  // Mở modal sửa & ghép tên Nhà Cung Cấp cho 1 xe
  const handleOpenSupplierModal = (truck: XeDangTai) => {
    const currentName = (truck.nhaCungCap || truck.khachHangCan || '').trim();
    setSupplierModalTruck(truck);
    setSupplierModalCurrentName(currentName);
    setSupplierModalNewName(currentName);
    setSupplierModalApplyAll(!!currentName);
    setSupplierModalSaveAsAlias(true);
    setShowSupplierModal(true);
  };

  // Lưu sửa/ghép tên Nhà Cung Cấp cho xe hoặc toàn bộ xe có tên cũ
  const handleSaveSupplierModal = async () => {
    if (!supplierModalTruck) return;
    const rawNewName = supplierModalNewName.trim();
    const trimmedNewName = rawNewName ? normalizeCustomerName(rawNewName) : '';
    const oldName = supplierModalCurrentName.trim();

    let updatedList: XeDangTai[];
    let affectedCount = 1;

    if (supplierModalApplyAll && oldName) {
      // Ghép / Đổi cho TẤT CẢ các xe có cùng tên cũ
      affectedCount = items.filter(
        (x) => (x.nhaCungCap || x.khachHangCan || '').trim().toUpperCase() === oldName.toUpperCase()
      ).length;

      updatedList = items.map((x) => {
        const xName = (x.nhaCungCap || x.khachHangCan || '').trim();
        if (xName.toUpperCase() === oldName.toUpperCase()) {
          return {
            ...x,
            nhaCungCap: trimmedNewName || undefined,
            khachHangCan: trimmedNewName || undefined,
            updatedAt: new Date().toISOString(),
          };
        }
        return x;
      });
    } else {
      // Chỉ áp dụng cho riêng xe này
      updatedList = items.map((x) => {
        if (x.id === supplierModalTruck.id) {
          return {
            ...x,
            nhaCungCap: trimmedNewName || undefined,
            khachHangCan: trimmedNewName || undefined,
            updatedAt: new Date().toISOString(),
          };
        }
        return x;
      });
    }

    setItems(updatedList);
    setShowSupplierModal(false);

    // Tự động lưu quy tắc ánh xạ vào CSDL nếu người dùng chọn (vd: A KHU B -> A KHU E)
    if (
      supplierModalSaveAsAlias &&
      oldName &&
      trimmedNewName &&
      oldName.toUpperCase() !== trimmedNewName.toUpperCase()
    ) {
      fetch('/api/dang-tai/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_alias',
          alias: oldName,
          targetName: trimmedNewName,
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((d) => {
          if (d?.aliases) setCustomerAliases(d.aliases);
        })
        .catch(() => {});
    }

    try {
      await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: updatedList,
        }),
      });
      showToast(
        supplierModalApplyAll && oldName
          ? `✅ Đã ghép tên "${oldName}" ➔ "${trimmedNewName || 'Trống'}" cho toàn bộ ${affectedCount} xe!`
          : `✅ Đã sửa Nhà Cung Cấp cho xe ${supplierModalTruck.bienSoXe} thành "${trimmedNewName || 'Trống'}"!`
      );
    } catch {
      showToast('Lỗi lưu Nhà Cung Cấp lên máy chủ', 'error');
    }
  };

  // Ghép hàng loạt giữa 2 Nhà Cung Cấp trong ngày
  const handleExecuteBulkSupplierMerge = async () => {
    if (!mergeSourceSupplier.trim() || !mergeTargetSupplier.trim()) {
      showToast('Vui lòng chọn cả NCC cần ghép và NCC đích', 'warning');
      return;
    }
    const sourceTrimmed = mergeSourceSupplier.trim();
    const targetTrimmed = normalizeCustomerName(mergeTargetSupplier.trim());

    if (sourceTrimmed.toUpperCase() === targetTrimmed.toUpperCase()) {
      showToast('NCC nguồn và NCC đích giống nhau', 'warning');
      return;
    }

    const affectedCount = items.filter(
      (x) => (x.nhaCungCap || x.khachHangCan || '').trim().toUpperCase() === sourceTrimmed.toUpperCase()
    ).length;

    const updatedList = items.map((x) => {
      const xName = (x.nhaCungCap || x.khachHangCan || '').trim();
      if (xName.toUpperCase() === sourceTrimmed.toUpperCase()) {
        return {
          ...x,
          nhaCungCap: targetTrimmed,
          khachHangCan: targetTrimmed,
          updatedAt: new Date().toISOString(),
        };
      }
      return x;
    });

    setItems(updatedList);
    setShowBulkSupplierMergeModal(false);

    // Tự động lưu quy tắc vào CSDL nếu người dùng chọn
    if (
      bulkMergeSaveAsAlias &&
      sourceTrimmed &&
      targetTrimmed &&
      sourceTrimmed.toUpperCase() !== targetTrimmed.toUpperCase()
    ) {
      fetch('/api/dang-tai/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_alias',
          alias: sourceTrimmed,
          targetName: targetTrimmed,
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((d) => {
          if (d?.aliases) setCustomerAliases(d.aliases);
        })
        .catch(() => {});
    }

    try {
      await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: updatedList,
        }),
      });
      showToast(`✅ Đã ghép thành công ${affectedCount} xe từ "${sourceTrimmed}" sang "${targetTrimmed}"!`);
    } catch {
      showToast('Lỗi lưu ghép NCC lên máy chủ', 'error');
    }
  };

  // Lưu thông tin xe (thêm mới hoặc sửa)
  const handleSaveTruck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formBienSo.trim()) {
      showToast('Vui lòng nhập biển số xe', 'error');
      return;
    }

    const cleanPlate = formatPlateDisplay(formBienSo);
    const uocTinhKg = parseInt(formSoLuong.replace(/[^0-9]/g, ''), 10) || 0;

    let updatedList: XeDangTai[] = [];

    if (editingTruck) {
      // Cập nhật
      const chenhLech =
        editingTruck.tlHangKg !== undefined ? editingTruck.tlHangKg - uocTinhKg : editingTruck.chenhLechKg;

      let updatedNgayGio = editingTruck.ngayGioCan;
      if (formNgayCan.trim() && formGioCan.trim()) {
        updatedNgayGio = `${formNgayCan.trim()} ${formGioCan.trim()}`;
      } else if (formGioCan.trim()) {
        updatedNgayGio = formGioCan.trim();
      }

      const cleanNCC = formNhaCungCap.trim() ? normalizeCustomerName(formNhaCungCap) : undefined;
      const effectiveNgayDangTai = formDangTaiDemQua
        ? shiftIsoDate(selectedDate, -1) || selectedDate
        : selectedDate;

      const updated: XeDangTai = {
        ...editingTruck,
        stt: formStt,
        bienSoXe: cleanPlate,
        nhaCungCap: cleanNCC,
        khachHangCan: cleanNCC,
        loaiLua: formLoaiLua.trim() || '5451',
        soLuongUocTinh: uocTinhKg,
        tenTaiXe: formTenTaiXe.trim() || undefined,
        sdtTaiXe: formSdtTaiXe.trim() || undefined,
        ngayDangTai: effectiveNgayDangTai,
        gioDangTai: formGioDangTai || getCurrentTimeString(),
        dangTaiDemQua: formDangTaiDemQua ? true : undefined,
        ngayCan: formNgayCan.trim() || undefined,
        gioCan: formGioCan.trim() || undefined,
        ngayGioCan: updatedNgayGio,
        ghiChu: formGhiChu.trim() || undefined,
        chenhLechKg: chenhLech,
        daChapNhanHopLe: formDaChapNhanHopLe,
        trangThai: formDaChapNhanHopLe ? 'da_can' : editingTruck.trangThai,
        canHopLeSTT: formDaChapNhanHopLe ? true : editingTruck.canHopLeSTT,
        canhBaoSTT: formDaChapNhanHopLe ? undefined : editingTruck.canhBaoSTT,
        updatedAt: new Date().toISOString(),
      };
      updatedList = items.map((x) => (x.id === editingTruck.id ? updated : x));
    } else {
      // Thêm mới
      const cleanNCC = formNhaCungCap.trim() ? normalizeCustomerName(formNhaCungCap) : undefined;
      const effectiveNgayDangTai = formDangTaiDemQua
        ? shiftIsoDate(selectedDate, -1) || selectedDate
        : selectedDate;

      const newTruck: XeDangTai = {
        id: `truck_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        stt: formStt,
        ngayDangTai: effectiveNgayDangTai,
        gioDangTai: formGioDangTai || getCurrentTimeString(),
        ...(formDangTaiDemQua ? { dangTaiDemQua: true } : {}),
        bienSoXe: cleanPlate,
        nhaCungCap: cleanNCC,
        khachHangCan: cleanNCC,
        loaiLua: formLoaiLua.trim() || '5451',
        soLuongUocTinh: uocTinhKg,
        tenTaiXe: formTenTaiXe.trim() || undefined,
        sdtTaiXe: formSdtTaiXe.trim() || undefined,
        ngayCan: formNgayCan.trim() || undefined,
        gioCan: formGioCan.trim() || undefined,
        ghiChu: formGhiChu.trim() || undefined,
        trangThai: 'cho_can',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      updatedList = [...items, newTruck];
    }

    setItems(updatedList);
    setShowAddModal(false);

    try {
      await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: updatedList,
        }),
      });
      showToast(editingTruck ? 'Đã cập nhật thông tin xe' : 'Đã đăng tài xe mới thành công');
    } catch {
      showToast('Lỗi lưu dữ liệu máy chủ', 'error');
    }
  };

  // Di chuyển thứ tự hàng xe (đổi vị trí trên bảng nhưng giữ nguyên STT gốc)
  const handleMoveRow = async (truckId: string, direction: -1 | 1) => {
    const currentIndex = items.findIndex((x) => x.id === truckId);
    if (currentIndex === -1) return;
    const targetIndex = currentIndex + direction;
    if (targetIndex < 0 || targetIndex >= items.length) return;

    const newItems = [...items];
    const [movedItem] = newItems.splice(currentIndex, 1);
    newItems.splice(targetIndex, 0, movedItem);

    setItems(newItems);

    try {
      await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: newItems,
        }),
      });
      showToast(`Đã chuyển xe STT ${movedItem.stt} (${movedItem.bienSoXe}) sang hàng số ${targetIndex + 1}!`);
    } catch {
      showToast('Lỗi lưu thứ tự lên máy chủ', 'error');
    }
  };

  // Mở modal đổi vị trí bất kỳ
  const handleOpenReorderModal = (truck: XeDangTai) => {
    const currentIndex = items.findIndex((x) => x.id === truck.id);
    setReorderingTruck(truck);
    setTargetRowInput(currentIndex >= 0 ? currentIndex + 1 : 1);
  };

  // Xác nhận đổi vị trí hàng đến hàng số targetRowNumber
  const handleConfirmReorder = async (targetRowNumber: number) => {
    if (!reorderingTruck) return;
    const currentIndex = items.findIndex((x) => x.id === reorderingTruck.id);
    if (currentIndex === -1) return;
    const targetIndex = targetRowNumber - 1;
    if (targetIndex < 0 || targetIndex >= items.length) {
      showToast(`Vui lòng nhập vị trí hợp lệ từ 1 đến ${items.length}`, 'error');
      return;
    }

    if (targetIndex === currentIndex) {
      setReorderingTruck(null);
      return;
    }

    const newItems = [...items];
    const [movedItem] = newItems.splice(currentIndex, 1);
    newItems.splice(targetIndex, 0, movedItem);

    setItems(newItems);
    setReorderingTruck(null);

    try {
      await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: newItems,
        }),
      });
      showToast(`Đã chuyển xe STT ${movedItem.stt} (${movedItem.bienSoXe}) từ hàng ${currentIndex + 1} sang hàng ${targetRowNumber}!`);
    } catch {
      showToast('Lỗi lưu thứ tự lên máy chủ', 'error');
    }
  };

  // Xóa xe đăng tài
  const handleDeleteTruck = async (id: string, plate: string) => {
    if (!confirm(`Bạn có chắc chắn muốn xóa xe ${plate} khỏi danh sách đăng tài?`)) return;

    const updatedList = items.filter((x) => x.id !== id);
    setItems(updatedList);

    try {
      await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete_truck',
          date: selectedDate,
          id,
        }),
      });
      showToast(`Đã xóa xe ${plate}`);
    } catch {
      showToast('Lỗi khi xóa xe', 'error');
    }
  };

  // Thêm nhanh nhiều xe (từ text paste)
  const handleBulkAdd = async () => {
    if (!bulkText.trim()) return;

    const lines = bulkText.split('\n').filter((l) => l.trim().length > 0);
    let nextStt = items.length > 0 ? Math.max(...items.map((x) => x.stt || 0)) + 1 : 1;
    const newTrucks: XeDangTai[] = [];

    for (const line of lines) {
      // Phân tích dòng text
      // Ví dụ: "70H-03268 32 tấn 5451 Anh Lâm 0912345678"
      // hoặc "66C12345, 30000, OM18"
      const parts = line.split(/[\t,;|\s]+/).filter(Boolean);
      if (parts.length === 0) continue;

      let plate = parts[0];
      // Nếu phần tử đầu là số STT, thì plate là phần tử 2
      let lineStt = nextStt;
      if (/^\d+$/.test(parts[0]) && parts.length > 1) {
        lineStt = parseInt(parts[0], 10);
        plate = parts[1];
      }

      // Tìm loại lúa và số lượng
      let uocTinh = 30000;
      let loaiLua = '5451';
      let ten = '';
      let sdt = '';

      for (let i = 1; i < parts.length; i++) {
        const p = parts[i];
        // Tìm số lượng (tấn hoặc kg)
        if (p.toLowerCase().includes('tấn')) {
          const num = parseFloat(p.replace(/[^0-9.]/g, ''));
          if (!isNaN(num)) uocTinh = Math.round(num * 1000);
        } else if (/^\d{4,6}$/.test(p)) {
          uocTinh = parseInt(p, 10);
        } else if (/^(5451|OM18|OM5451|ST24|ST25|DT8|ĐÀI THƠM|IR50404|RV)/i.test(p)) {
          loaiLua = p.toUpperCase();
        } else if (/^(0[3|5|7|8|9][0-9]{8})$/.test(p)) {
          sdt = p;
        } else if (p.length > 1 && !ten) {
          ten = p;
        }
      }

      newTrucks.push({
        id: `truck_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        stt: lineStt,
        ngayDangTai: selectedDate,
        gioDangTai: getCurrentTimeString(),
        bienSoXe: formatPlateDisplay(plate),
        loaiLua,
        soLuongUocTinh: uocTinh,
        tenTaiXe: ten || undefined,
        sdtTaiXe: sdt || undefined,
        trangThai: 'cho_can',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      nextStt = Math.max(nextStt, lineStt) + 1;
    }

    if (newTrucks.length === 0) {
      showToast('Không tìm thấy thông tin xe hợp lệ', 'error');
      return;
    }

    const updatedList = [...items, ...newTrucks];
    setItems(updatedList);
    setShowBulkModal(false);
    setBulkText('');

    try {
      await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: updatedList,
        }),
      });
      showToast(`Đã thêm nhanh ${newTrucks.length} xe vào danh sách`);
    } catch {
      showToast('Lỗi lưu danh sách lên máy chủ', 'error');
    }
  };

  // Quét phiếu cân bằng AI (dùng chung cho cả chọn file và dán ảnh Ctrl+V)
  const scanWeighingFiles = async (rawFiles: File[]): Promise<boolean> => {
    if (rawFiles.length === 0) return false;

    setIsScanning(true);
    try {
      const formData = new FormData();
      formData.append('date', selectedDate);
      formData.append('currentItems', JSON.stringify(items));

      // Nén ảnh trên Client: Giảm từ 10MB xuống ~200KB, giúp upload cực nhanh và không bị timeout 504
      for (let i = 0; i < rawFiles.length; i++) {
        const file = rawFiles[i];
        const compressedBlob = await compressImageForOcr(file, 1280);
        formData.append('images', compressedBlob, file.name || `phieu-can-${i + 1}.jpg`);
      }

      const res = await fetch('/api/dang-tai/scan', {
        method: 'POST',
        body: formData,
      });

      const resText = await res.text();
      let data: { updatedList?: XeDangTai[]; results?: ScanResultItem[]; error?: string } | null = null;
      try {
        data = JSON.parse(resText) as { updatedList?: XeDangTai[]; results?: ScanResultItem[]; error?: string };
      } catch {
        if (res.status === 504) {
          throw new Error('Máy chủ bị Timeout 504 (quá thời gian xử lý Vercel). Hãy thử quét 1-2 phiếu một lần để nhanh hơn.');
        }
        throw new Error(`Lỗi máy chủ (${res.status}): ${resText.slice(0, 100)}`);
      }

      if (!res.ok) throw new Error(data?.error || 'Lỗi khi quét phiếu');

      if (data.updatedList) {
        setItems(data.updatedList);
      }
      if (data.results) {
        setScanResults(data.results);
        setManualMatchSelection({});
        setManualMatchFixPlate(true);
        setShowScanResultModal(true);
      }

      showToast(`Đã quét xong ${rawFiles.length} phiếu cân!`);
      return true;
    } catch (err: unknown) {
      console.error(err);
      showToast(err instanceof Error ? err.message : 'Lỗi khi quét phiếu cân', 'error');
      return false;
    } finally {
      setIsScanning(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFiles = e.target.files;
    if (!rawFiles || rawFiles.length === 0) return;
    await scanWeighingFiles(Array.from(rawFiles));
  };

  // Ghép tay phiếu cân vào một xe đã đăng tài (khi biển số gõ nhầm 1-2 ký tự như 0/8)
  const handleManualLinkSlipToTruck = async (scanIdx: number, truckId: string) => {
    const targetRes = scanResults[scanIdx];
    if (!targetRes?.phieu || !truckId) return;

    const processResult = processWeighingSlip(
      targetRes.phieu,
      items,
      targetRes.slipImageDataUrl,
      {
        customAliases: customerAliases,
        customCustomers: customCustomers,
        targetTruckId: truckId,
        updatePlateFromSlip: manualMatchFixPlate,
      }
    );

    if (!processResult.matched || !processResult.updatedXe) {
      showToast('Không tìm thấy xe đã chọn để ghép phiếu cân', 'error');
      return;
    }

    const updatedList = processResult.danhSachCapNhat;
    setItems(updatedList);
    setScanResults((prev) =>
      prev.map((s, i) =>
        i === scanIdx
          ? {
              ...s,
              matched: true,
              isValidOrder: processResult.isValidOrder,
              warningMessage: processResult.warningMessage,
              updatedXe: processResult.updatedXe,
              suggestedMatches: undefined,
            }
          : s
      )
    );

    try {
      await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: updatedList,
        }),
      });
      showToast(
        `✅ Đã ghép phiếu cân #${targetRes.phieu.soPhieu || '?'} vào xe STT ${processResult.updatedXe.stt} (${processResult.updatedXe.bienSoXe})`
      );
    } catch {
      showToast('Lỗi lưu dữ liệu ghép phiếu lên máy chủ', 'error');
    }
  };

  // Quét Sổ Đăng Tài Viết Tay Bằng AI (dùng chung cho cả chọn file và dán ảnh Ctrl+V)
  const scanLogFiles = async (rawFiles: File[]): Promise<boolean> => {
    if (rawFiles.length === 0) return false;

    setIsScanningLog(true);
    try {
      const scanOne = async (file: File) => {
        const compressedBlob = await compressImageForOcr(file, 1600);
        const formData = new FormData();
        formData.append('image', compressedBlob, file.name || `so-dang-tai-${Date.now()}.jpg`);

        const res = await fetch('/api/dang-tai/scan-log', {
          method: 'POST',
          body: formData,
        });

        const resText = await res.text();
        let data: { items?: OcrBangDangTaiItem[]; previewImage?: string | null; error?: string } | null = null;
        try {
          data = JSON.parse(resText) as { items?: OcrBangDangTaiItem[]; previewImage?: string | null; error?: string };
        } catch {
          if (res.status === 504) {
            throw new Error('Máy chủ bị Timeout 504 khi đọc sổ viết tay. Vui lòng chụp gần hơn và thử lại.');
          }
          throw new Error(`Lỗi máy chủ (${res.status}): ${resText.slice(0, 100)}`);
        }

        if (!res.ok) throw new Error(data?.error || 'Lỗi khi đọc ảnh sổ đăng tài');
        return data;
      };

      const outputs = await Promise.all(rawFiles.map(scanOne));
      const mergedItems = outputs.flatMap((d) => d.items || []);
      const firstPreview = outputs.find((d) => d.previewImage)?.previewImage || null;

      setLogPreviewItems(mergedItems);
      setLogPreviewImage(firstPreview);
      setLogImageZoom(1);
      setShowLogPreviewModal(true);

      showToast(`Đã nhận diện ${mergedItems.length} xe! Vui lòng đối chiếu với ảnh và xác nhận.`);
      return true;
    } catch (err: unknown) {
      console.error(err);
      showToast(err instanceof Error ? err.message : 'Lỗi khi đọc ảnh sổ đăng tài', 'error');
      return false;
    } finally {
      setIsScanningLog(false);
      if (logFileInputRef.current) logFileInputRef.current.value = '';
    }
  };

  const handleLogFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await scanLogFiles([file]);
  };

  // Lắng nghe Ctrl+V dán ảnh trực tiếp ở bất kỳ đâu trên tab Danh Sách & Quét Phiếu
  useEffect(() => {
    const handleGlobalPaste = (e: ClipboardEvent) => {
      if (activeSubTab !== 'list') return;
      if (
        showDriverSlipModal ||
        showPasteClassifier ||
        showAddModal ||
        showBulkModal ||
        showScanResultModal ||
        showLogPreviewModal ||
        showZaloReportModal ||
        showGalleryModal ||
        showSupplierModal ||
        showBulkSupplierMergeModal ||
        showCalendarModal
      ) {
        return;
      }

      const imageFiles = extractImageFilesFromClipboard(e.clipboardData);
      if (imageFiles.length === 0) return;

      e.preventDefault();
      if (isReadOnly) {
        showToast('Đang ở chế độ Lịch sử (Chỉ đọc) — hãy bấm "Mở Khóa Cập Nhật" để dán ảnh!', 'warning');
        return;
      }

      setPastedPendingFiles(imageFiles);
      setShowPasteClassifier(true);
    };

    window.addEventListener('paste', handleGlobalPaste);
    return () => window.removeEventListener('paste', handleGlobalPaste);
  }, [
    activeSubTab,
    showDriverSlipModal,
    showPasteClassifier,
    showAddModal,
    showBulkModal,
    showScanResultModal,
    showLogPreviewModal,
    showZaloReportModal,
    showGalleryModal,
    showSupplierModal,
    showBulkSupplierMergeModal,
    showCalendarModal,
    isReadOnly,
  ]);

  // Nút bấm "Dán Ảnh Từ Zalo (Ctrl+V)": thử đọc trực tiếp clipboard ảnh, hoặc mở khung chờ Ctrl+V
  const handlePasteButtonClick = async () => {
    if (isReadOnly) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.read === 'function') {
        const clipItems = await navigator.clipboard.read();
        const extractedFiles: File[] = [];
        let idx = 0;
        for (const clipItem of clipItems) {
          const imgType = clipItem.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await clipItem.getType(imgType);
            const ext = imgType.split('/')[1] || 'png';
            extractedFiles.push(
              new File([blob], `clipboard-${Date.now()}-${idx++}.${ext}`, { type: imgType })
            );
          }
        }
        if (extractedFiles.length > 0) {
          setPastedPendingFiles(extractedFiles);
          setShowPasteClassifier(true);
          return;
        }
      }
    } catch {
      // Trình duyệt chưa cấp quyền clipboard.read -> mở modal chờ người dùng bấm Ctrl+V
    }
    setPastedPendingFiles([]);
    setShowPasteClassifier(true);
  };

  // Xử lý khi người dùng chọn loại phiếu cho ảnh vừa dán
  const handleClassifyPastedFiles = async (category: PastedSlipCategory) => {
    if (pastedPendingFiles.length === 0) return;
    const filesToProcess = [...pastedPendingFiles];

    if (category === 'driver_info') {
      setShowPasteClassifier(false);
      setPastedPendingFiles([]);
      setDriverSlipInitialFiles(filesToProcess);
      setShowDriverSlipModal(true);
      return;
    }

    setIsClassifyingPaste(true);
    setPasteProcessingLabel(
      category === 'weighing_slip'
        ? `AI đang đọc ${filesToProcess.length} Phiếu Cân Điện Tử & kiểm tra STT...`
        : `AI đang đọc ${filesToProcess.length} ảnh Sổ Đăng Tài Viết Tay...`
    );

    try {
      if (category === 'weighing_slip') {
        await scanWeighingFiles(filesToProcess);
      } else {
        await scanLogFiles(filesToProcess);
      }
    } finally {
      setIsClassifyingPaste(false);
      setPasteProcessingLabel('');
      setPastedPendingFiles([]);
      setShowPasteClassifier(false);
    }
  };

  // Thay đổi trực tiếp trên bảng xem trước sổ đăng tài
  const handleLogItemChange = <K extends keyof OcrBangDangTaiItem>(
    tempId: string,
    field: K,
    value: K extends 'soLuongUocTinh' ? string | number : OcrBangDangTaiItem[K]
  ) => {
    setLogPreviewItems((prev) =>
      prev.map((item) => {
        if (item.tempId !== tempId) return item;
        if (field === 'soLuongUocTinh') {
          return {
            ...item,
            soLuongUocTinh: normalizeEstimatedWeight(value as string | number),
          };
        }

        const updated = { ...item, [field]: value } as OcrBangDangTaiItem;

        // Nếu sửa biển số, tự động kiểm tra lại regex
        if (field === 'bienSoXe') {
          const cleanPlate = String(value || '').trim();
          updated.isValidPlate = isValidPlateFormat(cleanPlate);
        }

        return updated;
      })
    );
  };

  // Thêm dòng mới vào bảng xem trước
  const handleAddLogItem = () => {
    const nextStt = logPreviewItems.length > 0 ? Math.max(...logPreviewItems.map((x) => x.stt || 0)) + 1 : 1;
    const newItem: OcrBangDangTaiItem = {
      tempId: `temp_${Date.now()}_manual`,
      stt: nextStt,
      gioDangTai: getCurrentTimeString(),
      bienSoXe: '',
      loaiLua: '5451',
      soLuongUocTinh: 30000,
      confidence: 'high',
      uncertainFields: [],
      isValidPlate: false,
    };
    setLogPreviewItems((prev) => [...prev, newItem]);
  };

  // Xóa dòng khỏi bảng xem trước
  const handleDeleteLogItem = (tempId: string) => {
    setLogPreviewItems((prev) => prev.filter((x) => x.tempId !== tempId));
  };

  // Xác nhận lưu dữ liệu từ sổ đăng tài vào hệ thống
  const handleConfirmLogItems = async () => {
    if (logPreviewItems.length === 0) return;

    // Kiểm tra xem có dòng nào biển số trống không
    const emptyPlates = logPreviewItems.filter((x) => !x.bienSoXe.trim());
    if (emptyPlates.length > 0) {
      showToast(`Có ${emptyPlates.length} dòng chưa điền biển số xe. Vui lòng kiểm tra lại!`, 'error');
      return;
    }

    const invalidPlates = logPreviewItems.filter((x) => !x.isValidPlate);
    if (invalidPlates.length > 0) {
      if (
        !confirm(
          `Có ${invalidPlates.length} xe có biển số không đúng định dạng chuẩn (ô màu đỏ). Bạn có chắc chắn muốn lưu không?`
        )
      ) {
        return;
      }
    }

    // Chuyển đổi thành XeDangTai
    const prevDateIso = shiftIsoDate(selectedDate, -1) || selectedDate;
    const newTrucks: XeDangTai[] = logPreviewItems.map((item, idx) => ({
      id: `truck_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      stt: item.stt,
      ngayDangTai: item.dangTaiDemQua ? prevDateIso : selectedDate,
      gioDangTai: item.gioDangTai || getCurrentTimeString(),
      ...(item.dangTaiDemQua ? { dangTaiDemQua: true } : {}),
      bienSoXe: formatPlateDisplay(item.bienSoXe),
      nhaCungCap: item.nhaCungCap || undefined,
      loaiLua: item.loaiLua || '5451',
      soLuongUocTinh: item.soLuongUocTinh || 0,
      tenTaiXe: item.tenTaiXe,
      sdtTaiXe: item.sdtTaiXe,
      ghiChu: item.ghiChu,
      trangThai: 'cho_can',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));

    const updatedList = [...items, ...newTrucks];
    setItems(updatedList);
    setShowLogPreviewModal(false);

    try {
      await fetch('/api/dang-tai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_all',
          date: selectedDate,
          items: updatedList,
        }),
      });
      showToast(`✅ Đã thêm thành công ${newTrucks.length} xe vào bảng đăng tài!`);
    } catch {
      showToast('Lỗi lưu dữ liệu máy chủ', 'error');
    }
  };

  // Xuất file Excel
  const handleExportExcel = () => {
    window.open(`/api/dang-tai/export?date=${encodeURIComponent(selectedDate)}`, '_blank');
  };

  // Tạo nội dung tin nhắn Báo Cáo Zalo (Trọn Vẹn 24H, Trưa 11h30 & Chiều 17h00)
  const generateZaloReport = (
    shift: '24h' | 'trua' | 'chieu',
    onlyMorning: boolean = false,
    trucksList: XeDangTai[] = items
  ): string => {
    const parts = selectedDate.split('-');
    const dateVi = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : selectedDate;

    let targetTrucks = trucksList;
    if (shift === 'trua' && onlyMorning) {
      targetTrucks = trucksList.filter((t) => isMorningShiftRegistration(t, selectedDate, '11:30'));
    }

    const tongXe = targetTrucks.length;
    const daCanXe = targetTrucks.filter((x) => x.trangThai === 'da_can' || x.trangThai === 'sai_stt');
    const daCan = daCanXe.length;
    const choCanXe = targetTrucks.filter((x) => x.trangThai === 'cho_can');
    const choCan = choCanXe.length;

    const tongKgUocTinh = targetTrucks.reduce((sum, x) => sum + (x.soLuongUocTinh || 0), 0);
    const tongKgThucTe = daCanXe.reduce((sum, x) => sum + (x.tlHangKg || 0), 0);
    const tongTanUocTinh = (tongKgUocTinh / 1000).toLocaleString('vi-VN', {
      maximumFractionDigits: 1,
      minimumFractionDigits: 1,
    });
    const tongTanThucTe = (tongKgThucTe / 1000).toLocaleString('vi-VN', {
      maximumFractionDigits: 1,
      minimumFractionDigits: 1,
    });

    const waitingPlatesStr =
      choCan > 0
        ? choCanXe.map((x) => x.bienSoXe).join(', ')
        : shift === 'trua'
        ? 'Đã cân hết xe ca sáng'
        : 'Không có xe tồn, đã cân hết 100%';

    const riceGroups: Record<string, { count: number; kg: number }> = {};
    for (const t of targetTrucks) {
      const rawName = (t.loaiLua || '5451').trim();
      const key = rawName.toUpperCase();
      if (!riceGroups[key]) {
        riceGroups[key] = { count: 0, kg: 0 };
      }
      riceGroups[key].count += 1;
      const kgVal = t.tlHangKg && t.tlHangKg > 0 ? t.tlHangKg : t.soLuongUocTinh || 0;
      riceGroups[key].kg += kgVal;
    }

    const varietyLines = Object.entries(riceGroups)
      .sort((a, b) => b[1].count - a[1].count)
      .map(([name, data]) => {
        const tan = (data.kg / 1000).toLocaleString('vi-VN', {
          maximumFractionDigits: 1,
          minimumFractionDigits: 1,
        });
        const prefix = name.toLowerCase().startsWith('lúa') ? name : `Lúa ${name}`;
        return `  - ${prefix}: ${data.count} xe (${tan} tấn)`;
      });

    const varietyStr =
      varietyLines.length > 0 ? varietyLines.join('\n') : '  - Chưa có thông tin loại lúa';

    if (shift === '24h') {
      return `🚛 BÁO CÁO ĐĂNG TÀI & NHẬP LÚA (TRỌN VẸN 24H: 00:00 - 23:59) - NGÀY ${dateVi}
🏢 Đơn vị: CÔNG TY XNK CHƠN CHÍNH
----------------------------------
• Tổng xe đăng ký trong ngày: ${tongXe} xe (~${tongTanUocTinh} tấn ước tính của tài xế)
• Đã cân hoàn tất: ${daCan} xe (Thực cân: ${tongTanThucTe} tấn)
• Xe chưa cân / còn tồn: ${choCan} xe (${waitingPlatesStr})
🌾 CHI TIẾT THEO LOẠI LÚA:
${varietyStr}
----------------------------------`;
    }

    if (shift === 'trua') {
      return `🚛 BÁO CÁO ĐĂNG TÀI & NHẬP LÚA (CA TRƯA 11H30) - NGÀY ${dateVi}
🏢 Đơn vị: CÔNG TY XNK CHƠN CHÍNH
----------------------------------
• Tổng xe đăng ký: ${tongXe} xe (~${tongTanUocTinh} tấn ước tính của tài xế)
• Đã cân hoàn tất: ${daCan} xe (Thực cân: ${tongTanThucTe} tấn)
• Đang chờ cân: ${choCan} xe (${waitingPlatesStr})
🌾 CHI TIẾT THEO LOẠI LÚA:
${varietyStr}
----------------------------------`;
    }

    return `🚛 BÁO CÁO ĐĂNG TÀI & NHẬP LÚA (CA CHIỀU 17H00) - NGÀY ${dateVi}
🏢 Đơn vị: CÔNG TY XNK CHƠN CHÍNH
----------------------------------
• Tổng xe đăng ký: ${tongXe} xe (~${tongTanUocTinh} tấn ước tính của tài xế)
• Đã cân hoàn tất: ${daCan} xe (Thực cân: ${tongTanThucTe} tấn)
• Xe còn tồn / chưa cân: ${choCan} xe (${waitingPlatesStr})
🌾 CHI TIẾT THEO LOẠI LÚA:
${varietyStr}
----------------------------------`;
  };

  const handleOpenZaloModal = (shift: '24h' | 'trua' | 'chieu' = '24h') => {
    setZaloReportShift(shift);
    setZaloReportText(generateZaloReport(shift, zaloReportOnlyMorning));
    setShowZaloReportModal(true);
  };

  const handleChangeZaloShift = (
    newShift: '24h' | 'trua' | 'chieu',
    newOnlyMorning: boolean = zaloReportOnlyMorning
  ) => {
    setZaloReportShift(newShift);
    setZaloReportOnlyMorning(newOnlyMorning);
    setZaloReportText(generateZaloReport(newShift, newOnlyMorning));
  };

  const zaloReportHtml = useMemo(
    () => formatDangTaiZaloHtml(zaloReportText),
    [zaloReportText]
  );

  const handleCopyZaloReport = async () => {
    const ok = await copyRichZaloToClipboard(zaloReportHtml, zaloReportText);
    if (ok) {
      showToast(
        `Đã sao chép có màu ${
          zaloReportShift === '24h'
            ? 'Báo Cáo Trọn Vẹn 24H (00:00 - 23:59)'
            : zaloReportShift === 'trua'
            ? 'Báo Cáo Trưa (11h30)'
            : 'Báo Cáo Chiều (17h00)'
        }! Dán vào Zalo PC (Ctrl + V) để giữ màu.`
      );
    } else {
      showToast('Không thể sao chép tự động, vui lòng bôi đen văn bản để copy.');
    }
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed bottom-6 right-6 z-50 flex items-center gap-3 rounded-2xl px-5 py-3.5 shadow-2xl backdrop-blur-md transition-all text-sm font-bold border ${
            toastMessage.type === 'success'
              ? 'bg-emerald-900/90 text-white border-emerald-500'
              : toastMessage.type === 'warning'
              ? 'bg-amber-900/90 text-white border-amber-500'
              : 'bg-rose-900/90 text-white border-rose-500'
          }`}
        >
          <span>
            {toastMessage.type === 'success' ? '✅' : toastMessage.type === 'warning' ? '⚠️' : '❌'}
          </span>
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* TOP HEADER & TITLE */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between rounded-3xl bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 p-6 sm:p-8 text-white shadow-xl shadow-blue-950/20">
        <div>
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-2xl backdrop-blur-md ring-1 ring-white/20">
              🚛
            </span>
            <div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight">
                Hệ Thống Tự Động Đăng Tài &amp; Quét Phiếu Cân Xe Lúa
              </h1>
              <p className="text-xs sm:text-sm text-blue-200 font-medium">
                Quản lý số thứ tự tài, kiểm tra thứ tự cân STT, tự động đọc phiếu &amp; tính chênh lệch sản lượng
              </p>
            </div>
          </div>
        </div>

        {/* Action Controls Top Right */}
        <div className="flex flex-col sm:flex-row flex-wrap items-start sm:items-center gap-2.5 sm:self-center">
          {/* Chọn ngày + Dãy nút 7 ngày gần nhất */}
          <div className="flex flex-col gap-1.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setShowCalendarModal(true)}
              className="flex items-center gap-2 rounded-2xl bg-white/10 hover:bg-white/20 px-3.5 py-2 ring-1 ring-white/20 backdrop-blur-md transition cursor-pointer"
              title="Ấn để mở lịch tròn cả tháng (ngày có đăng tài tô màu xanh)"
            >
              <span className="text-xs font-semibold text-blue-200">📅 Ngày:</span>
              <span className="text-xs font-bold text-white">{formatDateVN(selectedDate)}</span>
              <span
                className={`rounded-lg px-2 py-0.5 text-[10px] font-bold border whitespace-nowrap ${
                  !isHistoricalDate
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                    : allowHistoryEdit
                    ? 'bg-blue-500/25 text-blue-200 border-blue-400/40'
                    : 'bg-amber-500/20 text-amber-300 border-amber-400/30'
                }`}
              >
                {!isHistoricalDate ? 'Hôm nay (24H)' : allowHistoryEdit ? 'Lịch Sử (Đang Sửa)' : 'Lịch Sử'}
              </span>
            </button>

            {/* Dãy nút chuyển nhanh 7 ngày gần nhất */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 max-w-full">
              {pastDays.map((d) => {
                const isActive = selectedDate === d.iso;
                return (
                  <button
                    key={d.iso}
                    type="button"
                    onClick={() => setSelectedDate(d.iso)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                      isActive
                        ? 'bg-white text-blue-900 shadow-sm font-black ring-1 ring-white'
                        : 'bg-white/10 hover:bg-white/20 text-blue-100'
                    }`}
                    title={d.displayDate}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Nút Thư Viện Ảnh Phiếu Cân (Hiển thị khi có ít nhất 1 ảnh trong ngày) */}
            {itemsWithImage.length > 0 && (
              <button
                type="button"
                onClick={() => setShowGalleryModal(true)}
                className="flex items-center gap-1.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 px-3.5 py-2.5 text-xs font-bold text-white shadow-md shadow-purple-950/30 transition-all active:scale-95 cursor-pointer"
                title="Xem thư viện toàn bộ ảnh chụp phiếu cân đã quét trong ngày"
              >
                <span>🖼️</span>
                <span>Kho Ảnh Phiếu ({itemsWithImage.length})</span>
              </button>
            )}

            {/* Nút Báo Cáo Zalo (24H & Theo Ca) */}
            <button
              onClick={() => handleOpenZaloModal('24h')}
              className="flex items-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-900/30 transition-all active:scale-95 cursor-pointer"
            >
              <span>📱</span>
              <span>Báo Cáo Zalo</span>
            </button>

            {/* Nút Xuất Excel */}
            <button
              onClick={handleExportExcel}
              className="flex items-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-emerald-950/30 transition-all active:scale-95 cursor-pointer"
            >
              <span>📊</span>
              <span>Xuất Excel</span>
            </button>
          </div>
        </div>
      </div>

      {/* BỘ CHỌN NGÀY / TUẦN / THÁNG / NĂM TRỰC QUAN */}
      <DangTaiDateNavigator
        selectedDate={selectedDate}
        todayStr={getTodayString()}
        onSelectDate={(iso) => setSelectedDate(iso)}
      />

      <DangTaiMonthCalendarModal
        isOpen={showCalendarModal}
        selectedDate={selectedDate}
        todayStr={getTodayString()}
        onSelectDate={(iso) => setSelectedDate(iso)}
        onClose={() => setShowCalendarModal(false)}
      />

      {/* BANNER CHẾ ĐỘ LỊCH SỬ KHI XEM NGÀY CŨ (CHO PHÉP MỞ KHÓA CẬP NHẬT) */}
      {isHistoricalDate && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-3xl border-2 p-4 sm:p-5 shadow-sm backdrop-blur-xs transition-colors ${
            isReadOnly
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-950'
              : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-950'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <span
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white text-2xl shadow-sm ${
                isReadOnly ? 'bg-amber-500' : 'bg-emerald-600'
              }`}
            >
              {isReadOnly ? '📜' : '✏️'}
            </span>
            <div>
              <div className="text-sm sm:text-base font-black flex items-center gap-2 flex-wrap">
                <span>
                  {isReadOnly ? 'Đang xem dữ liệu lịch sử ngày:' : 'Đang mở khóa cập nhật lịch sử ngày:'}
                </span>
                <span
                  className={`rounded-lg text-white px-2 py-0.5 font-mono text-xs font-black shadow-2xs ${
                    isReadOnly ? 'bg-amber-600' : 'bg-emerald-600'
                  }`}
                >
                  {formatDateVN(selectedDate)}
                </span>
                <span
                  className={`rounded-md px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                    isReadOnly
                      ? 'bg-amber-200/90 text-amber-900'
                      : 'bg-emerald-200/90 text-emerald-900'
                  }`}
                >
                  {isReadOnly ? 'Chỉ đọc (Read-only)' : 'Cho phép cập nhật'}
                </span>
              </div>
              <p
                className={`text-xs font-medium mt-0.5 ${
                  isReadOnly ? 'text-amber-800' : 'text-emerald-800'
                }`}
              >
                {isReadOnly
                  ? 'Dữ liệu ngày cũ mặc định ở chế độ chỉ đọc. Bấm "Mở Khóa Cập Nhật" nếu bạn muốn thêm, sửa, quét phiếu hoặc xóa xe cho ngày này.'
                  : 'Bạn đã bật quyền chỉnh sửa cho ngày lịch sử này. Mọi thay đổi sẽ được lưu trực tiếp vào đúng ngày đang chọn.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto sm:ml-0">
            <button
              type="button"
              onClick={() => setAllowHistoryEdit((prev) => !prev)}
              className={`flex items-center gap-2 rounded-2xl px-4 py-2 text-xs font-bold shadow-md transition-all cursor-pointer active:scale-95 ${
                isReadOnly
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/30'
                  : 'bg-slate-700 hover:bg-slate-800 text-white shadow-slate-700/25'
              }`}
            >
              <span>{isReadOnly ? '🔓' : '🔒'}</span>
              <span>{isReadOnly ? 'Mở Khóa Cập Nhật' : 'Khóa Lại (Chỉ Đọc)'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAllowHistoryEdit(false);
                setSelectedDate(getTodayString());
              }}
              className="flex items-center gap-2 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 text-xs font-bold shadow-md shadow-amber-600/30 transition-all cursor-pointer active:scale-95"
            >
              <span>↩️</span>
              <span>Quay về ngày hôm nay</span>
            </button>
          </div>
        </div>
      )}

      {/* SUB-TABS CHUYỂN ĐỔI: DANH SÁCH ĐĂNG TÀI <-> ĐIỀU PHỐI XE & GHE TĂNG BO */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-2 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubTab('list')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeSubTab === 'list'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span>📋</span>
            <span>Danh Sách &amp; Quét Phiếu</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                activeSubTab === 'list' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {items.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('dispatch')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeSubTab === 'dispatch'
                ? 'bg-teal-700 text-white shadow-sm'
                : 'text-slate-600 hover:bg-teal-50 hover:text-teal-900'
            }`}
          >
            <span>🔀</span>
            <span>Điều Phối Xe &amp; Ghe Tăng Bo</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                activeSubTab === 'dispatch' ? 'bg-white/20 text-white' : 'bg-teal-100 text-teal-800'
              }`}
            >
              {items.filter((x) => x.dieuPhoiLoai && x.dieuPhoiLoai !== 'cho_dieu_phoi').length}/{items.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('contracts')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeSubTab === 'contracts'
                ? 'bg-indigo-700 text-white shadow-sm'
                : 'text-slate-600 hover:bg-indigo-50 hover:text-indigo-900'
            }`}
          >
            <span>📅</span>
            <span>Lịch Nhận Hợp Đồng</span>
          </button>
        </div>

        <span className="text-[11px] font-medium text-slate-400 px-2 hidden sm:inline">
          {activeSubTab === 'dispatch'
            ? 'Đồng bộ trực tiếp ghe từ cột PT TĂNG BO bên Điều Phối PT'
            : activeSubTab === 'contracts'
              ? 'Nhập trước HĐ, ưu tiên 25 PT Nguyên Nguyên & đẩy sang Kế hoạch ngày'
              : 'Quản lý STT, quét phiếu cân AI & xuất báo cáo'}
        </span>
      </div>

      {activeSubTab === 'contracts' ? (
        <ContractScheduleView selectedDate={selectedDate} />
      ) : activeSubTab === 'dispatch' ? (
        <DangTaiDispatchView
          selectedDate={selectedDate}
          items={items}
          isReadOnly={isReadOnly}
          onUpdateItems={handleSaveDispatchItems}
        />
      ) : (
        <>
      {/* BÁO CÁO THỐNG KÊ NHANH (CARDS) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 sm:gap-4">
        {/* Card 1: Tổng xe */}
        <div
          onClick={() => setStatusFilter('all')}
          className={`group relative overflow-hidden rounded-3xl p-5 border transition-all cursor-pointer ${
            statusFilter === 'all'
              ? 'bg-blue-50/80 border-blue-400 ring-2 ring-blue-500/20 shadow-md'
              : 'bg-white border-slate-200 hover:border-blue-300 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Tổng Xe Đăng Tài</span>
            <span className="text-lg">🚛</span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-black text-slate-900">{summary.tongXe}</span>
            <span className="text-xs font-bold text-slate-500">chiếc</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Ước tính: {(summary.tongKgUocTinh / 1000).toFixed(1)} tấn
          </div>
        </div>

        {/* Card 2: Đã Cân */}
        <div
          onClick={() => setStatusFilter('da_can')}
          className={`group relative overflow-hidden rounded-3xl p-5 border transition-all cursor-pointer ${
            statusFilter === 'da_can'
              ? 'bg-emerald-50/80 border-emerald-400 ring-2 ring-emerald-500/20 shadow-md'
              : 'bg-white border-slate-200 hover:border-emerald-300 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider">Đã Cân</span>
            <span className="text-lg">✅</span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-black text-emerald-700">{summary.daCan}</span>
            <span className="text-xs font-bold text-emerald-600">xe</span>
          </div>
          <div className="mt-1 text-[11px] font-semibold text-emerald-700">
            Thực tế: {summary.tongKgThucTe.toLocaleString('vi-VN')} kg ({ (summary.tongKgThucTe / 1000).toFixed(1) } tấn)
          </div>
        </div>

        {/* Card 3: CÒN CHƯA CÂN (ĐANG CHỜ) */}
        <div
          onClick={() => setStatusFilter('cho_can')}
          className={`group relative overflow-hidden rounded-3xl p-5 border transition-all cursor-pointer ${
            statusFilter === 'cho_can'
              ? 'bg-amber-50/90 border-amber-400 ring-2 ring-amber-500/30 shadow-md'
              : 'bg-white border-amber-200 hover:border-amber-400 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-800 uppercase tracking-wider">Còn Chưa Cân</span>
            <span className="text-lg">⏳</span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-black text-amber-700">{summary.choCan}</span>
            <span className="text-xs font-bold text-amber-600">xe đang chờ</span>
          </div>
          <div className="mt-1 text-[11px] font-medium text-amber-700">
            Bấm để xem danh sách chờ
          </div>
        </div>

        {/* Card 4: Cảnh Báo Sai Thứ Tự STT */}
        <div
          onClick={() => setStatusFilter('sai_stt')}
          className={`group relative overflow-hidden rounded-3xl p-5 border transition-all cursor-pointer ${
            statusFilter === 'sai_stt'
              ? 'bg-rose-50/80 border-rose-400 ring-2 ring-rose-500/20 shadow-md'
              : 'bg-white border-slate-200 hover:border-rose-300 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-rose-700 uppercase tracking-wider">Cân Lệch STT</span>
            <span className="text-lg">⚠️</span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-black text-rose-700">{summary.saiStt}</span>
            <span className="text-xs font-bold text-rose-600">phiếu lệch</span>
          </div>
          <div className="mt-1 text-[11px] text-rose-600">
            {summary.saiStt > 0 ? 'Cần kiểm tra lại lượt cân' : 'Đúng thứ tự 100%'}
          </div>
        </div>

        {/* Card 5: Chênh Lệch Thực Tế vs Ước Tính */}
        <div className="col-span-2 sm:col-span-1 rounded-3xl bg-white p-5 border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Độ Chênh Lệch</span>
            <span className="text-lg">⚖️</span>
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span
              className={`text-2xl sm:text-3xl font-black ${
                summary.tongChenhLechKg > 0
                  ? 'text-blue-700'
                  : summary.tongChenhLechKg < 0
                  ? 'text-rose-600'
                  : 'text-slate-700'
              }`}
            >
              {summary.tongChenhLechKg > 0 ? '+' : ''}
              {summary.tongChenhLechKg.toLocaleString('vi-VN')}
            </span>
            <span className="text-xs font-bold text-slate-500">kg</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            (Cân thực tế - Ước tính tài)
          </div>
        </div>
      </div>

      {/* THANH THAO TÁC CHÍNH (ACTION BAR) */}
      <div
        onDragOver={(e) => {
          if (isReadOnly) return;
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            setIsActionBarDragOver(true);
          }
        }}
        onDragLeave={() => setIsActionBarDragOver(false)}
        onDrop={(e) => {
          if (isReadOnly) return;
          const dropped = filterImageFiles(e.dataTransfer?.files);
          setIsActionBarDragOver(false);
          if (dropped.length > 0) {
            e.preventDefault();
            setPastedPendingFiles(dropped);
            setShowPasteClassifier(true);
          }
        }}
        className={`flex flex-col gap-4 rounded-3xl border bg-white p-4 sm:p-5 shadow-xs transition-all ${
          isActionBarDragOver
            ? 'border-2 border-dashed border-sky-500 bg-sky-50/70 ring-4 ring-sky-200/60'
            : 'border-slate-200'
        }`}
      >
        {isActionBarDragOver && !isReadOnly && (
          <div className="rounded-2xl bg-sky-600 text-white px-4 py-2 text-xs font-bold text-center">
            📥 Thả ảnh vào đây để chọn loại phiếu (Phiếu Tài Xế / Phiếu Cân / Sổ Đăng Tài)!
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Nhóm nút thêm xe & quét ảnh */}
          <div className="flex flex-wrap items-center gap-2.5">
            {!isReadOnly ? (
              <>
                {/* Nút Đăng tài xe mới */}
                <button
                  onClick={handleOpenAddModal}
                  className="flex items-center gap-2 rounded-2xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-500/20 transition-all active:scale-95 cursor-pointer"
                >
                  <span className="text-sm font-bold">+</span>
                  <span>Đăng Tài Xe Mới</span>
                </button>

                {/* Nút Thêm nhanh nhiều xe (Paste Zalo/Excel) */}
                <button
                  onClick={() => setShowBulkModal(true)}
                  className="flex items-center gap-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-2.5 text-xs font-bold transition-all border border-slate-200 cursor-pointer"
                >
                  <span>📋</span>
                  <span>Dán Nhanh Từ Zalo</span>
                </button>

                {/* Nút Dán Ảnh Trực Tiếp (Ctrl+V) -> Tự hỏi loại phiếu */}
                <button
                  type="button"
                  onClick={handlePasteButtonClick}
                  className="flex items-center gap-2 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:opacity-95 text-white px-4 py-2.5 text-xs font-bold shadow-md shadow-amber-500/25 transition-all cursor-pointer active:scale-95"
                  title="Copy ảnh từ Zalo rồi bấm nút này hoặc ấn thẳng Ctrl+V ở bất kỳ đâu trên màn hình"
                >
                  <span className="text-sm">⚡</span>
                  <span>Dán Ảnh Nhanh (Ctrl+V)</span>
                </button>

                {/* Nút Quét Sổ Đăng Tài Viết Tay Bằng AI (Có bước xem trước và sửa lỗi) */}
                <label className="flex items-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white px-4 py-2.5 text-xs font-bold shadow-md shadow-emerald-500/20 transition-all cursor-pointer active:scale-95">
                  {isScanningLog ? (
                    <>
                      <svg className="h-4 w-4 animate-spin text-white" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                      </svg>
                      <span>AI Đang Đọc Sổ...</span>
                    </>
                  ) : (
                    <>
                      <span className="text-sm">📸</span>
                      <span>Quét Sổ Đăng Tài (AI)</span>
                    </>
                  )}
                  <input
                    ref={logFileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleLogFileChange}
                    disabled={isScanningLog}
                    className="hidden"
                  />
                </label>

                {/* Nút Bỏ Ảnh Phiếu Thông Tin Tài Xế (AI) */}
                <button
                  type="button"
                  onClick={() => setShowDriverSlipModal(true)}
                  className="flex items-center gap-2 rounded-2xl bg-gradient-to-r from-sky-600 to-cyan-600 hover:opacity-95 text-white px-4 py-2.5 text-xs font-bold shadow-md shadow-sky-500/20 transition-all cursor-pointer active:scale-95"
                  title="Bỏ ảnh Phiếu Thông Tin Giao / Nhận Hàng Hóa vào để tự động cập nhật Tên tài xế, SĐT & thông tin xe"
                >
                  <span className="text-sm">🪪</span>
                  <span>Bỏ Ảnh Phiếu Tài Xế (AI)</span>
                </button>

                {/* Nút Quét Phiếu Cân Bằng AI (Tự động đọc biển số, trọng lượng & kiểm tra STT) */}
                <label className="flex items-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:opacity-95 text-white px-4 py-2.5 text-xs font-bold shadow-md shadow-indigo-500/20 transition-all cursor-pointer active:scale-95">
                  {isScanning ? (
                    <>
                      <svg className="h-4 w-4 animate-spin text-white" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                      </svg>
                      <span>AI Đang Phân Tích Phiếu...</span>
                    </>
                  ) : (
                    <>
                      <span className="text-sm">📷</span>
                      <span>Tự Động Quét Phiếu Cân (AI)</span>
                    </>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*"
                    capture="environment"
                    onChange={handleFileChange}
                    disabled={isScanning}
                    className="hidden"
                  />
                </label>
              </>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs font-bold text-amber-800">
                <span>🔒</span>
                <span>Chế độ xem lịch sử (Chỉ đọc) — Các thao tác thêm, quét hoặc sửa dữ liệu đang khóa.</span>
                <button
                  type="button"
                  onClick={() => setAllowHistoryEdit(true)}
                  className="ml-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 text-[11px] font-bold shadow-xs transition cursor-pointer"
                >
                  🔓 Mở khóa cập nhật
                </button>
              </div>
            )}
          </div>

          {/* Ô Tìm Kiếm Nhanh */}
          <div className="relative w-full sm:w-72">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none text-slate-400">
              🔍
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm biển số, loại lúa, tài xế..."
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 pl-10 pr-4 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 text-xs"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {!isReadOnly && (
          <div className="flex items-center gap-2 rounded-2xl bg-amber-50/80 border border-amber-200/80 px-3.5 py-2 text-[11px] font-semibold text-amber-950">
            <span>⚡</span>
            <span>
              <strong>Mẹo siêu nhanh:</strong> Copy ảnh từ Zalo rồi ấn thẳng <kbd className="rounded bg-white border border-amber-300 px-1.5 py-0.5 font-mono text-[10px]">Ctrl + V</kbd> vào đây (hoặc bấm <strong>Dán Ảnh Nhanh</strong>) — phần mềm sẽ hỏi đúng loại phiếu để AI đọc ngay, không cần lưu file về máy!
            </span>
          </div>
        )}

        {/* Bộ lọc tab trạng thái */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
          <span className="text-xs font-semibold text-slate-400 mr-2">Lọc trạng thái:</span>
          <button
            onClick={() => setStatusFilter('all')}
            className={`rounded-xl px-3 py-1 text-xs font-bold transition-all cursor-pointer ${
              statusFilter === 'all'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Tất cả ({items.length})
          </button>
          <button
            onClick={() => setStatusFilter('cho_can')}
            className={`rounded-xl px-3 py-1 text-xs font-bold transition-all cursor-pointer ${
              statusFilter === 'cho_can'
                ? 'bg-amber-600 text-white shadow-2xs'
                : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
            }`}
          >
            ⏳ Đang chờ cân ({summary.choCan})
          </button>
          <button
            onClick={() => setStatusFilter('da_can')}
            className={`rounded-xl px-3 py-1 text-xs font-bold transition-all cursor-pointer ${
              statusFilter === 'da_can'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            ✅ Đã cân ({summary.daCan})
          </button>
          <button
            onClick={() => setStatusFilter('sai_stt')}
            className={`rounded-xl px-3 py-1 text-xs font-bold transition-all cursor-pointer ${
              statusFilter === 'sai_stt'
                ? 'bg-rose-600 text-white shadow-2xs'
                : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
            }`}
          >
            ⚠️ Cân lệch STT ({summary.saiStt})
          </button>
          {!isReadOnly && summary.saiStt > 0 && (
            <button
              onClick={handleAcceptAllValidOrders}
              className="rounded-xl px-3 py-1 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-all cursor-pointer flex items-center gap-1 active:scale-95"
              title="Chấp nhận toàn bộ các xe đang bị cảnh báo lệch STT thành hợp lệ (bỏ cảnh báo, hiển thị bình thường)"
            >
              <span>✓</span>
              <span>Chấp nhận tất cả ({summary.saiStt} xe)</span>
            </button>
          )}

          {!isReadOnly && uniqueSuppliersWithCount.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMergeSourceSupplier(uniqueSuppliersWithCount[0]?.name || '');
                setMergeTargetSupplier(uniqueSuppliersWithCount[1]?.name || uniqueSuppliersWithCount[0]?.name || '');
                setShowBulkSupplierMergeModal(true);
              }}
              className="rounded-xl px-3 py-1 text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white shadow-xs transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ml-auto"
              title="Ghép / đổi tên hàng loạt các Nhà Cung Cấp trong ngày"
            >
              <span>🏢</span>
              <span>Ghép / Đổi Tên NCC ({uniqueSuppliersWithCount.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* BẢNG DANH SÁCH XE ĐĂNG TÀI & KẾT QUẢ CÂN */}
      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto w-full no-scrollbar">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100/90 text-slate-700 font-bold">
                <th className="py-2.5 px-2 text-center whitespace-nowrap">Vị Trí / STT</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">Giờ Đăng Tài (24h)</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap">Biển Số Xe</th>
                <th className="py-2.5 px-2.5 whitespace-nowrap min-w-[130px]">Nhà Cung Cấp</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">Loại Lúa</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Ước Tính (Kg)</th>
                <th className="py-2.5 px-2 whitespace-nowrap">Tài Xế</th>
                <th className="py-2.5 px-2 whitespace-nowrap">Số Điện Thoại</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">Ngày Cân</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">Giờ Cân (24h)</th>
                <th className="py-2.5 px-1.5 text-center whitespace-nowrap">Số Phiếu</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">TL Hàng Cân</th>
                <th className="py-2.5 px-2 text-right whitespace-nowrap">Chênh Lệch</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">Trạng Thái</th>
                <th className="py-2.5 px-3">Ghi Chú / Cảnh Báo</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">Ảnh Phiếu</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={17} className="py-12 text-center text-slate-400">
                    <div className="flex items-center justify-center gap-2">
                      <svg className="h-5 w-5 animate-spin text-blue-600" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                      </svg>
                      <span>Đang tải danh sách đăng tài...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={17} className="py-12 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <span className="text-3xl">🚛</span>
                      <p className="font-semibold text-slate-600">Chưa có xe nào trong danh sách đăng tài ngày này</p>
                      <p className="text-xs text-slate-400">
                        {!isReadOnly
                          ? 'Bấm "+ Đăng Tài Xe Mới" hoặc "Dán Nhanh Từ Zalo" để thêm xe'
                          : 'Ngày này không có dữ liệu đăng tài'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const isDaCan = item.trangThai === 'da_can' || item.trangThai === 'sai_stt';
                  const isSaiStt =
                    (item.trangThai === 'sai_stt' || item.canHopLeSTT === false) && !item.daChapNhanHopLe;

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors hover:bg-slate-50/80 ${
                        isSaiStt
                          ? 'bg-rose-50/40'
                          : item.daChapNhanHopLe
                          ? 'bg-emerald-50/30'
                          : isDaCan
                          ? 'bg-emerald-50/20'
                          : ''
                      }`}
                    >
                      {/* Vị Trí & STT (Cho phép đảo vị trí hàng nhưng giữ nguyên STT gốc khi không ở chế độ chỉ đọc) */}
                      <td className="py-2 px-1 text-center">
                        {(() => {
                          const realIndex = items.findIndex((x) => x.id === item.id);
                          const isFirst = realIndex <= 0;
                          const isLast = realIndex === -1 || realIndex >= items.length - 1;

                          return (
                            <div className="flex items-center justify-center gap-1.5">
                              {/* Nút bấm đảo nhanh Lên / Xuống 1 hàng (chỉ khi ko readonly) */}
                              {!isReadOnly && (
                                <div className="flex flex-col gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleMoveRow(item.id, -1)}
                                    disabled={isFirst}
                                    title={isFirst ? 'Đang ở đầu bảng' : 'Đẩy xe này lên 1 hàng'}
                                    className="h-4 w-4 rounded flex items-center justify-center text-[10px] text-slate-500 hover:text-blue-700 hover:bg-blue-100 disabled:opacity-20 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed transition-colors"
                                  >
                                    ▲
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleMoveRow(item.id, 1)}
                                    disabled={isLast}
                                    title={isLast ? 'Đang ở cuối bảng' : 'Hạ xe này xuống 1 hàng'}
                                    className="h-4 w-4 rounded flex items-center justify-center text-[10px] text-slate-500 hover:text-blue-700 hover:bg-blue-100 disabled:opacity-20 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed transition-colors"
                                  >
                                    ▼
                                  </button>
                                </div>
                              )}

                              {/* Huy hiệu STT gốc */}
                              {!isReadOnly ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenReorderModal(item)}
                                  title={`STT ${item.stt} (Đang ở hàng #${realIndex + 1}) - Bấm để chuyển đến hàng khác`}
                                  className="inline-flex flex-col items-center justify-center px-2 py-0.5 min-w-[38px] rounded-xl bg-slate-900 hover:bg-blue-600 text-white shadow-2xs transition-all cursor-pointer group"
                                >
                                  <span className="text-xs font-black tracking-tight">{item.stt}</span>
                                  <span className="text-[9px] text-slate-300 group-hover:text-blue-100 leading-none font-medium">
                                    #{realIndex >= 0 ? realIndex + 1 : '?'}
                                  </span>
                                </button>
                              ) : (
                                <div
                                  title={`STT ${item.stt} (Hàng #${realIndex + 1})`}
                                  className="inline-flex flex-col items-center justify-center px-2 py-0.5 min-w-[38px] rounded-xl bg-slate-800 text-white shadow-2xs"
                                >
                                  <span className="text-xs font-black tracking-tight">{item.stt}</span>
                                  <span className="text-[9px] text-slate-300 leading-none font-medium">
                                    #{realIndex >= 0 ? realIndex + 1 : '?'}
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      {/* Giờ đăng tài (người dùng điền) */}
                      <td className="py-2 px-2 text-center text-slate-700 font-mono font-bold text-xs whitespace-nowrap">
                        {(() => {
                          const info = formatGioDangTaiDisplay(item, selectedDate);
                          if (!info.time) return '—';
                          if (!info.isOvernight) return info.time;
                          return (
                            <div className="inline-flex flex-col items-center gap-0.5">
                              <span>{info.time}</span>
                              <span
                                title={`Đăng tài vào tối đêm qua (${info.overnightDateLabel})`}
                                className="rounded-full border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 font-sans text-[10px] font-bold text-indigo-700"
                              >
                                🌙 Đêm qua {info.overnightDateLabel}
                              </span>
                            </div>
                          );
                        })()}
                      </td>

                      {/* Biển số xe */}
                      <td className="py-2 px-2.5 font-black whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs tracking-wider font-mono text-slate-900 shadow-2xs whitespace-nowrap">
                          🚛 {item.bienSoXe}
                        </span>
                      </td>

                      {/* Nhà Cung Cấp (Khách hàng từ phiếu cân hoặc nhập) */}
                      <td className="py-2 px-2.5 whitespace-nowrap min-w-[130px]">
                        {item.nhaCungCap || item.khachHangCan ? (
                          !isReadOnly ? (
                            <button
                              type="button"
                              onClick={() => handleOpenSupplierModal(item)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 hover:border-amber-300 px-2.5 py-1 text-xs font-bold text-amber-900 border border-amber-200 shadow-2xs whitespace-nowrap cursor-pointer transition-all hover:scale-102 group"
                              title="Bấm để sửa hoặc ghép tên Nhà Cung Cấp này"
                            >
                              <span>🏢</span>
                              <span>{item.nhaCungCap || item.khachHangCan}</span>
                              <span className="text-[10px] text-amber-600 opacity-60 group-hover:opacity-100">
                                ✏️
                              </span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900 border border-amber-200 whitespace-nowrap">
                              <span>🏢</span>
                              <span>{item.nhaCungCap || item.khachHangCan}</span>
                            </span>
                          )
                        ) : !isReadOnly ? (
                          <button
                            type="button"
                            onClick={() => handleOpenSupplierModal(item)}
                            className="inline-flex items-center gap-1 text-slate-400 hover:text-amber-700 italic text-[11px] whitespace-nowrap px-2 py-0.5 rounded-md hover:bg-amber-50 border border-dashed border-slate-200 hover:border-amber-300 transition-all cursor-pointer"
                            title="Bấm để thêm hoặc ghép Nhà Cung Cấp"
                          >
                            <span>+ Thêm NCC...</span>
                          </button>
                        ) : (
                          <span className="text-slate-300 italic text-[11px] whitespace-nowrap">—</span>
                        )}
                      </td>

                      {/* Loại lúa */}
                      <td className="py-2 px-2 text-center font-bold text-slate-700 whitespace-nowrap">
                        <span className="inline-block rounded-lg bg-slate-100 px-2 py-0.5 text-xs text-slate-800 whitespace-nowrap font-bold">
                          {item.loaiLua}
                        </span>
                      </td>

                      {/* Ước tính từ khách / tài (Kg) */}
                      <td className="py-2 px-2.5 text-right font-bold text-slate-700 whitespace-nowrap font-mono">
                        {item.soLuongUocTinh ? item.soLuongUocTinh.toLocaleString('vi-VN') : 0}
                      </td>

                      {/* Tên tài xế (Chọn từ combobox) */}
                      <td className="py-2 px-2 whitespace-nowrap">
                        <span className="font-semibold text-slate-900 whitespace-nowrap">{item.tenTaiXe || '—'}</span>
                      </td>

                      {/* SĐT tài xế (Tự ra khi chọn combobox) */}
                      <td className="py-2 px-2 whitespace-nowrap">
                        {item.sdtTaiXe ? (
                          <a
                            href={`tel:${item.sdtTaiXe}`}
                            className="inline-flex items-center gap-1 text-xs font-mono font-bold text-blue-600 hover:text-blue-800 hover:underline whitespace-nowrap"
                            title="Gọi tài xế"
                          >
                            📞 {item.sdtTaiXe}
                          </a>
                        ) : (
                          <span className="text-slate-300 text-xs whitespace-nowrap">—</span>
                        )}
                      </td>

                      {/* Ngày cân (Lấy từ hàng ngày cân bên dưới trên phiếu cân) */}
                      <td className="py-2 px-2 text-center whitespace-nowrap">
                        {item.ngayCan || (item.ngayGioCan && item.ngayGioCan.includes(' ') ? item.ngayGioCan.split(' ')[0] : (item.ngayGioCan && (item.ngayGioCan.includes('/') || item.ngayGioCan.includes('-')) ? item.ngayGioCan : null)) ? (
                          <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200 whitespace-nowrap">
                            📅 {item.ngayCan || (item.ngayGioCan && item.ngayGioCan.includes(' ') ? item.ngayGioCan.split(' ')[0] : item.ngayGioCan)}
                          </span>
                        ) : (
                          <span className="text-slate-300 italic text-[11px] whitespace-nowrap">Chờ cân...</span>
                        )}
                      </td>

                      {/* Giờ cân (Phiếu đó cân vào lúc mấy giờ - Lấy từ hàng bên dưới) */}
                      <td className="py-2 px-2 text-center whitespace-nowrap">
                        {item.gioCan || (item.ngayGioCan && item.ngayGioCan.includes(' ') ? item.ngayGioCan.split(' ')[1] : (item.ngayGioCan && item.ngayGioCan.includes(':') ? item.ngayGioCan : null)) ? (
                          <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200 shadow-2xs whitespace-nowrap">
                            ⏱️ {item.gioCan || (item.ngayGioCan && item.ngayGioCan.includes(' ') ? item.ngayGioCan.split(' ')[1] : item.ngayGioCan)}
                          </span>
                        ) : (
                          <span className="text-slate-300 italic text-[11px] whitespace-nowrap">Chờ cân...</span>
                        )}
                      </td>

                      {/* Số phiếu cân */}
                      <td className="py-2 px-1.5 text-center whitespace-nowrap">
                        {item.soPhieuCan ? (
                          <span className="inline-flex items-center rounded-lg bg-blue-100 px-2 py-0.5 font-mono text-xs font-bold text-blue-800 whitespace-nowrap">
                            #{item.soPhieuCan}
                          </span>
                        ) : (
                          <span className="text-slate-300 whitespace-nowrap">—</span>
                        )}
                      </td>

                      {/* Trọng lượng hàng cân thực tế */}
                      <td className="py-2 px-2.5 text-right font-black whitespace-nowrap">
                        {item.tlHangKg ? (
                          <div className="text-emerald-700 text-xs font-mono font-bold whitespace-nowrap">
                            {item.tlHangKg.toLocaleString('vi-VN')}
                            <span className="text-[10px] text-slate-400 font-normal ml-1">kg</span>
                          </div>
                        ) : (
                          <span className="text-slate-300 font-normal whitespace-nowrap">Chờ cân...</span>
                        )}
                      </td>

                      {/* Chênh lệch */}
                      <td className="py-2 px-2 text-right font-bold whitespace-nowrap font-mono">
                        {item.chenhLechKg !== undefined ? (
                          <span
                            className={`inline-flex items-center rounded-lg px-2 py-0.5 text-xs font-black whitespace-nowrap ${
                              item.chenhLechKg > 0
                                ? 'bg-blue-50 text-blue-700'
                                : item.chenhLechKg < 0
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {item.chenhLechKg > 0 ? '+' : ''}
                            {item.chenhLechKg.toLocaleString('vi-VN')} kg
                          </span>
                        ) : (
                          <span className="text-slate-300 whitespace-nowrap">—</span>
                        )}
                      </td>

                      {/* Trạng thái */}
                      <td className="py-2 px-2 text-center whitespace-nowrap">
                        {isSaiStt ? (
                          <div className="flex flex-col items-center gap-1.5 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800 shadow-2xs whitespace-nowrap">
                              ⚠️ Cân lệch STT
                            </span>
                            {!isReadOnly && (
                              <button
                                type="button"
                                onClick={() => handleAcceptValidOrder(item.id, true)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2 py-0.5 text-[10px] font-bold shadow-xs cursor-pointer transition-all hover:scale-105 whitespace-nowrap"
                                title="Bấm để chấp nhận trường hợp này là hợp lệ (bỏ báo đỏ)"
                              >
                                <span>✓</span> Chấp nhận
                              </button>
                            )}
                          </div>
                        ) : item.daChapNhanHopLe ? (
                          <div className="flex flex-col items-center gap-0.5 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 shadow-2xs whitespace-nowrap">
                              ✅ Đã duyệt hợp lệ
                            </span>
                            {!isReadOnly && (
                              <button
                                type="button"
                                onClick={() => handleAcceptValidOrder(item.id, false)}
                                className="text-[9px] text-slate-400 hover:text-rose-600 underline cursor-pointer whitespace-nowrap"
                                title="Bấm để hoàn tác lại trạng thái cảnh báo lệch STT"
                              >
                                Bỏ duyệt
                              </button>
                            )}
                          </div>
                        ) : isDaCan ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 shadow-2xs whitespace-nowrap">
                            ✅ Đã cân
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 shadow-2xs whitespace-nowrap">
                            ⏳ Chờ cân
                          </span>
                        )}
                      </td>

                      {/* Ghi chú / Lời cảnh báo */}
                      <td className="py-2 px-3">
                        {isSaiStt && item.canhBaoSTT ? (
                          <div className="rounded-xl bg-rose-50 border border-rose-200 p-2 mb-1 space-y-1.5 shadow-2xs">
                            <div className="text-rose-700 font-bold text-[11px] leading-snug">
                              {item.canhBaoSTT}
                            </div>
                            {!isReadOnly && (
                              <button
                                type="button"
                                onClick={() => handleAcceptValidOrder(item.id, true)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-bold shadow-xs cursor-pointer transition-all hover:scale-102"
                              >
                                <span>✓</span>
                                <span>Chấp nhận trường hợp này hợp lệ</span>
                              </button>
                            )}
                          </div>
                        ) : null}
                        {item.ghiChu && (
                          <div className="text-slate-600 text-xs italic">
                            {item.ghiChu}
                          </div>
                        )}
                        {item.ngayGioCan && (
                          <div className="text-[10px] text-slate-400">
                            🕒 Cân lúc: {item.ngayGioCan}
                          </div>
                        )}
                      </td>

                      {/* Cột Thumbnail Ảnh Phiếu Cân */}
                      <td className="py-2 px-2 text-center whitespace-nowrap">
                        {item.anhPhieuCan ? (
                          <button
                            type="button"
                            onClick={() => {
                              setViewingImage(item.anhPhieuCan || null);
                              setViewingImageRotation(0);
                              setViewingImageZoom(1);
                            }}
                            className="group relative inline-block rounded-xl overflow-hidden border border-slate-300 hover:border-blue-500 shadow-2xs transition-all hover:scale-110 cursor-pointer bg-slate-100"
                            title="Bấm để phóng to xem ảnh phiếu cân"
                          >
                            <img
                              src={item.anhPhieuCan}
                              alt={`Phiếu cân ${item.bienSoXe}`}
                              className="h-11 w-8 object-cover rounded-lg"
                            />
                            <span className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px]">
                              🔍
                            </span>
                          </button>
                        ) : (
                          <span className="inline-block text-slate-300 text-sm select-none" title="Chưa có ảnh phiếu cân">
                            📄
                          </span>
                        )}
                      </td>

                      {/* Thao tác */}
                      <td className="py-2 px-2 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          {item.anhPhieuCan && (
                            <button
                              onClick={() => {
                                setViewingImage(item.anhPhieuCan || null);
                                setViewingImageRotation(0);
                                setViewingImageZoom(1);
                              }}
                              title="Xem ảnh phiếu cân gốc"
                              className="rounded-lg p-1.5 text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            >
                              🖼️
                            </button>
                          )}
                          {!isReadOnly ? (
                            <>
                              <button
                                onClick={() => handleOpenReorderModal(item)}
                                title="Đổi vị trí hàng xe trên bảng (giữ nguyên STT)"
                                className="rounded-lg p-1.5 text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                              >
                                ⇅
                              </button>
                              <button
                                onClick={() => handleOpenEditModal(item)}
                                title="Chỉnh sửa thông tin"
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 transition-colors cursor-pointer"
                              >
                                ✏️
                              </button>
                              <button
                                onClick={() => handleDeleteTruck(item.id, item.bienSoXe)}
                                title="Xóa xe"
                                className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 transition-colors cursor-pointer"
                              >
                                🗑️
                              </button>
                            </>
                          ) : (
                            <span className="text-[10px] text-slate-400 font-medium italic">
                              (Chỉ đọc)
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      {/* MODAL THÊM / CHỈNH SỬA XE ĐĂNG TÀI */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 sm:p-8 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <h3 className="text-lg font-bold text-slate-900">
                {editingTruck ? '✏️ Chỉnh Sửa Xe Đăng Tài' : '🚛 Đăng Tài Xe Mới'}
              </h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveTruck} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">STT Lượt Tài</label>
                  <input
                    type="number"
                    min={1}
                    value={formStt}
                    onChange={(e) => setFormStt(parseInt(e.target.value, 10) || 1)}
                    required
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Giờ Đăng Tài (24h) <span className="text-blue-600 font-semibold">(00:00 - 23:59)</span>
                  </label>
                  {(() => {
                    const parts = (formGioDangTai || '00:00').split(':');
                    const curH = String(Math.min(23, Math.max(0, Number(parts[0]) || 0))).padStart(2, '0');
                    const curM = String(Math.min(59, Math.max(0, Number(parts[1]) || 0))).padStart(2, '0');
                    return (
                      <div className="flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-2 focus-within:border-blue-500">
                        <select
                          aria-label="Giờ 24h"
                          value={curH}
                          onChange={(e) => setFormGioDangTai(`${e.target.value}:${curM}`)}
                          className="w-full bg-transparent text-sm font-mono font-bold text-slate-900 focus:outline-none cursor-pointer text-center"
                        >
                          {Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')).map((h) => (
                            <option key={h} value={h}>
                              {h}h
                            </option>
                          ))}
                        </select>
                        <span className="text-sm font-black text-slate-400">:</span>
                        <select
                          aria-label="Phút"
                          value={curM}
                          onChange={(e) => setFormGioDangTai(`${curH}:${e.target.value}`)}
                          className="w-full bg-transparent text-sm font-mono font-bold text-slate-900 focus:outline-none cursor-pointer text-center"
                        >
                          {Array.from({ length: 60 }, (_, m) => String(m).padStart(2, '0')).map((m) => (
                            <option key={m} value={m}>
                              {m}p
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })()}
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Biển Số Xe <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={formBienSo}
                    onChange={(e) => setFormBienSo(e.target.value.toUpperCase())}
                    placeholder="VD: 70H-03268"
                    required
                    autoFocus
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:border-blue-500 focus:outline-none uppercase"
                  />
                </div>
              </div>

              {/* Chọn ngày đăng tài: Trong ngày hoặc Tối đêm qua */}
              {(() => {
                const todayShort = formatShortDateVi(selectedDate);
                const prevDateIso = shiftIsoDate(selectedDate, -1);
                const prevShort = formatShortDateVi(prevDateIso);
                return (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-700">Ngày Đăng Tài Xe</span>
                      {formDangTaiDemQua && (
                        <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                          Hiển thị: {formGioDangTai || '00:00'} (Đêm qua {prevShort})
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setFormDangTaiDemQua(false)}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                          !formDangTaiDemQua
                            ? 'border-blue-500 bg-blue-50 text-blue-800 shadow-2xs'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        ☀️ Trong ngày ({todayShort})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormDangTaiDemQua(true)}
                        className={`rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                          formDangTaiDemQua
                            ? 'border-indigo-500 bg-indigo-600 text-white shadow-2xs'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-indigo-50'
                        }`}
                      >
                        🌙 Tối đêm qua ({prevShort})
                      </button>
                    </div>
                  </div>
                );
              })()}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nhà Cung Cấp / Nhóm Khách Hàng{' '}
                  <span className="text-slate-400 font-normal">
                    (Tự chuẩn hóa in hoa theo 119 khách hàng lúa tươi)
                  </span>
                </label>
                <CustomerCombobox
                  value={formNhaCungCap}
                  onChange={setFormNhaCungCap}
                  todaySuppliers={uniqueSuppliersWithCount}
                  placeholder="VD: a lâm tây ninh -> Tự đổi LÂM TÂY NINH"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Loại Lúa</label>
                  <input
                    type="text"
                    value={formLoaiLua}
                    onChange={(e) => setFormLoaiLua(e.target.value)}
                    placeholder="VD: 5451, OM18, Đài Thơm"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Ước Lượng Tính Của Khách (Kg)
                  </label>
                  <input
                    type="text"
                    value={formSoLuong}
                    onChange={(e) => setFormSoLuong(e.target.value)}
                    placeholder="VD: 32000 hoặc 32 tấn"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Tài Xế (Chọn từ danh bạ thông minh)
                  </label>
                  <DriverCombobox
                    value={formTenTaiXe}
                    phoneValue={formSdtTaiXe}
                    onSelect={(name, phone) => {
                      setFormTenTaiXe(name);
                      if (phone) setFormSdtTaiXe(phone);
                    }}
                    onPhoneChange={(phone) => setFormSdtTaiXe(phone)}
                    placeholder="Gõ tên tài xế (không dấu)..."
                    inputClassName="text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    SĐT Tài Xế <span className="text-blue-600 font-semibold">(tự động ra khi chọn)</span>
                  </label>
                  <input
                    type="text"
                    value={formSdtTaiXe}
                    onChange={(e) => setFormSdtTaiXe(e.target.value)}
                    placeholder="VD: 0987778797"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {editingTruck && (
                <div className="rounded-2xl bg-indigo-50/60 p-3.5 border border-indigo-100 space-y-3">
                  <p className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                    <span>⚖️</span>
                    <span>Thông Tin Cân Thực Tế (Tự động từ phiếu cân hoặc sửa tay)</span>
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Ngày Cân (Hàng bên dưới)
                      </label>
                      <input
                        type="text"
                        value={formNgayCan}
                        onChange={(e) => setFormNgayCan(e.target.value)}
                        placeholder="VD: 20/11/2026"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Giờ Cân Xong (Mốc 24h: 00:00 - 23:59)
                      </label>
                      <input
                        type="text"
                        value={formGioCan}
                        onChange={(e) => setFormGioCan(e.target.value)}
                        placeholder="VD: 03:15 hoặc 14:41:23"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono text-slate-900 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {editingTruck &&
                (editingTruck.canHopLeSTT === false ||
                  editingTruck.trangThai === 'sai_stt' ||
                  editingTruck.daChapNhanHopLe) && (
                  <div
                    className={`rounded-2xl p-3.5 border transition-all ${
                      formDaChapNhanHopLe
                        ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950'
                        : 'bg-rose-50 border-rose-300 text-rose-950'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2">
                        <span className="text-base">{formDaChapNhanHopLe ? '✅' : '⚠️'}</span>
                        <div>
                          <div className="text-xs font-bold">
                            {formDaChapNhanHopLe
                              ? 'Đã chấp nhận hợp lệ (Ghi chú và trạng thái hiển thị bình thường)'
                              : 'Xe này đang có cảnh báo Cân Lệch Thứ Tự STT'}
                          </div>
                          {!formDaChapNhanHopLe && editingTruck.canhBaoSTT && (
                            <div className="text-[11px] font-medium text-rose-700 mt-0.5">
                              {editingTruck.canhBaoSTT}
                            </div>
                          )}
                        </div>
                      </div>
                      <label className="inline-flex items-center gap-2 cursor-pointer bg-white px-3 py-1.5 rounded-xl border border-slate-300 shadow-2xs shrink-0 hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={formDaChapNhanHopLe}
                          onChange={(e) => setFormDaChapNhanHopLe(e.target.checked)}
                          className="rounded text-emerald-600 focus:ring-emerald-500 h-4 w-4 cursor-pointer"
                        />
                        <span className="text-xs font-bold text-slate-800">
                          {formDaChapNhanHopLe ? 'Đã duyệt' : 'Chấp nhận hợp lệ'}
                        </span>
                      </label>
                    </div>
                  </div>
                )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Ghi Chú</label>
                <textarea
                  value={formGhiChu}
                  onChange={(e) => setFormGhiChu(e.target.value)}
                  placeholder="Ghi chú thêm về xe, khách hàng..."
                  rows={2}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-500/20 cursor-pointer"
                >
                  {editingTruck ? 'Lưu Thay Đổi' : 'Xác Nhận Đăng Tài'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL BÁO CÁO ZALO NHANH (TRƯA 11H30 & CHIỀU 17H00) */}
      {showZaloReportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-3xl bg-white p-6 sm:p-7 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2">
                <span className="text-2xl">📱</span>
                <div>
                  <h3 className="text-lg font-black text-slate-900">Báo Cáo Zalo Nhanh</h3>
                  <p className="text-xs text-slate-500">Định dạng chuẩn gửi Ban Giám Đốc &amp; Nhóm Điều Phối</p>
                </div>
              </div>
              <button
                onClick={() => setShowZaloReportModal(false)}
                className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Chọn Ca Báo Cáo: 24H, Trưa 11h30 vs Chiều 17h00 */}
            <div className="mt-4 grid grid-cols-3 rounded-2xl bg-slate-100 p-1.5 gap-1.5">
              <button
                type="button"
                onClick={() => handleChangeZaloShift('24h', false)}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all cursor-pointer ${
                  zaloReportShift === '24h'
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                <span>🌙</span>
                <span>Trọn Vẹn 24H</span>
              </button>

              <button
                type="button"
                onClick={() => handleChangeZaloShift('trua', zaloReportOnlyMorning)}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all cursor-pointer ${
                  zaloReportShift === 'trua'
                    ? 'bg-amber-500 text-white shadow-md shadow-amber-500/20'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                <span>☀️</span>
                <span>Ca Trưa (11h30)</span>
              </button>

              <button
                type="button"
                onClick={() => handleChangeZaloShift('chieu', false)}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all cursor-pointer ${
                  zaloReportShift === 'chieu'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                <span>🌅</span>
                <span>Ca Chiều (17h00)</span>
              </button>
            </div>

            {/* Tùy chọn lọc ca sáng cho ca trưa */}
            {zaloReportShift === 'trua' && (
              <div className="mt-3 flex items-center justify-between bg-amber-50 rounded-xl px-3.5 py-2 border border-amber-200 text-xs">
                <label className="flex items-center gap-2 text-amber-900 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={zaloReportOnlyMorning}
                    onChange={(e) => handleChangeZaloShift('trua', e.target.checked)}
                    className="h-4 w-4 rounded border-amber-300 text-amber-600 focus:ring-amber-500"
                  />
                  <span>Chỉ tính các xe đăng tài trước 11:30</span>
                </label>
                <span className="text-[11px] text-amber-700">
                  {zaloReportOnlyMorning ? 'Đang lọc trước 11h30' : 'Đang tính tất cả xe'}
                </span>
              </div>
            )}

            {/* Vùng xem trước và cho phép sửa văn bản */}
            <div className="mt-4">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-slate-700">
                  Nội dung tin nhắn (bạn có thể gõ thêm ghi chú nếu cần):
                </span>
                <button
                  type="button"
                  onClick={() => setZaloReportText(generateZaloReport(zaloReportShift, zaloReportOnlyMorning))}
                  className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  🔄 Tạo lại mẫu gốc
                </button>
              </div>
              <textarea
                value={zaloReportText}
                onChange={(e) => setZaloReportText(e.target.value)}
                rows={8}
                className="w-full rounded-2xl border border-slate-300 bg-slate-50 p-3.5 font-mono text-xs text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none shadow-inner leading-relaxed"
              />
              <div className="mt-2.5">
                <span className="block text-[11px] font-bold text-slate-500 mb-1">
                  Xem trước màu sắc khi dán vào Zalo PC:
                </span>
                <div
                  className="rounded-2xl border border-emerald-200 bg-white p-3.5 text-xs leading-relaxed shadow-2xs max-h-44 overflow-y-auto select-all"
                  dangerouslySetInnerHTML={{ __html: zaloReportHtml }}
                />
              </div>
            </div>

            {/* Các nút hành động */}
            <div className="mt-5 flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <span className="text-[11px] text-slate-400">
                💡 Bấm copy xong chỉ cần qua Zalo ấn <strong>Ctrl + V</strong> để gửi.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowZaloReportModal(false)}
                  className="rounded-xl px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  onClick={handleCopyZaloReport}
                  className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 px-5 py-2.5 text-xs font-bold text-white shadow-md shadow-emerald-500/20 active:scale-95 cursor-pointer"
                >
                  <span>📋</span>
                  <span>Sao Chép Vào Zalo</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL THÊM NHANH HÀNG LOẠT (PASTE TỪ ZALO) */}
      {showBulkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-3xl bg-white p-6 sm:p-8 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">📋 Dán Danh Sách Nhanh Từ Zalo / Excel</h3>
                <p className="text-xs text-slate-500">Mỗi xe trên 1 dòng, hệ thống tự động bóc tách biển số &amp; sản lượng</p>
              </div>
              <button
                onClick={() => setShowBulkModal(false)}
                className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="rounded-2xl bg-blue-50/80 p-3.5 border border-blue-200 text-xs text-blue-900">
                <p className="font-bold mb-1">💡 Mẹo dán định dạng:</p>
                <p>Bạn có thể copy danh sách xe từ Zalo, ví dụ:</p>
                <code className="block bg-white p-2 rounded-lg mt-1 font-mono text-[11px] text-slate-700 border border-blue-100">
                  70H-03268 32 tấn 5451 Tài A Lâm 0987778797<br />
                  66C-12345 30 tấn OM18 Tài Nam<br />
                  68C-54321 35000 5451
                </code>
              </div>

              <textarea
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder="Dán nội dung danh sách xe vào đây..."
                rows={8}
                className="w-full rounded-2xl border border-slate-300 p-3.5 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
              />

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowBulkModal(false)}
                  className="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={handleBulkAdd}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-500/20 cursor-pointer"
                >
                  Tự Động Thêm Vào Danh Sách
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL KẾT QUẢ QUÉT PHIẾU CÂN VÀ CẢNH BÁO THỨ TỰ */}
      {showScanResultModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-3xl bg-white p-6 sm:p-8 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">📷 Kết Quả Quét Phiếu Cân Bằng AI</h3>
                <p className="text-xs text-slate-500">Đối soát thứ tự STT và cập nhật tự động vào bảng</p>
              </div>
              <button
                onClick={() => setShowScanResultModal(false)}
                className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="mt-5 space-y-4 max-h-[60vh] overflow-y-auto pr-1">
              {scanResults.map((res, idx) => (
                <div
                  key={idx}
                  className={`rounded-2xl p-4 border transition-all ${
                    !res.success
                      ? 'bg-rose-50 border-rose-300'
                      : !res.isValidOrder
                      ? 'bg-amber-50 border-amber-300'
                      : 'bg-emerald-50 border-emerald-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-base font-bold">
                          {!res.success ? '❌' : !res.isValidOrder ? '⚠️' : '✅'}
                        </span>
                        <span className="font-bold text-sm text-slate-900">
                          {res.phieu?.soXe ? `Xe ${res.phieu.soXe}` : res.fileName}
                        </span>
                        {res.phieu?.soPhieu && (
                          <span className="rounded-md bg-blue-100 px-2 py-0.5 text-xs font-mono font-bold text-blue-800">
                            Số phiếu: #{res.phieu.soPhieu}
                          </span>
                        )}
                      </div>

                      {/* Thông báo cảnh báo nổi bật */}
                      {res.warningMessage && (
                        <div className="mt-2.5 rounded-xl bg-rose-100/80 p-3 text-xs font-bold text-rose-900 border border-rose-200 space-y-2">
                          <div>{res.warningMessage}</div>
                          {(() => {
                            const targetTruck =
                              res.updatedXe ||
                              (res.phieu?.soXe
                                ? items.find((t) => arePlatesMatching(t.bienSoXe, res.phieu!.soXe!))
                                : undefined);
                            if (!targetTruck) return null;
                            return (
                              <button
                                type="button"
                                onClick={async () => {
                                  await handleAcceptValidOrder(targetTruck.id, true);
                                  setScanResults((prev) =>
                                    prev.map((s, i) =>
                                      i === idx
                                        ? { ...s, isValidOrder: true, warningMessage: undefined }
                                        : s
                                    )
                                  );
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-xs font-bold shadow-xs cursor-pointer transition-all"
                              >
                                <span>✓</span>
                                <span>Chấp nhận trường hợp này hợp lệ (Bỏ cảnh báo đỏ)</span>
                              </button>
                            );
                          })()}
                        </div>
                      )}

                      {/* Chi tiết dữ liệu đã bóc tách & tự động điền */}
                      {res.phieu && (
                        <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs text-slate-700 bg-white/70 p-2.5 rounded-xl border border-slate-200/60 font-medium">
                          <div>
                            <span className="text-slate-400">Trọng lượng hàng: </span>
                            <span className="font-bold text-emerald-700">
                              {res.phieu.tlHangKg ? res.phieu.tlHangKg.toLocaleString('vi-VN') : 0} kg
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400">Trọng lượng xe: </span>
                            <span>{res.phieu.tlXeKg ? res.phieu.tlXeKg.toLocaleString('vi-VN') : 0} kg</span>
                          </div>
                          <div>
                            <span className="text-slate-400">Xe + hàng: </span>
                            <span>{res.phieu.tlXeHangKg ? res.phieu.tlXeHangKg.toLocaleString('vi-VN') : 0} kg</span>
                          </div>
                          {res.phieu.loaiHang && (
                            <div>
                              <span className="text-slate-400">Loại hàng: </span>
                              <span className="font-bold">{res.phieu.loaiHang}</span>
                            </div>
                          )}
                          {res.phieu.khachHang && (
                            <div>
                              <span className="text-slate-400">Khách hàng: </span>
                              <span>{res.phieu.khachHang}</span>
                            </div>
                          )}
                          {(res.phieu.ngayCan || res.phieu.ngayGioCan) && (
                            <div>
                              <span className="text-slate-400">Ngày cân: </span>
                              <span className="font-semibold text-slate-900">
                                {res.phieu.ngayCan || (res.phieu.ngayGioCan?.includes(' ') ? res.phieu.ngayGioCan.split(' ')[0] : res.phieu.ngayGioCan)}
                              </span>
                            </div>
                          )}
                          {(res.phieu.gioCan || res.phieu.ngayGioCan) && (
                            <div>
                              <span className="text-slate-400">Giờ cân (hàng dưới): </span>
                              <span className="font-bold text-indigo-700">
                                {res.phieu.gioCan || (res.phieu.ngayGioCan?.includes(' ') ? res.phieu.ngayGioCan.split(' ')[1] : res.phieu.ngayGioCan)}
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Ghi nhận tự động điền hoặc Ghép tay khi sai/lệch biển số */}
                      {res.matched && (
                        <div className="mt-2 text-xs font-semibold text-emerald-800">
                          ✓ Đã tự động điền thông tin cân vào đúng biển số xe{' '}
                          {res.updatedXe?.bienSoXe || res.phieu?.soXe} trên bảng đăng tài.
                        </div>
                      )}

                      {!res.matched && res.phieu && (
                        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50/90 p-3 space-y-2.5">
                          <div className="text-xs font-bold text-amber-950">
                            🔗 Biển số chưa khớp tuyệt đối (có thể gõ nhầm 1-2 số như 0/8, 1/7)? Chọn xe để ghép phiếu ngay:
                          </div>

                          {res.suggestedMatches && res.suggestedMatches.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {res.suggestedMatches.map((m) => (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => void handleManualLinkSlipToTruck(idx, m.id)}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition cursor-pointer"
                                >
                                  <span>🔗</span>
                                  <span>
                                    Khớp STT {m.stt} · {m.bienSoXe}
                                    {m.nhaCungCap ? ` (${m.nhaCungCap})` : ''}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}

                          {items.length > 0 && (
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={manualMatchSelection[idx] || ''}
                                onChange={(e) =>
                                  setManualMatchSelection((prev) => ({ ...prev, [idx]: e.target.value }))
                                }
                                className="flex-1 min-w-[200px] rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                              >
                                <option value="">-- Hoặc chọn xe khác trong danh sách --</option>
                                {items.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    STT {t.stt} · {t.bienSoXe}
                                    {t.nhaCungCap ? ` - ${t.nhaCungCap}` : ''} (
                                    {t.trangThai === 'cho_can' ? 'Chờ cân' : 'Đã cân'})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={!manualMatchSelection[idx]}
                                onClick={() =>
                                  void handleManualLinkSlipToTruck(idx, manualMatchSelection[idx])
                                }
                                className="rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                              >
                                Ghép vào xe này
                              </button>
                            </div>
                          )}

                          {res.phieu.soXe && (
                            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-900 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={manualMatchFixPlate}
                                onChange={(e) => setManualMatchFixPlate(e.target.checked)}
                                className="h-3.5 w-3.5 rounded border-amber-400 accent-blue-600"
                              />
                              <span>Cập nhật luôn biển số trên bảng thành {res.phieu.soXe}</span>
                            </label>
                          )}
                        </div>
                      )}

                      {res.error && (
                        <div className="mt-2 text-xs text-rose-700 font-semibold">
                          Lỗi: {res.error}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 flex justify-end border-t border-slate-100 pt-4">
              <button
                onClick={() => setShowScanResultModal(false)}
                className="rounded-xl bg-slate-900 hover:bg-slate-800 px-6 py-2.5 text-xs font-bold text-white shadow-md cursor-pointer"
              >
                Đã hiểu &amp; Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL XEM TRƯỚC VÀ SOÁT LỖI SỔ ĐĂNG TÀI VIẾT TAY (AI OCR) */}
      {showLogPreviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-2 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-7xl max-h-[95vh] rounded-3xl bg-white p-5 sm:p-7 shadow-2xl flex flex-col overflow-hidden">
            {/* Header Modal */}
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xl">📋</span>
                  <h3 className="text-lg font-black text-slate-900">
                    Đối Chiếu &amp; Soát Lỗi Sổ Đăng Tài Viết Tay
                  </h3>
                  <span className="rounded-full bg-blue-100 text-blue-800 text-xs px-2.5 py-0.5 font-bold">
                    {logPreviewItems.length} xe
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Quét ảnh để hỗ trợ nhập nhanh - Hãy đối chiếu với ảnh gốc và sửa các ô nghi ngờ trước khi lưu
                </p>
              </div>
              <button
                onClick={() => setShowLogPreviewModal(false)}
                className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Banner Hướng Dẫn & Quy Tắc Kiểm Soát Rủi Ro */}
            <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-2xl bg-slate-50 p-3 border border-slate-200 text-xs text-slate-700">
              <div className="flex items-start gap-2">
                <span className="text-rose-600 font-bold">🔴 Tô đỏ:</span>
                <span>
                  <strong>Sai định dạng biển số VN</strong> (Regex <code className="bg-rose-100 text-rose-800 px-1 py-0.5 rounded">^\d&#123;2&#125;[A-Z]...</code>) hoặc thiếu tỉnh như 00463, 03773.
                </span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-amber-600 font-bold">🟡 Tô vàng:</span>
                <span>
                  <strong>Nghi ngờ nét chữ</strong> các cặp số dễ nhầm: <strong>1/7, 0/6, 3/8, 4/9</strong>. Vui lòng soi lại ảnh!
                </span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-blue-600 font-bold">⚖️ Chuẩn hóa tải:</span>
                <span>
                  Tự động đổi <strong>34T / 34 tấn</strong> thành <strong>34.000 kg</strong> (số nguyên).
                </span>
              </div>
            </div>

            {/* Split Screen Container: Bên Trái Ảnh Gốc - Bên Phải Bảng Sửa Dữ Liệu */}
            <div className="mt-4 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 overflow-hidden min-h-[480px]">
              {/* CỘT TRÁI: ẢNH CHỤP SỔ GỐC (CÓ ZOOM & PAN) */}
              <div className="lg:col-span-5 flex flex-col rounded-2xl border border-slate-200 bg-slate-900 overflow-hidden relative">
                {/* Thanh điều khiển Zoom */}
                <div className="flex items-center justify-between bg-slate-800/90 px-3 py-2 text-xs text-white z-10">
                  <span className="font-bold flex items-center gap-1.5">
                    <span>🖼️ Ảnh sổ gốc</span>
                    <span className="text-slate-400 text-[11px]">
                      {logImageRotation !== 0 ? `(${logImageRotation}°)` : ''} ({Math.round(logImageZoom * 100)}%)
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLogImageRotation((r) => (r - 90 + 360) % 360)}
                      className="rounded-lg bg-slate-700 hover:bg-slate-600 px-2 py-1 text-xs font-bold text-white cursor-pointer"
                      title="Xoay trái (-90°)"
                    >
                      ⟲ Trái
                    </button>
                    <button
                      type="button"
                      onClick={() => setLogImageRotation((r) => (r + 90) % 360)}
                      className="rounded-lg bg-blue-600 hover:bg-blue-500 px-2 py-1 text-xs font-bold text-white cursor-pointer shadow-xs"
                      title="Xoay phải (+90°)"
                    >
                      ⟳ Phải
                    </button>
                    <button
                      type="button"
                      onClick={() => setLogImageZoom((z) => Math.max(0.5, z - 0.25))}
                      className="rounded-lg bg-slate-700 hover:bg-slate-600 px-2 py-1 text-xs font-bold cursor-pointer"
                      title="Thu nhỏ"
                    >
                      ➖
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLogImageZoom(1);
                        setLogImageRotation(0);
                      }}
                      className="rounded-lg bg-slate-700 hover:bg-slate-600 px-2 py-1 text-xs font-bold cursor-pointer"
                      title="Đặt lại góc xoay và kích thước"
                    >
                      100%
                    </button>
                    <button
                      type="button"
                      onClick={() => setLogImageZoom((z) => Math.min(3, z + 0.25))}
                      className="rounded-lg bg-slate-700 hover:bg-slate-600 px-2 py-1 text-xs font-bold cursor-pointer"
                      title="Phóng to"
                    >
                      ➕
                    </button>
                  </div>
                </div>

                {/* Vùng hiển thị ảnh có cuộn */}
                <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-slate-950">
                  {logPreviewImage ? (
                    <div
                      style={{
                        transform: `scale(${logImageZoom}) rotate(${logImageRotation}deg)`,
                        transformOrigin: 'center center',
                        transition: 'transform 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
                      }}
                      className="w-full flex justify-center items-center"
                    >
                      <Image
                        src={logPreviewImage}
                        alt="Ảnh sổ đăng tài gốc"
                        width={800}
                        height={1200}
                        unoptimized
                        className="max-w-full h-auto object-contain rounded-lg shadow-lg select-none"
                      />
                    </div>
                  ) : (
                    <span className="text-slate-400 text-xs">Không có ảnh xem trước</span>
                  )}
                </div>
              </div>

              {/* CỘT PHẢI: BẢNG SỬA TAY VÀ SOÁT LỖI TRỰC TIẾP */}
              <div className="lg:col-span-7 flex flex-col rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <div className="flex items-center justify-between bg-slate-100 px-4 py-2.5 border-b border-slate-200">
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-2">
                    <span>✏️ Bảng Dữ Liệu Sửa Trực Tiếp</span>
                    <span className="text-slate-500 font-normal">
                      (Click ô để sửa - Biển số sai sẽ tự động mất đỏ khi gõ đúng)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddLogItem}
                    className="flex items-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1 text-xs font-bold cursor-pointer"
                  >
                    <span>+ Thêm Dòng</span>
                  </button>
                </div>

                <div className="flex-1 overflow-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
                      <tr className="text-slate-600 font-bold">
                        <th className="py-2.5 px-2 text-center w-12">STT</th>
                        <th className="py-2.5 px-2 text-center w-16">Giờ</th>
                        <th className="py-2.5 px-3 w-36">
                          Biển Số Xe <span className="text-rose-500">*</span>
                        </th>
                        <th className="py-2.5 px-2 w-32">Nhà Cung Cấp</th>
                        <th className="py-2.5 px-2 w-20">Lúa</th>
                        <th className="py-2.5 px-3 text-right w-28">Ước Tính (Kg)</th>
                        <th className="py-2.5 px-2">Tài Xế</th>
                        <th className="py-2.5 px-2">SĐT</th>
                        <th className="py-2.5 px-2 w-24">Cảnh Báo</th>
                        <th className="py-2.5 px-2 text-center w-10">Xóa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {logPreviewItems.map((item, idx) => {
                        const isInvalidPlate = !item.isValidPlate;
                        const isUncertainPlate = item.uncertainFields.includes('bienSoXe');

                        return (
                          <tr key={item.tempId} className="hover:bg-slate-50/70">
                            {/* STT */}
                            <td className="py-2 px-1 text-center">
                              <input
                                type="number"
                                min={1}
                                value={item.stt}
                                onChange={(e) =>
                                  handleLogItemChange(item.tempId, 'stt', parseInt(e.target.value, 10) || idx + 1)
                                }
                                className="w-10 text-center font-bold text-xs bg-slate-100 rounded-md py-1 border border-slate-200"
                              />
                            </td>

                            {/* Giờ đăng tài */}
                            <td className="py-2 px-1 text-center">
                              <div className="flex flex-col items-center gap-1">
                                <input
                                  type="text"
                                  value={item.gioDangTai}
                                  onChange={(e) => handleLogItemChange(item.tempId, 'gioDangTai', e.target.value)}
                                  className="w-14 text-center text-xs bg-slate-50 rounded-md py-1 border border-slate-200"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleLogItemChange(item.tempId, 'dangTaiDemQua', !item.dangTaiDemQua)
                                  }
                                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                                    item.dangTaiDemQua
                                      ? 'bg-indigo-600 text-white'
                                      : 'bg-slate-100 text-slate-600 hover:bg-indigo-50'
                                  }`}
                                  title="Bấm để đánh dấu xe này đăng tài vào tối đêm qua"
                                >
                                  {item.dangTaiDemQua ? '🌙 Đêm qua' : '☀️ Hôm nay'}
                                </button>
                              </div>
                            </td>

                            {/* Biển số xe (TÔ ĐỎ NẾU SAI REGEX, TÔ VÀNG NẾU NGHI NGỜ 1/7, 0/6, 3/8, 4/9) */}
                            <td className="py-2 px-2">
                              <div className="relative">
                                <input
                                  type="text"
                                  value={item.bienSoXe}
                                  onChange={(e) =>
                                    handleLogItemChange(item.tempId, 'bienSoXe', e.target.value.toUpperCase())
                                  }
                                  placeholder="VD: 70H-03268"
                                  className={`w-full font-mono text-xs font-bold rounded-lg px-2.5 py-1.5 uppercase transition-all ${
                                    isInvalidPlate
                                      ? 'bg-rose-100 border-2 border-rose-500 text-rose-950 ring-2 ring-rose-200'
                                      : isUncertainPlate
                                      ? 'bg-amber-100 border-2 border-amber-500 text-amber-950 ring-2 ring-amber-200'
                                      : 'bg-white border border-slate-300 text-slate-900 focus:border-blue-500'
                                  }`}
                                />
                                {isInvalidPlate && (
                                  <span
                                    title="Biển số chưa đúng định dạng chuẩn xe VN (^\d{2}[A-Z]...)"
                                    className="absolute -top-2 right-1 rounded-full bg-rose-600 text-white text-[9px] px-1 font-bold"
                                  >
                                    Sai Regex
                                  </span>
                                )}
                                {!isInvalidPlate && isUncertainPlate && (
                                  <span
                                    title={item.canhBao || 'Nghi ngờ nét chữ 1/7, 0/6, 3/8, 4/9'}
                                    className="absolute -top-2 right-1 rounded-full bg-amber-600 text-white text-[9px] px-1 font-bold"
                                  >
                                    Soi lại
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Nhà Cung Cấp (Khách hàng) */}
                            <td className="py-2 px-1">
                              <input
                                type="text"
                                value={item.nhaCungCap || ''}
                                onChange={(e) => handleLogItemChange(item.tempId, 'nhaCungCap', e.target.value)}
                                placeholder="Khách hàng/NCC"
                                className="w-full text-xs bg-white rounded-md px-1.5 py-1 border border-slate-200"
                              />
                            </td>

                            {/* Loại lúa */}
                            <td className="py-2 px-1">
                              <input
                                type="text"
                                value={item.loaiLua}
                                onChange={(e) => handleLogItemChange(item.tempId, 'loaiLua', e.target.value)}
                                className="w-full text-xs font-semibold bg-white rounded-md px-1.5 py-1 border border-slate-200"
                              />
                            </td>

                            {/* Số lượng ước tính (Tự động chuẩn hóa tấn -> kg) */}
                            <td className="py-2 px-2 text-right">
                              <input
                                type="text"
                                value={item.soLuongUocTinh ? item.soLuongUocTinh.toLocaleString('vi-VN') : ''}
                                onChange={(e) =>
                                  handleLogItemChange(item.tempId, 'soLuongUocTinh', e.target.value)
                                }
                                placeholder="VD: 34T hoặc 34000"
                                className="w-full text-right text-xs font-bold bg-white rounded-md px-2 py-1 border border-slate-200 text-slate-800"
                              />
                            </td>

                            {/* Tên tài xế (Combobox tìm kiếm & thêm danh bạ tại chỗ) */}
                            <td className="py-2 px-1 min-w-[150px]">
                              <DriverCombobox
                                value={item.tenTaiXe || ''}
                                phoneValue={item.sdtTaiXe || ''}
                                onSelect={(name, phone) => {
                                  handleLogItemChange(item.tempId, 'tenTaiXe', name);
                                  if (phone) handleLogItemChange(item.tempId, 'sdtTaiXe', phone);
                                }}
                                onPhoneChange={(phone) => handleLogItemChange(item.tempId, 'sdtTaiXe', phone)}
                                placeholder="Tài xế..."
                                inputClassName="py-1 px-2 text-xs"
                              />
                            </td>

                            {/* SĐT */}
                            <td className="py-2 px-1 w-28">
                              <input
                                type="text"
                                value={item.sdtTaiXe || ''}
                                onChange={(e) => handleLogItemChange(item.tempId, 'sdtTaiXe', e.target.value)}
                                placeholder="SĐT"
                                className="w-full text-xs font-mono bg-white rounded-md px-1.5 py-1 border border-slate-200"
                              />
                            </td>

                            {/* Cảnh báo ghi chú nếu có */}
                            <td className="py-2 px-2">
                              {item.canhBao ? (
                                <span className="text-[10px] text-amber-800 font-semibold leading-tight line-clamp-2" title={item.canhBao}>
                                  ⚠️ {item.canhBao}
                                </span>
                              ) : (
                                <span className="text-[10px] text-emerald-700 font-bold">✓ Rõ nét</span>
                              )}
                            </td>

                            {/* Nút xóa dòng */}
                            <td className="py-2 px-1 text-center">
                              <button
                                type="button"
                                onClick={() => handleDeleteLogItem(item.tempId)}
                                className="text-slate-400 hover:text-rose-600 rounded p-1"
                                title="Xóa dòng này"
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

            {/* Footer Modal: Tổng kết & Nút Xác Nhận */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
              <div className="flex items-center gap-3 text-xs">
                <span className="font-bold text-slate-700">
                  Tổng cộng: <strong className="text-blue-700 font-black">{logPreviewItems.length} xe</strong>
                </span>
                {logPreviewItems.some((x) => !x.isValidPlate) && (
                  <span className="rounded-md bg-rose-100 text-rose-800 px-2.5 py-0.5 font-bold">
                    ⚠️ Có {logPreviewItems.filter((x) => !x.isValidPlate).length} xe chưa khớp định dạng biển số VN
                  </span>
                )}
                {logPreviewItems.some((x) => x.uncertainFields.length > 0) && (
                  <span className="rounded-md bg-amber-100 text-amber-900 px-2.5 py-0.5 font-bold">
                    🟡 Có {logPreviewItems.filter((x) => x.uncertainFields.length > 0).length} ô nghi ngờ nét chữ viết tay
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowLogPreviewModal(false)}
                  className="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Hủy Bỏ
                </button>
                <button
                  type="button"
                  onClick={handleConfirmLogItems}
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-emerald-600/30 transition-all active:scale-95 cursor-pointer"
                >
                  ✅ Xác Nhận Đăng Tài ({logPreviewItems.length} Xe) Vào Hệ Thống
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL SỬA & GHÉP TÊN NHÀ CUNG CẤP CHO XE */}
      {showSupplierModal && supplierModalTruck && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2">
                <span className="text-2xl">🏢</span>
                <div>
                  <h3 className="font-black text-slate-900 text-base">Sửa &amp; Ghép Tên Nhà Cung Cấp</h3>
                  <p className="text-xs text-slate-500">
                    Sửa riêng cho xe này hoặc gộp/ghép hàng loạt cho toàn bộ xe
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSupplierModal(false)}
                className="text-slate-400 hover:text-slate-600 rounded-lg p-1 text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Thông tin xe hiện tại */}
            <div className="mb-4 rounded-2xl bg-amber-50/70 border border-amber-200/80 p-3.5 text-xs text-amber-950 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span>🚛 Biển số xe: <strong className="font-mono bg-white px-2 py-0.5 rounded-md border border-amber-200 text-slate-900">{supplierModalTruck.bienSoXe}</strong></span>
                <span>•</span>
                <span>STT: <strong className="bg-slate-900 text-white px-2 py-0.5 rounded-md font-mono">#{supplierModalTruck.stt}</strong></span>
              </div>
              <div>
                Tên NCC hiện tại: <strong className="text-amber-900 font-bold">{supplierModalCurrentName || '(Chưa có tên)'}</strong>
              </div>
            </div>

            <div className="space-y-4 mb-6">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Tên Nhà Cung Cấp Mới (hoặc bấm chọn gợi ý bên dưới để ghép):
                </label>
                <input
                  type="text"
                  value={supplierModalNewName}
                  onChange={(e) => setSupplierModalNewName(e.target.value)}
                  placeholder="Nhập tên NCC chuẩn (VD: A LAM TAY NINH)"
                  autoFocus
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-amber-500 focus:ring-2 focus:ring-amber-100 outline-none"
                />
              </div>

              {/* Danh sách các NCC đã có trong ngày để bấm 1 click ghép tên */}
              {uniqueSuppliersWithCount.length > 0 && (
                <div>
                  <span className="block text-[11px] font-bold text-slate-500 mb-1.5">
                    💡 Bấm chọn nhanh để ghép vào NCC đã có:
                  </span>
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1 bg-slate-50 rounded-xl border border-slate-100">
                    {uniqueSuppliersWithCount.map((ncc) => (
                      <button
                        key={ncc.name}
                        type="button"
                        onClick={() => setSupplierModalNewName(ncc.name)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                          supplierModalNewName.trim().toUpperCase() === ncc.name.toUpperCase()
                            ? 'bg-amber-600 text-white shadow-xs scale-105'
                            : 'bg-white hover:bg-amber-50 text-slate-700 border border-slate-200 hover:border-amber-300'
                        }`}
                      >
                        <span>🏢</span>
                        <span>{ncc.name}</span>
                        <span className="text-[10px] opacity-75 font-mono">({ncc.count} xe)</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Tùy chọn ghép hàng loạt nếu xe có tên cũ */}
              {supplierModalCurrentName && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={supplierModalApplyAll}
                      onChange={(e) => setSupplierModalApplyAll(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                    />
                    <div className="text-xs">
                      <span className="font-bold text-slate-900 block">
                        Ghép &amp; đổi tên cho TẤT CẢ các xe có tên cũ &quot;{supplierModalCurrentName}&quot;
                      </span>
                      <span className="text-slate-500 text-[11px] block mt-0.5">
                        (Hiện có {items.filter((x) => (x.nhaCungCap || x.khachHangCan || '').trim().toUpperCase() === supplierModalCurrentName.toUpperCase()).length} xe trong ngày đang có tên này)
                      </span>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer pt-2 border-t border-slate-200/80">
                    <input
                      type="checkbox"
                      checked={supplierModalSaveAsAlias}
                      onChange={(e) => setSupplierModalSaveAsAlias(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="text-xs">
                      <span className="font-bold text-blue-950 block">
                        💾 Lưu quy tắc ánh xạ vào CSDL
                      </span>
                      <span className="text-blue-800 text-[11px] block mt-0.5">
                        Ghi nhớ: Từ nay mọi phiếu cân hoặc xe có tên &quot;{supplierModalCurrentName}&quot; sẽ tự động đổi thành &quot;{supplierModalNewName || 'tên mới'}&quot;
                      </span>
                    </div>
                  </label>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowSupplierModal(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Hủy Bỏ
              </button>
              <button
                type="button"
                onClick={handleSaveSupplierModal}
                className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-5 py-2.5 text-xs font-bold cursor-pointer shadow-md shadow-amber-600/30 transition-all active:scale-95"
              >
                Xác Nhận &amp; Ghép Tên
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL GHÉP HÀNG LOẠT NHÀ CUNG CẤP TRONG NGÀY */}
      {showBulkSupplierMergeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2">
                <span className="text-2xl">🔄</span>
                <div>
                  <h3 className="font-black text-slate-900 text-base">Ghép &amp; Gộp Nhà Cung Cấp Trong Ngày</h3>
                  <p className="text-xs text-slate-500">
                    Gộp các tên viết sai hoặc tên khác nhau về một Nhà Cung Cấp chuẩn
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkSupplierMergeModal(false)}
                className="text-slate-400 hover:text-slate-600 rounded-lg p-1 text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 mb-6">
              {/* Bảng danh sách các NCC hiện có */}
              <div>
                <span className="block text-xs font-bold text-slate-700 mb-1.5">
                  Các Nhà Cung Cấp đang có trong ngày ({uniqueSuppliersWithCount.length}):
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto p-2 bg-slate-50 rounded-2xl border border-slate-200">
                  {uniqueSuppliersWithCount.map((ncc) => (
                    <div
                      key={ncc.name}
                      className="flex items-center justify-between bg-white px-3 py-1.5 rounded-xl border border-slate-200 text-xs shadow-2xs"
                    >
                      <span className="font-bold text-slate-800 truncate mr-2">🏢 {ncc.name}</span>
                      <span className="font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md text-[11px] shrink-0">
                        {ncc.count} xe
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Chọn NCC Nguồn cần ghép */}
              <div>
                <label className="block text-xs font-bold text-rose-700 mb-1">
                  1. Chọn Tên NCC Cần Ghép (Nguồn):
                </label>
                <select
                  value={mergeSourceSupplier}
                  onChange={(e) => setMergeSourceSupplier(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-900 focus:border-rose-500 focus:ring-2 focus:ring-rose-100 outline-none"
                >
                  {uniqueSuppliersWithCount.map((ncc) => (
                    <option key={ncc.name} value={ncc.name}>
                      {ncc.name} ({ncc.count} xe)
                    </option>
                  ))}
                </select>
              </div>

              {/* Chọn hoặc gõ NCC Đích */}
              <div>
                <label className="block text-xs font-bold text-emerald-700 mb-1">
                  2. Ghép / Gộp Vào NCC Đích (Tên chuẩn):
                </label>
                <div className="space-y-2">
                  <select
                    value={mergeTargetSupplier}
                    onChange={(e) => setMergeTargetSupplier(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 outline-none"
                  >
                    {uniqueSuppliersWithCount.map((ncc) => (
                      <option key={ncc.name} value={ncc.name}>
                        {ncc.name} ({ncc.count} xe)
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={mergeTargetSupplier}
                    onChange={(e) => setMergeTargetSupplier(e.target.value)}
                    placeholder="Hoặc gõ tên NCC đích mới..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-900 focus:border-emerald-500 outline-none"
                  />
                </div>
              </div>

              {mergeSourceSupplier && mergeTargetSupplier && mergeSourceSupplier !== mergeTargetSupplier && (
                <div className="space-y-2">
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                    ⚠️ <strong>Xác nhận hành động:</strong> Tất cả xe có tên &quot;<strong className="text-rose-700">{mergeSourceSupplier}</strong>&quot; sẽ được đổi và ghép về &quot;<strong className="text-emerald-700">{mergeTargetSupplier}</strong>&quot;.
                  </div>

                  <div className="rounded-xl bg-blue-50/80 border border-blue-200 p-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bulkMergeSaveAsAlias}
                        onChange={(e) => setBulkMergeSaveAsAlias(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <div className="text-xs">
                        <span className="font-bold text-blue-950 block">
                          💾 Ghi nhớ quy tắc này vào CSDL
                        </span>
                        <span className="text-blue-800 text-[11px] block mt-0.5">
                          Tự động chuyển đổi &quot;{mergeSourceSupplier}&quot; ➔ &quot;{mergeTargetSupplier}&quot; cho mọi phiếu cân quét sau này.
                        </span>
                      </div>
                    </label>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowBulkSupplierMergeModal(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={handleExecuteBulkSupplierMerge}
                disabled={!mergeSourceSupplier || !mergeTargetSupplier || mergeSourceSupplier === mergeTargetSupplier}
                className="rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white px-5 py-2.5 text-xs font-bold cursor-pointer shadow-md shadow-amber-600/30 transition-all active:scale-95 disabled:cursor-not-allowed"
              >
                Tiến Hành Ghép Tên
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ĐẢO VỊ TRÍ HÀNG XE TRÊN BẢNG (STT GỐC GIỮ NGUYÊN) */}
      {reorderingTruck && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2">
                <span className="text-xl">⇅</span>
                <h3 className="font-black text-slate-900 text-base">Đổi Vị Trí Hàng Trên Bảng</h3>
              </div>
              <button
                type="button"
                onClick={() => setReorderingTruck(null)}
                className="text-slate-400 hover:text-slate-600 rounded-lg p-1 text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="mb-4 rounded-2xl bg-blue-50/70 border border-blue-100 p-3.5 text-xs text-blue-900 space-y-1.5">
              <div className="font-bold flex items-center gap-2 text-blue-950 flex-wrap">
                <span>🚛 Biển số: <strong className="font-mono bg-white px-2 py-0.5 rounded-md border border-blue-200 text-slate-900">{reorderingTruck.bienSoXe}</strong></span>
                <span>•</span>
                <span>STT đăng tài: <strong className="bg-slate-900 text-white px-2 py-0.5 rounded-md font-mono">STT {reorderingTruck.stt}</strong></span>
              </div>
              <p className="text-blue-800">
                Vị trí hiện tại: Hàng số <strong>{items.findIndex((x) => x.id === reorderingTruck.id) + 1}</strong> trên tổng {items.length} xe.
              </p>
              <div className="text-slate-600 text-[11px] pt-1 border-t border-blue-100/60 leading-relaxed">
                💡 <em>STT đăng tài của xe (<strong>STT {reorderingTruck.stt}</strong>) sẽ được <strong>GIỮ NGUYÊN</strong>, chỉ vị trí hiển thị và thứ tự ưu tiên cân trên bảng được chuyển đến hàng bạn chọn.</em>
              </div>
            </div>

            <div className="space-y-3 mb-6">
              <label className="block text-xs font-bold text-slate-700">
                Chuyển xe này đến vị trí hàng số:
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={items.length}
                  value={targetRowInput}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setTargetRowInput(isNaN(val) ? 1 : val);
                  }}
                  className="w-24 text-center rounded-xl border border-slate-300 py-2 font-black text-xl text-blue-600 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
                />
                <span className="text-xs text-slate-500 font-semibold">/ Tổng cộng {items.length} hàng</span>
              </div>

              {/* Phím tắt chọn nhanh vị trí */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setTargetRowInput(1)}
                  className="rounded-lg bg-slate-100 hover:bg-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  ⬆ Lên đầu (Hàng 1)
                </button>
                <button
                  type="button"
                  onClick={() => setTargetRowInput((prev) => Math.max(1, prev - 1))}
                  className="rounded-lg bg-slate-100 hover:bg-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  ▲ Lên 1 hàng
                </button>
                <button
                  type="button"
                  onClick={() => setTargetRowInput((prev) => Math.min(items.length, prev + 1))}
                  className="rounded-lg bg-slate-100 hover:bg-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  ▼ Xuống 1 hàng
                </button>
                <button
                  type="button"
                  onClick={() => setTargetRowInput(items.length)}
                  className="rounded-lg bg-slate-100 hover:bg-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  ⬇ Xuống cuối (Hàng {items.length})
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setReorderingTruck(null)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Hủy Bỏ
              </button>
              <button
                type="button"
                onClick={() => handleConfirmReorder(targetRowInput)}
                className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 text-xs font-bold cursor-pointer shadow-md shadow-blue-600/30 transition-all active:scale-95"
              >
                Xác Nhận Chuyển Vị Trí
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL THƯ VIỆN ẢNH PHIẾU CÂN THEO NGÀY */}
      {showGalleryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-3 sm:p-6 overflow-hidden animate-fadeIn">
          <div className="relative w-full max-w-6xl max-h-[90vh] rounded-3xl bg-slate-900 border border-white/10 shadow-2xl flex flex-col overflow-hidden">
            {/* Gallery Header */}
            <div className="flex items-center justify-between bg-slate-800/95 px-6 py-4 border-b border-white/10 text-white">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-600/30 text-purple-300 text-xl ring-1 ring-purple-500/30">
                  🖼️
                </span>
                <div>
                  <h3 className="text-base sm:text-lg font-black flex items-center gap-2">
                    <span>Thư Viện Ảnh Phiếu Cân Ngày</span>
                    <span className="font-mono text-purple-300 underline">{formatDateVN(selectedDate)}</span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Tổng cộng: {itemsWithImage.length} phiếu cân đã chụp / quét
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGalleryModal(false)}
                className="rounded-xl bg-slate-700 hover:bg-slate-600 text-white px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors"
              >
                ✕ Đóng
              </button>
            </div>

            {/* Gallery Grid */}
            <div className="flex-1 overflow-y-auto p-6">
              {itemsWithImage.length === 0 ? (
                <div className="py-20 text-center text-slate-400">
                  <span className="text-4xl block mb-2">📸</span>
                  <p className="font-semibold text-slate-300">Chưa có ảnh phiếu cân nào được lưu cho ngày này</p>
                  <p className="text-xs text-slate-500 mt-1">Ảnh sẽ tự động xuất hiện khi bạn quét phiếu cân bằng AI hoặc chụp tải ảnh lên</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                  {itemsWithImage.map((truck) => (
                    <div
                      key={truck.id}
                      onClick={() => {
                        setViewingImage(truck.anhPhieuCan || null);
                        setViewingImageRotation(0);
                        setViewingImageZoom(1);
                      }}
                      className="group cursor-pointer rounded-2xl bg-slate-800 border border-slate-700 overflow-hidden hover:border-purple-500 hover:shadow-lg hover:shadow-purple-900/30 transition-all hover:scale-102 flex flex-col"
                    >
                      {/* Image Preview Container */}
                      <div className="relative aspect-[3/4] bg-slate-950 flex items-center justify-center overflow-hidden">
                        <img
                          src={truck.anhPhieuCan}
                          alt={`Phiếu cân ${truck.bienSoXe}`}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-60 group-hover:opacity-80 transition-opacity" />

                        {/* STT badge on top-left */}
                        <div className="absolute top-2 left-2 rounded-lg bg-black/70 backdrop-blur-xs px-2 py-0.5 text-[11px] font-black text-white border border-white/20">
                          STT {truck.stt}
                        </div>

                        {/* Hover hint */}
                        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <span className="rounded-xl bg-purple-600/90 text-white text-xs font-bold px-3 py-1.5 shadow-lg backdrop-blur-xs">
                            🔍 Phóng to
                          </span>
                        </div>
                      </div>

                      {/* Info Caption */}
                      <div className="p-3 space-y-1 bg-slate-850">
                        <div className="font-mono font-black text-xs text-white truncate">
                          🚛 {truck.bienSoXe}
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-emerald-400 font-bold font-mono">
                            {truck.tlHangKg ? `${truck.tlHangKg.toLocaleString('vi-VN')} kg` : 'Chờ cân'}
                          </span>
                          <span className="text-slate-400 text-[10px]">
                            {truck.gioCan || formatGioDangTaiDisplay(truck, selectedDate).fullText || ''}
                          </span>
                        </div>
                        {truck.nhaCungCap && (
                          <div className="text-[10px] text-slate-400 truncate">
                            🏢 {truck.nhaCungCap}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL XEM ẢNH PHIẾU CÂN GỐC (HỖ TRỢ XOAY TRÁI, XOAY PHẢI, PHÓNG TO, THU NHỎ) */}
      {viewingImage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-2 sm:p-5 overflow-hidden animate-fadeIn">
          <div className="relative w-full max-w-5xl h-[92vh] rounded-3xl bg-slate-900 border border-white/10 shadow-2xl flex flex-col overflow-hidden">
            {/* Thanh công cụ Toolbar trên đầu */}
            <div className="flex flex-wrap items-center justify-between bg-slate-800/95 px-4 py-3 border-b border-white/10 text-white z-10 gap-2">
              <div className="flex items-center gap-2">
                <span className="text-lg">🖼️</span>
                <span className="text-xs sm:text-sm font-bold">Xem Ảnh Phiếu Cân Gốc</span>
                <span className="rounded-md bg-slate-700 text-slate-300 text-[11px] px-2 py-0.5 font-mono">
                  {viewingImageRotation !== 0 ? `Xoay ${viewingImageRotation}°` : '0°'} | {Math.round(viewingImageZoom * 100)}%
                </span>
              </div>

              {/* Các nút thao tác xoay và phóng to thu nhỏ */}
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {/* Nút Xoay Trái (-90°) */}
                <button
                  type="button"
                  onClick={() => setViewingImageRotation((r) => (r - 90 + 360) % 360)}
                  className="flex items-center gap-1.5 rounded-xl bg-slate-700 hover:bg-slate-600 px-3 py-1.5 text-xs font-bold transition-all cursor-pointer text-white shadow-xs active:scale-95"
                  title="Xoay ngược chiều kim đồng hồ (-90°)"
                >
                  <span className="text-sm">⟲</span>
                  <span className="hidden sm:inline">Xoay Trái</span>
                </button>

                {/* Nút Xoay Phải (+90°) */}
                <button
                  type="button"
                  onClick={() => setViewingImageRotation((r) => (r + 90) % 360)}
                  className="flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-xs font-bold transition-all cursor-pointer text-white shadow-md shadow-blue-500/30 active:scale-95"
                  title="Xoay theo chiều kim đồng hồ (+90°)"
                >
                  <span className="text-sm">⟳</span>
                  <span className="hidden sm:inline">Xoay Phải</span>
                </button>

                <div className="h-4 w-px bg-slate-600 mx-1 hidden sm:block" />

                {/* Thu nhỏ */}
                <button
                  type="button"
                  onClick={() => setViewingImageZoom((z) => Math.max(0.4, z - 0.2))}
                  className="rounded-xl bg-slate-700 hover:bg-slate-600 px-2.5 py-1.5 text-xs font-bold cursor-pointer transition-colors"
                  title="Thu nhỏ"
                >
                  ➖
                </button>

                {/* Đặt lại */}
                <button
                  type="button"
                  onClick={() => {
                    setViewingImageZoom(1);
                    setViewingImageRotation(0);
                  }}
                  className="rounded-xl bg-slate-700 hover:bg-slate-600 px-2.5 py-1.5 text-xs font-bold cursor-pointer transition-colors"
                  title="Đặt lại góc xoay và kích thước ban đầu"
                >
                  Đặt lại
                </button>

                {/* Phóng to */}
                <button
                  type="button"
                  onClick={() => setViewingImageZoom((z) => Math.min(3, z + 0.2))}
                  className="rounded-xl bg-slate-700 hover:bg-slate-600 px-2.5 py-1.5 text-xs font-bold cursor-pointer transition-colors"
                  title="Phóng to"
                >
                  ➕
                </button>

                {/* Đóng Modal */}
                <button
                  type="button"
                  onClick={() => setViewingImage(null)}
                  className="rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-3 py-1.5 text-xs font-bold ml-1 sm:ml-2 cursor-pointer shadow-md shadow-rose-600/30 transition-colors"
                  title="Đóng cửa sổ"
                >
                  ✕ Đóng
                </button>
              </div>
            </div>

            {/* Vùng hiển thị ảnh có thể xoay và cuộn zoom */}
            <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-slate-950/90">
              <div
                style={{
                  transform: `scale(${viewingImageZoom}) rotate(${viewingImageRotation}deg)`,
                  transformOrigin: 'center center',
                  transition: 'transform 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
                }}
                className="flex items-center justify-center"
              >
                <Image
                  src={viewingImage}
                  alt="Ảnh phiếu cân gốc"
                  width={900}
                  height={1200}
                  unoptimized
                  className="max-h-[78vh] w-auto max-w-full object-contain rounded-xl shadow-2xl select-none"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL HỎI LOẠI PHIẾU KHI DÁN ẢNH TRỰC TIẾP (CTRL+V / KÉO THẢ) */}
      <PasteSlipClassifierModal
        isOpen={showPasteClassifier}
        files={pastedPendingFiles}
        isProcessing={isClassifyingPaste}
        processingLabel={pasteProcessingLabel}
        onAddFiles={(more) => setPastedPendingFiles((prev) => [...prev, ...more])}
        onRemoveFile={(idx) =>
          setPastedPendingFiles((prev) => prev.filter((_, i) => i !== idx))
        }
        onSelectType={handleClassifyPastedFiles}
        onClose={() => {
          if (isClassifyingPaste) return;
          setShowPasteClassifier(false);
          setPastedPendingFiles([]);
        }}
      />

      {/* MODAL QUÉT PHIẾU THÔNG TIN GIAO / NHẬN HÀNG HÓA (TÀI XẾ, SĐT & THÔNG TIN ĐĂNG TÀI) */}
      <DriverSlipScanModal
        isOpen={showDriverSlipModal}
        selectedDate={selectedDate}
        currentItems={items}
        initialFiles={driverSlipInitialFiles}
        onClearInitialFiles={clearDriverSlipInitialFiles}
        onClose={() => setShowDriverSlipModal(false)}
        onSaved={(updatedList, msg) => {
          setItems(updatedList);
          setShowDriverSlipModal(false);
          showToast(msg, 'success');
        }}
        onError={(msg) => showToast(msg, 'error')}
      />
    </div>
  );
}
