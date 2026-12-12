import React from 'react';
import { redirect } from 'next/navigation';
import { isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import BaoCaoHopDongView from '@/components/BaoCaoHopDongView';
import ContractWorkbookUploadCard from '@/components/ContractWorkbookUploadCard';

export const metadata = {
  title: 'Báo Cáo Hợp Đồng | XNK Chơn Chính',
  description:
    'Định dạng tự động báo cáo kế hoạch nhận lúa theo hợp đồng với đầy đủ màu sắc, in đậm, in nghiêng gửi Zalo',
};

export default async function BaoCaoHopDongPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        <ContractWorkbookUploadCard />
        <BaoCaoHopDongView />
      </main>
    </div>
  );
}
