import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import RiceSmartFilterView from '@/components/RiceSmartFilterView';

export const metadata = {
  title: 'Lọc File Lúa Thông Minh | XNK Chơn Chính',
  description: 'Gõ yêu cầu lọc tự nhiên trên File Lúa Tươi & Lúa Khô, xuất thẳng bảng Excel kèm Tổng Cộng',
};

export default async function LocFileLuaPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login?redirect=/loc-file-lua');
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
        <RiceSmartFilterView />
      </main>
    </div>
  );
}
