'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  BarChart3,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  Camera,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Cog,
  Factory,
  FileCheck2,
  FilePlus2,
  FileSearch,
  FileSpreadsheet,
  Flame,
  ReceiptText,
  ScanSearch,
  Scissors,
  SearchCheck,
  Ship,
  SlidersHorizontal,
  TrendingUp,
  Truck,
  Wallet,
  Wheat,
  X,
  type LucideIcon,
} from 'lucide-react';
import { MODULE_TONE_STYLES, type ModuleTone } from '@/lib/ui/moduleTones';

interface SubTabItem {
  label: string;
  href: string;
  icon: LucideIcon;
  tone?: ModuleTone;
  description: string;
  badge?: string;
}

interface DashboardModule {
  key: string;
  label: string;
  icon: LucideIcon;
  tone: ModuleTone;
  href?: string;
  subTabs?: SubTabItem[];
}

const DASHBOARD_MODULES: DashboardModule[] = [
  {
    key: 'tao-hop-dong',
    label: 'Tạo Hợp Đồng',
    icon: FilePlus2,
    tone: 'blue',
    href: '/tao-hop-dong',
  },
  {
    key: 'tru-hop-dong',
    label: 'Trừ Hợp Đồng',
    icon: Scissors,
    tone: 'emerald',
    href: '/tru-hop-dong',
  },
  {
    key: 'bang-ke',
    label: 'Bảng Kê Mua Hàng',
    icon: ReceiptText,
    tone: 'teal',
    href: '/bang-ke',
  },
  {
    key: 'kiem-tra-dau-vao',
    label: 'Kiểm Tra Thông Tin Đầu Vào',
    icon: ScanSearch,
    tone: 'orange',
    subTabs: [
      {
        label: 'Đối Chiếu Phiếu Kiểm Hàng ↔ File Lúa Tươi',
        href: '/doi-chieu-phieu-lua',
        icon: ClipboardCheck,
        tone: 'emerald',
        badge: 'Mới',
        description:
          'Bỏ nhiều ảnh Bảng Kê của các nhóm: kiểm tra phép tính (<1.000đ làm tròn) và báo thiếu dòng, thiếu cột, lệch SL / Trừ cọc / Tạm ứng trong File Lúa Tươi',
      },
      {
        label: 'Kiểm Tra Phiếu Kê (Bảng Kê Mua Hàng)',
        href: '/kiem-tra-phieu-ke',
        icon: ReceiptText,
        tone: 'teal',
        description:
          'Dán ảnh phiếu kê KCS (Ctrl+V), tự động tính lại và báo lỗi lệch từ 1.000đ trở lên',
      },
      {
        label: 'Kiểm Tra Hợp Đồng',
        href: '/kiem-tra-hop-dong',
        icon: FileCheck2,
        tone: 'blue',
        description:
          'Dán ảnh hợp đồng KCS đưa lên để đối chiếu với mẫu hợp đồng lúa tươi chuẩn, báo ngay nếu bị sửa/thiếu',
      },
      {
        label: 'Kiểm Tra Cập Nhật Ngày Xay',
        href: '/kiem-tra-ngay-xay',
        icon: CalendarCheck2,
        tone: 'sky',
        description:
          'Đối chiếu Ngày xay từ 2 file Xay (Lứt 1-2 & NSX TM) với File Lúa Khô & Lúa Tươi theo Mã Lô',
      },
    ],
  },
  {
    key: 'phuong-tien',
    label: 'Phương Tiện',
    icon: Ship,
    tone: 'cyan',
    subTabs: [
      {
        label: 'Xếp Phương Tiện',
        href: '/dieu-phoi-pt',
        icon: Ship,
        tone: 'amber',
        description: 'Điều phối phương tiện Nguyên Nguyên & Ngoài theo ngày',
      },
      {
        label: 'Đăng Tài & Điều Phối Lịch Nhận Hàng',
        href: '/dang-tai',
        icon: Truck,
        tone: 'blue',
        description: 'Đăng tài xe, đối chiếu phiếu cân & lên lịch nhận hợp đồng',
      },
      {
        label: 'Lịch Nhận Hàng',
        href: '/lich-hop-dong',
        icon: CalendarDays,
        tone: 'indigo',
        description: 'Lên lịch nhận hàng theo hợp đồng cho ngày mai & xuất Excel',
      },
    ],
  },
  {
    key: 'tinh-luong',
    label: 'Tính Lương',
    icon: Wallet,
    tone: 'amber',
    subTabs: [
      {
        label: 'Xuất Lúa CS1',
        href: '/tinh-luong',
        icon: Wheat,
        tone: 'amber',
        description: 'Tính lương xuất lúa Cơ Sở 1',
      },
      {
        label: 'Nhập Sấy CS1',
        href: '/nhap-say-cs1',
        icon: Wheat,
        tone: 'orange',
        description: 'Tính lương nhập sấy Cơ Sở 1',
      },
      {
        label: 'Lương Đội Dương (CS2)',
        href: '/nhap-say',
        icon: Flame,
        tone: 'orange',
        description: 'Tính lương nhập sấy Đội Dương Cơ Sở 2',
      },
      {
        label: 'Nhập Sấy NSX TM',
        href: '/nhap-say-tm',
        icon: Wheat,
        tone: 'emerald',
        description: 'Tính lương nhập sấy Nông Sản Xanh TM',
      },
      {
        label: 'Xuất NSX TM',
        href: '/xuat-nsx-tm',
        icon: Truck,
        tone: 'amber',
        description: 'Tính lương xuất hàng Nông Sản Xanh TM',
      },
      {
        label: 'Chụm Lò CS1',
        href: '/chum-lo',
        icon: Factory,
        tone: 'rose',
        description: 'Tính lương đội chụm lò Cơ Sở 1',
      },
      {
        label: 'Lau Bóng ĐTM (Bình+Tèo)',
        href: '/lau-bong-dtm',
        icon: Cog,
        tone: 'cyan',
        badge: 'Mới',
        description: 'Nhập công việc hằng ngày, lưu CSDL hàng hóa & xuất riêng lương Đội Bình + Tèo',
      },
      {
        label: 'Nhập Trấu (Xe & Ghe)',
        href: '/xuat-trau',
        icon: Truck,
        tone: 'teal',
        description: 'Quét phiếu cân & tính khối lượng trấu xe/ghe',
      },
    ],
  },
  {
    key: 'bao-cao',
    label: 'Báo Cáo',
    icon: BarChart3,
    tone: 'purple',
    subTabs: [
      {
        label: 'Báo cáo cho anh Triệu',
        href: '/bao-cao-thu-hoi',
        icon: ClipboardList,
        tone: 'amber',
        description: 'Bảng kê thu hồi lúa tươi/khô theo ngày xay từ 4 file Excel',
      },
      {
        label: 'Đánh Giá Thu Hồi & Hao Hụt KCS',
        href: '/danh-gia-thu-hoi',
        icon: BarChart3,
        tone: 'purple',
        badge: 'Mới',
        description: 'Xếp hạng tỷ lệ thu hồi, hao hụt theo KCS, Nhà cung cấp, Vùng lúa & Giống lúa',
      },
      {
        label: 'Báo Cáo Chưa Xay',
        href: '/bao-cao-chua-xay',
        icon: Wheat,
        tone: 'emerald',
        description: 'Tổng hợp lúa khô nằm tài & lúa tươi chờ sấy quy đổi KCS',
      },
      {
        label: 'Báo Cáo Thu Mua Lúa',
        href: '/bao-cao-nhap-ngay',
        icon: CalendarClock,
        tone: 'indigo',
        description: 'Báo cáo lúa tươi & lúa khô nhập theo ngày, phân loại HĐ & PT',
      },
      {
        label: 'Báo Cáo Lức Xay',
        href: '/bao-cao-luc-xay',
        icon: Cog,
        tone: 'teal',
        description: 'Tổng hợp Lức 1, Lức 2 & Lức NSX theo ngày xay & tháng',
      },
      {
        label: 'Báo Cáo Trấu',
        href: '/bao-cao-xuat-trau',
        icon: Truck,
        tone: 'cyan',
        badge: 'Mới',
        description: 'Tổng hợp file Xuất Trấu công ty theo ngày ra giao diện HTML chuẩn gửi Zalo',
      },
      {
        label: 'Báo Cáo Hợp Đồng',
        href: '/bao-cao-hop-dong',
        icon: FileSpreadsheet,
        tone: 'rose',
        description: 'Định dạng tự động báo cáo kế hoạch nhận lúa theo hợp đồng gửi Zalo',
      },
      {
        label: 'Báo Cáo Tiến Độ & Thu Mua',
        href: '/bao-cao-tien-do',
        icon: TrendingUp,
        tone: 'teal',
        description: 'So sánh kế hoạch hằng ngày với thực nhận lúa trong & ngoài HĐ theo ngày, tháng, năm',
      },
      {
        label: 'Lịch Kế Hoạch Thu Mua',
        href: '/ke-hoach-thu-mua',
        icon: CalendarDays,
        tone: 'emerald',
        description: 'Lịch tháng tách 2 khung Lúa Khô & Lúa Tươi theo file Hợp Đồng (Xanh / Vàng / Đỏ)',
      },
    ],
  },
  {
    key: 'thong-ke',
    label: 'Thống Kê',
    icon: TrendingUp,
    tone: 'indigo',
    href: '/thong-ke-lua',
  },
  {
    key: 'file-lua',
    label: 'File Lúa',
    icon: FileSearch,
    tone: 'rose',
    subTabs: [
      {
        label: 'Quét Phiếu → Copy Excel',
        href: '/nhap-phieu-can',
        icon: Camera,
        tone: 'emerald',
        description: 'Quét nhiều ảnh phiếu cân ra sẵn 9 cột A–I để copy dán vào file Excel Lúa',
      },
      {
        label: 'Nhập Nhanh File Xay (Lứt 1-2 & NSX)',
        href: '/nhap-xay-lua',
        icon: Factory,
        tone: 'teal',
        badge: 'Mới',
        description: 'Tự ghép 2 File Lúa + File Xay, gộp nhiều xe thành 1 phiếu, nhập Gạo Sầy & Copy an toàn',
      },
      {
        label: 'Lọc File Lúa Thông Minh',
        href: '/loc-file-lua',
        icon: SlidersHorizontal,
        tone: 'indigo',
        description: 'Gõ yêu cầu lọc tự nhiên trên File Lúa Tươi & Khô → ra bảng Excel + Tổng Cộng',
      },
      {
        label: 'Kiểm Tra Lỗi File Lúa',
        href: '/kiem-tra-lua',
        icon: SearchCheck,
        tone: 'rose',
        description: 'Rà soát sai lệch, thiếu sót và đối chiếu lỗi trong file Excel nhập lúa',
      },
    ],
  },
];

export default function HomeDashboard() {
  const [selectedModule, setSelectedModule] = useState<DashboardModule | null>(null);

  useEffect(() => {
    if (!selectedModule) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedModule(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedModule]);

  const SelectedIcon = selectedModule?.icon;
  const selectedToneStyle = selectedModule ? MODULE_TONE_STYLES[selectedModule.tone] : null;

  return (
    <main className="mx-auto max-w-4xl px-4 pt-8 pb-20 sm:px-6">
      <div className="mb-8 text-center">
        <h1 className="text-lg sm:text-xl font-black text-slate-800 tracking-widest uppercase">
          TRANG CHỦ
        </h1>
        <p className="mt-1.5 text-xs sm:text-sm text-slate-500 font-medium">
          Chọn chức năng bạn muốn làm việc
        </p>
      </div>

      {/* Grid 9 module cards với khung bo mềm nền màu dịu & icon vector sắc nét */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5">
        {DASHBOARD_MODULES.map((mod) => {
          const Icon = mod.icon;
          const toneStyle = MODULE_TONE_STYLES[mod.tone];

          const cardContent = (
            <>
              <div
                className={`flex h-12 w-12 sm:h-13 sm:w-13 items-center justify-center rounded-xl transition-all duration-200 group-hover:scale-105 ${toneStyle.iconBox}`}
              >
                <Icon
                  className={`size-6 shrink-0 ${toneStyle.iconStroke}`}
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
              </div>
              <span className="text-center text-sm sm:text-base font-bold text-slate-900 leading-snug group-hover:text-slate-950">
                {mod.label}
              </span>
              {mod.subTabs && (
                <span className="text-[11px] font-semibold text-slate-700">
                  {mod.subTabs.length} mục
                </span>
              )}
            </>
          );

          const cardCls = `group flex flex-col items-center justify-center gap-3 rounded-2xl border ${toneStyle.cardSurface} px-4 py-6 sm:py-7 shadow-xs transition-all duration-200 hover:shadow-md hover:-translate-y-0.5 active:scale-[0.99]`;

          if (mod.href) {
            return (
              <Link key={mod.key} href={mod.href} className={cardCls}>
                {cardContent}
              </Link>
            );
          }

          return (
            <button
              key={mod.key}
              type="button"
              onClick={() => setSelectedModule(mod)}
              className={`${cardCls} cursor-pointer`}
            >
              {cardContent}
            </button>
          );
        })}
      </div>

      {/* Modal chọn tab con khi bấm vào nhóm nhiều chức năng */}
      {selectedModule && selectedModule.subTabs && SelectedIcon && selectedToneStyle && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setSelectedModule(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="dashboard-module-title"
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white p-5 sm:p-6 shadow-2xl border border-slate-200/80 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${selectedToneStyle.iconBoxActive}`}
                >
                  <SelectedIcon
                    className={`size-5 shrink-0 ${selectedToneStyle.iconStroke}`}
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                </div>
                <div className="min-w-0">
                  <h2
                    id="dashboard-module-title"
                    className="text-base sm:text-lg font-black text-slate-900 truncate"
                  >
                    {selectedModule.label}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Chọn chức năng chi tiết bên dưới
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedModule(null)}
                aria-label="Đóng"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                <X className="size-4 shrink-0 stroke-slate-600" strokeWidth={1.85} aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-2.5">
              {selectedModule.subTabs.map((sub) => {
                const SubIcon = sub.icon;
                const subToneStyle = MODULE_TONE_STYLES[sub.tone ?? selectedModule.tone];
                return (
                  <Link
                    key={sub.href}
                    href={sub.href}
                    onClick={() => setSelectedModule(null)}
                    className={`group flex items-start gap-3.5 rounded-2xl border p-3.5 transition-all hover:shadow-xs active:scale-[0.99] ${subToneStyle.subRow}`}
                  >
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${subToneStyle.iconBox}`}
                    >
                      <SubIcon
                        className={`size-4 shrink-0 ${subToneStyle.iconStroke}`}
                        strokeWidth={1.9}
                        aria-hidden="true"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <span className="truncate">{sub.label}</span>
                        {sub.badge && (
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${subToneStyle.badge}`}
                          >
                            {sub.badge}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600 line-clamp-1">
                        {sub.description}
                      </p>
                    </div>
                    <ChevronRight
                      className={`size-4 h-lh shrink-0 stroke-slate-400 transition-transform group-hover:translate-x-0.5 ${subToneStyle.chevronHover}`}
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <footer className="mt-10 border-t border-slate-950/10 pt-6">
        <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-100 px-3 py-1 text-sm sm:text-base font-bold text-blue-800 ring-1 ring-inset ring-blue-300">
            <span className="h-2 w-2 rounded-full bg-blue-600" aria-hidden="true" />
            Hệ Thống Nội Bộ
          </span>
          <span className="text-base font-bold text-slate-400" aria-hidden="true">
            &bull;
          </span>
          <span className="text-sm sm:text-base font-extrabold uppercase tracking-wide text-emerald-700">
            CÔNG TY TNHH XNK
          </span>
          <span className="text-base sm:text-xl font-black uppercase tracking-tight text-red-700">
            CHƠN CHÍNH
          </span>
        </div>
      </footer>
    </main>
  );
}
