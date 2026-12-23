import React from 'react';
import { redirect } from 'next/navigation';
import {
  getServerComponentUserRole,
  isServerComponentAuthenticated,
  UserRole,
} from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import BaoCaoXuatTrauView from '@/components/BaoCaoXuatTrauView';

export const metadata = {
  title: 'Báo Cáo Xuất Trấu Ngày | XNK Chơn Chính',
  description:
    'Tổng hợp tự động báo cáo xuất trấu hằng ngày từ file Excel công ty với giao diện HTML chuẩn gửi Zalo',
};

const ALLOWED_ROLES: readonly UserRole[] = [
  'admin',
  'husk',
  'payroll',
  'baocao',
  'chingoc',
  'dangtai',
];

export default async function BaoCaoXuatTrauPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login');
  }

  const role = await getServerComponentUserRole();
  if (role && !ALLOWED_ROLES.includes(role)) {
    redirect('/');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        <BaoCaoXuatTrauView />
      </main>
    </div>
  );
}
