'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import {
  BarChart3,
  Calendar,
  CalendarClock,
  CalendarDays,
  Camera,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Cog,
  Crown,
  Factory,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  Flame,
  Home,
  KeyRound,
  LogOut,
  ReceiptText,
  Scissors,
  SearchCheck,
  ShieldCheck,
  Ship,
  SlidersHorizontal,
  TrendingUp,
  Truck,
  User,
  UserCheck,
  Wheat,
  type LucideIcon,
} from 'lucide-react';
import { UserRole } from '@/lib/auth';
import { MODULE_TONE_STYLES, type ModuleTone } from '@/lib/ui/moduleTones';

interface RoleBadgeConfig {
  label: string;
  icon: LucideIcon;
  containerCls: string;
  strokeCls: string;
}

const ROLE_BADGE_MAP: Record<Exclude<UserRole, null>, RoleBadgeConfig> = {
  dangtai: {
    label: 'Phương Tiện (chonchinh)',
    icon: Ship,
    containerCls: 'border-blue-300 bg-blue-50 text-blue-900',
    strokeCls: 'stroke-blue-800',
  },
  baocao: {
    label: 'Báo Cáo Chưa Xay',
    icon: BarChart3,
    containerCls: 'border-emerald-300 bg-emerald-50 text-emerald-900',
    strokeCls: 'stroke-emerald-800',
  },
  chingoc: {
    label: 'Báo Cáo Nhập Ngày',
    icon: Calendar,
    containerCls: 'border-indigo-300 bg-indigo-50 text-indigo-900',
    strokeCls: 'stroke-indigo-800',
  },
  payroll: {
    label: 'Hoài Bảo (Tính Lương)',
    icon: User,
    containerCls: 'border-amber-200 bg-amber-50 text-amber-800',
    strokeCls: 'stroke-amber-700',
  },
  contracts: {
    label: 'Chơn Chính (Hợp Đồng)',
    icon: User,
    containerCls: 'border-blue-200 bg-blue-50 text-blue-800',
    strokeCls: 'stroke-blue-700',
  },
  husk: {
    label: 'Đội Trấu (teamlua)',
    icon: Truck,
    containerCls: 'border-amber-300 bg-amber-50 text-amber-900',
    strokeCls: 'stroke-amber-800',
  },
  admin: {
    label: 'Quản Trị Viên',
    icon: Crown,
    containerCls: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    strokeCls: 'stroke-indigo-700',
  },
  kiemtra: {
    label: 'Kiểm Tra Lúa',
    icon: SearchCheck,
    containerCls: 'border-rose-200 bg-rose-50 text-rose-800',
    strokeCls: 'stroke-rose-700',
  },
  ip_viewer: {
    label: 'Quản Lý IP',
    icon: ShieldCheck,
    containerCls: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    strokeCls: 'stroke-indigo-700',
  },
};

interface NavTabItem {
  href: string;
  label: string;
  icon: LucideIcon;
  tone: ModuleTone;
  active: boolean;
  visible: boolean;
  badge?: string;
}

export default function AppHeader() {
  const pathname = usePathname();
  const [role] = useState<UserRole | null>(() => {
    if (typeof document !== 'undefined') {
      const match = document.cookie.match(/(?:^|; )auth_user_role=([^;]*)/);
      const val = match ? (decodeURIComponent(match[1]) as UserRole) : null;
      if (
        val === 'payroll' ||
        val === 'contracts' ||
        val === 'admin' ||
        val === 'husk' ||
        val === 'baocao' ||
        val === 'dangtai' ||
        val === 'chingoc' ||
        val === 'kiemtra' ||
        val === 'ip_viewer'
      ) {
        return val;
      }
    }
    return null;
  });

  const isHome = pathname === '/';
  const isTaoHopDong = pathname.startsWith('/tao-hop-dong') || pathname.startsWith('/contracts');
  const isTruHopDong = pathname.startsWith('/tru-hop-dong');
  const isBangKe = pathname.startsWith('/bang-ke');
  const isDoiChieuPhieuLua = pathname.startsWith('/doi-chieu-phieu-lua');
  const isKiemTraPhieuKe = pathname.startsWith('/kiem-tra-phieu-ke');
  const isKiemTraHopDong = pathname.startsWith('/kiem-tra-hop-dong');
  const isPayroll = pathname.startsWith('/tinh-luong');
  const isNhapSay = pathname === '/nhap-say';
  const isNhapSayCS1 = pathname.startsWith('/nhap-say-cs1');
  const isNhapSayTM = pathname.startsWith('/nhap-say-tm');
  const isXuatNSXTM = pathname.startsWith('/xuat-nsx-tm');
  const isChumLo = pathname.startsWith('/chum-lo');
  const isLauBongDtm = pathname.startsWith('/lau-bong-dtm');
  const isXuatTrau = pathname.startsWith('/xuat-trau');
  const isBaoCaoXuatTrau = pathname.startsWith('/bao-cao-xuat-trau');
  const isBaoCao = pathname.startsWith('/bao-cao-chua-xay');
  const isBaoCaoNhapNgay = pathname.startsWith('/bao-cao-nhap-ngay');
  const isBaoCaoHopDong = pathname.startsWith('/bao-cao-hop-dong');
  const isBaoCaoKcs = pathname.startsWith('/bao-cao-kcs');
  const isLichHopDong = pathname.startsWith('/lich-hop-dong');
  const isBaoCaoTienDo = pathname.startsWith('/bao-cao-tien-do');
  const isKeHoachThuMua = pathname.startsWith('/ke-hoach-thu-mua');
  const isBaoCaoLucXay = pathname.startsWith('/bao-cao-luc-xay');
  const isBaoCaoThuHoi = pathname.startsWith('/bao-cao-thu-hoi');
  const isDanhGiaThuHoi = pathname.startsWith('/danh-gia-thu-hoi');
  const isDangTai = pathname.startsWith('/dang-tai');
  const isNhapPhieuCan = pathname.startsWith('/nhap-phieu-can');
  const isNhapXayLua = pathname.startsWith('/nhap-xay-lua');
  const isLocFileLua = pathname.startsWith('/loc-file-lua');
  const isThongKeLua = pathname.startsWith('/thong-ke-lua');
  const isKiemTraLua = pathname.startsWith('/kiem-tra-lua');
  const isDieuPhoiPT = pathname.startsWith('/dieu-phoi-pt');
  const isAdminMatKhau = pathname.startsWith('/admin-mat-khau');
  const isQuanLyIp = pathname.startsWith('/quan-ly-ip');
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Điều khiển cuộn ngang thanh menu tabs (nút mũi tên trái/phải + lăn chuột + tự căn tab đang mở)
  const navRef = useRef<HTMLElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollArrows = useCallback(() => {
    const el = navRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    updateScrollArrows();
    const el = navRef.current;
    if (!el) return;

    const handleResize = () => updateScrollArrows();
    window.addEventListener('resize', handleResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateScrollArrows);
      ro.observe(el);
      if (el.firstElementChild) {
        ro.observe(el.firstElementChild);
      }
    }
    return () => {
      window.removeEventListener('resize', handleResize);
      ro?.disconnect();
    };
  }, [updateScrollArrows, role]);

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('a[href]'));
    const activeLink =
      links.find((a) => a.getAttribute('href') === pathname) ||
      links.find((a) => {
        const href = a.getAttribute('href') || '';
        return href !== '/' && pathname.startsWith(href);
      });
    if (activeLink) {
      activeLink.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      const timer = window.setTimeout(updateScrollArrows, 350);
      return () => window.clearTimeout(timer);
    }
  }, [pathname, updateScrollArrows]);

  const handleScrollNav = (direction: 'left' | 'right') => {
    const el = navRef.current;
    if (!el) return;
    const step = Math.max(240, Math.round(el.clientWidth * 0.55));
    el.scrollBy({
      left: direction === 'left' ? -step : step,
      behavior: 'smooth',
    });
  };

  const handleNavWheel = (e: React.WheelEvent<HTMLElement>) => {
    const el = navRef.current;
    if (!el) return;
    if (el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  };

  const handleLogout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    if (typeof document !== 'undefined') {
      document.cookie =
        'auth_contract_session=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT';
      document.cookie =
        'auth_user_role=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    }
    window.location.href = '/login';
  };

  // Quyền truy cập các tab
  const canAccessContracts =
    role === 'contracts' || role === 'dangtai' || role === 'admin' || role === null;
  const canAccessTruHopDong =
    role === 'admin' ||
    role === 'contracts' ||
    role === 'dangtai' ||
    role === 'payroll' ||
    role === 'chingoc' ||
    role === 'baocao' ||
    role === null;
  const canAccessBangKe =
    role === 'admin' ||
    role === 'contracts' ||
    role === 'dangtai' ||
    role === 'payroll' ||
    role === 'chingoc' ||
    role === 'baocao' ||
    role === null;
  const canAccessPayroll = role === 'payroll' || role === 'admin' || role === null;
  const canAccessHusk = role === 'husk' || role === 'payroll' || role === 'admin' || role === null;
  const canAccessBaoCaoXuatTrau =
    role === 'husk' ||
    role === 'payroll' ||
    role === 'baocao' ||
    role === 'chingoc' ||
    role === 'dangtai' ||
    role === 'admin' ||
    role === null;
  const canAccessBaoCao = role === 'baocao' || role === 'admin';
  const canAccessBaoCaoNhapNgay = role === 'chingoc' || role === 'admin';
  const canAccessBaoCaoHopDong =
    role === 'baocao' ||
    role === 'chingoc' ||
    role === 'contracts' ||
    role === 'dangtai' ||
    role === 'admin' ||
    role === null;
  const canAccessDangTai = role === 'dangtai' || role === 'admin';
  const canAccessNhapPhieuCan =
    role === 'admin' ||
    role === 'dangtai' ||
    role === 'payroll' ||
    role === 'contracts' ||
    role === 'chingoc' ||
    role === 'baocao' ||
    role === null;
  const canAccessLocFileLua =
    role === 'admin' ||
    role === 'dangtai' ||
    role === 'payroll' ||
    role === 'contracts' ||
    role === 'chingoc' ||
    role === 'baocao' ||
    role === 'kiemtra' ||
    role === null;
  const canAccessThongKeLua =
    role === 'admin' || role === 'payroll' || role === 'baocao' || role === 'contracts' || role === null;
  const canAccessKiemTraLua =
    role === 'kiemtra' ||
    role === 'admin' ||
    role === 'payroll' ||
    role === 'baocao' ||
    role === 'contracts' ||
    role === null;
  const canAccessDieuPhoiPT =
    role === 'dangtai' || role === 'admin' || role === 'payroll' || role === 'contracts' || role === null;

  const roleBadge = role ? ROLE_BADGE_MAP[role] : null;
  const RoleBadgeIcon = roleBadge?.icon;

  const navItems: NavTabItem[] = [
    {
      href: '/',
      label: 'Trang Chủ',
      icon: Home,
      tone: 'emerald',
      active: isHome,
      visible: role !== 'ip_viewer',
    },
    {
      href: '/tao-hop-dong',
      label: 'Tạo Hợp Đồng',
      icon: FilePlus2,
      tone: 'blue',
      active: isTaoHopDong,
      visible: canAccessContracts,
    },
    {
      href: '/tru-hop-dong',
      label: 'Trừ Hợp Đồng',
      icon: Scissors,
      tone: 'emerald',
      active: isTruHopDong,
      visible: canAccessTruHopDong,
      badge: 'Mới',
    },
    {
      href: '/bang-ke',
      label: 'Bảng Kê Mua Hàng',
      icon: ReceiptText,
      tone: 'teal',
      active: isBangKe,
      visible: canAccessBangKe,
      badge: 'Mới',
    },
    {
      href: '/kiem-tra-phieu-ke',
      label: 'Kiểm Tra Phiếu Kê',
      icon: SearchCheck,
      tone: 'sky',
      active: isKiemTraPhieuKe,
      visible: canAccessBangKe,
      badge: 'Mới',
    },
    {
      href: '/doi-chieu-phieu-lua',
      label: 'Đối Chiếu Phiếu → Lúa Tươi',
      icon: ClipboardCheck,
      tone: 'emerald',
      active: isDoiChieuPhieuLua,
      visible: canAccessBangKe || canAccessKiemTraLua,
      badge: 'Mới',
    },
    {
      href: '/kiem-tra-hop-dong',
      label: 'Kiểm Tra Hợp Đồng',
      icon: FileCheck2,
      tone: 'blue',
      active: isKiemTraHopDong,
      visible: canAccessBangKe,
      badge: 'Mới',
    },
    {
      href: '/tinh-luong',
      label: 'Xuất Lúa CS1',
      icon: Wheat,
      tone: 'amber',
      active: isPayroll,
      visible: canAccessPayroll,
    },
    {
      href: '/nhap-say-cs1',
      label: 'Nhập Sấy CS1',
      icon: Wheat,
      tone: 'orange',
      active: isNhapSayCS1,
      visible: canAccessPayroll,
    },
    {
      href: '/nhap-say',
      label: 'Lương Đội Dương (CS2)',
      icon: Flame,
      tone: 'orange',
      active: isNhapSay,
      visible: canAccessPayroll,
    },
    {
      href: '/nhap-say-tm',
      label: 'Nhập Sấy NSX TM',
      icon: Wheat,
      tone: 'emerald',
      active: isNhapSayTM,
      visible: canAccessPayroll,
      badge: 'Mới',
    },
    {
      href: '/xuat-nsx-tm',
      label: 'Xuất NSX TM',
      icon: Truck,
      tone: 'amber',
      active: isXuatNSXTM,
      visible: canAccessPayroll,
      badge: 'Mới',
    },
    {
      href: '/chum-lo',
      label: 'Chụm Lò CS1',
      icon: Factory,
      tone: 'rose',
      active: isChumLo,
      visible: canAccessPayroll,
    },
    {
      href: '/lau-bong-dtm',
      label: 'Lau Bóng ĐTM (Bình+Tèo)',
      icon: Cog,
      tone: 'cyan',
      active: isLauBongDtm,
      visible: canAccessPayroll,
      badge: 'Mới',
    },
    {
      href: '/xuat-trau',
      label: 'Nhập Trấu (Xe & Ghe)',
      icon: Truck,
      tone: 'amber',
      active: isXuatTrau,
      visible: canAccessHusk,
      badge: 'Mới',
    },
    {
      href: '/bao-cao-xuat-trau',
      label: 'Báo Cáo Trấu',
      icon: Truck,
      tone: 'cyan',
      active: isBaoCaoXuatTrau,
      visible: canAccessBaoCaoXuatTrau,
      badge: 'Mới',
    },
    {
      href: '/bao-cao-chua-xay',
      label: 'Báo Cáo Chưa Xay',
      icon: Wheat,
      tone: 'emerald',
      active: isBaoCao,
      visible: canAccessBaoCao,
      badge: 'Mới',
    },
    {
      href: '/bao-cao-nhap-ngay',
      label: 'Báo Cáo Thu Mua Lúa',
      icon: CalendarClock,
      tone: 'indigo',
      active: isBaoCaoNhapNgay,
      visible: canAccessBaoCaoNhapNgay,
      badge: 'Mới',
    },
    {
      href: '/bao-cao-luc-xay',
      label: 'Báo Cáo Lức Xay',
      icon: Cog,
      tone: 'teal',
      active: isBaoCaoLucXay,
      visible: canAccessBaoCao || canAccessContracts,
      badge: 'Mới',
    },
    {
      href: '/bao-cao-thu-hoi',
      label: 'Báo cáo cho anh Triệu',
      icon: ClipboardList,
      tone: 'amber',
      active: isBaoCaoThuHoi,
      visible: canAccessBaoCao,
      badge: 'Mới',
    },
    {
      href: '/danh-gia-thu-hoi',
      label: 'Đánh Giá Thu Hồi KCS',
      icon: BarChart3,
      tone: 'purple',
      active: isDanhGiaThuHoi,
      visible: canAccessBaoCao,
      badge: 'Mới',
    },
    {
      href: '/bao-cao-hop-dong',
      label: 'Báo Cáo Hợp Đồng',
      icon: FileSpreadsheet,
      tone: 'rose',
      active: isBaoCaoHopDong,
      visible: canAccessBaoCaoHopDong,
      badge: 'Mới',
    },
    {
      href: '/bao-cao-kcs',
      label: 'Báo Cáo Theo KCS',
      icon: UserCheck,
      tone: 'rose',
      active: isBaoCaoKcs,
      visible: canAccessBaoCaoHopDong,
      badge: 'Mới',
    },
    {
      href: '/lich-hop-dong',
      label: 'Lên Lịch Hợp Đồng',
      icon: CalendarDays,
      tone: 'indigo',
      active: isLichHopDong,
      visible: canAccessBaoCaoHopDong,
    },
    {
      href: '/bao-cao-tien-do',
      label: 'Tiến Độ & Thu Mua',
      icon: TrendingUp,
      tone: 'teal',
      active: isBaoCaoTienDo,
      visible: canAccessBaoCaoHopDong,
      badge: 'Mới',
    },
    {
      href: '/ke-hoach-thu-mua',
      label: 'Lịch Thu Mua',
      icon: CalendarDays,
      tone: 'emerald',
      active: isKeHoachThuMua,
      visible: canAccessBaoCaoHopDong,
      badge: 'Mới',
    },
    {
      href: '/dang-tai',
      label: 'Đăng Tài & Lịch Nhận Hàng',
      icon: Truck,
      tone: 'blue',
      active: isDangTai,
      visible: canAccessDangTai,
      badge: 'Mới',
    },
    {
      href: '/nhap-phieu-can',
      label: 'Quét Phiếu → Excel',
      icon: Camera,
      tone: 'emerald',
      active: isNhapPhieuCan,
      visible: canAccessNhapPhieuCan,
      badge: 'Mới',
    },
    {
      href: '/nhap-xay-lua',
      label: 'Nhập File Xay',
      icon: Factory,
      tone: 'teal',
      active: isNhapXayLua,
      visible: canAccessNhapPhieuCan,
      badge: 'Mới',
    },
    {
      href: '/loc-file-lua',
      label: 'Lọc File Lúa',
      icon: SlidersHorizontal,
      tone: 'indigo',
      active: isLocFileLua,
      visible: canAccessLocFileLua,
      badge: 'Mới',
    },
    {
      href: '/thong-ke-lua',
      label: 'Thống Kê Lúa Tháng',
      icon: BarChart3,
      tone: 'emerald',
      active: isThongKeLua,
      visible: canAccessThongKeLua,
      badge: 'Mới',
    },
    {
      href: '/kiem-tra-lua',
      label: 'Kiểm Tra Lỗi Lúa',
      icon: SearchCheck,
      tone: 'rose',
      active: isKiemTraLua,
      visible: canAccessKiemTraLua,
      badge: 'Mới',
    },
    {
      href: '/dieu-phoi-pt',
      label: 'Xếp Phương Tiện',
      icon: Ship,
      tone: 'amber',
      active: isDieuPhoiPT,
      visible: canAccessDieuPhoiPT,
      badge: 'Mới',
    },
    {
      href: '/quan-ly-ip',
      label: 'Quản Lý IP',
      icon: ShieldCheck,
      tone: 'indigo',
      active: isQuanLyIp,
      visible: role === 'admin' || role === 'ip_viewer',
      badge: 'IP',
    },
    {
      href: '/admin-mat-khau',
      label: 'QL Mật Khẩu',
      icon: KeyRound,
      tone: 'rose',
      active: isAdminMatKhau,
      visible: role === 'admin',
      badge: 'Admin',
    },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md transition-all shadow-xs">
      {/* ── TẦNG 1: LOGO & TÊN CÔNG TY TRẢI DÀI NGANG MÀN HÌNH + THÔNG TIN USER ── */}
      <div className="w-full px-4 sm:px-6 lg:px-8 py-2.5">
        <div className="flex items-center justify-between gap-4">
          {/* Logo + Tên công ty trải dài ngang — bấm để quay về Trang Chủ */}
          <Link
            href={role === 'ip_viewer' ? '/quan-ly-ip' : '/'}
            title={role === 'ip_viewer' ? 'Quản Lý & Nhận Diện IP' : 'Quay về Trang Chủ'}
            className="group flex items-center gap-3.5 min-w-0 cursor-pointer transition-opacity hover:opacity-90"
          >
            {/* Logo */}
            <div className="flex h-12 w-12 sm:h-13 sm:w-13 shrink-0 items-center justify-center rounded-2xl bg-white shadow-xs ring-1 ring-slate-200 p-1.5 overflow-hidden transition-transform group-hover:scale-105">
              <Image
                src="/logo.png"
                alt="Logo XNK Chơn Chính"
                width={48}
                height={48}
                className="h-full w-full object-contain"
                priority
              />
            </div>

            {/* Khối tên trải dài ngang đẹp mắt */}
            <div className="flex flex-col justify-center min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <span className="text-[11px] sm:text-[13px] font-black uppercase tracking-wider text-emerald-700 leading-tight">
                  CÔNG TY TNHH XUẤT NHẬP KHẨU
                </span>
                <span className="text-lg sm:text-2xl font-black tracking-tight text-red-700 uppercase leading-none drop-shadow-2xs">
                  CHƠN CHÍNH
                </span>
                <span className="hidden md:inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Hệ thống nội bộ
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium hidden sm:block mt-0.5">
                Hệ thống quản lý &amp; điều hành nội bộ
              </p>
            </div>
          </Link>

          {/* User Role Badge & Đăng Xuất */}
          <div className="flex items-center gap-2.5 shrink-0">
            {roleBadge && RoleBadgeIcon && (
              <div
                className={`hidden sm:inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold shadow-2xs ${roleBadge.containerCls}`}
              >
                <RoleBadgeIcon
                  className={`size-3.5 shrink-0 ${roleBadge.strokeCls}`}
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
                <span>{roleBadge.label}</span>
              </div>
            )}

            {role === 'admin' && (
              <>
                <Link
                  href="/quan-ly-ip"
                  className={`hidden sm:inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold transition-all shadow-2xs ${
                    isQuanLyIp
                      ? 'border-indigo-400 bg-indigo-600 text-white shadow-sm'
                      : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 hover:border-indigo-300'
                  }`}
                  title="Trang Quản lý & Nhận diện IP"
                >
                  <ShieldCheck
                    className={`size-3.5 shrink-0 ${isQuanLyIp ? 'stroke-white' : 'stroke-indigo-700'}`}
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                  <span>Quản Lý IP</span>
                </Link>
                <Link
                  href="/admin-mat-khau"
                  className={`hidden sm:inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold transition-all shadow-2xs ${
                    isAdminMatKhau
                      ? 'border-rose-400 bg-rose-600 text-white shadow-sm'
                      : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 hover:border-rose-300'
                  }`}
                  title="Quản lý mật khẩu tất cả các tab"
                >
                  <KeyRound
                    className={`size-3.5 shrink-0 ${isAdminMatKhau ? 'stroke-white' : 'stroke-rose-700'}`}
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                  <span>QL Mật Khẩu</span>
                </Link>
              </>
            )}

            <form action="/api/auth/logout" method="POST" onSubmit={handleLogout}>
              <button
                type="submit"
                disabled={isLoggingOut}
                className="group flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 shadow-2xs transition-all hover:border-red-200 hover:bg-red-50 hover:text-red-700 cursor-pointer disabled:opacity-50"
                title="Đăng xuất khỏi hệ thống"
              >
                <LogOut
                  className="size-3.5 shrink-0 stroke-slate-400 group-hover:stroke-red-600 transition-colors"
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">{isLoggingOut ? 'Đang thoát...' : 'Đăng xuất'}</span>
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* ── TẦNG 2: THANH MENU TABS CÓ ICON MÀU DỊU & MŨI TÊN CUỘN TRÁI / PHẢI ── */}
      <div className="relative w-full border-t border-slate-200/70 bg-gradient-to-b from-slate-50 to-slate-100/60 px-2 sm:px-6 lg:px-8 py-2">
        {canScrollLeft && (
          <div className="pointer-events-none absolute inset-y-0 left-0 z-10 flex items-center bg-gradient-to-r from-slate-100 via-slate-100/95 to-transparent pl-1.5 pr-6">
            <button
              type="button"
              onClick={() => handleScrollNav('left')}
              aria-label="Cuộn thanh menu sang trái"
              title="Xem các tab bên trái"
              className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 shadow-md transition-all hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700 active:scale-95 cursor-pointer"
            >
              <ChevronLeft className="size-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />
            </button>
          </div>
        )}

        {canScrollRight && (
          <div className="pointer-events-none absolute inset-y-0 right-0 z-10 flex items-center bg-gradient-to-l from-slate-100 via-slate-100/95 to-transparent pr-1.5 pl-6">
            <button
              type="button"
              onClick={() => handleScrollNav('right')}
              aria-label="Cuộn thanh menu sang phải"
              title="Xem các tab bên phải"
              className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 shadow-md transition-all hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700 active:scale-95 cursor-pointer"
            >
              <ChevronRight className="size-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />
            </button>
          </div>
        )}

        <nav
          ref={navRef}
          onScroll={updateScrollArrows}
          onWheel={handleNavWheel}
          className="overflow-x-auto no-scrollbar scrollbar-none py-0.5 px-1"
        >
          <div className="mx-auto flex w-max min-w-full items-center justify-center gap-1.5 sm:gap-2 px-7">
            {navItems
              .filter((item) => item.visible)
              .map((item) => {
                const Icon = item.icon;
                const tone = MODULE_TONE_STYLES[item.tone];
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-bold transition-all ${
                      item.active ? tone.navActive : tone.navInactive
                    }`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition-colors ${
                        item.active ? tone.iconBoxActive : tone.iconBox
                      }`}
                    >
                      <Icon
                        className={`size-3.5 shrink-0 ${
                          item.active ? tone.iconStrokeActive : tone.iconStroke
                        }`}
                        strokeWidth={1.9}
                        aria-hidden="true"
                      />
                    </span>
                    <span>{item.label}</span>
                    {item.badge && (
                      <span
                        className={`rounded-full border text-[10px] font-bold px-2 py-0.5 shadow-2xs ${tone.badge}`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
          </div>
        </nav>
      </div>
    </header>
  );
}
