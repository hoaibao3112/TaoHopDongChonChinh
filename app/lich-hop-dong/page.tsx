import React from 'react';
import { redirect } from 'next/navigation';
import { isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import LichHopDongView from '@/components/LichHopDongView';

export const metadata = {
  title: 'Lên Lịch Hợp Đồng | XNK Chơn Chính',
  description: 'Lên lịch nhận hàng theo hợp đồng cho ngày mai và xuất Excel',
};

export default async function LichHopDongPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        <LichHopDongView />
      </main>
    </div>
  );
}
