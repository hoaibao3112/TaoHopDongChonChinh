import React from 'react';
import { redirect } from 'next/navigation';
import { getServerComponentUserRole, isServerComponentAuthenticated } from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import NhapXayLuaView from '@/components/NhapXayLuaView';

export const metadata = {
  title: 'Nhập Nhanh File Xay (Lứt 1-2 & NSX) | XNK Chơn Chính',
  description:
    'Tự ghép dữ liệu từ 2 File Lúa & 2 File Xay, gom nhiều xe thành 1 phiếu, điền Gạo Sầy lưu DB và Copy 3 khối không đè công thức Excel.',
};

export default async function NhapXayLuaPage() {
  const isAuth = await isServerComponentAuthenticated();
  if (!isAuth) {
    redirect('/login?redirect=/nhap-xay-lua');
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

      <main className="mx-auto max-w-[1680px] px-4 pt-6 sm:px-6">
        <NhapXayLuaView />
      </main>
    </div>
  );
}
