import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import ContractAuditView from '@/components/ContractAuditView';

export const metadata = {
  title: 'Kiểm Tra Hợp Đồng | XNK Chơn Chính',
  description:
    'Quét ảnh hợp đồng KCS đưa lên và đối chiếu từng điều khoản với mẫu hợp đồng lúa tươi chuẩn',
};

export default async function KiemTraHopDongPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login?redirect=/kiem-tra-hop-dong');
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
        <ContractAuditView />
      </main>
    </div>
  );
}
