import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import MillingDateAuditTab from '@/components/MillingDateAuditTab';

export const metadata = {
  title: 'Kiểm Tra Cập Nhật Ngày Xay | XNK Chơn Chính',
  description:
    'Đối chiếu Ngày xay đã nhập ở 2 file Xay (Lứt 1-2 & NSX TM) với File Lúa Khô và File Lúa Tươi theo Mã Lô',
};

export default async function KiemTraNgayXayPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login?redirect=/kiem-tra-ngay-xay');
  }

  const role = await getServerComponentUserRole();
  const canAccess =
    role === 'kiemtra' ||
    role === 'admin' ||
    role === 'payroll' ||
    role === 'baocao' ||
    role === 'contracts';
  if (!canAccess) {
    redirect('/');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        <MillingDateAuditTab />
      </main>
    </div>
  );
}
