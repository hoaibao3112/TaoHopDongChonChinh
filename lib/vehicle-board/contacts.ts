import { VehicleItem } from './types';

export interface VehicleContactInfo {
  regNumber?: string;
  owner?: string;
  captain?: string;
  phone?: string;
  ownerPhone?: string;
}

/**
 * Danh bạ thông tin SĐT / Zalo / Thuyền trưởng / Số ĐK của 44 phương tiện
 * (25 Nguyên Nguyên + các PT ngoài).
 */
export const VEHICLE_CONTACTS_BY_ID: Record<string, VehicleContactInfo> = {
  // === 25 PT NGUYÊN NGUYÊN (Cập nhật mới nhất) ===
  'nn-01': { regNumber: 'TG-13753', owner: 'Trương Văn Chính', captain: 'NGUYỄN TRỌNG NHÂN', phone: '0325054364' },
  'nn-02': { regNumber: 'TG-15097', owner: 'Trương Văn Chính', captain: 'NGUYỄN HỒNG Y', phone: '0948505100' },
  'nn-03': { regNumber: 'TG-15099', owner: 'Trương Văn Chính' },
  'nn-04': { regNumber: 'ĐT-26258', owner: 'Nguyễn Khắc Duy', captain: 'BÙI TRUNG HIẾU', phone: '0977727734' },
  'nn-05': { regNumber: 'ĐT-26257', owner: 'Nguyễn Khắc Duy' },
  'nn-06': { regNumber: 'ĐT-26851', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên' },
  'nn-07': { regNumber: 'ĐT-26852', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'NGUYỄN THANH TUYẾN', phone: '0348507317' },
  'nn-08': { regNumber: 'ĐT-26880', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'NGUYỄN VĂN THẤT', phone: '0971177737' },
  'nn-09': { regNumber: 'ĐT-26881', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'HUỲNH PHẠM BẮC', phone: '0394622565' },
  'nn-10': { regNumber: 'ĐT-26931', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'NGUYỄN VĂN THÔNG', phone: '0941039864' },
  'nn-11': { regNumber: 'ĐT-27036', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'NGUYỄN VĂN LÊN', phone: '0984094475' },
  'nn-12': { regNumber: 'ĐT-27035', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'TRẦN NGUYỄN QUỐC QUI', phone: '0368151845' },
  'nn-13': { regNumber: 'ĐT-27114', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'PHAN VĂN HÙNG', phone: '0702461736' },
  'nn-14': { regNumber: 'ĐT-27115', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'MAI LĂNG NOAN', phone: '0334642372' },
  'nn-15': { regNumber: 'ĐT-27151', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'TRỊNH HUỆ TRÍ', phone: '0878455218' },
  'nn-16': { regNumber: 'ĐT-27166', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'NGUYỄN VĂN TÈO', phone: '0379748339' },
  'nn-17': { regNumber: 'ĐT-27167', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'NGUYỄN SÁU SỴ', phone: '0972476547' },
  'nn-18': { regNumber: 'ĐT-27168', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'NGUYỄN THỊ HOÀNG OANH', phone: '0968992559' },
  'nn-19': { regNumber: 'ĐT-27232', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'NGUYỄN VĂN TÈO', phone: '0379748339' },
  'nn-20': { regNumber: 'ĐT-27233', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'TRẦN TẤN ĐẠT', phone: '0792161924' },
  'nn-21': { regNumber: 'ĐT-27234', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'NGUYỄN MINH ĐỨC' },
  'nn-22': { regNumber: 'ĐT-27235', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên' },
  'nn-23': { regNumber: 'ĐT-27294', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên' },
  'nn-24': { regNumber: 'ĐT-27338', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'HUỲNH VĂN HIỀN', phone: '0949844552' },
  'nn-25': { regNumber: 'ĐT-27336', owner: 'Công ty CP XNK Nông sản Nguyên Nguyên', captain: 'NGUYỄN THANH ĐÔNG', phone: '0914947062' },

  // === PT NGOÀI ===
  'ext-tau-loi': { regNumber: 'ĐT-23215', owner: 'Đoàn Hữu Lợi', captain: 'Đoàn Hữu Lợi', phone: '0365441885', ownerPhone: '0365441885' },
  'ext-tau-toi': { regNumber: 'AG-07450', owner: 'Đoàn Văn Tới', captain: 'Đoàn Văn Tới', phone: '0337267750', ownerPhone: '0337267750' },
  'ext-ghe-loc': { regNumber: 'ĐT-25517', owner: 'Nguyễn Văn Lộc', captain: 'Nguyễn Văn Lộc', phone: '0919027781', ownerPhone: '0919027781' },
  'ext-ghe-tuyet': { regNumber: 'AG-21613', owner: 'Nguyễn Thị Tuyết', captain: 'Nguyễn Thị Tuyết', phone: '0969993753', ownerPhone: '0969993753' },
  'ext-ghe-kha': { regNumber: 'TG-15250', owner: 'Dương Anh Kha', captain: 'Dương Anh Kha', phone: '0974279926', ownerPhone: '0974279926' },
  'ext-ghe-nhan': { regNumber: 'LA-00938', owner: 'Phan Chí Nhân', captain: 'Phan Chí Nhân', phone: '0918911568', ownerPhone: '0918911568' },
  'ext-ghe-hoa': { regNumber: 'ĐT-26189', owner: 'Đoàn Văn Hoá', captain: 'Đoàn Văn Hoá', phone: '0975039330', ownerPhone: '0975039330' },
  'ext-tau-danh': { regNumber: 'TG-13470', owner: 'Trần Minh Danh', captain: 'Đặng Thị Trang', phone: '0344033177', ownerPhone: '0964484144' },
  'ext-ghe-nam': { regNumber: 'AG-25870', owner: 'Nguyễn Khoa Nam', captain: 'Nguyễn Khoa Nam', phone: '0932981469', ownerPhone: '0932981469' },
  'ext-salan-do': { regNumber: 'LA-08249', owner: 'Huỳnh Hữu Đồng', captain: 'Nguyễn Thanh Danh', phone: '0387337481', ownerPhone: '0973302020' },
  'ext-ghe-do-48': { regNumber: 'LA-08249', owner: 'Huỳnh Hữu Đồng', captain: 'Nguyễn Thành Đạt', phone: '0888804165', ownerPhone: '0973302020' },
  'ext-tau-do-49': { regNumber: 'TG-15177', owner: 'Huỳnh Hữu Đồng', captain: 'Đoàn Quốc Hảo', phone: '0327173750', ownerPhone: '0973302020' },
  'ext-ghe-hao': { regNumber: 'TG-14461', owner: 'Trần Dương Hảo', captain: 'Trần Dương Hảo', phone: '0366465995', ownerPhone: '0366465995' },
};

export function getVehicleContact(vehicle: Pick<VehicleItem, 'id' | 'regNumber'>): VehicleContactInfo {
  const info = VEHICLE_CONTACTS_BY_ID[vehicle.id] || {};
  return {
    ...info,
    regNumber: info.regNumber || vehicle.regNumber,
  };
}

export function buildZaloUrl(phone?: string): string | null {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 9) return null;
  return `https://zalo.me/${digits}`;
}
