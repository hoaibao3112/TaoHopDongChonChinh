# Plan: Tích hợp Sub-tab Điều Phối Xe & Ghe Tăng Bo trong `/dang-tai`

## Context
Người dùng muốn trong trang `/dang-tai` có thêm **Sub-tab Điều Phối Xe & Ghe Tăng Bo** với giao diện Kanban kéo-thả y chang trang `/dieu-phoi-pt` (`VehicleBoardView`), nhưng **giữ nguyên 100% code của `/dieu-phoi-pt`** (không sửa `VehicleBoardView.tsx`).

### 3 Trường hợp nghiệp vụ cần hỗ trợ
1. **Tăng bo qua Ghe (NSX Tân Mỹ / Nhập sấy Cơ sở 1):**
   - Ví dụ ngày có 10 xe về, có 3 xe tăng bo NSX TM hoặc nhập sấy CS1 → cho chọn ghe nhập sấy là ghe nào.
   - **Ràng buộc cứng:** Chỉ hiển thị và cho phép bỏ xe vào các phương tiện (ghe/tàu) **đang nằm ở cột `PT TĂNG BO` (`pt_tang_bo`)** bên tab `/dieu-phoi-pt` của ngày đang xem.
   - **Tương tác bắt buộc:** Khi ấn vào thẻ PT Ghe (sau khi đã thêm xe vào ghe hoặc bất kỳ lúc nào), phải **mở ra danh sách chi tiết toàn bộ các xe tăng bo đang nằm trong ghe đó** (STT, biển số, NCC, loại lúa, số kg ước tính/thực tế, hướng đi NSX TM / CS1, tài xế, SĐT, giờ cân, nút gỡ xe khỏi ghe, nút thêm nhanh xe vào ghe).
2. **Nhập sấy trực tiếp NSX Tân Mỹ:**
   - Xe lúa tươi về nhập sấy trực tiếp tại cơ sở NSX TM, không cần qua ghe tăng bo.
3. **Sấy lò ngoài (Thuê ngoài):**
   - Xe đưa đi sấy tại các lò ngoài công ty thuê, có thể chọn hoặc nhập tên lò ngoài.

## Approach
### Step 1: Mở rộng Type `XeDangTai` (`lib/dang-tai/types.ts`)
Thêm các field optional:
- `dieuPhoiLoai?: 'cho_dieu_phoi' | 'nhap_say_tm' | 'tang_bo_ghe' | 'lo_ngoai'`
- `dieuPhoiGheId?: string`
- `dieuPhoiGheName?: string`
- `dieuPhoiHuongTangBo?: 'nsx_tm' | 'cs1'`
- `dieuPhoiLoNgoai?: string`

Không cần sửa DB schema hoặc API `/api/dang-tai` vì `items` được lưu nguyên mảng JSONB.

### Step 2: Tạo component `components/DangTaiDispatchView.tsx`
- Đọc danh sách ghe tăng bo (read-only) từ `GET /api/vehicle-board?date=${selectedDate}` và lọc `v.columnId === 'pt_tang_bo'`.
- Giao diện Kanban 4 cột chuẩn phong cách `VehicleBoardView`:
  1. **Cột 1: `XE CHỜ ĐIỀU PHỐI`** (`cho_dieu_phoi`) — Kéo-thả hoặc bấm nút để phân bổ.
  2. **Cột 2: `NHẬP SẤY TRỰC TIẾP — NSX TÂN MỸ`** (`nhap_say_tm`).
  3. **Cột 3: `TĂNG BO QUA GHE (NSX TM / CS1)`** (`tang_bo_ghe`) — Hiển thị từng thẻ **PT Ghe** đang nằm ở cột `PT TĂNG BO` bên Điều Phối PT:
     - Hiển thị tên ghe, số hiệu/đăng ký, sức chở (`capacityTons`), tổng số xe & tổng kg/tấn đã bỏ vào ghe (thanh tiến độ tải trọng).
     - Hỗ trợ **kéo thả xe trực tiếp vào thẻ PT Ghe**, hoặc **bấm nút `➕ Thêm xe`** ngay trên thẻ ghe.
     - **Bấm vào thẻ PT Ghe → Mở Modal chi tiết PT Ghe** hiển thị đầy đủ thông tin các xe tăng bo đã bỏ vào ghe đó (bảng/danh sách chi tiết + đổi hướng NSX TM / CS1 + gỡ khỏi ghe + thêm xe khác vào ghe).
  4. **Cột 4: `SẤY LÒ NGOÀI (THUÊ NGOÀI)`** (`lo_ngoai`) — Kéo thả vào đây và gán/sửa nhanh tên lò ngoài (có gợi ý các lò đã nhập).
- Hỗ trợ `isReadOnly` khi xem ngày cũ (khóa kéo-thả/thêm/sửa, vẫn bấm vào PT Ghe xem danh sách xe tăng bo bình thường).

### Step 3: Tích hợp Sub-tab vào `components/DangTaiView.tsx`
- Thêm state `activeSubTab: 'list' | 'dispatch'` (`📋 Danh Sách & Quét Phiếu` | `🔀 Điều Phối Xe & Ghe Tăng Bo`).
- Thanh chuyển sub-tab đặt nổi bật ngay dưới Header (trên KPI cards hoặc trên bảng).
- Khi ở `dispatch`, render `<DangTaiDispatchView />` truyền `selectedDate`, `items`, `isReadOnly`, `onUpdateItems`, `showToast`.

## Verification
- `npx tsc --noEmit` — 0 lỗi TypeScript.
- Không sửa bất kỳ dòng code nào của `components/VehicleBoardView.tsx` hay `app/dieu-phoi-pt/page.tsx`.
