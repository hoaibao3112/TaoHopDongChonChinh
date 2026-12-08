import { describe, expect, it } from 'vitest';
import { parseDispatchFromZaloText } from '../lib/vehicle-board/dispatch-ocr';
import {
  matchDispatchesWithIntake,
  normalizeVehicleCode,
} from '../lib/vehicle-board/intake-matcher';
import {
  DispatchOrder,
  IntakeSlipBrief,
  VehicleItem,
} from '../lib/vehicle-board/types';

describe('vehicle dispatch OCR text parser & intake matcher', () => {
  it('normalizes NN vehicle codes and registration numbers', () => {
    expect(normalizeVehicleCode('NN 05')).toBe('NN05');
    expect(normalizeVehicleCode('NN-5')).toBe('NN05');
    expect(normalizeVehicleCode('NGUYÊN NGUYÊN 25')).toBe('NN25');
    expect(normalizeVehicleCode('ĐT-21714')).toBe('DT21714');
  });

  it('parses Zalo dispatch text accurately', () => {
    const parsed = parseDispatchFromZaloText(
      '@Nguyễn Đông-NN25 @Minhh Trườngg-NN05 liên hệ Kcs nhân Nhận nhóm hải giồng riềng'
    );
    expect(parsed.vehicles).toEqual(['NN25', 'NN05']);
    expect(parsed.kcs).toBe('NHÂN');
    expect(parsed.customerGroup).toBe('HẢI GIỒNG RIỀNG');
  });

  it('detects matched, pending, and overdue (>= 2-3 days) dispatches against fresh & dry slips', () => {
    const vehicles: VehicleItem[] = [
      {
        id: 'v-nn25',
        name: 'NN25',
        group: 'nguyen_nguyen',
        columnId: 'pt_trong',
        order: 1,
        capacityTons: 150,
        regNumber: 'ĐT-21714',
      },
      {
        id: 'v-nn05',
        name: 'NN05',
        group: 'nguyen_nguyen',
        columnId: 'pt_trong',
        order: 2,
        capacityTons: 150,
      },
      {
        id: 'v-nn16',
        name: 'NN16',
        group: 'nguyen_nguyen',
        columnId: 'pt_trong',
        order: 3,
        capacityTons: 150,
      },
    ];

    const orders: DispatchOrder[] = [
      {
        id: 'd1',
        vehicleCode: 'NN25',
        dispatchDateIso: '2026-12-03',
        kcs: 'NHÂN',
        customerGroup: 'HẢI GIỒNG RIỀNG',
        riceForm: 'kho',
        note: '',
        createdAt: '2026-12-03T07:00:00Z',
      },
      {
        id: 'd2',
        vehicleCode: 'NN05',
        dispatchDateIso: '2026-12-03',
        kcs: 'NHÂN',
        customerGroup: 'HẢI GIỒNG RIỀNG',
        riceForm: 'kho',
        note: '',
        createdAt: '2026-12-03T07:00:00Z',
      },
      {
        id: 'd3',
        vehicleCode: 'NN16',
        dispatchDateIso: '2026-12-07',
        kcs: 'THUẬN',
        customerGroup: 'CÔNG LONG ĐỊNH',
        riceForm: 'tuoi',
        note: '',
        createdAt: '2026-12-07T07:00:00Z',
      },
    ];

    const slips: IntakeSlipBrief[] = [
      {
        source: 'dry',
        ngayCanIso: '2026-12-06',
        ngayCanDmy: '06/12/2026',
        phuongTien: 'ĐT-21714', // khớp NN25 qua regNumber
        nhaCungCap: 'HẢI GIỒNG RIỀNG',
        loaiLua: 'OM18',
        soLuongKg: 145000,
        soHd: '01/HT',
      },
    ];

    const results = matchDispatchesWithIntake(orders, slips, vehicles, '2026-12-08', 2);
    expect(results[0].status).toBe('matched');
    expect(results[0].totalMatchedKg).toBe(145000);
    expect(results[0].firstMatchDateDmy).toBe('06/12/2026');

    expect(results[1].status).toBe('overdue');
    expect(results[1].daysElapsed).toBe(5);
    expect(results[1].warningMessage).toContain('NN05');

    expect(results[2].status).toBe('pending');
    expect(results[2].daysElapsed).toBe(1);
  });
});
