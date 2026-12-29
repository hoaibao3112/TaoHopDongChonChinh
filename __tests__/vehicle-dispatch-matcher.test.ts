import { describe, expect, it } from 'vitest';
import { parseDispatchFromZaloText } from '../lib/vehicle-board/dispatch-ocr';
import {
  checkMissingPlanSlips,
  matchDispatchesWithIntake,
  normalizeVehicleCode,
} from '../lib/vehicle-board/intake-matcher';
import { checkDispatchesAgainstTomorrowPlan } from '../lib/vehicle-board/tomorrow-plan-checker';
import { matchPlanRowsWithBoardVehicles } from '../lib/vehicle-board/plan-board-matcher';
import { DailyPlanDay } from '../lib/rice-progress/types';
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

  it('checks today dispatches against tomorrow plan sheet and flags missing groups', () => {
    const orders: DispatchOrder[] = [
      {
        id: 'o1',
        vehicleCode: 'NN12',
        dispatchDateIso: '2026-12-08',
        kcs: 'ĐẠT',
        customerGroup: 'DỐN KÊNH NHÌ',
        riceForm: 'unknown',
        note: '',
        createdAt: '2026-12-08T08:00:00Z',
      },
      {
        id: 'o2',
        vehicleCode: 'NN07',
        dispatchDateIso: '2026-12-08',
        kcs: 'THỨC',
        customerGroup: 'LOAN KIÊN GIANG',
        riceForm: 'unknown',
        note: '',
        createdAt: '2026-12-08T08:00:00Z',
      },
    ];

    const planDays: DailyPlanDay[] = [
      {
        dateIso: '2026-12-09',
        dateDmy: '09/12/2026',
        monthKey: '12/2026',
        year: '2026',
        sheetName: '09.12.2026',
        totalKg: 140000,
        contractKg: 140000,
        outsideKg: 0,
        items: [
          {
            id: 'p1',
            dateIso: '2026-12-09',
            dateDmy: '09/12/2026',
            sheetName: '09.12.2026',
            rowNumber: 5,
            kcs: 'ĐẠT',
            supplier: 'DỐN KÊNH NHÌ',
            contractNo: '02/HT',
            isOutsideContract: false,
            variety: 'OM18 TƯƠI',
            riceForm: 'TUOI',
            quantityKg: 140000,
            unitPrice: 6800,
            amountVnd: 952000000,
            location: '',
            note: '',
          },
        ],
      },
    ];

    const res = checkDispatchesAgainstTomorrowPlan(orders, planDays, '2026-12-08');
    expect(res.hasTomorrowSheet).toBe(true);
    expect(res.targetDateIso).toBe('2026-12-09');
    expect(res.groups).toHaveLength(2);

    const donKenhNhi = res.groups.find((g) => g.customerGroup === 'DỐN KÊNH NHÌ');
    const loanKg = res.groups.find((g) => g.customerGroup === 'LOAN KIÊN GIANG');
    expect(donKenhNhi?.matchedInTomorrow).toBe(true);
    expect(donKenhNhi?.suggestedColumn).toBe('pt_nhan_lua_tuoi');
    expect(loanKg?.matchedInTomorrow).toBe(false);

    // Kiểm tra cảnh báo nhóm có lịch hôm qua (07/12) nhưng hôm nay (08/12) chưa thấy phiếu
    const missingAlerts = checkMissingPlanSlips(
      [
        {
          ...planDays[0],
          dateIso: '2026-12-07',
          dateDmy: '07/12/2026',
        },
      ],
      [
        {
          source: 'fresh',
          ngayCanIso: '2026-12-07',
          ngayCanDmy: '07/12/2026',
          phuongTien: 'NN99',
          nhaCungCap: 'KHÁCH KHÁC',
          loaiLua: 'OM18',
          soLuongKg: 50000,
          soHd: '00',
        },
      ],
      '2026-12-08',
      3
    );
    expect(missingAlerts).toHaveLength(1);
    expect(missingAlerts[0].supplier).toBe('DỐN KÊNH NHÌ');
    expect(missingAlerts[0].daysAgo).toBe(1);
  });

  it('auto-assigns active board vehicles to plan rows and flags missing groups both ways', () => {
    const vehicles: VehicleItem[] = [
      {
        id: 'v-nn05',
        name: 'NGUYÊN NGUYÊN 05',
        group: 'nguyen_nguyen',
        columnId: 'pt_nhan_lua_kho',
        order: 1,
        capacityTons: 150,
        jobInfo: { khachHangs: ['HẢI GIỒNG RIỀNG'] },
      },
      {
        id: 'v-nn07',
        name: 'NGUYÊN NGUYÊN 07',
        group: 'nguyen_nguyen',
        columnId: 'pt_nhan_lua_tuoi',
        order: 2,
        capacityTons: 150,
        jobInfo: { khachHangs: ['NHÓM CHƯA CÓ LỊCH'] },
      },
    ];
    const rows = [
      {
        id: 'r1',
        kcs: 'NHÂN',
        supplier: 'HẢI GIỒNG RIỀNG',
        contractNo: '02/HT',
        riceType: 'OM18 KHÔ',
        quantityKg: 200000,
        pricePerKg: 8630,
        location: '',
        note: '',
        vehicleIds: [],
      },
      {
        id: 'r2',
        kcs: 'KHÁNH',
        supplier: 'THÊM VĨNH ĐẠI',
        contractNo: '01/HT',
        riceType: 'OM18 TƯƠI',
        quantityKg: 140000,
        pricePerKg: 7500,
        location: '',
        note: '',
        vehicleIds: [],
      },
    ];
    const res = matchPlanRowsWithBoardVehicles(rows, vehicles);
    expect(res.assignedVehiclesCount).toBe(1);
    expect(res.updatedRows[0].vehicleIds).toEqual(['v-nn05']);
    expect(res.boardGroupsMissingInPlan).toHaveLength(1);
    expect(res.boardGroupsMissingInPlan[0].customerName).toBe('NHÓM CHƯA CÓ LỊCH');
    expect(res.planRowsMissingVehicle).toHaveLength(1);
    expect(res.planRowsMissingVehicle[0].supplier).toBe('THÊM VĨNH ĐẠI');
  });
});
