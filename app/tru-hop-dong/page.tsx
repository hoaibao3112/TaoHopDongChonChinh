import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import ContractDeductionView from '@/components/ContractDeductionView';

export const metadata = {
  title: 'Trừ Hợp Đồng | XNK Chơn Chính',
  description:
    'Tự động đối chiếu File Lúa Tươi & Lúa Khô trừ vào File Hợp Đồng, cảnh báo nhận sớm và sao lưu bản gốc an toàn',
};

export default async function TruHopDongPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login?redirect=/tru-hop-dong');
  }

  const role = await getServerComponentUserRole();
  const canAccess =
    role === 'admin' ||
    role === 'contracts' ||
    role === 'dangtai' ||
    role === 'payroll' ||
    role === 'chingoc' ||
    role === 'baocao';

  if (!canAccess) {
    redirect('/');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-16 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-[1600px] px-3 pt-5 sm:px-6">
        <ContractDeductionView userRole={role} />
      </main>
    </div>
  );
}
