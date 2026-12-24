import React from 'react';
import { cookies } from 'next/headers';
import {
  IP_PANEL_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifyAdminSessionFromToken,
  verifyIpPanelSessionFromToken,
} from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import AdminPasswordsView from '@/components/AdminPasswordsView';
import AdminPasswordGate from './AdminPasswordGate';

export const metadata = {
  title: 'Admin Quản Lý Mật Khẩu | XNK Chơn Chính',
  description: 'Quản lý và thay đổi mật khẩu truy cập cho toàn bộ các tab phân hệ',
};

export default async function AdminMatKhauPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const auth = await verifyAdminSessionFromToken(token);

  if (!auth.ok) {
    return <AdminPasswordGate />;
  }

  const ipPanelToken = cookieStore.get(IP_PANEL_COOKIE_NAME)?.value;
  const ipPanelAuth = verifyIpPanelSessionFromToken(ipPanelToken);

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        <AdminPasswordsView initialIpPanelUnlocked={ipPanelAuth.ok} />
      </main>
    </div>
  );
}
