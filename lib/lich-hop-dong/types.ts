export interface LichHopDongRow {
  id: string;
  kcs: string; // KCS chốt hợp đồng
  receivingKcs?: string; // KCS nhận hàng
  supplier: string;
  contractNo: string;
  season: string; // Vụ Hè Thu, Vụ Đông Xuân...
  riceType: string; // LÚA KHÔ OM18, LÚA TƯƠI OM18...
  quantityKg: number;
  pricePerKg: number;
  location: string;
  note: string;
  receiveVehicle: string; // Phương tiện nhận hàng
}

export interface LichHopDongDay {
  date: string; // YYYY-MM-DD
  rows: LichHopDongRow[];
  updatedAt: string;
}
