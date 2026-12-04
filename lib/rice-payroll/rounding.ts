/**
 * Quy tắc làm tròn số tấn của công ty:
 * - Cân lúa tính bằng kg. 1 tấn = 1000 kg.
 * - Nếu phần dư >= 600 kg (tức >= 0.600 tấn): Làm tròn LÊN 1 tấn.
 * - Nếu phần dư < 600 kg (tức < 0.600 tấn): Làm tròn XUỐNG.
 *
 * Ví dụ:
 * - 30.450 kg -> 30 tấn (dư 450 kg < 600 kg)
 * - 30.599 kg -> 30 tấn (dư 599 kg < 600 kg)
 * - 30.600 kg -> 31 tấn (dư 600 kg >= 600 kg)
 * - 112.670 kg -> 113 tấn (dư 670 kg >= 600 kg)
 */
export function roundRiceTons(weightKg: number): number {
  if (!weightKg || isNaN(weightKg) || weightKg <= 0) {
    return 0;
  }

  // Làm tròn kg tới số nguyên gần nhất trước để loại bỏ sai số dấu phẩy động
  const totalKg = Math.round(weightKg);
  const wholeTons = Math.floor(totalKg / 1000);
  const remainderKg = totalKg % 1000;

  return remainderKg >= 600 ? wholeTons + 1 : wholeTons;
}

