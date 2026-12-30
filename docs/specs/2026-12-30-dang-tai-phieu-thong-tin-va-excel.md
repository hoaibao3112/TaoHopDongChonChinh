# Spec: Quét Phiếu Thông Tin Tài Xế (AI) & Thiết Kế Lại Xuất Excel Đăng Tài 1 Sheet

**Ngày:** 30/12/2026  
**Phạm vi:** Chức năng Đăng Tài (`components/DangTaiView.tsx`, `lib/dang-tai/ocr.ts`, `lib/dang-tai/export-excel.ts`, `app/api/dang-tai/scan-driver-info/route.ts`, `lib/dang-tai/driverSlipMatcher.ts`, `__tests__/dang-tai.test.ts`).

---

## 1. Mục tiêu

1. **Bổ sung chức năng bỏ ảnh "PHIẾU THÔNG TIN GIAO / NHẬN HÀNG HÓA" để tự động nhận diện và cập nhật thông tin tài xế & đăng tài:**
   - Đọc mẫu phiếu in kèm chữ viết tay gồm: `STT`, `Họ và tên tài xế`, `Số điện thoại`, `Biển số xe`, `Loại hàng hóa`, `Số lượng giao nhận`, `Đơn vị giao nhận`, `Giờ đăng tài (ngày/tháng/năm)`.
   - Hỗ trợ chọn/kéo-thả **nhiều ảnh cùng lúc**, nén ảnh ở trình duyệt để quét AI nhanh và tránh timeout.
   - Tự động đối chiếu biển số xe với danh sách trong ngày:
     - **Nếu xe đã có trong bảng:** tự động cập nhật `Tên tài xế`, `Số điện thoại`, và điền bổ sung các trường còn thiếu (`Nhà cung cấp`, `Loại lúa`, `Số lượng ước tính`, `Giờ đăng tài`, `Đăng tài đêm qua`) mà **không ghi đè** số liệu cân thực tế đã có.
     - **Nếu xe chưa có trong bảng:** tự động chuẩn bị dòng xe mới (`Chờ cân`) với đầy đủ thông tin từ phiếu (kèm gợi ý ghép tay nếu biển số gần giống lệch 1–2 ký tự).
   - Hiển thị **bảng xem trước song song ảnh gốc** để người dùng kiểm tra/chỉnh sửa nhanh trước khi bấm **Xác nhận lưu** (đồng thời tự động cập nhật tài xế mới/SĐT mới vào Danh bạ tài xế).

2. **Làm lại chức năng Xuất Excel Đăng Tài thành 1 Sheet duy nhất (`Bang_Dang_Tai`), giao diện đẹp, dễ nhìn, chuẩn in A4 ngang:**
   - Bỏ sheet `Tong_Quan_Dieu_Phoi` riêng, chỉ xuất **1 Sheet duy nhất** `Bang_Dang_Tai`.
   - **Bao gồm đầy đủ mọi xe đã đăng tài trong ngày**, kể cả xe mới đăng tài **chưa cân** (`cho_can`) lẫn xe đã cân (`da_can`, `sai_stt`).
   - Bố cục gọn đẹp vừa 1 trang ngang A4 (`14 cột` thiết yếu), phân cấp rõ ràng: Banner tiêu đề → 4 thẻ KPI tổng quan → Bảng chi tiết dễ đọc → Dòng Tổng cộng (bao gồm tổng ước tính toàn bộ, tổng thực cân, và tổng sản lượng toàn ngày gồm thực cân + ước tính xe chưa cân) → Ghi chú chân bảng.

---

## 2. Thiết kế Chi Tiết

### 2.1. OCR & Khớp Phiếu Thông Tin Giao / Nhận Hàng Hóa

#### A. Hàm OCR `extractDriverRegistrationSlips` / `extractDriverRegistrationSlip` (`lib/dang-tai/ocr.ts`)
- Input: ảnh `PHIẾU THÔNG TIN GIAO / NHẬN HÀNG HÓA` (có thể chụp ngang/dọc, có chữ viết tay).
- Output `OcrPhieuThongTinXeResult`:
  - `stt?: number` (số viết tay góc trái trên, nếu có)
  - `tenTaiXe?: string` (Họ và tên tài xế)
  - `sdtTaiXe?: string` (Số điện thoại, lọc giữ chữ số 0-9, chuẩn 10 số VN nếu đọc dính dấu chấm/khoảng trắng)
  - `bienSoXe?: string` (chuẩn hóa qua `formatPlateDisplay`, vd `65H 02000` -> `65H-02000`)
  - `loaiHangHoa?: string` (vd `Lúa ST` -> `LÚA ST` hoặc giữ sạch khoảng trắng)
  - `soLuongUocTinhKg?: number` (quy đổi qua `normalizeEstimatedWeight`, vd `19 tấn` -> `19000`)
  - `donViGiaoNhan?: string` (vd `Anh Thông`)
  - `gioDangTai?: string` (chuẩn 24h `HH:mm`, vd `5h00` -> `05:00`)
  - `ngayDangTai?: string` (`DD/MM/YYYY` hoặc `YYYY-MM-DD`, vd `30/12/26` -> `30/12/2026`)
  - `rawText?: string`
- Quy tắc tránh sai tên khách hàng:
  - Khi điền `nhaCungCap` từ `donViGiaoNhan`, ưu tiên kiểm tra `customAliases` trong DB trước; **chỉ chuẩn hóa theo Master nếu khớp chính xác / nhiều từ** (không tự ép chuỗi ngắn 1 từ như `Thông` thành `THỐNG CÀ MAU`, giữ rõ `ANH THÔNG` hoặc cho phép sửa nhanh trong bảng xem trước).

#### B. API Endpoint `POST /api/dang-tai/scan-driver-info`
- Yêu cầu `requireAuthRoles(req, ['admin', 'dangtai'], { checkCsrf: true })` và rate limit `checkRateLimitAsync`.
- Nhận `FormData` gồm `images` (1 hoặc nhiều ảnh) và `date`.
- Chạy Gemini OCR song song (`Promise.all`) qua các key/model dự phòng hiện có.
- Trả về danh sách kết quả cho từng ảnh (`fileName`, `success`, `data`, `previewImage`, `error`).

#### C. Logic ghép & xem trước (`lib/dang-tai/driverSlipMatcher.ts`)
- Hàm `buildDriverSlipPreviewRows(slips, currentItems, sheetDate, options)`:
  - Với mỗi phiếu đọc được:
    - Tìm trong `currentItems` (hoặc các dòng trước đó trong cùng batch) bằng `arePlatesMatching`.
    - Nếu khớp: đánh dấu `action: 'update'`, `targetTruckId`, giữ lại các thông tin cũ để hiển thị đối chiếu (`existingTenTaiXe`, `existingSdtTaiXe`), tự điền `tenTaiXe`, `sdtTaiXe`, và bổ sung nếu xe trên bảng đang thiếu `nhaCungCap`, `loaiLua`, `soLuongUocTinh`, `gioDangTai`.
    - Nếu không khớp: đánh dấu `action: 'add'`, đồng thời tính `suggestedMatches` (khoảng cách biển số `<= 2`) để người dùng chọn ghép vào xe có sẵn nếu biển số trên sổ bị gõ nhầm 1-2 ký tự.
    - Xác định `dangTaiDemQua` nếu ngày trên phiếu nhỏ hơn `sheetDate` 1 ngày.
- Hàm `applyDriverSlipPreviewRows(previewRows, currentItems, sheetDate)`:
  - Trả về `updatedList: XeDangTai[]` và danh sách `driversToSync: { ten: string; sdt: string; bienSo?: string }[]` để đồng bộ lên danh bạ tài xế.
  - Đảm bảo không làm mất dữ liệu cân (`tlHangKg`, `soPhieuCan`, `ngayCan`, `gioCan`, `trangThai`) của các xe đã cân.

#### D. Giao diện UI (`components/DangTaiView.tsx`)
- Thêm nút **`🪪 Quét Phiếu Thông Tin Xe (AI)`** trên thanh công cụ chính (hỗ trợ chọn nhiều ảnh).
- Hỗ trợ **kéo-thả ảnh trực tiếp (Drag & Drop)** vào khung Dropzone gọn hoặc dán ảnh (`Ctrl+V`) khi mở modal quét phiếu thông tin tài xế.
- Modal xem trước chia 2 phần (trên/trái: ảnh phiếu có nút xoay & zoom; dưới/phải: bảng các dòng trích xuất có badge `🔄 Cập nhật xe STT ...` hoặc `➕ Thêm xe mới`, cho phép sửa tay trực tiếp Biển số, Tên tài xế, SĐT, NCC, Loại lúa, Ước tính, Giờ ĐT, hoặc chuyển sang ghép vào xe có sẵn).
- Nút xác nhận: **`✅ Xác Nhận Cập Nhật & Lưu (X xe)`**.

---

### 2.2. Thiết Kế Lại Xuất File Excel (`lib/dang-tai/export-excel.ts`)

- **Chỉ 1 Sheet duy nhất:** `Bang_Dang_Tai` (thiết lập in A4 ngang, `fitToWidth: 1`, `fitToHeight: 0`, đóng băng dòng header bảng).
- **Khối đầu trang (Dòng 1–6):**
  - Dòng 1: `CÔNG TY TNHH XUẤT NHẬP KHẨU CHƠN CHÍNH`
  - Dòng 2: `BẢNG KÊ ĐĂNG TÀI & THEO DÕI CÂN XE LÚA NGÀY DD/MM/YYYY`
  - Dòng 3: Thông tin tổng quan (Mốc 24H, Tổng xe, Đã cân, Chờ cân, Giờ xuất)
  - Dòng 4–5: 4 thẻ KPI cân đối (`Tổng Xe Đăng Tài`, `Tổng Ước Tính`, `Đã Cân Thực Tế`, `Tổng Dự Kiến Toàn Ngày (Thực Tế + Chưa Cân)`).
- **Bảng chi tiết 14 cột (Dòng 7 là Header, bật `autoFilter`):**
  1. `STT`
  2. `Giờ ĐT`
  3. `Biển Số Xe`
  4. `Nhà Cung Cấp`
  5. `Loại Lúa`
  6. `Ước Tính (Kg)`
  7. `Tài Xế`
  8. `Số Điện Thoại`
  9. `Số Phiếu`
  10. `Ngày / Giờ Cân`
  11. `TL Thực Cân (Kg)`
  12. `Sản Lượng (Tấn)` *(hiển thị tấn thực cân nếu đã cân; nếu mới đăng tài chưa cân vẫn hiển thị số tấn ước tính theo định dạng chữ nghiêng xám để cộng vào tổng ngày)*
  13. `Trạng Thái`
  14. `Ghi Chú / Điều Phối` *(gộp hướng điều phối ghe/lò nếu có + ghi chú + cảnh báo STT nếu chưa duyệt)*
- **Dòng Tổng Cộng & Chú Thích:**
  - Tổng số xe, tổng `Ước Tính (Kg)`, tổng `TL Thực Cân (Kg)`, tổng `Sản Lượng (Tấn)` (bao gồm cả xe mới đăng tài chưa cân).
  - Chú thích màu trạng thái và công thức tính tổng sản lượng toàn ngày ở cuối bảng.
- **Trình bày thẩm mỹ:**
  - Font `Segoe UI` đồng nhất, header nền xanh navy đậm `#1E3A8A` chữ trắng đậm, viền mảnh slate `#CBD5E1`, xen kẽ màu dòng dịu mắt:
    - Đã cân: nền xanh mint rất nhạt `#F0FDF4`, số cân xanh ngọc đậm `#047857`.
    - Mới đăng tài / Chờ cân: nền vàng kem rất nhạt `#FFFBEB`, trạng thái `Chờ cân ⏳` màu hổ phách `#B45309`, sản lượng ước tính hiển thị rõ ràng.
    - Lệch STT chưa duyệt: nền hồng nhạt `#FFF1F2`, chữ cảnh báo đỏ `#DC2626`.

---

## 3. Kế hoạch Kiểm thử

- Cập nhật và bổ sung unit tests trong `__tests__/dang-tai.test.ts`:
  - Test `buildDriverSlipPreviewRows` & `applyDriverSlipPreviewRows` (case cập nhật xe đã có giữ nguyên số liệu cân, case thêm xe mới từ ảnh, case chuẩn hóa biển số `65H 02000` -> `65H-02000`, `19 tấn` -> `19000`, `5h00 (30/12/26)`, bảo toàn tên `ANH THÔNG`).
  - Test `buildDangTaiExcelBuffer` chỉ xuất đúng 1 sheet `Bang_Dang_Tai`, bao gồm cả xe đã cân và xe mới đăng tài chưa cân, tổng tấn tính đúng cả ước tính của xe chưa cân, giữ nguyên hiển thị `Đêm qua DD/MM` và thông tin điều phối ghe trong cột ghi chú.
- Chạy `pnpm test` và `pnpm lint` / `tsc --noEmit` để xác minh không có lỗi.
