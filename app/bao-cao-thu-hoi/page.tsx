import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import RiceRecoveryReportView from '@/components/RiceRecoveryReportView';

export const metadata = {
  title: 'Báo Cáo Thu Hồi Lúa Tươi/Khô | XNK Chơn Chính',
  description:
    'Tải lên file Lúa Khô, Lúa Tươi, Xay Lúa 1&2 và Xay Nông Sản Xanh để tự động lọc & xuất bảng kê thu hồi theo ngày xay.',
};

export default async function BaoCaoThuHoiPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login?redirect=/bao-cao-thu-hoi');
  }

  const role = await getServerComponentUserRole();
  const canAccess =
    role === 'admin' ||
    role === 'dangtai' ||
    role === 'payroll' ||
    role === 'contracts' ||
    role === 'chingoc' ||
    role === 'baocao' ||
    role === 'kiemtra';

  if (!canAccess) {
    redirect('/');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-[1680px] px-4 pt-6 sm:px-6">
        <RiceRecoveryReportView />
      </main>
    </div>
  );
}
