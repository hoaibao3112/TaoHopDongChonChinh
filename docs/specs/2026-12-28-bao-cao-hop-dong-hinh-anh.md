# Spec Thiết Kế: Báo Cáo Hợp Đồng Dạng Hình Ảnh Màu Sắc Ngắn Gọn (`/bao-cao-hop-dong` & `/bao-cao-kcs`)

**Ngày:** 28/12/2026  
**Phạm vi:** Trang `/bao-cao-hop-dong` và `/bao-cao-kcs` (dùng chung component `components/BaoCaoHopDongView.tsx`)

---

## 1. Bối Cảnh & Vấn Đề Cần Giải Quyết

Hiện tại trang `/bao-cao-hop-dong` đang xuất báo cáo kế hoạch nhận lúa theo hợp đồng dưới dạng văn bản liệt kê chi tiết từng ngày (ví dụ 29 ngày từ `29/12/2026` đến `26/01/2027` dài ~180 dòng):
- Quá dài để đọc nhanh trên Zalo (điện thoại và máy tính).
- Thiếu tổng quan nhanh ở đầu báo cáo (Tổng tấn toàn kỳ, Đã chốt vs Dự kiến, Cơ cấu theo từng giống lúa).
- Các ngày liên tiếp có kế hoạch giống hệt nhau (ví dụ `13–14/01`, `15–17/01`, `19–26/01`) bị lặp lại nhiều lần.
- Cùng một giống lúa trong ngày bị tách thành 2 dòng khi có cả phần đã chốt và phần dự kiến (ví dụ `Lúa tươi ST24 VT: 100.000 kg` và `Lúa tươi ST24 VT: 100.000 kg (dự kiến)`).

**Mục tiêu mới (đã thống nhất):**
- Chuyển giao diện kết quả chính trên `/bao-cao-hop-dong` từ **văn bản dài** sang **Hình Ảnh Màu Sắc Ngắn Gọn (đơn vị Tấn)** kiểu **Bảng Thẻ Ngang gọn trên điện thoại**.
- Tự động gộp các giống lúa trùng nhau trong ngày và gộp các ngày liên tiếp có kế hoạch giống hệt nhau.
- Hỗ trợ nạp dữ liệu từ **2 nguồn**: (1) File Excel hợp đồng như hiện tại (giữ nguyên toàn bộ bộ lọc ngày, KCS, cấn trừ ngày trước, bảng điều chỉnh nhận sớm), và (2) Dán văn bản báo cáo cũ vào khung phụ để chuyển ngược thành ảnh ngắn gọn.
- Vẫn giữ nút phụ gọn nhẹ để xem/copy văn bản thuần khi cần.

---

## 2. Các Hướng Tiếp Cận Đã Cân Nhắc

1. **Hướng A (Được chọn): Tạo Data Model chuẩn hóa + Pure Canvas 2D Renderer (2x Retina PNG) + React Board đồng bộ**
   - Tạo `lib/clipboard/contractVisualReport.ts` (chuẩn hóa dữ liệu từ Excel hoặc từ văn bản dán, gộp giống lúa trong ngày, gộp ngày liên tiếp giống nhau, tính KPI & cơ cấu giống lúa).
   - Tạo `lib/clipboard/contractVisualImageRenderer.ts` vẽ thẳng ra Canvas 2D (tương tự `lib/purchase-plan/calendar-image-renderer.ts` đang chạy ổn định), kèm logo `/logo.png` và xuất PNG sắc nét.
   - Tạo `components/ContractVisualBoard.tsx` hiển thị bản xem trước HTML/Tailwind giống bố cục ảnh xuất ra, có nút `Copy Ảnh Báo Cáo` và `Tải Ảnh PNG`.
   - *Ưu điểm:* Không lỗi màu CSS Tailwind v4 (`oklch`/`lab`), không lệ thuộc kích thước màn hình trình duyệt khi chụp ảnh, không cần cài thêm thư viện ngoài, độ nét 2x ổn định khi gửi Zalo Mobile/PC.
   - *Đánh đổi:* Cần giữ phần bố cục Canvas và React đồng bộ khi sửa giao diện.

2. **Hướng B: Chụp DOM bằng thư viện ngoài (`html-to-image` / `html2canvas`)**
   - *Nhược điểm:* Tailwind CSS v4 sinh biến màu `oklch(...)` dễ gây lỗi render hoặc mất màu trên `html2canvas`, dễ bị cắt mép với báo cáo nhiều dòng, phát sinh dependency ngoài. → **Loại.**

3. **Hướng C: Giữ nguyên `copyStyledLinesAsImage` kiểu dòng văn bản thuần**
   - *Nhược điểm:* Không có thẻ KPI, không có badge màu phân biệt giống lúa/trạng thái, không có bảng thẻ ngang trực quan. → **Loại.**

---

## 3. Thiết Kế Chi Tiết

### 3.1. Mô Hình Dữ Liệu & Quy Tắc Rút Gọn (`lib/clipboard/contractVisualReport.ts`)

#### Cấu trúc dữ liệu chuẩn `VisualContractReport`
- **Thông tin đầu trang (`header`):**
  - `reportDateDisplay`: ngày báo cáo (`DD/MM/YYYY`), ví dụ `28/12/2026`.
  - `fromDateDisplay` / `toDateDisplay`: khoảng ngày kế hoạch (`29/12/2026` → `26/01/2027`).
  - `changeSummary`: tóm tắt thay đổi do HĐ mới nếu có, ví dụ `Thay đổi 03–11/01 & 15–26/01 (HĐ mới 27/12)`.
  - `kcsLabel`: tên KCS nếu đang lọc riêng trong `/bao-cao-kcs`.
- **Tổng quan toàn kỳ (`totals`):**
  - `totalDays`: số ngày kế hoạch gốc (vd `29`).
  - `compressedRowCount`: số dòng sau khi gộp (vd `19`).
  - `totalKg`, `confirmedKg`, `projectedKg` (hiển thị chính theo **Tấn**, làm tròn nguyên tấn: `16.171 T`, `12.521 T`, `3.650 T`; phần trăm đã chốt / dự kiến).
- **Cơ cấu theo giống lúa (`varietySummaries`):**
  - Gom toàn kỳ theo `(riceName, form)` hoặc tên hiển thị gọn (ví dụ `ĐT8`, `OM18`, `ST24 VT`, `ST25`, `ST24`, `Nàng Hoa`, `Nếp...`; tách rõ nếu có cả `Lúa khô` và `Lúa tươi` hoặc gắn tag `Khô` / `Tươi` / `LÚA NHÀ`).
  - Mỗi giống lưu `totalKg`, `confirmedKg`, `projectedKg`, `hasHomePaddy`, sắp xếp theo sản lượng giảm dần.
- **Các dòng hiển thị rút gọn (`rows: VisualContractRow[]`):**
  1. **Gộp giống lúa trùng trong cùng 1 ngày:**
     - Nếu cùng một ngày có `Lúa tươi ST24 VT: 100.000 kg` (chốt) và `Lúa tươi ST24 VT: 100.000 kg (dự kiến)` (cùng `isHomePaddy`), gộp thành **1 thẻ duy nhất**:
       - Tên hiển thị gọn: `ST24 VT` (hoặc `Khô OM18` nếu trong kỳ có cả lúa khô & lúa tươi cùng giống; mặc định ưu tiên rút gọn chữ `"Lúa tươi "` nếu toàn bộ là lúa tươi để tiết kiệm chỗ, và ghi rõ nhãn `Tươi` / `Khô` khi có cả hai hoặc ở dòng chi tiết).
       - Số lượng: `200T` kèm ghi chú phụ `100T dk` nếu `0 < projectedKg < totalKg`; hoặc tô phong cách dự kiến nếu 100% là dự kiến.
  2. **Gộp các ngày liên tiếp giống hệt nhau (tùy chọn bật mặc định):**
     - Hai ngày liền kề (`diffDays === 1`) được gộp vào cùng 1 `VisualContractRow` nếu khớp toàn bộ:
       - Cùng danh sách giống lúa đã gộp (`label`, `totalKg`, `confirmedKg`, `projectedKg`, `isHomePaddy`).
       - Cùng `status` (`confirmed` | `projected` | `mixed`).
       - Cùng trạng thái `isNewContractChanged` (để đánh dấu `HĐ mới` luôn chính xác).
     - Khi gộp `k >= 2` ngày:
       - Cột Ngày: `15–17/01` + badge `3 ngày` (hoặc `19–26/01 · 8 ngày`; nếu vắt qua 2 tháng thì ghi `30/12–02/01`).
       - Cột Tổng: `500 T/ng` + dòng phụ `Tổng 1.500 T` (hoặc `200 T/ng · Tổng 1.600 T`).
       - Khi không gộp (`k === 1`): `29/12` + `Thứ 3` + `940 T`.
- **Bộ chuyển đổi 2 nguồn dữ liệu:**
  - `buildVisualContractReportFromExcel(report: GeneratedContractExcelReport, options)`: chuyển trực tiếp từ kết quả đọc Excel của `contractExcelToReport.ts`.
  - `buildVisualContractReportFromText(rawText: string)`: parser chịu lỗi đọc được văn bản báo cáo chuẩn (kể cả kiểu nhập thiếu khoảng trắng, gộp/không gộp dòng, `(dự kiến)`, `( LÚA NHÀ )`, `(trong đó 170 tấn lượng đã chốt)`, tách dải ngày thay đổi từ câu mở đầu) để biến bất kỳ đoạn báo cáo chữ dài nào thành cùng một `VisualContractReport`.

### 3.2. Thiết Kế Ảnh Màu Sắc & Bảng Màu Ngữ Nghĩa (`contractVisualImageRenderer.ts` & `ContractVisualBoard.tsx`)

- **Kích thước ảnh PNG xuất Zalo:**
  - Chiều rộng logic `960px` (vẽ 2x Retina = `1920px` vật lý) — tỉ lệ dọc tối ưu xem trực tiếp trên **Zalo điện thoại không cần zoom ngang** và sắc nét trên **Zalo PC**.
- **Bảng màu rõ nghĩa (nền sáng sạch, độ tương phản cao, tránh gradient rối mắt):**
  - **Trạng thái chốt / dự kiến:**
    - `Đã chốt`: Xanh ngọc/lá (`#ecfdf5` nền, `#059669` chữ đậm, `#a7f3d0` viền).
    - `Hỗn hợp (Có phần DK)`: Hổ phách (`#fffbeb` nền, `#b45309` chữ đậm, `#fde68a` viền).
    - `Dự kiến`: Đỏ hồng nhạt (`#fff1f2` nền, `#be123c` chữ đậm, `#fecdd3` viền).
  - **Badge giống lúa (tạo màu nhận diện nhất quán, chữ đậm trên nền pastel rõ ràng):**
    - `ĐT8`: Xanh dương dịu (`#eff6ff` / `#1d4ed8`).
    - `OM18`: Xanh ngọc (`#f0fdfa` / `#0f766e`).
    - `ST24`: Tím nhạt (`#f5f3ff` / `#6d28d9`).
    - `ST24 VT`: Chàm/Sky (`#f0f9ff` / `#0369a1`).
    - `ST25`: Xanh lá (`#f0fdf4` / `#15803d`).
    - `NÀNG HOA`: Cam ấm (`#fff7ed` / `#c2410c`).
    - `NẾP`: Vàng nghệ (`#fefce8` / `#a16207`).
    - `LÚA KHÔ` (khi phân biệt với tươi): viền/tag nhỏ `KHÔ` màu hổ phách.
    - **Phần có dự kiến trên badge giống lúa:** gắn nhãn nhỏ màu đỏ `100T dk` (nếu một phần) hoặc viền đỏ nét đứt + dấu `*` / `dk` (nếu toàn bộ giống đó là dự kiến).
    - **`LÚA NHÀ`:** gắn tag nhỏ `NHÀ` nền vàng/đỏ nổi bật bên cạnh số tấn.
- **Bố cục từ trên xuống dưới trên ảnh & giao diện xem trước:**
  1. **Header khối trên:** Logo `/logo.png` + `CÔNG TY TNHH XNK CHƠN CHÍNH` + tiêu đề `KẾ HOẠCH NHẬN LÚA THEO HỢP ĐỒNG` + ngày báo cáo (`Báo cáo ngày 28/12/2026`) + dải ngày (`29/12/2026 → 26/01/2027`). Nếu có thay đổi từ HĐ mới, hiện 1 thanh cảnh báo gọn: `🔔 Thay đổi 03–11/01 & 15–26/01 (HĐ ký mới 27/12/2026)`.
  2. **3 Thẻ KPI Tổng:**
     - `Tổng kế hoạch`: `16.171 tấn` (`29 ngày · 19 dòng`)
     - `Đã chốt`: `12.521 tấn` (`77%`)
     - `Dự kiến`: `3.650 tấn` (`23%`)
  3. **Thanh Cơ Cấu Theo Giống Lúa:** Liệt kê gọn các giống toàn kỳ dạng thẻ nhỏ (vd `ĐT8: 4.900T`, `OM18: 3.980T (1.250T dk)`, `ST25: 3.300T`, `ST24 VT: 2.751T (2.400T dk)`, `ST24: 740T`, `Nàng Hoa: 500T`).
  4. **Bảng Thẻ Ngang Rút Gọn (4 cột):**
     - Cột 1: `Ngày` (vd `29/12 · T3` hoặc `19–26/01 · 8 ngày`, kèm chấm/tag `HĐ mới` nếu nằm trong ngày phát sinh).
     - Cột 2: `Tổng (Tấn)` (số tấn đậm tabular; nếu gộp nhiều ngày ghi `200T/ng` + `Tổng 1.600T`).
     - Cột 3: `Chi tiết giống lúa` (các pill màu nằm ngang tự xuống dòng gọn).
     - Cột 4: `Trạng thái` (`Đã chốt` / `Có phần DK` / `Dự kiến`).
  5. **Chân ảnh (Footer):** Chú thích ngắn 1 dòng (`dk = lượng dự kiến · Các giống còn lại đã chốt · Đơn vị: Tấn`).

### 3.3. Thay Đổi Trên Trang `/bao-cao-hop-dong` (`BaoCaoHopDongView.tsx`)

1. **Giữ nguyên khối Nạp File Excel & Bộ Lọc Nghiệp Vụ ở trên:**
   - Nạp file Excel `.xlsx` / Dùng file mẫu hệ thống, kéo thả file.
   - `Ngày ghi trên báo cáo`, `Kế hoạch nhận từ ngày`, `Kiểm tra HĐ ký mới ngày`, preset `Lùi 1 ngày` / `Hôm nay`, `Chỉ lấy HĐ ký đến ngày`, `Tự cấn trừ lượng nhận dư ngày trước`, `kcsFilter` (khi `kcsMode`), bảng `Điều chỉnh nhanh hợp đồng nhận sớm / bỏ dòng`, chi tiết `(dự kiến)`.
2. **Thay thế khối 2 cột văn bản cũ bằng Khối Ảnh Báo Cáo Ngắn Gọn (`ContractVisualBoard`):**
   - Nút chính nổi bật nhất: **`📸 Copy Ảnh Báo Cáo (Gửi Zalo)`** (sao chép PNG vào clipboard để Ctrl+V thẳng vào Zalo).
   - Nút phụ: **`💾 Tải Ảnh PNG`**, và nút bật/tắt **`Gộp ngày giống nhau`** (mặc định BẬT).
   - Khi mới vào trang chưa có dữ liệu Excel: hiện khung trống hướng dẫn 2 nút nhanh (`Nạp File Mẫu Hệ Thống`, `Nạp File Excel (.xlsx)`) hoặc mở khung dán văn bản.
3. **Khung phụ thu gọn (Accordion/Drawer bên dưới):**
   - Tiêu đề: **`📝 Dán văn bản báo cáo dài để tạo ảnh / Xem lại chữ thuần`** (mặc định đóng gọn).
   - Bên trong có ô `textarea` để người dùng dán đoạn báo cáo văn bản dài (như mẫu 29 ngày) → bấm **`🎨 Tạo Ảnh Từ Văn Bản Này`** (hoặc tự cập nhật trực tiếp lên Bảng Ảnh phía trên), kèm 1 nút phụ `Copy chữ thuần` nếu tình huống đặc biệt cần chữ.
   - Toàn bộ phần chữ thô rườm rà không còn chiếm giao diện chính.

---

## 4. Danh Sách File Dự Kiến Tạo Mới / Cập Nhật

1. **Tạo mới:** `lib/clipboard/contractVisualReport.ts` — Model dữ liệu rút gọn, logic gộp giống trong ngày, gộp ngày liên tiếp, parser từ Excel & từ text.
2. **Tạo mới:** `lib/clipboard/contractVisualImageRenderer.ts` — Hàm vẽ PNG 2x Retina trên Canvas + copy PNG vào clipboard.
3. **Tạo mới:** `components/ContractVisualBoard.tsx` — Khung hiển thị Bảng Thẻ Màu Rút Gọn tương tác và các nút thao tác ảnh.
4. **Cập nhật:** `components/BaoCaoHopDongView.tsx` — Chuyển giao diện chính sang `ContractVisualBoard`, đưa ô dán/xem văn bản vào mục phụ thu gọn, giữ nguyên toàn bộ tính năng Excel & KCS.
5. **Tạo mới:** `__tests__/contract-visual-report.test.ts` — Unit test đầy đủ cho:
   - Parse chuẩn bộ dữ liệu 29 ngày (`29/12/2026` → `26/01/2027`, tổng `16.171 T`, chốt `12.521 T`, dự kiến `3.650 T`).
   - Gộp giống trùng trong ngày (`ST24 VT 100T + 100T dk`, `OM18 260T + 490T dk`).
   - Gộp các ngày liên tiếp giống nhau (`13–14/01`, `15–17/01`, `19–26/01`) và không gộp nhầm khi trạng thái `HĐ mới` khác nhau.
   - Chuyển đổi trực tiếp từ `GeneratedContractExcelReport` (gồm cả `LÚA NHÀ` và `Lúa khô` / `Lúa tươi`).
   - Các test cũ (`contract-plan-report.test.ts`, `contract-excel-report.test.ts`) vẫn pass 100% không bị phá vỡ.

---

## 5. Rủi Ro & Biên An Toàn

- **Không phá luồng cũ ngầm:** Giữ nguyên `lib/clipboard/contractExcelToReport.ts` và `lib/clipboard/contractPlanReport.ts` để các test hiện tại và phần parse Excel/tổng hợp dữ liệu tiếp tục ổn định 100%.
- **Tương thích `/bao-cao-kcs`:** `BaoCaoHopDongView` khi truyền `kcsMode` sẽ hiển thị thêm nhãn KCS trên đầu ảnh báo cáo.
- **Trình duyệt chặn Clipboard PNG (Safari cũ hoặc HTTP thường):** Có fallback thông báo rõ và luôn đi kèm nút **`💾 Tải Ảnh PNG`** để lưu file ảnh về gửi Zalo ngay lập tức.
- **Hiển thị nhiều giống lúa trên 1 ngày:** Canvas tự tính toán chiều cao từng dòng dựa theo số lượng pill giống lúa sau khi wrap dòng, đảm bảo không bao giờ bị tràn hoặc đè chữ.
