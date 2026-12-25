import { describe, expect, it } from 'vitest';
import {
  buildShipZaloMessage,
  getShipCheckinMeta,
  SHIP_CHECKIN_STATUSES,
} from '../lib/vehicle-board/ship-checkin';
import {
  computeShipCheckinToken,
  verifyShipCheckinToken,
} from '../lib/vehicle-board/ship-token';
import type { VehicleItem } from '../lib/vehicle-board/types';

describe('Ship 1-tap check-in (token, Zalo message & status meta)', () => {
  it('tạo và xác thực HMAC token cố định theo từng tàu', () => {
    const token = computeShipCheckinToken('nn-05');
    expect(token).toHaveLength(16);
    expect(verifyShipCheckinToken('nn-05', token)).toBe(true);
    expect(verifyShipCheckinToken('nn-05', 'tampered-token123')).toBe(false);
    expect(verifyShipCheckinToken('nn-06', token)).toBe(false);
    expect(verifyShipCheckinToken('', token)).toBe(false);
  });

  it('có đủ 4 nút trạng thái đơn giản cho tài công lớn tuổi', () => {
    expect(SHIP_CHECKIN_STATUSES).toHaveLength(4);
    expect(getShipCheckinMeta('received_order')?.label).toBe('ĐÃ NHẬN LỆNH');
    expect(getShipCheckinMeta('loading_rice')?.label).toBe('ĐANG NHẬN HÀNG');
    expect(getShipCheckinMeta('transshipping')?.label).toBe('ĐANG TĂNG BO');
    expect(getShipCheckinMeta('completed')?.label).toBe('ĐÃ XONG / ĐANG VỀ');
    expect(getShipCheckinMeta('unknown')).toBeNull();
  });

  it('tạo tin nhắn Zalo kèm tên tàu, khách hàng và link 1 chạm', () => {
    const vehicle: VehicleItem = {
      id: 'nn-05',
      name: 'NGUYÊN NGUYÊN 05',
      group: 'nguyen_nguyen',
      columnId: 'pt_nhan_lua_tuoi',
      order: 1,
      capacityTons: 150,
      jobInfo: {
        khachHangs: ['THÊM VĨNH ĐẠI'],
        loaiLua: 'tuoi',
        ghiChu: 'Nhận sáng mai',
      },
    };
    const msg = buildShipZaloMessage({
      vehicle,
      dateLabelDmy: '24/12/2026',
      url: 'https://example.com/tau/nn-05?t=abc',
    });

    expect(msg).toContain('NGUYÊN NGUYÊN 05');
    expect(msg).toContain('THÊM VĨNH ĐẠI');
    expect(msg).toContain('Lúa tươi');
    expect(msg).toContain('Nhận sáng mai');
    expect(msg).toContain('https://example.com/tau/nn-05?t=abc');
  });
});
