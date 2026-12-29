import React from 'react';
import { redirect } from 'next/navigation';
import { isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import BaoCaoHopDongView from '@/components/BaoCaoHopDongView';

export const metadata = {
  title: 'Báo Cáo Theo KCS | XNK Chơn Chính',
  description:
    'Xuất báo cáo kế hoạch nhận lúa theo hợp đồng riêng cho từng KCS, tách riêng Đã chốt và Dự kiến',
};

export default async function BaoCaoKcsPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login');
  }

  return (
    <div className="min-h-dvh bg-zinc-50 text-zinc-950 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-6xl px-4 pt-5 sm:px-6">
        <BaoCaoHopDongView kcsMode />
      </main>
    </div>
  );
}
