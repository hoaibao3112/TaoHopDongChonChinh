# Plan: Tab Đối Chiếu Phiếu Kiểm Hàng (Bảng Kê) ↔ File Nhập Lúa Tươi (`/doi-chieu-phieu-lua`)

## Context
Nhân viên nhập liệu nhận nhiều ảnh **Bảng Kê Mua Hàng Kiêm Phiếu Nhập Kho** ("Phiếu kiểm hàng") từ nhiều nhóm KCS / khách hàng khác nhau mỗi ngày và nhập tay vào file `THỊNH_TỔNG SỐ LIỆU NHẬP LÚA TƯƠI 2026.xlsx` (sheet `LUA TUOI (2)`).
Hiện tại `/kiem-tra-phieu-ke` mới kiểm tra phép tính nội bộ cho **1 phiếu** một lần, chưa đọc dòng *Đánh giá thu hồi*, chưa hỗ trợ quét hàng loạt nhiều phiếu của nhiều nhóm, và chưa đối chiếu xem dữ liệu đã được nhập đủ dòng, đủ cột và khớp số liệu sang File Lúa Tươi hay chưa.

## Mục tiêu & Quy tắc nghiệp vụ
1. **Kiểm tra nội bộ từng Bảng Kê (tái sử dụng `auditBangKeData`):**
   - Kiểm tra `Số lượng × Đơn giá` vs `Thành tiền` từng dòng, `Tổng cộng`, `Trừ cọc`, `Trừ tạm ứng`, `Trừ bao`, và `Còn lại` (kể cả trường hợp *Nợ lại công ty / Tạm ứng dư*).
   - **Ngưỡng làm tròn:** Bỏ qua chênh lệch `< 1.000 đ` (làm tròn vài trăm đồng lẻ như `300đ`, `900đ`), báo lỗi đỏ khi lệch `>= 1.000 đ`.
2. **Quét hàng loạt nhiều phiếu của nhiều nhóm khác nhau:**
   - Nhận nhiều ảnh cùng lúc (chọn file / kéo thả hàng loạt / `Ctrl+V` liên tiếp), nén ảnh trước khi gửi AI (`compressImageForOcr`), mở rộng `extractBangKeFromImage` đọc thêm dòng `ĐÁNH GIÁ THU HỒI` và nhận diện chính xác cụm từ `"Nợ lại cty"`.
3. **Đối chiếu 2 chiều với File Lúa Tươi (`LUA TUOI (2)`):**
   - **Phát hiện thiếu dòng / thiếu phiếu:** Phiếu có nhưng Excel chưa nhập; phiếu có 3 xe nhưng Excel thiếu 1 xe; liệt kê các dòng Excel trong cùng ngày cân chưa có Bảng Kê đối chiếu.
   - **Cảnh báo thiếu cột chưa điền:** Kiểm tra nhóm cột nhập từ Bảng Kê & mã quản lý gồm: `A (Số HĐ)`, `B (Ngày cân)`, `C (KCS)`, `D (Khách hàng)`, `E (Phương tiện)`, `F (Loại lúa)`, `G (Mã lô)`, `H (Số lượng)`, `I (Giá)`, `K (Thành tiền)`, `N (Thanh toán)`, `O (Ngân hàng / Nợ lại cty)`, `AK (Mã lau)`, `AL/AM/AN (Đánh giá thu hồi)`, `AO (Địa điểm cân)`. Bỏ qua các dòng công thức trắng sẵn ở cuối file và không cảnh báo thiếu các cột vận chuyển/sấy phía sau (`Q..AJ`, `AV..BB`).
   - **Đối chiếu khớp số liệu trọng tâm:**
     - `SỐ LƯỢNG (H)`: Khớp chính xác từng xe/ghe và tổng phiếu (`lệch > 0 kg` báo lỗi đỏ).
     - `TRỪ CỌC (L)` & `TẠM ỨNG (M)`: Cộng tổng các dòng Excel thuộc cùng nhóm phiếu (hỗ trợ cả kiểu nhập dồn dòng đầu tiên lẫn chia nhiều dòng) để đối chiếu với `Trừ cọc` và `Tạm ứng` trên phiếu; kiểm tra khớp `SỐ HĐ (A)` nếu phiếu có ghi số HĐ trừ cọc.
     - `ĐƠN GIÁ (I)`: Khớp giá phiếu; hỗ trợ trường hợp **1 phương tiện có nhiều mức giá/loại lúa khác nhau** (như `Sà lan Đô 46` gồm `Om18` + `Lúa ngộp`): tự động gom theo phương tiện, tính **đơn giá bình quân gia quyền theo trọng số số lượng** ($\frac{\sum \text{SL}_i \times \text{Giá}_i}{\sum \text{SL}_i}$) để đối chiếu với cột `I` và thành tiền cột `K`, bắt lỗi nếu chia trung bình cộng đơn giản, làm tròn gây lệch `>= 1.000 đ` hoặc gõ nhầm tổng tiền (kèm nút copy nhanh công thức `=ThànhTiền/TổngSL`), đồng thời phân biệt lệch nhẹ nghi cộng phí cò/công đoàn.
     - `THANH TOÁN / CÒN LẠI (N)` & `ĐÁNH GIÁ THU HỒI (AL, AM, AN)` & `LOẠI LÚA (F)`: Kiểm tra khớp công thức và số liệu tương ứng (chấp nhận làm tròn `< 1.000 đ`).
4. **Sửa nhanh OCR & Kiểm tra trực tiếp:**
   - Cho phép sửa trực tiếp số liệu đọc từ ảnh ngay trên giao diện (không cần quét lại AI), tự động kiểm tra lại tức thì.
   - Hiển thị trực diện ngay trên màn hình kết quả 2 bước (Phiếu tính tiền đúng/sai + Đối chiếu 5 chỉ số Số lượng / Thành tiền lúa / Trừ cọc / Tạm ứng / Còn lại vào File Lúa Tươi) và hỗ trợ xuất file Excel báo cáo kiểm tra chi tiết.

## Key Files
- `lib/bang-ke/audit.ts` & `lib/bang-ke/ocr.ts`: Mở rộng đọc `recoveryEvaluation` và nhận diện `"Nợ lại cty"`.
- `lib/rice-audit/bang-ke-reconcile.ts`: Module parse sheet `LUA TUOI (2)`, thuật toán ghép nhóm phiếu ↔ dòng Excel, kiểm tra thiếu cột / sai số liệu, xuất báo cáo Text & Excel.
- `app/api/doi-chieu-phieu-lua/scan/route.ts` & `app/api/doi-chieu-phieu-lua/sample/route.ts`: API quét ảnh có auth, CSRF, rate limit, chuẩn hóa tên NCC từ DB và nạp file mẫu máy chủ.
- `app/doi-chieu-phieu-lua/page.tsx` & `components/BangKeExcelReconcileView.tsx`: Trang mới và giao diện đối chiếu hàng loạt.
- `components/HomeDashboard.tsx`, `components/AppHeader.tsx`, `proxy.ts`: Gắn điều hướng vào nhóm *Kiểm Tra Thông Tin Đầu Vào* và phân quyền route.
- `__tests__/bang-ke-reconcile.test.ts`: Bộ unit test kiểm chứng toàn bộ nghiệp vụ và dữ liệu thực tế.

## Verification
- `node .\node_modules\vitest\vitest.mjs run __tests__/bang-ke-audit.test.ts __tests__/bang-ke-reconcile.test.ts` — Pass 100%.
- `node .\node_modules\typescript\bin\tsc --noEmit` — 0 lỗi TypeScript.
- `node .\node_modules\eslint\bin\eslint.js ...` — Không lỗi lint trên các file mới/sửa.
