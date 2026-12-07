'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ContractScheduleItem,
  isDefaultTangBoVehicle,
  sortVehiclesWithNNPriority,
} from '@/lib/dang-tai/contract-schedule-types';
import {
  parseContractExcelBuffer,
  parseContractScheduleFromTsv,
  shouldKeepContractRow,
} from '@/lib/dang-tai/parse-contract-excel';
import {
  createDefaultVehicleBoardState,
  getEffectiveCapacityRange,
  sanitizeBoardState,
} from '@/lib/vehicle-board/defaults';
import {
  VehicleDispatchAvailability,
  evaluateVehicleDispatchAvailability,
} from '@/lib/vehicle-board/availability';
import { buildZaloUrl, getVehicleContact } from '@/lib/vehicle-board/contacts';
import {
  DispatchLeadTimeInfo,
  estimateDispatchLeadTime,
} from '@/lib/dang-tai/dispatch-lead-time';
import { VehicleBoardState, VehicleItem } from '@/lib/vehicle-board/types';

interface ContractScheduleViewProps {
  selectedDate: string;
}

function createScheduleRowId(suffix: string): string {
  return `hd-${Date.now()}-${suffix}`;
}

function getTodayIsoString(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatDateVN(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || 'Chưa có ngày';
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(n));
}

function isCompletedContract(item: ContractScheduleItem): boolean {
  const status = (item.contractStatus || '').toUpperCase();
  if (status.includes('HẾT') || status.includes('HOÀN TẤT') || status.includes('XONG')) {
    return true;
  }
  if (item.quantityKg > 0 && item.actualReceivedKg >= item.quantityKg && item.remainingKg <= 0) {
    return true;
  }
  return false;
}

export default function ContractScheduleView({ selectedDate }: ContractScheduleViewProps) {
  const [items, setItems] = useState<ContractScheduleItem[]>([]);
  const [vehicles, setVehicles] = useState<VehicleItem[]>(() =>
    sortVehiclesWithNNPriority(createDefaultVehicleBoardState().vehicles)
  );
  const [isLoading, setIsLoading] = useState(true);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [dateFilterMode, setDateFilterMode] = useState<'all' | 'selected_date' | 'upcoming'>('all');
  const [filterDate, setFilterDate] = useState<string>(selectedDate);
  const [searchTerm, setSearchTerm] = useState('');
  const [kcsFilter, setKcsFilter] = useState('all');
  const [ptFilter, setPtFilter] = useState<'all' | 'unassigned' | 'assigned' | 'urgent'>('all');
  const [hideCompleted, setHideCompleted] = useState(true);

  // Modals
  const [pickingItemId, setPickingItemId] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [showOnlyAvailableInPicker, setShowOnlyAvailableInPicker] = useState(false);
  const [boardRefreshing, setBoardRefreshing] = useState(false);
  const [boardUpdatedAt, setBoardUpdatedAt] = useState<string | null>(null);
  const [isSyncingToWaitCol, setIsSyncingToWaitCol] = useState(false);
  const [pickerFeedback, setPickerFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [contactModal, setContactModal] = useState<{
    vehicle: VehicleItem;
    contract?: ContractScheduleItem;
  } | null>(null);
  const [copiedFlag, setCopiedFlag] = useState<string | null>(null);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const [showPushModal, setShowPushModal] = useState(false);
  const [pushDate, setPushDate] = useState<string>(selectedDate);
  const [pushMode, setPushMode] = useState<'merge' | 'replace'>('merge');
  const [isPushing, setIsPushing] = useState(false);

  // Add manual row modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newRow, setNewRow] = useState<Partial<ContractScheduleItem>>({
    kcs: '',
    contractNo: '',
    priceType: 'CỐ ĐỊNH',
    supplier: '',
    paddyCategory: 'LÚA TƯƠI',
    riceType: 'OM18',
    expectedDate: selectedDate,
    quantityKg: 100000,
    pricePerKg: 6500,
    location: '',
    note: '',
    isTangBo: false,
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [prevSelectedDate, setPrevSelectedDate] = useState(selectedDate);
  if (prevSelectedDate !== selectedDate) {
    setPrevSelectedDate(selectedDate);
    setFilterDate(selectedDate);
    setPushDate(selectedDate);
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/api/dang-tai/contract-schedule', { cache: 'no-store' }).then((r) => r.json()),
      fetch(`/api/vehicle-board?date=${selectedDate}`, { cache: 'no-store' })
        .then((r) => r.json())
        .catch(() => null),
    ])
      .then(([schedRes, boardRes]) => {
        if (cancelled) return;
        if (schedRes?.success && schedRes.data?.items) {
          const loaded = (schedRes.data.items as ContractScheduleItem[]).filter((it) =>
            shouldKeepContractRow(it, selectedDate)
          );
          setItems(loaded);
        }
        if (boardRes?.success && boardRes.data?.vehicles) {
          const board = boardRes.data as VehicleBoardState;
          setVehicles(sortVehiclesWithNNPriority(board.vehicles));
          setBoardUpdatedAt(board.updatedAt || null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setBanner({
            type: 'error',
            text: err instanceof Error ? err.message : 'Không thể tải lịch nhận hợp đồng',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [selectedDate]);

  const persistItems = (nextItems: ContractScheduleItem[], immediate = false) => {
    setItems(nextItems);
    setSaveStatus('saving');

    const doSave = async () => {
      try {
        const res = await fetch('/api/dang-tai/contract-schedule', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: nextItems }),
        });
        const data = (await res.json()) as { success?: boolean; error?: string };
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Lỗi lưu lịch hợp đồng');
        }
        setSaveStatus('saved');
      } catch (err) {
        setSaveStatus('error');
        setBanner({
          type: 'error',
          text: err instanceof Error ? err.message : 'Không thể lưu lịch hợp đồng',
        });
      }
    };

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    if (immediate) {
      void doSave();
    } else {
      saveTimerRef.current = setTimeout(() => void doSave(), 500);
    }
  };

  const vehicleMap = useMemo(() => {
    return new Map(vehicles.map((v) => [v.id, v]));
  }, [vehicles]);

  const kcsOptions = useMemo(() => {
    const set = new Set<string>();
    items.forEach((i) => {
      if (i.kcs.trim()) set.add(i.kcs.trim().toUpperCase());
    });
    return Array.from(set).sort();
  }, [items]);

  const leadInfoMap = useMemo(() => {
    const map = new Map<string, DispatchLeadTimeInfo>();
    for (const item of items) {
      map.set(
        item.id,
        estimateDispatchLeadTime(
          item.location,
          item.supplier,
          item.expectedDate,
          item.vehicleIds.length > 0,
          selectedDate
        )
      );
    }
    return map;
  }, [items, selectedDate]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items
      .filter((item) => {
        if (hideCompleted && isCompletedContract(item)) return false;
        if (dateFilterMode === 'selected_date' && item.expectedDate !== filterDate) return false;
        if (dateFilterMode === 'upcoming' && (!item.expectedDate || item.expectedDate < filterDate)) {
          return false;
        }
        if (kcsFilter !== 'all' && item.kcs.trim().toUpperCase() !== kcsFilter) return false;
        if (ptFilter === 'unassigned' && item.vehicleIds.length > 0) return false;
        if (ptFilter === 'assigned' && item.vehicleIds.length === 0) return false;
        if (ptFilter === 'urgent') {
          const info = leadInfoMap.get(item.id);
          if (!info || (info.urgency !== 'overdue' && info.urgency !== 'today')) return false;
        }
        if (q) {
          const hay = `${item.supplier} ${item.contractNo} ${item.kcs} ${item.riceType} ${item.location} ${item.vehicleText}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const da = a.expectedDate || '9999-99-99';
        const db = b.expectedDate || '9999-99-99';
        if (da !== db) return da.localeCompare(db);
        return a.supplier.localeCompare(b.supplier, 'vi');
      });
  }, [items, hideCompleted, dateFilterMode, filterDate, kcsFilter, ptFilter, searchTerm, leadInfoMap]);

  const stats = useMemo(() => {
    let totalRemainingTons = 0;
    let totalReceivedTons = 0;
    let unassigned = 0;
    let urgentCount = 0;
    let nnAssigned = 0;
    let extAssigned = 0;

    for (const item of filteredItems) {
      const kg = item.remainingKg > 0 ? item.remainingKg : item.quantityKg;
      totalRemainingTons += kg / 1000;
      totalReceivedTons += (item.actualReceivedKg || 0) / 1000;
      const info = leadInfoMap.get(item.id);
      if (info && (info.urgency === 'overdue' || info.urgency === 'today')) {
        urgentCount++;
      }
      if (item.vehicleIds.length === 0) {
        unassigned++;
      } else {
        const hasNN = item.vehicleIds.some((id) => vehicleMap.get(id)?.group === 'nguyen_nguyen');
        const hasExt = item.vehicleIds.some((id) => vehicleMap.get(id)?.group === 'external');
        if (hasNN) nnAssigned++;
        if (hasExt) extAssigned++;
      }
    }
    return {
      count: filteredItems.length,
      totalTons: Math.round(totalRemainingTons * 10) / 10,
      totalReceivedTons: Math.round(totalReceivedTons * 10) / 10,
      unassigned,
      urgentCount,
      nnAssigned,
      extAssigned,
    };
  }, [filteredItems, vehicleMap, leadInfoMap]);

  // Kiểm tra PT đang bị gán cho dòng khác cùng ngày
  const getVehicleConflictsOnDate = (dateStr: string, excludeItemId: string) => {
    const map = new Map<string, string[]>();
    if (!dateStr) return map;
    for (const it of items) {
      if (it.id === excludeItemId || it.expectedDate !== dateStr) continue;
      for (const vid of it.vehicleIds) {
        const arr = map.get(vid) || [];
        arr.push(`${it.supplier} (${it.contractNo || 'HĐ'})`);
        map.set(vid, arr);
      }
    }
    return map;
  };

  const handleUploadExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const { sheetName, items: parsed, skippedClosedCount } = parseContractExcelBuffer(
        buf,
        vehicles,
        selectedDate
      );
      if (parsed.length === 0) {
        setBanner({
          type: 'error',
          text: `Không có hợp đồng MỚI / ĐANG NHẬN nào từ 3 ngày gần đây trở đi trong sheet "${sheetName}" (đã bỏ qua ${skippedClosedCount} dòng quá khứ / HẾT HĐ / HỦY HĐ).`,
        });
        return;
      }

      // Import file Excel tổng -> thay thế danh sách cũ để không bị dính các dòng cũ/HỦY HĐ trước đó
      persistItems(parsed, true);
      setBanner({
        type: 'success',
        text: `Đã cập nhật ${parsed.length} dòng hợp đồng (ĐANG NHẬN & MỚI trong 3 ngày gần đây / tương lai) từ "${sheetName}", bỏ qua ${skippedClosedCount} dòng cũ / HẾT HĐ / HỦY HĐ.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Lỗi đọc file Excel',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handlePasteImport = () => {
    const parsed = parseContractScheduleFromTsv(pasteText, vehicles);
    if (parsed.length === 0) {
      setBanner({
        type: 'error',
        text: 'Không nhận diện được dữ liệu hợp đồng. Hãy copy cả dòng từ Excel rồi dán vào đây.',
      });
      return;
    }
    const next = importMode === 'replace' ? parsed : [...items, ...parsed];
    persistItems(next, true);
    setShowPasteModal(false);
    setPasteText('');
    setBanner({
      type: 'success',
      text: `Đã dán và nhập ${parsed.length} dòng lịch nhận hợp đồng.`,
    });
  };

  const handleAddManualRow = () => {
    if (!newRow.supplier?.trim()) {
      setBanner({ type: 'error', text: 'Vui lòng nhập tên Nhà cung cấp.' });
      return;
    }
    const qty = Number(newRow.quantityKg) || 0;
    const item: ContractScheduleItem = {
      id: createScheduleRowId('manual'),
      kcs: (newRow.kcs || '').trim().toUpperCase(),
      signDate: getTodayIsoString(),
      contractNo: (newRow.contractNo || '').trim(),
      priceType: newRow.priceType || 'CỐ ĐỊNH',
      supplier: newRow.supplier.trim().toUpperCase(),
      paddyCategory: newRow.paddyCategory || 'LÚA TƯƠI',
      riceType: (newRow.riceType || 'OM18').trim().toUpperCase(),
      expectedDate: newRow.expectedDate || selectedDate,
      quantityKg: qty,
      pricePerKg: Number(newRow.pricePerKg) || 0,
      location: (newRow.location || '').trim(),
      remainingDeposit: 0,
      actualReceivedKg: 0,
      remainingKg: qty,
      contractStatus: 'CHỜ NHẬN',
      vehicleIds: [],
      vehicleText: '',
      isTangBo: Boolean(newRow.isTangBo),
      note: (newRow.note || '').trim(),
    };
    persistItems([item, ...items], true);
    setShowAddModal(false);
    setBanner({ type: 'success', text: `Đã thêm lịch nhận HĐ cho ${item.supplier}.` });
  };

  const updateItem = (id: string, patch: Partial<ContractScheduleItem>, immediate = false) => {
    const next = items.map((it) => (it.id === id ? { ...it, ...patch } : it));
    persistItems(next, immediate);
  };

  const handleSplitItem = (item: ContractScheduleItem) => {
    const baseQty = item.remainingKg > 0 ? item.remainingKg : item.quantityKg;
    if (baseQty <= 1000) return;
    const half1 = Math.round(baseQty / 2);
    const half2 = baseQty - half1;
    const copy: ContractScheduleItem = {
      ...item,
      id: createScheduleRowId('split'),
      quantityKg: half2,
      remainingKg: half2,
      actualReceivedKg: 0,
      vehicleIds: [],
      vehicleText: '',
      pushedToPlanDate: undefined,
      note: item.note ? `${item.note} (Tách đợt)` : 'Tách đợt',
    };
    const idx = items.findIndex((x) => x.id === item.id);
    const updated = items.map((x) =>
      x.id === item.id ? { ...x, quantityKg: half1, remainingKg: half1 } : x
    );
    updated.splice(idx + 1, 0, copy);
    persistItems(updated, true);
    setBanner({ type: 'success', text: `Đã tách hợp đồng ${item.supplier} thành 2 đợt.` });
  };

  const handleDeleteItem = (id: string) => {
    persistItems(items.filter((x) => x.id !== id), true);
  };

  const handlePushToDailyPlan = async () => {
    setIsPushing(true);
    setBanner(null);
    try {
      const res = await fetch('/api/dang-tai/contract-schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'push_to_daily_plan',
          date: pushDate,
          mode: pushMode,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        error?: string;
        pushedCount?: number;
        totalPlanRows?: number;
        data?: { items?: ContractScheduleItem[] };
      };
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Đẩy kế hoạch thất bại');
      }
      if (data.data?.items) {
        setItems(data.data.items);
      }
      setShowPushModal(false);
      setBanner({
        type: 'success',
        text: `✅ Đã đẩy ${data.pushedCount ?? 0} dòng sang Kế Hoạch Nhận Hàng Ngày ${formatDateVN(pushDate)} (Tổng ${data.totalPlanRows ?? 0} dòng bên Điều Phối PT).`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Lỗi đẩy sang Kế Hoạch Nhận Hàng Ngày',
      });
    } finally {
      setIsPushing(false);
    }
  };

  const refreshVehicleBoardStatus = async (): Promise<VehicleItem[] | null> => {
    setBoardRefreshing(true);
    try {
      const res = await fetch(`/api/vehicle-board?date=${selectedDate}`, { cache: 'no-store' });
      const data = (await res.json()) as {
        success?: boolean;
        data?: VehicleBoardState;
      };
      if (res.ok && data?.success && data.data?.vehicles) {
        const sorted = sortVehiclesWithNNPriority(data.data.vehicles);
        setVehicles(sorted);
        setBoardUpdatedAt(data.data.updatedAt || new Date().toISOString());
        return sorted;
      }
    } catch {
      // Giữ danh sách hiện có nếu mất mạng tạm thời
    } finally {
      setBoardRefreshing(false);
    }
    return null;
  };

  const openVehiclePicker = (itemId: string) => {
    setPickingItemId(itemId);
    setPickerSearch('');
    setPickerFeedback(null);
    void refreshVehicleBoardStatus();
  };

  const pickingItem = useMemo(
    () => items.find((x) => x.id === pickingItemId) || null,
    [items, pickingItemId]
  );

  const pickerConflicts = useMemo(() => {
    if (!pickingItem) return new Map<string, string[]>();
    return getVehicleConflictsOnDate(pickingItem.expectedDate, pickingItem.id);
  }, [pickingItem, items]);

  const pickerAvailabilityMap = useMemo(() => {
    const map = new Map<string, VehicleDispatchAvailability>();
    if (!pickingItem) return map;
    for (const v of vehicles) {
      map.set(v.id, evaluateVehicleDispatchAvailability(v, pickingItem.supplier));
    }
    return map;
  }, [vehicles, pickingItem]);

  const pickerStats = useMemo(() => {
    let totalNN = 0;
    let readyNN = 0;
    let totalExt = 0;
    let readyExt = 0;
    for (const v of vehicles) {
      const avail = pickerAvailabilityMap.get(v.id);
      const ready = avail ? avail.selectable : true;
      if (v.group === 'nguyen_nguyen') {
        totalNN++;
        if (ready) readyNN++;
      } else {
        totalExt++;
        if (ready) readyExt++;
      }
    }
    return { totalNN, readyNN, totalExt, readyExt };
  }, [vehicles, pickerAvailabilityMap]);

  const filteredPickerVehicles = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    const list = vehicles.filter((v) => {
      if (q) {
        const matchesSearch =
          v.name.toLowerCase().includes(q) ||
          (v.codeNumber || '').toLowerCase().includes(q) ||
          (v.regNumber || '').toLowerCase().includes(q);
        if (!matchesSearch) return false;
      }
      if (showOnlyAvailableInPicker && pickingItem) {
        const selected = pickingItem.vehicleIds.includes(v.id);
        const avail = pickerAvailabilityMap.get(v.id);
        if (!selected && avail && !avail.selectable) return false;
      }
      return true;
    });

    const sortAvailableFirst = (arr: VehicleItem[]) => {
      if (!pickingItem) return arr;
      return [...arr].sort((a, b) => {
        const aSelected = pickingItem.vehicleIds.includes(a.id) ? 0 : 1;
        const bSelected = pickingItem.vehicleIds.includes(b.id) ? 0 : 1;
        if (aSelected !== bSelected) return aSelected - bSelected;
        const aReady = pickerAvailabilityMap.get(a.id)?.selectable ? 0 : 1;
        const bReady = pickerAvailabilityMap.get(b.id)?.selectable ? 0 : 1;
        return aReady - bReady;
      });
    };

    return {
      nnList: sortAvailableFirst(list.filter((v) => v.group === 'nguyen_nguyen')),
      extList: sortAvailableFirst(list.filter((v) => v.group === 'external')),
    };
  }, [vehicles, pickerSearch, showOnlyAvailableInPicker, pickingItem, pickerAvailabilityMap]);

  const toggleVehicleForPickingItem = (vehicleId: string) => {
    if (!pickingItem) return;
    const exists = pickingItem.vehicleIds.includes(vehicleId);
    if (!exists) {
      const targetVehicle = vehicleMap.get(vehicleId);
      const avail =
        pickerAvailabilityMap.get(vehicleId) ||
        (targetVehicle
          ? evaluateVehicleDispatchAvailability(targetVehicle, pickingItem.supplier)
          : null);
      if (avail && !avail.selectable) {
        setPickerFeedback({
          type: 'error',
          text: `Không thể chọn ${targetVehicle?.name || 'phương tiện'}: ${avail.reason}.`,
        });
        return;
      }
    }

    setPickerFeedback(null);
    const nextIds = exists
      ? pickingItem.vehicleIds.filter((id) => id !== vehicleId)
      : [...pickingItem.vehicleIds, vehicleId];

    updateItem(pickingItem.id, { vehicleIds: nextIds }, true);
  };

  const eligibleForWaitCount = useMemo(() => {
    if (!pickingItem) return 0;
    return pickingItem.vehicleIds.filter((id) => {
      const v = vehicleMap.get(id);
      if (!v) return false;
      return (
        v.columnId === 'pt_trong' ||
        (v.columnId === 'pt_nhan_lua_kho' && Boolean(v.jobInfo?.nhapKhoXong))
      );
    }).length;
  }, [pickingItem, vehicleMap]);

  const handleSyncAssignedToWaitColumn = async () => {
    if (!pickingItem || pickingItem.vehicleIds.length === 0) return;
    setIsSyncingToWaitCol(true);
    setPickerFeedback(null);
    try {
      const latestRes = await fetch(`/api/vehicle-board?date=${selectedDate}`, {
        cache: 'no-store',
      });
      const latestData = (await latestRes.json()) as {
        success?: boolean;
        error?: string;
        data?: VehicleBoardState;
      };
      if (!latestRes.ok || !latestData.success || !latestData.data?.vehicles) {
        throw new Error(latestData.error || 'Không thể tải trạng thái Điều Phối PT mới nhất');
      }

      const selectedSet = new Set(pickingItem.vehicleIds);
      const movedNames: string[] = [];
      const nextVehicles = latestData.data.vehicles.map((v) => {
        if (!selectedSet.has(v.id)) return v;
        const canMoveToWait =
          v.columnId === 'pt_trong' ||
          (v.columnId === 'pt_nhan_lua_kho' && Boolean(v.jobInfo?.nhapKhoXong));
        if (!canMoveToWait) return v;
        movedNames.push(v.name);
        return {
          ...v,
          columnId: 'pt_cho' as const,
          jobInfo: {
            khachHangs: [pickingItem.supplier],
            ...(pickingItem.contractNo ? { ghiChu: `HĐ ${pickingItem.contractNo}` } : {}),
          },
        };
      });

      if (movedNames.length === 0) {
        setPickerFeedback({
          type: 'error',
          text: 'Các PT đã chọn không ở trạng thái Trống / Lúa khô đã xong (hoặc đã ở cột PT Chờ rồi).',
        });
        return;
      }

      const cleanState = sanitizeBoardState({
        ...latestData.data,
        vehicles: nextVehicles,
        updatedAt: new Date().toISOString(),
      });

      const saveRes = await fetch('/api/vehicle-board', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: selectedDate, state: cleanState }),
      });
      const saveData = (await saveRes.json()) as {
        success?: boolean;
        error?: string;
        data?: VehicleBoardState;
      };
      if (!saveRes.ok || !saveData.success) {
        throw new Error(saveData.error || 'Lỗi cập nhật cột PT Chờ');
      }

      const savedVehicles = saveData.data?.vehicles || cleanState.vehicles;
      setVehicles(sortVehiclesWithNNPriority(savedVehicles));
      setBoardUpdatedAt(saveData.data?.updatedAt || cleanState.updatedAt);
      setPickerFeedback({
        type: 'success',
        text: `✅ Đã chuyển ${movedNames.join(', ')} vào cột PT Chờ (${pickingItem.supplier}) ngày ${formatDateVN(selectedDate)}.`,
      });
    } catch (err) {
      setPickerFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Lỗi đồng bộ sang PT Chờ',
      });
    } finally {
      setIsSyncingToWaitCol(false);
    }
  };

  const countForPushDate = useMemo(
    () => items.filter((i) => i.expectedDate === pushDate && !isCompletedContract(i)).length,
    [items, pushDate]
  );

  const renderPickerVehicleCard = (v: VehicleItem) => {
    if (!pickingItem) return null;
    const selected = pickingItem.vehicleIds.includes(v.id);
    const avail =
      pickerAvailabilityMap.get(v.id) ||
      evaluateVehicleDispatchAvailability(v, pickingItem.supplier);
    const locked = !selected && !avail.selectable;
    const cap = getEffectiveCapacityRange(v.capacityTons);
    const isTB = v.group === 'nguyen_nguyen' && isDefaultTangBoVehicle(v);
    const conflictList = pickerConflicts.get(v.id);
    const contact = getVehicleContact(v);

    const badgeStyle =
      avail.statusKind === 'available'
        ? 'bg-emerald-100 text-emerald-800'
        : avail.statusKind === 'kho_done'
        ? 'bg-teal-100 text-teal-900'
        : avail.statusKind === 'waiting_same_supplier'
        ? 'bg-amber-100 text-amber-900'
        : 'bg-rose-100 text-rose-800';

    const cardBorderStyle = selected
      ? v.group === 'nguyen_nguyen'
        ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/20 cursor-pointer'
        : 'border-sky-600 bg-sky-50 ring-2 ring-sky-500/20 cursor-pointer'
      : locked
      ? 'border-slate-200 bg-slate-50/90 opacity-60 cursor-not-allowed'
      : v.group === 'nguyen_nguyen'
      ? 'border-slate-200 bg-white hover:border-emerald-300 cursor-pointer'
      : 'border-slate-200 bg-white hover:border-sky-300 cursor-pointer';

    return (
      <div
        key={v.id}
        role="button"
        tabIndex={locked ? -1 : 0}
        aria-disabled={locked}
        onClick={() => {
          if (!locked) toggleVehicleForPickingItem(v.id);
        }}
        onKeyDown={(e) => {
          if (!locked && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            toggleVehicleForPickingItem(v.id);
          }
        }}
        title={locked ? avail.reason : avail.reason}
        className={`rounded-2xl border p-2.5 text-left transition-all ${cardBorderStyle}`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-black text-slate-900 truncate">
            {locked ? '🔒 ' : ''}
            {v.name}
            {v.group === 'external' && v.codeNumber ? ` (${v.codeNumber})` : ''}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setContactModal({ vehicle: v, contract: pickingItem });
              }}
              title="Xem SĐT / Mở Zalo"
              className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
            >
              📞 Zalo
            </button>
            {selected && <span className="text-xs">✅</span>}
          </div>
        </div>
        {contact.captain || contact.phone ? (
          <div className="mt-0.5 truncate text-[10px] font-medium text-slate-500">
            {contact.captain ? `${contact.captain}${contact.phone ? ' · ' : ''}` : ''}
            {contact.phone || ''}
          </div>
        ) : (
          <div className="mt-0.5 text-[10px] font-bold text-rose-600">
            Chưa có thuyền trưởng
          </div>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-slate-700">
            Chở {cap.minTons}–{cap.maxTons}T
          </span>
          <span className={`rounded px-1.5 py-0.5 font-bold ${badgeStyle}`}>
            {avail.shortBadge}
          </span>
          {isTB && (
            <span className="rounded bg-teal-100 px-1.5 py-0.5 font-black text-teal-800">
              Để dành Tăng Bo xe
            </span>
          )}
          {conflictList && (
            <span className="rounded bg-rose-100 px-1.5 py-0.5 font-bold text-rose-800">
              Trùng ngày ({conflictList.length})
            </span>
          )}
        </div>
        {locked && (
          <div className="mt-1 truncate text-[10px] font-semibold text-rose-700">
            {avail.reason}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Banner thông báo */}
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs sm:text-sm font-bold ${
            banner.type === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-rose-300 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="rounded-lg px-2 py-1 text-xs hover:bg-black/5 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Header & Thanh công cụ chính */}
      <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 border border-indigo-200 px-3 py-1 text-xs font-black text-indigo-900">
                <span>📅</span>
                <span>Kế Hoạch Nhận Hợp Đồng &amp; Điều Tiết PT</span>
              </span>
              <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                Ưu tiên 25 PT Nguyên Nguyên · Mặc định Tăng Bo: NN 16, 19, 21
              </span>
              {saveStatus === 'saving' && (
                <span className="text-xs font-bold text-amber-600 animate-pulse">⏳ Đang lưu...</span>
              )}
              {saveStatus === 'saved' && (
                <span className="text-xs font-bold text-emerald-700">✅ Đã lưu</span>
              )}
            </div>
            <h2 className="mt-2 text-lg sm:text-xl font-black text-slate-900">
              Lên Lịch Nhận Hàng Dự Kiến Theo Hợp Đồng
            </h2>
            <p className="text-xs text-slate-500">
              Nhập trước hợp đồng từ Excel (`CHI TIẾT HĐ 2026`), gán phương tiện ưu tiên và điều tiết ngày/sản lượng khi thực tế thay đổi.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleUploadExcel}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2.5 sm:py-2 text-xs font-black text-white hover:bg-emerald-800 shadow-xs cursor-pointer"
            >
              <span>📥</span>
              <span>Import Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPasteModal(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 sm:py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <span>📋</span>
              <span>Dán Từ Excel</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2.5 sm:py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
            >
              <span>➕</span>
              <span>Thêm Hợp Đồng</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPushModal(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2.5 sm:py-2 text-xs font-black text-white hover:bg-slate-800 shadow-xs cursor-pointer"
            >
              <span>🚀</span>
              <span>Đẩy Kế Hoạch</span>
            </button>
          </div>
        </div>

        {/* Thống kê nhanh */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="text-[11px] font-bold text-slate-500">Số Đợt Nhận (đang lọc)</div>
            <div className="text-lg font-black text-slate-900">{stats.count} đợt</div>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-bold text-emerald-700">Còn Nhận / Đã Nhận</div>
            <div className="text-lg font-black text-emerald-900">
              {stats.totalTons}T{' '}
              <span className="text-xs font-bold text-emerald-700">
                (Đã nhận: {stats.totalReceivedTons}T)
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPtFilter(ptFilter === 'urgent' ? 'all' : 'urgent')}
            className={`rounded-2xl border px-3.5 py-2.5 text-left transition-all cursor-pointer ${
              ptFilter === 'urgent'
                ? 'border-rose-400 bg-rose-50 ring-2 ring-rose-500/20'
                : 'border-amber-200 bg-amber-50/70 hover:border-amber-300'
            }`}
          >
            <div className="text-[11px] font-bold text-amber-800">
              Chưa Gán PT · Cần Điều Gấp
            </div>
            <div className="text-lg font-black text-amber-900">
              {stats.unassigned} đợt{' '}
              {stats.urgentCount > 0 && (
                <span className="text-xs font-black text-rose-700">
                  (🚨 {stats.urgentCount} gấp)
                </span>
              )}
            </div>
          </button>
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-bold text-indigo-700">Đã Xếp PT (NN / Ngoài)</div>
            <div className="text-lg font-black text-indigo-900">
              {stats.nnAssigned} NN · {stats.extAssigned} Ngoài
            </div>
          </div>
        </div>

        {/* Bộ lọc */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setDateFilterMode('all')}
              className={`rounded-lg px-2.5 py-1 cursor-pointer ${
                dateFilterMode === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Tất cả
            </button>
            <button
              type="button"
              onClick={() => setDateFilterMode('upcoming')}
              className={`rounded-lg px-2.5 py-1 cursor-pointer ${
                dateFilterMode === 'upcoming' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Từ ngày chọn trở đi
            </button>
            <button
              type="button"
              onClick={() => setDateFilterMode('selected_date')}
              className={`rounded-lg px-2.5 py-1 cursor-pointer ${
                dateFilterMode === 'selected_date'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600'
              }`}
            >
              Đúng ngày
            </button>
          </div>

          {dateFilterMode !== 'all' && (
            <input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800"
            />
          )}

          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm NCC, Số HĐ, KCS, Địa điểm..."
            className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-indigo-400 focus:bg-white focus:outline-none"
          />

          <select
            value={kcsFilter}
            onChange={(e) => setKcsFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
          >
            <option value="all">Tất cả KCS</option>
            {kcsOptions.map((k) => (
              <option key={k} value={k}>
                KCS: {k}
              </option>
            ))}
          </select>

          <select
            value={ptFilter}
            onChange={(e) => setPtFilter(e.target.value as typeof ptFilter)}
            className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
          >
            <option value="all">Tất cả trạng thái PT</option>
            <option value="urgent">🚨 Cần điều gấp hôm nay / trễ hạn</option>
            <option value="unassigned">Chưa gán PT</option>
            <option value="assigned">Đã gán PT</option>
          </select>

          <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={hideCompleted}
              onChange={(e) => setHideCompleted(e.target.checked)}
            />
            <span>Ẩn HĐ đã hết</span>
          </label>
        </div>
      </div>

      {/* Giao diện thẻ tối ưu cho Điện thoại (< md) */}
      <div className="space-y-3 md:hidden">
        {isLoading ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center text-xs font-bold text-slate-500">
            Đang tải lịch nhận hợp đồng...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
            Chưa có dòng hợp đồng nào khớp bộ lọc. Bấm <strong>Import Excel (.xlsx)</strong> hoặc <strong>Thêm Hợp Đồng</strong> để bắt đầu.
          </div>
        ) : (
          filteredItems.map((item) => {
            const displayKg = item.remainingKg > 0 ? item.remainingKg : item.quantityKg;
            const assignedVehicles = item.vehicleIds
              .map((id) => vehicleMap.get(id))
              .filter((v): v is VehicleItem => Boolean(v));
            const conflicts = getVehicleConflictsOnDate(item.expectedDate, item.id);
            const leadInfo = leadInfoMap.get(item.id);
            const urgencyBadgeClass =
              leadInfo?.urgency === 'overdue' || leadInfo?.urgency === 'today'
                ? 'bg-rose-50 border-rose-300 text-rose-800'
                : leadInfo?.urgency === 'tomorrow'
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : leadInfo?.urgency === 'assigned'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-slate-100 border-slate-200 text-slate-700';

            return (
              <div
                key={`mobile-${item.id}`}
                className="rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3"
              >
                {/* Hàng 1: Ngày dự kiến + Trạng thái + KCS/HĐ + Nút Tách/Xóa */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="date"
                      value={item.expectedDate}
                      onChange={(e) =>
                        updateItem(item.id, { expectedDate: e.target.value }, true)
                      }
                      className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-black text-slate-900"
                    />
                    {item.contractStatus && (
                      <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-1 text-[10px] font-black text-emerald-800">
                        {item.contractStatus}
                      </span>
                    )}
                    {item.pushedToPlanDate && (
                      <span className="rounded-lg bg-indigo-50 px-2 py-1 text-[10px] font-bold text-indigo-700">
                        ✓ Đã đẩy {formatDateVN(item.pushedToPlanDate)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleSplitItem(item)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                      ✂️ Tách
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item.id)}
                      className="rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 cursor-pointer"
                    >
                      🗑️
                    </button>
                  </div>
                </div>

                {/* Hàng 2: NCC + KCS + Số HĐ + Địa điểm */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <div className="text-sm font-black text-slate-900">{item.supplier}</div>
                    <div className="text-[11px] font-bold text-indigo-700">
                      {item.kcs || '—'} · HĐ {item.contractNo || '—'}
                    </div>
                  </div>
                  {item.location && (
                    <div className="mt-1 text-xs text-slate-500">📍 {item.location}</div>
                  )}
                  {leadInfo && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-block rounded-lg border px-2 py-0.5 text-[10px] font-black ${urgencyBadgeClass}`}
                      >
                        {leadInfo.urgencyLabel}
                      </span>
                      <span className="text-[10px] font-bold text-slate-500">
                        ({leadInfo.zoneLabel})
                      </span>
                    </div>
                  )}
                  {item.remainingDeposit > 0 && (
                    <div className="mt-0.5 text-[11px] font-bold text-amber-700">
                      Cọc còn: {formatNumber(item.remainingDeposit)} đ
                    </div>
                  )}
                </div>

                {/* Hàng 3: Loại lúa & Sản lượng còn lại / đã nhận */}
                <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-100 bg-slate-50 p-2.5">
                  <div>
                    <div className="text-[10px] font-bold text-slate-500">Loại lúa</div>
                    <div className="text-xs font-black text-slate-900">
                      {item.riceType || '—'} {item.paddyCategory ? `(${item.paddyCategory})` : ''}
                    </div>
                    {item.actualReceivedKg > 0 && (
                      <div className="mt-1 inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-black text-emerald-800">
                        Đã nhận: {(item.actualReceivedKg / 1000).toFixed(1)}T
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-bold text-slate-500">
                      Còn lại (kg) · {(displayKg / 1000).toFixed(1)}T
                    </div>
                    <input
                      type="number"
                      value={displayKg}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        updateItem(item.id, { remainingKg: val });
                      }}
                      className="mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-black text-slate-900"
                    />
                  </div>
                </div>

                {/* Hàng 4: Phương tiện đã gán (bấm xem SĐT/Zalo) + nút chọn PT to dễ bấm */}
                <div className="space-y-2">
                  {assignedVehicles.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {assignedVehicles.map((v) => {
                        const hasConflict = conflicts.has(v.id);
                        const avail = evaluateVehicleDispatchAvailability(v, item.supplier);
                        const boardWarn = !avail.selectable;
                        const isTB = isDefaultTangBoVehicle(v);
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => setContactModal({ vehicle: v, contract: item })}
                            title={boardWarn ? `Điều phối PT: ${avail.reason}` : undefined}
                            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-black border cursor-pointer ${
                              hasConflict || boardWarn
                                ? 'bg-rose-50 border-rose-300 text-rose-800'
                                : v.group === 'nguyen_nguyen'
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                  : 'bg-sky-50 border-sky-300 text-sky-900'
                            }`}
                          >
                            <span>{v.name}</span>
                            {isTB && <span>⭐</span>}
                            {(hasConflict || boardWarn) && <span>⚠️</span>}
                            <span>📞</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {assignedVehicles.length === 0 && item.vehicleText && (
                    <div className="rounded-xl bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
                      Excel: {item.vehicleText}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => openVehiclePicker(item.id)}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-xs font-black text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                  >
                    <span>🚢</span>
                    <span>
                      {assignedVehicles.length > 0
                        ? 'Đổi / Thêm Phương Tiện'
                        : 'Chọn Phương Tiện (Ưu tiên NN)'}
                    </span>
                  </button>
                </div>

                {/* Hàng 5: Ghi chú */}
                <input
                  type="text"
                  value={item.note}
                  onChange={(e) => updateItem(item.id, { note: e.target.value })}
                  placeholder="Ghi chú điều tiết..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:bg-white focus:outline-none"
                />
              </div>
            );
          })
        )}
      </div>

      {/* Bảng danh sách Desktop (>= md) */}
      <div className="hidden md:block overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 text-[11px] font-black uppercase text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-3">Ngày Dự Kiến</th>
                <th className="px-3 py-3">KCS / Số HĐ</th>
                <th className="px-3 py-3">Nhà Cung Cấp &amp; Địa Điểm</th>
                <th className="px-3 py-3">Loại Lúa</th>
                <th className="px-3 py-3 text-right">Còn Lại / Đã Nhận (Tấn)</th>
                <th className="px-3 py-3">Phương Tiện Điều Phối</th>
                <th className="px-3 py-3">Ghi Chú Điều Tiết</th>
                <th className="px-3 py-3 text-right">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500 font-bold">
                    Đang tải lịch nhận hợp đồng...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    Chưa có dòng hợp đồng nào khớp bộ lọc. Bấm <strong>Import File Excel (.xlsx)</strong> hoặc <strong>Thêm Hợp Đồng</strong> để bắt đầu.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const displayKg = item.remainingKg > 0 ? item.remainingKg : item.quantityKg;
                  const assignedVehicles = item.vehicleIds
                    .map((id) => vehicleMap.get(id))
                    .filter((v): v is VehicleItem => Boolean(v));
                  const conflicts = getVehicleConflictsOnDate(item.expectedDate, item.id);
                  const leadInfo = leadInfoMap.get(item.id);
                  const urgencyBadgeClass =
                    leadInfo?.urgency === 'overdue' || leadInfo?.urgency === 'today'
                      ? 'bg-rose-50 border-rose-300 text-rose-800'
                      : leadInfo?.urgency === 'tomorrow'
                        ? 'bg-amber-50 border-amber-300 text-amber-800'
                        : leadInfo?.urgency === 'assigned'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-slate-100 border-slate-200 text-slate-700';

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 align-top">
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <input
                          type="date"
                          value={item.expectedDate}
                          onChange={(e) =>
                            updateItem(item.id, { expectedDate: e.target.value }, true)
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-900"
                        />
                        {leadInfo && (
                          <div className="mt-1">
                            <span
                              className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-black ${urgencyBadgeClass}`}
                            >
                              {leadInfo.urgencyLabel}
                            </span>
                          </div>
                        )}
                        {item.pushedToPlanDate && (
                          <div className="mt-1 text-[10px] font-bold text-emerald-700">
                            ✓ Đã đẩy {formatDateVN(item.pushedToPlanDate)}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-black text-slate-900">{item.kcs || '—'}</div>
                        <div className="text-[11px] font-bold text-indigo-700">
                          HĐ: {item.contractNo || '—'}
                        </div>
                        {item.priceType && (
                          <span className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                            {item.priceType}
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-2.5 min-w-[200px]">
                        <div className="font-black text-slate-900">{item.supplier}</div>
                        {item.location && (
                          <div className="mt-0.5 text-[11px] text-slate-500 line-clamp-2">
                            📍 {item.location}
                          </div>
                        )}
                        {item.remainingDeposit > 0 && (
                          <div className="mt-0.5 text-[10px] font-bold text-amber-700">
                            Cọc còn: {formatNumber(item.remainingDeposit)} đ
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-bold text-slate-900">{item.riceType || '—'}</div>
                        <div className="text-[11px] text-slate-500">{item.paddyCategory}</div>
                        {item.contractStatus && (
                          <span className="mt-1 inline-block rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            {item.contractStatus}
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <span className="text-[10px] font-bold text-slate-400">Còn:</span>
                          <input
                            type="number"
                            value={displayKg}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              updateItem(item.id, { remainingKg: val });
                            }}
                            className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-black text-slate-900"
                          />
                        </div>
                        <div className="mt-1 text-[10px] font-bold text-slate-600">
                          Còn <strong>{(displayKg / 1000).toFixed(1)}T</strong>
                          {item.quantityKg > 0 && ` / HĐ ${(item.quantityKg / 1000).toFixed(1)}T`}
                          {item.pricePerKg > 0 ? ` · ${formatNumber(item.pricePerKg)}đ` : ''}
                        </div>
                        {item.actualReceivedKg > 0 && (
                          <div className="mt-0.5 inline-block rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-black text-emerald-800">
                            Đã nhận: {(item.actualReceivedKg / 1000).toFixed(1)} tấn
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-2.5 min-w-[210px]">
                        <div className="flex flex-wrap gap-1">
                          {assignedVehicles.map((v) => {
                            const hasConflict = conflicts.has(v.id);
                            const avail = evaluateVehicleDispatchAvailability(v, item.supplier);
                            const boardWarn = !avail.selectable;
                            const isTB = isDefaultTangBoVehicle(v);
                            const contact = getVehicleContact(v);
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => setContactModal({ vehicle: v, contract: item })}
                                title={
                                  hasConflict
                                    ? `Trùng lịch với: ${conflicts.get(v.id)?.join(', ')} (Bấm để xem SĐT / Zalo)`
                                    : boardWarn
                                    ? `Trạng thái Điều phối PT: ${avail.reason} (Bấm để xem SĐT / Zalo)`
                                    : `${v.name}${contact.phone ? ` · ${contact.phone}` : ''} (Bấm để mở Zalo)`
                                }
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-black border cursor-pointer transition-opacity hover:opacity-85 ${
                                  hasConflict || boardWarn
                                    ? 'bg-rose-50 border-rose-300 text-rose-800'
                                    : v.group === 'nguyen_nguyen'
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                      : 'bg-sky-50 border-sky-300 text-sky-900'
                                }`}
                              >
                                <span>{v.name}</span>
                                {isTB && <span title="Để dành Tăng Bo xe (16,19,21)">⭐</span>}
                                {(hasConflict || boardWarn) && <span>⚠️</span>}
                                <span className="text-[10px] opacity-70">📞</span>
                              </button>
                            );
                          })}
                          {assignedVehicles.length === 0 && item.vehicleText && (
                            <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              Excel: {item.vehicleText}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => openVehiclePicker(item.id)}
                          className="mt-1.5 inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                        >
                          <span>🚢</span>
                          <span>
                            {assignedVehicles.length > 0 ? 'Đổi / Thêm PT' : 'Chọn PT (Ưu tiên NN)'}
                          </span>
                        </button>
                      </td>

                      <td className="px-3 py-2.5 min-w-[160px]">
                        <input
                          type="text"
                          value={item.note}
                          onChange={(e) => updateItem(item.id, { note: e.target.value })}
                          placeholder="Ghi chú điều tiết..."
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
                        />
                      </td>

                      <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => handleSplitItem(item)}
                          title="Tách thành 2 đợt nhận"
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          ✂️ Tách
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          title="Xóa dòng"
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          🗑️
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL CHỌN PHƯƠNG TIỆN (KẾT NỐI TRẠNG THÁI TỪ ĐIỀU PHỐI PT) */}
      {pickingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-3xl bg-white shadow-2xl flex flex-col">
            <div className="border-b border-slate-200 px-5 py-4 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Chọn Phương Tiện — {pickingItem.supplier} ({pickingItem.contractNo || 'HĐ'})
                </h3>
                <p className="text-xs text-slate-500">
                  Ngày dự kiến: <strong>{formatDateVN(pickingItem.expectedDate)}</strong> · Sản lượng:{' '}
                  <strong>
                    {((pickingItem.remainingKg > 0 ? pickingItem.remainingKg : pickingItem.quantityKg) / 1000).toFixed(1)} tấn
                  </strong>
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-600">
                  <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-emerald-800">
                    🔄 Điều Phối PT ngày {formatDateVN(selectedDate)}
                    {boardUpdatedAt ? '' : ' (mặc định)'}
                  </span>
                  <span className="text-slate-500">
                    Sẵn sàng: <strong className="text-emerald-700">{pickerStats.readyNN}/{pickerStats.totalNN} NN</strong> ·{' '}
                    <strong className="text-sky-700">{pickerStats.readyExt}/{pickerStats.totalExt} Ngoài</strong>
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void refreshVehicleBoardStatus()}
                  disabled={boardRefreshing}
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
                  title="Tải lại trạng thái rảnh/bận mới nhất từ bên Điều Phối PT"
                >
                  {boardRefreshing ? '⏳ Đang đồng bộ...' : '🔄 Làm mới Điều Phối'}
                </button>
                <button
                  type="button"
                  onClick={() => setPickingItemId(null)}
                  className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>

            <div className="p-4 border-b border-slate-100 bg-slate-50 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <input
                  type="text"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Tìm nhanh tên tàu/ghe hoặc số hiệu (vd: 16, 19, 21, ĐÔ 49, SALAN...)"
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-900 focus:border-indigo-400 focus:outline-none"
                />
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showOnlyAvailableInPicker}
                    onChange={(e) => setShowOnlyAvailableInPicker(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  <span>Chỉ hiện PT sẵn sàng</span>
                </label>
              </div>
              <p className="text-[11px] text-slate-600">
                Chỉ chọn được <strong>PT Trống</strong>, <strong>Lúa khô đã nhập xong</strong> hoặc <strong>PT Chờ đúng nhóm {pickingItem.supplier}</strong>. Các tàu đang bận hoặc đang chờ nhóm khác được tự động khóa.
              </p>
              {pickerFeedback && (
                <div
                  className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                    pickerFeedback.type === 'success'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-rose-300 bg-rose-50 text-rose-800'
                  }`}
                >
                  {pickerFeedback.text}
                </div>
              )}
            </div>

            <div className="overflow-y-auto p-4 space-y-5 flex-1">
              {/* Nhóm 1: 25 PT Nguyên Nguyên (Luôn ưu tiên) */}
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                  <span className="text-xs font-black uppercase text-emerald-800">
                    ⭐ Ưu Tiên 1: Đội Tàu Nguyên Nguyên ({filteredPickerVehicles.nnList.length} PT)
                  </span>
                  <span className="text-[11px] font-bold text-teal-700">
                    NN 16, 19, 21: ưu tiên để dành Tăng Bo lúa xe
                  </span>
                </div>
                {filteredPickerVehicles.nnList.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                    Không có phương tiện Nguyên Nguyên phù hợp bộ lọc.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {filteredPickerVehicles.nnList.map(renderPickerVehicleCard)}
                  </div>
                )}
              </div>

              {/* Nhóm 2: PT Ngoài */}
              <div>
                <div className="mb-2 text-xs font-black uppercase text-sky-800">
                  🚢 Nhóm 2: Phương Tiện Ngoài ({filteredPickerVehicles.extList.length} PT)
                </div>
                {filteredPickerVehicles.extList.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                    Không có phương tiện ngoài phù hợp bộ lọc.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {filteredPickerVehicles.extList.map(renderPickerVehicleCard)}
                  </div>
                )}
              </div>
            </div>

            {pickingItem.vehicleIds.length > 0 && (
              <div className="border-t border-slate-200 bg-slate-50 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-700">
                  Đã chọn <strong>{pickingItem.vehicleIds.length}</strong> PT cho {pickingItem.supplier}
                </div>
                <button
                  type="button"
                  disabled={isSyncingToWaitCol || eligibleForWaitCount === 0}
                  onClick={() => void handleSyncAssignedToWaitColumn()}
                  title="Chuyển các phương tiện Trống / Lúa khô đã xong vừa chọn sang cột PT Chờ bên Điều Phối PT"
                  className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-black text-white shadow-2xs hover:bg-amber-600 disabled:opacity-45 cursor-pointer"
                >
                  {isSyncingToWaitCol
                    ? 'Đang cập nhật PT Chờ...'
                    : `📌 Đưa vào cột PT Chờ (${eligibleForWaitCount} PT)`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL DÁN TỪ EXCEL */}
      {showPasteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-3xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900">📋 Dán Dữ Liệu Hợp Đồng Từ Excel</h3>
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="rounded-xl bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Đóng
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Copy các dòng từ sheet <strong>CHI TIẾT HĐ 2026</strong> (có thể kèm dòng tiêu đề) rồi dán vào ô bên dưới.
            </p>
            <div className="flex items-center gap-4 text-xs font-bold">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={importMode === 'append'}
                  onChange={() => setImportMode('append')}
                />
                <span>Thêm nối tiếp vào danh sách hiện có</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={importMode === 'replace'}
                  onChange={() => setImportMode('replace')}
                />
                <span>Thay thế toàn bộ danh sách cũ</span>
              </label>
            </div>
            <textarea
              rows={8}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Dán dữ liệu từ Excel vào đây..."
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs font-mono text-slate-900 focus:border-indigo-400 focus:bg-white focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handlePasteImport}
                className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-black text-white hover:bg-emerald-800 cursor-pointer"
              >
                Nhập Dữ Liệu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL THÊM HỢP ĐỒNG THỦ CÔNG */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-3xl bg-white p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900">➕ Thêm Lịch Nhận Hợp Đồng Mới</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-xl bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Đóng
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-bold text-slate-700">KCS Ký HĐ</label>
                <input
                  type="text"
                  value={newRow.kcs || ''}
                  onChange={(e) => setNewRow({ ...newRow, kcs: e.target.value })}
                  placeholder="VD: NHÂN, MINH..."
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700">Số HĐ</label>
                <input
                  type="text"
                  value={newRow.contractNo || ''}
                  onChange={(e) => setNewRow({ ...newRow, contractNo: e.target.value })}
                  placeholder="VD: 01/HT"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="col-span-2">
                <label className="font-bold text-slate-700">Nhà Cung Cấp *</label>
                <input
                  type="text"
                  value={newRow.supplier || ''}
                  onChange={(e) => setNewRow({ ...newRow, supplier: e.target.value })}
                  placeholder="VD: TẤN AN GIANG"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700">Ngày Nhận Dự Kiến</label>
                <input
                  type="date"
                  value={newRow.expectedDate || selectedDate}
                  onChange={(e) => setNewRow({ ...newRow, expectedDate: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700">Loại Lúa</label>
                <input
                  type="text"
                  value={newRow.riceType || ''}
                  onChange={(e) => setNewRow({ ...newRow, riceType: e.target.value })}
                  placeholder="OM18, ST25, ĐT8..."
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700">Sản Lượng (kg)</label>
                <input
                  type="number"
                  value={newRow.quantityKg ?? 0}
                  onChange={(e) => setNewRow({ ...newRow, quantityKg: Number(e.target.value) })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700">Đơn Giá (đ/kg)</label>
                <input
                  type="number"
                  value={newRow.pricePerKg ?? 0}
                  onChange={(e) => setNewRow({ ...newRow, pricePerKg: Number(e.target.value) })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="col-span-2">
                <label className="font-bold text-slate-700">Địa Điểm Cân</label>
                <input
                  type="text"
                  value={newRow.location || ''}
                  onChange={(e) => setNewRow({ ...newRow, location: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleAddManualRow}
                className="rounded-xl bg-indigo-700 px-4 py-2 text-xs font-black text-white hover:bg-indigo-800 cursor-pointer"
              >
                Lưu Hợp Đồng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ĐẨY SANG KẾ HOẠCH NHẬN HÀNG NGÀY */}
      {showPushModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900">
                🚀 Đẩy Sang Kế Hoạch Nhận Hàng Ngày
              </h3>
              <button
                type="button"
                onClick={() => setShowPushModal(false)}
                className="rounded-xl bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Đóng
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700">Chọn ngày cần đẩy sang Điều Phối PT</label>
                <input
                  type="date"
                  value={pushDate}
                  onChange={(e) => setPushDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-bold text-slate-900"
                />
                <p className="mt-1 text-[11px] font-bold text-indigo-700">
                  Hiện có {countForPushDate} đợt hợp đồng có ngày dự kiến {formatDateVN(pushDate)}.
                </p>
              </div>
              <div className="space-y-1.5">
                <label className="font-bold text-slate-700">Chế độ đồng bộ</label>
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 p-2.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={pushMode === 'merge'}
                    onChange={() => setPushMode('merge')}
                  />
                  <span>
                    <strong>Gộp thêm</strong> vào Kế hoạch ngày (giữ nguyên các dòng đã có)
                  </span>
                </label>
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 p-2.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={pushMode === 'replace'}
                    onChange={() => setPushMode('replace')}
                  />
                  <span>
                    <strong>Thay thế</strong> toàn bộ Kế hoạch ngày {formatDateVN(pushDate)}
                  </span>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPushModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isPushing || countForPushDate === 0}
                onClick={handlePushToDailyPlan}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-black text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {isPushing ? 'Đang đẩy...' : `Đẩy ${countForPushDate} Dòng Sang Kế Hoạch`}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MODAL THÔNG TIN LIÊN HỆ & ZALO PHƯƠNG TIỆN */}
      {contactModal && (() => {
        const v = contactModal.vehicle;
        const c = getVehicleContact(v);
        const cap = getEffectiveCapacityRange(v.capacityTons);
        const zaloUrl = buildZaloUrl(c.phone);
        const ownerZaloUrl =
          c.ownerPhone && c.ownerPhone !== c.phone ? buildZaloUrl(c.ownerPhone) : null;
        const contract = contactModal.contract;
        const dispatchMsg = contract
          ? [
              `🚢 LỆNH ĐIỀU PHỐI: ${v.name}${c.regNumber ? ` (${c.regNumber})` : ''}`,
              `📅 Ngày nhận dự kiến: ${formatDateVN(contract.expectedDate)}`,
              `🏢 Nhà cung cấp: ${contract.supplier}${contract.contractNo ? ` (HĐ ${contract.contractNo})` : ''}`,
              `🌾 Loại lúa: ${contract.riceType || '—'} · SL còn: ${((contract.remainingKg > 0 ? contract.remainingKg : contract.quantityKg) / 1000).toFixed(1)} tấn`,
              contract.location ? `📍 Địa điểm cân: ${contract.location}` : '',
              contract.note ? `📝 Ghi chú: ${contract.note}` : '',
            ]
              .filter(Boolean)
              .join('\n')
          : '';

        const copyToClipboard = (text: string, flag: string) => {
          navigator.clipboard?.writeText(text).then(() => {
            setCopiedFlag(flag);
            setTimeout(() => setCopiedFlag(null), 2000);
          });
        };

        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-block rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[10px] font-black text-blue-800">
                    {v.group === 'nguyen_nguyen' ? 'Đội Tàu Nguyên Nguyên' : 'Phương Tiện Ngoài'}
                  </span>
                  <h3 className="mt-1 text-lg font-black text-slate-900">
                    {v.name} {v.codeNumber ? `(${v.codeNumber})` : ''}
                  </h3>
                  <p className="text-xs font-bold text-slate-500">
                    Số ĐK: <span className="text-slate-800">{c.regNumber || 'Chưa cập nhật'}</span> · Chở:{' '}
                    <span className="text-slate-800">
                      {cap.minTons}–{cap.maxTons} tấn
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setContactModal(null)}
                  className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  Đóng
                </button>
              </div>

              <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <div>
                  <div className="text-[11px] font-bold text-slate-500">Thuyền trưởng / Tài công</div>
                  <div className="text-sm font-black text-slate-900">
                    {c.captain || 'Chưa có thuyền trưởng'}
                  </div>
                </div>
                {c.owner && (
                  <div>
                    <div className="text-[11px] font-bold text-slate-500">Chủ sở hữu</div>
                    <div className="font-bold text-slate-800">
                      {c.owner}
                      {c.ownerPhone && c.ownerPhone !== c.phone ? ` · ${c.ownerPhone}` : ''}
                    </div>
                  </div>
                )}
                <div>
                  <div className="text-[11px] font-bold text-slate-500">Số điện thoại / Zalo</div>
                  <div className="text-base font-black text-indigo-700">
                    {c.phone || 'Chưa có SĐT'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {zaloUrl && (
                  <a
                    href={zaloUrl}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2.5 text-xs font-black text-white hover:bg-blue-700"
                  >
                    <span>💬</span>
                    <span>Mở Zalo</span>
                  </a>
                )}
                {c.phone && (
                  <a
                    href={`tel:${c.phone.replace(/\D/g, '')}`}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-xs font-black text-white hover:bg-emerald-700"
                  >
                    <span>📞</span>
                    <span>Gọi</span>
                  </a>
                )}
                {c.phone && (
                  <button
                    type="button"
                    onClick={() => copyToClipboard(c.phone!, 'phone')}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <span>{copiedFlag === 'phone' ? '✅ Đã copy' : '📋 Copy SĐT'}</span>
                  </button>
                )}
              </div>

              {c.phone && (
                <p className="text-[11px] text-slate-500">
                  💡 Nếu Zalo báo <em>&quot;Trang không tìm thấy&quot;</em> (do mở web bên trong app Zalo hoặc chủ SĐT tắt tìm kiếm), hãy bấm <strong>Copy SĐT</strong> rồi dán vào ô tìm kiếm trong app Zalo, hoặc mở web bằng Safari/Chrome.
                </p>
              )}

              {ownerZaloUrl && (
                <a
                  href={ownerZaloUrl}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100"
                >
                  <span>💬</span>
                  <span>Mở Zalo Chủ Tàu ({c.owner} · {c.ownerPhone})</span>
                </a>
              )}

              {dispatchMsg && (
                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500">
                      Tin nhắn điều phối gửi nhanh qua Zalo
                    </span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(dispatchMsg, 'msg')}
                      className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      {copiedFlag === 'msg' ? '✅ Đã copy lệnh' : '📋 Copy lệnh gửi Zalo'}
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] font-sans text-slate-700">
                    {dispatchMsg}
                  </pre>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
