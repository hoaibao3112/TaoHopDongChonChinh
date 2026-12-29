# Spec Thiết Kế Lại `/lich-hop-dong` — Mobile-First & Xuất Ảnh Tự Động

**Ngày:** 29/12/2026  
**Phạm vi:** Trang Lên Lịch Hợp Đồng (`/lich-hop-dong`) — `app/lich-hop-dong/page.tsx`, `components/LichHopDongView.tsx`, module phân tích chat điều phương tiện `lib/lich-hop-dong/chat-vehicle-parser.ts`, bộ vẽ ảnh PNG chuẩn bảng `lib/lich-hop-dong/schedule-image-renderer.ts`.

---

## 1. Mục tiêu

Thiết kế lại hoàn toàn trang `/lich-hop-dong` theo định hướng **thao tác 1 tay cực dễ trên điện thoại khi đang đi ngoài đường**, bỏ toàn bộ các nút/chức năng desktop rườm rà và thay bằng quy trình 3 bước khép kín:

1. **Chọn ngày & Thêm nhanh từ Hợp đồng / Lúa xe / KCS Chốt lúa** (không cần file Excel trung gian, tự động nạp dữ liệu từ file hợp đồng hệ thống `/api/bao-cao-hop-dong/sample`).
2. **Dán / gõ đoạn chat điều phương tiện** (tin nhắn Zalo có `@tag-NNxx` hoặc dòng ngắn kiểu `Út Bắc Hòa: Ghe Trình`) để hệ thống tự động điền phương tiện — **Hướng A**: cập nhật vào dòng đã có trên lịch, hoặc tự tìm đúng Nhà Cung Cấp trong file Hợp đồng để thêm mới vào lịch + gắn phương tiện.
3. **Tự động cắt ra ảnh PNG sắc nét giống 100% mẫu bảng Excel in (`KẾ HOẠCH NHẬN HÀNG ...`)**, hỗ trợ xem trước trực tiếp trên màn hình, **Copy ảnh**, **Gửi / Chia sẻ trực tiếp (Web Share API sang Zalo trên điện thoại)** hoặc **Tải ảnh PNG**, kèm nút `Excel` phụ.

---

## 2. Các thành phần loại bỏ khỏi `/lich-hop-dong`

- Xóa khỏi UI: `Sắp xếp Khô -> Tươi`, `Đọc lịch 8 ngày (.xlsx)`, `Nạp file Hợp Đồng (.xlsx)` thủ công, `Lọc ngày ...`, `Dán ảnh vào bảng (Ctrl+V)`, `Chọn ảnh`, `Thêm đủ 8 KCS`, `Lọc NCC & Tự điền Giá / Địa điểm`, `Thêm NCC ngoài ngày`, bảng ngang 12 cột gây tràn màn hình điện thoại.
- Gộp 2 cột KCS (`KCS CHỐT`, `KCS NHẬN`) thành **1 cột `KCS` duy nhất** (`row.kcs`) đồng bộ với ảnh mẫu và file xuất Excel. Các dòng cũ lưu trong DB nếu có `receivingKcs` mà trống `kcs` sẽ tự gộp sang `kcs` khi hiển thị/lưu.

---

## 3. Kiến trúc Module

### 3.1 `lib/lich-hop-dong/chat-vehicle-parser.ts`
- Hàm chính: `applyVehicleChatToSchedule(chatText, currentRows, contractEntries, targetDate)`
- Định dạng hỗ trợ:
  - Tin nhắn Zalo có mention: `@Đông-NN01 @Trường-NN15 liên hệ KCS Khánh nhận nhóm Sang Thạnh Hóa`
  - Tin nhắn tag phương tiện ngoài: `@Tài-Ghe Trình nhận nhóm Út Bắc Hòa`
  - Câu ngắn trên điện thoại: `Út Bắc Hòa: Ghe Trình`, `Hằng Kiên Giang: Tàu Tới, Ghe Bé 5`, `Xuân Tân Ninh - NN15`, `KCS Đô - Út Bắc Hòa - Ghe Trình`
  - Dạng nhiều dòng theo nhóm:
    ```
    Hằng Kiên Giang:
    1. Tàu Tới
    2. Ghe Bé 5
    ```
    hoặc nhiều dòng `@tag` trước dòng `nhận nhóm ...`.
- Chuẩn hóa phương tiện:
  - `NN01` / `NN 1` -> `NGUYÊN NGUYÊN 01`; `NN15` -> `NGUYÊN NGUYÊN 15`.
  - Đánh số thứ tự từng dòng: `1. TÀU TỚI\n2. GHE BÉ 5`, khử trùng lặp giữ nguyên thứ tự.
- Đối chiếu Nhà Cung Cấp (bỏ dấu tiếng Việt qua `removeVietnameseTones`):
  1. Tìm trong `currentRows` (ưu tiên khớp chính xác không dấu -> khớp chứa đủ từ khóa; nếu trùng NCC ưu tiên dòng chưa có phương tiện).
  2. **Hướng A:** Nếu chưa có trên lịch ngày đang chọn, tìm trong `contractEntries` (ưu tiên hợp đồng có `expectedDate === targetDate`, sau đó toàn bộ HĐ `MỚI` / `ĐANG NHẬN`), chuyển qua `contractEntryToLichRow` + gắn `receiveVehicle` (và `kcs` nếu tin nhắn có ghi rõ KCS) rồi thêm vào lịch.
  3. Trả về danh sách dòng mới + thống kê chi tiết (`updatedCount`, `addedCount`, `matchedDetails`, `unmatchedLines`).

### 3.2 `lib/lich-hop-dong/schedule-image-renderer.ts`
- Vẽ Canvas 2D (Retina `scale = 2`, rộng logic `1290px` -> `2580px` ảnh PNG) theo đúng bố cục ảnh mẫu:
  - Tiêu đề `KẾ HOẠCH NHẬN HÀNG THỨ ...` màu `#00703C`, đậm, Times New Roman / serif.
  - Dòng ngày `NGÀY DD THÁNG MM NĂM YYYY` màu `#C00000`, đậm.
  - Bảng 11 cột viền đen `1px`: `STT | KCS | NHÀ CUNG CẤP | SỐ HĐ | LOẠI LÚA | SỐ LƯỢNG (KG) | GIÁ HẾT PHÍ | THÀNH TIỀN | ĐỊA ĐIỂM | GHI CHÚ | PHƯƠNG TIỆN NHẬN HÀNG`, tiêu đề nền `#00703C` chữ trắng đậm.
  - Ô `SỐ LƯỢNG (KG)` chữ đỏ `#C00000` đậm căn phải; `SỐ HĐ` tách 2 dòng số + vụ; `LOẠI LÚA` tách 2 dòng nhóm + giống lúa; `GHI CHÚ` tách dòng trong ngoặc `(...)` sang màu đỏ `#C00000` đậm; các dòng trống số lượng (`CHỐT LÚA`) để trống ô số/tiền giống ảnh mẫu.
  - Dòng `TỔNG CỘNG` nền vàng `#FFF2CC`, chữ đỏ `#C00000` đậm.
  - Dòng lưu ý đỏ nghiêng đậm `* LƯU Ý: Tất cả các KCS tổng hợp công nợ cần THANH TOÁN GẤP vào NHÓM NHẬN HÀNG trước 9h sáng hằng ngày`.
- Tiện ích xuất ảnh: `renderSchedulePngBlob`, `copySchedulePngToClipboard`, `shareOrDownloadSchedulePng`, `downloadSchedulePng`.

### 3.3 `components/LichHopDongView.tsx` & `app/lich-hop-dong/page.tsx`
- Mobile-first (`min-h-dvh`, `text-base sm:text-sm` trên mọi ô nhập để Safari/Chrome mobile không tự zoom, nút nhỏ có hit-target tối thiểu 48x48px, thẻ dọc gọn gàng trên mobile, thanh hành động dính đáy màn hình trên mobile).
- Nút chính duy nhất nổi bật: `Gửi / Tải Ảnh PNG`; các nút phụ: `Copy Ảnh`, `Lưu`, `Excel`.
- Xem trước ảnh Canvas trực tiếp ngay bên dưới danh sách.
