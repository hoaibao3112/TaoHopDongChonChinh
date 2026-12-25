import React from 'react';
import ShipCheckinClient from '@/components/ShipCheckinClient';

export const metadata = {
  title: 'Xác Nhận Lệnh Tàu | XNK Chơn Chính',
  description: 'Trang xác nhận 1 chạm dành cho tài công',
};

export default async function ShipCheckinPage({
  params,
  searchParams,
}: {
  params: Promise<{ vehicleId: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const { vehicleId } = await params;
  const { t } = await searchParams;

  return <ShipCheckinClient vehicleId={decodeURIComponent(vehicleId)} token={t || ''} />;
}
