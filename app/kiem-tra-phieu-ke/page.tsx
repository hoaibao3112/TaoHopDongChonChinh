import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import BangKeAuditTab from '@/components/BangKeAuditTab';

export const metadata = {
  title: 'Kiểm Tra Phiếu Kê | XNK Chơn Chính',
  description:
    'Quét ảnh Bảng Kê Mua Hàng của KCS, tự động tính lại và phát hiện sai lệch tiền từ 1.000 đ trở lên',
};

export default async function KiemTraPhieuKePage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login?redirect=/kiem-tra-phieu-ke');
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
        <BangKeAuditTab />
      </main>
    </div>
  );
}
