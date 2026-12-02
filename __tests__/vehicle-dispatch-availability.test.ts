import { describe, expect, it } from 'vitest';
import {
  evaluateVehicleDispatchAvailability,
  isSameSupplierName,
} from '../lib/vehicle-board/availability';
import { sanitizeBoardState } from '../lib/vehicle-board/defaults';
import { VehicleItem } from '../lib/vehicle-board/types';

function makeVehicle(overrides: Partial<VehicleItem> = {}): VehicleItem {
  return {
    id: 'nn-09',
    name: 'NGUYÊN NGUYÊN 09',
    group: 'nguyen_nguyen',
    columnId: 'pt_trong',
    order: 0,
    capacityTons: 150,
    ...overrides,
  };
}

describe('evaluateVehicleDispatchAvailability (Điều Phối PT -> Lịch Nhận Hợp Đồng)', () => {
  it('cho phép chọn phương tiện ở cột PT Trống không nghỉ phép', () => {
    const v = makeVehicle({ columnId: 'pt_trong' });
    const res = evaluateVehicleDispatchAvailability(v, 'CÔNG LONG ĐỊNH');
    expect(res.selectable).toBe(true);
    expect(res.statusKind).toBe('available');
  });

  it('khóa phương tiện đang nghỉ phép / bảo trì dù nằm ở cột PT Trống', () => {
    const v = makeVehicle({
      columnId: 'pt_trong',
      note: 'Xin nghỉ phép sửa máy đến 05/12',
    });
    const res = evaluateVehicleDispatchAvailability(v, 'CÔNG LONG ĐỊNH');
    expect(res.selectable).toBe(false);
    expect(res.statusKind).toBe('on_leave');
  });

  it('khóa PT đang nhận lúa khô chưa đánh dấu xong, và mở khóa khi nhapKhoXong = true', () => {
    const busyKho = makeVehicle({
      columnId: 'pt_nhan_lua_kho',
      jobInfo: {
        khachHangs: ['ĐIỀN TÂN PHƯỚC'],
        loaiLua: 'kho',
        nhapKhoXong: false,
      },
    });
    const rBusy = evaluateVehicleDispatchAvailability(busyKho, 'CÔNG LONG ĐỊNH');
    expect(rBusy.selectable).toBe(false);
    expect(rBusy.statusKind).toBe('busy_kho');
    expect(rBusy.reason).toContain('ĐIỀN TÂN PHƯỚC');

    const doneKho = makeVehicle({
      columnId: 'pt_nhan_lua_kho',
      jobInfo: {
        khachHangs: ['ĐIỀN TÂN PHƯỚC'],
        loaiLua: 'kho',
        nhapKhoXong: true,
      },
    });
    const rDone = evaluateVehicleDispatchAvailability(doneKho, 'CÔNG LONG ĐỊNH');
    expect(rDone.selectable).toBe(true);
    expect(rDone.statusKind).toBe('kho_done');
  });

  it('khóa PT Chờ đối với nhóm khác nhưng cho phép chọn nếu đúng NCC đang chờ (không phân biệt dấu / xưng hô)', () => {
    const waiting = makeVehicle({
      columnId: 'pt_cho',
      jobInfo: {
        khachHangs: ['a hai giồng riêng'],
      },
    });

    const otherContract = evaluateVehicleDispatchAvailability(waiting, 'CÔNG LONG ĐỊNH');
    expect(otherContract.selectable).toBe(false);
    expect(otherContract.statusKind).toBe('waiting_other_supplier');

    const sameContract = evaluateVehicleDispatchAvailability(waiting, 'HẢI GIỒNG RIỀNG');
    expect(sameContract.selectable).toBe(true);
    expect(sameContract.statusKind).toBe('waiting_same_supplier');

    // PT ở cột Chờ nhưng chưa ghi rõ tên khách cũng bị khóa khi xếp lịch nhận mới
    const waitingUnnamed = makeVehicle({ columnId: 'pt_cho' });
    expect(evaluateVehicleDispatchAvailability(waitingUnnamed, 'CÔNG LONG ĐỊNH').selectable).toBe(
      false
    );
  });

  it('khóa các phương tiện đang nhận lúa tươi, tăng bo hoặc nhận gạo', () => {
    expect(
      evaluateVehicleDispatchAvailability(
        makeVehicle({ columnId: 'pt_nhan_lua_tuoi', jobInfo: { khachHangs: ['TÂM TAM NÔNG'] } }),
        'CÔNG LONG ĐỊNH'
      )
    ).toMatchObject({ selectable: false, statusKind: 'busy_tuoi' });

    expect(
      evaluateVehicleDispatchAvailability(
        makeVehicle({ columnId: 'pt_tang_bo', jobInfo: { khachHangs: ['MINH AN GIANG'] } }),
        'CÔNG LONG ĐỊNH'
      )
    ).toMatchObject({ selectable: false, statusKind: 'busy_tang_bo' });

    expect(
      evaluateVehicleDispatchAvailability(
        makeVehicle({ columnId: 'pt_nhan_gao', jobInfo: { khachHangs: ['KHO GẠO'] } }),
        'CÔNG LONG ĐỊNH'
      )
    ).toMatchObject({ selectable: false, statusKind: 'busy_gao' });
  });

  it('isSameSupplierName khớp chính xác không dấu và không nhầm tên tỉnh', () => {
    expect(isSameSupplierName('hai giồng riêng', 'HẢI GIỒNG RIỀNG')).toBe(true);
    expect(isSameSupplierName('MINH AN GIANG', 'TÂM AN GIANG')).toBe(false);
  });

  it('sanitizeBoardState giữ cờ nhapKhoXong ở pt_nhan_lua_kho và tự xóa khi chuyển cột', () => {
    const kept = sanitizeBoardState({
      vehicles: [
        makeVehicle({
          columnId: 'pt_nhan_lua_kho',
          jobInfo: { nhapKhoXong: true },
        }),
      ],
    });
    expect(kept.vehicles[0]?.jobInfo?.nhapKhoXong).toBe(true);

    const clearedOnMove = sanitizeBoardState({
      vehicles: [
        makeVehicle({
          columnId: 'pt_cho',
          jobInfo: { khachHangs: ['CÔNG LONG ĐỊNH'], nhapKhoXong: true },
        }),
      ],
    });
    expect(clearedOnMove.vehicles[0]?.jobInfo?.nhapKhoXong).toBeUndefined();
    expect(clearedOnMove.vehicles[0]?.jobInfo?.khachHangs).toEqual(['CÔNG LONG ĐỊNH']);
  });
});
