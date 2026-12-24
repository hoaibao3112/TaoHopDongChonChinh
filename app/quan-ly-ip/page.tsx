import React from 'react';
import { cookies } from 'next/headers';
import {
  IP_PANEL_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifyIpPanelSessionFromToken,
  verifySessionJwt,
} from '@/lib/auth';
import AppHeader from '@/components/AppHeader';
import AdminSecurityPanel from '@/components/AdminSecurityPanel';
import IpPanelPasswordGate from '@/components/IpPanelPasswordGate';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Quản Lý & Nhận Diện IP | XNK Chơn Chính',
  description: 'Theo dõi IP truy cập, gán tên chủ máy, chặn IP và thu hồi phiên đăng nhập từ xa',
};

export default async function QuanLyIpPage() {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const ipPanelToken = cookieStore.get(IP_PANEL_COOKIE_NAME)?.value;

  const jwtPayload = sessionToken ? verifySessionJwt(sessionToken) : null;
  const ipAuth = verifyIpPanelSessionFromToken(ipPanelToken);
  const canViewPanel =
    Boolean(jwtPayload && (jwtPayload.role === 'admin' || jwtPayload.role === 'ip_viewer')) &&
    ipAuth.ok;

  if (!canViewPanel) {
    return <IpPanelPasswordGate mode="page" />;
  }

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 pb-20 antialiased">
      <AppHeader />

      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 space-y-5">
        <AdminSecurityPanel initialUnlocked={true} standalone={true} />
      </main>
    </div>
  );
}
