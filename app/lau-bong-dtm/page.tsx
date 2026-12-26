import React from 'react';
import { redirect } from 'next/navigation';
import { isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import LauBongDtmView from '@/components/LauBongDtmView';

export const metadata = {
  title: 'Lau Bóng NSX ĐTM (Bình + Tèo) | XNK Chơn Chính',
  description:
    'Nhập liệu hằng ngày, lưu CSDL danh mục hàng hóa và xuất bảng lương từng đội (Đội Bình & Đội Tèo) - Lau NSX ĐTM',
};

export default async function LauBongDtmPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 pb-20 text-slate-900 antialiased">
      <AppHeader />
      <main className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8">
        <LauBongDtmView />
      </main>
    </div>
  );
}
