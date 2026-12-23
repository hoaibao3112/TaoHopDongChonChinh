# Plan: Trang Báo Cáo Xuất Trấu Ngày HTML (`/bao-cao-xuat-trau`) & Đồng Bộ Báo Cáo Xuất Trấu

## Context
Mỗi ngày sau khi nhập liệu các chuyến xuất trấu vào file Excel công ty (`01. FILE BAO CAO TRAU.xlsx`, sheet `"Xuat Trấu Cty"`), người dùng cần một trang web riêng trong hệ thống nội bộ để nạp file `.xlsx` vừa nhập và tổng hợp tự động báo cáo xuất trấu cho **ngày hôm trước** (mặc định lùi 1 ngày so với hôm nay, có thể chọn bất kỳ ngày nào trong file) với **giao diện HTML & màu chữ giống mẫu Zalo PC** như ảnh chụp ngày `22/12/2026`.

Hiện tại hệ thống mới chỉ có luồng 3 bước nhập phiếu `/xuat-trau` ([NhapTrauView.tsx](file:///d:/TaoHopDongChonChinh/components/NhapTrauView.tsx)) kèm `generateDailyReports` ([reportGenerator.ts](file:///d:/TaoHopDongChonChinh/lib/nhap-trau/reportGenerator.ts#L205-L401)) và `formatNhapTrauZaloHtml` ([zaloReportHtml.ts](file:///d:/TaoHopDongChonChinh/lib/clipboard/zaloReportHtml.ts#L217-L295)), nhưng đang gặp 5 sai lệch so với mẫu chuẩn:
1. Chỉ nhận diện `XNK` khi cột `Đội Xuất` chứa chữ `"XNK"`, bỏ sót `HẠNH` và `GIANG` (các tên đội XNK thực tế trong `01. FILE BAO CAO TRAU.xlsx`).
2. Nhóm các chuyến `CHƠN CHÍNH` (`CƠ SỞ 1/2`) thành `Chơn Chính` thay vì gom theo tên phương tiện (`Ông 5`), hiển thị `Chị 7 (CTC)` thay vì `Chị 7`, và chèn thêm các dòng con `+ Xe ...` không có trong mẫu.
3. Thiếu phân tách `XNK` / `NSX` và hậu tố `_XNK` / `_NSX` ở mục `2_Xuất ghe:` (đang in `2_ Xuất ghe:` có dấu cách thừa).
4. Màu sắc HTML ở `formatNhapTrauZaloHtml` chưa khớp mẫu ảnh Zalo (dòng tiêu đề phải đỏ toàn dòng; `Tổng lượng:` / `Xuất HĐ:` / `Xuất Cơ sở:` nhãn đỏ đậm + số kg xanh lá đậm; `* Trong đó:` in nghiêng gạch chân; các mục con thụt đầu dòng).
5. Chưa có trang độc lập kiểu nạp file 1 bước như `/bao-cao-nhap-ngay` ([BaoCaoNhapNgayView.tsx](file:///d:/TaoHopDongChonChinh/components/BaoCaoNhapNgayView.tsx)).

---

## Approach (Tracer Bullet & Kiến Trúc)

Dùng mô hình **1 nguồn sự thật dùng chung (`Single Source of Truth`)** giữa trang mới `/bao-cao-xuat-trau` và tab `/xuat-trau` hiện tại, không thêm dependency ngoài:

1. **Core Engine & HTML Builder (`lib/nhap-trau/dailyExportReport.ts` — module thuần dùng chung):**
   - **Đọc nhanh 1 sheet trên client/server:** Dùng thư viện `xlsx` đã cài sẵn (`XLSX.read(buffer, { type: 'array', sheets: ['Xuat Trấu Cty'], cellDates: true, cellFormula: false, cellHTML: false, cellText: false })`) kèm giới hạn vùng cột đọc `A..L` (tránh đọc vùng cột trống đến `KK` trong `A1:KK3704`, đã đo tốc độ đọc thực tế `~366ms` trên `01. FILE BAO CAO TRAU.xlsx`) để trích xuất mảng `HuskShipmentRow[]` nằm phía trên hộp báo cáo cuối bảng (`findSummaryBoxStartRow`).
   - **Tổng hợp báo cáo theo ngày (`buildDailyHuskExportReport(rows, targetDate)`):**
     - **Mặc định ngày:** Lùi 1 ngày theo giờ Việt Nam (`getYesterdayDateStr` từ [daily-intake-report.ts](file:///d:/TaoHopDongChonChinh/lib/rice-payroll/daily-intake-report.ts#L74-L82)), kèm danh sách ngày có dữ liệu trong file (sắp mới → cũ) để chọn nhanh.
     - **Phân loại Ghi chú (Cột `I`) & Khách hàng (Cột `H`):**
       - `Cơ sở`: Cột `I` khớp `/cơ\s*sở|cở\s*sở|cơ\s*cở|cs\s*[12]/i` **HOẶC** cột `H` chứa `CHƠN CHÍNH` → cộng vào `Xuất Cơ sở`; ở mục `* Trong đó:` gom nhóm theo **tên phương tiện** đã chuẩn hóa (vd: `ÔNG 5` → `Ông 5`).
       - `Ngoài HĐ / Bán lẻ`: Cột `I` khớp `/ngoài\s*hđ|bán\s*lẻ/i` → cộng vào `outsideContractKg`; **chỉ khi `outsideContractKg > 0`** mới chèn thêm dòng `Xuất Ngoài HĐ: ... kg` ngay dưới `Xuất Cơ sở:` (không phá bố cục 3 dòng chuẩn khi ngày đó bằng `0`).
       - `Xuất HĐ`: Toàn bộ các chuyến còn lại (gồm `HĐ`, `HĐ (...)`, `Trừ cho HĐ kế tiếp`, v.v.) → cộng vào `Xuất HĐ`. Đảm bảo bất biến `Xuất HĐ + Xuất Cơ sở + Xuất Ngoài HĐ === Tổng lượng`.
     - **Phân loại Đội Xuất (Cột `B` → `XNK` / `NSX`):**
       - `NSX`: Khớp `/nsx|đội\s*đức|đội\s*quý|\bđức\b|\bquý\b/i` (vd: `ĐỘI ĐỨC (NSX)`, `ĐỘI QUÝ (NSX)`, `ĐỘI ĐỨC`, `ĐỘI QUÝ`).
       - `XNK`: Khớp `/xnk|hạnh|hanh|giang|đtm|ccđtm/i` (vd: `HẠNH`, `GIANG`).
       - Fallback nếu gặp tên đội lạ chưa từng có trong Excel: gán vào `XNK` đồng thời gắn cảnh báo hiển thị trên UI để người dùng kiểm tra lại.
     - **Quy tắc hiển thị `1_Xuất xe` & `2_Xuất ghe`:**
       - `1_Xuất xe`: Nếu `xeKg > 0`, hiển thị `1_Xuất xe: {kg} kg ({pad2(xeCount)} xe)`; phía dưới thụt 4 khoảng trắng: `+ XNK: {kg} kg ({pad2(n)} xe)` (nếu `>0`), `+ NSX: {kg} kg ({pad2(n)} xe)` (nếu `>0`). Nếu `xeKg === 0`, hiển thị `1_Xuất xe: Không xuất`.
       - `2_Xuất ghe`:
         - Nếu `gheKg === 0`: `2_Xuất ghe: Không xuất`.
         - Nếu chỉ có XNK (`gheNsxCount === 0`): `2_Xuất ghe: {kg} kg ({pad2(gheCount)} ghe)_XNK`.
         - Nếu chỉ có NSX (`gheXnkCount === 0`): `2_Xuất ghe: {kg} kg ({pad2(gheCount)} ghe)_NSX`.
         - Nếu có **cả XNK và NSX** (như ngày `16/12/2026`, `20/12/2026`): `2_Xuất ghe: {kg} kg ({pad2(gheCount)} ghe)` kèm 2 dòng thụt lề phía dưới `+ XNK: ...` và `+ NSX: ...`.
     - **Quy tắc `* Trong đó:`:**
       - Giữ nguyên **thứ tự xuất hiện đầu tiên** trong sổ tổng `Xuat Trấu Cty` (khớp đúng 1..7 ở mẫu `22/12/2026`).
       - Chuẩn hóa tên hiển thị qua bảng map gọn (`CHỊ 7 (CTC)` → `Chị 7`, `TRANG BẾN TRE` → `Trang Bến Tre`, `CÔ LIỄU ` → `Cô Liễu`, `TRÂM ANH` → `Trâm Anh`, `PHAN TIẾN` → `Phan Tiến`, `NAM HH ` → `Nam HH`, `CHỊ BÉ BA (TTM)` → `Chị Bé Ba`, `ĐƯỢC PHƯỜNG` → `Được Phường`, `ĐĂNG THÀNH PHÁT` → `Đăng Thành Phát`, `GIANG THANH BÌNH` → `Giang Thanh Bình`, `HOÀNG ANH DUY` → `Hoàng Anh Duy`, `TOÀN VINH` → `Toàn Vinh`...).
       - Không in danh sách biển số con dưới từng khách; chỉ in `{idx}_{Tên}: {kg} kg ({đếm xe/ghe})`, thụt 4 khoảng trắng ở đầu dòng.
   - **Sinh `StyledLine[]` + `html` + `standaloneHtml` + `plainText` (tái sử dụng [richZaloCopy.ts](file:///d:/TaoHopDongChonChinh/lib/clipboard/richZaloCopy.ts#L8-L77)):**
     - Dòng 1 (`Dạ em gửi báo cáo xuất trấu ngày DD/MM/YYYY`): `color: 'red'` (`#db342e`), regular.
     - Dòng 2–4 (`Tổng lượng:`, `Xuất HĐ:`, `Xuất Cơ sở:` — và `Xuất Ngoài HĐ:` nếu `>0`): nhãn `color: 'red', bold: true`, dấu cách + giá trị `{kg} kg` `color: 'green', bold: true` (`#15a85f`) — trường hợp `Không xuất` giữ `color: 'green', bold: true` (hoặc đỏ/xám nhẹ dễ phân biệt, thống nhất màu xanh đậm cho phần giá trị).
     - `1_Xuất xe: ...` & `2_Xuất ghe: ...`: `color: 'dark', bold: true` (`#0f172a`).
     - Các dòng thụt lề (`    + XNK: ...`, `    + NSX: ...`, `    1_Trang Bến Tre: ...`): `color: 'default'` (`#1e293b`), regular, giữ nguyên 4 khoảng trắng đầu dòng (được `renderSegmentToHtml` chuyển thành `&nbsp;` khi copy HTML và giữ khoảng trắng căn lề khi vẽ Canvas PNG).
     - `* Trong đó:`: `color: 'dark', italic: true, underline: true`.
     - **Export `.html` độc lập:** Hàm `buildStandaloneHuskReportHtml(styledLines, dateDisplay)` bọc nội dung bằng thẻ `<!DOCTYPE html><html lang="vi">` với thẻ card bong bóng Zalo bo góc, responsive, sẵn nút in / mở trực tiếp bằng trình duyệt mà không cần internet.

2. **Đồng bộ sang `reportGenerator.ts` & `zaloReportHtml.ts` (Cho `/xuat-trau`):**
   - Trong [reportGenerator.ts](file:///d:/TaoHopDongChonChinh/lib/nhap-trau/reportGenerator.ts#L205-L401): gọi chung helper tổng hợp từ `dailyExportReport.ts` (hỗ trợ cả `dailyItems` đọc từ `ExcelJS.Worksheet` và `pendingEntries`), giữ nguyên hoàn toàn Phần 2 (`contractBalanceText` đọc sheet `Tổng HĐ` ở `#L402-L545`) và `updateExcelReportTextBoxes` (`#L546-L576`).
   - Trong [zaloReportHtml.ts](file:///d:/TaoHopDongChonChinh/lib/clipboard/zaloReportHtml.ts#L217-L295): cập nhật phần **Đoạn 1** trong `formatNhapTrauZaloHtml` dùng đúng rule màu theo ảnh mẫu (Line 1 đỏ; `Tổng lượng:`/`Xuất HĐ:`/`Xuất Cơ sở:` nhãn đỏ đậm + số xanh đậm; `1_Xuất xe:`/`2_Xuất ghe:` đen đậm; `* Trong đó:` đen nghiêng gạch chân), đồng thời **giữ nguyên** rule **Đoạn 2** (`báo cáo hợp đồng & xuất trấu`, `Ngày ...`, `Tổng tồn:`, `=> (ngày hết HĐ ...)`, `* Xe ...`) để không phá UI Hợp Đồng ở `/xuat-trau`.

3. **Giao diện & API trang mới `/bao-cao-xuat-trau`:**
   - **API `GET /api/bao-cao-xuat-trau/sample`** (`app/api/bao-cao-xuat-trau/sample/route.ts`): theo đúng pattern của [app/api/bao-cao-hop-dong/sample/route.ts](file:///d:/TaoHopDongChonChinh/app/api/bao-cao-hop-dong/sample/route.ts), đọc file `01. FILE BAO CAO TRAU.xlsx` từ `process.cwd()` (nếu có trên máy chủ) sau khi kiểm tra role hợp lệ (`admin`, `husk`, `payroll`, `baocao`, `chingoc`, `dangtai`). Trả HTTP 404 rõ ràng nếu chạy trên môi trường không đính kèm file mẫu (để UI hướng dẫn kéo-thả file).
   - **Trang `/bao-cao-xuat-trau`** (`app/bao-cao-xuat-trau/page.tsx`): kiểm tra `isServerComponentAuthenticated()`, bọc `<AppHeader />` và `<BaoCaoXuatTrauView />`.
   - **UI `BaoCaoXuatTrauView.tsx`:**
     - Banner đầu trang + vùng **Kéo-thả / Chọn file Excel `.xlsx`** (hoặc bấm **Nạp File Hệ Thống**), tự lưu các dòng đã phân tích (`HuskShipmentRow[]`) + tên file + thời gian nạp vào `localStorage` (`bao_cao_xuat_trau_rows_v1`) để lần mở lại vẫn hiển thị ngay, nhưng luôn ưu tiên nạp file mới mỗi sáng.
     - Thanh chọn **Ngày báo cáo**: ô nhập/chọn `DD/MM/YYYY`, dropdown chọn nhanh các ngày có sẵn trong file, nút `⏪ Lùi 1 ngày (Hôm qua)` (mặc định khi mới mở trang là ngày hôm qua, hoặc tự nhắc nếu ngày hôm qua chưa có chuyến và gợi ý ngày gần nhất có dữ liệu).
     - **3 Thẻ KPI tóm tắt nhanh** (`Tổng lượng`, `Xuất HĐ`, `Xuất Cơ sở` + badge Xe/Ghe/Ngoài HĐ nếu có).
     - **Khung Giao Diện Báo Cáo HTML (giống bong bóng Zalo trong ảnh mẫu)** hiển thị trực tiếp bằng `renderStyledLinesToHtml(report.styledLines)`, kèm 3 nút thao tác nổi bật:
       1. `📋 Copy Zalo (Giữ Màu HTML)` (`copyRichZaloToClipboard`)
       2. `🖼️ Copy Ảnh PNG` (`copyStyledLinesAsImage`)
       3. `💾 Tải File .HTML` (tạo Blob `bao-cao-xuat-trau-DD-MM-YYYY.html` tải về máy)
     - Trạng thái lỗi / rỗng rõ ràng: báo lỗi khi upload sai sheet / sai định dạng / không tìm thấy sheet `"Xuat Trấu Cty"`; cảnh báo khi ngày được chọn không có chuyến nào hoặc có đội xuất lạ.

---

## Key Decisions
- **Đặt tính năng thành trang riêng `/bao-cao-xuat-trau` + đồng bộ `/xuat-trau` (Q1):** Thay vì nhồi vào flow 3 bước nhập phiếu của `NhapTrauView`, trang riêng giúp người dùng kéo-thả `01. FILE BAO CAO TRAU.xlsx` 1 bước là ra ngay báo cáo giống `BaoCaoNhapNgayView.tsx`, đồng thời cập nhật `reportGenerator.ts` + `zaloReportHtml.ts` để hai trang không bị lệch số/lệch màu.
- **Xử lý `2_Xuất ghe` linh hoạt theo thực tế nhiều ngày trong Excel (Q2):** File thực tế có ngày chỉ có ghe XNK (`22/12`), nhưng có ngày (`16/12`, `20/12`) có cả ghe `HẠNH` (XNK) và `ĐỘI QUÝ (NSX)`. Quy tắc 1 bên → gắn `_XNK`/`_NSX`, 2 bên → tách dòng `+ XNK` / `+ NSX` bên dưới, 0 chuyến → `Không xuất`.
- **Phân loại `Ghi Chú` an toàn & gom nhóm `Cơ sở` theo phương tiện (Q3):** Bắt cả lỗi gõ nhầm (`CỞ SỞ 1`, `CƠ CỞ 1`) lẫn tên khách `CHƠN CHÍNH` vào `Xuất Cơ sở` và gom theo `Ông 5` (tên xe/ghe); tách dòng `Xuất Ngoài HĐ` chỉ khi ngày đó phát sinh `NGOÀI HĐ` / `BÁN LẺ` (`>0kg`).
- **Tập trung duy nhất vào Báo cáo Xuất Trấu Ngày (Q4):** Không hiển thị Đoạn 2 (Tồn Hợp Đồng) trên trang mới để bám sát 100% ảnh mẫu; cung cấp đủ 3 đầu ra (`Copy Zalo HTML`, `Copy Ảnh PNG`, `Tải file .html`).
- **Nạp file phía trình duyệt + `localStorage` + phân quyền mở rộng (Q5):** Cho phép kéo-thả `.xlsx` chạy ổn định cả local lẫn Vercel mà không cần DB upload mới; thêm nút nạp file mẫu local nếu có; cập nhật `proxy.ts`, `HomeDashboard.tsx`, `AppHeader.tsx` cho `admin`, `husk`, `payroll`, `baocao`, `chingoc`, `dangtai`.
- **Cắt gọn phạm vi (Q6):** Không thêm lưu lịch sử DB, không thêm bảng thống kê/biểu đồ tháng, không thêm thư viện ngoài (dùng `xlsx`, `exceljs`, `richZaloCopy.ts` có sẵn).

---

## Files to Modify (Ordered Volatile-First)

### 1. Core Logic, Parsing & Formatting
- **Tạo mới** `lib/nhap-trau/dailyExportReport.ts`:
  - `HuskShipmentRow`, `DailyHuskExportReportResult`
  - `parseXuatTrauCtyFromBuffer(buffer: ArrayBuffer)` dùng `XLSX` đọc đúng sheet `Xuat Trấu Cty` (chỉ đọc cột `A..L`, bỏ qua vùng dưới `findSummaryBoxStartRow` / chữ `Dạ em gửi báo cáo xuất trấu`).
  - `classifyHuskTeam(team)`, `isCoSoRow(note, customer)`, `isOutsideContractRow(note)`, `formatHuskCustomerDisplay(rawCustomer, rawVehicle, isCoSo)`.
  - `buildDailyHuskExportReport(rows, targetDateStr)` → trả về `plainText`, `styledLines: StyledLine[]`, `html`, `availableDates`, các tổng số (`totalKg`, `hdKg`, `csKg`, `outsideHdKg`, `xeKg`, `xeCount`, `xeXnkKg`, `xeXnkCount`, `xeNsxKg`, `xeNsxCount`, `gheKg`, `gheCount`, `gheXnkKg`, `gheXnkCount`, `gheNsxKg`, `gheNsxCount`), `customerBreakdown`, `warnings`.
  - `buildStandaloneHuskReportHtml(report)` → tạo file `.html` hoàn chỉnh để tải về.
- **Chỉnh sửa** [lib/nhap-trau/reportGenerator.ts](file:///d:/TaoHopDongChonChinh/lib/nhap-trau/reportGenerator.ts#L86-L401):
  - Đồng bộ `REPORT_CUSTOMER_DISPLAY_MAP` (đổi `'CHỊ 7 (CTC)': 'Chị 7'`, `'CHỊ BÉ BA (TTM)': 'Chị Bé Ba'`, v.v.) và chuyển phần tính Đoạn 1 (`dailyShipmentText`, `totalKg`, `hdKg`, `csKg`) sang gọi helper dùng chung từ `dailyExportReport.ts` (trích `dailyItems` từ sheet `Xuat Trấu Cty` + `pendingEntries`), giữ nguyên hoàn toàn phần Đoạn 2 (`Tổng HĐ` ở `#L402-L545`) và `updateExcelReportTextBoxes` (`#L546-L576`).
- **Chỉnh sửa** [lib/clipboard/zaloReportHtml.ts](file:///d:/TaoHopDongChonChinh/lib/clipboard/zaloReportHtml.ts#L217-L295):
  - Cập nhật `formatNhapTrauZaloHtml` cho Đoạn 1 để khớp đúng màu ảnh mẫu:
    - `Dạ em gửi báo cáo xuất trấu ngày ...` → toàn dòng đỏ (`ZALO_COLORS.red`).
    - `Tổng lượng:`, `Xuất HĐ:`, `Xuất Cơ sở:`, `Xuất Ngoài HĐ:` → nhãn đỏ đậm (`ZALO_COLORS.redBold`) + giá trị xanh lá đậm (`ZALO_COLORS.greenBold`).
    - `1_Xuất xe: ...` & `2_Xuất ghe: ...` → đen đậm (`ZALO_COLORS.darkBold`).
    - `* Trong đó:` → đen nghiêng + gạch chân (`<i><u>* Trong đó:</u></i>`).
    - Các dòng con thụt lề (`+ XNK:`, `+ NSX:`, `1_...`) → giữ khoảng trắng `&nbsp;` đầu dòng, chữ thường tối màu.
    - Giữ nguyên các regex của Đoạn 2 (`báo cáo hợp đồng & xuất trấu`, `Ngày ...`, `Tổng tồn:`, `Tổng: ... hợp đồng`, `* Xe ...`, `=> (ngày hết HĐ ...)`).

### 2. Route, API, Navigation & Permissions
- **Tạo mới** `app/api/bao-cao-xuat-trau/sample/route.ts`:
  - `GET` kiểm tra `requireAuthRoles(req, ['admin', 'husk', 'payroll', 'baocao', 'chingoc', 'dangtai'])`, đọc `01. FILE BAO CAO TRAU.xlsx` tại `process.cwd()` (nếu không tồn tại trả 404 JSON rõ ràng).
- **Tạo mới** `components/BaoCaoXuatTrauView.tsx`:
  - UI kéo-thả/chọn `.xlsx`, nút nạp file mẫu, `localStorage` cache (`bao_cao_xuat_trau_rows_v1`), bộ chọn ngày (mặc định `getYesterdayDateStr()`, dropdown ngày có trong file, nút lùi 1 ngày), 3 thẻ KPI, khung xem trước HTML kiểu bong bóng Zalo + 3 nút (`Copy Zalo`, `Copy Ảnh PNG`, `Tải file .html`), banner cảnh báo/lỗi.
- **Tạo mới** `app/bao-cao-xuat-trau/page.tsx`:
  - Server Component kiểm tra `isServerComponentAuthenticated()` (redirect `/login` nếu chưa đăng nhập) + kiểm tra role không nằm ngoài nhóm được phép, render `<AppHeader />` và `<BaoCaoXuatTrauView />`.
- **Chỉnh sửa** [proxy.ts](file:///d:/TaoHopDongChonChinh/proxy.ts#L44-L120):
  - Cho phép `/bao-cao-xuat-trau` và `/api/bao-cao-xuat-trau` với các role `husk` (`#L78-L82`), `baocao` (`#L85-L102`), `chingoc` (`#L105-L120`); kiểm chứng `payroll` (`#L44-L59` hiện chỉ chặn `/bao-cao-chua-xay`, `/bao-cao-nhap-ngay`, `/bao-cao-hop-dong`) không redirect khỏi `/bao-cao-xuat-trau`.
- **Chỉnh sửa** [components/HomeDashboard.tsx](file:///d:/TaoHopDongChonChinh/components/HomeDashboard.tsx#L173-L231) & [components/AppHeader.tsx](file:///d:/TaoHopDongChonChinh/components/AppHeader.tsx#L45-L176):
  - Thêm mục `"Báo Cáo Xuất Trấu Ngày"` trỏ `/bao-cao-xuat-trau` vào nhóm `bao-cao` trong `HomeDashboard.tsx` và link trên thanh menu `AppHeader.tsx` cho đúng nhóm role (`admin`, `husk`, `payroll`, `baocao`, `chingoc`, `dangtai`).

### 3. Tests
- **Tạo mới** `__tests__/bao-cao-xuat-trau.test.ts`:
  - Kiểm chứng parse file thật `01. FILE BAO CAO TRAU.xlsx` cho ngày `22/12/2026` khớp 100% từng ký tự với báo cáo mẫu của người dùng (`118.673 kg`, `97.190 kg`, `21.483 kg`, `XNK 75.800 kg (11 xe)`, `NSX 21.390 kg (03 xe)`, `2_Xuất ghe: 21.483 kg (02 ghe)_XNK`, `1_Trang Bến Tre`..`7_Ông 5`).
  - Kiểm chứng ngày có ghe cả 2 đội (`16/12/2026`, `20/12/2026`), ngày có `NGOÀI HĐ - 1.900Đ` (`16/12/2026`), ngày chỉ có `CƠ SỞ` hoặc ngày rỗng (`Không xuất`), lỗi typo `CỞ SỞ 1` / khoảng trắng thừa `'CÔ LIỄU '`, và kiểm chứng `styledLines` / HTML output có đúng mã màu `#db342e`, `#15a85f`, `<i><u>* Trong đó:</u></i>`.
  - Kiểm chứng `buildStandaloneHuskReportHtml` escape XSS an toàn.
- **Chỉnh sửa** [__tests__/nhap-trau-comprehensive.test.ts](file:///d:/TaoHopDongChonChinh/__tests__/nhap-trau-comprehensive.test.ts#L623-L701) & [__tests__/zalo-rich-copy.test.ts](file:///d:/TaoHopDongChonChinh/__tests__/zalo-rich-copy.test.ts#L93-L108):
  - Cập nhật các assertion Đoạn 1 cũ (`2_ Xuất ghe:` → `2_Xuất ghe: ..._XNK`, `Chị 7 (CTC)` → `Chị 7`, màu dòng 1 `formatNhapTrauZaloHtml`) sang chuẩn mới thống nhất; giữ nguyên toàn bộ test ghi Excel & test Đoạn 2.

---

## Out of Scope (Cắt gọn theo chốt phạm vi)
- **Không** tạo bảng Postgres / API upload lưu trữ file `01. FILE BAO CAO TRAU.xlsx` lên server (người dùng nạp file trực tiếp trên trình duyệt + cache `localStorage`, hoặc bấm nút đọc file mẫu local nếu có).
- **Không** hiển thị Đoạn 2 (`Hợp đồng & tồn kho` từ sheet `Tổng HĐ`) trên `/bao-cao-xuat-trau` (giữ riêng ở `/xuat-trau`).
- **Không** xây biểu đồ thống kê tuần/tháng hay chức năng ghi ngược vào file Excel trên trang báo cáo mới.
- **Không** cài thêm thư viện npm mới.

---

## Risk & Edge Cases
1. **Rủi ro vùng trống cột `A..KK` & dòng hộp báo cáo cuối sheet `Xuat Trấu Cty`:**
   - Trong `01. FILE BAO CAO TRAU.xlsx`, sheet có `!ref = A1:KK3704` và hộp chữ tổng hợp ở `C3686:F3700` kèm các dòng công thức trống ở `3036..3683`.
   - *Giảm thiểu:* Giới hạn chỉ đọc cột `A..I` (9 cột đầu) khi quét hàng, dừng/bỏ qua mọi dòng có ô `A` không phải ngày hợp lệ hoặc nằm từ dòng chứa `"Dạ em gửi báo cáo xuất trấu"` trở xuống.
2. **Rủi ro lệch múi giờ ngày Excel (UTC vs Local):**
   - ExcelJS / XLSX `cellDates: true` có thể lệch 1 ngày nếu dùng `.getDate()` địa phương thay vì UTC trên múi giờ +07:00.
   - *Giảm thiểu:* Dùng logic tương đương `safeFormatDate` ([validator.ts](file:///d:/TaoHopDongChonChinh/lib/nhap-trau/validator.ts#L22-L37)) — ưu tiên `getUTC*` khi là midnight UTC hoặc chuẩn hóa theo offset của SheetJS `SS.SSF.parse_date_code` / `cellDates: false` với `XLSX.SSF.parse_date_code` (an toàn tuyệt đối, không bị DST/timezone shift!). *Lưu ý thực thi:* ưu tiên đọc serial number ngày Excel bằng `XLSX.SSF.parse_date_code` (hoặc `cellDates: false` + `raw: true`) để không bao giờ bị lệch 23:00 hôm trước!
3. **Rủi ro phá test hiện có ở `/xuat-trau`:**
   - Hai file test `__tests__/nhap-trau-comprehensive.test.ts` (`#L679-L701`) và `__tests__/zalo-rich-copy.test.ts` (`#L93-L108`) đang assert chuỗi cũ của Đoạn 1.
   - *Giảm thiểu:* Cập nhật đồng bộ 2 test đó ngay cùng lượt sửa `reportGenerator.ts` & `zaloReportHtml.ts`, chạy full suite để kiểm tra không ảnh hưởng test khác (đặc biệt test ghi Excel `writeShipments`).
4. **Rủi ro bị chặn quyền ở `proxy.ts`:**
   - Role `husk`, `baocao`, `chingoc` đều dùng allowlist trong `proxy.ts`. Nếu sót 1 role khi mở `/bao-cao-xuat-trau` sẽ bị redirect về trang mặc định.
   - *Giảm thiểu:* Cập nhật đầy đủ `proxy.ts` + viết checklist kiểm tra cả 6 role (`admin`, `husk`, `payroll`, `baocao`, `chingoc`, `dangtai`) và kiểm tra `contracts` vẫn bị chặn đúng nếu không thuộc nhóm được phép.

---

## Assumptions
- **[Verified]** File `01. FILE BAO CAO TRAU.xlsx` tồn tại ở thư mục gốc và sheet `"Xuat Trấu Cty"` dùng cố định các cột: `A` (Ngày Tháng), `B` (Đội Xuất), `C` (Tên Phương Tiện), `D` (Xuất Xe kg), `E` (Xuất Ghe kg), `H` (Khách Hàng), `I` (Ghi Chú). *Tiêu chí vô hiệu:* nếu người dùng chèn/đổi thứ tự cột mà không giữ tiêu đề dòng 3 — có thể bổ sung đọc theo header dòng 3 với fallback về `A, B, C, D, E, H, I`.
- **[Verified]** Trong dữ liệu từ 01/2026–12/2026, `Đội Xuất` dùng `HẠNH`/`GIANG` cho XNK và `ĐỘI ĐỨC (NSX)`/`ĐỘI QUÝ (NSX)` cho NSX; `CHƠN CHÍNH` (`CƠ SỞ 1/2`) đi qua phương tiện `ÔNG 5`.
- **[Verified]** Clipboard rich-text HTML (`text/html` + `text/plain`) và xuất ảnh PNG (`StyledLine[]`) hoạt động qua [richZaloCopy.ts](file:///d:/TaoHopDongChonChinh/lib/clipboard/richZaloCopy.ts) mà không cần thư viện ngoài.
- **[Unverified — cần kiểm tra khi build]** Kích thước file `01. FILE BAO CAO TRAU.xlsx` không vượt quá bộ nhớ trình duyệt khi đọc 1 sheet bằng `XLSX.read` trên thiết bị yếu; sẽ xác nhận thời gian parse và memory trong bước kiểm thử.

---

## Verification
Chạy lần lượt các lệnh sau sau khi hoàn tất code (mọi lệnh phải thoát mã `0`):

1. **Unit & Integration Tests (mới + các suite liên quan):**
   ```powershell
   node .\node_modules\vitest\vitest.mjs run __tests__/bao-cao-xuat-trau.test.ts __tests__/nhap-trau-comprehensive.test.ts __tests__/zalo-rich-copy.test.ts
   ```
   *Kết quả kỳ vọng:* 100% test pass (0 failed, 0 skipped assertions bị nới lỏng); báo cáo sinh từ `01. FILE BAO CAO TRAU.xlsx` ngày `22/12/2026` khớp chính xác toàn bộ số liệu và text của mẫu.

2. **Typecheck toàn dự án:**
   ```powershell
   node .\node_modules\typescript\bin\tsc --noEmit
   ```
   *Kết quả kỳ vọng:* Thoát mã `0`, không có lỗi TypeScript.

3. **Lint các file mới và file đã sửa:**
   ```powershell
   node .\node_modules\eslint\bin\eslint.js lib/nhap-trau/dailyExportReport.ts lib/nhap-trau/reportGenerator.ts lib/clipboard/zaloReportHtml.ts app/bao-cao-xuat-trau/page.tsx app/api/bao-cao-xuat-trau/sample/route.ts components/BaoCaoXuatTrauView.tsx components/HomeDashboard.tsx components/AppHeader.tsx proxy.ts __tests__/bao-cao-xuat-trau.test.ts __tests__/nhap-trau-comprehensive.test.ts __tests__/zalo-rich-copy.test.ts
   ```
   *Kết quả kỳ vọng:* Thoát mã `0`, không có lỗi ESLint.

4. **Kiểm tra Build Next.js:**
   ```powershell
   pnpm run build
   ```
   *Kết quả kỳ vọng:* Build production thành công, route `/bao-cao-xuat-trau` và `/api/bao-cao-xuat-trau/sample` xuất hiện trong route manifest không lỗi SSR/client boundary.
