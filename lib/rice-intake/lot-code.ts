import { removeVietnameseTones } from '@/lib/dang-tai/unaccent';
import { SlipExcelRow } from './slip-to-excel-row';

/**
 * Bảng mã viết tắt Nhà Cung Cấp chuẩn trích xuất từ file thực tế:
 * THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx (sheet LUA TUOI (2)).
 */
export const SUPPLIER_LOT_PREFIX_MAP: Readonly<Record<string, string>> = {
  'THT TÂN THIẾT': 'THTTT',
  'ÚT BẮC HÒA': 'UBH',
  'THẢO SÓC TRĂNG': 'TST',
  'TÂM TAM NÔNG': 'TATN',
  'SANG BẠC LIÊU': 'SBL',
  'DỐN KÊNH NHÌ': 'DKN',
  'VŨ TÂN HỒNG': 'VUTH',
  'THÊM VĨNH ĐẠI': 'TVĐ',
  'ĐẦY VĨNH THUẬN': 'ĐVT',
  'HẰNG KIÊN GIANG': 'HKG',
  'ÚT GIỒNG RIỀNG': 'UGR',
  'PHƯƠNG AN GIANG': 'PAG',
  'TÂM AN GIANG': 'TAG',
  'CHUNG SÓC TRĂNG': 'CST',
  'TÚ SÓC TRĂNG': 'TUST',
  'THÚY VĨNH THUẬN': 'TVT',
  'ÚT MỸ QUÝ': 'UMQ',
  'TRƯỜNG CÀ MAU': 'TCM',
  'NGỌC BẮC HÒA': 'NBH',
  'THỐNG CÀ MAU': 'THCM',
  'PHÚ BA SAO': 'PBS',
  'HẠNH SÓC TRĂNG': 'HST',
  'THT LÁNG BIỂN': 'THTLB',
  'BÉ TƯ KÊNH NHÌ': 'BTKN',
  'VIỄN U MINH THƯỢNG': 'VUMT',
  'TỨ HẬU THẠNH TÂY': 'THTT',
  'ĐẤT NHÀ HƯNG ĐIỀN': 'ĐNHĐ',
  'AN DINH BÀ': 'ADB',
  'HÒA PHÁT TÂN CHÂU': 'HPTC',
  'KHÉO DINH BÀ': 'KDB',
  'HTX THÀNH LẬP': 'HTXTL',
  'TOÀN DINH BÀ': 'TDB',
  'HAI VĨNH LONG': 'HVL',
  'CẨM AN GIANG': 'CAG',
  'DƯ MỘC HÓA MỚI': 'DMHM',
  'DÂN MỘC HÓA': 'DMH',
  'KIỆT VĨNH HƯNG': 'KVH',
  'HI VĨNH HƯNG': 'HVH',
  'SẮC CÀ MAU': 'SCM',
  'GIANG AN GIANG': 'GAG',
  'EGO TÂY NINH': 'ETN',
  'PHỈ TAM NÔNG': 'PTN',
  'BO VĨNH HƯNG': 'BVH',
  'THT HƯNG ĐIỀN': 'THTHĐ',
  'MINH AN GIANG': 'MAG',
  'MẪN AN GIANG': 'MAAG',
  'VUI MỘC HÓA': 'VMH',
  'HTX AN THẠNH': 'HTXAT',
  'THT LONG THANH BÌNH': 'THTLTB',
  'HTX LONG HẢI': 'HTXLH',
  'THT TÂN HỒNG': 'THTTH',
  'QUÂN HƯNG HÀ': 'QHH',
  'ĐẤT NHÀ TAM NÔNG': 'ĐNTN',
  'THÚY GÒ GÒN': 'TGG',
  'HTX BÌNH HÒA': 'HTXBH',
  'THÁI ĐĂK LĂK': 'TAĐL',
  'THỦY ĐĂK LĂK': 'TYĐL',
  'THƯỞNG NHƠN NINH': 'TNN',
  'CƯỜNG AN GIANG': 'CUAG',
  'LONG KHÁNH ĐĂK LĂK': 'LKĐL',
  'ĐỨC PHƯƠNG ĐĂK LĂK': 'ĐPĐL',
  'TÝ THÔNG ĐĂK LĂK': 'TTĐL',
  'MỪNG ĐĂK LĂK': 'MĐL',
  'THUỶ ĐĂK LĂK': 'TYĐL',
  'DẬU ĐĂK LĂK': 'DĐL',
  'THẮM ĐĂK LĂK': 'THĐL',
  'CÔN ĐĂK LĂK': 'CĐL',
  'TUẤN ĐĂK LĂK': 'TUĐL',
  'LONG LƯƠNG ĐĂK LĂK': 'LLĐL',
  'HIỀN ĐĂK LĂK': 'HĐL',
  'KIỀU ĐĂK LĂK': 'KĐL',
  'YẾN ĐĂK LĂK': 'YĐL',
  'HỒNG ĐĂK LĂK': 'HOĐL',
  'PHƯƠNG GIỒNG RIỀNG': 'PGR',
  'TIỀN LAI VUNG': 'TLV',
  'TRUYỀN LAI VUNG': 'TRLV',
  'HOÀNG TÂN NINH': 'HTN',
  'DIỄM GIỒNG RIỀNG': 'DGR',
  'LÂM TÂY NINH': 'LTN',
  'LÀ TÂN KIỀU': 'LTK',
  'ĐĂNG SÓC TRĂNG': 'ĐST',
  'ĐẠT ĐỐC BINH KIỀU': 'ĐĐBK',
  'THẬT BÌNH HIỆP': 'TBH',
  'TÂM TÂY NINH': 'TATN',
  'DÀNH BẮC TRANG': 'DBT',
  'SÁU TẤN ĐỨC HÒA': 'STĐH',
  'HTX LONG GIANG': 'HTXLG',
  'ROS CAMPUCHIA': 'RC',
  'VŨ THẠNH HÓA': 'VTHH',
  'TUỐL CÀ MAU': 'TOCM',
  'NGHĨA MỘC HÓA': 'NMH',
  'SANG THẠNH HÓA': 'SATH',
  'HIỆP TÂN NINH': 'HITN',
  'SƯƠNG TÂN HÒA': 'SUTH',
  'HẢI ĐỒNG THÁP': 'HĐT',
  'THOÀN KIẾN TƯỜNG': 'THKT',
  'TOÀN THẠNH HƯNG': 'TTH',
  'TOÀN CÀ MAU': 'TOANCM',
  'DŨ HÒN ĐẤT': 'DHĐ',
  'ĐẠT HÒN ĐẤT': 'ĐHĐ',
  'VINH MỸ ĐÔNG': 'VMĐ',
  'VŨ THÔNG BÌNH': 'VTB',
  'KHẢI TÂN HỒNG': 'KTH',
  'TUẤN ĐẮK LẮK': 'TUĐL',
  'HẢI HÂN': 'HH',
  'YẾN ĐẮK LẮK': 'YĐL',
  'LUYẾN ĐẮK LẮK': 'LĐL',
  'ĐÔN MỸ PHƯỚC TÂY': 'ĐMPT',
  'ĐIỀN TÂN PHƯỚC': 'ĐTP',
  'ĐOÀN ĐỐC BINH KIỀU': 'ĐĐBK',
  'VẸN MỸ PHƯỚC TÂY': 'VMPT',
  'MAI BẮC NAM': 'MBN',
  'LỢI BẮC NAM': 'LBN',
  'HẠ TÂN PHƯỚC': 'HTP',
  'SÁNG TÂY NINH': 'STN',
  'YẾN TÂY NINH': 'YTN',
  'HẬN TÂY NINH': 'HATN',
  'LOAN KIẾN TƯỜNG': 'LKT',
  'HIỆP CỦ CHI': 'HCC',
};

const UNACCENTED_PREFIX_MAP: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(SUPPLIER_LOT_PREFIX_MAP).map(([name, code]) => [
    removeVietnameseTones(name).toUpperCase(),
    code,
  ])
);

/**
 * Lấy mã viết tắt Nhà Cung Cấp dùng cho Mã Lô (ưu tiên bảng chuẩn từ file Excel, fallback chữ cái đầu).
 */
export function getSupplierLotPrefix(customerName: string | null | undefined): string {
  if (!customerName) return '';
  const normalized = customerName.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!normalized) return '';

  const exact = SUPPLIER_LOT_PREFIX_MAP[normalized];
  if (exact) return exact;

  const asciiKey = removeVietnameseTones(normalized).toUpperCase();
  const unaccentMatch = UNACCENTED_PREFIX_MAP[asciiKey];
  if (unaccentMatch) return unaccentMatch;

  return normalized
    .split(' ')
    .filter(Boolean)
    .map((word) => {
      if (word === 'HTX' || word === 'THT') return word;
      const firstChar = word[0];
      if (firstChar === 'Đ') return 'Đ';
      return removeVietnameseTones(firstChar).toUpperCase().replace(/[^A-Z0-9]/g, '');
    })
    .join('');
}

/**
 * Chuyển ngày DD/MM/YYYY thành DDMMYY để ghép vào Mã Lô (vd: '05/12/2026' -> '051226').
 */
export function formatDateToDdmmyy(ngayCan: string | null | undefined): string {
  if (!ngayCan) return '';
  const m = ngayCan.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return '';
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yy = m[3].slice(-2).padStart(2, '0');
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return '';
  return `${String(dd).padStart(2, '0')}${String(mm).padStart(2, '0')}${yy}`;
}

export interface AssignLotCodesOptions {
  /** Số thứ tự bắt đầu (mặc định 1 -> '01'); có thể nhập số tiếp nối nếu trong file Excel ngày đó đã có sẵn lô trước đó */
  startSeq?: number;
}

/**
 * Tự động đánh Mã Lô cho toàn bộ danh sách theo thứ tự hiện tại từ trên xuống dưới:
 * Mỗi nhóm (Nhà cung cấp + Ngày cân) dòng nào đứng trước nhận STT nhỏ hơn (01, 02, 03...).
 */
export function assignLotCodesByRowOrder<T extends SlipExcelRow>(
  rows: T[],
  options: AssignLotCodesOptions = {}
): T[] {
  const baseOffset = Math.max(1, Math.floor(options.startSeq ?? 1)) - 1;
  const counters = new Map<string, number>();

  return rows.map((row) => {
    const prefix = getSupplierLotPrefix(row.khachHang);
    const ddmmyy = formatDateToDdmmyy(row.ngayCan);

    if (!prefix || !ddmmyy) {
      return row.maLo === '' ? row : { ...row, maLo: '' };
    }

    const groupKey = `${prefix}__${ddmmyy}`;
    const nextNum = (counters.get(groupKey) ?? baseOffset) + 1;
    counters.set(groupKey, nextNum);

    const lotCode = `${prefix}${ddmmyy}${String(nextNum).padStart(2, '0')}`;
    return row.maLo === lotCode ? row : { ...row, maLo: lotCode };
  });
}

/**
 * Di chuyển 1 dòng lên hoặc xuống 1 vị trí.
 */
export function moveRowInList<T>(items: T[], index: number, direction: 'up' | 'down'): T[] {
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || index >= items.length || targetIndex < 0 || targetIndex >= items.length) {
    return items;
  }
  const copy = [...items];
  const [moved] = copy.splice(index, 1);
  copy.splice(targetIndex, 0, moved);
  return copy;
}

/**
 * Chuyển 1 dòng từ vị trí fromIndex sang vị trí toIndex (dùng cho kéo-thả đổi thứ tự).
 */
export function reorderRowInList<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    fromIndex >= items.length ||
    toIndex < 0 ||
    toIndex >= items.length
  ) {
    return items;
  }
  const copy = [...items];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}
