import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import BangKeView from '@/components/BangKeView';

export const metadata = {
  title: 'Bảng Kê Mua Hàng | XNK Chơn Chính',
  description:
    'Tạo Bảng Kê Mua Hàng Kiêm Phiếu Nhập Kho tự động cộng trừ cọc, tạm ứng, trừ bao và xuất file ảnh PNG chuẩn A4',
};

export default async function BangKePage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login?redirect=/bang-ke');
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
        <BangKeView />
      </main>
    </div>
  );
}
