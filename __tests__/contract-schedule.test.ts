import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  isDefaultTangBoVehicle,
  sortVehiclesWithNNPriority,
} from '../lib/dang-tai/contract-schedule-types';
import { estimateDispatchLeadTime } from '../lib/dang-tai/dispatch-lead-time';
import {
  parseContractExcelBuffer,
  parseContractScheduleFromTsv,
} from '../lib/dang-tai/parse-contract-excel';
import { createDefaultVehicleBoardState } from '../lib/vehicle-board/defaults';

describe('Contract Schedule & Boss Rules', () => {
  const defaultVehicles = createDefaultVehicleBoardState().vehicles;

  it('ưu tiên 25 PT Nguyên Nguyên lên đầu rồi mới tới 19 PT ngoài', () => {
    const sorted = sortVehiclesWithNNPriority(defaultVehicles);
    expect(sorted.length).toBe(44); // 25 NN + 19 PT ngoài
    expect(sorted.slice(0, 25).every((v) => v.group === 'nguyen_nguyen')).toBe(true);
    expect(sorted.slice(25).every((v) => v.group === 'external')).toBe(true);
  });

  it('đánh dấu mặc định Tăng Bo đúng 3 chiếc NN 16, 19, 21 (không phải 20)', () => {
    const findNN = (n: string) =>
      defaultVehicles.find((v) => v.group === 'nguyen_nguyen' && v.name.includes(n))!;
    const nn16 = findNN('16');
    const nn19 = findNN('19');
    const nn20 = findNN('20');
    const nn21 = findNN('21');

    expect(isDefaultTangBoVehicle(nn16)).toBe(true);
    expect(isDefaultTangBoVehicle(nn19)).toBe(true);
    expect(isDefaultTangBoVehicle(nn20)).toBe(false);
    expect(isDefaultTangBoVehicle(nn21)).toBe(true);
  });

  it('parse được TSV copy-paste từ Excel', () => {
    const tsv = [
      'KCS KÝ HĐ\tSỐ HĐ\tNHÀ CUNG CẤP\tLOẠI LÚA\tNGÀY NHẬN HÀNG DỰ KIẾN\tSỐ LƯỢNG HĐ KG\tĐƠN GIÁ\tĐỊA ĐIỂM CÂN\tPHƯƠNG TIỆN',
      'NHÂN\t01/HT\tTẤN AN GIANG\tOM18\t05/12/2026\t105000\t8480\tKÊNH 6 THƯỚC\tNGUYÊN NGUYÊN 16',
    ].join('\n');
    const items = parseContractScheduleFromTsv(tsv, defaultVehicles);
    expect(items.length).toBe(1);
    expect(items[0].kcs).toBe('NHÂN');
    expect(items[0].supplier).toBe('TẤN AN GIANG');
    expect(items[0].expectedDate).toBe('2026-12-05');
    expect(items[0].quantityKg).toBe(105000);
    expect(items[0].vehicleIds.length).toBe(1);
  });

  it.skipIf(!fs.existsSync(path.join(process.cwd(), 'HỢP ĐỒNG LÚA NĂM 2026.xlsx')))(
    'parse được file HỢP ĐỒNG LÚA NĂM 2026.xlsx thực tế: chỉ giữ ĐANG NHẬN & MỚI trong 3 ngày gần đây / tương lai',
    () => {
    const filePath = path.join(process.cwd(), 'HỢP ĐỒNG LÚA NĂM 2026.xlsx');
    const buf = fs.readFileSync(filePath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const { sheetName, items, skippedClosedCount } = parseContractExcelBuffer(
      ab,
      defaultVehicles,
      '2026-12-01'
    );
    expect(sheetName).toBe('CHI TIẾT HĐ 2026');
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(45);
    expect(
      items.every((it) => ['MỚI', 'ĐANG NHẬN'].includes(it.contractStatus.toUpperCase()))
    ).toBe(true);
    // Không còn dòng nào quá khứ hơn 3 ngày (trước 2026-11-28)
    expect(items.some((it) => it.expectedDate < '2026-11-28')).toBe(false);
    expect(skippedClosedCount).toBeGreaterThan(2000);
  });

  it('tính đúng ngày cần điều tàu xuất phát trước từ Đốc Binh Kiều theo địa lý', () => {
    const far = estimateDispatchLeadTime(
      'KÊNH GIỒNG RIỀNG, KIÊN GIANG',
      'HẢI GIỒNG RIỀNG',
      '2026-12-05',
      false,
      '2026-12-02'
    );
    expect(far.zone).toBe('far');
    expect(far.leadDays).toBe(3);
    expect(far.dispatchDate).toBe('2026-12-02');
    expect(far.urgency).toBe('today');

    const near = estimateDispatchLeadTime(
      'THÁP MƯỜI, ĐỒNG THÁP',
      'ĐẤT NHÀ TAM NÔNG',
      '2026-12-05',
      false,
      '2026-12-02'
    );
    expect(near.zone).toBe('near');
    expect(near.leadDays).toBe(1);
    expect(near.dispatchDate).toBe('2026-12-04');
    expect(near.urgency).toBe('upcoming');
  });
});
