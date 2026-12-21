import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import BangKeExcelReconcileView from '@/components/BangKeExcelReconcileView';

export const metadata = {
  title: 'Đối Chiếu Phiếu Kiểm Hàng ↔ File Lúa Tươi | XNK Chơn Chính',
  description:
    'Quét hàng loạt ảnh Bảng Kê Mua Hàng của nhiều nhóm, kiểm tra phép tính và đối chiếu thiếu dòng, thiếu cột, lệch Số lượng / Trừ cọc / Tạm ứng trong File Lúa Tươi',
};

export default async function DoiChieuPhieuLuaPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login?redirect=/doi-chieu-phieu-lua');
  }

  const role = await getServerComponentUserRole();
  const canAccess =
    role === 'admin' ||
    role === 'contracts' ||
    role === 'dangtai' ||
    role === 'payroll' ||
    role === 'chingoc' ||
    role === 'baocao' ||
    role === 'kiemtra';

  if (!canAccess) {
    redirect('/');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-[1600px] px-3 pt-5 sm:px-6 lg:px-8">
        <BangKeExcelReconcileView />
      </main>
    </div>
  );
}
