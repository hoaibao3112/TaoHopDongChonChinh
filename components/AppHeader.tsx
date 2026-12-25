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
} from 'lucide-react';
import { UserRole } from '@/lib/auth';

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
      document.cookie = 'auth_contract_session=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT';
      document.cookie = 'auth_user_role=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT';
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
    role === 'baocao' || role === 'chingoc' || role === 'contracts' || role === 'dangtai' || role === 'admin' || role === null;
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
    role === 'kiemtra' || role === 'admin' || role === 'payroll' || role === 'baocao' || role === 'contracts' || role === null;
  const canAccessDieuPhoiPT =
    role === 'dangtai' || role === 'admin' || role === 'payroll' || role === 'contracts' || role === null;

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
            {role === 'dangtai' && (
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-900 shadow-2xs">
                <Ship className="size-3.5 shrink-0 stroke-blue-800" strokeWidth={1.75} aria-hidden="true" />
                <span>Phương Tiện (chonchinh)</span>
              </div>
            )}

            {role === 'baocao' && (
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-900 shadow-2xs">
                <BarChart3 className="size-3.5 shrink-0 stroke-emerald-800" strokeWidth={1.75} aria-hidden="true" />
                <span>Báo Cáo Chưa Xay</span>
              </div>
            )}

            {role === 'chingoc' && (
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-900 shadow-2xs">
                <Calendar className="size-3.5 shrink-0 stroke-indigo-800" strokeWidth={1.75} aria-hidden="true" />
                <span>Báo Cáo Nhập Ngày</span>
              </div>
            )}

            {role === 'payroll' && (
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800 shadow-2xs">
                <User className="size-3.5 shrink-0 stroke-amber-700" strokeWidth={1.75} aria-hidden="true" />
                <span>Hoài Bảo (Tính Lương)</span>
              </div>
            )}

            {role === 'contracts' && (
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-800 shadow-2xs">
                <User className="size-3.5 shrink-0 stroke-blue-700" strokeWidth={1.75} aria-hidden="true" />
                <span>Chơn Chính (Hợp Đồng)</span>
              </div>
            )}

            {role === 'husk' && (
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900 shadow-2xs">
                <Truck className="size-3.5 shrink-0 stroke-amber-800" strokeWidth={1.75} aria-hidden="true" />
                <span>Đội Trấu (teamlua)</span>
              </div>
            )}

            {role === 'admin' && (
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800 shadow-2xs">
                <Crown className="size-3.5 shrink-0 stroke-indigo-700" strokeWidth={1.75} aria-hidden="true" />
                <span>Quản Trị Viên</span>
              </div>
            )}

            {role === 'kiemtra' && (
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-bold text-rose-800 shadow-2xs">
                <SearchCheck className="size-3.5 shrink-0 stroke-rose-700" strokeWidth={1.75} aria-hidden="true" />
                <span>Kiểm Tra Lúa</span>
              </div>
            )}

            {role === 'ip_viewer' && (
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800 shadow-2xs">
                <ShieldCheck className="size-3.5 shrink-0 stroke-indigo-700" strokeWidth={1.75} aria-hidden="true" />
                <span>Quản Lý IP</span>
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
                    strokeWidth={1.75}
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
                    strokeWidth={1.75}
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
                <svg
                  className="w-3.5 h-3.5 text-slate-400 group-hover:text-red-600 transition-colors"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                  />
                </svg>
                <span className="hidden sm:inline">{isLoggingOut ? 'Đang thoát...' : 'Đăng xuất'}</span>
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* ── TẦNG 2: THANH MENU TABS TO RÕ & CÓ MŨI TÊN CUỘN TRÁI / PHẢI ── */}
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
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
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
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        )}

        <nav
          ref={navRef}
          onScroll={updateScrollArrows}
          onWheel={handleNavWheel}
          className="overflow-x-auto no-scrollbar scrollbar-none py-0.5 px-1"
        >
          <div className="mx-auto flex w-max min-w-full items-center justify-center gap-1.5 sm:gap-2.5 px-7">
          {/* Tab Trang Chủ - hiển thị cho tất cả người dùng đã đăng nhập trừ ip_viewer */}
          {role !== 'ip_viewer' && (
            <Link
              href="/"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isHome
                  ? 'bg-white text-slate-800 shadow-sm ring-2 ring-slate-400/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <Home
                className={`size-4 shrink-0 ${isHome ? 'stroke-slate-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Trang Chủ</span>
            </Link>
          )}

          {canAccessContracts && (
            <Link
              href="/tao-hop-dong"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isTaoHopDong
                  ? 'bg-white text-blue-700 shadow-sm ring-2 ring-blue-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <FilePlus2
                className={`size-4 shrink-0 ${isTaoHopDong ? 'stroke-blue-700' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Tạo Hợp Đồng</span>
            </Link>
          )}

          {canAccessTruHopDong && (
            <Link
              href="/tru-hop-dong"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isTruHopDong
                  ? 'bg-white text-emerald-800 shadow-sm ring-2 ring-emerald-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <Scissors
                className={`size-4 shrink-0 ${isTruHopDong ? 'stroke-emerald-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Trừ Hợp Đồng</span>
              <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessBangKe && (
            <Link
              href="/bang-ke"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isBangKe
                  ? 'bg-white text-teal-800 shadow-sm ring-2 ring-teal-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <ReceiptText
                className={`size-4 shrink-0 ${isBangKe ? 'stroke-teal-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Bảng Kê Mua Hàng</span>
              <span className="rounded-full bg-teal-50 text-teal-700 border border-teal-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessBangKe && (
            <Link
              href="/kiem-tra-phieu-ke"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isKiemTraPhieuKe
                  ? 'bg-white text-emerald-800 shadow-sm ring-2 ring-emerald-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <SearchCheck
                className={`size-4 shrink-0 ${isKiemTraPhieuKe ? 'stroke-emerald-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Kiểm Tra Phiếu Kê</span>
              <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {(canAccessBangKe || canAccessKiemTraLua) && (
            <Link
              href="/doi-chieu-phieu-lua"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isDoiChieuPhieuLua
                  ? 'bg-white text-emerald-800 shadow-sm ring-2 ring-emerald-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <ClipboardCheck
                className={`size-4 shrink-0 ${isDoiChieuPhieuLua ? 'stroke-emerald-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Đối Chiếu Phiếu → Lúa Tươi</span>
              <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessBangKe && (
            <Link
              href="/kiem-tra-hop-dong"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isKiemTraHopDong
                  ? 'bg-white text-emerald-800 shadow-sm ring-2 ring-emerald-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <FileCheck2
                className={`size-4 shrink-0 ${isKiemTraHopDong ? 'stroke-emerald-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Kiểm Tra Hợp Đồng</span>
              <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessPayroll && (
            <>
              <Link
                href="/tinh-luong"
                className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                  isPayroll
                    ? 'bg-white text-amber-800 shadow-sm ring-2 ring-amber-500/30 font-black scale-[1.02]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
                }`}
              >
                <Wheat
                  className={`size-4 shrink-0 ${isPayroll ? 'stroke-amber-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Xuất Lúa CS1</span>
              </Link>

              <Link
                href="/nhap-say-cs1"
                className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                  isNhapSayCS1
                    ? 'bg-white text-orange-800 shadow-sm ring-2 ring-orange-500/30 font-black scale-[1.02]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
                }`}
              >
                <Wheat
                  className={`size-4 shrink-0 ${isNhapSayCS1 ? 'stroke-orange-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Nhập Sấy CS1</span>
              </Link>

              <Link
                href="/nhap-say"
                className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                  isNhapSay
                    ? 'bg-white text-orange-700 shadow-sm ring-2 ring-orange-500/30 font-black scale-[1.02]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
                }`}
              >
                <Flame
                  className={`size-4 shrink-0 ${isNhapSay ? 'stroke-orange-700' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Lương Đội Dương (CS2)</span>
              </Link>

              <Link
                href="/nhap-say-tm"
                className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                  isNhapSayTM
                    ? 'bg-white text-emerald-800 shadow-sm ring-1 ring-emerald-500/30 font-black scale-[1.02]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
                }`}
              >
                <Wheat
                  className={`size-4 shrink-0 ${isNhapSayTM ? 'stroke-emerald-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Nhập Sấy NSX TM</span>
                <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                  Mới
                </span>
              </Link>

              <Link
                href="/xuat-nsx-tm"
                className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                  isXuatNSXTM
                    ? 'bg-white text-amber-800 shadow-sm ring-1 ring-amber-500/30 font-black scale-[1.02]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
                }`}
              >
                <Truck
                  className={`size-4 shrink-0 ${isXuatNSXTM ? 'stroke-amber-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Xuất NSX TM</span>
                <span className="rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                  Mới
                </span>
              </Link>

              <Link
                href="/chum-lo"
                className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                  isChumLo
                    ? 'bg-white text-rose-700 shadow-sm ring-1 ring-rose-500/30 font-black scale-[1.02]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
                }`}
              >
                <Factory
                  className={`size-4 shrink-0 ${isChumLo ? 'stroke-rose-700' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Chụm Lò CS1</span>
              </Link>
            </>
          )}

          {canAccessHusk && (
            <Link
              href="/xuat-trau"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isXuatTrau
                  ? 'bg-white text-amber-900 shadow-sm ring-1 ring-amber-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <Truck
                className={`size-4 shrink-0 ${isXuatTrau ? 'stroke-amber-900' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Nhập Trấu (Xe &amp; Ghe)</span>
              <span className="rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessBaoCaoXuatTrau && (
            <Link
              href="/bao-cao-xuat-trau"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isBaoCaoXuatTrau
                  ? 'bg-white text-teal-800 shadow-sm ring-1 ring-teal-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <Truck
                className={`size-4 shrink-0 ${isBaoCaoXuatTrau ? 'stroke-teal-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Báo Cáo Trấu</span>
              <span className="rounded-full bg-teal-50 text-teal-700 border border-teal-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessBaoCao && (
            <Link
              href="/bao-cao-chua-xay"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isBaoCao
                  ? 'bg-white text-emerald-800 shadow-sm ring-1 ring-emerald-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <Wheat
                className={`size-4 shrink-0 ${isBaoCao ? 'stroke-emerald-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Báo Cáo Chưa Xay</span>
              <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessBaoCaoNhapNgay && (
            <Link
              href="/bao-cao-nhap-ngay"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isBaoCaoNhapNgay
                  ? 'bg-white text-indigo-800 shadow-sm ring-1 ring-indigo-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <CalendarClock
                className={`size-4 shrink-0 ${isBaoCaoNhapNgay ? 'stroke-indigo-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Báo Cáo Thu Mua Lúa</span>
              <span className="rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {(canAccessBaoCao || canAccessContracts) && (
            <Link
              href="/bao-cao-luc-xay"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isBaoCaoLucXay
                  ? 'bg-white text-teal-800 shadow-sm ring-1 ring-teal-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <Cog
                className={`size-4 shrink-0 ${isBaoCaoLucXay ? 'stroke-teal-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Báo Cáo Lức Xay</span>
              <span className="rounded-full bg-teal-50 text-teal-700 border border-teal-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessBaoCao && (
            <Link
              href="/bao-cao-thu-hoi"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isBaoCaoThuHoi
                  ? 'bg-white text-amber-800 shadow-sm ring-1 ring-amber-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <ClipboardList
                className={`size-4 shrink-0 ${isBaoCaoThuHoi ? 'stroke-amber-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Báo cáo cho anh Triệu</span>
              <span className="rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}
          {canAccessBaoCao && (
            <Link
              href="/danh-gia-thu-hoi"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isDanhGiaThuHoi
                  ? 'bg-white text-teal-800 shadow-sm ring-1 ring-teal-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <BarChart3
                className={`size-4 shrink-0 ${isDanhGiaThuHoi ? 'stroke-teal-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Đánh Giá Thu Hồi KCS</span>
              <span className="rounded-full bg-teal-50 text-teal-700 border border-teal-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}
          {canAccessBaoCaoHopDong && (
            <Link
              href="/bao-cao-hop-dong"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isBaoCaoHopDong
                  ? 'bg-white text-rose-800 shadow-sm ring-1 ring-rose-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <FileSpreadsheet
                className={`size-4 shrink-0 ${isBaoCaoHopDong ? 'stroke-rose-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Báo Cáo Hợp Đồng</span>
              <span className="rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessBaoCaoHopDong && (
            <Link
              href="/bao-cao-kcs"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isBaoCaoKcs
                  ? 'bg-white text-rose-800 shadow-sm ring-1 ring-rose-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <UserCheck
                className={`size-4 shrink-0 ${isBaoCaoKcs ? 'stroke-rose-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Báo Cáo Theo KCS</span>
              <span className="rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}
          {canAccessBaoCaoHopDong && (
            <Link
              href="/lich-hop-dong"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isLichHopDong
                  ? 'bg-white text-indigo-800 shadow-sm ring-1 ring-indigo-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <CalendarDays
                className={`size-4 shrink-0 ${isLichHopDong ? 'stroke-indigo-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Lên Lịch Hợp Đồng</span>
            </Link>
          )}
          {canAccessBaoCaoHopDong && (
            <Link
              href="/bao-cao-tien-do"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isBaoCaoTienDo
                  ? 'bg-white text-teal-800 shadow-sm ring-1 ring-teal-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <TrendingUp
                className={`size-4 shrink-0 ${isBaoCaoTienDo ? 'stroke-teal-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Tiến Độ &amp; Thu Mua</span>
              <span className="rounded-full bg-teal-50 text-teal-700 border border-teal-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessBaoCaoHopDong && (
            <Link
              href="/ke-hoach-thu-mua"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isKeHoachThuMua
                  ? 'bg-white text-emerald-800 shadow-sm ring-1 ring-emerald-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <CalendarDays
                className={`size-4 shrink-0 ${isKeHoachThuMua ? 'stroke-emerald-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Lịch Thu Mua</span>
              <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessDangTai && (
            <Link
              href="/dang-tai"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isDangTai
                  ? 'bg-white text-blue-900 shadow-sm ring-1 ring-blue-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <Truck
                className={`size-4 shrink-0 ${isDangTai ? 'stroke-blue-900' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Đăng Tài &amp; Lịch Nhận Hàng</span>
              <span className="rounded-full bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessNhapPhieuCan && (
            <Link
              href="/nhap-phieu-can"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isNhapPhieuCan
                  ? 'bg-white text-emerald-800 shadow-sm ring-2 ring-emerald-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <Camera
                className={`size-4 shrink-0 ${isNhapPhieuCan ? 'stroke-emerald-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Quét Phiếu → Excel</span>
              <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessNhapPhieuCan && (
            <Link
              href="/nhap-xay-lua"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isNhapXayLua
                  ? 'bg-white text-teal-800 shadow-sm ring-2 ring-teal-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <Factory
                className={`size-4 shrink-0 ${isNhapXayLua ? 'stroke-teal-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Nhập File Xay</span>
              <span className="rounded-full bg-teal-50 text-teal-700 border border-teal-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessLocFileLua && (
            <Link
              href="/loc-file-lua"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isLocFileLua
                  ? 'bg-white text-indigo-800 shadow-sm ring-2 ring-indigo-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <SlidersHorizontal
                className={`size-4 shrink-0 ${isLocFileLua ? 'stroke-indigo-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Lọc File Lúa</span>
              <span className="rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessThongKeLua && (
            <Link
              href="/thong-ke-lua"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isThongKeLua
                  ? 'bg-white text-emerald-700 shadow-sm ring-2 ring-emerald-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <BarChart3
                className={`size-4 shrink-0 ${isThongKeLua ? 'stroke-emerald-700' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Thống Kê Lúa Tháng</span>
              <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessKiemTraLua && (
            <Link
              href="/kiem-tra-lua"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isKiemTraLua
                  ? 'bg-white text-rose-700 shadow-sm ring-2 ring-rose-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <SearchCheck
                className={`size-4 shrink-0 ${isKiemTraLua ? 'stroke-rose-700' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Kiểm Tra Lỗi Lúa</span>
              <span className="rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {canAccessDieuPhoiPT && (
            <Link
              href="/dieu-phoi-pt"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isDieuPhoiPT
                  ? 'bg-white text-amber-800 shadow-sm ring-2 ring-yellow-400 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <Ship
                className={`size-4 shrink-0 ${isDieuPhoiPT ? 'stroke-amber-800' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Xếp Phương Tiện</span>
              <span className="rounded-full bg-yellow-100 text-amber-900 border border-yellow-300 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Mới
              </span>
            </Link>
          )}

          {(role === 'admin' || role === 'ip_viewer') && (
            <Link
              href="/quan-ly-ip"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isQuanLyIp
                  ? 'bg-white text-indigo-700 shadow-sm ring-2 ring-indigo-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <ShieldCheck
                className={`size-4 shrink-0 ${isQuanLyIp ? 'stroke-indigo-700' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Quản Lý IP</span>
              <span className="rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                IP
              </span>
            </Link>
          )}

          {role === 'admin' && (
            <Link
              href="/admin-mat-khau"
              className={`group flex shrink-0 items-center gap-2 rounded-xl sm:rounded-2xl px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold transition-all ${
                isAdminMatKhau
                  ? 'bg-white text-rose-700 shadow-sm ring-2 ring-rose-500/30 font-black scale-[1.02]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white hover:shadow-2xs'
              }`}
            >
              <KeyRound
                className={`size-4 shrink-0 ${isAdminMatKhau ? 'stroke-rose-700' : 'stroke-slate-500 group-hover:stroke-slate-800'}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>QL Mật Khẩu</span>
              <span className="rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold px-2 py-0.5 shadow-2xs">
                Admin
              </span>
            </Link>
          )}
          </div>
        </nav>
      </div>
    </header>
  );
}
