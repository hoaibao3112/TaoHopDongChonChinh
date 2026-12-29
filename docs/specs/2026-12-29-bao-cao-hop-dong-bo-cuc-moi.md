# Spec Thiết Kế: Tái Cấu Trúc Báo Cáo Hợp Đồng Dễ Hiểu & Gọn Hơn (`/bao-cao-hop-dong` & `/bao-cao-kcs`)

**Ngày:** 29/12/2026  
**Phạm vi:** Trang `/bao-cao-hop-dong`, `/bao-cao-kcs` và hệ thống xuất ảnh báo cáo kế hoạch nhận lúa (`contractVisualReport.ts`, `contractVisualImageRenderer.ts`, `ContractVisualBoard.tsx`, `BaoCaoHopDongView.tsx`, `app/bao-cao-hop-dong/page.tsx`)

---

## 1. Vấn Đề Cần Giải Quyết

Bản đầu của `/bao-cao-hop-dong` (ngày 28/12/2026) đã chuyển sang ảnh nhưng vẫn còn 4 điểm khiến người đọc thấy **khó hiểu** và **hơi dài**:
1. **Cách viết gộp gây nhẩm trừ**: Ghi `OM18: 750T (490T dk)` hay `ST24 VT: 2.551T (2.300T dk)` khiến người xem phải tự trừ mới biết phần đã chốt (`750 - 490 = 260T`), đồng thời dễ nhầm lẫn lượng dự kiến nằm ngoài hay nằm trong tổng.
2. **Thẻ pill nhiều màu lộn xộn & thiếu tách Tươi/Khô**: Mỗi ngày rải 4–6 pill màu pastel khác nhau khiến mắt khó dò theo giống và cạnh tranh màu sắc với trạng thái Chốt/Dự kiến; thiếu tổng tách Lúa Tươi / Lúa Khô / Nếp.
3. **Chiều dài dàn trải đều 28 ngày & cột `Trạng thái` thừa**: Ngày gần (cần điều phối lò sấy/kho/ghe ngay) và ngày cuối tháng chiếm diện tích ngang nhau; cột `Trạng thái` lặp lại `Có phần DK` ở hầu hết các dòng gây thừa thãi.
4. **Bố cục trang web đẩy báo cáo xuống dưới**: Phải cuộn qua `ContractWorkbookUploadCard`, banner tối màu lớn, và khung nạp/lọc Excel dài, đồng thời phải tự bấm `Dùng File Mẫu Hệ Thống` mới thấy báo cáo.

---

## 2. Thiết Kế Đã Thống Nhất

### 2.1. Mô Hình Dữ Liệu & Quy Tắc Phân Tầng (`lib/clipboard/contractVisualReport.ts`)

- **Phân loại nhóm nguyên liệu (`categoryTotals`)**:
  - Phân tách tổng kỳ theo 3 nhóm: `freshKg` (Lúa tươi), `dryKg` (Lúa khô), `glutinousKg` (Nếp).
  - Trong nhãn giống, `Khô ...` và `Nếp ...` giữ nguyên nhãn rõ ràng; `[NHÀ]` đánh dấu các lô lúa nhà (`isHomePaddy`).
- **Tách rạch ròi `Đã chốt` vs `Dự kiến` cho mọi đơn vị**:
  - Mỗi dòng (`VisualVarietySlice[]`) tách riêng `confirmedItems` (từ các giống có `confirmedKg > 0`) và `projectedItems` (từ các giống có `projectedKg > 0`), sắp xếp theo khối lượng giảm dần.
  - Tổng từng phần `confirmedKg` + `projectedKg` = `totalKg` của ngày/tuần — không còn số tổng gộp kèm phần trừ trong ngoặc.
- **Phân tầng thời gian 2 cấp (`detailDayLimit = 7` mặc định)**:
  1. **Phần 1 — `nearDays` (7 ngày đầu tiên, hoặc toàn bộ nếu `totalDays <= 7` / bật chế độ xem đầy đủ `viewMode === 'all'`)**:
     - Hiển thị từng ngày một với đầy đủ `dateDisplay` (`30/12`), `weekdayLabel` (`Thứ 4`), `totalKg`, `confirmedKg`, `projectedKg`, `confirmedItems`, `projectedItems`, cờ `isChangedByNewContract` (`HĐ mới`).
  2. **Phần 2 — `futureWeeks` (Từ ngày thứ 8 trở đi, gom theo Tuần lịch Thứ 2 → Chủ nhật)**:
     - Nhóm các ngày còn lại theo tuần ISO (`Thứ 2` → `Chủ nhật`), giữ danh sách `days: VisualContractDay[]` bên trong mỗi `VisualContractWeek` để trên web có thể bấm mở rộng từng tuần.
     - Mỗi tuần tổng hợp `dateRangeLabel` (vd `06–10/01`, `11–17/01`), `dayCount`, `totalKg`, `confirmedKg`, `projectedKg`, `confirmedItems`, `projectedItems`, `hasNewContractChange`, `changedDateRangesLabel`.
- **Tóm tắt tác động HĐ mới (`changeSummaryText`)**:
  - Khi nạp từ Excel và có `newlySignedDateIso`, tính trực tiếp tổng tấn phát sinh từ các dòng `signDate === newlySignedDateIso` và các giống chính để hiển thị rõ ràng (vd `HĐ ký mới 28/12/2026: +1.430 Tấn vào 01–05/01 (ĐT8, Nàng Hoa, ST25)`).
  - Khi nạp từ văn bản dán, giữ chuỗi tóm tắt dải ngày thay đổi từ lời mở đầu.

### 2.2. Thiết Kế Ảnh PNG & Khung Xem Trước (`ContractVisualBoard.tsx` & `contractVisualImageRenderer.ts`)

- **Chiều rộng ảnh PNG**: `960px` logic (`1920px` vật lý 2x Retina) — tối ưu hiển thị Zalo Mobile không cần zoom ngang.
- **Bảng màu ngữ nghĩa gọn (3 tông chính)**:
  - **Đã chốt / Chính**: Xanh ngọc đậm (`#047857`) & chữ than đậm (`#0f172a`).
  - **Dự kiến**: Đỏ hồng (`#be123c` / nền `#fff1f2`).
  - **Cảnh báo / Đánh dấu đặc biệt**: Vàng hổ phách (`#b45309` / nền `#fef3c7`) cho `HĐ mới` và `[NHÀ]`.
- **Thứ tự từ trên xuống dưới**:
  1. **Header gọn**: Logo `/logo.png` + `CÔNG TY TNHH XNK CHƠN CHÍNH` + `KẾ HOẠCH NHẬN LÚA THEO HỢP ĐỒNG` + ngày báo cáo & khoảng ngày + pill `KCS` (nếu lọc KCS) hoặc pill `28 ngày · 11 dòng`.
  2. **Khối Tổng Quan + Thanh Tỷ Lệ + Phân Loại Tươi/Khô/Nếp**:
     - 3 chỉ số ngang: `Tổng kế hoạch`, `Đã chốt`, `Lượng dự kiến`.
     - Thanh tỷ lệ 2 màu 6px (`Đã chốt %` vs `Dự kiến %`).
     - Dòng phân loại `Lúa tươi · Lúa khô · Nếp` và thanh cảnh báo `HĐ mới` (khi có).
  3. **Bảng Mini Cơ Cấu Theo Giống Lúa (5 cột)**: `Giống lúa | Đã chốt | Dự kiến | Tổng | Tỷ trọng` (tỷ trọng kèm thanh nhỏ trực quan).
  4. **Phần 1 · 7 ngày tới — Chi tiết từng ngày (4 cột)**: `Ngày nhận | Tổng | Đã chốt (Tấn) | Dự kiến (Tấn)`.
     - Ngày đã chốt 100% hiển thị `✓ Đã chốt đủ` ở cột Dự kiến.
     - Ngày có cả chốt và dự kiến ghi rõ tổng từng bên ngay đầu ô (vd `771 T — OM18 260 · ĐT8 200...` và `690 T — OM18 490 · ST24 VT 200`).
  5. **Phần 2 · Các tuần tiếp theo — Gom theo tuần (cùng 4 cột thẳng hàng)**:
     - Trên Web: bấm vào dòng Tuần (`▸` / `▾`) để mở rộng/thu gọn chi tiết từng ngày bên trong tuần đó.
     - Trên PNG: xuất bản rút gọn từng tuần để ảnh Zalo ngắn gọn (~10–12 dòng cho cả kỳ 28 ngày), trừ khi người dùng bật chế độ `Đầy đủ từng ngày`.
  6. **Footer**: 1 dòng chú thích ngắn về đơn vị Tấn, nhãn `Khô` / `Nếp`, `[NHÀ]`, và `HĐ mới`.

### 2.3. Tái Cấu Trúc Trang Web (`BaoCaoHopDongView.tsx` & `app/bao-cao-hop-dong/page.tsx`)

- **Tự động nạp file đang dùng**: Khi vào `/bao-cao-hop-dong` hoặc `/bao-cao-kcs`, `BaoCaoHopDongView` tự gọi `/api/bao-cao-hop-dong/sample` (và `/api/bao-cao-hop-dong/upload` khi `!kcsMode`) ngay khi khởi tạo để hiển thị báo cáo ngay lập tức.
- **Loại bỏ `<ContractWorkbookUploadCard />` rời ở `app/bao-cao-hop-dong/page.tsx`** (giữ nguyên cho `app/ke-hoach-thu-mua/page.tsx`), gộp tính năng xem file hiện tại & `Cập nhật file hệ thống` vào **Thanh Công Cụ Gọn 1 khối** phía trên báo cáo (nếu cập nhật file hệ thống thành công, tự nạp luôn vào giao diện không cần tải lại trang).
- **Loại bỏ banner tối màu thừa** và khung lồng xám 2 lớp thừa; đưa **`ContractVisualBoard`** lên ngay đầu màn hình bên dưới thanh công cụ lọc ngày gọn.
- **Thu gọn các phần ít dùng** (`Điều chỉnh nhận sớm / bỏ dòng`, `Lọc nâng cao` gồm `maxSignDate` / `autoOffsetExcess` / chi tiết cấn trừ & dự kiến, `Dán văn bản cũ / Copy chữ thuần`) vào các ngăn mở rộng gọn gàng.

---

## 3. Danh Sách File Cập Nhật

1. `lib/clipboard/contractVisualReport.ts` — Mô hình dữ liệu tách `confirmedItems` / `projectedItems`, `categoryTotals`, phân tầng `nearDays` (7 ngày) & `futureWeeks` (tuần T2–CN), tính chi tiết đóng góp `HĐ mới` từ Excel.
2. `lib/clipboard/contractVisualImageRenderer.ts` — Vẽ ảnh PNG 2x Retina theo bố cục mới 2 tầng + bảng mini cơ cấu giống + 2 cột Đã chốt / Dự kiến sạch sẽ.
3. `components/ContractVisualBoard.tsx` — Khung báo cáo web đồng bộ với ảnh PNG, hỗ trợ bấm mở từng tuần, chuyển nhanh `Rút gọn (7 ngày + Tuần)` ↔ `Đầy đủ từng ngày`, nút `Copy Ảnh Gửi Zalo` (primary duy nhất) & `Tải Ảnh PNG`.
4. `components/BaoCaoHopDongView.tsx` — Tự động nạp `/api/bao-cao-hop-dong/sample` khi mở trang, gom thanh công cụ điều khiển gọn 1 tầng (bao gồm cập nhật file hệ thống cho admin/contracts), thu gọn các bảng điều chỉnh & dán văn bản.
5. `app/bao-cao-hop-dong/page.tsx` — Bỏ `<ContractWorkbookUploadCard />` trùng lặp phía trên vì đã tích hợp gọn trong `BaoCaoHopDongView`.
6. `__tests__/contract-visual-report.test.ts` — Cập nhật & bổ sung unit test đầy đủ cho phân tầng 7 ngày + tuần T2–CN, tách `confirmedItems` / `projectedItems`, `categoryTotals`, `viewMode: 'all'`, `HĐ mới` từ Excel và parser văn bản.
