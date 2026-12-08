import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import PurchasePlanCalendarView from '@/components/PurchasePlanCalendarView';

export const metadata = {
  title: 'Lịch Kế Hoạch Thu Mua (Khô & Tươi) | XNK Chơn Chính',
  description:
    'Lịch kế hoạch thu mua lúa theo tháng tách 2 khung Lúa Khô và Lúa Tươi với cảnh báo màu Xanh / Vàng / Đỏ theo ngưỡng tấn',
};

export default async function KeHoachThuMuaPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login');
  }

  const role = await getServerComponentUserRole();
  const allowed =
    role === 'admin' ||
    role === 'dangtai' ||
    role === 'baocao' ||
    role === 'chingoc' ||
    role === 'contracts';
  if (!allowed) {
    redirect('/');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto w-full max-w-[1760px] px-3 pt-5 sm:px-6">
        <PurchasePlanCalendarView />
      </main>
    </div>
  );
}
