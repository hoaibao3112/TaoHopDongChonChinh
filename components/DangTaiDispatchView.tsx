'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DieuphoiHuongTangBo,
  DieuphoiLoai,
  XeDangTai,
} from '@/lib/dang-tai/types';
import { getEffectiveCapacityRange } from '@/lib/vehicle-board/defaults';
import { matchUnaccent } from '@/lib/dang-tai/unaccent';
import { VehicleBoardState, VehicleItem } from '@/lib/vehicle-board/types';

interface DangTaiDispatchViewProps {
  selectedDate: string;
  items: XeDangTai[];
  isReadOnly: boolean;
  onUpdateItems: (nextItems: XeDangTai[], successMessage?: string) => Promise<void>;
}

function getTruckWeightKg(truck: XeDangTai): number {
  return truck.tlHangKg && truck.tlHangKg > 0 ? truck.tlHangKg : truck.soLuongUocTinh || 0;
}

function formatDateVN(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

export default function DangTaiDispatchView({
  selectedDate,
  items,
  isReadOnly,
  onUpdateItems,
}: DangTaiDispatchViewProps) {
  const [tangBoBoats, setTangBoBoats] = useState<VehicleItem[]>([]);
  const [isLoadingBoats, setIsLoadingBoats] = useState<boolean>(true);
  const [boatsError, setBoatsError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [draggedTruckId, setDraggedTruckId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  // Modal xem chi tiết PT Ghe + danh sách xe tăng bo bên trong
  const [selectedBoatId, setSelectedBoatId] = useState<string | null>(null);
  // Modal thêm nhiều xe vào 1 ghe cụ thể
  const [addingToBoat, setAddingToBoat] = useState<VehicleItem | null>(null);
  const [addBoatDirection, setAddBoatDirection] = useState<DieuphoiHuongTangBo>('nsx_tm');
  const [addBoatWarning, setAddBoatWarning] = useState<string | null>(null);
  const [addBoatSearch, setAddBoatSearch] = useState<string>('');

  // Modal điều phối 1 xe (hỗ trợ mobile & chọn nhanh)
  const [assigningTruck, setAssigningTruck] = useState<XeDangTai | null>(null);
  const [assignType, setAssignType] = useState<DieuphoiLoai>('cho_dieu_phoi');
  const [assignBoatId, setAssignBoatId] = useState<string>('');
  const [assignDirection, setAssignDirection] = useState<DieuphoiHuongTangBo>('nsx_tm');
  const [assignKilnName, setAssignKilnName] = useState<string>('');

  // Tải danh sách PT ở cột PT TĂNG BO (read-only từ /api/vehicle-board)
  const loadTangBoBoats = useCallback(async () => {
    setIsLoadingBoats(true);
    setBoatsError(null);
    try {
      const res = await fetch(`/api/vehicle-board?date=${encodeURIComponent(selectedDate)}`, {
        cache: 'no-store',
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        data?: VehicleBoardState;
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || 'Không thể tải danh sách ghe từ Điều Phối PT');
      }
      const boats = (json.data.vehicles || [])
        .filter((v) => v.columnId === 'pt_tang_bo')
        .sort((a, b) => a.order - b.order);
      setTangBoBoats(boats);
    } catch (err: unknown) {
      setBoatsError(err instanceof Error ? err.message : 'Lỗi tải danh sách PT Tăng Bo');
    } finally {
      setIsLoadingBoats(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadTangBoBoats();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadTangBoBoats]);

  // Lọc xe theo từ khóa tìm kiếm (hỗ trợ không dấu cho ghe, biển số, khách hàng, loại lúa, lò...)
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return items;
    return items.filter((x) => {
      const hay = `${x.bienSoXe} ${x.nhaCungCap || ''} ${x.khachHangCan || ''} ${x.loaiLua} ${
        x.loaiHangCan || ''
      } ${x.tenTaiXe || ''} ${x.dieuPhoiGheName || ''} ${x.dieuPhoiLoNgoai || ''} ${x.ghiChu || ''}`;
      return matchUnaccent(hay, q);
    });
  }, [items, searchQuery]);

  // Phân nhóm xe theo 4 cột
  const waitingTrucks = useMemo(
    () => filteredItems.filter((x) => !x.dieuPhoiLoai || x.dieuPhoiLoai === 'cho_dieu_phoi'),
    [filteredItems]
  );

  const directTmTrucks = useMemo(
    () => filteredItems.filter((x) => x.dieuPhoiLoai === 'nhap_say_tm'),
    [filteredItems]
  );

  const tangBoTrucks = useMemo(
    () => filteredItems.filter((x) => x.dieuPhoiLoai === 'tang_bo_ghe'),
    [filteredItems]
  );

  const externalKilnTrucks = useMemo(
    () => filteredItems.filter((x) => x.dieuPhoiLoai === 'lo_ngoai'),
    [filteredItems]
  );

  // Thống kê sản lượng theo từng nhóm (tính trên toàn bộ items)
  const stats = useMemo(() => {
    const calc = (list: XeDangTai[]) => ({
      count: list.length,
      kg: list.reduce((sum, x) => sum + getTruckWeightKg(x), 0),
    });
    return {
      waiting: calc(items.filter((x) => !x.dieuPhoiLoai || x.dieuPhoiLoai === 'cho_dieu_phoi')),
      nhapSayTm: calc(items.filter((x) => x.dieuPhoiLoai === 'nhap_say_tm')),
      tangBo: calc(items.filter((x) => x.dieuPhoiLoai === 'tang_bo_ghe')),
      loNgoai: calc(items.filter((x) => x.dieuPhoiLoai === 'lo_ngoai')),
    };
  }, [items]);

  // Danh sách tên lò ngoài đã dùng trong ngày để gợi ý nhanh
  const knownKilns = useMemo(() => {
    const set = new Set<string>();
    items.forEach((x) => {
      if (x.dieuPhoiLoai === 'lo_ngoai' && x.dieuPhoiLoNgoai?.trim()) {
        set.add(x.dieuPhoiLoNgoai.trim());
      }
    });
    return Array.from(set);
  }, [items]);

  // Map gheId -> danh sách xe đang gán vào ghe đó
  const trucksByBoatId = useMemo(() => {
    const map = new Map<string, XeDangTai[]>();
    tangBoTrucks.forEach((t) => {
      const key = t.dieuPhoiGheId || '__unassigned__';
      const list = map.get(key) || [];
      list.push(t);
      map.set(key, list);
    });
    return map;
  }, [tangBoTrucks]);

  // Lọc danh sách ghe theo từ khóa tìm kiếm (khớp tên ghe hoặc có xe khớp bên trong)
  const filteredTangBoBoats = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return tangBoBoats;
    return tangBoBoats.filter((boat) => {
      const boatMatches = matchUnaccent(
        `${boat.name} ${boat.regNumber || ''} ${boat.codeNumber || ''}`,
        q
      );
      if (boatMatches) return true;
      const assigned = trucksByBoatId.get(boat.id) || [];
      return assigned.length > 0;
    });
  }, [tangBoBoats, trucksByBoatId, searchQuery]);

  // Các xe được gán vào ghe không còn nằm ở cột PT TĂNG BO bên Điều Phối PT
  const orphanTangBoGroups = useMemo(() => {
    const activeIds = new Set(tangBoBoats.map((b) => b.id));
    const groups: { gheId: string; gheName: string; trucks: XeDangTai[] }[] = [];
    trucksByBoatId.forEach((trucks, gheId) => {
      if (!activeIds.has(gheId)) {
        groups.push({
          gheId,
          gheName: trucks[0]?.dieuPhoiGheName || 'Ghe chưa xác định',
          trucks,
        });
      }
    });
    return groups;
  }, [tangBoBoats, trucksByBoatId]);

  const selectedBoat = useMemo(
    () => tangBoBoats.find((b) => b.id === selectedBoatId) || null,
    [tangBoBoats, selectedBoatId]
  );

  // Hàm cập nhật điều phối cho 1 xe
  const updateTruckDispatch = async (
    truckId: string,
    patch: {
      dieuPhoiLoai: DieuphoiLoai;
      dieuPhoiGheId?: string;
      dieuPhoiGheName?: string;
      dieuPhoiHuongTangBo?: DieuphoiHuongTangBo;
      dieuPhoiLoNgoai?: string;
    },
    toastText?: string
  ) => {
    if (isReadOnly) return;
    const now = new Date().toISOString();
    const nextItems = items.map((x) => {
      if (x.id !== truckId) return x;
      return {
        ...x,
        dieuPhoiLoai: patch.dieuPhoiLoai,
        dieuPhoiGheId: patch.dieuPhoiLoai === 'tang_bo_ghe' ? patch.dieuPhoiGheId : undefined,
        dieuPhoiGheName: patch.dieuPhoiLoai === 'tang_bo_ghe' ? patch.dieuPhoiGheName : undefined,
        dieuPhoiHuongTangBo:
          patch.dieuPhoiLoai === 'tang_bo_ghe' ? patch.dieuPhoiHuongTangBo || 'nsx_tm' : undefined,
        dieuPhoiLoNgoai: patch.dieuPhoiLoai === 'lo_ngoai' ? patch.dieuPhoiLoNgoai?.trim() || undefined : undefined,
        updatedAt: now,
      };
    });
    await onUpdateItems(nextItems, toastText);
  };

  const handleDropOnColumn = async (target: 'cho_dieu_phoi' | 'nhap_say_tm' | 'lo_ngoai') => {
    if (isReadOnly || !draggedTruckId) return;
    const truck = items.find((x) => x.id === draggedTruckId);
    setDraggedTruckId(null);
    setDragOverTarget(null);
    if (!truck) return;

    if (target === 'lo_ngoai') {
      await updateTruckDispatch(
        truck.id,
        {
          dieuPhoiLoai: 'lo_ngoai',
          dieuPhoiLoNgoai: truck.dieuPhoiLoNgoai || knownKilns[0] || '',
        },
        `Đã chuyển xe ${truck.bienSoXe} sang Sấy Lò Ngoài`
      );
    } else if (target === 'nhap_say_tm') {
      await updateTruckDispatch(
        truck.id,
        { dieuPhoiLoai: 'nhap_say_tm' },
        `Đã chuyển xe ${truck.bienSoXe} sang Nhập Sấy Trực Tiếp NSX TM`
      );
    } else {
      await updateTruckDispatch(
        truck.id,
        { dieuPhoiLoai: 'cho_dieu_phoi' },
        `Đã trả xe ${truck.bienSoXe} về Chờ Điều Phối`
      );
    }
  };

  const handleDropOnBoat = async (boat: VehicleItem) => {
    if (isReadOnly || !draggedTruckId) return;
    const truck = items.find((x) => x.id === draggedTruckId);
    setDraggedTruckId(null);
    setDragOverTarget(null);
    if (!truck) return;

    if (
      truck.dieuPhoiLoai === 'tang_bo_ghe' &&
      truck.dieuPhoiGheId &&
      truck.dieuPhoiGheId !== boat.id
    ) {
      window.alert(
        `Xe ${truck.bienSoXe} đã tăng bo ở ghe ${truck.dieuPhoiGheName || 'khác'} rồi!\nNếu muốn đổi sang ghe ${boat.name}, bạn phải qua ghe ${truck.dieuPhoiGheName || 'đó'} xóa xe này ra trước mới thêm vào đây được.`
      );
      return;
    }

    await updateTruckDispatch(
      truck.id,
      {
        dieuPhoiLoai: 'tang_bo_ghe',
        dieuPhoiGheId: boat.id,
        dieuPhoiGheName: boat.name,
        dieuPhoiHuongTangBo: truck.dieuPhoiHuongTangBo || 'nsx_tm',
      },
      `Đã xếp xe ${truck.bienSoXe} tăng bo vào ghe ${boat.name}`
    );
  };

  const openAssignModal = (truck: XeDangTai) => {
    setAssigningTruck(truck);
    setAssignType(truck.dieuPhoiLoai || 'cho_dieu_phoi');
    setAssignBoatId(truck.dieuPhoiGheId || tangBoBoats[0]?.id || '');
    setAssignDirection(truck.dieuPhoiHuongTangBo || 'nsx_tm');
    setAssignKilnName(truck.dieuPhoiLoNgoai || '');
  };

  const handleConfirmAssignModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningTruck || isReadOnly) return;

    if (assignType === 'tang_bo_ghe') {
      const boat = tangBoBoats.find((b) => b.id === assignBoatId);
      if (!boat) return;
      if (
        assigningTruck.dieuPhoiLoai === 'tang_bo_ghe' &&
        assigningTruck.dieuPhoiGheId &&
        assigningTruck.dieuPhoiGheId !== boat.id
      ) {
        window.alert(
          `Xe ${assigningTruck.bienSoXe} đã tăng bo ở ghe ${assigningTruck.dieuPhoiGheName || 'khác'} rồi!\nNếu muốn đổi sang ghe ${boat.name}, bạn phải qua ghe ${assigningTruck.dieuPhoiGheName || 'đó'} xóa xe này ra trước mới thêm vào đây được.`
        );
        return;
      }
      await updateTruckDispatch(
        assigningTruck.id,
        {
          dieuPhoiLoai: 'tang_bo_ghe',
          dieuPhoiGheId: boat.id,
          dieuPhoiGheName: boat.name,
          dieuPhoiHuongTangBo: assignDirection,
        },
        `Đã xếp xe ${assigningTruck.bienSoXe} vào ghe ${boat.name}`
      );
    } else if (assignType === 'lo_ngoai') {
      await updateTruckDispatch(
        assigningTruck.id,
        {
          dieuPhoiLoai: 'lo_ngoai',
          dieuPhoiLoNgoai: assignKilnName.trim() || undefined,
        },
        `Đã chuyển xe ${assigningTruck.bienSoXe} sang Sấy Lò Ngoài`
      );
    } else {
      await updateTruckDispatch(
        assigningTruck.id,
        { dieuPhoiLoai: assignType },
        assignType === 'nhap_say_tm'
          ? `Đã chuyển xe ${assigningTruck.bienSoXe} sang Nhập Sấy Trực Tiếp NSX TM`
          : `Đã trả xe ${assigningTruck.bienSoXe} về Chờ Điều Phối`
      );
    }
    setAssigningTruck(null);
  };

  const renderTruckCard = (truck: XeDangTai, accent: 'waiting' | 'tm' | 'kiln') => {
    const kg = getTruckWeightKg(truck);
    const isActual = Boolean(truck.tlHangKg && truck.tlHangKg > 0);
    const borderClass =
      accent === 'tm'
        ? 'border-emerald-300 border-l-4 border-l-emerald-600 bg-emerald-50/70 hover:bg-emerald-50'
        : accent === 'kiln'
        ? 'border-orange-300 border-l-4 border-l-orange-600 bg-orange-50/70 hover:bg-orange-50'
        : 'border-slate-300 border-l-4 border-l-slate-600 bg-white hover:bg-slate-50';

    return (
      <div
        key={truck.id}
        draggable={!isReadOnly}
        onDragStart={(e) => {
          if (isReadOnly) return;
          setDraggedTruckId(truck.id);
          e.dataTransfer.setData('text/plain', truck.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => {
          setDraggedTruckId(null);
          setDragOverTarget(null);
        }}
        className={`rounded-xl border p-2.5 shadow-2xs transition-all ${
          !isReadOnly ? 'cursor-grab active:cursor-grabbing' : ''
        } ${draggedTruckId === truck.id ? 'opacity-40 ring-2 ring-blue-400' : borderClass}`}
      >
        <div className="flex items-start justify-between gap-1.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center rounded-md bg-slate-900 px-1.5 py-0.5 text-[10px] font-black text-white font-mono">
                STT {truck.stt}
              </span>
              <span className="text-xs font-black text-slate-900 font-mono tracking-wide">
                🚛 {truck.bienSoXe}
              </span>
            </div>
            {(truck.nhaCungCap || truck.khachHangCan) && (
              <div className="mt-1 text-[11px] font-bold text-amber-900 truncate">
                🏢 {truck.nhaCungCap || truck.khachHangCan}
              </div>
            )}
          </div>

          <span
            className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-black font-mono ${
              isActual
                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                : 'bg-slate-100 text-slate-700 border border-slate-200'
            }`}
            title={isActual ? 'Trọng lượng cân thực tế' : 'Trọng lượng ước tính'}
          >
            {kg.toLocaleString('vi-VN')} kg
          </span>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-bold text-slate-700">
            🌾 {truck.loaiLua}
          </span>
          {truck.tenTaiXe && (
            <span className="text-slate-500 font-medium truncate">👤 {truck.tenTaiXe}</span>
          )}
          {isActual ? (
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-700">
              ✅ Đã cân
            </span>
          ) : (
            <span className="rounded bg-amber-50 px-1.5 py-0.5 font-bold text-amber-700">
              ⏳ Chờ cân
            </span>
          )}
        </div>

        {accent === 'kiln' && (
          <div className="mt-2 rounded-lg bg-orange-100/80 border border-orange-200 px-2 py-1 text-[11px] font-bold text-orange-900 flex items-center justify-between gap-2">
            <span className="truncate">
              🏭 {truck.dieuPhoiLoNgoai || 'Chưa ghi tên lò ngoài'}
            </span>
            {!isReadOnly && (
              <button
                type="button"
                onClick={() => openAssignModal(truck)}
                className="shrink-0 text-[10px] underline text-orange-700 hover:text-orange-950 cursor-pointer"
              >
                Đổi lò
              </button>
            )}
          </div>
        )}

        {!isReadOnly && (
          <div className="mt-2 pt-1.5 border-t border-slate-200/70 flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() => openAssignModal(truck)}
              className="rounded-lg bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 px-2 py-1 text-[10px] font-bold text-blue-700 transition-colors cursor-pointer"
            >
              🔀 Điều phối / Chọn ghe
            </button>
            {accent !== 'waiting' && (
              <button
                type="button"
                onClick={() =>
                  updateTruckDispatch(
                    truck.id,
                    { dieuPhoiLoai: 'cho_dieu_phoi' },
                    `Đã trả xe ${truck.bienSoXe} về Chờ Điều Phối`
                  )
                }
                className="rounded-lg px-2 py-1 text-[10px] font-bold text-slate-500 hover:bg-slate-200 hover:text-slate-900 transition-colors cursor-pointer"
                title="Trả về cột Chờ điều phối"
              >
                ↩️ Trả lại
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* THANH TÓM TẮT & CÔNG CỤ ĐIỀU PHỐI */}
      <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
              <span>🔀</span>
              <span>Bảng Điều Phối Xe Đăng Tài &amp; Ghe Tăng Bo — {formatDateVN(selectedDate)}</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Kéo thả thẻ xe vào các hướng nhập sấy hoặc thả thẳng vào <strong>PT Ghe đang ở cột PT TĂNG BO</strong> bên Điều Phối PT. Bấm vào thẻ PT Ghe để xem toàn bộ xe tăng bo bên trong.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64 sm:w-80">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400 text-xs pointer-events-none">
                🔍
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm ghe, biển số xe, khách hàng, loại lúa, lò..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-7 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa tìm kiếm"
                  className="absolute inset-y-0 right-1.5 flex items-center px-1 text-slate-400 hover:text-slate-700 cursor-pointer text-xs font-bold"
                >
                  ✕
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => void loadTangBoBoats()}
              disabled={isLoadingBoats}
              className="flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 px-3 py-1.5 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
              title="Đồng bộ lại danh sách ghe đang nằm ở cột PT TĂNG BO bên tab Điều Phối PT"
            >
              <span className={isLoadingBoats ? 'animate-spin inline-block' : ''}>🔄</span>
              <span>Cập nhật DS Ghe Tăng Bo ({tangBoBoats.length})</span>
            </button>
          </div>
        </div>

        {/* 4 Ô Thống Kê Nhanh */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="text-[11px] font-bold text-slate-500 uppercase">⏳ Chờ Điều Phối</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-black text-slate-900">{stats.waiting.count} xe</span>
              <span className="text-xs font-semibold text-slate-500">
                ({(stats.waiting.kg / 1000).toFixed(1)} tấn)
              </span>
            </div>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-bold text-emerald-700 uppercase">🌾 Sấy Trực Tiếp NSX TM</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-black text-emerald-800">{stats.nhapSayTm.count} xe</span>
              <span className="text-xs font-semibold text-emerald-700">
                ({(stats.nhapSayTm.kg / 1000).toFixed(1)} tấn)
              </span>
            </div>
          </div>
          <div className="rounded-2xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-bold text-teal-800 uppercase">🚢 Tăng Bo Qua Ghe (TM / CS1 / CS2)</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-black text-teal-900">{stats.tangBo.count} xe</span>
              <span className="text-xs font-semibold text-teal-700">
                ({(stats.tangBo.kg / 1000).toFixed(1)} tấn)
              </span>
            </div>
          </div>
          <div className="rounded-2xl border border-orange-200 bg-orange-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-bold text-orange-800 uppercase">🏭 Sấy Lò Ngoài</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-black text-orange-900">{stats.loNgoai.count} xe</span>
              <span className="text-xs font-semibold text-orange-700">
                ({(stats.loNgoai.kg / 1000).toFixed(1)} tấn)
              </span>
            </div>
          </div>
        </div>

        {boatsError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700">
            ⚠️ {boatsError}
          </div>
        )}
      </div>

      {/* BẢNG KANBAN 4 CỘT Y CHANG ĐIỀU PHỐI PT */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 items-start">
        {/* CỘT 1: XE CHỜ ĐIỀU PHỐI */}
        <div
          onDragOver={(e) => {
            if (isReadOnly) return;
            e.preventDefault();
            setDragOverTarget('col_waiting');
          }}
          onDragLeave={() => setDragOverTarget(null)}
          onDrop={(e) => {
            e.preventDefault();
            void handleDropOnColumn('cho_dieu_phoi');
          }}
          className={`flex flex-col rounded-2xl border bg-white shadow-xs overflow-hidden transition-all min-h-[380px] ${
            dragOverTarget === 'col_waiting' ? 'ring-2 ring-amber-400 border-amber-400' : 'border-slate-200'
          }`}
        >
          <div className="border-b-2 border-amber-400 bg-amber-200/90 px-3.5 py-2.5 flex items-center justify-between text-slate-950">
            <div>
              <div className="text-xs font-black uppercase tracking-wide">1. XE CHỜ ĐIỀU PHỐI</div>
              <div className="text-[10px] font-semibold text-slate-700">Xe mới về chưa phân bổ</div>
            </div>
            <span className="rounded-full bg-slate-900/15 px-2.5 py-0.5 text-xs font-black">
              {waitingTrucks.length}
            </span>
          </div>
          <div className="p-2.5 space-y-2 flex-1 bg-slate-50/50">
            {waitingTrucks.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400 italic">
                {items.length === 0 ? 'Chưa có xe đăng tài trong ngày' : 'Tất cả xe đã được điều phối'}
              </div>
            ) : (
              waitingTrucks.map((t) => renderTruckCard(t, 'waiting'))
            )}
          </div>
        </div>

        {/* CỘT 2: NHẬP SẤY TRỰC TIẾP - NSX TÂN MỸ */}
        <div
          onDragOver={(e) => {
            if (isReadOnly) return;
            e.preventDefault();
            setDragOverTarget('col_tm');
          }}
          onDragLeave={() => setDragOverTarget(null)}
          onDrop={(e) => {
            e.preventDefault();
            void handleDropOnColumn('nhap_say_tm');
          }}
          className={`flex flex-col rounded-2xl border bg-white shadow-xs overflow-hidden transition-all min-h-[380px] ${
            dragOverTarget === 'col_tm' ? 'ring-2 ring-emerald-500 border-emerald-500' : 'border-slate-200'
          }`}
        >
          <div className="border-b-2 border-emerald-600 bg-emerald-400 px-3.5 py-2.5 flex items-center justify-between text-slate-950">
            <div>
              <div className="text-xs font-black uppercase tracking-wide">2. SẤY TRỰC TIẾP NSX TM</div>
              <div className="text-[10px] font-semibold text-emerald-950">Lúa tươi nhập thẳng, không tăng bo</div>
            </div>
            <span className="rounded-full bg-black/15 px-2.5 py-0.5 text-xs font-black">
              {directTmTrucks.length}
            </span>
          </div>
          <div className="p-2.5 space-y-2 flex-1 bg-emerald-50/20">
            {directTmTrucks.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400 italic border-2 border-dashed border-emerald-200 rounded-xl">
                Kéo xe lúa tươi sấy thẳng NSX TM vào đây
              </div>
            ) : (
              directTmTrucks.map((t) => renderTruckCard(t, 'tm'))
            )}
          </div>
        </div>

        {/* CỘT 3: TĂNG BO QUA GHE (CHỈ CÁC PT ĐANG Ở CỘT PT TĂNG BO BÊN ĐIỀU PHỐI PT) */}
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden min-h-[380px]">
          <div className="border-b-2 border-teal-900 bg-teal-700 px-3.5 py-2.5 flex items-center justify-between text-white">
            <div>
              <div className="text-xs font-black uppercase tracking-wide">3. TĂNG BO QUA GHE</div>
              <div className="text-[10px] font-medium text-teal-100">
                Lấy từ cột PT TĂNG BO · Bấm vào ghe để xem xe
              </div>
            </div>
            <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-black">
              {tangBoBoats.length} ghe
            </span>
          </div>

          <div className="p-2.5 space-y-2.5 flex-1 bg-teal-50/20">
            {isLoadingBoats ? (
              <div className="py-10 text-center text-xs text-slate-400">
                Đang tải danh sách ghe từ Điều Phối PT...
              </div>
            ) : tangBoBoats.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50 p-4 text-center space-y-1.5">
                <div className="text-xl">🚢</div>
                <div className="text-xs font-bold text-amber-900">
                  Chưa có ghe nào ở cột &quot;PT TĂNG BO&quot;
                </div>
                <p className="text-[11px] text-amber-700 leading-relaxed">
                  Vui lòng qua tab <strong>Điều Phối PT</strong> kéo ghe cần dùng vào cột <strong>PT TĂNG BO</strong> trước, sau đó bấm nút cập nhật ở trên để bỏ xe vào ghe.
                </p>
              </div>
            ) : filteredTangBoBoats.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500">
                Không tìm thấy ghe hoặc xe nào khớp &quot;{searchQuery.trim()}&quot;.
              </div>
            ) : (
              filteredTangBoBoats.map((boat) => {
                const assigned = trucksByBoatId.get(boat.id) || [];
                const totalKg = assigned.reduce((sum, t) => sum + getTruckWeightKg(t), 0);
                const totalTons = totalKg / 1000;
                const capRange = getEffectiveCapacityRange(boat.capacityTons);
                const pct = boat.capacityTons > 0 ? Math.min(100, Math.round((totalTons / boat.capacityTons) * 100)) : 0;
                const isOver = totalTons > boat.capacityTons;
                const countNsxTm = assigned.filter((t) => (t.dieuPhoiHuongTangBo || 'nsx_tm') === 'nsx_tm').length;
                const countCs1 = assigned.filter((t) => t.dieuPhoiHuongTangBo === 'cs1').length;
                const countCs2 = assigned.filter((t) => t.dieuPhoiHuongTangBo === 'cs2').length;
                const isDropHover = dragOverTarget === `boat_${boat.id}`;

                return (
                  <div
                    key={boat.id}
                    onDragOver={(e) => {
                      if (isReadOnly) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverTarget(`boat_${boat.id}`);
                    }}
                    onDragLeave={() => setDragOverTarget(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      void handleDropOnBoat(boat);
                    }}
                    onClick={() => setSelectedBoatId(boat.id)}
                    className={`rounded-2xl border p-3 transition-all cursor-pointer shadow-2xs ${
                      isDropHover
                        ? 'border-teal-600 bg-teal-100 ring-2 ring-teal-500 scale-[1.01]'
                        : boat.group === 'nguyen_nguyen'
                        ? 'border-amber-300 border-l-4 border-l-red-600 bg-amber-50/75 hover:border-teal-500 hover:bg-amber-50'
                        : 'border-sky-300 border-l-4 border-l-sky-600 bg-sky-50/75 hover:border-teal-500 hover:bg-sky-50'
                    }`}
                    title="Bấm để xem thông tin các xe tăng bo trong ghe này"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className={`text-xs font-black leading-snug break-words ${
                            boat.group === 'nguyen_nguyen' ? 'text-red-700' : 'text-sky-900'
                          }`}
                        >
                          🚢 {boat.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-slate-600">
                          <span className="font-bold">
                            {boat.capacityTons}T (Chở {capRange.minTons}–{capRange.maxTons}T)
                          </span>
                          {boat.regNumber && <span className="font-mono">• {boat.regNumber}</span>}
                        </div>
                      </div>

                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${
                          assigned.length > 0
                            ? 'bg-teal-700 text-white'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {assigned.length} xe
                      </span>
                    </div>

                    {/* Thanh tiến độ tải trọng ghe */}
                    <div className="mt-2 space-y-1">
                      <div className="flex items-center justify-between text-[10px] font-bold">
                        <span className={isOver ? 'text-rose-700' : 'text-teal-800'}>
                          Đã xếp: {totalTons.toFixed(1)} / {boat.capacityTons} tấn
                        </span>
                        <span className="text-slate-500">{pct}%</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded-full transition-all ${
                            isOver ? 'bg-rose-600' : 'bg-teal-600'
                          }`}
                        />
                      </div>
                    </div>

                    {/* Phân loại hướng tăng bo + biển số xe preview */}
                    {assigned.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        <div className="flex flex-wrap gap-1 text-[9px] font-black">
                          {countNsxTm > 0 && (
                            <span className="rounded bg-teal-100 text-teal-900 px-1.5 py-0.5 border border-teal-200">
                              Tăng bo NSX TM: {countNsxTm} xe
                            </span>
                          )}
                          {countCs1 > 0 && (
                            <span className="rounded bg-indigo-100 text-indigo-900 px-1.5 py-0.5 border border-indigo-200">
                              Nhập sấy CS1: {countCs1} xe
                            </span>
                          )}
                          {countCs2 > 0 && (
                            <span className="rounded bg-purple-100 text-purple-900 px-1.5 py-0.5 border border-purple-200">
                              Nhập sấy CS2: {countCs2} xe
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {assigned.map((t) => (
                            <span
                              key={t.id}
                              className="inline-flex items-center gap-1 rounded-md bg-white/90 border border-slate-300 px-1.5 py-0.5 text-[10px] font-mono font-bold text-slate-800"
                            >
                              <span>#{t.stt}</span>
                              <span>{t.bienSoXe}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Nút hành động trên thẻ ghe */}
                    <div
                      className="mt-2.5 pt-2 border-t border-slate-200/70 flex items-center justify-between gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedBoatId(boat.id)}
                        className="rounded-lg bg-white hover:bg-teal-50 border border-teal-300 px-2.5 py-1 text-[10px] font-bold text-teal-800 transition-colors cursor-pointer"
                      >
                        👁️ Xem chi tiết ({assigned.length} xe)
                      </button>

                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            setAddBoatDirection('nsx_tm');
                            setAddBoatWarning(null);
                            setAddBoatSearch('');
                            setAddingToBoat(boat);
                          }}
                          className="rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-2.5 py-1 text-[10px] font-bold transition-colors cursor-pointer"
                        >
                          ➕ Thêm xe
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {/* Cảnh báo nếu có xe đang gán vào ghe đã bị rút khỏi cột PT TĂNG BO */}
            {orphanTangBoGroups.map((grp) => (
              <div
                key={grp.gheId}
                className="rounded-2xl border border-rose-300 bg-rose-50 p-3 space-y-2"
              >
                <div className="text-[11px] font-bold text-rose-800">
                  ⚠️ Ghe &quot;{grp.gheName}&quot; hiện không nằm ở cột PT TĂNG BO ({grp.trucks.length} xe)
                </div>
                <div className="flex flex-wrap gap-1">
                  {grp.trucks.map((t) => (
                    <span
                      key={t.id}
                      className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[10px] font-bold border border-rose-200"
                    >
                      {t.bienSoXe}
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => openAssignModal(t)}
                          className="text-blue-600 underline ml-1 cursor-pointer"
                        >
                          Đổi ghe
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* CỘT 4: SẤY LÒ NGOÀI (THUÊ NGOÀI) */}
        <div
          onDragOver={(e) => {
            if (isReadOnly) return;
            e.preventDefault();
            setDragOverTarget('col_kiln');
          }}
          onDragLeave={() => setDragOverTarget(null)}
          onDrop={(e) => {
            e.preventDefault();
            void handleDropOnColumn('lo_ngoai');
          }}
          className={`flex flex-col rounded-2xl border bg-white shadow-xs overflow-hidden transition-all min-h-[380px] ${
            dragOverTarget === 'col_kiln' ? 'ring-2 ring-orange-500 border-orange-500' : 'border-slate-200'
          }`}
        >
          <div className="border-b-2 border-orange-600 bg-orange-400 px-3.5 py-2.5 flex items-center justify-between text-slate-950">
            <div>
              <div className="text-xs font-black uppercase tracking-wide">4. SẤY LÒ NGOÀI</div>
              <div className="text-[10px] font-semibold text-orange-950">Thuê lò ngoài công ty nhập sấy</div>
            </div>
            <span className="rounded-full bg-black/15 px-2.5 py-0.5 text-xs font-black">
              {externalKilnTrucks.length}
            </span>
          </div>
          <div className="p-2.5 space-y-2 flex-1 bg-orange-50/20">
            {externalKilnTrucks.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400 italic border-2 border-dashed border-orange-200 rounded-xl">
                Kéo xe thuê sấy lò ngoài vào đây
              </div>
            ) : (
              externalKilnTrucks.map((t) => renderTruckCard(t, 'kiln'))
            )}
          </div>
        </div>
      </div>

      {/* MODAL XEM CHI TIẾT PT GHE & TOÀN BỘ XE TĂNG BO ĐÃ BỎ VÀO */}
      {selectedBoat && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto"
          onClick={() => setSelectedBoatId(null)}
        >
          <div
            className="w-full max-w-3xl rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const boatTrucks = trucksByBoatId.get(selectedBoat.id) || [];
              const totalKg = boatTrucks.reduce((sum, t) => sum + getTruckWeightKg(t), 0);
              const totalTons = totalKg / 1000;
              const capRange = getEffectiveCapacityRange(selectedBoat.capacityTons);

              return (
                <>
                  {/* Modal Header */}
                  <div className="bg-gradient-to-r from-teal-800 to-teal-700 px-6 py-4 text-white flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xl">🚢</span>
                        <h3 className="text-lg font-black">{selectedBoat.name}</h3>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-black uppercase ${
                            selectedBoat.group === 'nguyen_nguyen' ? 'bg-red-600' : 'bg-sky-600'
                          }`}
                        >
                          {selectedBoat.group === 'nguyen_nguyen' ? 'Nguyên Nguyên' : 'PT Ngoài'}
                        </span>
                      </div>
                      <p className="text-xs text-teal-100 mt-0.5">
                        Tải trọng: {selectedBoat.capacityTons} tấn (Chở thực tế {capRange.minTons}–{capRange.maxTons} tấn)
                        {selectedBoat.regNumber ? ` • ĐK: ${selectedBoat.regNumber}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedBoatId(null)}
                      className="rounded-xl bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-bold cursor-pointer"
                    >
                      ✕ Đóng
                    </button>
                  </div>

                  {/* Tổng quan ghe */}
                  <div className="px-6 py-3 bg-teal-50/70 border-b border-teal-100 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-4 text-xs">
                      <div>
                        <span className="text-slate-500 font-semibold">Số xe đang tăng bo: </span>
                        <strong className="text-teal-900 font-black">{boatTrucks.length} xe</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 font-semibold">Tổng sản lượng: </span>
                        <strong className="text-teal-900 font-black font-mono">
                          {totalKg.toLocaleString('vi-VN')} kg ({totalTons.toFixed(2)} tấn)
                        </strong>
                      </div>
                    </div>

                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setAddBoatDirection('nsx_tm');
                          setAddBoatWarning(null);
                          setAddBoatSearch('');
                          setAddingToBoat(selectedBoat);
                        }}
                        className="rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-3.5 py-1.5 text-xs font-bold shadow-xs cursor-pointer"
                      >
                        ➕ Thêm xe vào ghe này
                      </button>
                    )}
                  </div>

                  {/* Danh sách xe tăng bo chi tiết */}
                  <div className="p-5 max-h-[60vh] overflow-y-auto space-y-2.5">
                    {boatTrucks.length === 0 ? (
                      <div className="py-12 text-center text-slate-400 text-xs">
                        Chưa có xe tăng bo nào được xếp vào ghe <strong>{selectedBoat.name}</strong>.
                      </div>
                    ) : (
                      boatTrucks.map((t) => {
                        const kg = getTruckWeightKg(t);
                        const isActual = Boolean(t.tlHangKg && t.tlHangKg > 0);
                        const dir = t.dieuPhoiHuongTangBo || 'nsx_tm';

                        return (
                          <div
                            key={t.id}
                            className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="rounded-md bg-slate-900 text-white px-2 py-0.5 text-[11px] font-black font-mono">
                                  STT {t.stt}
                                </span>
                                <span className="text-sm font-black text-slate-900 font-mono">
                                  🚛 {t.bienSoXe}
                                </span>
                                <span className="rounded-md bg-slate-200/80 text-slate-800 px-2 py-0.5 text-[11px] font-bold">
                                  🌾 {t.loaiLua}
                                </span>
                                <span
                                  className={`rounded-md px-2 py-0.5 text-[11px] font-black font-mono ${
                                    isActual ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {kg.toLocaleString('vi-VN')} kg ({isActual ? 'Thực tế' : 'Ước tính'})
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                                {(t.nhaCungCap || t.khachHangCan) && (
                                  <span>
                                    🏢 <strong>{t.nhaCungCap || t.khachHangCan}</strong>
                                  </span>
                                )}
                                {t.tenTaiXe && <span>👤 {t.tenTaiXe}</span>}
                                {t.sdtTaiXe && <span className="font-mono">📞 {t.sdtTaiXe}</span>}
                                {t.gioCan && <span className="font-mono">⏱️ Cân lúc {t.gioCan}</span>}
                                {t.soPhieuCan && <span className="font-mono">🧾 Phiếu #{t.soPhieuCan}</span>}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {/* Chọn hướng Tăng bo NSX TM / Nhập sấy CS1 */}
                              {!isReadOnly ? (
                                <select
                                  value={dir}
                                  onChange={(e) =>
                                    void updateTruckDispatch(
                                      t.id,
                                      {
                                        dieuPhoiLoai: 'tang_bo_ghe',
                                        dieuPhoiGheId: selectedBoat.id,
                                        dieuPhoiGheName: selectedBoat.name,
                                        dieuPhoiHuongTangBo: e.target.value as DieuphoiHuongTangBo,
                                      },
                                      `Đã cập nhật hướng cho xe ${t.bienSoXe}`
                                    )
                                  }
                                  className="rounded-xl border border-teal-300 bg-white px-2.5 py-1.5 text-xs font-bold text-teal-900 focus:outline-none cursor-pointer"
                                >
                                  <option value="nsx_tm">Tăng bo NSX TM</option>
                                  <option value="cs1">Nhập sấy Cơ sở 1</option>
                                  <option value="cs2">Nhập sấy Cơ sở 2</option>
                                </select>
                              ) : (
                                <span className="rounded-xl bg-teal-100 px-2.5 py-1 text-xs font-bold text-teal-900">
                                  {dir === 'cs2'
                                    ? 'Nhập sấy Cơ sở 2'
                                    : dir === 'cs1'
                                    ? 'Nhập sấy Cơ sở 1'
                                    : 'Tăng bo NSX TM'}
                                </span>
                              )}

                              {!isReadOnly && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateTruckDispatch(
                                      t.id,
                                      { dieuPhoiLoai: 'cho_dieu_phoi' },
                                      `Đã gỡ xe ${t.bienSoXe} khỏi ghe ${selectedBoat.name}`
                                    )
                                  }
                                  className="rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1.5 text-xs font-bold text-rose-700 cursor-pointer"
                                  title="Gỡ xe này ra khỏi ghe"
                                >
                                  ✕ Gỡ xe
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* MODAL THÊM NHANH NHIỀU XE VÀO 1 PT GHE */}
      {addingToBoat && !isReadOnly && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-5"
          onClick={() => setAddingToBoat(null)}
        >
          <div
            className="w-full max-w-xl rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-teal-700 px-5 py-4 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm sm:text-base font-black">
                  ➕ Thêm Xe Tăng Bo Vào Ghe {addingToBoat.name}
                </h3>
                <p className="text-[11px] text-teal-100">
                  Chọn hướng nhập sấy rồi bấm &quot;+ Thêm&quot; ở các xe bên dưới
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddingToBoat(null)}
                className="rounded-xl bg-white/15 hover:bg-white/25 px-3 py-1 text-xs font-bold cursor-pointer"
              >
                Đóng
              </button>
            </div>

            <div className="p-4 border-b border-slate-100 bg-slate-50 flex flex-wrap items-center gap-3 text-xs">
              <span className="font-bold text-slate-700">Hướng tăng bo mặc định:</span>
              <label className="flex items-center gap-1.5 cursor-pointer font-bold text-teal-900">
                <input
                  type="radio"
                  name="addBoatDir"
                  checked={addBoatDirection === 'nsx_tm'}
                  onChange={() => setAddBoatDirection('nsx_tm')}
                />
                <span>Tăng bo NSX Tân Mỹ</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer font-bold text-indigo-900">
                <input
                  type="radio"
                  name="addBoatDir"
                  checked={addBoatDirection === 'cs1'}
                  onChange={() => setAddBoatDirection('cs1')}
                />
                <span>Nhập sấy Cơ sở 1</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer font-bold text-purple-900">
                <input
                  type="radio"
                  name="addBoatDir"
                  checked={addBoatDirection === 'cs2'}
                  onChange={() => setAddBoatDirection('cs2')}
                />
                <span>Nhập sấy Cơ sở 2</span>
              </label>
            </div>

            {/* 1 ô tìm kiếm biển số xe hoặc khách hàng */}
            <div className="px-4 pt-3 pb-1 bg-white">
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400 text-xs">
                  🔍
                </span>
                <input
                  type="text"
                  value={addBoatSearch}
                  onChange={(e) => setAddBoatSearch(e.target.value)}
                  placeholder="Tìm biển số xe hoặc khách hàng (vd: 62H, Lâm Tây Ninh)..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 pl-8 pr-8 py-2 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                />
                {addBoatSearch && (
                  <button
                    type="button"
                    onClick={() => setAddBoatSearch('')}
                    aria-label="Xóa tìm kiếm"
                    className="absolute inset-y-0 right-2 flex items-center px-1.5 text-slate-400 hover:text-slate-700 cursor-pointer text-xs font-bold"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {addBoatWarning && (
              <div className="mx-4 mt-3 rounded-2xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800 flex items-start justify-between gap-2">
                <span>⚠️ {addBoatWarning}</span>
                <button
                  type="button"
                  onClick={() => setAddBoatWarning(null)}
                  className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-rose-600 hover:bg-rose-100 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            <div className="p-4 max-h-[55vh] overflow-y-auto space-y-2">
              {(() => {
                const q = addBoatSearch.trim();
                const filteredModalItems = q
                  ? items.filter((t) =>
                      matchUnaccent(
                        `${t.bienSoXe} ${t.nhaCungCap || ''} ${t.khachHangCan || ''}`,
                        q
                      )
                    )
                  : items;

                if (filteredModalItems.length === 0) {
                  return (
                    <div className="py-8 text-center text-xs text-slate-400">
                      {q
                        ? `Không tìm thấy xe hoặc khách hàng nào khớp "${q}".`
                        : 'Chưa có xe nào đăng tài trong ngày.'}
                    </div>
                  );
                }

                return filteredModalItems.map((t) => {
                  const isInThisBoat =
                    t.dieuPhoiLoai === 'tang_bo_ghe' && t.dieuPhoiGheId === addingToBoat.id;
                  const isInOtherBoat =
                    t.dieuPhoiLoai === 'tang_bo_ghe' &&
                    !!t.dieuPhoiGheId &&
                    t.dieuPhoiGheId !== addingToBoat.id;
                  const isDirectTm = t.dieuPhoiLoai === 'nhap_say_tm';
                  const isLoNgoai = t.dieuPhoiLoai === 'lo_ngoai';

                  return (
                    <div
                      key={t.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-2.5 transition-colors ${
                        isInThisBoat
                          ? 'border-teal-400 bg-teal-50/90'
                          : isInOtherBoat
                          ? 'border-amber-400 bg-amber-50/90'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-black text-slate-900">
                          <span className="rounded bg-slate-900 text-white px-1.5 py-0.5 text-[10px] font-mono">
                            STT {t.stt}
                          </span>
                          <span className="font-mono">{t.bienSoXe}</span>
                          <span className="text-slate-500 font-semibold">
                            • {getTruckWeightKg(t).toLocaleString('vi-VN')} kg
                          </span>
                          {isInThisBoat && (
                            <span className="rounded-full bg-teal-700 text-white px-2 py-0.5 text-[10px] font-bold">
                              🚢 Đang tăng bo ở ghe này
                            </span>
                          )}
                          {isInOtherBoat && (
                            <span className="rounded-full bg-amber-600 text-white px-2 py-0.5 text-[10px] font-bold">
                              🚢 Tăng bo: {t.dieuPhoiGheName || 'Ghe khác'}
                            </span>
                          )}
                          {isDirectTm && (
                            <span className="rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                              🌾 Đang ở NSX TM
                            </span>
                          )}
                          {isLoNgoai && (
                            <span className="rounded-full bg-orange-100 text-orange-800 border border-orange-300 px-2 py-0.5 text-[10px] font-bold">
                              🔥 Lò: {t.dieuPhoiLoNgoai || 'Lò ngoài'}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {t.nhaCungCap || t.khachHangCan || 'Chưa ghi NCC'} • Lúa {t.loaiLua}
                        </div>
                      </div>

                      {isInThisBoat ? (
                        <button
                          type="button"
                          onClick={() =>
                            setAddBoatWarning(
                              `Xe ${t.bienSoXe} đã tăng bo ở ghe ${addingToBoat.name} rồi!`
                            )
                          }
                          className="shrink-0 rounded-xl bg-teal-100 text-teal-900 border border-teal-300 px-3 py-1.5 text-xs font-bold cursor-pointer"
                        >
                          ✓ Đã ở ghe này
                        </button>
                      ) : isInOtherBoat ? (
                        <button
                          type="button"
                          onClick={() =>
                            setAddBoatWarning(
                              `Xe ${t.bienSoXe} đã tăng bo ở ghe ${t.dieuPhoiGheName || 'khác'} rồi! Muốn đổi sang ${addingToBoat.name}, bạn phải qua ghe ${t.dieuPhoiGheName || 'đó'} xóa xe này ra trước mới thêm vào đây được.`
                            )
                          }
                          className="shrink-0 rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 text-xs font-bold cursor-pointer"
                        >
                          🔒 Đã tăng bo {t.dieuPhoiGheName || 'ghe khác'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setAddBoatWarning(null);
                            void updateTruckDispatch(
                              t.id,
                              {
                                dieuPhoiLoai: 'tang_bo_ghe',
                                dieuPhoiGheId: addingToBoat.id,
                                dieuPhoiGheName: addingToBoat.name,
                                dieuPhoiHuongTangBo: addBoatDirection,
                              },
                              `Đã thêm xe ${t.bienSoXe} vào ghe ${addingToBoat.name}`
                            );
                          }}
                          className="shrink-0 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-3 py-1.5 text-xs font-bold cursor-pointer"
                        >
                          + Thêm
                        </button>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* MODAL ĐIỀU PHỐI 1 XE (CHO PHÉP CHỌN HƯỚNG / CHỌN GHE / NHẬP TÊN LÒ NGOÀI) */}
      {assigningTruck && !isReadOnly && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => setAssigningTruck(null)}
        >
          <form
            onSubmit={handleConfirmAssignModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  🔀 Điều Phối Xe {assigningTruck.bienSoXe}
                </h3>
                <p className="text-xs text-slate-500">
                  STT {assigningTruck.stt} • {getTruckWeightKg(assigningTruck).toLocaleString('vi-VN')} kg • Lúa {assigningTruck.loaiLua}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssigningTruck(null)}
                className="text-slate-400 hover:text-slate-700 text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">Chọn hướng nhập sấy:</label>
              <div className="grid grid-cols-1 gap-2 text-xs font-bold">
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 p-2.5 cursor-pointer hover:bg-slate-50">
                  <input
                    type="radio"
                    name="assignType"
                    checked={assignType === 'cho_dieu_phoi'}
                    onChange={() => setAssignType('cho_dieu_phoi')}
                  />
                  <span>⏳ Chờ điều phối</span>
                </label>
                <label className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 cursor-pointer hover:bg-emerald-50">
                  <input
                    type="radio"
                    name="assignType"
                    checked={assignType === 'nhap_say_tm'}
                    onChange={() => setAssignType('nhap_say_tm')}
                  />
                  <span>🌾 Nhập sấy trực tiếp NSX Tân Mỹ (không tăng bo)</span>
                </label>
                <label className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/50 p-2.5 cursor-pointer hover:bg-teal-50">
                  <input
                    type="radio"
                    name="assignType"
                    checked={assignType === 'tang_bo_ghe'}
                    onChange={() => setAssignType('tang_bo_ghe')}
                  />
                  <span>🚢 Tăng bo qua Ghe (chọn ghe bên PT Tăng Bo)</span>
                </label>
                <label className="flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50/50 p-2.5 cursor-pointer hover:bg-orange-50">
                  <input
                    type="radio"
                    name="assignType"
                    checked={assignType === 'lo_ngoai'}
                    onChange={() => setAssignType('lo_ngoai')}
                  />
                  <span>🏭 Sấy Lò Ngoài (thuê ngoài)</span>
                </label>
              </div>
            </div>

            {assignType === 'tang_bo_ghe' && (
              <div className="space-y-3 rounded-2xl bg-teal-50/80 border border-teal-200 p-3.5">
                {tangBoBoats.length === 0 ? (
                  <p className="text-xs font-semibold text-amber-800">
                    ⚠️ Hiện chưa có ghe nào ở cột <strong>PT TĂNG BO</strong> bên Điều Phối PT. Vui lòng kéo ghe vào cột PT TĂNG BO trước!
                  </p>
                ) : (
                  <>
                    <div>
                      <label className="block text-[11px] font-bold text-teal-900 mb-1">
                        Chọn Ghe Tăng Bo (từ cột PT TĂNG BO):
                      </label>
                      <select
                        value={assignBoatId}
                        onChange={(e) => setAssignBoatId(e.target.value)}
                        required
                        className="w-full rounded-xl border border-teal-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none"
                      >
                        <option value="">-- Chọn ghe --</option>
                        {tangBoBoats.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.capacityTons}T)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-teal-900 mb-1">
                        Đích đến:
                      </label>
                      <select
                        value={assignDirection}
                        onChange={(e) => setAssignDirection(e.target.value as DieuphoiHuongTangBo)}
                        className="w-full rounded-xl border border-teal-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none"
                      >
                        <option value="nsx_tm">Tăng bo NSX Tân Mỹ</option>
                        <option value="cs1">Nhập sấy Cơ sở 1</option>
                        <option value="cs2">Nhập sấy Cơ sở 2</option>
                      </select>
                    </div>
                  </>
                )}
              </div>
            )}

            {assignType === 'lo_ngoai' && (
              <div className="space-y-2 rounded-2xl bg-orange-50/80 border border-orange-200 p-3.5">
                <label className="block text-[11px] font-bold text-orange-900">
                  Tên Lò Ngoài thuê sấy:
                </label>
                <input
                  type="text"
                  value={assignKilnName}
                  onChange={(e) => setAssignKilnName(e.target.value)}
                  placeholder="Ví dụ: Lò Tư Đen, Lò Ba Hùng..."
                  className="w-full rounded-xl border border-orange-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none"
                />
                {knownKilns.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {knownKilns.map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setAssignKilnName(k)}
                        className="rounded-lg bg-white border border-orange-300 px-2 py-0.5 text-[10px] font-bold text-orange-900 hover:bg-orange-100 cursor-pointer"
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setAssigningTruck(null)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={assignType === 'tang_bo_ghe' && (!assignBoatId || tangBoBoats.length === 0)}
                className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white px-5 py-2 text-xs font-bold shadow-md cursor-pointer"
              >
                Lưu Điều Phối
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
