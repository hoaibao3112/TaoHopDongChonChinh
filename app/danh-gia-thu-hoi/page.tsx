import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import KcsRecoveryAnalyticsView from '@/components/KcsRecoveryAnalyticsView';

export const metadata = {
  title: 'Đánh Giá Hao Hụt & Thu Hồi Theo KCS / Vùng | XNK Chơn Chính',
  description:
    'Phân tích và xếp hạng tỷ lệ thu hồi, hao hụt theo KCS, Nhà cung cấp, Vùng lúa, Giống lúa và từng Mã Lô từ 4 file Excel.',
};

export default async function DanhGiaThuHoiPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login?redirect=/danh-gia-thu-hoi');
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
        <KcsRecoveryAnalyticsView />
      </main>
    </div>
  );
}
