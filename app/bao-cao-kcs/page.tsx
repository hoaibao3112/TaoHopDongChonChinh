import React from 'react';
import { redirect } from 'next/navigation';
import { isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import BaoCaoHopDongView from '@/components/BaoCaoHopDongView';

export const metadata = {
  title: 'Báo Cáo Theo KCS | XNK Chơn Chính',
  description:
    'Xuất báo cáo kế hoạch nhận lúa theo hợp đồng riêng cho từng KCS, định dạng giống báo cáo gửi nhóm',
};

export default async function BaoCaoKcsPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        <BaoCaoHopDongView kcsMode />
      </main>
    </div>
  );
}