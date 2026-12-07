import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import BaoCaoTienDoView from '@/components/BaoCaoTienDoView';

export const metadata = {
  title: 'Báo Cáo Tiến Độ & Thu Mua | XNK Chơn Chính',
  description:
    'Tổng hợp tiến độ nhận hàng theo kế hoạch hằng ngày, kết hợp lúa trong hợp đồng, ngoài hợp đồng theo ngày, tháng và năm',
};

export default async function BaoCaoTienDoPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login');
  }

  const role = await getServerComponentUserRole();
  const allowed =
    role === 'admin' || role === 'dangtai' || role === 'baocao' || role === 'chingoc';
  if (!allowed) {
    redirect('/');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        <BaoCaoTienDoView />
      </main>
    </div>
  );
}
