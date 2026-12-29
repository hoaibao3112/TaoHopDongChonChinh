import React from 'react';
import { redirect } from 'next/navigation';
import { isServerComponentAuthenticated } from '@/lib/auth';
import { getTodayVietnamIso } from '@/lib/lich-hop-dong/date-utils';
import AppHeader from '@/components/AppHeader';
import LichHopDongView from '@/components/LichHopDongView';

export const metadata = {
  title: 'Lên Lịch Hợp Đồng | XNK Chơn Chính',
  description:
    'Lên lịch nhận hàng nhanh trên điện thoại, tự động gắn phương tiện từ đoạn chat và xuất ảnh kế hoạch',
};

export default async function LichHopDongPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login');
  }

  const todayIso = getTodayVietnamIso();

  return (
    <div className="min-h-dvh bg-zinc-50 text-zinc-950 antialiased">
      <AppHeader />

      <main className="mx-auto w-full max-w-4xl px-3 pt-4 pb-28 sm:px-6 sm:pb-12">
        <LichHopDongView initialTodayIso={todayIso} />
      </main>
    </div>
  );
}
