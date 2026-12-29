# Spec Thiết Kế: Báo Cáo Hợp Đồng Dạng Biểu Đồ Tổng Quan Cho Sếp (`/bao-cao-hop-dong` & `/bao-cao-kcs`)

**Ngày:** 29/12/2026  
**Phạm vi:** Chuyển `ContractVisualBoard.tsx` và `contractVisualImageRenderer.ts` từ bảng chữ nhiều số sang **1 Ảnh Biểu Đồ Tổng Quan (Mẫu A)** để Sếp xem nhanh trong 3–5 giây trên Zalo.

---

## 1. Mục Tiêu

- Ảnh xuất ra phải **ít chữ, ít số rối, trực quan bằng biểu đồ**, gói gọn trong **1 khung ảnh gần vuông (`980 × ~960px`)** để Sếp mở trên Zalo là nắm ngay toàn cảnh không cần cuộn hay đọc bảng chi tiết.
- Vẫn giữ nguyên thanh điều khiển & tự động nạp dữ liệu của `BaoCaoHopDongView.tsx`, kèm ngăn phụ thu gọn trên web nếu nhân viên muốn tra cứu chi tiết từng ngày.

---

## 2. Cấu Trúc 1 Ảnh Biểu Đồ Tổng Quan (Mẫu A)

Từ trên xuống dưới trong 1 khung PNG 2x Retina (`980px` logic):
1. **Header gọn**: Logo `/logo.png`, tên công ty, tiêu đề `KẾ HOẠCH NHẬN LÚA THEO HỢP ĐỒNG`, ngày báo cáo & khoảng ngày nhận, badge `KCS` (nếu có) + tổng số ngày.
2. **3 KPI Tổng Quan + Thanh cảnh báo `HĐ mới` (khi có)**:
   - `Tổng kế hoạch` (kèm tách `Tươi / Khô / Nếp`)
   - `Đã chốt (chắc chắn)` (số tấn + `%`)
   - `Lượng dự kiến` (số tấn + `%`)
3. **Hàng Biểu Đồ Giữa (2 cột song song)**:
   - **Trái — Biểu đồ Donut**: Tỷ lệ `% Đã chốt` (Xanh ngọc) vs `% Dự kiến` (Đỏ hồng), chính giữa hiển thị tổng phần trăm đã chốt, bên cạnh ghi số tấn rõ ràng.
   - **Phải — Biểu đồ Thanh Ngang Theo Giống Lúa**: Mỗi giống là 1 thanh ngang xếp chồng 2 màu (Xanh = Đã chốt, Đỏ = Dự kiến) theo quy mô thực tế, bên phải chỉ hiển thị 1 cặp gọn (`Tổng tấn · %`).
4. **Biểu đồ Cột Theo Ngày (`Nhịp độ nhận lúa theo ngày`)**:
   - Vẽ cột xếp chồng 2 màu cho toàn bộ các ngày trong kỳ (`allDays`), lưới ngang chuẩn theo tấn, chấm cam đánh dấu ngày có `HĐ mới`, hiển thị nhãn số thông minh trên đỉnh các cột cao điểm/mốc chính để không đè chữ.
5. **Hàng Đáy — Thẻ Tóm Tắt Theo Tuần (`allWeeks`)**:
   - Chia theo tuần Thứ 2–Chủ nhật (`30/12–03/01`, `04–10/01`, ...), mỗi thẻ chỉ hiển thị **Khoảng ngày · Tổng tấn · Thanh tỷ lệ & % chốt** (không liệt kê chi tiết giống lúa).
6. **Footer**: 1 dòng chú thích màu ngắn gọn.

---

## 3. Hành Vi Trên Trang Web (`ContractVisualBoard.tsx`)

- Hiển thị đúng giao diện **Biểu đồ Tổng Quan** đồng bộ với ảnh PNG, có tooltip khi rê chuột lên lát Donut, thanh giống lúa và cột ngày.
- Giữ 2 nút xuất ảnh (`Copy Ảnh Gửi Zalo` là nút chính duy nhất, `Tải Ảnh PNG` phụ).
- Bổ sung 1 ngăn thu gọn **`Xem bảng số liệu chi tiết theo ngày`** (mặc định đóng) ở cuối board để nhân viên tra cứu khi cần mà không làm rối giao diện chính và không đưa vào ảnh xuất Zalo.
