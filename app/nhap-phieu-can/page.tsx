import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import SlipToExcelView from '@/components/SlipToExcelView';

export const metadata = {
  title: 'Quét Phiếu → Copy Excel | XNK Chơn Chính',
  description: 'Quét ảnh phiếu cân tự động tạo bảng 9 cột (A–I) để copy dán trực tiếp vào Excel nhập lúa',
};

export default async function NhapPhieuCanPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login?redirect=/nhap-phieu-can');
  }

  const role = await getServerComponentUserRole();
  const canAccess =
    role === 'admin' ||
    role === 'dangtai' ||
    role === 'payroll' ||
    role === 'contracts' ||
    role === 'chingoc' ||
    role === 'baocao';

  if (!canAccess) {
    redirect('/');
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-[1600px] px-4 pt-6 sm:px-6">
        <SlipToExcelView />
      </main>
    </div>
  );
}
