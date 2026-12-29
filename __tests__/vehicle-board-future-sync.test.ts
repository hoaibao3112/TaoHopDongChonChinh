import fs from 'fs';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultVehicleBoardState } from '../lib/vehicle-board/defaults';
import {
  applyVehicleBoardDiff,
  computeVehicleBoardDiff,
  getTodayVNDateString,
  shouldPropagateToFuture,
} from '../lib/vehicle-board/future-sync';

vi.mock('../lib/db', () => ({
  getDailyPlanFromDb: vi.fn().mockResolvedValue(null),
  getLatestDailyPlanBeforeDateFromDb: vi.fn().mockResolvedValue(null),
  getLatestVehicleBoardBeforeDateFromDb: vi.fn().mockResolvedValue(null),
  getVehicleBoardFromDb: vi.fn().mockResolvedValue(null),
  getVehicleBoardsAfterDateFromDb: vi.fn().mockResolvedValue([]),
  saveDailyPlanToDb: vi.fn().mockResolvedValue(true),
  saveVehicleBoardToDb: vi.fn().mockResolvedValue(true),
}));

import {
  getVehicleBoardState,
  saveVehicleBoardStateWithSync,
} from '../lib/vehicle-board/store';

const TEST_DATES = ['2098-01-01', '2098-01-02', '2098-01-03'];

function cleanupTestBoardFiles() {
  for (const d of TEST_DATES) {
    const fp = path.join(process.cwd(), 'data', 'vehicle-board', `board-${d}.json`);
    if (fs.existsSync(fp)) {
      fs.unlinkSync(fp);
    }
  }
}

describe('VehicleBoard Future Date Diff-Merge Sync', () => {
  afterEach(() => {
    cleanupTestBoardFiles();
    vi.clearAllMocks();
  });

  it('xác định chính xác ngày VN và điều kiện sourceDate >= todayVN', () => {
    // 2026-12-01T18:00:00Z -> 2026-12-02 01:00 sáng giờ VN
    expect(getTodayVNDateString(new Date('2026-12-01T18:00:00Z'))).toBe('2026-12-02');

    expect(shouldPropagateToFuture('2026-01-01', '2026-01-01')).toBe(true);
    expect(shouldPropagateToFuture('2026-01-02', '2026-01-01')).toBe(true);
    // Khi đã sang 02/01, chỉnh lại 01/01 không lan sang 02/01
    expect(shouldPropagateToFuture('2026-01-01', '2026-01-02')).toBe(false);
  });

  it('computeVehicleBoardDiff bỏ qua order thuần túy của xe khác và bắt đúng added/updated/removedIds', () => {
    const base = createDefaultVehicleBoardState();
    const prevVehicles = base.vehicles;

    const nextVehicles = prevVehicles
      .filter((v) => v.id !== 'ext-ghe-nam') // xóa 1 PT ngoài
      .map((v) => {
        if (v.id === 'nn-09') {
          return {
            ...v,
            columnId: 'pt_nhan_lua_kho' as const,
            jobInfo: { khachHangs: ['HẢI GIỒNG RIỀNG'] },
          };
        }
        // Giả lập đổi order thuần túy của xe hàng xóm
        if (v.id === 'nn-01') {
          return { ...v, order: 99 };
        }
        return v;
      });

    nextVehicles.push({
      id: 'ext-tau-moi-99',
      name: 'TÀU MỚI 99',
      group: 'external',
      columnId: 'pt_trong',
      order: 9999,
      capacityTons: 140,
    });

    const diff = computeVehicleBoardDiff(prevVehicles, nextVehicles);
    expect(diff.added.map((v) => v.id)).toEqual(['ext-tau-moi-99']);
    expect(diff.removedIds).toEqual(['ext-ghe-nam']);
    expect(diff.updated.map((v) => v.id)).toEqual(['nn-09']);

    // Áp dụng lên bảng tương lai nơi nn-05 đã được chỉnh riêng
    const futureState = {
      ...base,
      date: '2098-01-02',
      vehicles: base.vehicles.map((v) =>
        v.id === 'nn-05'
          ? {
              ...v,
              columnId: 'pt_nhan_lua_tuoi' as const,
              jobInfo: { khachHangs: ['TÂM TAM NÔNG'] },
            }
          : v
      ),
    };

    const merged = applyVehicleBoardDiff(futureState, diff, '2098-01-02');
    expect(merged.vehicles.find((v) => v.id === 'ext-tau-moi-99')?.name).toBe('TÀU MỚI 99');
    expect(merged.vehicles.find((v) => v.id === 'ext-ghe-nam')).toBeUndefined();
    expect(merged.vehicles.find((v) => v.id === 'nn-09')?.columnId).toBe('pt_nhan_lua_kho');
    // Chỉnh sửa riêng ở ngày mai vẫn được giữ nguyên!
    expect(merged.vehicles.find((v) => v.id === 'nn-05')?.columnId).toBe('pt_nhan_lua_tuoi');
    expect(merged.vehicles.find((v) => v.id === 'nn-05')?.jobInfo?.khachHangs).toEqual([
      'TÂM TAM NÔNG',
    ]);
  });

  it('khi chưa qua ngày mai thì chỉnh 1/1 tự diff-merge sang 2/1; qua ngày 2/1 rồi thì chỉnh 1/1 không ảnh hưởng 2/1', async () => {
    const d1 = '2098-01-01';
    const d2 = '2098-01-02';
    const base = createDefaultVehicleBoardState();

    // 1. Đang là 01/01: lưu bảng 01/01
    await saveVehicleBoardStateWithSync(base, d1, { todayOverride: d1 });

    // 2. Qua 02/01 chỉnh sẵn nn-05 -> pt_nhan_lua_tuoi (giữ nn-09 nguyên trạng trước đó)
    const initialD2 = await getVehicleBoardState(d2);
    await saveVehicleBoardStateWithSync(
      {
        ...initialD2,
        vehicles: initialD2.vehicles.map((v) =>
          v.id === 'nn-05'
            ? {
                ...v,
                columnId: 'pt_nhan_lua_tuoi' as const,
                jobInfo: { khachHangs: ['TÂM TAM NÔNG'] },
              }
            : v
        ),
      },
      d2,
      { todayOverride: d1 }
    );

    // 3. Quay lại 01/01 (hôm nay vẫn là 01/01): thêm PT ngoài mới và đổi nn-09 -> pt_nhan_lua_kho
    const currentD1 = await getVehicleBoardState(d1);
    const updatedD1 = {
      ...currentD1,
      vehicles: [
        ...currentD1.vehicles.map((v) =>
          v.id === 'nn-09'
            ? {
                ...v,
                columnId: 'pt_nhan_lua_kho' as const,
                jobInfo: { khachHangs: ['HẢI GIỒNG RIỀNG'] },
              }
            : v
        ),
        {
          id: 'ext-phat-sinh-0101',
          name: 'GHE PHÁT SINH',
          group: 'external' as const,
          columnId: 'pt_trong' as const,
          order: 9999,
          capacityTons: 120,
        },
      ],
    };

    const syncRes1 = await saveVehicleBoardStateWithSync(updatedD1, d1, {
      todayOverride: d1,
    });
    expect(syncRes1.syncedFutureDates).toEqual([d2]);

    const afterD2 = await getVehicleBoardState(d2);
    expect(afterD2.vehicles.find((v) => v.id === 'ext-phat-sinh-0101')?.name).toBe('GHE PHÁT SINH');
    expect(afterD2.vehicles.find((v) => v.id === 'nn-09')?.columnId).toBe('pt_nhan_lua_kho');
    expect(afterD2.vehicles.find((v) => v.id === 'nn-09')?.jobInfo?.khachHangs).toEqual([
      'HẢI GIỒNG RIỀNG',
    ]);
    // nn-05 chỉnh riêng trước đó ở 02/01 không bị mất
    expect(afterD2.vehicles.find((v) => v.id === 'nn-05')?.columnId).toBe('pt_nhan_lua_tuoi');

    // 4. Đã bước sang ngày 02/01 (todayOverride = d2): quay lại sửa 01/01 không được đụng tới 02/01 nữa!
    const afterD1 = await getVehicleBoardState(d1);
    const retroactiveD1 = {
      ...afterD1,
      vehicles: afterD1.vehicles
        .filter((v) => v.id !== 'ext-phat-sinh-0101')
        .map((v) =>
          v.id === 'nn-05'
            ? { ...v, columnId: 'pt_nhan_gao' as const }
            : v
        ),
    };

    const syncRes2 = await saveVehicleBoardStateWithSync(retroactiveD1, d1, {
      todayOverride: d2,
    });
    expect(syncRes2.syncedFutureDates).toEqual([]);

    const finalD2 = await getVehicleBoardState(d2);
    expect(finalD2.vehicles.find((v) => v.id === 'ext-phat-sinh-0101')?.name).toBe('GHE PHÁT SINH');
    expect(finalD2.vehicles.find((v) => v.id === 'nn-05')?.columnId).toBe('pt_nhan_lua_tuoi');
  });
});
