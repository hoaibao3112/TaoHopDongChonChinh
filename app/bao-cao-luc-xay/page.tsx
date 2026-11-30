import React from 'react';
import { redirect } from 'next/navigation';
import { isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import BaoCaoLucXayView from '@/components/BaoCaoLucXayView';

export const metadata = {
  title: 'Báo Cáo Lức Xay (Lức 1, 2 & NSX) | XNK Chơn Chính',
  description:
    'Báo cáo tổng hợp lúa khô bồn, lúa khô ghe, gạo sầy và trấu thu hồi theo ngày xay cố định và theo tháng',
};

export default async function BaoCaoLucXayPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        <BaoCaoLucXayView />
      </main>
    </div>
  );
}
